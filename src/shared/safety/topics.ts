import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { rowsFor } from './catalogue.ts';
import { day, ids, INSURERS, INTERVAL_BASES, MATERNITY_RESULTS, needed, TOPIC_FRAMES, TOPIC_KINDS, version, type Insurer } from './common.ts';
import { intervalRule } from './intervals.ts';

/** Activities, topics and the catalogue of periods (lane l1). */
export const activity = z.object({
  id: z.uuid(), name: z.string(), topicIds: z.array(z.uuid()), maternityResult: z.enum(MATERNITY_RESULTS).nullable(), maternityCheckedOn: z.string().nullable(), endedOn: z.string().nullable(),
  people: z.number().int(), version,
});
export type Activity = z.infer<typeof activity>;
/** The maternity result belongs to the activity, never to a person; result and day come together. */
export const activityInput = z.object({ name: needed(120), topicIds: ids.default([]), maternityResult: z.enum(MATERNITY_RESULTS).nullable().default(null), maternityCheckedOn: day.nullable().default(null) }).strict();
export const activityPatch = patchOf(activityInput).extend({ endedOn: day.nullable().optional() });

export const topic = z.object({
  id: z.uuid(), kind: z.enum(TOPIC_KINDS), name: z.string(), frame: z.enum(TOPIC_FRAMES), appliesToAll: z.boolean(), needsSignature: z.boolean(), endedOn: z.string().nullable(),
  /** Every rule, newest first: those to come, the one valid today, past ones. */
  rules: z.array(intervalRule), currentRuleId: z.uuid().nullable(), people: z.number().int(), version,
});
export type Topic = z.infer<typeof topic>;
export const topicInput = z.object({ kind: z.enum(TOPIC_KINDS), name: needed(120), frame: z.enum(TOPIC_FRAMES).default('none'), appliesToAll: z.boolean().default(false), needsSignature: z.boolean().default(false) }).strict();
/** Kind and frame stay (`topic_fixed`): sending another one answers 409. */
export const topicPatch = patchOf(topicInput).extend({ endedOn: day.nullable().optional() });

export const catalogueEntry = z.object({
  id: z.string(), for: z.enum(['topic', 'support', 'owner_training', 'plan']), frame: z.enum(TOPIC_FRAMES).nullable(), kind: z.enum(TOPIC_KINDS).nullable(), insurer: z.enum(INSURERS).nullable(),
  months: z.number(), basis: z.enum(INTERVAL_BASES), usual: z.boolean(), model: z.boolean(), label: z.string(), source: z.string(), url: z.string(), readOn: z.string(),
});
/** `ownInsurer`: false = no value of the own insurer is stored, and the page says so. */
export const catalogueList = z.object({ insurer: z.enum(INSURERS), ownInsurer: z.boolean(), rows: z.array(catalogueEntry) });

/** Nothing but its name says which certificate a topic is. */
export const FIRST_AID = /erste[- ]?hilfe|ersthelf|first[- ]?aid/i;
export const OWNER_TRAINING = /unternehmer|inhaber|owner/i;
/**
 * Values of the catalogue offered for a topic, those of the own insurer first. The rows for first aid and for the owner's training
 * fit certificates only, and nothing but its name says which certificate a topic is: a value is never offered for another one.
 */
export function rowsForTopic(insurer: Insurer, t: Pick<Topic, 'kind' | 'frame' | 'name'>) {
  const rows = rowsFor(insurer);
  if (t.kind === 'instruction') return rows.filter((r) => r.for === 'topic' && r.kind === t.kind && r.frame === t.frame);
  if (FIRST_AID.test(t.name)) return rows.filter((r) => r.for === 'topic' && r.kind === t.kind);
  return OWNER_TRAINING.test(t.name) ? rows.filter((r) => r.for === 'owner_training') : [];
}

/** The day in the reason given for a model text: "01.04.2027" or "2027-04-01". null = there is none. */
export function enactedDay(reason: string | undefined): string | null {
  const de = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/.exec(reason ?? '');
  const on = de ? `${de[3]}-${de[2]!.padStart(2, '0')}-${de[1]!.padStart(2, '0')}` : /\b\d{4}-\d\d-\d\d\b/.exec(reason ?? '')?.[0];
  return on && day.safeParse(on).success ? on : null;
}
