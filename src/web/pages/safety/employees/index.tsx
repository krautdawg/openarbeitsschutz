import { useState, type FormEvent, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import type { Person } from '../../../../shared/persons.ts';
import type { Employee, EmployeeRow } from '../../../../shared/safety/employees.ts';
import type { InstructionRow } from '../../../../shared/safety/instructions.ts';
import type { Activity } from '../../../../shared/safety/topics.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { actPath, Refusal, useEmployees, useSave, useTopics } from '../instructions/data.tsx';
import { Records } from '../instructions/Records.tsx';
import { DueDay, StandingPlace } from '../shared/standing.tsx';
import '../instructions/instructions.css';
import './employees.css';

/** /beschaeftigte/:id?: the wall by person, and the page of one of them. */
export function Employees({ me }: { me: Me }) {
  const { id } = useParams();
  return id ? <EmployeePage key={id} me={me} id={id} /> : <EmployeeList me={me} />;
}

const mayEdit = (me: Me) => me.permissions.persons === 'write';

/** The places of a person. A wall without places says so; it never says that nothing applies. */
function Wall({ person, me }: { person: EmployeeRow; me: Me }) {
  const tx = useText();
  if (!person.standing.length) return <p className="wall-empty">{tx('instructions.wall.empty')}</p>;
  return <ul className="places">{person.standing.map((s) => <li key={s.key}><StandingPlace row={{ ...s, path: actPath(s, me.permissions) }} topic={s.title!} /></li>)}</ul>;
}

/** Start and end as far as they still say something: a start to come, a last day. */
function useDays() {
  const tx = useText();
  const fmt = useFormat();
  return (p: EmployeeRow) => [
    p.kind === 'owner' && tx('instructions.kind.owner'), p.startsOn && p.startsOn > todayLocal() && tx('instructions.startsOn', { day: fmt.day(p.startsOn) }), p.endsOn && tx(p.endsOn < todayLocal() ? 'instructions.leftOn' : 'instructions.leavesOn', { day: fmt.day(p.endsOn) }),
  ].filter(Boolean).join(', ');
}

function EmployeeList({ me }: { me: Me }) {
  const tx = useText();
  const navigate = useNavigate();
  const days = useDays();
  useTitle(tx('instructions.employees.title'));
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const left = params.get('weg') === '1';
  const creating = params.get('neu') === '1' && mayEdit(me);
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const list = useQuery({ queryKey: ['employees', q, left], queryFn: () => api<{ items: EmployeeRow[]; nextCursor: string | null }>(`/employees?limit=200${left ? '&left=true' : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`), placeholderData: keepPreviousData });
  const items = list.data?.items;
  return (
    <div className="page">
      <PageHead title={tx('instructions.employees.title')} intro={tx('instructions.employees.intro')} actions={mayEdit(me) && <><button className="btn btn-primary" onClick={() => set('neu', '1')}><Plus size={18} aria-hidden /> {tx('instructions.employees.new')}</button><Link className="btn" to="/uebernahme">{tx('instructions.employees.import')}</Link></>} />
      <div className="toolbar">
        <label className="search">
          <Search size={18} aria-hidden />
          <span className="sr-only">{tx('instructions.employees.search')}</span>
          <input className="input" type="search" placeholder={tx('instructions.employees.search')} defaultValue={q} onChange={(e) => set('q', e.target.value.trim())} />
        </label>
        <div className="segmented" role="group" aria-label={tx('instructions.employees.which')}>
          <button aria-pressed={!left} onClick={() => set('weg', '')}>{tx('instructions.employees.here')}</button>
          <button aria-pressed={left} onClick={() => set('weg', '1')}>{tx('instructions.employees.left')}</button>
        </div>
      </div>
      {list.error && <Refusal error={list.error as never} />}
      {list.isPending && <div className="places" aria-hidden>{[1, 2, 3].map((n) => <div key={n} className="skeleton-place" />)}</div>}
      {items?.length === 0 && (
        <div className="empty-state">
          <h2>{tx(q ? 'instructions.employees.noMatch' : left ? 'instructions.employees.nobodyLeft' : 'instructions.employees.nobody')}</h2>
          {!q && !left && <p>{tx('instructions.employees.nobodyHint')}</p>}
        </div>
      )}
      {!!items?.length && (
        <ul className="who" aria-label={tx('instructions.employees.title')}>
          {items.map((p) => (
            <li key={p.personId}>
              <div>
                <h2><Link to={`/beschaeftigte/${p.personId}`}>{p.name}</Link></h2>
                <p>{[p.activities.map((a) => a.name).join(', '), days(p)].filter(Boolean).join(', ')}</p>
              </div>
              {left ? <p className="wall-empty">{tx('instructions.wall.left')}</p> : <Wall person={p} me={me} />}
            </li>
          ))}
        </ul>
      )}
      {creating && <NewEmployee onClose={() => set('neu', '')} onCreated={(id) => navigate(`/beschaeftigte/${id}`)} />}
    </div>
  );
}

/** The activities of the business; a role that may not read the business gets those somebody already has. */
function useActivities() {
  const people = useEmployees().data?.items ?? [];
  const all = useQuery({ queryKey: ['activities', 'all'], queryFn: () => api<Activity[]>('/activities'), retry: false });
  if (all.data) return all.data.filter((a) => !a.endedOn);
  return [...new Map(people.flatMap((p) => p.activities).map((a) => [a.id, a])).values()];
}

function Choices({ legend, name, hint, items, chosen }: { legend: string; name: string; hint?: string; items: { id: string; name: string }[]; chosen?: string[] }) {
  if (!items.length) return null;
  return (
    <fieldset className="picks">
      <legend>{legend}</legend>
      {hint && <p className="hint">{hint}</p>}
      <ul>{items.map((i) => <li key={i.id}><label className="pick"><input type="checkbox" name={name} value={i.id} defaultChecked={chosen?.includes(i.id)} /><span>{i.name}</span></label></li>)}</ul>
    </fieldset>
  );
}

const value = (f: FormData, name: string) => String(f.get(name) ?? '').trim() || null;

/** A form in a side sheet: one refusal place, one filled button. */
function FormSheet({ title, action, error, busy, fields, onClose, onSubmit, children }: { title: string; action: string; error: ReturnType<typeof useSave>['error']; busy: boolean; fields?: string[]; onClose: () => void; onSubmit: (f: FormData) => void; children: ReactNode }) {
  const tx = useText();
  return (
    <Sheet title={title} open onClose={onClose} footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button><button className="btn btn-primary" form="sheet-form" disabled={busy}>{action}</button></>}>
      <form id="sheet-form" className="form" noValidate onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); onSubmit(new FormData(e.currentTarget)); }}>
        <Refusal error={error} fields={fields} />
        {children}
      </form>
    </Sheet>
  );
}

