import { sql } from 'kysely';
import type { ImportKind } from '../../../shared/safety/common.ts';
import type { ImportMapping } from '../../../shared/safety/imports.ts';
import { audit } from '../../audit.ts';
import type { Db } from '../../db.ts';
import { sha256Of } from '../../files/store.ts';
import { Problem } from '../../http/problem.ts';
import type { Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';
import { createEmployee, insertInterval } from '../access.ts';
import { mappingOf, PLAN_NAME, planOf, type RunRow } from './plan.ts';
import { assertColumns, guess, readTable, storable, type Columns, type TopicName } from './read.ts';

/** Storing a list as a preview, taking it over and taking that back (design.md §3.8, step 9). Each runs inside the transaction of its route. */
interface Created {
  people: string[]; employments: string[]; birthDates: string[]; activities: string[]; personActivities: [string, string][]; assignments: [string, string][]; instructions: string[]; participants: [string, string][];
  equipment: string[]; plans: string[]; intervals: string[]; inspections: string[];
}

export const topicsOf = (db: Db, organizationId: string): Promise<TopicName[]> => db.selectFrom('topic').select(['id', 'name']).where('organization_id', '=', organizationId).where('ended_on', 'is', null).orderBy('name').execute();

/** Reads the file and stores only the mapped columns. `birthDates`: whether the actor may see them. */
export async function createRun(tx: Db, actor: Actor, input: { kind: ImportKind; bytes: Buffer; fileName: string; columns?: Columns; birthDates: boolean }): Promise<string> {
  const { header, rows } = readTable(input.bytes, input.kind);
  const topics = await topicsOf(tx, actor.organizationId);
  const columns: ImportMapping['columns'] = input.columns ?? Object.fromEntries(Object.entries(guess(input.kind, header, topics)).filter(([, f]) => input.birthDates || f !== 'birthDate'));
  assertColumns(input.kind, columns, header.length, topics);
  const today = await orgToday(tx, actor.organizationId);
  const kept = rows.flatMap((r) => { const raw = storable(r.cells, columns, header.length, today); return raw ? [{ organization_id: actor.organizationId, row_no: r.line, raw }] : []; });
  const run = await tx.insertInto('import_run').values({ organization_id: actor.organizationId, kind: input.kind, file_name: input.fileName, sha256: sha256Of(input.bytes), header, mapping: JSON.stringify({ columns, answers: {} }), created_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
  if (kept.length) await tx.insertInto('import_row').values(kept.map((r) => ({ ...r, run_id: run.id }))).execute();
  await audit(tx, actor.organizationId, actor, { action: 'import.previewed', entityType: 'import', entityId: run.id, diff: { kind: [null, input.kind], rows: [null, kept.length] } });
  return run.id;
}

const PEOPLE_NAMES = ['name', 'firstName', 'lastName'];
/** Maps the stored columns anew. What was dropped while reading is not there any more. */
export async function remap(tx: Db, actor: Actor, run: RunRow, columns: Columns) {
  const before = mappingOf(run);
  assertColumns(run.kind, columns, run.header.length, await topicsOf(tx, actor.organizationId));
  // A birth date may be stored as "18+", which is nothing any other field can read.
  if (Object.entries(columns).some(([i, f]) => !before.columns[i] || (before.columns[i] === 'birthDate' && f !== 'birthDate'))) throw new Problem(422, 'column-dropped', 'Diese Spalte ist nicht mehr da.', 'Was nicht zugeordnet ist, speichern wir nicht. Lies die Datei noch einmal ein, und ordne die Spalte dabei zu.');
  const today = await orgToday(tx, actor.organizationId);
  for (const r of await tx.selectFrom('import_row').selectAll().where('run_id', '=', run.id).execute()) {
    const raw = storable(r.raw ?? [], columns, run.header.length, today);
    if (!raw) await tx.deleteFrom('import_row').where('run_id', '=', run.id).where('row_no', '=', r.row_no).execute();
    else if (JSON.stringify(raw) !== JSON.stringify(r.raw)) await tx.updateTable('import_row').set({ raw }).where('run_id', '=', run.id).where('row_no', '=', r.row_no).execute();
  }
  // Other names, other questions.
  const names = (c: Columns) => JSON.stringify(Object.entries(c).filter(([, f]) => PEOPLE_NAMES.includes(f)));
  await tx.updateTable('import_run').set({ mapping: JSON.stringify({ columns, answers: names(columns) === names(before.columns) ? before.answers : {} }) }).where('id', '=', run.id).execute();
  await audit(tx, actor.organizationId, actor, { action: 'import.updated', entityType: 'import', entityId: run.id });
}

export async function commitRun(tx: Db, actor: Actor, run: RunRow, expected: string) {
  // Two lists at once would both see a person as new.
  await sql`select pg_advisory_xact_lock(hashtext(${`safety-import:${run.organization_id}`}))`.execute(tx);
  const today = await orgToday(tx, run.organization_id);
  const plan = await planOf(tx, run, today);
  if (plan.checksum !== expected) throw new Problem(409, 'import-changed', 'Die Vorschau ist nicht mehr aktuell.', 'Inzwischen hat sich etwas geändert. Lade die Seite neu, und prüfe die Vorschau noch einmal.');
  if (plan.questions) throw new Problem(409, 'import-open', 'Es sind noch Fragen offen.', 'Beantworte bei jeder Person, ob sie dieselbe ist. Dann kannst Du die Liste übernehmen.');
  const own = { organization_id: run.organization_id };
  const made: Created = { people: [], employments: [], birthDates: [], activities: [], personActivities: [], assignments: [], instructions: [], participants: [], equipment: [], plans: [], intervals: [], inspections: [] };

  for (const name of plan.activities) made.activities.push((await tx.insertInto('activity').values({ ...own, name }).returning('id').executeTakeFirstOrThrow()).id);
  const activities = new Map((await tx.selectFrom('activity').select(['id', 'name']).where('organization_id', '=', run.organization_id).execute()).map((a) => [a.name.trim().toLowerCase().replace(/\s+/g, ' '), a.id]));
  const persons = new Map<number, string>();
  for (const p of plan.people) {
    const activity = p.activity && activities.get(p.activity.trim().toLowerCase().replace(/\s+/g, ' '));
    let id = p.personId;
    if (p.employ) {
      id = await createEmployee(tx, actor, { personId: p.personId ?? undefined, firstName: p.first ?? undefined, lastName: p.last, kind: 'employee', startsOn: p.startsOn, birthDate: p.birthDate, activityIds: activity ? [activity] : [] });
      made.employments.push(id);
      if (!p.personId) made.people.push(id);
      else if (p.birthDate) made.birthDates.push(id);
    } else if (activity) await tx.insertInto('person_activity').values({ ...own, person_id: id!, activity_id: activity }).execute();
    if (activity) made.personActivities.push([id!, activity]);
    persons.set(p.rowNo, id!);
    for (const a of p.assign) made.assignments.push([id!, a.topicId]);
    if (p.assign.length) await tx.insertInto('person_topic').values(p.assign.map((a) => ({ ...own, person_id: id!, topic_id: a.topicId, undated: a.undated }))).execute();
  }
  for (const i of plan.instructions) {
    const { id } = await tx.insertInto('instruction').values({ ...own, kind: i.kind, held_on: i.day.on, held_precision: i.day.precision }).returning('id').executeTakeFirstOrThrow();
    await tx.insertInto('instruction_topic').values({ ...own, instruction_id: id, topic_id: i.topicId }).execute();
    await tx.insertInto('instruction_participant').values(i.rows.map((row) => ({ ...own, instruction_id: id, person_id: persons.get(row)!, present: true }))).execute();
    made.instructions.push(id);
    for (const row of i.rows) made.participants.push([id, persons.get(row)!]);
  }
  for (const e of plan.equipment) {
    let id = e.equipmentId;
    if (!id) made.equipment.push(id = (await tx.insertInto('equipment').values({ ...own, number: e.number, name: e.name, location: e.location }).returning('id').executeTakeFirstOrThrow()).id);
    let planId = e.planId;
    if (e.plan) made.plans.push(planId = (await tx.insertInto('inspection_plan').values({ ...own, equipment_id: id, name: PLAN_NAME, first_due_on: e.firstDueOn }).returning('id').executeTakeFirstOrThrow()).id);
    if (e.months) made.intervals.push((await insertInterval(tx, actor, { planId: planId! }, { validFrom: today, months: e.months, basis: 'own', reason: 'aus der eigenen Liste übernommen' })).id);
    if (e.inspection) {
      const { on, precision, defect, inspector, nextDueOn } = e.inspection;
      made.inspections.push((await tx.insertInto('inspection').values({ ...own, plan_id: planId!, done_on: on, done_precision: precision, result: defect ? 'defect' : 'ok', defect, inspector_name: inspector, next_due_on: nextDueOn }).returning('id').executeTakeFirstOrThrow()).id);
    }
  }
  // The list is not kept: neither its cells nor the headings of columns nobody took over.
  const { columns } = mappingOf(run);
  await tx.updateTable('import_row').set({ raw: null }).where('run_id', '=', run.id).execute();
  await tx.updateTable('import_run').set({ state: 'done', committed_at: sql<Date>`now()`, header: run.header.map((h, i) => (columns[i] ? h : '')), created: JSON.stringify(made), mapping: JSON.stringify({ columns, answers: {}, creates: plan.creates }) }).where('id', '=', run.id).execute();
  await audit(tx, run.organization_id, actor, { action: 'import.committed', entityType: 'import', entityId: run.id, diff: Object.fromEntries(Object.entries(plan.creates).map(([k, n]) => [k, [null, n]])) });
}

const used = (detail: string) => new Problem(409, 'import-used', 'Mit dieser Liste wurde schon weitergearbeitet.', detail);

/** Deletes exactly the rows of the run. Everything that would go with them unseen is checked first, the rest by the foreign keys. */
export async function undoRun(tx: Db, actor: Actor, run: RunRow) {
  const c = run.created as unknown as Created;
  const ids = (list: string[]) => sql`any(${list}::uuid[])`;
  const pairs = (list: [string, string][]) => sql`select * from unnest(${list.map((x) => x[0])}::uuid[], ${list.map((x) => x[1])}::uuid[])`;
  const first = async (q: ReturnType<typeof sql<{ name: string }>>) => (await q.execute(tx)).rows[0]?.name;
  await sql`select id from instruction where id = ${ids(c.instructions)} for update`.execute(tx);
  await sql`select id from inspection where id = ${ids(c.inspections)} for update`.execute(tx);
  await sql`select id from inspection_plan where id = ${ids(c.plans)} for update`.execute(tx);
  await sql`select id from activity where id = ${ids(c.activities)} for update`.execute(tx);
  await sql`select id from person where id = ${ids(c.people)} for update`.execute(tx);

  const proof = await first(sql<{ name: string }>`select t.name from instruction i join instruction_topic x on x.instruction_id = i.id join topic t on t.id = x.topic_id where i.id = ${ids(c.instructions)} and i.sheet_file_id is not null
    union all select e.name from inspection i join inspection_plan p on p.id = i.plan_id join equipment e on e.id = p.equipment_id where i.id = ${ids(c.inspections)} and i.file_id is not null limit 1`);
  if (proof) throw used(`Bei „${proof}“ ist schon ein Nachweis abgelegt. Nimm ihn zuerst ab.`);
  const closed = await first(sql<{ name: string }>`select e.name from inspection i join inspection_plan p on p.id = i.plan_id join equipment e on e.id = p.equipment_id where i.id = ${ids(c.inspections)} and i.defect_closed_on is not null limit 1`);
  if (closed) throw used(`Bei „${closed}“ ist schon ein Mangel als behoben eingetragen.`);
  // These would go silently with the row they belong to.
  const later = await first(sql<{ name: string }>`select e.name from interval_rule r join inspection_plan p on p.id = r.plan_id join equipment e on e.id = p.equipment_id where p.id = ${ids(c.plans)} and r.id <> all(${c.intervals}::uuid[])
    union all select a.name from activity_topic x join activity a on a.id = x.activity_id where a.id = ${ids(c.activities)}
    union all select t.name from instruction_participant x join instruction_topic y on y.instruction_id = x.instruction_id join topic t on t.id = y.topic_id where x.instruction_id = ${ids(c.instructions)} and (x.instruction_id, x.person_id) not in (${pairs(c.participants)}) limit 1`);
  if (later) throw used(`Bei „${later}“ wurde danach noch etwas eingetragen.`);
  const kept = await first(sql<{ name: string }>`select concat_ws(' ', first_name, last_name) as name from person where id = ${ids(c.people)} and legal_hold_reason is not null limit 1`);
  if (kept) throw used(`Zu „${kept}“ ist festgehalten, dass nichts gelöscht werden darf.`);
  // What somebody corrected since then would be gone without a trace.
  const since = sql`(select committed_at from import_run where id = ${run.id})`;
  const changed = await first(sql<{ name: string }>`select concat_ws(' ', first_name, last_name) as name from person where id = ${ids([...c.people, ...c.birthDates])} and updated_at > ${since}
    union all select concat_ws(' ', p.first_name, p.last_name) from employment e join person p on p.id = e.person_id where e.person_id = ${ids(c.employments)} and e.updated_at > ${since}
    union all select name from equipment where id = ${ids(c.equipment)} and updated_at > ${since}
    union all select e.name from inspection_plan p join equipment e on e.id = p.equipment_id where p.id = ${ids(c.plans)} and p.updated_at > ${since}
    union all select name from activity where id = ${ids(c.activities)} and updated_at > ${since} limit 1`);
  if (changed) throw used(`„${changed}“ wurde seitdem geändert.`);

  await sql`savepoint undo_import`.execute(tx);
  try {
    await sql`delete from instruction where id = ${ids(c.instructions)}`.execute(tx);
    await sql`delete from person_topic where (person_id, topic_id) in (${pairs(c.assignments)})`.execute(tx);
    await sql`delete from person_activity where (person_id, activity_id) in (${pairs(c.personActivities)})`.execute(tx);
    await sql`delete from employment where person_id = ${ids(c.employments)}`.execute(tx);
    await sql`update person set birth_date = null where id = ${ids(c.birthDates)}`.execute(tx);
    await sql`delete from interval_rule where id = ${ids(c.intervals)}`.execute(tx);
    for (const [table, list] of [['inspection', c.inspections], ['inspection_plan', c.plans], ['equipment', c.equipment], ['activity', c.activities], ['person', c.people]] as const) await sql`delete from ${sql.table(table)} where id = ${ids(list)}`.execute(tx);
  } catch (e) {
    const { code, detail } = e as { code?: string; detail?: string };
    if (code !== '23503') throw e;
    // "Key (id)=(…) is still referenced from table …": the row in the way has a name.
    await sql`rollback to savepoint undo_import`.execute(tx);
    const id = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(detail ?? '')?.[0];
    const name = id && await first(sql<{ name: string }>`select concat_ws(' ', first_name, last_name) as name from person where id = ${id} union all select name from equipment where id = ${id} union all select name from activity where id = ${id} union all select e.name from inspection_plan p join equipment e on e.id = p.equipment_id where p.id = ${id} limit 1`);
    throw used(name ? `Zu „${name}“ gehört inzwischen ein weiterer Eintrag.` : 'Zu einem Eintrag der Liste gehört inzwischen ein weiterer.');
  }
  // A person who is gone cannot be erased later, so the names leave the log now (as in gdpr/service.ts).
  await sql`select set_config('ov.scrub', 'on', true)`.execute(tx);
  await sql`update audit_event set diff = null where organization_id = ${run.organization_id} and diff is not null and (person_id = ${ids(c.people)} or entity_id = any(${c.people}::text[]))`.execute(tx);
  await sql`select set_config('ov.scrub', 'off', true)`.execute(tx);
  await tx.updateTable('import_run').set({ state: 'undone', created: '{}' }).where('id', '=', run.id).execute();
  await audit(tx, run.organization_id, actor, { action: 'import.undone', entityType: 'import', entityId: run.id });
}
