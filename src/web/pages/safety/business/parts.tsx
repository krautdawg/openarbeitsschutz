import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Business } from '../../../../shared/safety/business.ts';
import type { FileModule } from '../../../../shared/safety/common.ts';
import type { IntervalRule } from '../../../../shared/safety/intervals.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { ProofUpload, type Proof } from '../shared/ProofUpload.tsx';
import { RuleText } from '../shared/standing.tsx';
import './business.css';

/** The same key as in the settings page for agents. */
export const useBusiness = () => useQuery({ queryKey: ['business'], queryFn: () => api<Business>('/business') });

/** A write with its busy state and its problem. What it changed shows on many pages, so all of them load again. */
export function useSave() {
  const tx = useText();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ApiError>();
  const save = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setSaved(false);
    setError(undefined);
    try {
      await work();
      await qc.invalidateQueries();
      setSaved(true);
      return true;
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError({ type: 'unknown', title: tx('shell.failed'), status: 0 });
      // Somebody else was faster: load what is there now.
      if (e.problem.status === 412) void qc.invalidateQueries();
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** A mistake found before sending, shown where one from the server would be. */
  const refuse = (field: string, message: string) => setError(new ApiError({ type: 'validation', title: tx('business.check'), status: 400, errors: [{ field, message }] }));
  return { busy, saved, error, save, refuse };
}
export type Save = ReturnType<typeof useSave>;

/** What went wrong, unless the form shows it at one of its `fields`. */
export function Trouble({ error, fields = [] }: { error: ApiError | undefined; fields?: readonly string[] }) {
  if (!error) return null;
  const elsewhere = error.problem.errors?.filter((e) => !fields.includes(e.field)) ?? [];
  if (error.problem.errors?.length && !elsewhere.length) return null;
  return <div className="alert alert-error" role="alert"><b>{error.problem.title}</b> {elsewhere.length ? elsewhere.map((e) => e.message).join(' ') : error.problem.detail}</div>;
}

export function SaveRow({ state, children }: { state: Save; children?: ReactNode }) {
  const tx = useText();
  return (
    <div className="actions-row save-row">
      <button className="btn btn-primary" disabled={state.busy} aria-busy={state.busy || undefined}>{tx('shell.save')}</button>
      {children}
      <span role="status">{state.saved && tx('business.saved')}</span>
    </div>
  );
}

/** The upload place for those who may change it, the plain link for everybody else. */
export function ProofPart({ module, label, value, onChange, may }: { module: FileModule; label: string; value: Proof | null; onChange: (p: Proof) => void; may: boolean }) {
  const tx = useText();
  if (may) return <div className="field"><span className="label">{label}</span><ProofUpload module={module} label={label} value={value} onChange={onChange} /></div>;
  return <div className="field"><span className="label">{label}</span><p>{value ? <a href={`/api/v1/safety-files/${value.id}?inline=true`} target="_blank" rel="noreferrer">{value.name}</a> : tx('business.proof.none')}</p></div>;
}

/** Periods, newest first: what is still to come, what holds today, and what held before. */
export function Rules({ rules, today }: { rules: IntervalRule[]; today: string }) {
  const tx = useText();
  const fmt = useFormat();
  const current = rules.find((r) => r.validFrom <= today);
  return (
    <ul className="rows rules">
      {rules.map((r) => (
        <li key={r.id}>
          <b>{tx(r === current ? 'business.rule.now' : r.validFrom > today ? 'business.rule.later' : 'business.rule.before', { day: fmt.day(r.validFrom) })}</b>
          <span><RuleText rule={r} />{r.readOn && `, ${tx('safety.rule.read', { day: fmt.day(r.readOn) })}`}</span>
        </li>
      ))}
    </ul>
  );
}

export function Loading({ title, error }: { title: string; error: Error | null }) {
  return <section><h2>{title}</h2>{error ? <p className="alert alert-error" role="alert">{error.message}</p> : <div className="skeleton" style={{ height: 104 }} />}</section>;
}
