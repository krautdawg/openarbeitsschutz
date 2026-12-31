import { useState, type FormEvent } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import { displayName, type Person } from '../../../../shared/persons.ts';
import type { appointment, Business, careEvent, elsewhereRow } from '../../../../shared/safety/business.ts';
import { rowsFor } from '../../../../shared/safety/catalogue.ts';
import { APPOINTMENT_FORMS, APPOINTMENT_KINDS, CARE_KINDS, CARE_MODELS, type AppointmentKind } from '../../../../shared/safety/common.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { IntervalForm } from '../shared/IntervalForm.tsx';
import { PlaceWord } from '../shared/Place.tsx';
import { Loading, ProofPart, Rules, SaveRow, Trouble, useBusiness, useSave } from './parts.tsx';

type CareEvent = z.infer<typeof careEvent>;
type Appointment = z.infer<typeof appointment>;
type Elsewhere = z.infer<typeof elsewhereRow>;
interface PageOf<T> { items: T[]; nextCursor: string | null }

const usePages = <T,>(path: '/care-events' | '/appointments') => {
  const q = useInfiniteQuery({
    queryKey: [path], initialPageParam: '', getNextPageParam: (last: PageOf<T>) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) => api<PageOf<T>>(`${path}${pageParam && `?cursor=${pageParam}`}`),
  });
  return { ...q, items: q.data?.pages.flatMap((p) => p.items) };
};

/** /einstellungen/betreuung: care model with its proof, support and visits, named people, and where other papers are. */
export function Care({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('business.care.title'));
  const q = useBusiness();
  const may = me.permissions.workplace === 'write';
  if (!q.data) return <Loading title={tx('business.care.title')} error={q.error} />;
  return (
    <div className="business">
      <Model b={q.data} may={may} />
      <Events b={q.data} may={may} />
      <Appointments me={me} may={may} present={q.data.staffPresent} />
      <ElsewhereList may={may} />
    </div>
  );
}

function Model({ b, may }: { b: Business; may: boolean }) {
  const tx = useText();
  const state = useSave();
  const [file, setFile] = useState(b.careFile);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const model = new FormData(e.currentTarget).get('careModel');
    void state.save(() => api('/business', { method: 'PATCH', ifMatch: b.version, body: { careModel: model || null, careFileId: file?.id ?? null } }));
  }
  return (
    <section aria-labelledby="care-model">
      <h2 id="care-model">{tx('business.care.model')}</h2>
      <p className="prose">{tx('business.care.model.intro')}</p>
      <form className="form business-form" noValidate onSubmit={submit}>
        <Trouble error={state.error} />
        <div className="field">
          <label htmlFor="careModel">{tx('business.care.model.which')}</label>
          <select id="careModel" key={b.version} name="careModel" className="select" disabled={!may} defaultValue={b.careModel ?? ''}>
            <option value="">{tx('business.open')}</option>
            {CARE_MODELS.map((m) => <option key={m} value={m}>{tx(`business.care.model.${m}`)}</option>)}
          </select>
        </div>
        <ProofPart module="workplace" label={tx('business.care.proof')} value={file} onChange={setFile} may={may} />
        {may && <SaveRow state={state} />}
      </form>
    </section>
  );
}

/** A file behind an entry, as the small place with its word. */
function Filed({ file }: { file: { id: string; name: string } | null }) {
  const tx = useText();
  return file ? <PlaceWord drawing="ok"><a href={`/api/v1/safety-files/${file.id}?inline=true`} target="_blank" rel="noreferrer">{file.name}</a></PlaceWord> : <PlaceWord drawing="gap">{tx('business.proof.none')}</PlaceWord>;
}

