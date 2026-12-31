import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { renderLetter } from '../src/server/pdf/letter.ts';
import { client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
});

describe('persons', () => {
  it('validates names and postal codes, logs changes, and names organisations by company', async () => {
    expect((await admin.post('/persons', { firstName: 'Ohne' })).body.errors[0].field).toBe('lastName');
    expect((await admin.post('/persons', { lastName: 'Plz', postalCode: '1234' })).status).toBe(400);
    expect((await admin.post('/persons', { lastName: 'Wien', postalCode: '1010', country: 'AT' })).status).toBe(201);
    const org = await admin.post('/persons', { kind: 'organisation', companyName: 'Bäckerei Korn' });
    expect(org.body).toMatchObject({ name: 'Bäckerei Korn', kind: 'organisation' });
    const p = (await admin.post('/persons', { firstName: 'Mia', lastName: 'Muster' })).body;
    expect(p.name).toBe('Muster, Mia');
    expect((await admin.patch(`/persons/${p.id}`, { lastName: null })).status).toBe(400);
    expect((await admin.patch(`/persons/${p.id}`, { city: 'Werder' })).body.city).toBe('Werder');
    const log = await ctx.db.selectFrom('audit_event').select(['action', 'diff']).where('entity_id', '=', p.id).orderBy('id').execute();
    expect(log.map((l) => l.action)).toEqual(['person.created', 'person.updated']);
    expect(log[1]!.diff).toEqual({ city: [null, 'Werder'] });
  });

  it('writes letters as one PDF, only with communication rights and only to persons of this organisation', async () => {
    await admin.patch('/organization', { street: 'Platz 1', postalCode: '12345', city: 'Musterstadt' });
    const a = (await admin.post('/persons', { firstName: 'Anna', lastName: 'Brief', street: 'Weg 1', postalCode: '14542', city: 'Werder' })).body;
    const b = (await admin.post('/persons', { firstName: 'Ben', lastName: 'Brief', street: 'Weg 2', postalCode: '10115', city: 'Berlin' })).body;
    const letters = (as: string, personIds: string[]) => ctx.app.inject({ method: 'POST', url: '/api/v1/letters', headers: { cookie: as, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, payload: { personIds, subject: 'Einladung', body: 'Hallo,\n\nbis bald.' } });
    const res = await letters(cookie, [a.id, b.id]);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const { PDFDocument } = await import('pdf-lib');
    expect((await PDFDocument.load(res.rawPayload)).getPageCount() % 2).toBe(0); // duplex: each letter on its own sheet
    // A short letter has one page: its footer must not start a second one.
    expect((await PDFDocument.load(await renderLetter({ org: { name: 'Muster', street: 'Platz 1', postalCode: '12345', city: 'Musterstadt', email: 'a@example.org' }, recipientLines: ['Anna Brief'], date: '01.01.2027', subject: 'Kurz', body: 'Hallo' }))).getPageCount()).toBe(1);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'person.letter').execute()).toHaveLength(2);
    expect((await letters(await userWithRole(ctx.app, cookie, 'Lesezugriff'), [a.id])).statusCode).toBe(403);
    expect((await letters(cookie, [a.id, '01a00000-0000-7000-8000-000000000000'])).statusCode).toBe(404);
  });

  it('makes a big run of letters beside the server: others are answered meanwhile, and each organisation has one run at a time', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 60; i++) ids.push((await admin.post('/persons', { lastName: `Brief ${i}`, street: 'Weg 1', postalCode: '14542', city: 'Werder' })).body.id);
    const letters = (body: string) => ctx.app.inject({ method: 'POST', url: '/api/v1/letters', headers: { cookie, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, payload: { personIds: ids, subject: 'Lang', body } });
    let last = performance.now();
    let longest = 0;
    const watch = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 10);
    const long = letters('Ein Satz, der eine Zeile füllt und noch etwas weiter geht. '.repeat(300));
    await new Promise((r) => setTimeout(r, 300));
    expect((await letters('kurz')).json()).toMatchObject({ status: 409, type: expect.stringContaining('letters-running') });
    const res = await long;
    clearInterval(watch);
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    // In the server process the same run takes some 2.5 s without a break.
    expect(longest).toBeLessThan(1_000);
    expect((await letters('kurz')).statusCode).toBe(200);
  }, 60_000);
});
