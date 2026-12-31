import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { config } from '../../src/server/config.ts';
import { sweepFiles } from '../../src/server/files/store.ts';
import { sampleSheet } from '../../src/server/pdf/safety/sampleSheet.ts';
import { testApp } from '../helpers.ts';
import { addExample, safetyOrg, type Example, type SafetyOrg } from './fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'oas-core-'));
const ctx = await testApp();
afterAll(() => ctx.close());
let o: SafetyOrg;
let x: Example;
beforeAll(async () => {
  o = await safetyOrg(ctx);
  x = await addExample(ctx.db, o.organizationId);
});
const upload = (module: string, name: string, payload: Buffer) => ctx.app.inject({ method: 'POST', url: `/api/v1/safety-files?module=${module}`, headers: { cookie: o.cookies.staff, 'content-type': 'application/octet-stream', 'x-file-name': name }, payload });

it('takes a proof for its module, serves it back, and lets go of one nobody linked', async () => {
  const up = await upload('records', 'liste.pdf', Buffer.from('%PDF-1.4 liste'));
  expect(up.statusCode, up.body).toBe(201);
  const { id } = up.json() as { id: string };
  const read = await ctx.app.inject({ url: `/api/v1/safety-files/${id}?inline=true`, headers: { cookie: o.cookies.reader } });
  expect([read.statusCode, read.body, read.headers['content-type']]).toEqual([200, '%PDF-1.4 liste', 'application/pdf']);
  expect((await upload('workplace', 'x.pdf', Buffer.from('%PDF-1.4 x'))).statusCode).toBe(403);
  // The name does not count, the bytes do.
  const page = await upload('records', 'liste.pdf', Buffer.from('<html><script>alert(1)</script>'));
  expect([page.statusCode, String(page.json().type).split('/').at(-1)]).toEqual([415, 'file-type']);
  await ctx.db.updateTable('file').set({ created_at: new Date(Date.now() - 9 * 86_400_000), temporary_since: new Date(Date.now() - 9 * 86_400_000) }).where('id', '=', id).execute();
  await sweepFiles(ctx.db);
  expect(await ctx.db.selectFrom('file').select('id').where('id', '=', id).execute()).toEqual([]);
  expect(await ctx.db.selectFrom('file').select('id').where('id', '=', x.files.list).execute()).toHaveLength(1);
});

it('files the invented sheet in the demo only', async () => {
  const sample = () => o.as('owner').post('/safety-files/sample?module=records', {});
  expect((await sample()).body.type).toMatch(/demo-only$/);
  await ctx.db.updateTable('organization').set({ is_demo: true }).where('id', '=', o.organizationId).execute();
  try {
    const r = await sample();
    expect([r.status, r.body.name]).toEqual([201, 'Beispielliste.pdf']);
  } finally {
    await ctx.db.updateTable('organization').set({ is_demo: false }).where('id', '=', o.organizationId).execute();
  }
  expect((await sampleSheet()).subarray(0, 5).toString()).toBe('%PDF-');
});

it('papers of the product stay out of the documents of the chassis', async () => {
  expect(JSON.stringify((await o.as('owner').get('/files')).body)).not.toContain('Liste allgemeine');
  expect((await ctx.app.inject({ url: `/api/v1/files/${x.files.list}/content`, headers: { cookie: o.cookies.owner } })).statusCode).toBe(404);
});

it('a contact has no note, a birth date only under 18, and is not archived while employed', async () => {
  const owner = o.as('owner');
  // Dropped, as every unknown field.
  await owner.post('/persons', { lastName: 'Muster', note: 'Rücken' });
  expect(await ctx.db.selectFrom('person').select('id').where('note', 'is not', null).execute()).toEqual([]);
  expect((await owner.post('/persons', { lastName: 'Muster', birthDate: '1980-01-01' })).body.type).toMatch(/birth-date-adult$/);
  expect((await owner.get(`/persons/${x.people.ben}`)).body).not.toHaveProperty('note');
  expect((await owner.post(`/persons/${x.people.joerg}/archive`, {})).body.type).toMatch(/still-employed$/);
  const refused = await owner.post(`/persons/${x.people.joerg}/anonymise`, {});
  expect([refused.status, JSON.stringify(refused.body)]).toEqual([409, expect.stringContaining('noch beschäftigt')]);
});

it('the counts of the overview follow the rights of the reader', async () => {
  const counts = async (who: 'owner' | 'reader') => (await o.as(who).get('/overview/counts')).body;
  const own = await counts('owner');
  expect(Object.values(own.due as Record<string, number>).reduce((n, v) => n + v, 0)).toBeGreaterThan(10);
  expect(own.setup).toMatchObject({ business: true, people: true, assessment: true });
  expect((await counts('reader')).due).toEqual(own.due);
});