function NewEmployee({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const activities = useActivities();
  const [contact, setContact] = useState('');
  const [minor, setMinor] = useState(false);
  const staff = useEmployees().data?.items.map((p) => p.personId);
  const contacts = useQuery({ queryKey: ['persons', '', 'active'], queryFn: () => api<{ items: Person[] }>('/persons?status=active&limit=500') }).data?.items.filter((p) => staff && p.kind === 'natural' && !p.anonymised && !staff.includes(p.id));
  const [noDate, setNoDate] = useState(false);
  async function submit(f: FormData) {
    // Left empty, the person would be instructed in the longer rhythm of the grown-ups and nobody would notice.
    const missing = minor && !value(f, 'birthDate');
    setNoDate(missing);
    if (missing) return;
    let id = '';
    const body = { ...(contact ? { personId: contact } : { firstName: value(f, 'firstName') ?? undefined, lastName: value(f, 'lastName') ?? undefined }), startsOn: value(f, 'startsOn'), birthDate: minor ? value(f, 'birthDate') : null, kind: f.get('owner') ? 'owner' : 'employee', activityIds: f.getAll('activity') };
    if (await save(async () => { id = (await api<Employee>('/employees', { method: 'POST', body })).personId; })) onCreated(id);
  }
  return (
    <FormSheet title={tx('instructions.employees.new')} action={tx('instructions.employees.create')} error={error} busy={busy} fields={['lastName', 'startsOn', 'birthDate']} onClose={onClose} onSubmit={(f) => void submit(f)}>
      {!!contacts?.length && (
        <div className="field">
          <label htmlFor="contact">{tx('instructions.employees.contact')}</label>
          <select id="contact" className="select" value={contact} onChange={(e) => setContact(e.target.value)}>
            <option value="">{tx('instructions.employees.contactNone')}</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{[c.lastName, c.firstName].filter(Boolean).join(', ')}</option>)}
          </select>
        </div>
      )}
      {!contact && (
        <div className="form-row">
          <Field label={tx('instructions.firstName')} name="firstName" autoComplete="off" />
          <Field label={tx('instructions.lastName')} name="lastName" autoComplete="off" required error={error?.fieldError('lastName')} />
        </div>
      )}
      <Field label={tx('instructions.start')} name="startsOn" type="date" hint={tx('instructions.start.hint')} error={error?.fieldError('startsOn')} />
      <Choices legend={tx('instructions.activities')} name="activity" hint={tx('instructions.activities.hint')} items={activities} />
      <div className="picks">
        <label className="pick"><input type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} /><span>{tx('instructions.minor')}</span></label>
        <label className="pick"><input type="checkbox" name="owner" /><span>{tx('instructions.owner')}<small>{tx('instructions.owner.hint')}</small></span></label>
      </div>
      {minor && <Field label={tx('instructions.birthDate')} name="birthDate" type="date" hint={tx('instructions.birthDate.hint')} required autoFocus={noDate} error={noDate ? tx('instructions.birthDate.missing') : error?.fieldError('birthDate')} />}
    </FormSheet>
  );
}

