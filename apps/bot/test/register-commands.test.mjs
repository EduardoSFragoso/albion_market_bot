// Registro real dos comandos: roda o script VERDADEIRO
// (apps/bot/scripts/register-commands.mjs) num processo filho com token/id
// falsos e um --import que substitui globalThis.fetch — o PUT ao Discord é
// capturado e respondido localmente (nada sai da máquina; qualquer outra
// requisição quebra o filho e o teste). Verifica a opção taxa_estacao do
// /transmutar e os limites oficiais do Discord (nome ≤32, descrição ≤100).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(here, '..', 'scripts', 'register-commands.mjs');
const preloadPath = join(here, 'helpers', 'register-fetch-preload.mjs');

// Página oficial da API do Discord (Application Commands — opção de slash
// command): nome 1–32 caracteres, descrição 1–100. Confirmado em 2026-12-16:
// https://discord.com/developers/docs/interactions/application-commands#application-command-object-application-command-option-structure
const NAME_MAX = 32;
const DESCRIPTION_MAX = 100;

test('PUT capturado do registro tem taxa_estacao no /transmutar e nada sai da máquina', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'register-capture-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const capturePath = join(dir, 'put.json');

  const child = spawn(process.execPath, ['--import', pathToFileURL(preloadPath).href, scriptPath], {
    env: {
      ...process.env,
      DISCORD_BOT_TOKEN: 'token-falso-de-teste',
      DISCORD_APPLICATION_ID: '1234567890123456789',
      REGISTER_CAPTURE_PATH: capturePath,
    },
  });
  const stderr = [];
  child.stderr.on('data', (chunk) => stderr.push(String(chunk)));
  const code = await new Promise((resolve) => child.on('close', resolve));

  assert.equal(code, 0, `script de registro terminou 0 (stderr: ${stderr.join('')})`);
  const captured = JSON.parse(await readFile(capturePath, 'utf8'));
  assert.equal(captured.method, 'PUT', 'o script faz exatamente um PUT de comandos');
  assert.deepEqual(captured.violations, [], 'nenhuma requisição fora do PUT capturado');

  const commands = JSON.parse(captured.body);
  const transmutar = commands.find((c) => c.name === 'transmutar');
  assert.ok(transmutar, 'comando transmutar presente no PUT');

  const opt = transmutar.options.find((o) => o.name === 'taxa_estacao');
  assert.ok(opt, 'opção taxa_estacao presente no /transmutar');
  assert.equal(opt.type, 4, 'type 4 (INTEGER)');
  assert.equal(opt.required, false);
  assert.equal(opt.min_value, 0);
  assert.equal(opt.max_value, 1000000);
  assert.deepEqual(opt.name_localizations, { 'en-US': 'station_fee', 'en-GB': 'station_fee' });
  assert.equal(opt.description_localizations['en-US'], 'Owner station fee, silver per 100 nutrition (default: 0)');
  assert.equal(opt.description_localizations['en-GB'], 'Owner station fee, silver per 100 nutrition (default: 0)');

  for (const o of transmutar.options) {
    assert.ok(o.name.length <= NAME_MAX, `nome "${o.name}" ≤ ${NAME_MAX} caracteres`);
    assert.ok(o.description.length <= DESCRIPTION_MAX, `descrição de "${o.name}" ≤ ${DESCRIPTION_MAX} caracteres`);
  }
});
