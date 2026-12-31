import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import type { retentionProposals, retentionResult } from '../../../../shared/safety/retention.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import './retention.css';

type Proposals = z.infer<typeof retentionProposals>;
/** One request takes this many (retentionDelete). */
const MAX = 1000;

/** /einstellungen/aufbewahrung: what may go, with the rule beside it. Nothing is chosen beforehand and nothing goes without two clicks. */
export function Retention({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  const qc = useQueryClient();
  useTitle(tx('due.retention.title'));
  const may = me.permissions.workplace === 'write' && me.permissions.records === 'write';
  const list = useQuery({ queryKey: ['retention'], queryFn: () => api<Proposals>('/retention'), refetchOnMount: 'always', retry: false, enabled: may });
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<number>();
  const question = useRef<HTMLDivElement>(null);
  useEffect(() => { if (sure) question.current?.focus(); }, [sure]);

  const all = (list.data?.types ?? []).flatMap((t) => t.items.map((i) => ({ key: `${t.type} ${i.id}`, type: t.type, id: i.id })));
  const chosen = all.filter((i) => picked.has(i.key));
  const pick = (keys: string[], on: boolean) => {
    const next = new Set(picked);
    for (const k of keys) if (on) next.add(k); else next.delete(k);
    setPicked(next);
    setSure(false);
    setDone(undefined);
  };

  async function remove() {
    setBusy(true);
    setError(undefined);
    try {
      const { deleted } = await api<z.infer<typeof retentionResult>>('/retention/delete', { method: 'POST', body: { items: chosen.map(({ type, id }) => ({ type, id })), expected: list.data!.checksum } });
      setDone(Object.values(deleted).reduce((n, x) => n + (x ?? 0), 0));
      setPicked(new Set());
    } catch (err) {
      setError(err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : tx('shell.failed'));
      // The list has moved on: choose again from the new one.
      if (err instanceof ApiError && err.problem.status === 409) setPicked(new Set());
    } finally {
      setSure(false);
      setBusy(false);
      // Whatever was deleted may stand on any page of the app.
      await qc.invalidateQueries();
    }
  }

  const count = (n: number, one: 'due.keep.chosen.one' | 'due.keep.delete.one' | 'due.keep.done.one', many: 'due.keep.chosen.many' | 'due.keep.delete.many' | 'due.keep.done.many') => tx(n === 1 ? one : many, { count: n });
  return (
    <section aria-labelledby="keep-title">
      <h2 id="keep-title" style={{ marginBottom: 'var(--s-2)' }}>{tx('due.retention.title')}</h2>
      <p className="muted" style={{ maxWidth: '68ch' }}>{tx('due.keep.intro')} <Link to="/einstellungen/betrieb">{tx('due.keep.where')}</Link></p>
      {!may && <p>{tx('due.keep.noRight')}</p>}
      {list.error && <div className="alert alert-error" role="alert">{list.error instanceof ApiError ? list.error.problem.title : tx('shell.failed')}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div role="status">{done !== undefined && <p className="alert alert-ok">{count(done, 'due.keep.done.one', 'due.keep.done.many')}</p>}</div>
      {may && list.isPending && <div className="skeleton-place" aria-busy="true" />}
      {list.data && !all.length && <p><b>{tx('due.keep.none')}</b></p>}
      {list.data?.types.map((t, n) => {
        const keys = t.items.map((i) => `${t.type} ${i.id}`);
        const on = keys.filter((k) => picked.has(k)).length;
        return (
          <section key={n} className="keep-type" aria-labelledby={`keep-${n}`}>
            <h3 id={`keep-${n}`}>{tx(`due.type.${t.type}`)}</h3>
            <p className="keep-rule">{t.rule}{t.source && <> <a href={t.source.url} target="_blank" rel="noreferrer">{t.source.label}</a></>}</p>
            <ul className="keep-rows">
              {keys.length > 1 && (
                <li><label className="all"><input type="checkbox" checked={on === keys.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < keys.length; }} onChange={(e) => pick(keys, e.target.checked)} /><span>{tx('due.keep.all', { count: keys.length })}</span></label></li>
              )}
              {t.items.map((i, k) => (
                <li key={i.id}><label><input type="checkbox" checked={picked.has(keys[k]!)} onChange={(e) => pick([keys[k]!], e.target.checked)} /><span>{i.label}</span>{t.type !== 'birth_date' && <small>{tx('due.keep.since', { day: fmt.day(i.since) })}</small>}</label></li>
              ))}
            </ul>
          </section>
        );
      })}
      {all.length > 0 && (
        <div className="keep-end">
          {!sure ? (
            <button className="btn btn-danger" disabled={!chosen.length || chosen.length > MAX} onClick={() => setSure(true)}>{chosen.length ? count(chosen.length, 'due.keep.chosen.one', 'due.keep.chosen.many') : tx('due.keep.choose')}</button>
          ) : (
            <div className="alert alert-strong" role="group" aria-labelledby="keep-sure" tabIndex={-1} ref={question}>
              <p id="keep-sure"><b>{count(chosen.length, 'due.keep.delete.one', 'due.keep.delete.many')}</b></p>
              <p>{tx('due.keep.final')}</p>
              <div className="actions-row">
                <button className="btn btn-danger" aria-busy={busy} disabled={busy} onClick={() => void remove()}>{tx('due.keep.now')}</button>
                <button className="btn" disabled={busy} onClick={() => setSure(false)}>{tx('shell.cancel')}</button>
              </div>
            </div>
          )}
          {chosen.length > MAX && <p className="muted">{tx('due.keep.max', { count: MAX })}</p>}
        </div>
      )}
    </section>
  );
}
