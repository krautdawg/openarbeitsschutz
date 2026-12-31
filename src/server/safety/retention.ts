import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import type { z } from 'zod';
import { addDays, addMonthsKeepDay, periodEnd } from '../../shared/dates.ts';
import type { UiLang } from '../../shared/lang.ts';
import { displayName } from '../../shared/persons.ts';
import { minorsDue } from '../../shared/safety/status.ts';
import type { AppointmentKind, CareKind, Precision } from '../../shared/safety/common.ts';
import type { retentionProposals, RetentionType } from '../../shared/safety/retention.ts';
import type { Db } from '../db.ts';
import { msg, type MsgKey } from '../lang/index.ts';
import { dayLabel } from './folder.ts';
import { standingOf } from './standing.ts';
import { unlinkFile } from './files.ts';

type Proposals = z.infer<typeof retentionProposals>;
type Item = Proposals['types'][number]['items'][number];

const TRGS_555 = { label: 'TRGS 555 Nr. 5.3 Abs. 7', url: 'https://www.baua.de/DE/Angebote/Regelwerk/TRGS/pdf/TRGS-555.pdf?__blob=publicationFile' };
const BETRSICHV_14 = { label: '§ 14 Abs. 7 BetrSichV', url: 'https://www.gesetze-im-internet.de/betrsichv_2015/__14.html' };
const BETRSICHV_17 = { label: '§ 17 Abs. 1 BetrSichV', url: 'https://www.gesetze-im-internet.de/betrsichv_2015/__17.html' };
const BETRSICHV_ANNEX3 = { label: 'Anhang 3 BetrSichV, Abschnitt 1 Nr. 3.3, Abschnitt 2 Nr. 4.2, Abschnitt 3 Nr. 3.3', url: 'https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html' };
const JARBSCHG_29 = { label: '§ 29 Abs. 2 JArbSchG', url: 'https://www.gesetze-im-internet.de/jarbschg/__29.html' };

/** Records about a person with a hold stay, whatever their age: somebody may need them as evidence. */
const held = (person: string) => sql<boolean>`exists (select from person h where h.id = ${sql.ref(person)} and h.legal_hold_reason is not null)`;

/**
 * What may go today, by type with its rule (design.md §3.9); one type can stand there twice with two rules. Never the
 * last proof of somebody employed or of equipment in use: a newer record counts as a successor only when it proves as much,
 * so with a file if the old one has one, and signed if the signature belongs to it and the old one has it. Never an open defect or measure.
 * `birthDates`: whether the reader may see and change them; the list alone says who is about to be 18.
 */
