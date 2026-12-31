import { sql, type Selectable } from 'kysely';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { catalogueRow, insurerRows, rowsFor } from '../../../shared/safety/catalogue.ts';
import { idParams } from '../../../shared/safety/common.ts';
import { intervalInput, intervalResult, type IntervalInput } from '../../../shared/safety/intervals.ts';
import { activity, activityInput, activityPatch, catalogueList, enactedDay, topic, topicInput, topicPatch } from '../../../shared/safety/topics.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { ActivityTable, Db, IntervalRuleTable, TopicTable } from '../../db.ts';
import { assertIfMatch, versionOf } from '../../http/concurrency.ts';
import { Problem } from '../../http/problem.ts';
import { can, requirePermission, type Actor } from '../../policy.ts';
import { addInterval, assertHappened, assertOwn, intervalDto, own } from '../../safety/access.ts';
import { topicReach } from '../../safety/gaps.ts';
import { orgToday } from '../../tenant.ts';

/** Activities, topics and their periods (design.md §2, lane l1). */
const tags = ['topics'];

const activityFields = (a: Selectable<ActivityTable>) => ({ name: a.name, maternityResult: a.maternity_result, maternityCheckedOn: a.maternity_checked_on, endedOn: a.ended_on });
const topicFields = (t: Selectable<TopicTable>) => ({ kind: t.kind, name: t.name, frame: t.frame, appliesToAll: t.applies_to_all, needsSignature: t.needs_signature, endedOn: t.ended_on });

async function activities(db: Db, actor: Actor, id?: string) {
  const org = actor.organizationId;
  const today = await orgToday(db, org);
  let q = db.selectFrom('activity as a').selectAll('a').select([
    sql<string[]>`array(select t.topic_id::text from activity_topic t where t.activity_id = a.id order by t.topic_id)`.as('topic_ids'),
    sql<number>`(select count(*)::int from person_activity pa join employment e on e.person_id = pa.person_id join person p on p.id = pa.person_id
      where pa.activity_id = a.id and p.status = 'active' and p.anonymised_at is null and (e.ends_on is null or e.ends_on >= ${today}::date))`.as('people'),
  ]).where('a.organization_id', '=', org);
  if (id) q = q.where('a.id', '=', id);
  const rows = await q.orderBy('a.name').execute();
  return rows.map((a) => ({ id: a.id, ...activityFields(a), topicIds: a.topic_ids, people: a.people, version: versionOf(a.updated_at) }));
}

async function setTopics(tx: Db, actor: Actor, activityId: string, topicIds: readonly string[]) {
  const ids = [...new Set(topicIds)];
  await assertOwn(tx, actor, 'topic', ids);
  await tx.deleteFrom('activity_topic').where('activity_id', '=', activityId).execute();
  if (ids.length) await tx.insertInto('activity_topic').values(ids.map((topic_id) => ({ organization_id: actor.organizationId, activity_id: activityId, topic_id }))).execute();
}

async function topics(db: Db, actor: Actor, id?: string) {
  const org = actor.organizationId;
  const today = await orgToday(db, org);
  let q = db.selectFrom('topic').selectAll().where('organization_id', '=', org);
  if (id) q = q.where('id', '=', id);
  const rows = await q.orderBy('name').execute();
  const rules = new Map<string, Selectable<IntervalRuleTable>[]>();
  for (const r of await db.selectFrom('interval_rule').selectAll().where('organization_id', '=', org).where('topic_id', 'is not', null).orderBy('valid_from', 'desc').execute()) rules.set(r.topic_id!, [...(rules.get(r.topic_id!) ?? []), r]);
  const reach = await topicReach(db, org, today);
  return rows.map((t) => {
    const own = rules.get(t.id) ?? [];
    return { id: t.id, ...topicFields(t), rules: own.map(intervalDto), currentRuleId: own.find((r) => r.valid_from <= today)?.id ?? null, people: reach.get(t.id) ?? 0, version: versionOf(t.updated_at) };
  });
}

/** The value of a model text needs the day on which the own insurer enacted it, and cannot count before. */
function assertEnacted(input: IntervalInput) {
  if (!input.catalogueId || !catalogueRow(input.catalogueId)?.model) return;
  const on = enactedDay(input.reason);
  const fail = (message: string) => new Problem(422, 'interval-model', 'Das ist nur ein Mustertext.', undefined, { errors: [{ field: 'reason', message }] });
  if (!on) throw fail('Bitte den Tag angeben, seit dem er bei Deinem Unfallversicherungsträger in Kraft ist, zum Beispiel 01.04.2027.');
  if (on > input.validFrom) throw fail('Die Frist kann nicht vor diesem Tag gelten. Ändere den Tag bei „Gilt ab“.');
}

