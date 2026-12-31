import { z } from 'zod';
import { day, EMPLOYMENT_KINDS, flag, ids, needed, nextCursor, page, version } from './common.ts';
import { standingRow } from './status.ts';

/** People of the business (lane l2). A person without an employment row is a contact. */
export const employeeRow = z.object({
  personId: z.uuid(), name: z.string(), kind: z.enum(EMPLOYMENT_KINDS), startsOn: z.string().nullable(), endsOn: z.string().nullable(), activities: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** One per topic that reaches the person. */
  standing: z.array(standingRow),
});
export type EmployeeRow = z.infer<typeof employeeRow>;
/** `birthDate` is absent for roles that hide it and for agents. `underage` stays, because it changes the period. */
export const employee = employeeRow.extend({ topicIds: z.array(z.uuid()), birthDate: z.string().nullable().optional(), underage: z.boolean(), archived: z.boolean(), version });
export type Employee = z.infer<typeof employee>;
export const employeePage = z.object({ items: z.array(employeeRow), nextCursor });
/** `left`: people whose last day has passed. */
export const employeeQuery = z.object({ ...page, q: z.string().trim().max(100).optional(), left: flag, activityId: z.uuid().optional(), topicId: z.uuid().optional() });

/** A new person by name, or an existing contact by id. */
export const employeeInput = z.object({
  personId: z.uuid().optional(), firstName: needed(100).optional(), lastName: needed(100).optional(),
  kind: z.enum(EMPLOYMENT_KINDS).default('employee'), startsOn: day.nullable().default(null),
  /** Only under 18: it is needed for the shorter period. */
  birthDate: day.nullable().default(null), activityIds: ids.default([]),
}).strict().superRefine((v, ctx) => {
  if (v.personId ? v.firstName || v.lastName : !v.lastName) ctx.addIssue({ code: 'custom', path: ['lastName'], message: 'Bitte einen Namen angeben oder einen vorhandenen Kontakt wählen.' });
});
export type EmployeeInput = z.infer<typeof employeeInput>;
export const employeePatch = z.object({ kind: z.enum(EMPLOYMENT_KINDS), startsOn: day.nullable(), endsOn: day.nullable() }).partial().strict();
export const employeeActivities = z.object({ activityIds: ids }).strict();
export const employeeTopics = z.object({ topicIds: ids }).strict();
export const employeeLeave = z.object({ endsOn: day }).strict();
