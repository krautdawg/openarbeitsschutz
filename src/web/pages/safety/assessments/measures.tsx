import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Person } from '../../../../shared/persons.ts';
import { displayName } from '../../../../shared/persons.ts';
import { MEASURE_LEVELS } from '../../../../shared/safety/common.ts';
import { LEVEL_TEXT, type Measure } from '../../../../shared/safety/measures.ts';
import { DRAWING, STATE_TEXT } from '../../../../shared/safety/status.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Place, PlaceWord } from '../shared/Place.tsx';
import { ProofUpload, type Proof } from '../shared/ProofUpload.tsx';
import { Area, Choice, value, WriteForm } from './parts.tsx';

type Status = 'open' | 'done' | 'all';
type Page = { items: Measure[]; nextCursor: string | null };

/** State word, drawing and day of a measure; the words of the due list, and two for what has left it. */
function useMeasureState() {
  const tx = useText();
  const fmt = useFormat();
  return (m: Measure) => {
    const settled = m.effective ? 'effective' : 'replaced';
    const day = !m.doneOn ? tx(m.state === 'overdue' ? 'safety.day.since' : 'safety.day.on', { day: fmt.day(m.dueOn) }) : tx('assessment.measure.doneOn', { day: fmt.day(m.doneOn) });
    return {
      drawing: m.state ? DRAWING[m.state] : m.effective ? 'ok' as const : 'else' as const,
      word: m.state ? STATE_TEXT[m.state][fmt.lang] : tx(`assessment.measure.${settled}`),
      day: [day, m.doneOn && !m.doneFile && tx('assessment.measure.noProof')].filter(Boolean).join(', '),
    };
  };
}

export function MeasurePlace({ m, to }: { m: Measure; to: string }) {
  const s = useMeasureState()(m);
  return <Place to={to} drawing={s.drawing} topic={m.text} word={s.word} detail={`${m.responsibleName}: ${s.day}`} />;
}

/** /beurteilung/massnahmen/:id? */
export function Measures({ me }: { me: Me }) {
  const tx = useText();
  const navigate = useNavigate();
  const { id } = useParams();
  useTitle(tx('assessment.measures.title'));
  const state = useMeasureState();
  const [status, setStatus] = useState<Status>('open');
  const [adding, setAdding] = useState(false);
  const list = useInfiniteQuery({
    queryKey: ['measures', status], initialPageParam: '', getNextPageParam: (p: Page) => p.nextCursor ?? undefined,
    queryFn: ({ pageParam }) => api<Page>(`/measures?status=${status}${pageParam && `&cursor=${pageParam}`}`),
  });
  const items = list.data?.pages.flatMap((p) => p.items);
  const canWrite = me.permissions.workplace === 'write';
  const close = () => void navigate('/beurteilung/massnahmen');

  return (
    <div className="page">
      <PageHead title={tx('assessment.measures.title')} intro={tx('assessment.measures.intro')} actions={<>{canWrite && <button className="btn btn-primary" onClick={() => setAdding(true)}>{tx('assessment.measure.new')}</button>}<Link className="btn" to="/beurteilung">{tx('assessment.toList')}</Link></>} />
      <div className="toolbar">
        <div className="segmented" role="group" aria-label={tx('assessment.measures.view')}>
          {(['open', 'done', 'all'] as const).map((s) => <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>{tx(`assessment.measures.${s}`)}</button>)}
        </div>
      </div>
      {list.error && <div className="alert alert-error" role="alert">{(list.error as Error).message}</div>}
      {items?.length === 0 && <div className="empty-state"><h2>{tx(`assessment.measures.${status}.empty`)}</h2><p>{tx('assessment.measures.empty.hint')}</p></div>}
      {!!items?.length && (
        <ul className="gbu-list" aria-label={tx('assessment.measures.title')}>
          {items.map((m) => {
            const s = state(m);
            return (
              <li key={m.id}>
                <div>
                  <h2><Link to={`/beurteilung/massnahmen/${m.id}`}>{m.text}</Link></h2>
                  <p>{m.responsibleName}</p>
                  {m.assessmentTitle && <p className="muted">{m.assessmentTitle}</p>}
                </div>
                <Place drawing={s.drawing} topic={tx('assessment.measure')} word={s.word} detail={s.day} />
              </li>
            );
          })}
        </ul>
      )}
      {list.hasNextPage && <div className="actions-row"><button className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tx('assessment.measures.more')}</button></div>}
      <Sheet title={tx('assessment.measure.new')} open={adding} onClose={() => setAdding(false)}>
        {adding && <MeasureForm me={me} onDone={() => setAdding(false)} />}
      </Sheet>
      <MeasureSheet id={id ?? null} me={me} onClose={close} onOpen={(next) => void navigate(`/beurteilung/massnahmen/${next}`)} />
    </div>
  );
}

