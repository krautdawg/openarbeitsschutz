import { sql, type Selectable } from 'kysely';
import { displayName } from '../../shared/persons.ts';
import type { FileModule } from '../../shared/safety/common.ts';
import { GROUPS, measureStatus, regulatedDue, reviewStatus, statusOf, type Entry, type IntervalSource, type StandingKind, type StandingRow, type Status } from '../../shared/safety/status.ts';
import type { Db, IntervalRuleTable } from '../db.ts';
import { can, type Actor } from '../policy.ts';

const MODULE: Record<StandingKind, FileModule> = { instruction: 'records', qualification: 'records', inspection: 'records', planned_instruction: 'records', leaving: 'records', support: 'workplace', review: 'workplace', measure: 'workplace' };

/** What to look at. Without a limit: everything the modules allow. */
export interface Scope { modules?: readonly FileModule[]; kinds?: readonly StandingKind[]; personIds?: readonly string[]; topicId?: string; equipmentIds?: readonly string[]; planId?: string; assessmentId?: string }

/** The modules of the due list this reader may see. */
export const dueModules = (actor: Actor) => (['workplace', 'records'] as const).filter((m) => can(actor, m, 'read'));

export const ruleSource = (r: Selectable<IntervalRuleTable>): IntervalSource => ({ months: r.months, once: r.once, basis: r.basis, sourceLabel: r.source_label, sourceUrl: r.source_url, reason: r.reason, validFrom: r.valid_from });

const NONE = { who: null, personId: null, topicId: null, equipmentId: null, planId: null, assessmentId: null, measureId: null, instructionId: null, entry: null, rule: null, defect: null };
const key = (a: string, b: string) => `${a}:${b}`;

/**
 * How everything stands on `today`: the only caller of `statusOf` on the server. Every page, the mail and the folder read
 * it. The number of queries is fixed, whatever the number of people, machines and years (design.md §3.1).
 */
