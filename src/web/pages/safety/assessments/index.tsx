import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Assessment, AssessmentRow } from '../../../../shared/safety/assessments.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Place } from '../shared/Place.tsx';
import { StandingPlace } from '../shared/standing.tsx';
import { AssessmentPage } from './AssessmentPage.tsx';
import { activityIds, ActivityChoice, KnowledgeNotice, NotReleased, OriginChoice, value, WriteForm } from './parts.tsx';
import './assessments.css';

export { Measures } from './measures.tsx';

/** /beurteilung/:id? */
export function Assessments({ me }: { me: Me }) {
  const { id } = useParams();
  return id ? <AssessmentPage key={id} id={id} me={me} /> : <AssessmentList me={me} />;
}

function AssessmentList({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  const navigate = useNavigate();
  useTitle(tx('assessment.title'));
  const [adding, setAdding] = useState(false);
  const { data, error } = useQuery({ queryKey: ['assessments'], queryFn: () => api<AssessmentRow[]>('/assessments') });
  const canWrite = me.permissions.workplace === 'write';
  const about = (a: AssessmentRow) => [
    a.released ? tx('assessment.row.released', { number: a.released }) : tx('assessment.row.none'),
    a.draft && tx('assessment.row.draft'),
    a.openMeasures > 0 && tx(a.openMeasures === 1 ? 'assessment.row.measure' : 'assessment.row.measures', { count: a.openMeasures }),
  ].filter(Boolean).join(', ');

  async function create(f: FormData) {
    const a = await api<Assessment>('/assessments', { method: 'POST', body: { title: value(f, 'title') ?? '', activityIds: activityIds(f) } });
    // Without the first version the page of the assessment offers to begin one, so a failure here loses nothing.
    await api(`/assessments/${a.id}/versions`, { method: 'POST', body: { origin: value(f, 'origin') } }).catch(() => undefined);
    await navigate(`/beurteilung/${a.id}`);
  }

  return (
    <div className="page">
      <PageHead title={tx('assessment.title')} intro={tx('assessment.intro')} actions={<>{canWrite && <button className="btn btn-primary" onClick={() => setAdding(true)}>{tx('assessment.new')}</button>}<Link className="btn" to="/beurteilung/massnahmen">{tx('assessment.allMeasures')}</Link></>} />
      {error && <div className="alert alert-error" role="alert">{(error as Error).message}</div>}
      {!data && !error && <ul className="gbu-list" aria-hidden="true"><li><div className="skeleton-place" /></li></ul>}
      {data?.length === 0 && <div className="gbu-empty"><Place drawing="gap" topic={tx('assessment.title')} word={tx('assessment.empty')} detail={tx('assessment.empty.hint')} /></div>}
      {!!data?.length && (
        <ul className="gbu-list" aria-label={tx('assessment.title')}>
          {data.map((a) => (
            <li key={a.id}>
              <div>
                <h2><Link to={`/beurteilung/${a.id}`}>{a.title}</Link></h2>
                <p>{a.activities.map((x) => x.name).join(', ') || tx('assessment.activities.empty')}</p>
                <p className="muted">{about(a)}</p>
              </div>
              {a.standing ? a.released ? <StandingPlace row={a.standing} topic={tx('assessment.review')} /> : <NotReleased id={a.id} /> : <Place to={`/beurteilung/${a.id}`} drawing="else" topic={tx('assessment.closed')} word={tx('assessment.closed.on', { day: fmt.day(a.closedOn) })} />}
            </li>
          ))}
        </ul>
      )}
      <KnowledgeNotice><Link to="/einstellungen/betreuung">{tx('assessment.notice.link')}</Link></KnowledgeNotice>
      <Sheet title={tx('assessment.new')} open={adding} onClose={() => setAdding(false)}>
        {adding && (
          <WriteForm label={tx('assessment.new')} action={tx('assessment.create')} save={create} onCancel={() => setAdding(false)}>
            {(at) => (
              <>
                <Field label={tx('assessment.name')} name="title" hint={tx('assessment.name.hint')} maxLength={200} error={at('title')} />
                <OriginChoice />
                <ActivityChoice chosen={[]} />
              </>
            )}
          </WriteForm>
        )}
      </Sheet>
    </div>
  );
}
