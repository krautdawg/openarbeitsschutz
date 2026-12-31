import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { insurerRows } from '../../../../shared/safety/catalogue.ts';
import { MATERNITY_RESULTS, TOPIC_FRAMES, TOPIC_KINDS, type Insurer, type TopicFrame, type TopicKind } from '../../../../shared/safety/common.ts';
import { rowsForTopic, type Activity, type Topic } from '../../../../shared/safety/topics.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { IntervalForm } from '../shared/IntervalForm.tsx';
import { PlaceWord } from '../shared/Place.tsx';
import { periodText } from '../shared/standing.tsx';
import { Loading, Rules, SaveRow, Trouble, useBusiness, useSave } from './parts.tsx';

const PATH = '/einstellungen/themen';
const NEW = 'neu';

/** /einstellungen/themen/:id?: topics with their periods, and activities (?taetigkeit=) with their topics and maternity result. */
export function Topics({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('business.topics.title'));
  const go = useNavigate();
  const { id } = useParams();
  const [params] = useSearchParams();
  const activityId = params.get('taetigkeit');
  const business = useBusiness();
  const topics = useQuery({ queryKey: ['topics'], queryFn: () => api<Topic[]>('/topics') });
  const activities = useQuery({ queryKey: ['activities'], queryFn: () => api<Activity[]>('/activities') });
  const may = me.permissions.workplace === 'write';
  const today = todayLocal();
  const people = (n: number) => tx(n === 0 ? 'business.reach.none' : n === 1 ? 'business.reach.one' : 'business.reach.many', { count: n });
  const ended = (on: string | null) => (on && on < today ? tx('business.ended', { day: fmt.day(on) }) : null);
  if (!business.data || !topics.data || !activities.data) return <Loading title={tx('business.topics.title')} error={business.error ?? topics.error ?? activities.error} />;
  const { insurer } = business.data;
  const topic = topics.data.find((t) => t.id === id);
  const activity = activities.data.find((a) => a.id === activityId);
  const close = () => void go(PATH);

  return (
    <div className="business">
      <section aria-labelledby="topics">
        <h2 id="topics">{tx('business.topics.title')}</h2>
        <p className="prose">{tx('business.topics.intro')}</p>
        {insurer === 'unknown' ? <p>{tx('business.topics.noInsurer')} <Link to="/einstellungen/betrieb">{tx('business.topics.toBusiness')}</Link></p>
          : !insurerRows(insurer).length && <p>{tx('safety.interval.noRows')} {tx('business.insurer.noRows')}</p>}
        {may && <div className="actions-row"><Link className="btn btn-primary" to={`${PATH}/${NEW}`}>{tx('business.topic.add')}</Link></div>}
        {topics.data.length === 0 ? <p className="muted">{tx('business.topics.none')}</p> : (
          <ul className="rows entries">
            {topics.data.map((t) => {
              const rule = t.rules.find((r) => r.id === t.currentRuleId) ?? null;
              const next = t.rules.filter((r) => r.validFrom > today).at(-1);
              return (
                <li key={t.id}>
                  <div>
                    <b>{t.name}</b>
                    <span>{tx(`business.kind.${t.kind}`)}, {ended(t.endedOn) ?? people(t.people)}</span>
                  </div>
                  {rule ? <span>{periodText(tx, rule)}</span> : <PlaceWord drawing="unset" form={t.kind === 'qualification' ? 'card' : 'list'}>{tx('safety.rule.none')}</PlaceWord>}
                  <Link className="btn" to={`${PATH}/${t.id}`} aria-label={`${tx('safety.act.look')}: ${t.name}`}>{tx('safety.act.look')}</Link>
                  {next && <p className="next">{tx('business.rule.later', { day: fmt.day(next.validFrom) })}: {periodText(tx, next)}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="activities">
        <h2 id="activities">{tx('business.activities')}</h2>
        <p className="prose">{tx('business.activities.intro')}</p>
        {may && <div className="actions-row"><Link className="btn" to={`${PATH}?taetigkeit=${NEW}`}>{tx('business.activity.add')}</Link></div>}
        {activities.data.length === 0 ? <p className="muted">{tx('business.activities.none')}</p> : (
          <ul className="rows entries">
            {activities.data.map((a) => (
              <li key={a.id}>
                <div>
                  <b>{a.name}</b>
                  <span>{ended(a.endedOn) ?? people(a.people)}</span>
                  <span>{a.topicIds.map((x) => topics.data.find((t) => t.id === x)?.name).filter(Boolean).join(', ') || tx('business.activity.noTopics')}</span>
                </div>
                {a.maternityResult ? <span>{tx('business.maternity')}: {tx(`business.maternity.${a.maternityResult}`)}</span> : <PlaceWord drawing="gap">{tx('business.maternity.missing')}</PlaceWord>}
                <Link className="btn" to={`${PATH}?taetigkeit=${a.id}`} aria-label={`${tx('safety.act.look')}: ${a.name}`}>{tx('safety.act.look')}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet title={id === NEW ? tx('business.topic.add') : (topic?.name ?? tx('business.topic'))} open={!!id} onClose={close}>
        {id && (id === NEW || topic ? <TopicForm key={topic?.id ?? NEW} t={topic ?? null} owner={params.get('fuer') === 'unternehmer'} insurer={insurer} may={may} onCreated={(t) => void go(`${PATH}/${t.id}`)} /> : <p>{tx('business.gone')}</p>)}
      </Sheet>
      <Sheet title={activityId === NEW ? tx('business.activity.add') : (activity?.name ?? tx('business.activity'))} open={!!activityId && !id} onClose={close}>
        {activityId && !id && (activityId === NEW || activity ? <ActivityForm key={activity?.version ?? NEW} a={activity ?? null} topics={topics.data.filter((t) => !t.endedOn || t.endedOn >= today || activity?.topicIds.includes(t.id))} may={may} today={today} onDone={close} /> : <p>{tx('business.gone')}</p>)}
      </Sheet>
    </div>
  );
}

/** `owner`: a new one for the owner's training of the alternative model, as the overview asks for it. */
function TopicForm({ t, owner, insurer, may, onCreated }: { t: Topic | null; owner: boolean; insurer: Insurer; may: boolean; onCreated: (t: Topic) => void }) {
  const tx = useText();
  const state = useSave();
  const period = useSave();
  const today = todayLocal();
  const [kind, setKind] = useState<TopicKind>(t?.kind ?? (owner ? 'qualification' : 'instruction'));
  const [frame, setFrame] = useState<TopicFrame>(t?.frame ?? 'none');
  const [setting, setSetting] = useState(false);
  const at = (f: string) => state.error?.fieldError(f);
  // Only an instruction has an ordinance behind it.
  const under = kind === 'instruction' ? frame : 'none';

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = { name: f.get('name'), appliesToAll: f.has('appliesToAll'), needsSignature: under === 'substances' || f.has('needsSignature') };
    void state.save(async () => {
      if (t) await api(`/topics/${t.id}`, { method: 'PATCH', ifMatch: t.version, body: { ...body, endedOn: f.get('endedOn') || null } });
      else onCreated(await api<Topic>('/topics', { method: 'POST', body: { ...body, kind, frame: under } }));
    });
  }
  return (
    <>
      <form key={t?.version} className="form sheet-section" noValidate onSubmit={submit}>
        <Trouble error={state.error} fields={['name', 'endedOn']} />
        <fieldset className="set form" disabled={!may || state.busy}>
          {t ? <p className="muted">{tx(`business.kind.${t.kind}`)}{t.frame !== 'none' && `, ${tx(`business.frame.${t.frame}`)}`}</p> : (
            <>
              <div className="field">
                <label htmlFor="topic-kind">{tx('business.topic.kind')}</label>
                <select id="topic-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as TopicKind)}>{TOPIC_KINDS.map((k) => <option key={k} value={k}>{tx(`business.kind.${k}`)}</option>)}</select>
              </div>
              {kind === 'instruction' && (
                <div className="field">
                  <label htmlFor="topic-frame">{tx('business.topic.frame')}</label>
                  <select id="topic-frame" className="select" value={frame} onChange={(e) => setFrame(e.target.value as TopicFrame)} aria-describedby="topic-frame-hint">{TOPIC_FRAMES.map((k) => <option key={k} value={k}>{tx(`business.frame.${k}`)}</option>)}</select>
                  <span id="topic-frame-hint" className="hint">{tx('business.topic.frame.hint')}</span>
                </div>
              )}
            </>
          )}
          <Field label={tx('business.name')} name="name" maxLength={120} defaultValue={t?.name ?? (owner ? tx('business.topic.owner') : undefined)} error={at('name')} />
          <div className="check-list">
            <label className="check"><input type="checkbox" name="appliesToAll" defaultChecked={t?.appliesToAll} /> {tx('business.topic.all')}</label>
            {under === 'substances' ? <p className="hint">{tx('business.topic.signature.substances')}</p> : <label className="check"><input type="checkbox" name="needsSignature" defaultChecked={t?.needsSignature} /> {tx('business.topic.signature')}</label>}
          </div>
          {t && <Field label={tx('business.endedOn')} name="endedOn" type="date" defaultValue={t.endedOn ?? ''} hint={tx('business.topic.endedOn.hint')} error={at('endedOn')} />}
        </fieldset>
        {may && <SaveRow state={state} />}
      </form>
      {t && (
        <section className="sheet-section" aria-labelledby="topic-rules">
          <h3 id="topic-rules">{tx('business.rules')}</h3>
          {t.rules.length ? <Rules rules={t.rules} today={today} /> : <p><PlaceWord drawing="unset">{tx('safety.rule.none')}</PlaceWord></p>}
          <p role="status">{period.saved && tx('business.rule.saved')}</p>
          {may && (setting
            ? <IntervalForm path={`/topics/${t.id}/intervals`} rows={rowsForTopic(insurer, t)} today={today} onCancel={() => setSetting(false)} onSaved={() => { setSetting(false); void period.save(async () => {}); }} />
            : <button type="button" className="btn" onClick={() => setSetting(true)}>{tx('safety.act.interval')}</button>)}
        </section>
      )}
    </>
  );
}

function ActivityForm({ a, topics, may, today, onDone }: { a: Activity | null; topics: Topic[]; may: boolean; today: string; onDone: () => void }) {
  const tx = useText();
  const state = useSave();
  const [result, setResult] = useState(a?.maternityResult ?? '');
  const at = (f: string) => state.error?.fieldError(f);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = { name: f.get('name'), topicIds: f.getAll('topicIds'), maternityResult: result || null, maternityCheckedOn: (result && f.get('maternityCheckedOn')) || null };
    if (await state.save(() => (a ? api(`/activities/${a.id}`, { method: 'PATCH', ifMatch: a.version, body: { ...body, endedOn: f.get('endedOn') || null } }) : api('/activities', { method: 'POST', body })))) onDone();
  }
  return (
    <form className="form" noValidate onSubmit={(e) => void submit(e)}>
      <Trouble error={state.error} fields={['name', 'maternityCheckedOn', 'endedOn']} />
      <fieldset className="set form" disabled={!may || state.busy}>
        <Field label={tx('business.name')} name="name" maxLength={120} defaultValue={a?.name} hint={tx('business.activity.name.hint')} error={at('name')} />
        <fieldset className="set">
          <legend>{tx('business.activity.topics')}</legend>
          <ul className="check-list">{topics.map((t) => <li key={t.id}><label className="check"><input type="checkbox" name="topicIds" value={t.id} defaultChecked={a?.topicIds.includes(t.id)} /> {t.name}{t.appliesToAll && ` (${tx('business.topic.all.short')})`}</label></li>)}</ul>
          {topics.length === 0 && <p className="hint">{tx('business.topics.none')}</p>}
        </fieldset>
        <fieldset className="set">
          <legend>{tx('business.maternity')}</legend>
          <p className="hint">{tx('business.maternity.hint')} <a href="https://www.gesetze-im-internet.de/muschg_2018/__10.html" target="_blank" rel="noreferrer">{tx('safety.rule.source')}</a></p>
          <div className="field">
            <label htmlFor="maternity">{tx('business.maternity.result')}</label>
            <select id="maternity" className="select" value={result} onChange={(e) => setResult(e.target.value as typeof result)}><option value="">{tx('business.open')}</option>{MATERNITY_RESULTS.map((r) => <option key={r} value={r}>{tx(`business.maternity.${r}`)}</option>)}</select>
          </div>
          {result && <Field label={tx('business.maternity.on')} name="maternityCheckedOn" type="date" max={today} defaultValue={a?.maternityCheckedOn ?? ''} error={at('maternityCheckedOn')} />}
        </fieldset>
        {a && <Field label={tx('business.endedOn')} name="endedOn" type="date" defaultValue={a.endedOn ?? ''} hint={tx('business.activity.endedOn.hint')} error={at('endedOn')} />}
      </fieldset>
      {may && <SaveRow state={state} />}
    </form>
  );
}