type Dialog = 'assign' | 'employment' | 'leave' | 'back';

function EmployeePage({ me, id }: { me: Me; id: string }) {
  const tx = useText();
  const fmt = useFormat();
  const days = useDays();
  const [dialog, setDialog] = useState<Dialog>();
  const { data: p, error } = useQuery({ queryKey: ['employee', id], queryFn: () => api<Employee>(`/employees/${id}`) });
  const records = useQuery({ queryKey: ['instructions', 'person', id], queryFn: () => api<{ items: InstructionRow[] }>(`/instructions?limit=200&personId=${id}`), enabled: !!p }).data?.items;
  useTitle(p?.name ?? tx('instructions.employees.title'));
  const back = <Link className="back" to="/beschaeftigte"><ArrowLeft size={18} aria-hidden /> {tx('instructions.employees.title')}</Link>;
  if (!p) return <div className="page">{back}<PageHead title={tx(error ? 'instructions.employees.gone' : 'instructions.employees.title')} />{error && <Refusal error={error as never} />}</div>;
  const gone = !!p.endsOn && p.endsOn < todayLocal();
  const close = () => setDialog(undefined);
  const canRecord = me.permissions.records === 'write' && !p.archived;
  return (
    <div className="page">
      {back}
      <PageHead title={p.name} intro={[p.activities.map((a) => a.name).join(', '), days(p)].filter(Boolean).join(', ')} actions={canRecord && !gone && <Link className="btn btn-primary" to={`/unterweisungen?neu=1&person=${id}`}>{tx('instructions.plan')}</Link>} />
      {gone && !p.archived && mayEdit(me) && (
        <div className="notice">
          <p><b>{tx('instructions.leave.open', { day: fmt.day(p.endsOn) })}</b> {tx('instructions.leave.openHint')}</p>
          <button className="btn btn-primary" onClick={() => setDialog('leave')}>{tx('instructions.leave.finish')}</button>
        </div>
      )}
      <section aria-labelledby="standing">
        <div className="section-head"><h2 id="standing">{tx('instructions.standing')}</h2></div>
        {gone ? <p className="wall-empty">{tx('instructions.wall.left')}</p> : <Wall person={p} me={me} />}
        {p.standing.length > 0 && (
          <details className="sources">
            <summary>{tx('instructions.sources')}</summary>
            <dl>{p.standing.map((s) => <div key={s.key}><dt>{s.title}</dt><dd><DueDay row={s} /></dd></div>)}</dl>
          </details>
        )}
      </section>
      <section className="section" aria-labelledby="records">
        <h2 id="records">{tx('instructions.records')}</h2>
        {records?.length ? <Records rows={records} /> : <p className="wall-empty">{tx('instructions.records.none')}</p>}
      </section>
      <section className="section" aria-labelledby="work">
        <h2 id="work">{tx('instructions.work')}</h2>
        <dl className="facts">
          <dt>{tx('instructions.activities')}</dt><dd>{p.activities.map((a) => a.name).join(', ') || tx('safety.none')}</dd>
          <dt>{tx('instructions.start')}</dt><dd>{fmt.day(p.startsOn) || tx('instructions.unknown')}</dd>
          {p.endsOn && <><dt>{tx('instructions.end')}</dt><dd>{fmt.day(p.endsOn)}</dd></>}
          {p.birthDate && <><dt>{tx('instructions.birthDate')}</dt><dd>{fmt.day(p.birthDate)} <small>{tx('instructions.birthDate.hint')}</small></dd></>}
        </dl>
        <div className="actions-row">
          {canRecord && <button className="btn" onClick={() => setDialog('assign')}>{tx('instructions.assign')}</button>}
          {mayEdit(me) && !p.archived && <button className="btn" onClick={() => setDialog('employment')}>{tx('instructions.employment')}</button>}
          {mayEdit(me) && !gone && <button className="btn" onClick={() => setDialog('leave')}>{tx('instructions.leave')}</button>}
          {mayEdit(me) && gone && <button className="btn" onClick={() => setDialog('back')}>{tx('instructions.back')}</button>}
          {(me.permissions.persons ?? 'none') !== 'none' && <Link className="btn btn-ghost" to={`/personen/${id}`}>{tx('instructions.master')}</Link>}
        </div>
      </section>
      {dialog === 'assign' && <Assign person={p} onClose={close} />}
      {dialog === 'employment' && <Employment person={p} onClose={close} />}
      {dialog === 'leave' && <Leave person={p} onClose={close} />}
      {dialog === 'back' && <ComeBack person={p} onClose={close} />}
    </div>
  );
}

