// Testes do changed-workers.mjs contra repositórios git REAIS temporários.
// Cada teste cria um repo de verdade, faz commits e roda o script num processo
// filho com BEFORE/SHA no ambiente — nada de mock do git.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'changed-workers.mjs');

function sh(repo, ...args) {
	return execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
}

function initRepo() {
	const repo = mkdtempSync(join(tmpdir(), 'changed-workers-'));
	sh(repo, 'init', '-b', 'main');
	sh(repo, 'config', 'user.email', 'teste@exemplo.invalid');
	sh(repo, 'config', 'user.name', 'Teste');
	writeFileSync(join(repo, 'README.md'), '# base\n');
	sh(repo, 'add', '.');
	sh(repo, 'commit', '-m', 'base', '--quiet');
	return repo;
}

function commit(repo, files, message) {
	for (const [path, content] of Object.entries(files)) {
		const full = join(repo, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, content);
	}
	sh(repo, 'add', '-A', '--');
	sh(repo, 'commit', '-m', message, '--quiet');
}

function runScript(repo, before, sha, env = {}) {
	const out = execFileSync(process.execPath, [SCRIPT], {
		cwd: repo,
		encoding: 'utf8',
		env: { ...process.env, ...env, BEFORE: before ?? '', SHA: sha ?? '' },
	});
	return parse(out);
}

function parse(stdout) {
	const out = {};
	for (const line of stdout.trim().split('\n')) {
		const [key, value] = line.split('=');
		out[key] = value;
	}
	return out;
}

function head(repo) {
	return sh(repo, 'rev-parse', 'HEAD').trim();
}

function assertFlags(out, { bot, limiter, register }) {
	assert.equal(out.bot, String(bot), `bot: esperado ${bot}`);
	assert.equal(out.limiter, String(limiter), `limiter: esperado ${limiter}`);
	assert.equal(out.register_changed, String(register), `register_changed: esperado ${register}`);
}

test('só *.md em apps/bot => bot=false', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/bot/README.md': '# docs\n' }, 'docs');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: false, limiter: false, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('só *.md em apps/api-limiter => limiter=false', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/api-limiter/NOTAS.md': '# docs\n' }, 'docs');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: false, limiter: false, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('mudança em apps/bot/src => bot=true, limiter=false', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/bot/src/worker.ts': 'export {}\n' }, 'bot');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: true, limiter: false, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('só apps/api-limiter/src => limiter=true, bot=false', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/api-limiter/src/worker.ts': 'export {}\n' }, 'limiter');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: false, limiter: true, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('os dois Workers mudaram => ambos true', () => {
	const repo = initRepo();
	try {
		commit(repo, {
			'apps/bot/src/worker.ts': 'export {}\n',
			'apps/api-limiter/src/worker.ts': 'export {}\n',
		}, 'ambos');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: true, limiter: true, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('vários commits entre BEFORE e SHA, bot só muda no segundo => bot=true (rebase merge)', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/bot/src/worker.ts': 'v1\n' }, 'muda bot');
		commit(repo, { 'apps/web/outro.ts': 'x\n' }, 'muda web');
		commit(repo, { 'docs/nota.md': 'nota\n' }, 'muda docs');
		// BEFORE = 3 commits atrás; o bot só mudou no primeiro dos três
		const base = sh(repo, 'rev-parse', 'HEAD~3').trim();
		assertFlags(runScript(repo, base, head(repo)), {
			bot: true, limiter: false, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('BEFORE zerado (40 zeros) => ambos false e aviso em stderr', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/bot/src/worker.ts': 'x\n' }, 'muda bot');
		const child = spawnSync(process.execPath, [SCRIPT], {
			cwd: repo,
			encoding: 'utf8',
			env: { ...process.env, BEFORE: '0'.repeat(40), SHA: head(repo) },
		});
		assert.match(child.stderr, /base desconhecida: use workflow_dispatch/);
		// detalhe prova que o caso zerado é tratado ANTES de consultar o git
		assert.match(child.stderr, /motivo: BEFORE zerado ou vazio/);
		assertFlags(parse(child.stdout), { bot: false, limiter: false, register: false });
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('BEFORE inexistente no clone => ambos false e aviso em stderr', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/bot/src/worker.ts': 'x\n' }, 'muda bot');
		const child = spawnSync(process.execPath, [SCRIPT], {
			cwd: repo,
			encoding: 'utf8',
			env: { ...process.env, BEFORE: 'f'.repeat(40), SHA: head(repo) },
		});
		assert.match(child.stderr, /base desconhecida: use workflow_dispatch/);
		assert.match(child.stderr, /motivo: BEFORE não existe no clone/);
		assertFlags(parse(child.stdout), { bot: false, limiter: false, register: false });
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('mudança em apps/bot/scripts/register-commands.mjs => register_changed=true', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/bot/scripts/register-commands.mjs': '// x\n' }, 'register');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: true, limiter: false, register: true,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('nomes de arquivo com espaços e acentos', () => {
	const repo = initRepo();
	try {
		commit(repo, { 'apps/bot/src/canção com espaço.ts': 'x\n' }, 'acento');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: true, limiter: false, register: false,
		});
		// e a variante *.md com espaços/acentos não conta
		commit(repo, { 'apps/bot/notas de release.md': '# x\n' }, 'md acento');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: false, limiter: false, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('diff grande (300 arquivos) sem estourar', () => {
	const repo = initRepo();
	try {
		const files = {};
		for (let i = 0; i < 300; i++) {
			files[`apps/api-limiter/src/gen${i}.ts`] = `export const x${i} = ${i};\n`;
		}
		commit(repo, files, 'grande');
		assertFlags(runScript(repo, sh(repo, 'rev-parse', 'HEAD~1').trim(), head(repo)), {
			bot: false, limiter: true, register: false,
		});
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
});

test('SHA inválido => erro claro (o workflow nunca chama sem SHA)', () => {
	const repo = initRepo();
	assert.throws(
		() => execFileSync(process.execPath, [SCRIPT], {
			cwd: repo, encoding: 'utf8',
			env: { ...process.env, BEFORE: '', SHA: 'curto' },
		}),
	);
	rmSync(repo, { recursive: true, force: true });
});
