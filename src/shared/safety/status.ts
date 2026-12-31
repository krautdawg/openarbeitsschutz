import { z } from 'zod';
import { addDays, addMonthsKeepDay, periodEnd } from '../dates.ts';
import { MINORS_MONTHS } from './catalogue.ts';
import { INTERVAL_BASES, PRECISIONS, type Precision } from './common.ts';

/** The four groups of the due list, in the order they are shown. */
export const GROUPS = ['now', 'clarify', 'soon', 'filed'] as const;
export type Group = (typeof GROUPS)[number];
/** The twelve states of an entry (design.md §3.1), then those of measures and of steps somebody has to finish. */
export const STATES = [
  'defect', 'no_interval', 'date_unclear', 'before_start', 'missing', 'overdue', 'due_today', 'signature_missing', 'proof_missing', 'due_this_month', 'due_soon', 'documented',
  'planned', 'check_effect', 'ineffective', 'finish_instruction', 'finish_leaving',
] as const;
export type State = (typeof STATES)[number];
/** Word for each state. `before_start` of an inspection plan names its day instead: STATE_TEXT_PLAN. */
export const STATE_TEXT: Record<State, { de: string; en: string }> = {
  defect: { de: 'Mangel offen', en: 'defect open' },
  no_interval: { de: 'Frist festlegen', en: 'set the interval' },
  date_unclear: { de: 'Datum unklar', en: 'date unclear' },
  before_start: { de: 'vor Arbeitsbeginn', en: 'before work starts' },
  missing: { de: 'nicht eingetragen', en: 'not entered' },
  overdue: { de: 'überfällig', en: 'overdue' },
  due_today: { de: 'heute fällig', en: 'due today' },
  signature_missing: { de: 'Unterschrift fehlt', en: 'signature missing' },
  proof_missing: { de: 'Nachweis fehlt', en: 'proof missing' },
  due_this_month: { de: 'diesen Monat fällig', en: 'due this month' },
  due_soon: { de: 'bald fällig', en: 'due soon' },
  documented: { de: 'Nachweis abgelegt', en: 'proof on file' },
  planned: { de: 'geplant', en: 'planned' },
  check_effect: { de: 'Wirksamkeit prüfen', en: 'check the effect' },
  ineffective: { de: 'neue Maßnahme nötig', en: 'new measure needed' },
  finish_instruction: { de: 'Termin durchführen oder absagen', en: 'hold or cancel the date' },
  finish_leaving: { de: 'Austritt abschließen', en: 'complete the departure' },
};
export const STATE_TEXT_PLAN = { de: 'erste Prüfung am {day}', en: 'first inspection on {day}' };

/** How the place is drawn (`data-s` in styles/place.css): the drawing only repeats the word. */
export const DRAWING: Record<State, 'ok' | 'due' | 'late' | 'gap' | 'lock' | 'unset' | 'before'> = {
  defect: 'lock', no_interval: 'unset', date_unclear: 'gap', before_start: 'before', missing: 'gap', overdue: 'late', due_today: 'due', signature_missing: 'gap', proof_missing: 'gap',
  due_this_month: 'due', due_soon: 'due', documented: 'ok', planned: 'before', check_effect: 'unset', ineffective: 'gap', finish_instruction: 'unset', finish_leaving: 'unset',
};

/** Own default for "soon", no legal value. */
export const SOON_DAYS = 30;

export interface Entry { on: string; precision: Precision; file: boolean; signed: boolean; nextDueOn?: string | null }
export interface StatusInput {
  /** The newest one on which the person was present; ties go to the later row. */
  entry: Entry | null;
  /** The rule valid today. */
  rule: { months: number | null; once: boolean } | null;
  /** An inspection of a machine: it needs an interval even before the first entry. */
  plan?: boolean;
  /** A list said "yes" without a day. */
  undated?: boolean;
  startsOn?: string | null;
  firstDueOn?: string | null;
  birthDate?: string | null;
  /** Instructions only: at the latest after six months under 18. */
  minorsRule?: boolean;
  needsSignature?: boolean;
  openDefect?: boolean;
  /** Regulated equipment: the day the period runs to, counted from the old due day (regulatedDue). */
  counted?: Due | null;
}
export interface Status {
  state: State;
  /** null = not listed yet. */
  group: Group | null;
  dueOn: string | null;
  duePrecision: Precision;
  /** The second fact, always shown beside the state; null without an entry. */
  proof: 'missing' | 'file' | 'signed' | null;
  /** The half-year period under 18 set the day. */
  minors: boolean;
}

