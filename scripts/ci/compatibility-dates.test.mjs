import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const expected = 'compatibility_date = "2026-11-25"';
const files = [
  'apps/bot/wrangler.toml',
  'apps/web/wrangler.toml',
  'apps/api-limiter/wrangler.toml',
];

for (const file of files) {
  test(`compatibility_date ativo de ${file} é 2026-11-25`, async () => {
    const source = await readFile(path.join(root, file), 'utf8');
    const active = source.split(/\r?\n/).filter((line) => /^\s*compatibility_date\s*=/.test(line));
    assert.equal(active.length, 1, `${file} deve ter uma única linha ativa de compatibility_date`);
    assert.equal(active[0].trim(), expected, `${file} não pode usar comentário ou outra data`);
  });
}
