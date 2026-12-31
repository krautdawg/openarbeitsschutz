import { sql, type Selectable } from 'kysely';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { UiLang } from '../../../shared/lang.ts';
import { displayName } from '../../../shared/persons.ts';
import { appointment, appointmentInput, appointmentPage, appointmentPatch, careEvent, careEventInput, careEventPage, careEventPatch, elsewhereInput, elsewhereParams, elsewhereRow, listQuery } from '../../../shared/safety/business.ts';
import { day, ELSEWHERE_KINDS, idParams } from '../../../shared/safety/common.ts';
import { FIRST_AID } from '../../../shared/safety/topics.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { AppointmentTable, CareEventTable, Db } from '../../db.ts';
import { assertIfMatch, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { msg } from '../../lang/index.ts';
import { requirePermission, type Actor } from '../../policy.ts';
import { assertHappened, own, seesPeople } from '../../safety/access.ts';
import { linkFile, unlinkFile } from '../../safety/files.ts';
import { orgToday } from '../../tenant.ts';

/** Care events, appointments and what is kept elsewhere (design.md §2, lane l1). */
const tags = ['care'];

/** Both lists run by day, newest first; the cursor is the day and the id of the last row. */
const cursorOf = (last: { on: string; id: string }) => `${last.on}_${last.id}`;
function afterCursor(cursor: string | undefined) {
  if (!cursor) return null;
  const c = z.tuple([day, z.uuid()]).safeParse(cursor.split('_'));
  if (!c.success) throw new Problem(400, 'cursor', 'Diese Seite der Liste gibt es nicht.', 'Fang die Liste von vorn an.');
  return c.data;
}

const eventFields = (e: Selectable<CareEventTable>) => ({ kind: e.kind, heldOn: e.held_on, providedBy: e.provided_by, fileId: e.file_id });
const appointmentFields = (a: Selectable<AppointmentTable>) => ({ kind: a.kind, personId: a.person_id, externalName: a.external_name, scope: a.scope, startsOn: a.starts_on, endsOn: a.ends_on, form: a.form, fileId: a.file_id });

async function careEvents(db: Db, actor: Actor, opts: { id?: string; cursor?: string; limit?: number }) {
  let q = db.selectFrom('care_event as e').leftJoin('file as f', 'f.id', 'e.file_id').selectAll('e').select('f.name as file_name').where('e.organization_id', '=', actor.organizationId);
  if (opts.id) q = q.where('e.id', '=', opts.id);
  const from = afterCursor(opts.cursor);
  if (from) q = q.where(sql<boolean>`(e.held_on, e.id) < (${from[0]}::date, ${from[1]}::uuid)`);
  const rows = await q.orderBy('e.held_on', 'desc').orderBy('e.id', 'desc').limit((opts.limit ?? 1) + 1).execute();
  return rows.map((e) => ({ id: e.id, kind: e.kind, heldOn: e.held_on, providedBy: e.provided_by, file: e.file_id ? { id: e.file_id, name: e.file_name! } : null, version: versionOf(e.updated_at) }));
}

async function appointments(db: Db, actor: Actor, lang: UiLang, opts: { id?: string; cursor?: string; limit?: number }) {
  let q = db.selectFrom('appointment as a').leftJoin('file as f', 'f.id', 'a.file_id').leftJoin('person as p', 'p.id', 'a.person_id').selectAll('a')
    .select(['f.name as file_name', 'p.kind as person_kind', 'p.first_name', 'p.last_name', 'p.company_name']).where('a.organization_id', '=', actor.organizationId);
  if (opts.id) q = q.where('a.id', '=', opts.id);
  const from = afterCursor(opts.cursor);
  if (from) q = q.where(sql<boolean>`(a.starts_on, a.id) < (${from[0]}::date, ${from[1]}::uuid)`);
  const rows = await q.orderBy('a.starts_on', 'desc').orderBy('a.id', 'desc').limit((opts.limit ?? 1) + 1).execute();
  const open = seesPeople(actor);
  return rows.map((a) => ({
    id: a.id, kind: a.kind, personId: open ? a.person_id : null, externalName: a.external_name,
    name: a.external_name ?? ((open && displayName({ kind: a.person_kind!, firstName: a.first_name, lastName: a.last_name, companyName: a.company_name })) || msg(lang, 'business.someone')),
    scope: a.scope, startsOn: a.starts_on, endsOn: a.ends_on, form: a.form, file: a.file_id ? { id: a.file_id, name: a.file_name! } : null, version: versionOf(a.updated_at),
  }));
}

const pageOf = <T extends { id: string }>(rows: T[], limit: number, on: (row: T) => string) => {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit && last ? cursorOf({ on: on(last), id: last.id }) : null };
};

