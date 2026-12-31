import { sql } from 'kysely';
import { addDays, addMonthsKeepDay, formatDate, periodEnd } from '../../shared/dates.ts';
import type { Db } from '../db.ts';
import { orgToday } from '../tenant.ts';

/** Data protection of the product's tables (design.md §1.3): the access report, what keeps a person from being anonymised, what goes and what stays. */

type Section = [string, Record<string, unknown>[]];

/** Sections of the Art. 15 report. Other participants are counted, a signed sheet is named: it carries other people's signatures. */
export async function safetySections(db: Db, organizationId: string, personId: string): Promise<Section[]> {
  const mine = { person_id: personId, organization_id: organizationId };
  const where = (alias: string) => sql<boolean>`${sql.ref(`${alias}.person_id`)} = ${mine.person_id} and ${sql.ref(`${alias}.organization_id`)} = ${mine.organization_id}`;
  return [
    ['Beschäftigung', await db.selectFrom('employment as e').select([sql<string>`case e.kind when 'owner' then 'Inhaber:in' else 'Beschäftigte:r' end`.as('Art'), 'e.starts_on as Beginn', 'e.ends_on as Ende']).where(where('e')).execute()],
    ['Tätigkeiten', await db.selectFrom('person_activity as pa').innerJoin('activity as a', 'a.id', 'pa.activity_id').select('a.name as Tätigkeit').where(where('pa')).orderBy('a.name').execute()],
    ['Eigene Themen', await db.selectFrom('person_topic as pt').innerJoin('topic as t', 't.id', 'pt.topic_id').select(['t.name as Thema', 'pt.undated as Ohne Tag übernommen']).where(where('pt')).orderBy('t.name').execute()],
    ['Unterweisungen und Bescheinigungen', await db.selectFrom('instruction_participant as p').innerJoin('instruction as i', 'i.id', 'p.instruction_id').leftJoin('file as f', 'f.id', 'i.sheet_file_id')
      .select(['i.held_on as Tag', 'i.held_precision as Genauigkeit', 'i.planned_for as Geplant für', sql<string>`(select string_agg(t.name, ', ' order by t.name) from instruction_topic it join topic t on t.id = it.topic_id where it.instruction_id = i.id)`.as('Themen'),
        'i.conducted_by as Durchgeführt von', 'p.present as Teilgenommen', 'p.signed as Unterschrift gesehen', 'f.name as Abgelegte Datei', sql<number>`(select count(*)::int - 1 from instruction_participant o where o.instruction_id = i.id)`.as('Weitere Personen')])
      .where(where('p')).orderBy('i.held_on').execute()],
    ['Benennungen', await db.selectFrom('appointment as a').select([
      sql<string>`case a.kind when 'physician' then 'Betriebsarzt' when 'safety_specialist' then 'Fachkraft für Arbeitssicherheit' when 'first_aider' then 'Ersthelfer:in' when 'fire_helper' then 'Brandschutzhelfer:in' else 'Übertragene Pflichten' end`.as('Aufgabe'),
      'a.starts_on as Von', 'a.ends_on as Bis', 'a.scope as Umfang']).where(where('a')).orderBy('a.starts_on').execute()],
    ['Maßnahmen', await db.selectFrom('measure as m').select(['m.text as Maßnahme', 'm.due_on as Fällig', 'm.done_on as Erledigt', 'm.checked_on as Wirksamkeit geprüft']).where('m.responsible_person_id', '=', personId).where('m.organization_id', '=', organizationId).orderBy('m.due_on').execute()],
  ];
}

