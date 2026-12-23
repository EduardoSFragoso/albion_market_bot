import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOWS = join(ROOT, '.github', 'workflows');
const BASELINE = join(ROOT, 'scripts', 'ci', 'zizmor-baseline.json');

function withoutComment(line) {
	return line.replace(/\s+#.*$/, '');
}

function indent(line) {
	return line.match(/^ */)[0].length;
}

function isStepStart(line) {
	return /^\s*-\s+[A-Za-z_][A-Za-z0-9_-]*:/.test(line);
}

function checkoutBlocks(file) {
	const lines = readFileSync(file, 'utf8').split(/\r?\n/);
	const blocks = [];
	for (let i = 0; i < lines.length; i++) {
		const line = withoutComment(lines[i]);
		if (!/^\s*(?:-\s+)?uses:\s*actions\/checkout@/.test(line)) {
			continue;
		}
		const block = [line];
		for (let j = i + 1; j < lines.length; j++) {
			const next = withoutComment(lines[j]);
			if (isStepStart(next)) {
				break;
			}
			block.push(next);
		}
		blocks.push({ file: relative(ROOT, file), line: i + 1, lines: block });
	}
	return blocks;
}

function hasFalsePersistCredentials(block) {
	let withIndent = -1;
	for (const line of block) {
		if (/^\s*with:\s*$/.test(line)) {
			withIndent = indent(line);
			continue;
		}
		if (withIndent < 0 || line.trim() === '') {
			continue;
		}
		if (indent(line) <= withIndent) {
			withIndent = -1;
			continue;
		}
		const match = line.match(/^\s*persist-credentials:\s*(.*?)\s*$/);
		if (match) {
			// O zizmor normaliza false e "false" para o mesmo valor. A forma
			// entre aspas é aceita deliberadamente; true/comentado/ausente não.
			return match[1] === 'false' || match[1] === '"false"';
		}
	}
	return false;
}

const workflowFiles = readdirSync(WORKFLOWS)
	.filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
	.map((name) => join(WORKFLOWS, name));
const checkouts = workflowFiles.flatMap(checkoutBlocks);

test('todo checkout real tem persist-credentials false (literal ou "false")', () => {
	assert.ok(checkouts.length > 0, 'nenhum checkout encontrado');
	for (const checkout of checkouts) {
		assert.ok(
			hasFalsePersistCredentials(checkout.lines),
			`${checkout.file}:${checkout.line} deve ter with.persist-credentials: false literal`,
		);
	}
});

test('aceita "false" entre aspas e rejeita true ou opção comentada', () => {
	const block = (value) => [
		'      - uses: actions/checkout@0000000000000000000000000000000000000000',
		'        with:',
		`          persist-credentials: ${value}`,
	];
	assert.equal(hasFalsePersistCredentials(block('false')), true);
	assert.equal(hasFalsePersistCredentials(block('"false"')), true);
	assert.equal(hasFalsePersistCredentials(block('true')), false);
	assert.equal(hasFalsePersistCredentials([
		'      - uses: actions/checkout@0000000000000000000000000000000000000000',
		'        with:',
		'          # persist-credentials: false',
	]), false);
});

test('nenhum workflow usa persist-credentials true', () => {
	for (const file of workflowFiles) {
		for (const [index, raw] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
			const line = withoutComment(raw);
			assert.ok(
				!/^\s*persist-credentials:\s*(?:true|"true"|'true')\s*$/.test(line),
				`${relative(ROOT, file)}:${index + 1} não pode usar persist-credentials true`,
			);
		}
	}
});

test('baseline do zizmor está vazia', () => {
	const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
	assert.ok(Array.isArray(baseline), 'baseline deve ser uma lista JSON');
	assert.deepEqual(baseline, []);
});
