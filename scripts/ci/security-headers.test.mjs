// Testes de segurança sobre o ARTEFATO REAL do build: apps/web/dist/_headers
// e o script inline de dist/index.html.
//
// O teste SEMPRE apaga e reconstrói o dist com `npm run build:web` antes de ler
// os artefatos (timeout de 60 s; o build leva ~5 s), nunca depende de um dist
// pré-existente. A análise de tags/atributos fica em html-csp-check.mjs; o hash
// do script inline é calculado sobre o conteúdo EXATO extraído do dist,
// NORMALIZANDO CRLF→LF: o git storja
// index.html com LF e o Pages (Linux) serve LF; no Windows o checkout vira
// CRLF, e hashear sem normalizar daria um hash diferente do que o Pages serve.
// Se o script inline mudar (ou aparecer outro), o teste FALHA com a mensagem
// "atualize o hash na CSP".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeHtml, sha256Base64 } from './html-csp-check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = join(ROOT, 'apps', 'web', 'dist');
const buildOptions = { cwd: ROOT, encoding: 'utf8', timeout: 60_000 };

rmSync(DIST, { recursive: true, force: true });
const build = process.platform === 'win32'
	? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm', 'run', 'build:web', '--silent'], buildOptions)
	: spawnSync('npm', ['run', 'build:web', '--silent'], buildOptions);
assert.equal(build.status, 0, `build:web falhou: ${build.stderr || build.error}`);

const headersText = readFileSync(join(DIST, '_headers'), 'utf8').replace(/\r\n/g, '\n');
const html = readFileSync(join(DIST, 'index.html'), 'utf8').replace(/\r\n/g, '\n');

// Regras: blocos não indentados (URL/padrão) seguidos de linhas indentadas
// "  Nome: valor". Comentário (#) é ignorado.
const rules = [];
let current = null;
for (const line of headersText.split('\n')) {
	if (!line.trim() || line.trim().startsWith('#')) continue;
	if (/^\S/.test(line)) {
		current = { pattern: line.trim(), headers: {} };
		rules.push(current);
	} else {
		const m = line.match(/^\s+([A-Za-z-]+):\s*(.*)$/);
		if (m && current) current.headers[m[1]] = m[2];
	}
}

const rule = rules.find((r) => r.pattern === '/*');
const H = rule?.headers ?? {};

test('_headers existe no dist, tem a regra /*, <= 100 regras e linhas < 2000 chars', () => {
	assert.ok(rule, '_headers sem a regra /*');
	assert.ok(rules.length <= 100, `máximo de 100 regras (doc do Cloudflare): ${rules.length}`);
	for (const line of headersText.split('\n')) {
		assert.ok(line.length < 2000, `linha com ${line.length} chars (limite: 2000)`);
	}
});

test('CSP está em Report-Only (e NÃO existe a versão que bloqueia)', () => {
	const csp = H['Content-Security-Policy-Report-Only'];
	assert.ok(csp, 'falta Content-Security-Policy-Report-Only');
	assert.equal(H['Content-Security-Policy'], undefined, 'NÃO pode existir Content-Security-Policy bloqueante ainda');
	for (const directive of [
		"default-src 'none'",
		"style-src 'self'",
		"style-src-attr 'unsafe-inline'",
		"img-src 'self' data: https://render.albiononline.com",
		"font-src 'self'",
		"connect-src 'self'",
		"manifest-src 'self'",
		"base-uri 'none'",
		"form-action 'none'",
		"object-src 'none'",
		"frame-ancestors 'none'",
	]) {
		assert.ok(csp.includes(directive), `CSP sem a directiva: ${directive}`);
	}
	assert.ok(!csp.includes('unsafe-eval'), 'CSP não pode ter unsafe-eval');
	const scriptSrc = csp.match(/script-src ([^;]+)/)?.[1] ?? '';
	assert.ok(!scriptSrc.includes('unsafe-inline'), 'script-src não pode ter unsafe-inline');
	assert.ok(!csp.match(/connect-src\s+\*/), 'connect-src não pode ser *');
});

test('report-only aparece só no nome da CSP e as duas versões não coexistem', () => {
	const cspLines = headersText
		.split('\n')
		.filter((line) => /^\s+Content-Security-Policy/i.test(line));
	assert.equal(cspLines.length, 1, 'deve existir uma única versão da CSP');
	assert.ok(cspLines[0].startsWith('  Content-Security-Policy-Report-Only:'), 'a versão deve ser Report-Only');
	const value = cspLines[0].slice(cspLines[0].indexOf(':') + 1);
	assert.ok(!value.toLowerCase().includes('report-only'), 'report-only não pode aparecer no valor da diretiva');
	assert.equal(H['Content-Security-Policy'], undefined, 'NÃO pode existir a versão bloqueante');
});

test('index.html real é aceito e o hash do script inline está em script-src', () => {
	const csp = H['Content-Security-Policy-Report-Only'] ?? '';
	const analysis = analyzeHtml(html, csp);
	assert.deepEqual(
		analysis.issues,
		[],
		`index.html real foi rejeitado: ${analysis.issues.map((issue) => issue.message).join('; ')}`,
	);
	assert.equal(analysis.inlineScripts.length, 1);
	const hash = sha256Base64(analysis.inlineScripts[0].content);
	assert.ok(
		csp.includes(`'sha256-${hash}'`),
		`atualize o hash na CSP: esperado 'sha256-${hash}' no script-src`,
	);
});

test('demais cabeçalhos com valores exatos', () => {
	assert.equal(H['X-Frame-Options'], 'DENY');
	assert.equal(H['X-Content-Type-Options'], 'nosniff');
	assert.equal(H['Referrer-Policy'], 'strict-origin-when-cross-origin');
	assert.equal(
		H['Permissions-Policy'],
		'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
	);
	assert.equal(H['Cross-Origin-Opener-Policy'], 'same-origin');
	// HSTS: max-age apenas — SEM includeSubDomains e SEM preload
	const hsts = H['Strict-Transport-Security'] ?? '';
	assert.equal(hsts, 'max-age=31536000');
	assert.ok(!hsts.includes('includeSubDomains') && !hsts.includes('preload'), 'HSTS sem includeSubDomains/preload');
	// COEP/CORP propositalmente AUSENTES (podem quebrar as imagens externas)
	assert.equal(H['Cross-Origin-Embedder-Policy'], undefined);
	assert.equal(H['Cross-Origin-Resource-Policy'], undefined);
});
