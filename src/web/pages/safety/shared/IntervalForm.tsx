import { useState, type FormEvent } from 'react';
import type { CatalogueRow } from '../../../../shared/safety/catalogue.ts';
import { INTERVAL_BASES, type IntervalBasis } from '../../../../shared/safety/common.ts';
import type { IntervalResult } from '../../../../shared/safety/intervals.ts';
import { STATE_TEXT, type State } from '../../../../shared/safety/status.ts';
import { Field } from '../../../components/Field.tsx';
import { useText, type TextKey } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { periodText } from './standing.tsx';

const OWN = 'own';

/**
 * A new period for a topic, an inspection or the support with the assessment. `path` is the route that takes `intervalInput`,
 * `rows` the values of the catalogue that fit (rowsFor of the business's insurer). Saving needs a look at the changes first;
 * any change of the form asks for that look again. Nothing is chosen beforehand: a value of the catalogue is a decision.
 */
export function IntervalForm({ path, rows, hint, today, onSaved, onCancel }: { path: string; rows: CatalogueRow[]; hint?: string; today: string; onSaved: (r: IntervalResult) => void; onCancel?: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [choice, setChoice] = useState(rows.length ? '' : OWN);
  const [once, setOnce] = useState(false);
  const [basis, setBasis] = useState<IntervalBasis>('own');
  const [preview, setPreview] = useState<{ body: object; result: IntervalResult } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const own = choice === OWN;
  const row = rows.find((r) => r.id === choice);
  const at = (field: string) => error?.fieldError(field);

  async function send(body: object, save: boolean) {
    setBusy(true);
    setError(null);
    try {
      const result = await api<IntervalResult>(path, { method: 'POST', body: { ...body, preview: !save } });
      if (save) onSaved(result);
      else setPreview({ body, result });
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err : new ApiError({ type: 'network', title: tx('shell.failed'), status: 0 }));
    } finally {
      setBusy(false);
    }
  }
  function look(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!choice) { setError(new ApiError({ type: 'validation', title: tx('safety.interval.choose'), status: 400, errors: [{ field: 'catalogueId', message: tx('safety.interval.choose') }] })); return; }
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim() || undefined;
    void send(own
      ? { validFrom: v('validFrom'), ...(once ? { once: true } : { months: Number(v('months')) || undefined }), basis, sourceLabel: v('sourceLabel'), sourceUrl: v('sourceUrl'), reason: v('reason') }
      : { validFrom: v('validFrom'), catalogueId: choice, reason: v('reason') }, false);
  }
  const standing = (s: { state: State; dueOn: string | null }) => [STATE_TEXT[s.state][fmt.lang], s.dueOn && fmt.day(s.dueOn)].filter(Boolean).join(', ');
  const changes = preview?.result.changes ?? [];

  return (
    <form className="interval-form" noValidate onSubmit={look} onChange={() => setPreview(null)}>
      <h3>{tx('safety.interval.title')}</h3>
      <fieldset>
        <legend>{tx('safety.interval.legend')}</legend>
        {(hint || rows.length === 0) && <p className="hint">{hint ?? tx('safety.interval.noRows')}</p>}
        {rows.map((r) => (
          <label key={r.id} className="choice">
            <input type="radio" name="choice" value={r.id} checked={choice === r.id} onChange={() => setChoice(r.id)} />
            <b>{periodText(tx, { months: r.months, once: false })}</b>
            <small>{tx(`safety.rule.basis.${r.basis}`)}: {r.label[fmt.lang]}, {r.source}{r.usual && `, ${tx('safety.interval.usual')}`}{r.model && `, ${tx('safety.interval.model')}`}, {tx('safety.rule.read', { day: fmt.day(r.readOn) })}. <a href={r.url} target="_blank" rel="noreferrer">{tx('safety.rule.source')}</a></small>
          </label>
        ))}
        <label className="choice">
          <input type="radio" name="choice" value={OWN} checked={own} onChange={() => setChoice(OWN)} />
          <b>{tx('safety.interval.own')}</b>
        </label>
        {at('catalogueId') && <span className="error" role="alert">{at('catalogueId')}</span>}
      </fieldset>
      {own && (
        <>
          {!once && <Field label={tx('safety.interval.months')} name="months" type="number" inputMode="numeric" min={1} max={240} error={at('months')} />}
          <label className="check"><input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} /> {tx('safety.interval.once')}</label>
          <div className="field">
            <label htmlFor="interval-basis">{tx('safety.interval.basis')}</label>
            <select id="interval-basis" className="select" value={basis} onChange={(e) => setBasis(e.target.value as IntervalBasis)}>{INTERVAL_BASES.map((b) => <option key={b} value={b}>{tx(`safety.rule.basis.${b}` as TextKey)}</option>)}</select>
            {at('basis') && <span className="error" role="alert">{at('basis')}</span>}
          </div>
          {basis !== 'own' && <Field label={tx('safety.interval.sourceLabel')} name="sourceLabel" hint={tx('safety.interval.sourceLabel.hint')} error={at('sourceLabel')} />}
          {basis !== 'own' && <Field label={tx('safety.interval.sourceUrl')} name="sourceUrl" type="url" placeholder="https://" error={at('sourceUrl')} />}
          {basis === 'own' && <Field label={tx('safety.interval.reason')} name="reason" hint={tx('safety.interval.reason.hint')} error={at('reason')} />}
        </>
      )}
      {row?.model && <Field label={tx('safety.interval.reason.model')} name="reason" type="date" error={at('reason')} />}
      <Field label={tx('safety.interval.validFrom')} name="validFrom" type="date" defaultValue={today} min={today} hint={tx('safety.interval.validFrom.hint')} error={at('validFrom')} />
      {error && choice && <div className="alert alert-error" role="alert">{tx('safety.interval.failed')} {[error.problem.title, error.problem.detail].filter(Boolean).join(' ')}</div>}
      <div aria-live="polite">
        {preview && (changes.length === 0 ? <p>{tx('safety.interval.noChange')}</p> : (
          <>
            <p>{tx(changes.length === 1 ? 'safety.interval.changes.one' : 'safety.interval.changes.many', { count: changes.length })}</p>
            <ul className="changes">{changes.map((c) => <li key={c.key}>{[c.title, c.who].filter(Boolean).join(', ')}<span>{tx('safety.interval.change', { before: standing(c.before), after: standing(c.after) })}</span></li>)}</ul>
          </>
        ))}
      </div>
      <div className="actions-row" style={{ marginTop: 0 }}>
        {preview ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send(preview.body, true)}>{tx('safety.interval.save')}</button> : <button type="submit" className="btn btn-primary" disabled={busy}>{tx('safety.interval.check')}</button>}
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('shell.cancel')}</button>}
      </div>
    </form>
  );
}
