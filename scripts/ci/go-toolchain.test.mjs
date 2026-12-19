// Testes da toolchain do Go do desktop-client contra os ARQUIVOS REAIS:
// go.mod, todos os workflows e os docs de versão mínima.
//
// PISO: versão mínima exigida (deve acompanhar a diretiva `go` de
// desktop-client/go.mod). Subir quando o govulncheck exigir.
const PISO = [1, 27, 5];

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const GO_MOD = read('desktop-client/go.mod');

function parseVersion(s) {
	return s.split('.').map(Number);
}

function geq(a, b) {
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		const x = a[i] ?? 0;
		const y = b[i] ?? 0;
		if (x !== y) return x > y;
	}
	return true;
}

const goDirective = GO_MOD.match(/^go (\d+\.\d+(?:\.\d+)?)$/m);
assert.ok(goDirective, 'go.mod sem diretiva go');
const GO_VERSION = goDirective[1];

test('(a) diretiva go de desktop-client/go.mod é >= PISO', () => {
	assert.ok(
		geq(parseVersion(GO_VERSION), PISO),
		`go.mod tem go ${GO_VERSION}, piso exigido ${PISO.join('.')}`,
	);
});

test('(b) não existe linha toolchain mais antiga que go', () => {
	const toolchain = GO_MOD.match(/^toolchain go(\d+\.\d+(?:\.\d+)?)$/m);
	if (!toolchain) return; // AUSENTE é o estado esperado
	assert.ok(
		geq(parseVersion(toolchain[1]), parseVersion(GO_VERSION)),
		`toolchain go${toolchain[1]} é mais antiga que go ${GO_VERSION}`,
	);
});

test('(c) todo setup-go dos workflows usa go-version-file: desktop-client/go.mod; nenhum go-version: fixo', () => {
	// Linhas de comentário YAML são REMOVIDAS antes das asserções (o repo não
	// tem parser YAML nas dependências): uma chave que só aparece comentada
	// (# go-version-file: ...) NÃO conta como configurada — o setup-go ficaria
	// sem a chave e o Go cairia no default do runner.
	const semComentarios = (text) =>
		text
			.split('\n')
			.filter((l) => l.trim() && !l.trim().startsWith('#'))
			.join('\n');
	const dir = join(ROOT, '.github', 'workflows');
	const files = readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
	assert.ok(files.length > 0, 'nenhum workflow encontrado');
	let setupGoCount = 0;
	for (const file of files) {
		const text = semComentarios(read(join('.github', 'workflows', file)));
		assert.ok(
			!/(^|\n)\s+go-version:/.test(text),
			`${file} tem go-version: fixo (deve usar go-version-file)`,
		);
		// cada passo setup-go deve ter o go-version-file logo no bloco "with:"
		const steps = text.split(/(?=\n\s+- uses: actions\/setup-go@)/);
		for (const step of steps) {
			if (!step.includes('uses: actions/setup-go@')) continue;
			setupGoCount++;
			assert.ok(
				step.includes('go-version-file: desktop-client/go.mod'),
				`${file}: setup-go sem go-version-file: desktop-client/go.mod (chave comentada não conta)`,
			);
		}
	}
	assert.ok(setupGoCount > 0, 'nenhum setup-go encontrado nos workflows');
});

test('(d) a versão mínima citada nos docs é a mesma do go.mod', () => {
	for (const doc of ['desktop-client/README.md', 'desktop-client/docs/build-and-release.md']) {
		const text = read(doc);
		const m = text.match(/Go (\d+\.\d+\.\d+)/);
		assert.ok(m, `${doc} não cita versão mínima do Go`);
		assert.equal(m[1], GO_VERSION, `${doc} cita Go ${m[1]} mas go.mod diz ${GO_VERSION}`);
	}
});
