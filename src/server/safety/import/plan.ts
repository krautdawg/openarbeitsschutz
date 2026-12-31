import { sql, type Selectable } from 'kysely';
import { addMonthsKeepDay, periodEnd } from '../../../shared/dates.ts';
import { displayName } from '../../../shared/persons.ts';
import type { ImportCreates, ImportField } from '../../../shared/safety/imports.ts';
import { minorsDue } from '../../../shared/safety/status.ts';
import type { Db, ImportRunTable } from '../../db.ts';
import { sha256Of } from '../../files/store.ts';
import { ADULT, asksDefects, otherUnit, readBirthDate, readDay, readResult, type Columns, type Day } from './read.ts';

/** What a list would create today, row by row, with every question and every cell that cannot be read (design.md §3.8, steps 3 to 8). Writes nothing. */
export type RunRow = Selectable<ImportRunTable>;
export type Answer = 'same' | 'new';
/** `answers`: by row, the id of the person it is, or "new". An answer about somebody else than the one asked about now does not count. */
export interface Mapping { columns: Columns; answers: Record<string, string>; creates?: Creates }
export type Creates = Partial<Record<ImportCreates, number>>;
/** The column is text in the types and JSON in the database. */
export const mappingOf = (run: RunRow): Mapping => ({ columns: {}, answers: {}, ...(run.mapping as Partial<Mapping>) });

export interface RowProblem { column: number | null; message: string; note: boolean }
export interface PlannedRow { rowNo: number; cells: (string | null)[]; skip: boolean; problems: RowProblem[]; question: { personId: string; name: string; answer: Answer | null } | null }
interface PlannedPerson { rowNo: number; personId: string | null; first: string | null; last: string; employ: boolean; startsOn: string | null; birthDate: string | null; activity: string | null; assign: { topicId: string; undated: boolean }[] }
interface PlannedEquipment { rowNo: number; equipmentId: string | null; number: string | null; name: string; location: string | null; planId: string | null; plan: boolean; months: number | null; firstDueOn: string | null; inspection: (Day & { defect: string | null; inspector: string | null; nextDueOn: string | null }) | null }
export interface Plan {
  rows: PlannedRow[];
  people: PlannedPerson[]; activities: string[]; instructions: { topicId: string; kind: 'instruction' | 'qualification'; day: Day; rows: number[] }[];
  equipment: PlannedEquipment[];
  creates: Creates; questions: number; errors: number; checksum: string;
}

export const PLAN_NAME = 'Prüfung';
const lower = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
/** "Weiß, Jörg" and "Jörg Weiß" are the same name. */
const nameKey = (first: string | null, last: string) => lower(`${first ?? ''} ${last}`).split(/[ ,]+/).filter(Boolean).sort().join(' ');

const columnOf = (columns: Columns, field: ImportField) => Number(Object.entries(columns).find(([, f]) => f === field)?.[0] ?? -1);

/** Reads the cells of one row and collects what is wrong with them. */
class Reader {
  readonly problems: RowProblem[] = [];
  private readonly at = new Map<ImportField, number>();
  private readonly cells: (string | null)[];
  constructor(columns: Columns, cells: (string | null)[]) {
    this.cells = cells;
    for (const [i, f] of Object.entries(columns)) this.at.set(f as ImportField, Number(i));
  }
  add(field: ImportField | null, message: string, note = false) {
    const column = field ? (this.at.get(field) ?? null) : null;
    // A cell may be read twice, as a word and as a day.
    if (!this.problems.some((p) => p.column === column && p.message === message)) this.problems.push({ column, message, note });
  }
  text(field: ImportField, max = 200): string | null {
    const v = this.cells[this.at.get(field) ?? -1]?.trim();
    if (!v) return null;
    if (v.startsWith('=')) { this.add(field, 'Hier steht eine Formel ohne Wert. Diese Zelle wird nicht übernommen.'); return null; }
    if (v.length > max) { this.add(field, 'Dieser Text ist zu lang. Diese Zelle wird nicht übernommen.'); return null; }
    return v;
  }
  /** A day that has passed, or with `ahead` any day; `whole` refuses a bare month. */
  day(field: ImportField, today: string, opts: { ahead?: boolean; whole?: boolean } = {}): Day | null {
    const v = this.text(field);
    if (!v) return null;
    const d = readDay(v, today);
    if (!d || (opts.whole && d.precision === 'month')) this.add(field, 'Das ist kein Tag, den wir lesen können. Diese Zelle wird nicht übernommen.');
    else if (!opts.ahead && d.on > today) this.add(field, 'Dieser Tag liegt noch vor uns. Diese Zelle wird nicht übernommen.');
    else return d;
    return null;
  }
}

