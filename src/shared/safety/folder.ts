import { z } from 'zod';

/** The folder as one PDF (lane l5). "gaps" cannot be left out. */
export const FOLDER_SECTIONS = ['care', 'assessments', 'measures', 'instructions', 'inspections', 'elsewhere', 'gaps'] as const;
export type FolderSection = (typeof FOLDER_SECTIONS)[number];
/** Papers one folder can carry (design.md §3.7); it is put together in memory. */
export const FOLDER_MAX = { files: 300, bytes: 150 * 1024 * 1024 };
export const folderPreview = z.object({
  sections: z.array(z.object({ key: z.enum(FOLDER_SECTIONS), records: z.number().int(), files: z.number().int(), bytes: z.number().int() })), people: z.number().int(),
  /** Stored files that can only be listed by name (DOCX, XLSX, locked PDF). */
  notEmbedded: z.array(z.string()),
  gaps: z.array(z.string()), tooLarge: z.boolean(),
  /** The last folder that can still be downloaded. */
  last: z.object({ id: z.uuid(), createdAt: z.string(), expiresAt: z.string() }).nullable(),
});
export type FolderPreview = z.infer<typeof folderPreview>;
export const folderInput = z.object({ sections: z.array(z.enum(FOLDER_SECTIONS)).min(1).refine((s) => s.includes('gaps'), 'Die Liste der Lücken gehört immer dazu.') }).strict();
