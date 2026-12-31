import { parentPort, workerData } from 'node:worker_threads';
import { mergeLetters, renderLetter } from './letter.ts';
import type { MergeInput } from './letters.ts';

/** The thread of letters.ts: renders every letter and answers with the one PDF. */
const out = [];
for (const l of workerData as MergeInput[]) out.push({ pdf: await renderLetter(l.letter), postalCode: l.postalCode, sortKey: l.sortKey });
parentPort!.postMessage(await mergeLetters(out));
