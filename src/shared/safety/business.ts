import { z } from 'zod';
import { APPOINTMENT_FORMS, APPOINTMENT_KINDS, CARE_KINDS, CARE_MODELS, day, ELSEWHERE_KINDS, fileRef, INSURERS, needed, page, nextCursor, text, version } from './common.ts';
import { intervalRule } from './intervals.ts';
import { patchOf } from '../patch.ts';

/** Business, care, appointments and what is kept elsewhere (lane l1). */
const headcount = z.number().min(0).max(9999);
/** `staffWeighted`: yearly average by hours, for Vorschrift 2. `staffPresent`: people usually there, for first aid. Never one number. */
export const business = z.object({
  insurer: z.enum(INSURERS), insurerName: text(200), staffWeighted: headcount.nullable(), staffPresent: headcount.nullable(), worksCouncil: z.boolean().nullable(),
  careModel: z.enum(CARE_MODELS).nullable(), careFile: fileRef.nullable(), keepMonths: z.number(),
  digestUserId: z.uuid().nullable(), digestDeputyId: z.uuid().nullable(),
  /** Accounts the weekly mail can go to; empty for everyone who may not change the business. */
  recipients: z.array(z.object({ id: z.uuid(), name: z.string() })),
  agentsEnabledAt: z.string().nullable(),
  /** Period of the support with the assessment: valid today, and those still to come. */
  careIntervals: z.array(intervalRule),
  /** false until it is saved for the first time; saving creates the topics (seedTopics). */
  saved: z.boolean(), version,
});
export type Business = z.infer<typeof business>;
export const businessPatch = z.object({
  insurer: z.enum(INSURERS), insurerName: text(200), staffWeighted: headcount.multipleOf(0.01).nullable(), staffPresent: headcount.int('Bitte eine ganze Zahl angeben.').nullable(), worksCouncil: z.boolean().nullable(),
  careModel: z.enum(CARE_MODELS).nullable(), careFileId: z.uuid().nullable(), keepMonths: z.number().int().min(24, 'Mindestens 24 Monate.').max(240, 'Höchstens 240 Monate.'),
  digestUserId: z.uuid().nullable(), digestDeputyId: z.uuid().nullable(),
}).partial().strict();
export const agentSwitch = z.object({ enabled: z.boolean(), understood: z.literal(true, 'Bitte bestätige den Hinweis.') }).strict();
export const agentState = z.object({ agentsEnabledAt: z.string().nullable() });

/** A fact nobody has entered. `text` is a fact in the reader's language, never a verdict; `path` is where to enter it. */
export const gap = z.object({ key: z.string(), text: z.string(), source: z.object({ label: z.string(), url: z.url() }).nullable(), path: z.string() });
export type Gap = z.infer<typeof gap>;

export const careEvent = z.object({ id: z.uuid(), kind: z.enum(CARE_KINDS), heldOn: z.string(), providedBy: z.string(), file: fileRef.nullable(), version });
export const careEventInput = z.object({ kind: z.enum(CARE_KINDS), heldOn: day, providedBy: needed(200), fileId: z.uuid().nullable().default(null) }).strict();
export const careEventPatch = patchOf(careEventInput);
export const careEventPage = z.object({ items: z.array(careEvent), nextCursor });

export const appointment = z.object({
  id: z.uuid(), kind: z.enum(APPOINTMENT_KINDS), personId: z.uuid().nullable(), externalName: z.string().nullable(), name: z.string(), scope: z.string().nullable(),
  startsOn: z.string(), endsOn: z.string().nullable(), form: z.enum(APPOINTMENT_FORMS), file: fileRef.nullable(), version,
});
/** Exactly one of `personId` and `externalName`; `scope` (area and powers) is needed for delegated duties. */
export const appointmentInput = z.object({
  kind: z.enum(APPOINTMENT_KINDS), personId: z.uuid().nullable().default(null), externalName: text(200).default(null), scope: text(2000).default(null),
  startsOn: day, endsOn: day.nullable().default(null), form: z.enum(APPOINTMENT_FORMS), fileId: z.uuid().nullable().default(null),
}).strict();
export const appointmentPatch = patchOf(appointmentInput);
export const appointmentPage = z.object({ items: z.array(appointment), nextCursor });
export const listQuery = z.object(page);

/** One row per kind; `place` null = nobody has entered where it is kept. */
export const elsewhereRow = z.object({ kind: z.enum(ELSEWHERE_KINDS), place: z.string().nullable() });
export const elsewhereInput = z.object({ place: text(200) }).strict();
export const elsewhereParams = z.object({ kind: z.enum(ELSEWHERE_KINDS) });
