import { writeFileSync } from 'node:fs';
import { folderPaper, openPaper, type FolderData } from './folder.ts';

/**
 * The process that opens stored papers (sandbox.ts starts it). It holds no key and no database, asks its parent for each
 * file, and is the first to go when the machine runs out of memory.
 */
export type Question = { open: { mimeType: string; bytes: Uint8Array } } | { folder: Omit<FolderData, 'sections'> & { sections: (Omit<FolderData['sections'][number], 'files'> & { files: Omit<FolderData['sections'][number]['files'][number], 'load'>[] })[] } } | { bytes: Uint8Array };
export type Answer = { ready: true } | { load: number } | { opens: boolean } | { pdf: Uint8Array; pages: number };

try {
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch { /* not Linux */ }
process.on('disconnect', () => process.exit());

const say = (a: Answer) => process.send!(a);
const bufferOf = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength);
let given: (bytes: Buffer) => void;

process.on('message', (q: Question) => {
  if ('bytes' in q) return given(bufferOf(q.bytes));
  void (async () => {
    if ('open' in q) return say({ opens: !!(await openPaper(q.open.mimeType, bufferOf(q.open.bytes))) });
    const load = (no: number) => new Promise<Buffer>((resolve) => { given = resolve; say({ load: no }); });
    say(await folderPaper({ ...q.folder, sections: q.folder.sections.map((s) => ({ ...s, files: s.files.map((f) => ({ ...f, load: () => load(f.no) })) })) }));
  })();
});
say({ ready: true });
