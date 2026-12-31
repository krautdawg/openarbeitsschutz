import { z } from 'zod';
import { catalogueRow } from './catalogue.ts';
import { day, INTERVAL_BASES, needed, reason } from './common.ts';
import { GROUPS, intervalSource, STATES } from './status.ts';

/** A period of a topic, of an inspection plan or of the support with the assessment (L0; the routes belong to l1 and l3). */
export const intervalInput = z.object({
  validFrom: day,
  /** Copies a row of the catalogue; nothing else is then allowed beside it. */
  catalogueId: z.string().max(60).optional(),
  months: z.number().int('Bitte ganze Monate angeben.').min(1, 'Mindestens ein Monat.').max(240, 'Höchstens 240 Monate.').optional(),
  once: z.boolean().optional(),
  basis: z.enum(INTERVAL_BASES).optional(),
  sourceLabel: needed(300).min(3).optional(),
  sourceUrl: z.url({ protocol: /^https$/, message: 'Bitte eine Adresse mit https:// angeben.' }).max(500).optional(),
  readOn: day.optional(),
  reason: reason.optional(),
  /** Writes nothing and only answers which due days would change. */
  preview: z.boolean().default(false),
}).strict().superRefine((v, ctx) => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (v.catalogueId !== undefined) {
    if (!catalogueRow(v.catalogueId)) issue('catalogueId', 'Diesen Wert gibt es nicht.');
    if ([v.months, v.once, v.basis, v.sourceLabel, v.sourceUrl, v.readOn].some((x) => x !== undefined)) issue('catalogueId', 'Bitte entweder einen hinterlegten Wert wählen oder selbst einen eintragen.');
    return;
  }
  if ((v.months === undefined) === !v.once) issue('months', 'Bitte eine Zahl von Monaten oder „einmalig“ angeben.');
  if (!v.basis) issue('basis', 'Bitte angeben, wer die Frist festgelegt hat.');
  else if (v.basis === 'own' && !v.reason) issue('reason', 'Bitte die eigene Festlegung kurz begründen.');
  else if (v.basis !== 'own' && !v.sourceLabel) issue('sourceLabel', 'Bitte die Quelle angeben.');
});
export type IntervalInput = z.infer<typeof intervalInput>;

export const intervalRule = intervalSource.extend({ id: z.uuid(), readOn: z.string().nullable(), catalogueId: z.string().nullable() });
export type IntervalRule = z.infer<typeof intervalRule>;
const standing = z.object({ state: z.enum(STATES), group: z.enum(GROUPS).nullable(), dueOn: z.string().nullable() });
/** `rule` is null in a preview. `changes`: entries whose due day or state differs under the new rule, as of the day it takes effect. */
export const intervalResult = z.object({ rule: intervalRule.nullable(), changes: z.array(z.object({ key: z.string(), title: z.string().nullable(), who: z.string().nullable(), before: standing, after: standing })) });
export type IntervalResult = z.infer<typeof intervalResult>;
