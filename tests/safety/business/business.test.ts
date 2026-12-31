import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { gapsOf } from '../../../src/server/safety/gaps.ts';
import { standingOf } from '../../../src/server/safety/standing.ts';
import type { Gap } from '../../../src/shared/safety/business.ts';
import { reset, testApp, userWithRole } from '../../helpers.ts';
import { addExample, addFile, agentTokens, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';
import { FORBIDDEN } from '../words.test.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'oas-business-'));
const ctx = await testApp();
afterAll(() => ctx.close());
const type = (r: { body: { type?: string } }) => String(r.body.type).split('/').at(-1);
const fieldsOf = (r: { body: { errors?: { field: string }[] } }) => r.body.errors?.map((e) => e.field);
const stored = (id: string) => ctx.db.selectFrom('file').select('id').where('id', '=', id).executeTakeFirst();
const audited = async (action: string) => (await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', action).orderBy('id', 'desc').executeTakeFirst())?.diff;

describe('a new business', () => {
  let o: SafetyOrg;
  beforeAll(async () => { await reset(ctx.db); o = await safetyOrg(ctx); });

  it('has nothing entered; the first save creates the topics once, each with its statute row or none', async () => {
    const owner = o.as('owner');
    const before = (await owner.get('/business')).body;
    expect(before).toMatchObject({ saved: false, insurer: 'unknown', staffWeighted: null, keepMonths: 36, agentsEnabledAt: null, careIntervals: [] });
    // Everybody who may read a part of the due list, nobody else.
    await owner.post('/roles', { name: 'Ablage', permissions: { documents: 'write' } });
    await userWithRole(ctx.app, o.cookies.owner, 'Ablage', 'ablage@example.org');
    expect((await owner.get('/business')).body.recipients.map((r: { id: string }) => r.id).sort()).toEqual(Object.values(o.users).sort());
    expect((await o.as('reader').get('/business')).body.recipients).toEqual([]);
    expect((await owner.get('/topics')).body).toEqual([]);

    // Two people save for the first time at once: one is told to look again.
    const save = (insurer: string) => ctx.app.inject({ method: 'PATCH', url: '/api/v1/business', headers: { cookie: o.cookies.owner, 'if-match': `"${before.version}"` }, payload: { insurer, staffWeighted: 3.75, staffPresent: 5 } });
    const both = await Promise.all([save('bghm'), save('vbg')]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 412]);
    const topics = (await owner.get('/topics')).body as { name: string; rules: { months: number; basis: string; catalogueId: string }[]; needsSignature: boolean; appliesToAll: boolean }[];
    expect(topics.map((t) => [t.name, t.rules.map((r) => [r.months, r.basis, r.catalogueId])])).toEqual([
      ['Allgemeine Unterweisung', [[12, 'statute', 'workplace']]], ['Arbeitsmittel', [[12, 'statute', 'equipment']]], ['Brandschutzhelfer', []], ['Erste-Hilfe-Kurs', []], ['Gefahrstoffe', [[12, 'statute', 'substances']]],
    ]);
    await owner.patch('/business', { insurer: 'bghm' });
    expect((await owner.get('/topics')).body).toHaveLength(5);
  });

  it('keeps both headcounts apart, takes 24 employees without blocking, and refuses what cannot be', async () => {
    const owner = o.as('owner');
    expect((await owner.patch('/business', { staffWeighted: 24, worksCouncil: true, careModel: 'standard', keepMonths: 48 })).body).toMatchObject({ staffWeighted: 24, staffPresent: 5, worksCouncil: true, careModel: 'standard', keepMonths: 48 });
    expect(await audited('business.updated')).toMatchObject({ staffWeighted: [3.75, 24], keepMonths: [36, 48] });
    for (const [field, value] of [['staffPresent', 2.5], ['staffWeighted', -1], ['keepMonths', 23], ['insurer', 'erfunden']] as const) expect(fieldsOf(await owner.patch('/business', { [field]: value })), field).toEqual([field]);
    expect((await ctx.app.inject({ method: 'PATCH', url: '/api/v1/business', headers: { cookie: o.cookies.owner }, payload: { insurer: 'vbg' } })).statusCode).toBe(428);
    expect((await o.as('staff').patch('/business', { insurer: 'vbg' })).status).toBe(403);
  });

  it('sends the weekly mail only to two different active accounts that may read the entries', async () => {
    const owner = o.as('owner');
    expect((await owner.patch('/business', { digestUserId: o.users.owner, digestDeputyId: o.users.staff })).body).toMatchObject({ digestUserId: o.users.owner, digestDeputyId: o.users.staff });
    expect(type(await owner.patch('/business', { digestDeputyId: o.users.owner }))).toBe('profile-deputy');
    const { id: filing } = await ctx.db.selectFrom('app_user').select('id').where('email', '=', 'ablage@example.org').executeTakeFirstOrThrow();
    for (const id of [filing, '00000000-0000-4000-8000-000000000001']) expect(fieldsOf(await owner.patch('/business', { digestUserId: id }))).toEqual(['digestUserId']);
  });

  it('files the proof of the care model; the replaced one goes, one that proves something else stays', async () => {
    const owner = o.as('owner');
    const [first, second] = [await addFile(ctx.db, o.organizationId, 'workplace', 'Vertrag.pdf'), await addFile(ctx.db, o.organizationId, 'workplace', 'Neu.pdf')];
    expect((await owner.patch('/business', { careFileId: first })).body.careFile).toEqual({ id: first, name: 'Vertrag.pdf' });
    await owner.patch('/business', { careFileId: second });
    expect(await stored(first)).toBeUndefined();
    const visit = (await owner.post('/care-events', { kind: 'visit', heldOn: '2026-05-04', providedBy: 'Muster Dienst', fileId: second })).body;
    await owner.patch('/business', { careFileId: null });
    expect(await stored(second)).toBeTruthy();
    await owner.del(`/care-events/${visit.id}`);
    expect(await stored(second)).toBeUndefined();
    // A paper of the other module does not fit here.
    expect((await owner.patch('/business', { careFileId: await addFile(ctx.db, o.organizationId, 'records', 'Liste.pdf') })).status).toBe(404);
  });

  it('switches agents on only with the note read, and says so in the log', async () => {
    const owner = o.as('owner');
    const { agent } = await agentTokens(o);
    const due = () => ctx.app.inject({ url: '/api/v1/topics', headers: { authorization: `Bearer ${agent}` } });
    expect((await due()).json().type).toMatch(/agents-disabled$/);
    expect(fieldsOf(await owner.put('/business/agents', { enabled: true, understood: false }))).toEqual(['understood']);
    const on = (await owner.put('/business/agents', { enabled: true, understood: true })).body;
    expect(on.agentsEnabledAt).toBeTruthy();
    // Twice on keeps the first day.
    expect((await owner.put('/business/agents', { enabled: true, understood: true })).body).toEqual(on);
    expect(await audited('agents.switched')).toEqual({ enabled: [false, true] });
    expect((await due()).statusCode).toBe(200);
    expect((await owner.put('/business/agents', { enabled: false, understood: true })).body).toEqual({ agentsEnabledAt: null });
    expect((await due()).statusCode).toBe(403);
  });
});

describe('support, appointments and what is kept elsewhere', () => {
  let o: SafetyOrg;
  let x: Example;
  beforeAll(async () => { await reset(ctx.db); o = await safetyOrg(ctx); x = await addExample(ctx.db, o.organizationId); });

  it('the next support is due the set months after the last one, and nothing lies ahead', async () => {
    const [row] = await standingOf(ctx.db, o.organizationId, '2027-03-15', { kinds: ['support'] });
    expect([row!.state, row!.dueOn]).toEqual(['documented', '2027-06-10']);
    const owner = o.as('owner');
    expect(fieldsOf(await owner.post('/care-events', { kind: 'visit', heldOn: '2999-01-01', providedBy: 'Muster' }))).toEqual(['heldOn']);
    expect(fieldsOf(await owner.patch(`/care-events/${x.careEvent}`, { heldOn: '2999-01-01' }))).toEqual(['heldOn']);
    expect((await owner.patch(`/care-events/${x.careEvent}`, { heldOn: '2024-06-11' })).body).toMatchObject({ kind: 'assessment_support', heldOn: '2024-06-11', file: { id: x.files.support } });
  });

  it('lists by day, page by page, without a gap', async () => {
    const owner = o.as('owner');
    for (const heldOn of ['2025-02-03', '2025-02-03', '2025-08-20']) expect((await owner.post('/care-events', { kind: 'visit', heldOn, providedBy: 'Muster' })).status).toBe(201);
    const seen: string[] = [];
    let cursor = '';
    do {
      const { body } = await owner.get(`/care-events?limit=1${cursor && `&cursor=${cursor}`}`);
      seen.push(...body.items.map((e: { heldOn: string }) => e.heldOn));
      cursor = body.nextCursor;
    } while (cursor);
    expect(seen).toEqual(['2025-08-20', '2025-02-03', '2025-02-03', '2024-06-11']);
    for (const bad of ['x', '2025-99-99_x', "2025-01-01_' or 1=1"]) expect((await owner.get(`/care-events?cursor=${encodeURIComponent(bad)}`)).status, bad).toBe(400);
  });

  it('names one person or one outside service; delegated duties need area and powers', async () => {
    const owner = o.as('owner');
    const base = { startsOn: '2026-01-01', form: 'written' };
    expect(type(await owner.post('/appointments', { ...base, kind: 'first_aider' }))).toBe('appointment-who');
    expect(type(await owner.post('/appointments', { ...base, kind: 'first_aider', personId: x.people.joerg, externalName: 'Muster' }))).toBe('appointment-who');
    expect(type(await owner.post('/appointments', { ...base, kind: 'delegated_duties', personId: x.people.joerg, scope: '  ' }))).toBe('appointment-scope');
    expect(type(await owner.post('/appointments', { ...base, kind: 'physician', externalName: 'Muster', endsOn: '2025-12-31' }))).toBe('appointment-period');
    const aider = await owner.post('/appointments', { ...base, kind: 'first_aider', personId: x.people.joerg });
    expect([aider.status, aider.body.name]).toEqual([201, 'Weiß, Jörg']);
    const ended = await owner.patch(`/appointments/${aider.body.id}`, { endsOn: '2026-06-30' });
    expect(ended.body).toMatchObject({ endsOn: '2026-06-30', personId: x.people.joerg });
    // From a person to an outside name in one step, and the log carries no outside name.
    expect((await owner.patch(`/appointments/${aider.body.id}`, { personId: null, externalName: 'Sanitätsdienst Muster' })).body.name).toBe('Sanitätsdienst Muster');
    expect(JSON.stringify(await audited('appointment.updated'))).not.toContain('Sanitätsdienst');
    await ctx.db.updateTable('person').set({ status: 'archived' }).where('id', '=', x.people.marek).execute();
    expect(type(await owner.post('/appointments', { ...base, kind: 'fire_helper', personId: x.people.marek }))).toBe('archived');
  });

  it('a role that reads only the workplace learns that somebody is named, not who', async () => {
    await o.as('owner').post('/appointments', { kind: 'first_aider', personId: x.people.ayla, startsOn: '2026-07-01', form: 'none' });
    await o.as('owner').post('/roles', { name: 'Betreuung', permissions: { workplace: 'write' } });
    const cookie = await userWithRole(ctx.app, o.cookies.owner, 'Betreuung', 'betreuung@example.org');
    const list = await ctx.app.inject({ url: '/api/v1/appointments', headers: { cookie } });
    expect(list.body).not.toContain('Demir');
    expect(list.body).not.toContain(x.people.ayla);
    expect(list.json().items[0]).toMatchObject({ name: 'eine Person aus dem Betrieb', personId: null });
    const post = (url: string, payload: object) => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie, 'idempotency-key': crypto.randomUUID() }, payload });
    expect((await post('/appointments', { kind: 'first_aider', personId: x.people.ayla, startsOn: '2026-07-01', form: 'none' })).statusCode).toBe(404);
    const preview = await post(`/topics/${x.topics.firstAid}/intervals`, { validFrom: '2099-01-01', months: 1, basis: 'own', reason: 'Probe', preview: true });
    expect(preview.json().changes).toHaveLength(1);
    expect(preview.body).not.toMatch(/Weiß|topic:/);
  });

  it('keeps only the place of other papers, and forgets it when it is emptied', async () => {
    const owner = o.as('owner');
    expect((await owner.put('/elsewhere/first_aid_log', { place: ' Büro, roter Ordner ' })).body).toEqual({ kind: 'first_aid_log', place: 'Büro, roter Ordner' });
    expect((await owner.get('/elsewhere')).body).toHaveLength(5);
    expect((await owner.get('/gaps')).body.map((g: Gap) => g.key)).not.toContain('elsewhere:first_aid_log');
    await owner.put('/elsewhere/first_aid_log', { place: '' });
    expect((await owner.get('/elsewhere')).body[0]).toEqual({ kind: 'first_aid_log', place: null });
    expect((await owner.put('/elsewhere/diagnosis', { place: 'x' })).status).toBe(400);
  });
});

