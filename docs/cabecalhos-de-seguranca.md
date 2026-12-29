# Cabeçalhos de segurança do site e da API

Dois canais distintos (o `_headers` do Pages **não** se aplica a Pages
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
| `Content-Security-Policy` | `default-src 'none'` + allowlist | CSP **bloqueante**. A allowlist foi provada no modo de observação: só `render.albiononline.com` é carregado de fora (imagens de itens); os demais domains são só links de navegação; não há fontes externas, analytics ou fetch externo. O hash `sha256-…` cobre o único script inline (theme flash), hasheado com quebras LF como o Pages serve. |
| `X-Frame-Options: DENY` | aplicado de verdade | `frame-ancestors 'none'` agora também bloqueia por estar na CSP bloqueante; o DENY mantém a proteção legada contra clickjacking/iframe. |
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

## CSP bloqueante: como verificar

A CSP do site agora **bloqueia** recursos que não casam com a allowlist. Antes
do merge, o dono deve abrir o **preview** do Pages com o **Console do navegador**
aberto, navegar por todas as telas e confirmar que as imagens dos itens de
`render.albiononline.com` carregam e que não aparece nenhum `Refused to ...`.
Mensagens com `[Report Only]` não devem existir nesta versão.

Conferir pelos cabeçalhos:

```bash
curl -sI https://<seu-site>.example.com/ | grep -i "content-security\|x-frame\|strict-transport\|x-content"
curl -sI https://<seu-site>.example.com/api/ | grep -i "content-security\|x-content\|referrer\|cross-origin"
```

No site estático você deve ver `content-security-policy` (bloqueante) e **não**
`content-security-policy-report-only`; a API mantém sua CSP restritiva + nosniff
+ `referrer-policy: no-referrer` + `cross-origin-resource-policy: same-origin`.

O hash do script inline é calculado sobre o conteúdo EXATO entre as tags,
normalizando CRLF para LF (o Pages serve LF). Se o script inline mudar, o teste
`scripts/ci/security-headers.test.mjs` falha com "atualize o hash na CSP".

## Verificador do HTML estático

`scripts/ci/html-csp-check.mjs` analisa o `dist/index.html` real sem depender de
uma regexp de `<script>` sem atributos. Ele reconhece tags e atributos sem
diferenciar maiúsculas, com espaços extras, aspas simples/duplas e atributos em
qualquer ordem. Exige um único script inline com hash na `script-src`, scripts e
links de recursos relativos à raiz, imagens relativas ou `data:`, e rejeita
`<style>`, `<base>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, atributos de
evento e URLs `javascript:`. `scripts/ci/html-csp-check.test.mjs` contém fixtures
hostis para essas variações; o `index.html` real deve ser aceito.

## Como reverter

- Para voltar **somente a CSP** a modo de observação, renomear
  `Content-Security-Policy` → `Content-Security-Policy-Report-Only` em **UM
  commit**, sem mudar nenhuma diretiva. Os testes devem ser ajustados junto para
  aceitar a versão Report-Only e proibir a coexistência das duas.
- Para reverter o PR inteiro: `git revert` do merge.
- Ou fazer rollback do deployment no painel do Pages (Deployments → versão
  anterior).

Como a CSP agora bloqueia, uma allowlist incompleta pode recusar recursos
visivelmente; se aparecer `Refused to ...`, reverta ou ajuste a allowlist com
revisão antes de tentar bloquear de novo.

## Docs de referência

Consultadas em **2026-12-21**:

- Cloudflare Pages → Headers (`_headers`): https://developers.cloudflare.com/pages/configuration/headers/
- Cloudflare Pages → Build image (versões de runtime): https://developers.cloudflare.com/pages/configuration/build-image/
- W3C CSP 3 → `script-src` e hashes que casam com o bloco inline: https://www.w3.org/TR/CSP3/#script-src e https://www.w3.org/TR/CSP3/#hash-source
- MDN → Content-Security-Policy: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy
- MDN → `script-src`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/script-src
- MDN → `style-src` (inclui `<style>` e atributos `style=`; espaços em branco importam para hashes): https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/style-src
- MDN → `style-src-attr` (somente atributos `style=`, não `<style>`): https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/style-src-attr
- MDN → `frame-ancestors`: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/frame-ancestors
- MDN → Strict-Transport-Security: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security
