import { sql, type Selectable } from 'kysely';
import { addMonthsKeepDay } from '../../shared/dates.ts';
import { displayName } from '../../shared/persons.ts';
import { catalogueRow } from '../../shared/safety/catalogue.ts';
import type { EmployeeInput } from '../../shared/safety/employees.ts';
import type { IntervalInput, IntervalResult, IntervalRule } from '../../shared/safety/intervals.ts';
import { audit } from '../audit.ts';
import type { Database, Db, IntervalRuleTable } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { assertCanAdd } from '../limits.ts';
import { can, requirePermission, type Actor, type Module } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { ruleSource, standingOf, type Scope } from './standing.ts';

const NOUN = {
  person: 'Person', care_event: 'Eintrag', appointment: 'Benennung', activity: 'Tätigkeit', topic: 'Thema', instruction: 'Unterweisung', equipment: 'Gerät', inspection_plan: 'Prüfung', inspection: 'Prüfergebnis',
  import_run: 'Liste', assessment: 'Beurteilung', assessment_version: 'Fassung', measure: 'Maßnahme', app_user: 'Zugang',
} as const;
export type OwnTable = keyof typeof NOUN;

/**
 * A row of the caller's own organisation, 404 for every other id: the database does not check that a referenced id
 * belongs to the same organisation, so every id from a path or a body goes through here. `lock` takes the row for update.
 */
export async function own<T extends OwnTable>(tx: Db, actor: Pick<Actor, 'organizationId'>, table: T, id: string, opts: { lock?: boolean } = {}): Promise<Selectable<Database[T]>> {
  // Kysely cannot follow a table name that is a type parameter; every table in NOUN has id and organization_id.
  const q = tx.selectFrom(table as 'instruction').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId);
  const row = await (opts.lock ? q.forUpdate() : q).executeTakeFirst();
  if (!row) throw notFound(NOUN[table]);
  return row as unknown as Selectable<Database[T]>;
}

/** The same check for several ids at once, without reading the rows. */
export async function assertOwn(tx: Db, actor: Pick<Actor, 'organizationId'>, table: OwnTable, ids: readonly string[]) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return;
  const found = await tx.selectFrom(table as 'instruction').select('id').where('organization_id', '=', actor.organizationId).where('id', 'in', wanted).execute();
  if (found.length !== wanted.length) throw notFound(NOUN[table]);
}

/** Right first, then the row: whoever may not read the module gets 403, a foreign id 404. */
export async function openRow<T extends OwnTable>(db: Db, actor: Actor, table: T, id: string, module: Module, need: 'read' | 'write') {
  requirePermission(actor, module, need);
  return own(db, actor, table, id);
}

/** Whoever reads only the workplace learns that somebody of the staff is named, not who. */
export const seesPeople = (actor: Actor) => can(actor, 'persons', 'read') || can(actor, 'records', 'read');

const fieldError = (type: string, title: string, field: string, message: string) => new Problem(422, type, title, undefined, { errors: [{ field, message }] });

/** Something that happened cannot lie in the future; the database does not check it. */
export function assertHappened(day: string, today: string, field: string) {
  if (day > today) throw fieldError('future-day', 'Dieser Tag liegt noch vor uns.', field, 'Bitte einen Tag bis heute angeben.');
}

/** D13: a birth date is only kept while it can shorten a period, so only for somebody under 18. */
export function assertMinor(birthDate: string | null | undefined, today: string) {
  if (!birthDate) return;
  if (birthDate > today) assertHappened(birthDate, today, 'birthDate');
  if (addMonthsKeepDay(birthDate, 18 * 12) <= today) throw fieldError('birth-date-adult', 'Das Geburtsdatum brauchen wir nur bei Personen unter 18.', 'birthDate', 'Lass das Feld bei Erwachsenen leer.');
}

