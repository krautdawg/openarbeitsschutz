import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { BRAND } from '../../../src/shared/brand.ts';
import { addDays, addMonthsKeepDay, formatDate } from '../../../src/shared/dates.ts';
import { proposePeople, type Instruction, type InstructionRow } from '../../../src/shared/safety/instructions.ts';
import { config } from '../../../src/server/config.ts';
import { instructionSheet } from '../../../src/server/pdf/safety/instructionSheet.ts';
import { countGroups, standingOf } from '../../../src/server/safety/standing.ts';
import { orgToday } from '../../../src/server/tenant.ts';
import { reset, testApp } from '../../helpers.ts';
import { FORBIDDEN } from '../words.test.ts';
import { addExample, addFile, agentTokens, EXAMPLE_DAY, safetyOrg, setAgents, type Example, type SafetyOrg } from '../fixtures.ts';

config.rateLimitPerMinute = 1_000_000;
config.filesDir = await mkdtemp(join(tmpdir(), 'oas-l2-'));
const ctx = await testApp();
afterAll(() => ctx.close());
let o: SafetyOrg;
let x: Example;
let today: string;
beforeEach(async () => {
  await reset(ctx.db);
  o = await safetyOrg(ctx);
  x = await addExample(ctx.db, o.organizationId);
  today = await orgToday(ctx.db, o.organizationId);
});
const type = (r: { body: { type?: string } }) => String(r.body.type).split('/').at(-1);
const field = (r: { body: { errors?: { field: string }[] } }) => r.body.errors?.map((e) => e.field);
/** How a person stands to a topic on the day of the example. */
const stand = async (person: string, topic: string, day = EXAMPLE_DAY) => {
  const [r] = await standingOf(ctx.db, o.organizationId, day, { personIds: [person], topicId: topic, kinds: ['instruction', 'qualification'] });
  return r && [r.state, r.dueOn];
};
const sheet = (name = 'liste.pdf') => addFile(ctx.db, o.organizationId, 'records', name);
const fileThere = async (id: string) => !!(await ctx.db.selectFrom('file').select('id').where('id', '=', id).executeTakeFirst());
/** Holds a new instruction about one topic for these people. */
async function held(topic: string, heldOn: string, planned: string[], present = planned): Promise<Instruction> {
  const staff = o.as('staff');
  const plan = await staff.post('/instructions', { plannedFor: heldOn, topicIds: [topic], personIds: planned, content: 'Lacke und Lüftung' });
  expect(plan.status, JSON.stringify(plan.body)).toBe(201);
  const r = await staff.post(`/instructions/${plan.body.id}/hold`, { heldOn, occasion: 'repeat', conductedBy: 'H. Birk', content: 'Lacke und Lüftung', oral: true, presentIds: present });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

describe('planning', () => {
  it('proposes everybody whose standing is open: Jörg, Ayla, Ben and Marek, not Lena', async () => {
    const standing = await standingOf(ctx.db, o.organizationId, EXAMPLE_DAY, { kinds: ['instruction', 'qualification'] });
    const people = Object.values(x.people).map((personId) => ({ personId, standing: standing.filter((s) => s.personId === personId) }));
    const proposed = proposePeople(people, [x.topics.general]);
    expect(proposed.sort()).toEqual([x.people.joerg, x.people.ayla, x.people.ben, x.people.marek].sort());
  });

  it('is changed by whoever read the latest version, and passes by as something to finish', async () => {
    const staff = o.as('staff');
    const day = addDays(today, -3);
    const before = await stand(x.people.joerg, x.topics.general, today);
    const plan = (await staff.post('/instructions', { plannedFor: day, topicIds: [x.topics.general], personIds: [x.people.joerg] })).body as Instruction;
    expect(plan).toMatchObject({ kind: 'instruction', occasion: 'repeat', plannedFor: day, heldOn: null, people: 1, present: 0, viaAgent: false, participants: [{ name: 'Weiß, Jörg', present: null, signed: false }] });
    const rows = await standingOf(ctx.db, o.organizationId, today, { kinds: ['planned_instruction'] });
    expect(rows.map((r) => [r.state, r.group, r.path])).toEqual([['finish_instruction', 'clarify', `/unterweisungen/${plan.id}`]]);
    expect(await stand(x.people.joerg, x.topics.general, today)).toEqual(before);

    const patch = (version: string, payload: object) => ctx.app.inject({ method: 'PATCH', url: `/api/v1/instructions/${plan.id}`, headers: { cookie: o.cookies.staff, 'if-match': `"${version}"` }, payload });
    // Only the people change: the version changes all the same.
    const ok = await patch(plan.version, { personIds: [x.people.joerg, x.people.ayla] });
    expect([ok.statusCode, ok.json().people]).toEqual([200, 2]);
    expect((await patch(plan.version, { content: 'zu spät' })).statusCode).toBe(412);
    expect((await staff.del(`/instructions/${plan.id}`)).status).toBe(204);
    expect((await staff.get(`/instructions/${plan.id}`)).status).toBe(404);
  });

  it('takes nobody who is a contact or has left, no certificate as a topic, and no topic of others', async () => {
    const staff = o.as('staff');
    const plan = (body: object) => staff.post('/instructions', { plannedFor: today, topicIds: [x.topics.general], ...body });
    const contact = (await o.as('owner').post('/persons', { lastName: 'Kontakt' })).body.id as string;
    expect((await plan({ personIds: [contact] })).status).toBe(404);
    expect((await o.as('owner').post(`/employees/${x.people.joerg}/leave`, { endsOn: addDays(today, -1) })).status).toBe(200);
    expect(field(await plan({ personIds: [x.people.joerg] }))).toEqual(['personIds']);
    expect(type(await plan({ topicIds: [x.topics.firstAid] }))).toBe('instruction-topic-kind');
    expect((await plan({ topicIds: ['00000000-0000-4000-8000-000000000001'] })).status).toBe(404);
    expect((await plan({ topicIds: [] })).status).toBe(400);
  });

  it('agents plan and change plans, and never touch what was held', async () => {
    await setAgents(ctx.db, o.organizationId, true);
    const { agent } = await agentTokens(o);
    const call = (method: 'POST' | 'PATCH', url: string, payload: object) => ctx.app.inject({ method, url: `/api/v1${url}`, headers: { authorization: `Bearer ${agent}`, 'if-match': '*', 'idempotency-key': crypto.randomUUID() }, payload });
    const plan = await call('POST', '/instructions', { plannedFor: today, topicIds: [x.topics.general], personIds: [x.people.ben] });
    expect([plan.statusCode, plan.json().viaAgent, plan.body.includes('2010')]).toEqual([201, true, false]);
    const { id } = plan.json() as Instruction;
    expect((await call('PATCH', `/instructions/${id}`, { content: 'Leitern' })).statusCode).toBe(200);
    const hold = { heldOn: today, occasion: 'repeat', conductedBy: 'H. Birk', oral: true, presentIds: [x.people.ben] };
    expect((await call('POST', `/instructions/${id}/hold`, hold)).json().type).toMatch(/person-required$/);
    expect((await o.as('staff').post(`/instructions/${id}/hold`, hold)).status).toBe(200);
    expect((await call('PATCH', `/instructions/${id}`, { content: 'geändert' })).json().type).toMatch(/instruction-held$/);
    expect((await o.as('staff').get(`/instructions/${id}`)).body.content).toBeNull();
    expect((await ctx.app.inject({ url: `/api/v1/employees/${x.people.ben}`, headers: { authorization: `Bearer ${agent}` } })).json()).not.toHaveProperty('birthDate');
  });
});

describe('holding', () => {
  it('leaves whoever was absent as due as before, and copies them into a second date', async () => {
    const staff = o.as('staff');
    const i = await held(x.topics.general, '2026-08-31', [x.people.joerg, x.people.ayla], [x.people.ayla]);
    expect(i).toMatchObject({ people: 2, present: 1, heldOn: '2026-08-31' });
    // His due day still comes from 10.03.2026; Ayla's moved on.
    expect(await stand(x.people.joerg, x.topics.general)).toEqual(['overdue', '2027-03-10']);
    expect((await stand(x.people.ayla, x.topics.general))![1]).toBe('2027-08-31');
    const second = await staff.post('/instructions', { plannedFor: today, topicIds: [x.topics.general], absentFrom: i.id });
    expect(second.body.participants.map((p: { name: string }) => p.name)).toEqual(['Weiß, Jörg']);
    // Whoever has left meanwhile is not planned again.
    await o.as('owner').post(`/employees/${x.people.joerg}/leave`, { endsOn: addDays(today, -1) });
    expect((await staff.post('/instructions', { plannedFor: today, topicIds: [x.topics.general], absentFrom: i.id })).body.participants).toEqual([]);
  });

  it('refuses a day to come, nobody present, and substances without "oral" or content', async () => {
    const staff = o.as('staff');
    const plan = (await staff.post('/instructions', { plannedFor: today, topicIds: [x.topics.substances], personIds: [x.people.ayla] })).body as Instruction;
    const hold = (body: object) => staff.post(`/instructions/${plan.id}/hold`, { heldOn: today, occasion: 'repeat', conductedBy: 'H. Birk', content: 'Lacke', oral: true, presentIds: [x.people.ayla], ...body });
    expect(field(await hold({ heldOn: addDays(today, 1) }))).toEqual(['heldOn']);
    expect(field(await hold({ presentIds: [] }))).toEqual(['presentIds']);
    expect(field(await hold({ oral: false }))).toEqual(['oral']);
    expect(field(await hold({ content: '  ', oral: false }))).toEqual(['oral', 'content']);
    expect((await hold({ conductedBy: '' })).status).toBe(400);
    expect((await staff.get(`/instructions/${plan.id}`)).body.heldOn).toBeNull();
    // Marek was not planned and came along.
    expect((await hold({ presentIds: [x.people.ayla, x.people.marek] })).body).toMatchObject({ people: 2, present: 2 });
    // Without a proof it can be corrected, by the same rules.
    expect((await hold({ heldOn: addDays(today, -1), presentIds: [x.people.marek] })).body).toMatchObject({ people: 2, present: 1, heldOn: addDays(today, -1) });
    expect(field(await staff.patch(`/instructions/${plan.id}`, { content: null }))).toEqual(['content']);
  });
});

describe('proof', () => {
  it('N7: the photo alone is not enough, photo and tick are', async () => {
    const staff = o.as('staff');
    const id = x.instructions.substances;
    const groups = async () => Object.values(countGroups(await standingOf(ctx.db, o.organizationId, EXAMPLE_DAY)));
    expect(await stand(x.people.ayla, x.topics.substances)).toEqual(['signature_missing', '2028-01-20']);
    const fileId = await sheet();
    expect((await staff.put(`/instructions/${id}/proof`, { fileId })).body).toMatchObject({ sheet: { id: fileId }, signed: 0 });
    expect(await stand(x.people.ayla, x.topics.substances)).toEqual(['signature_missing', '2028-01-20']);
    expect(await groups()).toEqual([6, 4, 4, 3]);
    expect((await staff.put(`/instructions/${id}/proof`, { fileId, signedPersonIds: [x.people.ayla] })).body.signed).toBe(1);
    expect(await stand(x.people.ayla, x.topics.substances)).toEqual(['documented', '2028-01-20']);
    expect(await groups()).toEqual([6, 3, 4, 4]);
  });

  it('an imported instruction on substances needs "oral" and the content before its list; a day known as a month stays one', async () => {
    const staff = o.as('staff');
    const url = `/instructions/${x.instructions.substances}`;
    const fileId = await sheet();
    // As the import leaves it: a day or a month, nothing about how.
    await ctx.db.updateTable('instruction').set({ content: null, oral: false, held_on: '2026-06-01', held_precision: 'month' }).where('id', '=', x.instructions.substances).execute();
    for (const r of [await staff.put(`${url}/proof`, { fileId }), await staff.post('/instructions/proofs', { fileId, instructionIds: [x.instructions.substances] })]) expect([r.status, type(r)]).toEqual([422, 'substances-oral']);
    expect((await staff.get(url)).body.sheet).toBeNull();
    const hold = { heldOn: '2026-06-01', occasion: 'repeat', conductedBy: 'H. Birk', content: 'Lacke', oral: true, presentIds: [x.people.ayla] };
    expect((await staff.post(`${url}/hold`, hold)).body).toMatchObject({ heldOn: '2026-06-01', heldPrecision: 'month' });
    // Another day is a day somebody knows.
    expect((await staff.post(`${url}/hold`, { ...hold, heldOn: '2026-06-20' })).body).toMatchObject({ heldOn: '2026-06-20', heldPrecision: 'day' });
    expect((await staff.put(`${url}/proof`, { fileId })).status).toBe(200);
  });

  it('locks what it shows; taken off with a reason, the ticks go and the entry opens again', async () => {
    const staff = o.as('staff');
    const i = await held(x.topics.substances, today, [x.people.ayla, x.people.joerg], [x.people.ayla]);
    const url = `/instructions/${i.id}`;
    const fileId = await sheet();
    expect(type(await staff.put(`${url}/proof`, { fileId, signedPersonIds: [x.people.joerg] }))).toBe('participant-signed');
    // Refused as a whole: no sheet without its ticks.
    expect((await staff.get(url)).body.sheet).toBeNull();
    expect((await staff.put(`${url}/proof`, { fileId, signedPersonIds: [x.people.ayla] })).status).toBe(200);
    const hold = { heldOn: addDays(today, -1), occasion: 'repeat', conductedBy: 'H. Birk', content: 'anders', oral: true, presentIds: [x.people.ayla] };
    expect(type(await staff.post(`${url}/hold`, hold))).toBe('proof-fixed');
    for (const body of [{ content: 'anders' }, { topicIds: [x.topics.general] }, { personIds: [] }, { conductedBy: 'Wer anders' }]) expect(type(await staff.patch(url, body)), JSON.stringify(body)).toBe('proof-fixed');
    expect(type(await staff.del(url))).toBe('proof-fixed');
    // Another file does not push it out either: that would be a removal without a reason.
    expect(type(await staff.put(`${url}/proof`, { fileId: await sheet('andere.pdf') }))).toBe('proof-fixed');

    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/v1${url}/proof`, headers: { cookie: o.cookies.staff }, payload: { reason: '' } })).statusCode).toBe(400);
    const off = await ctx.app.inject({ method: 'DELETE', url: `/api/v1${url}/proof`, headers: { cookie: o.cookies.staff }, payload: { reason: 'Falsches Blatt' } });
    expect([off.statusCode, off.json().sheet, off.json().signed]).toEqual([200, null, 0]);
    expect(await fileThere(fileId)).toBe(false);
    expect((await staff.post(`${url}/hold`, hold)).status).toBe(200);
    const events = (await o.as('owner').get('/audit-events')).body as { items?: { action: string; diff: unknown }[] };
    const removed = (events.items ?? (events as unknown as { action: string; diff: unknown }[])).find((e) => e.action === 'proof.removed');
    expect(JSON.stringify(removed?.diff)).toContain('Falsches Blatt');
  });

  it('one list proves several days; it goes when the last entry lets go of it', async () => {
    const staff = o.as('staff');
    const days = [];
    for (const n of [1, 2, 3]) days.push((await held(x.topics.general, addDays(today, -n), [x.people.ayla])).id);
    const planned = (await staff.post('/instructions', { plannedFor: today, topicIds: [x.topics.general] })).body.id as string;
    const fileId = await sheet();
    // All or nothing: one of them has not taken place yet.
    expect(type(await staff.post('/instructions/proofs', { fileId, instructionIds: [...days, planned] }))).toBe('instruction-sheet');
    expect((await staff.get(`/instructions/${days[0]}`)).body.sheet).toBeNull();
    const all = await staff.post('/instructions/proofs', { fileId, instructionIds: days });
    expect((all.body as InstructionRow[]).map((r) => [r.sheet?.id, r.signed])).toEqual(days.map(() => [fileId, 0]));
    for (const [n, id] of days.entries()) {
      await ctx.app.inject({ method: 'DELETE', url: `/api/v1/instructions/${id}/proof`, headers: { cookie: o.cookies.staff }, payload: { reason: 'Doppelt' } });
      expect((await staff.del(`/instructions/${id}`)).status).toBe(204);
      expect(await fileThere(fileId), `after ${n + 1}`).toBe(n < 2);
    }
  });

  it('two people file at once: one wins, nothing is lost silently', async () => {
    const i = await held(x.topics.general, today, [x.people.ayla]);
    const files = [await sheet('a.pdf'), await sheet('b.pdf')];
    const [a, b] = await Promise.all([o.as('staff').put(`/instructions/${i.id}/proof`, { fileId: files[0] }), o.as('owner').put(`/instructions/${i.id}/proof`, { fileId: files[1] })]);
    expect([a!.status, b!.status].sort()).toEqual([200, 409]);
  });
});

describe('certificates', () => {
  it('ask for an interval when nobody has set one, and reach the person they are entered for', async () => {
    const staff = o.as('staff');
    await ctx.db.deleteFrom('interval_rule').where('topic_id', '=', x.topics.firstAid).execute();
    const c = await staff.post('/qualifications', { personId: x.people.ayla, topicId: x.topics.firstAid, completedOn: '2025-03-20', provider: 'Muster Kursanbieter', fileId: await sheet('kurs.pdf') });
    expect([c.status, c.body.kind, c.body.heldOn, c.body.sheet.name]).toEqual([201, 'qualification', '2025-03-20', 'kurs.pdf']);
    expect(await stand(x.people.ayla, x.topics.firstAid)).toEqual(['no_interval', null]);
    expect(type(await staff.patch(`/instructions/${c.body.id}`, { content: 'x' }))).toBe('proof-fixed');
    expect(field(await staff.post('/qualifications', { personId: x.people.ayla, topicId: x.topics.firstAid, completedOn: addDays(today, 1), provider: 'M' }))).toEqual(['completedOn']);
    expect(type(await staff.post('/qualifications', { personId: x.people.ayla, topicId: x.topics.general, completedOn: today, provider: 'M' }))).toBe('instruction-topic-kind');
    const open = await staff.post('/qualifications', { personId: x.people.joerg, topicId: x.topics.firstAid, completedOn: today, provider: 'M' });
    expect(type(await staff.patch(`/instructions/${open.body.id}`, { content: 'x' }))).toBe('certificate-fixed');
    expect((await staff.get(`/instructions/${open.body.id}/sheet.pdf`)).status).toBe(409);
  });
});

describe('list and sheet', () => {
  it('lists newest first, page by page, by person, topic and whether it took place', async () => {
    const staff = o.as('staff');
    const plan = (await staff.post('/instructions', { plannedFor: '2027-06-01', topicIds: [x.topics.general], personIds: [x.people.ben] })).body.id as string;
    const ids = async (query: string) => ((await staff.get(`/instructions?${query}`)).body.items as InstructionRow[]).map((i) => i.id);
    const { joerg, ayla, azubis, substances, firstAid } = x.instructions;
    expect(await ids('')).toEqual([plan, substances, azubis, ayla, joerg, firstAid]);
    expect(await ids('held=false')).toEqual([plan]);
    expect(await ids(`held=true&personId=${x.people.joerg}`)).toEqual([joerg, firstAid]);
    expect(await ids(`topicId=${x.topics.substances}`)).toEqual([substances]);
    const first = (await staff.get('/instructions?limit=4')).body;
    expect(await ids(`limit=4&cursor=${first.nextCursor}`)).toEqual([joerg, firstAid]);
  });

  it('prints the list with a line for each person and one for the instructor, and no brand or promise', async () => {
    const words = (pdf: Buffer) => {
      const file = join(config.filesDir, 'sheet.pdf');
      writeFileSync(file, pdf);
      return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
    };
    const i = await held(x.topics.substances, today, [x.people.ayla, x.people.ben], [x.people.ayla]);
    const res = await ctx.app.inject({ url: `/api/v1/instructions/${i.id}/sheet.pdf`, headers: { cookie: o.cookies.reader } });
    expect([res.statusCode, res.headers['content-type'], res.headers['cache-control']]).toEqual([200, 'application/pdf', 'private, no-store']);
    const text = words(res.rawPayload);
    for (const part of ['Musterorganisation Lindenhof', formatDate(today), 'Wiederholung', 'Unterweisung Gefahrstoffe', 'Lacke und Lüftung', 'Demir, Ayla', 'H. Birk, unterweisende Person', 'war mündlich', 'Seite 1 von 1']) expect(text).toContain(part);
    // Whoever was absent does not sign afterwards.
    expect(text).not.toContain('Kröger');
    const many = words(await instructionSheet({ business: 'Betrieb', day: today, occasion: null, conductedBy: null, topics: ['T'], content: null, people: Array.from({ length: 40 }, (_, n) => `Person ${n + 1}.`), oral: true, demo: true }));
    expect([many.match(/Person \d+\./g)!.length, many.match(/Seite \d von 3/g)!.length, many.includes('frei erfunden')]).toEqual([40, 3, true]);
    for (const t of [text, many]) { expect(t).not.toMatch(FORBIDDEN); expect(t).not.toContain(BRAND.name); }
  });
});

describe('employees', () => {
  it('come from a name or a contact, with their activities and how each topic stands', async () => {
    const staff = o.as('staff');
    const born = addMonthsKeepDay(today, -16 * 12);
    const e = await staff.post('/employees', { firstName: 'Mia', lastName: 'Adler', startsOn: addDays(today, 5), birthDate: born, activityIds: [x.activities.Azubi] });
    expect([e.status, e.body.underage, e.body.birthDate, e.body.activities.map((a: { name: string }) => a.name), e.body.standing.map((s: { state: string }) => s.state)]).toEqual([201, true, born, ['Azubi'], ['before_start']]);
    expect(field(await staff.post('/employees', { lastName: 'Alt', birthDate: '1980-01-01' }))).toEqual(['birthDate']);
    expect((await staff.post('/employees', {})).status).toBe(400);
    const contact = (await staff.post('/persons', { firstName: 'Kim', lastName: 'Zander' })).body.id as string;
    expect((await staff.get(`/employees/${contact}`)).status).toBe(404);
    // The owner gets only what is assigned to him.
    expect((await staff.post('/employees', { personId: contact, kind: 'owner' })).body.standing).toEqual([]);
    expect(type(await staff.post('/employees', { personId: contact }))).toBe('already-employed');

    const names = async (query: string) => ((await staff.get(`/employees?${query}`)).body.items as { name: string }[]).map((p) => p.name);
    expect(await names('')).toEqual(['Adler, Mia', 'Demir, Ayla', 'Kröger, Ben', 'Nowak, Marek', 'Sommer, Lena', 'Weiß, Jörg', 'Zander, Kim']);
    expect(await names('q=J%C3%B6rg%20wei')).toEqual(['Weiß, Jörg']);
    expect(await names('q=wei%C3%9F%20j')).toEqual(['Weiß, Jörg']);
    expect(await names(`activityId=${x.activities.Azubi}`)).toEqual(['Adler, Mia', 'Kröger, Ben', 'Sommer, Lena']);
    expect(await names(`topicId=${x.topics.substances}`)).toEqual(['Demir, Ayla', 'Weiß, Jörg']);
    const page = (await staff.get('/employees?limit=3')).body;
    expect(await names(`limit=3&cursor=${page.nextCursor}`)).toEqual(['Nowak, Marek', 'Sommer, Lena', 'Weiß, Jörg']);
    // Lesezugriff sees that the shorter period applies, not the birth date behind it.
    const seen = (await o.as('reader').get(`/employees/${e.body.personId}`)).body;
    expect([seen.underage, 'birthDate' in seen]).toEqual([true, false]);
  });

  it('take activities and own topics as full lists; a topic that stays keeps "only yes, no day"', async () => {
    const staff = o.as('staff');
    const url = `/employees/${x.people.joerg}`;
    expect(await stand(x.people.joerg, x.topics.substances)).toEqual(['date_unclear', null]);
    const t = await staff.put(`${url}/topics`, { topicIds: [x.topics.substances] });
    expect([t.status, t.body.topicIds]).toEqual([200, [x.topics.substances]]);
    expect(await stand(x.people.joerg, x.topics.substances)).toEqual(['date_unclear', null]);
    expect(await stand(x.people.joerg, x.topics.firstAid)).toBeUndefined();
    expect((await staff.put(`${url}/activities`, { activityIds: [x.activities.Helfer, x.activities.Azubi] })).body.activities.map((a: { name: string }) => a.name)).toEqual(['Azubi', 'Helfer']);
    expect((await staff.put(`${url}/activities`, { activityIds: [x.topics.general] })).status).toBe(404);
    expect((await o.as('reader').put(`${url}/topics`, { topicIds: [] })).status).toBe(403);
  });

  it('leave now or later, keep their records, and can come back', async () => {
    const owner = o.as('owner');
    const url = `/employees/${x.people.joerg}`;
    const later = await owner.post(`${url}/leave`, { endsOn: addDays(today, 30) });
    expect([later.status, later.body.archived, later.body.endsOn]).toEqual([200, false, addDays(today, 30)]);
    expect(await stand(x.people.joerg, x.topics.general, addDays(today, 30))).toBeDefined();
    expect(await stand(x.people.joerg, x.topics.general, addDays(today, 31))).toBeUndefined();
    const after = await standingOf(ctx.db, o.organizationId, addDays(today, 31), { kinds: ['leaving'] });
    expect(after.map((r) => [r.state, r.personId])).toEqual([['finish_leaving', x.people.joerg]]);
    // The last day itself still counts as employed.
    expect((await owner.post(`${url}/leave`, { endsOn: today })).body.archived).toBe(false);
    expect(field(await owner.post(`${url}/leave`, { endsOn: '2015-01-01' }))).toEqual(['endsOn']);
    const gone = await owner.post(`${url}/leave`, { endsOn: addDays(today, -1) });
    expect([gone.body.archived, gone.body.standing]).toEqual([true, []]);
    expect(((await owner.get(`/instructions?personId=${x.people.joerg}`)).body.items as unknown[]).length).toBe(2);
    expect(((await owner.get('/employees?left=true')).body.items as { name: string }[]).map((p) => p.name)).toEqual(['Weiß, Jörg']);
    expect(type(await owner.patch(url, { endsOn: null }))).toBe('archived');
    expect((await owner.post(`/persons/${x.people.joerg}/unarchive`, {})).status).toBe(200);
    expect((await owner.patch(url, { startsOn: today, endsOn: null })).body).toMatchObject({ archived: false, startsOn: today, endsOn: null });
    expect(await stand(x.people.joerg, x.topics.general)).toEqual(['overdue', '2027-03-10']);
  });

  it('a role that manages people but not records sees neither topics nor how they stand', async () => {
    const owner = o.as('owner');
    await owner.post('/roles', { name: 'Personalbüro', permissions: { persons: 'write' } });
    const { userWithRole, client } = await import('../../helpers.ts');
    const office = client(ctx.app, { cookie: await userWithRole(ctx.app, o.cookies.owner, 'Personalbüro', 'buero@example.org') });
    const r = await office.patch(`/employees/${x.people.joerg}`, { kind: 'owner' });
    expect([r.status, r.body.kind, r.body.standing, r.body.activities, r.body.topicIds]).toEqual([200, 'owner', [], [], []]);
    expect((await office.get(`/employees/${x.people.joerg}`)).status).toBe(403);
  });
});
