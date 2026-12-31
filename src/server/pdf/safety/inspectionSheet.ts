import PDFDocument from 'pdfkit';
import { formatDate } from '../../../shared/dates.ts';
import type { Precision } from '../../../shared/safety/common.ts';
import { FONT, FONT_BOLD } from '../letter.ts';

export interface InspectionSheet {
  business: string;
  printedOn: string;
  plans: { equipment: string; number: string | null; location: string | null; name: string; supervised: boolean; annex3: boolean; dueOn: string | null; duePrecision: Precision }[];
  demo: boolean;
}

const INK = '#18211f';
const SECOND = '#3c4844';
/** 24 mm on the left for punching. */
const LEFT = 68;
const RIGHT = 547;
const BLOCK = 168;

/** The own sheet to fill in and sign (design.md §2), German only: one block per inspection with the fields the app asks for. */
export async function inspectionSheet(data: InspectionSheet): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 40, left: LEFT, right: 595 - RIGHT, bottom: 40 }, bufferPages: true, info: { Title: 'Prüfblatt', Author: data.business } });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => doc.on('data', (b: Buffer) => parts.push(b)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject));
  doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD);
  const width = RIGHT - LEFT;
  /** A line to write on, with its label below. */
  const line = (label: string, x: number, y: number, w: number) => {
    doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.6).strokeColor(INK).stroke();
    doc.font('text').fontSize(8.5).fillColor(SECOND).text(label, x, y + 3, { width: w, lineBreak: false });
  };
  const box = (label: string, x: number, y: number) => {
    doc.rect(x, y - 10, 11, 11).lineWidth(0.9).strokeColor(INK).stroke();
    doc.font('text').fontSize(10.5).fillColor(INK).text(label, x + 17, y - 11, { lineBreak: false });
  };

  doc.font('bold').fontSize(10.5).fillColor(INK).text(data.business, LEFT, 40, { width });
  doc.fontSize(22).text('Prüfblatt', { width });
  doc.font('text').fontSize(10.5).fillColor(SECOND).text(`${data.demo ? 'Beispiel, frei erfunden. ' : ''}Gedruckt am ${formatDate(data.printedOn)}. Ausfüllen, unterschreiben und als Foto oder PDF beim Gerät ablegen.`, { width });
  let y = doc.y + 16;
  for (const p of data.plans) {
    if (y + BLOCK > 800) { doc.addPage(); y = 40; }
    doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(2.2).strokeColor(INK).stroke();
    // Long names end with "…": the block keeps its height, and the number tells the machine.
    doc.font('bold').fontSize(13).fillColor(INK).text([p.number, p.equipment].filter(Boolean).join('  '), LEFT, y + 9, { width: 320, height: 16, ellipsis: true });
    const due = p.dueOn && `fällig ${p.duePrecision === 'month' ? `im ${p.dueOn.slice(5, 7)}/${p.dueOn.slice(0, 4)}` : `am ${formatDate(p.dueOn)}`}`;
    if (due) doc.font('text').fontSize(10.5).text(due, LEFT + 320, y + 11, { width: width - 320, align: 'right', lineBreak: false });
    doc.font('text').fontSize(10.5).fillColor(SECOND).text([p.name, p.location, p.supervised && 'überwachungsbedürftig', p.annex3 && 'Anhang 3 BetrSichV'].filter(Boolean).join(', '), LEFT, y + 26, { width, height: 14, ellipsis: true });
    line('Geprüft am', LEFT, y + 66, 100);
    line('Umfang der Prüfung', LEFT + 116, y + 66, width - 116);
    box('kein Mangel', LEFT, y + 100);
    box('Mangel:', LEFT + 116, y + 100);
    doc.moveTo(LEFT + 180, y + 101).lineTo(RIGHT, y + 101).lineWidth(0.6).strokeColor(INK).stroke();
    line('Nächste Prüfung', LEFT, y + 138, 100);
    line('Name der prüfenden Person', LEFT + 116, y + 138, 170);
    line('Unterschrift', LEFT + 302, y + 138, width - 302);
    y += BLOCK;
  }
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    // Below the margin a text would open a new page.
    doc.page.margins.bottom = 0;
    doc.font('text').fontSize(8.5).fillColor(SECOND).text(`${data.business}, Prüfblatt vom ${formatDate(data.printedOn)}`, LEFT, 812, { width: width - 90, height: 12, ellipsis: true });
    doc.text(`Seite ${i + 1} von ${count}`, RIGHT - 90, 812, { width: 90, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
