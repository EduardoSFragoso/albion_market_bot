// Invariantes de segurança do .github/workflows/desktop-release.yml REAL.
//
// Verificação estrutural por texto: os comentários de linha são REMOVIDOS
// antes de qualquer asserção (o repositório não tem parser YAML nas
// dependências — limitation documentada; o mutant M12 prova que comentário
// não pode enganar o teste).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const raw = readFileSync(join(ROOT, '.github', 'workflows', 'desktop-release.yml'), 'utf8').replace(/\r\n/g, '\n');

// Linhas de configuração: sem vazios e sem comentários de linha.
const lines = raw.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));

function jobBlock(name) {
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

function stepsOf(block) {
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

const publish = jobBlock('publish');
const build = jobBlock('build');
const prepare = jobBlock('prepare');

test('permissions do workflow = apenas contents: read', () => {
	const idx = lines.findIndex((l) => l === 'permissions:');
	assert.notEqual(idx, -1, 'bloco permissions: ausente no topo');
	const block = lines.slice(idx, idx + 3).join('\n');
	assert.match(block, /contents: read/);
	assert.ok(!block.includes('write'), 'permissions do workflow não pode ter write');
});

test('somente o job publish tem contents: write', () => {
	for (const [name, block] of [['prepare', prepare], ['build', build]]) {
		assert.ok(!block.join('\n').includes('contents: write'), `${name} não pode ter contents: write`);
	}
	assert.ok(publish.join('\n').includes('contents: write'), 'publish precisa de contents: write');
});

test('build não tem GH_TOKEN nem secrets.', () => {
	const text = build.join('\n');
	assert.ok(!text.includes('GH_TOKEN'), 'build não pode ter GH_TOKEN');
	assert.ok(!text.includes('secrets.'), 'build não pode ter secrets.');
});

test('setup-node sem cache: e com package-manager-cache: false; setup-go com cache: false', () => {
	const nodeStep = stepsOf(build).find((s) => s.includes('uses: actions/setup-node@'));
	assert.ok(nodeStep, 'setup-node ausente no build');
	assert.ok(!/^\s+cache:/m.test(nodeStep), 'setup-node não pode ter cache:');
	assert.ok(nodeStep.includes('package-manager-cache: false'), 'setup-node v7 liga cache automático por padrão — desativar');
	const goStep = stepsOf(build).find((s) => s.includes('uses: actions/setup-go@'));
	assert.ok(goStep, 'setup-go ausente no build');
	assert.ok(goStep.includes('cache: false'), 'setup-go precisa de cache: false');
});

test('todo checkout usa persist-credentials: false', () => {
	for (const [name, block] of [['prepare', prepare], ['build', build], ['publish', publish]]) {
		for (const step of stepsOf(block).filter((s) => s.includes('uses: actions/checkout@'))) {
			assert.ok(step.includes('persist-credentials: false'), `${name}: checkout sem persist-credentials: false`);
		}
	}
});

test('publish não tem checkout nem setup-node/setup-go/npm', () => {
	const text = publish.join('\n');
	assert.ok(!text.includes('actions/checkout'), 'publish não pode ter checkout');
	assert.ok(!text.includes('setup-node'), 'publish não pode ter setup-node');
	assert.ok(!text.includes('setup-go'), 'publish não pode ter setup-go');
	assert.ok(!/\bnpm\b/.test(text), 'publish não pode rodar npm');
});

test('publish tem environment: release', () => {
	assert.ok(publish.includes('    environment: release'), 'publish sem environment: release');
});

test('o único passo com GH_TOKEN é o do gh release create', () => {
	const withToken = stepsOf(publish).filter((s) => s.includes('GH_TOKEN'));
	assert.equal(withToken.length, 1, 'deve haver exatamente 1 passo com GH_TOKEN');
	assert.ok(withToken[0].includes('gh release create'), 'o passo com GH_TOKEN deve ser o gh release create');
});

test('nenhum git push nem git tag no arquivo (linhas de configuração)', () => {
	const bad = lines.filter((l) => /\bgit (push|tag)\b/.test(l));
	assert.deepEqual(bad, [], `encontrado: ${bad.join('; ')}`);
});

test('toda uses: com SHA de 40 hex', () => {
	const uses = lines.filter((l) => l.includes('uses:'));
	assert.ok(uses.length > 0);
	for (const line of uses) {
		assert.match(line, /uses:\s*\S+@[0-9a-f]{40}(\s*#.*)?$/, `uses: sem SHA de 40 hex: ${line.trim()}`);
	}
});

test('nenhum run: interpola ${{ github.event ou ${{ inputs', () => {
	// Só o CONTEÚDO dos blocos run: é proibido interpolar dados do evento;
	// env:/if:/with: recebem esses valores por env, que é o padrão seguro.
	const runContents = [];
	for (const step of stepsOf(lines)) {
		const idx = step.indexOf('run: |');
		if (idx !== -1) runContents.push(step.slice(idx + 'run: |'.length));
	}
	assert.ok(runContents.length > 0, 'nenhum bloco run: encontrado');
	for (const content of runContents) {
		assert.ok(!content.includes('${{ github.event'), `run: interpola github.event: ${content}`);
		assert.ok(!content.includes('${{ inputs'), `run: interpola inputs: ${content}`);
	}
});

test('input modo é choice com default ensaio e opções exatamente [ensaio, publicar]', () => {
	const idx = lines.findIndex((l) => l === '      modo:');
	assert.notEqual(idx, -1, 'input modo ausente');
	const block = lines.slice(idx, idx + 9).join('\n');
	assert.match(block, /type: choice/);
	assert.match(block, /default: ensaio/);
	const options = [...block.matchAll(/^          - (\w+)$/gm)].map((m) => m[1]);
	assert.deepEqual(options, ['ensaio', 'publicar'], 'opções devem ser exatamente [ensaio, publicar], nessa ordem');
});

test('NÃO existe mais input publish (boolean)', () => {
	assert.ok(!lines.includes('      publish:'), 'input publish boolean ainda presente');
});

test('publish só roda com push de tag ou inputs.modo == publicar (igualdade exata)', () => {
	const ifLine = publish.find((l) => l.trim().startsWith('if:'));
	assert.ok(ifLine, 'publish sem if:');
	assert.ok(ifLine.includes("github.event_name == 'push'"), 'if deve incluir push de tag');
	assert.ok(ifLine.includes("inputs.modo == 'publicar'"), 'if deve exigir igualdade exata com publicar');
	assert.ok(!ifLine.includes('!='), 'if não pode usar != (ex.: != ensaio)');
});

test('concurrency existe sem cancelamento em progresso', () => {
	const idx = lines.findIndex((l) => l === 'concurrency:');
	assert.notEqual(idx, -1, 'concurrency ausente');
	const block = lines.slice(idx, idx + 3).join('\n');
	assert.match(block, /group: desktop-release/);
	assert.match(block, /cancel-in-progress: false/);
});

test('publish confere o SHA-256 do ZIP ANTES de publicar', () => {
	const steps = stepsOf(publish);
	const verifyIdx = steps.findIndex((s) => s.includes('sha256sum -c'));
	const publishIdx = steps.findIndex((s) => s.includes('gh release create'));
	assert.notEqual(verifyIdx, -1, 'passo de conferência sha256sum -c ausente');
	assert.notEqual(publishIdx, -1, 'passo gh release create ausente');
	assert.ok(verifyIdx < publishIdx, 'a conferência de SHA-256 deve vir ANTES do gh release create');
});

test('baseline do zizmor não tem nenhuma entrada de desktop-release.yml', () => {
	const baseline = JSON.parse(readFileSync(join(ROOT, 'scripts', 'ci', 'zizmor-baseline.json'), 'utf8'));
	const bad = baseline.filter((e) => e.includes('desktop-release.yml'));
	assert.deepEqual(bad, [], `baseline ainda lista desktop-release.yml: ${bad.join('; ')}`);
});

test('job verify-artifacts: sem environment, contents: read, confere o checksum', () => {
	const verify = jobBlock('verify-artifacts');
	const text = verify.join('\n');
	assert.ok(!text.includes('environment:'), 'verify-artifacts não pode ter environment');
	assert.ok(!text.includes('secrets.'), 'verify-artifacts não pode ter secrets.');
	assert.ok(text.includes('contents: read'), 'verify-artifacts precisa de contents: read');
	assert.ok(!text.includes('contents: write'), 'verify-artifacts não pode ter contents: write');
	assert.ok(stepsOf(verify).some((s) => s.includes('sha256sum -c SHA256SUMS.txt')), 'verify-artifacts deve rodar sha256sum -c');
	assert.ok(stepsOf(verify).some((s) => s.includes('uses: actions/download-artifact@')), 'verify-artifacts deve baixar o artifact');
});

test('publish inclui verify-artifacts em needs e mantém a própria conferência', () => {
	assert.ok(
		publish.join('\n').includes('needs: [prepare, build, verify-artifacts]'),
		'publish precisa de needs: [prepare, build, verify-artifacts]',
	);
	assert.ok(stepsOf(publish).some((s) => s.includes('sha256sum -c SHA256SUMS.txt')), 'publish mantém a própria conferência');
});

test('verify-artifacts não depende do modo (roda sempre, inclusive no ensaio)', () => {
	const verify = jobBlock('verify-artifacts');
	assert.ok(!verify.some((l) => l.trim().startsWith('if:')), 'verify-artifacts não pode ter if: (deve rodar sempre)');
	assert.ok(!verify.join('\n').includes('inputs.modo'), 'verify-artifacts não pode depender de inputs.modo');
});
