import { useState, type ReactNode } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Plus, Printer } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import type { Instruction, InstructionRow } from '../../../../shared/safety/instructions.ts';
import { DRAWING } from '../../../../shared/safety/status.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Place } from '../shared/Place.tsx';
import { ProofUpload, type Proof } from '../shared/ProofUpload.tsx';
import { dayText, useStanding } from '../shared/standing.tsx';
import { Refusal, useEmployees, useSave, useTopics } from './data.tsx';
import { OccasionField, PersonPick, PlanForm } from './PlanForm.tsx';
import { Records } from './Records.tsx';
import './instructions.css';

/** /unterweisungen/:id?: the list, a new date (?neu=1), and one instruction from plan to proof on a single page. */
export function Instructions({ me }: { me: Me }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  if (id) return <InstructionPage key={id} me={me} id={id} />;
  if (params.get('neu') === '1' && me.permissions.records === 'write') return <NewPlan again={params.get('nachholen')} />;
  return <InstructionList me={me} />;
}

function Back() {
  const tx = useText();
  return <Link className="back" to="/unterweisungen"><ArrowLeft size={18} aria-hidden /> {tx('instructions.title')}</Link>;
}
const useInstruction = (id: string | null) => useQuery({ queryKey: ['instruction', id], queryFn: () => api<Instruction>(`/instructions/${id}`), enabled: !!id });

function NewPlan({ again }: { again: string | null }) {
  const tx = useText();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = useInstruction(again).data;
  const title = tx(again ? 'instructions.again' : 'instructions.plan');
  useTitle(title);
  return (
    <div className="page">
      <Back />
      <PageHead title={title} intro={tx('instructions.plan.intro')} />
      {(!again || from) && <PlanForm again={from} topicId={params.get('thema')} personId={params.get('person')} onDone={(id) => navigate(`/unterweisungen/${id}`, { replace: true })} onCancel={() => navigate(-1)} />}
    </div>
  );
}

const PAGE = 50;
function InstructionList({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('instructions.title'));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canWrite = me.permissions.records === 'write';
  const dialog = canWrite ? params.get('neu') : null;
  const [several, setSeveral] = useState(false);
  const planned = useQuery({ queryKey: ['instructions', 'planned'], queryFn: () => api<{ items: InstructionRow[] }>('/instructions?held=false&limit=200') });
  const held = useInfiniteQuery({
    queryKey: ['instructions', 'held'], initialPageParam: '', getNextPageParam: (p: { nextCursor: string | null }) => p.nextCursor ?? undefined,
    queryFn: ({ pageParam }) => api<{ items: InstructionRow[]; nextCursor: string | null }>(`/instructions?held=true&limit=${PAGE}${pageParam ? `&cursor=${pageParam}` : ''}`),
  });
  // What comes next stands first.
  const dates = planned.data ? [...planned.data.items].reverse() : [];
  const done = held.data?.pages.flatMap((p) => p.items) ?? [];
  const bare = done.filter((r) => !r.sheet);
  const empty = planned.data && held.data && !dates.length && !done.length;
  return (
    <div className="page">
      <PageHead title={tx('instructions.title')} intro={tx('instructions.intro')} actions={canWrite && (
        <>
          <Link className="btn btn-primary" to="/unterweisungen?neu=1"><Plus size={18} aria-hidden /> {tx('instructions.plan')}</Link>
          <button className="btn" onClick={() => setParams({ neu: 'bescheinigung' })}>{tx('instructions.certificate')}</button>
        </>
      )} />
      {(planned.error ?? held.error) && <Refusal error={(planned.error ?? held.error) as never} />}
      {(planned.isPending || held.isPending) && <div className="skeleton-place" aria-hidden />}
      {empty && <div className="empty-state"><h2>{tx('instructions.none')}</h2><p>{tx('instructions.noneHint')}</p></div>}
      {dates.length > 0 && <section aria-labelledby="planned"><h2 id="planned">{tx('instructions.planned')}</h2><Records rows={dates} /></section>}
      {done.length > 0 && (
        <section className={dates.length ? 'section' : undefined} aria-labelledby="held">
          <div className="section-head"><h2 id="held">{tx('instructions.held')}</h2>{canWrite && bare.length > 1 && <button className="btn" onClick={() => setSeveral(true)}>{tx('instructions.several')}</button>}</div>
          <Records rows={done} />
          {held.hasNextPage && <div className="actions-row"><button className="btn" disabled={held.isFetchingNextPage} onClick={() => void held.fetchNextPage()}>{tx('instructions.more')}</button></div>}
        </section>
      )}
      {dialog === 'bescheinigung' && <Certificate topicId={params.get('thema')} personId={params.get('person')} onClose={() => setParams({})} onDone={(id) => navigate(`/unterweisungen/${id}`)} />}
      {several && <SeveralDays rows={bare} onClose={() => setSeveral(false)} />}
    </div>
  );
}

