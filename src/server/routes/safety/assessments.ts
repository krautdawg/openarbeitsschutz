import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { assessment, assessmentInput, assessmentPatch, assessmentRow, closeInput, hazardList, releaseInput, versionInput, versionPatch, type Assessment, type AssessmentVersion } from '../../../shared/safety/assessments.ts';
import { idParams } from '../../../shared/safety/common.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import type { Db } from '../../db.ts';
import { getBlob } from '../../files/store.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { sendFile } from '../../http/upload.ts';
import { assessmentPaper } from '../../pdf/safety/assessment.ts';
import { requirePermission, requireStepUp, type Actor } from '../../policy.ts';
import { assertHappened, assertOwn, openRow, own } from '../../safety/access.ts';
import { assertReleasable, assessmentDto, assessmentList, field, measureFor, openAssessment, openDraft, releaseMeasures } from '../../safety/assessments.ts';
import { linkFile, storeUpload, unlinkFile } from '../../safety/files.ts';
import { orgToday } from '../../tenant.ts';

/** Risk assessments with frozen versions (design.md §2 and §3.5, lane l4). */
const tags = ['assessments'];

async function setActivities(tx: Db, actor: Actor, id: string, activityIds: string[]) {
  const wanted = [...new Set(activityIds)];
  await assertOwn(tx, actor, 'activity', wanted);
  await tx.deleteFrom('assessment_activity').where('assessment_id', '=', id).execute();
  if (wanted.length) await tx.insertInto('assessment_activity').values(wanted.map((activity_id) => ({ organization_id: actor.organizationId, assessment_id: id, activity_id }))).execute();
}

/** The answer as this reader may see it. */
const shown = (req: FastifyRequest, a: Assessment): Assessment => ({ ...a, measures: a.measures.map(measureFor(requireActor(req), req.uiLang)) });

const paperName = (a: Assessment, v: AssessmentVersion) => `Gefährdungsbeurteilung ${a.title}, Fassung ${v.number}.pdf`;
export async function paperOf(db: Db, organizationId: string, a: Assessment, v: AssessmentVersion) {
  const org = await db.selectFrom('organization').select(['name', 'is_demo']).where('id', '=', organizationId).executeTakeFirstOrThrow();
  return assessmentPaper({ business: org.name, assessment: a, version: v, demo: config.demoMode || org.is_demo });
}