export async function proposalsOf(db: Db, organizationId: string, today: string, lang: UiLang, birthDates: boolean): Promise<Proposals> {
  const profile = await db.selectFrom('safety_profile').select('keep_months').where('organization_id', '=', organizationId).executeTakeFirst();
  const months = profile?.keep_months ?? 36;
  const t = (key: MsgKey, vars?: Record<string, string | number>) => msg(lang, key, vars);
  const day = (on: string, precision: Precision = 'day') => dayLabel(lang, on, precision);
  /** The day from which a record may go, or null when it is not reached (the same day as in gdpr.ts). */
  const over = (on: string, precision: Precision = 'day') => { const end = addMonthsKeepDay(precision === 'month' ? periodEnd(on, 1) : on, months); return end <= today ? end : null; };
  // Nothing younger is even looked at (three days more, because months end differently); `over` decides.
  const before = addDays(addMonthsKeepDay(today, -months), 3);

  const types: Proposals['types'] = [];
  const add = (type: RetentionType, rule: string, source: Proposals['types'][number]['source'], items: (Item | null)[]) => {
    const found = items.filter((i) => i !== null);
    if (found.length) types.push({ type, rule, source, items: found.sort((a, b) => a.since.localeCompare(b.since) || a.id.localeCompare(b.id)) });
  };
  const item = (id: string, label: string, since: string | null): Item | null => (since ? { id, label, since } : null);

  const topics = sql<string | null>`(select string_agg(t.name, ', ' order by t.name) from instruction_topic it join topic t on t.id = it.topic_id where it.instruction_id = i.id)`;
  const nobodyHeld = sql<boolean>`not exists (select from instruction_participant p join person h on h.id = p.person_id where p.instruction_id = i.id and h.legal_hold_reason is not null)`;
  const planned = await db.selectFrom('instruction as i').select(['i.id', 'i.planned_for', topics.as('topics')]).where('i.organization_id', '=', organizationId).where('i.held_on', 'is', null).where('i.planned_for', '<=', before).where(nobodyHeld).execute();
  add('planned_instruction', t('due.keep.own', { months }), null, planned.map((i) => item(i.id, `${i.topics ?? t('due.keep.noTopic')}, ${t('due.keep.plannedFor', { day: day(i.planned_for!) })}`, over(i.planned_for!))));

  const instructions = await db.selectFrom('instruction as i').select(['i.id', 'i.held_on', 'i.held_precision', topics.as('topics'),
    sql<number>`(select count(*)::int from instruction_participant p where p.instruction_id = i.id and p.present)`.as('people'),
    sql<boolean>`exists (select from instruction_topic it join topic t on t.id = it.topic_id where it.instruction_id = i.id and t.frame = 'substances')`.as('substances')])
    .where('i.organization_id', '=', organizationId).where('i.held_on', '<=', before).where(nobodyHeld)
    .where(sql<boolean>`not exists (
      select from instruction_participant p join employment e on e.person_id = p.person_id and (e.ends_on is null or e.ends_on >= ${today}::date) join instruction_topic it on it.instruction_id = p.instruction_id join topic t on t.id = it.topic_id
      where p.instruction_id = i.id and p.present and not exists (
        select from instruction_participant p2 join instruction n on n.id = p2.instruction_id join instruction_topic it2 on it2.instruction_id = n.id
        where p2.person_id = p.person_id and p2.present and it2.topic_id = it.topic_id and (n.held_on, n.created_at, n.id) > (i.held_on, i.created_at, i.id) and (i.sheet_file_id is null or n.sheet_file_id is not null) and (not t.needs_signature or p2.signed or not p.signed)))`).execute();
  const record = (i: (typeof instructions)[number]) => item(i.id, `${i.topics ?? t('due.keep.noTopic')}, ${day(i.held_on!, i.held_precision)}, ${t(i.people === 1 ? 'due.keep.person' : 'due.keep.people', { count: i.people })}`, over(i.held_on!, i.held_precision));
  add('instruction', t('due.keep.instruction', { months }), null, instructions.filter((i) => !i.substances).map(record));
  add('instruction', t('due.keep.substances', { months }), TRGS_555, instructions.filter((i) => i.substances).map(record));

  const inspections = await db.selectFrom('inspection as i').innerJoin('inspection_plan as p', 'p.id', 'i.plan_id').innerJoin('equipment as e', 'e.id', 'p.equipment_id')
    .select(['i.id', 'i.done_on', 'i.done_precision', 'p.name as plan', 'e.name', 'e.number', 'e.supervised', 'e.annex3'])
    .where('i.organization_id', '=', organizationId).where('i.done_on', '<=', before).where((eb) => eb.or([eb('i.result', '=', 'ok'), eb('i.defect_closed_on', 'is not', null)]))
    .where(sql<boolean>`(e.retired_on <= ${today}::date or (not e.supervised and not e.annex3 and exists (
      select from inspection n where n.plan_id = i.plan_id and (n.done_on, n.created_at, n.id) > (i.done_on, i.created_at, i.id) and (i.file_id is null or n.file_id is not null) and (not p.needs_signature or n.signed or not i.signed))))`).execute();
  const inspected = (i: (typeof inspections)[number]) => item(i.id, `${[i.name, i.number, i.plan].filter(Boolean).join(', ')}, ${day(i.done_on, i.done_precision)}`, over(i.done_on, i.done_precision));
  add('inspection', t('due.keep.inspection', { months }), BETRSICHV_14, inspections.filter((i) => !i.supervised && !i.annex3).map(inspected));
  add('inspection', t('due.keep.supervised', { months }), BETRSICHV_17, inspections.filter((i) => i.supervised).map(inspected));
  add('inspection', t('due.keep.annex3', { months }), BETRSICHV_ANNEX3, inspections.filter((i) => i.annex3 && !i.supervised).map(inspected));

  /** Open until somebody found it effective, or another measure took its place. */
  const open = sql<boolean>`(m.effective is null or (not m.effective and not exists (select from measure n where n.replaces_id = m.id)))`;
  const assessments = await db.selectFrom('assessment as a').select(['a.id', 'a.title', 'a.delete_after']).where('a.organization_id', '=', organizationId).where('a.delete_after', '<=', today)
    .where((eb) => eb.not(eb.exists(eb.selectFrom('measure as m').select('m.id').whereRef('m.assessment_id', '=', 'a.id').where((w) => w.or([open, held('m.responsible_person_id')])))))
    // One of its measures may stand in for a measure of another place, which would come back as open.
    .where(sql<boolean>`not exists (select from measure n join measure o on o.id = n.replaces_id where n.assessment_id = a.id and o.assessment_id is distinct from a.id)`).execute();
  add('assessment', t('due.keep.assessment'), null, assessments.map((a) => item(a.id, a.title, a.delete_after)));

  // A follow-up waits until the measure it replaced is gone: without it that one would come back as open.
  const measures = await db.selectFrom('measure as m').select(['m.id', 'm.text', 'm.checked_on']).where('m.organization_id', '=', organizationId).where('m.assessment_id', 'is', null).where('m.replaces_id', 'is', null)
    .where('m.checked_on', '<=', before).where((eb) => eb.not(open)).where((eb) => eb.not(held('m.responsible_person_id'))).execute();
  add('measure', t('due.keep.own', { months }), null, measures.map((m) => item(m.id, m.text, over(m.checked_on!))));

  const young = !birthDates ? [] : await db.selectFrom('person').select(['id', 'kind', 'first_name', 'last_name', 'company_name', 'birth_date']).where('organization_id', '=', organizationId).where('birth_date', 'is not', null).where('legal_hold_reason', 'is', null).execute();
  if (young.length) {
    const standing = await standingOf(db, organizationId, today, { kinds: ['instruction'], personIds: young.map((p) => p.id) });
    // D13: needed while the 18th birthday is more than six months ahead, or while it shortens the period of a latest instruction.
    const spare = young.filter((p) => addMonthsKeepDay(p.birth_date!, 18 * 12) <= addMonthsKeepDay(today, 6) && !standing.some((r) => r.personId === p.id && r.entry && minorsDue(r.entry, p.birth_date)));
    // `since` is today: any other day would give the birth date away.
    add('birth_date', t('due.keep.birthDate'), JARBSCHG_29, spare.map((p) => item(p.id, displayName({ kind: p.kind, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name }), today)));
  }

  const care = await db.selectFrom('care_event as c').select(['c.id', 'c.kind', 'c.held_on', 'c.provided_by']).where('c.organization_id', '=', organizationId).where('c.held_on', '<=', before)
    .where(sql<boolean>`(c.kind <> 'assessment_support' or exists (select from care_event n where n.organization_id = c.organization_id and n.kind = c.kind and (n.held_on, n.created_at, n.id) > (c.held_on, c.created_at, c.id) and (c.file_id is null or n.file_id is not null)))`).execute();
  add('care_event', t('due.keep.own', { months }), null, care.map((c) => item(c.id, `${t(`due.care.${c.kind as CareKind}`)}, ${c.provided_by}, ${day(c.held_on)}`, over(c.held_on))));

  const appointments = await db.selectFrom('appointment as a').leftJoin('person as p', 'p.id', 'a.person_id').select(['a.id', 'a.kind', 'a.external_name', 'a.ends_on', 'p.kind as person_kind', 'p.first_name', 'p.last_name', 'p.company_name'])
    .where('a.organization_id', '=', organizationId).where('a.ends_on', '<=', before).where((eb) => eb.not(held('a.person_id'))).execute();
  add('appointment', t('due.keep.own', { months }), null, appointments.map((a) => item(a.id, `${t(`due.appointment.${a.kind as AppointmentKind}`)}, ${a.external_name ?? displayName({ kind: a.person_kind!, firstName: a.first_name, lastName: a.last_name, companyName: a.company_name })}, ${t('due.keep.until', { day: day(a.ends_on!) })}`, over(a.ends_on!))));

  // What was on the page, not its wording: the same list in the other language has the same sum.
  const checksum = createHash('sha256').update(JSON.stringify(types.map((x) => [x.type, x.items.map((i) => [i.id, i.since])]))).digest('hex');
  return { types, checksum };
}

