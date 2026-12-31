import type { Selectable } from 'kysely';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { agentState, agentSwitch, business, businessPatch, gap, type Business } from '../../../shared/safety/business.ts';
import { intervalInput, intervalResult } from '../../../shared/safety/intervals.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db, SafetyProfileTable } from '../../db.ts';
import { assertIfMatch, versionOf } from '../../http/concurrency.ts';
import { Problem } from '../../http/problem.ts';
import { can, requirePermission, requireStepUp, type Actor } from '../../policy.ts';
import { addInterval, intervalDto } from '../../safety/access.ts';
import { linkFile, unlinkFile } from '../../safety/files.ts';
import { gapsOf } from '../../safety/gaps.ts';
import { seedTopics } from '../../safety/seedTopics.ts';
import { orgToday } from '../../tenant.ts';

/** Business, agent switch and gaps (design.md §2, lane l1). */
const tags = ['business'];
type Profile = Selectable<SafetyProfileTable>;

/** Active accounts that see at least a part of the due list: only they can get the weekly mail. */
async function recipientsOf(db: Db, organizationId: string) {
  const rows = await db.selectFrom('app_user as u').innerJoin('role_grant as g', 'g.user_id', 'u.id').innerJoin('role as r', 'r.id', 'g.role_id')
    .select(['u.id', 'u.name', 'r.permissions']).where('u.organization_id', '=', organizationId).where('u.status', '=', 'active').orderBy('u.name').execute();
  const readers = rows.filter((r) => (r.permissions.workplace ?? 'none') !== 'none' || (r.permissions.records ?? 'none') !== 'none');
  return [...new Map(readers.map((r) => [r.id, { id: r.id, name: r.name }])).values()];
}

const fields = (p: Profile | undefined) => ({
  insurer: p?.insurer ?? ('unknown' as const), insurerName: p?.insurer_name ?? null, staffWeighted: p?.staff_weighted == null ? null : Number(p.staff_weighted), staffPresent: p?.staff_present ?? null,
  worksCouncil: p?.works_council ?? null, careModel: p?.care_model ?? null, keepMonths: p?.keep_months ?? 36, digestUserId: p?.digest_user_id ?? null, digestDeputyId: p?.digest_deputy_id ?? null,
});

async function businessOf(db: Db, actor: Actor): Promise<Business> {
  const org = actor.organizationId;
  const p = await db.selectFrom('safety_profile').selectAll().where('organization_id', '=', org).executeTakeFirst();
  const today = await orgToday(db, org);
  const rules = await db.selectFrom('interval_rule').selectAll().where('organization_id', '=', org).where('topic_id', 'is', null).where('plan_id', 'is', null).orderBy('valid_from', 'desc').execute();
  const current = rules.find((r) => r.valid_from <= today);
  const file = p?.care_file_id ? await db.selectFrom('file').select(['id', 'name']).where('id', '=', p.care_file_id).executeTakeFirst() : null;
  return {
    ...fields(p), careFile: file ?? null, recipients: can(actor, 'workplace', 'write') ? await recipientsOf(db, org) : [], agentsEnabledAt: p?.agents_enabled_at?.toISOString() ?? null,
    careIntervals: rules.filter((r) => r.valid_from > today || r === current).map(intervalDto), saved: !!p, version: versionOf(p?.updated_at),
  };
}

/** The row to change. The first save creates it together with the topics; whoever saves first in parallel wins. */
async function lockProfile(tx: Db, organizationId: string): Promise<{ row: Profile; version: string }> {
  const read = () => tx.selectFrom('safety_profile').selectAll().where('organization_id', '=', organizationId).forUpdate().executeTakeFirst();
  const found = await read();
  if (found) return { row: found, version: versionOf(found.updated_at) };
  const created = await tx.insertInto('safety_profile').values({ organization_id: organizationId }).onConflict((oc) => oc.column('organization_id').doNothing()).returning('organization_id').executeTakeFirst();
  if (created) await seedTopics(tx, organizationId);
  const row = (await read())!;
  return { row, version: versionOf(created ? null : row.updated_at) };
}

