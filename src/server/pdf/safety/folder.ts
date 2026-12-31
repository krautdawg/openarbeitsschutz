import PDFDocument from 'pdfkit';
import { degrees, PDFDocument as PdfLib, PDFDict, PDFName, type PDFPage } from 'pdf-lib';
import { formatDate } from '../../../shared/dates.ts';
import type { FolderSection } from '../../../shared/safety/folder.ts';
import { DRAWING, type State } from '../../../shared/safety/status.ts';
import { FONT, FONT_BOLD } from '../letter.ts';

/** `state` draws the small place in front of the last cell; the word stands in the cell. */
export interface FolderRow { cells: string[]; state?: State }
/** Without a title when it is all its section holds. */
export interface FolderTable { title?: string; columns: { title: string; share: number }[]; rows: FolderRow[]; empty: string }
export interface FolderPaperFile { no: number; name: string; mimeType: string; load: () => Promise<Buffer>; proves: string[] }
export interface FolderPlace { topic: string; word: string; detail: string; state: State }
export interface FolderData { business: string; day: string; places: FolderPlace[]; sections: { key: FolderSection; title: string; note?: string; tables: FolderTable[]; files: FolderPaperFile[] }[]; demo: boolean }

type Doc = PDFKit.PDFDocument;
/** Light values of src/web/styles/tokens.css: paper is always light. */
const C = { ink: '#18211f', ink2: '#3c4844', line: '#bac4c0', strong: '#66736e', ground: '#dde3e1', sheet: '#fbfcfb', paint: '#8a2f1c', onPaint: '#fff6f2' };
const mm = (v: number) => (v * 72) / 25.4;
const A4 = { w: 595.28, h: 841.89 };
/** Wide margin on the left for punching; head and foot are written over it at the end (frame). */
const M = { left: mm(24), right: mm(18), top: mm(34), bottom: mm(24) };
const WIDTH = A4.w - M.left - M.right;
const MAX_LINES = 40;
/** Head and foot of an attached page stand outside of it, so they cover nothing. */
const STRIP = 30;

const pdfOf = (draw: (doc: Doc) => void, options: PDFKit.PDFDocumentOptions = {}) => new Promise<Buffer>((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', margins: M, ...options });
  const parts: Buffer[] = [];
  doc.on('data', (b: Buffer) => parts.push(b)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
  doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD);
  draw(doc);
  doc.end();
});

/** The place of DESIGN.md on paper: a sheet with a cut corner that lies more or less over its painted place. */
function drawPlace(doc: Doc, state: State, x: number, y: number, w: number, h: number, cut: number, slip: { due: number; late: number }) {
  const s = DRAWING[state];
  const sheet = (ww: number, hh: number) => doc.polygon([x, y], [x + ww - cut, y], [x + ww, y + cut], [x + ww, y + hh], [x, y + hh]);
  if (s === 'ok') return void sheet(w, h).lineWidth(0.7).fillAndStroke(C.sheet, C.strong);
  if (s === 'before' || s === 'unset') {
    sheet(w, h).lineWidth(1.2);
    if (s === 'unset') doc.dash(3, { space: 2 });
    return void doc.fillAndStroke(C.sheet, C.paint).undash();
  }
  sheet(w, h).fill(s === 'lock' ? C.ink : C.paint);
  if (s === 'due' || s === 'late') sheet(w - slip[s], h - slip[s]).lineWidth(0.4).fillAndStroke(C.sheet, C.strong);
}