/** One signed list for several days. Signatures are ticked per day afterwards, beside the photo. */
function SeveralDays({ rows, onClose }: { rows: InstructionRow[]; onClose: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const { save, error, busy } = useSave();
  const [proof, setProof] = useState<Proof | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const submit = async () => { if (await save(() => api('/instructions/proofs', { method: 'POST', body: { fileId: proof!.id, instructionIds: ids } }))) onClose(); };
  return (
    <Sheet title={tx('instructions.several')} open onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button><button className="btn btn-primary" disabled={busy || !proof || !ids.length} onClick={() => void submit()}>{tx('instructions.proof.save')}</button></>}>
      <div className="form">
        <Refusal error={error} />
        <p>{tx('instructions.several.intro')}</p>
        <ProofUpload module="records" label={tx('instructions.list')} value={proof} onChange={setProof} />
        <fieldset className="picks">
          <legend>{tx('instructions.several.days')}</legend>
          <ul>{rows.map((r) => <PersonPick key={r.id} name={dayText(fmt, r.heldOn!, r.heldPrecision)} note={r.topics.map((t) => t.name).join(', ')} checked={ids.includes(r.id)} onChange={(on) => setIds((l) => (on ? [...l, r.id] : l.filter((x) => x !== r.id)))} />)}</ul>
        </fieldset>
      </div>
    </Sheet>
  );
}

