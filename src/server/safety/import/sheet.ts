import { crc32, inflateRawSync } from 'node:zlib';
import { MAX_IMPORT_ROWS } from '../../../shared/safety/imports.ts';
import { Problem } from '../../http/problem.ts';
import { clean, decode, MAX_COLUMNS, notATable, tooLarge, type Row } from './text.ts';
import { all, readXml, textAt, type XmlNode } from './xml.ts';

/**
 * XLSX as rows of text (from openjagdgenossenschaft, without ODS). The file is hostile until read: every size is bounded, large
 * parts are read row by row, and a formula is only the value stored beside it.
 */

/** All parts that are read, unpacked. */
const MAX_BYTES = 32 * 1024 * 1024;
/** One piece of XML that becomes a tree: a row, or one of the small parts beside the sheets. */
const MAX_TREE = 4 * 1024 * 1024;
const MAX_ENTRIES = 1000;
const MAX_CELLS = 200_000;
/** As many as Excel has; empty formatted rows cost little. */
const MAX_LINES = 1_048_576;

const locked = () => new Problem(422, 'locked-sheet', 'Diese Tabelle lässt sich nicht öffnen.', 'Sie hat ein Passwort oder das alte Format XLS. Speichere sie in Excel oder LibreOffice ohne Passwort als XLSX. Es wurde nichts übernommen.');
const damaged = () => new Problem(422, 'damaged-sheet', 'Die Tabelle ist beschädigt.', 'Speichere sie in Excel oder LibreOffice noch einmal neu. Es wurde nichts übernommen.');

/** The rows of the first sheet that has any; undefined when the bytes are no workbook. */
export function sheetRows(bytes: Buffer): Row[] | undefined {
  // The old Office container: .xls, and every XLSX with a password.
  if (bytes.toString('hex', 0, 8) === 'd0cf11e0a1b11ae1') throw locked();
  if (bytes.toString('latin1', 0, 4) !== 'PK\u0003\u0004') return undefined;
  return guarded(() => {
    for (const rows of xlsxSheets(unzip(bytes))) if (rows.length) return rows;
    return [];
  });
}

/** Whatever goes wrong inside the file tells the person nothing but this: it is damaged. */
function guarded<T>(work: () => T): T {
  try {
    return work();
  } catch (e) {
    throw e instanceof Problem ? e : damaged();
  }
}

