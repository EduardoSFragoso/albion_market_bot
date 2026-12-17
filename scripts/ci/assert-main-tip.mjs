// Guarda de run obsoleto: recusa publicar se o commit disparado (EXPECTED_SHA)
// não é mais a ponta da refs/heads/main no remoto.
//
// Por quê: o workflow usa concurrency "deploy-workers" sem cancelamento, e a
// doc do GitHub (Control the concurrency of workflows and jobs,
// https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-
// workflows-run/control-workflow-concurrency) garante que "Any existing
// pending job or workflow in the same concurrency group ... will be canceled
// and the new queued job or workflow will take its place" e que "Ordering is
// not guaranteed". Um run antigo aprovado tarde pode publicar código mais
// velho por cima do novo; cada run só enxerga o diff BEFORE..SHA do próprio
// push, então o run substituído perde a mudança dele. A aprovação no
// Environment não vê esse conflito — a guarda é o fail-closed daqui.
//
// Fail-closed: qualquer dúvida (EXPECTED_SHA inválido, remoto inalcançável,
// resposta vazia ou ambígua) sai 1 e o deploy NÃO acontece.
//
// Entrada: EXPECTED_SHA (variável de ambiente). O git é chamado via
// execFileSync com array de argumentos, nunca por shell.

import { execFileSync } from 'node:child_process';

const expected = process.env.EXPECTED_SHA ?? '';

function fail(message) {
	process.stderr.write(`${message}\n`);
	process.exit(1);
}

if (!/^[0-9a-f]{40}$/i.test(expected)) {
	fail(`EXPECTED_SHA inválido ou ausente: "${expected}"`);
}

let out;
try {
	out = execFileSync(
		'git',
		['ls-remote', 'origin', 'refs/heads/main'],
		{ cwd: process.cwd(), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
	);
} catch (err) {
	fail(`falha ao consultar o remoto (fail-closed): ${err.message.split('\n')[0]}`);
}

const lines = out.split('\n').filter((l) => l.trim() !== '');
if (lines.length === 0) {
	fail('resposta vazia do remoto para refs/heads/main (fail-closed)');
}
if (lines.length > 1) {
	fail(`resposta ambígua do remoto: ${lines.length} linhas (fail-closed)`);
}

const actual = lines[0].split('\t')[0].trim();
if (!/^[0-9a-f]{40}$/i.test(actual)) {
	fail(`remoto devolveu sha inválido: "${actual}" (fail-closed)`);
}

if (actual.toLowerCase() !== expected.toLowerCase()) {
	fail(`run obsoleto: main avançou para ${actual.slice(0, 7)}; use workflow_dispatch (both) para publicar o estado atual`);
}

console.log(`main confere: ${actual.slice(0, 7)} é a ponta; seguindo com o deploy`);
