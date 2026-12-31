import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { retentionDelete, retentionProposals, retentionResult } from '../../../shared/safety/retention.ts';
import { requireActor } from '../../auth/session.ts';
import { can, requirePermission, requireStepUp, restrictedFields, type Actor } from '../../policy.ts';
import { deleteRecords, proposalsOf } from '../../safety/retention.ts';
import { orgToday } from '../../tenant.ts';
import { lockErasures } from '../../gdpr/service.ts';
import { Problem } from '../../http/problem.ts';
import { audit } from '../../audit.ts';

/** What may be deleted, and the confirmed deletion (design.md §2 and §3.9, lane l5). */
const tags = ['retention'];
/** The same rule as for the field of the person (routes/persons.ts). */
const mayBirthDates = (actor: Actor) => can(actor, 'persons', 'write') && !restrictedFields(actor).has('birth_date');

export const retentionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/retention', { schema: { tags, summary: 'Vorschläge zum Löschen mit der Regel und ihrer Quelle', response: { 200: retentionProposals } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    requirePermission(actor, 'records', 'write');
    return proposalsOf(app.db, actor.organizationId, await orgToday(app.db, actor.organizationId), req.uiLang, mayBirthDates(actor));
  });

  app.post('/retention/delete', { schema: { tags, summary: 'Bestätigte Vorschläge löschen', body: retentionDelete, response: { 200: retentionResult } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    requirePermission(actor, 'records', 'write');
    requireStepUp(actor);
    return app.db.transaction().execute(async (tx) => {
      // One deletion at a time, and none beside an erasure: the list below stays true until it is done.
      await lockErasures(tx, actor.organizationId);
      const now = await proposalsOf(tx, actor.organizationId, await orgToday(tx, actor.organizationId), req.uiLang, mayBirthDates(actor));
      const offered = new Set(now.types.flatMap((t) => t.items.map((i) => `${t.type} ${i.id}`)));
      const items = [...new Map(req.body.items.map((i) => [`${i.type} ${i.id}`, i])).entries()];
      if (now.checksum !== req.body.expected || items.some(([key]) => !offered.has(key))) throw new Problem(409, 'retention-changed', 'Die Vorschläge haben sich inzwischen geändert.', 'Es wurde nichts gelöscht. Schau Dir die neue Liste an.');
      const deleted = await deleteRecords(tx, actor.organizationId, items.map(([, i]) => i));
      // Numbers only: what the records were about is gone, also from the log of this step.
      await audit(tx, actor.organizationId, actor, { action: 'retention.deleted', entityType: 'retention', diff: Object.fromEntries(Object.entries(deleted).map(([type, n]) => [type, [null, n]])) });
      return { deleted };
    });
  });
};
