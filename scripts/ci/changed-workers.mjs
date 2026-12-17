// Detecta quais Workers (bot e api-limiter) foram afetados entre dois commits.
// Usado pelo workflow deploy-workers.yml: a saída vai direto para
// $GITHUB_OUTPUT (linhas "chave=true|false").
//
// Entrada: BEFORE e SHA, por argumentos (argv[2], argv[3]) ou variáveis de
// ambiente. Nunca interpolada em shell: o git é chamado via execFileSync com
// array de argumentos.
//
// Regras:
// - bot=true se algum arquivo em apps/bot/ (que não seja *.md) mudou;
// - limiter=true se algum arquivo em apps/api-limiter/ (que não seja *.md) mudou;
// - register_changed=true se apps/bot/scripts/register-commands.mjs mudou.
//
// Base desconhecida (BEFORE zerado, vazio ou inexistente no clone): imprime
// bot=false e limiter=false e avisa em stderr — nunca decide publicar sozinho
// no escuro; nesse caso use workflow_dispatch.

import { execFileSync } from 'node:child_process';

const ZERO_SHA = '0'.repeat(40);

const before = process.argv[2] ?? process.env.BEFORE ?? '';
const sha = process.argv[3] ?? process.env.SHA ?? '';

if (!/^[0-9a-f]{40}$/i.test(sha)) {
	console.error(`SHA inválido ou ausente: "${sha}"`);
	process.exit(1);
}

function unknownBase(reason) {
	process.stderr.write('base desconhecida: use workflow_dispatch\n');
	// linha de detalhe além da mensagem fixa: permite afirmar, no teste, que o
	// caso zerado/vazio é tratado ANTES de consultar o git (não é o catch).
	process.stderr.write(`motivo: ${reason}\n`);
	console.log('bot=false');
	console.log('limiter=false');
	console.log('register_changed=false');
	process.exit(0);
}

if (before === '' || before === ZERO_SHA) {
	unknownBase('BEFORE zerado ou vazio');
}
if (!/^[0-9a-f]{40}$/i.test(before)) {
	unknownBase('BEFORE não é um SHA de 40 hex');
}

let files;
try {
	// core.quotePath=false para ver nomes com espaços e acentos como são.
	// BEFORE e SHA são hex de 40 (validado acima), nunca opções do git.
	files = execFileSync(
		'git',
		['-c', 'core.quotePath=false', 'diff', '--name-only', before, sha],
		{ cwd: process.cwd(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
	).split('\n');
} catch {
	// BEFORE pode não existir no clone (histórico truncado, branch nova, force-push)
	unknownBase('BEFORE não existe no clone');
}

const changed = files.filter((f) => f.length > 0);

let bot = false;
let limiter = false;
let registerChanged = false;
for (const file of changed) {
	if (file.startsWith('apps/bot/')) {
		if (file === 'apps/bot/scripts/register-commands.mjs') {
			registerChanged = true;
		}
		if (!file.endsWith('.md')) {
			bot = true;
		}
	}
	if (file.startsWith('apps/api-limiter/') && !file.endsWith('.md')) {
		limiter = true;
	}
}

console.log(`bot=${bot}`);
console.log(`limiter=${limiter}`);
console.log(`register_changed=${registerChanged}`);