/** Reasons of the product that keep a person from being anonymised today, each with the day it ends where there is one. */
export async function safetyBlockers(tx: Db, organizationId: string, personId: string): Promise<string[]> {
  const today = await orgToday(tx, organizationId);
  const out: string[] = [];
  const e = await tx.selectFrom('employment').select('ends_on').where('person_id', '=', personId).where('organization_id', '=', organizationId).executeTakeFirst();
  if (e && !e.ends_on) out.push('Die Person ist noch beschäftigt. Trage zuerst den Austritt ein.');
  else if (e && e.ends_on! >= today) out.push(`Die Person ist bis ${formatDate(e.ends_on)} beschäftigt.`);
  const appointments = await tx.selectFrom('appointment').select('ends_on').where('person_id', '=', personId).where('organization_id', '=', organizationId).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', today)])).execute();
  if (appointments.some((a) => !a.ends_on)) out.push('Die Person hat noch eine Aufgabe unter Betreuung und Benennungen. Trage zuerst deren Ende ein.');
  else if (appointments.length) out.push(`Die Person hat noch eine Aufgabe bis ${formatDate(appointments.map((a) => a.ends_on!).sort().at(-1))}.`);
  const measure = await tx.selectFrom('measure').select('due_on').where('responsible_person_id', '=', personId).where('organization_id', '=', organizationId).where('checked_on', 'is', null).orderBy('due_on').executeTakeFirst();
  if (measure) out.push(`Eine Maßnahme der Person ist noch offen, fällig am ${formatDate(measure.due_on)}.`);
  const planned = await tx.selectFrom('instruction_participant as p').innerJoin('instruction as i', 'i.id', 'p.instruction_id').select(['i.held_on', 'i.held_precision'])
    .where('p.person_id', '=', personId).where('p.organization_id', '=', organizationId).where('i.held_on', 'is not', null).orderBy('i.held_on', 'desc').limit(1).executeTakeFirst();
  if (planned) {
    const { keep } = await tx.selectFrom('safety_profile').select('keep_months as keep').where('organization_id', '=', organizationId).executeTakeFirst() ?? { keep: 36 };
    const until = addMonthsKeepDay(planned.held_precision === 'month' ? periodEnd(planned.held_on!, 1) : planned.held_on!, keep);
    if (until > today) out.push(`Ein Eintrag zu einer Unterweisung bleibt noch bis ${formatDate(addDays(until, -1))}. So lange bewahrt Dein Betrieb ihn auf (Einstellungen → Betrieb).`);
  }
  return out;
}

/** What stays after an anonymisation and still names the person, or may: on paper and in fields somebody typed a name into. */
export async function safetyRemains(tx: Db, organizationId: string, personId: string): Promise<string[]> {
  const p = await tx.selectFrom('person').select(['last_name', 'anonymised_at']).where('id', '=', personId).where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  const { rows: [r] } = await sql<{ sheets: number; typed: number; frozen: number }>`select
    (select count(distinct i.sheet_file_id)::int from instruction_participant x join instruction i on i.id = x.instruction_id where x.person_id = ${personId} and x.organization_id = ${organizationId} and i.sheet_file_id is not null) as sheets,
    (select count(*)::int from (
      select conducted_by as name from instruction where organization_id = ${organizationId} union all select inspector_name from inspection where organization_id = ${organizationId}
      union all select assessed_by from assessment_version where organization_id = ${organizationId} union all select checked_by from measure where organization_id = ${organizationId}) t
      where ${p.anonymised_at ? null : p.last_name}::text is not null and position(lower(${p.last_name}) in lower(t.name)) > 0) as typed,
    (select count(*)::int from assessment_version where organization_id = ${organizationId} and released_at is not null) as frozen`.execute(tx);
  const out: string[] = [];
  if (r!.sheets) out.push(`Abgelegte Listen und Bescheinigungen, auf denen die Person steht: ${r!.sheets}.`);
  if (r!.typed) out.push(`Einträge, in denen der Nachname als Text steht (wer unterwiesen, geprüft oder beurteilt hat): ${r!.typed}.`);
  if (r!.frozen) out.push(`Freigegebene Beurteilungen, die den Namen enthalten können: ${r!.frozen}.`);
  return out;
}

/** The part of an erasure in the product's tables. Lines of instructions stay with the emptied person, so the numbers of a record still fit its sheet. */
export async function eraseFromSafety(tx: Db, personId: string) {
  await tx.deleteFrom('person_topic').where('person_id', '=', personId).execute();
  await tx.deleteFrom('person_activity').where('person_id', '=', personId).execute();
  // A list somebody has read but not taken over may name the person in any cell; it can be read again.
  await tx.deleteFrom('import_run').where('state', '=', 'preview').where('organization_id', '=', (eb) => eb.selectFrom('person').select('organization_id').where('id', '=', personId)).execute();
  // Only its days would be left of the row.
  await tx.deleteFrom('employment').where('person_id', '=', personId).execute();
}

/** An import nobody finished goes after 14 days with its rows; the rows of a finished one are emptied at once (index.ts, hourly). */
export async function pruneImports(db: Db) {
  await db.deleteFrom('import_run').where('state', '=', 'preview').where(sql<boolean>`updated_at < now() - interval '14 days'`).execute();
}