/** Somebody of the staff can only be named by those who may see the staff, and not when the person has left. */
async function assertPerson(tx: Db, actor: Actor, personId: string) {
  if (!seesPeople(actor)) throw notFound('Person');
  const p = await own(tx, actor, 'person', personId, { lock: true });
  if (p.status === 'archived' || p.anonymised_at) throw new Problem(409, 'archived', 'Diese Person ist archiviert.', 'Hol sie zuerst aus dem Archiv zurück.');
}

/** Somebody of the staff named as first aider needs the course: the topic is assigned, so the due list asks for its proof. */
async function assignCourse(tx: Db, actor: Actor, kind: string, personId: string | null) {
  if (kind !== 'first_aider' || !personId) return;
  const today = await orgToday(tx, actor.organizationId);
  const topics = (await tx.selectFrom('topic').select(['id', 'name']).where('organization_id', '=', actor.organizationId).where('kind', '=', 'qualification').where((eb) => eb.or([eb('ended_on', 'is', null), eb('ended_on', '>=', today)])).execute()).filter((t) => FIRST_AID.test(t.name));
  // Two courses in the list: somebody has to say which one.
  if (topics.length !== 1) return;
  const added = await tx.insertInto('person_topic').values({ organization_id: actor.organizationId, person_id: personId, topic_id: topics[0]!.id }).onConflict((oc) => oc.doNothing()).returning('topic_id').executeTakeFirst();
  if (added) await audit(tx, actor.organizationId, actor, { action: 'employee.topics', entityType: 'employee', entityId: personId, personId, diff: { topics: [null, topics[0]!.name] } });
}