const MINI = { w: 17, h: 12, gap: 5 };
/** Like pdf/table.ts, plus the small place in the last column. The head repeats, a row is never split; past MAX_LINES a cell ends with "…". */
function drawTable(doc: Doc, t: FolderTable) {
  const total = t.columns.reduce((n, c) => n + c.share, 0);
  const widths = t.columns.map((c) => (c.share / total) * WIDTH);
  const indent = (r: FolderRow, i: number) => (r.state && i === widths.length - 1 ? MINI.w + MINI.gap : 0);
  const height = (r: FolderRow, bold: boolean) => {
    doc.font(bold ? 'bold' : 'text').fontSize(bold ? 9 : 10);
    return Math.min(MAX_LINES * doc.currentLineHeight(true), Math.max(...widths.map((w, i) => doc.heightOfString(r.cells[i] || ' ', { width: w - 8 - indent(r, i) })))) + 9;
  };
  const line = (r: FolderRow, bold: boolean) => {
    const h = height(r, bold);
    const y = doc.y;
    let x = M.left;
    widths.forEach((w, i) => {
      const inset = indent(r, i);
      if (inset) drawPlace(doc, r.state!, x, y + 5, MINI.w, MINI.h, 4, { due: 2, late: 5 });
      doc.fillColor(C.ink).text(r.cells[i] ?? '', x + inset, y + 4, { width: w - 8 - inset, height: h - 8, ellipsis: true });
      x += w;
    });
    doc.moveTo(M.left, y + h).lineTo(M.left + WIDTH, y + h).lineWidth(bold ? 1.2 : 0.5).strokeColor(bold ? C.ink : C.strong).stroke();
    doc.x = M.left;
    doc.y = y + h;
  };
  const head: FolderRow = { cells: t.columns.map((c) => c.title) };
  const bottom = A4.h - M.bottom;
  // Title, head and one row stay together.
  if (doc.y + (t.title ? 28 : 0) + height(head, true) + (t.rows[0] ? height(t.rows[0], false) : 14) > bottom) doc.addPage();
  if (t.title) doc.font('bold').fontSize(13).fillColor(C.ink).text(t.title, M.left, doc.y, { width: WIDTH }).moveDown(0.3);
  if (!t.rows.length) return void doc.font('text').fontSize(10.5).fillColor(C.ink2).text(t.empty, { width: WIDTH }).moveDown(1.5);
  line(head, true);
  for (const r of t.rows) {
    if (doc.y + height(r, false) > bottom) {
      doc.addPage();
      line(head, true);
    }
    line(r, false);
  }
  doc.moveDown(1.5);
}

const sectionPaper = (s: FolderData['sections'][number]) => pdfOf((doc) => {
  doc.font('bold').fontSize(24).fillColor(C.ink).text(s.title, { width: WIDTH, lineGap: -4 }).moveDown(0.4);
  if (s.note) doc.font('text').fontSize(11).fillColor(C.ink2).text(s.note, { width: mm(140) }).moveDown(0.8);
  for (const t of s.tables) drawTable(doc, t);
  if (s.files.length) drawTable(doc, { title: 'Anlagen zu diesem Abschnitt', empty: '', columns: [{ title: 'Nr.', share: 14 }, { title: 'Datei', share: 34 }, { title: 'Gehört zu', share: 52 }], rows: s.files.map((f) => ({ cells: [`Anlage ${f.no}`, f.name, f.proves.join('\n')] })) });
});

const cover = (d: FolderData, contents: { title: string; page: number }[]) => pdfOf((doc) => {
  doc.font('bold').fontSize(30).fillColor(C.ink).text('Arbeitsschutzmappe', { width: WIDTH }).moveDown(0.2);
  doc.font('text').fontSize(12).text(`Zusammenstellung aus den Einträgen des Betriebs vom ${formatDate(d.day)}.`, { width: mm(130) }).moveDown(1.6);
  if (d.places.length) {
    const pad = 8, gap = 7, h = 64;
    const w = (WIDTH - 2 * pad - 2 * gap) / 3;
    const y = doc.y;
    doc.rect(M.left, y, WIDTH, h + 2 * pad).fill(C.ground);
    d.places.slice(0, 3).forEach((p, i) => {
      const x = M.left + pad + i * (w + gap);
      drawPlace(doc, p.state, x, y + pad, w, h, 11, { due: 4, late: 11 });
      const bare = DRAWING[p.state] === 'gap' || DRAWING[p.state] === 'lock';
      const one = { width: w - 28, height: 13, ellipsis: true };
      doc.font('text').fontSize(9.5).fillColor(bare ? C.onPaint : C.ink2).text(p.topic, x + 8, y + pad + 7, one);
      doc.font('bold').fontSize(11).fillColor(bare ? C.onPaint : C.ink).text(p.word, x + 8, y + pad + 20, one);
      doc.font('text').fontSize(9.5).fillColor(bare ? C.onPaint : C.ink2).text(p.detail, x + 8, y + pad + 35, one);
    });
    doc.x = M.left;
    doc.y = y + h + 2 * pad + 22;
  }
  drawTable(doc, { title: 'Inhalt', empty: '', columns: [{ title: 'Abschnitt', share: 85 }, { title: 'Ab Seite', share: 15 }], rows: contents.map((c) => ({ cells: [c.title, String(c.page)] })) });
});