describe('gapsOf', () => {
  let o: SafetyOrg;
  let x: Example;
  beforeAll(async () => { await reset(ctx.db); o = await safetyOrg(ctx); });
  const gaps = (lang: 'de' | 'en' = 'de') => gapsOf(ctx.db, o.organizationId, lang, { records: true, mail: true });
  const keys = async () => (await gaps()).map((g) => g.key.split(':')[0]);

  it('names everything in a new business, and in the example what is still open', async () => {
    expect(await keys()).toEqual(['insurer', 'staff_weighted', 'staff_present', 'care_model', 'care_file', 'support', 'physician', 'safety_specialist', 'first_aider', 'digest', ...Array(5).fill('elsewhere')]);
    x = await addExample(ctx.db, o.organizationId);
    const found = await keys();
    // The assessment covers one of four activities; nobody has entered a maternity result.
    expect(found.filter((k) => k === 'assessment')).toHaveLength(3);
    expect(found.filter((k) => k === 'maternity')).toHaveLength(4);
    expect(found).not.toEqual(expect.arrayContaining(['insurer']));
    expect(found).not.toEqual(expect.arrayContaining(['support']));
    expect(found).not.toEqual(expect.arrayContaining(['topic']));
  });

  it('every line is a fact with its source and a place to enter it, never a verdict or a name', async () => {
    await ctx.db.insertInto('topic').values({ organization_id: o.organizationId, kind: 'instruction', name: 'Leitern' }).execute();
    await ctx.db.insertInto('topic').values({ organization_id: o.organizationId, kind: 'qualification', name: 'Staplerschein' }).execute();
    for (const lang of ['de', 'en'] as const) {
      for (const g of await gaps(lang)) {
        expect(g.text, g.key).toMatch(lang === 'de' ? /^Nicht eingetragen: .+\.$/ : /^Not entered: .+\.$/);
        expect(g.text).not.toMatch(/\{|musst|Pflicht|gesetzlich|fehlt|gilt für Dich|must\b|duty|required/i);
        expect(g.text).not.toMatch(FORBIDDEN);
        expect(g.text).not.toMatch(/Weiß|Demir|Kröger|Sommer|Nowak/);
        expect(g.path).toMatch(/^\/(einstellungen|beurteilung|geraete)/);
        // Only an own certificate without a period and the own weekly mail have nothing outside the business to point at.
        if (!g.text.includes('Staplerschein') && g.key !== 'digest') expect(g.source?.url, g.key).toMatch(/^https:\/\/(www\.gesetze-im-internet\.de|publikationen\.dguv\.de)\//);
      }
    }
    const maternity = (await gaps()).find((g) => g.key.startsWith('maternity:'))!;
    expect(maternity.text).toContain('Eine veröffentlichte Regel des Ausschusses für Mutterschutz kann daran etwas ändern');
  });

  it('a gap leaves when the fact is there, and an ended or future appointment is none', async () => {
    const owner = o.as('owner');
    const appoint = (kind: string, startsOn: string, endsOn: string | null = null) => owner.post('/appointments', { kind, externalName: 'Muster Dienst', startsOn, endsOn, form: 'written' });
    await appoint('physician', '2020-01-01', '2021-01-01');
    await appoint('safety_specialist', '2999-01-01');
    await appoint('first_aider', '2020-01-01');
    expect(await keys()).toEqual(expect.arrayContaining(['physician', 'safety_specialist']));
    expect(await keys()).not.toContain('first_aider');
    // An ended activity asks for nothing.
    await ctx.db.updateTable('activity').set({ ended_on: '2020-01-01' }).where('id', '=', x.activities.Helfer!).execute();
    expect((await keys()).filter((k) => k === 'maternity')).toHaveLength(3);
    // A closed assessment no longer covers its activity.
    await ctx.db.updateTable('assessment').set({ closed_on: '2026-12-01', delete_after: '2030-01-01' }).where('id', '=', x.assessment).execute();
    expect((await keys()).filter((k) => k === 'assessment')).toHaveLength(3);
  });

  it('a value copied from the former insurer stays in force and is named', async () => {
    const owner = o.as('owner');
    await owner.patch('/business', { insurer: 'bgn' });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
    expect((await owner.post('/business/care-intervals', { validFrom: today, catalogueId: 'bgn-support-2' })).status).toBe(201);
    expect((await owner.post(`/topics/${x.topics.firstAid}/intervals`, { validFrom: today, catalogueId: 'bgn-first-aid' })).status).toBe(201);
    expect(await keys()).not.toContain('insurer_rule');
    await owner.patch('/business', { insurer: 'vbg' });
    const lines = (await gaps()).filter((g) => g.key.startsWith('insurer_rule:'));
    expect(lines.map((g) => [g.text, g.path]).sort()).toEqual([
      ['Nicht eingetragen: Frist des jetzigen Unfallversicherungsträgers für „Erste-Hilfe-Kurs“; es gilt noch der Wert von BGN.', `/einstellungen/themen/${x.topics.firstAid}`],
      ['Nicht eingetragen: Frist des jetzigen Unfallversicherungsträgers für „Unterstützung bei der Gefährdungsbeurteilung“; es gilt noch der Wert von BGN.', '/einstellungen/betreuung'],
    ]);
    expect((await owner.get('/business')).body.careIntervals[0]).toMatchObject({ months: 36, catalogueId: 'bgn-support-2' });
  });

  it('equipment nobody inspects, a first aider without a course, an appointment without its paper and the owner without training are named', async () => {
    const owner = o.as('owner');
    const has = async (key: string) => (await gaps()).find((g) => g.key === key)?.text;
    const { id: press } = (await owner.post('/equipment', { number: 'P9', name: 'Furnierpresse', location: null, pieces: 1, supervised: false, annex3: false })).body;
    expect(await has(`equipment:${press}`)).toContain('Furnierpresse, P9');
    await owner.post(`/equipment/${press}/plans`, { name: 'Prüfung', needsSignature: true, firstDueOn: null });
    expect(await has(`equipment:${press}`)).toBeUndefined();

    // Named without the paper: the statute asks for writing.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
    const doctor = (await owner.post('/appointments', { kind: 'physician', externalName: 'Dr. Muster', startsOn: '2020-01-01', form: 'written' })).body;
    expect(await has('appointment_paper:physician')).toContain('Dokument zur Bestellung');
    await owner.patch(`/appointments/${doctor.id}`, { fileId: await addFile(ctx.db, o.organizationId, 'workplace', 'Bestellung.pdf') });
    expect(await has('appointment_paper:physician')).toBeUndefined();

    // Whoever is named as first aider gets the course as a topic, and its missing proof is a gap until it is entered.
    const topicsOf = async (id: string) => (await ctx.db.selectFrom('person_topic').select('topic_id').where('person_id', '=', id).execute()).map((t) => t.topic_id);
    expect(await topicsOf(x.people.lena)).not.toContain(x.topics.firstAid);
    expect((await owner.post('/appointments', { kind: 'first_aider', personId: x.people.lena, startsOn: '2026-10-01', form: 'none' })).status).toBe(201);
    expect(await topicsOf(x.people.lena)).toContain(x.topics.firstAid);
    expect(await has('first_aid_course')).toContain('1');
    expect((await owner.post('/qualifications', { personId: x.people.lena, topicId: x.topics.firstAid, completedOn: today, provider: 'Muster Kursanbieter' })).status).toBe(201);
    expect(await has('first_aid_course')).toBeUndefined();

    // The alternative model: the owner's training instead of the support, in the gaps and in the due list.
    const support = async () => (await standingOf(ctx.db, o.organizationId, today, { kinds: ['support'] })).length;
    await ctx.db.deleteFrom('care_event').execute();
    expect([await support(), await has('owner_training')]).toEqual([1, undefined]);
    await owner.patch('/business', { careModel: 'alternative' });
    expect([await support(), await has('support')]).toEqual([0, undefined]);
    expect(await has('owner_training')).toBeTruthy();
    // Whoever may not read the records is not told what they say.
    const blind = (await gapsOf(ctx.db, o.organizationId, 'de', { records: false, mail: false })).map((g) => g.key);
    expect(blind.filter((k) => /^(equipment|first_aid_course|owner_training|digest)/.test(k))).toEqual([]);
  });
});