function Events({ b, may }: { b: Business; may: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const today = todayLocal();
  const q = usePages<CareEvent>('/care-events');
  const [open, setOpen] = useState<CareEvent | 'new' | null>(null);
  const [period, setPeriod] = useState(false);
  return (
    <section className="section" aria-labelledby="care-events">
      <h2 id="care-events">{tx('business.events')}</h2>
      <p className="prose">{tx('business.events.intro')}</p>
      {b.careIntervals.length ? <Rules rules={b.careIntervals} today={today} /> : <p><PlaceWord drawing="unset">{tx('business.events.noRule')}</PlaceWord></p>}
      {may && <div className="actions-row"><button type="button" className="btn" onClick={() => setOpen('new')}>{tx('business.events.add')}</button><button type="button" className="btn" onClick={() => setPeriod(true)}>{tx('safety.act.interval')}</button></div>}
      {q.error && <p className="alert alert-error" role="alert">{q.error.message}</p>}
      {q.items && (q.items.length === 0 ? <p className="muted">{tx('business.events.none')}</p> : (
        <ul className="rows entries">
          {q.items.map((e) => (
            <li key={e.id}>
              <div><b>{tx(`business.event.${e.kind}`)}</b><span>{fmt.day(e.heldOn)}, {e.providedBy}</span></div>
              <Filed file={e.file} />
              {may && <button type="button" className="btn" aria-label={`${tx('business.edit')}: ${tx(`business.event.${e.kind}`)}, ${fmt.day(e.heldOn)}`} onClick={() => setOpen(e)}>{tx('business.edit')}</button>}
            </li>
          ))}
        </ul>
      ))}
      {q.hasNextPage && <button type="button" className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('business.more')}</button>}
      <Sheet title={tx(open === 'new' ? 'business.events.add' : 'business.events.edit')} open={!!open} onClose={() => setOpen(null)}>
        {open && <EventForm entry={open === 'new' ? null : open} today={today} onDone={() => setOpen(null)} />}
      </Sheet>
      <Sheet title={tx('business.events.period')} open={period} onClose={() => setPeriod(false)}>
        {period && <IntervalForm path="/business/care-intervals" rows={rowsFor(b.insurer).filter((r) => r.for === 'support')} today={today} onCancel={() => setPeriod(false)} onSaved={() => { setPeriod(false); void q.refetch(); }} />}
      </Sheet>
    </section>
  );
}

function EventForm({ entry, today, onDone }: { entry: CareEvent | null; today: string; onDone: () => void }) {
  const tx = useText();
  const state = useSave();
  const [file, setFile] = useState(entry?.file ?? null);
  const [sure, setSure] = useState(false);
  const at = (f: string) => state.error?.fieldError(f);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = { kind: f.get('kind'), heldOn: f.get('heldOn'), providedBy: f.get('providedBy'), fileId: file?.id ?? null };
    if (await state.save(() => (entry ? api(`/care-events/${entry.id}`, { method: 'PATCH', ifMatch: entry.version, body }) : api('/care-events', { method: 'POST', body })))) onDone();
  }
  return (
    <form className="form" noValidate onSubmit={(e) => void submit(e)}>
      <Trouble error={state.error} fields={['heldOn', 'providedBy']} />
      <div className="field">
        <label htmlFor="event-kind">{tx('business.event.kind')}</label>
        <select id="event-kind" name="kind" className="select" defaultValue={entry?.kind ?? 'assessment_support'}>{CARE_KINDS.map((k) => <option key={k} value={k}>{tx(`business.event.${k}`)}</option>)}</select>
      </div>
      <Field label={tx('business.event.on')} name="heldOn" type="date" max={today} defaultValue={entry?.heldOn} error={at('heldOn')} />
      <Field label={tx('business.event.by')} name="providedBy" maxLength={200} defaultValue={entry?.providedBy} hint={tx('business.event.by.hint')} error={at('providedBy')} />
      <ProofPart module="workplace" label={tx('business.event.proof')} value={file} onChange={setFile} may />
      <SaveRow state={state}>{entry && !sure && <button type="button" className="btn btn-danger" onClick={() => setSure(true)}>{tx('business.delete')}</button>}</SaveRow>
      {entry && sure && (
        <div className="alert alert-error" role="alert">
          <p>{tx('business.event.delete')}</p>
          <div className="actions-row"><button type="button" className="btn btn-danger" disabled={state.busy} onClick={() => void state.save(() => api(`/care-events/${entry.id}`, { method: 'DELETE' })).then((ok) => ok && onDone())}>{tx('business.delete.yes')}</button><button type="button" className="btn" onClick={() => setSure(false)}>{tx('shell.cancel')}</button></div>
        </div>
      )}
    </form>
  );
}