/**
 * Opens a stored paper as pages to attach, or null when it cannot be: a kind without pages (DOCX, XLSX), a locked or
 * broken file, a form whose entries carry no drawing of their own (they would silently be missing). Of a stored file only
 * inside the child process of sandbox.ts.
 */
export async function openPaper(mimeType: string, bytes: Buffer): Promise<PdfLib | null> {
  try {
    if (mimeType === 'application/pdf') {
      const doc = await PdfLib.load(bytes, { updateMetadata: false });
      return doc.getPageCount() && doc.getPages().every(fixFields) ? doc : null;
    }
    if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') return null;
    // A PNG is unpacked to have its pixels; A4 at 600 dpi has 35 million.
    if (mimeType === 'image/png' && bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 40_000_000) return null;
    const doc = await PdfLib.create();
    const image = await (mimeType === 'image/png' ? doc.embedPng(bytes) : doc.embedJpg(bytes));
    const wide = image.width > image.height;
    const [w, h] = wide ? [A4.h, A4.w] : [A4.w, A4.h];
    const box = image.scaleToFit(w - 2 * mm(10), h - 2 * mm(10));
    doc.addPage([w, h]).drawImage(image, { x: (w - box.width) / 2, y: (h - box.height) / 2, ...box });
    return doc;
  } catch {
    return null;
  }
}

