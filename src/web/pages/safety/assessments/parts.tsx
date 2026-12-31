import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { AssessmentRow } from '../../../../shared/safety/assessments.ts';
import type { Origin } from '../../../../shared/safety/common.ts';
import type { Activity } from '../../../../shared/safety/topics.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { Place } from '../shared/Place.tsx';

type At = (field: string) => string | undefined;
export const value = (f: FormData, name: string) => String(f.get(name) ?? '').trim() || null;

/** After a write everything this lane shows is read again; so are the numbers of the overview. */
export function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(['assessments', 'assessment', 'measures', 'overview-counts'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

/** One write: one button that saves it, one place that says what went wrong. Messages for a field without an input are listed there too. */
export function WriteForm({ label, action, danger, save, onCancel, children }: { label: string; action: string; danger?: boolean; save: (f: FormData) => Promise<unknown>; onCancel?: () => void; children?: (at: At) => ReactNode }) {
  const tx = useText();
  const refresh = useRefresh();
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await save(f);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError({ type: 'network', title: tx('shell.failed'), status: 0 }));
    } finally {
      setBusy(false);
    }
  }
  const asked = new Set<string>();
  const fields = children?.((field) => { asked.add(field); return error?.fieldError(field); });
  const rest = error?.problem.errors?.filter((x) => !asked.has(x.field)).map((x) => x.message) ?? [];
  return (
    <form className="form" noValidate aria-label={label} onSubmit={submit}>
      {fields}
      {error && <div className="alert alert-error" role="alert">{[tx('assessment.notSaved'), error.problem.title, error.problem.detail, ...rest].filter(Boolean).join(' ')}</div>}
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy} aria-busy={busy}>{action}</button>
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('shell.cancel')}</button>}
      </div>
    </form>
  );
}

export function Area({ label, name, hint, error, ...rest }: { label: string; name: string; hint?: string; error?: string; defaultValue?: string; maxLength?: number; autoFocus?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} name={name} className="textarea" aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined} {...rest} />
      {error ? <span id={`${id}-error`} className="error" role="alert">{error}</span> : hint && <span id={`${id}-hint`} className="hint">{hint}</span>}
    </div>
  );
}

/** One of a few answers, all of them in sight. */
export function Choice({ legend, name, options, defaultValue, onChange, error }: { legend: string; name: string; options: { value: string; label: string; hint?: string }[]; defaultValue?: string; onChange?: (value: string) => void; error?: string }) {
  return (
    <fieldset className="gbu-choice">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="choice">
          <input type="radio" name={name} value={o.value} defaultChecked={o.value === defaultValue} onChange={() => onChange?.(o.value)} />
          <b>{o.label}</b>
          {o.hint && <small>{o.hint}</small>}
        </label>
      ))}
      {error && <span className="error" role="alert">{error}</span>}
    </fieldset>
  );
}

/** The two ways to an assessment (design.md §3.5). */
export function OriginChoice({ initial = 'file' }: { initial?: Origin }) {
  const tx = useText();
  return <Choice legend={tx('assessment.origin')} name="origin" defaultValue={initial} options={(['file', 'own'] as const).map((o) => ({ value: o, label: tx(`assessment.origin.${o}`), hint: tx(`assessment.origin.${o}.hint`) }))} />;
}

/** Which activities an assessment covers. Reads nothing into the form while the list is not there, so saving cannot empty it. */
export function ActivityChoice({ chosen }: { chosen: AssessmentRow['activities'] }) {
  const tx = useText();
  const { data } = useQuery({ queryKey: ['activities'], queryFn: () => api<Activity[]>('/activities'), retry: false });
  const today = todayLocal();
  const has = (id: string) => chosen.some((c) => c.id === id);
  const list = data?.filter((a) => has(a.id) || !a.endedOn || a.endedOn >= today);
  return (
    <fieldset className="gbu-choice">
      <legend>{tx('assessment.activities')}</legend>
      {list && <input type="hidden" name="activities" value="read" />}
      {list?.map((a) => <label key={a.id} className="check"><input type="checkbox" name="activityIds" value={a.id} defaultChecked={has(a.id)} /> {a.name}</label>)}
      <p className="hint">{tx(list?.length ? 'assessment.activities.hint' : 'assessment.activities.none')} <Link to="/einstellungen/betrieb">{tx('assessment.activities.link')}</Link></p>
    </fieldset>
  );
}
export const activityIds = (f: FormData) => (f.has('activities') ? f.getAll('activityIds').map(String) : undefined);

/** Without a released version there is nothing to review yet: this comes first. */
export function NotReleased({ id }: { id?: string }) {
  const tx = useText();
  return <Place to={id && `/beurteilung/${id}`} drawing="gap" topic={tx('assessment.released')} word={tx('assessment.released.none')} />;
}

/** The app keeps the assessment; it does not make it (design.md §3.5). */
export function KnowledgeNotice({ children }: { children?: ReactNode }) {
  const tx = useText();
  return (
    <aside className="gbu-notice" aria-label={tx('assessment.notice.title')}>
      <p><b>{tx('assessment.notice.title')}</b> {tx('assessment.notice.text')}</p>
      {children}
    </aside>
  );
}