export async function standingOf(db: Db, organizationId: string, today: string, scope: Scope = {}): Promise<StandingRow[]> {
  const modules = scope.modules ?? (['workplace', 'records'] as const);
  const wants = (...kinds: StandingKind[]) => kinds.some((k) => modules.includes(MODULE[k]) && (!scope.kinds || scope.kinds.includes(k)));
  const rows: StandingRow[] = [];
  const add = (s: Status, r: Pick<StandingRow, 'key' | 'kind' | 'title' | 'path'> & Partial<StandingRow>) => rows.push({ ...NONE, module: MODULE[r.kind], ...s, ...r });

  const rules = new Map<string, Selectable<IntervalRuleTable>>();
  if (wants('instruction', 'qualification', 'inspection', 'support')) {
    const found = await db.selectFrom('interval_rule').selectAll().distinctOn(['topic_id', 'plan_id']).where('organization_id', '=', organizationId).where('valid_from', '<=', today)
      .orderBy('topic_id').orderBy('plan_id').orderBy('valid_from', 'desc').execute();
    for (const r of found) rules.set(r.topic_id ?? r.plan_id ?? 'support', r);
  }
  const ruleOf = (id: string) => { const r = rules.get(id); return { rule: r ?? null, shown: r ? ruleSource(r) : null }; };

  if (wants('instruction', 'qualification', 'leaving')) {
    let q = db.selectFrom('employment as e').innerJoin('person as p', 'p.id', 'e.person_id')
      .select(['p.id', 'p.kind', 'p.first_name', 'p.last_name', 'p.company_name', 'p.birth_date', 'e.kind as employment', 'e.starts_on', 'e.ends_on'])
      .where('e.organization_id', '=', organizationId).where('p.status', '=', 'active').where('p.anonymised_at', 'is', null);
    if (scope.personIds) q = q.where('p.id', 'in', scope.personIds.length ? [...scope.personIds] : [null!]);
    const people = (await q.execute()).map((p) => ({ ...p, name: displayName({ kind: p.kind, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name }) }));
    if (wants('leaving')) {
      for (const p of people.filter((x) => x.ends_on && x.ends_on < today)) {
        add({ state: 'finish_leaving', group: 'clarify', dueOn: p.ends_on, duePrecision: 'day', proof: null, minors: false }, { key: key('leaving', p.id), kind: 'leaving', title: null, who: p.name, personId: p.id, path: `/beschaeftigte/${p.id}` });
      }
    }
    if (wants('instruction', 'qualification')) {
      let t = db.selectFrom('topic').selectAll().where('organization_id', '=', organizationId).where((eb) => eb.or([eb('ended_on', 'is', null), eb('ended_on', '>=', today)]));
      if (scope.topicId) t = t.where('id', '=', scope.topicId);
      const [topics, assigned, latest] = [
        (await t.orderBy('name').execute()).filter((x) => wants(x.kind)),
        // Through an activity that still exists, or to the person alone (D11).
        (await sql<{ person_id: string; topic_id: string; undated: boolean }>`
          select person_id, topic_id, bool_or(undated) as undated from (
            select pa.person_id, at.topic_id, false as undated from person_activity pa join activity a on a.id = pa.activity_id join activity_topic at on at.activity_id = a.id
              where pa.organization_id = ${organizationId} and (a.ended_on is null or a.ended_on >= ${today}::date)
            union all select person_id, topic_id, undated from person_topic where organization_id = ${organizationId}) x
          group by person_id, topic_id`.execute(db)).rows,
        (await sql<{ person_id: string; topic_id: string; id: string; held_on: string; held_precision: Entry['precision']; sheet_file_id: string | null; signed: boolean }>`
          select distinct on (p.person_id, t.topic_id) p.person_id, t.topic_id, i.id, i.held_on, i.held_precision, i.sheet_file_id, p.signed
          from instruction_participant p join instruction i on i.id = p.instruction_id join instruction_topic t on t.instruction_id = i.id
          where p.organization_id = ${organizationId} and p.present and i.held_on is not null
          order by p.person_id, t.topic_id, i.held_on desc, i.created_at desc, i.id desc`.execute(db)).rows,
      ];
      const own = new Map(assigned.map((a) => [key(a.person_id, a.topic_id), a]));
      const newest = new Map(latest.map((l) => [key(l.person_id, l.topic_id), l]));
      for (const p of people.filter((x) => !x.ends_on || x.ends_on >= today)) {
        for (const topic of topics) {
          const a = own.get(key(p.id, topic.id));
          if (!a && !(topic.applies_to_all && p.employment === 'employee')) continue;
          const l = newest.get(key(p.id, topic.id));
          const { rule, shown } = ruleOf(topic.id);
          const s = statusOf({
            entry: l ? { on: l.held_on, precision: l.held_precision, file: !!l.sheet_file_id, signed: l.signed } : null, rule, undated: a?.undated, startsOn: p.starts_on,
            birthDate: p.birth_date, minorsRule: topic.kind === 'instruction', needsSignature: topic.needs_signature,
          }, today);
          add(s, {
            key: `topic:${key(p.id, topic.id)}`, kind: topic.kind, title: topic.name, who: p.name, personId: p.id, topicId: topic.id, instructionId: l?.id ?? null, path: `/beschaeftigte/${p.id}`,
            entry: l ? { id: l.id, on: l.held_on, precision: l.held_precision, fileId: l.sheet_file_id } : null, rule: shown,
          });
        }
      }
    }
  }

  if (wants('inspection')) {
    let q = db.selectFrom('inspection_plan as p').innerJoin('equipment as e', 'e.id', 'p.equipment_id')
      .select(['p.id', 'p.name', 'p.needs_signature', 'p.first_due_on', 'e.id as equipment_id', 'e.name as equipment', 'e.number', sql<boolean>`(e.supervised or e.annex3)`.as('regulated')])
      .where('p.organization_id', '=', organizationId).where('e.retired_on', 'is', null).where((eb) => eb.or([eb('p.ended_on', 'is', null), eb('p.ended_on', '>=', today)]));
    if (scope.equipmentIds) q = q.where('e.id', 'in', scope.equipmentIds.length ? [...scope.equipmentIds] : [null!]);
    if (scope.planId) q = q.where('p.id', '=', scope.planId);
    const plans = await q.execute();
    const newest = new Map((await db.selectFrom('inspection').selectAll().distinctOn('plan_id').where('organization_id', '=', organizationId)
      .orderBy('plan_id').orderBy('done_on', 'desc').orderBy('created_at', 'desc').orderBy('id', 'desc').execute()).map((i) => [i.plan_id, i]));
    const defects = new Map((await db.selectFrom('inspection').select(['plan_id', 'defect']).where('organization_id', '=', organizationId).where('result', '=', 'defect').where('defect_closed_on', 'is', null)
      .orderBy('done_on').execute()).map((d) => [d.plan_id, d.defect]));
    const history = Map.groupBy(plans.some((p) => p.regulated) ? await db.selectFrom('inspection as i').innerJoin('inspection_plan as p', 'p.id', 'i.plan_id').innerJoin('equipment as e', 'e.id', 'p.equipment_id')
      .select(['i.plan_id', 'i.done_on as on', 'i.done_precision as precision', 'i.next_due_on as nextDueOn']).where('i.organization_id', '=', organizationId).where(sql<boolean>`(e.supervised or e.annex3)`)
      .orderBy('i.done_on').orderBy('i.created_at').orderBy('i.id').execute() : [], (i) => i.plan_id);
    for (const p of plans) {
      const l = newest.get(p.id);
      const { rule, shown } = ruleOf(p.id);
      const s = statusOf({
        entry: l ? { on: l.done_on, precision: l.done_precision, file: !!l.file_id, signed: l.signed, nextDueOn: l.next_due_on } : null, rule, plan: true, firstDueOn: p.first_due_on,
        needsSignature: p.needs_signature, openDefect: defects.has(p.id), counted: p.regulated && l && rule?.months ? regulatedDue(history.get(p.id)!, rule.months, p.first_due_on) : null,
      }, today);
      add(s, {
        key: key('plan', p.id), kind: 'inspection', title: p.name, who: [p.equipment, p.number].filter(Boolean).join(', '), equipmentId: p.equipment_id, planId: p.id, path: `/geraete/${p.equipment_id}`,
        entry: l ? { id: l.id, on: l.done_on, precision: l.done_precision, fileId: l.file_id } : null, rule: shown, defect: defects.get(p.id) ?? null,
      });
    }
  }

  if (wants('planned_instruction')) {
    // Also what an event called for: somebody planned it, no interval knows it.
    const passed = await db.selectFrom('instruction as i').select(['i.id', 'i.planned_for', sql<string>`(select string_agg(t.name, ', ' order by t.name) from instruction_topic it join topic t on t.id = it.topic_id where it.instruction_id = i.id)`.as('topics')])
      .where('i.organization_id', '=', organizationId).where('i.held_on', 'is', null).where('i.planned_for', '<', today).execute();
    for (const i of passed) add({ state: 'finish_instruction', group: 'clarify', dueOn: i.planned_for, duePrecision: 'day', proof: null, minors: false }, { key: key('planned', i.id), kind: 'planned_instruction', title: null, who: i.topics, instructionId: i.id, path: `/unterweisungen/${i.id}` });
  }

  if (wants('support')) {
    // Nothing to say before the business is entered for the first time.
    const [profile, l] = [
      await db.selectFrom('safety_profile').select(['organization_id', 'care_model']).where('organization_id', '=', organizationId).executeTakeFirst(),
      await db.selectFrom('care_event').selectAll().where('organization_id', '=', organizationId).where('kind', '=', 'assessment_support').orderBy('held_on', 'desc').orderBy('created_at', 'desc').orderBy('id', 'desc').limit(1).executeTakeFirst(),
    ];
    const { rule, shown } = ruleOf('support');
    // Under the alternative model the owner is trained instead (gaps.ts); this row stays only while somebody enters support.
    if (l || (profile && profile.care_model !== 'alternative')) {
      add(statusOf({ entry: l ? { on: l.held_on, precision: 'day', file: !!l.file_id, signed: false } : null, rule }, today), {
        key: 'support', kind: 'support', title: null, who: l?.provided_by ?? null, path: '/einstellungen/betreuung', entry: l ? { id: l.id, on: l.held_on, precision: 'day', fileId: l.file_id } : null, rule: shown,
      });
    }
  }

  if (wants('review')) {
    // A draft has no review day, whoever wrote one: nothing is on file yet.
    let q = db.selectFrom('assessment').select(['id', 'title', 'review_on', sql<boolean>`exists (select from assessment_version v where v.assessment_id = assessment.id and v.released_at is not null)`.as('released')]).where('organization_id', '=', organizationId).where('closed_on', 'is', null);
    if (scope.assessmentId) q = q.where('id', '=', scope.assessmentId);
    for (const a of await q.execute()) add(reviewStatus(a.released ? a.review_on : null, today), { key: key('review', a.id), kind: 'review', title: a.title, assessmentId: a.id, path: `/beurteilung/${a.id}` });
  }

  if (wants('measure')) {
    let q = db.selectFrom('measure as m').leftJoin('person as p', 'p.id', 'm.responsible_person_id')
      .select(['m.id', 'm.text', 'm.due_on', 'm.done_on', 'm.done_file_id', 'm.effective', 'm.assessment_id', 'm.responsible_name', 'm.responsible_person_id', 'p.kind', 'p.first_name', 'p.last_name', 'p.company_name',
        sql<boolean>`exists (select from measure n where n.replaces_id = m.id)`.as('replaced')])
      .where('m.organization_id', '=', organizationId).where(sql<boolean>`m.effective is distinct from true`);
    if (scope.assessmentId) q = q.where('m.assessment_id', '=', scope.assessmentId);
    for (const m of await q.execute()) {
      const s = measureStatus({ dueOn: m.due_on, doneOn: m.done_on, file: !!m.done_file_id, effective: m.effective, replaced: m.replaced }, today);
      if (!s) continue;
      const who = m.responsible_name ?? displayName({ kind: m.kind!, firstName: m.first_name, lastName: m.last_name, companyName: m.company_name });
      add(s, { key: key('measure', m.id), kind: 'measure', title: m.text, who, personId: m.responsible_person_id, measureId: m.id, assessmentId: m.assessment_id, path: `/beurteilung/massnahmen/${m.id}` });
    }
  }
  return rows.sort(order);
}

/** Groups in their order; in a group an open defect first, then by day, then what has no day. */
const rank = (r: StandingRow) => (r.group ? GROUPS.indexOf(r.group) : GROUPS.length);
const order = (a: StandingRow, b: StandingRow) =>
  rank(a) - rank(b) || Number(b.state === 'defect') - Number(a.state === 'defect') || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || (a.who ?? '').localeCompare(b.who ?? '', 'de') || a.key.localeCompare(b.key);

/** The four numbers of the overview and the mail. */
export function countGroups(rows: StandingRow[]) {
  const n = { now: 0, clarify: 0, soon: 0, filed: 0 };
  for (const r of rows) if (r.group) n[r.group]++;
  return n;
}
