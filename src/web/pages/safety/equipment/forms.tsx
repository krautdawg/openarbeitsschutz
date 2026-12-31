import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Equipment, Inspection, InspectionPlan } from '../../../../shared/safety/equipment.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { ProofUpload, type Proof } from '../shared/ProofUpload.tsx';

type Values = (name: string) => string | null;
type At = (field: string) => string | undefined;
/** What a form does when it is done: close, and load the page anew. */
interface Done { onClose: () => void; onSaved: (id?: string) => void }
const problemOf = (e: ApiError) => [e.problem.title, e.problem.detail].filter(Boolean).join(' ');

/** A side sheet with one form. An error says first that nothing was saved; field errors stand at their field. */
export function FormSheet({ title, submit, danger, send, onClose, children }: { title: string; submit: string; danger?: boolean; send: (v: Values) => Promise<unknown>; onClose: () => void; children: (at: At) => ReactNode }) {
  const tx = useText();
  const id = useId();
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await send((name) => String(f.get(name) ?? '').trim() || null);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError({ type: 'network', title: tx('shell.failed'), status: 0 }));
      setBusy(false);
    }
  }
  return (
    <Sheet open title={title} onClose={onClose} footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button><button form={id} className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>{submit}</button></>}>
      <form id={id} className="form" noValidate onSubmit={save}>
        {error && <div className="alert alert-error" role="alert">{tx('equipment.notSaved')} {problemOf(error)}</div>}
        {children((field) => error?.fieldError(field))}
      </form>
    </Sheet>
  );
}

function Area({ label, name, hint, error, defaultValue }: { label: string; name: string; hint?: string; error?: string; defaultValue?: string }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label><textarea id={id} className="textarea" name={name} rows={3} defaultValue={defaultValue} aria-invalid={error ? true : undefined} aria-describedby={hint || error ? `${id}-d` : undefined} />{error ? <span id={`${id}-d`} className="error" role="alert">{error}</span> : hint && <span id={`${id}-d`} className="hint">{hint}</span>}</div>;
}

export function EquipmentForm({ e, onClose, onSaved }: { e?: Equipment } & Done) {
  const tx = useText();
  return (
    <FormSheet title={tx(e ? 'equipment.edit' : 'equipment.new')} submit={tx('equipment.save')} onClose={onClose} send={async (v) => {
      const body = { number: v('number'), name: v('name') ?? '', location: v('location'), pieces: Number(v('pieces')) || 0, supervised: v('supervised') === 'on', annex3: v('annex3') === 'on' };
      onSaved((await api<Equipment>(e ? `/equipment/${e.id}` : '/equipment', { method: e ? 'PATCH' : 'POST', body, ifMatch: e?.version })).id);
    }}>
      {(at) => (
        <>
          <Field label={tx('equipment.name')} name="name" defaultValue={e?.name} hint={tx('equipment.name.hint')} error={at('name')} />
          <div className="form-row">
            <Field label={tx('equipment.number')} name="number" defaultValue={e?.number ?? ''} hint={tx('equipment.number.hint')} error={at('number')} />
            <Field label={tx('equipment.location')} name="location" defaultValue={e?.location ?? ''} error={at('location')} />
          </div>
          <Field label={tx('equipment.pieces')} name="pieces" type="number" inputMode="numeric" min={1} max={1000} defaultValue={e?.pieces ?? 1} hint={tx('equipment.pieces.hint')} error={at('pieces')} />
          <label className="check"><input type="checkbox" name="supervised" defaultChecked={e?.supervised} /> {tx('equipment.supervised')}</label>
          <p className="hint">{tx('equipment.supervised.hint')}</p>
          <label className="check"><input type="checkbox" name="annex3" defaultChecked={e?.annex3} /> {tx('equipment.annex3')}</label>
          <p className="hint">{tx('equipment.annex3.hint')}</p>
        </>
      )}
    </FormSheet>
  );
}

export function RetireForm({ e, onClose, onSaved }: { e: Equipment } & Done) {
  const tx = useText();
  const open = e.plans.some((p) => p.inspections.some((i) => i.result === 'defect' && !i.defectClosedOn));
  return (
    <FormSheet title={tx('equipment.retire')} submit={tx('equipment.retire')} onClose={onClose} send={async (v) => { await api(`/equipment/${e.id}/retire`, { method: 'POST', body: { retiredOn: v('retiredOn') ?? '', ...(v('defectNote') ? { defectNote: v('defectNote') } : {}) } }); onSaved(); }}>
      {(at) => (
        <>
          <p>{tx('equipment.retire.intro')}</p>
          <Field label={tx('equipment.retiredOn')} name="retiredOn" type="date" defaultValue={todayLocal()} max={todayLocal()} error={at('retiredOn')} />
          {open && <Area label={tx('equipment.retire.defect')} name="defectNote" hint={tx('equipment.retire.defect.hint')} error={at('defectNote')} />}
        </>
      )}
    </FormSheet>
  );
}

