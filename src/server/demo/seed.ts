import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { addDays, formatDate } from '../../shared/dates.ts';
import type { FileModule } from '../../shared/safety/common.ts';
import { buildApp } from '../app.ts';
import type { Db } from '../db.ts';
import { putBlob } from '../files/store.ts';
import { MIGRATIONS_TABLE } from '../migrate.ts';
import { sampleSheet } from '../pdf/safety/sampleSheet.ts';
import { paperOf } from '../routes/safety/assessments.ts';
import { assessmentDto } from '../safety/assessments.ts';
import { moved } from '../safety/import/sample.ts';
import { createStaffUser } from '../seedAccounts.ts';
import { orgToday } from '../tenant.ts';
import { DEMO_LOGIN, DEMO_SEED_KEY, DEMO_STAFF_LOGIN } from './login.ts';

export { DEMO_LOGIN };

const ORG = 'Tischlerei Beispielholz';
const OWNER = 'Hanna Birk';

/** Empties every table (demo instances only). Audit rows are append-only, so triggers are bypassed for this one statement. */
export async function wipe(db: Db) {
  const tables = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public' and tablename <> ${MIGRATIONS_TABLE}`.execute(db);
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql.raw(`truncate ${tables.rows.map((r) => `"${r.t}"`).join(', ')} cascade`).execute(tx);
  });
}

/**
 * Seeds an invented carpentry through the public API, so every record passes the same rules as manual entry: the worked example
 * of the specification (design.md §8), its days moved to the day of the reset. The groups hold 6, 4, 4 and 3.
 * Refuses when the instance holds a real organisation.
 */
