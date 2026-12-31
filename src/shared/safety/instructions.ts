import { z } from 'zod';
import type { EmployeeRow } from './employees.ts';
import { day, fileRef, flag, ids, needed, nextCursor, OCCASIONS, page, PRECISIONS, reason, text, TOPIC_KINDS, version } from './common.ts';

/** Instructions from plan to proof, and certificates (lane l2). */
const ref = z.object({ id: z.uuid(), name: z.string() });
export const instructionRow = z.object({
  id: z.uuid(), kind: z.enum(TOPIC_KINDS), occasion: z.enum(OCCASIONS).nullable(), plannedFor: z.string().nullable(), heldOn: z.string().nullable(), heldPrecision: z.enum(PRECISIONS), conductedBy: z.string().nullable(),
  topics: z.array(ref.extend({ needsSignature: z.boolean() })), people: z.number().int(), present: z.number().int(), signed: z.number().int(), sheet: fileRef.nullable(), viaAgent: z.boolean(),
});
export type InstructionRow = z.infer<typeof instructionRow>;
export const instruction = instructionRow.extend({
  content: z.string().nullable(), oral: z.boolean(),
  /** `present` is null while planned. */
  participants: z.array(z.object({ personId: z.uuid(), name: z.string(), present: z.boolean().nullable(), signed: z.boolean() })), version,
});
export type Instruction = z.infer<typeof instruction>;
export const instructionPage = z.object({ items: z.array(instructionRow), nextCursor });
export const instructionQuery = z.object({ ...page, held: flag, personId: z.uuid().optional(), topicId: z.uuid().optional() });

const plan = { plannedFor: day, occasion: z.enum(OCCASIONS).nullable(), topicIds: ids.min(1, 'Bitte mindestens ein Thema wählen.'), personIds: ids, content: text(4000), conductedBy: text(200) };
export const instructionInput = z.object({
  ...plan, occasion: plan.occasion.default('repeat'), personIds: ids.default([]), content: plan.content.default(null), conductedBy: plan.conductedBy.default(null),
  /** Copies those who were absent from a held instruction. */
  absentFrom: z.uuid().optional(),
}).strict();
export const instructionPatch = z.object(plan).partial().strict();
/** Everyone who takes part and is not in `presentIds` counts as absent and stays due. */
export const holdInput = z.object({ heldOn: day, occasion: z.enum(OCCASIONS), conductedBy: needed(200), content: text(4000).default(null), oral: z.boolean(), presentIds: ids }).strict();
/** `signedPersonIds`: whose signature a person saw on the stored sheet. */
export const instructionProof = z.object({ fileId: z.uuid(), signedPersonIds: ids.default([]) }).strict();
export const proofRemoval = z.object({ reason }).strict();
export const instructionProofs = z.object({ fileId: z.uuid(), instructionIds: ids.min(1) }).strict();
export const qualificationInput = z.object({ personId: z.uuid(), topicId: z.uuid(), completedOn: day, provider: needed(200), fileId: z.uuid().nullable().default(null) }).strict();

/** Whom to propose for these topics: everybody one of them reaches and who has no filed proof for it yet. */
export const proposePeople = (people: Pick<EmployeeRow, 'personId' | 'standing'>[], topicIds: readonly string[]) =>
  people.filter((p) => p.standing.some((s) => topicIds.includes(s.topicId!) && s.state !== 'documented')).map((p) => p.personId);
