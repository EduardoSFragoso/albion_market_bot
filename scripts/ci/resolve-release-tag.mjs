// Resolve e valida a tag de release do desktop ANTES de qualquer build.
// Move para Node a lógica que era PowerShell no workflow. NÃO cria tag nem
// faz push — a tag é criada pelo `gh release create --target` no job publish.
//
// Entradas SEMPRE por variáveis de ambiente (nunca interpoladas em shell):
//   EVENT_NAME     github.event_name (push | workflow_dispatch)
//   REF_NAME       github.ref_name
//   SHA            github.sha
//   VERSION_INPUT  inputs.version (workflow_dispatch)
//   GITHUB_OUTPUT  arquivo de saída do step (fornecido pelo runner)
//
// Regras (idênticas às do PowerShell anterior):
//   - workflow_dispatch: só a partir de main; versão no formato X.Y.Z, sem
//     prefixo; se a tag já existir em OUTRO commit => erro; no mesmo commit => ok.
//   - push de tag: REF_NAME deve casar ^desktop-v(\d+\.\d+\.\d+)$.
//   - o commit SHA deve ser ancestral de origin/main (depois de fetch).
//   - qualquer falha => saída 1 com mensagem clara (fail-closed).
// Saída: linhas `tag=...` e `version=...` no GITHUB_OUTPUT (e no stdout).

import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

function fail(message) {
	console.error(`resolve-release-tag: ${message}`);
	process.exit(1);
}

function git(args, { allowFail = false } = {}) {
	const r = spawnSync('git', args, { encoding: 'utf8' });
	if (r.error) fail(`git ${args.join(' ')} não executou: ${r.error.message}`);
	if (!allowFail && r.status !== 0) {
		fail(`git ${args.join(' ')} falhou: ${(r.stderr || r.stdout || '').trim()}`);
	}
	return r;
}

const { EVENT_NAME, REF_NAME = '', SHA = '', VERSION_INPUT = '' } = process.env;

if (!SHA) fail('variável SHA ausente');
if (!['push', 'workflow_dispatch'].includes(EVENT_NAME)) {
	fail(`EVENT_NAME inesperado: ${JSON.stringify(EVENT_NAME)}`);
}

// Fetch ANTES de qualquer checagem que dependa de origin/main ou das tags.
const fetch = git(['fetch', 'origin', 'main', '--tags'], { allowFail: true });
if (fetch.status !== 0) {
	fail('não foi possível fazer fetch de origin/main e das tags (origin inalcançável?) — recusando release');
}

let tag;
let version;

if (EVENT_NAME === 'workflow_dispatch') {
	if (REF_NAME !== 'main') {
		fail(`releases manuais só a partir de main (REF_NAME=${JSON.stringify(REF_NAME)})`);
	}
	version = VERSION_INPUT.trim();
	if (!/^\d+\.\d+\.\d+$/.test(version)) {
		fail(`versão inválida: ${JSON.stringify(VERSION_INPUT)} — use o formato X.Y.Z, sem o prefixo desktop-v`);
	}
	tag = `desktop-v${version}`;
} else {
	const m = REF_NAME.match(/^desktop-v(\d+\.\d+\.\d+)$/);
	if (!m) {
		fail(`tag de release inválida: ${JSON.stringify(REF_NAME)} — use desktop-vX.Y.Z`);
	}
	tag = REF_NAME;
	version = m[1];
}

// O commit precisa estar Mergeado na main.
const ancestor = git(['merge-base', '--is-ancestor', SHA, 'origin/main'], { allowFail: true });
if (ancestor.status !== 0) {
	fail('o commit do release precisa ser ancestral de origin/main (mergeado na main)');
}

if (EVENT_NAME === 'workflow_dispatch') {
	const ref = `refs/tags/${tag}`;
	const exists = git(['show-ref', '--verify', '--quiet', ref], { allowFail: true });
	if (exists.status === 0) {
		const tagCommit = git(['rev-parse', `${tag}^{commit}`]).stdout.trim();
		if (tagCommit !== SHA) {
			fail(`a tag ${tag} já existe em outro commit (${tagCommit.slice(0, 7)}); escolha outra versão`);
		}
		// mesmo commit: segue (idempotente)
	} else if (exists.status !== 1) {
		fail(`não foi possível verificar se a tag ${tag} já existe`);
	}
	// tag inexistente: ok — o `gh release create --target` a cria no publish.
}

const output = `tag=${tag}\nversion=${version}\n`;
if (process.env.GITHUB_OUTPUT) {
	appendFileSync(process.env.GITHUB_OUTPUT, output);
}
process.stdout.write(output);
