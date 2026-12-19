// Garante TypeScript ÚNICO (7.x da raiz) em todos os arquivos reais:
// manifests, package-lock.json e imports de código.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('(a) só o package.json da raiz declara typescript (workspaces não)', () => {
	const manifests = [
		'package.json',
		'apps/web/package.json',
		'apps/bot/package.json',
		'apps/api-limiter/package.json',
		'packages/core/package.json',
	];
	for (const m of manifests) {
		const pkg = JSON.parse(read(m));
		const declared = pkg.dependencies?.typescript ?? pkg.devDependencies?.typescript;
		if (m === 'package.json') {
			assert.ok(declared, 'a raiz deve declarar typescript');
		} else {
			assert.equal(declared, undefined, `${m} não deve declarar typescript (usa o da raiz)`);
		}
	}
});

test('(b) package-lock.json tem UMA entrada do typescript, 7.x, na raiz', () => {
	const lock = JSON.parse(read('package-lock.json'));
	const tsEntries = Object.keys(lock.packages).filter((k) => /(^|\/)node_modules\/typescript$/.test(k));
	assert.deepEqual(tsEntries, ['node_modules/typescript'], `entradas aninhadas encontradas: ${tsEntries.join(', ')}`);
	const version = lock.packages['node_modules/typescript'].version;
	assert.match(version, /^7\./, `typescript no lock é ${version}, esperado 7.x`);
});

test('(c) nenhum arquivo .mjs/.ts de apps, packages ou scripts importa o pacote typescript', () => {
	const offenders = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === 'node_modules' || entry.name === 'dist') continue;
			const p = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(p);
			} else if (/\.(mjs|ts)$/.test(entry.name)) {
				const content = readFileSync(p, 'utf8');
				if (/(from\s+['"]typescript['"]|require\(['"]typescript['"]\)|import\(['"]typescript['"]\))/.test(content)) {
					offenders.push(p);
				}
			}
		}
	};
	for (const d of ['apps', 'packages', 'scripts']) walk(join(ROOT, d));
	assert.deepEqual(offenders, [], `imports de 'typescript' encontrados: ${offenders.join(', ')}`);
});
