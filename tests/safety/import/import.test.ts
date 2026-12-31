import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { seedTopics } from '../../../src/server/safety/seedTopics.ts';
import type { ImportDetail, ImportRow } from '../../../src/shared/safety/imports.ts';
import { reset, testApp } from '../../helpers.ts';
import { addExample, addFile, EXAMPLE_DAY, safetyOrg, type SafetyOrg } from '../fixtures.ts';
import { sample } from './files.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeAll(async () => { config.filesDir = await mkdtemp(join(tmpdir(), 'oas-l3i-')); config.rateLimitPerMinute = 1_000_000; });
let org: SafetyOrg;
let owner: ReturnType<SafetyOrg['as']>;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${EXAMPLE_DAY}T10:00:00Z`) });
  await reset(ctx.db);
  org = await safetyOrg(ctx);
  owner = org.as('owner');
  await seedTopics(ctx.db, org.organizationId);
});
afterEach(() => vi.useRealTimers());

const type = (r: { body: { type: string } }) => r.body.type.split('/').pop();
async function upload(kind: 'people' | 'equipment', file: Buffer | string, query = '') {
  const r = await ctx.app.inject({ method: 'POST', url: `/api/v1/imports?kind=${kind}${query}`, headers: { cookie: org.cookies.owner, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('Übersicht.csv'), 'idempotency-key': randomUUID() }, payload: Buffer.from(file as string) });
  return { status: r.statusCode, body: r.json() as ImportDetail & { type: string } };
}
const rows = async (id: string, only = 'all') => (await owner.get(`/imports/${id}/rows?only=${only}&limit=200`)).body.items as ImportRow[];
const commit = async (d: ImportDetail) => { const now = (await owner.get(`/imports/${d.id}`)).body as ImportDetail; return owner.post(`/imports/${d.id}/commit`, { expected: now.checksum }); };
const TABLES = ['person', 'employment', 'activity', 'person_activity', 'person_topic', 'instruction', 'instruction_topic', 'instruction_participant', 'equipment', 'inspection_plan', 'interval_rule', 'inspection'] as const;
const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, Number((await sql<{ n: string }>`select count(*) as n from ${sql.table(t)}`.execute(ctx.db)).rows[0]!.n)])));
/** Everything the database holds, as text. */
async function dump() {
  const { rows: tables } = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public'`.execute(ctx.db);
  return (await Promise.all(tables.map(async ({ t }) => (await sql<{ x: string | null }>`select string_agg(x::text, ' ') as x from ${sql.table(t)} x`.execute(ctx.db)).rows[0]!.x ?? ''))).join('\n');
}

it('takes the list of people over with the counts of design.md §8, and back again', async () => {
  const before = await counts();
  const d = (await upload('people', sample('excel-beschaeftigte.csv'))).body;
  expect(d).toMatchObject({ kind: 'people', state: 'preview', fileName: 'Übersicht.csv', rows: 5, questions: 0, errors: 0 });
  expect(d.creates).toEqual({ people: 5, activities: 4, personActivities: 5, assignments: 3, instructions: 5, participants: 6 });
  // Lena turns 18 before a period would be shortened; Ben does not.
  expect((await rows(d.id)).filter((r) => r.problems.length).map((r) => [r.cells[0], r.problems[0]!.note])).toEqual([['Sommer, Lena', true]]);
  expect(await counts()).toEqual(before);

  const done = await commit(d);
  expect(done.body).toMatchObject({ state: 'done', creates: d.creates, header: ['Name', 'Tätigkeit', 'geb. (nur unter 18)', 'Eintritt', 'Allgemein', 'Gefahrstoffe', '', 'Erste Hilfe'] });
  const born = await ctx.db.selectFrom('person').select(['last_name', 'birth_date']).where('birth_date', 'is not', null).execute();
  expect(born).toEqual([{ last_name: 'Kröger', birth_date: '2010-06-12' }]);
  const undated = await ctx.db.selectFrom('person_topic as x').innerJoin('person as p', 'p.id', 'x.person_id').select('p.last_name').where('x.undated', '=', true).execute();
  expect(undated).toEqual([{ last_name: 'Weiß' }]);
  expect(await ctx.db.selectFrom('import_row').select('raw').where('raw', 'is not', null).execute()).toEqual([]);
  expect(type(await commit(d))).toBe('import-done');
  expect((await owner.del(`/imports/${d.id}`)).status).toBe(409);

  expect((await owner.post(`/imports/${d.id}/undo`)).body.state).toBe('undone');
  expect(await counts()).toEqual(before);
  // Not even in the log: nobody could erase them later.
  expect(await dump()).not.toMatch(/Kröger|Demir|Weiß/);
  expect(type(await owner.post(`/imports/${d.id}/undo`))).toBe('import-done');
});

