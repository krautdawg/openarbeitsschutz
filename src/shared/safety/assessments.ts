import { z } from 'zod';
import { day, fileRef, ids, needed, ORIGINS, reason, sha, text, version } from './common.ts';
import { measure } from './measures.ts';
import { standingRow } from './status.ts';

/** Risk assessments with frozen versions (lane l4). */
/** The six sources a hazard can come from, § 5 (3) no. 1 to 6 ArbSchG, shortened (read on 29.12.2026). `hazard.source` counts from 1. */
export const HAZARD_SOURCES = [
  { de: 'Arbeitsstätte und Arbeitsplatz', en: 'Workplace and workstation' },
  { de: 'Physikalische, chemische und biologische Einwirkungen', en: 'Physical, chemical and biological effects' },
  { de: 'Arbeitsmittel: Arbeitsstoffe, Maschinen, Geräte und Anlagen', en: 'Work equipment: materials, machines, devices and installations' },
  { de: 'Arbeitsverfahren, Arbeitsabläufe und Arbeitszeit', en: 'Work methods, workflows and working hours' },
  { de: 'Qualifikation und Unterweisung', en: 'Qualification and instruction' },
  { de: 'Psychische Belastungen bei der Arbeit', en: 'Mental stress at work' },
] as const;
/** `source`: one of the six sources of § 5 (3) ArbSchG. `key` stays from version to version, so measures stay attached. */
export const hazard = z.object({ key: z.uuid(), source: z.number().int().min(1).max(6), description: z.string(), needsAction: z.boolean() });
export type Hazard = z.infer<typeof hazard>;
export const assessmentVersion = z.object({
  id: z.uuid(), number: z.number().int(), origin: z.enum(ORIGINS), tool: z.string().nullable(), file: fileRef.nullable(), assessedOn: z.string().nullable(), assessedBy: z.string().nullable(), reason: z.string().nullable(),
  releasedAt: z.string().nullable(), releasedBy: z.string().nullable(), frozenSha256: z.string().nullable(),
  /** Of a draft: what a release has to name as `expected`. */
  checksum: sha.nullable(), hazards: z.array(hazard), version,
});
export type AssessmentVersion = z.infer<typeof assessmentVersion>;
/** `released`: the newest released version was about it; one added since then waits for the next. */
const assessedActivity = z.object({ id: z.uuid(), name: z.string(), released: z.boolean() });
export const assessmentRow = z.object({ id: z.uuid(), title: z.string(), activities: z.array(assessedActivity), reviewOn: z.string().nullable(), closedOn: z.string().nullable(), released: z.number().int().nullable(), draft: z.boolean(), openMeasures: z.number().int(), standing: standingRow.nullable() });
export type AssessmentRow = z.infer<typeof assessmentRow>;
/** Versions newest first. `support`: how the support with the assessment stands. */
export const assessment = assessmentRow.extend({ deleteAfter: z.string().nullable(), versions: z.array(assessmentVersion), measures: z.array(measure), support: standingRow.nullable(), version });
export type Assessment = z.infer<typeof assessment>;
/** No review day here: it is set with the release, so a draft never looks as if a proof were on file. */
export const assessmentInput = z.object({ title: needed(200), activityIds: ids.default([]) }).strict();
export const assessmentPatch = z.object({ title: needed(200), activityIds: ids, reviewOn: day.nullable() }).partial().strict();
/** The first version needs no reason, every later one does. */
export const versionInput = z.object({ origin: z.enum(ORIGINS), reason: reason.optional() }).strict();
export const versionPatch = z.object({ assessedOn: day.nullable(), assessedBy: text(300), tool: text(200), fileId: z.uuid().nullable() }).partial().strict();
export const hazardList = z.object({ hazards: z.array(z.object({ key: z.uuid().optional(), source: hazard.shape.source, description: needed(1000), needsAction: z.boolean() }).strict()).max(500) }).strict();
/** `expected`: checksum of what the person saw; `reviewOn`: the law read names no period, so the person sets the day. */
export const releaseInput = z.object({ expected: sha, reviewOn: day }).strict();
export const closeInput = z.object({ closedOn: day, deleteAfter: day }).strict();
