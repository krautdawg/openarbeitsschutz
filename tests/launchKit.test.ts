import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../src/shared/safety/catalogue.ts';
import { FORBIDDEN } from './safety/words.test.ts';

/** Files a product rewrites before it goes public (docs/BUILDING-A-PRODUCT.md, "Launch kit"). */
const ROOT = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const KIT = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/anleitung.md', 'docs/guide.md', 'docs/agents.md', 'docs/releases/v0.1.0.md', 'llms.txt', 'docs/grenzen-und-quellen.md', 'docs/muster-information-beschaeftigte.md', 'docs/muster-verarbeitungsverzeichnis.md', 'plugins/openarbeitsschutz/README.md', 'server.json', 'glama.json', '.claude-plugin/marketplace.json', '.github/ISSUE_TEMPLATE/config.yml', '.github/ISSUE_TEMPLATE/fehler.yml', '.github/ISSUE_TEMPLATE/wunsch.yml', '.github/ISSUE_TEMPLATE/frist-oder-liste.yml'];
// OWNER only in capitals: every marketplace.json has a key "owner".
const PLACEHOLDER = /\bOWNER\b|\b[Oo]pen[Aa]pp\b|\bTODO\b/;

describe('launch kit', () => {
  it.each(KIT)('%s: no placeholder of the chassis is left', (file) => {
    const left = read(file).split('\n').filter((l) => PLACEHOLDER.test(l));
    expect(left).toEqual([]);
  });

  // Subheads in bold that are no label of the app.
  const HEADS = ['und', 'and', 'Beschäftigte und Geräte', 'Employees and equipment', 'Nachweis', 'Proof'];
  it.each(['docs/anleitung.md', 'docs/guide.md'])('%s: every word in bold is a label and every quoted message a text of the app', (file) => {
    const text = (glob: string) => globSync(glob, { cwd: ROOT }).map(read).join('\n').replaceAll("\\'", "'");
    const labels = [...read(file).matchAll(/\*\*(.+?):?\*\*/g)].flatMap((m) => m[1]!.split(' → ')).filter((l) => !HEADS.includes(l));
    const shown = text('src/web/lang/catalog/**/*.ts') + text('src/shared/safety/status.ts') + text('migrations/1000_safety_access.sql');
    expect(labels.length).toBeGreaterThan(70);
    expect(labels.filter((l) => !shown.includes(`'${l}'`))).toEqual([]);
    const messages = [...read(file).matchAll(/^\| [„"](.+?)[“"] \|/gm)].map((m) => m[1]!);
    expect(messages.length).toBeGreaterThan(10);
    const texts = text('src/server/**/*.ts');
    expect(messages.filter((m) => !texts.includes(`'${m}'`))).toEqual([]);
  });

  it('names every stored interval with its source, and no promise', () => {
    const lines = read('docs/grenzen-und-quellen.md').split('\n');
    for (const r of CATALOGUE) expect(lines.find((l) => l.startsWith(`| ${r.label.de} |`) && l.includes(`[${r.source}](${r.url})`)), r.id).toContain(`| ${r.months} Monate`);
    for (const file of KIT) expect(read(file), file).not.toMatch(FORBIDDEN);
  });

  it('restores a backup without overwriting the newer list of erased people', () => {
    const dir = read('Dockerfile').match(/FILES_DIR=\/data\/(\S+)/)![1];
    expect(read('docs/operations.md')).toContain(`--exclude ./${dir}/erasure-log.jsonl -xzf`);
  });

  it('describes the MCP server for the registry', () => {
    const s = JSON.parse(read('server.json')) as { name: string; description: string; version: string; repository: { url: string }; remotes: { url: string }[] };
    expect(s.repository.url).toBe(`https://github.com/${s.name.replace('io.github.', '')}`);
    expect(s.description.length).toBeLessThanOrEqual(100);
    expect(s.version).toBe((JSON.parse(read('package.json')) as { version: string }).version);
    expect(s.remotes[0]!.url).toBe('https://{host}/mcp');
  });
});