export const businessRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/business', { schema: { tags, summary: 'Angaben zum Betrieb und Empfänger der Wochenmail', response: { 200: business } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    return businessOf(db, actor);
  });

  app.patch('/business', { schema: { tags, summary: 'Angaben zum Betrieb ändern (If-Match); das erste Speichern legt die Themen an', body: businessPatch, response: { 200: business } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    return db.transaction().execute(async (tx) => {
      const { row, version } = await lockProfile(tx, actor.organizationId);
      assertIfMatch(req, version);
      const allowed = b.digestUserId || b.digestDeputyId ? new Set((await recipientsOf(tx, actor.organizationId)).map((r) => r.id)) : null;
      for (const field of ['digestUserId', 'digestDeputyId'] as const) {
        if (b[field] && !allowed!.has(b[field])) throw new Problem(422, 'digest-recipient', 'Dieser Zugang kann die Wochenmail nicht bekommen.', undefined, { errors: [{ field, message: 'Bitte einen aktiven Zugang wählen, der die Einträge lesen darf.' }] });
      }
      if (b.careFileId) await linkFile(tx, actor, 'workplace', b.careFileId);
      const { careFileId, ...rest } = b;
      await tx.updateTable('safety_profile').set({
        updated_at: new Date(),
        insurer: b.insurer, insurer_name: b.insurerName, staff_weighted: b.staffWeighted, staff_present: b.staffPresent, works_council: b.worksCouncil, care_model: b.careModel, care_file_id: careFileId,
        keep_months: b.keepMonths, digest_user_id: b.digestUserId, digest_deputy_id: b.digestDeputyId,
      }).where('organization_id', '=', actor.organizationId).execute();
      if (careFileId !== undefined && careFileId !== row.care_file_id) await unlinkFile(tx, actor.organizationId, row.care_file_id);
      await audit(tx, actor.organizationId, actor, { action: 'business.updated', entityType: 'business', entityId: actor.organizationId, diff: { ...diffOf(fields(row), rest), ...diffOf({ careFileId: row.care_file_id }, { careFileId }) } });
      return businessOf(tx, actor);
    });
  });

  app.put('/business/agents', { schema: { tags, summary: 'Zugriff für Agenten und API-Schlüssel ein- oder ausschalten', body: agentSwitch, response: { 200: agentState } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    const { enabled } = req.body;
    return db.transaction().execute(async (tx) => {
      const { row } = await lockProfile(tx, actor.organizationId);
      if (!!row.agents_enabled_at === enabled) return { agentsEnabledAt: row.agents_enabled_at?.toISOString() ?? null };
      const at = enabled ? new Date() : null;
      await tx.updateTable('safety_profile').set({ agents_enabled_at: at }).where('organization_id', '=', actor.organizationId).execute();
      await audit(tx, actor.organizationId, actor, { action: 'agents.switched', entityType: 'agents', entityId: actor.organizationId, diff: { enabled: [!enabled, enabled] } });
      return { agentsEnabledAt: at?.toISOString() ?? null };
    });
  });

  app.get('/gaps', { schema: { tags, summary: 'Was nicht eingetragen ist, mit Quelle', response: { 200: z.array(gap) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    return gapsOf(db, actor.organizationId, req.uiLang, { records: can(actor, 'records', 'read'), mail: true });
  });

  app.post('/business/care-intervals', { schema: { tags, summary: 'Frist der Unterstützung bei der Beurteilung festlegen; mit preview nur die Wirkung', body: intervalInput, response: { 201: intervalResult } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const result = await db.transaction().execute((tx) => addInterval(tx, actor, { support: true }, req.body));
    reply.status(201);
    return result;
  });
};
