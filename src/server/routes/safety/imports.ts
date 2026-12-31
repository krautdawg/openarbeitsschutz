import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { UiLang } from '../../../shared/lang.ts';
import { idParams } from '../../../shared/safety/common.ts';
import { importCommit, importDetail, importMapping, importMappingInput, importQuery, importRow, importRowPage, importRowParams, importRowPatch, importRowQuery, importRun, importSample, type ImportDetail, type ImportRow, type ImportRun } from '../../../shared/safety/imports.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { config } from '../../config.ts';
import type { Db } from '../../db.ts';
import { notFound, Problem, problemText } from '../../http/problem.ts';
import { acceptRawBytes, bytesOf, uploadName } from '../../http/upload.ts';
import { requirePermission, requireStepUp, restrictedFields, type Actor } from '../../policy.ts';
import { openRow, own } from '../../safety/access.ts';
import { commitRun, createRun, remap, topicsOf, undoRun } from '../../safety/import/commit.ts';
import { mappingOf, planOf, type PlannedRow, type RunRow } from '../../safety/import/plan.ts';
import { sampleList } from '../../safety/import/sample.ts';
import { seedTopics } from '../../safety/seedTopics.ts';
import { orgToday } from '../../tenant.ts';

/** Reading an own Excel or CSV list (design.md §2 and §3.8, lane l3). */
const tags = ['imports'];
const seesBirthDates = (actor: Actor) => !restrictedFields(actor).has('birth_date');
function assertBirthDates(actor: Actor, columns: Record<string, string>) {
  if (!seesBirthDates(actor) && Object.values(columns).includes('birthDate')) throw new Problem(403, 'birth-date-hidden', 'Geburtsdaten sind für Deine Rolle ausgeblendet.', 'Lass diese Spalte weg.');
}

const runDto = (r: RunRow): ImportRun => ({ id: r.id, kind: r.kind, state: r.state, fileName: r.file_name, createdAt: r.created_at.toISOString(), committedAt: r.committed_at?.toISOString() ?? null });
async function detailOf(db: Db, actor: Actor, id: string): Promise<ImportDetail> {
  const run = await own(db, actor, 'import_run', id);
  const { columns, creates } = mappingOf(run);
  const base = { ...runDto(run), header: run.header, mapping: { columns }, topics: run.kind === 'people' && run.state === 'preview' ? await topicsOf(db, actor.organizationId) : [] };
  if (run.state !== 'preview') {
    const { n } = await db.selectFrom('import_row').select((eb) => eb.fn.countAll<string>().as('n')).where('run_id', '=', id).executeTakeFirstOrThrow();
    return { ...base, rows: Number(n), creates: creates ?? {}, questions: 0, errors: 0, checksum: run.sha256 };
  }
  const plan = await planOf(db, run, await orgToday(db, actor.organizationId));
  return { ...base, rows: plan.rows.length, creates: plan.creates, questions: plan.questions, errors: plan.errors, checksum: plan.checksum };
}
function rowDto(actor: Actor, run: RunRow, r: PlannedRow, lang: UiLang): ImportRow {
  const { columns } = mappingOf(run);
  return { ...r, problems: r.problems.map((p) => ({ ...p, message: problemText(lang, p.message) })), cells: run.header.map((_, i) => (columns[i] === 'birthDate' && !seesBirthDates(actor) ? null : (r.cells[i] ?? null))) };
}

