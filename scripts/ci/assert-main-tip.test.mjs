// Testes do assert-main-tip.mjs contra repositórios git REAIS: um bare como
// origin e clones de trabalho. Nada de mock do git.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'assert-main-tip.mjs');

function sh(repo, ...args) {
	return spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
}

function commitAll(repo, message) {
	writeFileSync(join(repo, `arquivo-${Date.now()}-${Math.random()}.txt`), `${message}\n`);
	sh(repo, 'add', '-A');
	sh(repo, 'commit', '-m', message);
}

// Par bare (origin) + clone de trabalho, com um commit na main já empurrado.
function initOrigin() {
	const base = mkdtempSync(join(tmpdir(), 'main-tip-'));
	const bare = join(base, 'origin.git');
	const work = join(base, 'work');
	sh(base, 'init', '--bare', '-b', 'main', 'origin.git');
	sh(base, 'clone', 'origin.git', 'work');
	sh(work, 'config', 'user.email', 'teste@exemplo.invalid');
	sh(work, 'config', 'user.name', 'Teste');
	commitAll(work, 'base');
	sh(work, 'push', '-q', 'origin', 'main');
	return { base, bare, work };
}

function runScript(cwd, expectedSha) {
	return spawnSync(process.execPath, [SCRIPT], {
		cwd,
		encoding: 'utf8',
		env: { ...process.env, EXPECTED_SHA: expectedSha },
	});
}

function tipOf(repo) {
	const r = sh(repo, 'rev-parse', 'HEAD');
	assert.equal(r.status, 0, `git rev-parse em ${repo}`);
	return r.stdout.trim();
}

test('tip igual => sai 0', () => {
	const { base, work } = initOrigin();
	try {
		const tip = tipOf(work);
		const child = runScript(work, tip);
		assert.equal(child.status, 0, child.stderr);
		assert.match(child.stdout, /main confere/);
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

test('origin avançou um commit => sai 1 e a mensagem contém o sha7 novo', () => {
	const { base, bare, work } = initOrigin();
	try {
		// outro clone avança a origin; o work fica para trás
		const ahead = join(base, 'ahead');
		sh(base, 'clone', '-q', 'origin.git', 'ahead');
		sh(ahead, 'config', 'user.email', 'teste@exemplo.invalid');
		sh(ahead, 'config', 'user.name', 'Teste');
		commitAll(ahead, 'avanço');
		sh(ahead, 'push', '-q', 'origin', 'main');

		const child = runScript(work, tipOf(work));
		assert.equal(child.status, 1, child.stdout);
		const newTip = tipOf(bare).slice(0, 7);
		assert.match(child.stderr, new RegExp(`main avançou para ${newTip}`));
		assert.match(child.stderr, /use workflow_dispatch \(both\)/);
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

test('origin inalcançável => sai 1 (fail-closed)', () => {
	const { base, work } = initOrigin();
	try {
		sh(work, 'remote', 'set-url', 'origin', join(base, 'nao-existe.git'));
		const child = runScript(work, tipOf(work));
		assert.equal(child.status, 1, child.stdout);
		assert.match(child.stderr, /fail-closed/);
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

test('EXPECTED_SHA inválido => sai 1', () => {
	const { base, work } = initOrigin();
	try {
		const child = runScript(work, 'curto');
		assert.equal(child.status, 1);
		assert.match(child.stderr, /EXPECTED_SHA inválido/);
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

test('saída vazia do ls-remote (refs/heads/main inexistente) => sai 1', () => {
	const { base, work } = initOrigin();
	try {
		// renomeia a branch no bare: ls-remote deixa de devolver main
		sh(bareName(base), 'branch', '-m', 'main', 'principal');
		const child = runScript(work, tipOf(work));
		assert.equal(child.status, 1, child.stdout);
		assert.match(child.stderr, /resposta vazia/);
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

test('repositório com 300 branches/tags continua achando main', () => {
	const { base, bare, work } = initOrigin();
	try {
		const tip = tipOf(work);
		for (let i = 0; i < 300; i++) {
			sh(bare, 'update-ref', `refs/tags/tag${i}`, tip);
			sh(bare, 'update-ref', `refs/heads/b${i}`, tip);
		}
		const child = runScript(work, tip);
		assert.equal(child.status, 0, child.stderr);
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

function bareName(base) {
	return join(base, 'origin.git');
}
