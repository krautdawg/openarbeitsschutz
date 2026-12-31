import { addMonthsKeepDay, periodEnd } from '../../../shared/dates.ts';
import type { ImportKind, Precision } from '../../../shared/safety/common.ts';
import { IMPORT_FIELDS, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, type ImportField, type ImportMapping } from '../../../shared/safety/imports.ts';
import { Problem } from '../../http/problem.ts';
import { sheetRows } from './sheet.ts';
import { decode, notATable, readCsv, tooLarge, type Row } from './text.ts';

/** The file as a table, a guess what its columns are, and the reading of single cells (design.md §3.8, steps 1 to 3). */
export type Columns = ImportMapping['columns'];
export interface TopicName { id: string; name: string }

/** "Prüf-Nr.", "Frist (Monate)" → "pruefnr", "frist". */
const plain = (s: string) => s.replace(/\(.*?\)/g, '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFKC').replace(/[^a-z0-9]/g, '');

const HEADINGS: Record<ImportKind, Partial<Record<ImportField, RegExp>>> = {
  people: {
    name: /^(name|mitarbeiter(in|innen)?(name)?|beschaeftigte[rn]?|person|(nach)?namevorname|vornamename|employee)$/,
    lastName: /^(nachname|familienname|zuname|lastname|surname)$/,
    firstName: /^(vorname|firstname)$/,
    activity: /^(taetigkeit|beruf|funktion|position|stelle|activity|job|role)$/,
    birthDate: /^(geb|geboren(am)?|geburts(datum|tag)|gebdatum|dateofbirth|birthdate)$/,
    startsOn: /^(eintritt(sdatum)?|eingestelltam|beschaeftigtseit|arbeitsbeginn|beginn|start(date|datum)?)$/,
  },
  equipment: {
    number: /^(nr|nummer|(inventar|geraete)(nr|nummer)|no|number|id)$/,
    name: /^(geraet(ebezeichnung)?|bezeichnung|name|arbeitsmittel|maschine|anlage|equipment|machine)$/,
    location: /^((stand)?ort|raum|bereich|abteilung|location|place)$/,
    doneOn: /^(letztepruefung|(zuletzt)?geprueft(am)?|pruef(datum|ungam)|lastinspection|inspectedon)$/,
    months: /^((pruef)?(frist|intervall)|turnus|interval)(inmonaten|monate|months)?$/,
    nextOn: /^(naechste[rs]?(pruefung|pruefdatum|prueftermin|termin|faelligkeit)?(am)?|(pruefung)?faellig(am|bis|keit)?|next(inspection|due)(on)?|due(on|date)?)$/,
    result: /^((pruef)?ergebnis|befund|mangel|maengel|beanstandung(en)?|bemerkung(en)?|result|findings?|defects?|remarks?|comments?)$/,
    inspector: /^(pruefer(in)?|geprueftvon|pruefendeperson|befaehigteperson|inspector|inspectedby)$/,
  },
};
/** Which column holds the result when a list has several that could: the first kind here wins, the others are named as left out. */
const RESULTS = [/ergebnis|result/, /befund|finding/, /mangel|maengel|defect/, /beanstandung/, /./];
const resultRank = (title: string) => RESULTS.findIndex((is) => is.test(plain(title)));
/** The heading asks for defects, so what stands below is one. Not under "mängelfrei", where a yes means the opposite. */
export const asksDefects = (title: string) => /mangel|maengel|beanstandung|defect/.test(plain(title)) && !/frei|ohne|ergebnis|result/.test(plain(title));
/** A period in weeks, days, quarters or years: read as months it would be wrong by years. */
export const otherUnit = (title: string) => /jahr|year|woche|week|tag|day|quart|stunde|hour/i.test(title);
const monthsUnit = (title: string) => /^((in )?(mon(at(en?)?)?\.?|months?))?$/i.test((/[([{](.*?)[)\]}]/.exec(title)?.[1] ?? '').trim());

