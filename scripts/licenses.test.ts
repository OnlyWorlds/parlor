/**
 * licenses.txt (scripts/licenses.mjs), read from a real build of this repository: the list is not empty,
 * holds what the Parlor is known to be made with, and the built page links to it.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';

const out = mkdtempSync(join(tmpdir(), 'licenses-'));
beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'production');
  await build({ logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
  vi.unstubAllEnvs();
}, 120_000);
afterAll(() => { rmSync(out, { recursive: true, force: true }); });

it('the build carries the licence of each package in it', () => {
  const text = readFileSync(join(out, 'licenses.txt'), 'utf8');
  const names = text.slice(0, text.indexOf('='.repeat(80))).split('\n').filter((l) => l.startsWith('  '));
  // a name in the list, and words of its own licence further down
  for (const [name, words] of [
    ['@onlyworlds/sdk', 'MIT License'],
    ['Material Symbols', 'Apache License'],
  ]) {
    expect(names.some((l) => l.startsWith(`  ${name} `)), name).toBe(true);
    expect(text, name).toContain(words);
  }
});

it('the built page links to it', () => {
  const files = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js') && f !== 'sw.js');
  const code = files.map((f) => readFileSync(join(out, f), 'utf8')).join('\n');
  expect(code).toMatch(/href[:=]\s*["'`]\/licenses\.txt["'`]/);
  expect(code).toContain('Licences of the code and fonts the Parlor uses');
});