export function PlanForm({ e, plan, onClose, onSaved }: { e: Equipment; plan?: InspectionPlan } & Done) {
  const tx = useText();
  return (
    <FormSheet title={tx(plan ? 'equipment.plan.edit' : 'equipment.plan.new')} submit={tx('equipment.save')} onClose={onClose} send={async (v) => {
      const body = { name: v('name') ?? '', needsSignature: v('needsSignature') === 'on', firstDueOn: v('firstDueOn'), ...(plan ? { endedOn: v('endedOn') } : {}) };
      await api(plan ? `/inspection-plans/${plan.id}` : `/equipment/${e.id}/plans`, { method: plan ? 'PATCH' : 'POST', body, ifMatch: plan?.version });
      onSaved();
    }}>
      {(at) => (
        <>
          <Field label={tx('equipment.plan.name')} name="name" defaultValue={plan?.name ?? (e.plans.length ? '' : tx('equipment.plan.default'))} hint={tx('equipment.plan.name.hint')} error={at('name')} />
          <Field label={tx('equipment.plan.first')} name="firstDueOn" type="date" defaultValue={plan?.firstDueOn ?? ''} hint={tx('equipment.plan.first.hint')} error={at('firstDueOn')} />
          <label className="check"><input type="checkbox" name="needsSignature" defaultChecked={plan?.needsSignature ?? true} /> {tx('equipment.plan.signature')}</label>
          <p className="hint">{tx('equipment.plan.signature.hint')}</p>
          {plan && <Field label={tx('equipment.plan.ended')} name="endedOn" type="date" max={todayLocal()} defaultValue={plan.endedOn ?? ''} hint={tx('equipment.plan.ended.hint')} error={at('endedOn')} />}
        </>
      )}
    </FormSheet>
  );
}