export async function planOf(db: Db, run: RunRow, today: string): Promise<Plan> {
  const { columns, answers } = mappingOf(run);
  const stored = await db.selectFrom('import_row').selectAll().where('run_id', '=', run.id).orderBy('row_no').execute();
  const rows: PlannedRow[] = stored.map((r) => ({ rowNo: r.row_no, cells: r.raw ?? [], skip: r.skip, problems: [], question: null }));
  const plan = { rows, people: [], activities: [], instructions: [], equipment: [], creates: {} } as unknown as Plan;
  if (run.kind === 'people') await planPeople(db, run, today, columns, answers, plan);
  else await planEquipment(db, run, today, columns, plan);
  for (const [k, n] of Object.entries(plan.creates)) if (!n) delete plan.creates[k as ImportCreates];
  const { people, activities, instructions, equipment } = plan;
  plan.questions = rows.filter((r) => r.question && !r.question.answer).length;
  plan.errors = rows.reduce((n, r) => n + r.problems.filter((p) => !p.note).length, 0);
  plan.checksum = sha256Of(Buffer.from(JSON.stringify([rows, people, activities, instructions, equipment])));
  return plan;
}

async function planPeople(db: Db, run: RunRow, today: string, columns: Columns, answers: Mapping['answers'], plan: Plan) {
  const org = run.organization_id;
  const fields = Object.values(columns);
  const topicIds = fields.flatMap((f) => (f.startsWith('topic:') ? [f.slice(6)] : []));
  const topics = await db.selectFrom('topic').select(['id', 'kind', 'applies_to_all']).where('organization_id', '=', org).where('ended_on', 'is', null).where('id', 'in', [null!, ...topicIds]).orderBy('id').execute();
  const persons = await db.selectFrom('person as p').leftJoin('employment as e', 'e.person_id', 'p.id').select(['p.id', 'p.first_name', 'p.last_name', 'p.birth_date', 'p.status', 'e.kind', 'e.starts_on'])
    .where('p.organization_id', '=', org).where('p.kind', '=', 'natural').where('p.anonymised_at', 'is', null).orderBy('p.id').execute();
  const known = Map.groupBy(persons, (p) => nameKey(p.first_name, p.last_name!));
  const activities = new Map((await db.selectFrom('activity').select(['id', 'name', 'ended_on']).where('organization_id', '=', org).execute()).map((a) => [lower(a.name), a]));
  const does = new Set((await db.selectFrom('person_activity').select(['person_id', 'activity_id']).where('organization_id', '=', org).execute()).map((x) => `${x.person_id} ${x.activity_id}`));
  const has = new Set((await db.selectFrom('person_topic').select(['person_id', 'topic_id']).where('organization_id', '=', org).execute()).map((x) => `${x.person_id} ${x.topic_id}`));
  const held = await db.selectFrom('instruction_participant as p').innerJoin('instruction as i', 'i.id', 'p.instruction_id').innerJoin('instruction_topic as t', 't.instruction_id', 'i.id').select(['p.person_id', 't.topic_id', 'i.held_on', 'i.held_precision'])
    .where('p.organization_id', '=', org).where('p.present', '=', true).where('i.held_on', 'is not', null).where('t.topic_id', 'in', [null!, ...topicIds]).execute();
  const entered = new Set(held.map((h) => `${h.person_id} ${h.topic_id} ${h.held_on} ${h.held_precision}`));
  const dated = new Set(held.map((h) => `${h.person_id} ${h.topic_id}`));

  const bornAt = columnOf(columns, 'birthDate');
  const seen = new Map<string, number>();
  const fresh = new Map<string, string>();
  const records = new Map<string, Plan['instructions'][number]>();
  let links = 0;
  for (const row of plan.rows) {
    if (row.skip) continue;
    const r = new Reader(columns, row.cells);
    row.problems = r.problems;
    const whole = r.text('name');
    // Without a comma nobody can tell which part is the last name, so the name stays in one piece.
    const [last, first] = whole ? [whole.split(',')[0]!.trim(), whole.split(',').slice(1).join(' ').trim() || null] : [r.text('lastName', 100), r.text('firstName', 100)];
    if (!last || last.length > 100 || (first?.length ?? 0) > 100) { r.add(null, 'Der Name fehlt oder ist zu lang. Diese Zeile wird nicht übernommen.'); continue; }
    const key = nameKey(first, last);
    if (seen.has(key)) { r.add(null, `Dieser Name steht schon in Zeile ${seen.get(key)}. Diese Zeile wird nicht übernommen.`); continue; }
    seen.set(key, row.rowNo);

    const namesakes = known.get(key) ?? [];
    if (namesakes.length > 1) { r.add(null, 'Diesen Namen gibt es schon mehrmals. Trage die Person von Hand ein. Diese Zeile wird nicht übernommen.'); continue; }
    const there = namesakes[0];
    const said = answers[row.rowNo];
    const answer = there ? (said === 'new' ? 'new' : said === there.id ? 'same' : null) : null;
    if (there) row.question = { personId: there.id, name: displayName({ kind: 'natural', firstName: there.first_name, lastName: there.last_name }), answer };
    const same = there && answer === 'same' ? there : null;
    if (same?.status === 'archived') { r.add(null, 'Diese Person ist archiviert. Hol sie zuerst aus dem Archiv zurück. Diese Zeile wird nicht übernommen.'); continue; }

    const employ = !same?.kind;
    const startsOn = r.day('startsOn', today, { ahead: true, whole: true })?.on ?? null;
    const entries: { topic: (typeof topics)[number]; day: Day }[] = [];
    const undated: (typeof topics)[number][] = [];
    for (const topic of topics) {
      const field = `topic:${topic.id}` as const;
      if (/^(ja|x|ok|yes)$/i.test(r.text(field) ?? '')) undated.push(topic);
      else { const day = r.day(field, today); if (day) entries.push({ topic, day }); }
    }

    let birthDate: string | null = null;
    const typed = r.text('birthDate');
    if (typed && typed !== ADULT) {
      birthDate = readBirthDate(typed, today);
      if (birthDate && birthDate > today) birthDate = null;
      // Without it a young person would silently get the longer period of an adult.
      if (!birthDate) r.add('birthDate', 'Dieses Geburtsdatum können wir nicht lesen. Ist die Person unter 18, gilt für sie sonst die Frist für Erwachsene. Trag es nach der Übernahme von Hand ein.');
      const b = birthDate;
      const eighteen = b && addMonthsKeepDay(b, 18 * 12);
      // D13: kept while it can still shorten a period.
      if (b && eighteen! <= addMonthsKeepDay(today, 6) && !entries.some((e) => e.topic.kind === 'instruction' && minorsDue(e.day, b))) birthDate = null;
    }
    if (typed && !birthDate && !r.problems.some((p) => row.cells[p.column ?? -1] === typed)) r.add('birthDate', 'Das Geburtsdatum wird weggelassen: Es verkürzt keine Frist mehr.', true);
    // A heading like "geb. (nur unter 18)" says what an empty cell means.
    if (bornAt >= 0 && !typed && !r.problems.some((p) => p.column === bornAt) && employ && !same?.birth_date && !/18|minderj|minor/i.test(run.header[bornAt] ?? '')) r.add('birthDate', 'Kein Geburtsdatum: Es gelten die Fristen für Erwachsene. Ist die Person unter 18, trag es nach.', true);
    if (same?.birth_date) birthDate = null;
    if (!employ && ((startsOn && startsOn !== same!.starts_on) || birthDate)) r.add(null, 'Eintritt und Geburtsdatum bleiben, wie sie bei dieser Person eingetragen sind.', true);

    let activity = r.text('activity', 120);
    const found = activity && activities.get(lower(activity));
    if (found && found.ended_on) { r.add('activity', 'Diese Tätigkeit ist beendet. Diese Zelle wird nicht übernommen.'); activity = null; }
    const activityId = found && found.id;
    if (activity && !activityId && !fresh.has(lower(activity))) fresh.set(lower(activity), activity);
    const joins = !!activity && !(same && activityId && does.has(`${same.id} ${activityId}`));
    if (joins) links++;

    const assign: PlannedPerson['assign'] = [];
    for (const topic of topics) {
      const yes = undated.includes(topic) && !(same && dated.has(`${same.id} ${topic.id}`));
      const reached = topic.applies_to_all && same?.kind !== 'owner';
      if ((yes || (!reached && (undated.includes(topic) || entries.some((e) => e.topic === topic)))) && !(same && has.has(`${same.id} ${topic.id}`))) assign.push({ topicId: topic.id, undated: yes });
    }
    for (const { topic, day } of entries) {
      if (same && entered.has(`${same.id} ${topic.id} ${day.on} ${day.precision}`)) continue;
      const at = `${topic.id} ${day.on} ${day.precision}`;
      if (!records.has(at)) records.set(at, { topicId: topic.id, kind: topic.kind, day, rows: [] });
      records.get(at)!.rows.push(row.rowNo);
    }
    plan.people.push({ rowNo: row.rowNo, personId: same?.id ?? null, first, last, employ, startsOn, birthDate, activity: joins ? activity : null, assign });
  }
  plan.activities = [...fresh.values()];
  plan.instructions = [...records.values()];
  plan.creates = {
    people: plan.people.filter((p) => !p.personId).length, employments: plan.people.filter((p) => p.personId && p.employ).length, activities: fresh.size, personActivities: links,
    assignments: plan.people.reduce((n, p) => n + p.assign.length, 0), instructions: records.size, participants: plan.instructions.reduce((n, i) => n + i.rows.length, 0),
  };
}

