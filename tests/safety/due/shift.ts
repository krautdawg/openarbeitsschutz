import { PDFDocument } from 'pdf-lib';
import { sql } from 'kysely';
import type { Db } from '../../../src/server/db.ts';
import { putBlob } from '../../../src/server/files/store.ts';
import { addDays, addMonthsKeepDay } from '../../../src/shared/dates.ts';
import type { Example } from '../fixtures.ts';

/** A PDF that opens, with one line of text and as many pages as asked for. */
export async function realPdf(line: string, pages = 1) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595.28, 841.89]).drawText(`${line} ${i + 1}`, { x: 60, y: 700, size: 14 });
  return Buffer.from(await doc.save());
}

/** Gives every stored paper of the organisation a content that opens. The two-page one is the assessment. */
export async function realPapers(db: Db, x: Example) {
  for (const f of await db.selectFrom('file').select(['id', 'name']).where('organization_id', '=', x.organizationId).execute()) {
    const bytes = await realPdf(`Blatt ${f.id.slice(-8)}`, f.id === x.files.assessment ? 2 : 1);
    await db.updateTable('file').set({ sha256: await putBlob(bytes), size_bytes: bytes.length }).where('id', '=', f.id).execute();
  }
}

/**
 * Moves the worked example so that `today` stands where 15.03.2027 stands in design.md §8: same groups, same words. Some
 * rows are frozen by triggers, so they are off for this transaction (test databases only).
 */
export async function moveExample(db: Db, x: Example, today: string) {
  const m = (months: number, days = 0) => addDays(addMonthsKeepDay(today, months), days);
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await tx.updateTable('interval_rule').set({ valid_from: m(-26) }).where('organization_id', '=', x.organizationId).execute();
    for (const [key, held_on] of [['joerg', m(-12, -5)], ['ayla', m(-12)], ['azubis', m(-6, -15)], ['substances', m(-2)], ['firstAid', m(-24, 5)]] as const) await tx.updateTable('instruction').set({ held_on }).where('id', '=', x.instructions[key]).execute();
    await tx.updateTable('person').set({ birth_date: m(-201) }).where('id', '=', x.people.ben).execute();
    await tx.updateTable('employment').set({ starts_on: m(-6, -15) }).where('person_id', 'in', [x.people.ben, x.people.lena]).execute();
    await tx.updateTable('employment').set({ starts_on: m(0, 17) }).where('person_id', '=', x.people.marek).execute();
    for (const [key, done_on] of [['P1', `${m(-12).slice(0, 7)}-01`], ['P2', m(-18)], ['P3', m(-13)], ['P4', m(-4)], ['P5', m(-22)]] as const) await tx.updateTable('inspection').set({ done_on }).where('id', '=', x.inspections[key]).execute();
    await tx.updateTable('care_event').set({ held_on: m(-33) }).where('id', '=', x.careEvent).execute();
    await tx.updateTable('assessment').set({ review_on: m(0, -13) }).where('id', '=', x.assessment).execute();
    await tx.updateTable('assessment_version').set({ assessed_on: m(-12, -13), released_at: new Date(`${m(-12, -13)}T09:00:00Z`) }).where('id', '=', x.version).execute();
    await tx.updateTable('measure').set({ due_on: m(-2), done_on: m(0, -54) }).where('id', '=', x.measures.M1).execute();
    await tx.updateTable('measure').set({ due_on: m(0, 17) }).where('id', '=', x.measures.M2).execute();
    await tx.updateTable('measure').set({ due_on: m(-11), done_on: m(-11), checked_on: m(-10) }).where('id', '=', x.measures.M3).execute();
  });
}