/** One measure with its next step: done, then checked, then, if it did not work, the one that follows. */
export function MeasureSheet({ id, me, onClose, onOpen }: { id: string | null; me: Me; onClose: () => void; onOpen: (id: string) => void }) {
  const tx = useText();
  const { data, error } = useQuery({ queryKey: ['measures', 'one', id], queryFn: () => api<Page>(`/measures?status=all&id=${id}`), enabled: !!id });
  const m = data?.items[0];
  const state = useMeasureState();
  return (
    <Sheet title={tx('assessment.measure')} open={!!id} onClose={onClose}>
      {(error || (data && !m)) && <div className="alert alert-error" role="alert">{error ? (error as Error).message : tx('assessment.measure.gone')}</div>}
      <p role="status" className="sr-only">{m && state(m).word}</p>
      {/* A new version is a new form: what was typed for the last step does not stay. */}
      {m && <MeasureDetail key={m.version} m={m} me={me} onClose={onClose} onOpen={onOpen} />}
    </Sheet>
  );
}

function MeasureDetail({ m, me, onClose, onOpen }: { m: Measure; me: Me; onClose: () => void; onOpen: (id: string) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const s = useMeasureState()(m);
  const [mode, setMode] = useState<'edit' | 'reopen' | 'delete' | null>(null);
  const [file, setFile] = useState<Proof | null>(null);
  const today = todayLocal();
  const back = () => setMode(null);
  const post = (path: string, body: object) => api(`/measures/${m.id}/${path}`, { method: 'POST', body });
  const canWrite = me.permissions.workplace === 'write';

  if (mode === 'edit') return <MeasureForm me={me} measure={m} onDone={back} />;
  return (
    <div className="gbu-measure">
      <p className="gbu-measure-text">{m.text}</p>
      <p><PlaceWord drawing={s.drawing}><b>{s.word}</b></PlaceWord></p>
      <dl className="facts">
        <dt>{tx('assessment.measure.who')}</dt><dd>{m.responsibleName}</dd>
        <dt>{tx('assessment.measure.due')}</dt><dd>{fmt.day(m.dueOn)}</dd>
        {m.level && <><dt>{tx('assessment.measure.level')}</dt><dd>{LEVEL_TEXT[m.level][fmt.lang]}</dd></>}
        {m.assessmentId && <><dt>{tx('assessment.title')}</dt><dd><Link to={`/beurteilung/${m.assessmentId}`}>{m.assessmentTitle}</Link></dd></>}
        {m.doneOn && <><dt>{tx('assessment.measure.done')}</dt><dd>{fmt.day(m.doneOn)}, {m.doneFile ? <a href={`/api/v1/safety-files/${m.doneFile.id}?inline=true`} target="_blank" rel="noreferrer">{m.doneFile.name}</a> : tx('assessment.measure.noProof')}</dd></>}
        {m.checkedOn && <><dt>{tx('assessment.measure.checked')}</dt><dd>{fmt.day(m.checkedOn)}, {m.checkedBy}: {tx(m.effective ? 'assessment.measure.effective' : 'assessment.measure.ineffective')}{m.checkNote && <><br />{m.checkNote}</>}</dd></>}
      </dl>
      {m.replacesId && <p><button type="button" className="linklike" onClick={() => onOpen(m.replacesId!)}>{tx('assessment.measure.replaces')}</button></p>}
      {m.replacedById && <p><button type="button" className="linklike" onClick={() => onOpen(m.replacedById!)}>{tx('assessment.measure.replacedBy')}</button></p>}

      {canWrite && mode === null && (!m.doneOn || (!m.doneFile && m.effective === null)) && (
        <section aria-labelledby="done"><h3 id="done">{tx(m.doneOn ? 'assessment.done.later' : 'assessment.done.title')}</h3>
          <WriteForm label={tx('assessment.done.title')} action={tx(m.doneOn ? 'assessment.done.addProof' : 'assessment.done.save')} save={(f) => post('done', { doneOn: value(f, 'doneOn'), fileId: file?.id ?? null })}>
            {(at) => (
              <>
                <Field label={tx('assessment.done.day')} name="doneOn" type="date" defaultValue={m.doneOn ?? today} max={today} error={at('doneOn')} />
                <ProofUpload module="workplace" label={tx('assessment.done.proof')} value={file} onChange={setFile} />
                <p className="hint">{tx('assessment.done.hint')}</p>
              </>
            )}
          </WriteForm>
        </section>
      )}
      {canWrite && mode === null && m.doneOn && m.effective === null && (
        <section aria-labelledby="check"><h3 id="check">{tx('assessment.check.title')}</h3>
          <WriteForm label={tx('assessment.check.title')} action={tx('assessment.check.save')} save={(f) => post('check', { checkedOn: value(f, 'checkedOn'), checkedBy: value(f, 'checkedBy') ?? '', effective: f.has('effective') ? f.get('effective') === 'yes' : undefined, note: value(f, 'note') })}>
            {(at) => (
              <>
                <Choice legend={tx('assessment.check.question')} name="effective" options={[{ value: 'yes', label: tx('assessment.check.yes') }, { value: 'no', label: tx('assessment.check.no'), hint: tx('assessment.check.no.hint') }]} error={at('effective') && tx('assessment.check.choose')} />
                <div className="form-row">
                  <Field label={tx('assessment.check.day')} name="checkedOn" type="date" defaultValue={today} min={m.doneOn!} max={today} error={at('checkedOn')} />
                  <Field label={tx('assessment.check.by')} name="checkedBy" defaultValue={me.name} maxLength={200} error={at('checkedBy')} />
                </div>
                <Area label={tx('assessment.check.note')} name="note" hint={tx('assessment.check.note.hint')} maxLength={1000} error={at('note')} />
              </>
            )}
          </WriteForm>
        </section>
      )}
      {canWrite && mode === null && m.state === 'ineffective' && (
        <section aria-labelledby="next"><h3 id="next">{tx('assessment.next.title')}</h3><p className="muted">{tx('assessment.next.text')}</p>
          <MeasureForm me={me} link={{ assessmentId: m.assessmentId, hazardKey: m.hazardKey, replacesId: m.id }} onDone={onOpen} />
        </section>
      )}
      {mode === 'reopen' && <WriteForm label={tx('assessment.reopen')} action={tx('assessment.reopen')} save={(f) => post('reopen', { reason: value(f, 'reason') ?? '' })} onCancel={back}>{(at) => <Area label={tx('assessment.reopen.reason')} name="reason" hint={tx('assessment.reopen.hint')} maxLength={500} autoFocus error={at('reason')} />}</WriteForm>}
      {mode === 'delete' && <WriteForm label={tx('assessment.measure.delete')} action={tx('assessment.measure.delete')} danger save={async () => { await api(`/measures/${m.id}`, { method: 'DELETE' }); onClose(); }} onCancel={back}>{() => <p>{tx('assessment.measure.delete.text')}</p>}</WriteForm>}
      {canWrite && mode === null && (
        <div className="actions-row gbu-more">
          {!m.doneOn && <button type="button" className="btn btn-ghost" onClick={() => setMode('edit')}>{tx('assessment.change')}</button>}
          {!m.doneOn && <button type="button" className="btn btn-ghost btn-danger" onClick={() => setMode('delete')}>{tx('assessment.measure.delete')}</button>}
          {m.doneOn && !m.replacedById && <button type="button" className="btn btn-ghost" onClick={() => setMode('reopen')}>{tx('assessment.reopen')}</button>}
        </div>
      )}
    </div>
  );
}

const OTHER = 'other';
/** A new measure, or a change to an open one. `link`: what it belongs to. */
export function MeasureForm({ me, measure: m, link, onDone }: { me: Me; measure?: Measure; link?: { assessmentId: string | null; hazardKey: string | null; replacesId?: string }; onDone: (id: string) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const mayRead = (me.permissions.persons ?? 'none') !== 'none';
  const { data, isLoading } = useQuery({ queryKey: ['persons', 'choice'], queryFn: () => api<{ items: Person[] }>('/persons?limit=500'), enabled: mayRead });
  const people = (data?.items ?? []).filter((p) => p.kind === 'natural');
  const [picked, setPicked] = useState<string>();
  const person = picked ?? (m ? m.responsiblePersonId ?? OTHER : '');
  // Somebody of the staff is named and this reader may not see who: the name stays as it is.
  const keeps = !!m?.responsibleHidden;
  const byName = person === OTHER || !people.length;

  async function save(f: FormData) {
    const body = {
      text: value(f, 'text') ?? '', level: value(f, 'level'), dueOn: value(f, 'dueOn') ?? '',
      ...(!keeps && { responsiblePersonId: byName ? null : person || null, responsibleName: byName ? value(f, 'responsibleName') : null }),
    };
    const saved = m ? await api<Measure>(`/measures/${m.id}`, { method: 'PATCH', body, ifMatch: m.version }) : await api<Measure>('/measures', { method: 'POST', body: { ...body, ...link } });
    onDone(saved.id);
  }
  // Whether a name is chosen or typed depends on the list; the form waits for it.
  if (isLoading) return <div className="skeleton-place" />;
  return (
    <WriteForm label={tx(m ? 'assessment.measure.edit' : 'assessment.measure.new')} action={tx(m ? 'shell.save' : 'assessment.measure.create')} save={save} onCancel={m ? () => onDone(m.id) : undefined}>
      {(at) => (
        <>
          <Area label={tx('assessment.measure.text')} name="text" defaultValue={m?.text} maxLength={1000} error={at('text')} />
          <div className="field">
            <label htmlFor="measure-level">{tx('assessment.measure.level')}</label>
            <select id="measure-level" name="level" className="select" defaultValue={m?.level ?? ''} aria-describedby="measure-level-hint">
              <option value="">{tx('assessment.measure.level.none')}</option>
              {MEASURE_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_TEXT[l][fmt.lang]}</option>)}
            </select>
            <span id="measure-level-hint" className="hint">{tx('assessment.measure.level.hint')}</span>
          </div>
          {keeps && <div className="field"><span className="label">{tx('assessment.measure.who')}</span><p>{m.responsibleName}</p></div>}
          {!keeps && people.length > 0 && (
            <div className="field">
              <label htmlFor="measure-person">{tx('assessment.measure.who')}</label>
              <select id="measure-person" className="select" value={person} onChange={(e) => setPicked(e.target.value)}>
                <option value="">{tx('assessment.measure.who.choose')}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{displayName(p)}</option>)}
                <option value={OTHER}>{tx('assessment.measure.who.other')}</option>
              </select>
              {!byName && (at('responsibleName') ?? at('responsiblePersonId')) && <span className="error" role="alert">{at('responsibleName') ?? at('responsiblePersonId')}</span>}
            </div>
          )}
          {!keeps && byName && <Field label={tx(people.length ? 'assessment.measure.who.name' : 'assessment.measure.who')} name="responsibleName" defaultValue={m && !m.responsiblePersonId ? m.responsibleName : ''} maxLength={200} error={at('responsibleName')} />}
          <Field label={tx('assessment.measure.due')} name="dueOn" type="date" defaultValue={m?.dueOn} error={at('dueOn')} />
        </>
      )}
    </WriteForm>
  );
}
