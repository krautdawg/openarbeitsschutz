import './equipment.css';
import { useDeferredValue, useState, type ReactNode } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ArrowLeft, Search } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Insurer } from '../../../../shared/safety/common.ts';
import { rowsFor } from '../../../../shared/safety/catalogue.ts';
import type { Equipment as Item, EquipmentRow, Inspection, InspectionPlan } from '../../../../shared/safety/equipment.ts';
import { DRAWING, type State } from '../../../../shared/safety/status.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { IntervalForm } from '../shared/IntervalForm.tsx';
import { Place, PlaceWord } from '../shared/Place.tsx';
import { dayText, DueDay, RuleText, StandingPlace, useStanding } from '../shared/standing.tsx';
import { CloseDefectForm, EquipmentForm, InspectionForm, PlanForm, ProofForm, RemoveProofForm, RetireForm } from './forms.tsx';

const nameOf = (e: Pick<Item, 'number' | 'name'>) => [e.number, e.name].filter(Boolean).join(' ');
/** Somebody has to inspect now or soon: those go on the sheet to print. */
const TO_INSPECT: State[] = ['overdue', 'due_today', 'due_this_month', 'due_soon', 'missing'];
/** What shows equipment or counts what is due. */
export const refresh = (qc: QueryClient) => Promise.all(['equipment', 'due', 'overview', 'overview-counts'].map((k) => qc.invalidateQueries({ queryKey: [k] })));

/** /geraete/:id? */
export function Equipment({ me }: { me: Me }) {
  const { id } = useParams();
  const write = me.permissions.records === 'write';
  return id ? <One key={id} id={id} write={write} /> : <Wall write={write} canImport={write && me.permissions.persons === 'write'} />;
}