it('takes the list of equipment over with the counts of design.md §8, and back again', async () => {
  const before = await counts();
  const d = (await upload('equipment', sample('excel-pruefliste.csv'))).body;
  expect(d).toMatchObject({ rows: 5, questions: 0, errors: 0, creates: { equipment: 5, plans: 5, intervals: 4, inspections: 5, defects: 1 } });
  expect((await commit(d)).status).toBe(200);
  const { items } = (await owner.get('/equipment')).body as { items: { number: string; standing: { state: string; dueOn: string | null }[] }[] };
  expect(Object.fromEntries(items.map((e) => [e.number, [e.standing[0]!.state, e.standing[0]!.dueOn]]))).toEqual({ P1: ['signature_missing', '2027-03-31'], P2: ['overdue', '2026-09-14'], P3: ['no_interval', null], P4: ['defect', '2027-11-22'], P5: ['signature_missing', '2027-05-05'] });
  const rule = await ctx.db.selectFrom('interval_rule').select(['basis', 'reason']).where('plan_id', 'is not', null).execute();
  expect(new Set(rule.map((r) => `${r.basis} ${r.reason}`))).toEqual(new Set(['own aus der eigenen Liste übernommen']));
  expect((await owner.post(`/imports/${d.id}/undo`)).status).toBe(200);
  expect(await counts()).toEqual(before);
});

it('creates nothing when the same file comes twice', async () => {
  await commit((await upload('people', sample('excel-beschaeftigte.csv'))).body);
  await commit((await upload('equipment', sample('excel-pruefliste.csv'))).body);
  const once = await counts();
  const e = (await upload('equipment', sample('excel-pruefliste.csv'))).body;
  expect(e.creates).toEqual({});
  const p = (await upload('people', sample('excel-beschaeftigte.csv'))).body;
  expect(p.questions).toBe(5);
  expect(type(await commit(p))).toBe('import-open');
  const answered = await owner.put(`/imports/${p.id}/mapping`, { ...p.mapping, same: true });
  expect(answered.body).toMatchObject({ questions: 0, creates: {} });
  await commit(p); await commit(e);
  expect(await counts()).toEqual(once);
  // Undoing the second list takes nothing of the first.
  await owner.post(`/imports/${p.id}/undo`); await owner.post(`/imports/${e.id}/undo`);
  expect(await counts()).toEqual(once);
});

it('asks about a namesake; "new" makes a second person, and the preview must be the one that was seen', async () => {
  await commit((await upload('people', 'Name;Tätigkeit\nWeiß, Jörg;Geselle\n')).body);
  const d = (await upload('people', 'Name;Tätigkeit;Allgemein\njörg weiß;Meister;01.03.2027\n')).body;
  const [q] = await rows(d.id, 'questions');
  expect(q).toMatchObject({ rowNo: 2, question: { name: 'Weiß, Jörg', answer: null } });
  const same = await owner.patch(`/imports/${d.id}/rows/2`, { same: true });
  expect(same.body.question.answer).toBe('same');
  expect((await owner.get(`/imports/${d.id}`)).body.creates).toEqual({ activities: 1, personActivities: 1, instructions: 1, participants: 1 });
  await owner.patch(`/imports/${d.id}/rows/2`, { same: false });
  expect(type(await owner.post(`/imports/${d.id}/commit`, { expected: d.checksum }))).toBe('import-changed');
  expect((await commit(d)).body.creates).toMatchObject({ people: 1 });
  expect((await counts()).person).toBe(2);
  // Now two have the name, and nobody can say which one a third list means.
  expect((await upload('people', 'Name\nJörg Weiß\n')).body).toMatchObject({ creates: {}, errors: 1 });
});

