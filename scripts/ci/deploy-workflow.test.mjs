// Testes de invariantes de segurança do .github/workflows/deploy-workers.yml.
//
// LIMITAÇÃO DOCUMENTADA: não há parser YAML nas dependências do repositório
// (nenhuma lib declarada em package.json), e o workflow não pode importar
// ferramenta nova sem registro no handoff. Então este teste lê o arquivo REAL
// e faz verificações estruturais por indentação/regex — não é um parser YAML
// completo, mas cobre os invariantes exigidos (gatilhos, permissões,
// environment, SHAs fixados, escopo dos segredos e ausência de interpolação
// de evento em run:).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKFLOW = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows', 'deploy-workers.yml');

const CHECKOUT_SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1'; // actions/checkout v7
const SETUP_NODE_SHA = '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce'; // actions/setup-node v7

const lines = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

// Bloco de um job: linhas do job de topo (indentação de 2 espaços) até o próximo.
function jobBlock(name) {
	const start = lines.findIndex((l) => l === `  ${name}:`);
	assert.notEqual(start, -1, `job ${name} existe no workflow`);
	let end = lines.length;
	for (let i = start + 1; i < lines.length; i++) {
		if (/^  [a-zA-Z-]+:/.test(lines[i])) {
			end = i;
			break;
		}
	}
	return lines.slice(start, end);
}

// Passos do bloco: cada "- " de 6 espaços abre um passo.
function steps(block) {
	const out = [];
	for (let i = 0; i < block.length; i++) {
		if (/^ {6}- /.test(block[i])) {
			let end = block.length;
			for (let j = i + 1; j < block.length; j++) {
				if (/^ {6}- /.test(block[j])) {
					end = j;
					break;
				}
			}
			out.push(block.slice(i, end));
		}
	}
	return out;
}

// Linhas DENTRO do run: de um passo (a linha do run: e o conteúdo do bloco
// multiline; env: do passo não faz parte).
function runLines(step) {
	const idx = step.findIndex((l) => /^\s*run:/.test(l));
	if (idx === -1) return [];
	const indent = step[idx].match(/^(\s*)/)[1].length;
	const out = [step[idx]];
	for (let i = idx + 1; i < step.length; i++) {
		if (step[i].trim() === '') {
			out.push(step[i]);
			continue;
		}
		if (step[i].match(/^(\s*)/)[1].length <= indent) break; // chave irmã ou novo passo
		out.push(step[i]);
	}
	return out;
}

