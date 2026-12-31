import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { dueList, type DueList } from '../../../shared/safety/due.ts';
import { requireActor } from '../../auth/session.ts';
import { msg } from '../../lang/index.ts';
import { requirePermission } from '../../policy.ts';
import { seesPeople } from '../../safety/access.ts';
import { dueModules, standingOf } from '../../safety/standing.ts';
import { orgToday } from '../../tenant.ts';

/** The due list (design.md §2, lane l5). */
const tags = ['due'];

export const dueRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/due', { schema: { tags, summary: 'Was ansteht, in vier Gruppen; nur aus Bereichen, die Du lesen darfst', response: { 200: dueList } } }, async (req) => {
    const actor = requireActor(req);
    const modules = dueModules(actor);
    if (!modules.length) requirePermission(actor, 'records', 'read');
    const today = await orgToday(app.db, actor.organizationId);
    const groups: DueList['groups'] = { now: [], clarify: [], soon: [], filed: [] };
    for (const r of await standingOf(app.db, actor.organizationId, today, { modules })) {
      if (r.group) groups[r.group].push(r.kind === 'measure' && r.personId && !seesPeople(actor) ? { ...r, who: msg(req.uiLang, 'business.someone'), personId: null } : r);
    }
    return { today, groups };
  });
};
