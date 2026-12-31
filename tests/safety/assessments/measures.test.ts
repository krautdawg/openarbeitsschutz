import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, expect, it } from 'vitest';
import type { Measure } from '../../../src/shared/safety/measures.ts';
import { addDays, todayIn } from '../../../src/shared/dates.ts';
import { config } from '../../../src/server/config.ts';
import { client, reset, testApp, userWithRole } from '../../helpers.ts';
import { addExample, addFile, EXAMPLE_DAY, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';
import { standingOf } from '../../../src/server/safety/standing.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'oas-measure-'));
const ctx = await testApp();
afterAll(() => ctx.close());
const today = todayIn('Europe/Berlin');
const tomorrow = addDays(today, 1);
let o: SafetyOrg;
let x: Example;
beforeEach(async () => {
  await reset(ctx.db);
  o = await safetyOrg(ctx);
  x = await addExample(ctx.db, o.organizationId);
});
const boss = () => o.as('owner');
const refused = (r: { status: number; body: { type?: string; errors?: { field: string }[] } }) => [r.status, r.body.type?.split('/').at(-1), r.body.errors?.map((e) => e.field)];
const ok = <T>(r: { status: number; body: unknown }) => { expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r.body as T; };
const list = async (query = '') => ok<{ items: Measure[]; nextCursor: string | null }>(await boss().get(`/measures${query}`));
const add = async (body: object = {}) => ok<Measure>(await boss().post('/measures', { text: 'Absaugung reinigen', responsibleName: 'H. Birk', dueOn: today, ...body }));
const states = async () => Object.fromEntries((await standingOf(ctx.db, o.organizationId, EXAMPLE_DAY, { kinds: ['measure'] })).map((r) => [r.measureId, r.state]));

it('shows the example as the due list does', async () => {
  expect(await states()).toEqual({ [x.measures.M1]: 'check_effect', [x.measures.M2]: 'due_soon' });
  expect((await list()).items.map((m) => m.id)).toEqual([x.measures.M1, x.measures.M2]);
  expect((await list('?status=done')).items.map((m) => [m.id, m.state])).toEqual([[x.measures.M3, null]]);
  expect((await list(`?id=${x.measures.M3}`)).items).toHaveLength(1);
});

it('pages through the list without a gap, also when days are equal', async () => {
  for (let i = 0; i < 4; i++) await add();
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const p = await list(`?status=all&limit=3${cursor ? `&cursor=${cursor}` : ''}`);
    seen.push(...p.items.map((m) => m.id));
    cursor = p.nextCursor;
  } while (cursor);
  expect([seen.length, new Set(seen).size]).toEqual([7, 7]);
  expect((await boss().get('/measures?cursor=2027-02-31_x')).status).toBe(400);
});

it('done and effective are two entries, each with its day and person', async () => {
  const m = await add({ responsibleName: null, responsiblePersonId: x.people.joerg });
  expect(m).toMatchObject({ responsibleName: 'Weiß, Jörg', state: 'due_today', group: 'now' });
  const check = { checkedOn: today, checkedBy: 'H. Birk', effective: true };
  expect(refused(await boss().post(`/measures/${m.id}/check`, check))).toEqual([422, 'measure-checked', ['checkedOn']]);
  expect(refused(await boss().post(`/measures/${m.id}/done`, { doneOn: tomorrow }))).toEqual([422, 'future-day', ['doneOn']]);
  expect(ok(await boss().post(`/measures/${m.id}/done`, { doneOn: today }))).toMatchObject({ state: 'check_effect', group: 'clarify', doneFile: null });
  // The proof can follow; once it is there, the entry stands.
  const fileId = await addFile(ctx.db, o.organizationId, 'workplace', 'Foto.pdf');
  expect(ok(await boss().post(`/measures/${m.id}/done`, { doneOn: today, fileId }))).toMatchObject({ doneFile: { id: fileId } });
  expect(refused(await boss().post(`/measures/${m.id}/done`, { doneOn: today }))).toEqual([409, 'measure-done', undefined]);
  expect(refused(await boss().patch(`/measures/${m.id}`, { text: 'Anders' }))).toEqual([409, 'measure-done', undefined]);
  expect(refused(await boss().del(`/measures/${m.id}`))).toEqual([409, 'measure-done', undefined]);
  expect(refused(await boss().post(`/measures/${m.id}/check`, { ...check, checkedOn: addDays(today, -1) }))).toEqual([422, 'measure-checked', ['checkedOn']]);
  expect(refused(await boss().post(`/measures/${m.id}/check`, { ...check, checkedOn: tomorrow }))).toEqual([422, 'future-day', ['checkedOn']]);
  expect(ok(await boss().post(`/measures/${m.id}/check`, check))).toMatchObject({ state: null, group: null, effective: true });
  expect(refused(await boss().post(`/measures/${m.id}/check`, check))).toEqual([409, 'measure-checked', undefined]);
});

