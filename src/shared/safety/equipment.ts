import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { day, fileRef, flag, ids, INSPECTION_RESULTS, needed, nextCursor, page, PRECISIONS, text, version } from './common.ts';
import { intervalRule } from './intervals.ts';
import { standingRow } from './status.ts';

/** Equipment, inspection plans and inspections (lane l3). */
export const inspection = z.object({
  id: z.uuid(), planId: z.uuid(), doneOn: z.string(), donePrecision: z.enum(PRECISIONS), scope: z.string().nullable(), result: z.enum(INSPECTION_RESULTS), defect: z.string().nullable(),
  defectClosedOn: z.string().nullable(), defectClosedNote: z.string().nullable(), inspectorName: z.string().nullable(), nextDueOn: z.string().nullable(), file: fileRef.nullable(), signed: z.boolean(), version,
});
export type Inspection = z.infer<typeof inspection>;
export const inspectionPlan = z.object({
  id: z.uuid(), equipmentId: z.uuid(), name: z.string(), needsSignature: z.boolean(), firstDueOn: z.string().nullable(), endedOn: z.string().nullable(),
  rules: z.array(intervalRule), inspections: z.array(inspection), standing: standingRow.nullable(), version,
});
export type InspectionPlan = z.infer<typeof inspectionPlan>;
export const equipmentRow = z.object({
  id: z.uuid(), number: z.string().nullable(), name: z.string(), location: z.string().nullable(), pieces: z.number().int(), supervised: z.boolean(), annex3: z.boolean(), retiredOn: z.string().nullable(), standing: z.array(standingRow),
});
export type EquipmentRow = z.infer<typeof equipmentRow>;
export const equipment = equipmentRow.extend({ plans: z.array(inspectionPlan), version });
export type Equipment = z.infer<typeof equipment>;
export const equipmentPage = z.object({ items: z.array(equipmentRow), nextCursor });
/** The cursor is the id of the last row of the page before. */
export const equipmentQuery = z.object({ ...page, cursor: z.uuid().optional(), q: z.string().trim().max(100).optional(), retired: flag });
export const equipmentInput = z.object({ number: text(60).default(null), name: needed(200), location: text(120).default(null), pieces: z.number().int().min(1).max(1000).default(1), supervised: z.boolean().default(false), annex3: z.boolean().default(false) }).strict();
export const equipmentPatch = patchOf(equipmentInput);
/** `defectNote` closes a defect that is still open. */
export const retireInput = z.object({ retiredOn: day, defectNote: needed(1000).optional() }).strict();

export const planInput = z.object({ name: needed(120), needsSignature: z.boolean().default(true), firstDueOn: day.nullable().default(null) }).strict();
export const planPatch = patchOf(planInput).extend({ endedOn: day.nullable().optional() });

/** With `precision` month, `doneOn` is the first day of that month. `nextDueOn`: the day the report states. */
export const inspectionInput = z.object({
  doneOn: day, precision: z.enum(PRECISIONS).default('day'), scope: text(1000).default(null), result: z.enum(INSPECTION_RESULTS), defect: text(1000).default(null), inspectorName: text(200).default(null),
  nextDueOn: day.nullable().default(null), fileId: z.uuid().nullable().default(null), signed: z.boolean().default(false),
}).strict();
/** The report itself is changed through its own route, which asks for `signed` again. */
export const inspectionPatch = patchOf(inspectionInput.omit({ fileId: true, signed: true }));
export const inspectionProof = z.object({ fileId: z.uuid(), signed: z.boolean('Bitte angeben, ob Du die Unterschrift gesehen hast.') }).strict();
export const closeDefect = z.object({ closedOn: day, note: needed(1000) }).strict();
/** A query string holds one id as text and several as a list. */
export const sheetQuery = z.object({ planIds: z.preprocess((v) => (typeof v === 'string' ? [v] : v), ids.min(1)) });
