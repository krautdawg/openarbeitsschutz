import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { assessmentsRoutes } from './assessments.ts';
import { businessRoutes } from './business.ts';
import { careRoutes } from './care.ts';
import { coreRoutes } from './core.ts';
import { dueRoutes } from './due.ts';
import { employeesRoutes } from './employees.ts';
import { equipmentRoutes } from './equipment.ts';
import { folderRoutes } from './folder.ts';
import { importsRoutes } from './imports.ts';
import { instructionsRoutes } from './instructions.ts';
import { measuresRoutes } from './measures.ts';
import { retentionRoutes } from './retention.ts';
import { topicsRoutes } from './topics.ts';

/** Every route of the product; app.ts mounts it once. */
export const safetyRoutes: FastifyPluginAsyncZod = async (app) => {
  for (const routes of [coreRoutes, businessRoutes, careRoutes, topicsRoutes, employeesRoutes, instructionsRoutes, equipmentRoutes, importsRoutes, assessmentsRoutes, measuresRoutes, dueRoutes, folderRoutes, retentionRoutes]) await app.register(routes);
};
