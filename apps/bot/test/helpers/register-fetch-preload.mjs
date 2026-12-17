// Substitui globalThis.fetch no processo filho do teste do
// register-commands.mjs: atende o PUT ao Discord localmente (responde 200
// ecoando o corpo), captura tudo em REGISTER_CAPTURE_PATH e BLOQUEIA com
// erro qualquer outra requisição — nada sai da máquina.
import { writeFileSync } from 'node:fs';

const captured = { url: null, method: null, body: null, violations: [] };
const allowed = 'https://discord.com/api/v10/applications/';

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  if (url.startsWith(allowed) && method === 'PUT') {
    captured.url = url;
    captured.method = method;
    captured.body = typeof init?.body === 'string' ? init.body : null;
    return new Response(captured.body ?? '[]', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  captured.violations.push({ method, url });
  throw new Error(`REQUISIÇÃO REAL BLOQUEADA no teste: ${method} ${url}`);
};

process.on('exit', () => {
  if (process.env.REGISTER_CAPTURE_PATH) {
    writeFileSync(process.env.REGISTER_CAPTURE_PATH, JSON.stringify(captured));
  }
});
