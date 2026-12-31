import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { guess, readDay, readResult, readTable, storable } from '../../../src/server/safety/import/read.ts';
import { sampleList, SAMPLES } from '../../../src/server/safety/import/sample.ts';
import { sample, xlsx, zip } from './files.ts';

const TODAY = '2027-03-15';
const refused = (work: () => unknown) => { try { work(); } catch (e) { return (e as { type?: string }).type ?? String(e); } return 'nothing'; };
const latin = (s: string) => Buffer.from(s, 'latin1');

it('ships the samples of docs/ and moves their days with today', () => {
  for (const [kind, name] of [['people', 'excel-beschaeftigte.csv'], ['equipment', 'excel-pruefliste.csv']] as const) {
    expect(readFileSync(join(import.meta.dirname, '../../../src/server/safety/import', SAMPLES[kind]))).toEqual(sample(name));
    const [moved, asWritten] = [readTable(sampleList(kind, TODAY), kind), readTable(sample(name), kind)];
    expect(moved.rows.map((r) => r.cells[0])).toEqual(asWritten.rows.map((r) => r.cells[0]));
  }
  expect(readTable(sampleList('people', '2026-12-29'), 'people').rows[0]!.cells[4]).toBe('24.12.2025');
  expect(readTable(sampleList('equipment', '2026-12-29'), 'equipment').rows[0]!.cells[3]).toBe('12/2025');
});

it('reads Windows-1252 and UTF-8, and every separator', () => {
  const people = readTable(sample('excel-beschaeftigte.csv'), 'people');
  expect(people.header).toEqual(['Name', 'Tätigkeit', 'geb. (nur unter 18)', 'Eintritt', 'Allgemein', 'Gefahrstoffe', 'Liste unterschrieben', 'Erste Hilfe']);
  expect(people.rows[0]!.cells[0]).toBe('Weiß, Jörg');
  expect(readTable(sample('excel-pruefliste.csv'), 'equipment').rows.map((r) => r.cells[0])).toEqual(['P1', 'P2', 'P3', 'P4', 'P5']);
  for (const s of [';', ',', '\t']) expect(readTable(latin(`Vorname${s}Nachname\r\nJörg${s}Weiß\r\n`), 'people').rows).toEqual([{ line: 2, cells: ['Jörg', 'Weiß'] }]);
  expect(readTable(latin('Liste 2027\n\nNr;Gerät\nP1;"Leiter; lang"\n'), 'equipment')).toEqual({ header: ['Nr', 'Gerät'], rows: [{ line: 4, cells: ['P1', 'Leiter; lang'] }] });
});

it('reads days and months of a workbook, and only the stored value of a formula', () => {
  const t = readTable(xlsx({ Leer: [], Geräte: [['Nr', 'Gerät', 'geprüft', 'Frist'], ['P1', 'Leiter', { day: 46082, month: true }, { formula: '6*2', value: '12' }], ['P2', 'Säge', { day: 45914 }, { formula: 'WEBSERVICE("https://x")' }]] }), 'equipment');
  expect(t.rows.map((r) => r.cells)).toEqual([['P1', 'Leiter', '03/2026', '12'], ['P2', 'Säge', '14.09.2025', '=WEBSERVICE("https://x")']]);
});

