import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { day, fileRef, MEASURE_LEVELS, needed, nextCursor, page, reason, text, version, type MeasureLevel } from './common.ts';
import { GROUPS, STATES } from './status.ts';

/** The order in which measures come, from the source of the danger to the person (own short words). */
export const LEVEL_TEXT: Record<MeasureLevel, { de: string; en: string }> = {
  substitution: { de: 'Gefahr vermeiden oder ersetzen', en: 'avoid or replace the hazard' },
  technical: { de: 'technisch', en: 'technical' },
  organisational: { de: 'organisatorisch', en: 'organisational' },
  personal: { de: 'persönlich', en: 'personal' },
};

/** Measures, with or without an assessment (lane l4). Done and effective are two facts. */
export const measure = z.object({
  id: z.uuid(), assessmentId: z.uuid().nullable(), assessmentTitle: z.string().nullable(), hazardKey: z.uuid().nullable(), replacesId: z.uuid().nullable(), replacedById: z.uuid().nullable(),
  text: z.string(), level: z.enum(MEASURE_LEVELS).nullable(), responsiblePersonId: z.uuid().nullable(), responsibleName: z.string(),
  /** Somebody of the staff is named, and this reader may not see who. */
  responsibleHidden: z.boolean(), dueOn: z.string(),
  doneOn: z.string().nullable(), doneFile: fileRef.nullable(), checkedOn: z.string().nullable(), checkedBy: z.string().nullable(), effective: z.boolean().nullable(), checkNote: z.string().nullable(),
  /** null = settled: effective, or followed up by another measure. */
  state: z.enum(STATES).nullable(), group: z.enum(GROUPS).nullable(), version,
});
export type Measure = z.infer<typeof measure>;
export const measurePage = z.object({ items: z.array(measure), nextCursor });
/** `open`: something is left to do, the check of the effect included; `done`: settled. `id`: that one, whatever its status. */
export const measureQuery = z.object({ ...page, cursor: z.templateLiteral([z.iso.date(), '_', z.uuid()]).optional(), id: z.uuid().optional(), assessmentId: z.uuid().optional(), status: z.enum(['open', 'done', 'all']).default('open') });
/** Exactly one of `responsiblePersonId` and `responsibleName`. `replacesId`: the ineffective one this follows up. */
export const measureInput = z.object({
  text: needed(1000), level: z.enum(MEASURE_LEVELS).nullable().default(null), assessmentId: z.uuid().nullable().default(null), hazardKey: z.uuid().nullable().default(null), replacesId: z.uuid().nullable().default(null),
  responsiblePersonId: z.uuid().nullable().default(null), responsibleName: text(200).default(null), dueOn: day,
}).strict();
export const measurePatch = patchOf(measureInput);
export const measureDone = z.object({ doneOn: day, fileId: z.uuid().nullable().default(null) }).strict();
export const measureCheck = z.object({ checkedOn: day, checkedBy: needed(200), effective: z.boolean(), note: text(1000).default(null) }).strict();
export const measureReopen = z.object({ reason }).strict();
