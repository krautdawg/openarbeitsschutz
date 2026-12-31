import { useMemo, useState } from 'react';
import type { Instruction } from '../../../../shared/safety/instructions.ts';
import { proposePeople } from '../../../../shared/safety/instructions.ts';
import { OCCASIONS, type Occasion } from '../../../../shared/safety/common.ts';
import type { EmployeeRow } from '../../../../shared/safety/employees.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useStanding } from '../shared/standing.tsx';
import { Refusal, useEmployees, useSave, useTopics } from './data.tsx';

/** One line per person that is large enough for a thumb: the name, and how the person stands to the chosen topics. */
export function PersonPick({ name, note, checked, disabled, onChange }: { name: string; note?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <li><label className="pick"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span>{name}{note && <small>{note}</small>}</span></label></li>;
}

/** "überfällig seit 10.03.2027" for the chosen topics of a person, named when there are several. */
function useNote() {
  const s = useStanding();
  const tx = useText();
  return (p: EmployeeRow | undefined, topicIds: string[]) => {
    const rows = p?.standing.filter((r) => topicIds.includes(r.topicId!)) ?? [];
    if (!rows.length) return topicIds.length ? tx('safety.none') : undefined;
    return rows.map((r) => [topicIds.length > 1 && `${s.title(r)}:`, s.word(r), s.detail(r)].filter(Boolean).join(' ')).join(', ');
  };
}

export function OccasionField({ value, onChange }: { value: Occasion; onChange: (o: Occasion) => void }) {
  const tx = useText();
  return (
    <div className="field">
      <label htmlFor="occasion">{tx('instructions.occasion')}</label>
      <select id="occasion" className="select" aria-describedby="occasion-hint" value={value} onChange={(e) => onChange(e.target.value as Occasion)}>{OCCASIONS.map((o) => <option key={o} value={o}>{tx(`instructions.occasion.${o}`)}</option>)}</select>
      <span className="hint" id="occasion-hint">{tx('instructions.occasion.hint')}</span>
    </div>
  );
}

/**
 * Plans an instruction, or changes a planned one. The people are proposed from their standing to the chosen topics until
 * somebody ticks otherwise. `again`: the held one whose absentees get a second date.
 */
export function PlanForm({ edit, again, topicId, personId, onDone, onCancel }: { edit?: Instruction; again?: Instruction; topicId?: string | null; personId?: string | null; onDone: (id: string) => void; onCancel: () => void }) {
  const tx = useText();
  const note = useNote();
  const { save, error, busy } = useSave();
  const topics = useTopics('instruction');
  const people = useEmployees().data?.items;
  const from = edit ?? again;
  const [topicIds, setTopicIds] = useState<string[]>(from?.topics.map((t) => t.id) ?? (topicId ? [topicId] : []));
  const [ticks, setTicks] = useState<Record<string, boolean>>(personId ? { [personId]: true } : {});
  const [day, setDay] = useState(edit?.plannedFor ?? '');
  const [chosen, setOccasion] = useState<Occasion | null>(edit?.occasion ?? null);
  const [conductedBy, setConductedBy] = useState(from?.conductedBy ?? '');
  const [content, setContent] = useState(from?.content ?? '');

  const proposed = useMemo(() => new Set(edit ? edit.participants.map((p) => p.personId) : again ? again.participants.filter((p) => p.present === false).map((p) => p.personId) : proposePeople(people ?? [], topicIds)), [edit, again, people, topicIds]);
  const offered = people?.filter((p) => p.standing.some((s) => topicIds.includes(s.topicId!)) || proposed.has(p.personId) || ticks[p.personId]) ?? [];
  const others = people?.filter((p) => !offered.includes(p)) ?? [];
  const isIn = (id: string) => ticks[id] ?? proposed.has(id);
  const picked = people?.filter((p) => isIn(p.personId)) ?? [];
  // Nobody of them has an entry for these topics: then it is the first one, before the work starts.
  const first = picked.length > 0 && picked.every((p) => !p.standing.some((s) => topicIds.includes(s.topicId!) && s.entry));
  const occasion = chosen ?? (first ? 'first' : 'repeat');
  const past = !!day && day <= todayLocal();

  async function submit() {
    const body = { plannedFor: day, occasion, topicIds, personIds: picked.map((p) => p.personId), content, conductedBy };
    let id = edit?.id ?? '';
    const ok = await save(async () => {
      if (edit) await api(`/instructions/${id}`, { method: 'PATCH', ifMatch: edit.version, body });
      else id = (await api<Instruction>('/instructions', { method: 'POST', body })).id;
    });
    if (ok) onDone(id);
  }
  const row = (p: EmployeeRow) => <PersonPick key={p.personId} name={p.name} note={note(p, topicIds)} checked={isIn(p.personId)} onChange={(on) => setTicks((t) => ({ ...t, [p.personId]: on }))} />;
  return (
    <form className="work" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="work-col">
        <Refusal error={error} fields={['plannedFor', 'topicIds']} />
        <fieldset className="picks">
          <legend>{tx('instructions.topics')}</legend>
          {topics?.length === 0 && <p className="hint">{tx('instructions.topics.none')}</p>}
          <ul>{topics?.map((t) => <li key={t.id}><label className="pick"><input type="checkbox" checked={topicIds.includes(t.id)} onChange={(e) => setTopicIds((l) => (e.target.checked ? [...l, t.id] : l.filter((x) => x !== t.id)))} /><span>{t.name}</span></label></li>)}</ul>
          {error?.fieldError('topicIds') && <p className="error" role="alert">{error.fieldError('topicIds')}</p>}
        </fieldset>
        <div className="form-row">
          <Field label={tx('instructions.day')} type="date" required value={day} onChange={(e) => setDay(e.target.value)} hint={tx('instructions.day.hint')} error={error?.fieldError('plannedFor')} />
          <OccasionField value={occasion} onChange={setOccasion} />
        </div>
        <Field label={tx('instructions.by.optional')} value={conductedBy} onChange={(e) => setConductedBy(e.target.value)} autoComplete="off" />
        <div className="field">
          <label htmlFor="content">{tx('instructions.content.optional')}</label>
          <textarea id="content" className="textarea" rows={4} maxLength={4000} value={content} onChange={(e) => setContent(e.target.value)} aria-describedby="content-hint" />
          <span className="hint" id="content-hint">{tx('instructions.content.hint')}</span>
        </div>
      </div>
      <div className="work-col">
        <fieldset className="picks">
          <legend>{tx('instructions.who')}</legend>
          <p className="hint">{tx(again ? 'instructions.who.again' : edit ? 'instructions.who.edit' : topicIds.length ? 'instructions.who.proposed' : 'instructions.who.topicFirst')}</p>
          <ul>{offered.map(row)}</ul>
          {topicIds.length > 0 && others.length > 0 && <details><summary>{tx('instructions.who.others')}</summary><ul>{others.map(row)}</ul></details>}
        </fieldset>
        <div className="save-row">
          <button className="btn btn-primary" disabled={busy}>{tx(edit ? 'instructions.save' : past ? 'instructions.plan.past' : 'instructions.plan.save')}</button>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('shell.cancel')}</button>
        </div>
      </div>
    </form>
  );
}
