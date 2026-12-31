import { sql, type Selectable } from 'kysely';
import { formatDate } from '../../shared/dates.ts';
import type { UiLang } from '../../shared/lang.ts';
import { displayName } from '../../shared/persons.ts';
import { ELSEWHERE_KINDS, type AppointmentKind, type CareKind, type Precision } from '../../shared/safety/common.ts';
import { FOLDER_MAX, FOLDER_SECTIONS, type FolderPreview, type FolderSection } from '../../shared/safety/folder.ts';
import { STATE_TEXT, STATE_TEXT_PLAN, type StandingKind, type StandingRow } from '../../shared/safety/status.ts';
import { audit } from '../audit.ts';
import { config } from '../config.ts';
import type { Db, FileTable } from '../db.ts';
import { getBlob, putBlob, replaceOlder } from '../files/store.ts';
import { erasuresSince, lockErasures } from '../gdpr/service.ts';
import { problemText } from '../http/problem.ts';
import { JobError, type JobContext } from '../jobs/job.ts';
import { msg } from '../lang/index.ts';
import type { FolderData, FolderPaperFile, FolderRow, FolderTable } from '../pdf/safety/folder.ts';
import { folderInChild, paperOpens, PaperTooMuch } from '../pdf/safety/sandbox.ts';
import { requirePermission } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { gapsOf, withoutPlan } from './gaps.ts';
import { standingOf } from './standing.ts';

/** A day as the reader writes it: "15.03.2027", "15/03/2027", or only the month. */
export function dayLabel(lang: UiLang, on: string, precision: Precision = 'day') {
  const [y, m, d] = on.split('-');
  const sep = lang === 'en' ? '/' : '.';
  return precision === 'month' ? `${m}/${y}` : [d, m, y].join(sep);
}

const SECTION: Record<StandingKind, FolderSection | null> = { support: 'care', review: 'assessments', measure: 'measures', instruction: 'instructions', qualification: 'instructions', planned_instruction: 'instructions', inspection: 'inspections', leaving: null };

const titleOf = (lang: UiLang, r: StandingRow) => r.title ?? msg(lang, r.kind === 'planned_instruction' ? 'due.kind.planned' : 'due.kind.support');
/** The state in words with its day, and the missing proof where the word does not say it. */
function standText(lang: UiLang, r: StandingRow) {
  const word = r.state === 'before_start' && r.kind === 'inspection' && r.dueOn ? STATE_TEXT_PLAN[lang].replace('{day}', dayLabel(lang, r.dueOn)) : STATE_TEXT[r.state][lang];
  const dated = r.dueOn && !['no_interval', 'before_start', 'defect', 'due_today'].includes(r.state);
  const day = dated ? `${['signature_missing', 'proof_missing'].includes(r.state) ? ',' : ''} ${msg(lang, r.state === 'overdue' || r.state === 'finish_instruction' ? 'due.day.since' : r.state === 'documented' ? 'due.day.until' : ['signature_missing', 'proof_missing'].includes(r.state) ? 'due.day.next' : 'due.day.on', { day: dayLabel(lang, r.dueOn!, r.duePrecision) })}` : '';
  const start = r.state === 'before_start' && r.kind !== 'inspection' && r.dueOn ? `, ${dayLabel(lang, r.dueOn)}` : '';
  return `${word}${r.defect ? `: ${r.defect}` : ''}${day}${start}`;
}
const gapText = (lang: UiLang, r: StandingRow) => `${[titleOf(lang, r), r.who].filter(Boolean).join(', ')}: ${standText(lang, r)}${r.proof === 'missing' && r.state !== 'proof_missing' ? `, ${STATE_TEXT.proof_missing[lang]}` : ''}`;

