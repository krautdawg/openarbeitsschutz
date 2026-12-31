import type { Insurer, IntervalBasis, TopicFrame, TopicKind } from './common.ts';

/**
 * Periods somebody else sets, with the source they were read in (design.md §3.2). Data, not logic: choosing a row copies it
 * into `interval_rule`, so a later release never changes a customer's rule. Only what was read is in here; for every other
 * insurer the list is empty and the page says so.
 */
export interface CatalogueRow {
  id: string;
  /** What the row is offered for. `minors` is read by the engine, never chosen. */
  for: 'topic' | 'support' | 'owner_training' | 'plan' | 'minors';
  /** Topic rows: the ordinance and kind of topic they fit. */
  frame?: TopicFrame;
  kind?: TopicKind;
  /** null = not bound to one insurer. */
  insurer: Insurer | null;
  months: number;
  basis: Exclude<IntervalBasis, 'own'>;
  /** The text calls the period a rule with exceptions ("in der Regel"). */
  usual?: true;
  /** A model text: selectable only with the day from which the own insurer has enacted it. */
  model?: true;
  /** Offered only for equipment marked as such. The ordinance names these as longest periods, so an own one is shorter. */
  annex3?: true;
  label: { de: string; en: string };
  source: string;
  url: string;
  readOn: string;
}

const readOn = '2026-12-29';
const VBG = 'https://cdn.vbg.de/media/656e3cf15a8a4604b60dfe7c27afad8b/dld:attachment/DGUV_Vorschrift_2_VBG.pdf';
const BGN = 'https://www.bgn.de/asd-bgn/fragen-und-antworten/DGUV_Vorschrift_2.pdf';
const BGN1 = 'https://www.bgn.de/seminare/informationen-fuer-spezielle-zielgruppen/sicherheitsbeauftragte-sibe/DGUV_Vorschrift_1.pdf';
const BGW = 'https://www.bgw-online.de/resource/blob/13906/cfaa018b4cdf630fb9b72375e906be9a/dguv-vorschrift2-betriebsaerzte-und-fachkraefte-fuer-arbeitssicherheit-data.pdf';
const ANNEX3 = 'https://www.gesetze-im-internet.de/betrsichv_2015/anhang_3.html';
const annex3 = (id: string, months: number, part: string, de: string, en: string): CatalogueRow => ({ id, for: 'plan', annex3: true, insurer: null, months, basis: 'statute', label: { de, en }, source: `Anhang 3 BetrSichV, ${part}`, url: ANNEX3, readOn });
const support = (id: string, insurer: Insurer, months: number, group: number | null, source: string, url: string): CatalogueRow => ({
  id, for: 'support', insurer, months, basis: 'insurer', source, url, readOn,
  // Annex 1 is about up to 20 employees; Annex 2, for more, names no period this app could offer.
  label: group ? { de: `Unterstützung bei der Beurteilung, bis 20 Beschäftigte, Gruppe ${group}`, en: `Support with the assessment, up to 20 employees, group ${group}` } : { de: 'Unterstützung bei der Beurteilung, bis 20 Beschäftigte', en: 'Support with the assessment, up to 20 employees' },
});