function Appointments({ me, may, present }: { me: Me; may: boolean; present: number | null }) {
  const tx = useText();
  const fmt = useFormat();
  const today = todayLocal();
  const q = usePages<Appointment>('/appointments');
  const [open, setOpen] = useState<Appointment | 'new' | null>(null);
  const term = (a: Appointment) => (a.endsOn && a.endsOn < today ? tx('business.appoint.ended', { day: fmt.day(a.endsOn) }) : a.startsOn > today ? tx('business.appoint.from', { day: fmt.day(a.startsOn) }) : a.endsOn ? tx('business.appoint.period', { from: fmt.day(a.startsOn), to: fmt.day(a.endsOn) }) : tx('business.appoint.since', { day: fmt.day(a.startsOn) }));
  return (
    <section className="section" aria-labelledby="appointments">
      <h2 id="appointments">{tx('business.appoint')}</h2>
      <p className="prose">{tx('business.appoint.intro')}</p>
      {q.items && !q.hasNextPage && (
        <p className="prose">
          {tx('business.appoint.aiders', { count: q.items.filter((a) => a.kind === 'first_aider' && a.startsOn <= today && (!a.endsOn || a.endsOn >= today)).length })} {present === null ? tx('business.appoint.present.none') : tx('business.appoint.present', { count: present })}{' '}
          <a href="https://publikationen.dguv.de/widgets/pdf/download/article/5316" target="_blank" rel="noreferrer">{tx('business.appoint.aiders.rule')}</a>
        </p>
      )}
      {may && <div className="actions-row"><button type="button" className="btn" onClick={() => setOpen('new')}>{tx('business.appoint.add')}</button></div>}
      {q.error && <p className="alert alert-error" role="alert">{q.error.message}</p>}
      {q.items && (q.items.length === 0 ? <p className="muted">{tx('business.appoint.none')}</p> : (
        <ul className="rows entries">
          {q.items.map((a) => (
            <li key={a.id}>
              <div><b>{tx(`business.appoint.${a.kind}`)}</b><span>{a.name}, {term(a)}</span>{a.scope && <span className="scope">{a.scope}</span>}</div>
              {a.file || a.form !== 'none' ? <Filed file={a.file} /> : <span className="muted">{tx('business.appoint.form.none')}</span>}
              {may && <button type="button" className="btn" aria-label={`${tx('business.edit')}: ${tx(`business.appoint.${a.kind}`)}, ${a.name}`} onClick={() => setOpen(a)}>{tx('business.edit')}</button>}
            </li>
          ))}
        </ul>
      ))}
      {q.hasNextPage && <button type="button" className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('business.more')}</button>}
      <Sheet title={tx(open === 'new' ? 'business.appoint.add' : 'business.appoint.edit')} open={!!open} onClose={() => setOpen(null)}>
        {open && <AppointmentForm entry={open === 'new' ? null : open} today={today} seesPeople={me.permissions.persons !== 'none'} onDone={() => setOpen(null)} />}
      </Sheet>
    </section>
  );
}