it('stores no column that is not mapped, and needs the file again to add one', async () => {
  const file = 'Name;Krankentage;Bemerkung\nWeiß, Jörg;17 Tage;Rückenleiden\n';
  const d = (await upload('people', file)).body;
  expect(d.mapping.columns).toEqual({ 0: 'name' });
  expect(await dump()).not.toMatch(/17 Tage|Rückenleiden/);
  expect(type(await owner.put(`/imports/${d.id}/mapping`, { columns: { 0: 'name', 2: 'activity' } }))).toBe('column-dropped');
  expect(type(await owner.put(`/imports/${d.id}/mapping`, { columns: { 0: 'number' } }))).toBe('column-unknown');
  // A topic of somebody else is no field.
  const other = await ctx.db.insertInto('organization').values({ name: 'Fremd' } as never).returning('id').executeTakeFirstOrThrow();
  const topic = await ctx.db.insertInto('topic').values({ organization_id: other.id, kind: 'instruction', name: 'Fremdes Thema' }).returning('id').executeTakeFirstOrThrow();
  expect((await upload('people', file, `&columns=${encodeURIComponent(`0:name,2:topic:${topic.id}`)}`)).body.type).toMatch(/column-unknown$/);
  expect((await upload('people', file, '&columns=0:name,2:quatsch')).body.type).toMatch(/column-unknown$/);
  const again = (await upload('people', file, `&columns=${encodeURIComponent('0:name,2:activity')}`)).body;
  expect(again.creates).toEqual({ people: 1, activities: 1, personActivities: 1 });
  expect((await upload('people', file, `&columns=${encodeURIComponent('0:name,2:name')}`)).body.type).toMatch(/column-twice$/);
  await owner.del(`/imports/${again.id}`);
  await commit(d);
  expect(await dump()).not.toMatch(/17 Tage|Krankentage|Rückenleiden/);
});

it('never keeps the birth date of an adult, not even in the preview', async () => {
  const d = (await upload('people', 'Name;geb.;Allgemein\nWeiß, Jörg;07.08.1981;01.03.2027\n')).body;
  expect(await dump()).not.toMatch(/07\.08\.1981|1981-08-07/);
  expect((await rows(d.id))[0]!.problems).toEqual([expect.objectContaining({ column: 1, note: true })]);
});

it('reports a cell it cannot read and takes the rest of the row', async () => {
  const d = (await upload('people', 'Name;Eintritt;Allgemein;Gefahrstoffe\nA, B;03/2026;morgen;31.12.2027\nC, D;01.04.2027;=1+1;x\n;01.01.2026;;\nA, B;;;\n')).body;
  expect(d).toMatchObject({ errors: 6, creates: { people: 2, assignments: 1 } });
  const e = (await upload('equipment', 'Nr;Gerät;letzte Prüfung;Frist;Ergebnis\nP1;Leiter;01.03.2027;12 Monate;Mängelfrei\nP2;Säge;01.03.2027;jährlich;geht so\nP3;Presse;01.03.2027;12;Mängel - Schutz fehlt\nP3;Presse;;;\n;;;12;\n')).body;
  expect(e).toMatchObject({ errors: 4, creates: { equipment: 3, plans: 2, intervals: 2, inspections: 2, defects: 1 } });
  expect((await owner.patch(`/imports/${e.id}/rows/4`, { skip: true })).body).toMatchObject({ skip: true, problems: [] });
  // Without row 4 the later one with the same number counts.
  expect((await owner.get(`/imports/${e.id}`)).body).toMatchObject({ errors: 3, creates: { equipment: 3, plans: 1 } });
  expect((await rows(e.id, 'errors')).map((r) => r.rowNo)).toEqual([3, 6]);
  expect((await owner.patch(`/imports/${e.id}/rows/99`, { skip: true })).status).toBe(404);
});

const inspected = () => ctx.db.selectFrom('inspection_plan as p').innerJoin('equipment as e', 'e.id', 'p.equipment_id').leftJoin('inspection as i', 'i.plan_id', 'p.id').select(['e.name', 'p.first_due_on', 'i.result', 'i.defect', 'i.next_due_on']).orderBy('e.name').execute();

it('never makes "no defect" out of a defect, an empty cell or a missing column', async () => {
  for (const heading of ['Befund', 'Mängel', 'Beanstandungen', 'Bemerkung', 'Defects']) {
    await reset(ctx.db);
    org = await safetyOrg(ctx); owner = org.as('owner');
    const text = heading === 'Befund' || heading === 'Bemerkung' ? 'Mangel: Bremse ohne Wirkung' : 'Bremse ohne Wirkung';
    const d = (await upload('equipment', `Gerät;letzte Prüfung;Frist;${heading}\nA-Stapler;01.03.2027;12;${text}\nB-Leiter;02.03.2027;12;\n`)).body;
    expect(d, heading).toMatchObject({ errors: 1, creates: { equipment: 2, plans: 2, inspections: 1, defects: 1 } });
    expect((await rows(d.id, 'errors')).map((r) => r.problems[0]!.message)).toEqual([expect.stringMatching(/kein Ergebnis/)]);
    await commit(d);
    expect(await inspected(), heading).toEqual([
      { name: 'A-Stapler', first_due_on: null, result: 'defect', defect: 'Bremse ohne Wirkung', next_due_on: null },
      { name: 'B-Leiter', first_due_on: '2028-03-02', result: null, defect: null, next_due_on: null },
    ]);
  }
  const d = (await upload('equipment', 'Gerät;letzte Prüfung;Frist\nKran;03/2027;12\n')).body;
  expect(d.creates).toEqual({ equipment: 1, plans: 1, intervals: 1 });
  expect((await rows(d.id))[0]!.problems).toEqual([{ column: 1, note: true, message: expect.stringMatching(/kein Ergebnis/) }]);
  await commit(d);
  expect((await inspected()).at(-1)).toMatchObject({ name: 'Kran', first_due_on: '2028-03-31', result: null });
});