const TABLE = { planned_instruction: 'instruction', instruction: 'instruction', inspection: 'inspection', assessment: 'assessment', measure: 'measure', care_event: 'care_event', appointment: 'appointment' } as const;

/** Deletes confirmed proposals with the files nothing names any more. The caller has compared them with proposalsOf in this transaction. */
export async function deleteRecords(tx: Db, organizationId: string, items: { type: RetentionType; id: string }[]) {
  const files = new Set<string>();
  const deleted: Partial<Record<RetentionType, number>> = {};
  // A released version goes only with this set (migration 1002), and only in this transaction.
  await sql`select set_config('safety.retention', 'on', true)`.execute(tx);
  for (const { type, id } of items) {
    if (type === 'birth_date') {
      await tx.updateTable('person').set({ birth_date: null, updated_at: new Date() }).where('id', '=', id).where('organization_id', '=', organizationId).execute();
      // Entries from before the date was kept out of the log (routes/persons.ts) lose their values, as in gdpr/service.ts.
      await sql`select set_config('ov.scrub', 'on', true)`.execute(tx);
      await sql`update audit_event set diff = null where organization_id = ${organizationId} and (person_id = ${id} or entity_id = ${id}) and diff ? 'birth_date' and diff -> 'birth_date' <> '["•••", "•••"]'::jsonb`.execute(tx);
      await sql`select set_config('ov.scrub', 'off', true)`.execute(tx);
    } else {
      if (type === 'assessment') {
        const { rows } = await sql<{ id: string }>`select unnest(array[file_id, frozen_file_id]) as id from assessment_version where assessment_id = ${id} union select done_file_id from measure where assessment_id = ${id}`.execute(tx);
        for (const f of rows) if (f.id) files.add(f.id);
      }
      // Every table in TABLE has id and organization_id; the file column differs, so the whole row comes back.
      const { rows: [row] } = await sql<Record<string, string | null>>`delete from ${sql.table(TABLE[type])} where id = ${id} and organization_id = ${organizationId} returning *`.execute(tx);
      for (const c of ['sheet_file_id', 'file_id', 'done_file_id']) if (row?.[c]) files.add(row[c]);
    }
    deleted[type] = (deleted[type] ?? 0) + 1;
  }
  for (const f of files) await unlinkFile(tx, organizationId, f);
  await sql`select set_config('safety.retention', '', true)`.execute(tx);
  return deleted;
}
