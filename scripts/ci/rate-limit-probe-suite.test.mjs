import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

// Asserção de carga: valida o package.json real sem criar um novo teste na
// contagem. Assim a remoção da sonda da lista falha mesmo se os testes da sonda
// não forem executados pela lista.
assert.ok(
  pkg.scripts['test:ci-scripts']?.includes('scripts/ops/rate-limit-probe.test.mjs'),
  'test:ci-scripts deve incluir scripts/ops/rate-limit-probe.test.mjs',
);
assert.ok(
  pkg.scripts['test:ci-scripts']?.includes('scripts/ci/docs-hygiene.test.mjs'),
  'test:ci-scripts deve incluir scripts/ci/docs-hygiene.test.mjs',
);