it('takes the next inspection over, and refuses a period in another unit mapped by hand', async () => {
  const d = (await upload('equipment', 'Gerät;letzte Prüfung;Ergebnis;Nächste Prüfung\nA;01.03.2027;i. O.;01.06.2027\nB;;;09/2027\nC;01.03.2027;i. O.;01.02.2027\n')).body;
  expect(d).toMatchObject({ errors: 1, creates: { equipment: 3, plans: 3, inspections: 2 } });
  await commit(d);
  expect((await inspected()).map((x) => [x.name, x.first_due_on, x.next_due_on])).toEqual([['A', null, '2027-06-01'], ['B', '2027-09-30', null], ['C', null, null]]);
  // The plan is there already: the list does not move it, and says so.
  const again = (await upload('equipment', 'Gerät;Nächste Prüfung\nB;12/2027\n')).body;
  expect(again.creates).toEqual({});
  expect((await rows(again.id))[0]!.problems).toEqual([expect.objectContaining({ note: true })]);

  const weeks = (await upload('equipment', 'Gerät;Frist (Wochen)\nD;12\n')).body;
  expect(weeks.creates).toEqual({ equipment: 1 });
  expect((await upload('equipment', 'Gerät;Frist (Wochen)\nD;12\n', '&columns=0:name,1:months')).body).toMatchObject({ errors: 1, creates: { equipment: 1 } });
});

it('says what an empty or unreadable birth date means', async () => {
  const d = (await upload('people', 'Name;geb.\nA, A;\nB, B;Juni\nC, C;06/2010\n')).body;
  expect((await rows(d.id)).map((r) => r.problems.map((p) => [p.note, p.message.includes('Erwachsene')]))).toEqual([[[true, true]], [[false, true]], []]);
  await commit(d);
  expect(await ctx.db.selectFrom('person').select(['last_name', 'birth_date']).where('birth_date', 'is not', null).execute()).toEqual([{ last_name: 'C', birth_date: '2010-06-30' }]);
});

it('does not undo what somebody has worked with, and says where', async () => {
  const people = (await upload('people', sample('excel-beschaeftigte.csv'))).body;
  const equipment = (await upload('equipment', sample('excel-pruefliste.csv'))).body;
  await commit(people); await commit(equipment);
  const after = await counts();
  const used = async (id: string, name: RegExp) => { const r = await owner.post(`/imports/${id}/undo`); expect(r.status).toBe(409); expect(type(r)).toBe('import-used'); expect(r.body.detail).toMatch(name); };
  const joerg = await ctx.db.selectFrom('person').select('id').where('last_name', '=', 'Weiß').executeTakeFirstOrThrow();
  const a = await ctx.db.insertInto('appointment').values({ organization_id: org.organizationId, kind: 'first_aider', person_id: joerg.id, starts_on: '2027-01-01', form: 'written' }).returning('id').executeTakeFirstOrThrow();
  await used(people.id, /Jörg Weiß/);
  expect(await counts()).toEqual(after);
  await ctx.db.deleteFrom('appointment').where('id', '=', a.id).execute();

  const plan = await ctx.db.selectFrom('inspection_plan as p').innerJoin('equipment as e', 'e.id', 'p.equipment_id').innerJoin('inspection as i', 'i.plan_id', 'p.id').select(['p.id', 'i.id as inspection']).where('e.number', '=', 'P1').executeTakeFirstOrThrow();
  await owner.post(`/inspection-plans/${plan.id}/intervals`, { validFrom: '2027-04-01', months: 6, once: false, basis: 'own', reason: 'öfter benutzt', preview: false });
  await used(equipment.id, /Stehleiter/);
  await ctx.db.deleteFrom('interval_rule').where('plan_id', '=', plan.id).where('valid_from', '=', '2027-04-01').execute();
  await owner.put(`/inspections/${plan.inspection}/proof`, { fileId: await addFile(ctx.db, org.organizationId, 'records', 'Bericht.pdf'), signed: false });
  await used(equipment.id, /Nachweis/);
  expect(await counts()).toEqual(after);
  expect((await owner.post(`/imports/${people.id}/undo`)).status).toBe(200);
});

