import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EmployeeRow } from '../../../../shared/safety/employees.ts';
import type { StandingRow } from '../../../../shared/safety/status.ts';
import type { TopicFrame, TopicKind } from '../../../../shared/safety/common.ts';
import type { Topic } from '../../../../shared/safety/topics.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';

/** What the pages about people and instructions share: the lists behind their forms, saving, and where a place leads. */
export interface TopicChoice { id: string; kind: TopicKind; name: string; frame?: TopicFrame }

/** shortcut: the first 200 people, far above the size of business this is made for; page through them when that changes. */
export const useEmployees = () => useQuery({ queryKey: ['employees', 'all'], queryFn: () => api<{ items: EmployeeRow[] }>('/employees?limit=200') });

/** The topics of the business. A role that may not read the business still gets those that reach somebody. */
export function useTopics(kind: TopicKind): TopicChoice[] | undefined {
  const people = useEmployees().data?.items;
  const topics = useQuery({ queryKey: ['topics', 'all'], queryFn: () => api<Topic[]>('/topics'), retry: false });
  if (topics.data) return topics.data.filter((t) => t.kind === kind && !t.endedOn);
  if (topics.isPending || !people) return undefined;
  const reached = new Map(people.flatMap((p) => p.standing).filter((s) => s.kind === kind).map((s) => [s.topicId!, { id: s.topicId!, kind, name: s.title! }]));
  return [...reached.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Runs a change, reloads what is on screen, and keeps the refusal for the form. Answers whether it worked. */
export function useSave() {
  const qc = useQueryClient();
  const tx = useText();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  async function save(work: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      await qc.invalidateQueries();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError({ type: 'failed', title: tx('shell.failed'), status: 0 }));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { save, error, busy };
}

/** The refusal above a form. Fields the form has no place for are named here, so no message is lost. */
export function Refusal({ error, fields = [] }: { error: ApiError | undefined; fields?: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  // The button sits at the end of a long form: without this a phone shows nothing after the tap.
  useEffect(() => { if (error) box.current?.scrollIntoView({ block: 'center' }); }, [error]);
  if (!error) return null;
  const loose = (error.problem.errors ?? []).filter((e) => !fields.includes(e.field)).map((e) => e.message);
  return <div ref={box} className="alert alert-error" role="alert">{[error.problem.title, error.problem.detail, ...loose].filter(Boolean).join(' ')}</div>;
}

/** Where to act on the standing of a person: the record that lacks its paper, the interval, or a new date. */
export function actPath(row: StandingRow, permissions: Record<string, string>): string {
  const record = row.instructionId ? `/unterweisungen/${row.instructionId}` : row.path;
  if (row.state === 'no_interval') return permissions.workplace === 'write' ? `/einstellungen/themen/${row.topicId}` : record;
  if (permissions.records !== 'write' || ['signature_missing', 'proof_missing', 'documented'].includes(row.state)) return record;
  return `/unterweisungen?${new URLSearchParams({ neu: row.kind === 'qualification' ? 'bescheinigung' : '1', thema: row.topicId!, person: row.personId! })}`;
}
