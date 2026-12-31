import { sql } from 'kysely';
import type { UiLang } from '../../shared/lang.ts';
import type { Gap } from '../../shared/safety/business.ts';
import { catalogueRow } from '../../shared/safety/catalogue.ts';
import { ELSEWHERE_KINDS, type ElsewhereKind } from '../../shared/safety/common.ts';
import { FIRST_AID, OWNER_TRAINING } from '../../shared/safety/topics.ts';
import type { Db } from '../db.ts';
import { msg, type MsgKey } from '../lang/index.ts';
import { orgToday } from '../tenant.ts';

/** Where a fact is asked for. Opened on 29.12.2026: the statutes at gesetze-im-internet.de, the insurers' rules as the DGUV's model texts. */
const law = (label: string, path: string) => ({ label, url: `https://www.gesetze-im-internet.de/${path}.html` });
/** The own insurer's rule counts, so the label says that this is the model text. */
const model = (lang: UiLang, no: 1 | 2, part: string) => ({ label: msg(lang, 'business.gap.model', { no, part }), url: `https://publikationen.dguv.de/widgets/pdf/download/article/${no === 1 ? 5316 : 5054}` });

const BUSINESS = '/einstellungen/betrieb';
const CARE = '/einstellungen/betreuung';
const TOPICS = '/einstellungen/themen';

/** How many people each topic reaches today: all employees, through an activity, or alone (D11). Topics without anybody are missing. */
export async function topicReach(db: Db, organizationId: string, today: string): Promise<Map<string, number>> {
  const { rows } = await sql<{ id: string; people: number }>`
    select t.id, count(*)::int as people from topic t
    join employment e on e.organization_id = t.organization_id and (e.ends_on is null or e.ends_on >= ${today}::date)
    join person p on p.id = e.person_id and p.status = 'active' and p.anonymised_at is null
    where t.organization_id = ${organizationId} and (
      (t.applies_to_all and e.kind = 'employee')
      or exists (select from person_topic pt where pt.person_id = e.person_id and pt.topic_id = t.id)
      or exists (select from person_activity pa join activity a on a.id = pa.activity_id join activity_topic at on at.activity_id = a.id
        where pa.person_id = e.person_id and at.topic_id = t.id and (a.ended_on is null or a.ended_on >= ${today}::date)))
    group by t.id`.execute(db);
  return new Map(rows.map((r) => [r.id, r.people]));
}

/** People with a proof of one of these topics on record. */
async function heldBy(db: Db, topicIds: string[]): Promise<Set<string>> {
  if (!topicIds.length) return new Set();
  const rows = await db.selectFrom('instruction_participant as p').innerJoin('instruction as i', 'i.id', 'p.instruction_id').innerJoin('instruction_topic as t', 't.instruction_id', 'i.id')
    .select('p.person_id').distinct().where('t.topic_id', 'in', topicIds).where('p.present', '=', true).where('i.held_on', 'is not', null).execute();
  return new Set(rows.map((r) => r.person_id));
}

/** Equipment `e` in use for which nobody has entered an inspection. */
export const withoutPlan = (today: string) => sql<boolean>`e.retired_on is null and not exists (select from inspection_plan p where p.equipment_id = e.id and (p.ended_on is null or p.ended_on >= ${today}::date))`;

/**
 * What nobody has entered, as facts with their source (design.md §3.3). Read by the overview and the folder. It says what is
 * not entered, never that a duty exists, is met or does not apply. Names of people are not in it. `records`: also what the
 * records say, for a reader who may open them. `mail`: also who gets the weekly mail, which is nothing for a folder.
 */
