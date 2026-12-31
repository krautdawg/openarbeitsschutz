import type { InsertQueryBuilder } from 'kysely';
import type { Database, Db } from '../../src/server/db.ts';
import type { FileModule } from '../../src/shared/safety/common.ts';
import type { testApp } from '../helpers.ts';

/**
 * The worked example of design.md §8 as rows: "Tischlerei Beispielholz", everything invented. Lane tests and e2e specs write
 * their data through these functions and never through routes of another lane.
 */
type Ctx = Awaited<ReturnType<typeof testApp>>;
/** Reference day of the example, a Monday. */
export const EXAMPLE_DAY = '2027-03-15';

/** An organisation with one account per built-in role. Agents are off, as in every new organisation. */
export async function safetyOrg(ctx: Ctx) {
  // Loaded here, not above: the e2e specs use this file too, and vitest cannot run inside Playwright.
  const { agentOrg } = await import('../agents/fixtures.ts');
  const o = await agentOrg(ctx, { agents: false });
  const { organization_id: organizationId } = await ctx.db.selectFrom('app_user').select('organization_id').where('id', '=', o.users.owner).executeTakeFirstOrThrow();
  return { ...o, organizationId };
}
export type SafetyOrg = Awaited<ReturnType<typeof safetyOrg>>;

export async function setAgents(db: Db, organizationId: string, on: boolean) {
  const agents_enabled_at = on ? new Date() : null;
  await db.insertInto('safety_profile').values({ organization_id: organizationId, agents_enabled_at }).onConflict((oc) => oc.column('organization_id').doUpdateSet({ agents_enabled_at })).execute();
}

/** A personal token of the owner (acts as this person's agent) and an API key with the role Leitung, both with all rights. */
export async function agentTokens(o: Pick<SafetyOrg, 'as'>) {
  const pat = await o.as('owner').post('/personal-tokens', { name: 'Testagent', access: 'write', expiresInDays: 30 });
  if (pat.status !== 201) throw new Error(JSON.stringify(pat.body));
  const role = ((await o.as('owner').get('/roles')).body as { id: string; name: string }[]).find((r) => r.name === 'Leitung')!;
  const key = await o.as('owner').post('/api-tokens', { name: 'Testschlüssel', roleId: role.id });
  if (key.status !== 201) throw new Error(JSON.stringify(key.body));
  return { agent: pat.body.token as string, apiKey: key.body.token as string };
}

const idOf = async <T extends keyof Database>(q: InsertQueryBuilder<Database, T, unknown>) =>
  (await (q as unknown as InsertQueryBuilder<Database, 'equipment', unknown>).returning('id').executeTakeFirstOrThrow()).id;

/** A stored paper with a content of its own. The bytes are only there when `config.filesDir` is one of the test. */
export async function addFile(db: Db, organizationId: string, purpose: FileModule | 'folder', name: string, bytes = Buffer.from(`%PDF-1.4 ${name}`)) {
  const { putBlob } = await import('../../src/server/files/store.ts');
  return idOf(db.insertInto('file').values({ organization_id: organizationId, folder_id: null, person_id: null, purpose, sha256: await putBlob(bytes), size_bytes: bytes.length, mime_type: 'application/pdf', name, retention_class: 'document', retain_until: null, uploaded_by: null }));
}

export const EXAMPLE_PEOPLE = {
  joerg: { first: 'Jörg', last: 'Weiß', activity: 'Geselle', starts: '2015-02-01', birth: null },
  ayla: { first: 'Ayla', last: 'Demir', activity: 'Gesellin', starts: '2019-09-01', birth: null },
  ben: { first: 'Ben', last: 'Kröger', activity: 'Azubi', starts: '2026-08-31', birth: '2010-06-12' },
  // Her birth date is not stored: she is 18 (D13).
  lena: { first: 'Lena', last: 'Sommer', activity: 'Azubi', starts: '2026-08-31', birth: null },
  marek: { first: 'Marek', last: 'Nowak', activity: 'Helfer', starts: '2027-04-01', birth: null },
} as const;
export type PersonKey = keyof typeof EXAMPLE_PEOPLE;
export const EXAMPLE_EQUIPMENT = {
  P1: { name: 'Stehleiter 5 Stufen', location: 'Werkstatt', months: 12, done: '2026-03-01', precision: 'month', defect: null, report: true },
  P2: { name: 'Formatkreissäge', location: 'Werkstatt', months: 12, done: '2025-09-14', precision: 'day', defect: null, report: true },
  P3: { name: 'Kompressor', location: 'Lager', months: null, done: '2026-02-02', precision: 'day', defect: null, report: false },
  P4: { name: 'Gabelstapler', location: 'Hof', months: 12, done: '2026-11-22', precision: 'day', defect: 'Hupe defekt', report: true },
  P5: { name: 'Feuerlöscher Werkstatt', location: 'Werkstatt', months: 24, done: '2025-05-05', precision: 'day', defect: null, report: true },
} as const;
export type EquipmentKey = keyof typeof EXAMPLE_EQUIPMENT;
/** Own decision, because no value is stored for this insurer. */
const OWN = 'Eigene Festlegung, Wert des Unfallversicherungsträgers noch nachtragen';