/** Still working here: no last day, or one that has not passed. */
export async function isEmployed(tx: Db, personId: string, today: string) {
  return !!(await tx.selectFrom('employment').select('person_id').where('person_id', '=', personId).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', today)])).executeTakeFirst());
}

/**
 * Takes a new person, or a contact who is there already, into the business. The route has checked `persons:write`; the
 * import (l3) uses it for every row.
 */
export async function createEmployee(tx: Db, actor: Actor, input: EmployeeInput): Promise<string> {
  await assertCanAdd(tx, actor.organizationId, 'employee');
  const today = await orgToday(tx, actor.organizationId);
  assertMinor(input.birthDate, today);
  await assertOwn(tx, actor, 'activity', input.activityIds);
  let id = input.personId;
  if (id) {
    const p = await own(tx, actor, 'person', id, { lock: true });
    if (p.anonymised_at) throw new Problem(409, 'anonymised', 'Diese Person ist anonymisiert.');
    if (p.status === 'archived') throw new Problem(409, 'archived', 'Diese Person ist archiviert.', 'Hol sie zuerst aus dem Archiv zurück.');
    if (p.kind !== 'natural') throw fieldError('person-kind', 'Eine Firma kann nicht beschäftigt sein.', 'personId', 'Bitte einen Menschen wählen.');
    if (await tx.selectFrom('employment').select('person_id').where('person_id', '=', id).executeTakeFirst()) throw new Problem(409, 'already-employed', 'Diese Person wird schon als Beschäftigte:r geführt.');
    if (input.birthDate) await tx.updateTable('person').set({ birth_date: input.birthDate, updated_at: new Date() }).where('id', '=', id).execute();
  } else {
    const p = await tx.insertInto('person').values({
      organization_id: actor.organizationId, kind: 'natural', first_name: input.firstName ?? null, last_name: input.lastName!, company_name: null, birth_date: input.birthDate, email: null, phone: null, street: null, postal_code: null, city: null, note: null,
    }).returning('id').executeTakeFirstOrThrow();
    id = p.id;
    await audit(tx, actor.organizationId, actor, { action: 'person.created', entityType: 'person', entityId: id, diff: { name: [null, displayName({ kind: 'natural', firstName: input.firstName, lastName: input.lastName })] } });
  }
  await tx.insertInto('employment').values({ person_id: id, organization_id: actor.organizationId, kind: input.kind, starts_on: input.startsOn }).execute();
  const activities = [...new Set(input.activityIds)];
  if (activities.length) await tx.insertInto('person_activity').values(activities.map((a) => ({ organization_id: actor.organizationId, person_id: id, activity_id: a }))).execute();
  await audit(tx, actor.organizationId, actor, { action: 'employee.created', entityType: 'employee', entityId: id, personId: id, diff: { kind: [null, input.kind], startsOn: [null, input.startsOn] } });
  return id;
}

export type IntervalSubject = { topicId: string } | { planId: string } | { support: true };

export const intervalDto = (r: Selectable<IntervalRuleTable>): IntervalRule => ({ ...ruleSource(r), id: r.id, readOn: r.read_on, catalogueId: r.catalogue_id });

/**
 * Adds a period that counts from `validFrom`, today or later. One for the same day is replaced: it never decided a day
 * that has passed. A row of the catalogue is copied with its source, so a later release changes nothing (D7).
 */
export async function insertInterval(tx: Db, actor: Actor, subject: IntervalSubject, input: Omit<IntervalInput, 'preview'>): Promise<Selectable<IntervalRuleTable>> {
  const today = await orgToday(tx, actor.organizationId);
  if (input.validFrom < today) throw fieldError('interval-past', 'Eine Frist gilt ab heute oder später.', 'validFrom', 'Was bisher galt, bleibt für die Vergangenheit stehen.');
  const topic = 'topicId' in subject ? await own(tx, actor, 'topic', subject.topicId, { lock: true }) : null;
  const plan = 'planId' in subject ? await own(tx, actor, 'inspection_plan', subject.planId, { lock: true }) : null;
  let set: Pick<IntervalInput, 'months' | 'once' | 'basis' | 'sourceLabel' | 'sourceUrl' | 'readOn' | 'reason'> = input;
  if (input.catalogueId) {
    const c = catalogueRow(input.catalogueId)!;
    const fits = topic ? (c.for === 'topic' ? c.frame === topic.frame && c.kind === topic.kind : c.for === 'owner_training' && topic.kind === 'qualification') : c.for === (plan ? 'plan' : 'support');
    if (!fits) throw fieldError('interval-catalogue', 'Dieser Wert gehört zu etwas anderem.', 'catalogueId', 'Bitte einen Wert wählen, der hier angeboten wird.');
    const profile = await tx.selectFrom('safety_profile').select('insurer').where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (c.insurer && c.insurer !== profile?.insurer) throw fieldError('interval-insurer', 'Dieser Wert kommt von einem anderen Unfallversicherungsträger.', 'catalogueId', 'Er gilt nur für dessen Betriebe. Frag bei Deinem nach, und trage seinen Wert mit Quelle ein.');
    if (c.model && !input.reason) throw fieldError('interval-model', 'Das ist nur ein Mustertext.', 'reason', 'Bitte eintragen, seit wann er bei Deinem Unfallversicherungsträger in Kraft ist.');
    set = { months: c.months, once: false, basis: c.basis, sourceLabel: c.source, sourceUrl: c.url, readOn: c.readOn, reason: input.reason };
  }
  let old = tx.deleteFrom('interval_rule').where('organization_id', '=', actor.organizationId).where('valid_from', '=', input.validFrom);
  old = old.where('topic_id', topic ? '=' : 'is', topic?.id ?? null).where('plan_id', plan ? '=' : 'is', plan?.id ?? null);
  const replaced = await old.returning('months').executeTakeFirst();
  const r = await tx.insertInto('interval_rule').values({
    organization_id: actor.organizationId, topic_id: topic?.id ?? null, plan_id: plan?.id ?? null, valid_from: input.validFrom, months: set.months ?? null, once: set.once ?? false, basis: set.basis!,
    source_label: set.sourceLabel ?? null, source_url: set.sourceUrl ?? null, read_on: set.readOn ?? null, catalogue_id: input.catalogueId ?? null, reason: set.reason ?? null, created_by: actor.userId,
  }).returningAll().executeTakeFirstOrThrow();
  await audit(tx, actor.organizationId, actor, {
    action: 'interval.added', entityType: plan ? 'inspection_plan' : topic ? 'topic' : 'business', entityId: plan?.id ?? topic?.id ?? actor.organizationId,
    diff: { months: [replaced?.months ?? null, r.months], validFrom: [null, r.valid_from], basis: [null, r.basis] },
  });
  return r;
}

/** insertInterval for a route: says which due days change on the day it takes effect. A preview takes everything back. */
export async function addInterval(tx: Db, actor: Actor, subject: IntervalSubject, input: IntervalInput): Promise<IntervalResult> {
  const scope: Scope = 'topicId' in subject ? { topicId: subject.topicId, kinds: ['instruction', 'qualification'] } : 'planId' in subject ? { planId: subject.planId, kinds: ['inspection'] } : { kinds: ['support'] };
  const { preview, ...rule } = input;
  await sql`savepoint add_interval`.execute(tx);
  const before = new Map((await standingOf(tx, actor.organizationId, rule.validFrom, scope)).map((r) => [r.key, r]));
  const added = await insertInterval(tx, actor, subject, rule);
  const after = await standingOf(tx, actor.organizationId, rule.validFrom, scope);
  if (preview) await sql`rollback to savepoint add_interval`.execute(tx);
  const short = (r: (typeof after)[number]) => ({ state: r.state, group: r.group, dueOn: r.dueOn });
  const changes = after.flatMap((r) => {
    const was = before.get(r.key)!;
    return was.state === r.state && was.dueOn === r.dueOn ? [] : [{ key: r.key, title: r.title, who: r.who, before: short(was), after: short(r) }];
  });
  return { rule: preview ? null : intervalDto(added), changes };
}
