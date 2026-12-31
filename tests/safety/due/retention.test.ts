import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import type { z } from 'zod';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { proposalsOf } from '../../../src/server/safety/retention.ts';
import { orgToday } from '../../../src/server/tenant.ts';
import { addDays, addMonthsKeepDay } from '../../../src/shared/dates.ts';
import type { retentionProposals, RetentionType } from '../../../src/shared/safety/retention.ts';
import { client, reset, testApp, userWithRole } from '../../helpers.ts';
import { addExample, addFile, EXAMPLE_DAY, safetyOrg, type Example, type SafetyOrg } from '../fixtures.ts';

const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());

let o: SafetyOrg;
let x: Example;
let own: { organization_id: string };
beforeEach(async () => {
  config.filesDir = mkdtempSync(join(tmpdir(), 'oas-keep-'));
  await reset(db);
  o = await safetyOrg(ctx);
  own = { organization_id: o.organizationId };
  x = await addExample(db, o.organizationId);
});

type Proposals = z.infer<typeof retentionProposals>;
const at = (today = EXAMPLE_DAY, lang: 'de' | 'en' = 'de') => proposalsOf(db, o.organizationId, today, lang, true);
const idsOf = (p: Proposals, type: RetentionType) => p.types.filter((t) => t.type === type).flatMap((t) => t.items.map((i) => i.id));
const offered = async (type: RetentionType, today?: string) => idsOf(await at(today), type);
const file = (name: string) => addFile(db, o.organizationId, 'records', name);

async function instruction(held_on: string, people: string[], over: { topic?: string; sheet?: string | null; present?: boolean; precision?: 'month' } = {}) {
  const { id } = await db.insertInto('instruction').values({ ...own, kind: 'instruction', held_on, held_precision: over.precision ?? 'day', conducted_by: 'H. Birk' }).returning('id').executeTakeFirstOrThrow();
  await db.insertInto('instruction_topic').values({ ...own, instruction_id: id, topic_id: over.topic ?? x.topics.general }).execute();
  await db.insertInto('instruction_participant').values(people.map((person_id) => ({ ...own, instruction_id: id, person_id, present: over.present ?? true }))).execute();
  // The list comes last: with a proof on file the entry is closed.
  if (over.sheet) await db.updateTable('instruction').set({ sheet_file_id: over.sheet }).where('id', '=', id).execute();
  return id;
}
const inspection = async (plan_id: string, done_on: string, over: Record<string, unknown> = {}) => (await db.insertInto('inspection').values({ ...own, plan_id, done_on, result: 'ok', inspector_name: 'H. Birk', ...over }).returning('id').executeTakeFirstOrThrow()).id;