export const importsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  /** The run under a lock; `need` is the state it must be in. */
  async function locked(tx: Db, actor: Actor, id: string, need: 'preview' | 'done') {
    const run = await own(tx, actor, 'import_run', id, { lock: true });
    if (run.state === need) return run;
    if (run.state === 'undone') throw new Problem(409, 'import-done', 'Diese Übernahme wurde schon rückgängig gemacht.', 'Lies die Datei neu ein, wenn Du sie doch brauchst.');
    throw run.state === 'done'
      ? new Problem(409, 'import-done', 'Diese Liste ist schon übernommen.', 'Lade die Seite neu.')
      : new Problem(409, 'import-not-done', 'Diese Liste ist noch nicht übernommen.', 'Du kannst die Vorschau verwerfen.');
  }

  app.get('/imports', { schema: { tags, summary: 'Eingelesene Listen', response: { 200: z.array(importRun) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    requirePermission(actor, 'persons', 'write');
    // shortcut: the last 50 lists, page it when a business reads more.
    return (await db.selectFrom('import_run').selectAll().where('organization_id', '=', actor.organizationId).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(50).execute()).map(runDto);
  });

  app.post('/imports', { schema: { tags, summary: 'Liste einlesen (Body: CSV oder XLSX als application/octet-stream, Name im Header X-File-Name)', querystring: importQuery, consumes: ['application/octet-stream'], response: { 201: importDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    requirePermission(actor, 'persons', 'write');
    const { kind, columns: wanted } = req.query;
    const fileName = uploadName(req, req.query.fileName);
    const bytes = bytesOf(req.body);
    const pairs = wanted?.split(',').filter(Boolean).map((p) => [p.slice(0, p.indexOf(':')), p.slice(p.indexOf(':') + 1)] as const);
    const parsed = pairs && importMapping.safeParse({ columns: Object.fromEntries(pairs) });
    if (parsed && !parsed.success) throw new Problem(422, 'column-unknown', 'Diese Zuordnung passt nicht zur Liste.', 'Lade die Seite neu, und ordne die Spalten noch einmal zu.');
    if (parsed) assertBirthDates(actor, parsed.data.columns);
    const id = await db.transaction().execute((tx) => createRun(tx, actor, { kind, bytes, fileName, columns: parsed?.data.columns, birthDates: seesBirthDates(actor) }));
    reply.status(201);
    return detailOf(db, actor, id);
  });

  app.post('/imports/sample', { schema: { tags, summary: 'Erfundene Beispielliste als Vorschau einlesen', body: importSample, response: { 201: importDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    requirePermission(actor, 'persons', 'write');
    const { kind } = req.body;
    const id = await db.transaction().execute(async (tx) => {
      const org = await tx.selectFrom('organization').select('is_demo').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
      const there = kind === 'people' ? await tx.selectFrom('employment').select('person_id').where('organization_id', '=', actor.organizationId).executeTakeFirst() : await tx.selectFrom('equipment').select('id').where('organization_id', '=', actor.organizationId).executeTakeFirst();
      // Invented people do not belong among real ones.
      if (there && !org.is_demo && !config.demoMode) throw new Problem(409, 'sample-not-empty', 'Die Beispielliste gibt es nur, solange noch nichts eingetragen ist.', 'So mischt sich nichts Erfundenes unter Deine Einträge.');
      if (kind === 'people' && !(await tx.selectFrom('topic').select('id').where('organization_id', '=', actor.organizationId).executeTakeFirst())) await seedTopics(tx, actor.organizationId);
      return createRun(tx, actor, { kind, bytes: sampleList(kind, await orgToday(tx, actor.organizationId)), fileName: kind === 'people' ? 'Beispiel Beschäftigte.csv' : 'Beispiel Prüfliste.csv', birthDates: seesBirthDates(actor) });
    });
    reply.status(201);
    return detailOf(db, actor, id);
  });

  app.get('/imports/:id', { schema: { tags, summary: 'Vorschau: was entsteht, welche Fragen offen sind', params: idParams, response: { 200: importDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const { id } = await openRow(db, actor, 'import_run', req.params.id, 'persons', 'write');
    return detailOf(db, actor, id);
  });

  app.delete('/imports/:id', { schema: { tags, summary: 'Vorschau verwerfen', params: idParams, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const { id } = await openRow(db, actor, 'import_run', req.params.id, 'persons', 'write');
    await db.transaction().execute(async (tx) => {
      await locked(tx, actor, id, 'preview');
      await tx.deleteFrom('import_run').where('id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'import.discarded', entityType: 'import', entityId: id });
    });
    return reply.status(204).send(null);
  });

  app.get('/imports/:id/rows', { schema: { tags, summary: 'Zeilen der Liste mit Fragen und Fehlern', params: idParams, querystring: importRowQuery, response: { 200: importRowPage } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const run = await openRow(db, actor, 'import_run', req.params.id, 'persons', 'write');
    // After the commit the rows are empty.
    if (run.state !== 'preview') return { items: [], nextCursor: null };
    const { only, cursor, limit } = req.query;
    const after = cursor ? Number(cursor) : 0;
    const rows = (await planOf(db, run, await orgToday(db, actor.organizationId))).rows
      .filter((r) => r.rowNo > after && (only === 'all' || (only === 'questions' ? r.question : r.problems.some((p) => !p.note))));
    return { items: rows.slice(0, limit).map((r) => rowDto(actor, run, r, req.uiLang)), nextCursor: rows.length > limit ? String(rows[limit - 1]!.rowNo) : null };
  });

  app.put('/imports/:id/mapping', { schema: { tags, summary: 'Spalten zuordnen und neu berechnen', params: idParams, body: importMappingInput, response: { 200: importDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const { id } = await openRow(db, actor, 'import_run', req.params.id, 'persons', 'write');
    const { columns, same } = req.body;
    assertBirthDates(actor, columns);
    await db.transaction().execute(async (tx) => {
      await remap(tx, actor, await locked(tx, actor, id, 'preview'), columns);
      if (!same) return;
      const run = await own(tx, actor, 'import_run', id);
      const m = mappingOf(run);
      for (const { rowNo, question: q } of (await planOf(tx, run, await orgToday(tx, actor.organizationId))).rows) if (q && !q.answer) m.answers[rowNo] = q.personId;
      await tx.updateTable('import_run').set({ mapping: JSON.stringify(m) }).where('id', '=', id).execute();
    });
    return detailOf(db, actor, id);
  });

  app.patch('/imports/:id/rows/:rowNo', { schema: { tags, summary: 'Zeile auslassen oder die Frage nach derselben Person beantworten', params: importRowParams, body: importRowPatch, response: { 200: importRow } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const { id } = await openRow(db, actor, 'import_run', req.params.id, 'persons', 'write');
    const { rowNo } = req.params;
    const { skip, same } = req.body;
    return db.transaction().execute(async (tx) => {
      const run = await locked(tx, actor, id, 'preview');
      const today = await orgToday(tx, actor.organizationId);
      const find = async (r: RunRow) => (await planOf(tx, r, today)).rows.find((x) => x.rowNo === rowNo);
      const row = await find(run);
      if (!row) throw notFound('Zeile');
      if (skip !== undefined) await tx.updateTable('import_row').set({ skip }).where('run_id', '=', id).where('row_no', '=', rowNo).execute();
      if (same !== undefined) {
        if (!row.question) throw new Problem(409, 'no-question', 'Zu dieser Zeile gibt es keine Frage.', 'Lade die Seite neu.');
        const m = mappingOf(run);
        m.answers[rowNo] = same ? row.question.personId : 'new';
        await tx.updateTable('import_run').set({ mapping: JSON.stringify(m) }).where('id', '=', id).execute();
      }
      const now = await own(tx, actor, 'import_run', id);
      return rowDto(actor, now, (await find(now))!, req.uiLang);
    });
  });

  app.post('/imports/:id/commit', { schema: { tags, summary: 'Liste übernehmen, so wie die Vorschau sie zeigt', params: idParams, body: importCommit, response: { 200: importDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const { id } = await openRow(db, actor, 'import_run', req.params.id, 'persons', 'write');
    await db.transaction().execute(async (tx) => commitRun(tx, actor, await locked(tx, actor, id, 'preview'), req.body.expected));
    return detailOf(db, actor, id);
  });

  app.post('/imports/:id/undo', { schema: { tags, summary: 'Übernahme rückgängig machen', params: idParams, body: z.object({}).strict(), response: { 200: importDetail } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'records', 'write');
    const { id } = await openRow(db, actor, 'import_run', req.params.id, 'persons', 'write');
    requireStepUp(actor);
    await db.transaction().execute(async (tx) => undoRun(tx, actor, await locked(tx, actor, id, 'done')));
    return detailOf(db, actor, id);
  });
};