/** Whether a stored content opens as pages. It never changes for a checksum, so it is kept with the file (`opens`) and asked once. */
async function canEmbed(db: Db, organizationId: string, f: Pick<Selectable<FileTable>, 'sha256' | 'mime_type' | 'opens'>) {
  if (f.opens !== null) return f.opens;
  const bytes = await getBlob(f.sha256).catch(() => null);
  // A paper gone from the store may come back with a restored backup: not remembered.
  if (!bytes) return false;
  const opens = await paperOpens(f.mime_type, bytes);
  await db.updateTable('file').set({ opens }).where('organization_id', '=', organizationId).where('sha256', '=', f.sha256).where('mime_type', '=', f.mime_type).execute();
  return opens;
}

type Section = FolderData['sections'][number] & { records: number; bytes: number };
export interface Collected { business: string; demo: boolean; places: FolderData['places']; sections: Section[]; people: number; notEmbedded: string[]; gaps: string[]; tooLarge: boolean }

/**
 * Everything the folder shows on `today` (design.md §3.7): the latest entry per person and topic or plan, every paper once.
 * The paper is German; `lang` is the language of the gaps, which the page shows too. `store` writes down which papers open:
 * the job reads in a transaction that may not write.
 */
export async function collectFolder(db: Db, organizationId: string, today: string, wanted: readonly FolderSection[], lang: UiLang, store: Db = db): Promise<Collected> {
  const has = (s: FolderSection) => s === 'gaps' || wanted.includes(s);
  const org = await db.selectFrom('organization').select(['name', 'is_demo']).where('id', '=', organizationId).executeTakeFirstOrThrow();
  const profile = await db.selectFrom('safety_profile').selectAll().where('organization_id', '=', organizationId).executeTakeFirst();
  const standing = (await standingOf(db, organizationId, today)).filter((r) => SECTION[r.kind] && has(SECTION[r.kind]!));
  const of = (...kinds: StandingKind[]) => standing.filter((r) => kinds.includes(r.kind)).sort((a, b) => (a.who ?? '').localeCompare(b.who ?? '', 'de') || (a.title ?? '').localeCompare(b.title ?? '', 'de'));

  const care = has('care') ? await db.selectFrom('care_event').selectAll().distinctOn('kind').where('organization_id', '=', organizationId).orderBy('kind').orderBy('held_on', 'desc').orderBy('created_at', 'desc').orderBy('id', 'desc').execute() : [];
  const appointments = has('care') ? await db.selectFrom('appointment as a').leftJoin('person as p', 'p.id', 'a.person_id').selectAll('a').select(['p.kind as person_kind', 'p.first_name', 'p.last_name', 'p.company_name'])
    .where('a.organization_id', '=', organizationId).where('a.starts_on', '<=', today).where((eb) => eb.or([eb('a.ends_on', 'is', null), eb('a.ends_on', '>=', today)])).orderBy('a.kind').orderBy('a.starts_on').execute() : [];
  const assessments = has('assessments') ? await db.selectFrom('assessment as a').leftJoin('assessment_version as v', (j) => j.onRef('v.assessment_id', '=', 'a.id').on(sql<boolean>`v.released_at is not null and not exists (select from assessment_version w where w.assessment_id = a.id and w.released_at is not null and w.number > v.number)`))
    .select(['a.id', 'a.title', 'v.number', 'v.assessed_on', 'v.assessed_by', 'v.frozen_file_id', sql<string | null>`(select string_agg(x.name || case when v.id is null or exists (select from version_activity z where z.version_id = v.id and z.activity_id = x.id) then '' else ' (noch nicht in einer freigegebenen Fassung)' end, ', ' order by x.name) from assessment_activity y join activity x on x.id = y.activity_id where y.assessment_id = a.id)`.as('activities')])
    .where('a.organization_id', '=', organizationId).where('a.closed_on', 'is', null).orderBy('a.title').execute() : [];
  // Of an assessment that no longer applies only what is still open.
  const measures = has('measures') ? await db.selectFrom('measure as m').leftJoin('assessment as a', 'a.id', 'm.assessment_id').leftJoin('person as p', 'p.id', 'm.responsible_person_id').selectAll('m').select(['a.title as assessment', 'p.kind as person_kind', 'p.first_name', 'p.last_name', 'p.company_name'])
    .where('m.organization_id', '=', organizationId).where((eb) => eb.or([eb('a.closed_on', 'is', null), eb('m.id', 'in', [null!, ...of('measure').map((r) => r.measureId!)])])).orderBy('a.title').orderBy('m.due_on').orderBy('m.id').execute() : [];
  const latest = of('instruction', 'qualification', 'inspection').flatMap((r) => (r.entry ? [r.entry.id] : []));
  const instructions = new Map((latest.length ? await db.selectFrom('instruction').select(['id', 'conducted_by']).where('organization_id', '=', organizationId).where('id', 'in', latest).execute() : []).map((i) => [i.id, i]));
  const inspections = new Map((latest.length ? await db.selectFrom('inspection').select(['id', 'inspector_name', 'result', 'defect']).where('organization_id', '=', organizationId).where('id', 'in', latest).execute() : []).map((i) => [i.id, i]));

  const linked = [...new Set([profile?.care_file_id, ...care.map((c) => c.file_id), ...appointments.map((a) => a.file_id), ...assessments.map((a) => a.frozen_file_id), ...measures.map((m) => m.done_file_id), ...standing.map((r) => r.entry?.fileId)].filter((id): id is string => !!id))];
  const files = new Map((linked.length ? await db.selectFrom('file').select(['id', 'sha256', 'name', 'mime_type', 'size_bytes', 'opens']).where('organization_id', '=', organizationId).where('id', 'in', linked).execute() : []).map((f) => [f.id, f]));
  const contents = new Map([...files.values()].map((f) => [f.sha256, f]));
  const tooLarge = contents.size > FOLDER_MAX.files || [...contents.values()].reduce((n, f) => n + Number(f.size_bytes), 0) > FOLDER_MAX.bytes;
  const usable = new Set<string>();
  // Over the limit no paper is opened: the sections only have to say how much they carry.
  for (const f of contents.values()) if (tooLarge || (await canEmbed(store, organizationId, f))) usable.add(f.sha256);

  const sections: Section[] = [];
  /** By content: a list two records name is attached once, also when it was uploaded twice. */
  const papers = new Map<string, FolderPaperFile>();
  const notEmbedded = new Map<string, string>();
  let section!: Section;
  const open = (key: FolderSection, title: string, note?: string) => { section = { key, title, note, tables: [], files: [], records: 0, bytes: 0 }; if (has(key)) sections.push(section); };
  const table = (title: string | undefined, columns: [string, number][], rows: FolderRow[], empty: string): FolderTable => ({ title, columns: columns.map(([t, share]) => ({ title: t, share })), rows, empty });
  /** What the cell "Nachweis" says; the paper goes behind the section that names it first. */
  const paper = (fileId: string | null | undefined, proves: string, none = 'fehlt'): string => {
    const f = fileId ? files.get(fileId) : undefined;
    if (!f) return none;
    if (!usable.has(f.sha256)) {
      notEmbedded.set(f.sha256, f.name);
      return `${f.name} (nicht eingebettet)`;
    }
    let p = papers.get(f.sha256);
    if (!p) {
      p = { no: papers.size + 1, name: f.name, mimeType: f.mime_type, load: () => getBlob(f.sha256), proves: [] };
      papers.set(f.sha256, p);
      section.files.push(p);
      section.bytes += Number(f.size_bytes);
    }
    p.proves.push(proves);
    return `Anlage ${p.no}`;
  };
  const day = (on: string | null, precision?: Precision) => (on ? dayLabel('de', on, precision) : '');
  const nameOf = (p: { person_kind: string | null; first_name: string | null; last_name: string | null; company_name: string | null }) => displayName({ kind: p.person_kind!, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name });
  const stand = (r: StandingRow | undefined) => (r ? { text: standText('de', r), state: r.state } : null);
  const people = new Set<string>();
  /** Every period with who set it and where it is written, once per subject. */
  const rules = (rows: StandingRow[], subject: (r: StandingRow) => string) => {
    const lines = new Map(rows.map((r) => {
      const x = r.rule;
      const cells = x ? [subject(r), x.once ? 'einmalig' : x.months === 1 ? 'jeden Monat' : `alle ${x.months} Monate`, `${msg('de', `due.basis.${x.basis}`)}: ${x.sourceLabel ?? x.reason}`] : [subject(r), 'nicht festgelegt', ''];
      return [cells.join('\n'), { cells }] as const;
    }));
    if (rows.some((r) => r.minors)) lines.set('minors', { cells: ['Unterweisungen unter 18 Jahren', 'spätestens nach 6 Monaten', 'Vorschrift: § 29 Abs. 2 JArbSchG'] });
    return table('Wer die Fristen festgelegt hat', [['Gilt für', 40], ['Frist', 22], ['Festgelegt durch', 38]], [...lines.values()], 'Keine Frist eingetragen.');
  };

  open('care', 'Betreuung und benannte Personen');
  const support = of('support')[0];
  const model = profile?.care_model ? msg('de', `due.model.${profile.care_model}`) : 'nicht eingetragen';
  const insurer = profile?.insurer_name ?? (profile && profile.insurer !== 'unknown' ? msg('de', `due.insurer.${profile.insurer}`) : 'nicht eingetragen');
  section.records = care.length + appointments.length;
  section.tables.push(
    table('Betrieb', [['Angabe', 40], ['Eingetragen', 40], ['Nachweis', 20]], [{ cells: ['Unfallversicherungsträger', insurer, ''] }, { cells: ['Betreuung nach Vorschrift 2', model, paper(profile?.care_file_id, 'Betreuung nach Vorschrift 2')] }], ''),
    table('Beratung und Begehungen', [['Art', 26], ['Tag', 14], ['Durch', 22], ['Nachweis', 14], ['Stand', 24]], care.map((c) => {
      const s = c.kind === 'assessment_support' ? stand(support) : null;
      const kind = msg('de', `due.care.${c.kind as CareKind}`);
      return { cells: [kind, day(c.held_on), c.provided_by, paper(c.file_id, `${kind} vom ${day(c.held_on)}`), s?.text ?? ''], state: s?.state };
    }), 'Nichts eingetragen.'),
    table('Benannte Personen', [['Aufgabe', 26], ['Name', 22], ['Seit', 13], ['Umfang', 17], ['Form', 11], ['Nachweis', 13]], appointments.map((a) => {
      const role = msg('de', `due.appointment.${a.kind as AppointmentKind}`);
      const name = a.external_name ?? nameOf(a);
      if (a.person_id) people.add(a.person_id);
      return { cells: [role, name, day(a.starts_on), a.scope ?? '', { written: 'schriftlich', text: 'Textform', none: 'ohne Dokument' }[a.form], paper(a.file_id, `${role}: ${name}`)] };
    }), 'Niemand eingetragen.'),
  );
  if (support) section.tables.push(rules([support], () => 'Beratung bei der Gefährdungsbeurteilung'));

  open('assessments', 'Beurteilungen');
  const reviews = new Map(of('review').map((r) => [r.assessmentId, r]));
  section.records = assessments.length;
  section.tables.push(table(undefined, [['Beurteilung', 26], ['Tätigkeiten', 20], ['Beurteilt', 22], ['Nachweis', 13], ['Nächste Durchsicht', 24]], assessments.map((a) => {
    const s = stand(reviews.get(a.id));
    return { cells: [a.title, a.activities ?? 'keine eingetragen', a.number ? `Fassung ${a.number}, ${day(a.assessed_on)}, ${a.assessed_by}` : 'keine freigegebene Fassung', paper(a.frozen_file_id, `${a.title}, Fassung ${a.number}`), s?.text ?? ''], state: s?.state };
  }), 'Keine Beurteilung eingetragen.'));

  open('measures', 'Maßnahmen');
  const todo = new Map(of('measure').map((r) => [r.measureId, r]));
  section.records = measures.length;
  section.tables.push(table(undefined, [['Maßnahme', 30], ['Beurteilung', 18], ['Verantwortlich', 16], ['Nachweis', 13], ['Stand', 26]], measures.map((m) => {
    const r = todo.get(m.id);
    if (m.responsible_person_id) people.add(m.responsible_person_id);
    const facts = [m.done_on && `erledigt am ${day(m.done_on)}`, m.effective && `wirksam laut Prüfung vom ${day(m.checked_on)} durch ${m.checked_by}`, m.effective === false && `nicht wirksam laut Prüfung vom ${day(m.checked_on)}`].filter(Boolean).join(', ');
    return { cells: [m.text, m.assessment ?? 'ohne Beurteilung', m.responsible_name ?? nameOf(m), paper(m.done_file_id, `Maßnahme: ${m.text}`, m.done_on ? 'ohne Beleg' : ''), [r && standText('de', r), facts].filter(Boolean).join('; ')], state: r?.state };
  }), 'Keine Maßnahme eingetragen.'));

  const gone = has('instructions') ? (await db.selectFrom('employment as e').innerJoin('person as p', 'p.id', 'e.person_id').select(sql<number>`count(*)::int`.as('n')).where('e.organization_id', '=', organizationId).where('e.ends_on', '<', today).where('p.anonymised_at', 'is', null)
    .where((eb) => eb.exists(eb.selectFrom('instruction_participant as i').select('i.person_id').whereRef('i.person_id', '=', 'e.person_id').where('i.present', '=', true))).executeTakeFirstOrThrow()).n : 0;
  open('instructions', 'Unterweisungen und Bescheinigungen', `Je Person und Thema der neueste Eintrag, für alle, die heute beschäftigt sind.${gone ? ` Ausgeschiedene, zu denen noch Nachweise aufbewahrt werden: ${gone}. Sie stehen nicht in dieser Mappe.` : ''}`);
  const taught = of('instruction', 'qualification');
  for (const r of taught) if (r.personId) people.add(r.personId);
  section.records = taught.length;
  section.tables.push(
    table('Beschäftigte', [['Person', 21], ['Thema', 23], ['Zuletzt', 14], ['Durch', 18], ['Nachweis', 13], ['Stand', 25]], taught.map((r) => ({
      cells: [r.who!, r.title!, day(r.entry?.on ?? null, r.entry?.precision), (r.entry && instructions.get(r.entry.id)?.conducted_by) ?? '', r.entry ? paper(r.entry.fileId, `${r.who}: ${r.title}, ${day(r.entry.on, r.entry.precision)}`) : '', standText('de', r)], state: r.state,
    })), 'Niemand eingetragen.'),
    rules(taught, (r) => r.title!),
  );

  open('inspections', 'Geräte und Prüfungen', 'Je Gerät und Prüfung der neueste Eintrag.');
  const tested = of('inspection');
  const bare = has('inspections') ? await db.selectFrom('equipment as e').select(['e.name', 'e.number']).where('e.organization_id', '=', organizationId).where(withoutPlan(today)).orderBy('e.name').orderBy('e.number').execute() : [];
  section.records = tested.length + bare.length;
  section.tables.push(
    table('Geräte', [['Gerät', 24], ['Prüfung', 14], ['Zuletzt', 14], ['Ergebnis', 17], ['Durch', 16], ['Nachweis', 13], ['Stand', 25]], [...tested.map((r) => {
      const i = r.entry && inspections.get(r.entry.id);
      return { cells: [r.who!, r.title!, day(r.entry?.on ?? null, r.entry?.precision), i ? (i.result === 'ok' ? 'ohne Mangel' : `Mangel: ${i.defect}`) : '', i ? i.inspector_name ?? 'nicht eingetragen' : '', r.entry ? paper(r.entry.fileId, `${r.who}: ${r.title}, ${day(r.entry.on, r.entry.precision)}`) : '', standText('de', r)], state: r.state };
    }), ...bare.map((e) => ({ cells: [[e.name, e.number].filter(Boolean).join(', '), 'nicht festgelegt', '', '', '', '', ''] }))], 'Kein Gerät eingetragen.'),
    rules(tested, (r) => `${r.who}: ${r.title}`),
  );

  open('elsewhere', 'Anderswo geführt', 'Diese Unterlagen führt der Betrieb an einem anderen Ort. Sie sind nicht Teil dieser Mappe.');
  const places = new Map(has('elsewhere') ? (await db.selectFrom('elsewhere_entry').select(['kind', 'place']).where('organization_id', '=', organizationId).execute()).map((e) => [e.kind as string, e.place]) : []);
  section.records = places.size;
  section.tables.push(table(undefined, [['Unterlage', 45], ['Ort', 55]], ELSEWHERE_KINDS.map((k) => ({ cells: [msg('de', `due.elsewhere.${k}`), places.get(k) ?? 'nicht eingetragen'] })), ''));

  const lacking = standing.filter((r) => r.group === 'now' || r.group === 'clarify');
  const left = FOLDER_SECTIONS.filter((s) => !has(s));
  const gapLines = async (l: UiLang) => [
    ...left.map((s) => msg(l, 'due.gap.section', { section: msg(l, `due.section.${s}`) })),
    ...lacking.map((r) => gapText(l, r)),
    ...[...notEmbedded.values()].map((name) => msg(l, 'due.gap.file', { name })),
    ...(await gapsOf(db, organizationId, l, { records: true, mail: false })).map((g) => g.text + (g.source && !g.text.includes(g.source.label) ? ` ${msg(l, 'due.gap.source', { source: g.source.label })}` : '')),
  ];
  open('gaps', 'Was in dieser Mappe fehlt', 'Was nach den Einträgen des Betriebs fehlt oder offen ist. Die Liste kann selbst unvollständig sein.');
  const lines = await gapLines('de');
  section.records = lines.length;
  section.tables.push(table(undefined, [['Nr.', 8], ['Punkt', 92]], lines.map((g, i) => ({ cells: [String(i + 1), g] })), 'Aus den Einträgen ergibt sich kein offener Punkt.'));

  return {
    business: org.name, demo: org.is_demo || config.demoMode, sections, people: people.size, notEmbedded: [...notEmbedded.values()], gaps: lang === 'de' ? lines : await gapLines(lang), tooLarge,
    places: [...(support ? [{ r: support, topic: 'Beratung' }] : []), ...of('review').map((r) => ({ r, topic: r.title! }))].map(({ r, topic }) => ({ topic, word: STATE_TEXT[r.state].de, detail: r.dueOn ? `${r.kind === 'review' ? 'Durchsicht' : 'nächste'} ${formatDate(r.dueOn)}` : '', state: r.state })),
  };
}

