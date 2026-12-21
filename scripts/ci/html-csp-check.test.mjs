import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeHtml, sha256Base64 } from './html-csp-check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const headersText = readFileSync(join(ROOT, 'apps', 'web', 'public', '_headers'), 'utf8');
const realCsp = headersText.match(/^\s+Content-Security-Policy(?:-Report-Only)?:\s*(.*)$/im)?.[1] ?? '';
const realHtml = readFileSync(join(ROOT, 'apps', 'web', 'index.html'), 'utf8');

// A base tem UM inline válido e recursos relativos. Cada fixture acrescenta um
// elemento hostil: se o scanner não reconhecer essa tag, a baza sozinha passa,
// e a asserção do código específico falha — não há rejeição genérica disfarçada.
const INLINE_CONTENT = 'window.safe = true;';
const SAFE_CSP = `default-src 'none'; script-src 'self' 'sha256-${sha256Base64(INLINE_CONTENT)}'`;
const SAFE_HTML = `<!doctype html><html><head><script>${INLINE_CONTENT}</script></head><body><script type="module" src="/assets/app.js"></script><link rel="stylesheet" href="/assets/app.css"></body></html>`;
const withHostile = (markup) => SAFE_HTML.replace('</body>', `${markup}</body>`);

test('index.html real é aceito pelo verificador', () => {
	assert.ok(realCsp, 'CSP real não encontrada em apps/web/public/_headers');
	const analysis = analyzeHtml(realHtml, realCsp);
	assert.deepEqual(
		analysis.issues,
		[],
		analysis.issues.map((issue) => issue.message).join('; '),
	);
	assert.equal(analysis.inlineScripts.length, 1);
});

test('base segura com script relativo e link relativo é aceita', () => {
	assert.deepEqual(analyzeHtml(SAFE_HTML, SAFE_CSP).issues, []);
});

const hostileCases = [
	['script inline com type', '<script type="text/javascript">window.x=1</script>', 'inline-count'],
	['script inline com espaços na tag', '<script >window.x=1</script >', 'inline-count'],
	['script inline em MAIÚSCULAS', '<SCRIPT>window.x=1</SCRIPT>', 'inline-count'],
	['script inline com quebra de linha na tag', '<script\n type="text/javascript">window.x=1</script>', 'inline-count'],
	['script inline com aspas simples', "<script type='text/javascript'>window.x=1</script>", 'inline-count'],
	['script inline defer', '<script defer>window.x=1</script>', 'inline-count'],
	['script inline com quebra na tag de fechamento', '<script>window.x=1</script\n>', 'inline-count'],
	['script externo https com async', '<script async src="https://cdn.exemplo/x.js"></script>', 'script-src'],
	['script externo protocolo relativo', '<script src="//cdn.exemplo/x.js"></script>', 'script-src'],
	['SCRIPT SRC em MAIÚSCULAS', '<SCRIPT SRC="https://cdn.exemplo/x.js"></script>', 'script-src'],
	['script externo sem aspas', '<script src=https://cdn.exemplo/x.js></script>', 'script-src'],
	['script com src e conteúdo inline', '<script src="/assets/other.js">window.x=1</script>', 'script-inline-content'],
	['link stylesheet externo', '<link rel="stylesheet" href="https://cdn.exemplo/x.css">', 'link-href'],
	['link icon protocolo relativo', '<link rel="icon" href="//cdn.exemplo/x.svg">', 'link-href'],
	['tag style', '<style>body{display:none}</style>', 'forbidden-tag'],
	['tag base', '<base href="/">', 'forbidden-tag'],
	['tag iframe', '<iframe src="/frame"></iframe>', 'forbidden-tag'],
	['tag object', '<object data="/x"></object>', 'forbidden-tag'],
	['tag embed', '<embed src="/x">', 'forbidden-tag'],
	['tag form', '<form action="/x"></form>', 'forbidden-tag'],
	['atributo onclick', '<div onclick="window.x=1">x</div>', 'event-attribute'],
	['atributo ONLOAD em MAIÚSCULAS', '<div ONLOAD="window.x=1">x</div>', 'event-attribute'],
	['URL javascript:', '<a href="javascript:alert(1)">x</a>', 'javascript-url'],
	['URL javascript com entity', '<a href="javascript&colon;alert(1)">x</a>', 'javascript-url'],
	['imagem externa', '<img src="https://cdn.exemplo/x.png">', 'img-src'],
	['imagem protocolo relativo', '<img src="//cdn.exemplo/x.png">', 'img-src'],
];

for (const [name, markup, expectedCode] of hostileCases) {
	test(`fixture hostil rejeitado: ${name}`, () => {
		const analysis = analyzeHtml(withHostile(markup), SAFE_CSP);
		const codes = analysis.issues.map((issue) => issue.code);
		assert.ok(
			codes.includes(expectedCode),
			`${name}: esperado ${expectedCode}, recebido ${codes.join(', ') || 'nenhum problema'}`,
		);
	});
}
