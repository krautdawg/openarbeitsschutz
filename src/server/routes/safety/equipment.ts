import type { Selectable } from 'kysely';
import { sql } from 'kysely';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { idParams } from '../../../shared/safety/common.ts';
import { closeDefect, equipment, equipmentInput, equipmentPage, equipmentPatch, equipmentQuery, inspection, inspectionInput, inspectionPatch, inspectionPlan, inspectionProof, planInput, planPatch, retireInput, sheetQuery, type Equipment, type EquipmentRow, type Inspection, type InspectionPlan } from '../../../shared/safety/equipment.ts';
import { proofRemoval } from '../../../shared/safety/instructions.ts';
import { intervalInput, intervalResult } from '../../../shared/safety/intervals.ts';
import type { StandingRow } from '../../../shared/safety/status.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import type { Db, EquipmentTable, InspectionPlanTable, InspectionTable } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { Problem } from '../../http/problem.ts';
import { sendFile } from '../../http/upload.ts';
import { inspectionSheet } from '../../pdf/safety/inspectionSheet.ts';
import { requirePermission, requireStepUp, type Actor } from '../../policy.ts';
import { addInterval, assertHappened, assertOwn, intervalDto, openRow, own } from '../../safety/access.ts';
import { linkFile, unlinkFile } from '../../safety/files.ts';
import { refusalOf } from '../../safety/refusals.ts';
import { standingOf } from '../../safety/standing.ts';
import { orgToday } from '../../tenant.ts';

/** Equipment, inspection plans and inspections (design.md §2, lane l3). */
const tags = ['equipment'];

const rowDto = (e: Selectable<EquipmentTable>, standing: StandingRow[]): EquipmentRow => ({ id: e.id, number: e.number, name: e.name, location: e.location, pieces: e.pieces, supervised: e.supervised, annex3: e.annex3, retiredOn: e.retired_on, standing });
const inspectionDto = (i: Selectable<InspectionTable> & { file_name: string | null }): Inspection => ({
  id: i.id, planId: i.plan_id, doneOn: i.done_on, donePrecision: i.done_precision, scope: i.scope, result: i.result, defect: i.defect, defectClosedOn: i.defect_closed_on, defectClosedNote: i.defect_closed_note,
  inspectorName: i.inspector_name, nextDueOn: i.next_due_on, file: i.file_id ? { id: i.file_id, name: i.file_name! } : null, signed: i.signed, version: versionOf(i.updated_at),
});
const inspections = (db: Db) => db.selectFrom('inspection as i').leftJoin('file as f', 'f.id', 'i.file_id').selectAll('i').select('f.name as file_name');
const inspectionOf = async (db: Db, id: string) => inspectionDto(await inspections(db).where('i.id', '=', id).executeTakeFirstOrThrow());

async function equipmentOf(db: Db, organizationId: string, id: string): Promise<Equipment> {
  const e = await db.selectFrom('equipment').selectAll().where('id', '=', id).where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  const plans = await db.selectFrom('inspection_plan').selectAll().where('equipment_id', '=', id).orderBy(sql`ended_on is not null`).orderBy('name').execute();
  const planIds = [null!, ...plans.map((p) => p.id)];
  const rules = await db.selectFrom('interval_rule').selectAll().where('plan_id', 'in', planIds).orderBy('valid_from', 'desc').execute();
  const done = await inspections(db).where('i.plan_id', 'in', planIds).orderBy('i.done_on', 'desc').orderBy('i.created_at', 'desc').orderBy('i.id', 'desc').execute();
  const standing = await standingOf(db, organizationId, await orgToday(db, organizationId), { kinds: ['inspection'], equipmentIds: [id] });
  return {
    ...rowDto(e, standing), version: versionOf(e.updated_at),
    plans: plans.map((p) => ({
      id: p.id, equipmentId: id, name: p.name, needsSignature: p.needs_signature, firstDueOn: p.first_due_on, endedOn: p.ended_on, version: versionOf(p.updated_at),
      rules: rules.filter((r) => r.plan_id === p.id).map(intervalDto), inspections: done.filter((i) => i.plan_id === p.id).map(inspectionDto), standing: standing.find((s) => s.planId === p.id) ?? null,
    })),
  };
}
const planOf = async (db: Db, organizationId: string, p: { id: string; equipment_id: string }): Promise<InspectionPlan> => (await equipmentOf(db, organizationId, p.equipment_id)).plans.find((x) => x.id === p.id)!;

