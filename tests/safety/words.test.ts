import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { BRAND } from '../../src/shared/brand.ts';

const SRC = join(import.meta.dirname, '../../src');
/** Promises the app must not make (design.md §6). The papers and the mails are checked as text by their own tests. */
export const FORBIDDEN = /rechtssicher|gesetzeskonform|konform|prüfungssicher|bußgeldsicher|compliant|\berfüllt\b|\bbestanden\b|(BG|DGUV)-geprüft|\banerkannt|alle Fristen im Blick|ersetzt die Fachkraft|fertige Gefährdungsbeurteilung|digitale Unterschrift/i;
/** The product's own files and the chassis texts it shows; the working name stands in brand.ts and on the landing page only. */
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(tsx?|css|html)$/.test(f) && !f.endsWith('.test.ts'));
const lines = (test: (line: string, file: string) => boolean) => files.flatMap((f) => readFileSync(join(SRC, f), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l) && test(l, f)).map((l) => `${f}: ${l.trim().slice(0, 120)}`));

it('no text of the product claims what it cannot keep', () => {
  expect(files.length).toBeGreaterThan(150);
  // What somebody else's list may say about a result is read there, not told to anybody.
  expect(lines((l, f) => !(f === 'server/safety/import/read.ts' && l.startsWith('const GOOD =')) && FORBIDDEN.test(l))).toEqual([]);
});

it('the working name stands in one place', () => {
  expect(lines((l, f) => l.includes(BRAND.name) && !/^(shared\/brand\.ts|server\/landing|web\/landing|web\/public|landing)/.test(f))).toEqual([]);
});

it('says Du with a capital letter', () => {
  expect(lines((l, f) => /lang\/catalog/.test(f) && /['’ ](du|dir|dich|dein(e[rmns]?)?)[ .,:;!?']/.test(l))).toEqual([]);
});
