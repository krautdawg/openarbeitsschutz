import { useState, type FormEvent } from 'react';
import type { Me } from '../../../../shared/auth.ts';
import type { Business as BusinessData } from '../../../../shared/safety/business.ts';
import { insurerRows } from '../../../../shared/safety/catalogue.ts';
import { INSURERS, type Insurer } from '../../../../shared/safety/common.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Loading, SaveRow, Trouble, useBusiness, useSave } from './parts.tsx';

const FIELDS = ['insurerName', 'staffWeighted', 'staffPresent', 'keepMonths', 'digestUserId', 'digestDeputyId'] as const;
/** "3,75" and "3.75"; null when empty, undefined when it is no number. Never lets a typing mistake clear the value. */
const numberOf = (raw: string) => (raw.trim() === '' ? null : /^\d+([.,]\d+)?$/.test(raw.trim()) ? Number(raw.trim().replace(',', '.')) : undefined);

/** /einstellungen/betrieb: the facts the rules depend on, who gets the weekly mail, and whether agents may read. */
export function Business({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('business.title'));
  const q = useBusiness();
  const state = useSave();
  if (!q.data) return <Loading title={tx('business.title')} error={q.error} />;
  return (
    <div className="business">
      <section aria-labelledby="business">
        <h2 id="business">{tx('business.title')}</h2>
        <p className="prose">{tx(q.data.saved ? 'business.intro' : 'business.intro.first')}</p>
        <Facts key={q.data.version} b={q.data} may={me.permissions.workplace === 'write'} state={state} />
      </section>
      <Agents b={q.data} may={me.permissions.settings === 'write'} />
    </div>
  );
}

