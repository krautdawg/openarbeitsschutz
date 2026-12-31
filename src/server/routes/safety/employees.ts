import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { addMonthsKeepDay } from '../../../shared/dates.ts';
import { displayName } from '../../../shared/persons.ts';
import { idParams } from '../../../shared/safety/common.ts';
import { employee, employeeActivities, employeeInput, employeeLeave, employeePage, employeePatch, employeeQuery, employeeTopics, type Employee, type EmployeeRow } from '../../../shared/safety/employees.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { can, requirePermission, restrictedFields, type Actor } from '../../policy.ts';
import { assertOwn, createEmployee, openRow, own } from '../../safety/access.ts';
import { isAgent } from '../../safety/agentGate.ts';
import { standingOf } from '../../safety/standing.ts';
import { orgToday } from '../../tenant.ts';

/** People of the business (design.md §2, lane l2). */
const tags = ['employees'];
const KINDS = ['instruction', 'qualification'] as const;

const peopleOf = (db: Db, organizationId: string) => db.selectFrom('employment as e').innerJoin('person as p', 'p.id', 'e.person_id').where('e.organization_id', '=', organizationId).where('p.anonymised_at', 'is', null);
const PERSON = ['p.id', 'p.first_name', 'p.last_name', 'p.birth_date', 'p.status', 'p.updated_at as person_updated_at', 'e.kind', 'e.starts_on', 'e.ends_on', 'e.updated_at'] as const;
type Row = Awaited<ReturnType<typeof onePerson>>;
const onePerson = (db: Db, organizationId: string, id: string) => peopleOf(db, organizationId).select(PERSON).where('p.id', '=', id).executeTakeFirstOrThrow(() => notFound('Beschäftigte:r'));

/** Name, activities and how each topic stands. Whoever may change people but not read records sees neither topics nor activities. */
async function rowsOf(db: Db, actor: Actor, rows: Row[], today: string): Promise<EmployeeRow[]> {
  const personIds = rows.map((r) => r.id);
  const records = personIds.length > 0 && can(actor, 'records', 'read');
  const activities = records ? await db.selectFrom('person_activity as pa').innerJoin('activity as a', 'a.id', 'pa.activity_id').select(['pa.person_id', 'a.id', 'a.name']).where('pa.person_id', 'in', personIds).orderBy('a.name').execute() : [];
  const standing = records ? await standingOf(db, actor.organizationId, today, { kinds: KINDS, personIds }) : [];
  return rows.map((r) => ({
    personId: r.id, name: displayName({ kind: 'natural', firstName: r.first_name, lastName: r.last_name }), kind: r.kind, startsOn: r.starts_on, endsOn: r.ends_on,
    activities: activities.filter((a) => a.person_id === r.id).map(({ id, name }) => ({ id, name })), standing: standing.filter((s) => s.personId === r.id),
  }));
}

async function employeeDto(db: Db, actor: Actor, id: string): Promise<Employee> {
  const p = await onePerson(db, actor.organizationId, id);
  const today = await orgToday(db, actor.organizationId);
  const [row] = await rowsOf(db, actor, [p], today);
  const topics = can(actor, 'records', 'read') ? await db.selectFrom('person_topic').select('topic_id').where('person_id', '=', id).execute() : [];
  return {
    ...row!, topicIds: topics.map((t) => t.topic_id),
    ...(isAgent(actor) || restrictedFields(actor).has('birth_date') ? {} : { birthDate: p.birth_date }),
    underage: !!p.birth_date && addMonthsKeepDay(p.birth_date, 18 * 12) > today, archived: p.status === 'archived', version: versionOf(p.updated_at, p.person_updated_at as Date),
  };
}

