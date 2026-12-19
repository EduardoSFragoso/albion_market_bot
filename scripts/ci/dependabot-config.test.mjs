// Testes do .github/dependabot.yml contra o arquivo REAL do repositório.
//
// Limitação documentada: o repositório não tem parser YAML nas dependências
// (e o Dependabot não permite dependências novas só para teste), então o
// arquivo é verificado por leitura de texto normalizada (CRLF => LF), com
// asserções por regex/estrutura de linha. A validação contra o schema oficial
// do SchemaStore (dependabot-2.0.json) foi feita à mão na revisão deste PR e
// não pode entrar na CI sem adicionar dependência.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONFIG = join(ROOT, '.github', 'dependabot.yml');

// Entradas do dependabot.yml, na ordem do arquivo. Uma entrada começa em
// "  - package-ecosystem: <eco>" e vai até a próxima linha desse formato.
function parseEntries(text) {
	const lines = text.split('\n');
	const entries = [];
	let current = null;
	for (const line of lines) {
		const m = line.match(/^  - package-ecosystem: (\S+)$/);
		if (m) {
			current = { ecosystem: m[1], lines: [] };
			entries.push(current);
		} else if (current && /^    /.test(line)) {
			current.lines.push(line);
		}
	}
	return entries;
}

function entryField(entry, key) {
	const line = entry.lines.find((l) => l.startsWith(`    ${key}:`));
	if (!line) return undefined;
	return line.slice(`    ${key}:`.length).trim();
}

const raw = readFileSync(CONFIG, 'utf8').replace(/\r\n/g, '\n');
const entries = parseEntries(raw);

function findByEcosystemAndDir(ecosystem, dir) {
	return entries.filter((e) => e.ecosystem === ecosystem && entryField(e, 'directory') === dir);
}

test('existe entrada npm na raiz (/)', () => {
	assert.equal(findByEcosystemAndDir('npm', '/').length, 1, JSON.stringify(entries.map((e) => e.ecosystem)));
});

test('existe entrada npm em /desktop-client/frontend', () => {
	assert.equal(findByEcosystemAndDir('npm', '/desktop-client/frontend').length, 1);
});

test('existe entrada gomod em /desktop-client', () => {
	assert.equal(findByEcosystemAndDir('gomod', '/desktop-client').length, 1);
});

test('existe entrada github-actions na raiz (/)', () => {
	assert.equal(findByEcosystemAndDir('github-actions', '/').length, 1);
});

test('cada directory existe no disco, com o manifesto esperado', () => {
	for (const entry of entries) {
		const dir = entryField(entry, 'directory');
		const abs = join(ROOT, dir.replace(/^\//, ''));
		assert.ok(existsSync(abs), `diretório não existe: ${dir}`);

		if (entry.ecosystem === 'npm') {
			assert.ok(existsSync(join(abs, 'package.json')), `${dir} sem package.json`);
			assert.ok(
				existsSync(join(abs, 'package-lock.json')),
				`${dir} sem package-lock.json (Dependabot npm exige lockfile)`,
			);
		} else if (entry.ecosystem === 'gomod') {
			assert.ok(existsSync(join(abs, 'go.mod')), `${dir} sem go.mod`);
		}
	}
});

test('entradas de dependências têm open-pull-requests-limit >= 5', () => {
	for (const entry of entries) {
		if (entry.ecosystem === 'github-actions') continue;
		const limit = Number(entryField(entry, 'open-pull-requests-limit'));
		assert.ok(Number.isInteger(limit) && limit >= 5, `${entry.ecosystem} ${entryField(entry, 'directory')}: limite ${limit}`);
	}
});

test('github-actions continua agrupado em um único PR (patterns *)', () => {
	const entry = findByEcosystemAndDir('github-actions', '/')[0];
	assert.ok(entry, 'entrada github-actions ausente');
	assert.ok(
		entry.lines.some((l) => l.includes('patterns:') && l.includes('"*"')),
		'agrupamento único das actions sumiu (o CodeQL exige init/analyze na mesma versão — visto em #94)',
	);
});

test('Wails ignorado nas entradas gomod e npm do frontend (atualização deliberada)', () => {
	const gomod = findByEcosystemAndDir('gomod', '/desktop-client')[0];
	const frontend = findByEcosystemAndDir('npm', '/desktop-client/frontend')[0];
	assert.ok(gomod, 'entrada gomod ausente');
	assert.ok(frontend, 'entrada npm do frontend ausente');
	assert.ok(
		gomod.lines.some((l) => l.includes('dependency-name:') && l.includes('github.com/wailsapp/wails/v3')),
		'gomod sem ignore de github.com/wailsapp/wails/v3',
	);
	assert.ok(
		frontend.lines.some((l) => l.includes('dependency-name:') && l.includes('@wailsio/runtime')),
		'frontend sem ignore de @wailsio/runtime',
	);
});

test('nenhuma OUTRA dependência está ignorada; a entrada npm da raiz não ignora typescript', () => {
	const ignored = [];
	for (const entry of entries) {
		for (const l of entry.lines) {
			const m = l.match(/dependency-name:\s*["']?([^"'\s]+)["']?/);
			if (m) ignored.push({ eco: entry.ecosystem, dir: entryField(entry, 'directory'), name: m[1] });
		}
	}
	assert.deepEqual(
		ignored.map((i) => i.name).sort(),
		['@wailsio/runtime', 'github.com/wailsapp/wails/v3'].sort(),
		`apenas os dois do Wails podem ser ignorados: ${JSON.stringify(ignored)}`,
	);
	const root = findByEcosystemAndDir('npm', '/')[0];
	assert.ok(root, 'entrada npm da raiz ausente');
	assert.ok(!root.lines.some((l) => l.includes('typescript')), 'a entrada npm da raiz não pode ignorar typescript');
});