describe('proposals', () => {
  it('has nothing in the worked example but a birth date nobody needs', async () => {
    const p = await at();
    expect(p.types).toEqual([]);
    await db.updateTable('person').set({ birth_date: '2009-01-20' }).where('id', '=', x.people.lena).execute();
    // 18 since January, before the six months after her last instruction were over: nothing hangs on the day any more.
    expect(await offered('birth_date')).toEqual([x.people.lena]);
    // The other apprentice needs his until six months before he is 18, on 12.06.2028, and while his last instruction still counts for six months.
    await instruction('2027-12-12', [x.people.ben]);
    // The day shown is today, so it gives nothing away.
    expect(await offered('birth_date', '2027-12-11')).toEqual([x.people.lena]);
    const later = await at('2027-12-12');
    expect(idsOf(later, 'birth_date').sort()).toEqual([x.people.lena, x.people.ben].sort());
    expect(later.types.find((t) => t.type === 'birth_date')!.items.map((i) => i.since)).toEqual(['2027-12-12', '2027-12-12']);
    expect(JSON.stringify(later)).not.toContain('2009-01-20');
  });

  it('proposes an instruction once it is older than the own period: both edge days of the example', async () => {
    const old = await instruction('2024-03-05', [x.people.joerg]);
    const young = await instruction('2024-04-10', [x.people.joerg]);
    expect(await offered('instruction')).toEqual([old]);
    expect(await offered('instruction', '2027-03-04')).toEqual([]);
    expect(await offered('instruction', '2027-03-05')).toEqual([old]);
    expect(await offered('instruction', '2027-04-10')).toEqual([old, young]);
    // Only the month is known: it counts from the end of the month.
    const month = await instruction('2024-03-01', [x.people.joerg], { precision: 'month' });
    expect(await offered('instruction', '2027-03-30')).not.toContain(month);
    expect(await offered('instruction', '2027-03-31')).toContain(month);
    await db.updateTable('safety_profile').set({ keep_months: 60 }).execute();
    expect(await offered('instruction')).toEqual([]);
    const p = await at('2029-03-05', 'en');
    expect(p.types[0]!.rule).toContain('60 months');
  });

  it('keeps the last proof of somebody employed, of a topic and of a person with a hold', async () => {
    const list = await file('Alte Liste.pdf');
    // The only record with a list: the newer one of the example is replaced by one without.
    const proof = await instruction('2023-01-10', [x.people.marek], { sheet: list });
    await instruction('2025-01-10', [x.people.marek]);
    const two = await instruction('2023-02-10', [x.people.joerg, x.people.marek], { topic: x.topics.substances });
    expect(await offered('instruction')).toEqual([]);
    await instruction('2026-01-10', [x.people.marek], { sheet: await file('Neue Liste.pdf') });
    expect(await offered('instruction')).toEqual([proof]);
    // Who has left needs no last proof; who was absent never had one.
    await db.updateTable('employment').set({ starts_on: '2020-01-01', ends_on: '2026-12-31' }).where('person_id', 'in', [x.people.joerg, x.people.marek]).execute();
    expect((await offered('instruction')).sort()).toEqual([proof, two].sort());
    await db.updateTable('person').set({ legal_hold_reason: 'Streit' }).where('id', '=', x.people.joerg).execute();
    expect(await offered('instruction')).toEqual([proof]);
    const p = await at();
    expect(p.types.map((t) => t.source)).toEqual([null]);
  });

  it('gives hazardous substances the guide value with its source', async () => {
    await instruction('2023-02-10', [x.people.ayla], { topic: x.topics.substances });
    const [t] = (await at()).types;
    expect(t).toMatchObject({ type: 'instruction', source: { label: 'TRGS 555 Nr. 5.3 Abs. 7' } });
    expect(t!.rule).toContain('mindestens zwei Jahre');
  });

  it('keeps reports until the next inspection, supervised equipment as long as it is used, and open defects', async () => {
    const first = await inspection(x.plans.P1, '2022-03-01');
    const only = await db.insertInto('inspection_plan').values({ ...own, equipment_id: x.equipment.P1, name: 'Sichtprüfung' }).returning('id').executeTakeFirstOrThrow();
    const last = await inspection(only.id, '2022-03-01');
    const defect = await inspection(x.plans.P5, '2022-01-01', { result: 'defect', defect: 'Druck fehlt' });
    const lift = await db.insertInto('equipment').values({ ...own, name: 'Druckbehälter', supervised: true }).returning('id').executeTakeFirstOrThrow();
    const plan = await db.insertInto('inspection_plan').values({ ...own, equipment_id: lift.id, name: 'Prüfung' }).returning('id').executeTakeFirstOrThrow();
    const watched = await inspection(plan.id, '2020-03-01');
    await inspection(plan.id, '2025-03-01');
    let p = await at();
    expect(idsOf(p, 'inspection')).toEqual([first]);
    expect(p.types[0]!.source!.label).toBe('§ 14 Abs. 7 BetrSichV');
    // Out of use: nothing follows any more, the own period decides.
    await db.updateTable('equipment').set({ retired_on: '2027-01-31' }).where('id', 'in', [lift.id, x.equipment.P1]).execute();
    await db.updateTable('inspection').set({ defect_closed_on: '2022-02-01', defect_closed_note: 'getauscht' }).where('id', '=', defect).execute();
    p = await at();
    expect(idsOf(p, 'inspection').sort()).toEqual([first, last, defect, watched].sort());
    expect(p.types.find((t) => t.items.some((i) => i.id === watched))!.source!.label).toBe('§ 17 Abs. 1 BetrSichV');
  });

  it('keeps every report on cranes and other equipment of Annex 3, and a signed report until a signed one follows', async () => {
    const make = async (annex3: boolean) => {
      const e = await db.insertInto('equipment').values({ ...own, name: annex3 ? 'Kran' : 'Leiter', annex3 }).returning('id').executeTakeFirstOrThrow();
      const p = await db.insertInto('inspection_plan').values({ ...own, equipment_id: e.id, name: 'Prüfung', needs_signature: true }).returning('id').executeTakeFirstOrThrow();
      const paper = { signed: true, file_id: await file(`${e.id}.pdf`) };
      const first = await inspection(p.id, '2020-03-01', paper);
      return { equipment: e.id, plan: p.id, first, paper };
    };
    const [crane, ladder] = [await make(true), await make(false)];
    for (const { plan } of [crane, ladder]) await inspection(plan, '2022-03-01');
    // The later entries have no signed paper: nothing replaces the first one.
    expect(await offered('inspection')).toEqual([]);
    for (const { plan, paper } of [crane, ladder]) await inspection(plan, '2023-03-01', paper);
    const offeredNow = await offered('inspection');
    expect(offeredNow).toContain(ladder.first);
    expect(offeredNow).not.toContain(crane.first);
    await db.updateTable('equipment').set({ retired_on: '2024-01-31' }).where('id', '=', crane.equipment).execute();
    expect(await offered('inspection')).toContain(crane.first);
  });

  it('proposes a closed assessment on the day set for it, unless a measure is open', async () => {
    await db.updateTable('assessment').set({ closed_on: '2026-12-01', delete_after: '2027-03-15' }).where('id', '=', x.assessment).execute();
    expect(await offered('assessment')).toEqual([]);
    await db.updateTable('measure').set({ done_on: '2027-01-20', checked_on: '2027-02-01', checked_by: 'H. Birk', effective: true }).where('checked_on', 'is', null).execute();
    expect(await offered('assessment', '2027-03-14')).toEqual([]);
    expect(await offered('assessment')).toEqual([x.assessment]);
    await db.updateTable('measure').set({ effective: false, check_note: 'wirkt nicht' }).where('id', '=', x.measures.M2).execute();
    expect(await offered('assessment')).toEqual([]);
  });

  it('handles measures without assessment, visits, support, appointments and forgotten plans', async () => {
    const measure = async (v: Record<string, unknown>) => (await db.insertInto('measure').values({ ...own, text: 'Leiter beschriften', responsible_name: 'H. Birk', due_on: '2023-01-01', ...v } as never).returning('id').executeTakeFirstOrThrow()).id;
    const checked = { done_on: '2023-01-01', checked_on: '2023-02-01', checked_by: 'H. Birk' };
    const failed = await measure({ ...checked, effective: false, check_note: 'wirkt nicht' });
    const open = await measure({});
    expect(await offered('measure')).toEqual([]);
    const follow = await measure({ ...checked, effective: true, replaces_id: failed });
    expect(await offered('measure')).toEqual([failed]);
    await db.deleteFrom('measure').where('id', '=', failed).execute();
    expect(await offered('measure')).toEqual([follow]);
    expect(open).not.toBe(follow);

    const event = async (kind: string, held_on: string) => (await db.insertInto('care_event').values({ ...own, kind, held_on, provided_by: 'Muster' } as never).returning('id').executeTakeFirstOrThrow()).id;
    const visit = await event('visit', '2023-01-01');
    const support = await event('assessment_support', '2021-01-01');
    const only = await db.selectFrom('care_event').select('id').where('id', '=', x.careEvent).executeTakeFirstOrThrow();
    expect((await offered('care_event', '2028-01-01')).sort()).toEqual([visit, support].sort());
    expect(await offered('care_event', '2028-01-01')).not.toContain(only.id);

    const appoint = async (v: Record<string, unknown>) => (await db.insertInto('appointment').values({ ...own, kind: 'first_aider', person_id: x.people.joerg, starts_on: '2020-01-01', form: 'text', ...v } as never).returning('id').executeTakeFirstOrThrow()).id;
    await appoint({});
    const ended = await appoint({ ends_on: '2023-05-31' });
    expect(await offered('appointment')).toEqual([ended]);

    const planned = await db.insertInto('instruction').values({ ...own, kind: 'instruction', planned_for: '2023-06-01' }).returning('id').executeTakeFirstOrThrow();
    expect(await offered('planned_instruction')).toEqual([planned.id]);
  });
});