export interface Example {
  organizationId: string;
  topics: Record<'general' | 'substances' | 'firstAid', string>; activities: Record<string, string>; people: Record<PersonKey, string>;
  /** Records of 10.03.2026, 15.03.2026, 31.08.2026, 20.01.2027 and the course of 20.03.2025. */
  instructions: Record<'joerg' | 'ayla' | 'azubis' | 'substances' | 'firstAid', string>;
  equipment: Record<EquipmentKey, string>; plans: Record<EquipmentKey, string>; inspections: Record<EquipmentKey, string>;
  careEvent: string; assessment: string; version: string; hazards: Record<'saw' | 'hand' | 'floor', string>; measures: Record<'M1' | 'M2' | 'M3', string>;
  files: Record<'list' | 'certificate' | 'support' | 'assessment' | 'measure', string>;
}

/** Everything of design.md §8 as it stands on EXAMPLE_DAY. The proofs are attached, as in the table there. */
export async function addExample(db: Db, organizationId: string): Promise<Example> {
  const own = { organization_id: organizationId };
  const x = { organizationId, topics: {}, activities: {}, people: {}, instructions: {}, equipment: {}, plans: {}, inspections: {}, hazards: {}, measures: {}, files: {} } as Example;
  await db.insertInto('safety_profile').values({ ...own, insurer: 'bghm', staff_weighted: 3.5, staff_present: 5 }).onConflict((oc) => oc.column('organization_id').doUpdateSet({ insurer: 'bghm', staff_weighted: 3.5, staff_present: 5 })).execute();
  for (const [key, name] of [['list', 'Liste allgemeine Unterweisung.pdf'], ['certificate', 'Bescheinigung Erste Hilfe.pdf']] as const) x.files[key] = await addFile(db, organizationId, 'records', name);
  for (const [key, name] of [['support', 'Bericht Betreuung.pdf'], ['assessment', 'Gefährdungsbeurteilung Fassung 1.pdf'], ['measure', 'Foto Spaltkeil.pdf']] as const) x.files[key] = await addFile(db, organizationId, 'workplace', name);

  x.topics.general = await idOf(db.insertInto('topic').values({ ...own, kind: 'instruction', name: 'Allgemeine Unterweisung', frame: 'workplace', applies_to_all: true }));
  x.topics.substances = await idOf(db.insertInto('topic').values({ ...own, kind: 'instruction', name: 'Unterweisung Gefahrstoffe', frame: 'substances', needs_signature: true }));
  x.topics.firstAid = await idOf(db.insertInto('topic').values({ ...own, kind: 'qualification', name: 'Erste-Hilfe-Kurs' }));
  const rule = (r: { topic_id?: string; plan_id?: string; months: number; source?: string }) => db.insertInto('interval_rule').values({ ...own, topic_id: r.topic_id ?? null, plan_id: r.plan_id ?? null, valid_from: '2025-01-01', months: r.months, ...(r.source ? { basis: 'statute', source_label: r.source } : { basis: 'own', reason: OWN }) }).execute();
  await rule({ topic_id: x.topics.general, months: 12, source: '§ 6 Abs. 4 ArbStättV' });
  await rule({ topic_id: x.topics.substances, months: 12, source: '§ 14 Abs. 2 GefStoffV' });
  await rule({ topic_id: x.topics.firstAid, months: 24 });
  await rule({ months: 36 });

  for (const name of ['Geselle', 'Gesellin', 'Azubi', 'Helfer']) x.activities[name] = await idOf(db.insertInto('activity').values({ ...own, name }));
  for (const [key, p] of Object.entries(EXAMPLE_PEOPLE) as [PersonKey, (typeof EXAMPLE_PEOPLE)[PersonKey]][]) {
    const id = await idOf(db.insertInto('person').values({ ...own, kind: 'natural', first_name: p.first, last_name: p.last, birth_date: p.birth }));
    x.people[key] = id;
    await db.insertInto('employment').values({ ...own, person_id: id, starts_on: p.starts }).execute();
    await db.insertInto('person_activity').values({ ...own, person_id: id, activity_id: x.activities[p.activity]! }).execute();
  }
  await db.insertInto('person_topic').values([
    { ...own, person_id: x.people.joerg, topic_id: x.topics.substances, undated: true }, { ...own, person_id: x.people.ayla, topic_id: x.topics.substances }, { ...own, person_id: x.people.joerg, topic_id: x.topics.firstAid },
  ]).execute();

  const held = async (kind: 'instruction' | 'qualification', topic: string, day: string, people: PersonKey[], sheet: string | null) => {
    const id = await idOf(db.insertInto('instruction').values({ ...own, kind, held_on: day, conducted_by: kind === 'instruction' ? 'H. Birk' : 'Muster Kursanbieter' }));
    await db.insertInto('instruction_topic').values({ ...own, instruction_id: id, topic_id: topic }).execute();
    await db.insertInto('instruction_participant').values(people.map((p) => ({ ...own, instruction_id: id, person_id: x.people[p], present: true }))).execute();
    if (sheet) await db.updateTable('instruction').set({ sheet_file_id: sheet }).where('id', '=', id).execute();
    return id;
  };
  x.instructions.joerg = await held('instruction', x.topics.general, '2026-03-10', ['joerg'], x.files.list);
  x.instructions.ayla = await held('instruction', x.topics.general, '2026-03-15', ['ayla'], x.files.list);
  x.instructions.azubis = await held('instruction', x.topics.general, '2026-08-31', ['ben', 'lena'], x.files.list);
  x.instructions.substances = await held('instruction', x.topics.substances, '2027-01-20', ['ayla'], null);
  await db.updateTable('instruction').set({ content: 'Lacke und Lüftung', oral: true }).where('id', '=', x.instructions.substances).execute();
  x.instructions.firstAid = await held('qualification', x.topics.firstAid, '2025-03-20', ['joerg'], x.files.certificate);

  for (const [key, e] of Object.entries(EXAMPLE_EQUIPMENT) as [EquipmentKey, (typeof EXAMPLE_EQUIPMENT)[EquipmentKey]][]) {
    x.equipment[key] = await idOf(db.insertInto('equipment').values({ ...own, number: key, name: e.name, location: e.location }));
    x.plans[key] = await idOf(db.insertInto('inspection_plan').values({ ...own, equipment_id: x.equipment[key], name: 'Prüfung' }));
    if (e.months) await rule({ plan_id: x.plans[key], months: e.months });
    const file_id = e.report ? await addFile(db, organizationId, 'records', `Prüfbericht ${key}.pdf`) : null;
    x.inspections[key] = await idOf(db.insertInto('inspection').values({ ...own, plan_id: x.plans[key], done_on: e.done, done_precision: e.precision, result: e.defect ? 'defect' : 'ok', defect: e.defect, inspector_name: 'H. Birk', file_id, signed: !!file_id }));
  }

  x.careEvent = await idOf(db.insertInto('care_event').values({ ...own, kind: 'assessment_support', held_on: '2024-06-10', provided_by: 'Muster Arbeitsschutzdienst', file_id: x.files.support }));
  x.assessment = await idOf(db.insertInto('assessment').values({ ...own, title: 'Werkstatt und Montage', review_on: '2027-03-02' }));
  await db.insertInto('assessment_activity').values({ ...own, assessment_id: x.assessment, activity_id: x.activities.Geselle! }).execute();
  x.version = await idOf(db.insertInto('assessment_version').values({ ...own, assessment_id: x.assessment, number: 1, origin: 'own', assessed_on: '2026-03-02', assessed_by: 'H. Birk' }));
  const hazards = [['saw', 'Schnittverletzung an der Formatkreissäge'], ['hand', 'Hand nahe am Sägeblatt bei schmalen Teilen'], ['floor', 'Stolpern über Kabel am Boden']] as const;
  for (const [i, [key, description]] of hazards.entries()) {
    x.hazards[key] = (await db.insertInto('hazard').values({ ...own, version_id: x.version, position: i + 1, source: 1, description, needs_action: true }).returning('key').executeTakeFirstOrThrow()).key;
  }
  const { sha256 } = await db.selectFrom('file').select('sha256').where('id', '=', x.files.assessment).executeTakeFirstOrThrow();
  await db.updateTable('assessment_version').set({ released_at: new Date('2026-03-02T09:00:00Z'), released_by_label: 'H. Birk', frozen_file_id: x.files.assessment, frozen_sha256: sha256 }).where('id', '=', x.version).execute();
  const measure = { ...own, assessment_id: x.assessment, responsible_name: 'H. Birk' };
  x.measures.M1 = await idOf(db.insertInto('measure').values({ ...measure, hazard_key: x.hazards.saw, text: 'Spaltkeil an der Formatkreissäge einstellen', level: 'technical', due_on: '2027-01-15', done_on: '2027-01-20', done_file_id: x.files.measure }));
  x.measures.M2 = await idOf(db.insertInto('measure').values({ ...measure, hazard_key: x.hazards.hand, text: 'Schiebestock griffbereit aufhängen', level: 'organisational', due_on: '2027-04-01' }));
  x.measures.M3 = await idOf(db.insertInto('measure').values({ ...measure, hazard_key: x.hazards.floor, text: 'Laufweg am Boden markieren', level: 'organisational', due_on: '2026-04-30', done_on: '2026-04-20', checked_on: '2026-06-01', checked_by: 'H. Birk', effective: true }));
  return x;
}
