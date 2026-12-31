import type { Selectable } from 'kysely';
import type { FileModule } from '../../shared/safety/common.ts';
import type { Db, FileTable } from '../db.ts';
import { dropFile, putBlob } from '../files/store.ts';
import { notFound, Problem } from '../http/problem.ts';
import { assertCanAdd } from '../limits.ts';
import type { Actor } from '../policy.ts';

type FileRow = Selectable<FileTable>;

/** Every column that points at a paper. A test compares the list with the foreign keys, so no link can be forgotten. */
export const FILE_LINKS = [
  ['safety_profile', 'care_file_id'], ['care_event', 'file_id'], ['appointment', 'file_id'], ['instruction', 'sheet_file_id'], ['inspection', 'file_id'],
  ['assessment_version', 'file_id'], ['assessment_version', 'frozen_file_id'], ['measure', 'done_file_id'],
] as const;

const OFFICE = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

/** The type from the first bytes; the name and the browser's word do not count. null = not a kind of file the app takes. */
export function fileType(b: Buffer): string | null {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  // Office files are ZIP archives; the names of their parts stand in plain text. Macros stay out.
  if (b.readUInt32BE(0) === 0x504b0304 && b.includes('[Content_Types].xml') && !b.includes('vbaProject.bin')) return b.includes('word/document.xml') ? OFFICE.docx : b.includes('xl/workbook.xml') ? OFFICE.xlsx : null;
  return null;
}

/** Whether a JPEG says where it was taken: a GPS block in Exif, or its XMP form. */
export function hasPosition(b: Buffer): boolean {
  for (let at = 2; at + 4 <= b.length && b[at] === 0xff; ) {
    const marker = b[at + 1]!;
    // Fill bytes before a marker; from the start of the scan on, there is only the picture.
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xda || marker === 0xd9) return false;
    const part = b.subarray(at + 4, at + 2 + b.readUInt16BE(at + 2));
    if (marker === 0xe1 && (part.includes('GPSLatitude') || (part.subarray(0, 6).toString('latin1') === 'Exif\0\0' && exifHasGps(part.subarray(6))))) return true;
    at += 2 + b.readUInt16BE(at + 2);
  }
  return false;
}

function exifHasGps(t: Buffer) {
  if (t.length < 8) return false;
  const little = t.subarray(0, 2).toString('latin1') === 'II';
  const u16 = (o: number) => (little ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const start = little ? t.readUInt32LE(4) : t.readUInt32BE(4);
  if (start + 2 > t.length) return false;
  for (let i = 0, o = start + 2; i < u16(start) && o + 12 <= t.length; i++, o += 12) if (u16(o) === 0x8825) return true;
  return false;
}

/**
 * Stores an upload as `temporary`: it goes after seven days unless a record links it.
 * `made`: a paper of the app itself. It does not ask for the storage limit, a full storage must never stop a release.
 */
export async function storeUpload(tx: Db, actor: Actor, f: { module: FileModule; name: string; bytes: Buffer; made?: boolean }): Promise<FileRow> {
  const type = f.bytes.length > 8 ? fileType(f.bytes) : null;
  // Only an assessment can be a DOCX or XLSX from another tool (linkFile checks which record it is).
  if (!type || (f.module === 'records' && Object.values(OFFICE).includes(type))) throw new Problem(415, 'file-type', 'Diese Art von Datei geht hier nicht.', f.module === 'records' ? 'Möglich sind PDF, JPEG und PNG.' : 'Möglich sind PDF, JPEG und PNG, für eine Beurteilung auch DOCX und XLSX ohne Makros.');
  if (type === 'image/jpeg' && hasPosition(f.bytes)) throw new Problem(422, 'file-position', 'In diesem Foto steht, wo es aufgenommen wurde.', 'Lade es über die App hoch, sie entfernt den Ort. Oder entferne ihn vorher selbst.');
  if (!f.made) await assertCanAdd(tx, actor.organizationId, 'file', f.bytes.length);
  return tx.insertInto('file').values({
    organization_id: actor.organizationId, folder_id: null, person_id: null, purpose: f.module, sha256: await putBlob(f.bytes), size_bytes: f.bytes.length, mime_type: type, name: f.name.slice(0, 255),
    retention_class: 'temporary', retain_until: null, uploaded_by: actor.userId,
  }).returningAll().executeTakeFirstOrThrow();
}

/**
 * Before a record names a file: it is the organisation's, a paper of that module, and stays from now on. The row is locked,
 * so a parallel unlinkFile waits and then sees the new link. `office`: DOCX and XLSX too (assessments only).
 */
export async function linkFile(tx: Db, actor: Pick<Actor, 'organizationId'>, module: FileModule, fileId: string, opts: { office?: boolean } = {}): Promise<FileRow> {
  const f = await tx.selectFrom('file').selectAll().where('id', '=', fileId).where('organization_id', '=', actor.organizationId).where('purpose', '=', module).forUpdate().executeTakeFirst();
  if (!f) throw notFound('Datei');
  if (!opts.office && Object.values(OFFICE).includes(f.mime_type)) throw new Problem(415, 'file-type', 'Diese Art von Datei geht hier nicht.', 'Möglich sind PDF, JPEG und PNG.');
  if (f.retention_class === 'temporary') await tx.updateTable('file').set({ retention_class: 'document' }).where('id', '=', f.id).execute();
  return f;
}

/** After a record let go of a file: it goes when nothing names it any more. Says whether it went. */
export async function unlinkFile(tx: Db, organizationId: string, fileId: string | null): Promise<boolean> {
  if (!fileId) return false;
  const f = await tx.selectFrom('file').select('id').where('id', '=', fileId).where('organization_id', '=', organizationId).forUpdate().executeTakeFirst();
  if (!f) return false;
  for (const [table, column] of FILE_LINKS) {
    // Kysely cannot follow a list of table names; every pair in FILE_LINKS is a real column.
    if (await tx.selectFrom(table as 'care_event').select('organization_id').where(column as 'file_id', '=', fileId).limit(1).executeTakeFirst()) return false;
  }
  return dropFile(tx, fileId);
}
