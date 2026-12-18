// Testes de invariantes de segurança do .github/workflows/security-audit.yml
// contra o arquivo REAL.
//
// Limitação documentada: sem parser YAML nas dependências, o arquivo é lido
// como texto normalizado (CRLF => LF) e verificado por estrutura de linhas.
// Cuidado conhecido: comentários que citam "secrets" ou "environment" não são
// gatilho — as asserções olham apenas linhas de configuração (não comentadas).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW = join(ROOT, '.github', 'workflows', 'security-audit.yml');

const raw = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
const lines = raw.split('\n');
// Linhas de configuração (sem comentários, sem a linha de corte ---).
const config = lines.filter((l) => l.trim() && !l.trim().startsWith('#'));

// ---- gatilhos ----

test('gatilhos: schedule, workflow_dispatch e pull_request com paths; sem pull_request_target', () => {
	const triggers = lines.filter((l) => /^on:$|^  (schedule|workflow_dispatch|pull_request|pull_request_target):/.test(l));
	assert.ok(triggers.some((l) => l === 'on:'), 'bloco on: ausente');
	assert.ok(triggers.some((l) => l === '  schedule:'), 'schedule ausente');
	assert.ok(triggers.some((l) => l === '  workflow_dispatch:'), 'workflow_dispatch ausente');
	assert.ok(triggers.some((l) => l === '  pull_request:'), 'pull_request ausente');
	assert.ok(!triggers.some((l) => l === '  pull_request_target:'), 'pull_request_target PROIBIDO aqui');
	assert.ok(!config.includes('  push:'), 'push não deve disparar este workflow');
	// pull_request é restrito a paths (workflows e dependabot.yml)
	const prIdx = lines.findIndex((l) => l === '  pull_request:');
	const block = lines.slice(prIdx, prIdx + 6).join('\n');
	assert.match(block, /paths:/, 'pull_request sem filtro de paths');
	assert.match(block, /\.github\/workflows\/\*\*/);
	assert.match(block, /\.github\/dependabot\.yml/);
});

// ---- permissões e segredos ----

test('permissions do workflow = apenas contents: read', () => {
	const idx = config.findIndex((l) => l === 'permissions:');
	assert.notEqual(idx, -1, 'bloco permissions: ausente');
	const block = config.slice(idx, idx + 3).join('\n');
	assert.match(block, /contents: read/);
	const extra = block.match(/^\s{2}\w[\w-]*:.*$/gm)?.filter((l) => !l.includes('contents: read')) ?? [];
	assert.deepEqual(extra, [], `permissões além de contents: read: ${extra.join('; ')}`);
});

test('nenhum segredo e nenhum environment em linha de configuração', () => {
	const bad = config.filter((l) => /secrets\.|environment:/.test(l));
	assert.deepEqual(bad, [], `secrets/environment em: ${bad.join('; ')}`);
});

// ---- actions ----