/** Health, sex, origin: such a column is never proposed. */
const PRIVATE = /krank|gesund|fehltag|arbeitsunf|schwanger|mutterschutz|behinder|\bgdb\b|diagnos|attest|befund|impf|allerg|medika|vorsorge|eignung|geschlecht|anrede|nationalit|staatsang|herkunft|religion|konfession|gender|\bsex\b|\bsick|health|pregnan|disab|vaccin/i;
const topicWord = (s: string) => plain(s).replace(/unterweisung|schulung|lehrgang|kurs|instruction|training/g, '');

export function guess(kind: ImportKind, header: readonly string[], topics: readonly TopicName[] = []): Columns {
  const out: Columns = {};
  const taken = new Set<string>();
  header.forEach((title, i) => {
    // In a list of machines "Befund" is the result of the inspection.
    if (kind === 'people' && PRIVATE.test(title)) return;
    const name = plain(title);
    // "Frist (Jahre)" and "Frist (Wochen)" are no number of months.
    const field = (Object.entries(HEADINGS[kind]) as [ImportField, RegExp][]).find(([f, is]) => is.test(name) && (f !== 'months' || (monthsUnit(title) && !otherUnit(title))))?.[0];
    const word = topicWord(title).replace(/(am|datum|zuletzt)$/, '');
    const fits = kind === 'people' && !field && word.length >= 4 ? topics.filter((t) => topicWord(t.name).startsWith(word)) : [];
    const found = field ?? (fits.length === 1 ? `topic:${fits[0]!.id}` as const : undefined);
    const before = found === 'result' ? Object.keys(out).find((k) => out[k] === 'result') : undefined;
    if (before && resultRank(title) < resultRank(header[Number(before)]!)) delete out[before];
    else if (!found || taken.has(found)) return;
    taken.add(found!);
    out[i] = found!;
  });
  // "Name" beside "Vorname" is the last name.
  if (taken.has('firstName') && !taken.has('lastName')) for (const [i, f] of Object.entries(out)) if (f === 'name') out[i] = 'lastName';
  return out;
}

const hits = (kind: ImportKind, cells: readonly string[]) => Object.keys(guess(kind, cells)).length;

/** The first sheet of a CSV or XLSX as text cells: 5 MB, 2,000 rows, guard against zip bombs. */
export function readTable(bytes: Buffer, kind: ImportKind): { header: string[]; rows: Row[] } {
  if (bytes.length > MAX_IMPORT_BYTES) throw tooLarge();
  let all = sheetRows(bytes);
  if (!all) {
    const text = decode(bytes);
    const score = (s: string) => Math.max(0, ...readCsv(text, s, 20).map((r) => hits(kind, r.cells) * 1000 + r.cells.length));
    const separator = [';', '\t', ','].reduce((a, b) => (score(b) > score(a) ? b : a));
    all = readCsv(text, separator, MAX_IMPORT_ROWS + 100);
  }
  if (!all.length) throw notATable();
  // The heading is the line with the most known words among the first twenty; titles above it go.
  const scores = all.slice(0, 20).map((r) => hits(kind, r.cells));
  const best = Math.max(...scores);
  // Without a heading the first person would become one, and be kept with the run.
  if (!best) throw new Problem(422, 'no-heading', 'In der Liste fehlt eine Zeile mit Überschriften, die wir kennen.', kind === 'people' ? 'Schreib über die Spalte mit den Namen „Name“, und lies die Liste noch einmal ein.' : 'Schreib über die Spalte mit den Geräten „Gerät“, und lies die Liste noch einmal ein.');
  const at = scores.indexOf(best);
  const rows = all.slice(at + 1);
  if (rows.length > MAX_IMPORT_ROWS) throw tooLarge();
  const width = Math.max(all[at]!.cells.length, ...rows.map((r) => r.cells.length));
  return { header: Array.from({ length: width }, (_, i) => (all[at]!.cells[i] ?? '').slice(0, 200)), rows };
}

