# Cabeçalhos de segurança do site e da API

Dois canales distintos (o `_headers` do Pages **não** se aplica a Pages
Functions — doc do Cloudflare):

- **Assets estáticos** (HTML, JS, CSS, favicon): `apps/web/public/_headers`,
  copiado para `dist/_headers` pelo build do Vite e aplicado pelo Pages.
- **Respostas de `/api/*`** (Pages Function `apps/web/functions/api/[[route]].ts`):
  os cabeçalhos são montados no código, num único objeto `securityHeaders`
  espalhado no `json()` e no `gateError()` — nenhuma resposta (200, 400, 404,
  429, 502, 503) fica de fora.

## O que cada cabeçalho faz neste projeto

| Cabeçalho | Valor | Por quê |
|---|---|---|
| `Content-Security-Policy-Report-Only` | `default-src 'none'` + allowlist | CSP em **modo de observação**: reporta violações no Console e **não bloqueia nada**. Allowlist prova do passo 0 do PR: só `render.albiononline.com` é carregado de fora (imagens de itens); os demais domains são só links de navegação; não há fontes externas, analytics ou fetch externo. O hash `sha256-…` cobre o único script inline (theme flash), hasheado com quebras LF como o Pages serve. |
| `X-Frame-Options: DENY` | aplicado de verdade | `frame-ancestors` **não bloqueia em Report-Only** (nenhum directive bloqueia nesse modo); o DENY dá a proteção real contra clickjacking/iframe. |
| `X-Content-Type-Options: nosniff` | nosniff | evita sniffing de MIME nas respostas. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` (site) / `no-referrer` (API) | vaza só a origem em navegação externa; na API, nada de referer. |
| `Permissions-Policy` | camera/microphone/geolocation/payment/usb/interest-cohort `=()` | desativa recursos do navegador que o site não usa. |
| `Strict-Transport-Security` | `max-age=31536000` | força HTTPS por 1 ano. Sem `includeSubDomains` (subdomínios podem não estar todos em HTTPS) e sem `preload` (não foi enviado às listas de preload). |
| `Cross-Origin-Opener-Policy` | `same-origin` | isola a janela de abas externas. |
| API: `content-security-policy` | `default-src 'none'; frame-ancestors 'none'` | respostas JSON não precisam de nenhum recurso. |
| API: `cross-origin-resource-policy` | `same-origin` | a API só é lida do próprio site e do bot (sem CORS novo). |

**Propositalmente AUSENTES:** `Cross-Origin-Embedder-Policy` e
`Cross-Origin-Resource-Policy` nos estáticos — poderiam quebrar as imagens de
`render.albiononline.com`.

## Por que a CSP está em Report-Only

A CSP bloqueante é um PR **seguinte**. Primeiro o dono abre o **preview** do
Pages, navega por todas as telas do site e olha a aba **Console do navegador**,
procurando violações de `Content-Security-Policy-Report-Only`. Se aparecer
violação, ajusta a allowlist (ou o código) antes de bloquear.

Conferir pelos cabeçalhos:

```bash
curl -sI https://<seu-site>.pages.dev/ | grep -i "content-security\|x-frame\|strict-transport\|x-content"
curl -sI https://<seu-site>.pages.dev/api/ | grep -i "content-security\|x-content\|referrer\|cross-origin"
```

No site estático você vê `content-security-policy-report-only` (e os demais);
a API deve mostrar `content-security-policy` (bloqueante, restritiva por ser
JSON) + `x-content-type-options: nosniff` + `referrer-policy: no-referrer` +
`cross-origin-resource-policy: same-origin`.

## Como promover a CSP a bloqueante

Em **UM commit**, renomear o cabeçalho em `apps/web/public/_headers`:
`Content-Security-Policy-Report-Only` → `Content-Security-Policy` (valor
inalterado, com o hash atualizado se o script inline mudou — o teste
`scripts/ci/security-headers.test.mjs` falha com "atualize o hash na CSP" se
precisar). Depois do merge, o Pages publica sozinho e a CSP passa a bloquear.

## Como reverter

- `git revert` do PR (remove o `_headers` e os cabeçalhos da API), ou
- rollback do deployment no painel do Pages (Deployments → versão anterior).

Como a CSP é só observação, não bloqueia nada; os que podem ter efeito visível
são `X-Frame-Options`, `nosniff`, HSTS e COOP (iframe, HSTS no navegador).

## Docs de referência

- Cloudflare Pages → Headers (`_headers`): https://developers.cloudflare.com/pages/configuration/headers/
- Cloudflare Pages → Build image (versões de runtime): https://developers.cloudflare.com/pages/configuration/build-image/
- MDN → Content-Security-Policy: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy
- MDN → frame-ancestors: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/frame-ancestors
- MDN → style-src-attr: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/style-src-attr
- MDN → Strict-Transport-Security: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security
