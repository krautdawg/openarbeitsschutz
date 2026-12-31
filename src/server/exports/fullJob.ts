import { sql } from 'kysely';
import { BRAND } from '../../shared/brand.ts';
import { audit } from '../audit.ts';
import { fitsOnDisk, putBlobParts, replaceOlder } from '../files/store.ts';
import { JobError, type JobContext } from '../jobs/job.ts';
import { isAdmin } from '../policy.ts';
import { writeFullExport } from './full.ts';
import { erasuresSince, lockErasures } from '../gdpr/service.ts';

/** The full export as a job: written from one snapshot straight into the encrypted file store, kept 7 days or until the next one. */
export async function runFullExport({ db, job, actor, progress, owned }: JobContext) {
  if (!isAdmin(actor)) throw new JobError('Den Gesamtexport dürfen nur Admins starten. Die Rolle wurde inzwischen entzogen.');
  const { bytes } = await db.selectFrom('file').select(sql<string>`coalesce(sum(size_bytes), 0)`.as('bytes')).where('organization_id', '=', job.organization_id).where('purpose', '<>', 'export').executeTakeFirstOrThrow();
  if (!(await fitsOnDisk(Number(bytes)))) throw new JobError('Auf dem Server ist gerade zu wenig Speicherplatz für den Export. Versuch es später noch einmal, oder melde Dich bei der Betreuung der Installation.');
  const { sha, size, result: manifest } = await putBlobParts((write) => writeFullExport(db, job.organization_id, write, (share) => progress(share * 0.95, 'Daten und Dateien werden gesammelt')));
  const { f, clean } = await db.transaction().execute(async (tx) => {
    await owned(tx);
    // An erasure during the export would come back with it: same lock as anonymise, then compare the erasures the
    // snapshot saw with those committed now (counts, not timestamps: an erasure's time is its start, not its commit).
    await lockErasures(tx, job.organization_id);
    if (await erasuresSince(tx, job.organization_id, manifest.counts.erasure_log ?? 0)) throw new JobError('Während des Exports wurde eine Person anonymisiert. Starte den Export neu, damit sie darin nicht mehr vorkommt.');
    const f = await tx.insertInto('file').values({ organization_id: job.organization_id, folder_id: null, person_id: null, purpose: 'export', sha256: sha, size_bytes: size, mime_type: 'application/zip', name: `${BRAND.name}-Export-${manifest.exportedAt.slice(0, 10)}.zip`, retention_class: 'temporary', retain_until: null, uploaded_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
    await audit(tx, job.organization_id, actor, { action: 'export.full', entityType: 'file', entityId: f.id, diff: { counts: [null, manifest.counts], sha256: [null, sha] } });
    return { f, clean: await replaceOlder(tx, { id: f.id, organizationId: job.organization_id, purpose: 'export' }) };
  });
  await clean(db);
  return { fileId: f.id };
}
