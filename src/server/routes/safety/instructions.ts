import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { idParams } from '../../../shared/safety/common.ts';
import { holdInput, instruction, instructionInput, instructionPage, instructionPatch, instructionProof, instructionProofs, instructionQuery, instructionRow, proofRemoval, qualificationInput } from '../../../shared/safety/instructions.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { Problem } from '../../http/problem.ts';
import { sendFile } from '../../http/upload.ts';
import { instructionSheet } from '../../pdf/safety/instructionSheet.ts';
import { requirePermission, requireStepUp } from '../../policy.ts';
import { assertHappened, assertOwn, openRow, own } from '../../safety/access.ts';
import { isAgent } from '../../safety/agentGate.ts';
import { assertOpen, assertStaff, assertSubstances, attachProof, instructionDto, instructionRows, removeProof, setPeople, setTopics } from '../../safety/instructions.ts';
import { refusalOf } from '../../safety/refusals.ts';
import { standingOf } from '../../safety/standing.ts';
import { orgToday } from '../../tenant.ts';

/** Instructions from plan to proof, and certificates (design.md §2 and §3.4, lane l2). */
const tags = ['instructions'];

export const instructionsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/instructions', { schema: { tags, summary: 'Unterweisungen und Bescheinigungen, neueste zuerst', querystring: instructionQuery, response: { 200: instructionPage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'read');
    const { held, personId, topicId, cursor, limit } = req.query;
    let q = db.selectFrom('instruction as i').select('i.id').where('i.organization_id', '=', actor.organizationId);
    if (held !== undefined) q = q.where('i.held_on', held ? 'is not' : 'is', null);
    if (personId) q = q.where(sql<boolean>`exists (select from instruction_participant x where x.instruction_id = i.id and x.person_id = ${personId})`);
    if (topicId) q = q.where(sql<boolean>`exists (select from instruction_topic x where x.instruction_id = i.id and x.topic_id = ${topicId})`);
    if (cursor) q = q.where(sql<boolean>`(coalesce(i.held_on, i.planned_for), i.id) < (select coalesce(l.held_on, l.planned_for), l.id from instruction l where l.id::text = ${cursor} and l.organization_id = ${actor.organizationId})`);
    const ids = (await q.orderBy(sql`coalesce(i.held_on, i.planned_for)`, 'desc').orderBy('i.id', 'desc').limit(limit + 1).execute()).map((r) => r.id);
    return { items: await instructionRows(db, actor.organizationId, ids.slice(0, limit)), nextCursor: ids.length > limit ? ids[limit - 1]! : null };
  });

  app.post('/instructions', { schema: { tags, summary: 'Unterweisung planen', body: instructionInput, response: { 201: instruction } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      await assertOwn(tx, actor, 'topic', b.topicIds);
      const people = [...b.personIds];
      if (b.absentFrom) {
        const from = await own(tx, actor, 'instruction', b.absentFrom);
        // Whoever has left meanwhile does not come to the second date.
        const today = await orgToday(tx, actor.organizationId);
        const missed = await tx.selectFrom('instruction_participant as x').innerJoin('person as p', 'p.id', 'x.person_id').innerJoin('employment as e', 'e.person_id', 'p.id').select('p.id')
          .where('x.instruction_id', '=', from.id).where('x.present', 'is', false).where('p.status', '=', 'active').where((eb) => eb.or([eb('e.ends_on', 'is', null), eb('e.ends_on', '>=', today)])).execute();
        people.push(...missed.map((p) => p.id));
      }
      const row = await tx.insertInto('instruction').values({ organization_id: actor.organizationId, kind: 'instruction', planned_for: b.plannedFor, occasion: b.occasion, content: b.content, conducted_by: b.conductedBy, via_agent: isAgent(actor) }).returning(['id', 'held_on']).executeTakeFirstOrThrow();
      await setTopics(tx, actor.organizationId, row.id, b.topicIds);
      await setPeople(tx, actor, row, people);
      await audit(tx, actor.organizationId, actor, { action: 'instruction.created', entityType: 'instruction', entityId: row.id, diff: { plannedFor: [null, b.plannedFor], people: [null, new Set(people).size] } });
      return row.id;
    });
    reply.status(201);
    return instructionDto(db, actor.organizationId, id);
  });

  app.get('/instructions/:id', { schema: { tags, summary: 'Eine Unterweisung mit Personen, Themen und Nachweis', params: idParams, response: { 200: instruction } } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'instruction', req.params.id, 'records', 'read');
    const dto = await instructionDto(db, actor.organizationId, req.params.id);
    setETag(reply, dto.version);
    return dto;
  });

  app.patch('/instructions/:id', { schema: { tags, summary: 'Geplante Unterweisung ändern (If-Match)', params: idParams, body: instructionPatch, response: { 200: instruction } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'instruction', req.params.id, 'records', 'write');
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const row = await own(tx, actor, 'instruction', req.params.id, { lock: true });
      // An agent plans, it never touches what has taken place.
      if (row.held_on && isAgent(actor)) throw new Problem(409, 'instruction-held', 'Die Unterweisung ist schon durchgeführt.', 'Ab jetzt ändert sie nur ein Mensch.');
      assertIfMatch(req, versionOf(row.updated_at));
      assertOpen(row);
      // What was held keeps what holding it asked for.
      if (row.held_on && (b.conductedBy === null || b.occasion === null)) throw new Problem(422, 'instruction-held', 'Bei einer durchgeführten Unterweisung bleiben Anlass und unterweisende Person eingetragen.');
      if (b.topicIds) {
        await assertOwn(tx, actor, 'topic', b.topicIds);
        await setTopics(tx, actor.organizationId, row.id, b.topicIds);
      }
      if (b.personIds) await setPeople(tx, actor, row, b.personIds);
      const after = { plannedFor: row.planned_for, occasion: row.occasion, content: row.content, conductedBy: row.conducted_by, ...b };
      if (row.held_on) await assertSubstances(tx, row.id, { oral: row.oral, content: after.content });
      // Also without a changed field: the new version tells others that topics or people changed.
      await tx.updateTable('instruction').set({ planned_for: after.plannedFor, occasion: after.occasion, content: after.content, conducted_by: after.conductedBy, via_agent: row.via_agent || isAgent(actor) }).where('id', '=', row.id).execute();
      const diff = diffOf({ plannedFor: row.planned_for, occasion: row.occasion } as Record<string, unknown>, { plannedFor: b.plannedFor, occasion: b.occasion });
      await audit(tx, actor.organizationId, actor, { action: 'instruction.updated', entityType: 'instruction', entityId: row.id, diff: { ...diff, fields: [null, Object.keys(b).join(', ')] } });
    });
    return instructionDto(db, actor.organizationId, req.params.id);
  });

  app.delete('/instructions/:id', { schema: { tags, summary: 'Unterweisung ohne Nachweis löschen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'instruction', req.params.id, 'records', 'write');
    await db.transaction().execute(async (tx) => {
      const row = await own(tx, actor, 'instruction', req.params.id, { lock: true });
      if (row.sheet_file_id) throw refusalOf('proof_fixed')!;
      await tx.deleteFrom('instruction').where('id', '=', row.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'instruction.deleted', entityType: 'instruction', entityId: row.id, diff: { plannedFor: [row.planned_for, null], heldOn: [row.held_on, null] } });
    });
    return reply.status(204).send(null);
  });

  app.post('/instructions/:id/hold', { schema: { tags, summary: 'Unterweisung als durchgeführt eintragen, mit Anwesenheit', params: idParams, body: holdInput, response: { 200: instruction } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'instruction', req.params.id, 'records', 'write');
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const row = await own(tx, actor, 'instruction', req.params.id, { lock: true });
      assertOpen(row);
      assertHappened(b.heldOn, await orgToday(tx, actor.organizationId), 'heldOn');
      if (!b.presentIds.length) throw new Problem(422, 'nobody-present', 'Es war niemand dabei.', undefined, { errors: [{ field: 'presentIds', message: 'Bitte mindestens eine Person anhaken. Fand die Unterweisung nicht statt, ändere den Tag oder sage sie ab.' }] });
      await assertSubstances(tx, row.id, b);
      const there = (await tx.selectFrom('instruction_participant').select('person_id').where('instruction_id', '=', row.id).execute()).map((p) => p.person_id);
      // Somebody who was not planned but came along counts as well.
      const extra = await assertStaff(tx, actor, b.presentIds.filter((id) => !there.includes(id)), 'presentIds');
      // A list that only named the month: correcting the rest of the entry makes no day out of its last one.
      await tx.updateTable('instruction').set({ held_on: b.heldOn, held_precision: b.heldOn === row.held_on ? row.held_precision : 'day', occasion: b.occasion, conducted_by: b.conductedBy, content: b.content, oral: b.oral }).where('id', '=', row.id).execute();
      await tx.updateTable('instruction_participant').set({ present: sql<boolean>`person_id = any(${b.presentIds}::uuid[])` }).where('instruction_id', '=', row.id).execute();
      if (extra.length) await tx.insertInto('instruction_participant').values(extra.map((person_id) => ({ organization_id: actor.organizationId, instruction_id: row.id, person_id, present: true }))).execute();
      await audit(tx, actor.organizationId, actor, { action: 'instruction.held', entityType: 'instruction', entityId: row.id, diff: { heldOn: [row.held_on, b.heldOn], present: [null, new Set(b.presentIds).size], people: [null, there.length + extra.length] } });
    });
    return instructionDto(db, actor.organizationId, req.params.id);
  });

  app.get('/instructions/:id/sheet.pdf', { schema: { tags, summary: 'Liste zum Unterschreiben als PDF', params: idParams } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'instruction', req.params.id, 'records', 'read');
    const i = await instructionDto(db, actor.organizationId, req.params.id);
    if (i.kind === 'qualification') throw new Problem(409, 'certificate-sheet', 'Zu einer Bescheinigung gibt es keine Liste.');
    const org = await db.selectFrom('organization').select(['name', 'is_demo']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const pdf = await instructionSheet({
      business: org.name, day: i.heldOn ?? i.plannedFor, occasion: i.occasion, conductedBy: i.conductedBy, topics: i.topics.map((t) => t.name), content: i.content,
      // Afterwards nobody signs who was not there.
      people: i.participants.filter((p) => p.present !== false).map((p) => p.name), oral: !i.heldOn || i.oral, demo: config.demoMode || org.is_demo,
    });
    return sendFile(reply, { name: `Unterweisung ${i.heldOn ?? i.plannedFor}.pdf`, mime_type: 'application/pdf' }, pdf, true);
  });

  app.put('/instructions/:id/proof', { schema: { tags, summary: 'Unterschriebene Liste ablegen und gesehene Unterschriften abhaken', params: idParams, body: instructionProof, response: { 200: instruction } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'instruction', req.params.id, 'records', 'write');
    const signed = [...new Set(req.body.signedPersonIds)];
    await db.transaction().execute(async (tx) => {
      const row = await own(tx, actor, 'instruction', req.params.id, { lock: true });
      await attachProof(tx, actor, row, req.body.fileId);
      const people = await tx.selectFrom('instruction_participant').select(['person_id', 'present', 'signed']).where('instruction_id', '=', row.id).execute();
      if (signed.some((id) => !people.some((p) => p.person_id === id && p.present))) throw refusalOf('participant_signed')!;
      const before = people.filter((p) => p.signed).length;
      const changed = people.filter((p) => p.signed !== signed.includes(p.person_id));
      if (!changed.length) return;
      await tx.updateTable('instruction_participant').set({ signed: sql<boolean>`person_id = any(${signed}::uuid[])` }).where('instruction_id', '=', row.id).execute();
      // The new version tells others that the ticks changed.
      await tx.updateTable('instruction').set({ updated_at: new Date() }).where('id', '=', row.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'instruction.updated', entityType: 'instruction', entityId: row.id, diff: { signed: [before, signed.length] } });
    });
    return instructionDto(db, actor.organizationId, req.params.id);
  });

  app.delete('/instructions/:id/proof', { schema: { tags, summary: 'Nachweis abnehmen, mit Begründung', params: idParams, body: proofRemoval, response: { 200: instruction } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'instruction', req.params.id, 'records', 'write');
    requireStepUp(actor);
    await db.transaction().execute(async (tx) => removeProof(tx, actor, await own(tx, actor, 'instruction', req.params.id, { lock: true }), req.body.reason));
    return instructionDto(db, actor.organizationId, req.params.id);
  });

  app.post('/instructions/proofs', { schema: { tags, summary: 'Eine Liste zu mehreren Unterweisungen ablegen, ohne Unterschriften abzuhaken', body: instructionProofs, response: { 200: z.array(instructionRow) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    // One order for everybody, so two people filing at once wait for each other and never lock crosswise.
    const ids = [...new Set(req.body.instructionIds)].sort();
    await db.transaction().execute(async (tx) => {
      for (const id of ids) await attachProof(tx, actor, await own(tx, actor, 'instruction', id, { lock: true }), req.body.fileId);
    });
    return instructionRows(db, actor.organizationId, ids);
  });

  app.post('/qualifications', { schema: { tags, summary: 'Bescheinigung einer Person eintragen', body: qualificationInput, response: { 201: instruction } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      const today = await orgToday(tx, actor.organizationId);
      assertHappened(b.completedOn, today, 'completedOn');
      await assertOwn(tx, actor, 'topic', [b.topicId]);
      await assertStaff(tx, actor, [b.personId], 'personId');
      const lines = { organization_id: actor.organizationId };
      const row = await tx.insertInto('instruction').values({ ...lines, kind: 'qualification', held_on: b.completedOn, conducted_by: b.provider }).returningAll().executeTakeFirstOrThrow();
      await setTopics(tx, actor.organizationId, row.id, [b.topicId]);
      await tx.insertInto('instruction_participant').values({ ...lines, instruction_id: row.id, person_id: b.personId, present: true }).execute();
      // A course nobody had assigned to the person would be stored and shown nowhere.
      if (!(await standingOf(tx, actor.organizationId, today, { kinds: ['qualification'], personIds: [b.personId], topicId: b.topicId })).length) {
        await tx.insertInto('person_topic').values({ ...lines, person_id: b.personId, topic_id: b.topicId }).onConflict((oc) => oc.doNothing()).execute();
      }
      await audit(tx, actor.organizationId, actor, { action: 'instruction.certificate', entityType: 'instruction', entityId: row.id, personId: b.personId, diff: { completedOn: [null, b.completedOn] } });
      if (b.fileId) await attachProof(tx, actor, row, b.fileId);
      return row.id;
    });
    reply.status(201);
    return instructionDto(db, actor.organizationId, id);
  });
};
