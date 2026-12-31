import { ArrowLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { HAZARD_SOURCES, type Assessment, type AssessmentVersion, type Hazard } from '../../../../shared/safety/assessments.ts';
import type { Measure } from '../../../../shared/safety/measures.ts';
import { Field } from '../../../components/Field.tsx';
import { InlineEdit } from '../../../components/InlineEdit.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Place } from '../shared/Place.tsx';
import { ProofUpload } from '../shared/ProofUpload.tsx';
import { StandingPlace } from '../shared/standing.tsx';
import { MeasureForm, MeasurePlace, MeasureSheet } from './measures.tsx';
import { activityIds, ActivityChoice, Area, Choice, KnowledgeNotice, NotReleased, OriginChoice, useRefresh, value, WriteForm } from './parts.tsx';

type Open = 'edit' | 'version' | 'close' | 'discard' | { hazardKey: string | null } | null;
const paper = (v: AssessmentVersion) => `/api/v1/assessment-versions/${v.id}/document.pdf`;

/** One assessment: its draft or its newest version, the measures at the hazards, and every version before. */
export function AssessmentPage({ id, me }: { id: string; me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<Open>(null);
  const [draftError, setDraftError] = useState('');
  const { data: a, error } = useQuery({ queryKey: ['assessment', id], queryFn: () => api<Assessment>(`/assessments/${id}`), retry: false });
  useTitle(a?.title ?? tx('assessment.title'));
  const back = <Link className="back" to="/beurteilung"><ArrowLeft size={18} aria-hidden /> {tx('assessment.title')}</Link>;
  if (!a) return <div className="page">{back}<PageHead title={tx('assessment.title')} />{error ? <div className="alert alert-error" role="alert">{error instanceof ApiError ? error.problem.title : tx('shell.failed')}</div> : <div className="skeleton-place" />}</div>;

  const canWrite = me.permissions.workplace === 'write';
  const v = a.versions[0];
  const draft = v && !v.releasedAt ? v : undefined;
  const editing = canWrite ? draft : undefined;
  const today = todayLocal();
  const shut = () => setOpen(null);
  const measurePath = (m: string) => `/beurteilung/${id}?massnahme=${m}`;
  const later = a.activities.filter((x) => !x.released).map((x) => x.name);
  const others = a.measures.filter((m) => v?.origin !== 'own' || !v.hazards.some((h) => h.key === m.hazardKey));
  /** Single details of the draft are saved at once; what others changed meanwhile is loaded instead of overwritten. */
  async function patch(body: object) {
    try {
      await api(`/assessment-versions/${draft!.id}`, { method: 'PATCH', body, ifMatch: draft!.version });
    } catch (err) {
      if (err instanceof ApiError && err.problem.status === 412) void refresh();
      throw err;
    }
    await refresh();
  }
  const titles = { edit: 'assessment.edit', version: 'assessment.version.new', close: 'assessment.close', discard: 'assessment.draft.delete' } as const;

  return (
    <div className="page">
      {back}
      <PageHead title={a.title} intro={a.activities.map((x) => x.name).join(', ') || tx('assessment.activities.empty')} actions={canWrite && !a.closedOn && (
        <>
          {v && !draft && <button className="btn btn-primary" onClick={() => setOpen('version')}>{tx('assessment.version.new')}</button>}
          <button className="btn" onClick={() => setOpen('edit')}>{tx('assessment.change')}</button>
          {v && !draft && <button className="btn" onClick={() => setOpen('close')}>{tx('assessment.close')}</button>}
        </>
      )} />
      {a.closedOn && <p className="alert alert-strong">{tx('assessment.closed.text', { day: fmt.day(a.closedOn), after: fmt.day(a.deleteAfter) })}</p>}
      {!a.closedOn && a.released && later.length > 0 && <p className="alert alert-strong">{tx('assessment.activities.later', { names: later.join(', ') })}</p>}
      <div className="gbu-top">
        <ul className="places">
          {a.standing && a.released && <li><StandingPlace row={a.standing} topic={tx('assessment.review')} /></li>}
          {!a.released && <li><NotReleased /></li>}
          {a.support && <li><StandingPlace row={a.support} /></li>}
        </ul>
        <KnowledgeNotice />
      </div>

      {!v && canWrite && !a.closedOn && (
        <section className="section gbu-narrow" aria-labelledby="begin">
          <h2 id="begin">{tx('assessment.version.first')}</h2>
          <WriteForm label={tx('assessment.version.first')} action={tx('assessment.version.begin')} save={(f) => api(`/assessments/${id}/versions`, { method: 'POST', body: { origin: value(f, 'origin') } })}>{() => <OriginChoice />}</WriteForm>
        </section>
      )}

      {v && (
        <section className="section" aria-labelledby="version">
          <h2 id="version">{tx(draft ? 'assessment.version.draft' : 'assessment.version.released', { number: v.number })}</h2>
          <dl className="facts">
            <Fact label={tx('assessment.assessedOn')}>{editing ? <InlineEdit label={tx('assessment.assessedOn')} type="date" value={v.assessedOn} display={fmt.day} field="assessedOn" onSave={(d) => patch({ assessedOn: d || null })} /> : fmt.day(v.assessedOn) || tx('assessment.missing')}</Fact>
            <Fact label={tx('assessment.assessedBy')}>{editing ? <InlineEdit label={tx('assessment.assessedBy')} value={v.assessedBy} field="assessedBy" onSave={(t) => patch({ assessedBy: t || null })} /> : v.assessedBy ?? tx('assessment.missing')}</Fact>
            {v.origin === 'file' && <Fact label={tx('assessment.tool')}>{editing ? <InlineEdit label={tx('assessment.tool')} value={v.tool} field="tool" onSave={(t) => patch({ tool: t || null })} /> : v.tool ?? tx('assessment.missing')}</Fact>}
            {v.reason && <Fact label={tx('assessment.reason')}>{v.reason}</Fact>}
            {v.releasedAt && <Fact label={tx('assessment.releasedOn')}>{tx('assessment.releasedBy', { day: fmt.date(v.releasedAt), who: v.releasedBy! })}</Fact>}
            {!editing && <Fact label={tx('assessment.paper')}><a href={paper(v)} target="_blank" rel="noreferrer">{v.file?.name ?? tx('assessment.paper.open')}</a></Fact>}
          </dl>
          {editing && v.origin === 'file' && (
            <div className="gbu-narrow gbu-file">
              <ProofUpload module="workplace" label={tx('assessment.file')} office value={v.file} onChange={(f) => { setDraftError(''); patch({ fileId: f.id }).catch((err: ApiError) => setDraftError([err.problem?.title, err.problem?.detail].filter(Boolean).join(' '))); }} />
              {draftError && <div className="alert alert-error" role="alert">{tx('assessment.notSaved')} {draftError}</div>}
            </div>
          )}
        </section>
      )}

      {v?.origin === 'own' && <Hazards key={v.id} v={v} measures={a.measures} editing={!!editing} onMeasure={canWrite && !a.closedOn ? (hazardKey) => setOpen({ hazardKey }) : undefined} path={measurePath} />}

      {(v?.origin === 'file' || others.length > 0) && (
        <section className="section" aria-labelledby="others">
          <h2 id="others">{tx(v?.origin === 'own' ? 'assessment.measures.others' : 'assessment.measures.title')}</h2>
          {others.length > 0 ? <ul className="places">{others.map((m) => <li key={m.id}><MeasurePlace m={m} to={measurePath(m.id)} /></li>)}</ul> : <p className="muted">{tx('assessment.measures.fromFile')}</p>}
          {canWrite && !a.closedOn && v?.origin === 'file' && <div className="actions-row"><button className="btn" onClick={() => setOpen({ hazardKey: null })}>{tx('assessment.measure.new')}</button></div>}
        </section>
      )}

      {editing && (
        <section className="section gbu-narrow" aria-labelledby="release">
          <h2 id="release">{tx('assessment.release')}</h2>
          <p className="gbu-lead">{tx('assessment.release.text')}</p>
          <WriteForm label={tx('assessment.release')} action={tx('assessment.release.save')} save={(f) => api(`/assessment-versions/${editing.id}/release`, { method: 'POST', body: { expected: editing.checksum, reviewOn: value(f, 'reviewOn') ?? '' } })}>
            {(at) => <Field label={tx('assessment.release.review')} name="reviewOn" type="date" min={today} hint={tx('assessment.release.review.hint')} error={at('reviewOn')} />}
          </WriteForm>
          <div className="actions-row gbu-more">
            {(editing.origin === 'own' || editing.file) && <a className="btn btn-ghost" href={paper(editing)} target="_blank" rel="noreferrer">{tx('assessment.draft.paper')}</a>}
            <button type="button" className="btn btn-ghost btn-danger" onClick={() => setOpen('discard')}>{tx('assessment.draft.delete')}</button>
          </div>
        </section>
      )}

      {a.released && (
        <section className="section" aria-labelledby="versions">
          <h2 id="versions">{tx('assessment.versions')}</h2>
          <ul className="gbu-versions">
            {a.versions.filter((x) => x.releasedAt).map((x) => (
              <li key={x.id}>
                <div>
                  <b>{tx('assessment.version', { number: x.number })}</b> {tx('assessment.releasedBy', { day: fmt.date(x.releasedAt!), who: x.releasedBy! })}
                  {x.reason && <p>{x.reason}</p>}
                  <p className="meta">{tx('assessment.sum')} <span className="gbu-sum">{x.frozenSha256}</span></p>
                </div>
                <a className="btn" href={paper(x)} target="_blank" rel="noreferrer" aria-label={`${tx('assessment.paper.open')}: ${tx('assessment.version', { number: x.number })}`}>{tx('assessment.paper.open')}</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Sheet title={tx(open === null ? 'assessment.edit' : typeof open === 'string' ? titles[open] : 'assessment.measure.new')} open={!!open} onClose={shut}>
        {open === 'edit' && (
          <WriteForm label={tx('assessment.edit')} action={tx('shell.save')} onCancel={shut} save={async (f) => { await api(`/assessments/${id}`, { method: 'PATCH', ifMatch: a.version, body: { title: value(f, 'title') ?? '', activityIds: activityIds(f), ...(a.released && { reviewOn: value(f, 'reviewOn') }) } }); shut(); }}>
            {(at) => (
              <>
                <Field label={tx('assessment.name')} name="title" defaultValue={a.title} maxLength={200} error={at('title')} />
                {a.released && <Field label={tx('assessment.release.review')} name="reviewOn" type="date" defaultValue={a.reviewOn ?? ''} hint={tx('assessment.release.review.hint')} error={at('reviewOn')} />}
                <ActivityChoice chosen={a.activities} />
              </>
            )}
          </WriteForm>
        )}
        {open === 'version' && (
          <WriteForm label={tx('assessment.version.new')} action={tx('assessment.version.begin')} onCancel={shut} save={async (f) => { await api(`/assessments/${id}/versions`, { method: 'POST', body: { origin: value(f, 'origin'), reason: value(f, 'reason') ?? '' } }); shut(); }}>
            {(at) => (
              <>
                <p>{tx('assessment.version.text')}</p>
                <Area label={tx('assessment.version.reason')} name="reason" hint={tx('assessment.version.reason.hint')} maxLength={500} error={at('reason')} />
                <OriginChoice initial={v?.origin} />
              </>
            )}
          </WriteForm>
        )}
        {open === 'close' && (
          <WriteForm label={tx('assessment.close')} action={tx('assessment.close')} onCancel={shut} save={async (f) => { await api(`/assessments/${id}/close`, { method: 'POST', body: { closedOn: value(f, 'closedOn') ?? '', deleteAfter: value(f, 'deleteAfter') ?? '' } }); shut(); }}>
            {(at) => (
              <>
                <p>{tx('assessment.close.text')}</p>
                <Field label={tx('assessment.close.day')} name="closedOn" type="date" defaultValue={today} max={today} error={at('closedOn')} />
                <Field label={tx('assessment.close.delete')} name="deleteAfter" type="date" hint={tx('assessment.close.delete.hint')} error={at('deleteAfter')} />
              </>
            )}
          </WriteForm>
        )}
        {open === 'discard' && draft && (
          <WriteForm label={tx('assessment.draft.delete')} action={tx('assessment.draft.delete')} danger onCancel={shut} save={async () => { await api(`/assessment-versions/${draft.id}`, { method: 'DELETE' }); shut(); }}>
            {() => <p>{tx(a.released ? 'assessment.draft.delete.text' : 'assessment.draft.delete.first')}</p>}
          </WriteForm>
        )}
        {open && typeof open === 'object' && <MeasureForm me={me} link={{ assessmentId: id, hazardKey: open.hazardKey }} onDone={shut} />}
      </Sheet>
      <MeasureSheet id={params.get('massnahme')} me={me} onClose={() => setParams({}, { replace: true })} onOpen={(m) => void navigate(measurePath(m), { replace: true })} />
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <><dt>{label}</dt><dd>{children}</dd></>;

/** The hazards by the six sources of § 5 (3) ArbSchG, each with its measures. One that needs action and has none is a bare place. */
function Hazards({ v, measures, editing, onMeasure, path }: { v: AssessmentVersion; measures: Measure[]; editing: boolean; onMeasure?: (key: string) => void; path: (id: string) => string }) {
  const tx = useText();
  const { lang } = useFormat();
  /** Key of the hazard that is open, or the number of the source that gets a new one. */
  const [open, setOpen] = useState<string | number | null>(null);
  const put = async (hazards: (Omit<Hazard, 'key'> & { key?: string })[]) => {
    await api(`/assessment-versions/${v.id}/hazards`, { method: 'PUT', body: { hazards }, ifMatch: v.version });
    setOpen(null);
  };
  const form = (source: number, h?: Hazard) => {
    const at = h ? v.hazards.indexOf(h) : v.hazards.length;
    return (
      <div className="inline-form">
        <WriteForm label={tx(h ? 'assessment.hazard.edit' : 'assessment.hazard.new')} action={tx('assessment.hazard.save')} onCancel={() => setOpen(null)} save={(f) => {
          const next = { key: h?.key, source, description: value(f, 'description') ?? '', needsAction: f.get('needsAction') === 'yes' };
          return put(h ? v.hazards.map((x) => (x === h ? next : x)) : [...v.hazards, next]);
        }}>
          {(err) => (
            <>
              <Area label={tx('assessment.hazard.text')} name="description" defaultValue={h?.description} maxLength={1000} autoFocus error={err(`hazards.${at}.description`)} />
              <Choice legend={tx('assessment.hazard.action')} name="needsAction" defaultValue={h && !h.needsAction ? 'no' : 'yes'} options={[{ value: 'yes', label: tx('assessment.hazard.action.yes'), hint: tx('assessment.hazard.action.yes.hint') }, { value: 'no', label: tx('assessment.hazard.action.no') }]} />
            </>
          )}
        </WriteForm>
        {h && <WriteForm label={tx('assessment.hazard.delete')} action={tx('assessment.hazard.delete')} danger save={() => put(v.hazards.filter((x) => x !== h))} />}
      </div>
    );
  };
  return (
    <section className="section" aria-labelledby="hazards">
      <h2 id="hazards">{tx('assessment.hazards')}</h2>
      <p className="gbu-lead">{tx('assessment.hazards.text')} <a href="https://www.gesetze-im-internet.de/arbschg/__5.html" target="_blank" rel="noreferrer">{tx('assessment.hazards.law')}</a></p>
      <ol className="gbu-sources">
        {HAZARD_SOURCES.map((source, i) => {
          const list = v.hazards.filter((h) => h.source === i + 1);
          return (
            <li key={source.de}>
              <div className="gbu-source">
                <h3>{i + 1}. {source[lang]}</h3>
                {editing && open !== i + 1 && <button className="btn btn-ghost" aria-label={`${tx('assessment.hazard.add')}: ${source[lang]}`} onClick={() => setOpen(i + 1)}>{tx('assessment.hazard.add')}</button>}
                {!editing && !list.length && <span className="muted">{tx('assessment.hazards.none')}</span>}
              </div>
              {list.length > 0 && (
                <ul className="gbu-hazards">
                  {list.map((h) => {
                    const mine = measures.filter((m) => m.hazardKey === h.key);
                    if (open === h.key) return <li key={h.key} className="wide">{form(h.source, h)}</li>;
                    return (
                      <li key={h.key}>
                        <div>
                          <p className="gbu-what">{h.description}</p>
                          <p className="muted">{tx(h.needsAction ? 'assessment.hazard.needs' : 'assessment.hazard.fine')}</p>
                          <div className="gbu-hazard-actions">
                            {onMeasure && <button className="linklike" aria-label={`${tx('assessment.measure.new')}: ${h.description}`} onClick={() => onMeasure(h.key)}>{tx('assessment.measure.new')}</button>}
                            {editing && <button className="linklike" aria-label={`${tx('assessment.change')}: ${h.description}`} onClick={() => setOpen(h.key)}>{tx('assessment.change')}</button>}
                          </div>
                        </div>
                        <ul className="places">
                          {mine.map((m) => <li key={m.id}><MeasurePlace m={m} to={path(m.id)} /></li>)}
                          {h.needsAction && !mine.length && <li><Place drawing="gap" topic={tx('assessment.hazard.needs')} word={tx('assessment.hazard.bare')} /></li>}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              )}
              {open === i + 1 && form(i + 1)}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