export const assessmentsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/assessments', { schema: { tags, summary: 'Gefährdungsbeurteilungen', response: { 200: z.array(assessmentRow) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    return assessmentList(db, actor.organizationId);
  });

  app.post('/assessments', { schema: { tags, summary: 'Gefährdungsbeurteilung anlegen; der Tag der nächsten Überprüfung kommt mit der Freigabe', body: assessmentInput, response: { 201: assessment } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const dto = await db.transaction().execute(async (tx) => {
      const { id } = await tx.insertInto('assessment').values({ organization_id: actor.organizationId, title: req.body.title }).returning('id').executeTakeFirstOrThrow();
      await setActivities(tx, actor, id, req.body.activityIds);
      await audit(tx, actor.organizationId, actor, { action: 'assessment.created', entityType: 'assessment', entityId: id, diff: { title: [null, req.body.title] } });
      return shown(req, await assessmentDto(tx, actor.organizationId, id));
    });
    reply.status(201);
    return dto;
  });

  app.get('/assessments/:id', { schema: { tags, summary: 'Eine Gefährdungsbeurteilung mit Fassungen und Maßnahmen', params: idParams, response: { 200: assessment } } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment', req.params.id, 'workplace', 'read');
    const dto = await assessmentDto(db, actor.organizationId, req.params.id);
    setETag(reply, dto.version);
    return shown(req, dto);
  });

  app.patch('/assessments/:id', { schema: { tags, summary: 'Titel, Tätigkeiten und nächste Überprüfung ändern (If-Match)', params: idParams, body: assessmentPatch, response: { 200: assessment } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment', req.params.id, 'workplace', 'write');
    return db.transaction().execute(async (tx) => {
      const a = await openAssessment(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(a.updated_at as Date));
      const { title, reviewOn, activityIds } = req.body;
      if (reviewOn && !(await tx.selectFrom('assessment_version').select('id').where('assessment_id', '=', a.id).where('released_at', 'is not', null).executeTakeFirst())) {
        throw field('review-before-release', 'Es gibt noch keine freigegebene Fassung.', 'reviewOn', 'Den Tag der nächsten Überprüfung trägst Du mit der Freigabe ein.');
      }
      if (activityIds) await setActivities(tx, actor, a.id, activityIds);
      // Written even if only the activities changed: they belong to the version of the record.
      await tx.updateTable('assessment').set({ title, review_on: reviewOn, updated_at: new Date() }).where('id', '=', a.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'assessment.updated', entityType: 'assessment', entityId: a.id, diff: { ...diffOf({ title: a.title, reviewOn: a.review_on }, { title, reviewOn }), ...(activityIds && { activities: [null, activityIds.length] }) } });
      return shown(req, await assessmentDto(tx, actor.organizationId, a.id));
    });
  });

  app.post('/assessments/:id/versions', { schema: { tags, summary: 'Fassung beginnen; Gefährdungen der letzten eigenen Fassung kommen mit', params: idParams, body: versionInput, response: { 201: assessment } } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment', req.params.id, 'workplace', 'write');
    const dto = await db.transaction().execute(async (tx) => {
      const a = await openAssessment(tx, actor, req.params.id);
      const { origin, reason } = req.body;
      const before = await tx.selectFrom('assessment_version').select(['id', 'number', 'origin']).where('assessment_id', '=', a.id).orderBy('number', 'desc').execute();
      const number = (before[0]?.number ?? 0) + 1;
      const v = await tx.insertInto('assessment_version').values({ organization_id: actor.organizationId, assessment_id: a.id, number, origin, reason: reason ?? null }).returning('id').executeTakeFirstOrThrow();
      const last = origin === 'own' && before.find((x) => x.origin === 'own');
      if (last) {
        await tx.insertInto('hazard').columns(['organization_id', 'version_id', 'key', 'position', 'source', 'description', 'needs_action'])
          .expression((eb) => eb.selectFrom('hazard').select((e) => ['organization_id', e.val(v.id).as('version_id'), 'key', 'position', 'source', 'description', 'needs_action']).where('version_id', '=', last.id)).execute();
      }
      await audit(tx, actor.organizationId, actor, { action: 'assessment.version', entityType: 'assessment', entityId: a.id, diff: { number: [null, number], origin: [null, origin], reason: [null, reason ?? null] } });
      return shown(req, await assessmentDto(tx, actor.organizationId, a.id));
    });
    reply.status(201);
    return dto;
  });

  app.post('/assessments/:id/close', { schema: { tags, summary: 'Beurteilung beenden und den Tag festlegen, ab dem sie gelöscht werden darf', params: idParams, body: closeInput, response: { 200: assessment } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment', req.params.id, 'workplace', 'write');
    requireStepUp(actor);
    return db.transaction().execute(async (tx) => {
      // Also when it has ended already: this is how a wrong day is corrected.
      const a = await own(tx, actor, 'assessment', req.params.id, { lock: true });
      const { closedOn, deleteAfter } = req.body;
      assertHappened(closedOn, await orgToday(tx, actor.organizationId), 'closedOn');
      if (await tx.selectFrom('assessment_version').select('id').where('assessment_id', '=', a.id).where('released_at', 'is', null).executeTakeFirst()) throw new Problem(409, 'version-one-draft', 'Es gibt noch einen Entwurf.', 'Gib ihn zuerst frei, oder lösche ihn.');
      await tx.updateTable('assessment').set({ closed_on: closedOn, delete_after: deleteAfter }).where('id', '=', a.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'assessment.closed', entityType: 'assessment', entityId: a.id, diff: diffOf({ closedOn: a.closed_on, deleteAfter: a.delete_after }, { closedOn, deleteAfter }) });
      return shown(req, await assessmentDto(tx, actor.organizationId, a.id));
    });
  });

  app.patch('/assessment-versions/:id', { schema: { tags, summary: 'Entwurf ändern (If-Match)', params: idParams, body: versionPatch, response: { 200: assessment } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment_version', req.params.id, 'workplace', 'write');
    return db.transaction().execute(async (tx) => {
      const v = await openDraft(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(v.updated_at as Date));
      const { assessedOn, assessedBy, tool, fileId } = req.body;
      if (assessedOn) assertHappened(assessedOn, await orgToday(tx, actor.organizationId), 'assessedOn');
      if (v.origin === 'own' && (fileId || tool)) throw field('version-origin', 'Das ist das eigene Formular.', fileId ? 'fileId' : 'tool', 'Datei und Werkzeug gehören zu einer Fassung aus einem anderen Werkzeug.');
      if (fileId && fileId !== v.file_id) await linkFile(tx, actor, 'workplace', fileId, { office: true });
      await tx.updateTable('assessment_version').set({ assessed_on: assessedOn, assessed_by: assessedBy, tool, file_id: fileId, updated_at: new Date() }).where('id', '=', v.id).execute();
      if (fileId !== undefined && fileId !== v.file_id) await unlinkFile(tx, actor.organizationId, v.file_id);
      // The name of who assessed stays out of the log: an erasure could not find it there.
      await audit(tx, actor.organizationId, actor, { action: 'assessment.draft', entityType: 'assessment', entityId: v.assessment_id, diff: { number: [v.number, v.number], ...diffOf({ assessedOn: v.assessed_on, tool: v.tool, fileId: v.file_id }, { assessedOn, tool, fileId }) } });
      return shown(req, await assessmentDto(tx, actor.organizationId, v.assessment_id));
    });
  });

  app.delete('/assessment-versions/:id', { schema: { tags, summary: 'Entwurf löschen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment_version', req.params.id, 'workplace', 'write');
    await db.transaction().execute(async (tx) => {
      const v = await openDraft(tx, actor, req.params.id);
      await tx.deleteFrom('assessment_version').where('id', '=', v.id).execute();
      await releaseMeasures(tx, v.assessment_id);
      await unlinkFile(tx, actor.organizationId, v.file_id);
      await audit(tx, actor.organizationId, actor, { action: 'assessment.discarded', entityType: 'assessment', entityId: v.assessment_id, diff: { number: [v.number, null] } });
    });
    reply.status(204);
    return null;
  });

  app.put('/assessment-versions/:id/hazards', { schema: { tags, summary: 'Gefährdungen eines Entwurfs setzen (ganze Liste; mit If-Match geht keine fremde Änderung verloren)', params: idParams, body: hazardList, response: { 200: assessment } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment_version', req.params.id, 'workplace', 'write');
    return db.transaction().execute(async (tx) => {
      const v = await openDraft(tx, actor, req.params.id);
      if (req.headers['if-match']) assertIfMatch(req, versionOf(v.updated_at as Date));
      if (v.origin === 'file') throw field('version-origin', 'Diese Fassung ist eine Datei aus einem anderen Werkzeug.', 'hazards', 'Die Gefährdungen stehen in der Datei.');
      const { hazards } = req.body;
      const known = new Set((await tx.selectFrom('hazard as h').innerJoin('assessment_version as x', 'x.id', 'h.version_id').select('h.key').where('x.assessment_id', '=', v.assessment_id).execute()).map((h) => h.key));
      const keys = hazards.flatMap((h) => h.key ?? []);
      if (new Set(keys).size !== keys.length || keys.some((k) => !known.has(k))) throw field('hazard-key', 'Eine Gefährdung in der Liste ist nicht bekannt.', 'hazards', 'Lade die Seite neu. Eine neue Gefährdung hat noch keinen Schlüssel.');
      const gone = await tx.deleteFrom('hazard').where('version_id', '=', v.id).returning('id').execute();
      if (hazards.length) await tx.insertInto('hazard').values(hazards.map((h, i) => ({ organization_id: actor.organizationId, version_id: v.id, key: h.key, position: i + 1, source: h.source, description: h.description, needs_action: h.needsAction }))).execute();
      await releaseMeasures(tx, v.assessment_id);
      await tx.updateTable('assessment_version').set({ updated_at: new Date() }).where('id', '=', v.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'assessment.draft', entityType: 'assessment', entityId: v.assessment_id, diff: { number: [v.number, v.number], hazards: [gone.length, hazards.length] } });
      return shown(req, await assessmentDto(tx, actor.organizationId, v.assessment_id));
    });
  });

  app.post('/assessment-versions/:id/release', { schema: { tags, summary: 'Fassung freigeben; danach ändert sie sich nicht mehr', params: idParams, body: releaseInput, response: { 200: assessment } } }, async (req) => {
    const actor = requireActor(req);
    await openRow(db, actor, 'assessment_version', req.params.id, 'workplace', 'write');
    requireStepUp(actor);
    return db.transaction().execute(async (tx) => {
      const { id, assessment_id } = await openDraft(tx, actor, req.params.id);
      const { expected, reviewOn } = req.body;
      const a = await assessmentDto(tx, actor.organizationId, assessment_id);
      const v = a.versions.find((x) => x.id === id)!;
      assertReleasable(a, v, expected, reviewOn, await orgToday(tx, actor.organizationId));
      const releasedAt = new Date();
      let frozen = v.file?.id;
      if (v.origin === 'own') {
        const bytes = await paperOf(tx, actor.organizationId, a, { ...v, releasedAt: releasedAt.toISOString(), releasedBy: actor.name });
        frozen = (await storeUpload(tx, actor, { module: 'workplace', name: paperName(a, v), bytes, made: true })).id;
      }
      const { sha256 } = await linkFile(tx, actor, 'workplace', frozen!, { office: true });
      await tx.updateTable('assessment_version').set({ released_at: releasedAt, released_by_label: actor.name, frozen_file_id: frozen, frozen_sha256: sha256 }).where('id', '=', id).execute();
      await tx.updateTable('assessment').set({ review_on: reviewOn }).where('id', '=', a.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'assessment.released', entityType: 'assessment', entityId: a.id, diff: { number: [null, v.number], sha256: [null, sha256], reviewOn: [a.reviewOn, reviewOn] } });
      return shown(req, await assessmentDto(tx, actor.organizationId, a.id));
    });
  });

  app.get('/assessment-versions/:id/document.pdf', { schema: { tags, summary: 'Fassung als PDF; ein Entwurf ist als solcher gekennzeichnet', params: idParams } }, async (req, reply) => {
    const actor = requireActor(req);
    const row = await openRow(db, actor, 'assessment_version', req.params.id, 'workplace', 'read');
    // Released: the bytes that were frozen, checked against their sum. A file from another tool is never changed.
    const fileId = row.frozen_file_id ?? row.file_id;
    if (fileId) {
      const f = await db.selectFrom('file').select(['name', 'mime_type', 'sha256']).where('id', '=', fileId).executeTakeFirstOrThrow();
      return sendFile(reply, f, await getBlob(row.frozen_sha256 ?? f.sha256), true);
    }
    if (row.origin === 'file') throw notFound('Datei');
    const a = await assessmentDto(db, actor.organizationId, row.assessment_id);
    const v = a.versions.find((x) => x.id === row.id)!;
    return sendFile(reply, { name: `Entwurf ${paperName(a, v)}`, mime_type: 'application/pdf' }, await paperOf(db, actor.organizationId, a, v), true);
  });
};
