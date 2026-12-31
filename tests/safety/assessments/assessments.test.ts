import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Assessment } from '../../../src/shared/safety/assessments.ts';
import type { Measure } from '../../../src/shared/safety/measures.ts';
import { addDays, todayIn } from '../../../src/shared/dates.ts';
import { config } from '../../../src/server/config.ts';
import { extensions } from '../../../src/server/extensions.ts';
import { sha256Of } from '../../../src/server/files/store.ts';
import { Problem } from '../../../src/server/http/problem.ts';
import { assessmentPaper } from '../../../src/server/pdf/safety/assessment.ts';
import { standingOf } from '../../../src/server/safety/standing.ts';
import { reset, testApp } from '../../helpers.ts';
import { addExample, addFile, EXAMPLE_DAY, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';
import { FORBIDDEN } from '../words.test.ts';
import { pdfText } from './pdfText.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'oas-assessment-'));
const ctx = await testApp();
afterAll(() => ctx.close());
const today = todayIn('Europe/Berlin');
const tomorrow = addDays(today, 1);
const NOBODY = '00000000-0000-4000-8000-000000000001';
let o: SafetyOrg;
let x: Example;
beforeEach(async () => {
  await reset(ctx.db);
  o = await safetyOrg(ctx);
  x = await addExample(ctx.db, o.organizationId);
});

type Answer = { status: number; body: { type?: string; detail?: string; errors?: { field: string }[]; hazards?: { key: string }[] } };
const refused = (r: unknown) => { const { status, body } = r as Answer; return [status, body.type?.split('/').at(-1), body.errors?.map((e) => e.field)]; };
const ok = <T>(r: { status: number; body: unknown }) => { expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r.body as T; };
const boss = () => o.as('owner');
const upload = async (name: string, bytes: Buffer) => {
  const r = await ctx.app.inject({ method: 'POST', url: '/api/v1/safety-files?module=workplace', headers: { cookie: o.cookies.owner, 'content-type': 'application/octet-stream', 'x-file-name': name }, payload: bytes });
  expect(r.statusCode, r.body).toBe(201);
  return (r.json() as { id: string }).id;
};
const document = (id: string, cookie = o.cookies.owner) => ctx.app.inject({ url: `/api/v1/assessment-versions/${id}/document.pdf`, headers: { cookie } });
/** An own assessment with a draft and one hazard that needs action. */
async function draft(needsAction = true) {
  const a = ok<Assessment>(await boss().post('/assessments', { title: 'Lager', activityIds: [x.activities.Helfer] }));
  const v = ok<Assessment>(await boss().post(`/assessments/${a.id}/versions`, { origin: 'own' })).versions[0]!;
  ok(await boss().patch(`/assessment-versions/${v.id}`, { assessedOn: today, assessedBy: 'H. Birk' }));
  return ok<Assessment>(await boss().put(`/assessment-versions/${v.id}/hazards`, { hazards: [{ source: 1, description: 'Regal kippt', needsAction }] }));
}
const release = (a: Assessment, body: object = {}) => boss().post(`/assessment-versions/${a.versions[0]!.id}/release`, { expected: a.versions[0]!.checksum, reviewOn: tomorrow, ...body });

describe('an assessment from another tool', () => {
  it('keeps the file unchanged, tied to its activities, and freezes it with its sum', async () => {
    const bytes = Buffer.concat([Buffer.from('%PDF-1.4 '), Buffer.from([0, 255, 13, 10]), Buffer.from('fremdes Werkzeug')]);
    const a = ok<Assessment>(await boss().post('/assessments', { title: 'Büro', activityIds: [x.activities.Helfer, x.activities.Azubi] }));
    expect(a).toMatchObject({ reviewOn: null, versions: [], standing: { state: 'no_interval' }, support: { kind: 'support' } });
    const v = ok<Assessment>(await boss().post(`/assessments/${a.id}/versions`, { origin: 'file' })).versions[0]!;
    expect(refused(await boss().get(`/assessment-versions/${v.id}/document.pdf`))).toEqual([404, 'not-found', undefined]);
    const first = await upload('erste.pdf', Buffer.from('%PDF-1.4 erste'));
    const fileId = await upload('gbu.pdf', bytes);
    ok(await boss().patch(`/assessment-versions/${v.id}`, { fileId: first }));
    const d = ok<Assessment>(await boss().patch(`/assessment-versions/${v.id}`, { fileId, tool: 'Beispielwerkzeug', assessedOn: '2026-05-04', assessedBy: 'H. Birk' }));
    // The replaced upload is gone, the new one stays.
    expect(await ctx.db.selectFrom('file').select(['id', 'retention_class']).where('id', 'in', [first, fileId]).execute()).toEqual([{ id: fileId, retention_class: 'document' }]);
    expect(refused(await boss().put(`/assessment-versions/${v.id}/hazards`, { hazards: [] }))).toEqual([422, 'version-origin', ['hazards']]);
    const r = ok<Assessment>(await release(d));
    expect(r).toMatchObject({ released: 1, draft: false, reviewOn: tomorrow, activities: [{ name: 'Azubi' }, { name: 'Helfer' }], standing: { state: 'due_soon' } });
    expect(r.versions[0]).toMatchObject({ frozenSha256: sha256Of(bytes), releasedBy: 'Erika Mustermann', checksum: null, file: { id: fileId, name: 'gbu.pdf' } });
    const pdf = await document(v.id, o.cookies.reader);
    expect([pdf.statusCode, pdf.headers['content-type'], pdf.rawPayload.equals(bytes)]).toEqual([200, 'application/pdf', true]);
  });

  it('takes DOCX here, and a proof of a measure does not', async () => {
    const docx = await upload('gbu.docx', Buffer.from('PK\x03\x04[Content_Types].xml word/document.xml', 'latin1'));
    const a = ok<Assessment>(await boss().post('/assessments', { title: 'Büro' }));
    const v = ok<Assessment>(await boss().post(`/assessments/${a.id}/versions`, { origin: 'file' })).versions[0]!;
    ok(await boss().patch(`/assessment-versions/${v.id}`, { fileId: docx }));
    expect((await document(v.id)).headers['content-disposition']).toMatch(/^attachment/);
    expect(refused(await boss().post(`/measures/${x.measures.M2}/done`, { doneOn: today, fileId: docx }))).toEqual([415, 'file-type', undefined]);
    expect(refused(await boss().patch(`/assessment-versions/${v.id}`, { fileId: await addFile(ctx.db, o.organizationId, 'records', 'x.pdf') }))).toEqual([404, 'not-found', undefined]);
  });
});

describe('release', () => {
  it('works with a full storage, where an upload is refused and stores nothing', async () => {
    const a = await draft(false);
    const files = () => ctx.db.selectFrom('file').select('id').execute();
    const before = (await files()).length;
    const full = { name: 'full', limits: { assertCanAdd: async ({ what }: { what: string }) => { if (what === 'file') throw new Problem(402, 'plan-limit', 'Der Speicher ist voll.'); } } };
    extensions.push(full);
    try {
      const photo = await ctx.app.inject({ method: 'POST', url: '/api/v1/safety-files?module=records', headers: { cookie: o.cookies.owner, 'content-type': 'application/octet-stream', 'x-file-name': 'liste.pdf' }, payload: Buffer.from('%PDF-1.4 Liste') });
      expect([photo.statusCode, (await files()).length]).toEqual([402, before]);
      const r = ok<Assessment>(await release(a));
      expect(r).toMatchObject({ released: 1, draft: false });
      expect((await files()).length).toBe(before + 1);
      expect((await document(r.versions[0]!.id)).rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    } finally {
      extensions.splice(extensions.indexOf(full), 1);
    }
  });

  it('names the hazard without a measure, then freezes text, paper and sum', async () => {
    const a = await draft();
    const bare = await release(a);
    expect(refused(bare)).toEqual([409, 'hazard-without-measure', undefined]);
    expect((bare as Answer).body).toMatchObject({ detail: 'Noch ohne Maßnahme: „Regal kippt“.', hazards: [{ key: a.versions[0]!.hazards[0]!.key }] });
    ok(await boss().post('/measures', { assessmentId: a.id, hazardKey: a.versions[0]!.hazards[0]!.key, text: 'Regal an der Wand befestigen', level: 'technical', responsibleName: 'H. Birk', dueOn: tomorrow }));
    // Somebody added the measure since the page was read: the sum of the old page no longer fits.
    expect(refused(await release(a))).toEqual([409, 'draft-changed', undefined]);
    const seen = ok<Assessment>(await boss().get(`/assessments/${a.id}`));
    expect(refused(await release(seen, { reviewOn: addDays(today, -1) }))).toEqual([422, 'review-past', ['reviewOn']]);
    const r = ok<Assessment>(await release(seen));
    const v = r.versions[0]!;
    const pdf = await document(v.id);
    expect(sha256Of(pdf.rawPayload)).toBe(v.frozenSha256);
    const text = await pdfText(pdf.rawPayload);
    for (const part of ['Gefährdungsbeurteilung: Lager', 'Fassung 1, freigegeben', 'Regal kippt', 'Regal an der Wand befestigen', 'Helfer', 'Erika Mustermann', 'Seite 1 von']) expect(text).toContain(part);
    expect(text).not.toMatch(/Entwurf/);
    expect(text).not.toMatch(FORBIDDEN);
    expect(text).not.toMatch(/OpenArbeitsschutz/);

    // Frozen: every way to change it is refused, and what happens later does not reach the paper.
    expect(refused(await boss().patch(`/assessment-versions/${v.id}`, { assessedBy: 'Jemand' }))).toEqual([409, 'version-frozen', undefined]);
    expect(refused(await boss().put(`/assessment-versions/${v.id}/hazards`, { hazards: [] }))).toEqual([409, 'version-frozen', undefined]);
    expect(refused(await boss().del(`/assessment-versions/${v.id}`))).toEqual([409, 'version-frozen', undefined]);
    expect(refused(await release(seen))).toEqual([409, 'version-frozen', undefined]);
    ok(await boss().post(`/measures/${r.measures[0]!.id}/done`, { doneOn: today }));
    ok(await boss().patch(`/assessments/${a.id}`, { title: 'Lager neu' }));
    expect((await document(v.id)).rawPayload.equals(pdf.rawPayload)).toBe(true);

    // Bytes that no longer fit the sum are not handed out.
    await writeFile(join(config.filesDir, v.frozenSha256!.slice(0, 2), v.frozenSha256!), 'gefälscht');
    expect((await document(v.id)).statusCode).toBe(500);
  });

  it('an activity added after the release is not covered until a version with it is released', async () => {
    const a = await draft(false);
    ok(await release(a));
    const covers = async () => {
      const { activities } = ok<Assessment>(await boss().get(`/assessments/${a.id}`));
      const open = (ok<{ key: string }[]>(await boss().get('/gaps'))).map((g) => g.key);
      return activities.map((c) => [c.name, c.released, open.includes(`assessment:${c.id}`)]).sort();
    };
    expect(await covers()).toEqual([['Helfer', true, false]]);
    const ids = [x.activities.Helfer!, x.activities.Azubi!];
    ok(await boss().patch(`/assessments/${a.id}`, { activityIds: ids }));
    expect(await covers()).toEqual([['Azubi', false, true], ['Helfer', true, false]]);
    const next = ok<Assessment>(await boss().post(`/assessments/${a.id}/versions`, { origin: 'own', reason: 'Azubi dazu' }));
    const v = next.versions.find((w) => !w.releasedAt)!;
    ok(await boss().patch(`/assessment-versions/${v.id}`, { assessedOn: today, assessedBy: 'H. Birk' }));
    const seen = ok<Assessment>(await boss().get(`/assessments/${a.id}`)).versions.find((w) => w.id === v.id)!;
    ok(await boss().post(`/assessment-versions/${v.id}/release`, { expected: seen.checksum, reviewOn: tomorrow }));
    expect(await covers()).toEqual([['Azubi', true, false], ['Helfer', true, false]]);
    await expect(ctx.db.deleteFrom('version_activity').where('version_id', '=', v.id).execute()).rejects.toThrow();
  });

  it('asks for the day, the person and at least one hazard, and for a fresh confirmation', async () => {
    const a = ok<Assessment>(await boss().post('/assessments', { title: 'Leer' }));
    const d = ok<Assessment>(await boss().post(`/assessments/${a.id}/versions`, { origin: 'own' }));
    expect(refused(await release(d))).toEqual([422, 'version-released', ['assessedOn', 'assessedBy', 'hazards']]);
    expect(refused(await boss().patch(`/assessment-versions/${d.versions[0]!.id}`, { assessedOn: tomorrow }))).toEqual([422, 'future-day', ['assessedOn']]);
    expect(refused(await boss().patch(`/assessment-versions/${d.versions[0]!.id}`, { fileId: x.files.support }))).toEqual([422, 'version-origin', ['fileId']]);
    await sql`update session set mfa_at = now() - interval '1 hour'`.execute(ctx.db);
    expect(refused(await release(d))).toEqual([403, 'step-up-required', undefined]);
  });

  it('an own draft prints as such', async () => {
    const a = await draft(false);
    const text = await pdfText((await document(a.versions[0]!.id)).rawPayload);
    expect(text).toContain('Entwurf, Fassung 1, nicht freigegeben');
    expect(text).toContain('Dazu ist nichts eingetragen.');
  });

  it('a long assessment keeps every row and counts its pages', async () => {
    const a = await draft(false);
    const v = { ...a.versions[0]!, hazards: Array.from({ length: 60 }, (_, i) => ({ key: crypto.randomUUID(), source: (i % 6) + 1, description: `Gefährdung Nummer ${i} mit einer längeren Beschreibung, die über mehrere Zeilen laufen kann`, needsAction: true })) };
    const text = await pdfText(await assessmentPaper({ business: 'Tischlerei Beispielholz', assessment: a, version: v, demo: true }));
    for (let i = 0; i < 60; i++) expect(text).toContain(`Nummer ${i} mit`);
    const pages = Number(/Seite 1 von (\d+)/.exec(text)![1]);
    expect(pages).toBeGreaterThan(2);
    expect(text.match(/Seite \d+ von/g)).toHaveLength(pages);
    expect(text).toContain('Beispiel, frei erfunden');
  });
});

describe('a new version', () => {
  it('needs a reason, takes the hazards with their keys, and doubles no measure', async () => {
    expect(refused(await boss().post(`/assessments/${x.assessment}/versions`, { origin: 'own' }))).toEqual([422, 'version-reason', ['reason']]);
    const a = ok<Assessment>(await boss().post(`/assessments/${x.assessment}/versions`, { origin: 'own', reason: 'Neue Säge' }));
    expect(refused(await boss().post(`/assessments/${x.assessment}/versions`, { origin: 'own', reason: 'Noch eine' }))).toEqual([409, 'version-one-draft', undefined]);
    const [two, one] = a.versions;
    expect([two!.number, two!.releasedAt, one!.number]).toEqual([2, null, 1]);
    expect(two!.hazards).toEqual(one!.hazards);
    expect(a.measures.map((m) => m.id).sort()).toEqual(Object.values(x.measures).sort());
    // One hazard goes: its measure stays, the old version still names it.
    const kept = two!.hazards.filter((h) => h.key !== x.hazards.floor);
    const b = ok<Assessment>(await boss().put(`/assessment-versions/${two!.id}/hazards`, { hazards: [...kept, { source: 6, description: 'Zeitdruck vor Lieferungen', needsAction: false }] }));
    expect(b.versions.map((v) => v.hazards.length)).toEqual([3, 3]);
    expect(b.measures.find((m) => m.id === x.measures.M3)!.hazardKey).toBe(x.hazards.floor);
    expect((await document(one!.id)).statusCode).toBe(200);
    // A deleted draft frees its number and takes only its own hazards along.
    const added = b.versions[0]!.hazards.find((h) => h.source === 6)!.key;
    const m = ok<Measure>(await boss().post('/measures', { assessmentId: a.id, hazardKey: added, text: 'Puffer einplanen', responsibleName: 'H. Birk', dueOn: tomorrow }));
    expect((await boss().del(`/assessment-versions/${two!.id}`)).status).toBe(204);
    const c = ok<Assessment>(await boss().get(`/assessments/${a.id}`));
    expect([c.versions.length, c.draft, c.measures.find((y) => y.id === m.id)!.hazardKey]).toEqual([1, false, null]);
  });

  it('refuses foreign and doubled hazard keys and a list somebody else has changed', async () => {
    const a = await draft();
    const v = a.versions[0]!;
    const h = v.hazards[0]!;
    const put = (hazards: object[]) => boss().put(`/assessment-versions/${v.id}/hazards`, { hazards });
    expect(refused(await put([{ ...h, key: x.hazards.saw }]))).toEqual([422, 'hazard-key', ['hazards']]);
    expect(refused(await put([h, h]))).toEqual([422, 'hazard-key', ['hazards']]);
    ok(await put([h, { source: 2, description: 'Staub', needsAction: false }]));
    const stale = await ctx.app.inject({ method: 'PUT', url: `/api/v1/assessment-versions/${v.id}/hazards`, headers: { cookie: o.cookies.owner, 'if-match': `"${v.version}"` }, payload: { hazards: [] } });
    expect(stale.statusCode).toBe(412);
  });

  it('two people start one at once: only one draft is there', async () => {
    const both = await Promise.all([1, 2].map((n) => boss().post(`/assessments/${x.assessment}/versions`, { origin: 'own', reason: `Grund ${n}` })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});

describe('review and end', () => {
  it('is open from the review day on, and gets that day only with a release', async () => {
    const [review] = await standingOf(ctx.db, o.organizationId, EXAMPLE_DAY, { kinds: ['review'] });
    expect(review).toMatchObject({ state: 'overdue', group: 'now', dueOn: '2027-03-02', path: `/beurteilung/${x.assessment}` });
    const a = await draft();
    expect(refused(await boss().patch(`/assessments/${a.id}`, { reviewOn: tomorrow }))).toEqual([422, 'review-before-release', ['reviewOn']]);
    expect(ok<Assessment>(await boss().patch(`/assessments/${x.assessment}`, { reviewOn: '2099-01-01', activityIds: [x.activities.Azubi] }))).toMatchObject({ reviewOn: '2099-01-01', activities: [{ name: 'Azubi' }], title: 'Werkstatt und Montage' });
    expect(refused(await boss().patch(`/assessments/${x.assessment}`, { activityIds: [NOBODY] }))).toEqual([404, 'not-found', undefined]);
  });

  it('ends with the day it may be deleted, leaves the list, and takes nothing new', async () => {
    const close = (body: object, id = x.assessment) => boss().post(`/assessments/${id}/close`, body);
    expect(refused(await close({ closedOn: tomorrow, deleteAfter: tomorrow }))).toEqual([422, 'future-day', ['closedOn']]);
    expect(refused(await close({ closedOn: today, deleteAfter: addDays(today, -1) }))).toEqual([422, 'assessment-closed', ['deleteAfter']]);
    const a = await draft();
    expect(refused(await close({ closedOn: today, deleteAfter: tomorrow }, a.id))).toEqual([409, 'version-one-draft', undefined]);
    ok(await close({ closedOn: today, deleteAfter: tomorrow }));
    // The day can be corrected.
    expect(ok<Assessment>(await close({ closedOn: today, deleteAfter: '2099-01-01' }))).toMatchObject({ closedOn: today, deleteAfter: '2099-01-01', standing: null });
    for (const r of [await boss().patch(`/assessments/${x.assessment}`, { title: 'x' }), await boss().post(`/assessments/${x.assessment}/versions`, { origin: 'own', reason: 'Doch noch' })]) expect(refused(r)).toEqual([409, 'assessment-ended', undefined]);
    expect(ok<Assessment[]>(await boss().get('/assessments')).map((r) => [r.title, r.closedOn, r.openMeasures])).toEqual([['Lager', null, 0], ['Werkstatt und Montage', today, 2]]);
    expect(await ctx.db.selectFrom('assessment').select('id').execute()).toHaveLength(2);
  });
});
