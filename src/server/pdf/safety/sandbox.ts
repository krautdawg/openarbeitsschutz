import { fork, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FolderData } from './folder.ts';
import type { Answer, Question } from './paperChild.ts';

/**
 * Stored papers come from anybody, and a small PDF can unpack to more than the machine has. They are opened in a child
 * process that is killed when it takes too much memory or too long; the server and everybody else's work go on.
 */
const CHILD = fileURLToPath(new URL('./paperChild.ts', import.meta.url));
const OPEN = { megabytes: 768, seconds: 30 };
/** Every file of a folder again (FOLDER_MAX) and the folder itself, twice for a moment. The seconds count from file to file. */
const FOLDER = { megabytes: 1536, seconds: 120 };
type Limits = typeof OPEN;

/** The paper was too much for the child. Any other error means that the child itself did not work. */
export class PaperTooMuch extends Error {}

async function start(limits: Limits): Promise<ChildProcess> {
  const child = fork(CHILD, [], { execArgv: [`--max-old-space-size=${limits.megabytes}`], env: {}, serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  await new Promise<void>((resolve, reject) => child.once('message', () => resolve()).once('error', reject).once('exit', (code) => reject(new Error(`paper process ended at once (${code})`))));
  child.removeAllListeners();
  return child;
}

// shortcut: memory is only watched on Linux, where the image runs; use another reading when somebody serves from elsewhere.
function megabytesOf(child: ChildProcess) {
  try {
    return Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;
  } catch {
    return 0;
  }
}

/** One question and its answer; every file the child asks for comes from `load`. */
function ask(child: ChildProcess, question: Question, limits: Limits, load?: (no: number) => Promise<Buffer>): Promise<Answer> {
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout;
    const end = () => {
      clearTimeout(timer);
      clearInterval(watch);
      child.removeAllListeners();
    };
    const fail = (err: unknown) => {
      end();
      child.kill('SIGKILL');
      reject(err as Error);
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => fail(new PaperTooMuch('time')), limits.seconds * 1000);
    };
    const watch = setInterval(() => { if (megabytesOf(child) > limits.megabytes) fail(new PaperTooMuch('memory')); }, 20);
    child.on('error', fail).on('exit', (code, signal) => fail(code === 1 ? new Error('the paper process failed') : new PaperTooMuch(`ended with ${signal ?? code}`))).on('message', (a: Answer) => {
      wait();
      if ('load' in a) return void load!(a.load).then((bytes) => child.send({ bytes }), fail);
      end();
      resolve(a);
    });
    wait();
    child.send(question);
  });
}

/** One child stays for the next paper, because starting it takes longer than most papers; it goes after half a minute without work. */
let idle: { child: ChildProcess; timer: NodeJS.Timeout } | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** Whether openPaper can open it, one paper after the other. Throws only when the child does not start. */
export function paperOpens(mimeType: string, bytes: Buffer, limits: Limits = OPEN): Promise<boolean> {
  const turn = queue.then(async () => {
    clearTimeout(idle?.timer);
    const child = idle?.child.connected ? idle.child : await start(limits);
    idle = null;
    try {
      const a = await ask(child, { open: { mimeType, bytes } }, limits);
      child.unref();
      child.channel?.unref();
      idle = { child, timer: setTimeout(() => { child.kill(); idle = null; }, 30_000).unref() };
      return 'opens' in a && a.opens;
    } catch (err) {
      if (err instanceof PaperTooMuch) return false;
      throw err;
    }
  });
  queue = turn.catch(() => undefined);
  return turn;
}

/** folderPaper in a child of its own; `progress` hears how many of the files are in. */
export async function folderInChild(d: FolderData, progress: (share: number) => Promise<void>): Promise<{ pdf: Buffer; pages: number }> {
  const files = new Map(d.sections.flatMap((s) => s.files).map((f) => [f.no, f]));
  const bare = { ...d, sections: d.sections.map((s) => ({ key: s.key, title: s.title, note: s.note, tables: s.tables, files: s.files.map(({ load: _, ...f }) => f) })) };
  const child = await start(FOLDER);
  let done = 0;
  try {
    const a = await ask(child, { folder: { business: bare.business, day: bare.day, places: bare.places, sections: bare.sections, demo: bare.demo } }, FOLDER, async (no) => {
      await progress(done++ / files.size);
      return files.get(no)!.load();
    });
    if (!('pdf' in a)) throw new Error('the paper process answered something else');
    return { pdf: Buffer.from(a.pdf), pages: a.pages };
  } finally {
    child.kill();
  }
}