it('one that did not work needs a note, and stays until another one follows it', async () => {
  const check = (note?: string) => boss().post(`/measures/${x.measures.M3}/check`, { checkedOn: today, checkedBy: 'H. Birk', effective: false, note });
  ok(await boss().post(`/measures/${x.measures.M3}/reopen`, { reason: 'Markierung ist weg' }));
  ok(await boss().post(`/measures/${x.measures.M3}/done`, { doneOn: today }));
  expect(refused(await check())).toEqual([422, 'measure-ineffective', ['note']]);
  expect(ok(await check('Farbe hält nicht'))).toMatchObject({ state: 'ineffective', group: 'now' });
  const follow = { text: 'Laufweg mit Leisten abgrenzen', responsibleName: 'H. Birk', dueOn: tomorrow, assessmentId: x.assessment, hazardKey: x.hazards.floor, replacesId: x.measures.M3 };
  expect(refused(await boss().post('/measures', { ...follow, assessmentId: null, hazardKey: null }))).toEqual([422, 'measure-replaces', ['replacesId']]);
  expect(refused(await boss().post('/measures', { ...follow, replacesId: x.measures.M2 }))).toEqual([422, 'measure-replaces', ['replacesId']]);
  const next = await add(follow);
  expect((await list(`?id=${x.measures.M3}`)).items[0]).toMatchObject({ state: null, replacedById: next.id });
  expect(await states()).not.toHaveProperty(x.measures.M3);
  expect(refused(await boss().post('/measures', follow))).toEqual([409, 'measure-replaced', undefined]);
  expect(refused(await boss().post(`/measures/${x.measures.M3}/reopen`, { reason: 'Versehen' }))).toEqual([409, 'measure-replaced', undefined]);
  // Without its successor it is open again.
  expect((await boss().del(`/measures/${next.id}`)).status).toBe(204);
  expect((await list(`?id=${x.measures.M3}`)).items[0]).toMatchObject({ state: 'ineffective' });
});

it('reopening clears both entries, lets go of the proof and keeps the reason in the log', async () => {
  expect(refused(await boss().post(`/measures/${x.measures.M2}/reopen`, { reason: 'Versehen' }))).toEqual([409, 'measure-open', undefined]);
  expect(ok(await boss().post(`/measures/${x.measures.M1}/reopen`, { reason: 'Falsche Säge' }))).toMatchObject({ doneOn: null, doneFile: null, checkedOn: null });
  expect(await ctx.db.selectFrom('file').select('id').where('id', '=', x.files.measure).execute()).toEqual([]);
  const log = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'measure.reopened').executeTakeFirstOrThrow();
  expect(JSON.stringify(log.diff)).toContain('Falsche Säge');
});

it('names exactly one person, of this business, and a hazard of this assessment', async () => {
  const post = (body: object) => boss().post('/measures', { text: 'x', dueOn: today, ...body });
  expect(refused(await post({}))).toEqual([422, 'measure-who', ['responsibleName']]);
  expect(refused(await post({ responsibleName: 'A', responsiblePersonId: x.people.joerg }))).toEqual([422, 'measure-who', ['responsibleName']]);
  expect(refused(await post({ responsiblePersonId: x.assessment }))).toEqual([404, 'not-found', undefined]);
  expect(refused(await post({ responsibleName: 'A', hazardKey: x.hazards.saw }))).toEqual([422, 'measure-hazard', ['hazardKey']]);
  expect(refused(await post({ responsibleName: 'A', assessmentId: x.assessment, hazardKey: x.assessment }))).toEqual([422, 'measure-hazard', ['hazardKey']]);
  await ctx.db.updateTable('person').set({ status: 'archived' }).where('id', '=', x.people.marek).execute();
  expect(refused(await post({ responsiblePersonId: x.people.marek }))).toEqual([422, 'measure-person', ['responsiblePersonId']]);
  const m = await add();
  expect(ok(await boss().patch(`/measures/${m.id}`, { responsibleName: null, responsiblePersonId: x.people.ayla, dueOn: tomorrow }))).toMatchObject({ responsibleName: 'Demir, Ayla', dueOn: tomorrow, text: 'Absaugung reinigen' });
  const stale = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/measures/${m.id}`, headers: { cookie: o.cookies.owner, 'if-match': `"${m.version}"` }, payload: { text: 'y' } });
  expect(stale.statusCode).toBe(412);
});

it('whoever sees nobody of the staff neither reads nor names one, and does not lose the link by saving', async () => {
  const m = await add();
  ok(await boss().patch(`/measures/${m.id}`, { responsibleName: null, responsiblePersonId: x.people.ayla }));
  await boss().post('/roles', { name: 'Betreuung', permissions: { workplace: 'write' } });
  const care = client(ctx.app, { cookie: await userWithRole(ctx.app, o.cookies.owner, 'Betreuung', 'betreuung@example.org') });
  const seen = (ok(await care.get('/measures')) as { items: Measure[] }).items.find((i) => i.id === m.id)!;
  expect(seen).toMatchObject({ responsibleHidden: true, responsiblePersonId: null });
  expect(JSON.stringify([seen, (await care.get('/due')).body])).not.toMatch(/Demir/);
  expect(refused(await care.post('/measures', { text: 'x', dueOn: today, responsiblePersonId: x.people.ben }))).toEqual([404, 'not-found', undefined]);
  ok(await care.patch(`/measures/${m.id}`, { text: 'Absaugung warten' }));
  expect(ok(await boss().get(`/measures`)) as { items: Measure[] }).toMatchObject({ items: expect.arrayContaining([expect.objectContaining({ id: m.id, text: 'Absaugung warten', responsibleName: 'Demir, Ayla' })]) });
});
