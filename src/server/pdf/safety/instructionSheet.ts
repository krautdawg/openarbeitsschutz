import PDFDocument from 'pdfkit';
import { formatDate } from '../../../shared/dates.ts';
import type { Occasion } from '../../../shared/safety/common.ts';
import { FONT, FONT_BOLD } from '../letter.ts';

export interface InstructionSheet { business: string; day: string | null; occasion: Occasion | null; conductedBy: string | null; topics: string[]; content: string | null; people: string[]; oral: boolean; demo: boolean }

const OCCASION: Record<Occasion, string> = { first: 'erstmals, vor Beginn der Arbeit', repeat: 'Wiederholung', event: 'besonderer Anlass' };
const INK = '#18211f';
const mm = (v: number) => (v * 72) / 25.4;
/** Room for a signature by hand. */
const LINE = mm(13);
const GAP = mm(5);

/** The list to sign (design.md §3.4), own layout, German only. What nobody has entered yet stays an empty line to fill in by hand. */
export function instructionSheet(d: InstructionSheet): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // 24 mm on the left for punching.
    const doc = new PDFDocument({ size: 'A4', bufferPages: true, margins: { top: mm(18), bottom: mm(20), left: mm(24), right: mm(18) }, info: { Title: 'Unterweisung, Liste zum Unterschreiben', Author: d.business } });
    const parts: Buffer[] = [];
    doc.on('data', (b: Buffer) => parts.push(b)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
    doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD).fillColor(INK).strokeColor(INK);
    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const width = right - left;
    const bottom = () => doc.page.height - doc.page.margins.bottom;
    const rule = (y: number, from = left, weight = 0.5) => doc.moveTo(from, y).lineTo(right, y).lineWidth(weight).stroke();

    doc.font('bold').fontSize(11).text(d.business, left, doc.y, { width });
    doc.fontSize(20).text('Unterweisung', { width }).moveDown(0.4);
    if (d.demo) doc.fontSize(10.5).text('Beispiel, frei erfunden', { width }).moveDown(0.4);
    rule(doc.y, left, 1.5);
    doc.y += mm(3);
    for (const [label, value] of [['Tag', formatDate(d.day)], ['Anlass', d.occasion ? OCCASION[d.occasion] : ''], ['Themen', d.topics.join('\n')], ['Unterwiesen hat', d.conductedBy ?? '']] as const) {
      const y = doc.y;
      doc.font('text').fontSize(10.5).text(label, left, y, { width: mm(36) });
      if (value) doc.font('bold').text(value, left + mm(38), y, { width: width - mm(38) });
      else rule(y + mm(6), left + mm(38));
      doc.y = value ? doc.y + mm(1.5) : y + mm(8);
    }
    doc.y += mm(2);
    doc.font('text').fontSize(10.5).text('Inhalt', left, doc.y, { width });
    doc.y += mm(1);
    if (d.content) doc.font('bold').text(d.content, { width });
    else for (let i = 0; i < 4; i++) rule((doc.y += mm(8)));
    doc.y += mm(6);

    const name = width * 0.4;
    const head = () => {
      doc.font('bold').fontSize(10.5).text('Name', left, doc.y, { width: name - GAP, continued: false });
      doc.text('Unterschrift', left + name, doc.y - doc.currentLineHeight(true), { width: width - name });
      doc.y += mm(1);
      rule(doc.y, left, 1);
    };
    const row = (who: string, space = LINE) => {
      const h = Math.max(space, doc.font('text').fontSize(11).heightOfString(who, { width: name - GAP }) + mm(3));
      if (doc.y + h > bottom()) { doc.addPage(); head(); }
      const y = doc.y;
      doc.font('text').fontSize(11).text(who, left, y + h - doc.heightOfString(who, { width: name - GAP }) - mm(1), { width: name - GAP });
      rule(y + h);
      doc.y = y + h;
    };
    const statement = `Mit meiner Unterschrift bestätige ich, dass ich an diesem Tag dabei war und dass es um diesen Inhalt ging.${d.oral ? ' Die Unterweisung war mündlich.' : ''}`;
    // The sentence, the head and the first name stay together.
    if (doc.y + doc.font('text').fontSize(10.5).heightOfString(statement, { width }) + mm(12) + LINE > bottom()) doc.addPage();
    doc.text(statement, left, doc.y, { width });
    doc.y += mm(4);
    head();
    for (const p of d.people) row(p);
    if (doc.y + mm(10) + LINE > bottom()) doc.addPage();
    doc.y += mm(8);
    row(`${d.conductedBy ? `${d.conductedBy}, ` : ''}unterweisende Person`);

    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      // Below the text area; pdfkit would start a new page there.
      doc.page.margins.bottom = 0;
      doc.font('text').fontSize(9).text(`${d.business}, Unterweisung ${formatDate(d.day)}`, left, doc.page.height - mm(13), { width: width - mm(30), height: 12, ellipsis: true });
      doc.text(`Seite ${i + 1} von ${count}`, left, doc.page.height - mm(13), { width, align: 'right' });
    }
    doc.end();
  });
}
