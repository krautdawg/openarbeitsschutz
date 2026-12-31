import { expect, it } from 'vitest';
import { CATALOGUE, insurerRows, MINORS_MONTHS, rowsFor } from '../../src/shared/safety/catalogue.ts';
import { INSURERS } from '../../src/shared/safety/common.ts';
import { intervalInput } from '../../src/shared/safety/intervals.ts';

it('has no row without a class, a source at an https address and a reading day', () => {
  expect(new Set(CATALOGUE.map((r) => r.id)).size).toBe(CATALOGUE.length);
  for (const r of CATALOGUE) {
    expect(['statute', 'insurer', 'guide'], r.id).toContain(r.basis);
    expect([r.label.de, r.label.en, r.source].every((t) => t.trim()), r.id).toBe(true);
    expect(new URL(r.url).protocol, r.id).toBe('https:');
    expect(r.readOn, r.id).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(Number.isInteger(r.months) && r.months > 0, r.id).toBe(true);
    // What one insurer says is marked as his, and only that.
    expect(r.basis === 'insurer', r.id).toBe(r.insurer !== null);
    if (r.frame && r.frame !== 'none') expect(r.months, r.id).toBeLessThanOrEqual(12);
  }
  expect(MINORS_MONTHS).toBe(6);
});

it('never offers a business the value of another insurer', () => {
  for (const insurer of INSURERS) {
    expect(rowsFor(insurer).every((r) => r.insurer === null || r.insurer === insurer), insurer).toBe(true);
    expect(rowsFor(insurer).some((r) => r.for === 'minors')).toBe(false);
  }
  expect(insurerRows('bghm')).toEqual([]);
});

it('takes a stored value alone, or an own one with who set it', () => {
  const errors = (v: object) => intervalInput.safeParse({ validFrom: '2027-04-01', ...v }).error?.issues.map((i) => i.path.join('.')) ?? [];
  expect(errors({ catalogueId: 'workplace' })).toEqual([]);
  expect(errors({ catalogueId: 'erfunden' })).toEqual(['catalogueId']);
  expect(errors({ catalogueId: 'workplace', months: 24 })).toEqual(['catalogueId']);
  expect(errors({ months: 12, basis: 'own', reason: 'Passt zu unserem Betrieb' })).toEqual([]);
  expect(errors({ months: 12, basis: 'own' })).toEqual(['reason']);
  expect(errors({ months: 12, basis: 'insurer' })).toEqual(['sourceLabel']);
  expect(errors({ months: 12, once: true, basis: 'own', reason: 'Passt so' })).toEqual(['months']);
  expect(errors({})).toEqual(['months', 'basis']);
  expect(errors({ months: 12, basis: 'guide', sourceLabel: 'Hersteller', sourceUrl: 'http://example.org' })).toEqual(['sourceUrl']);
});
