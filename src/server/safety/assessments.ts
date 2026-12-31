import { sql } from 'kysely';
import type { z } from 'zod';
import type { UiLang } from '../../shared/lang.ts';
import { displayName } from '../../shared/persons.ts';
import type { Assessment, AssessmentRow, AssessmentVersion } from '../../shared/safety/assessments.ts';
import type { Measure, measureQuery } from '../../shared/safety/measures.ts';
import { measureStatus } from '../../shared/safety/status.ts';
import type { Db } from '../db.ts';
import { sha256Of } from '../files/store.ts';
import { versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import { msg } from '../lang/index.ts';
import type { Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { own, seesPeople } from './access.ts';
import { refusalOf } from './refusals.ts';
import { standingOf } from './standing.ts';

export const field = (type: string, title: string, name: string, message: string) => new Problem(422, type, title, undefined, { errors: [{ field: name, message }] });

/** Nothing left to do about measure `m`: it works, or another one has followed it up. */
const SETTLED = sql<boolean>`(m.effective is true or exists (select from measure n where n.replaces_id = m.id))`;

const measureRows = (db: Db, organizationId: string) => db.selectFrom('measure as m')
  .leftJoin('person as p', 'p.id', 'm.responsible_person_id').leftJoin('assessment as a', 'a.id', 'm.assessment_id').leftJoin('file as f', 'f.id', 'm.done_file_id')
  .selectAll('m').select(['a.title as assessment_title', 'f.name as file_name', 'p.kind', 'p.first_name', 'p.last_name', 'p.company_name', sql<string | null>`(select n.id from measure n where n.replaces_id = m.id)`.as('replaced_by')])
  .where('m.organization_id', '=', organizationId).orderBy('m.due_on').orderBy('m.id');

function measureOf(m: Awaited<ReturnType<ReturnType<typeof measureRows>['execute']>>[number], today: string): Measure {
  const s = measureStatus({ dueOn: m.due_on, doneOn: m.done_on, file: !!m.done_file_id, effective: m.effective, replaced: !!m.replaced_by }, today);
  return {
    id: m.id, assessmentId: m.assessment_id, assessmentTitle: m.assessment_title, hazardKey: m.hazard_key, replacesId: m.replaces_id, replacedById: m.replaced_by, text: m.text, level: m.level,
    responsiblePersonId: m.responsible_person_id, responsibleName: m.responsible_name ?? displayName({ kind: m.kind!, firstName: m.first_name, lastName: m.last_name, companyName: m.company_name }), responsibleHidden: false, dueOn: m.due_on,
    doneOn: m.done_on, doneFile: m.done_file_id ? { id: m.done_file_id, name: m.file_name! } : null, checkedOn: m.checked_on, checkedBy: m.checked_by, effective: m.effective, checkNote: m.check_note,
    state: s?.state ?? null, group: s?.group ?? null, version: versionOf(m.updated_at as Date),
  };
}

/** For somebody who may not see the staff, a measure says that one of them is named, not who. Every answer with measures passes here. */
export const measureFor = (actor: Actor, lang: UiLang) => (m: Measure): Measure => (seesPeople(actor) || !m.responsiblePersonId ? m : { ...m, responsiblePersonId: null, responsibleName: msg(lang, 'business.someone'), responsibleHidden: true });

export async function measureDto(db: Db, organizationId: string, id: string): Promise<Measure> {
  return measureOf(await measureRows(db, organizationId).where('m.id', '=', id).executeTakeFirstOrThrow(), await orgToday(db, organizationId));
}

export async function measureList(db: Db, organizationId: string, { cursor, limit, id, assessmentId, status }: z.output<typeof measureQuery>) {
  let q = measureRows(db, organizationId).limit(limit + 1);
  if (id) q = q.where('m.id', '=', id);
  else if (status !== 'all') q = q.where(status === 'done' ? SETTLED : sql<boolean>`not ${SETTLED}`);
  if (assessmentId) q = q.where('m.assessment_id', '=', assessmentId);
  if (cursor) {
    const [day, after] = cursor.split('_');
    q = q.where(sql<boolean>`(m.due_on, m.id) > (${day}::date, ${after}::uuid)`);
  }
  const [rows, today] = [await q.execute(), await orgToday(db, organizationId)];
  const items = rows.slice(0, limit).map((m) => measureOf(m, today));
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit ? `${last!.dueOn}_${last!.id}` : null };
}

/** Assessments in the list form; those that have ended come last. */
async function rowsOf(db: Db, organizationId: string, id?: string) {
  let q = db.selectFrom('assessment as a').selectAll('a').select([
    sql<AssessmentRow['activities']>`coalesce((select json_agg(json_build_object('id', x.id, 'name', x.name, 'released', exists (select from version_activity z where z.activity_id = x.id and z.version_id = (select v.id from assessment_version v where v.assessment_id = a.id and v.released_at is not null order by v.number desc limit 1))) order by x.name) from assessment_activity aa join activity x on x.id = aa.activity_id where aa.assessment_id = a.id), '[]')`.as('activities'),
    sql<number | null>`(select max(v.number) from assessment_version v where v.assessment_id = a.id and v.released_at is not null)`.as('released'),
    sql<boolean>`exists (select from assessment_version v where v.assessment_id = a.id and v.released_at is null)`.as('draft'),
    sql<number>`(select count(*)::int from measure m where m.assessment_id = a.id and not ${SETTLED})`.as('open_measures'),
  ]).where('a.organization_id', '=', organizationId);
  if (id) q = q.where('a.id', '=', id);
  const rows = await q.orderBy(sql`a.closed_on desc nulls first`).orderBy('a.title').orderBy('a.id').execute();
  const standing = new Map((await standingOf(db, organizationId, await orgToday(db, organizationId), { kinds: ['review'], assessmentId: id })).map((s) => [s.assessmentId, s]));
  return rows.map((a) => ({
    a,
    dto: { id: a.id, title: a.title, activities: a.activities, reviewOn: a.review_on, closedOn: a.closed_on, released: a.released, draft: a.draft, openMeasures: a.open_measures, standing: standing.get(a.id) ?? null } satisfies AssessmentRow,
  }));
}
export const assessmentList = async (db: Db, organizationId: string): Promise<AssessmentRow[]> => (await rowsOf(db, organizationId)).map((r) => r.dto);

/** Everything the paper shows. Whoever releases names this sum, so nobody freezes what he has not seen. */
const checksumOf = (a: AssessmentRow, measures: Measure[], v: Omit<AssessmentVersion, 'checksum'>) => sha256Of(Buffer.from(JSON.stringify([
  a.title, a.activities.map((x) => x.name), v.origin, v.tool, v.file?.id, v.assessedOn, v.assessedBy, v.reason, v.hazards.map((h) => [h.key, h.source, h.description, h.needsAction]),
  measures.map((m) => [m.id, m.hazardKey, m.text, m.level, m.responsiblePersonId ?? m.responsibleName, m.dueOn, m.doneOn, m.doneFile?.id, m.checkedOn, m.checkedBy, m.effective, m.checkNote]),
])));

/** An assessment with its versions and measures as the API shows it (design.md §3.5). */
export async function assessmentDto(db: Db, organizationId: string, id: string): Promise<Assessment> {
  const row = (await rowsOf(db, organizationId, id))[0];
  if (!row) throw notFound('Beurteilung');
  const today = await orgToday(db, organizationId);
  const versions = await db.selectFrom('assessment_version as v').leftJoin('file as f', 'f.id', 'v.file_id').selectAll('v').select('f.name as file_name').where('v.assessment_id', '=', id).orderBy('v.number', 'desc').execute();
  const hazards = await db.selectFrom('hazard as h').innerJoin('assessment_version as v', 'v.id', 'h.version_id').selectAll('h').where('v.assessment_id', '=', id).orderBy('h.position').execute();
  const measures = (await measureRows(db, organizationId).where('m.assessment_id', '=', id).execute()).map((m) => measureOf(m, today));
  const support = (await standingOf(db, organizationId, today, { kinds: ['support'] }))[0] ?? null;
  return {
    ...row.dto, deleteAfter: row.a.delete_after, measures, support, version: versionOf(row.a.updated_at as Date),
    versions: versions.map((v) => {
      const dto = {
        id: v.id, number: v.number, origin: v.origin, tool: v.tool, file: v.file_id ? { id: v.file_id, name: v.file_name! } : null, assessedOn: v.assessed_on, assessedBy: v.assessed_by, reason: v.reason,
        releasedAt: (v.released_at as Date | null)?.toISOString() ?? null, releasedBy: v.released_by_label, frozenSha256: v.frozen_sha256,
        hazards: hazards.filter((h) => h.version_id === v.id).map((h) => ({ key: h.key, source: h.source, description: h.description, needsAction: h.needs_action })), version: versionOf(v.updated_at as Date),
      };
      return { ...dto, checksum: v.released_at ? null : checksumOf(row.dto, measures, dto) };
    }),
  };
}

/** The assessment, locked, while it still applies. Every write to it or its draft starts here, so they wait for each other. */
export async function openAssessment(tx: Db, actor: Actor, id: string) {
  const a = await own(tx, actor, 'assessment', id, { lock: true });
  if (a.closed_on) throw new Problem(409, 'assessment-ended', 'Diese Beurteilung ist beendet.', 'Lege eine neue an.');
  return a;
}

export async function openDraft(tx: Db, actor: Actor, id: string) {
  await openAssessment(tx, actor, (await own(tx, actor, 'assessment_version', id)).assessment_id);
  const v = await own(tx, actor, 'assessment_version', id, { lock: true });
  if (v.released_at) throw refusalOf('version_frozen')!;
  return v;
}

/** Measures of a hazard that no version names any more stay with the assessment. */
export const releaseMeasures = (tx: Db, assessmentId: string) => tx.updateTable('measure').set({ hazard_key: null }).where('assessment_id', '=', assessmentId).where('hazard_key', 'is not', null)
  .where(sql<boolean>`not exists (select from hazard h join assessment_version v on v.id = h.version_id where v.assessment_id = measure.assessment_id and h.key = measure.hazard_key)`).execute();

/** What stands in the way of a release, asked before anything is frozen. */
export function assertReleasable(a: Assessment, v: AssessmentVersion, expected: string, reviewOn: string, today: string) {
  if (v.checksum !== expected) throw new Problem(409, 'draft-changed', 'Der Entwurf hat sich geändert.', 'Lade die Seite neu, und schau ihn noch einmal an.');
  if (reviewOn < today) throw field('review-past', 'Der Tag der nächsten Überprüfung ist schon vorbei.', 'reviewOn', 'Bitte einen Tag ab heute angeben.');
  const errors = [
    !v.assessedOn && { field: 'assessedOn', message: 'Bitte eintragen, wann beurteilt wurde.' },
    !v.assessedBy && { field: 'assessedBy', message: 'Bitte eintragen, wer beurteilt hat.' },
    v.origin === 'file' && !v.file && { field: 'fileId', message: 'Bitte die Datei ablegen.' },
    v.origin === 'own' && !v.hazards.length && { field: 'hazards', message: 'Bitte mindestens eine Gefährdung eintragen.' },
  ].filter((e) => !!e);
  if (errors.length) throw new Problem(422, 'version-released', 'Für die Freigabe fehlen Angaben.', undefined, { errors });
  const bare = v.hazards.filter((h) => h.needsAction && !a.measures.some((m) => m.hazardKey === h.key));
  if (bare.length) {
    const names = bare.map((h) => `„${h.description}“`).join(', ');
    throw new Problem(409, 'hazard-without-measure', 'Zu einer Gefährdung mit Handlungsbedarf fehlt die Maßnahme.', `Noch ohne Maßnahme: ${names}.`, { hazards: bare.map((h) => ({ key: h.key, description: h.description })) });
  }
}
