import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { idParams } from '../../../shared/safety/common.ts';
import { measure, measureCheck, measureDone, measureInput, measurePage, measurePatch, measureQuery, measureReopen } from '../../../shared/safety/measures.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { requirePermission, type Actor } from '../../policy.ts';
import { assertHappened, openRow, own, seesPeople } from '../../safety/access.ts';
import { field, measureDto, measureFor, measureList } from '../../safety/assessments.ts';
import { linkFile, unlinkFile } from '../../safety/files.ts';
import { orgToday } from '../../tenant.ts';

/** Measures: planned, done, effective (design.md §2, lane l4). */
const tags = ['measures'];

const isDone = () => new Problem(409, 'measure-done', 'Diese Maßnahme ist schon erledigt.', 'Öffne sie wieder, wenn der Eintrag nicht stimmt.');

/** The hazard belongs to that assessment, and only a measure that did not work is followed up, once. */
async function assertLinks(tx: Db, actor: Actor, m: { assessmentId: string | null; hazardKey: string | null; replacesId: string | null }, id?: string) {
  if (m.assessmentId) await own(tx, actor, 'assessment', m.assessmentId, { lock: true });
  if (m.assessmentId && m.hazardKey && !(await tx.selectFrom('hazard as h').innerJoin('assessment_version as v', 'v.id', 'h.version_id').select('h.id').where('v.assessment_id', '=', m.assessmentId).where('h.key', '=', m.hazardKey).executeTakeFirst())) {
    throw field('measure-hazard', 'Diese Gefährdung steht nicht in der Beurteilung.', 'hazardKey', 'Bitte eine Gefährdung dieser Beurteilung wählen.');
  }
  if (!m.replacesId) return;
  const old = await own(tx, actor, 'measure', m.replacesId, { lock: true });
  if (old.effective !== false || old.assessment_id !== m.assessmentId) throw field('measure-replaces', 'Diese Maßnahme lässt sich nicht ablösen.', 'replacesId', 'Bitte eine Maßnahme derselben Beurteilung wählen, die nicht gewirkt hat.');
  if (await tx.selectFrom('measure').select('id').where('replaces_id', '=', old.id).where('id', 'is distinct from', id ?? null).executeTakeFirst()) throw replaced();
}
const replaced = () => new Problem(409, 'measure-replaced', 'Diese Maßnahme ist schon abgelöst.', 'Arbeite an der Maßnahme weiter, die ihr folgt.');

async function assertPerson(tx: Db, actor: Actor, id: string | null) {
  if (!id) return;
  if (!seesPeople(actor)) throw notFound('Person');
  const p = await own(tx, actor, 'person', id, { lock: true });
  if (p.status === 'archived' || p.anonymised_at) throw field('measure-person', 'Diese Person ist archiviert.', 'responsiblePersonId', 'Bitte eine andere Person wählen.');
}

