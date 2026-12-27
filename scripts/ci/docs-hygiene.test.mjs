import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HOST_RULE = 'hostname Cloudflare';
const EMAIL_RULE = 'e-mail';
const ID_RULE = 'ID hexadecimal de 32 chars';
const WINDOWS_RULE = 'caminho pessoal do Windows';
const TOKEN_RULE = 'token';
const SKIP_DIRECTORIES = new Set(['.git', '.vibe', 'node_modules', 'dist', 'coverage']);
const ALLOWED_EMAIL_DOMAINS = new Set(['example.com', 'example.invalid', 'noreply.github.com']);

// Exceções são deliberadas e auditáveis. Não use para hosts ou segredos reais.
const EXCEPTIONS = [
  // Nenhuma exceção atual: exemplos devem usar example.com/example.invalid
  // ou placeholders entre colchetes, sem host real nem credenciais.
];

export function validateExceptions(exceptions) {
  for (const exception of exceptions) {
    assert.ok(typeof exception.file === 'string' && exception.file, 'exceção sem arquivo');
    assert.ok(typeof exception.pattern === 'string' && exception.pattern, 'exceção sem padrão');
    assert.ok(
      typeof exception.justificativa === 'string' && exception.justificativa.trim().length > 0,
      `exceção sem justificativa: ${exception.file}`,
    );
  }
}

validateExceptions(EXCEPTIONS);

function matches(line, regex) {
  return [...line.matchAll(regex)].length > 0;
}

function allowedEmail(email) {
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  return ALLOWED_EMAIL_DOMAINS.has(domain);
}

function isException(file, finding, text, exceptions = EXCEPTIONS) {
  const relative = path.relative(ROOT, file).replaceAll(path.sep, '/');
  const line = text.split(/\r?\n/)[finding.line - 1] ?? '';
  return exceptions.some((exception) =>
    exception.file === relative && line.includes(exception.pattern),
  );
}

export function scanText(text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (const [index, original] of lines.entries()) {
    const lineNumber = index + 1;
    const add = (rule) => findings.push({ line: lineNumber, rule });
    if (matches(original, /(?:[A-Za-z0-9_*<>-]+\.)*(?:workers\.dev|pages\.dev)\b/gi)) add(HOST_RULE);
    for (const match of original.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
      if (!allowedEmail(match[0])) add(EMAIL_RULE);
    }
    if (matches(original, /(?<![0-9a-fA-F])[0-9a-fA-F]{32}(?![0-9a-fA-F])/g)) add(ID_RULE);
    // Markdown often doubles backslashes; normalize only for this rule.
    const windowsLine = original.replace(/\\\\/g, '\\');
    if (matches(windowsLine, /\b[Cc]:[\\/]Users[\\/](?![<])[^\s\\]+/g)) add(WINDOWS_RULE);
    if (matches(original, /\bghp_[A-Za-z0-9]{36}\b/g)) add(TOKEN_RULE);
    if (matches(original, /\bgithub_pat_[A-Za-z0-9_]{20,}/g)) add(TOKEN_RULE);
    if (matches(original, /\bBot\s+[A-Za-z0-9+/]{20,}={0,2}\b/g)) add(TOKEN_RULE);
    if (matches(original, /\bCLOUDFLARE_API_TOKEN\s*[:=]\s*['"`]*[A-Za-z0-9_-]{20,}/gi)) add(TOKEN_RULE);
    if (matches(original, /\bcloudflare\s+(?:api\s+)?token\s*[:=]\s*['"`]*[A-Za-z0-9_-]{20,}/gi)) add(TOKEN_RULE);
  }
  return findings;
}

function markdownFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name) && !/^CHANGELOG(?:\.md)?$/i.test(entry.name)) {
        files.push(...markdownFiles(path.join(directory, entry.name)));
      }
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md') && !/^CHANGELOG(?:\.md)?$/i.test(entry.name)) {
      files.push(path.join(directory, entry.name));
    }
  }
  return files;
}

test('detecta hosts, e-mails, IDs, caminhos pessoais e tokens', () => {
  const samples = [
    ['https://abc123.workers.dev', HOST_RULE],
    ['algo.pages.dev', HOST_RULE],
    ['pessoa@exemplo.com', EMAIL_RULE],
    ['0123456789abcdef0123456789abcdef', ID_RULE],
    ['C:\\Users\\Alguem\\Documents', WINDOWS_RULE],
    [`ghp_${'A'.repeat(36)}`, TOKEN_RULE],
    [`github_pat_${'B'.repeat(30)}`, TOKEN_RULE],
    [`Bot ${'C'.repeat(30)}`, TOKEN_RULE],
    [`CLOUDFLARE_API_TOKEN=${'D'.repeat(40)}`, TOKEN_RULE],
  ];
  for (const [text, rule] of samples) {
    assert.ok(scanText(text).some((finding) => finding.rule === rule), `não detectou ${rule}`);
  }
});

test('aceita exemplos reservados, placeholders e hashes longos', () => {
  const text = [
    'pessoa@example.com pessoa@example.invalid pessoa@noreply.github.com',
    'C:\\Users\\<usuario>\\Documents',
    'a'.repeat(40),
    'b'.repeat(64),
    'https://exemplo.example.com',
  ].join('\n');
  assert.deepEqual(scanText(text), []);
  const exceptionFile = path.join(ROOT, 'docs', 'x.md');
  const exception = { file: 'docs/x.md', pattern: 'abc123', justificativa: 'exemplo reservado' };
  assert.equal(isException(exceptionFile, { line: 1 }, 'https://abc123.workers.dev', [exception]), true);
  assert.equal(isException(exceptionFile, { line: 1 }, 'https://abc123.workers.dev', []), false);
});

test('exceções sem justificativa são recusadas', () => {
  assert.throws(() => validateExceptions([{ file: 'docs/x.md', pattern: 'x' }]), /justificativa/);
  assert.doesNotThrow(() => validateExceptions([{ file: 'docs/x.md', pattern: 'x', justificativa: 'exemplo reservado' }]));
});

test('Markdown real não contém hosts, e-mails, IDs, caminhos ou tokens', () => {
  const findings = markdownFiles(ROOT).flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    return scanText(text)
      .map((finding) => ({
        ...finding,
        file: path.relative(ROOT, file),
      }))
      .filter((finding) => !isException(file, finding, text));
  });
  assert.deepEqual(findings, [], `achados de higiene: ${JSON.stringify(findings)}`);
});
