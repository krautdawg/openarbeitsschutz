import { z } from 'zod';
import { sha } from './common.ts';

/** What the app proposes to delete (lane l5). A person confirms; nothing goes by itself. */
export const RETENTION_TYPES = ['planned_instruction', 'instruction', 'inspection', 'assessment', 'measure', 'birth_date', 'care_event', 'appointment'] as const;
export type RetentionType = (typeof RETENTION_TYPES)[number];
export const retentionProposals = z.object({
  types: z.array(z.object({ type: z.enum(RETENTION_TYPES), rule: z.string(), source: z.object({ label: z.string(), url: z.url() }).nullable(), items: z.array(z.object({ id: z.uuid(), label: z.string(), since: z.string() })) })),
  /** Goes back as `expected`. */
  checksum: sha,
});
export const retentionDelete = z.object({ items: z.array(z.object({ type: z.enum(RETENTION_TYPES), id: z.uuid() })).min(1).max(1000), expected: sha }).strict();
export const retentionResult = z.object({ deleted: z.partialRecord(z.enum(RETENTION_TYPES), z.number().int()) });
