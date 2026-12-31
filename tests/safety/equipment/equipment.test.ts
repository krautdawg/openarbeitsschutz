import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { inspectionSheet } from '../../../src/server/pdf/safety/inspectionSheet.ts';
import { reset, testApp } from '../../helpers.ts';
import { addExample, addFile, EXAMPLE_DAY, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeAll(async () => { config.filesDir = await mkdtemp(join(tmpdir(), 'oas-l3-')); config.rateLimitPerMinute = 1_000_000; });
let org: SafetyOrg;
let x: Example;
let owner: ReturnType<SafetyOrg['as']>;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${EXAMPLE_DAY}T10:00:00Z`) });
  await reset(ctx.db);
  org = await safetyOrg(ctx);
  x = await addExample(ctx.db, org.organizationId);
  owner = org.as('owner');
});
afterEach(() => vi.useRealTimers());

const plan = async (key: keyof Example['equipment']) => (await owner.get(`/equipment/${x.equipment[key]}`)).body.plans[0];
const standing = async (key: keyof Example['equipment']) => (await plan(key)).standing;
const good = (extra = {}) => ({ doneOn: '2027-03-15', precision: 'day', scope: 'Sichtprüfung', result: 'ok', defect: null, inspectorName: 'H. Birk', nextDueOn: null, fileId: null, signed: false, ...extra });
const type = (r: { body: { type: string } }) => r.body.type.split('/').pop();

it('shows P1 to P5 as in the worked example', async () => {
  const { items } = (await owner.get('/equipment')).body as { items: { number: string; standing: { state: string; dueOn: string | null }[] }[] };
  const by = Object.fromEntries(items.map((e) => [e.number, e.standing.map((s) => [s.state, s.dueOn])]));
  expect(by).toEqual({ P1: [['due_this_month', '2027-03-31']], P2: [['overdue', '2026-09-14']], P3: [['no_interval', null]], P4: [['defect', '2027-11-22']], P5: [['documented', '2027-05-05']] });
});

it('a later good inspection leaves the old defect open until somebody says it is repaired', async () => {
  expect((await standing('P4')).state).toBe('defect');
  expect((await owner.post(`/inspection-plans/${x.plans.P4}/inspections`, good())).status).toBe(201);
  expect((await standing('P4')).state).toBe('defect');
  const close = `/inspections/${x.inspections.P4}/close-defect`;
  expect(type(await owner.post(close, { closedOn: '2027-03-16', note: 'Hupe getauscht' }))).toBe('future-day');
  expect(type(await owner.post(close, { closedOn: '2026-11-01', note: 'Hupe getauscht' }))).toBe('defect-closed');
  const closed = await owner.post(close, { closedOn: '2027-03-14', note: 'Hupe getauscht' });
  expect(closed.body).toMatchObject({ defect: 'Hupe defekt', defectClosedOn: '2027-03-14', defectClosedNote: 'Hupe getauscht' });
  expect((await standing('P4')).state).not.toBe('defect');
  expect(type(await owner.post(close, { closedOn: '2027-03-14', note: 'noch einmal' }))).toBe('no-open-defect');
});

it('takes the next day from the report instead of the own period', async () => {
  const r = await owner.post(`/inspection-plans/${x.plans.P2}/inspections`, good({ nextDueOn: '2027-09-14' }));
  expect(r.body).toMatchObject({ nextDueOn: '2027-09-14' });
  expect((await standing('P2')).dueOn).toBe('2027-09-14');
  expect(type(await owner.post(`/inspection-plans/${x.plans.P2}/inspections`, good({ nextDueOn: '2027-03-15' })))).toBe('inspection-next');
});

it('stores a report with the signature tick, keeps it from changing under it, and takes it off with a reason', async () => {
  const made = await owner.post(`/inspection-plans/${x.plans.P3}/inspections`, good({ inspectorName: null }));
  const { id } = made.body;
  const file = await addFile(ctx.db, org.organizationId, 'records', 'Bericht.pdf');
  const other = await addFile(ctx.db, org.organizationId, 'records', 'Bericht neu.pdf');
  const foreign = await addFile(ctx.db, org.organizationId, 'workplace', 'Fremd.pdf');
  expect(type(await owner.put(`/inspections/${id}/proof`, { fileId: file, signed: true }))).toBe('inspection-signed');
  expect((await owner.put(`/inspections/${id}/proof`, { fileId: foreign, signed: false })).status).toBeGreaterThanOrEqual(400);
  expect((await owner.patch(`/inspections/${id}`, { inspectorName: 'H. Birk' })).status).toBe(200);
  expect((await owner.put(`/inspections/${id}/proof`, { fileId: file, signed: true })).body).toMatchObject({ file: { name: 'Bericht.pdf' }, signed: true });
  expect(type(await owner.patch(`/inspections/${id}`, { doneOn: '2027-03-01' }))).toBe('proof-fixed');
  // Another paper only after the first one was taken off with a reason; the tick alone can be corrected.
  expect(type(await owner.put(`/inspections/${id}/proof`, { fileId: other, signed: false }))).toBe('proof-fixed');
  expect(await ctx.db.selectFrom('file').select('id').where('id', '=', file).execute()).toHaveLength(1);
  expect((await owner.put(`/inspections/${id}/proof`, { fileId: file, signed: false })).body).toMatchObject({ file: { name: 'Bericht.pdf' }, signed: false });
  const off = (body: object) => ctx.app.inject({ method: 'DELETE', url: `/api/v1/inspections/${id}/proof`, headers: { cookie: org.cookies.owner }, payload: body });
  expect((await off({})).statusCode).toBe(400);
  expect((await off({ reason: 'falsches Gerät' })).json()).toMatchObject({ file: null, signed: false });
  expect((await off({ reason: 'falsches Gerät' })).statusCode).toBe(409);
  const log = await ctx.db.selectFrom('audit_event').select(['action', 'diff']).where('entity_id', '=', id).orderBy('id').execute();
  expect(log.map((l) => l.action)).toEqual(['inspection.created', 'inspection.updated', 'proof.attached', 'proof.attached', 'proof.removed']);
  expect(JSON.stringify(log)).not.toContain('H. Birk');
  expect(JSON.stringify(log.at(-1))).toContain('falsches Gerät');
});

it('counts regulated equipment from the day that was due, and offers its periods to nothing else', async () => {
  const make = async (annex3: boolean) => {
    const e = (await owner.post('/equipment', { number: annex3 ? 'K1' : 'K2', name: 'Kran', location: null, pieces: 1, supervised: false, annex3 })).body;
    expect(e.annex3).toBe(annex3);
    const p = (await owner.post(`/equipment/${e.id}/plans`, { name: 'Prüfung', needsSignature: false, firstDueOn: null })).body;
    await owner.post(`/inspection-plans/${p.id}/intervals`, { validFrom: EXAMPLE_DAY, months: 12, once: false, basis: 'own', reason: 'Beispiel', preview: false });
    for (const doneOn of ['2026-01-10', '2027-03-09']) expect((await owner.post(`/inspection-plans/${p.id}/inspections`, good({ doneOn }))).status).toBe(201);
    return (await owner.get(`/equipment/${e.id}`)).body.plans[0].standing.dueOn;
  };
  expect([await make(true), await make(false)]).toEqual(['2028-01-10', '2028-03-09']);
});

it('adds equipment, a plan and a period with a preview, and edits with If-Match', async () => {
  const e = await owner.post('/equipment', { number: 'P6', name: 'Bandsäge', location: 'Werkstatt', pieces: 1, supervised: false });
  expect(e.status).toBe(201);
  expect(type(await owner.post('/equipment', { number: 'P6', name: 'Andere', location: null, pieces: 1, supervised: false }))).toBe('equipment-number-key');
  const p = await owner.post(`/equipment/${e.body.id}/plans`, { name: 'Prüfung', needsSignature: true, firstDueOn: '2027-04-01' });
  expect(p.body.standing).toMatchObject({ dueOn: '2027-04-01' });
  expect(type(await owner.post(`/equipment/${e.body.id}/plans`, { name: 'Prüfung', needsSignature: true, firstDueOn: null }))).toBe('plan-name-key');
  await owner.post(`/inspection-plans/${p.body.id}/inspections`, good());
  const rule = { validFrom: EXAMPLE_DAY, months: 6, once: false, basis: 'own', reason: 'Dauerbetrieb' };
  const seen = await owner.post(`/inspection-plans/${p.body.id}/intervals`, { ...rule, preview: true });
  expect(seen.body.rule).toBeNull();
  expect(seen.body.changes[0].after.dueOn).toBe('2027-09-15');
  expect((await owner.get(`/equipment/${e.body.id}`)).body.plans[0].rules).toEqual([]);
  await owner.post(`/inspection-plans/${p.body.id}/intervals`, { ...rule, preview: false });
  const now = await owner.get(`/equipment/${e.body.id}`);
  expect(now.body.plans[0].standing.dueOn).toBe('2027-09-15');
  const patch = (version: string) => ctx.app.inject({ method: 'PATCH', url: `/api/v1/equipment/${e.body.id}`, headers: { cookie: org.cookies.owner, 'if-match': version }, payload: { location: 'Montage' } });
  expect((await patch('"alt"')).statusCode).toBe(412);
  expect((await patch(String(now.headers.etag))).json().location).toBe('Montage');
});

it('retires equipment, and never with an open defect nobody mentions', async () => {
  const url = `/equipment/${x.equipment.P4}/retire`;
  expect(type(await owner.post(url, { retiredOn: '2027-03-16' }))).toBe('future-day');
  expect(type(await owner.post(url, { retiredOn: '2026-01-01' }))).toBe('retired-before-inspection');
  expect(type(await owner.post(url, { retiredOn: EXAMPLE_DAY }))).toBe('defect-open');
  expect(type(await owner.patch(`/inspection-plans/${x.plans.P4}`, { endedOn: EXAMPLE_DAY }))).toBe('defect-open');
  const r = await owner.post(url, { retiredOn: EXAMPLE_DAY, defectNote: 'verschrottet' });
  expect(r.body).toMatchObject({ retiredOn: EXAMPLE_DAY, plans: [{ inspections: [{ defectClosedNote: 'verschrottet' }] }] });
  expect(type(await owner.post(url, { retiredOn: EXAMPLE_DAY }))).toBe('equipment-retired');
  expect(type(await owner.post(`/inspection-plans/${x.plans.P4}/inspections`, good()))).toBe('equipment-retired');
  expect((await owner.get('/equipment')).body.items).toHaveLength(4);
  expect((await owner.get('/equipment?retired=true')).body.items.map((e: { number: string }) => e.number)).toEqual(['P4']);
});

it('ends a plan and opens it again', async () => {
  expect((await owner.patch(`/inspection-plans/${x.plans.P2}`, { endedOn: '2027-03-14' })).body.standing).toBeNull();
  expect(type(await owner.post(`/inspection-plans/${x.plans.P2}/inspections`, good()))).toBe('plan-ended');
  expect((await owner.patch(`/inspection-plans/${x.plans.P2}`, { endedOn: null })).body.standing.state).toBe('overdue');
});

it('searches literally and pages through every row once', async () => {
  const names = async (q: string) => (await owner.get(`/equipment?q=${encodeURIComponent(q)}`)).body.items.map((e: { number: string }) => e.number);
  expect(await names('HOF')).toEqual(['P4']);
  expect(await names('%')).toEqual([]);
  const seen: string[] = [];
  let cursor: string | null = '';
  while (cursor !== null) { const p: { body: { items: { number: string }[]; nextCursor: string | null } } = await owner.get(`/equipment?limit=2${cursor && `&cursor=${cursor}`}`); seen.push(...p.body.items.map((e) => e.number)); cursor = p.body.nextCursor; }
  expect(seen.sort()).toEqual(['P1', 'P2', 'P3', 'P4', 'P5']);
});

it('prints the own sheet, for own plans only', async () => {
  const pdf = await ctx.app.inject({ url: `/api/v1/equipment/inspection-sheet.pdf?planIds=${x.plans.P1}&planIds=${x.plans.P2}`, headers: { cookie: org.cookies.owner } });
  expect(pdf.statusCode).toBe(200);
  expect(pdf.headers['content-type']).toBe('application/pdf');
  expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  expect((await ctx.app.inject({ url: `/api/v1/equipment/inspection-sheet.pdf?planIds=${x.equipment.P1}`, headers: { cookie: org.cookies.owner } })).statusCode).toBe(404);
  const p = { equipment: 'Säge', number: null, location: null, name: 'Prüfung', supervised: false, annex3: false, dueOn: null, duePrecision: 'day' as const };
  const pages = async (n: number) => (await inspectionSheet({ business: 'Beispiel', printedOn: EXAMPLE_DAY, demo: false, plans: Array.from({ length: n }, () => p) })).toString('latin1').match(/\/Type \/Page\b/g)!.length;
  expect([await pages(4), await pages(5)]).toEqual([1, 2]);
});
