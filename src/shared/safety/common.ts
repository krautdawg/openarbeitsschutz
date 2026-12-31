import { z } from 'zod';

/** Values and small schemas of the whole app. The lists mirror the checks in migrations 1000 to 1002. */
export const INSURERS = ['unknown', 'vbg', 'bgn', 'bgw', 'bghm', 'bg_bau', 'bg_etem', 'bghw', 'bg_rci', 'bg_verkehr', 'svlfg', 'uk'] as const;
export const CARE_MODELS = ['standard', 'alternative', 'competence_centre'] as const;
export const CARE_KINDS = ['assessment_support', 'visit'] as const;
export const APPOINTMENT_KINDS = ['physician', 'safety_specialist', 'first_aider', 'fire_helper', 'delegated_duties'] as const;
export const APPOINTMENT_FORMS = ['written', 'text', 'none'] as const;
/** Duties version 1 does not keep; the business says where they are kept. */
export const ELSEWHERE_KINDS = ['first_aid_log', 'accident_record', 'health_care_register', 'substance_register', 'operating_instructions'] as const;
export const MATERNITY_RESULTS = ['no_measures', 'adaptation', 'not_possible'] as const;
export const TOPIC_KINDS = ['instruction', 'qualification'] as const;
/** The ordinance that allows at most twelve months: ArbStättV § 6 (4), BetrSichV § 12 (1), GefStoffV § 14 (2). */
export const TOPIC_FRAMES = ['workplace', 'equipment', 'substances', 'none'] as const;
export const EMPLOYMENT_KINDS = ['employee', 'owner'] as const;
export const OCCASIONS = ['first', 'repeat', 'event'] as const;
export const PRECISIONS = ['day', 'month'] as const;
export const INSPECTION_RESULTS = ['ok', 'defect'] as const;
export const INTERVAL_BASES = ['statute', 'insurer', 'guide', 'own'] as const;
export const IMPORT_KINDS = ['people', 'equipment'] as const;
export const IMPORT_STATES = ['preview', 'done', 'undone'] as const;
export const ORIGINS = ['own', 'file'] as const;
export const MEASURE_LEVELS = ['substitution', 'technical', 'organisational', 'personal'] as const;
/** Files of the domain carry the module whose right opens them; `folder` needs both. */
export const FILE_MODULES = ['workplace', 'records'] as const;

export type Insurer = (typeof INSURERS)[number];
export type CareModel = (typeof CARE_MODELS)[number];
export type CareKind = (typeof CARE_KINDS)[number];
export type AppointmentKind = (typeof APPOINTMENT_KINDS)[number];
export type AppointmentForm = (typeof APPOINTMENT_FORMS)[number];
export type ElsewhereKind = (typeof ELSEWHERE_KINDS)[number];
export type MaternityResult = (typeof MATERNITY_RESULTS)[number];
export type TopicKind = (typeof TOPIC_KINDS)[number];
export type TopicFrame = (typeof TOPIC_FRAMES)[number];
export type EmploymentKind = (typeof EMPLOYMENT_KINDS)[number];
export type Occasion = (typeof OCCASIONS)[number];
export type Precision = (typeof PRECISIONS)[number];
export type InspectionResult = (typeof INSPECTION_RESULTS)[number];
export type IntervalBasis = (typeof INTERVAL_BASES)[number];
export type ImportKind = (typeof IMPORT_KINDS)[number];
export type ImportState = (typeof IMPORT_STATES)[number];
export type Origin = (typeof ORIGINS)[number];
export type MeasureLevel = (typeof MEASURE_LEVELS)[number];
export type FileModule = (typeof FILE_MODULES)[number];

/** A legally relevant calendar day, "2027-03-15". */
export const day = z.iso.date('Bitte ein Datum im Format JJJJ-MM-TT angeben.');
/** Optional text: trimmed, and an empty field is "nothing entered". A codec, not a transform: answers use the same fields. */
export const text = (max: number) => z.codec(z.string().trim().max(max).nullable(), z.string().nullable(), { decode: (v) => v || null, encode: (v) => v });
/** Text that has to be there. */
export const needed = (max: number) => z.string().trim().min(1, 'Pflichtfeld.').max(max);
/** "true" in a query string; anything else is refused. */
export const flag = z.enum(['true', 'false']).transform((v) => v === 'true').optional();
export const ids = z.array(z.uuid()).max(500);
export const idParams = z.object({ id: z.uuid() });
/** Every list: 50 rows, at most 200, and the cursor of the last answer. */
export const page = { cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) };
export const nextCursor = z.string().nullable();
/** Sent back as If-Match when changing (412 when someone changed it meanwhile). */
export const version = z.string();
/** A SHA-256 the caller saw: the server refuses when the content has changed since. */
export const sha = z.string().regex(/^[0-9a-f]{64}$/);
/** Why a proof was taken off, a measure reopened, a new version begun. */
export const reason = z.string().trim().min(3, 'Bitte kurz begründen.').max(500);
/** A named file behind a record; its bytes come from GET /safety-files/:id. */
export const fileRef = z.object({ id: z.uuid(), name: z.string() });
