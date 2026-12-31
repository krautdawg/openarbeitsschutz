import { ArrowLeft } from 'lucide-react';
import '../equipment/equipment.css';
import './import.css';
import { useRef, useState, type RefObject } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { IMPORT_KINDS, type ImportKind } from '../../../../shared/safety/common.ts';
import { IMPORT_CREATES, IMPORT_FIELDS, type ImportDetail, type ImportMapping, type ImportRow, type ImportRun } from '../../../../shared/safety/imports.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useInstanceConfig } from '../../../lib/session.tsx';
import { useTitle } from '../../../lib/useTitle.ts';
import { Failed } from '../equipment/index.tsx';

type Columns = ImportMapping['columns'];
/** The file stays in this browser, so that a column can be added without choosing it again. The server drops what is not mapped. */
type Held = { id: string; file: File } | null;
const problemOf = (e: unknown, fallback: string) => (e instanceof ApiError ? [e.problem.title, e.problem.detail].filter(Boolean).join(' ') : fallback);
const read = (kind: ImportKind, file: File, columns?: Columns) => uploadFile<ImportDetail>('/imports', file, { kind, name: file.name, columns: columns && Object.entries(columns).map(([i, f]) => `${i}:${f}`).join(',') });

/** /uebernahme/:id? */
export function Imports({ me }: { me: Me }) {
  const { id } = useParams();
  const tx = useText();
  const held = useRef<Held>(null);
  useTitle(tx('equipment.import.title'));
  if (me.permissions.records !== 'write' || me.permissions.persons !== 'write') return <div className="page eq"><PageHead title={tx('equipment.import.title')} intro={tx('equipment.import.noRight')} /></div>;
  return id ? <Preview key={id} id={id} held={held} /> : <Choose held={held} />;
}

