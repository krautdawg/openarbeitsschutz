import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { countGroups, standingOf } from '../../../src/server/safety/standing.ts';
import { INSURERS } from '../../../src/shared/safety/common.ts';
import { enactedDay, rowsForTopic, type Topic } from '../../../src/shared/safety/topics.ts';
import { reset, testApp } from '../../helpers.ts';
import { addExample, EXAMPLE_DAY, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';

// The reference day of the worked example is today, for the app and for the day a session was opened.
vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${EXAMPLE_DAY}T09:00:00Z`) });
const ctx = await testApp();
afterAll(async () => { await ctx.close(); vi.useRealTimers(); });

let o: SafetyOrg;
let x: Example;
beforeAll(async () => { await reset(ctx.db); o = await safetyOrg(ctx); x = await addExample(ctx.db, o.organizationId); });
const type = (r: { body: { type?: string } }) => String(r.body.type).split('/').at(-1);
const fieldsOf = (r: { body: { errors?: { field: string }[] } }) => r.body.errors?.map((e) => e.field);
const own36 = { months: 36, basis: 'own', reason: 'Wert aus dem neuen Mustertext, mit der Betreuung abgesprochen' };
const interval = (topicId: string, body: object) => o.as('owner').post(`/topics/${topicId}/intervals`, body);
const standing = (day = EXAMPLE_DAY) => standingOf(ctx.db, o.organizationId, day);
const rules = () => ctx.db.selectFrom('interval_rule').selectAll().where('organization_id', '=', o.organizationId).orderBy('id').execute();
const topic = async (id: string) => ((await o.as('owner').get('/topics')).body as Topic[]).find((t) => t.id === id)!;

describe('intervals', () => {
  it('36 months for first aid move only N8; the preview says so and writes nothing', async () => {
    const [rulesBefore, before] = [await rules(), await standing()];
    expect(countGroups(before)).toEqual({ now: 6, clarify: 4, soon: 4, filed: 3 });
    const preview = await interval(x.topics.firstAid, { validFrom: EXAMPLE_DAY, ...own36, preview: true });
    expect(preview.status).toBe(201);
    const change = { title: 'Erste-Hilfe-Kurs', who: 'Weiß, Jörg', before: { state: 'due_soon', group: 'soon', dueOn: '2027-03-20' }, after: { state: 'documented', group: 'filed', dueOn: '2028-03-20' } };
    expect(preview.body).toEqual({ rule: null, changes: [{ key: `topic:${x.people.joerg}:${x.topics.firstAid}`, ...change }] });
    expect(await rules()).toEqual(rulesBefore);
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'interval.added').execute()).toEqual([]);

    const saved = await interval(x.topics.firstAid, { validFrom: EXAMPLE_DAY, ...own36 });
    expect(saved.body.changes).toEqual(preview.body.changes);
    const after = await standing();
    expect(countGroups(after)).toEqual({ now: 6, clarify: 4, soon: 3, filed: 4 });
    const n8 = `topic:${x.people.joerg}:${x.topics.firstAid}`;
    const rest = (rows: typeof after) => rows.filter((r) => r.key !== n8).map((r) => [r.key, r.state, r.dueOn]);
    expect(rest(after)).toEqual(rest(before));
    // The old rule stands as it was, for the past.
    expect(await rules()).toEqual(expect.arrayContaining(rulesBefore));
    await ctx.db.deleteFrom('interval_rule').where('id', '=', saved.body.rule.id).execute();
  });

  it('a rule for next month does nothing today, and the page shows it as coming', async () => {
    const before = await standing('2027-03-31');
    const r = await interval(x.topics.firstAid, { validFrom: '2027-04-01', ...own36 });
    expect(r.body.changes.map((c: { before: { state: string }; after: { dueOn: string } }) => [c.before.state, c.after.dueOn])).toEqual([['overdue', '2028-03-20']]);
    expect(await standing('2027-03-31')).toEqual(before);
    const t = await topic(x.topics.firstAid);
    expect(t.rules.map((e) => [e.validFrom, e.months])).toEqual([['2027-04-01', 36], ['2025-01-01', 24]]);
    expect(t.currentRuleId).toBe(t.rules[1]!.id);
    expect((await standing('2027-04-01')).find((e) => e.topicId === x.topics.firstAid)).toMatchObject({ state: 'documented', dueOn: '2028-03-20' });
    // One for the same day takes its place, a day that has passed is closed.
    await interval(x.topics.firstAid, { validFrom: '2027-04-01', ...own36, months: 30 });
    expect((await topic(x.topics.firstAid)).rules.map((e) => e.months)).toEqual([30, 24]);
    expect(fieldsOf(await interval(x.topics.firstAid, { validFrom: '2027-03-14', ...own36 }))).toEqual(['validFrom']);
  });

  it('a topic with an ordinance takes twelve months at most and never "einmalig", whoever allows more', async () => {
    for (const [id, name] of [[x.topics.general, '§ 6 Abs. 4 ArbStättV'], [x.topics.substances, '§ 14 Abs. 2 GefStoffV']] as const) {
      for (const period of [{ months: 13 }, { once: true }]) {
        const r = await interval(id, { validFrom: EXAMPLE_DAY, ...period, basis: 'insurer', sourceLabel: 'Vorschrift 1, § 4 Abs. 2' });
        expect([r.status, type(r)]).toEqual([422, 'interval-above-statute']);
        expect(r.body.errors[0].message).toContain(name);
      }
    }
    expect((await interval(x.topics.general, { validFrom: '2099-01-01', months: 6, basis: 'own', reason: 'Neue Maschinen, deshalb öfter' })).status).toBe(201);
  });

  it('a stored value comes from the own insurer only, is copied with its source, and fits its topic', async () => {
    const owner = o.as('owner');
    const catalogue = async () => (await owner.get('/interval-catalogue')).body as { insurer: string; ownInsurer: boolean; rows: { id: string; insurer: string | null; readOn: string; source: string }[] };
    expect(await catalogue()).toMatchObject({ insurer: 'bghm', ownInsurer: false });
    expect((await catalogue()).rows.every((r) => !r.insurer)).toBe(true);
    expect(type(await interval(x.topics.firstAid, { validFrom: EXAMPLE_DAY, catalogueId: 'bgn-first-aid' }))).toBe('interval-insurer');
    await owner.patch('/business', { insurer: 'bgn' });
    const list = await catalogue();
    expect(list.ownInsurer).toBe(true);
    expect(list.rows[0]!.insurer).toBe('bgn');
    expect(list.rows.map((r) => r.id)).not.toContain('minors');
    const r = await interval(x.topics.firstAid, { validFrom: EXAMPLE_DAY, catalogueId: 'bgn-first-aid', preview: false });
    expect(r.body.rule).toMatchObject({ months: 24, basis: 'insurer', sourceLabel: 'BGN, Vorschrift 1, § 26 Abs. 3, in Kraft seit 01.01.2015', readOn: '2026-12-29', catalogueId: 'bgn-first-aid' });
    expect(type(await interval(x.topics.general, { validFrom: EXAMPLE_DAY, catalogueId: 'bgn-first-aid' }))).toBe('interval-catalogue');
  });

  it('the model text needs the day on which the own insurer enacted it', async () => {
    const model = (reason: string | undefined, validFrom = '2027-05-01') => interval(x.topics.firstAid, { validFrom, catalogueId: 'model-first-aid', reason, preview: true });
    for (const reason of [undefined, 'gilt jetzt', 'seit 99.99.2027', 'in Kraft seit 02.05.2027']) expect([type(await model(reason)), fieldsOf(await model(reason))], reason).toEqual(['interval-model', ['reason']]);
    expect((await model('in Kraft seit 1.4.2027')).status).toBe(201);
    expect((await model('2027-05-01')).status).toBe(201);
    expect([enactedDay('ab 1.4.2027'), enactedDay('2027-02-30'), enactedDay(undefined)]).toEqual(['2027-04-01', null, null]);
  });

  it('the support with the assessment: own decision, and what it changes', async () => {
    const owner = o.as('owner');
    const r = await owner.post('/business/care-intervals', { validFrom: EXAMPLE_DAY, months: 24, basis: 'own', reason: 'Neue Maschinen seit 2026' });
    expect(r.body.changes).toMatchObject([{ key: 'support', before: { state: 'documented', dueOn: '2027-06-10' }, after: { state: 'overdue', dueOn: '2026-06-10' } }]);
    await owner.post('/business/care-intervals', { validFrom: '2027-06-01', months: 36, basis: 'insurer', sourceLabel: 'Vorschrift 2, Anlage 1' });
    expect((await owner.get('/business')).body.careIntervals.map((i: { months: number; validFrom: string }) => [i.validFrom, i.months])).toEqual([['2027-06-01', 36], [EXAMPLE_DAY, 24]]);
  });
});

describe('activities and topics', () => {
  it('a topic of an activity reaches everybody with it as "nicht eingetragen"', async () => {
    const owner = o.as('owner');
    const { body: ladder } = await owner.post('/topics', { kind: 'instruction', name: 'Leitern und Tritte' });
    expect(ladder).toMatchObject({ frame: 'none', rules: [], currentRuleId: null, people: 0 });
    const { body: a } = await owner.patch(`/activities/${x.activities.Azubi}`, { topicIds: [ladder.id, ladder.id] });
    expect(a).toMatchObject({ topicIds: [ladder.id], people: 2 });
    expect((await topic(ladder.id)).people).toBe(2);
    expect((await standing()).filter((r) => r.topicId === ladder.id).map((r) => [r.who, r.state])).toEqual([['Kröger, Ben', 'missing'], ['Sommer, Lena', 'missing']]);
    // The version covers the topics: who read the activity before has to look again.
    const stale = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/activities/${x.activities.Azubi}`, headers: { cookie: o.cookies.owner, 'if-match': '"x"' }, payload: { topicIds: [] } });
    expect(stale.statusCode).toBe(412);
    expect((await owner.patch(`/activities/${x.activities.Azubi}`, { topicIds: ['00000000-0000-4000-8000-000000000001'] })).status).toBe(404);
    await owner.patch(`/activities/${x.activities.Azubi}`, { topicIds: [] });
    expect((await topic(ladder.id)).people).toBe(0);
  });

  it('an owner gets only what is assigned', async () => {
    await ctx.db.updateTable('employment').set({ kind: 'owner' }).where('person_id', '=', x.people.joerg).execute();
    expect((await topic(x.topics.general)).people).toBe(4);
    expect((await topic(x.topics.firstAid)).people).toBe(1);
    await ctx.db.updateTable('employment').set({ kind: 'employee' }).where('person_id', '=', x.people.joerg).execute();
  });

  it('kind and ordinance of a topic stay; substances keep the signature; names are there once', async () => {
    const owner = o.as('owner');
    expect(type(await owner.patch(`/topics/${x.topics.firstAid}`, { kind: 'instruction' }))).toBe('topic-fixed');
    expect(type(await owner.patch(`/topics/${x.topics.general}`, { frame: 'none' }))).toBe('topic-fixed');
    expect(type(await owner.patch(`/topics/${x.topics.substances}`, { needsSignature: false }))).toBe('topic-signature');
    expect(type(await owner.post('/topics', { kind: 'qualification', name: 'Schein', frame: 'equipment' }))).toBe('topic-frame');
    expect(type(await owner.post('/topics', { kind: 'instruction', name: 'Allgemeine Unterweisung' }))).toBe('topic-name-key');
    expect(type(await owner.post('/activities', { name: 'Azubi' }))).toBe('activity-name-key');
    const ended = await owner.patch(`/topics/${x.topics.firstAid}`, { endedOn: '2027-03-14' });
    expect(ended.body.endedOn).toBe('2027-03-14');
    expect((await standing()).some((r) => r.topicId === x.topics.firstAid)).toBe(false);
    await owner.patch(`/topics/${x.topics.firstAid}`, { endedOn: null });
  });

  it('the maternity result belongs to the activity, with a day that is not ahead', async () => {
    const owner = o.as('owner');
    const patch = (body: object) => owner.patch(`/activities/${x.activities.Helfer}`, body);
    expect(type(await patch({ maternityResult: 'adaptation' }))).toBe('activity-maternity');
    expect(fieldsOf(await patch({ maternityResult: 'adaptation', maternityCheckedOn: '2027-03-16' }))).toEqual(['maternityCheckedOn']);
    expect((await patch({ maternityResult: 'adaptation', maternityCheckedOn: '2027-03-01' })).body).toMatchObject({ maternityResult: 'adaptation', maternityCheckedOn: '2027-03-01' });
    expect((await owner.get('/gaps')).body.filter((g: { key: string }) => g.key.startsWith('maternity:'))).toHaveLength(3);
  });

  it('a value is offered for its own kind of topic only', () => {
    const ids = (insurer: (typeof INSURERS)[number], t: Pick<Topic, 'kind' | 'frame' | 'name'>) => rowsForTopic(insurer, t).map((r) => r.id);
    expect(ids('bgn', { kind: 'qualification', frame: 'none', name: 'Erste-Hilfe-Kurs' })).toEqual(['bgn-first-aid', 'model-first-aid']);
    expect(ids('bgn', { kind: 'qualification', frame: 'none', name: 'Brandschutzhelfer' })).toEqual([]);
    expect(ids('vbg', { kind: 'qualification', frame: 'none', name: 'Unternehmerschulung' })).toEqual(['vbg-owner']);
    expect(ids('bgn', { kind: 'instruction', frame: 'none', name: 'Leitern' })).toEqual(['bgn-instruction']);
    for (const insurer of INSURERS) expect(ids(insurer, { kind: 'instruction', frame: 'substances', name: 'Gefahrstoffe' })).toEqual(['substances']);
  });
});