export const measuresRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/measures', { schema: { tags, summary: 'Maßnahmen, nach Fälligkeit', querystring: measureQuery, response: { 200: measurePage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    const page = await measureList(db, actor.organizationId, req.query);
    return { ...page, items: page.items.map(measureFor(actor, req.uiLang)) };
  });

  app.post('/measures', { schema: { tags, summary: 'Maßnahme anlegen', body: measureInput, response: { 201: measure } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    const dto = await db.transaction().execute(async (tx) => {
      await assertLinks(tx, actor, b);
      await assertPerson(tx, actor, b.responsiblePersonId);
      const { id } = await tx.insertInto('measure').values({
        organization_id: actor.organizationId, assessment_id: b.assessmentId, hazard_key: b.hazardKey, replaces_id: b.replacesId, text: b.text, level: b.level,
        responsible_person_id: b.responsiblePersonId, responsible_name: b.responsibleName, due_on: b.dueOn,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'measure.created', entityType: 'measure', entityId: id, personId: b.responsiblePersonId, diff: { text: [null, b.text], dueOn: [null, b.dueOn], replacesId: [null, b.replacesId] } });
      return measureFor(actor, req.uiLang)(await measureDto(tx, actor.organizationId, id));
    });
    reply.status(201);
    return dto;
  });

  app.patch('/measures/:id', { schema: { tags, summary: 'Offene Maßnahme ändern (If-Match)', params: idParams, body: measurePatch, response: { 200: measure } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'measure', req.params.id, 'workplace', 'write');
    const b = req.body;
    return db.transaction().execute(async (tx) => {
      const m = await own(tx, actor, 'measure', req.params.id, { lock: true });
      if (m.done_on) throw isDone();
      assertIfMatch(req, versionOf(m.updated_at as Date));
      if (b.assessmentId !== undefined || b.hazardKey !== undefined || b.replacesId !== undefined) {
        await assertLinks(tx, actor, { assessmentId: m.assessment_id, hazardKey: m.hazard_key, replacesId: m.replaces_id, ...b }, m.id);
      }
      if (b.responsiblePersonId !== m.responsible_person_id) await assertPerson(tx, actor, b.responsiblePersonId ?? null);
      await tx.updateTable('measure').set({
        assessment_id: b.assessmentId, hazard_key: b.hazardKey, replaces_id: b.replacesId, text: b.text, level: b.level, responsible_person_id: b.responsiblePersonId, responsible_name: b.responsibleName, due_on: b.dueOn, updated_at: new Date(),
      }).where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'measure.updated', entityType: 'measure', entityId: m.id, personId: m.responsible_person_id, diff: diffOf({ text: m.text, level: m.level, dueOn: m.due_on }, { text: b.text, level: b.level, dueOn: b.dueOn }) });
      return measureFor(actor, req.uiLang)(await measureDto(tx, actor.organizationId, m.id));
    });
  });

  app.delete('/measures/:id', { schema: { tags, summary: 'Offene Maßnahme löschen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'measure', req.params.id, 'workplace', 'write');
    await db.transaction().execute(async (tx) => {
      const m = await own(tx, actor, 'measure', req.params.id, { lock: true });
      if (m.done_on) throw isDone();
      await tx.deleteFrom('measure').where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'measure.deleted', entityType: 'measure', entityId: m.id, personId: m.responsible_person_id, diff: { text: [m.text, null], dueOn: [m.due_on, null] } });
    });
    reply.status(204);
    return null;
  });

  app.post('/measures/:id/done', { schema: { tags, summary: 'Maßnahme als erledigt eintragen; ohne Beleg eingetragen, lässt er sich so nachreichen', params: idParams, body: measureDone, response: { 200: measure } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'measure', req.params.id, 'workplace', 'write');
    const { doneOn, fileId } = req.body;
    return db.transaction().execute(async (tx) => {
      const m = await own(tx, actor, 'measure', req.params.id, { lock: true });
      if (m.done_on && (m.done_file_id || m.effective !== null)) throw isDone();
      assertHappened(doneOn, await orgToday(tx, actor.organizationId), 'doneOn');
      if (fileId) await linkFile(tx, actor, 'workplace', fileId);
      await tx.updateTable('measure').set({ done_on: doneOn, done_file_id: fileId }).where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'measure.done', entityType: 'measure', entityId: m.id, personId: m.responsible_person_id, diff: diffOf({ doneOn: m.done_on, fileId: m.done_file_id }, { doneOn, fileId }) });
      return measureFor(actor, req.uiLang)(await measureDto(tx, actor.organizationId, m.id));
    });
  });

  app.post('/measures/:id/check', { schema: { tags, summary: 'Wirksamkeit eintragen', params: idParams, body: measureCheck, response: { 200: measure } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'measure', req.params.id, 'workplace', 'write');
    const { checkedOn, checkedBy, effective, note } = req.body;
    return db.transaction().execute(async (tx) => {
      const m = await own(tx, actor, 'measure', req.params.id, { lock: true });
      if (m.effective !== null) throw new Problem(409, 'measure-checked', 'Die Wirksamkeit ist schon eingetragen.', 'Öffne die Maßnahme wieder, wenn der Eintrag nicht stimmt.');
      assertHappened(checkedOn, await orgToday(tx, actor.organizationId), 'checkedOn');
      await tx.updateTable('measure').set({ checked_on: checkedOn, checked_by: checkedBy, effective, check_note: note }).where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'measure.checked', entityType: 'measure', entityId: m.id, personId: m.responsible_person_id, diff: { checkedOn: [null, checkedOn], effective: [null, effective], note: [null, note] } });
      return measureFor(actor, req.uiLang)(await measureDto(tx, actor.organizationId, m.id));
    });
  });

  app.post('/measures/:id/reopen', { schema: { tags, summary: 'Maßnahme wieder öffnen, mit Begründung', params: idParams, body: measureReopen, response: { 200: measure } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'measure', req.params.id, 'workplace', 'write');
    return db.transaction().execute(async (tx) => {
      const m = await own(tx, actor, 'measure', req.params.id, { lock: true });
      if (!m.done_on) throw new Problem(409, 'measure-open', 'Diese Maßnahme ist noch offen.');
      if (await tx.selectFrom('measure').select('id').where('replaces_id', '=', m.id).executeTakeFirst()) throw replaced();
      await tx.updateTable('measure').set({ done_on: null, done_file_id: null, checked_on: null, checked_by: null, effective: null, check_note: null }).where('id', '=', m.id).execute();
      await unlinkFile(tx, actor.organizationId, m.done_file_id);
      await audit(tx, actor.organizationId, actor, { action: 'measure.reopened', entityType: 'measure', entityId: m.id, personId: m.responsible_person_id, diff: { doneOn: [m.done_on, null], checkedOn: [m.checked_on, null], effective: [m.effective, null], reason: [null, req.body.reason] } });
      return measureFor(actor, req.uiLang)(await measureDto(tx, actor.organizationId, m.id));
    });
  });
};