export const topicsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/activities', { schema: { tags, summary: 'Tätigkeiten mit ihren Themen', response: { 200: z.array(activity) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    return activities(db, actor);
  });

  app.post('/activities', { schema: { tags, summary: 'Tätigkeit anlegen', body: activityInput, response: { 201: activity } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    const created = await db.transaction().execute(async (tx) => {
      if (b.maternityCheckedOn) assertHappened(b.maternityCheckedOn, await orgToday(tx, actor.organizationId), 'maternityCheckedOn');
      const { id } = await tx.insertInto('activity').values({ organization_id: actor.organizationId, name: b.name, maternity_result: b.maternityResult, maternity_checked_on: b.maternityCheckedOn }).returning('id').executeTakeFirstOrThrow();
      await setTopics(tx, actor, id, b.topicIds);
      await audit(tx, actor.organizationId, actor, { action: 'activity.created', entityType: 'activity', entityId: id, diff: { name: [null, b.name] } });
      return (await activities(tx, actor, id))[0]!;
    });
    reply.status(201);
    return created;
  });

  app.patch('/activities/:id', { schema: { tags, summary: 'Tätigkeit ändern oder beenden (If-Match)', params: idParams, body: activityPatch, response: { 200: activity } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    return db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'activity', req.params.id, { lock: true });
      assertIfMatch(req, versionOf(before.updated_at));
      if (b.maternityCheckedOn) assertHappened(b.maternityCheckedOn, await orgToday(tx, actor.organizationId), 'maternityCheckedOn');
      // Also when only the topics change: the version covers them.
      await tx.updateTable('activity').set({ updated_at: new Date(), name: b.name, maternity_result: b.maternityResult, maternity_checked_on: b.maternityCheckedOn, ended_on: b.endedOn }).where('id', '=', before.id).execute();
      const { topicIds, ...rest } = b;
      const was = (await activities(tx, actor, before.id))[0]!.topicIds;
      if (topicIds) await setTopics(tx, actor, before.id, topicIds);
      const after = (await activities(tx, actor, before.id))[0]!;
      await audit(tx, actor.organizationId, actor, { action: 'activity.updated', entityType: 'activity', entityId: before.id, diff: { ...diffOf(activityFields(before), rest), ...(topicIds && was.join() !== after.topicIds.join() ? { topicIds: [was, after.topicIds] } : {}) } });
      return after;
    });
  });

  app.get('/topics', { schema: { tags, summary: 'Themen mit früheren, geltenden und künftigen Fristen', response: { 200: z.array(topic) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    return topics(db, actor);
  });

  app.post('/topics', { schema: { tags, summary: 'Thema anlegen', body: topicInput, response: { 201: topic } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    const created = await db.transaction().execute(async (tx) => {
      const { id } = await tx.insertInto('topic').values({ organization_id: actor.organizationId, kind: b.kind, name: b.name, frame: b.frame, applies_to_all: b.appliesToAll, needs_signature: b.needsSignature }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'topic.created', entityType: 'topic', entityId: id, diff: { name: [null, b.name], kind: [null, b.kind], frame: [null, b.frame] } });
      return (await topics(tx, actor, id))[0]!;
    });
    reply.status(201);
    return created;
  });

  app.patch('/topics/:id', { schema: { tags, summary: 'Thema ändern oder beenden (If-Match)', params: idParams, body: topicPatch, response: { 200: topic } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const b = req.body;
    return db.transaction().execute(async (tx) => {
      const before = await own(tx, actor, 'topic', req.params.id, { lock: true });
      assertIfMatch(req, versionOf(before.updated_at));
      await tx.updateTable('topic').set({ updated_at: new Date(), kind: b.kind, name: b.name, frame: b.frame, applies_to_all: b.appliesToAll, needs_signature: b.needsSignature, ended_on: b.endedOn }).where('id', '=', before.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'topic.updated', entityType: 'topic', entityId: before.id, diff: diffOf(topicFields(before), b) });
      return (await topics(tx, actor, before.id))[0]!;
    });
  });

  app.get('/interval-catalogue', { schema: { tags, summary: 'Hinterlegte Fristen mit Quelle, die des eigenen Unfallversicherungsträgers zuerst', response: { 200: catalogueList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'read');
    const insurer = (await db.selectFrom('safety_profile').select('insurer').where('organization_id', '=', actor.organizationId).executeTakeFirst())?.insurer ?? 'unknown';
    return {
      insurer, ownInsurer: insurerRows(insurer).length > 0,
      rows: rowsFor(insurer).map((r) => ({ id: r.id, for: r.for as Exclude<typeof r.for, 'minors'>, frame: r.frame ?? null, kind: r.kind ?? null, insurer: r.insurer, months: r.months, basis: r.basis, usual: !!r.usual, model: !!r.model, label: r.label[req.uiLang], source: r.source, url: r.url, readOn: r.readOn })),
    };
  });

  app.post('/topics/:id/intervals', { schema: { tags, summary: 'Frist eines Themas festlegen; mit preview nur die Wirkung', params: idParams, body: intervalInput, response: { 201: intervalResult } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'workplace', 'write');
    const result = await db.transaction().execute(async (tx) => {
      const { frame } = await own(tx, actor, 'topic', req.params.id);
      // The database refuses it too; here the answer can name the ordinance.
      if (frame !== 'none' && (req.body.once || (req.body.months ?? 0) > 12)) {
        throw new Problem(422, 'interval-above-statute', 'Hier sind höchstens zwölf Monate erlaubt.', undefined, { errors: [{ field: 'months', message: `${catalogueRow(frame)!.source} verlangt die Unterweisung mindestens einmal im Jahr.` }] });
      }
      assertEnacted(req.body);
      return addInterval(tx, actor, { topicId: req.params.id }, req.body);
    });
    reply.status(201);
    // Whoever may not read the records learns how many entries change, not whose.
    return can(actor, 'records', 'read') ? result : { ...result, changes: result.changes.map((c, i) => ({ ...c, key: String(i), who: null })) };
  });
};
