import { z } from 'zod';
import { standingRow } from './status.ts';

/** GET /due (lane l5): the rows of the modules the reader may see, already in their groups. Rows that are not listed yet are left out. */
export const dueGroups = z.object({ now: z.array(standingRow), clarify: z.array(standingRow), soon: z.array(standingRow), filed: z.array(standingRow) });
export const dueList = z.object({ today: z.string(), groups: dueGroups });
export type DueList = z.infer<typeof dueList>;

/** Calendar days from `today` to `day`; negative when it has passed. */
export const daysUntil = (today: string, day: string) => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