it('does not undo a person under a hold or a row somebody has corrected since', async () => {
  const people = (await upload('people', sample('excel-beschaeftigte.csv'))).body;
  const equipment = (await upload('equipment', sample('excel-pruefliste.csv'))).body;
  await commit(people); await commit(equipment);
  const undo = (id: string) => owner.post(`/imports/${id}/undo`);
  const joerg = await ctx.db.selectFrom('person').select('id').where('last_name', '=', 'Weiß').executeTakeFirstOrThrow();
  await owner.put(`/persons/${joerg.id}/legal-hold`, { reason: 'Rechtsstreit' });
  expect(type(await undo(people.id))).toBe('import-used');
  const ladder = await ctx.db.selectFrom('equipment').select('id').where('number', '=', 'P1').executeTakeFirstOrThrow();
  vi.setSystemTime(new Date(`${EXAMPLE_DAY}T11:00:00Z`));
  expect((await owner.patch(`/equipment/${ladder.id}`, { location: 'Halle 2' })).status).toBe(200);
  await ctx.db.updateTable('session').set({ mfa_at: new Date() }).execute();
  const r = await undo(equipment.id);
  expect([r.status, type(r)]).toEqual([409, 'import-used']);
  expect(await ctx.db.selectFrom('person').select('id').where('id', '=', joerg.id).execute()).toHaveLength(1);
});

it('undo leaves what was there before', async () => {
  await reset(ctx.db);
  org = await safetyOrg(ctx); owner = org.as('owner');
  await addExample(ctx.db, org.organizationId);
  const before = await counts();
  const d = (await upload('people', sample('excel-beschaeftigte.csv').toString('latin1').replace('Nowak', 'Neu'))).body;
  await owner.put(`/imports/${d.id}/mapping`, { ...d.mapping, same: true });
  expect((await commit(d)).body.creates).toMatchObject({ people: 1 });
  await owner.post(`/imports/${d.id}/undo`);
  expect(await counts()).toEqual(before);
});

it('offers the sample only to a business with nothing in it', async () => {
  const s = await owner.post('/imports/sample', { kind: 'people' });
  expect(s.body).toMatchObject({ rows: 5, creates: { people: 5, instructions: 5 } });
  await commit(s.body);
  expect(type(await owner.post('/imports/sample', { kind: 'people' }))).toBe('sample-not-empty');
  expect((await owner.post('/imports/sample', { kind: 'equipment' })).status).toBe(201);
});

it('gives the sample the same counts on any day', async () => {
  for (const day of ['2026-12-29', '2028-02-29', '2027-10-31']) {
    vi.setSystemTime(new Date(`${day}T10:00:00Z`));
    await reset(ctx.db);
    org = await safetyOrg(ctx); owner = org.as('owner');
    const p = (await owner.post('/imports/sample', { kind: 'people' })).body;
    expect(p, day).toMatchObject({ errors: 0, creates: { people: 5, activities: 4, personActivities: 5, assignments: 3, instructions: 5, participants: 6 } });
    const e = (await owner.post('/imports/sample', { kind: 'equipment' })).body;
    expect(e, day).toMatchObject({ errors: 0, creates: { equipment: 5, plans: 5, intervals: 4, inspections: 5, defects: 1 } });
  }
});

it('needs the step-up for an undo, and discards a preview', async () => {
  const d = (await upload('people', 'Name\nWeiß, Jörg\n')).body;
  expect(type(await owner.post(`/imports/${d.id}/undo`))).toBe('import-not-done');
  await commit(d);
  vi.setSystemTime(new Date(`${EXAMPLE_DAY}T11:00:00Z`));
  expect((await owner.post(`/imports/${d.id}/undo`)).status).toBe(403);
  const x = (await upload('people', 'Name\nDemir, Ayla\n')).body;
  expect((await owner.del(`/imports/${x.id}`)).status).toBe(204);
  expect(await dump()).not.toContain('Demir');
  expect((await owner.get('/imports')).body).toHaveLength(1);
});
