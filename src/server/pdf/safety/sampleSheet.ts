import PDFDocument from 'pdfkit';
import { FONT, FONT_BOLD } from '../letter.ts';

/** Strokes that look written, never a real signature. */
const STROKES = ['m0 0c6 -16 12 -14 9 2s8 -14 14 -6 -4 12 6 6 14 -14 20 -4 10 2 18 -4', 'm0 0c10 -20 16 -6 6 4s14 -8 20 -10 -2 14 8 8 10 -16 16 -6 14 0 22 -6', 'm0 0c4 -10 14 -18 14 -6s-8 12 4 8 12 -12 18 -4 4 8 14 0 8 -6 16 -2'];

export interface SamplePaper { title: string; lines: string[]; names: string[] }
const LIST: SamplePaper = { title: 'Unterschriebene Liste', lines: ['So kann eine unterschriebene Liste aussehen.'], names: ['Muster, Alex', 'Beispiel, Kim', 'Probe, Toni'] };

/** An invented paper of the demo, where uploading is locked: the signed list, and what the seed files (demo/seed.ts). */
export function sampleSheet({ title, lines, names }: SamplePaper = LIST): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: title } });
    const parts: Buffer[] = [];
    doc.on('data', (b: Buffer) => parts.push(b)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
    doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD);
    doc.font('bold').fontSize(18).fillColor('#1c2321').text(title);
    doc.font('text').fontSize(11).moveDown(0.5).text('Beispiel, frei erfunden. Namen und Unterschriften sind ausgedacht.').moveDown(1);
    for (const l of lines) doc.fontSize(12).text(l).moveDown(0.3);
    doc.moveDown(2);
    names.forEach((name, i) => {
      const y = doc.y;
      doc.font('text').fontSize(12).text(name, 56, y);
      doc.save().translate(320, y + 14).path(STROKES[i % STROKES.length]!).lineWidth(1.2).strokeColor('#1c2321').stroke().restore();
      doc.moveTo(300, y + 22).lineTo(530, y + 22).lineWidth(0.5).strokeColor('#1c2321').stroke();
      doc.y = y + 48;
    });
    doc.end();
  });
}
