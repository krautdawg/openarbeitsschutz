import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { readdir, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { createDeflate } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { degrees, PDFDocument } from 'pdf-lib';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { putBlob } from '../../../src/server/files/store.ts';
import { anonymise, lockErasures } from '../../../src/server/gdpr/service.ts';
import { processJobs } from '../../../src/server/jobs/worker.ts';
import { folderPaper, openPaper } from '../../../src/server/pdf/safety/folder.ts';
import { loadGrants } from '../../../src/server/policy.ts';
import { collectFolder, runSafetyFolder } from '../../../src/server/safety/folder.ts';
import { orgToday } from '../../../src/server/tenant.ts';
import { BRAND } from '../../../src/shared/brand.ts';
import { FOLDER_SECTIONS, type FolderPreview, type FolderSection } from '../../../src/shared/safety/folder.ts';
import { client, reset, testApp, userWithRole } from '../../helpers.ts';
import { addExample, addFile, EXAMPLE_DAY, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';
import { FORBIDDEN } from '../words.test.ts';
import { moveExample, realPapers, realPdf } from './shift.ts';

const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());

let dir: string;
let o: SafetyOrg;
let x: Example;
beforeEach(async () => {
  config.filesDir = dir = mkdtempSync(join(tmpdir(), 'oas-folder-'));
  await reset(db);
  o = await safetyOrg(ctx);
  x = await addExample(db, o.organizationId);
  await realPapers(db, x);
});

function textOf(pdf: Buffer) {
  const file = join(dir, 'out.pdf');
  writeFileSync(file, pdf);
  return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
}
const collect = (sections: readonly FolderSection[] = FOLDER_SECTIONS, lang: 'de' | 'en' = 'de') => collectFolder(db, o.organizationId, EXAMPLE_DAY, sections, lang);
const files = (c: Awaited<ReturnType<typeof collect>>) => c.sections.flatMap((s) => s.files);

describe('content of the folder', () => {
  it('attaches the nine papers of the example once each and numbers every page', async () => {
    const c = await collect();
    expect(files(c).map((f) => f.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(files(c).map((f) => f.name)).size).toBe(9);
    expect(files(c).find((f) => f.name.startsWith('Liste allgemeine'))!.proves).toHaveLength(4);
    expect(c.people).toBe(5);
    const { pdf, pages } = await folderPaper({ ...c, day: EXAMPLE_DAY });
    const text = textOf(pdf);
    // One of them has two pages.
    expect([...text.matchAll(/Seite (\d+) von (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])])).toEqual(Array.from({ length: pages }, (_, i) => [i + 1, pages]));
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(pages);
    expect([...text.matchAll(/Blatt \w{8} \d/g)]).toHaveLength(10);
    expect(new Set([...text.matchAll(/Anlage (\d), Arbeitsschutzmappe/g)].map((m) => m[1])).size).toBe(9);
    // The contents name the page a section starts on.
    const sheets = text.split('\f');
    for (const s of c.sections) expect(sheets[Number(new RegExp(`${s.title}\\s+(\\d+)`).exec(sheets[0]!)![1]) - 1], s.title).toContain(s.title);
  });

  it('says what is open and gives no birth date and no promise', async () => {
    const c = await collect();
    const text = textOf((await folderPaper({ ...c, day: EXAMPLE_DAY })).pdf);
    expect(c.gaps).toEqual(expect.arrayContaining(['Prüfung, Gabelstapler, P4: Mangel offen: Hupe defekt', 'Unterweisung Gefahrstoffe, Weiß, Jörg: Datum unklar']));
    expect(text).toContain('Was in dieser Mappe fehlt');
    expect(text).toContain('nicht eingetragen');
    expect(text).toContain('eigene Festlegung');
    expect(text).not.toMatch(/12\.06\.2010|2010-06-12|Geburt/);
    expect(text).not.toMatch(FORBIDDEN);
    expect(text).not.toContain(BRAND.name);
    expect(text).not.toMatch(/undefined|\bnull\b|NaN|due\.|\{\w+\}/);
    expect(c.sections.flatMap((s) => s.tables.flatMap((t) => t.rows.flatMap((r) => r.cells))).join()).not.toContain('2010');
  });

  it('says how somebody was named, which activity no released version covers, and how many have left', async () => {
    const own = { organization_id: o.organizationId };
    await db.insertInto('appointment').values([{ ...own, kind: 'physician', external_name: 'Dr. Muster', starts_on: '2026-01-01', form: 'written' }, { ...own, kind: 'safety_specialist', external_name: 'Muster Dienst', starts_on: '2026-01-01', form: 'none' }]).execute();
    await db.insertInto('assessment_activity').values({ ...own, assessment_id: x.assessment, activity_id: x.activities.Helfer! }).execute();
    await db.updateTable('employment').set({ ends_on: '2027-02-28' }).where('person_id', '=', x.people.ayla).execute();
    const text = textOf((await folderPaper({ ...(await collect()), day: EXAMPLE_DAY })).pdf);
    expect(text).toMatch(/schriftlich/i);
    expect(text).toMatch(/Geselle, Helfer [^(]*\n\s+\(noch nicht in einer/);
    expect(text).toMatch(/Ausgeschiedene/);
    expect(text).not.toContain('Demir');
  });

  it('a section left out takes its papers along and stands in the list', async () => {
    const c = await collect(['inspections', 'gaps']);
    expect(c.sections.map((s) => s.key)).toEqual(['inspections', 'gaps']);
    expect(files(c)).toHaveLength(4);
    expect(c.people).toBe(0);
    expect(c.gaps).toContain('Abschnitt „Unterweisungen und Bescheinigungen“: in dieser Mappe nicht enthalten');
    expect(c.gaps.join()).not.toMatch(/Weiß|Demir/);
    const en = await collect(['inspections', 'gaps'], 'en');
    expect(en.gaps).toHaveLength(c.gaps.length);
    expect(en.gaps).toContain('Section “Instructions and certificates”: not in this folder');
    // The paper stays German.
    expect(en.sections.at(-1)!.tables[0]!.rows.map((r) => r.cells[1])).toEqual(c.gaps);
  });

  it('only names a paper that has no pages to show', async () => {
    await db.updateTable('file').set({ name: 'Kaputt.pdf', sha256: await putBlob((await realPdf('x')).subarray(0, 40)) }).where('id', '=', x.files.certificate).execute();
    await db.updateTable('file').set({ name: 'Bericht.docx', mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', sha256: await putBlob(Buffer.from('PK word')) }).where('id', '=', x.files.support).execute();
    const c = await collect();
    expect(c.notEmbedded.sort()).toEqual(['Bericht.docx', 'Kaputt.pdf']);
    expect(files(c)).toHaveLength(7);
    expect(c.gaps).toContain('Bericht.docx: abgelegt, lässt sich aber nicht in die Mappe einfügen');
    const text = textOf((await folderPaper({ ...c, day: EXAMPLE_DAY })).pdf);
    expect(text).toMatch(/Bericht\.docx/);
  });

  it('keeps head and foot readable on turned, cut and small pages, and a form keeps its entries', async () => {
    const doc = await PDFDocument.create();
    for (const angle of [0, 90, 180, 270]) doc.addPage([400, 600]).setRotation(degrees(angle));
    const cut = doc.addPage([800, 800]);
    cut.setCropBox(100, 100, 300, 500);
    const form = await PDFDocument.create();
    const page = form.addPage([595, 842]);
    const field = form.getForm().createTextField('wer');
    field.addToPage(page, { x: 60, y: 600, width: 200, height: 30 });
    field.setText('Eingetragen im Formular');
    for (const [id, d] of [[x.files.support, doc], [x.files.certificate, form]] as const) await db.updateTable('file').set({ sha256: await putBlob(Buffer.from(await d.save())) }).where('id', '=', id).execute();
    const c = await collect(['care', 'instructions', 'gaps']);
    expect(c.notEmbedded).toEqual([]);
    const { pdf, pages } = await folderPaper({ ...c, day: EXAMPLE_DAY });
    const text = textOf(pdf);
    expect(text).toContain('Eingetragen im Formular');
    expect([...text.matchAll(/Seite \d+ von/g)]).toHaveLength(pages);
    // The five odd pages follow the first section: each says which paper it belongs to.
    expect(text.split('\f').filter((p) => /Anlage 1, Arbeitsschutzmappe/.test(p))).toHaveLength(5);
  });

  it('a small file that unpacks to more than the machine has is only named, and the next paper opens', async () => {
    // 1.5 GB of blanks inside an object stream, which pdf-lib unpacks as soon as it opens the file.
    const packed = createDeflate({ level: 1 });
    const parts: Buffer[] = [];
    packed.on('data', (b: Buffer) => parts.push(b));
    const blanks = Buffer.alloc(16 * 1024 * 1024, 32);
    for (let i = 0; i < 96; i++) if (!packed.write(blanks)) await once(packed, 'drain');
    packed.end();
    await once(packed, 'end');
    const body = Buffer.concat(parts);
    const bomb = Buffer.concat([Buffer.from(`%PDF-1.5\n1 0 obj\n<</Type/ObjStm/N 1/First 5/Filter/FlateDecode/Length ${body.length}>>\nstream\n`), body, Buffer.from('\nendstream\nendobj\ntrailer\n<</Root 1 0 R>>\n%%EOF')]);
    await db.updateTable('file').set({ name: 'Bombe.pdf', sha256: await putBlob(bomb) }).where('id', '=', x.files.certificate).execute();
    const before = process.memoryUsage().rss;
    const c = await collect();
    expect(c.notEmbedded).toEqual(['Bombe.pdf']);
    expect(files(c)).toHaveLength(8);
    expect((process.memoryUsage().rss - before) / 1024 ** 2).toBeLessThan(400);
    // Remembered with the file, so nobody opens it again.
    expect((await db.selectFrom('file').select(['name', 'opens']).where('id', 'in', [x.files.certificate, x.files.support]).execute()).map((f) => f.opens).sort()).toEqual([false, true]);
    // A picture says how large it is before it is unpacked.
    const png = Buffer.alloc(40);
    png.writeUInt32BE(100_000, 16);
    png.writeUInt32BE(100_000, 20);
    expect(await openPaper('image/png', png)).toBeNull();
  }, 60_000);

  it('opens images and refuses everything else quietly', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    expect((await openPaper('image/png', png))!.getPageCount()).toBe(1);
    expect(await openPaper('image/jpeg', Buffer.from('nonsense'))).toBeNull();
    expect(await openPaper('application/pdf', Buffer.from('%PDF-1.4 nonsense'))).toBeNull();
    expect(await openPaper('text/plain', Buffer.from('x'))).toBeNull();
  });
});

describe('creating and fetching it', () => {
  beforeEach(async () => moveExample(db, x, await orgToday(db, o.organizationId)));
  const create = async (sections: readonly string[] = FOLDER_SECTIONS) => {
    const r = await o.as('owner').post('/folder', { sections });
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    await processJobs(db);
    return (await o.as('owner').get(`/jobs/${r.body.id}`)).body as { status: string; error: string | null; resultFileId: string | null; resultPath: string };
  };
  const fetchIt = (id: string, headers: Record<string, string> = {}) => ctx.app.inject({ method: 'GET', url: `/api/v1/folder/${id}`, headers: { cookie: o.cookies.owner, ...headers } });
  const preview = async () => (await o.as('owner').get('/folder/preview')).body as FolderPreview;

  it('shows before what will be in it, stores it encrypted and logs every download', async () => {
    const before = await preview();
    expect(before.sections.map((s) => [s.key, s.files])).toEqual([['care', 1], ['assessments', 1], ['measures', 1], ['instructions', 2], ['inspections', 4], ['elsewhere', 0], ['gaps', 0]]);
    expect(before).toMatchObject({ people: 5, notEmbedded: [], tooLarge: false, last: null });
    const job = await create();
    expect(job).toMatchObject({ status: 'done', error: null, resultPath: '/mappe' });
    const f = await db.selectFrom('file').selectAll().where('purpose', '=', 'folder').executeTakeFirstOrThrow();
    expect(f.id).toBe(job.resultFileId);
    expect(f.retention_class).toBe('temporary');
    expect((await readFile(join(config.filesDir, f.sha256.slice(0, 2), f.sha256))).includes('%PDF')).toBe(false);
    expect((await preview()).last!.id).toBe(f.id);

    // The page asks first whether the password is fresh: no download, no entry in the log.
    expect((await fetchIt(f.id, { 'if-match': '"frage"' })).statusCode).toBe(412);
    const log = () => db.selectFrom('audit_event').select('action').where('entity_id', '=', f.id).orderBy('id').execute();
    expect((await log()).map((a) => a.action)).toEqual(['safety_folder.created']);
    const r = await fetchIt(f.id);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''Arbeitsschutzmappe-\d{4}-\d\d-\d\d\.pdf$/);
    expect(r.headers['cache-control']).toContain('no-store');
    expect(textOf(r.rawPayload)).toContain('Arbeitsschutzmappe');
    await fetchIt(f.id);
    expect((await log()).map((a) => a.action)).toEqual(['safety_folder.created', 'safety_folder.downloaded', 'safety_folder.downloaded']);

    // Seven days, then it is gone for everybody.
    await db.updateTable('file').set({ created_at: new Date(Date.now() - 7 * 86_400_000 - 1000) }).where('id', '=', f.id).execute();
    expect((await fetchIt(f.id)).statusCode).toBe(404);
    expect((await preview()).last).toBeNull();
  });

  it('keeps only the newest folder, on the disk too', async () => {
    const stored = async () => (await readdir(config.filesDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);
    const before = await stored();
    const first = (await create()).resultFileId!;
    await create(['care', 'gaps']);
    const last = (await create()).resultFileId!;
    const rows = await db.selectFrom('file').select(['id', 'sha256']).where('purpose', '=', 'folder').execute();
    expect(rows.map((f) => f.id)).toEqual([last]);
    expect((await stored()).filter((n) => !before.includes(n))).toEqual([rows[0]!.sha256]);
    expect([(await fetchIt(first)).statusCode, (await fetchIt(last)).statusCode]).toEqual([404, 200]);
  });

  it('needs both rights, a fresh password and the list of gaps, and runs once at a time', async () => {
    expect((await o.as('owner').post('/folder', { sections: ['care'] })).status).toBe(400);
    await o.as('owner').post('/roles', { name: 'Nur Betrieb', permissions: { workplace: 'read' } });
    const half = client(ctx.app, { cookie: await userWithRole(ctx.app, o.cookies.owner, 'Nur Betrieb', 'halb@example.org') });
    expect([(await half.get('/folder/preview')).status, (await half.post('/folder', { sections: ['gaps'] })).status]).toEqual([403, 403]);
    expect((await o.as('owner').post('/folder', { sections: ['gaps'] })).status).toBe(202);
    const second = await o.as('owner').post('/folder', { sections: ['gaps'] });
    expect([second.status, second.body.title]).toEqual([409, 'Die Mappe wird gerade erstellt.']);
    await db.updateTable('session').set({ mfa_at: new Date(Date.now() - 3_600_000) }).execute();
    expect((await o.as('owner').post('/folder', { sections: ['gaps'] })).body.type).toMatch(/step-up-required$/);
  });

  it('starts over when somebody was anonymised while it was made', async () => {
    const r = await o.as('owner').post('/folder', { sections: FOLDER_SECTIONS });
    const job = await db.selectFrom('job').selectAll().where('id', '=', r.body.id).executeTakeFirstOrThrow();
    const actor = { kind: 'user' as const, id: o.users.owner, userId: o.users.owner, name: 'E', organizationId: o.organizationId, grants: await loadGrants(db, o.users.owner) };
    // Progress is told for the first time after the snapshot: the erasure slips in there.
    let erased = false;
    const progress = async () => {
      if (erased) return;
      erased = true;
      await db.transaction().execute(async (tx) => { await lockErasures(tx, o.organizationId); await tx.deleteFrom('employment').where('person_id', '=', x.people.marek).execute(); await anonymise(tx, o.organizationId, x.people.marek); });
    };
    await expect(runSafetyFolder({ db, job, actor, progress, owned: async () => undefined } as never)).rejects.toThrow('Inzwischen wurde eine Person anonymisiert');
    expect(await db.selectFrom('file').select('id').where('purpose', '=', 'folder').execute()).toEqual([]);
  });

  it('names the section to leave out when it gets too large', async () => {
    await db.updateTable('file').set({ size_bytes: 160 * 1024 * 1024 }).where('name', '=', 'Prüfbericht P5.pdf').execute();
    expect((await preview()).tooLarge).toBe(true);
    const job = await create();
    expect(job).toMatchObject({ status: 'failed', resultFileId: null });
    expect(job.error).toContain('Lass den Abschnitt „Geräte und Prüfungen“ weg');
    await db.updateTable('app_user').set({ ui_language: 'en' }).where('id', '=', o.users.owner).execute();
    expect((await create()).error).toContain('Leave out the section “Equipment and inspections”');
    expect((await create(FOLDER_SECTIONS.filter((s) => s !== 'inspections'))).status).toBe('done');
  });

  it('does not find a paper of another kind or organisation', async () => {
    expect((await fetchIt(x.files.support)).statusCode).toBe(404);
    const id = await addFile(db, o.organizationId, 'folder', 'alt.pdf');
    const { sha256 } = await db.selectFrom('file').select('sha256').where('id', '=', id).executeTakeFirstOrThrow();
    await rm(join(config.filesDir, sha256.slice(0, 2), sha256));
    expect((await fetchIt(id)).statusCode).toBe(410);
  });
});