it('refuses what is too large, packed to burst, protected, damaged or no table', () => {
  const book = (sheet: string | Buffer) => ({ 'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="a" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': sheet });
  const bomb = zip(book(Buffer.alloc(200 * 1024 * 1024, 32)));
  expect(bomb.length).toBeLessThan(1024 * 1024);
  expect(refused(() => readTable(bomb, 'people'))).toBe('list-too-large');
  // The same file, saying it is small.
  const size = Buffer.alloc(4); size.writeUInt32LE(200 * 1024 * 1024);
  const lying = Buffer.from(bomb);
  for (let i = lying.indexOf(size); i >= 0; i = lying.indexOf(size, i + 1)) lying.writeUInt32LE(100, i);
  expect(['list-too-large', 'damaged-sheet']).toContain(refused(() => readTable(lying, 'people')));
  expect(refused(() => readTable(Buffer.alloc(5 * 1024 * 1024 + 1, 65), 'people'))).toBe('list-too-large');
  expect(refused(() => readTable(latin(`Name\n${'A\n'.repeat(2001)}`), 'people'))).toBe('list-too-large');
  expect(readTable(latin(`Name\n${'A\n'.repeat(2000)}`), 'people').rows).toHaveLength(2000);
  expect(refused(() => readTable(Buffer.from('d0cf11e0a1b11ae1', 'hex'), 'people'))).toBe('locked-sheet');
  expect(refused(() => readTable(zip(book('<!DOCTYPE x [<!ENTITY a "aaaa">]><worksheet/>')), 'people'))).toBe('damaged-sheet');
  expect(refused(() => readTable(zip({ 'word/document.xml': '<x/>' }), 'people'))).toBe('not-a-table');
  expect(refused(() => readTable(Buffer.concat([Buffer.from('%PDF-1.7\n'), deflateRawSync(Buffer.alloc(9999, 'x'))]), 'people'))).not.toBe('nothing');
  // Without a heading the first person would be kept as one.
  expect(refused(() => readTable(latin('Weiß, Jörg;Geselle\nDemir, Ayla;Gesellin\n'), 'people'))).toBe('no-heading');
});

it('reads a day the way people write it and never guesses one', () => {
  const on = (s: string) => readDay(s, TODAY);
  for (const s of ['15.3.26', '15.03.2026', '2026-03-15', '46096']) expect(on(s), s).toEqual({ on: '2026-03-15', precision: 'day' });
  for (const s of ['03/2026', '3.2026']) expect(on(s), s).toEqual({ on: '2026-03-01', precision: 'month' });
  expect(on('12.06.84')!.on).toBe('1984-06-12');
  for (const s of ['31.02.2026', '15.13.2026', '3/15/2026', 'März', '2026', '1', '15.03.', '=HEUTE()', '15.03.0026']) expect(on(s), s).toBeNull();
});

it('guesses columns and never proposes one about health, sex or origin', () => {
  const topics = [{ id: 'g', name: 'Allgemeine Unterweisung' }, { id: 's', name: 'Unterweisung Gefahrstoffe' }, { id: 'f', name: 'Erste-Hilfe-Kurs' }];
  expect(guess('people', readTable(sample('excel-beschaeftigte.csv'), 'people').header, topics)).toEqual({ 0: 'name', 1: 'activity', 2: 'birthDate', 3: 'startsOn', 4: 'topic:g', 5: 'topic:s', 7: 'topic:f' });
  expect(guess('equipment', readTable(sample('excel-pruefliste.csv'), 'equipment').header)).toEqual({ 0: 'number', 1: 'name', 2: 'location', 3: 'doneOn', 4: 'months', 5: 'result', 6: 'inspector' });
  expect(guess('people', ['Nachname', 'Vorname', 'Krankentage', 'Geschlecht', 'Nationalität', 'Schwanger', 'Eignung', 'Telefon'], [...topics, { id: 'e', name: 'Eignung' }])).toEqual({ 0: 'lastName', 1: 'firstName' });
  expect(guess('equipment', ['Gerät', 'Frist (Jahre)'])).toEqual({ 0: 'name' });
});