function Wall({ write, canImport }: { write: boolean; canImport: boolean }) {
  const tx = useText();
  const go = useNavigate();
  const qc = useQueryClient();
  useTitle(tx('equipment.title'));
  const [q, setQ] = useState('');
  const [retired, setRetired] = useState(false);
  const [adding, setAdding] = useState(false);
  const search = useDeferredValue(q.trim());
  const list = useInfiniteQuery({
    queryKey: ['equipment', 'list', search, retired], initialPageParam: '', getNextPageParam: (p: { nextCursor: string | null }) => p.nextCursor,
    queryFn: ({ pageParam }) => api<{ items: EquipmentRow[]; nextCursor: string | null }>(`/equipment?${new URLSearchParams({ limit: '100', retired: String(retired), ...(search && { q: search }), ...(pageParam && { cursor: pageParam }) })}`),
    placeholderData: (d) => d,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const sheet = rows.flatMap((e) => e.standing).filter((s) => TO_INSPECT.includes(s.state)).slice(0, 100);
  const add = write && <button className="btn btn-primary" onClick={() => setAdding(true)}>{tx('equipment.new')}</button>;
  const take = canImport && <Link className="btn" to="/uebernahme">{tx('equipment.import.title')}</Link>;
  return (
    <div className="page eq">
      <PageHead title={tx('equipment.title')} intro={tx('equipment.intro')} actions={rows.length > 0 && <>{add}{take}</>} />
      {(rows.length > 0 || search || retired) && (
        <div className="toolbar">
          <label className="search"><Search size={18} aria-hidden /><span className="sr-only">{tx('equipment.search')}</span><input className="input" type="search" value={q} placeholder={tx('equipment.search')} onChange={(e) => setQ(e.target.value)} /></label>
          <div className="segmented" role="group" aria-label={tx('equipment.show')}>{[false, true].map((r) => <button key={String(r)} aria-pressed={retired === r} onClick={() => setRetired(r)}>{tx(r ? 'equipment.show.retired' : 'equipment.show.active')}</button>)}</div>
          {sheet.length > 0 && <a className="btn" href={`/api/v1/equipment/inspection-sheet.pdf?${sheet.map((s) => `planIds=${s.planId}`).join('&')}`} target="_blank" rel="noreferrer">{tx(sheet.length === 1 ? 'equipment.sheet.one' : 'equipment.sheet.many', { count: sheet.length })}</a>}
        </div>
      )}
      {list.isPending ? <ul className="things" aria-busy="true" aria-label={tx('equipment.loading')}>{[1, 2, 3, 4, 5].map((n) => <li key={n} className="skeleton-place" />)}</ul>
        : list.isError ? <Failed onRetry={() => void list.refetch()} />
        : rows.length === 0 ? (search || retired
          ? <div className="empty-state"><h2>{tx(search ? 'equipment.none.found' : 'equipment.none.retired')}</h2></div>
          : <div className="empty-state"><h2>{tx('equipment.none')}</h2><p>{tx('equipment.none.hint')}</p><div className="actions-row">{add}{take}</div></div>)
        : <ul className="things" aria-label={tx('equipment.title')}>{rows.map((e) => <li key={e.id}><Tag e={e} /></li>)}</ul>}
      {list.hasNextPage && <div className="actions-row"><button className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tx('equipment.more')}</button></div>}
      {adding && <EquipmentForm onClose={() => setAdding(false)} onSaved={(id) => { void refresh(qc); void go(`/geraete/${id}`); }} />}
    </div>
  );
}

/** One piece on the wall: its most urgent inspection, and how many others there are. */
function Tag({ e }: { e: EquipmentRow }) {
  const tx = useText();
  const fmt = useFormat();
  const s = useStanding();
  const [first, ...rest] = e.standing;
  const to = `/geraete/${e.id}`;
  const topic = nameOf(e);
  if (e.retiredOn) return <Place to={to} form="tag" drawing="else" topic={topic} word={tx('equipment.retired')} detail={fmt.day(e.retiredOn)} />;
  if (!first) return <Place to={to} form="tag" drawing="unset" topic={topic} word={tx('equipment.noPlan')} detail={e.location} />;
  return <Place to={to} form="tag" drawing={DRAWING[first.state]} topic={topic} word={s.word(first)} detail={[s.detail(first), rest.length > 0 && tx(rest.length === 1 ? 'equipment.rest.one' : 'equipment.rest.many', { count: rest.length })].filter(Boolean).join(', ') || e.location} />;
}

export function Failed({ onRetry }: { onRetry: () => void }) {
  const tx = useText();
  return <div className="empty-state" role="alert"><h2>{tx('equipment.failed')}</h2><p>{tx('equipment.failed.hint')}</p><button className="btn" onClick={onRetry}>{tx('equipment.retry')}</button></div>;
}
const Back = () => { const tx = useText(); return <Link className="back" to="/geraete"><ArrowLeft size={18} aria-hidden /> {tx('equipment.title')}</Link>; };

function One({ id, write }: { id: string; write: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const qc = useQueryClient();
  const [form, setForm] = useState<ReactNode>(null);
  const item = useQuery({ queryKey: ['equipment', id], queryFn: () => api<Item>(`/equipment/${id}`), retry: (n, err) => n < 2 && !(err instanceof ApiError && err.problem.status < 500) });
  const e = item.data;
  const gone = item.error instanceof ApiError && item.error.problem.status < 500;
  const title = e ? nameOf(e) : tx(gone ? 'equipment.gone' : 'equipment.title');
  useTitle(title);
  const done = {
    onClose: () => setForm(null),
    onSaved: () => { setForm(null); void refresh(qc); },
  };
  if (!e) return <div className="page eq"><Back /><PageHead title={title} intro={gone ? tx('equipment.gone.hint') : undefined} />{item.isPending ? <div className="skeleton-place" aria-busy="true" aria-label={tx('equipment.loading')} /> : !gone && <Failed onRetry={() => void item.refetch()} />}</div>;
  const active = write && !e.retiredOn;
  const facts = [e.location, e.pieces > 1 && tx('equipment.piecesOf', { count: e.pieces }), e.supervised && tx('equipment.supervised.short'), e.annex3 && tx('equipment.annex3.short'), e.retiredOn && tx('equipment.retiredSince', { day: fmt.day(e.retiredOn) })].filter(Boolean).join(', ');
  return (
    <div className="page eq">
      <Back />
      <PageHead title={title} intro={facts || undefined} actions={active && <><button className="btn" onClick={() => setForm(<EquipmentForm e={e} {...done} />)}>{tx('equipment.edit')}</button><button className="btn btn-ghost" onClick={() => setForm(<RetireForm e={e} {...done} />)}>{tx('equipment.retire')}</button></>} />
      {e.plans.length === 0 && <div className="empty-state"><h2>{tx('equipment.plan.none')}</h2><p>{tx('equipment.plan.none.hint')}</p></div>}
      {e.plans.map((p) => <Plan key={p.id} e={e} p={p} write={write} active={active} open={setForm} done={done} />)}
      {active && <div className="actions-row" style={{ marginTop: 'var(--s-6)' }}><button className={`btn${e.plans.length ? '' : ' btn-primary'}`} onClick={() => setForm(<PlanForm e={e} {...done} />)}>{tx('equipment.plan.new')}</button></div>}
      {form}
    </div>
  );
}

function Plan({ e, p, write, active, open, done }: { e: Item; p: InspectionPlan; write: boolean; active: boolean; open: (form: ReactNode) => void; done: { onClose: () => void; onSaved: () => void } }) {
  const tx = useText();
  const fmt = useFormat();
  const s = p.standing;
  const usable = active && !!s;
  const enter = <button className={`btn${s?.state === 'no_interval' ? '' : ' btn-primary'}`} onClick={() => open(<InspectionForm e={e} plan={p} {...done} />)}>{tx('equipment.result.new')}</button>;
  const interval = <button className={`btn${s?.state === 'no_interval' ? ' btn-primary' : ''}`} onClick={() => open(<IntervalSheet e={e} p={p} {...done} />)}>{tx(p.rules.length ? 'equipment.interval.change' : 'equipment.interval.set')}</button>;
  return (
    <section className="plan" aria-labelledby={`p-${p.id}`}>
      {s ? <StandingPlace row={{ ...s, path: '' }} topic={p.name} /> : <Place form="tag" drawing="else" topic={p.name} word={tx(p.endedOn ? 'equipment.plan.over' : 'equipment.retired')} detail={fmt.day(p.endedOn ?? e.retiredOn)} />}
      <div>
        <h2 id={`p-${p.id}`}>{p.name}</h2>
        {s && <DueDay row={s} />}
        {s?.dueOn && p.inspections[0]?.nextDueOn === s.dueOn && <p className="hint">{tx('equipment.next.fromReport')}</p>}
        {active && <div className="actions-row">{usable && (s?.state === 'no_interval' ? <>{interval}{enter}</> : <>{enter}{interval}</>)}{usable && <a className="btn btn-ghost" href={`/api/v1/equipment/inspection-sheet.pdf?planIds=${p.id}`} target="_blank" rel="noreferrer">{tx('equipment.sheet')}</a>}<button className="btn btn-ghost" onClick={() => open(<PlanForm e={e} plan={p} {...done} />)}>{tx('equipment.plan.edit')}</button></div>}
        <h3>{tx('equipment.history')}</h3>
        {p.inspections.length === 0 ? <p className="muted">{tx('equipment.history.none')}</p> : <ul className="log">{p.inspections.map((i) => <Entry key={i.id} e={e} p={p} i={i} write={write} open={open} done={done} />)}</ul>}
        {p.rules.length > 1 && <details><summary>{tx('equipment.rules')}</summary><ul className="changes">{p.rules.map((r) => <li key={r.id}>{tx('safety.rule.from', { day: fmt.day(r.validFrom) })}<span><RuleText rule={r} /></span></li>)}</ul></details>}
      </div>
    </section>
  );
}

function Entry({ e, p, i, write, open, done }: { e: Item; p: InspectionPlan; i: Inspection; write: boolean; open: (form: ReactNode) => void; done: { onClose: () => void; onSaved: () => void } }) {
  const tx = useText();
  const fmt = useFormat();
  const defect = i.result === 'defect';
  const lacks = !i.file ? 'equipment.report.missing' : p.needsSignature && !i.signed ? 'equipment.signed.missing' : 'equipment.report.filed';
  const on = dayText(fmt, i.doneOn, i.donePrecision);
  const act = (label: string, form: ReactNode, look = 'linklike') => <button className={look} aria-label={`${label}: ${on}`} onClick={() => open(form)}>{label}</button>;
  return (
    <li>
      <p><b>{on}</b></p>
      <div>
        <p>{defect ? <PlaceWord form="tag" drawing={i.defectClosedOn ? 'else' : 'lock'}>{tx(i.defectClosedOn ? 'equipment.defect.was' : 'equipment.defect.open')}: {i.defect}</PlaceWord> : tx('equipment.result.ok')}</p>
        {i.defectClosedOn && <small>{tx('equipment.defect.closed', { day: fmt.day(i.defectClosedOn), note: i.defectClosedNote ?? '' })}</small>}
        <small>{[i.inspectorName, i.scope, i.nextDueOn && tx('equipment.next.short', { day: fmt.day(i.nextDueOn) })].filter(Boolean).join(', ')}</small>
        <p><PlaceWord drawing={lacks === 'equipment.report.filed' ? 'ok' : 'gap'}>{tx(lacks)}{i.file && <>: <a href={`/api/v1/safety-files/${i.file.id}?inline=true`} target="_blank" rel="noreferrer">{i.file.name}</a></>}</PlaceWord></p>
      </div>
      {write && (
        <div className="actions-inline">
          {defect && !i.defectClosedOn && act(tx('equipment.defect.close'), <CloseDefectForm i={i} {...done} />, 'btn')}
          {act(tx(i.file ? 'equipment.report.change' : 'equipment.report.add'), <ProofForm i={i} {...done} />)}
          {i.file ? act(tx('equipment.report.remove'), <RemoveProofForm i={i} {...done} />) : act(tx('equipment.correct'), <InspectionForm e={e} plan={p} i={i} {...done} />)}
        </div>
      )}
    </li>
  );
}

function IntervalSheet({ e, p, onClose, onSaved }: { e: Pick<Item, 'name' | 'annex3'>; p: InspectionPlan; onClose: () => void; onSaved: () => void }) {
  const tx = useText();
  // Values of one insurer are only offered to its own businesses, the one for extinguishers only for extinguishers: the form ticks the first.
  const business = useQuery({ queryKey: ['business'], queryFn: () => api<{ insurer: Insurer }>('/business'), retry: false });
  return (
    <Sheet open title={tx('equipment.interval.of', { name: p.name })} onClose={onClose}>
      {business.isPending ? <div className="skeleton-place" aria-busy="true" /> : <IntervalForm path={`/inspection-plans/${p.id}/intervals`} rows={rowsFor(business.data?.insurer ?? 'unknown').filter((r) => r.for === 'plan' && (r.annex3 ? e.annex3 : /lösch|exting/i.test(e.name)))} hint={tx(e.annex3 ? 'equipment.interval.annex3' : 'equipment.interval.hint')} today={todayLocal()} onSaved={onSaved} onCancel={onClose} />}
    </Sheet>
  );
}
