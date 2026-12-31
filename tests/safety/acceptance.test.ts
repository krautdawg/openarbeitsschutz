import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/server/config.ts';
import { DEMO_LOGIN } from '../../src/server/demo/login.ts';
import { seedDemo } from '../../src/server/demo/seed.ts';
import { setMailer } from '../../src/server/mail/transport.ts';
import { sampleSheet } from '../../src/server/pdf/safety/sampleSheet.ts';
import { folderPaper } from '../../src/server/pdf/safety/folder.ts';
import { sendDigests } from '../../src/server/safety/digest.ts';
import { collectFolder } from '../../src/server/safety/folder.ts';
import { proposalsOf } from '../../src/server/safety/retention.ts';
import { standingOf } from '../../src/server/safety/standing.ts';
import { formatDate } from '../../src/shared/dates.ts';
import { FOLDER_SECTIONS } from '../../src/shared/safety/folder.ts';
import { STATE_TEXT } from '../../src/shared/safety/status.ts';
import { client, testApp } from '../helpers.ts';
import type { Mail } from '../mail-check.ts';
import { EXAMPLE_DAY, EXAMPLE_PEOPLE } from './fixtures.ts';

/**
 * The acceptance of design.md §8: the invented carpentry comes in through the import of both lists and the public routes
 * (demo/seed.ts), and every case has to say what was worked out by hand in docs/import-samples/erwartung.csv. Afterwards
 * the job goes on, one step after the other.
 */
const ctx = await testApp();
const { db } = ctx;
let boss: ReturnType<typeof client>;
let cookie: string;
let organizationId: string;
const NOW = new Date(`${EXAMPLE_DAY}T09:00:00Z`);

beforeAll(async () => {
  config.filesDir = mkdtempSync(join(tmpdir(), 'oas-acceptance-'));
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  await seedDemo(db);
  organizationId = (await db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id;
  const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: DEMO_LOGIN });
  cookie = String(login.headers['set-cookie']).split(';')[0]!;
  boss = client(ctx.app, { cookie });
}, 60_000);
afterEach(() => setMailer(null));
afterAll(async () => {
  vi.useRealTimers();
  await ctx.close();
});

interface Row { title: string | null; who: string | null; state: keyof typeof STATE_TEXT; dueOn: string | null; duePrecision: string; group: string; planId: string | null; equipmentId: string | null; topicId: string | null; instructionId: string | null; personId: string | null }
const due = async () => (await boss.get('/due')).body.groups as Record<'now' | 'clarify' | 'soon' | 'filed', Row[]>;
const groups = async () => Object.values(await due()).map((g) => g.length);
const find = async (who: string, title: string) => Object.values(await due()).flat().find((r) => r.who?.startsWith(who) && r.title === title)!;
const ok = <T extends { status: number; body: unknown }>(r: T) => { expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r; };
const upload = async (title: string) => JSON.parse((await ctx.app.inject({ method: 'POST', url: '/api/v1/safety-files?module=records', headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(`${title}.pdf`), 'idempotency-key': crypto.randomUUID() }, payload: await sampleSheet({ title, lines: [], names: ['Demir, Ayla'] }) })).body).id as string;

