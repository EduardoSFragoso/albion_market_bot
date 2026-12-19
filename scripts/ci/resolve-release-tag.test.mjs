// Testes do resolve-release-tag.mjs contra repositórios git REAIS temporários
// (bare como origin + clone de trabalho). Nada de mock do git.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'resolve-release-tag.mjs');

function sh(repo, ...args) {
	return spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
}

function commitAll(repo, message) {
	writeFileSync(join(repo, `arquivo-${Date.now()}-${Math.random()}.txt`), `${message}\n`);
	sh(repo, 'add', '-A');
	const r = sh(repo, 'commit', '-m', message);
	assert.equal(r.status, 0, r.stderr);
	return sh(repo, 'rev-parse', 'HEAD').stdout.trim();
}

// Par bare (origin) + clone de trabalho, com um commit na main já empurrado.
function initOrigin() {
	const base = mkdtempSync(join(tmpdir(), 'release-tag-'));
	const bare = join(base, 'origin.git');
	const work = join(base, 'work');
	sh(base, 'init', '--bare', '-b', 'main', 'origin.git');
	sh(base, 'clone', 'origin.git', 'work');
	sh(work, 'config', 'user.email', 'teste@exemplo.invalid');
	sh(work, 'config', 'user.name', 'Teste');
	const mainSha = commitAll(work, 'base');
	sh(work, 'push', '-q', 'origin', 'main');
	return { base, bare, work, mainSha };
}

function runScript(cwd, env) {
	const outFile = join(cwd, 'github-output.tmp');
	if (existsSync(outFile)) rmSync(outFile);
	const r = spawnSync(process.execPath, [SCRIPT], {
		cwd,
		encoding: 'utf8',
		env: { ...process.env, GITHUB_OUTPUT: outFile, ...env },
	});
	const output = existsSync(outFile) ? readFileSync(outFile, 'utf8') : '';
	return { ...r, output };
}

function withRepo(fn) {
	const ctx = initOrigin();
	try {
		fn(ctx);
	} finally {
		rmSync(ctx.base, { recursive: true, force: true });
	}
}

test('push de tag válida em commit de main => tag e version', () => {
	withRepo(({ work, mainSha }) => {
		sh(work, 'tag', 'desktop-v1.2.3', mainSha);
		sh(work, 'push', '-q', 'origin', 'desktop-v1.2.3');
		const r = runScript(work, { EVENT_NAME: 'push', REF_NAME: 'desktop-v1.2.3', SHA: mainSha, VERSION_INPUT: '' });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.output, /^tag=desktop-v1\.2\.3$/m);
		assert.match(r.output, /^version=1\.2\.3$/m);
	});
});

test('tags fora do padrão (desktop-v1.2 e desktop-v1.2.3-rc1) => erro', () => {
	withRepo(({ work, mainSha }) => {
		for (const ref of ['desktop-v1.2', 'desktop-v1.2.3-rc1']) {
			const r = runScript(work, { EVENT_NAME: 'push', REF_NAME: ref, SHA: mainSha, VERSION_INPUT: '' });
			assert.equal(r.status, 1, `${ref} deveria falhar`);
			assert.match(r.stderr, /tag de release inválida/);
		}
	});
});

test('commit que não é ancestral de main => erro', () => {
	withRepo(({ work, mainSha }) => {
		sh(work, 'checkout', '-q', '-b', 'side');
		const sideSha = commitAll(work, 'fora da main');
		assert.notEqual(sideSha, mainSha);
		const r = runScript(work, { EVENT_NAME: 'push', REF_NAME: 'desktop-v1.2.3', SHA: sideSha, VERSION_INPUT: '' });
		assert.equal(r.status, 1);
		assert.match(r.stderr, /ancestral de origin\/main/);
	});
});

test('dispatch fora de main => erro', () => {
	withRepo(({ work, mainSha }) => {
		const r = runScript(work, { EVENT_NAME: 'workflow_dispatch', REF_NAME: 'feature/x', SHA: mainSha, VERSION_INPUT: '1.2.3' });
		assert.equal(r.status, 1);
		assert.match(r.stderr, /só a partir de main/);
	});
});

test('dispatch com versão 1.2 ou v1.2.3 => erro', () => {
	withRepo(({ work, mainSha }) => {
		for (const v of ['1.2', 'v1.2.3']) {
			const r = runScript(work, { EVENT_NAME: 'workflow_dispatch', REF_NAME: 'main', SHA: mainSha, VERSION_INPUT: v });
			assert.equal(r.status, 1, `${v} deveria falhar`);
			assert.match(r.stderr, /versão inválida/);
		}
	});
});

test('dispatch com tag já existente em OUTRO commit => erro', () => {
	withRepo(({ work, mainSha }) => {
		sh(work, 'checkout', '-q', '-b', 'side');
		const otherSha = commitAll(work, 'outro commit');
		sh(work, 'tag', 'desktop-v1.2.3', otherSha);
		sh(work, 'push', '-q', 'origin', 'desktop-v1.2.3');
		sh(work, 'checkout', '-q', 'main');
		const r = runScript(work, { EVENT_NAME: 'workflow_dispatch', REF_NAME: 'main', SHA: mainSha, VERSION_INPUT: '1.2.3' });
		assert.equal(r.status, 1);
		assert.match(r.stderr, /já existe em outro commit/);
	});
});

test('dispatch com tag no MESMO commit => ok', () => {
	withRepo(({ work, mainSha }) => {
		sh(work, 'tag', 'desktop-v1.2.3', mainSha);
		sh(work, 'push', '-q', 'origin', 'desktop-v1.2.3');
		const r = runScript(work, { EVENT_NAME: 'workflow_dispatch', REF_NAME: 'main', SHA: mainSha, VERSION_INPUT: '1.2.3' });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.output, /^tag=desktop-v1\.2\.3$/m);
	});
});

test('entradas com espaços e quebras de linha são tratadas (trim na versão; ref suja => erro)', () => {
	withRepo(({ work, mainSha }) => {
		const ok = runScript(work, { EVENT_NAME: 'workflow_dispatch', REF_NAME: 'main', SHA: mainSha, VERSION_INPUT: '  1.2.3 \n' });
		assert.equal(ok.status, 0, ok.stderr);
		assert.match(ok.output, /^version=1\.2\.3$/m);
		const bad = runScript(work, { EVENT_NAME: 'push', REF_NAME: 'desktop-v1.2.3\n', SHA: mainSha, VERSION_INPUT: '' });
		assert.equal(bad.status, 1);
	});
});

test('origin inalcançável => erro (fail-closed)', () => {
	withRepo(({ work, mainSha }) => {
		sh(work, 'remote', 'set-url', 'origin', join(work, 'diretorio-inexistente.git'));
		const r = runScript(work, { EVENT_NAME: 'push', REF_NAME: 'desktop-v1.2.3', SHA: mainSha, VERSION_INPUT: '' });
		assert.equal(r.status, 1);
		assert.match(r.stderr, /origin inalcançável|fetch/);
	});
});

test('o script NÃO cria tag nem faz push', () => {
	withRepo(({ work, mainSha }) => {
		runScript(work, { EVENT_NAME: 'workflow_dispatch', REF_NAME: 'main', SHA: mainSha, VERSION_INPUT: '9.9.9' });
		const tags = sh(work, 'tag', '-l');
		assert.equal(tags.stdout.trim(), '', 'nenhuma tag local pode ser criada');
		const remote = sh(work, 'ls-remote', '--tags', 'origin');
		assert.ok(!remote.stdout.includes('9.9.9'), 'nenhuma tag pode ir ao remoto');
	});
});