/** The person and the employment, both locked, for a change. */
async function lockEmployee(tx: Db, actor: Actor, id: string) {
  const person = await own(tx, actor, 'person', id, { lock: true });
  const employment = await tx.selectFrom('employment').selectAll().where('person_id', '=', id).forUpdate().executeTakeFirst();
  if (!employment) throw notFound('Beschäftigte:r');
  if (person.status === 'archived') throw new Problem(409, 'archived', 'Diese Person ist archiviert.', 'Hol sie zuerst aus dem Archiv zurück.');
  return { person, employment };
}

export const employeesRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/employees', { schema: { tags, summary: 'Beschäftigte mit dem Stand je Thema', querystring: employeeQuery, response: { 200: employeePage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'read');
    const { q, left, activityId, topicId, cursor, limit } = req.query;
    const today = await orgToday(db, actor.organizationId);
    let people = peopleOf(db, actor.organizationId);
    people = left ? people.where('e.ends_on', '<', today) : people.where('p.status', '=', 'active').where((eb) => eb.or([eb('e.ends_on', 'is', null), eb('e.ends_on', '>=', today)]));
    if (q) people = people.where(sql<boolean>`lower(concat_ws(' ', p.first_name, p.last_name, p.first_name)) like ${`%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);
    if (activityId) people = people.where(sql<boolean>`exists (select from person_activity x where x.person_id = p.id and x.activity_id = ${activityId})`);
    if (topicId) {
      // Whom a topic reaches is decided in one place; nobody who has left is among them.
      const reached = (await standingOf(db, actor.organizationId, today, { kinds: KINDS, topicId })).map((s) => s.personId!);
      people = people.where(sql<boolean>`p.id = any(${reached}::uuid[])`);
    }
    // The cursor is the id of the last row, never a name.
    const key = sql`(lower(coalesce(p.last_name, '')), lower(coalesce(p.first_name, '')), p.id)`;
    if (cursor) people = people.where(sql<boolean>`${key} > (select lower(coalesce(l.last_name, '')), lower(coalesce(l.first_name, '')), l.id from person l where l.id::text = ${cursor} and l.organization_id = ${actor.organizationId})`);
    const rows = await people.select(PERSON).orderBy(sql`lower(coalesce(p.last_name, ''))`).orderBy(sql`lower(coalesce(p.first_name, ''))`).orderBy('p.id').limit(limit + 1).execute();
    return { items: await rowsOf(db, actor, rows.slice(0, limit), today), nextCursor: rows.length > limit ? rows[limit - 1]!.id : null };
  });

  app.post('/employees', { schema: { tags, summary: 'Beschäftigte:n anlegen oder einen Kontakt übernehmen', body: employeeInput, response: { 201: employee } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'persons', 'write');
    if (req.body.birthDate && restrictedFields(actor).has('birth_date')) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', undefined, { permission: 'persons.field.birth_date' });
    const id = await db.transaction().execute((tx) => createEmployee(tx, actor, req.body));
    reply.status(201);
    return employeeDto(db, actor, id);
  });

  app.get('/employees/:id', { schema: { tags, summary: 'Eine Person mit Tätigkeiten, Themen und Stand', params: idParams, response: { 200: employee } } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'person', req.params.id, 'records', 'read');
    const dto = await employeeDto(db, actor, req.params.id);
    setETag(reply, dto.version);
    return dto;
  });

  app.patch('/employees/:id', { schema: { tags, summary: 'Art und Tage der Beschäftigung ändern (If-Match)', params: idParams, body: employeePatch, response: { 200: employee } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'person', req.params.id, 'persons', 'write');
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const { person, employment: before } = await lockEmployee(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(before.updated_at, person.updated_at as Date));
      const diff = diffOf({ kind: before.kind, startsOn: before.starts_on, endsOn: before.ends_on } as Record<string, unknown>, b);
      if (!Object.keys(diff).length) return;
      const after = { kind: before.kind, startsOn: before.starts_on, endsOn: before.ends_on, ...b };
      await tx.updateTable('employment').set({ kind: after.kind, starts_on: after.startsOn, ends_on: after.endsOn }).where('person_id', '=', person.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'employee.updated', entityType: 'employee', entityId: person.id, personId: person.id, diff });
    });
    return employeeDto(db, actor, req.params.id);
  });

  app.put('/employees/:id/activities', { schema: { tags, summary: 'Tätigkeiten einer Person setzen (ganze Liste)', params: idParams, body: employeeActivities, response: { 200: employee } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'person', req.params.id, 'records', 'write');
    const wanted = [...new Set(req.body.activityIds)];
    await db.transaction().execute(async (tx) => {
      const { person } = await lockEmployee(tx, actor, req.params.id);
      await assertOwn(tx, actor, 'activity', wanted);
      const names = async () => (await tx.selectFrom('person_activity as pa').innerJoin('activity as a', 'a.id', 'pa.activity_id').select('a.name').where('pa.person_id', '=', person.id).orderBy('a.name').execute()).map((a) => a.name).join(', ');
      const before = await names();
      await tx.deleteFrom('person_activity').where('person_id', '=', person.id).execute();
      if (wanted.length) await tx.insertInto('person_activity').values(wanted.map((activity_id) => ({ organization_id: actor.organizationId, person_id: person.id, activity_id }))).execute();
      const after = await names();
      if (after !== before) await audit(tx, actor.organizationId, actor, { action: 'employee.activities', entityType: 'employee', entityId: person.id, personId: person.id, diff: { activities: [before, after] } });
    });
    return employeeDto(db, actor, req.params.id);
  });

  app.put('/employees/:id/topics', { schema: { tags, summary: 'Eigene Themen einer Person setzen (ganze Liste)', params: idParams, body: employeeTopics, response: { 200: employee } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'person', req.params.id, 'records', 'write');
    const wanted = [...new Set(req.body.topicIds)];
    await db.transaction().execute(async (tx) => {
      const { person } = await lockEmployee(tx, actor, req.params.id);
      await assertOwn(tx, actor, 'topic', wanted);
      const names = async () => (await tx.selectFrom('person_topic as pt').innerJoin('topic as t', 't.id', 'pt.topic_id').select('t.name').where('pt.person_id', '=', person.id).orderBy('t.name').execute()).map((t) => t.name).join(', ');
      const before = await names();
      // A topic that stays keeps its row: `undated` remembers that a list only said "yes".
      let gone = tx.deleteFrom('person_topic').where('person_id', '=', person.id);
      if (wanted.length) gone = gone.where('topic_id', 'not in', wanted);
      await gone.execute();
      if (wanted.length) await tx.insertInto('person_topic').values(wanted.map((topic_id) => ({ organization_id: actor.organizationId, person_id: person.id, topic_id }))).onConflict((oc) => oc.doNothing()).execute();
      const after = await names();
      if (after !== before) await audit(tx, actor.organizationId, actor, { action: 'employee.topics', entityType: 'employee', entityId: person.id, personId: person.id, diff: { topics: [before, after] } });
    });
    return employeeDto(db, actor, req.params.id);
  });

  app.post('/employees/:id/leave', { schema: { tags, summary: 'Austritt eintragen; liegt der Tag zurück, wird die Person archiviert', params: idParams, body: employeeLeave, response: { 200: employee } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'person', req.params.id, 'persons', 'write');
    await db.transaction().execute(async (tx) => {
      const { person, employment } = await lockEmployee(tx, actor, req.params.id);
      const { endsOn } = req.body;
      await tx.updateTable('employment').set({ ends_on: endsOn }).where('person_id', '=', person.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'employee.left', entityType: 'employee', entityId: person.id, personId: person.id, diff: { endsOn: [employment.ends_on, endsOn] } });
      // The last day still counts as employed; the records stay with the archived person.
      if (endsOn >= (await orgToday(tx, actor.organizationId))) return;
      await tx.updateTable('person').set({ status: 'archived', updated_at: new Date() }).where('id', '=', person.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'person.archived', entityType: 'person', entityId: person.id });
    });
    return employeeDto(db, actor, req.params.id);
  });
};