/** Refuses fields of the other kind of list, columns that are not there, and one field twice. */
export function assertColumns(kind: ImportKind, columns: Columns, width: number, topics: readonly TopicName[]) {
  const used = Object.values(columns);
  const known = new Set<string>([...IMPORT_FIELDS[kind], ...(kind === 'people' ? topics.map((t) => `topic:${t.id}`) : [])]);
  if (Object.keys(columns).some((i) => Number(i) >= width) || used.some((f) => !known.has(f))) throw new Problem(422, 'column-unknown', 'Diese Zuordnung passt nicht zur Liste.', 'Lade die Seite neu, und ordne die Spalten noch einmal zu.');
  if (new Set(used).size !== used.length) throw new Problem(422, 'column-twice', 'Zwei Spalten sind demselben Feld zugeordnet.', 'Wähle jedes Feld und jedes Thema höchstens einmal.');
}

export interface Day { on: string; precision: Precision }
/** A day as people and Excel write it, or null: never a guess. `03/2026` stays a month. Two digits of a year are this century up to ten years ahead. */
export function readDay(text: string, today: string): Day | null {
  let on: string;
  let precision: Precision = 'day';
  const year = (y: string) => (y.length === 4 ? y : String(Number(y) + (2000 + Number(y) > Number(today.slice(0, 4)) + 10 ? 1900 : 2000)));
  const d = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})$/.exec(text);
  const m = /^(\d{1,2})[/.](\d{4})$/.exec(text);
  if (d) on = `${year(d[3]!)}-${d[2]!.padStart(2, '0')}-${d[1]!.padStart(2, '0')}`;
  else if (m) { on = `${m[2]}-${m[1]!.padStart(2, '0')}-01`; precision = 'month'; }
  else if (/^\d{4}-\d\d-\d\d( 00:00(:00)?)?$/.test(text)) on = text.slice(0, 10);
  // A day as Excel counts it, when the cell lost its format.
  else if (/^[2-6]\d{4}$/.test(text)) on = new Date((Number(text) - 25_569) * 86_400_000).toISOString().slice(0, 10);
  else return null;
  const real = new Date(`${on}T00:00:00Z`);
  return /^(19|20)/.test(on) && !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === on ? { on, precision } : null;
}

const GOOD = /^(i\.? ?o\.?|ok|in ordnung|(ohne|keine?) (mangel|mängel|beanstandung(en)?)|mangelfrei|mängelfrei|no defects?|passed|bestanden)\.?$/i;
/**
 * What a cell says about the inspection: the defect in words, '' for none, null when nobody can tell. An unknown word is
 * never "no defect". `defects`: the heading asks for them (asksDefects), so any text is one.
 */
export function readResult(said: string, defects: boolean): string | null {
  if (GOOD.test(said)) return '';
  const word = /^(mangel|mängel|defects?)(?![\p{L}])\s*[:,;]?\s*([-–]\s+(?=\S))?/iu;
  if (!defects && !word.test(said)) return null;
  const rest = said.replace(word, '').trim();
  if (/^(keine?|ohne|nein|none|no)\.?$/i.test(rest)) return '';
  // Repaired since? The day and by whom are not in the list, so nobody can tell from it.
  if (/behoben|beseitigt|erledigt|repariert|repaired|fixed/i.test(rest)) return null;
  if (!rest || /^(ja|yes|x)$/i.test(rest)) return 'Mangel ohne nähere Angabe';
  return /\p{L}/u.test(rest) ? rest : null;
}

/** What is stored instead of the birth date of an adult: the app has no use for it, so it does not even wait in the preview. */
export const ADULT = '18+';
/** `06/2010` counts as born on the last day of that month: the later day protects longer. */
export const readBirthDate = (text: string, today: string) => { const d = readDay(text, today); return d && (d.precision === 'month' ? periodEnd(d.on, 1) : d.on); };
const isAdult = (birthDate: string, today: string) => addMonthsKeepDay(birthDate, 18 * 12) <= today;

/** The cells that may be stored: only mapped columns, and no birth date of an adult. null when nothing is left. */
export function storable(cells: readonly (string | null)[], columns: Columns, width: number, today: string): (string | null)[] | null {
  const out = Array.from({ length: width }, (_, i) => {
    if (!columns[i]) return null;
    const text = cells[i] ?? '';
    if (columns[i] !== 'birthDate') return text;
    const born = readBirthDate(text, today);
    return born && isAdult(born, today) ? ADULT : text;
  });
  return out.some(Boolean) ? out : null;
}
