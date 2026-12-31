import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { DRAWING, type State } from '../../../../shared/safety/status.ts';

/** What kind of proof belongs there: a signed list or report, a certificate, or a piece of equipment. */
export type PlaceForm = 'list' | 'card' | 'tag';
type Drawing = (typeof DRAWING)[State] | 'else';

/**
 * A place on the board (DESIGN.md, "The place"): the state is drawn by how the sheet lies and always said by a word.
 * `topic` first, then the state word, then the day or the reason. The whole place is the link.
 */
export function Place({ to, drawing, form = 'list', topic, word, detail }: { to?: string; drawing: Drawing; form?: PlaceForm; topic: ReactNode; word: ReactNode; detail?: ReactNode }) {
  const body = <span className="shape"><span className="on"><span className="topic">{topic}</span><b>{word}</b>{detail && <span>{detail}</span>}</span></span>;
  return to ? <Link className="place" data-s={drawing} data-form={form} to={to}>{body}</Link> : <div className="place" data-s={drawing} data-form={form}>{body}</div>;
}

/** The same drawing without text, for table rows and keys. The word beside it is part of it. */
export function PlaceWord({ drawing, form = 'list', children }: { drawing: Drawing; form?: PlaceForm; children: ReactNode }) {
  return <span className="word"><span className="place mini" data-s={drawing} data-form={form} aria-hidden="true"><span className="shape"><span className="on" /></span></span><span>{children}</span></span>;
}
