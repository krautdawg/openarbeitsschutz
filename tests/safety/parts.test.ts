import { createElement as h, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { rowsFor } from '../../src/shared/safety/catalogue.ts';
import { STATES, type StandingRow } from '../../src/shared/safety/status.ts';
import { IntervalForm } from '../../src/web/pages/safety/shared/IntervalForm.tsx';
import { PlaceWord } from '../../src/web/pages/safety/shared/Place.tsx';
import { DueDay, FirstThings, StandingPlace } from '../../src/web/pages/safety/shared/standing.tsx';

const html = (el: ReactElement) => renderToStaticMarkup(h(MemoryRouter, null, el)).replace(/\u00a0/g, ' ');
const rule: StandingRow['rule'] = { validFrom: '2025-01-01', months: 12, once: false, basis: 'statute', sourceLabel: '§ 6 Abs. 4 ArbStättV', sourceUrl: 'https://www.gesetze-im-internet.de/arbst_ttv_2004/__6.html', reason: null };
const row = (more: Partial<StandingRow> = {}): StandingRow => ({ key: 'k', kind: 'instruction', state: 'overdue', group: 'now', title: 'Allgemeine Unterweisung', who: 'Weiß, Jörg', dueOn: '2027-03-10', duePrecision: 'day', minors: false, defect: null, rule, path: '/beschaeftigte/x', personId: 'p1', topicId: 't1', ...more } as StandingRow);

describe('shared parts', () => {
  it('a place says its state in words and is one link', () => {
    const out = html(h(StandingPlace, { row: row() }));
    expect(out).toMatch(/^<a class="place" data-s="\w+" data-form="list" href="\/beschaeftigte\/x"/);
    expect(out).toContain('überfällig');
    expect(out).toContain('seit 10.03.2027');
    expect(html(h(StandingPlace, { row: row({ kind: 'inspection', state: 'due_this_month', dueOn: '2027-03-31', duePrecision: 'month' }) }))).toContain('im März 2027');
    expect(html(h(StandingPlace, { row: row({ state: 'signature_missing', dueOn: '2028-01-20' }) }))).toContain('nächster Termin 20.01.2028');
    // Every state has a word; without a day none is made up.
    for (const state of STATES) expect(html(h(StandingPlace, { row: row({ state, dueOn: null }) })), state).toMatch(/<b>[^<]{3,}<\/b><\/span>/);
    expect(html(h(PlaceWord, { drawing: 'gap', children: 'fehlt' }))).toMatch(/aria-hidden="true".*fehlt/);
  });

  it('a due day names the period, who set it and the source', () => {
    const out = html(h(DueDay, { row: row({ minors: true }) }));
    for (const part of ['10.03.2027', 'alle 12 Monate, Vorschrift: § 6 Abs. 4 ArbStättV', 'href="https://www.gesetze-im-internet.de/arbst_ttv_2004/__6.html"', 'Unter 18']) expect(out).toContain(part);
    expect(html(h(DueDay, { row: row({ rule: null, dueOn: null }) }))).toContain('keine Frist festgelegt');
  });

  it('the first things put people with the same duty in one row, at most three rows, one filled button', () => {
    const out = html(h(FirstThings, { label: 'Zuerst', rows: [row(), row({ key: 'k2', personId: 'p2', who: 'Demir, Ayla' }), ...['a', 'b', 'c'].map((key) => row({ key, kind: 'inspection', personId: null, topicId: null, title: 'Prüfung', who: key }))] }));
    expect(out).toContain('Allgemeine Unterweisung, 2 Personen');
    expect(out.match(/<li>/g)).toHaveLength(3);
    expect(out.match(/btn-primary/g)).toHaveLength(1);
  });

  it('the interval form offers stored values with source and reading day, and an own one', () => {
    const rows = rowsFor('bghm').filter((r) => r.for === 'topic');
    const out = html(h(IntervalForm, { path: '/x', rows, today: '2027-03-15', onSaved: () => undefined }));
    expect(out.match(/type="radio"/g)).toHaveLength(rows.length + 1);
    expect(out).toContain('gelesen am');
    expect(out).toContain('Zeigen, was sich ändert');
    expect(html(h(IntervalForm, { path: '/x', rows: [], today: '2027-03-15', onSaved: () => undefined }))).toContain('keine Werte hinterlegt');
  });
});