function Choose({ held }: { held: RefObject<Held> }) {
  const tx = useText();
  const fmt = useFormat();
  const go = useNavigate();
  const demo = useInstanceConfig().data?.demo;
  const runs = useQuery({ queryKey: ['imports', 'list'], queryFn: () => api<ImportRun[]>('/imports') });
  const [kind, setKind] = useState<ImportKind>('people');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function open(send: () => Promise<ImportDetail>, file?: File) {
    setBusy(true);
    setError('');
    try {
      const d = await send();
      held.current = file ? { id: d.id, file } : null;
      void go(`/uebernahme/${d.id}`);
    } catch (err) {
      setError(problemOf(err, tx('shell.failed')));
      setBusy(false);
    }
  }
  return (
    <div className="page eq">
      <PageHead title={tx('equipment.import.title')} intro={tx('equipment.import.intro')} />
      <div className="take">
        <fieldset className="either">
          <legend>{tx('equipment.import.what')}</legend>
          <div className="cols">{IMPORT_KINDS.map((k) => <label key={k} className="choice"><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /><b>{tx(`equipment.import.kind.${k}`)}</b><small>{tx(`equipment.import.kind.${k}.hint`)}</small></label>)}</div>
        </fieldset>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {!demo && (
          <div className="field">
            <label htmlFor="list">{tx('equipment.import.file')}</label>
            <input id="list" className="input input-file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} aria-describedby="list-hint" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(() => read(kind, f), f); }} />
            <span id="list-hint" className="hint">{tx('equipment.import.file.hint')}</span>
          </div>
        )}
        <div>
          <p>{tx('equipment.import.sample.hint')}</p>
          <div className="actions-row"><button className="btn" disabled={busy} onClick={() => void open(() => api<ImportDetail>('/imports/sample', { method: 'POST', body: { kind } }))}>{tx(`equipment.import.sample.${kind}`)}</button><span role="status">{busy ? tx('equipment.import.reading') : ''}</span></div>
        </div>
      </div>
      {!!runs.data?.length && (
        <section className="section" aria-labelledby="runs">
          <h2 id="runs">{tx('equipment.import.runs')}</h2>
          <ul className="asks">{runs.data.map((r) => <li key={r.id}><p><Link to={`/uebernahme/${r.id}`}>{r.fileName}</Link><small>{tx(`equipment.import.kind.${r.kind}`)}, {fmt.dateTime(r.committedAt ?? r.createdAt)}</small></p><span>{tx(`equipment.import.state.${r.state}`)}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function Preview({ id, held }: { id: string; held: RefObject<Held> }) {
  const tx = useText();
  const fmt = useFormat();
  const go = useNavigate();
  const qc = useQueryClient();
  const run = useQuery({ queryKey: ['imports', id], queryFn: () => api<ImportDetail>(`/imports/${id}`), retry: (n, err) => n < 2 && !(err instanceof ApiError && err.problem.status < 500) });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const d = run.data;
  const back = <Link className="back" to="/uebernahme"><ArrowLeft size={18} aria-hidden /> {tx('equipment.import.title')}</Link>;
  /** Runs one step; the answer is the new state of the list. An error stands at the top, where the page then is. */
  async function step(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await work();
      await qc.invalidateQueries({ queryKey: ['imports'] });
    } catch (err) {
      setError(problemOf(err, tx('shell.failed')));
      top.current?.scrollIntoView({ block: 'center' });
    } finally {
      setBusy(false);
    }
  }
  if (!d) {
    const gone = run.error instanceof ApiError && run.error.problem.status < 500;
    return <div className="page eq">{back}<PageHead title={tx(gone ? 'equipment.import.gone' : 'equipment.import.title')} intro={gone ? tx('equipment.import.gone.hint') : undefined} />{run.isPending ? <div className="skeleton-place" aria-busy="true" aria-label={tx('equipment.loading')} /> : !gone && <Failed onRetry={() => void run.refetch()} />}</div>;
  }
  const makes = IMPORT_CREATES.filter((k) => d.creates[k]);
  const mapped = Object.values(d.mapping.columns);
  /** What the list says and the app would not take: named before the button, not only in the mapping further down. */
  const dropped = d.header.filter((h, i) => h && !d.mapping.columns[i]);
  const notices = [
    dropped.length > 0 && tx('equipment.import.dropped', { columns: dropped.join(', ') }),
    d.kind === 'equipment' && mapped.includes('doneOn') && !mapped.includes('result') && tx('equipment.import.noResult'),
    d.kind === 'people' && !mapped.includes('birthDate') && tx('equipment.import.noBirthDate'),
  ].filter((n) => n !== false);
  const commit = () => step(async () => { await api(`/imports/${id}/commit`, { method: 'POST', body: { expected: d.checksum } }); held.current = null; await qc.invalidateQueries(); window.scrollTo(0, 0); });
  const undo = () => { if (window.confirm(tx('equipment.import.undo.sure'))) void step(async () => { await api(`/imports/${id}/undo`, { method: 'POST' }); await qc.invalidateQueries(); }); };
  const discard = () => step(async () => { await api(`/imports/${id}`, { method: 'DELETE' }); held.current = null; void go('/uebernahme', { replace: true }); });
  return (
    <div className="page eq">
      {back}
      <PageHead title={tx(`equipment.import.h.${d.state}`)} intro={d.state === 'preview' ? tx('equipment.import.preview.intro', { count: d.rows }) : d.state === 'done' ? tx('equipment.import.done.intro', { day: fmt.dateTime(d.committedAt!) }) : tx('equipment.import.undone.intro')} />
      <div ref={top}>{error && <div className="alert alert-error" role="alert">{error}</div>}</div>
      {d.state !== 'undone' && (makes.length ? <dl className="makes">{makes.map((k) => <div key={k}><dt>{tx(`equipment.import.makes.${k}`)}</dt><dd className="num">{fmt.num(d.creates[k]!)}</dd></div>)}</dl> : <p className="note">{tx(d.state === 'done' ? 'equipment.import.makes.wasNothing' : d.questions ? 'equipment.import.makes.ask' : 'equipment.import.makes.nothing')}</p>)}
      {d.state === 'preview' && (
        <>
          {makes.length > 0 && <p className="hint" style={{ marginTop: 'var(--s-3)' }}>{tx('equipment.import.noProof')}</p>}
          {notices.length > 0 && <div className="alert alert-strong" role="note">{notices.map((n) => <p key={n}>{n}</p>)}</div>}
          <div className="actions-row">
            {d.questions > 0 ? <a className="btn btn-primary" href="#asks">{tx(d.questions === 1 ? 'equipment.import.asks.go.one' : 'equipment.import.asks.go.many', { count: d.questions })}</a>
              : makes.length > 0 && <button className="btn btn-primary" disabled={busy} onClick={() => void commit()}>{tx('equipment.import.commit')}</button>}
            {d.errors > 0 && <a className="btn" href="#errors">{tx(d.errors === 1 ? 'equipment.import.errors.go.one' : 'equipment.import.errors.go.many', { count: d.errors })}</a>}
            <button className="btn btn-ghost" disabled={busy} onClick={() => void discard()}>{tx('equipment.import.discard')}</button>
          </div>
          {d.kind === 'people' && <Asks d={d} busy={busy} step={step} />}
          <Errors d={d} busy={busy} step={step} />
          <Mapping key={JSON.stringify(d.mapping)} d={d} busy={busy} step={step} held={held} />
          <Rows d={d} busy={busy} step={step} />
        </>
      )}
      {d.state === 'done' && (
        <>
          <div className="actions-row">
            {makes.length > 0 && <Link className="btn btn-primary" to={d.kind === 'people' ? '/unterweisungen' : '/geraete'}>{tx(`equipment.import.next.${d.kind}`)}</Link>}
            <button className="btn" disabled={busy} onClick={undo}>{tx('equipment.import.undo')}</button>
          </div>
          <p className="hint" style={{ marginTop: 'var(--s-3)' }}>{tx('equipment.import.undo.hint')}</p>
        </>
      )}
      {d.state === 'undone' && <div className="actions-row"><Link className="btn btn-primary" to="/uebernahme">{tx('equipment.import.again')}</Link></div>}
    </div>
  );
}

type Step = { d: ImportDetail; busy: boolean; step: (work: () => Promise<unknown>) => Promise<void> };
type Page = { items: ImportRow[]; nextCursor: string | null };
const useRows = (d: ImportDetail, only: 'all' | 'questions' | 'errors') => useInfiniteQuery({
  queryKey: ['imports', d.id, 'rows', only, d.checksum], initialPageParam: '', getNextPageParam: (p: Page) => p.nextCursor, enabled: only !== 'errors' || d.errors > 0,
  queryFn: ({ pageParam }) => api<Page>(`/imports/${d.id}/rows?${new URLSearchParams({ only, limit: '50', ...(pageParam && { cursor: pageParam }) })}`), placeholderData: (x) => x,
});
function More({ q }: { q: ReturnType<typeof useRows> }) {
  const tx = useText();
  return q.hasNextPage ? <div className="actions-row"><button className="btn" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('equipment.more')}</button></div> : null;
}
/** What a row is called: the name cell, or its number. */
function useRowName(d: ImportDetail) {
  const tx = useText();
  const at = (field: string) => Number(Object.entries(d.mapping.columns).find(([, f]) => f === field)?.[0] ?? -1);
  return (r: ImportRow) => [r.cells[at('number')], r.cells[at('name')] ?? [r.cells[at('firstName')], r.cells[at('lastName')]].filter(Boolean).join(' ')].filter(Boolean).join(' ') || tx('equipment.import.row', { n: r.rowNo });
}

function Asks({ d, busy, step }: Step) {
  const tx = useText();
  const q = useRows(d, 'questions');
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (!rows.length) return null;
  const answer = (r: ImportRow, same: boolean) => step(() => api(`/imports/${d.id}/rows/${r.rowNo}`, { method: 'PATCH', body: { same } }));
  return (
    <section className="section" id="asks" aria-labelledby="asks-h">
      <h2 id="asks-h">{tx('equipment.import.asks')}</h2>
      <p>{tx('equipment.import.asks.intro')}</p>
      {d.questions > 1 && <div className="actions-row" style={{ marginBottom: 'var(--s-4)' }}><button className="btn" disabled={busy} onClick={() => void step(() => api(`/imports/${d.id}/mapping`, { method: 'PUT', body: { columns: d.mapping.columns, same: true } }))}>{tx('equipment.import.asks.all')}</button></div>}
      <ul className="asks">
        {rows.map((r) => (
          <li key={r.rowNo}>
            <p><b>{r.question!.name}</b><small>{tx('equipment.import.row', { n: r.rowNo })}</small></p>
            <div className="segmented" role="group" aria-label={tx('equipment.import.asks.who', { name: r.question!.name })}>
              {([['same', true], ['new', false]] as const).map(([a, same]) => <button key={a} disabled={busy} aria-pressed={r.question!.answer === a} onClick={() => void answer(r, same)}>{tx(`equipment.import.asks.${a}`)}</button>)}
            </div>
          </li>
        ))}
      </ul>
      <More q={q} />
    </section>
  );
}

function Errors({ d, busy, step }: Step) {
  const tx = useText();
  const name = useRowName(d);
  const q = useRows(d, 'errors');
  const rows = d.errors ? (q.data?.pages.flatMap((p) => p.items) ?? []) : [];
  if (!rows.length) return null;
  return (
    <section className="section" id="errors" aria-labelledby="errors-h">
      <h2 id="errors-h">{tx('equipment.import.errors')}</h2>
      <p>{tx('equipment.import.errors.intro')}</p>
      <ul className="asks">
        {rows.map((r) => (
          <li key={r.rowNo}>
            <div><b>{name(r)}</b><small>{tx('equipment.import.row', { n: r.rowNo })}</small>{r.problems.filter((p) => !p.note).map((p, i) => <p key={i}>{p.column !== null && <>{d.header[p.column]} „{r.cells[p.column]}“: </>}{p.message}</p>)}</div>
            <button className="btn" disabled={busy} aria-label={`${tx('equipment.import.skip')}: ${name(r)}`} onClick={() => void step(() => api(`/imports/${d.id}/rows/${r.rowNo}`, { method: 'PATCH', body: { skip: true } }))}>{tx('equipment.import.skip')}</button>
          </li>
        ))}
      </ul>
      <More q={q} />
    </section>
  );
}

function Mapping({ d, busy, step, held }: Step & { held: RefObject<Held> }) {
  const tx = useText();
  const go = useNavigate();
  const [columns, setColumns] = useState<Columns>(d.mapping.columns);
  const changed = JSON.stringify(columns) !== JSON.stringify(d.mapping.columns);
  // Only mapped columns are stored; a new one has to come from the file.
  const adds = Object.entries(columns).some(([i, f]) => !d.mapping.columns[i] || (d.mapping.columns[i] === 'birthDate' && f !== 'birthDate'));
  const file = held.current?.id === d.id ? held.current.file : null;
  const set = (i: number, f: string) => setColumns((c) => {
    // A field belongs to one column: the new choice takes it from the old one.
    const next = Object.fromEntries(Object.entries(c).filter(([k, v]) => k !== String(i) && v !== f)) as Columns;
    return f ? { ...next, [i]: f as Columns[string] } : next;
  });
  const again = (f: File) => step(async () => {
    const next = await read(d.kind, f, columns);
    held.current = { id: next.id, file: f };
    await api(`/imports/${d.id}`, { method: 'DELETE' });
    void go(`/uebernahme/${next.id}`, { replace: true });
  });
  return (
    <section className="section" aria-labelledby="map-h">
      <h2 id="map-h">{tx('equipment.import.map')}</h2>
      <p>{tx('equipment.import.map.intro')}</p>
      <ul className="map">
        {d.header.map((h, i) => (h || columns[i]) && (
          <li key={i}>
            <label htmlFor={`c${i}`}>{h || tx('equipment.import.column', { n: i + 1 })}</label>
            <select id={`c${i}`} className="select" disabled={busy} value={columns[i] ?? ''} onChange={(e) => set(i, e.target.value)}>
              <option value="">{tx('equipment.import.map.none')}</option>
              {IMPORT_FIELDS[d.kind].map((f) => <option key={f} value={f}>{tx(`equipment.import.field.${f}`)}</option>)}
              {d.topics.length > 0 && <optgroup label={tx('equipment.import.map.topics')}>{d.topics.map((t) => <option key={t.id} value={`topic:${t.id}`}>{t.name}</option>)}</optgroup>}
            </select>
          </li>
        ))}
      </ul>
      {changed && (adds && !file ? (
        <div className="field" style={{ maxWidth: 480 }}>
          <label htmlFor="again">{tx('equipment.import.map.again')}</label>
          <input id="again" className="input input-file" type="file" accept=".csv,.xlsx" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void again(f); }} />
          <span className="hint">{tx('equipment.import.map.again.hint')}</span>
        </div>
      ) : <button className="btn btn-primary" disabled={busy} onClick={() => void (adds ? again(file!) : step(() => api(`/imports/${d.id}/mapping`, { method: 'PUT', body: { columns } })))}>{tx('equipment.import.map.apply')}</button>)}
    </section>
  );
}

function Rows({ d, busy, step }: Step) {
  const tx = useText();
  const name = useRowName(d);
  const q = useRows(d, 'all');
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  const columns = d.header.map((h, i) => [i, h] as const).filter(([i]) => d.mapping.columns[i]);
  return (
    <section className="section" aria-labelledby="rows-h">
      <h2 id="rows-h">{tx('equipment.import.rows')}</h2>
      <p>{tx('equipment.import.rows.intro')}</p>
      <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="rows-h">
        <table className="table cells">
          <thead><tr><th scope="col">{tx('equipment.import.rows.take')}</th>{columns.map(([i, h]) => <th key={i} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.rowNo} data-skip={r.skip || undefined}>
                <td><input type="checkbox" checked={!r.skip} disabled={busy} aria-label={`${tx('equipment.import.rows.take')}: ${name(r)}`} onChange={(e) => void step(() => api(`/imports/${d.id}/rows/${r.rowNo}`, { method: 'PATCH', body: { skip: !e.target.checked } }))} /></td>
                {/* What there is to say stands in the first column: the last one is out of sight on most screens. */}
                {columns.map(([i], n) => <td key={i} data-problem={r.problems.some((p) => p.column === i && !p.note) || undefined}>{r.cells[i] === '18+' ? tx('equipment.import.adult') : r.cells[i]}{n === 0 && r.problems.map((p, k) => <small key={k}>{p.message}</small>)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <More q={q} />
    </section>
  );
}
