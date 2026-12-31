import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ImportKind } from '../../../shared/safety/common.ts';
import { addDays, addMonths, addMonthsKeepDay, formatDate, monthDiff, periodEnd } from '../../../shared/dates.ts';
import { decode } from './text.ts';

/** The invented lists of docs/import-samples (a test compares them): one as an old Excel saves it, one in UTF-8. */
export const SAMPLES: Record<ImportKind, string> = { people: 'beschaeftigte.csv', equipment: 'pruefliste.csv' };
/** The day the samples are written for. */
const WRITTEN = '2027-03-15';

/** A day of the example, seen from `today`: as many whole months away, and as many days from there. Months keep "12 months later" on the same day across a leap year. */
export function moved(on: string, today: string): string {
  const months = Math.round((Date.parse(on) - Date.parse(WRITTEN)) / 86_400_000 / 30.4375);
  return addDays(addMonthsKeepDay(today, months), (Date.parse(on) - Date.parse(addMonthsKeepDay(WRITTEN, months))) / 86_400_000);
}

/** A sample with every day moved so that it reads today as it does on 15.03.2027: the same entries are late, due or still to come. */
export function sampleList(kind: ImportKind, today: string): Buffer {
  const iso = (d: string, m: string, y: string) => `${y.length === 2 ? `20${y}` : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return Buffer.from(decode(readFileSync(join(import.meta.dirname, SAMPLES[kind])))
    .replace(/\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/g, (_, d: string, m: string, y: string) => formatDate(moved(iso(d, m, y), today)))
    // On the last day of a month "due this month" would mean today: the entry then gets a day two weeks on.
    .replace(/(?<=;)(\d\d)\/(\d{4})(?=;)/g, (_, m: string, y: string) => {
      const on = addMonths(`${y}-${m}-01`, monthDiff(WRITTEN, today));
      return periodEnd(today, 1) === today ? formatDate(addDays(on, Number(today.slice(8)) + 13)) : `${on.slice(5, 7)}/${on.slice(0, 4)}`;
    }));
}
