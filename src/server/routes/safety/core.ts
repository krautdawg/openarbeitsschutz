import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { FILE_MODULES, fileRef, flag, idParams, type FileModule } from '../../../shared/safety/common.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import { getBlob } from '../../files/store.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { acceptRawBytes, bytesOf, sendFile, uploadName } from '../../http/upload.ts';
import { sampleSheet } from '../../pdf/safety/sampleSheet.ts';
import { requirePermission } from '../../policy.ts';
import { storeUpload } from '../../safety/files.ts';

/** Papers of the product (design.md §1.2 and §2). A record links them by id; until then an upload is temporary. */
const tags = ['safety_files'];
const target = z.object({ module: z.enum(FILE_MODULES) });

export const coreRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  app.post('/safety-files', { schema: { tags, summary: 'Nachweis hochladen: PDF, JPEG oder PNG, höchstens 20 MB (Body: application/octet-stream, Name im Header X-File-Name)', querystring: target, consumes: ['application/octet-stream'], response: { 201: fileRef } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, req.query.module, 'write');
    const f = await db.transaction().execute((tx) => storeUpload(tx, actor, { module: req.query.module, name: uploadName(req, undefined), bytes: bytesOf(req.body) }));
    reply.status(201);
    return { id: f.id, name: f.name };
  });

  app.post('/safety-files/sample', { schema: { tags, summary: 'Nur in der Demo: eine erfundene unterschriebene Liste, weil Hochladen dort gesperrt ist', querystring: target, body: z.object({}).strict(), response: { 201: fileRef } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, req.query.module, 'write');
    const { is_demo } = await db.selectFrom('organization').select('is_demo').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    if (!config.demoMode && !is_demo) throw new Problem(403, 'demo-only', 'Die Beispielliste gibt es nur in der Demo.');
    const bytes = await sampleSheet();
    const f = await db.transaction().execute((tx) => storeUpload(tx, actor, { module: req.query.module, name: 'Beispielliste.pdf', bytes }));
    reply.status(201);
    return { id: f.id, name: f.name };
  });

  app.get('/safety-files/:id', { schema: { tags, summary: 'Einen Nachweis abrufen', params: idParams, querystring: z.object({ inline: flag }) } }, async (req, reply) => {
    const actor = requireActor(req);
    const f = await db.selectFrom('file').select(['sha256', 'name', 'mime_type', 'purpose']).where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).where('purpose', 'in', [...FILE_MODULES]).executeTakeFirst();
    if (!f) throw notFound('Datei');
    requirePermission(actor, f.purpose as FileModule, 'read');
    return sendFile(reply, f, await getBlob(f.sha256), req.query.inline);
  });
};