describe('deleting', () => {
  let today: string;
  let old: string;
  let sheet: string;
  const list = async () => (await o.as('owner').get('/retention')).body as Proposals;
  const remove = (items: { type: RetentionType; id: string }[], expected: string) => o.as('owner').post('/retention/delete', { items, expected });
  const left = async (id: string) => !!(await db.selectFrom('file').select('id').where('id', '=', id).executeTakeFirst());
  beforeEach(async () => {
    today = await orgToday(db, o.organizationId);
    sheet = await file('Alte Liste.pdf');
    old = await instruction(addMonthsKeepDay(today, -40), [x.people.ayla], { sheet });
  });

  it('removes what was confirmed with its paper, and logs numbers without names', async () => {
    const p = await list();
    expect(idsOf(p, 'instruction')).toEqual([old]);
    const r = await remove([{ type: 'instruction', id: old }, { type: 'instruction', id: old }], p.checksum);
    expect([r.status, r.body]).toEqual([200, { deleted: { instruction: 1 } }]);
    expect(await db.selectFrom('instruction').select('id').where('id', '=', old).execute()).toEqual([]);
    expect(await left(sheet)).toBe(false);
    expect(await left(x.files.list)).toBe(true);
    const log = await db.selectFrom('audit_event').select(['action', 'diff', 'entity_id']).where('entity_type', '=', 'retention').execute();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: 'retention.deleted', diff: { instruction: [null, 1] } });
    expect(JSON.stringify(log)).not.toMatch(/Demir|Ayla|Unterweisung/);
  });

  it('keeps a paper another record still names', async () => {
    await instruction(addMonthsKeepDay(today, -2), [x.people.ayla], { sheet });
    const p = await list();
    expect((await remove([{ type: 'instruction', id: old }], p.checksum)).status).toBe(200);
    expect(await left(sheet)).toBe(true);
  });

  it('refuses a list that has changed and everything that was not proposed', async () => {
    const p = await list();
    const foreign = await remove([{ type: 'instruction', id: x.instructions.joerg }], p.checksum);
    expect([foreign.status, foreign.body.type.split('/').at(-1)]).toEqual([409, 'retention-changed']);
    expect((await remove([{ type: 'inspection', id: old }], p.checksum)).status).toBe(409);
    await instruction(addMonthsKeepDay(today, -39), [x.people.ayla], { sheet: await file('Zweite.pdf') });
    expect((await remove([{ type: 'instruction', id: old }], p.checksum)).status).toBe(409);
    expect(await left(sheet)).toBe(true);
    expect(await db.selectFrom('audit_event').select('id').where('entity_type', '=', 'retention').execute()).toEqual([]);
    expect((await remove([{ type: 'instruction', id: old }], (await list()).checksum)).status).toBe(200);
  });

  it('deletes a released assessment with versions, measures and papers, and a birth date without the person', async () => {
    await db.updateTable('measure').set({ done_on: '2026-04-20', checked_on: '2026-06-01', checked_by: 'H. Birk', effective: true }).where('checked_on', 'is', null).execute();
    await db.updateTable('assessment').set({ closed_on: '2026-06-02', delete_after: today }).where('id', '=', x.assessment).execute();
    await db.updateTable('person').set({ birth_date: '1990-05-05' }).where('id', '=', x.people.lena).execute();
    const p = await list();
    const r = await remove([{ type: 'assessment', id: x.assessment }, { type: 'birth_date', id: x.people.lena }], p.checksum);
    expect(r.body).toEqual({ deleted: { assessment: 1, birth_date: 1 } });
    for (const t of ['assessment', 'assessment_version', 'hazard', 'measure'] as const) expect(await db.selectFrom(t).selectAll().execute(), t).toEqual([]);
    expect([await left(x.files.assessment), await left(x.files.measure), await left(x.files.support)]).toEqual([false, false, true]);
    expect(await db.selectFrom('person').select(['last_name', 'birth_date']).where('id', '=', x.people.lena).executeTakeFirst()).toEqual({ last_name: 'Sommer', birth_date: null });
    // Outside of this path a released version stays locked.
    const again = await addExampleVersion();
    await expect(db.deleteFrom('assessment_version').where('id', '=', again).execute()).rejects.toThrow();
  });
  it('leaves no trace of a deleted birth date, in no table and not in the log', async () => {
    // A date the app still takes and no longer needs: 18 in five months, nothing held.
    const born = addMonthsKeepDay(today, -(18 * 12 - 5));
    const created = await o.as('owner').post('/persons', { kind: 'natural', firstName: 'Mia', lastName: 'Neu', birthDate: born });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await o.as('owner').patch(`/persons/${id}`, { birthDate: addDays(born, 1), city: 'Werder' })).status).toBe(200);
    // An entry from before the date was kept out of the log.
    await db.insertInto('audit_event').values({ ...own, actor_label: 'E', action: 'person.updated', entity_type: 'person', entity_id: id, person_id: id, diff: JSON.stringify({ birth_date: [null, born] }) } as never).execute();
    const log = async () => (await db.selectFrom('audit_event').select('diff').where('action', '=', 'person.updated').where('entity_id', '=', id).orderBy('id').execute()).map((r) => r.diff);
    expect(await log()).toEqual([{ birth_date: ['•••', '•••'], city: [null, 'Werder'] }, { birth_date: [null, born] }]);
    const p = await list();
    expect((await remove([{ type: 'birth_date', id }], p.checksum)).body).toEqual({ deleted: { birth_date: 1 } });
    expect(await log()).toEqual([{ birth_date: ['•••', '•••'], city: [null, 'Werder'] }, null]);
    const { rows } = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public'`.execute(db);
    for (const { t } of rows) expect(JSON.stringify((await sql`select * from ${sql.table(t)}`.execute(db)).rows), t).not.toMatch(new RegExp(`${born}|${addDays(born, 1)}`));
  });

  it('shows and deletes birth dates only for those who may see and change them', async () => {
    await db.updateTable('person').set({ birth_date: '1990-05-05' }).where('id', '=', x.people.lena).execute();
    const full = await list();
    expect(idsOf(full, 'birth_date')).toEqual([x.people.lena]);
    const roles = { 'Ohne Personen': [{ workplace: 'write', records: 'write' }, []], 'Personen lesen': [{ workplace: 'write', records: 'write', persons: 'read' }, []], 'Datum verborgen': [{ workplace: 'write', records: 'write', persons: 'write' }, ['birth_date']] } as const;
    for (const [i, [name, [permissions, restrictedFields]]] of Object.entries(roles).entries()) {
      expect((await o.as('owner').post('/roles', { name, permissions, restrictedFields })).status, name).toBe(201);
      const c = client(ctx.app, { cookie: await userWithRole(ctx.app, o.cookies.owner, name, `rolle-${i}@example.org`) });
      const p = (await c.get('/retention')).body as Proposals;
      expect(idsOf(p, 'instruction'), name).toEqual([old]);
      expect(idsOf(p, 'birth_date'), name).toEqual([]);
      for (const expected of [p.checksum, full.checksum]) expect((await c.post('/retention/delete', { items: [{ type: 'birth_date', id: x.people.lena }], expected })).status, name).toBe(409);
    }
    expect((await db.selectFrom('person').select('birth_date').where('id', '=', x.people.lena).executeTakeFirstOrThrow()).birth_date).toBe('1990-05-05');
  });

  async function addExampleVersion() {
    const a = await db.insertInto('assessment').values({ ...own, title: 'Neu' }).returning('id').executeTakeFirstOrThrow();
    const f = await addFile(db, o.organizationId, 'workplace', 'Neu.pdf');
    const { sha256 } = await db.selectFrom('file').select('sha256').where('id', '=', f).executeTakeFirstOrThrow();
    return (await db.insertInto('assessment_version').values({ ...own, assessment_id: a.id, number: 1, origin: 'own', assessed_on: '2026-01-01', assessed_by: 'H. Birk', released_at: new Date(), released_by_label: 'H. Birk', frozen_file_id: f, frozen_sha256: sha256 }).returning('id').executeTakeFirstOrThrow()).id;
  }

  it('needs write access to both parts and a fresh password', async () => {
    expect((await o.as('reader').get('/retention')).status).toBe(403);
    const p = await list();
    await db.updateTable('session').set({ mfa_at: new Date(Date.now() - 3_600_000) }).execute();
    expect((await remove([{ type: 'instruction', id: old }], p.checksum)).body.type).toMatch(/step-up-required$/);
  });
});