function Certificate({ topicId, personId, onClose, onDone }: { topicId: string | null; personId: string | null; onClose: () => void; onDone: (id: string) => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const topics = useTopics('qualification');
  const people = useEmployees().data?.items;
  const [proof, setProof] = useState<Proof | null>(null);
  async function submit(f: FormData) {
    let id = '';
    const body = { personId: f.get('person'), topicId: f.get('topic'), completedOn: f.get('completedOn'), provider: f.get('provider'), fileId: proof?.id ?? null };
    if (await save(async () => { id = (await api<Instruction>('/qualifications', { method: 'POST', body })).id; })) onDone(id);
  }
  return (
    <Sheet title={tx('instructions.certificate')} open onClose={onClose} footer={<><button className="btn btn-ghost" onClick={onClose}>{tx('shell.cancel')}</button><button className="btn btn-primary" form="certificate" disabled={busy || !topics?.length || !people?.length}>{tx('instructions.certificate.save')}</button></>}>
      {topics && people && (
        <form id="certificate" className="form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(new FormData(e.currentTarget)); }}>
          <Refusal error={error} fields={['completedOn', 'provider']} />
          {!topics.length && <p>{tx('instructions.certificate.noTopic')}</p>}
          <div className="field"><label htmlFor="c-person">{tx('instructions.person')}</label><select id="c-person" name="person" className="select" defaultValue={personId ?? undefined}>{people.map((p) => <option key={p.personId} value={p.personId}>{p.name}</option>)}</select></div>
          <div className="field"><label htmlFor="c-topic">{tx('instructions.course')}</label><select id="c-topic" name="topic" className="select" defaultValue={topicId ?? undefined}>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <Field label={tx('instructions.completedOn')} name="completedOn" type="date" required error={error?.fieldError('completedOn')} />
          <Field label={tx('instructions.provider')} name="provider" required autoComplete="off" error={error?.fieldError('provider')} />
          <ProofUpload module="records" label={tx('instructions.certificate.file')} value={proof} onChange={setProof} />
          </form>
      )}
    </Sheet>
  );
}

/** The stored list as a picture; a PDF opens in its own tab. */
function Stored({ file }: { file: Proof }) {
  const tx = useText();
  const [noPicture, setNoPicture] = useState(false);
  const src = `/api/v1/safety-files/${file.id}?inline=true`;
  return (
    <figure className="stored">
      {!noPicture && <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={tx('instructions.photo')} onError={() => setNoPicture(true)} /></a>}
      <figcaption><a href={src} target="_blank" rel="noreferrer">{tx('instructions.open')}: {file.name}</a></figcaption>
    </figure>
  );
}

function InstructionPage({ me, id }: { me: Me; id: string }) {
  const tx = useText();
  const fmt = useFormat();
  const navigate = useNavigate();
  const { data: i, error } = useInstruction(id);
  const [mode, setMode] = useState<'edit' | 'correct'>();
  const canWrite = me.permissions.records === 'write';
  const title = i ? i.topics.map((t) => t.name).join(', ') : tx(error ? 'instructions.gone' : 'instructions.title');
  useTitle(title);
  if (!i) return <div className="page"><Back /><PageHead title={title} />{error && <Refusal error={error as never} />}</div>;
  const course = i.kind === 'qualification';
  const absent = i.participants.filter((p) => p.present === false);
  const done = () => setMode(undefined);
  const day = i.heldOn ? dayText(fmt, i.heldOn, i.heldPrecision) : fmt.day(i.plannedFor);
  const intro = !i.heldOn ? tx(i.plannedFor! < todayLocal() ? 'instructions.wasPlanned' : 'instructions.isPlanned', { day })
    : [tx(course ? 'instructions.wasCourse' : 'instructions.wasHeld', { day }), i.conductedBy && tx(course ? 'instructions.courseBy' : 'instructions.heldBy', { by: i.conductedBy })].filter(Boolean).join(' ');
  const print = !course && !i.sheet && <a className="btn" href={`/api/v1/instructions/${id}/sheet.pdf`} target="_blank" rel="noreferrer"><Printer size={18} aria-hidden /> {tx('instructions.print')}</a>;
  const holding = !i.heldOn || mode === 'correct';
  let work: ReactNode;
  if (mode === 'edit') work = <PlanForm edit={i} onDone={done} onCancel={done} />;
  else if (holding && canWrite) work = <HoldForm key={i.version} i={i} onDone={done} onCancel={i.heldOn ? done : undefined} />;
  else work = (
    <div className="work">
      <div className="work-col">{i.heldOn && <ProofPart key={i.sheet?.id ?? 'none'} i={i} canWrite={canWrite} />}<Facts i={i} /></div>
      <div className="work-col"><After i={i} /></div>
    </div>
  );
  return (
    <div className="page">
      <Back />
      <PageHead title={title} intro={intro} actions={mode !== 'edit' && (
        <>
          {print}
          {canWrite && !i.heldOn && <button className="btn" onClick={() => setMode('edit')}>{tx('instructions.plan.edit')}</button>}
          {canWrite && !course && i.heldOn && !i.sheet && mode !== 'correct' && <button className="btn" onClick={() => setMode('correct')}>{tx('instructions.correct')}</button>}
        </>
      )} />
      {i.viaAgent && !i.heldOn && <p className="notice">{tx('instructions.viaAgent')}</p>}
      {work}
      {!mode && absent.length > 0 && (
        <section className="section" aria-labelledby="absent">
          <h2 id="absent">{tx('instructions.absent')}</h2>
          <p>{tx('instructions.absent.hint', { names: absent.map((p) => p.name).join('; ') })}</p>
          {canWrite && <div className="actions-row"><Link className="btn" to={`/unterweisungen?neu=1&nachholen=${id}`}>{tx('instructions.again')}</Link></div>}
        </section>
      )}
      {canWrite && !mode && (i.sheet ? <TakeOff i={i} /> : <Remove i={i} onDone={() => navigate('/unterweisungen', { replace: true })} />)}
    </div>
  );
}

function Facts({ i }: { i: Instruction }) {
  const tx = useText();
  return (
    <dl className="facts">
      {i.occasion && <><dt>{tx('instructions.occasion')}</dt><dd>{tx(`instructions.occasion.${i.occasion}`)}</dd></>}
      {i.kind === 'instruction' && <><dt>{tx('instructions.content')}</dt><dd className="long">{i.content ?? tx('instructions.unknown')}</dd></>}
      {i.oral && <><dt>{tx('instructions.manner')}</dt><dd>{tx('instructions.manner.oral')}</dd></>}
      {!i.heldOn && <><dt>{tx('instructions.who.short')}</dt><dd>{i.participants.map((p) => p.name).join('; ') || tx('instructions.unknown')}</dd></>}
    </dl>
  );
}

/** Who was there. Nobody is ticked beforehand: presence is something a person saw. */
function HoldForm({ i, onDone, onCancel }: { i: Instruction; onDone: () => void; onCancel?: () => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const today = todayLocal();
  const people = useEmployees().data?.items;
  const [day, setDay] = useState(i.heldOn ?? (i.plannedFor! <= today ? i.plannedFor! : today));
  const [occasion, setOccasion] = useState(i.occasion ?? 'repeat');
  const [conductedBy, setConductedBy] = useState(i.conductedBy ?? '');
  const [content, setContent] = useState(i.content ?? '');
  const [oral, setOral] = useState(i.oral);
  const [there, setThere] = useState<string[]>(i.participants.filter((p) => p.present).map((p) => p.personId));
  const planned = i.participants.map((p) => p.personId);
  const others = people?.filter((p) => !planned.includes(p.personId)) ?? [];
  const tick = (id: string) => (on: boolean) => setThere((l) => (on ? [...l, id] : l.filter((x) => x !== id)));
  const submit = async () => { if (await save(() => api(`/instructions/${i.id}/hold`, { method: 'POST', body: { heldOn: day, occasion, conductedBy, content, oral, presentIds: there } }))) onDone(); };
  return (
    <form className="work" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="work-col">
        <Refusal error={error} fields={['heldOn', 'conductedBy', 'content', 'oral', 'presentIds']} />
        <fieldset className="picks">
          <legend>{tx('instructions.present')}</legend>
          <p className="hint">{tx('instructions.present.hint')}</p>
          {planned.length > 1 && <button type="button" className="btn" onClick={() => setThere((l) => [...new Set([...l, ...planned])])}>{tx('instructions.present.all')}</button>}
          <ul>{i.participants.map((p) => <PersonPick key={p.personId} name={p.name} checked={there.includes(p.personId)} onChange={tick(p.personId)} />)}</ul>
          {others.length > 0 && <details open={!planned.length}><summary>{tx('instructions.present.others')}</summary><ul>{others.map((p) => <PersonPick key={p.personId} name={p.name} checked={there.includes(p.personId)} onChange={tick(p.personId)} />)}</ul></details>}
          {error?.fieldError('presentIds') && <p className="error" role="alert">{error.fieldError('presentIds')}</p>}
        </fieldset>
      </div>
      <div className="work-col">
        <div className="form-row">
          <Field label={tx('instructions.heldOn')} type="date" required max={today} value={day} onChange={(e) => setDay(e.target.value)} hint={i.heldPrecision === 'month' && day === i.heldOn ? tx('instructions.heldOn.month') : undefined} error={error?.fieldError('heldOn')} />
          <OccasionField value={occasion} onChange={setOccasion} />
        </div>
        <Field label={tx('instructions.by')} required value={conductedBy} onChange={(e) => setConductedBy(e.target.value)} autoComplete="off" error={error?.fieldError('conductedBy')} />
        <div className="field">
          <label htmlFor="content">{tx('instructions.content')}</label>
          <textarea id="content" className="textarea" rows={4} maxLength={4000} value={content} onChange={(e) => setContent(e.target.value)} aria-invalid={error?.fieldError('content') ? true : undefined} aria-describedby={error?.fieldError('content') ? 'content-error' : undefined} />
          {error?.fieldError('content') && <span className="error" id="content-error" role="alert">{error.fieldError('content')}</span>}
        </div>
        <div className="picks">
          <label className="pick"><input type="checkbox" checked={oral} onChange={(e) => setOral(e.target.checked)} aria-invalid={error?.fieldError('oral') ? true : undefined} aria-describedby={error?.fieldError('oral') ? 'oral-error' : undefined} /><span>{tx('instructions.oral')}</span></label>
          {error?.fieldError('oral') && <p className="error" id="oral-error" role="alert">{error.fieldError('oral')}</p>}
        </div>
        <div className="save-row">
          <button className="btn btn-primary" disabled={busy}>{tx(i.heldOn ? 'instructions.save' : 'instructions.hold')}</button>
          {onCancel ? <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('shell.cancel')}</button> : <p>{tx('instructions.hold.next')}</p>}
        </div>
      </div>
    </form>
  );
}

/** The signed list: uploaded, looked at, and where a topic asks for it, the signatures ticked beside the photo. */
function ProofPart({ i, canWrite }: { i: Instruction; canWrite: boolean }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const [proof, setProof] = useState<Proof | null>(i.sheet);
  const present = i.participants.filter((p) => p.present);
  const saved = present.filter((p) => p.signed).map((p) => p.personId);
  const [signed, setSigned] = useState<string[]>(saved);
  const needed = i.topics.some((t) => t.needsSignature);
  const changed = !i.sheet || saved.length !== signed.length || saved.some((s) => !signed.includes(s));
  const submit = () => save(() => api(`/instructions/${i.id}/proof`, { method: 'PUT', body: { fileId: proof!.id, signedPersonIds: signed } }));
  return (
    <section aria-labelledby="proof" className="proof">
      <h2 id="proof">{tx(i.kind === 'qualification' ? 'instructions.certificate.file' : 'instructions.list')}</h2>
      <Refusal error={error} />
      {!i.sheet && canWrite && <ProofUpload module="records" label={tx('instructions.list')} value={proof} onChange={setProof} />}
      {!i.sheet && !canWrite && <p className="wall-empty">{tx('safety.upload.missing')}</p>}
      {proof && (i.sheet || needed) && (
        <div className={needed ? 'seen' : undefined}>
          <Stored key={proof.id} file={proof} />
          {needed && (
            <fieldset className="picks">
              <legend>{tx('instructions.signed')}</legend>
              <p className="hint">{tx('instructions.signed.hint')}</p>
              <ul>{present.map((p) => <PersonPick key={p.personId} name={p.name} disabled={!canWrite} checked={signed.includes(p.personId)} onChange={(on) => setSigned((l) => (on ? [...l, p.personId] : l.filter((x) => x !== p.personId)))} />)}</ul>
            </fieldset>
          )}
        </div>
      )}
      {canWrite && proof && changed && (
        <div className="save-row">
          <button className="btn btn-primary" disabled={busy} onClick={() => void submit()}>{tx(i.sheet ? 'instructions.signed.save' : 'instructions.proof.save')}</button>
          {needed && signed.length < present.length && <p>{tx('instructions.signed.open', { signed: signed.length, present: present.length })}</p>}
        </div>
      )}
      {i.sheet && i.kind === 'instruction' && <p className="hint">{tx('instructions.keepPaper')}</p>}
    </section>
  );
}

/** How everybody stands now: the place is covered as soon as day and proof are both there. */
function After({ i }: { i: Instruction }) {
  const tx = useText();
  const s = useStanding();
  const people = useEmployees().data?.items;
  const topicIds = i.topics.map((t) => t.id);
  const rows = people?.filter((p) => i.participants.some((x) => x.personId === p.personId)).flatMap((p) => p.standing.filter((r) => topicIds.includes(r.topicId!))) ?? [];
  if (!rows.length) return null;
  return (
    <section aria-labelledby="after">
      <h2 id="after">{tx('instructions.after')}</h2>
      <ul className="after">{rows.map((r) => <li key={r.key}><Place to={r.path} drawing={DRAWING[r.state]} form={r.kind === 'qualification' ? 'card' : 'list'} topic={topicIds.length > 1 ? `${r.who}: ${r.title}` : r.who} word={s.word(r)} detail={s.detail(r)} /></li>)}</ul>
    </section>
  );
}

/** Taking a proof off needs a reason and a fresh confirmation; api() asks for the latter. */
function TakeOff({ i }: { i: Instruction }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <section className="section">
      {!open ? <button className="btn" onClick={() => setOpen(true)}>{tx('instructions.takeOff')}</button> : (
        <form className="inline-form narrow" noValidate onSubmit={(e) => { e.preventDefault(); void save(() => api(`/instructions/${i.id}/proof`, { method: 'DELETE', body: { reason } })); }}>
          <h2>{tx('instructions.takeOff')}</h2>
          <p>{tx('instructions.takeOff.hint')}</p>
          <Refusal error={error} fields={['reason']} />
          <Field label={tx('instructions.reason')} autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} error={error?.fieldError('reason')} />
          <div className="actions-row"><button className="btn btn-danger" disabled={busy}>{tx('instructions.takeOff')}</button><button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>{tx('shell.cancel')}</button></div>
        </form>
      )}
    </section>
  );
}

/** Cancels a date, or deletes an entry without a proof. Asks once more, because nothing brings it back. */
function Remove({ i, onDone }: { i: Instruction; onDone: () => void }) {
  const tx = useText();
  const { save, error, busy } = useSave();
  const [open, setOpen] = useState(false);
  const word = tx(i.heldOn ? 'instructions.delete' : 'instructions.cancel');
  return (
    <section className="section">
      {!open ? <button className="btn" onClick={() => setOpen(true)}>{word}</button> : (
        <div className="inline-form narrow" role="group" aria-label={word}>
          <p>{tx(i.heldOn ? 'instructions.delete.hint' : 'instructions.cancel.hint')}</p>
          <Refusal error={error} />
          <div className="actions-row"><button className="btn btn-danger" autoFocus disabled={busy} onClick={() => void save(() => api(`/instructions/${i.id}`, { method: 'DELETE' })).then((ok) => ok && onDone())}>{word}</button><button className="btn btn-ghost" onClick={() => setOpen(false)}>{tx('instructions.keep')}</button></div>
        </div>
      )}
    </section>
  );
}
