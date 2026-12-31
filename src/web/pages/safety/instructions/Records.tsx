import { Link } from 'react-router';
import type { InstructionRow } from '../../../../shared/safety/instructions.ts';
import { DRAWING, STATE_TEXT, type State } from '../../../../shared/safety/status.ts';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { PlaceWord } from '../shared/Place.tsx';
import { dayText } from '../shared/standing.tsx';

/** What a record itself still lacks. When the next one is due is said by the standing of each person, not here. */
export function recordState(r: InstructionRow): State {
  if (!r.heldOn) return r.plannedFor! < todayLocal() ? 'finish_instruction' : 'planned';
  if (r.topics.some((t) => t.needsSignature) && r.signed < r.present) return 'signature_missing';
  return r.sheet ? 'documented' : 'proof_missing';
}

/** Records as rows: the day, what it was about, who was there, and what is missing. */
export function Records({ rows }: { rows: InstructionRow[] }) {
  const tx = useText();
  const fmt = useFormat();
  return (
    <ul className="records">
      {rows.map((r) => {
        const state = recordState(r);
        const count = r.heldOn ? r.present : r.people;
        return (
          <li key={r.id}>
            <span className="day">{r.heldOn ? dayText(fmt, r.heldOn, r.heldPrecision) : fmt.day(r.plannedFor)}</span>
            <div>
              <Link to={`/unterweisungen/${r.id}`}>{r.topics.map((t) => t.name).join(', ')}</Link>
              <p>{[count === 1 ? tx('instructions.people.one') : tx('instructions.people.many', { count }), r.conductedBy].filter(Boolean).join(', ')}</p>
            </div>
            <PlaceWord drawing={DRAWING[state]} form={r.kind === 'qualification' ? 'card' : 'list'}>{STATE_TEXT[state][fmt.lang]}</PlaceWord>
          </li>
        );
      })}
    </ul>
  );
}
