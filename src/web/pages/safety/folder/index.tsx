import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../../../shared/auth.ts';
import { FOLDER_MAX, FOLDER_SECTIONS, type FolderPreview, type FolderSection } from '../../../../shared/safety/folder.ts';
import { isActive, useJobs, type Job } from '../../../components/JobTray.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import './folder.css';

/** /mappe: the folder for the inspector. Shows what will be in it before anything is made. */
export function Folder(_: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  const qc = useQueryClient();
  useTitle(tx('due.folder.title'));
  const preview = useQuery({ queryKey: ['folder-preview'], queryFn: () => api<FolderPreview>('/folder/preview'), refetchOnMount: 'always', retry: false });
  const jobs = useJobs();
  const mine = jobs.data?.filter((j) => j.kind === 'safety_folder') ?? [];
  const running = mine.find(isActive);
  // The newest one decides: a failure is history once another folder was made.
  const failed = !running && mine[0]?.status === 'failed' ? mine[0] : undefined;
  const [left, setLeft] = useState<FolderSection[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const say = (err: unknown) => setError(err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : tx('shell.failed'));

  const before = useRef<Job | undefined>(undefined);
  useEffect(() => {
    if (before.current && !running) void qc.invalidateQueries({ queryKey: ['folder-preview'] });
    before.current = running;
  }, [running, qc]);

  async function create() {
    setBusy(true);
    setError(undefined);
    try {
      await api('/folder', { method: 'POST', body: { sections: FOLDER_SECTIONS.filter((s) => !left.includes(s)) } });
      await qc.invalidateQueries({ queryKey: ['jobs'] });
    } catch (err) {
      say(err);
    } finally {
      setBusy(false);
    }
  }
  async function download(id: string) {
    setError(undefined);
    try {
      // A version that never fits: the answer 412 says that the password is fresh, and only then the browser fetches the file.
      await api(`/folder/${id}`, { ifMatch: 'ask' });
    } catch (err) {
      if (err instanceof ApiError && err.problem.status === 412) window.location.assign(`/api/v1/folder/${id}`);
      else say(err);
    }
  }

  const p = preview.data;
  const chosen = p?.sections.filter((s) => !left.includes(s.key)) ?? [];
  const sum = (key: 'files' | 'bytes') => chosen.reduce((n, s) => n + s[key], 0);
  const tooLarge = sum('files') > FOLDER_MAX.files || sum('bytes') > FOLDER_MAX.bytes;
  const entries = (n: number) => tx(n === 1 ? 'due.folder.entries.one' : 'due.folder.entries.many', { count: n });
  const files = (n: number) => tx(n === 1 ? 'due.folder.files.one' : 'due.folder.files.many', { count: n });

  return (
    <div className="page">
      <PageHead title={tx('due.folder.head')} intro={tx('due.folder.intro')} actions={p && (
        <button className="btn btn-primary" aria-busy={busy || !!running} disabled={busy || !!running || tooLarge} onClick={() => void create()}>{running ? tx('due.folder.running', { progress: running.progress }) : tx('due.folder.create')}</button>
      )} />
      {preview.error && <div className="alert alert-error" role="alert">{preview.error instanceof ApiError ? preview.error.problem.title : tx('shell.failed')}</div>}
      {error && <div className="alert alert-error folder-note" role="alert">{error}</div>}
      {!error && failed && <div className="alert alert-error folder-note" role="alert">{failed.error}</div>}
      {tooLarge && <div className="alert alert-strong folder-note" role="status">{tx('due.folder.tooLarge', { files: FOLDER_MAX.files })}</div>}
      {preview.isPending && <div className="skeleton-place" aria-busy="true" />}
      {p && (
        <div className="folder">
          {p.last && (
            <div className="folder-ready">
              <h2>{tx('due.folder.last')}</h2>
              <p>{fmt.dateTime(p.last.createdAt)}<br /><span className="muted">{tx('due.folder.until', { date: fmt.date(p.last.expiresAt) })}</span></p>
              <button className="btn" onClick={() => void download(p.last!.id)}><Download size={18} aria-hidden />{tx('due.folder.download')}</button>
            </div>
          )}
          <div className="folder-main">
            <fieldset className="parts">
              <legend>{tx('due.folder.sections')}</legend>
              {p.sections.map((s) => {
                const fixed = s.key === 'gaps';
                return (
                  <label key={s.key}>
                    <input type="checkbox" checked={!left.includes(s.key)} disabled={fixed} onChange={(e) => setLeft(e.target.checked ? left.filter((k) => k !== s.key) : [...left, s.key])} />
                    <b>{tx(`due.section.${s.key}`)}</b>
                    <small className="num">{fixed ? tx('due.folder.always') : [entries(s.records), s.files > 0 && `${files(s.files)}, ${fmt.bytes(s.bytes)}`].filter(Boolean).join(', ')}</small>
                  </label>
                );
              })}
            </fieldset>
            <section className="section" aria-labelledby="missing">
              <h2 id="missing">{tx('due.section.gaps')}</h2>
              {p.gaps.length ? <><p className="muted">{tx('due.folder.gaps')}</p><ol className="missing">{p.gaps.map((g, i) => <li key={i}>{g}</li>)}</ol></> : <p>{tx('due.folder.noGaps')}</p>}
            </section>
            {p.notEmbedded.length > 0 && (
              <section className="section" aria-labelledby="named">
                <h2 id="named">{tx('due.folder.named')}</h2>
                <p className="muted">{tx('due.folder.named.why')}</p>
                <ul className="missing">{p.notEmbedded.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </section>
            )}
          </div>
          <aside aria-label={tx('due.folder.side')}>
            <dl className="give">
              <div><dt>{tx('due.folder.give')}</dt><dd>{left.length ? tx('due.folder.give.some') : tx(p.people === 1 ? 'due.folder.give.one' : 'due.folder.give.all', { count: p.people })}</dd></div>
              <div><dt>{tx('due.folder.keep')}</dt><dd>{tx('due.folder.keep.what')}</dd></div>
              <div><dt>{tx('due.folder.note')}</dt><dd>{tx('due.folder.note.what')}</dd></div>
            </dl>
          </aside>
        </div>
      )}
    </div>
  );
}