/** Activities bring their topics along; the topics here are the ones for this person alone. */
function Assign({ person, onClose }: { person: Employee; onClose: () => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const activities = useActivities();
  const instructions = useTopics('instruction');
  const certificates = useTopics('qualification');
  // What the person has must stay in the form even when it is no longer offered, or saving would drop it.
  const offered = new Map([...activities, ...person.activities].map((a) => [a.id, a]));
  const topics = [...(instructions ?? []), ...(certificates ?? [])];
  const hidden = person.topicIds.filter((t) => !topics.some((x) => x.id === t));
  async function submit(f: FormData) {
    const put = (what: string, body: object) => api(`/employees/${person.personId}/${what}`, { method: 'PUT', body });
    if (await save(async () => { await put('activities', { activityIds: f.getAll('activity') }); await put('topics', { topicIds: [...f.getAll('topic'), ...hidden] }); })) onClose();
  }
  if (!instructions || !certificates) return null;
  return (
    <FormSheet title={tx('instructions.assign')} action={tx('instructions.save')} error={error} busy={busy} onClose={onClose} onSubmit={(f) => void submit(f)}>
      <Choices legend={tx('instructions.activities')} name="activity" hint={tx('instructions.activities.hint')} items={[...offered.values()]} chosen={person.activities.map((a) => a.id)} />
      <Choices legend={tx('instructions.ownTopics')} name="topic" hint={tx('instructions.ownTopics.hint')} items={topics} chosen={person.topicIds} />
      {!offered.size && !topics.length && <p>{tx('instructions.assign.nothing')}</p>}
    </FormSheet>
  );
}

function Employment({ person, onClose }: { person: Employee; onClose: () => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const submit = async (f: FormData) => { if (await save(() => api(`/employees/${person.personId}`, { method: 'PATCH', ifMatch: person.version, body: { startsOn: value(f, 'startsOn'), endsOn: value(f, 'endsOn'), kind: f.get('owner') ? 'owner' : 'employee' } }))) onClose(); };
  return (
    <FormSheet title={tx('instructions.employment')} action={tx('instructions.save')} error={error} busy={busy} fields={['startsOn', 'endsOn']} onClose={onClose} onSubmit={(f) => void submit(f)}>
      <Field label={tx('instructions.start')} name="startsOn" type="date" defaultValue={person.startsOn ?? ''} error={error?.fieldError('startsOn')} />
      <Field label={tx('instructions.end')} name="endsOn" type="date" defaultValue={person.endsOn ?? ''} hint={tx('instructions.end.hint')} error={error?.fieldError('endsOn')} />
      <div className="picks"><label className="pick"><input type="checkbox" name="owner" defaultChecked={person.kind === 'owner'} /><span>{tx('instructions.owner')}<small>{tx('instructions.owner.hint')}</small></span></label></div>
    </FormSheet>
  );
}

function Leave({ person, onClose }: { person: Employee; onClose: () => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const [day, setDay] = useState(person.endsOn ?? '');
  const submit = async () => { if (await save(() => api(`/employees/${person.personId}/leave`, { method: 'POST', body: { endsOn: day } }))) onClose(); };
  return (
    <FormSheet title={tx('instructions.leave')} action={tx('instructions.leave.save')} error={error} busy={busy} fields={['endsOn']} onClose={onClose} onSubmit={() => void submit()}>
      <Field label={tx('instructions.end')} name="endsOn" type="date" required value={day} onChange={(e) => setDay(e.target.value)} error={error?.fieldError('endsOn')} />
      <p>{tx(day && day < todayLocal() ? 'instructions.leave.now' : 'instructions.leave.later')}</p>
    </FormSheet>
  );
}

/** Somebody returns: out of the archive, then a new first day. One employment per person. */
function ComeBack({ person, onClose }: { person: Employee; onClose: () => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const submit = async (f: FormData) => {
    const id = person.personId;
    if (await save(async () => {
      if (person.archived) await api(`/persons/${id}/unarchive`, { method: 'POST' });
      const { version } = await api<Employee>(`/employees/${id}`);
      await api(`/employees/${id}`, { method: 'PATCH', ifMatch: version, body: { startsOn: value(f, 'startsOn'), endsOn: null } });
    })) onClose();
  };
  return (
    <FormSheet title={tx('instructions.back')} action={tx('instructions.save')} error={error} busy={busy} fields={['startsOn']} onClose={onClose} onSubmit={(f) => void submit(f)}>
      <Field label={tx('instructions.start')} name="startsOn" type="date" defaultValue={todayLocal()} error={error?.fieldError('startsOn')} />
      <p>{tx('instructions.back.hint')}</p>
    </FormSheet>
  );
}
