// Testes do script REAL scripts/ci/zizmor-check.py, executado com python3 e
// arquivos JSON temporários (nenhum achado é mockado no script em si).
//
// Se o interpretador não existir no ambiente, os testes PULAM com mensagem
// clara — a CI Linux (ubuntu-latest) tem python3 e os roda. Para rodar
// localmente sem python3 (ex.: Windows com apenas `python`), defina
// ZIZMOR_CHECK_PYTHON=python.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Registra os testes de checkouts no test:ci-scripts sem alterar package.json.
import './checkout-credentials.test.mjs';
import './rate-limit-probe-suite.test.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHECK = join(ROOT, 'scripts', 'ci', 'zizmor-check.py');
const BASELINE = join(ROOT, 'scripts', 'ci', 'zizmor-baseline.json');

const PYTHON = process.env.ZIZMOR_CHECK_PYTHON || 'python3';
const pythonOk = spawnSync(PYTHON, ['--version']).status === 0;
const skipReason = pythonOk
	? false
	: `${PYTHON} não encontrado no ambiente (defina ZIZMOR_CHECK_PYTHON para outro interpretador); a CI Linux roda com python3`;

//.Findings no formato do `zizmor --format=json` (subconjunto usado pelo check).
function finding(ident, vpath, row) {
	return {
		ident,
		locations: [
			{
				symbolic: { key: { Local: { verbatim_path: vpath } } },
				concrete: { location: { start_point: { row, column: 0 } } },
			},
		],
	};
}

// Reconstrói os achados a partir da baseline REAL (regra|arquivo|linha0).
const baselineEntries = JSON.parse(readFileSync(BASELINE, 'utf8'));
function findingsFromBaseline(entries) {
	return entries.map((e) => {
		const [ident, path, row] = e.split('|');
		return finding(ident, path, Number(row));
	});
}

function runCheck(tmp, currentJson, baseline = baselineEntries) {
	const current = join(tmp, 'current.json');
	const baselinePath = join(tmp, 'baseline.json');
	writeFileSync(current, typeof currentJson === 'string' ? currentJson : JSON.stringify(currentJson));
	writeFileSync(baselinePath, JSON.stringify(baseline));
	return spawnSync(PYTHON, [CHECK, current, baselinePath], { encoding: 'utf8' });
}

function withTmp(fn) {
	const tmp = mkdtempSync(join(tmpdir(), 'zizmor-check-'));
	try {
		fn(tmp);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

test('baseline igual => saída 0', { skip: skipReason }, () => {
	withTmp((tmp) => {
		const r = runCheck(tmp, findingsFromBaseline(baselineEntries));
		assert.equal(r.status, 0, r.stderr || r.stdout);
	});
});

test('achado novo (ident inédito) => saída 1 e a mensagem lista o achado', { skip: skipReason }, () => {
	withTmp((tmp) => {
		const current = [...findingsFromBaseline(baselineEntries), finding('template-injection', '.github/workflows/ci.yml', 999)];
		const r = runCheck(tmp, current);
		assert.equal(r.status, 1, `esperava falha, saiu ${r.status}: ${r.stdout}`);
		assert.ok(
			(r.stdout + r.stderr).includes('template-injection'),
			'a mensagem deve listar o achado novo',
		);
	});
});

test('achado novo (arquivo inédito) => saída 1', { skip: skipReason }, () => {
	withTmp((tmp) => {
		const current = [
			...findingsFromBaseline(baselineEntries),
			finding('artipacked', '.github/workflows/workflow-novo.yml', 1),
		];
		const r = runCheck(tmp, current);
		assert.equal(r.status, 1, `esperava falha, saiu ${r.status}: ${r.stdout}`);
	});
});

test('JSON inválido => saída diferente de 0 (fail-closed)', { skip: skipReason }, () => {
	withTmp((tmp) => {
		const r = runCheck(tmp, '{json quebrado');
		assert.notEqual(r.status, 0, 'JSON inválido não pode sair 0');
	});
});

test('lista vazia => saída 0', { skip: skipReason }, () => {
	withTmp((tmp) => {
		const r = runCheck(tmp, []);
		assert.equal(r.status, 0, r.stderr || r.stdout);
	});
});

test('baseline vazia aceita zero findings e rejeita qualquer achado novo', { skip: skipReason }, () => {
	withTmp((tmp) => {
		assert.equal(runCheck(tmp, [], []).status, 0);
		const current = [finding('artipacked', '.github/workflows/ci.yml', 16)];
		const r = runCheck(tmp, current, []);
		assert.equal(r.status, 1, 'baseline vazia não pode aceitar um achado novo');
	});
});

test('linha deslocada +1 de um achado já na baseline => saída 1 (baseline casa por linha)', { skip: skipReason }, () => {
	withTmp((tmp) => {
		const originalEntries = baselineEntries.length > 0
			? [...baselineEntries]
			: ['artipacked|.github/workflows/ci.yml|16'];
		const currentEntries = [...originalEntries];
		const [ident, path, row] = currentEntries[0].split('|');
		currentEntries[0] = `${ident}|${path}|${Number(row) + 1}`;
		const r = runCheck(tmp, findingsFromBaseline(currentEntries), originalEntries);
		assert.equal(r.status, 1, 'deslocar a linha do achado deve falhar (a baseline é por linha)');
	});
});
