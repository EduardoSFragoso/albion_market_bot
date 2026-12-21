import { createHash } from 'node:crypto';

// Verificador propositalmente sem dependências: o projeto não tem um parser HTML
// declarado. O scanner abaixo separa tags e atributos sem confundir `>` dentro
// de aspas e trata script/style como texto bruto, como o HTML faz.
const FORBIDDEN_TAGS = new Set(['style', 'base', 'iframe', 'object', 'embed', 'form']);
const ROOT_REL_LINK_RELS = new Set(['stylesheet', 'icon', 'manifest', 'modulepreload']);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title']);

const NAMED_ENTITIES = new Map([
	['amp', '&'], ['colon', ':'], ['sol', '/'], ['quest', '?'], ['num', '#'],
	['tab', '\t'], ['newline', '\n'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"],
]);

export function sha256Base64(content) {
	return createHash('sha256').update(content, 'utf8').digest('base64');
}

function decodeHtmlEntities(value) {
	return String(value).replace(
		/&(?:#([0-9]+)|#x([0-9a-f]+)|([a-z][a-z0-9]+));/gi,
		(whole, decimal, hexadecimal, name) => {
			if (decimal || hexadecimal) {
				const codePoint = Number.parseInt(decimal || hexadecimal, decimal ? 10 : 16);
				try {
					return String.fromCodePoint(codePoint);
				} catch {
					return whole;
				}
			}
			return NAMED_ENTITIES.get(name.toLowerCase()) ?? whole;
		},
	);
}

function decodedUrl(value) {
	return decodeHtmlEntities(value ?? '').trim();
}

export function isRootRelativeUrl(value) {
	const url = decodedUrl(value);
	return url.startsWith('/')
		&& !url.startsWith('//')
		&& !/^[a-z][a-z0-9+.-]*:/i.test(url)
		&& !/[\\\u0000-\u001f\u007f]/.test(url);
}

function isDataUrl(value) {
	return /^data:/i.test(decodedUrl(value));
}

function hasJavascriptUrl(html) {
	// Decodificar entities evita `javascript&colon;` e tabs/newlines no scheme.
	const decoded = decodeHtmlEntities(html);
	return /java\s*script\s*:/i.test(decoded);
}

function skipWhitespace(html, index) {
	while (index < html.length && /\s/.test(html[index])) index += 1;
	return index;
}

function scanHtml(html) {
	const tags = [];
	const errors = [];
	let index = 0;

	while (index < html.length) {
		const start = html.indexOf('<', index);
		if (start === -1) break;

		if (html.startsWith('<!--', start)) {
			const end = html.indexOf('-->', start + 4);
			if (end === -1) {
				errors.push({ code: 'unclosed-comment', message: 'comentário HTML sem fechamento' });
				break;
			}
			index = end + 3;
			continue;
		}

		const next = html[start + 1];
		if (next === '!' || next === '?') {
			const end = html.indexOf('>', start + 2);
			if (end === -1) {
				errors.push({ code: 'malformed-declaration', message: 'declaração HTML sem fechamento' });
				break;
			}
			index = end + 1;
			continue;
		}

		let cursor = start + 1;
		let closing = false;
		if (html[cursor] === '/') {
			closing = true;
			cursor += 1;
		}
		cursor = skipWhitespace(html, cursor);
		if (!/[A-Za-z]/.test(html[cursor] ?? '')) {
			index = start + 1;
			continue;
		}

		const nameStart = cursor;
		while (cursor < html.length && /[A-Za-z0-9:-]/.test(html[cursor])) cursor += 1;
		const name = html.slice(nameStart, cursor).toLowerCase();

		if (closing) {
			const end = html.indexOf('>', cursor);
			if (end === -1) {
				errors.push({ code: 'malformed-tag', message: `tag de fechamento </${name}> sem >` });
				break;
			}
			index = end + 1;
			continue;
		}

		const attrs = [];
		let selfClosing = false;
		let closed = false;
		let malformed = false;

		while (cursor < html.length) {
			cursor = skipWhitespace(html, cursor);
			if (cursor >= html.length) break;
			if (html[cursor] === '>') {
				closed = true;
				cursor += 1;
				break;
			}
			if (html[cursor] === '/' && html[cursor + 1] === '>') {
				selfClosing = true;
				closed = true;
				cursor += 2;
				break;
			}
			if (html[cursor] === '/') {
				cursor += 1;
				continue;
			}

			const attrStart = cursor;
			while (cursor < html.length && !/[\s=/>]/.test(html[cursor])) cursor += 1;
			if (cursor === attrStart) {
				cursor += 1;
				continue;
			}
			const attrName = html.slice(attrStart, cursor).toLowerCase();
			cursor = skipWhitespace(html, cursor);
			let value = '';

			if (html[cursor] === '=') {
				cursor = skipWhitespace(html, cursor + 1);
				const quote = html[cursor];
				if (quote === '"' || quote === "'") {
					cursor += 1;
					const valueStart = cursor;
					while (cursor < html.length && html[cursor] !== quote) cursor += 1;
					value = html.slice(valueStart, cursor);
					if (cursor >= html.length) malformed = true;
					else cursor += 1;
				} else {
					const valueStart = cursor;
					while (cursor < html.length && !/[\s>]/.test(html[cursor])) {
						if (html[cursor] === '/' && html[cursor + 1] === '>') break;
						cursor += 1;
					}
					value = html.slice(valueStart, cursor);
				}
			}
			attrs.push({ name: attrName, value });
		}

		if (!closed) malformed = true;
		const tag = { name, attrs, start, end: cursor, closed, selfClosing, content: '' };
		tags.push(tag);
		if (malformed) {
			errors.push({ code: 'malformed-tag', message: `tag <${name}> malformada ou sem >` });
		}

		if (RAW_TEXT_TAGS.has(name) && closed && !selfClosing) {
			const closePattern = new RegExp(`</${name}\\s*>`, 'gi');
			closePattern.lastIndex = cursor;
			const match = closePattern.exec(html);
			const contentEnd = match ? match.index : html.length;
			tag.content = html.slice(cursor, contentEnd);
			tag.closed = Boolean(match);
			if (!match) {
				errors.push({ code: 'unclosed-raw-tag', message: `tag <${name}> sem fechamento` });
			}
			index = match ? match.index + match[0].length : html.length;
		} else {
			index = cursor;
		}
	}

	return { tags, errors };
}

function attribute(tag, name) {
	return tag.attrs.find((attr) => attr.name === name);
}

function scriptSrcFromCsp(csp) {
	return csp.match(/(?:^|;)\s*script-src\s+([^;]*)/i)?.[1] ?? '';
}

export function analyzeHtml(input, csp = '') {
	const html = String(input).replace(/\r\n/g, '\n');
	const { tags, errors } = scanHtml(html);
	const issues = [...errors];
	const inlineScripts = [];
	const scripts = [];
	const links = [];
	const images = [];
	const add = (code, message) => issues.push({ code, message });

	if (hasJavascriptUrl(html)) add('javascript-url', 'HTML contém javascript:');

	for (const tag of tags) {
		const seen = new Set();
		for (const attr of tag.attrs) {
			if (seen.has(attr.name)) add('duplicate-attribute', `<${tag.name}> repete o atributo ${attr.name}`);
			seen.add(attr.name);
			if (/^on/i.test(attr.name)) {
				add('event-attribute', `<${tag.name}> tem atributo de evento ${attr.name}=`);
			}
			if (hasJavascriptUrl(attr.value)) {
				add('javascript-url', `<${tag.name}> tem URL javascript: em ${attr.name}`);
			}
		}

		if (FORBIDDEN_TAGS.has(tag.name)) {
			add('forbidden-tag', `tag proibida no HTML estático: <${tag.name}>`);
		}

		if (tag.name === 'script') {
			scripts.push(tag);
			if (tag.selfClosing) add('malformed-tag', '<script> auto-fechada não é um script HTML válido');
			const src = attribute(tag, 'src');
			if (src) {
				if (!decodedUrl(src.value) || !isRootRelativeUrl(src.value)) {
					add('script-src', `<script> src deve ser relativo à raiz e não protocol-relative: ${src.value}`);
				}
				if (tag.content.trim() !== '') {
					add('script-inline-content', '<script> com src não pode ter conteúdo inline');
				}
			} else {
				const hash = sha256Base64(tag.content);
				inlineScripts.push({ content: tag.content, hash, tag });
				if (csp) {
					const scriptSrc = scriptSrcFromCsp(csp);
					if (!scriptSrc) add('csp-script-src', 'CSP sem a diretiva script-src');
					else if (!scriptSrc.split(/\s+/).includes(`'sha256-${hash}'`)) {
						add('inline-hash', `atualize o hash na CSP: esperado 'sha256-${hash}' no script-src`);
					}
				}
			}
		} else if (tag.name === 'link') {
			links.push(tag);
			const rel = (attribute(tag, 'rel')?.value ?? '').toLowerCase().split(/\s+/).filter(Boolean);
			if (rel.some((item) => ROOT_REL_LINK_RELS.has(item))) {
				const href = attribute(tag, 'href');
				if (!href || !isRootRelativeUrl(href.value)) {
					add('link-href', `<link rel="${rel.join(' ')}"> href deve ser relativo à raiz: ${href?.value ?? ''}`);
				}
			}
		} else if (tag.name === 'img') {
			images.push(tag);
			const src = attribute(tag, 'src');
			if (!src || (!isRootRelativeUrl(src.value) && !isDataUrl(src.value))) {
				add('img-src', `<img> src deve ser relativo à raiz ou data:: ${src?.value ?? ''}`);
			}
		}
	}

	if (inlineScripts.length !== 1) {
		add('inline-count', `esperava exatamente 1 script inline, achou ${inlineScripts.length}`);
	}

	return { issues, inlineScripts, scripts, links, images, tags };
}
