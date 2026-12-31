import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { idParams } from '../../../shared/safety/common.ts';
import { folderInput, folderPreview } from '../../../shared/safety/folder.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { getBlob } from '../../files/store.ts';
import { assertIfMatch, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { sendFile } from '../../http/upload.ts';
import { requirePermission, requireStepUp } from '../../policy.ts';
import { finishedFolders, previewFolder } from '../../safety/folder.ts';
import { orgToday } from '../../tenant.ts';
import { jobDto, jobSchema } from '../jobs.ts';

/** The folder for the inspector as one PDF (design.md §2 and §3.7, lane l5). */
const tags = ['folder'];

export const folderRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/folder/preview', { schema: { tags, summary: 'Was in die Mappe käme und was fehlt', response: { 200: folderPreview } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    requirePermission(actor, 'records', 'read');
    return previewFolder(app.db, actor.organizationId, await orgToday(app.db, actor.organizationId), req.uiLang);
  });

  app.post('/folder', { schema: { tags, summary: 'Mappe erstellen (Hintergrundaufgabe)', body: folderInput, response: { 202: jobSchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    requirePermission(actor, 'records', 'read');
    requireStepUp(actor);
    const job = await app.db.transaction().execute(async (tx) => {
      // One at a time per organisation; the row lock makes two clicks at once wait for each other.
      await tx.selectFrom('organization').select('id').where('id', '=', actor.organizationId).forUpdate().execute();
      const running = await tx.selectFrom('job').select('id').where('organization_id', '=', actor.organizationId).where('kind', '=', 'safety_folder').where('status', 'in', ['queued', 'running']).executeTakeFirst();
      if (running) throw new Problem(409, 'folder-running', 'Die Mappe wird gerade erstellt.', 'Warte, bis sie fertig ist.');
      return tx.insertInto('job').values({ organization_id: actor.organizationId, kind: 'safety_folder', created_by: actor.userId, params: JSON.stringify({ sections: [...new Set(req.body.sections)] }) }).returningAll().executeTakeFirstOrThrow();
    });
    reply.status(202);
    return jobDto(job);
  });

  app.get('/folder/:id', { schema: { tags, summary: 'Fertige Mappe herunterladen, sieben Tage lang; jeder Abruf wird protokolliert', params: idParams } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    requirePermission(actor, 'records', 'read');
    // The chassis route for downloads is closed for this purpose; the id is the one of the finished file.
    const f = await finishedFolders(app.db, actor.organizationId).where('id', '=', req.params.id).executeTakeFirst();
    if (!f) throw notFound('Mappe');
    requireStepUp(actor);
    // The page asks with a version that never fits: 412 tells it that the password is fresh, without a download and a log entry.
    if (req.headers['if-match']) assertIfMatch(req, versionOf(f.created_at));
    const bytes = await getBlob(f.sha256).catch(() => { throw new Problem(410, 'folder-unreadable', 'Diese Mappe lässt sich nicht mehr öffnen.', 'Erstelle sie neu.'); });
    await audit(app.db, actor.organizationId, actor, { action: 'safety_folder.downloaded', entityType: 'safety_folder', entityId: f.id });
    return sendFile(reply, { name: f.name, mime_type: 'application/pdf' }, bytes);
  });
};