const SHA_RE = /uses:\s*(\S+)@([0-9a-f]{40})(\s*#.*)?$/;
const ALLOWED_ACTIONS = ['actions/checkout', 'actions/setup-node', 'actions/setup-go'];
// SHAs exatamente iguais aos do ci.yml (fonte da verdade do repositório).
const ciRaw = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n');
const CI_SHAS = [...ciRaw.matchAll(new RegExp(SHA_RE.source, 'gm'))].map((m) => `${m[1]}@${m[2]}`);

test('toda uses: tem SHA de 40 hex e é checkout/setup-node/setup-go com o SHA do ci.yml', () => {
	const uses = config.filter((l) => l.includes('uses:'));
	assert.ok(uses.length > 0, 'nenhuma uses: encontrada');
	for (const line of uses) {
		const m = line.match(SHA_RE);
		assert.ok(m, `uses: sem SHA de 40 hex: ${line.trim()}`);
		assert.ok(
			ALLOWED_ACTIONS.some((a) => m[1] === a),
			`action de terceiros ou desconhecida: ${m[1]}`,
		);
		assert.ok(
			CI_SHAS.includes(`${m[1]}@${m[2]}`),
			`${m[1]}@${m[2].slice(0, 7)} difere do SHA fixado no ci.yml`,
		);
	}
});

// ---- jobs informativos não rodam em pull_request ----

// Blocos de job: de "  <nome>:" (2 espaços) até o próximo "  <nome>:".
function jobBlock(name) {
	const start = config.findIndex((l) => l === `  ${name}:`);
	assert.notEqual(start, -1, `job ${name} ausente`);
	let end = config.length;
	for (let i = start + 1; i < config.length; i++) {
		if (/^  \w[\w-]*:$/.test(config[i])) {
			end = i;
			break;
		}
	}
	return config.slice(start, end);
}

// Mesma divisão, mas no texto BRUTO (com commentaires e indentação de passos),
// para asserções de ordem e de conteúdo de passo.
function rawJobBlock(name) {
	const start = lines.findIndex((l) => l === `  ${name}:`);
	assert.notEqual(start, -1, `job ${name} ausente`);
	let end = lines.length;
	for (let i = start + 1; i < lines.length; i++) {
		if (/^  \w[\w-]*:$/.test(lines[i])) {
			end = i;
			break;
		}
	}
	return lines.slice(start, end);
}

function rawSteps(block) {
	const steps = [];
	let current = null;
	for (const line of block) {
		if (/^      - /.test(line)) {
			current = [line];
			steps.push(current);
		} else if (current) {
			current.push(line);
		}
	}
	return steps.map((s) => s.join('\n'));
}

for (const job of ['dependency-audit', 'go-vulncheck']) {
	test(`job ${job} não roda em pull_request`, () => {
		const block = jobBlock(job);
		assert.ok(
			block.some((l) => l.trim() === `if: github.event_name != 'pull_request'`),
			`job ${job} sem a condição que o exclui de pull_request`,
		);
	});
}

test('job workflows-lint roda também em pull_request (sem if que o exclua)', () => {
	const block = jobBlock('workflows-lint');
	assert.ok(!block.some((l) => l.trim().startsWith('if:')), 'workflows-lint não deveria ter if');
});

// ---- injeção de template em run ----

test('nenhum run: interpola dados do evento (${{ github.event)', () => {
	const bad = config.filter((l) => l.includes('run:') || /^        /.test(l)).filter((l) => l.includes('${{ github.event'));
	assert.deepEqual(bad, [], `${bad.length} linha(s) com \${{ github.event`);
});

// ---- versões fixas das ferramentas ----

test('actionlint, zizmor e govulncheck fixados, sem @latest nem @main', () => {
	assert.ok(raw.includes('actionlint@v1.7.7'), 'actionlint não fixado em v1.7.7');
	assert.ok(raw.includes('govulncheck@v1.1.4'), 'govulncheck não fixado em v1.1.4');
	// zizmor é fixado no requirements.txt (instalado com --require-hashes).
	const req = readFileSync(join(ROOT, 'scripts', 'ci', 'zizmor-requirements.txt'), 'utf8').replace(/\r\n/g, '\n');
	assert.match(req, /^zizmor==1\.33\.1\s*(\\|--hash=)/m, 'zizmor não fixado em 1.33.1 com hash no requirements.txt');
	assert.ok(raw.includes('--require-hashes'), 'pip sem --require-hashes');
	const bad = [...raw.matchAll(/@(latest|main)\b/g)];
	assert.deepEqual(bad, [], `referência não fixada: ${bad.map((m) => m[0]).join(', ')}`);
});

test('zizmor roda em modo offline', () => {
	assert.match(raw, /zizmor --offline/, 'zizmor sem --offline (faria rede)');
});

test('zizmor compara com a baseline versionada (falha só em achado novo)', () => {
	assert.match(raw, /zizmor --offline --format=json/, 'zizmor deve emitir JSON para o check');
	assert.match(raw, /zizmor-check\.py/, 'passo sem o script de comparação com a baseline');
	assert.ok(
		existsSync(join(ROOT, 'scripts', 'ci', 'zizmor-check.py')),
		'scripts/ci/zizmor-check.py ausente',
	);
	assert.ok(
		existsSync(join(ROOT, 'scripts', 'ci', 'zizmor-baseline.json')),
		'scripts/ci/zizmor-baseline.json ausente',
	);
});

test('workflows-lint: passo zizmor-check.py vem DEPOIS do passo zizmor, com os dois arquivos esperados', () => {
	const steps = rawSteps(rawJobBlock('workflows-lint'));
	const zIdx = steps.findIndex((s) => s.includes('zizmor --offline'));
	const cIdx = steps.findIndex((s) => s.includes('zizmor-check.py'));
	assert.notEqual(zIdx, -1, 'passo que roda o zizmor ausente');
	assert.notEqual(cIdx, -1, 'passo que roda o zizmor-check.py ausente');
	assert.ok(cIdx > zIdx, 'zizmor-check.py deve rodar DEPOIS do passo zizmor');
	assert.ok(steps[cIdx].includes('/tmp/zizmor-current.json'), 'check sem o JSON corrente');
	assert.ok(steps[cIdx].includes('scripts/ci/zizmor-baseline.json'), 'check sem a baseline');
});

test('dependency-audit: dois passos npm audit (raiz + frontend), ambos --audit-level=high, npm ci antes de cada um', () => {
	const steps = rawSteps(rawJobBlock('dependency-audit')).filter((s) => s.includes('npm audit'));
	assert.equal(steps.length, 2, `esperava 2 passos de npm audit, achou ${steps.length}`);
	const frontend = steps.filter((s) => s.includes('working-directory: desktop-client/frontend'));
	const root = steps.filter((s) => !s.includes('working-directory: desktop-client/frontend'));
	assert.equal(frontend.length, 1, 'falta o npm audit do frontend do desktop');
	assert.equal(root.length, 1, 'falta o npm audit da raiz');
	for (const s of steps) {
		assert.ok(s.includes('npm audit --audit-level=high'), 'npm audit sem --audit-level=high');
		assert.ok(
			s.indexOf('npm ci') !== -1 && s.indexOf('npm ci') < s.indexOf('npm audit'),
			'npm ci deve preceder o npm audit no mesmo passo',
		);
	}
});

test('todo checkout dos três jobs usa persist-credentials: false', () => {
	for (const job of ['workflows-lint', 'dependency-audit', 'go-vulncheck']) {
		const checkouts = rawSteps(rawJobBlock(job)).filter((s) => s.includes('uses: actions/checkout@'));
		assert.equal(checkouts.length, 1, `${job} deve ter exatamente 1 checkout`);
		assert.ok(
			checkouts[0].includes('persist-credentials: false'),
			`${job}: checkout sem persist-credentials: false`,
		);
	}
});

test('go-vulncheck usa go-version-file apontando para desktop-client/go.mod', () => {
	assert.ok(
		rawJobBlock('go-vulncheck').some((s) => s.includes('go-version-file: desktop-client/go.mod')),
		'go-vulncheck sem go-version-file: desktop-client/go.mod',
	);
});