it('takes the best column for the result, and no period in another unit', () => {
  for (const h of ['Prüfergebnis', 'Befund', 'Mängel', 'Mangel', 'Beanstandungen', 'Bemerkung', 'Result', 'Findings', 'Defects', 'Remarks']) expect(guess('equipment', ['Gerät', h]), h).toEqual({ 0: 'name', 1: 'result' });
  expect(guess('equipment', ['Gerät', 'Bemerkung', 'Mängel', 'Ergebnis', 'Befund'])).toEqual({ 0: 'name', 3: 'result' });
  expect(guess('equipment', ['Gerät', 'Bemerkung', 'Mängel'])).toEqual({ 0: 'name', 2: 'result' });
  expect(guess('people', ['Name', 'Befund'])).toEqual({ 0: 'name' });
  for (const h of ['Frist', 'Frist (Monate)', 'Frist (in Monaten)', 'Prüfintervall (Mon.)', 'Turnus Monate', 'Interval (months)']) expect(guess('equipment', ['Gerät', h]), h).toEqual({ 0: 'name', 1: 'months' });
  for (const h of ['Frist (Wochen)', 'Frist (Tage)', 'Turnus (Jahre)', 'Frist (Quartale)', 'Interval (weeks)', 'Interval (days)', 'Frist [Wochen]', 'Frist in Jahren', 'Frist (gesetzlich)']) expect(guess('equipment', ['Gerät', h]), h).toEqual({ 0: 'name' });
  for (const h of ['Nächste Prüfung', 'nächster Termin', 'fällig am', 'Prüfung fällig', 'Next inspection', 'due']) expect(guess('equipment', ['Gerät', h]), h).toEqual({ 0: 'name', 1: 'nextOn' });
});

it('never reads an unknown word as "no defect"', () => {
  for (const s of ['i. O.', 'ohne Mangel', 'Mängel: keine', 'Mangel: nein', 'keine Beanstandung', 'passed']) expect(readResult(s, false), s).toBe('');
  for (const [s, defect] of [['Mangel: Hupe defekt', 'Hupe defekt'], ['Mängel - Schutz fehlt', 'Schutz fehlt'], ['Mangel', 'Mangel ohne nähere Angabe']] as const) expect(readResult(s, false), s).toBe(defect);
  for (const s of ['geht so', 'Hupe defekt', 'mangelhaft', '-', 'Mängel: -', 'Mangel behoben', 'n. i. O.']) expect(readResult(s, false), s).toBeNull();
  // Below "Mängel" the text is the defect.
  for (const [s, defect] of [['Hupe defekt', 'Hupe defekt'], ['ja', 'Mangel ohne nähere Angabe'], ['keine', ''], ['i. O.', '']] as const) expect(readResult(s, true), s).toBe(defect);
  for (const s of ['-', '0', 'Hupe, behoben']) expect(readResult(s, true), s).toBeNull();
});

it('keeps only mapped cells, and no birth date of an adult', () => {
  const columns = { 0: 'name', 1: 'birthDate' } as const;
  expect(storable(['Weiß, Jörg', '01.02.1990', 'krank'], columns, 3, TODAY)).toEqual(['Weiß, Jörg', '18+', null]);
  expect(storable(['Kröger, Ben', '12.06.2010', ''], columns, 3, TODAY)).toEqual(['Kröger, Ben', '12.06.2010', null]);
  // Known as a month, the last day counts: 18 on 31.03.2027 is not yet 18 on the 15th.
  expect(storable(['Kröger, Ben', '03/2009', ''], columns, 3, TODAY)![1]).toBe('03/2009');
  expect(storable(['Kröger, Ben', '02/2009', ''], columns, 3, TODAY)![1]).toBe('18+');
  expect(storable(['', '', 'krank'], columns, 3, TODAY)).toBeNull();
});

it('has an English text for everything the preview and the undo can say', async () => {
  const { problemText } = await import('../../../src/server/http/problem.ts');
  for (const file of ['plan.ts', 'commit.ts']) {
    const source = readFileSync(join(import.meta.dirname, '../../../src/server/safety/import', file), 'utf8');
    const said = [...source.matchAll(/(?:\badd\([^,\n]+, |\bused\((?:name \? )?| : )(['`])([A-ZÄÖÜ].+?)\1/g)].map((m) => m[2]!.replace(/\$\{[^}]+\}/g, 'X'));
    expect(said.length).toBeGreaterThan(3);
    expect(said.filter((s) => / /.test(s) && problemText('en', s) === s)).toEqual([]);
  }
});
