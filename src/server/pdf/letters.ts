import { Worker } from 'node:worker_threads';
import { Problem } from '../http/problem.ts';
import type { Letter } from './letter.ts';

export interface MergeInput { letter: Letter; postalCode: string; sortKey: string }

const LIMIT = { megabytes: 1024, seconds: 60 };
/** Organisations with a run under way or waiting. */
const busy = new Set<string>();
let queue: Promise<unknown> = Promise.resolve();

/**
 * Many letters as one PDF. Rendering takes seconds of pure computing, so it runs in a thread of its own and the server goes on
 * answering everybody else: one run at a time on the whole server, one per organisation in the queue.
 */
export async function lettersPdf(organizationId: string, letters: MergeInput[]): Promise<Buffer> {
  if (busy.has(organizationId)) throw new Problem(409, 'letters-running', 'Für Deine Organisation wird gerade ein Brief erstellt.', 'Warte, bis er fertig ist.');
  busy.add(organizationId);
  const run = queue.then(() => render(letters));
  queue = run.catch(() => undefined);
  return run.finally(() => busy.delete(organizationId));
}

function render(letters: MergeInput[]) {
  return new Promise<Buffer>((resolve, reject) => {
    const worker = new Worker(new URL('./letterWorker.ts', import.meta.url), { workerData: letters, resourceLimits: { maxOldGenerationSizeMb: LIMIT.megabytes } });
    const tooMuch = () => reject(new Problem(422, 'letters-too-long', 'Diese Briefe sind zusammen zu lang.', 'Kürz den Text, oder wähl weniger Personen aus.'));
    const timer = setTimeout(() => { tooMuch(); void worker.terminate(); }, LIMIT.seconds * 1000);
    worker.once('message', (pdf: Uint8Array) => resolve(Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength)))
      .once('error', (err: NodeJS.ErrnoException) => (err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? tooMuch() : reject(err)))
      .once('exit', (code) => { clearTimeout(timer); reject(new Error(`letter thread ended (${code})`)); });
  });
}
