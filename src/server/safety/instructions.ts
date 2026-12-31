import { sql, type Selectable } from 'kysely';
import { displayName } from '../../shared/persons.ts';
import type { Instruction, InstructionRow } from '../../shared/safety/instructions.ts';
import { audit } from '../audit.ts';
import type { Db, InstructionTable } from '../db.ts';
import { versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { Actor } from '../policy.ts';
import { linkFile, unlinkFile } from './files.ts';
import { refusalOf } from './refusals.ts';

type Row = Selectable<InstructionTable>;
interface Participant { instruction_id: string; personId: string; name: string; present: boolean | null; signed: boolean }

/** Topics, people and sheet of several records with three queries, in the order asked for. */
async function detailsOf(db: Db, organizationId: string, ids: string[]) {
  const wanted = ids.length ? ids : [null!];
  const rows = await db.selectFrom('instruction as i').leftJoin('file as f', 'f.id', 'i.sheet_file_id').selectAll('i').select('f.name as sheet_name').where('i.organization_id', '=', organizationId).where('i.id', 'in', wanted).execute();
  const topics = await db.selectFrom('instruction_topic as it').innerJoin('topic as t', 't.id', 'it.topic_id').select(['it.instruction_id', 't.id', 't.name', 't.needs_signature', 't.frame']).where('it.instruction_id', 'in', wanted).orderBy('t.name').execute();
  const people = await db.selectFrom('instruction_participant as x').innerJoin('person as p', 'p.id', 'x.person_id').select(['x.instruction_id', 'x.present', 'x.signed', 'p.id', 'p.kind', 'p.first_name', 'p.last_name', 'p.company_name'])
    .where('x.instruction_id', 'in', wanted).orderBy(sql`lower(coalesce(p.last_name, ''))`).orderBy(sql`lower(coalesce(p.first_name, ''))`).orderBy('p.id').execute();
  return ids.flatMap((id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return [];
    const participants: Participant[] = people.filter((p) => p.instruction_id === id).map((p) => ({ instruction_id: id, personId: p.id, name: displayName({ kind: p.kind, firstName: p.first_name, lastName: p.last_name, companyName: p.company_name }), present: p.present, signed: p.signed }));
    return [{ row, topics: topics.filter((t) => t.instruction_id === id), participants }];
  });
}
type Details = Awaited<ReturnType<typeof detailsOf>>[number];

const rowDto = ({ row, topics, participants }: Details): InstructionRow => ({
  id: row.id, kind: row.kind, occasion: row.occasion, plannedFor: row.planned_for, heldOn: row.held_on, heldPrecision: row.held_precision, conductedBy: row.conducted_by,
  topics: topics.map((t) => ({ id: t.id, name: t.name, needsSignature: t.needs_signature })), people: participants.length, present: participants.filter((p) => p.present).length, signed: participants.filter((p) => p.signed).length,
  sheet: row.sheet_file_id ? { id: row.sheet_file_id, name: row.sheet_name ?? '' } : null, viaAgent: row.via_agent,
});

export const instructionRows = async (db: Db, organizationId: string, ids: string[]) => (await detailsOf(db, organizationId, ids)).map(rowDto);

/** An instruction as the API shows it (design.md §3.4). */
export async function instructionDto(db: Db, organizationId: string, id: string): Promise<Instruction> {
  const [d] = await detailsOf(db, organizationId, [id]);
  if (!d) throw notFound('Unterweisung');
  return { ...rowDto(d), content: d.row.content, oral: d.row.oral, participants: d.participants.map(({ personId, name, present, signed }) => ({ personId, name, present, signed })), version: versionOf(d.row.updated_at) };
}

/** An instruction that may still be corrected: no proof hangs on it, and it is not a certificate. */
export function assertOpen(row: Row) {
  if (row.sheet_file_id) throw refusalOf('proof_fixed')!;
  if (row.kind === 'qualification') throw new Problem(409, 'certificate-fixed', 'Eine Bescheinigung wird nicht geändert.', 'Lösche den Eintrag, und trage sie neu ein.');
}

/** Everybody who takes part works in this business: a contact is no employee, and nobody comes back from the archive this way. */
export async function assertStaff(tx: Db, actor: Pick<Actor, 'organizationId'>, ids: readonly string[], field: string) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return wanted;
  const found = await tx.selectFrom('employment as e').innerJoin('person as p', 'p.id', 'e.person_id').select(['p.id', 'p.status']).where('e.organization_id', '=', actor.organizationId).where('p.id', 'in', wanted).execute();
  if (found.length !== wanted.length) throw notFound('Beschäftigte:r');
  if (found.some((p) => p.status === 'archived')) throw new Problem(422, 'person-left', 'Eine der Personen ist nicht mehr im Betrieb.', undefined, { errors: [{ field, message: 'Bitte nur Personen wählen, die noch beschäftigt sind.' }] });
  return wanted;
}