describe('the worked example, from the two lists to the folder', () => {
  it('says for each of the 13 rows what was worked out by hand', async () => {
    const [, ...lines] = readFileSync(join(import.meta.dirname, '../../docs/import-samples/erwartung.csv'), 'utf8').trim().split(/\r?\n/);
    expect(lines).toHaveLength(13);
    for (const line of lines) {
      const [no, who, proof, day, state] = line.split(';') as [string, string, string, string, string];
      const r = await find(who, no.startsWith('P') ? 'Prüfung' : proof.replace('Unterweisung Gefahrstoffe', 'Gefahrstoffe'));
      expect(STATE_TEXT[r.state].de, no).toBe(state === 'belegt' ? STATE_TEXT.documented.de : state);
      const shown = r.duePrecision === 'month' ? r.dueOn?.slice(0, 7).split('-').reverse().join('.') : formatDate(r.dueOn);
      expect(shown ?? '', no).toBe(day);
    }
    expect(await groups()).toEqual([6, 4, 4, 3]);
  });

  it('took over both lists: 5 people, 4 activities, 5 machines, one birth date', async () => {
    const people = (await boss.get('/employees')).body.items as { name: string }[];
    expect(people.map((p) => p.name)).toEqual(['Demir, Ayla', 'Kröger, Ben', 'Nowak, Marek', 'Sommer, Lena', 'Weiß, Jörg']);
    expect((await boss.get('/activities')).body).toHaveLength(4);
    expect((await boss.get('/equipment')).body.items).toHaveLength(5);
    // Lena is 18 already: her day is not kept.
    expect((await db.selectFrom('person').select(['first_name', 'birth_date']).where('birth_date', 'is not', null).execute()).map((p) => p.first_name)).toEqual(['Ben']);
  });

  it('names the gaps: three activities without an assessment, three without a maternity result', async () => {
    const gaps = ((await boss.get('/gaps')).body as { text: string }[]).map((g) => g.text);
    expect(gaps.filter((g) => g.includes('freigegebene Gefährdungsbeurteilung für die Tätigkeit'))).toHaveLength(3);
    expect(gaps.filter((g) => g.includes('Ergebnis zum Mutterschutz'))).toHaveLength(3);
  });

  it('puts nine papers into the folder, each once, and proposes nothing to delete', async () => {
    const c = await collectFolder(db, organizationId, EXAMPLE_DAY, FOLDER_SECTIONS, 'de');
    expect(c.sections.flatMap((s) => s.files)).toHaveLength(9);
    const { pages } = await folderPaper({ ...c, day: EXAMPLE_DAY });
    expect(pages).toBeGreaterThan(9);
    expect((await proposalsOf(db, organizationId, EXAMPLE_DAY, 'de', true)).types).toEqual([]);
  });

  it('sends the weekly mail with three numbers and no name', async () => {
    const sent: Mail[] = [];
    setMailer({ sendMail: async (m: Mail) => { sent.push(m); return {}; } } as never);
    await sendDigests(db, NOW);
    expect(sent, 'a demo sends nothing').toEqual([]);
    await db.updateTable('organization').set({ is_demo: false }).execute();
    try {
      await sendDigests(db, NOW);
    } finally {
      await db.updateTable('organization').set({ is_demo: true }).execute();
    }
    expect(sent.map((m) => m.subject)).toEqual(Array(2).fill('6 Punkte jetzt, 4 zu klären, 4 in den nächsten 30 Tagen'));
    const names = new RegExp(Object.values(EXAMPLE_PEOPLE).flatMap((p) => [p.first, p.last]).join('|'));
    for (const m of sent) expect(m.subject + m.text + m.html).not.toMatch(names);
  });

  it('a photo alone leaves "Unterschrift fehlt"; photo and tick file the proof', async () => {
    const ayla = await find('Demir', 'Gefahrstoffe');
    const held = ((await boss.get('/instructions?held=true')).body.items as { id: string; topics: { name: string }[] }[]).find((i) => i.topics.some((t) => t.name === 'Gefahrstoffe'))!;
    const fileId = await upload('Liste Gefahrstoffe');
    ok(await boss.put(`/instructions/${held.id}/proof`, { fileId, signedPersonIds: [] }));
    expect((await find('Demir', 'Gefahrstoffe')).state).toBe('signature_missing');
    ok(await boss.put(`/instructions/${held.id}/proof`, { fileId, signedPersonIds: [ayla.personId] }));
    expect(await find('Demir', 'Gefahrstoffe')).toMatchObject({ state: 'documented', dueOn: '2028-01-20' });
    expect(await groups()).toEqual([6, 3, 4, 4]);
  });

  it('a longer interval moves one entry only, and 13 months for the general instruction are refused', async () => {
    const topic = ((await boss.get('/topics')).body as { id: string; name: string }[]);
    const own = { validFrom: EXAMPLE_DAY, basis: 'own', reason: 'Mustertext der Vorschrift 1' };
    const before = Object.values(await due()).flat();
    ok(await boss.post(`/topics/${topic.find((t) => t.name === 'Erste-Hilfe-Kurs')!.id}/intervals`, { ...own, months: 36 }));
    expect(await find('Weiß', 'Erste-Hilfe-Kurs')).toMatchObject({ state: 'documented', dueOn: '2028-03-20' });
    const after = Object.values(await due()).flat();
    const same = (rows: Row[]) => rows.filter((r) => r.title !== 'Erste-Hilfe-Kurs').map((r) => `${r.who} ${r.title} ${r.state} ${r.dueOn}`).sort();
    expect(same(after)).toEqual(same(before));
    expect(await groups()).toEqual([6, 3, 3, 5]);
    const refused = await boss.post(`/topics/${topic.find((t) => t.name === 'Allgemeine Unterweisung')!.id}/intervals`, { ...own, months: 13 });
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
  });

  it('a good inspection leaves the defect of the forklift open until a person closes it', async () => {
    const forklift = await find('Gabelstapler', 'Prüfung');
    ok(await boss.post(`/inspection-plans/${forklift.planId}/inspections`, { doneOn: EXAMPLE_DAY, result: 'ok', inspectorName: 'Muster Prüfdienst', fileId: await upload('Prüfbericht P4 neu'), signed: true }));
    expect((await find('Gabelstapler', 'Prüfung')).state).toBe('defect');
    const { plans } = (await boss.get(`/equipment/${forklift.equipmentId}`)).body as { plans: { inspections: { id: string; defect: string | null }[] }[] };
    ok(await boss.post(`/inspections/${plans[0]!.inspections.find((i) => i.defect)!.id}/close-defect`, { closedOn: EXAMPLE_DAY, note: 'Hupe getauscht' }));
    expect(await find('Gabelstapler', 'Prüfung')).toMatchObject({ state: 'documented', dueOn: '2028-03-15' });
  });

  it('whoever was absent stays due from the last time present', async () => {
    const person = await find('Weiß', 'Allgemeine Unterweisung');
    const others = (await boss.get('/employees')).body.items as { name: string; personId: string }[];
    const plan = ok(await boss.post('/instructions', { plannedFor: EXAMPLE_DAY, topicIds: [person.topicId], personIds: others.filter((p) => /Weiß|Demir/.test(p.name)).map((p) => p.personId) })).body as { id: string };
    ok(await boss.post(`/instructions/${plan.id}/hold`, { heldOn: EXAMPLE_DAY, occasion: 'repeat', conductedBy: 'H. Birk', oral: true, presentIds: others.filter((p) => p.name.startsWith('Demir')).map((p) => p.personId) }));
    expect(await find('Weiß', 'Allgemeine Unterweisung')).toMatchObject({ state: 'overdue', dueOn: '2027-03-10' });
    expect(await find('Demir', 'Allgemeine Unterweisung')).toMatchObject({ state: 'proof_missing', dueOn: '2028-03-15' });
  });

  it('works the list out quickly enough to do it on every page', async () => {
    const start = performance.now();
    for (let i = 0; i < 10; i++) await standingOf(db, organizationId, EXAMPLE_DAY);
    const each = (performance.now() - start) / 10;
    console.info(`standingOf, 17 entries: ${each.toFixed(1)} ms`);
    expect(each).toBeLessThan(500);
  });
});
