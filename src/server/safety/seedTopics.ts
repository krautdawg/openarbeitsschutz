import { catalogueRow } from '../../shared/safety/catalogue.ts';
import type { TopicFrame, TopicKind } from '../../shared/safety/common.ts';
import type { Db } from '../db.ts';
import { orgToday } from '../tenant.ts';

/** Topics an organisation starts with (design.md §3.2). The first-aid course and the fire helper come without a period: insurers differ. */
const START: { name: string; kind: TopicKind; frame: TopicFrame; all?: true; signature?: true }[] = [
  { name: 'Allgemeine Unterweisung', kind: 'instruction', frame: 'workplace', all: true },
  { name: 'Arbeitsmittel', kind: 'instruction', frame: 'equipment' },
  { name: 'Gefahrstoffe', kind: 'instruction', frame: 'substances', signature: true },
  { name: 'Erste-Hilfe-Kurs', kind: 'qualification', frame: 'none' },
  { name: 'Brandschutzhelfer', kind: 'qualification', frame: 'none' },
];

/** Runs when the business is saved for the first time. A topic of the same name stays as it is. */
export async function seedTopics(tx: Db, organizationId: string): Promise<void> {
  const today = await orgToday(tx, organizationId);
  for (const t of START) {
    const row = await tx.insertInto('topic').values({ organization_id: organizationId, name: t.name, kind: t.kind, frame: t.frame, applies_to_all: t.all ?? false, needs_signature: t.signature ?? false })
      .onConflict((oc) => oc.constraint('topic_name_key').doNothing()).returning('id').executeTakeFirst();
    const c = catalogueRow(t.frame);
    if (row && c) await tx.insertInto('interval_rule').values({ organization_id: organizationId, topic_id: row.id, valid_from: today, months: c.months, basis: c.basis, source_label: c.source, source_url: c.url, read_on: c.readOn, catalogue_id: c.id }).execute();
  }
}