function Facts({ b, may, state }: { b: BusinessData; may: boolean; state: ReturnType<typeof useSave> }) {
  const tx = useText();
  const fmt = useFormat();
  const [insurer, setInsurer] = useState<Insurer>(b.insurer);
  const [heads, setHeads] = useState([b.staffWeighted, b.staffPresent]);
  const at = (f: string) => state.error?.fieldError(f);
  const shown = (n: number | null) => (n === null ? '' : String(n).replace('.', fmt.lang === 'de' ? ',' : '.'));

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '');
    const numbers = { staffWeighted: numberOf(v('staffWeighted')), staffPresent: numberOf(v('staffPresent')), keepMonths: numberOf(v('keepMonths')) ?? undefined };
    for (const [k, n] of Object.entries(numbers)) if (n === undefined) return state.refuse(k, tx('business.number'));
    void state.save(() => api('/business', {
      method: 'PATCH', ifMatch: b.version,
      body: { insurer, insurerName: v('insurerName'), ...numbers, worksCouncil: v('worksCouncil') ? v('worksCouncil') === 'yes' : null, digestUserId: v('digestUserId') || null, digestDeputyId: v('digestDeputyId') || null },
    }));
  }

  return (
    <form className="form business-form" noValidate onSubmit={submit}>
      <Trouble error={state.error} fields={FIELDS} />
      <fieldset className="set" disabled={!may || state.busy}>
        <legend>{tx('business.insurer')}</legend>
        <p className="hint">{tx('business.insurer.hint')}</p>
        <div className="form-row">
          <div className="field">
            <label htmlFor="insurer">{tx('business.insurer.which')}</label>
            <select id="insurer" className="select" value={insurer} onChange={(e) => setInsurer(e.target.value as Insurer)}>{INSURERS.map((i) => <option key={i} value={i}>{tx(`business.insurer.${i}`)}</option>)}</select>
          </div>
          <Field label={tx('business.insurer.name')} name="insurerName" maxLength={200} defaultValue={b.insurerName ?? ''} hint={tx('business.insurer.name.hint')} error={at('insurerName')} />
        </div>
        <p role="status" className="note">{insurer !== 'unknown' && !insurerRows(insurer).length && `${tx('safety.interval.noRows')} ${tx('business.insurer.noRows')}`}</p>
      </fieldset>

      <fieldset className="set" disabled={!may || state.busy}>
        <legend>{tx('business.heads')}</legend>
        <div className="form-row">
          <Field label={tx('business.heads.weighted')} name="staffWeighted" inputMode="decimal" autoComplete="off" defaultValue={shown(b.staffWeighted)} hint={tx('business.heads.weighted.hint')} error={at('staffWeighted')} onChange={(e) => setHeads([numberOf(e.target.value) ?? null, heads[1]!])} />
          <Field label={tx('business.heads.present')} name="staffPresent" inputMode="numeric" autoComplete="off" defaultValue={shown(b.staffPresent)} hint={tx('business.heads.present.hint')} error={at('staffPresent')} onChange={(e) => setHeads([heads[0]!, numberOf(e.target.value) ?? null])} />
        </div>
        <p role="status" className="note">{heads.some((n) => (n ?? 0) > 20) && tx('business.heads.over')}</p>
        <div className="field">
          <label htmlFor="council">{tx('business.council')}</label>
          <select id="council" name="worksCouncil" className="select" defaultValue={b.worksCouncil === null ? '' : b.worksCouncil ? 'yes' : 'no'} aria-describedby="council-hint">
            <option value="">{tx('business.open')}</option><option value="yes">{tx('business.yes')}</option><option value="no">{tx('business.no')}</option>
          </select>
          <span id="council-hint" className="hint">{tx('business.council.hint')}</span>
        </div>
      </fieldset>

      <fieldset className="set" disabled={!may || state.busy}>
        <legend>{tx('business.keep')}</legend>
        <Field label={tx('business.keep.months')} name="keepMonths" inputMode="numeric" autoComplete="off" defaultValue={b.keepMonths} hint={tx('business.keep.hint')} error={at('keepMonths')} />
      </fieldset>

      {may && (
        <fieldset className="set" disabled={state.busy}>
          <legend>{tx('business.digest')}</legend>
          <p className="hint">{tx('business.digest.hint')}</p>
          <div className="form-row">
            {([['digestUserId', 'business.digest.to'], ['digestDeputyId', 'business.digest.deputy']] as const).map(([name, label]) => (
              <div key={name} className="field">
                <label htmlFor={name}>{tx(label)}</label>
                <select id={name} name={name} className="select" defaultValue={b[name] ?? ''} aria-invalid={at(name) ? true : undefined} aria-describedby={at(name) ? `${name}-error` : undefined}>
                  <option value="">{tx('business.digest.nobody')}</option>
                  {b.recipients.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
                {at(name) && <span id={`${name}-error`} className="error" role="alert">{at(name)}</span>}
              </div>
            ))}
          </div>
        </fieldset>
      )}
      {may ? <SaveRow state={state} /> : <p className="muted">{tx('business.readOnly')}</p>}
    </form>
  );
}

/** Off until somebody with the right for settings switches it on, with the note read and a fresh confirmation. */
function Agents({ b, may }: { b: BusinessData; may: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const state = useSave();
  const [understood, setUnderstood] = useState(false);
  const set = (enabled: boolean) => void state.save(() => api('/business/agents', { method: 'PUT', body: { enabled, understood: true } })).then(() => setUnderstood(false));
  return (
    <section className="section" aria-labelledby="business-agents">
      <h2 id="business-agents">{tx('business.agents')}</h2>
      <p role="status"><b>{b.agentsEnabledAt ? tx('business.agents.on', { day: fmt.date(b.agentsEnabledAt) }) : tx('business.agents.off')}</b></p>
      <p className="prose">{tx('business.agents.what')}</p>
      <Trouble error={state.error} />
      {!may ? <p className="muted">{tx('business.agents.right')}</p> : b.agentsEnabledAt ? <button type="button" className="btn" disabled={state.busy} onClick={() => set(false)}>{tx('business.agents.disable')}</button> : (
        <>
          <label className="check"><input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} /> {tx('business.agents.understood')}</label>
          <div className="actions-row"><button type="button" className="btn" disabled={!understood || state.busy} onClick={() => set(true)}>{tx('business.agents.enable')}</button></div>
        </>
      )}
    </section>
  );
}