export async function seedDemo(db: Db, opts: { reset?: boolean } = {}) {
  const org = await db.selectFrom('organization').select(['id', 'is_demo']).executeTakeFirst();
  if (org && !org.is_demo) throw new Error('Diese Instanz enthält echte Daten. Die Demo wird hier nicht geladen.');
  if (org && !opts.reset) throw new Error('Die Demo ist schon geladen. Zum Zurücksetzen: --reset');
  if (org) await wipe(db);

  const app = await buildApp(db, { serveWeb: false, authRateLimit: 1_000_000, demoSeed: true });
  await app.ready();
  try {
    // The key marks the organisation as demo inside the setup transaction; in demo mode nobody else may run setup.
    const setup = await app.inject({ method: 'POST', url: '/api/v1/setup', headers: { 'x-demo-seed': DEMO_SEED_KEY }, payload: { organizationName: ORG, name: OWNER, ...DEMO_LOGIN } });
    if (setup.statusCode !== 201 && setup.statusCode !== 200) throw new Error(`Setup fehlgeschlagen: ${setup.body}`);
    const cookie = String(setup.headers['set-cookie']).split(';')[0]!;
    // Answers are read as they come: a wrong field makes the seed fail, and its test with it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload: object | Buffer = {}, name = ''): Promise<any> => {
      const headers = { cookie, ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}), ...(method === 'PATCH' ? { 'if-match': '*' } : {}), ...(Buffer.isBuffer(payload) ? { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) } : {}) };
      const r = await app.inject({ method, url: `/api/v1${url}`, headers, ...(method === 'GET' ? {} : { payload }) });
      if (r.statusCode >= 400) throw new Error(`${method} ${url}: ${r.statusCode} ${r.body}`);
      return r.body ? r.json() : null;
    };
    const paper = async (module: FileModule, title: string, lines: string[], names: string[]): Promise<string> => (await call('POST', `/safety-files?module=${module}`, await sampleSheet({ title, lines, names }), `${title}.pdf`)).id;

    const organizationId = (await db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id;
    // The second public account: the office, without settings and accounts.
    await db.transaction().execute((tx) => createStaffUser(tx, organizationId, { ...DEMO_STAFF_LOGIN, name: 'Nora Feld' }));
    const today = await orgToday(db, organizationId);
    /** A day of the example, seen from today. */
    const at = (day: string) => moved(day, today);
    const shown = (day: string) => formatDate(at(day));

    await call('PATCH', '/organization', { street: 'Werkstraße 1', postalCode: '00000', city: 'Beispielstadt', email: 'buero@beispielholz.example', mailFromName: ORG });
    const { recipients } = await call('PATCH', '/business', { insurer: 'bghm', staffWeighted: 4.5, staffPresent: 5, worksCouncil: false, careModel: 'standard' });
    const user = (name: string) => recipients.find((r: { name: string }) => r.name === name).id;
    await call('PATCH', '/business', { digestUserId: user(OWNER), digestDeputyId: user('Nora Feld') });
    await call('PUT', '/business/agents', { enabled: true, understood: true });

    // Both own lists, as a visitor can read them in again.
    for (const kind of ['people', 'equipment']) {
      const run = await call('POST', '/imports/sample', { kind });
      await call('POST', `/imports/${run.id}/commit`, { expected: run.checksum });
    }
    const byName = <T extends { name: string }>(rows: T[], name: string) => rows.find((r) => r.name.startsWith(name))!;
    const topics = await call('GET', '/topics');
    const people = (await call('GET', '/employees')).items;
    const activities = await call('GET', '/activities');
    const joerg = byName<{ name: string; personId: string }>(people, 'Weiß').personId;

    const own = { validFrom: today, basis: 'own', reason: 'Wert des Unfallversicherungsträgers noch nachtragen' };
    await call('POST', `/topics/${byName<{ name: string; id: string }>(topics, 'Erste').id}/intervals`, { ...own, months: 24 });
    await call('POST', '/business/care-intervals', { ...own, months: 36 });

    // Proofs: one list for the general instruction, the certificate, four reports. Ayla's list on substances is still missing.
    const held = (await call('GET', '/instructions?held=true')).items as { id: string; heldOn: string; topics: { name: string }[] }[];
    // The list does not say how somebody was instructed. On substances that has to be entered before the signed list can be filed.
    const substances = held.find((i) => i.topics.some((t) => t.name === 'Gefahrstoffe'))!;
    await call('POST', `/instructions/${substances.id}/hold`, { heldOn: substances.heldOn, occasion: 'repeat', conductedBy: OWNER, content: 'Lacke, Lüftung und Atemschutz beim Spritzen', oral: true, presentIds: [byName<{ name: string; personId: string }>(people, 'Demir').personId] });
    const about = (word: string) => held.filter((i) => i.topics.some((t) => t.name.startsWith(word))).map((i) => i.id);
    await call('POST', '/instructions/proofs', { instructionIds: about('Allgemeine'), fileId: await paper('records', 'Liste allgemeine Unterweisung', [`Unterwiesen am ${shown('2026-03-10')}, ${shown('2026-03-15')} und ${shown('2026-08-31')}`, `Unterwiesen hat: ${OWNER}`], ['Weiß, Jörg', 'Demir, Ayla', 'Kröger, Ben', 'Sommer, Lena', OWNER]) });
    await call('POST', '/instructions/proofs', { instructionIds: about('Erste'), fileId: await paper('records', 'Bescheinigung Erste-Hilfe-Kurs', ['Teilgenommen hat: Jörg Weiß', `Kurs am ${shown('2025-03-20')}`], ['Muster Kursanbieter']) });
    for (const e of (await call('GET', '/equipment')).items) {
      // Nobody wrote a report on the compressor.
      if (e.number === 'P3') continue;
      const [plan] = (await call('GET', `/equipment/${e.id}`)).plans;
      const [done] = plan.inspections;
      const result = done.defect ? `Mangel: ${done.defect}` : 'Ergebnis: kein Mangel';
      const on = done.donePrecision === 'month' ? done.doneOn.slice(0, 7).split('-').reverse().join('/') : formatDate(done.doneOn);
      await call('PUT', `/inspections/${done.id}/proof`, { signed: true, fileId: await paper('records', `Prüfbericht ${e.number} ${e.name}`, [`Geprüft: ${on}`, result], [done.inspectorName]) });
    }

    // Supervision, and who is named for what.
    await call('POST', '/care-events', { kind: 'assessment_support', heldOn: at('2024-06-10'), providedBy: 'Muster Arbeitsschutzdienst', fileId: await paper('workplace', 'Bericht Unterstützung bei der Beurteilung', [`Besuch am ${shown('2024-06-10')}`, 'Werkstatt und Montage besprochen'], ['Muster Arbeitsschutzdienst']) });
    for (const [kind, externalName] of [['physician', 'Dr. Mia Muster'], ['safety_specialist', 'Muster Arbeitsschutzdienst']]) await call('POST', '/appointments', { kind, externalName, startsOn: at('2024-06-01'), form: 'written' });
    await call('POST', '/appointments', { kind: 'first_aider', personId: joerg, startsOn: at('2025-03-20'), form: 'text' });
    for (const [kind, place] of [['first_aid_log', 'Verbandkasten in der Werkstatt'], ['operating_instructions', 'Ordner neben der Formatkreissäge'], ['substance_register', 'Ordner im Büro']]) await call('PUT', `/elsewhere/${kind}`, { place });

    // The assessment covers one of four activities, so the other three show up as not entered.
    const geselle = byName<{ name: string; id: string }>(activities, 'Geselle').id;
    await call('PATCH', `/activities/${geselle}`, { maternityResult: 'adaptation', maternityCheckedOn: at('2026-03-02') });
    let a = await call('POST', '/assessments', { title: 'Werkstatt und Montage', activityIds: [geselle] });
    a = await call('POST', `/assessments/${a.id}/versions`, { origin: 'own' });
    await call('PATCH', `/assessment-versions/${a.versions[0].id}`, { assessedOn: at('2026-03-02'), assessedBy: `${OWNER}, Muster Arbeitsschutzdienst` });
    a = await call('PUT', `/assessment-versions/${a.versions[0].id}/hazards`, { hazards: [
      { source: 3, description: 'Schnittverletzung an der Formatkreissäge', needsAction: true },
      { source: 4, description: 'Hand nahe am Sägeblatt bei schmalen Teilen', needsAction: true },
      { source: 1, description: 'Stolpern über Kabel am Boden', needsAction: true },
    ] });
    const measures = [];
    for (const [i, text, level, dueOn] of [[0, 'Spaltkeil an der Formatkreissäge einstellen', 'technical', '2027-01-15'], [1, 'Schiebestock griffbereit aufhängen', 'organisational', '2027-04-01'], [2, 'Laufweg am Boden markieren', 'organisational', '2026-04-30']] as const) {
      measures.push(await call('POST', '/measures', { assessmentId: a.id, hazardKey: a.versions[0].hazards[i].key, text, level, responsibleName: OWNER, dueOn: at(dueOn) }));
    }
    a = await call('GET', `/assessments/${a.id}`);
    a = await call('POST', `/assessment-versions/${a.versions[0].id}/release`, { expected: a.versions[0].checksum, reviewOn: today });
    // Released a year ago, as the example has it: the route only knows today. The paper names that day too.
    await db.transaction().execute(async (tx) => {
      const releasedAt = new Date(`${at('2026-03-02')}T09:00:00Z`);
      const dto = await assessmentDto(tx, organizationId, a.id);
      const bytes = await paperOf(tx, organizationId, dto, { ...dto.versions[0]!, releasedAt: releasedAt.toISOString() });
      const sha256 = await putBlob(bytes);
      await sql`set local session_replication_role = replica`.execute(tx);
      const { frozen_file_id } = await tx.updateTable('assessment_version').set({ released_at: releasedAt, frozen_sha256: sha256 }).where('id', '=', dto.versions[0]!.id).returning('frozen_file_id').executeTakeFirstOrThrow();
      await tx.updateTable('file').set({ sha256, size_bytes: bytes.length }).where('id', '=', frozen_file_id!).execute();
      await tx.updateTable('assessment').set({ review_on: at('2027-03-02') }).where('id', '=', a.id).execute();
    });
    await call('POST', `/measures/${measures[0].id}/done`, { doneOn: at('2027-01-20'), fileId: await paper('workplace', 'Foto Spaltkeil', ['Hier wäre das Foto der eingestellten Säge.'], [OWNER]) });
    await call('POST', `/measures/${measures[2].id}/done`, { doneOn: at('2026-04-20') });
    await call('POST', `/measures/${measures[2].id}/check`, { checkedOn: at('2026-06-01'), checkedBy: OWNER, effective: true });

    // What to play with: the next instruction is planned, its list can be printed.
    const general = byName<{ name: string; id: string }>(topics, 'Allgemeine').id;
    await call('POST', '/instructions', { plannedFor: addDays(today, 3), topicIds: [general], personIds: ['Weiß', 'Demir', 'Kröger'].map((n) => byName<{ name: string; personId: string }>(people, n).personId), content: 'Ordnung in der Werkstatt, Fluchtweg, Verhalten bei einem Unfall, Neues seit dem letzten Mal', conductedBy: OWNER });
    await call('POST', '/tasks', { title: 'Termin für die Prüfung der Formatkreissäge vereinbaren', dueOn: addDays(today, 2) });
    await call('POST', '/tasks', { title: 'Kursplatz Erste Hilfe für Jörg buchen', personId: joerg, dueOn: addDays(today, 4) });
    await call('POST', '/folders', { name: 'Verträge' });
    return { persons: people.length as number };
  } finally {
    await app.close();
  }
}