function Signed({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  const tx = useText();
  return <div><label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {tx('equipment.signed')}</label><p className="hint">{tx('equipment.signed.hint')}</p></div>;
}

/** A result, new or to correct. `i` has no report yet: with one, the entry stays as it is. */
export function InspectionForm({ e, plan, i, onClose, onSaved }: { e: Equipment; plan: InspectionPlan; i?: Inspection } & Done) {
  const tx = useText();
  const [month, setMonth] = useState(i?.donePrecision === 'month');
  const [result, setResult] = useState<Inspection['result'] | null>(i?.result ?? null);
  const [proof, setProof] = useState<Proof | null>(null);
  const [signed, setSigned] = useState(false);
  return (
    <FormSheet title={tx(i ? 'equipment.result.edit' : 'equipment.result.new')} submit={tx('equipment.save')} onClose={onClose} send={async (v) => {
      const on = v('doneOn') ?? '';
      const body = {
        doneOn: month && on ? `${on}-01` : on, precision: month ? 'month' : 'day', result: result ?? '', defect: result === 'defect' ? v('defect') : null, scope: v('scope'), inspectorName: v('inspectorName'), nextDueOn: v('nextDueOn'),
        ...(i ? {} : { fileId: proof?.id ?? null, signed: !!proof && signed }),
      };
      await api(i ? `/inspections/${i.id}` : `/inspection-plans/${plan.id}/inspections`, { method: i ? 'PATCH' : 'POST', body, ifMatch: i?.version });
      onSaved();
    }}>
      {(at) => (
        <>
          <div>
            {/* Another input type is another input: the day of a month nobody knows must not stay in it. */}
            <Field key={String(month)} label={tx(month ? 'equipment.doneMonth' : 'equipment.doneOn')} name="doneOn" type={month ? 'month' : 'date'} max={month ? todayLocal().slice(0, 7) : todayLocal()} placeholder={month ? '2027-03' : undefined} defaultValue={i ? (month ? i.doneOn.slice(0, 7) : i.donePrecision === 'day' ? i.doneOn : '') : month ? '' : todayLocal()} error={at('doneOn')} />
            <label className="check"><input type="checkbox" checked={month} onChange={(ev) => setMonth(ev.target.checked)} /> {tx('equipment.monthOnly')}</label>
          </div>
          <fieldset className="either">
            <legend>{tx('equipment.result')}</legend>
            <div className="cols">{(['ok', 'defect'] as const).map((r) => <label key={r} className="choice"><input type="radio" name="result" checked={result === r} onChange={() => setResult(r)} /><b>{tx(`equipment.result.${r}`)}</b></label>)}</div>
            {at('result') && <span className="error" role="alert">{at('result')}</span>}
          </fieldset>
          {result === 'defect' && <Area label={tx('equipment.defect')} name="defect" hint={tx('equipment.defect.hint')} defaultValue={i?.defect ?? ''} error={at('defect')} />}
          <Field label={tx('equipment.inspector')} name="inspectorName" defaultValue={i?.inspectorName ?? ''} hint={tx('equipment.inspector.hint')} error={at('inspectorName')} />
          <Area label={tx('equipment.scope')} name="scope" hint={tx('equipment.scope.hint')} defaultValue={i?.scope ?? ''} error={at('scope')} />
          <Field label={tx('equipment.next')} name="nextDueOn" type="date" defaultValue={i?.nextDueOn ?? ''} hint={tx(e.supervised ? 'equipment.next.supervised' : 'equipment.next.hint')} error={at('nextDueOn')} />
          {!i && <ProofUpload module="records" label={tx('equipment.report')} value={proof} onChange={(p) => { setProof(p); setSigned(false); }} />}
          {!i && proof && <Signed checked={signed} onChange={setSigned} />}
        </>
      )}
    </FormSheet>
  );
}

/** Files the report of an entry; one that is there stays, and only the tick changes. The tick needs the inspector's name, so a missing one is asked for here. */
export function ProofForm({ i, onClose, onSaved }: { i: Inspection } & Done) {
  const tx = useText();
  const [proof, setProof] = useState<Proof | null>(i.file);
  const [signed, setSigned] = useState(i.signed);
  const [version, setVersion] = useState(i.version);
  return (
    <FormSheet title={tx(i.file ? 'equipment.report.change' : 'equipment.report')} submit={tx('equipment.save')} onClose={onClose} send={async (v) => {
      if (!proof) throw new ApiError({ type: 'no-file', title: tx('equipment.report.none'), status: 422 });
      if (v('inspectorName')) setVersion((await api<Inspection>(`/inspections/${i.id}`, { method: 'PATCH', body: { inspectorName: v('inspectorName') }, ifMatch: version })).version);
      await api(`/inspections/${i.id}/proof`, { method: 'PUT', body: { fileId: proof.id, signed } });
      onSaved();
    }}>
      {(at) => (
        <>
          {i.file ? <p><a href={`/api/v1/safety-files/${i.file.id}?inline=true`} target="_blank" rel="noreferrer">{i.file.name}</a></p>
            : <ProofUpload module="records" label={tx('equipment.report')} value={proof} onChange={(p) => { setProof(p); setSigned(false); }} />}
          {!i.inspectorName && <Field label={tx('equipment.inspector')} name="inspectorName" hint={tx('equipment.inspector.hint')} error={at('inspectorName')} />}
          {proof && <Signed checked={signed} onChange={setSigned} />}
          {at('signed') && <span className="error" role="alert">{at('signed')}</span>}
        </>
      )}
    </FormSheet>
  );
}

export function RemoveProofForm({ i, onClose, onSaved }: { i: Inspection } & Done) {
  const tx = useText();
  return (
    <FormSheet title={tx('equipment.report.remove')} submit={tx('equipment.report.remove')} danger onClose={onClose} send={async (v) => { await api(`/inspections/${i.id}/proof`, { method: 'DELETE', body: { reason: v('reason') ?? '' } }); onSaved(); }}>
      {(at) => <><p>{tx('equipment.report.remove.intro', { name: i.file!.name })}</p><Field label={tx('equipment.reason')} name="reason" error={at('reason')} /></>}
    </FormSheet>
  );
}

export function CloseDefectForm({ i, onClose, onSaved }: { i: Inspection } & Done) {
  const tx = useText();
  return (
    <FormSheet title={tx('equipment.defect.close')} submit={tx('equipment.defect.close')} onClose={onClose} send={async (v) => { await api(`/inspections/${i.id}/close-defect`, { method: 'POST', body: { closedOn: v('closedOn') ?? '', note: v('note') ?? '' } }); onSaved(); }}>
      {(at) => (
        <>
          <p>{i.defect}</p>
          <Field label={tx('equipment.defect.closedOn')} name="closedOn" type="date" max={todayLocal()} defaultValue={todayLocal()} error={at('closedOn')} />
          <Area label={tx('equipment.defect.note')} name="note" hint={tx('equipment.defect.note.hint')} error={at('note')} />
        </>
      )}
    </FormSheet>
  );
}
