// engines do Node na raiz devem estar consistentes com os setup-node de TODOS
// os workflows (Node 24 na CI) e com o texto do README.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

test('engines.node da raiz exige Node 24+ (CI usa 24; Node 22 cancela testes)', () => {
	const pkg = JSON.parse(read('package.json'));
	const engines = pkg.engines?.node;
	assert.ok(engines, 'package.json da raiz sem engines.node');
	assert.match(engines, /^>=\s*24(\.\d+)?$/, `engines.node deve ser ">=24" (faixa que a CI usa), recebido: ${engines}`);
});

test('todo setup-node dos workflows usa node-version: 24, consistente com engines', () => {
	const dir = join(ROOT, '.github', 'workflows');
	const files = readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
	let count = 0;
	for (const file of files) {
		// comentários removidos: chave só comentada não conta
		const text = read(join('.github', 'workflows', file))
			.split('\n')
			.filter((l) => l.trim() && !l.trim().startsWith('#'))
			.join('\n');
		const steps = text.split(/(?=\n\s+- uses: actions\/setup-node@)/);
		for (const step of steps) {
			if (!step.includes('uses: actions/setup-node@')) continue;
			count++;
			assert.ok(
				step.includes('node-version: 24'),
				`${file}: setup-node sem node-version: 24 (inconsistente com engines >=24)`,
			);
		}
	}
	assert.ok(count > 0, 'nenhum setup-node encontrado');
});

test('README.md cita Node 24 (alinhado com engines e CI)', () => {
	const readme = read('README.md');
	assert.match(readme, /Node 24/, 'README.md não cita Node 24');
	assert.ok(!/Node 20\+/.test(readme), 'README.md ainda cita "Node 20+"');
});

test('.node-version existe na raiz e em apps/web, com a mesma linha, coerente com engines e workflows', () => {
	const rootFile = read('.node-version');
	const webFile = read('apps/web/.node-version');
	assert.equal(rootFile, webFile, 'os dois .node-version devem ter o MESMO conteúdo');
	const lines = rootFile.split('\n').filter((l) => l.trim());
	assert.equal(lines.length, 1, '.node-version deve ter exatamente uma linha de versão');
	const major = lines[0].trim();

	const pkg = JSON.parse(read('package.json'));
	const enginesMajor = pkg.engines.node.match(/>=?\s*(\d+)/)?.[1];
	assert.equal(major, enginesMajor, `.node-version (${major}) difere do engines.node (${pkg.engines.node})`);

	// e é o mesmo major dos setup-node dos workflows (comentários ignorados)
	const dir = join(ROOT, '.github', 'workflows');
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))) {
		const text = read(join('.github', 'workflows', file))
			.split('\n')
			.filter((l) => l.trim() && !l.trim().startsWith('#'))
			.join('\n');
		for (const m of text.matchAll(/^\s+node-version:\s*(\d+)/gm)) {
			assert.equal(m[1], major, `${file}: node-version ${m[1]} difere do .node-version (${major})`);
		}
	}
});

test('não existe .nvmrc e nenhum workflow usa node-version-file', () => {
	assert.ok(!existsSync(join(ROOT, '.nvmrc')), '.nvmrc não deve existir');
	assert.ok(!existsSync(join(ROOT, 'apps', 'web', '.nvmrc')), 'apps/web/.nvmrc não deve existir');
	const dir = join(ROOT, '.github', 'workflows');
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))) {
		const text = read(join('.github', 'workflows', file))
			.split('\n')
			.filter((l) => l.trim() && !l.trim().startsWith('#'))
			.join('\n');
		assert.ok(!text.includes('node-version-file'), `${file} não pode usar node-version-file`);
	}
});
