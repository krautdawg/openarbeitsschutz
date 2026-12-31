import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/server/config.ts';
import type { Database } from '../../src/server/db.ts';
import type { Actor } from '../../src/server/policy.ts';
import { addInterval, createEmployee } from '../../src/server/safety/access.ts';
import { FILE_LINKS, linkFile, unlinkFile } from '../../src/server/safety/files.ts';
import { eraseFromSafety, pruneImports, safetyBlockers, safetyRemains, safetySections } from '../../src/server/safety/gdpr.ts';
import { REFUSED } from '../../src/server/safety/refusals.ts';
import { seedTopics } from '../../src/server/safety/seedTopics.ts';
import { countGroups, standingOf } from '../../src/server/safety/standing.ts';
import { purgeTenant } from '../../src/server/tenantPurge.ts';
import { firstThings } from '../../src/web/pages/safety/shared/standing.tsx';
import { testDbUrl } from '../global-setup.ts';
import { reset, testApp } from '../helpers.ts';
import { addExample, addFile, EXAMPLE_DAY, type Example } from './fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'oas-foundation-'));
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
beforeEach(() => reset(db));

/** An organisation as bare rows: these tests are about the tables, not about accounts. */
async function bareOrg(name = 'Tischlerei Beispielholz') {
  const { id } = await db.insertInto('organization').values({ name }).returning('id').executeTakeFirstOrThrow();
  const { id: userId } = await db.insertInto('app_user').values({ organization_id: id, email: `a-${id}@example.org`, name: 'A' }).returning('id').executeTakeFirstOrThrow();
  return { id, actor: { kind: 'user', organizationId: id, id: userId, userId, name: 'A', permissions: { records: 'write', workplace: 'write', persons: 'write' }, grants: [], roles: [] } as unknown as Actor };
}
const tx = <T>(work: (t: Transaction<Database>) => Promise<T>) => db.transaction().execute(work);
/** Runs `work` with the calendar of the example. */
async function onDay<T>(day: string, work: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T10:00:00Z`) });
  try { return await work(); } finally { vi.useRealTimers(); }
}

describe('the tables', () => {
  it('take the worked example and refuse what schema-check.sql provokes', async () => {
    // Written for psql: its commands go, and every statement runs on one connection.
    const source = readFileSync(join(import.meta.dirname, 'schema-check.sql'), 'utf8').split('\n').filter((l) => !/^(\\|--)/.test(l));
    const blocks: string[] = [];
    let block = '';
    for (const line of source) {
      block += `${line}\n`;
      if (/;\s*$/.test(line) && block.split('$$').length % 2) { blocks.push(block); block = ''; }
    }
    expect(block.trim()).toBe('');
    const connection = new pg.Client({ connectionString: testDbUrl });
    await connection.connect();
    try {
      for (const b of blocks) await connection.query(b).catch((err: Error) => { throw new Error(`${err.message}\n${b.slice(0, 400)}`); });
    } finally {
      await connection.end();
    }
    // Every refusal that has a sentence for people names something the database really refuses with.
    const { rows } = await sql<{ name: string }>`select conname as name from pg_constraint where connamespace = 'public'::regnamespace union select indexname from pg_indexes where schemaname = 'public' and indexdef like '%UNIQUE%'
      union select (regexp_matches(prosrc, 'constraint = ''(\\w+)''', 'g'))[1] from pg_proc where pronamespace = 'public'::regnamespace`.execute(db);
    const known = new Set(rows.map((r) => r.name));
    expect(REFUSED.filter((r) => !known.has(r))).toEqual([]);
  });

  it('list every column that points at a paper', async () => {
    const { rows } = await sql<{ t: string; c: string }>`select k.conrelid::regclass::text as t, a.attname as c from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
      where k.contype = 'f' and k.confrelid = 'file'::regclass and k.conrelid not in ('file'::regclass, 'job'::regclass) and a.attname <> 'organization_id'`.execute(db);
    const chassis = ['message_attachment', 'signature', 'message', 'person'];
    expect(rows.filter((r) => !chassis.includes(r.t)).map((r) => `${r.t}.${r.c}`).sort()).toEqual(FILE_LINKS.map(([t, c]) => `${t}.${c}`).sort());
  });

  it('let go of released assessments and interval rules when the organisation is deleted or the demo is reset', async () => {
    const [a, b] = [await bareOrg(), await bareOrg('Andere')];
    await addExample(db, a.id);
    await addExample(db, b.id);
    await purgeTenant(db, a.id);
    for (const t of ['assessment_version', 'hazard', 'interval_rule', 'instruction', 'employment'] as const) expect((await db.selectFrom(t).select('organization_id').distinct().execute()).map((r) => r.organization_id), t).toEqual([b.id]);
    const { wipe } = await import('../../src/server/demo/seed.ts');
    await wipe(db);
    expect(await db.selectFrom('assessment_version').select('id').execute()).toEqual([]);
  });
});

describe('two people at once', () => {
  it('attaching a proof to one record leaves one proof and its ticks', async () => {
    const o = await bareOrg();
    const x = await addExample(db, o.id);
    const papers = [await addFile(db, o.id, 'records', 'erste.pdf'), await addFile(db, o.id, 'records', 'zweite.pdf')];
    // Both have read the record without a proof before either writes.
    let waiting = 0;
    let go!: () => void;
    const both = new Promise<void>((resolve) => { go = resolve; });
    const out = await Promise.allSettled(papers.map((fileId) => tx(async (t) => {
      await t.selectFrom('instruction').select('id').where('id', '=', x.instructions.substances).execute();
      if (++waiting === 2) go();
      await both;
      const f = await linkFile(t, o.actor, 'records', fileId);
      const r = await t.updateTable('instruction').set({ sheet_file_id: f.id }).where('id', '=', x.instructions.substances).where('sheet_file_id', 'is', null).executeTakeFirstOrThrow();
      if (!r.numUpdatedRows) throw new Error('taken');
      await t.updateTable('instruction_participant').set({ signed: true }).where('instruction_id', '=', x.instructions.substances).execute();
      return f.id;
    })));
    const won = out.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    expect([won.length, out.filter((r) => r.status === 'rejected').length]).toEqual([1, 1]);
    const row = await db.selectFrom('instruction as i').innerJoin('instruction_participant as p', 'p.instruction_id', 'i.id').select(['i.sheet_file_id', 'p.signed']).where('i.id', '=', x.instructions.substances).executeTakeFirstOrThrow();
    expect(row).toEqual({ sheet_file_id: won[0], signed: true });
  });

  it('a paper that proves several records goes with the last of them', async () => {
    const o = await bareOrg();
    const x = await addExample(db, o.id);
    const drop = (id: string) => tx(async (t) => { await t.updateTable('instruction').set({ sheet_file_id: null }).where('id', '=', id).execute(); return unlinkFile(t, o.id, x.files.list); });
    expect([await drop(x.instructions.joerg), await drop(x.instructions.ayla), await drop(x.instructions.azubis)]).toEqual([false, false, true]);
    expect(await db.selectFrom('file').select('id').where('id', '=', x.files.list).execute()).toEqual([]);
    // The other organisation's paper, and one of the other module, are not found.
    const other = await bareOrg('Andere');
    const foreign = await addFile(db, other.id, 'records', 'fremd.pdf');
    await expect(tx((t) => linkFile(t, o.actor, 'records', foreign))).rejects.toMatchObject({ status: 404 });
    await expect(tx((t) => linkFile(t, o.actor, 'records', x.files.support))).rejects.toMatchObject({ status: 404 });
  });
});

describe('how everything stands', () => {
  let o: Awaited<ReturnType<typeof bareOrg>>;
  let x: Example;
  const all = (day = EXAMPLE_DAY) => standingOf(db, o.id, day);
  const states = async (day?: string) => Object.fromEntries((await all(day)).map((r) => [r.key, [r.state, r.dueOn, r.group]]));
  beforeEach(async () => { o = await bareOrg(); x = await addExample(db, o.id); });

  it('gives the worked example: 6 now, 4 to clarify, 4 soon, 3 filed', async () => {
    const rows = await all();
    expect(countGroups(rows)).toEqual({ now: 6, clarify: 4, soon: 4, filed: 3 });
    const s = await states();
    const person = (p: keyof Example['people'], t: keyof Example['topics']) => s[`topic:${x.people[p]}:${x.topics[t]}`];
    expect(person('joerg', 'general')).toEqual(['overdue', '2027-03-10', 'now']);
    expect(person('ayla', 'general')).toEqual(['due_today', '2027-03-15', 'now']);
    expect(person('ben', 'general')).toEqual(['overdue', '2027-02-28', 'now']);
    expect(person('lena', 'general')).toEqual(['documented', '2027-08-31', 'filed']);
    expect(person('marek', 'general')).toEqual(['before_start', '2027-04-01', 'soon']);
    expect(person('joerg', 'substances')).toEqual(['date_unclear', null, 'clarify']);
    expect(person('ayla', 'substances')).toEqual(['signature_missing', '2028-01-20', 'clarify']);
    expect(person('joerg', 'firstAid')).toEqual(['due_soon', '2027-03-20', 'soon']);
    expect(Object.values(x.plans).map((p) => s[`plan:${p}`]!.slice(0, 2))).toEqual([['due_this_month', '2027-03-31'], ['overdue', '2026-09-14'], ['no_interval', null], ['defect', '2027-11-22'], ['documented', '2027-05-05']]);
    expect([s.support, s[`review:${x.assessment}`], s[`measure:${x.measures.M1}`], s[`measure:${x.measures.M2}`], s[`measure:${x.measures.M3}`]]).toEqual([
      ['documented', '2027-06-10', 'filed'], ['overdue', '2027-03-02', 'now'], ['check_effect', null, 'clarify'], ['due_soon', '2027-04-01', 'soon'], undefined,
    ]);
    // An open defect comes first, and three people with the same overdue duty would be one row.
    expect(firstThings(rows.filter((r) => r.group === 'now'))[0]![0]).toMatchObject({ kind: 'inspection', defect: 'Hupe defekt', who: 'Gabelstapler, P4' });
    expect(firstThings(rows.filter((r) => r.group === 'now'), 9).map((g) => g.length).sort()).toEqual([1, 1, 1, 1, 2]);
  });

  it('shows a reader only the modules he may see', async () => {
    const rows = await standingOf(db, o.id, EXAMPLE_DAY, { modules: ['workplace'] });
    expect(rows.map((r) => r.kind).sort()).toEqual(['measure', 'measure', 'review', 'support']);
    expect(JSON.stringify(rows)).not.toMatch(/Weiß|Demir|Kröger|Sommer|Nowak/);
  });

  it('moves with a new rule only what the rule is about, and a preview moves nothing', async () => {
    const before = await states();
    const firstAid = { topicId: x.topics.firstAid };
    const rule = { validFrom: EXAMPLE_DAY, months: 36, basis: 'guide' as const, sourceLabel: 'Beispielquelle', preview: true };
    await onDay(EXAMPLE_DAY, async () => {
      const preview = await tx((t) => addInterval(t, o.actor, firstAid, rule));
      expect(preview).toEqual({ rule: null, changes: [expect.objectContaining({ title: 'Erste-Hilfe-Kurs', who: 'Weiß, Jörg', before: { state: 'due_soon', group: 'soon', dueOn: '2027-03-20' }, after: { state: 'documented', group: 'filed', dueOn: '2028-03-20' } })] });
      expect(await states()).toEqual(before);
      await tx((t) => addInterval(t, o.actor, firstAid, { ...rule, preview: false }));
      await expect(tx((t) => addInterval(t, o.actor, { topicId: x.topics.general }, { ...rule, months: 13, preview: false }))).rejects.toMatchObject({ constraint: 'interval_above_statute' });
      await expect(tx((t) => addInterval(t, o.actor, firstAid, { ...rule, validFrom: '2027-03-14' }))).rejects.toMatchObject({ type: 'interval-past' });
      await expect(tx((t) => addInterval(t, o.actor, firstAid, { validFrom: EXAMPLE_DAY, catalogueId: 'bgn-first-aid', preview: false }))).rejects.toMatchObject({ status: 422 });
      await expect(tx((t) => addInterval(t, o.actor, { support: true }, { validFrom: EXAMPLE_DAY, catalogueId: 'vbg-support', preview: false }))).rejects.toMatchObject({ type: 'interval-insurer' });
      // A rule for next month does nothing today.
      await tx((t) => addInterval(t, o.actor, { planId: x.plans.P3 }, { validFrom: '2027-04-15', months: 12, basis: 'own', reason: 'Jedes Jahr vor der Saison', preview: false }));
    });
    expect(countGroups(await all())).toEqual({ now: 6, clarify: 4, soon: 3, filed: 4 });
    expect((await states('2027-04-15'))[`plan:${x.plans.P3}`]).toEqual(['overdue', '2027-02-02', 'now']);
  });

  it('counts neither a day of absence nor a good inspection against an open defect', async () => {
    await db.insertInto('instruction_participant').values({ organization_id: o.id, instruction_id: x.instructions.substances, person_id: x.people.joerg, present: false }).execute();
    expect((await states())[`topic:${x.people.joerg}:${x.topics.substances}`]![0]).toBe('date_unclear');
    await db.insertInto('inspection').values({ organization_id: o.id, plan_id: x.plans.P4, done_on: EXAMPLE_DAY, result: 'ok', inspector_name: 'H. Birk' }).execute();
    expect((await states())[`plan:${x.plans.P4}`]![0]).toBe('defect');
    await db.updateTable('inspection').set({ defect_closed_on: EXAMPLE_DAY, defect_closed_note: 'Hupe ersetzt' }).where('id', '=', x.inspections.P4).execute();
    expect((await states())[`plan:${x.plans.P4}`]).toEqual(['signature_missing', '2028-03-15', 'clarify']);
    // Photo and tick together put the sheet of N7 on file.
    await db.updateTable('instruction').set({ sheet_file_id: x.files.list }).where('id', '=', x.instructions.substances).execute();
    expect((await states())[`topic:${x.people.ayla}:${x.topics.substances}`]![0]).toBe('signature_missing');
    await db.updateTable('instruction_participant').set({ signed: true }).where('instruction_id', '=', x.instructions.substances).where('person_id', '=', x.people.ayla).execute();
    expect((await states())[`topic:${x.people.ayla}:${x.topics.substances}`]).toEqual(['documented', '2028-01-20', 'filed']);
  });

  it('names steps somebody has to finish: a passed date and a person who left', async () => {
    const { id } = await db.insertInto('instruction').values({ organization_id: o.id, kind: 'instruction', planned_for: '2027-03-12', occasion: 'event' }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('instruction_topic').values({ organization_id: o.id, instruction_id: id, topic_id: x.topics.general }).execute();
    await db.updateTable('employment').set({ ends_on: '2027-02-28' }).where('person_id', '=', x.people.lena).execute();
    const s = await states();
    expect(s[`planned:${id}`]).toEqual(['finish_instruction', '2027-03-12', 'clarify']);
    expect(s[`leaving:${x.people.lena}`]).toEqual(['finish_leaving', '2027-02-28', 'clarify']);
    expect(s[`topic:${x.people.lena}:${x.topics.general}`]).toBeUndefined();
    await db.updateTable('measure').set({ checked_on: EXAMPLE_DAY, checked_by: 'H. Birk', effective: false, check_note: 'rutscht wieder' }).where('id', '=', x.measures.M1).execute();
    expect((await states())[`measure:${x.measures.M1}`]![0]).toBe('ineffective');
    await db.insertInto('measure').values({ organization_id: o.id, assessment_id: x.assessment, replaces_id: x.measures.M1, text: 'Spaltkeil ersetzen', responsible_name: 'H. Birk', due_on: '2027-06-01' }).execute();
    expect((await states())[`measure:${x.measures.M1}`]).toBeUndefined();
  });

  it('asks the database a fixed number of times, also for 20 people, 200 machines and ten years', async () => {
    let queries = 0;
    const counted = db.withPlugin({ transformQuery: (a) => { queries++; return a.node; }, transformResult: async (a) => a.result });
    await standingOf(counted, o.id, EXAMPLE_DAY);
    const few = queries;
    await sql`insert into person (organization_id, kind, last_name) select ${o.id}, 'natural', 'Muster ' || g from generate_series(1, 20) g`.execute(db);
    await sql`insert into employment (organization_id, person_id, starts_on) select organization_id, id, '2015-01-01' from person where last_name like 'Muster %'`.execute(db);
    await sql`with i as (insert into instruction (organization_id, kind, held_on, conducted_by) select ${o.id}, 'instruction', date '2017-04-01' + (g * 30), 'H. Birk' from generate_series(0, 119) g returning id), t as (insert into instruction_topic (organization_id, instruction_id, topic_id) select ${o.id}, id, ${x.topics.general} from i)
      insert into instruction_participant (organization_id, instruction_id, person_id, present) select ${o.id}, i.id, p.id, true from i, person p where p.last_name like 'Muster %'`.execute(db);
    await sql`with e as (insert into equipment (organization_id, name) select ${o.id}, 'Leiter ' || g from generate_series(1, 200) g returning id), p as (insert into inspection_plan (organization_id, equipment_id, name) select ${o.id}, id, 'Prüfung' from e returning id)
      insert into inspection (organization_id, plan_id, done_on, result) select ${o.id}, p.id, date '2017-05-01' + (y * 365), 'ok' from p, generate_series(0, 9) y`.execute(db);
    queries = 0;
    const rows = await standingOf(counted, o.id, EXAMPLE_DAY);
    expect(rows.length).toBe(17 + 20 + 200);
    expect(queries).toBe(few);
    expect(few).toBeLessThan(15);
  });
});

describe('people', () => {
  it('start with five topics, once', async () => {
    const o = await bareOrg();
    await tx((t) => seedTopics(t, o.id));
    await tx((t) => seedTopics(t, o.id));
    const rows = await db.selectFrom('topic as t').leftJoin('interval_rule as r', 'r.topic_id', 't.id').select(['t.name', 'r.months', 'r.basis']).where('t.organization_id', '=', o.id).orderBy('t.name').execute();
    expect(rows.map((r) => [r.name, r.months])).toEqual([['Allgemeine Unterweisung', 12], ['Arbeitsmittel', 12], ['Brandschutzhelfer', null], ['Erste-Hilfe-Kurs', null], ['Gefahrstoffe', 12]]);
  });

  it('come in with a birth date only under 18, and once', async () => {
    const o = await bareOrg();
    const add = (input: object) => tx((t) => createEmployee(t, o.actor, { kind: 'employee', startsOn: null, birthDate: null, activityIds: [], ...input }));
    const id = await add({ firstName: 'Ben', lastName: 'Kröger', birthDate: `${new Date().getFullYear() - 16}-01-01` });
    await expect(add({ lastName: 'Alt', birthDate: '1980-01-01' })).rejects.toMatchObject({ type: 'birth-date-adult' });
    await expect(add({ lastName: 'Morgen', birthDate: '2999-01-01' })).rejects.toMatchObject({ type: 'future-day' });
    await expect(add({ personId: id })).rejects.toMatchObject({ type: 'already-employed' });
    const other = await bareOrg('Andere');
    const { id: foreign } = await db.insertInto('person').values({ organization_id: other.id, kind: 'natural', last_name: 'Fremd' }).returning('id').executeTakeFirstOrThrow();
    await expect(add({ personId: foreign })).rejects.toMatchObject({ status: 404 });
  });
});

describe('data protection', () => {
  it('reports everything about a person and counts the others', async () => {
    const o = await bareOrg();
    const x = await addExample(db, o.id);
    const s = Object.fromEntries(await safetySections(db, o.id, x.people.ben));
    expect(s['Unterweisungen und Bescheinigungen']).toEqual([expect.objectContaining({ Tag: '2026-08-31', Themen: 'Allgemeine Unterweisung', 'Abgelegte Datei': 'Liste allgemeine Unterweisung.pdf', 'Weitere Personen': 1 })]);
    expect(s['Tätigkeiten']).toEqual([{ Tätigkeit: 'Azubi' }]);
    expect(JSON.stringify(s)).not.toMatch(/Sommer|Weiß/);
  });

  it('keeps a person until the last day and the last record have run out, and says what stays', async () => {
    const o = await bareOrg();
    const x = await addExample(db, o.id);
    const blockers = (day: string) => onDay(day, () => safetyBlockers(db, o.id, x.people.joerg));
    expect(await blockers(EXAMPLE_DAY)).toEqual(['Die Person ist noch beschäftigt. Trage zuerst den Austritt ein.', 'Ein Eintrag zu einer Unterweisung bleibt noch bis 09.03.2029. So lange bewahrt Dein Betrieb ihn auf (Einstellungen → Betrieb).']);
    await db.updateTable('employment').set({ ends_on: '2027-03-31' }).where('person_id', '=', x.people.joerg).execute();
    expect((await blockers(EXAMPLE_DAY))[0]).toBe('Die Person ist bis 31.03.2027 beschäftigt.');
    expect(await blockers('2029-03-09')).toHaveLength(1);
    expect(await blockers('2029-03-10')).toEqual([]);
    expect(await safetyRemains(db, o.id, x.people.joerg)).toEqual(['Abgelegte Listen und Bescheinigungen, auf denen die Person steht: 2.', 'Freigegebene Beurteilungen, die den Namen enthalten können: 1.']);
    await tx((t) => eraseFromSafety(t, x.people.joerg));
    expect(await db.selectFrom('employment').select('person_id').where('person_id', '=', x.people.joerg).execute()).toEqual([]);
    expect(await db.selectFrom('instruction_participant').select('person_id').where('person_id', '=', x.people.joerg).execute()).toHaveLength(2);
  });

  it('drops a list nobody took over', async () => {
    const o = await bareOrg();
    const add = async (state: 'preview' | 'done', updated_at: Date) => {
      const { id } = await db.insertInto('import_run').values({ organization_id: o.id, kind: 'people', state, file_name: 'x.csv', sha256: 'c'.repeat(64), header: ['Name'], updated_at }).returning('id').executeTakeFirstOrThrow();
      return id;
    };
    const old = new Date(Date.now() - 20 * 86_400_000);
    const [, done, fresh] = [await add('preview', old), await add('done', old), await add('preview', new Date())];
    await pruneImports(db);
    expect((await db.selectFrom('import_run').select('id').execute()).map((r) => r.id).sort()).toEqual([done, fresh].sort());
  });
});

it('erasing a person takes the lists along that wait for their preview: her name may stand in one', async () => {
  const [o, other] = [await bareOrg(), await bareOrg('Andere')];
  const x = await addExample(db, o.id);
  const list = (organization_id: string, state: 'preview' | 'done') => db.insertInto('import_run').values({ organization_id, kind: 'people', state, file_name: 'x.csv', sha256: 'a'.repeat(64), header: ['Name'] }).returning('id').executeTakeFirstOrThrow();
  await list(o.id, 'preview');
  const kept = [await list(o.id, 'done'), await list(other.id, 'preview')].map((r) => r.id).sort();
  await tx((t) => eraseFromSafety(t, x.people.lena));
  expect((await db.selectFrom('import_run').select('id').execute()).map((r) => r.id).sort()).toEqual(kept);
});