/** Locks the equipment, so nothing is added while somebody retires it. */
async function inUse(tx: Db, actor: Actor, equipmentId: string, plan?: Selectable<InspectionPlanTable>) {
  const e = await own(tx, actor, 'equipment', equipmentId, { lock: true });
  if (e.retired_on) throw new Problem(409, 'equipment-retired', 'Dieses Gerät ist ausgemustert.', 'Neue Prüfungen und Fristen gibt es nur für Geräte in Betrieb.');
  // The last day still counts, as in the due list.
  if (plan?.ended_on && plan.ended_on < (await orgToday(tx, actor.organizationId))) throw new Problem(409, 'plan-ended', 'Diese Prüfung ist beendet.', 'Öffne sie wieder, oder lege eine neue an.');
  return e;
}
const openDefects = (tx: Db) => tx.selectFrom('inspection as i').innerJoin('inspection_plan as p', 'p.id', 'i.plan_id').select(['i.id', 'i.done_on']).where('i.result', '=', 'defect').where('i.defect_closed_on', 'is', null);

export const equipmentRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/equipment', { schema: { tags, summary: 'Geräte mit dem Stand ihrer Prüfungen', querystring: equipmentQuery, response: { 200: equipmentPage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'read');
    const { q, retired, cursor, limit } = req.query;
    let list = db.selectFrom('equipment').selectAll().where('organization_id', '=', actor.organizationId).where('retired_on', retired ? 'is not' : 'is', null);
    if (q) {
      const like = `%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
      list = list.where((eb) => eb.or((['name', 'number', 'location'] as const).map((c) => eb(sql`lower(coalesce(${sql.ref(c)}, ''))`, 'like', like))));
    }
    if (cursor) list = list.where(sql<boolean>`(lower(name), id) > (select lower(c.name), c.id from equipment c where c.id = ${cursor} and c.organization_id = ${actor.organizationId})`);
    const rows = await list.orderBy(sql`lower(name)`).orderBy('id').limit(limit + 1).execute();
    const items = rows.slice(0, limit);
    const standing = await standingOf(db, actor.organizationId, await orgToday(db, actor.organizationId), { kinds: ['inspection'], equipmentIds: items.map((e) => e.id) });
    return { items: items.map((e) => rowDto(e, standing.filter((s) => s.equipmentId === e.id))), nextCursor: rows.length > limit ? items.at(-1)!.id : null };
  });

  app.post('/equipment', { schema: { tags, summary: 'Gerät anlegen', body: equipmentInput, response: { 201: equipment } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const id = await db.transaction().execute(async (tx) => {
      const e = await tx.insertInto('equipment').values({ organization_id: actor.organizationId, ...req.body }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'equipment.created', entityType: 'equipment', entityId: e.id, diff: { name: [null, req.body.name], number: [null, req.body.number] } });
      return e.id;
    });
    reply.status(201);
    return equipmentOf(db, actor.organizationId, id);
  });

  app.get('/equipment/inspection-sheet.pdf', { schema: { tags, summary: 'Eigenes Prüfblatt zum Ausfüllen als PDF', querystring: sheetQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'read');
    const planIds = [...new Set(req.query.planIds)];
    await assertOwn(db, actor, 'inspection_plan', planIds);
    const plans = await db.selectFrom('inspection_plan as p').innerJoin('equipment as e', 'e.id', 'p.equipment_id').select(['p.id', 'p.name', 'e.name as equipment', 'e.number', 'e.location', 'e.supervised', 'e.annex3']).where('p.id', 'in', planIds).orderBy('e.location').orderBy(sql`lower(e.name)`).orderBy('e.id').orderBy('p.name').execute();
    const today = await orgToday(db, actor.organizationId);
    const standing = new Map((await standingOf(db, actor.organizationId, today, { kinds: ['inspection'] })).map((s) => [s.planId, s]));
    const org = await db.selectFrom('organization').select(['name', 'is_demo']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const pdf = await inspectionSheet({
      business: org.name, printedOn: today, demo: config.demoMode || org.is_demo,
      plans: plans.map((p) => { const s = standing.get(p.id); return { equipment: p.equipment, number: p.number, location: p.location, name: p.name, supervised: p.supervised, annex3: p.annex3, dueOn: s?.dueOn ?? null, duePrecision: s?.duePrecision ?? 'day' }; }),
    });
    return sendFile(reply, { name: `Prüfblatt ${today}.pdf`, mime_type: 'application/pdf' }, pdf, true);
  });

  app.get('/equipment/:id', { schema: { tags, summary: 'Ein Gerät mit Prüfungen und Ergebnissen', params: idParams, response: { 200: equipment } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'equipment', req.params.id, 'records', 'read');
    const dto = await equipmentOf(db, actor.organizationId, id);
    setETag(reply, dto.version);
    return dto;
  });

  app.patch('/equipment/:id', { schema: { tags, summary: 'Gerät ändern (If-Match)', params: idParams, body: equipmentPatch, response: { 200: equipment } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'equipment', req.params.id, 'records', 'write');
    await db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'equipment', id, { lock: true });
      assertIfMatch(req, versionOf(before.updated_at));
      if (!Object.keys(req.body).length) return;
      await tx.updateTable('equipment').set(req.body).where('id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'equipment.updated', entityType: 'equipment', entityId: id, diff: diffOf(before as Record<string, unknown>, req.body) });
    });
    return equipmentOf(db, actor.organizationId, id);
  });

  app.post('/equipment/:id/retire', { schema: { tags, summary: 'Gerät ausmustern', params: idParams, body: retireInput, response: { 200: equipment } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'equipment', req.params.id, 'records', 'write');
    const { retiredOn, defectNote } = req.body;
    await db.transaction().execute(async (tx) => {
      await inUse(tx, actor, id);
      assertHappened(retiredOn, await orgToday(tx, actor.organizationId), 'retiredOn');
      const last = await tx.selectFrom('inspection as i').innerJoin('inspection_plan as p', 'p.id', 'i.plan_id').select('i.done_on').where('p.equipment_id', '=', id).orderBy('i.done_on', 'desc').executeTakeFirst();
      if (last && retiredOn < last.done_on) throw new Problem(422, 'retired-before-inspection', 'Danach wurde das Gerät noch geprüft.', undefined, { errors: [{ field: 'retiredOn', message: 'Bitte einen Tag ab der letzten Prüfung angeben.' }] });
      const defects = await openDefects(tx).where('p.equipment_id', '=', id).execute();
      if (defects.length && !defectNote) throw new Problem(409, 'defect-open', 'An diesem Gerät ist noch ein Mangel offen.', 'Schreib dazu, was mit dem Mangel ist, zum Beispiel „verschrottet“.');
      for (const d of defects) {
        await tx.updateTable('inspection').set({ defect_closed_on: retiredOn, defect_closed_note: defectNote }).where('id', '=', d.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'defect.closed', entityType: 'defect', entityId: d.id, diff: { closedOn: [null, retiredOn], note: [null, defectNote] } });
      }
      await tx.updateTable('equipment').set({ retired_on: retiredOn }).where('id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'equipment.retired', entityType: 'equipment', entityId: id, diff: { retiredOn: [null, retiredOn] } });
    });
    return equipmentOf(db, actor.organizationId, id);
  });

  app.post('/equipment/:id/plans', { schema: { tags, summary: 'Prüfung für ein Gerät anlegen', params: idParams, body: planInput, response: { 201: inspectionPlan } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'equipment', req.params.id, 'records', 'write');
    const b = req.body;
    const plan = await db.transaction().execute(async (tx) => {
      await inUse(tx, actor, id);
      const p = await tx.insertInto('inspection_plan').values({ organization_id: actor.organizationId, equipment_id: id, name: b.name, needs_signature: b.needsSignature, first_due_on: b.firstDueOn }).returning(['id', 'equipment_id']).executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'inspection_plan.created', entityType: 'inspection_plan', entityId: p.id, diff: { name: [null, b.name], needsSignature: [null, b.needsSignature], firstDueOn: [null, b.firstDueOn] } });
      return p;
    });
    reply.status(201);
    return planOf(db, actor.organizationId, plan);
  });

  app.patch('/inspection-plans/:id', { schema: { tags, summary: 'Prüfung eines Geräts ändern oder beenden (If-Match)', params: idParams, body: planPatch, response: { 200: inspectionPlan } } }, async (req) => {
    const actor = requireActor(req);
    const plan = await openRow(db, actor, 'inspection_plan', req.params.id, 'records', 'write');
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'inspection_plan', plan.id, { lock: true });
      assertIfMatch(req, versionOf(before.updated_at));
      if (b.endedOn) {
        assertHappened(b.endedOn, await orgToday(tx, actor.organizationId), 'endedOn');
        // An ended plan leaves the due list, and an open defect must not leave with it.
        if (await openDefects(tx).where('p.id', '=', plan.id).executeTakeFirst()) throw new Problem(409, 'defect-open', 'Zu dieser Prüfung ist noch ein Mangel offen.', 'Trage zuerst ein, dass er behoben ist.');
      }
      const values = Object.fromEntries(Object.entries({ name: b.name, needs_signature: b.needsSignature, first_due_on: b.firstDueOn, ended_on: b.endedOn }).filter(([, v]) => v !== undefined));
      if (!Object.keys(values).length) return;
      await tx.updateTable('inspection_plan').set(values).where('id', '=', plan.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'inspection_plan.updated', entityType: 'inspection_plan', entityId: plan.id, diff: diffOf(before as Record<string, unknown>, values) });
    });
    return planOf(db, actor.organizationId, plan);
  });

  app.post('/inspection-plans/:id/intervals', { schema: { tags, summary: 'Frist einer Prüfung festlegen; mit preview nur die Wirkung', params: idParams, body: intervalInput, response: { 201: intervalResult } } }, async (req, reply) => {
    const actor = requireActor(req);
    const plan = await openRow(db, actor, 'inspection_plan', req.params.id, 'records', 'write');
    reply.status(201);
    return db.transaction().execute(async (tx) => {
      await inUse(tx, actor, plan.equipment_id, plan);
      return addInterval(tx, actor, { planId: plan.id }, req.body);
    });
  });

  app.post('/inspection-plans/:id/inspections', { schema: { tags, summary: 'Prüfergebnis eintragen', params: idParams, body: inspectionInput, response: { 201: inspection } } }, async (req, reply) => {
    const actor = requireActor(req);
    const plan = await openRow(db, actor, 'inspection_plan', req.params.id, 'records', 'write');
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      await inUse(tx, actor, plan.equipment_id, await own(tx, actor, 'inspection_plan', plan.id, { lock: true }));
      assertHappened(b.doneOn, await orgToday(tx, actor.organizationId), 'doneOn');
      if (b.fileId) await linkFile(tx, actor, 'records', b.fileId);
      const i = await tx.insertInto('inspection').values({
        organization_id: actor.organizationId, plan_id: plan.id, done_on: b.doneOn, done_precision: b.precision, scope: b.scope, result: b.result, defect: b.defect, inspector_name: b.inspectorName, next_due_on: b.nextDueOn, file_id: b.fileId, signed: b.signed,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'inspection.created', entityType: 'inspection', entityId: i.id, diff: { doneOn: [null, b.doneOn], result: [null, b.result], defect: [null, b.defect], nextDueOn: [null, b.nextDueOn], proof: [null, !!b.fileId], signed: [null, b.signed] } });
      return i.id;
    });
    reply.status(201);
    return inspectionOf(db, id);
  });

  app.patch('/inspections/:id', { schema: { tags, summary: 'Prüfergebnis ohne Bericht berichtigen (If-Match)', params: idParams, body: inspectionPatch, response: { 200: inspection } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'inspection', req.params.id, 'records', 'write');
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'inspection', id, { lock: true });
      assertIfMatch(req, versionOf(before.updated_at));
      if (b.doneOn) assertHappened(b.doneOn, await orgToday(tx, actor.organizationId), 'doneOn');
      const values = Object.fromEntries(Object.entries({ done_on: b.doneOn, done_precision: b.precision, scope: b.scope, result: b.result, defect: b.defect, inspector_name: b.inspectorName, next_due_on: b.nextDueOn }).filter(([, v]) => v !== undefined));
      if (!Object.keys(values).length) return;
      await tx.updateTable('inspection').set(values).where('id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'inspection.updated', entityType: 'inspection', entityId: id, diff: diffOf(before as Record<string, unknown>, values, new Set(['inspector_name'])) });
    });
    return inspectionOf(db, id);
  });

  app.put('/inspections/:id/proof', { schema: { tags, summary: 'Prüfbericht ablegen und angeben, ob die Unterschrift zu sehen ist', params: idParams, body: inspectionProof, response: { 200: inspection } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'inspection', req.params.id, 'records', 'write');
    const { fileId, signed } = req.body;
    await db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'inspection', id, { lock: true });
      // As with a signed list: a report that is there goes only with a reason, never because another one is uploaded.
      if (before.file_id && before.file_id !== fileId) throw refusalOf('proof_fixed')!;
      const f = await linkFile(tx, actor, 'records', fileId);
      await tx.updateTable('inspection').set({ file_id: fileId, signed }).where('id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'proof.attached', entityType: 'proof', entityId: id, diff: { sha256: [before.file_id ? f.sha256 : null, f.sha256], signed: [before.signed, signed] } });
    });
    return inspectionOf(db, id);
  });

  app.delete('/inspections/:id/proof', { schema: { tags, summary: 'Prüfbericht abnehmen, mit Begründung', params: idParams, body: proofRemoval, response: { 200: inspection } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'inspection', req.params.id, 'records', 'write');
    requireStepUp(actor);
    await db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'inspection', id, { lock: true });
      if (!before.file_id) throw new Problem(409, 'no-proof', 'Hier ist kein Nachweis abgelegt.');
      const { sha256 } = await tx.selectFrom('file').select('sha256').where('id', '=', before.file_id).executeTakeFirstOrThrow();
      await tx.updateTable('inspection').set({ file_id: null, signed: false }).where('id', '=', id).execute();
      await unlinkFile(tx, actor.organizationId, before.file_id);
      await audit(tx, actor.organizationId, actor, { action: 'proof.removed', entityType: 'proof', entityId: id, diff: { sha256: [sha256, null], reason: [null, req.body.reason], signed: [before.signed, false] } });
    });
    return inspectionOf(db, id);
  });

  app.post('/inspections/:id/close-defect', { schema: { tags, summary: 'Mangel als behoben eintragen', params: idParams, body: closeDefect, response: { 200: inspection } } }, async (req) => {
    const actor = requireActor(req);
    const { id } = await openRow(db, actor, 'inspection', req.params.id, 'records', 'write');
    const { closedOn, note } = req.body;
    await db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'inspection', id, { lock: true });
      if (before.result !== 'defect' || before.defect_closed_on) throw new Problem(409, 'no-open-defect', 'Hier ist kein Mangel offen.');
      assertHappened(closedOn, await orgToday(tx, actor.organizationId), 'closedOn');
      await tx.updateTable('inspection').set({ defect_closed_on: closedOn, defect_closed_note: note }).where('id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'defect.closed', entityType: 'defect', entityId: id, diff: { closedOn: [null, closedOn], note: [null, note] } });
    });
    return inspectionOf(db, id);
  });
};
