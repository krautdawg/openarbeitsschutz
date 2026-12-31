import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatDate } from '../../src/shared/dates.ts';
import { DRAWING, measureStatus, minorsDue, regulatedDue, reviewStatus, STATE_TEXT, STATES, statusOf, type Entry, type StatusInput } from '../../src/shared/safety/status.ts';

const TODAY = '2027-03-15';
const on = (day: string, more: Partial<Entry> = {}): Entry => ({ on: day, precision: 'day', file: true, signed: false, ...more });
const YEAR = { months: 12, once: false };
const ONCE = { months: null, once: true };
const at = (s: Partial<StatusInput>, today = TODAY) => statusOf({ entry: null, rule: YEAR, ...s }, today);
const plan = { plan: true, needsSignature: true };
const report = (day: string, more: Partial<Entry> = {}) => on(day, { signed: true, ...more });

describe('the 13 cases of docs/import-samples/erwartung.csv', () => {
  const inputs: Record<string, Partial<StatusInput>> = {
    N1: { entry: on('2026-03-10'), minorsRule: true },
    N2: { entry: on('2026-03-15'), minorsRule: true },
    N3: { entry: on('2026-08-31'), minorsRule: true, birthDate: '2010-06-12' },
    N4: { entry: on('2026-08-31'), minorsRule: true, birthDate: '2009-02-05' },
    N5: { minorsRule: true, startsOn: '2027-04-01' },
    N6: { undated: true, needsSignature: true, startsOn: '2015-02-01' },
    N7: { entry: on('2027-01-20', { file: false }), needsSignature: true },
    N8: { entry: on('2025-03-20'), rule: { months: 24, once: false } },
    P1: { ...plan, entry: report('2026-03-01', { precision: 'month' }) },
    P2: { ...plan, entry: report('2025-09-14') },
    P3: { ...plan, entry: report('2026-02-02', { file: false, signed: false }), rule: null },
    P4: { ...plan, entry: report('2026-11-22'), openDefect: true },
    P5: { ...plan, entry: report('2025-05-05'), rule: { months: 24, once: false } },
  };
  const cases = readFileSync(join(import.meta.dirname, '../../docs/import-samples/erwartung.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(';'));
  it.each(cases)('%s %s, %s: %s, %s', (id, _who, _what, due, state) => {
    const s = at(inputs[id!]!);
    const day = s.dueOn && (s.duePrecision === 'month' ? formatDate(s.dueOn).slice(3) : formatDate(s.dueOn));
    // "belegt" was the word of the prototypes for the filed state (design.md §6.1).
    expect([STATE_TEXT[s.state].de.replace('Nachweis abgelegt', 'belegt'), s.state === 'no_interval' || s.state === 'date_unclear' ? '' : day]).toEqual([state, due]);
  });
  it('has all of them', () => expect(cases.map((c) => c[0]).sort()).toEqual(Object.keys(inputs).sort()));
});

describe('days', () => {
  it('keeps the end of the month and the leap day', () => {
    expect(at({ entry: on('2026-08-31'), rule: { months: 6, once: false } }).dueOn).toBe('2027-02-28');
    expect(at({ entry: on('2028-02-29') }).dueOn).toBe('2029-02-28');
    expect(at({ entry: on('2027-01-31'), rule: { months: 1, once: false } }).dueOn).toBe('2027-02-28');
    expect(at({ entry: on('2026-03-01', { precision: 'month' }), rule: { months: 11, once: false } }).dueOn).toBe('2027-02-28');
  });

  it('shortens the period under 18 to six months, but not on the birthday itself', () => {
    const e = on('2026-08-31');
    // The half-year day is 28.02.2027. Whoever turns 18 on it is no longer under 18 then.
    expect(minorsDue(e, '2009-02-28')).toBeNull();
    expect(minorsDue(e, '2009-03-01')).toEqual({ on: '2027-02-28', precision: 'day' });
    expect(at({ entry: e, minorsRule: true, birthDate: '2009-02-28' })).toMatchObject({ dueOn: '2027-08-31', minors: false });
    expect(at({ entry: e, minorsRule: true, birthDate: '2009-03-01' })).toMatchObject({ dueOn: '2027-02-28', minors: true, state: 'overdue' });
    // A shorter own period still decides; a rule that says nothing or "once" does not lift the half year.
    expect(at({ entry: e, minorsRule: true, birthDate: '2010-06-12', rule: { months: 3, once: false } })).toMatchObject({ dueOn: '2026-11-30', minors: false });
    for (const rule of [null, ONCE]) expect(at({ entry: e, minorsRule: true, birthDate: '2010-06-12', rule })).toMatchObject({ dueOn: '2027-02-28', minors: true, state: 'overdue' });
    // A certificate has no half-year day.
    expect(at({ entry: e, birthDate: '2010-06-12', rule: null }).state).toBe('no_interval');
  });

  it('takes the next day of a report only when it is earlier than the own sum', () => {
    const e = report('2026-11-22');
    expect(at({ ...plan, entry: { ...e, nextDueOn: '2027-05-01' } }).dueOn).toBe('2027-05-01');
    expect(at({ ...plan, entry: { ...e, nextDueOn: '2028-05-01' } }).dueOn).toBe('2027-11-22');
    expect(at({ ...plan, entry: { ...e, nextDueOn: '2027-05-01' }, rule: null })).toMatchObject({ dueOn: '2027-05-01', state: 'documented' });
  });

  it('warns before the month begins when only the month is known', () => {
    const april = { ...plan, entry: report('2026-04-01', { precision: 'month' }) };
    expect(at(april)).toMatchObject({ state: 'due_soon', dueOn: '2027-04-30', duePrecision: 'month' });
    expect(at(april, '2027-03-01').state).toBe('documented');
    expect(at(april, '2027-04-10').state).toBe('due_this_month');
    expect(at(april, '2027-04-30').state).toBe('due_today');
    expect(at(april, '2027-05-01').state).toBe('overdue');
  });

  it('shows a first day only when it is near', () => {
    expect(at({ ...plan, firstDueOn: '2027-04-24' })).toMatchObject({ state: 'before_start', group: null });
    expect(at({ ...plan, firstDueOn: '2027-04-04' })).toMatchObject({ state: 'before_start', group: 'soon', dueOn: '2027-04-04' });
    expect(at({ ...plan, firstDueOn: '2027-04-14' }).group).toBe('soon');
    expect(at({ ...plan, firstDueOn: '2027-04-15' }).group).toBeNull();
    expect(at({ ...plan, firstDueOn: '2027-03-14' }).state).toBe('overdue');
  });
});

describe('regulated equipment, § 14 (5) BetrSichV', () => {
  const of = (days: string[], first: string | null = null) => regulatedDue(days.map((d) => on(d)), 12, first)?.on;
  it('counts from the day it was due when the inspection came late, and from the inspection when it came early', () => {
    expect(of(['2025-01-10', '2026-03-09'])).toBe('2027-01-10');
    expect(of(['2026-01-10'], '2026-01-01')).toBe('2027-01-01');
    // More than a whole period late: the next day in the row that still lies ahead of the inspection.
    expect(of(['2023-01-10', '2026-03-09'])).toBe('2027-01-10');
    expect(of(['2025-01-10', '2025-11-20'])).toBe('2026-11-20');
    expect(of(['2025-01-10', '2026-01-10'])).toBe('2027-01-10');
    expect(regulatedDue([{ on: '2025-03-01', precision: 'month' }, { on: '2025-06-01', precision: 'day' }], 12)).toEqual({ on: '2026-06-01', precision: 'day' });
    expect(regulatedDue([{ on: '2025-03-01', precision: 'month' }], 12)).toEqual({ on: '2026-03-31', precision: 'month' });
    expect(regulatedDue([{ on: '2026-01-10', precision: 'day', nextDueOn: '2026-07-01' }], 12)?.on).toBe('2026-07-01');
    expect(of([])).toBeUndefined();
    // More than two years: up to two months early the old day stays the start.
    const four = (day: string) => regulatedDue([on('2022-06-10'), on(day)], 48)?.on;
    expect([four('2026-05-02'), four('2026-04-01')]).toEqual(['2030-06-10', '2030-04-01']);
  });

  it('decides the day of the list', () => {
    expect(at({ ...plan, entry: report('2027-03-09'), counted: { on: '2028-01-10', precision: 'day' } })).toMatchObject({ state: 'documented', dueOn: '2028-01-10' });
  });
});

describe('the order of the twelve lines', () => {
  /** Everything wrong at once; each step takes the first reason away and the next one appears. */
  it('names the first that fits', () => {
    const late = on('2026-03-01', { file: false });
    expect(at({ entry: late, rule: null, openDefect: true, needsSignature: true }).state).toBe('defect');
    expect(at({ entry: late, rule: null, needsSignature: true }).state).toBe('no_interval');
    expect(at({ rule: null, plan: true, undated: true }).state).toBe('no_interval');
    // A first inspection that is late says so, whether or not somebody has set how often.
    expect(at({ rule: null, plan: true, firstDueOn: '2027-03-14' }).state).toBe('overdue');
    expect(at({ rule: null, plan: true, firstDueOn: '2027-03-15' }).state).toBe('due_today');
    expect(at({ rule: null, plan: true, firstDueOn: '2027-03-16' }).state).toBe('no_interval');
    expect(at({ undated: true, startsOn: '2027-04-01' }).state).toBe('date_unclear');
    expect(at({ startsOn: '2027-04-01' }).state).toBe('before_start');
    expect(at({ startsOn: '2027-03-15' }).state).toBe('missing');
    expect(at({ rule: null }).state).toBe('missing');
    expect(at({ entry: late, needsSignature: true }).state).toBe('overdue');
    expect(at({ entry: { ...late, on: '2026-03-15' }, needsSignature: true }).state).toBe('due_today');
    const soon = { ...late, on: '2026-03-16' };
    expect(at({ entry: soon, needsSignature: true }).state).toBe('signature_missing');
    expect(at({ entry: { ...soon, file: true }, needsSignature: true })).toMatchObject({ state: 'signature_missing', proof: 'file' });
    expect(at({ entry: soon })).toMatchObject({ state: 'proof_missing', proof: 'missing' });
    expect(at({ entry: { ...soon, file: true } })).toMatchObject({ state: 'due_soon', group: 'soon' });
    expect(at({ entry: on('2026-04-14') }).state).toBe('due_soon');
    expect(at({ entry: on('2026-04-15') }).state).toBe('documented');
    expect(at({ entry: on('2020-01-01'), rule: ONCE })).toMatchObject({ state: 'documented', dueOn: null, group: 'filed' });
  });

  it('has a word in both languages and a drawing for every state', () => {
    for (const s of STATES) expect([STATE_TEXT[s].de, STATE_TEXT[s].en, DRAWING[s]].every(Boolean), s).toBe(true);
  });
});

describe('reviews and measures', () => {
  it('judges a review by its day alone', () => {
    expect([null, '2027-03-02', '2027-03-15', '2027-04-14', '2027-04-15'].map((d) => reviewStatus(d, TODAY).state)).toEqual(['no_interval', 'overdue', 'due_today', 'due_soon', 'documented']);
  });

  it('keeps done and effective apart', () => {
    const m = { dueOn: '2027-04-01', doneOn: null as string | null, file: false, effective: null as boolean | null, replaced: false };
    expect(measureStatus(m, TODAY)).toMatchObject({ state: 'due_soon', group: 'soon' });
    expect(measureStatus({ ...m, dueOn: '2027-06-01' }, TODAY)).toMatchObject({ state: 'planned', group: null });
    expect(measureStatus({ ...m, dueOn: '2027-01-15' }, TODAY)?.state).toBe('overdue');
    expect(measureStatus({ ...m, doneOn: '2027-01-20', file: true }, TODAY)).toMatchObject({ state: 'check_effect', group: 'clarify', proof: 'file' });
    expect(measureStatus({ ...m, doneOn: '2027-01-20', effective: false }, TODAY)).toMatchObject({ state: 'ineffective', group: 'now' });
    expect(measureStatus({ ...m, doneOn: '2027-01-20', effective: false, replaced: true }, TODAY)).toBeNull();
    expect(measureStatus({ ...m, doneOn: '2027-01-20', effective: true }, TODAY)).toBeNull();
  });
});
