import { Problem } from '../../http/problem.ts';

/** Bytes to rows of text (from openjagdgenossenschaft). `line` is the number a text editor or the spreadsheet shows. */
export interface Row { line: number; cells: string[] }

/** More columns than any list of people or machines has. */
export const MAX_COLUMNS = 100;

export const notATable = () => new Problem(422, 'not-a-table', 'Diese Datei ist keine Tabelle.', 'Nimm eine Datei im Format CSV oder XLSX. Es wurde nichts übernommen.');
export const tooLarge = () => new Problem(413, 'list-too-large', 'Die Liste ist zu groß.', 'Erlaubt sind höchstens 5 MB, 2.000 Zeilen und 100 Spalten. Teile sie auf mehrere Dateien auf.');

/** UTF-8 with or without BOM; bytes that are no valid UTF-8 are Windows-1252, as a German Excel saves CSV. */
export function decode(bytes: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  if (text.includes('\0')) throw notATable();
  return text;
}

/** One line per cell. A line break between two names stays a separator. */
export const clean = (s: string) => s.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean).join('; ').replace(/\s+/g, ' ');

/** RFC 4180 with any separator. Quotes count only at the start of a cell. Empty lines are left out. */
export function readCsv(text: string, separator: string, maxRows = Infinity): Row[] {
  const out: Row[] = [];
  let [line, start, cell, quoted] = [1, 1, '', false];
  let cells: string[] = [];
  const endCell = () => {
    if (cells.length === MAX_COLUMNS) throw tooLarge();
    cells.push(clean(cell));
    cell = '';
  };
  const endRecord = () => {
    endCell();
    if (cells.some(Boolean)) out.push({ line: start, cells });
    cells = [];
  };
  for (let i = 0; i < text.length && out.length < maxRows; i++) {
    const c = text[i]!;
    const newline = c === '\n' || (c === '\r' && text[i + 1] !== '\n');
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === separator) endCell();
    else if (newline) endRecord();
    else if (c !== '\r') cell += c;
    if (newline) {
      line++;
      if (!quoted) start = line;
    }
  }
  if (out.length >= maxRows) return out;
  if (quoted) throw new Problem(422, 'unreadable-line', `Zeile ${start} der Datei lässt sich nicht lesen.`, 'Ein Anführungszeichen ist nicht geschlossen. Es wurde nichts übernommen.', { line: start });
  if (cell !== '' || cells.length) endRecord();
  return out;
}