const OUTSIDE = 'outside';
function AppointmentForm({ entry, today, seesPeople, onDone }: { entry: Appointment | null; today: string; seesPeople: boolean; onDone: () => void }) {
  const tx = useText();
  const state = useSave();
  // shortcut: the first 200 people, which is ten times the size this app is made for; a search field when that changes.
  const people = useQuery({ queryKey: ['persons', 'appoint'], queryFn: () => api<{ items: Person[] }>('/persons?status=active&limit=200'), enabled: seesPeople });
  const [file, setFile] = useState(entry?.file ?? null);
  const [kind, setKind] = useState<AppointmentKind>(entry?.kind ?? 'physician');
  const [who, setWho] = useState(entry?.personId ?? OUTSIDE);
  // Somebody of the staff is named and this reader may not see who: the name stays as it is.
  const hidden = !!entry && !entry.personId && !entry.externalName;
  const at = (f: string) => state.error?.fieldError(f);
  const options = (people.data?.items ?? []).map((p) => ({ id: p.id, name: displayName(p) }));
  if (entry?.personId && !options.some((p) => p.id === entry.personId)) options.unshift({ id: entry.personId, name: entry.name });

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const outside = who === OUTSIDE;
    const body = {
      kind, ...(hidden ? {} : { personId: outside ? null : who, externalName: outside ? f.get('externalName') : null }), scope: f.get('scope'),
      startsOn: f.get('startsOn'), endsOn: f.get('endsOn') || null, form: f.get('form'), fileId: file?.id ?? null,
    };
    if (await state.save(() => (entry ? api(`/appointments/${entry.id}`, { method: 'PATCH', ifMatch: entry.version, body }) : api('/appointments', { method: 'POST', body })))) onDone();
  }
  return (
    <form className="form" noValidate onSubmit={(e) => void submit(e)}>
      <Trouble error={state.error} fields={['externalName', 'scope', 'startsOn', 'endsOn']} />
      <div className="field">
        <label htmlFor="appoint-kind">{tx('business.appoint.kind')}</label>
        <select id="appoint-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as AppointmentKind)}>{APPOINTMENT_KINDS.map((k) => <option key={k} value={k}>{tx(`business.appoint.${k}`)}</option>)}</select>
      </div>
      {kind === 'first_aider' && who !== OUTSIDE && <p className="hint">{tx('business.appoint.course')}</p>}
      {hidden ? <div className="field"><span className="label">{tx('business.appoint.who')}</span><p>{entry.name}</p></div> : (
        <>
          {seesPeople && (
            <div className="field">
              <label htmlFor="appoint-who">{tx('business.appoint.who')}</label>
              <select id="appoint-who" className="select" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value={OUTSIDE}>{tx('business.appoint.outside')}</option>
                {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          {who === OUTSIDE && <Field label={tx('business.appoint.name')} name="externalName" maxLength={200} defaultValue={entry?.externalName ?? ''} hint={tx('business.appoint.name.hint')} error={at('externalName')} />}
        </>
      )}
      <div className="field">
        <label htmlFor="appoint-scope">{tx(kind === 'delegated_duties' ? 'business.appoint.scope.duties' : 'business.appoint.scope')}</label>
        <textarea id="appoint-scope" name="scope" className="textarea" rows={4} maxLength={2000} defaultValue={entry?.scope ?? ''} aria-invalid={at('scope') ? true : undefined} aria-describedby="appoint-scope-note" />
        <span id="appoint-scope-note" className={at('scope') ? 'error' : 'hint'} role={at('scope') ? 'alert' : undefined}>{at('scope') ?? (kind === 'delegated_duties' && tx('business.appoint.scope.hint'))}</span>
      </div>
      <div className="form-row">
        <Field label={tx('business.appoint.starts')} name="startsOn" type="date" defaultValue={entry?.startsOn ?? today} error={at('startsOn')} />
        <Field label={tx('business.appoint.ends')} name="endsOn" type="date" defaultValue={entry?.endsOn ?? ''} error={at('endsOn')} />
      </div>
      <div className="field">
        <label htmlFor="appoint-form">{tx('business.appoint.form')}</label>
        <select id="appoint-form" name="form" className="select" defaultValue={entry?.form ?? 'written'} aria-describedby="appoint-form-note">{APPOINTMENT_FORMS.map((k) => <option key={k} value={k}>{tx(`business.appoint.form.${k}`)}</option>)}</select>
        {kind === 'delegated_duties' && <span id="appoint-form-note" className="hint">{tx('business.appoint.form.duties')} <a href="https://www.gesetze-im-internet.de/arbschg/__13.html" target="_blank" rel="noreferrer">{tx('safety.rule.source')}</a></span>}
      </div>
      <ProofPart module="workplace" label={tx('business.appoint.proof')} value={file} onChange={setFile} may />
      <SaveRow state={state} />
    </form>
  );
}

function ElsewhereList({ may }: { may: boolean }) {
  const tx = useText();
  const state = useSave();
  const q = useQuery({ queryKey: ['elsewhere'], queryFn: () => api<Elsewhere[]>('/elsewhere') });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const changed = q.data!.map((r) => ({ kind: r.kind, before: r.place ?? '', place: String(f.get(r.kind) ?? '').trim() })).filter((r) => r.place !== r.before);
    void state.save(async () => { for (const { kind, place } of changed) await api(`/elsewhere/${kind}`, { method: 'PUT', body: { place } }); });
  }
  return (
    <section className="section" aria-labelledby="elsewhere">
      <h2 id="elsewhere">{tx('business.elsewhere')}</h2>
      <p className="prose">{tx('business.elsewhere.intro')}</p>
      {q.error && <p className="alert alert-error" role="alert">{q.error.message}</p>}
      {q.data && (
        <form className="form business-form" noValidate onSubmit={submit}>
          <Trouble error={state.error} />
          <div className="elsewhere">
            {q.data.map((r) => <Field key={r.kind} label={tx(`business.elsewhere.${r.kind}`)} name={r.kind} maxLength={200} readOnly={!may} defaultValue={r.place ?? ''} placeholder={tx('business.elsewhere.none')} />)}
          </div>
          {may && <SaveRow state={state} />}
        </form>
      )}
    </section>
  );
}