export async function gapsOf(db: Db, organizationId: string, lang: UiLang, { records, mail }: { records: boolean; mail: boolean }): Promise<Gap[]> {
  const today = await orgToday(db, organizationId);
  const profile = await db.selectFrom('safety_profile').selectAll().where('organization_id', '=', organizationId).executeTakeFirst();
  const support = await db.selectFrom('care_event').select('id').where('organization_id', '=', organizationId).where('kind', '=', 'assessment_support').limit(1).executeTakeFirst();
  const appointed = await db.selectFrom('appointment').select(['kind', 'person_id', sql<boolean>`file_id is not null and form <> 'none'`.as('paper')]).where('organization_id', '=', organizationId).where('starts_on', '<=', today).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', today)])).execute();
  const named = new Set(appointed.map((a) => a.kind));
  const activities = await db.selectFrom('activity as a').select(['a.id', 'a.name', 'a.maternity_result',
    sql<boolean>`exists (select from assessment_activity aa join assessment s on s.id = aa.assessment_id and s.closed_on is null join assessment_version v on v.assessment_id = s.id and v.released_at is not null
      join version_activity va on va.version_id = v.id and va.activity_id = a.id
      where aa.activity_id = a.id and not exists (select from assessment_version w where w.assessment_id = s.id and w.released_at is not null and w.number > v.number))`.as('assessed'),
  ]).where('a.organization_id', '=', organizationId).where((eb) => eb.or([eb('a.ended_on', 'is', null), eb('a.ended_on', '>=', today)])).orderBy('a.name').execute();
  const topics = await db.selectFrom('topic').select(['id', 'name', 'kind']).where('organization_id', '=', organizationId).where((eb) => eb.or([eb('ended_on', 'is', null), eb('ended_on', '>=', today)])).orderBy('name').execute();
  const reach = await topicReach(db, organizationId, today);
  const rules = await db.selectFrom('interval_rule').selectAll().distinctOn(['topic_id', 'plan_id']).where('organization_id', '=', organizationId).where('valid_from', '<=', today).orderBy('topic_id').orderBy('plan_id').orderBy('valid_from', 'desc').execute();
  const kept = new Set((await db.selectFrom('elsewhere_entry').select('kind').where('organization_id', '=', organizationId).execute()).map((e) => e.kind));

  const gaps: Gap[] = [];
  const missing = (key: string, text: MsgKey, source: Gap['source'], path: string, vars: Record<string, string> = {}) => gaps.push({ key, text: msg(lang, 'business.gap', { what: msg(lang, text, vars) }), source, path });

  if ((profile?.insurer ?? 'unknown') === 'unknown') missing('insurer', 'business.gap.insurer', law('§ 138 SGB VII', 'sgb_7/__138'), BUSINESS);
  if (profile?.staff_weighted == null) missing('staff_weighted', 'business.gap.staffWeighted', model(lang, 2, '§ 2 Abs. 5'), BUSINESS);
  if (profile?.staff_present == null) missing('staff_present', 'business.gap.staffPresent', model(lang, 1, '§ 26 Abs. 1'), BUSINESS);
  if (!profile?.care_model) missing('care_model', 'business.gap.careModel', model(lang, 2, '§ 2'), CARE);
  if (!profile?.care_file_id) missing('care_file', 'business.gap.careFile', model(lang, 2, '§ 2 Abs. 1'), CARE);
  // The alternative model has the owner trained instead.
  if (profile?.care_model === 'alternative') {
    const trained = topics.filter((t) => t.kind === 'qualification' && OWNER_TRAINING.test(t.name));
    if (records && !(await heldBy(db, trained.map((t) => t.id))).size) {
      const row = profile.insurer === 'vbg' ? catalogueRow('vbg-owner')! : null;
      missing('owner_training', 'business.gap.ownerTraining', row ? { label: row.source, url: row.url } : model(lang, 2, lang === 'en' ? 'Annex 3' : 'Anlage 3'), trained[0] ? `${TOPICS}/${trained[0].id}` : `${TOPICS}/neu?fuer=unternehmer`);
    }
  } else if (!support) missing('support', 'business.gap.support', model(lang, 2, lang === 'en' ? 'Annex 1' : 'Anlage 1'), CARE);
  if (!named.has('physician')) missing('physician', 'business.gap.physician', law('§ 2 ASiG', 'asig/__2'), CARE);
  if (!named.has('safety_specialist')) missing('safety_specialist', 'business.gap.safetySpecialist', law('§ 5 ASiG', 'asig/__5'), CARE);
  if (!named.has('first_aider')) missing('first_aider', 'business.gap.firstAider', law('§ 10 Abs. 2 ArbSchG', 'arbschg/__10'), CARE);
  const papers = { physician: law('§ 2 ASiG', 'asig/__2'), safety_specialist: law('§ 5 ASiG', 'asig/__5'), delegated_duties: law('§ 13 Abs. 2 ArbSchG', 'arbschg/__13') };
  for (const [kind, source] of Object.entries(papers) as [keyof typeof papers, Gap['source']][]) {
    if (named.has(kind) && !appointed.some((a) => a.kind === kind && a.paper)) missing(`appointment_paper:${kind}`, `business.gap.paper.${kind}`, source, CARE);
  }
  const firstAiders = [...new Set(appointed.flatMap((a) => (a.kind === 'first_aider' && a.person_id ? [a.person_id] : [])))];
  if (records && firstAiders.length) {
    const courses = topics.filter((t) => t.kind === 'qualification' && FIRST_AID.test(t.name));
    const taught = await heldBy(db, courses.map((t) => t.id));
    const without = firstAiders.filter((id) => !taught.has(id)).length;
    if (without) missing('first_aid_course', 'business.gap.firstAidCourse', model(lang, 1, '§ 26 Abs. 2'), courses.length === 1 ? `${TOPICS}/${courses[0]!.id}` : CARE, { count: String(without) });
  }
  if (records) {
    const bare = await db.selectFrom('equipment as e').select(['e.id', 'e.name', 'e.number']).where('e.organization_id', '=', organizationId).where(withoutPlan(today)).orderBy('e.name').orderBy('e.number').execute();
    for (const e of bare) missing(`equipment:${e.id}`, 'business.gap.equipment', law('§ 3 Abs. 6 BetrSichV', 'betrsichv_2015/__3'), `/geraete/${e.id}`, { name: [e.name, e.number].filter(Boolean).join(', ') });
  }
  if (mail) {
    const ids = [profile?.digest_user_id, profile?.digest_deputy_id].filter((id): id is string => !!id);
    const reader = ids.length ? await db.selectFrom('app_user').select('id').where('id', 'in', ids).where('status', '=', 'active').where('invite_token_hash', 'is', null).limit(1).executeTakeFirst() : undefined;
    if (!reader) missing('digest', 'business.gap.digest', null, BUSINESS);
  }

  for (const a of activities.filter((x) => !x.assessed)) missing(`assessment:${a.id}`, 'business.gap.assessment', law('§§ 5, 6 ArbSchG', 'arbschg/__5'), '/beurteilung', { name: a.name });
  for (const a of activities.filter((x) => !x.maternity_result)) {
    missing(`maternity:${a.id}`, 'business.gap.maternity', law('§ 10 Abs. 1 MuSchG', 'muschg_2018/__10'), `${TOPICS}?taetigkeit=${a.id}`, { name: a.name });
    gaps.at(-1)!.text += ` ${msg(lang, 'business.gap.maternity.rule')}`;
  }
  for (const t of topics.filter((x) => !reach.get(x.id))) {
    const r = rules.find((x) => x.topic_id === t.id);
    // An own certificate without a period has no source outside the business.
    missing(`topic:${t.id}`, 'business.gap.topic', r?.source_label && r.source_url ? { label: r.source_label, url: r.source_url } : t.kind === 'instruction' ? law('§ 12 Abs. 1 ArbSchG', 'arbschg/__12') : null, `${TOPICS}/${t.id}`, { name: t.name });
  }
  for (const r of rules) {
    const row = r.catalogue_id ? catalogueRow(r.catalogue_id) : undefined;
    const topic = topics.find((t) => t.id === r.topic_id);
    if (!row?.insurer || row.insurer === (profile?.insurer ?? 'unknown') || (r.topic_id && !topic)) continue;
    missing(`insurer_rule:${r.id}`, 'business.gap.otherInsurer', { label: r.source_label ?? row.source, url: r.source_url ?? row.url }, topic ? `${TOPICS}/${topic.id}` : CARE, { insurer: row.insurer.toUpperCase(), name: topic?.name ?? msg(lang, 'business.gap.support') });
  }

  const elsewhere: Record<ElsewhereKind, Gap['source']> = {
    first_aid_log: model(lang, 1, '§ 24 Abs. 6'), accident_record: law('§ 6 Abs. 2 ArbSchG', 'arbschg/__6'), health_care_register: law('§ 3 Abs. 4 ArbMedVV', 'arbmedvv/__3'),
    substance_register: law('§ 6 Abs. 12 GefStoffV', 'gefstoffv_2010/__6'), operating_instructions: law('§ 14 Abs. 1 GefStoffV', 'gefstoffv_2010/__14'),
  };
  for (const kind of ELSEWHERE_KINDS.filter((k) => !kept.has(k))) missing(`elsewhere:${kind}`, `business.gap.elsewhere.${kind}`, elsewhere[kind], CARE);
  return gaps;
}