export interface Due { on: string; precision: Precision }
const earlier = (a: Due | null, b: Due | null) => (!a ? b : !b ? a : b.on < a.on || (b.on === a.on && b.precision === 'day') ? b : a);
/** Same day `n` months later; an entry known as a month is due by the end of its due month. */
const after = (e: Due, n: number): Due => { const on = addMonthsKeepDay(e.on, n); return { on: e.precision === 'month' ? periodEnd(on, 1) : on, precision: e.precision }; };

/**
 * Equipment of Annex 2 sections 2 to 4 and Annex 3 BetrSichV, § 14 (5): the next period starts with the day the last one was
 * due, so a late inspection does not move the days that follow. Inspected before that day, it starts with the inspection,
 * with a period of more than two years only if it was more than two months early.
 * `done`: all inspections, the oldest first. Today's period is taken for all of them.
 */
export function regulatedDue(done: readonly Pick<Entry, 'on' | 'precision' | 'nextDueOn'>[], months: number, firstDueOn?: string | null): Due | null {
  let due: Due | null = firstDueOn ? { on: firstDueOn, precision: 'day' } : null;
  for (const e of done) {
    let next = after(e, months);
    if (due && e.on > (months > 24 ? addMonthsKeepDay(due.on, -2) : due.on)) for (let n = 1; ; n++) { next = after(due, n * months); if (next.on > e.on) break; }
    due = earlier(next, e.nextDueOn ? { on: e.nextDueOn, precision: 'day' } : null);
  }
  return due;
}

/** The day six months after an instruction if the person is still under 18 then, else null (D12). */
export function minorsDue(entry: Pick<Entry, 'on' | 'precision'>, birthDate: string | null | undefined): Due | null {
  if (!birthDate) return null;
  const half = after(entry, MINORS_MONTHS);
  return addMonthsKeepDay(birthDate, 18 * 12) > half.on ? half : null;
}

function dueOf(s: StatusInput, today: string): Due | null {
  const { entry: e, rule } = s;
  if (!e) return s.firstDueOn ? { on: s.firstDueOn, precision: 'day' } : s.startsOn && s.startsOn > today ? { on: s.startsOn, precision: 'day' } : null;
  return earlier(earlier(rule?.months ? (s.counted ?? after(e, rule.months)) : null, s.minorsRule ? minorsDue(e, s.birthDate) : null), e.nextDueOn ? { on: e.nextDueOn, precision: 'day' } : null);
}

/** Warns before the month begins when only the month is known. */
const isSoon = (due: Due, today: string) => (due.precision === 'month' ? `${due.on.slice(0, 7)}-01` : due.on) <= addDays(today, SOON_DAYS);

/** The one place that decides how something stands. The first line that fits counts (design.md §3.1). */
export function statusOf(s: StatusInput, today: string): Status {
  const due = dueOf(s, today);
  const e = s.entry;
  const is = (state: State, group: Group | null): Status => ({ state, group, dueOn: due?.on ?? null, duePrecision: due?.precision ?? 'day', proof: !e ? null : !e.file ? 'missing' : e.signed ? 'signed' : 'file', minors: !!(e && s.minorsRule && due) && minorsDue(e, s.birthDate)?.on === due.on });
  if (s.openDefect) return is('defect', 'now');
  // A first inspection whose day has passed is overdue, whether or not somebody has set how often.
  if (!s.rule && !(due && (e || due.on <= today)) && (e || s.plan)) return is('no_interval', 'clarify');
  if (!e && s.undated) return is('date_unclear', 'clarify');
  if (!e && due && due.on > today) return is('before_start', isSoon(due, today) ? 'soon' : null);
  if (!e && !due) return is('missing', 'now');
  if (due && due.on < today) return is('overdue', 'now');
  if (due && due.on === today) return is('due_today', 'now');
  if (s.needsSignature && !e!.signed) return is('signature_missing', 'clarify');
  if (!e!.file) return is('proof_missing', 'clarify');
  if (due?.precision === 'month' && due.on.slice(0, 7) === today.slice(0, 7)) return is('due_this_month', 'soon');
  if (due && isSoon(due, today)) return is('due_soon', 'soon');
  return is('documented', 'filed');
}

