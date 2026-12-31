import PDFDocument from 'pdfkit';
import { formatDate, todayIn } from '../../../shared/dates.ts';
import { HAZARD_SOURCES, type Assessment, type AssessmentVersion } from '../../../shared/safety/assessments.ts';
import { LEVEL_TEXT, type Measure } from '../../../shared/safety/measures.ts';
import { FONT, FONT_BOLD } from '../letter.ts';
import { drawTable } from '../table.ts';

const mm = (v: number) => (v * 72) / 25.4;
const INK = '#18211f';
const INK_2 = '#3c4844';

const checked = (m: Measure) => (m.effective === null ? 'nicht geprüft' : [`${formatDate(m.checkedOn)}, ${m.checkedBy}: ${m.effective ? 'wirksam' : 'nicht wirksam'}`, m.checkNote].filter(Boolean).join('. '));

/** An own version on paper (design.md §3.5): "Entwurf" until released, no product name, no official look. German only. Whoever may open the workplace may open the paper,
 * so it says of the staff only that one of them is responsible, as measureFor does. */
export async function assessmentPaper({ business, assessment: a, version: v, demo }: { business: string; assessment: Assessment; version: AssessmentVersion; demo: boolean }): Promise<Buffer> {
  const title = `Gefährdungsbeurteilung: ${a.title}`;
  // 24 mm on the left for punching (DESIGN.md, "PDF").
  const doc = new PDFDocument({ size: 'A4', bufferPages: true, margins: { top: mm(26), bottom: mm(22), left: mm(24), right: mm(16) }, info: { Title: title, Author: business } });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => doc.on('data', (b: Buffer) => parts.push(b)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject));
  doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const text = (s: string, o: { bold?: boolean; size?: number; color?: string; gap?: number } = {}) => doc.font(o.bold ? 'bold' : 'text').fontSize(o.size ?? 10.5).fillColor(o.color ?? INK).text(s, left, doc.y, { width, paragraphGap: o.gap ?? 0 });
  /** A heading stays with at least the start of what follows it. */
  const head = (s: string, size = 13) => {
    if (doc.y + mm(28) > doc.page.height - doc.page.margins.bottom) doc.addPage();
    else doc.y += mm(5);
    text(s, { bold: true, size, gap: 3 });
  };
  const fact = (label: string, value: string) => {
    const y = doc.y;
    doc.font('text').fontSize(10.5).fillColor(INK_2).text(label, left, y, { width: mm(38) });
    doc.fillColor(INK).text(value, left + mm(40), y, { width: width - mm(40), paragraphGap: 2 });
    doc.x = left;
  };

  text(title, { bold: true, size: 18, gap: 4 });
  text(v.releasedAt ? `Fassung ${v.number}, freigegeben` : `Entwurf, Fassung ${v.number}, nicht freigegeben`, { bold: true, size: 12, gap: 8 });
  fact('Betrieb', business);
  fact('Tätigkeiten', a.activities.map((x) => x.name).join(', ') || 'nicht eingetragen');
  fact('Beurteilt am', formatDate(v.assessedOn) || 'nicht eingetragen');
  fact('Beurteilt von', v.assessedBy ?? 'nicht eingetragen');
  if (v.releasedAt) fact('Freigegeben', `${formatDate(todayIn('Europe/Berlin', new Date(v.releasedAt)))} von ${v.releasedBy}`);
  if (v.reason) fact('Grund der Fassung', v.reason);

  head('Gefährdungen');
  text('Gegliedert nach den sechs Quellen in § 5 Abs. 3 Arbeitsschutzgesetz.', { color: INK_2 });
  /** "3.2": second hazard of the third source. The table of measures refers to it. */
  const numberOf = new Map<string, string>();
  HAZARD_SOURCES.forEach((source, i) => {
    const rows = v.hazards.filter((h) => h.source === i + 1);
    head(`${i + 1}. ${source.de}`, 11);
    if (!rows.length) return text('Dazu ist nichts eingetragen.', { color: INK_2 });
    rows.forEach((h, n) => numberOf.set(h.key, `${i + 1}.${n + 1}`));
    drawTable(doc, { columns: [{ title: 'Nr.', width: 32 }, { title: 'Gefährdung', width: width - 132 }, { title: 'Handlungsbedarf', width: 100 }], rows: rows.map((h) => ({ cells: [numberOf.get(h.key)!, h.description, h.needsAction ? 'ja' : 'nein'] })) });
  });

  head('Maßnahmen');
  if (!a.measures.length) text('Es sind keine Maßnahmen eingetragen.', { color: INK_2 });
  else {
    const order = (m: Measure) => numberOf.get(m.hazardKey ?? '') ?? '9';
    drawTable(doc, {
      columns: [{ title: 'Zu Nr.', width: 38 }, { title: 'Maßnahme', width: width - 338 }, { title: 'Art', width: 72 }, { title: 'Verantwortlich', width: 76 }, { title: 'Bis', width: 50 }, { title: 'Erledigt', width: 50 }, { title: 'Geprüft', width: 52 }],
      rows: [...a.measures].sort((x, y) => order(x).localeCompare(order(y), 'de', { numeric: true })).map((m) => ({ cells: [numberOf.get(m.hazardKey ?? '') ?? '', m.text, m.level ? LEVEL_TEXT[m.level].de : '', m.responsiblePersonId ? 'Person aus dem Betrieb' : m.responsibleName, formatDate(m.dueOn), formatDate(m.doneOn) || 'offen', checked(m)] })),
      fontSize: 8.5,
    });
  }

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    // Written into the margins; without this pdfkit would start a new page there.
    doc.page.margins.bottom = 0;
    const line = (s: string, y: number, align: 'left' | 'right') => doc.font('text').fontSize(8.5).fillColor(INK_2).text(s, left, y, { width, align, lineBreak: false });
    doc.font('bold').fontSize(10.5).fillColor(INK).text(business, left, mm(13), { width: width - mm(35), height: 14, ellipsis: true });
    if (!v.releasedAt) doc.font('bold').fontSize(10.5).text('Entwurf', left, mm(13), { width, align: 'right' });
    doc.moveTo(left, mm(20)).lineTo(left + width, mm(20)).lineWidth(1.5).strokeColor(INK).stroke();
    const foot = doc.page.height - mm(14);
    line('Dokumentiert, was eingetragen ist; keine rechtliche Bewertung.', foot, 'left');
    line(`Seite ${i + 1} von ${count}`, foot, 'right');
    if (demo) line('Beispiel, frei erfunden', foot - 12, 'left');
  }
  doc.end();
  return done;
}
