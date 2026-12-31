import { Link } from 'react-router';
import { DRAWING, STATE_TEXT, STATE_TEXT_PLAN, type IntervalSource, type StandingRow, type State } from '../../../../shared/safety/status.ts';
import { useText, type TextKey, type Tx } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { Place, type PlaceForm } from './Place.tsx';

const FORM: Partial<Record<StandingRow['kind'], PlaceForm>> = { qualification: 'card', inspection: 'tag' };
/** What to do about a state, as the text of the one button; everything else is "Ansehen". */
const ACT: Partial<Record<State, TextKey>> = { missing: 'safety.act.enter', signature_missing: 'safety.act.proof', proof_missing: 'safety.act.proof', no_interval: 'safety.act.interval', defect: 'safety.act.defect', finish_instruction: 'safety.act.finish', finish_leaving: 'safety.act.finish' };
type Fmt = ReturnType<typeof useFormat>;

/** "alle 12 Monate", "einmalig" or that nobody has set one. */
export function periodText(tx: Tx, rule: Pick<IntervalSource, 'months' | 'once'> | null) {
  if (!rule) return tx('safety.rule.none');
  return rule.once ? tx('safety.rule.once') : rule.months === 1 ? tx('safety.rule.months.one') : tx('safety.rule.months.many', { count: rule.months! });
}
export const dayText = (fmt: Fmt, on: string, precision: StandingRow['duePrecision']) => (precision === 'month' ? fmt.month(on) : fmt.day(on));
/** Only lacks the paper: "bis" would read as a deadline for the paper. */
const NEXT: State[] = ['signature_missing', 'proof_missing'];

/** The words of a row of `standingRow`, in the reader's language: used by the list, the pages and the first things. */
export function useStanding() {
  const tx = useText();
  const fmt = useFormat();
  const title = (r: StandingRow) => r.title ?? tx(`safety.kind.${r.kind}` as TextKey);
  /** A plan that waits for its first inspection names its day instead of "vor Arbeitsbeginn". */
  const word = (r: StandingRow) => (r.state === 'before_start' && r.kind === 'inspection' && r.dueOn ? STATE_TEXT_PLAN[fmt.lang].replace('{day}', fmt.day(r.dueOn)) : STATE_TEXT[r.state][fmt.lang]);
  const detail = (r: StandingRow) => {
    if (r.defect) return r.defect;
    if (r.state === 'no_interval' || !r.dueOn || (r.state === 'before_start' && r.kind === 'inspection')) return undefined;
    const day = dayText(fmt, r.dueOn, r.duePrecision);
    return tx(r.state === 'overdue' ? 'safety.day.since' : r.state === 'documented' ? 'safety.day.until' : NEXT.includes(r.state) ? 'safety.day.next' : r.duePrecision === 'month' ? 'safety.day.month' : 'safety.day.on', { day });
  };
  /** Where the button leads: a missing paper of a person is filed at the instruction, not on the person's page. */
  const actTo = (r: StandingRow) => (NEXT.includes(r.state) && r.instructionId ? `/unterweisungen/${r.instructionId}` : r.path);
  return { title, word, detail, act: (r: StandingRow) => tx(ACT[r.state] ?? 'safety.act.look'), actTo };
}

/** A row as a place. `topic` replaces the first line where the page already says who or what it is about. */
export function StandingPlace({ row, topic }: { row: StandingRow; topic?: string }) {
  const s = useStanding();
  return <Place to={row.path} drawing={DRAWING[row.state]} form={FORM[row.kind]} topic={topic ?? [s.title(row), row.who].filter(Boolean).join(', ')} word={s.word(row)} detail={s.detail(row)} />;
}

/** A due day with where its period comes from: who set it, the source, and the shorter period under 18. */
export function DueDay({ row }: { row: Pick<StandingRow, 'state' | 'dueOn' | 'duePrecision' | 'rule' | 'minors'> }) {
  const tx = useText();
  const fmt = useFormat();
  return (
    <p className="due-day">
      {row.dueOn && <b>{tx(row.state === 'overdue' ? 'safety.day.since' : 'safety.day.next', { day: dayText(fmt, row.dueOn, row.duePrecision) })}</b>}
      <small><RuleText rule={row.rule} />{row.minors && <><br />{tx('safety.day.minors')}</>}</small>
    </p>
  );
}

/** "alle 12 Monate · Vorschrift: DGUV Vorschrift 1 § 4 · Quelle". A guide value is always named as one. */
export function RuleText({ rule }: { rule: IntervalSource | null }) {
  const tx = useText();
  if (!rule) return <>{tx('safety.rule.none')}</>;
  return (
    <>
      {periodText(tx, rule)}, {tx(`safety.rule.basis.${rule.basis}`)}{(rule.sourceLabel ?? rule.reason) && `: ${rule.sourceLabel ?? rule.reason}`}
      {rule.sourceUrl && <> <a href={rule.sourceUrl} target="_blank" rel="noreferrer">{tx('safety.rule.source')}</a></>}
    </>
  );
}

/** The first `max` things to do. People with the same duty in the same state are one row; it opens the first of them. */
export function firstThings(rows: StandingRow[], max = 3) {
  const groups = new Map<string, StandingRow[]>();
  for (const r of rows) {
    const key = r.personId && r.topicId ? `${r.topicId} ${r.state}` : r.key;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].slice(0, max);
}
export function FirstThings({ rows, label }: { rows: StandingRow[]; label: string }) {
  const tx = useText();
  const s = useStanding();
  const list = firstThings(rows);
  if (!list.length) return null;
  return (
    <ol className="first" aria-label={label}>
      {list.map((g, i) => {
        const r = g[0]!;
        const name = g.length > 1 ? tx('safety.row.many', { title: s.title(r), count: g.length }) : r.who ? tx('safety.row.for', { title: s.title(r), who: r.who }) : s.title(r);
        return (
          <li key={r.key}>
            <div><b>{name}</b><p>{[s.word(r), g.length === 1 && s.detail(r)].filter(Boolean).join(', ')}</p></div>
            <Link className={`btn${i === 0 ? ' btn-primary' : ''}`} to={s.actTo(r)} aria-label={`${s.act(r)}: ${name}`}>{s.act(r)}</Link>
          </li>
        );
      })}
    </ol>
  );
}