async function planEquipment(db: Db, run: RunRow, today: string, columns: Columns, plan: Plan) {
  const org = run.organization_id;
  const there = await db.selectFrom('equipment').selectAll().where('organization_id', '=', org).orderBy('id').execute();
  const byNumber = new Map(there.flatMap((e) => (e.number ? [[lower(e.number), e] as const] : [])));
  const place = (e: { name: string; location: string | null }) => `${lower(e.name)}|${lower(e.location ?? '')}`;
  const byPlace = Map.groupBy(there.filter((e) => !e.retired_on && !e.number), place);
  const plans = new Map((await db.selectFrom('inspection_plan as p').select(['p.id', 'p.equipment_id', 'p.ended_on', sql<boolean>`exists (select from interval_rule r where r.plan_id = p.id)`.as('ruled')]).where('p.organization_id', '=', org).where('p.name', '=', PLAN_NAME).execute()).map((p) => [p.equipment_id, p]));
  const done = new Set((await db.selectFrom('inspection').select(['plan_id', 'done_on', 'done_precision']).where('organization_id', '=', org).execute()).map((i) => `${i.plan_id} ${i.done_on} ${i.done_precision}`));

  const resultAt = columnOf(columns, 'result');
  const defects = asksDefects(run.header[resultAt] ?? '');
  const notMonths = otherUnit(run.header[columnOf(columns, 'months')] ?? '');
  const seen = new Map<string, number>();
  for (const row of plan.rows) {
    if (row.skip) continue;
    const r = new Reader(columns, row.cells);
    row.problems = r.problems;
    const name = r.text('name');
    if (!name) { r.add(null, 'Die Bezeichnung des Geräts fehlt. Diese Zeile wird nicht übernommen.'); continue; }
    const number = r.text('number', 60);
    const location = r.text('location', 120);
    const key = number ? lower(number) : place({ name, location });
    if (seen.has(key)) { r.add(null, `Dieses Gerät steht schon in Zeile ${seen.get(key)}. Gib jedem Gerät eine eigene Nummer. Diese Zeile wird nicht übernommen.`); continue; }
    seen.set(key, row.rowNo);
    const like = number ? [] : (byPlace.get(key) ?? []);
    if (like.length > 1) { r.add(null, 'Dieses Gerät gibt es schon mehrmals ohne Nummer. Diese Zeile wird nicht übernommen.'); continue; }
    const e = number ? byNumber.get(key) : like[0];
    if (e?.retired_on) { r.add(null, 'Unter dieser Nummer steht ein ausgemustertes Gerät. Diese Zeile wird nicht übernommen.'); continue; }
    if (e && lower(e.name) !== lower(name)) { r.add(null, `Unter dieser Nummer steht schon „${e.name}“. Diese Zeile wird nicht übernommen.`); continue; }

    const typed = r.text('months');
    const n = /^(\d{1,3})( ?(monate?|months?))?$/i.exec(typed ?? '');
    let months = n && Number(n[1]) >= 1 && Number(n[1]) <= 240 ? Number(n[1]) : null;
    if (typed && !months) r.add('months', 'Das ist keine Zahl von Monaten zwischen 1 und 240. Diese Zelle wird nicht übernommen.');
    else if (months && !n![2] && notMonths) { r.add('months', 'Die Überschrift nennt eine andere Einheit als Monate. Diese Zelle wird nicht übernommen.'); months = null; }
    const day = r.day('doneOn', today);
    const ahead = r.day('nextOn', today, { ahead: true });
    let next = ahead && (ahead.precision === 'month' ? periodEnd(ahead.on, 1) : ahead.on);
    if (next && day && next <= day.on) { r.add('nextOn', 'Die nächste Prüfung liegt nicht nach der letzten. Diese Zelle wird nicht übernommen.'); next = null; }
    const inspector = r.text('inspector');
    const said = r.text('result', 1000);
    // Only what the list says counts: an empty cell or a missing column is not "no defect".
    const result = said === null ? null : readResult(said, defects);
    if (said !== null && result === null) r.add('result', 'Dieses Ergebnis verstehen wir nicht. Schreib „i. O.“ oder „Mangel: …“. Die Prüfung dieser Zeile wird nicht übernommen.');
    else if (said !== null && !day) r.add('result', 'Ohne lesbaren Tag der letzten Prüfung wird das Ergebnis nicht übernommen.');
    else if (said === null && day && !r.problems.some((x) => x.column === resultAt)) r.add(resultAt < 0 ? 'doneOn' : 'result', 'Zu dieser Prüfung steht kein Ergebnis da. Sie wird nicht übernommen, nur der nächste Termin.', resultAt < 0);

    const p = e && plans.get(e.id);
    if (p?.ended_on && (months || day || next)) { r.add(null, 'Die Prüfung dieses Geräts ist beendet. Diese Zeile wird nicht übernommen.'); continue; }
    if (p?.ruled) months = null;
    const known = !!(p && day && done.has(`${p.id} ${day.on} ${day.precision}`));
    const inspection = day && result !== null && !known ? { ...day, defect: result || null, inspector, nextDueOn: next } : null;
    // Without a result the inspection stays out, but not the day on which the next one is due.
    const due = day && months ? addMonthsKeepDay(day.on, months) : null;
    const first = next ?? (due && (day!.precision === 'month' ? periodEnd(due, 1) : due));
    if (p && next && !inspection && !known) r.add('nextOn', 'Für dieses Gerät ist schon eine Prüfung eingetragen. Der nächste Termin aus der Liste wird nicht übernommen.', true);
    plan.equipment.push({ rowNo: row.rowNo, equipmentId: e?.id ?? null, number, name, location, planId: p?.id ?? null, plan: !p && !!(months || inspection || first), months, firstDueOn: p || inspection ? null : first, inspection });
  }
  const count = (is: (e: PlannedEquipment) => unknown) => plan.equipment.filter(is).length;
  plan.creates = { equipment: count((e) => !e.equipmentId), plans: count((e) => e.plan), intervals: count((e) => e.months), inspections: count((e) => e.inspection), defects: count((e) => e.inspection?.defect) };
}