function topLevelBlock(key) {
	const start = lines.findIndex((l) => l === `${key}:`);
	if (start === -1) return null;
	const out = [lines[start]];
	for (let i = start + 1; i < lines.length; i++) {
		if (/^[^ #]/.test(lines[i])) break; // próxima chave de topo
		out.push(lines[i]);
	}
	return out;
}

test('gatilhos: só push em main e workflow_dispatch; nunca pull_request(_target)', () => {
	const onBlock = topLevelBlock('on');
	assert.ok(onBlock, 'bloco on: existe');
	assert.ok(onBlock.some((l) => l === '  push:'), 'gatilho push');
	assert.ok(onBlock.some((l) => l.trim() === 'branches: [main]'), 'push limitado à main');
	assert.ok(onBlock.some((l) => l === '  workflow_dispatch:'), 'gatilho workflow_dispatch');
	for (const line of lines) {
		assert.doesNotMatch(line, /pull_request/, 'nenhuma menção a pull_request no arquivo');
	}
});

test('workflow_dispatch tem input worker (choice: bot, api-limiter, both)', () => {
	const onBlock = topLevelBlock('on');
	const text = onBlock.join('\n');
	assert.match(text, /worker:/);
	assert.match(text, /type: choice/);
	for (const opt of ['bot', 'api-limiter', 'both']) {
		assert.match(text, new RegExp(`^ {10}- ${opt}$`, 'm'), `opção ${opt}`);
	}
});

test('permissions do workflow: apenas contents: read', () => {
	const perms = topLevelBlock('permissions');
	assert.ok(perms, 'bloco permissions existe');
	const body = perms.slice(1).filter((l) => l.trim() !== '');
	assert.deepEqual(body, ['  contents: read']);
});

test('concurrency sem cancelamento', () => {
	const conc = topLevelBlock('concurrency');
	assert.ok(conc, 'bloco concurrency existe');
	assert.ok(conc.some((l) => l.trim() === 'group: deploy-workers'));
	assert.ok(conc.some((l) => l.trim() === 'cancel-in-progress: false'));
});

test('todas as uses: são checkout/setup-node fixados por SHA de 40 hex (os SHAs da ci.yml)', () => {
	const uses = lines.filter((l) => /^\s*-\s+uses:/.test(l));
	assert.ok(uses.length >= 3, 'há passos com uses:');
	for (const line of uses) {
		assert.match(line, /actions\/(checkout|setup-node)@/, `action conhecida: ${line.trim()}`);
		const sha = line.split('@')[1]?.trim().split(' ')[0] ?? '';
		assert.match(sha, /^[0-9a-f]{40}$/, `SHA de 40 hex: ${line.trim()}`);
		assert.ok(sha === CHECKOUT_SHA || sha === SETUP_NODE_SHA, `SHA exato da ci.yml: ${line.trim()}`);
	}
});

for (const job of ['deploy-limiter', 'deploy-bot']) {
	test(`job ${job}: environment production, timeout e segredos só no passo de deploy`, () => {
		const block = jobBlock(job);
		assert.ok(block.some((l) => l.trim() === 'environment: production'), `environment: production (${job})`);
		assert.ok(block.some((l) => /timeout-minutes: \d+/.test(l)), `timeout-minutes (${job})`);

		// cada segredo aparece exatamente uma vez e dentro de um passo "Deploy do ..."
		for (const secret of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
			const occurrences = steps(block).filter((s) => s.some((l) => l.includes(secret)));
			assert.equal(occurrences.length, 1, `${secret} aparece em exatamente 1 passo (${job})`);
			const step = occurrences[0];
			assert.match(step[0], /Deploy do/, `passo do ${secret} é o de deploy (${job})`);
			assert.ok(step.some((l) => l.includes('wrangler deploy')), `passo com ${secret} roda wrangler deploy (${job})`);
		}

		// nenhum run: menciona secrets (nenhum passo imprime o token)
		for (const step of steps(block)) {
			for (const line of runLines(step)) {
				assert.doesNotMatch(line, /secrets\./, `run: não referencia secrets (${job})`);
			}
		}
	});
}

test('nenhum run: interpola dados do evento (${{ ... }}) — só via env: do passo', () => {
	for (const job of ['changes', 'deploy-limiter', 'deploy-bot']) {
		for (const step of steps(jobBlock(job))) {
			for (const line of runLines(step)) {
				assert.doesNotMatch(line, /\$\{\{/, `run: sem interpolação (${job}): ${line.trim()}`);
			}
		}
	}
});

test('checkout do job changes usa fetch-depth: 0 e persist-credentials: false em todos os checkouts', () => {
	const changesBlock = jobBlock('changes');
	const checkouts = steps(changesBlock).filter((s) => s.some((l) => /^\s*-\s+uses: actions\/checkout/.test(l)));
	assert.equal(checkouts.length, 1);
	assert.ok(checkouts[0].some((l) => l.trim() === 'fetch-depth: 0'));
	for (const job of ['changes', 'deploy-limiter', 'deploy-bot']) {
		const block = jobBlock(job);
		for (const step of steps(block)) {
			if (step.some((l) => /^\s*-\s+uses: actions\/checkout/.test(l))) {
				assert.ok(
					step.some((l) => l.trim() === 'persist-credentials: false'),
					`checkout com persist-credentials: false (${job})`,
				);
			}
		}
	}
});

test('ordem: limitador antes do bot (deploy-bot precisa do deploy-limiter)', () => {
	const block = jobBlock('deploy-bot');
	const needsLine = block.find((l) => l.trim().startsWith('needs:'));
	assert.ok(needsLine, 'deploy-bot tem needs:');
	assert.match(needsLine, /changes/);
	assert.match(needsLine, /deploy-limiter/);
});

test('condição do deploy-bot: bot=true, main e limitador sem falha', () => {
	const block = jobBlock('deploy-bot');
	const ifLine = block.find((l) => l.trim().startsWith('if:'));
	assert.ok(ifLine, 'deploy-bot tem if:');
	assert.match(ifLine, /!cancelled\(\)/);
	assert.match(ifLine, /needs\.changes\.outputs\.bot == 'true'/);
	assert.match(ifLine, /github\.ref == 'refs\/heads\/main'/);
	assert.match(ifLine, /needs\.deploy-limiter\.result != 'failure'/);
});

test('guarda de run obsoleto: existe, vem antes do deploy, sem segredos e usa assert-main-tip.mjs', () => {
	for (const job of ['deploy-limiter', 'deploy-bot']) {
		const jobSteps = steps(jobBlock(job));
		const guard = jobSteps.filter((s) => s[0]?.includes('Guarda de run obsoleto'));
		assert.equal(guard.length, 1, `guarda existe exatamente 1x (${job})`);
		const deploys = jobSteps.filter((s) => /^ {6}- name: Deploy do/.test(s[0]));
		assert.equal(deploys.length, 1, `um passo de deploy (${job})`);
		assert.ok(
			jobSteps.indexOf(guard[0]) === jobSteps.indexOf(deploys[0]) - 1,
			`guarda IMEDIATAMENTE antes do deploy (${job})`,
		);
		assert.ok(
			guard[0].some((l) => l.includes('assert-main-tip.mjs')),
			`guarda roda assert-main-tip.mjs (${job})`,
		);
		assert.ok(
			guard[0].some((l) => l.trim() === 'EXPECTED_SHA: ${{ github.sha }}'),
			`guarda recebe EXPECTED_SHA via env (${job})`,
		);
		for (const line of guard[0]) {
			assert.doesNotMatch(line, /CLOUDFLARE_/, `guarda sem segredos (${job})`);
		}
	}
});

test('segredos só existem nos env: dos passos de deploy dos dois jobs (nunca no workflow inteiro)', () => {
	// Faixas de linha dos dois jobs de deploy (qualquer outra linha com
	// CLOUDFLARE_ — env do workflow, do job changes, comentário — falha aqui).
	function jobRange(name) {
		const start = lines.indexOf(`  ${name}:`);
		assert.notEqual(start, -1, `job ${name} existe`);
		let end = lines.length;
		for (let i = start + 1; i < lines.length; i++) {
			if (/^  [a-zA-Z-]+:/.test(lines[i])) {
				end = i;
				break;
			}
		}
		return [start, end];
	}
	const ranges = [jobRange('deploy-limiter'), jobRange('deploy-bot')];

	let occurrences = 0;
	for (let i = 0; i < lines.length; i++) {
		if (!lines[i].includes('CLOUDFLARE_')) continue;
		occurrences++;
		assert.ok(
			ranges.some(([s, e]) => i >= s && i < e),
			`segredo fora dos jobs de deploy (linha ${i + 1}): ${lines[i].trim()}`,
		);
		assert.match(lines[i], /secrets\.CLOUDFLARE_(API_TOKEN|ACCOUNT_ID)/);
	}
	// 2 jobs × 2 segredos; mais que isso significa env herdado (workflow/job nível)
	assert.equal(occurrences, 4, 'exatamente 4 linhas de segredo (2 por job de deploy)');

	const changesBlock = jobBlock('changes');
	for (const step of steps(changesBlock)) {
		for (const line of step) {
			assert.doesNotMatch(line, /CLOUDFLARE_/, 'job changes não toca segredos');
		}
	}
});