export const careRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/care-events', { schema: { tags, summary: 'Unterstützung und Begehungen, neueste zuerst', querystring: listQuery, response: { 200: careEventPage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    return pageOf(await careEvents(db, actor, req.query), req.query.limit, (e) => e.heldOn);
  });

  app.post('/care-events', { schema: { tags, summary: 'Unterstützung oder Begehung eintragen', body: careEventInput, response: { 201: careEvent } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    const created = await db.transaction().execute(async (tx) => {
      assertHappened(b.heldOn, await orgToday(tx, actor.organizationId), 'heldOn');
      if (b.fileId) await linkFile(tx, actor, 'workplace', b.fileId);
      const { id } = await tx.insertInto('care_event').values({ organization_id: actor.organizationId, kind: b.kind, held_on: b.heldOn, provided_by: b.providedBy, file_id: b.fileId }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'care_event.created', entityType: 'care_event', entityId: id, diff: { kind: [null, b.kind], heldOn: [null, b.heldOn] } });
      return (await careEvents(tx, actor, { id }))[0]!;
    });
    reply.status(201);
    return created;
  });

  app.patch('/care-events/:id', { schema: { tags, summary: 'Eintrag ändern (If-Match)', params: idParams, body: careEventPatch, response: { 200: careEvent } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    return db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'care_event', req.params.id, { lock: true });
      assertIfMatch(req, versionOf(before.updated_at));
      if (b.heldOn) assertHappened(b.heldOn, await orgToday(tx, actor.organizationId), 'heldOn');
      if (b.fileId) await linkFile(tx, actor, 'workplace', b.fileId);
      await tx.updateTable('care_event').set({ updated_at: new Date(), kind: b.kind, held_on: b.heldOn, provided_by: b.providedBy, file_id: b.fileId }).where('id', '=', before.id).execute();
      if (b.fileId !== undefined && b.fileId !== before.file_id) await unlinkFile(tx, actor.organizationId, before.file_id);
      await audit(tx, actor.organizationId, actor, { action: 'care_event.updated', entityType: 'care_event', entityId: before.id, diff: diffOf(eventFields(before), b, new Set(['providedBy'])) });
      return (await careEvents(tx, actor, { id: before.id }))[0]!;
    });
  });

  app.delete('/care-events/:id', { schema: { tags, summary: 'Eintrag löschen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    await db.transaction().execute(async (tx) => {
      const e = await own(tx, actor, 'care_event', req.params.id, { lock: true });
      await tx.deleteFrom('care_event').where('id', '=', e.id).execute();
      await unlinkFile(tx, actor.organizationId, e.file_id);
      await audit(tx, actor.organizationId, actor, { action: 'care_event.deleted', entityType: 'care_event', entityId: e.id, diff: { kind: [e.kind, null], heldOn: [e.held_on, null] } });
    });
    return reply.status(204).send(null);
  });

  app.get('/appointments', { schema: { tags, summary: 'Benannte Personen und übertragene Pflichten', querystring: listQuery, response: { 200: appointmentPage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    return pageOf(await appointments(db, actor, req.uiLang, req.query), req.query.limit, (a) => a.startsOn);
  });

  app.post('/appointments', { schema: { tags, summary: 'Person benennen oder Pflichten übertragen', body: appointmentInput, response: { 201: appointment } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    const created = await db.transaction().execute(async (tx) => {
      if (b.personId) await assertPerson(tx, actor, b.personId);
      if (b.fileId) await linkFile(tx, actor, 'workplace', b.fileId);
      const { id } = await tx.insertInto('appointment').values({
        organization_id: actor.organizationId, kind: b.kind, person_id: b.personId, external_name: b.externalName, scope: b.scope, starts_on: b.startsOn, ends_on: b.endsOn, form: b.form, file_id: b.fileId,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'appointment.created', entityType: 'appointment', entityId: id, personId: b.personId, diff: { kind: [null, b.kind], startsOn: [null, b.startsOn] } });
      await assignCourse(tx, actor, b.kind, b.personId);
      return (await appointments(tx, actor, req.uiLang, { id }))[0]!;
    });
    reply.status(201);
    return created;
  });

  app.patch('/appointments/:id', { schema: { tags, summary: 'Benennung ändern (If-Match)', params: idParams, body: appointmentPatch, response: { 200: appointment } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    return db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'appointment', req.params.id, { lock: true });
      assertIfMatch(req, versionOf(before.updated_at));
      if (b.personId && b.personId !== before.person_id) await assertPerson(tx, actor, b.personId);
      if (b.fileId) await linkFile(tx, actor, 'workplace', b.fileId);
      await tx.updateTable('appointment').set({
        updated_at: new Date(), kind: b.kind, person_id: b.personId, external_name: b.externalName, scope: b.scope, starts_on: b.startsOn, ends_on: b.endsOn, form: b.form, file_id: b.fileId,
      }).where('id', '=', before.id).execute();
      if (b.fileId !== undefined && b.fileId !== before.file_id) await unlinkFile(tx, actor.organizationId, before.file_id);
      await audit(tx, actor.organizationId, actor, { action: 'appointment.updated', entityType: 'appointment', entityId: before.id, personId: b.personId ?? before.person_id, diff: diffOf(appointmentFields(before), b, new Set(['externalName', 'scope'])) });
      await assignCourse(tx, actor, b.kind ?? before.kind, b.personId === undefined ? before.person_id : b.personId);
      return (await appointments(tx, actor, req.uiLang, { id: before.id }))[0]!;
    });
  });

  app.get('/elsewhere', { schema: { tags, summary: 'Wo andere Unterlagen liegen', response: { 200: z.array(elsewhereRow) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    const rows = await db.selectFrom('elsewhere_entry').select(['kind', 'place']).where('organization_id', '=', actor.organizationId).execute();
    return ELSEWHERE_KINDS.map((kind) => ({ kind, place: rows.find((r) => r.kind === kind)?.place ?? null }));
  });

  app.put('/elsewhere/:kind', { schema: { tags, summary: 'Ort einer Unterlage eintragen oder leeren', params: elsewhereParams, body: elsewhereInput, response: { 200: elsewhereRow } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const { kind } = req.params;
    const { place } = req.body;
    await db.transaction().execute(async (tx) => {
      const entry = { organization_id: actor.organizationId, kind };
      const before = await tx.selectFrom('elsewhere_entry').select('place').where('organization_id', '=', actor.organizationId).where('kind', '=', kind).forUpdate().executeTakeFirst();
      if ((before?.place ?? null) === place) return;
      if (place) await tx.insertInto('elsewhere_entry').values({ ...entry, place }).onConflict((oc) => oc.columns(['organization_id', 'kind']).doUpdateSet({ place })).execute();
      else await tx.deleteFrom('elsewhere_entry').where('organization_id', '=', actor.organizationId).where('kind', '=', kind).execute();
      await audit(tx, actor.organizationId, actor, { action: 'elsewhere.updated', entityType: 'elsewhere', entityId: kind, diff: { place: [before?.place ?? null, place] } });
    });
    return { kind, place };
  });
};