export const CATALOGUE: readonly CatalogueRow[] = [
  { id: 'workplace', for: 'topic', frame: 'workplace', kind: 'instruction', insurer: null, months: 12, basis: 'statute', label: { de: 'Arbeitsstätte', en: 'Workplace' }, source: '§ 6 Abs. 4 ArbStättV', url: 'https://www.gesetze-im-internet.de/arbst_ttv_2004/__6.html', readOn },
  { id: 'equipment', for: 'topic', frame: 'equipment', kind: 'instruction', insurer: null, months: 12, basis: 'statute', label: { de: 'Arbeitsmittel', en: 'Work equipment' }, source: '§ 12 Abs. 1 BetrSichV', url: 'https://www.gesetze-im-internet.de/betrsichv_2015/__12.html', readOn },
  { id: 'substances', for: 'topic', frame: 'substances', kind: 'instruction', insurer: null, months: 12, basis: 'statute', label: { de: 'Gefahrstoffe', en: 'Hazardous substances' }, source: '§ 14 Abs. 2 GefStoffV', url: 'https://www.gesetze-im-internet.de/gefstoffv_2010/__14.html', readOn },
  { id: 'minors', for: 'minors', insurer: null, months: 6, basis: 'statute', label: { de: 'Unter 18 Jahren', en: 'Under 18' }, source: '§ 29 Abs. 2 JArbSchG', url: 'https://www.gesetze-im-internet.de/jarbschg/__29.html', readOn },
  support('vbg-support', 'vbg', 36, null, 'VBG, Vorschrift 2, Anlage 1 Abschnitt I, in Kraft seit 01.12.2025', VBG),
  { id: 'vbg-owner', for: 'owner_training', insurer: 'vbg', months: 36, basis: 'insurer', label: { de: 'Schulung der Unternehmerin oder des Unternehmers, alternative Betreuung', en: 'Training of the owner, alternative supervision' }, source: 'VBG, Vorschrift 2, Anlage 3, in Kraft seit 01.12.2025', url: VBG, readOn },
  support('bgn-support-1', 'bgn', 12, 1, 'BGN, Vorschrift 2, Anlage 1 Abschnitt I, Tabelle 1, in Kraft seit 01.01.2026', BGN),
  support('bgn-support-2', 'bgn', 36, 2, 'BGN, Vorschrift 2, Anlage 1 Abschnitt I, Tabelle 1, in Kraft seit 01.01.2026', BGN),
  support('bgn-support-3', 'bgn', 60, 3, 'BGN, Vorschrift 2, Anlage 1 Abschnitt I, Tabelle 1, in Kraft seit 01.01.2026', BGN),
  { id: 'bgn-instruction', for: 'topic', frame: 'none', kind: 'instruction', insurer: 'bgn', months: 12, basis: 'insurer', label: { de: 'Unterweisung', en: 'Instruction' }, source: 'BGN, Vorschrift 1, § 4 Abs. 1, in Kraft seit 01.01.2015', url: BGN1, readOn },
  { id: 'bgn-first-aid', for: 'topic', frame: 'none', kind: 'qualification', insurer: 'bgn', months: 24, basis: 'insurer', usual: true, label: { de: 'Fortbildung in Erster Hilfe', en: 'First-aid refresher' }, source: 'BGN, Vorschrift 1, § 26 Abs. 3, in Kraft seit 01.01.2015', url: BGN1, readOn },
  support('bgw-support-2', 'bgw', 36, 2, 'BGW, Vorschrift 2, Anlage 1 Abschnitt I, Ausgabe 05/2026', BGW),
  support('bgw-support-3', 'bgw', 60, 3, 'BGW, Vorschrift 2, Anlage 1 Abschnitt I, Ausgabe 05/2026', BGW),
  { id: 'model-first-aid', for: 'topic', frame: 'none', kind: 'qualification', insurer: null, months: 36, basis: 'guide', usual: true, model: true, label: { de: 'Fortbildung in Erster Hilfe (Mustertext, bei Deinem Unfallversicherungsträger noch nicht unbedingt in Kraft)', en: 'First-aid refresher (model text, not necessarily in force at your accident insurer yet)' }, source: 'DGUV, Mustertext der Vorschrift 1, § 26 Abs. 3, Stand 12/2026', url: 'https://publikationen.dguv.de/widgets/pdf/download/article/5316', readOn },
  { id: 'extinguisher', for: 'plan', insurer: null, months: 24, basis: 'guide', label: { de: 'Wartung Feuerlöscher (der Hersteller kann länger erlauben, eine kürzere Herstellerfrist zählt)', en: 'Fire extinguisher maintenance (the maker may allow longer, a shorter maker\'s period counts)' }, source: 'ASR A2.2, Nr. 7.4.2', url: 'https://www.baua.de/DE/Angebote/Regelwerk/ASR/pdf/ASR-A2-2.pdf?__blob=publicationFile', readOn },
  annex3('crane', 12, 'Abschnitt 1, Tabellen 1 und 2', 'Kran, durch eine befähigte Person (fahrbarer Turmdrehkran: halbjährlich; für einige Krane kommt eine eigene Prüfung durch Prüfsachverständige dazu)', 'Crane, by a competent person (mobile tower crane: every six months; some cranes also need a separate inspection by an authorised expert)'),
  annex3('lpg-portable', 24, 'Abschnitt 2, Tabelle 1', 'Flüssiggasanlage, ortsveränderlich oder in und an Fahrzeugen', 'Liquid gas plant, portable or in and on vehicles'),
  annex3('lpg-fixed', 48, 'Abschnitt 2, Tabelle 1', 'Flüssiggasanlage, ortsfest', 'Liquid gas plant, fixed'),
  annex3('lpg-yearly', 12, 'Abschnitt 2, Tabelle 1', 'Flüssiggas in Räumen unter Erdgleiche, Räucheranlage, Baumaschine, Entnahme aus der Flüssigphase, Fahrzeug mit Flüssiggasmotor außerhalb der StVZO', 'Liquid gas in rooms below ground level, smoking plant, construction machine, withdrawal from the liquid phase, vehicle with a liquid gas engine outside the road traffic licensing rules'),
  annex3('stage', 12, 'Abschnitt 3', 'Maschinentechnik für Bühne und Veranstaltung, durch eine befähigte Person (dazu alle vier Jahre durch Prüfsachverständige)', 'Stage and event machinery, by a competent person (also every four years by an authorised expert)'),
];

export const catalogueRow = (id: string) => CATALOGUE.find((r) => r.id === id);
/** Under 18, an instruction is repeated after this many months at the latest. */
export const MINORS_MONTHS = catalogueRow('minors')!.months;
/** Values of one insurer. Empty = none read: the page says "Für diesen Unfallversicherungsträger sind keine Werte hinterlegt". */
export const insurerRows = (insurer: Insurer) => CATALOGUE.filter((r) => r.insurer === insurer);
/** What the page offers a business: rows of its own insurer first, then those of everybody; never those of another insurer. */
export const rowsFor = (insurer: Insurer) => [...insurerRows(insurer), ...CATALOGUE.filter((r) => r.insurer === null && r.for !== 'minors')];