/** Sets topics or people as a full list; what stays is not touched, so a presence already entered survives. */
export async function setTopics(tx: Db, organizationId: string, id: string, topicIds: readonly string[]) {
  const wanted = [...new Set(topicIds)];
  await tx.deleteFrom('instruction_topic').where('instruction_id', '=', id).where('topic_id', 'not in', wanted).execute();
  await tx.insertInto('instruction_topic').values(wanted.map((topic_id) => ({ organization_id: organizationId, instruction_id: id, topic_id }))).onConflict((oc) => oc.doNothing()).execute();
}
export async function setPeople(tx: Db, actor: Pick<Actor, 'organizationId'>, row: Pick<Row, 'id' | 'held_on'>, personIds: readonly string[]) {
  const there = (await tx.selectFrom('instruction_participant').select('person_id').where('instruction_id', '=', row.id).execute()).map((p) => p.person_id);
  const wanted = [...new Set(personIds)];
  const gone = there.filter((id) => !wanted.includes(id));
  const added = await assertStaff(tx, actor, wanted.filter((id) => !there.includes(id)), 'personIds');
  if (gone.length) await tx.deleteFrom('instruction_participant').where('instruction_id', '=', row.id).where('person_id', 'in', gone).execute();
  // Added to a held one: absent, until somebody enters who was there.
  if (added.length) await tx.insertInto('instruction_participant').values(added.map((person_id) => ({ organization_id: actor.organizationId, instruction_id: row.id, person_id, present: row.held_on ? false : null }))).execute();
}

/** § 14 (2) GefStoffV: about dangerous substances people are instructed orally, and what was said is on record. `detail`: where to enter it, when the form does not ask. */
export async function assertSubstances(tx: Db, id: string, said: { oral: boolean; content: string | null }, detail?: string) {
  if (said.oral && said.content) return;
  const substances = await tx.selectFrom('instruction_topic as it').innerJoin('topic as t', 't.id', 'it.topic_id').select('t.id').where('it.instruction_id', '=', id).where('t.frame', '=', 'substances').executeTakeFirst();
  if (!substances) return;
  throw new Problem(422, 'substances-oral', 'Bei Gefahrstoffen fehlt noch etwas.', detail, {
    errors: [...(said.oral ? [] : [{ field: 'oral', message: 'Zu Gefahrstoffen wird mündlich unterwiesen, § 14 Abs. 2 GefStoffV.' }]), ...(said.content ? [] : [{ field: 'content', message: 'Bitte festhalten, worum es ging, § 14 Abs. 2 GefStoffV.' }])],
  });
}

/**
 * Files a sheet under a held record. A sheet that is there stays until somebody takes it off with a reason, so one upload can
 * never push another one out. The caller has locked the record.
 */
export async function attachProof(tx: Db, actor: Actor, row: Row, fileId: string) {
  if (row.sheet_file_id === fileId) return;
  if (row.sheet_file_id) throw refusalOf('proof_fixed')!;
  if (!row.held_on) throw refusalOf('instruction_sheet')!;
  // The sheet closes the record: what a list from elsewhere did not say has to be there first.
  await assertSubstances(tx, row.id, row, 'Trage es mit „Angaben korrigieren“ bei der Unterweisung nach, und lege die Liste dann ab.');
  const file = await linkFile(tx, actor, 'records', fileId);
  await tx.updateTable('instruction').set({ sheet_file_id: file.id }).where('id', '=', row.id).execute();
  await audit(tx, actor.organizationId, actor, { action: 'proof.attached', entityType: 'instruction', entityId: row.id, diff: { file: [null, file.id] } });
}

/** Takes the sheet off again; the database clears the ticks, and the file goes when no other record needs it. */
export async function removeProof(tx: Db, actor: Actor, row: Row, reason: string) {
  if (!row.sheet_file_id) throw new Problem(409, 'no-proof', 'Zu diesem Eintrag ist kein Nachweis abgelegt.');
  await tx.updateTable('instruction').set({ sheet_file_id: null }).where('id', '=', row.id).execute();
  await audit(tx, actor.organizationId, actor, { action: 'proof.removed', entityType: 'instruction', entityId: row.id, diff: { file: [row.sheet_file_id, null], reason: [null, reason] } });
  await unlinkFile(tx, actor.organizationId, row.sheet_file_id);
}
