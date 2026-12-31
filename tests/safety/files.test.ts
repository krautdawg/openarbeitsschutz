import { expect, it } from 'vitest';
import { fileType, hasPosition } from '../../src/server/safety/files.ts';

/** A JPEG with one Exif block that holds a single tag. */
function jpeg(tag: number, little = true) {
  const t = Buffer.alloc(26);
  t.write(little ? 'II' : 'MM', 0, 'latin1');
  const u16 = (v: number, o: number) => (little ? t.writeUInt16LE(v, o) : t.writeUInt16BE(v, o));
  const u32 = (v: number, o: number) => (little ? t.writeUInt32LE(v, o) : t.writeUInt32BE(v, o));
  u16(42, 2); u32(8, 4); u16(1, 8); u16(tag, 10); u16(4, 12); u32(1, 14); u32(26, 18);
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0); head.writeUInt16BE(exif.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), head, exif, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
}
const zip = (...names: string[]) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(names.join('\0'))]);

it('reads the kind of a file from its bytes', () => {
  expect(fileType(Buffer.from('%PDF-1.7 ...'))).toBe('application/pdf');
  expect(fileType(jpeg(0x0112))).toBe('image/jpeg');
  expect(fileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
  expect(fileType(zip('[Content_Types].xml', 'word/document.xml'))).toMatch(/wordprocessingml/);
  expect(fileType(zip('[Content_Types].xml', 'xl/workbook.xml'))).toMatch(/spreadsheetml/);
  for (const bad of [zip('[Content_Types].xml', 'xl/workbook.xml', 'xl/vbaProject.bin'), zip('evil.exe'), Buffer.from('<html><script>'), Buffer.from('MZ-executable')]) expect(fileType(bad)).toBeNull();
});

it('finds where a photo was taken, in both byte orders and as XMP, and survives broken data', () => {
  expect([jpeg(0x8825), jpeg(0x8825, false), jpeg(0x0112)].map(hasPosition)).toEqual([true, true, false]);
  const xmp = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x exif:GPSLatitude="52,1N"/>', 'latin1');
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, xmp.length + 2]);
  expect(hasPosition(Buffer.concat([head, xmp]))).toBe(true);
  for (let n = 2; n < 40; n++) expect(() => hasPosition(jpeg(0x8825).subarray(0, n))).not.toThrow();
});