/** Fields of a form are only shown inside their document. As stamps they keep their look on a copied page. False when one has text but no look. */
function fixFields(page: PDFPage): boolean {
  page.node.delete(PDFName.of('AA'));
  const annots = page.node.Annots();
  for (let i = 0; i < (annots?.size() ?? 0); i++) {
    const a = annots!.lookup(i);
    if (!(a instanceof PDFDict)) continue;
    a.delete(PDFName.of('AA'));
    if (a.get(PDFName.of('Subtype')) !== PDFName.of('Widget')) continue;
    const drawn = a.lookupMaybe(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'));
    let field: PDFDict | undefined = a;
    while (field && !field.has(PDFName.of('V'))) field = field.lookupMaybe(PDFName.of('Parent'), PDFDict);
    // A signature without a look is invisible in its own file too.
    const kind = field?.lookup(PDFName.of('FT')) ?? field?.lookupMaybe(PDFName.of('Parent'), PDFDict)?.lookup(PDFName.of('FT'));
    if (!drawn && field && kind !== PDFName.of('Sig')) return false;
    a.set(PDFName.of('Subtype'), PDFName.of('Stamp'));
    for (const k of ['Parent', 'Kids', 'A', 'MK', 'V']) a.delete(PDFName.of(k));
  }
  return true;
}

const turned = (p: PDFPage) => ((p.getRotation().angle % 360) + 360) % 360;
/** Room for head and foot above and below an attached page, as it is seen: a turned page grows to the sides. */
function widen(p: PDFPage) {
  const { x, y, width, height } = p.getCropBox();
  const side = turned(p) % 180 === 90;
  const k = STRIP * (Math.min(width, height) / A4.w);
  const box = side ? [x - k, y, width + 2 * k, height] as const : [x, y - k, width, height + 2 * k] as const;
  p.setMediaBox(...box);
  p.setCropBox(...box);
  return k;
}

/** The folder as one PDF (design.md §3.7): "Seite x von y" on every page, every file once as "Anlage n". German only. Says how many pages it has. */
export async function folderPaper(d: FolderData): Promise<{ pdf: Buffer; pages: number }> {
  const out = await PdfLib.create();
  out.setTitle(`Arbeitsschutzmappe ${d.business}`);
  out.setLanguage('de');
  /** Per page: which paper it belongs to, and how high the strip for head and foot is; null = a page of ours. */
  const marks: ({ no: number; strip: number } | null)[] = [null];
  const append = async (src: PdfLib, no?: number) => {
    for (const p of await out.copyPages(src, src.getPageIndices())) {
      out.addPage(p);
      marks.push(no ? { no, strip: widen(p) } : null);
    }
  };
  const contents: { title: string; page: number }[] = [];
  for (const s of d.sections) {
    // The cover comes in front at the end and is counted already.
    contents.push({ title: s.title, page: marks.length + 1 });
    await append(await PdfLib.load(await sectionPaper(s)));
    for (const f of s.files) {
      const src = await openPaper(f.mimeType, await f.load());
      if (!src) throw new Error(`paper ${f.no} opened before and does not now`);
      await append(src, f.no);
    }
  }
  out.insertPage(0, (await out.copyPages(await PdfLib.load(await cover(d, contents)), [0]))[0]);

  // Head and foot once all pages are known, drawn as they are seen and turned with the page.
  const pages = out.getPages();
  const seen = pages.map((p) => { const { width, height } = p.getCropBox(); return turned(p) % 180 === 90 ? { w: height, h: width } : { w: width, h: height }; });
  const frames = await pdfOf((doc) => pages.forEach((_, i) => {
    const { w, h } = seen[i]!;
    const at = marks[i];
    doc.addPage({ size: [w, h], margin: 0 });
    const k = at ? at.strip / STRIP : 1;
    const left = at ? 16 * k : M.left, right = w - (at ? 16 * k : M.right);
    const pair = (y: number, size: number, a: string, b: string, bold: boolean) => {
      doc.font('text').fontSize(size);
      const bw = doc.widthOfString(b) + 2;
      doc.fillColor(C.ink2).text(b, right - bw, y, { width: bw, align: 'right', lineBreak: false });
      doc.font(bold ? 'bold' : 'text').fillColor(bold ? C.ink : C.ink2).text(a, left, y, { width: right - left - bw - 12 * k, height: size * 1.3, ellipsis: true });
    };
    if (at) doc.rect(0, 0, w, at.strip).fill('#ffffff').rect(0, h - at.strip, w, at.strip).fill('#ffffff');
    const top = at ? 9 * k : mm(16), line = at ? at.strip - 1 : mm(23);
    pair(top, 9.5 * k, d.business, `${at ? `Anlage ${at.no}, ` : ''}Arbeitsschutzmappe, Stand ${formatDate(d.day)}`, true);
    doc.moveTo(left, line).lineTo(right, line).lineWidth(0.8 * k).strokeColor(C.ink).stroke();
    pair(at ? h - at.strip + 9 * k : h - mm(14), 9 * k, `${d.demo ? 'Beispiel, frei erfunden. ' : ''}Dokumentiert, was eingetragen ist; keine rechtliche Bewertung.`, `Seite ${i + 1} von ${pages.length}`, false);
  }), { autoFirstPage: false });
  const drawn = await out.embedPdf(frames, pages.map((_, i) => i));
  pages.forEach((p, i) => {
    const { x, y, width, height } = p.getCropBox();
    const angle = turned(p);
    p.drawPage(drawn[i]!, { x: angle === 90 || angle === 180 ? x + width : x, y: angle >= 180 ? y + height : y, width: seen[i]!.w, height: seen[i]!.h, rotate: degrees(angle) });
  });
  return { pdf: Buffer.from(await out.save()), pages: pages.length };
}
