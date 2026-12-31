import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

const bytesOf = (s: PDFRawStream) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1');
const utf16 = (hex: string) => Buffer.from(hex, 'hex').swap16().toString('utf16le');

/** The text of a paper made by pdfkit, read back through the fonts' own ToUnicode tables; runs of one line are joined, lines by a space. */
export async function pdfText(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  return pdf.getPages().map((page) => {
    const fonts = new Map<string, Map<number, string>>();
    for (const [name, ref] of page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).entries()) {
      const map = new Map<number, string>();
      const cmap = bytesOf(pdf.context.lookup(ref, PDFDict).lookup(PDFName.of('ToUnicode')) as PDFRawStream);
      for (const [, from, , list] of cmap.matchAll(/<(\w+)> <(\w+)> \[([^\]]*)\]/g)) [...list!.matchAll(/<([\w ]+)>/g)].forEach((m, i) => map.set(parseInt(from!, 16) + i, utf16(m[1]!.replaceAll(' ', ''))));
      fonts.set(name.asString(), map);
    }
    const contents = page.node.Contents()!;
    const streams = contents instanceof PDFRawStream ? [contents] : (contents as unknown as { asArray(): Parameters<typeof pdf.context.lookup>[0][] }).asArray().map((r) => pdf.context.lookup(r) as PDFRawStream);
    let font = new Map<number, string>();
    let out = '';
    for (const m of streams.map(bytesOf).join('\n').matchAll(/(\/\w+) [\d.]+ Tf|\[([^\]]*)\] TJ/g)) {
      if (m[1]) font = fonts.get(m[1]) ?? font;
      else out += `${[...m[2]!.matchAll(/<(\w+)>/g)].flatMap(([, hex]) => hex!.match(/.{4}/g)!.map((g) => font.get(parseInt(g, 16)) ?? '')).join('')} `;
    }
    return out.replace(/\s+/g, ' ');
  }).join('\n');
}