const fixed = (state: State, group: Group | null, dueOn: string | null, proof: Status['proof'] = null): Status => ({ state, group, dueOn, duePrecision: 'day', proof, minors: false });
/** Next review of an assessment: a day somebody set, so there is no proof to ask for. */
export function reviewStatus(reviewOn: string | null, today: string): Status {
  if (!reviewOn) return fixed('no_interval', 'clarify', null);
  if (reviewOn < today) return fixed('overdue', 'now', reviewOn);
  if (reviewOn === today) return fixed('due_today', 'now', reviewOn);
  return isSoon({ on: reviewOn, precision: 'day' }, today) ? fixed('due_soon', 'soon', reviewOn) : fixed('documented', 'filed', reviewOn);
}

/** A measure: done and effective are two facts. null = effective, or followed up by another one: it leaves the list. */
export function measureStatus(m: { dueOn: string; doneOn: string | null; file: boolean; effective: boolean | null; replaced: boolean }, today: string): Status | null {
  const proof = m.doneOn ? (m.file ? 'file' : 'missing') : null;
  if (m.effective) return null;
  if (m.effective === false) return m.replaced ? null : fixed('ineffective', 'now', null, proof);
  if (m.doneOn) return fixed('check_effect', 'clarify', null, proof);
  const s = reviewStatus(m.dueOn, today);
  return s.state === 'documented' ? fixed('planned', null, m.dueOn) : s;
}

/** Who set a period and where it is written; `reason` only for an own decision. */
export const intervalSource = z.object({ months: z.number().nullable(), once: z.boolean(), basis: z.enum(INTERVAL_BASES), sourceLabel: z.string().nullable(), sourceUrl: z.string().nullable(), reason: z.string().nullable(), validFrom: z.string() });
export type IntervalSource = z.infer<typeof intervalSource>;

export const STANDING_KINDS = ['instruction', 'qualification', 'inspection', 'support', 'review', 'measure', 'planned_instruction', 'leaving'] as const;
export type StandingKind = (typeof STANDING_KINDS)[number];
/** One row of the due list, the mail, the folder and the employee and equipment pages. `path`: where to act, under /app. */
export const standingRow = z.object({
  key: z.string(), kind: z.enum(STANDING_KINDS), module: z.enum(['workplace', 'records']),
  /** Name of the topic, the inspection, the assessment or the measure; null for `support`, `planned_instruction` and `leaving`, which the reader's language names. */
  title: z.string().nullable(), who: z.string().nullable(), path: z.string(),
  personId: z.uuid().nullable(), topicId: z.uuid().nullable(), equipmentId: z.uuid().nullable(), planId: z.uuid().nullable(), assessmentId: z.uuid().nullable(), measureId: z.uuid().nullable(), instructionId: z.uuid().nullable(),
  state: z.enum(STATES), group: z.enum(GROUPS).nullable(), dueOn: z.string().nullable(), duePrecision: z.enum(PRECISIONS), proof: z.enum(['missing', 'file', 'signed']).nullable(),
  /** The entry that counts; `id` is an instruction, an inspection or a care event. */
  entry: z.object({ id: z.uuid(), on: z.string(), precision: z.enum(PRECISIONS), fileId: z.uuid().nullable() }).nullable(),
  rule: intervalSource.nullable(),
  /** The half-year period under 18 decided the day, not the rule. */
  minors: z.boolean(),
  /** What the open defect is. */
  defect: z.string().nullable(),
});
export type StandingRow = z.infer<typeof standingRow>;
