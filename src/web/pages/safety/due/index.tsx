import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { Me } from '../../../../shared/auth.ts';
import type { Gap } from '../../../../shared/safety/business.ts';
import { daysUntil, type DueList as Due } from '../../../../shared/safety/due.ts';
import { STATE_TEXT, type StandingRow } from '../../../../shared/safety/status.ts';
import { useText, type TextKey } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { FirstThings, RuleText, StandingPlace, useStanding } from '../shared/standing.tsx';
import './due.css';

/** Kinds whose day the business has set itself: there is no period with a source. */
const OWN_DAY: Partial<Record<StandingRow['kind'], TextKey>> = { review: 'due.src.review', measure: 'due.src.measure', planned_instruction: 'due.src.planned', leaving: 'due.src.leaving' };
/** States about a missing paper or a missing period: their day is not the point. */
const UNDATED: StandingRow['state'][] = ['documented', 'signature_missing', 'proof_missing', 'no_interval', 'defect'];

function Row({ row, today }: { row: StandingRow; today: string }) {
  const tx = useText();
  const { lang } = useFormat();
  const s = useStanding();
  const days = row.dueOn && row.duePrecision === 'day' && !UNDATED.includes(row.state) ? daysUntil(today, row.dueOn) : null;
  const when = days === null ? null : days === 0 ? tx('due.day.today') : days === -1 ? tx('due.day.late.one') : days < 0 ? tx('due.day.late.many', { count: -days }) : days === 1 ? tx('due.day.in.one') : tx('due.day.in.many', { count: days });
  const src = OWN_DAY[row.kind];
  return (
    <li>
      <StandingPlace row={row} />
      <p className="due-facts">
        {when && <b>{when}</b>}
        {row.proof === 'missing' && row.state !== 'proof_missing' && row.state !== 'signature_missing' && <>{STATE_TEXT.proof_missing[lang]}<br /></>}
        {src ? tx(src) : <RuleText rule={row.rule} />}
        {row.minors && <><br />{tx('safety.day.minors')}</>}
      </p>
      <Link className="btn" to={s.actTo(row)} aria-label={`${s.act(row)}: ${[s.title(row), row.who].filter(Boolean).join(', ')}`}>{s.act(row)}</Link>
    </li>
  );
}

/**
 * The due list on the overview (design.md §6): first things, then the four groups, "filed" folded. The overview frame draws
 * the heading of the section and shows it only when the reader may see a module.
 */
export function DueList(_: { me: Me }) {
  const tx = useText();
  // Read again on every visit: any page behind a row may have changed it.
  const { data, error } = useQuery({ queryKey: ['due'], queryFn: () => api<Due>('/due'), refetchOnMount: 'always' });
  if (error) return <div className="alert alert-error" role="alert">{error instanceof ApiError ? error.problem.title : tx('shell.failed')}</div>;
  if (!data) return <div className="places" aria-busy="true"><div className="skeleton-place" /><div className="skeleton-place" /><div className="skeleton-place" /></div>;
  const { groups, today } = data;
  const rows = (list: StandingRow[]) => <ul className="due-rows">{list.map((r) => <Row key={r.key} row={r} today={today} />)}</ul>;
  return (
    <>
      <FirstThings rows={[...groups.now, ...groups.clarify, ...groups.soon]} label={tx('due.first')} />
      {(['now', 'clarify', 'soon'] as const).map((g) => groups[g].length > 0 && (
        <section key={g} className="due-group" aria-labelledby={`due-${g}`}>
          <h3 id={`due-${g}`}>{tx(`safety.group.${g}`)} <span className="count num">{groups[g].length}</span></h3>
          {rows(groups[g])}
        </section>
      ))}
      {groups.filed.length > 0 && (
        <details className="due-group">
          <summary><ChevronRight size={20} aria-hidden />{tx('safety.group.filed')} <span className="count num">{groups.filed.length}</span></summary>
          {rows(groups.filed)}
        </details>
      )}
    </>
  );
}

/** What nobody has entered (GET /gaps), below the due list. Draws its own section with the heading `overview.section.gaps`, nothing without gaps. */
export function GapList(_: { me: Me }) {
  const tx = useText();
  const { data, error } = useQuery({ queryKey: ['gaps'], queryFn: () => api<Gap[]>('/gaps'), refetchOnMount: 'always' });
  if (!error && !data?.length) return null;
  // The heading says it already; the same text needs it in the folder.
  const lead = `${tx('overview.section.gaps')}: `;
  const what = (t: string) => (t.startsWith(lead) ? t.charAt(lead.length).toUpperCase() + t.slice(lead.length + 1) : t);
  return (
    <section className="section" aria-labelledby="gaps">
      <h2 id="gaps">{tx('overview.section.gaps')}</h2>
      {error ? <div className="alert alert-error" role="alert">{error instanceof ApiError ? error.problem.title : tx('shell.failed')}</div> : (
        <ul className="gap-rows">
          {data!.map((g) => (
            <li key={g.key}>
              <Link className="go" to={g.path}><span>{what(g.text)}</span><ChevronRight size={20} aria-hidden /></Link>
              {g.source && <p>{g.source.url ? <a href={g.source.url} target="_blank" rel="noreferrer">{g.source.label}</a> : g.source.label}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
