import { z } from 'zod';
import { idParams, IMPORT_KINDS, IMPORT_STATES, nextCursor, page, sha } from './common.ts';

/** Reading an own Excel or CSV list (lane l3). */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2000;
export const PEOPLE_FIELDS = ['name', 'firstName', 'lastName', 'activity', 'birthDate', 'startsOn'] as const;
export const EQUIPMENT_FIELDS = ['number', 'name', 'location', 'doneOn', 'months', 'nextOn', 'result', 'inspector'] as const;
export const IMPORT_FIELDS = { people: PEOPLE_FIELDS, equipment: EQUIPMENT_FIELDS } as const;
export type ImportField = (typeof PEOPLE_FIELDS)[number] | (typeof EQUIPMENT_FIELDS)[number] | `topic:${string}`;
/** Column index → a field, or `topic:<id>`. Columns without an entry are dropped before a row is stored. */
export const importMapping = z.object({ columns: z.record(z.string().regex(/^\d{1,3}$/), z.union([z.enum([...new Set([...PEOPLE_FIELDS, ...EQUIPMENT_FIELDS])]), z.templateLiteral(['topic:', z.string().regex(/^[0-9a-f-]{36}$/)])])) }).strict();
export type ImportMapping = z.infer<typeof importMapping>;
export const importRun = z.object({ id: z.uuid(), kind: z.enum(IMPORT_KINDS), state: z.enum(IMPORT_STATES), fileName: z.string(), createdAt: z.string(), committedAt: z.string().nullable() });
export type ImportRun = z.infer<typeof importRun>;
/** What a list can create, in the order it is shown. */
export const IMPORT_CREATES = ['people', 'employments', 'activities', 'personActivities', 'assignments', 'instructions', 'participants', 'equipment', 'plans', 'intervals', 'inspections', 'defects'] as const;
export type ImportCreates = (typeof IMPORT_CREATES)[number];
export const importDetail = importRun.extend({
  /** `topics`: what a column of the people list can be besides the fields. */
  header: z.array(z.string()), mapping: importMapping, topics: z.array(z.object({ id: z.uuid(), name: z.string() })), rows: z.number().int(),
  /** What a commit would create, and after it what it has created, by kind; nothing of a kind = no entry. */
  creates: z.partialRecord(z.enum(IMPORT_CREATES), z.number().int()), questions: z.number().int(), errors: z.number().int(),
  /** Goes back as `expected`: the commit refuses when the preview has changed. */
  checksum: sha,
});
export type ImportDetail = z.infer<typeof importDetail>;
export const importRow = z.object({
  rowNo: z.number().int(), cells: z.array(z.string().nullable()), skip: z.boolean(),
  /** `column` null: the whole row is left out. `note`: only says what happens, nothing has to be corrected. */
  problems: z.array(z.object({ column: z.number().int().nullable(), message: z.string(), note: z.boolean() })),
  /** Same first and last name as somebody who is already there. */
  question: z.object({ personId: z.uuid(), name: z.string(), answer: z.enum(['same', 'new']).nullable() }).nullable(),
});
export type ImportRow = z.infer<typeof importRow>;
export const importRowPage = z.object({ items: z.array(importRow), nextCursor });
/**
 * `columns` says what the columns are, as `0:name,1:activity,4:topic:<id>`; without it the server guesses. What is not
 * mapped is not stored, so a column the guess left out needs the file once more.
 */
export const importQuery = z.object({ kind: z.enum(IMPORT_KINDS), fileName: z.string().trim().min(1).max(255).optional(), columns: z.string().max(6000).regex(/^(\d{1,3}:(topic:)?[\w-]{4,36}(,|$))*$/).optional() });
/** `same`: every open question gets the answer "same person", for a list that is read again. */
export const importMappingInput = importMapping.extend({ same: z.boolean().optional() });
export const importSample = z.object({ kind: z.enum(IMPORT_KINDS) }).strict();
export const importRowQuery = z.object({ ...page, only: z.enum(['all', 'questions', 'errors']).default('all') });
export const importRowParams = idParams.extend({ rowNo: z.coerce.number().int().min(1) });
/** `same`: the answer to `question`, kept with the run (design.md §3.8, step 6). */
export const importRowPatch = z.object({ skip: z.boolean(), same: z.boolean() }).partial().strict();
export const importCommit = z.object({ expected: sha }).strict();