const EXPIRES_MS = 7 * 86_400_000;
/** Folders that can still be fetched, the newest first. */
export const finishedFolders = (db: Db, organizationId: string) => db.selectFrom('file').select(['id', 'sha256', 'name', 'created_at']).where('organization_id', '=', organizationId).where('purpose', '=', 'folder').where('created_at', '>', new Date(Date.now() - EXPIRES_MS)).orderBy('created_at', 'desc');

export async function previewFolder(db: Db, organizationId: string, today: string, lang: UiLang): Promise<FolderPreview> {
  const c = await collectFolder(db, organizationId, today, FOLDER_SECTIONS, lang);
  const last = await finishedFolders(db, organizationId).limit(1).executeTakeFirst();
  return {
    sections: c.sections.map((s) => ({ key: s.key, records: s.records, files: s.files.length, bytes: s.bytes })), people: c.people, notEmbedded: c.notEmbedded, gaps: c.gaps, tooLarge: c.tooLarge,
    last: last ? { id: last.id, createdAt: last.created_at.toISOString(), expiresAt: new Date(last.created_at.getTime() + EXPIRES_MS).toISOString() } : null,
  };
}

/** The folder as a background job (design.md §3.7): both rights again, one snapshot of the records, stored encrypted for seven days. */
export async function runSafetyFolder({ db, job, actor, progress, owned }: JobContext): Promise<{ fileId?: string }> {
  requirePermission(actor, 'workplace', 'read');
  requirePermission(actor, 'records', 'read');
  const wanted = (job.params as { sections: FolderSection[] }).sections;
  const org = job.organization_id;
  // The list of jobs shows these texts as they are stored, so they are written in the reader's language.
  const lang = (await db.selectFrom('app_user').select('ui_language').where('id', '=', actor.userId).executeTakeFirst())?.ui_language ?? 'de';
  const say = (text: string) => problemText(lang, text);
  const today = await orgToday(db, org);
  const { data, erasures } = await db.transaction().setIsolationLevel('repeatable read').setAccessMode('read only').execute(async (tx) => ({
    data: await collectFolder(tx, org, today, wanted, 'de', db),
    erasures: (await tx.selectFrom('erasure_log').select(sql<number>`count(*)::int`.as('n')).where('organization_id', '=', org).executeTakeFirstOrThrow()).n,
  }));
  if (data.tooLarge) throw new JobError(tooLargeText(data.sections, lang));
  await progress(0.1, say('Nachweise werden angehängt'));
  const { pdf, pages } = await folderInChild({ ...data, day: today }, (share) => progress(0.1 + share * 0.7)).catch((err: unknown) => {
    throw err instanceof PaperTooMuch ? new JobError(say('Die Mappe ist zu groß geworden. Lass den Abschnitt mit den meisten Dateien weg, und gib ihn einzeln heraus.')) : err;
  });
  await progress(0.9, say('Mappe wird verschlüsselt gespeichert'));
  const sha256 = await putBlob(pdf);
  const { f, clean } = await db.transaction().execute(async (tx) => {
    await owned(tx);
    // As in exports/fullJob.ts: somebody anonymised meanwhile must not come back with the folder.
    await lockErasures(tx, org);
    if (await erasuresSince(tx, org, erasures)) throw new JobError(say('Inzwischen wurde eine Person anonymisiert. Erstelle die Mappe neu, damit sie darin nicht mehr vorkommt.'));
    const f = await tx.insertInto('file').values({ organization_id: org, folder_id: null, person_id: null, purpose: 'folder', sha256, size_bytes: pdf.length, mime_type: 'application/pdf', name: `Arbeitsschutzmappe-${today}.pdf`, retention_class: 'temporary', retain_until: null, uploaded_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
    await audit(tx, org, actor, { action: 'safety_folder.created', entityType: 'safety_folder', entityId: f.id, diff: { sections: [null, data.sections.map((s) => s.key).join(', ')], files: [null, data.sections.reduce((n, s) => n + s.files.length, 0)], pages: [null, pages] } });
    return { f, clean: await replaceOlder(tx, { id: f.id, organizationId: org, purpose: 'folder' }) };
  });
  await clean(db);
  return { fileId: f.id };
}

/** Which section to leave out: the one that weighs most, by the measure that is over its limit. */
function tooLargeText(sections: Section[], lang: UiLang) {
  const many = sections.reduce((n, s) => n + s.files.length, 0) > FOLDER_MAX.files;
  const worst = [...sections].sort((a, b) => (many ? b.files.length - a.files.length : b.bytes - a.bytes))[0]!;
  return problemText(lang, `Die Mappe wird zu groß: höchstens ${FOLDER_MAX.files} Dateien und 150 MB. Lass den Abschnitt „${worst.title}“ weg, und gib ihn einzeln heraus.`).replace(worst.title, msg(lang, `due.section.${worst.key}`));
}