/** Reads entries of a ZIP archive by name; together they may not unpack to more than the bound. */
function unzip(b: Buffer) {
  const end = b.lastIndexOf('PK\u0005\u0006');
  if (end < 0) throw damaged();
  const count = b.readUInt16LE(end + 10);
  if (count > MAX_ENTRIES) throw tooLarge();
  const entries = new Map<string, number>();
  for (let i = 0, p = b.readUInt32LE(end + 16); i < count; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw damaged();
    const name = p + 46;
    entries.set(b.toString('utf8', name, name + b.readUInt16LE(p + 28)), p);
    p = name + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  let left = MAX_BYTES;
  return (name: string): string | undefined => {
    const p = entries.get(name);
    if (p === undefined) return undefined;
    if (b.readUInt16LE(p + 8) & 1) throw locked();
    const local = b.readUInt32LE(p + 42);
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const packed = b.subarray(start, start + b.readUInt32LE(p + 20));
    let data = packed;
    if (b.readUInt16LE(p + 10) !== 0) {
      try {
        data = inflateRawSync(packed, { maxOutputLength: Math.max(left, 1) });
      } catch (e) {
        throw (e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : damaged();
      }
    }
    left -= data.length;
    if (left < 0) throw tooLarge();
    if (crc32(data) !== b.readUInt32LE(p + 16)) throw damaged();
    const text = decode(data);
    if (/<!DOCTYPE/i.test(text)) throw damaged();
    return text;
  };
}

const tree = (xml: string) => {
  if (xml.length > MAX_TREE) throw tooLarge();
  return readXml(xml);
};

/** The elements of one name, one after another as text, so that a large part never becomes one tree. */
function* elements(xml: string, name: string): Generator<string> {
  const open = new RegExp(`<((?:[\\w.-]+:)?${name})(?=[\\s/>])[^<>]*>`, 'g');
  let n = 0;
  for (let m = open.exec(xml); m; m = open.exec(xml)) {
    if (++n > MAX_LINES) throw tooLarge();
    if (m[0].endsWith('/>')) { yield m[0]; continue; }
    const close = `</${m[1]}>`;
    const end = xml.indexOf(close, open.lastIndex);
    if (end < 0) throw damaged();
    open.lastIndex = end + close.length;
    yield xml.slice(m.index, open.lastIndex);
  }
}

/** Collects cells at their place; `line` stays the number of the row in the sheet, so a message names the right one. */
class Sheet {
  readonly rows: Row[] = [];
  private cells = 0;
  add(line: number, cells: Map<number, string>) {
    const out: string[] = [];
    for (const [column, value] of cells) {
      const text = clean(value);
      if (!text) continue;
      if (column >= MAX_COLUMNS) throw tooLarge();
      while (out.length < column) out.push('');
      out[column] = text;
    }
    if (!out.length) return;
    this.cells += out.length;
    // Some room for titles above the header; read.ts counts the rows of data.
    if (this.rows.length > MAX_IMPORT_ROWS + 100 || this.cells > MAX_CELLS) throw tooLarge();
    this.rows.push({ line, cells: out });
  }
}

/** A stored number with a decimal comma. Spreadsheets keep 12.3 as 12.300000000000001: twelve digits are more than any area has. */
function numberText(raw: string) {
  const n = Number(raw);
  return /^-?\d+$/.test(raw) || raw === '' || !Number.isFinite(n) ? raw : String(Number(n.toPrecision(12))).replace('.', ',');
}
/** Days since 1970 as a German day, without the time; as "03/2026" where the cell shows only month and year. */
function dayText(days: number, month = false) {
  const [y, m, d] = new Date(Math.floor(days) * 86_400_000).toISOString().slice(0, 10).split('-');
  return month ? `${m}/${y}` : `${d}.${m}.${y}`;
}
const columnOf = (ref: string) => {
  const letters = /^[A-Z]{1,3}/.exec(ref)?.[0];
  return letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : undefined;
};
/** Excel turns a typed "03/2026" into the first of the month and shows "Mrz 26": the day was never said (format 17, or m and y without d). */
function dateFormat(id: number, code = ''): 'day' | 'month' | null {
  const plain = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  if (id === 17 || (/m/i.test(plain) && /y/i.test(plain) && !/d/i.test(plain))) return 'month';
  return (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dmy]/i.test(plain) ? 'day' : null;
}
/** Text of a shared or inline string; formatted text comes in several runs. */
const runs = (n: XmlNode) => n.children.flatMap((c) => (c.name === 't' ? [c] : c.name === 'r' ? all(c, 't') : [])).map((t) => t.text).join('');

function* xlsxSheets(read: (name: string) => string | undefined): Generator<Row[]> {
  const book = read('xl/workbook.xml');
  if (book === undefined) throw notATable();
  const workbook = tree(book);
  const parts = all(tree(read('xl/_rels/workbook.xml.rels') ?? ''), 'Relationship').map((r) => r.attrs);
  const part = (is: (r: Record<string, string>) => boolean | undefined) => {
    const target = parts.find(is)?.Target;
    return target && read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  };
  const strings = [...elements(part((r) => r.Type?.endsWith('/sharedStrings')) || '', 'si')].map((si) => runs(tree(si)));
  const styles = tree(part((r) => r.Type?.endsWith('/styles')) || '<styleSheet/>');
  const formats = new Map(all(styles, 'numFmts/numFmt').map((f) => [f.attrs.numFmtId, f.attrs.formatCode]));
  const dates = all(styles, 'cellXfs/xf').map(({ attrs: { numFmtId } }) => dateFormat(Number(numFmtId), formats.get(numFmtId)));
  // Day 0 of Excel is 1899-12-30, on old Macs 1904-01-01.
  const epoch = /^(1|true)$/.test(all(workbook, 'workbookPr')[0]?.attrs.date1904 ?? '') ? 24_107 : 25_569;
  const value = (c: XmlNode) => {
    const v = textAt(c, 'v');
    // A formula nobody has calculated, and one that failed: they keep an equals sign, which plan.ts reports as an error of the cell.
    if (!all(c, 'v').length && textAt(c, 'f')) return `=${textAt(c, 'f')}`;
    if (c.attrs.t === 'e') return `=${v}`;
    switch (c.attrs.t ?? 'n') {
      case 's': {
        const text = strings[Number(v)];
        if (text === undefined) throw damaged();
        return text;
      }
      case 'inlineStr': return all(c, 'is').map(runs).join('');
      case 'd': return dayText(Date.parse(`${v.slice(0, 10)}T00:00:00Z`) / 86_400_000);
      // Excel knows days up to the year 9999.
      case 'n': {
        const date = dates[Number(c.attrs.s ?? 0)];
        return date && Number(v) >= 1 && Number(v) < 2_958_466 ? dayText(Number(v) - epoch, date === 'month') : numberText(v);
      }
      default: return v;
    }
  };
  for (const s of all(workbook, 'sheets/sheet')) {
    // A hidden sheet is not what the person sees and means.
    if (s.attrs.state && s.attrs.state !== 'visible') continue;
    const xml = part((r) => r.Id === s.attrs['r:id']);
    if (!xml) throw damaged();
    const sheet = new Sheet();
    let line = 0;
    for (const piece of elements(xml, 'row')) {
      const r = tree(piece);
      line = r.attrs.r ? Number(r.attrs.r) : line + 1;
      if (!Number.isInteger(line) || line < 1 || line > MAX_LINES) throw damaged();
      const cells = new Map<number, string>();
      let column = -1;
      for (const c of all(r, 'c')) {
        column = columnOf(c.attrs.r ?? '') ?? column + 1;
        cells.set(column, value(c));
      }
      sheet.add(line, cells);
    }
    yield sheet.rows;
  }
}
