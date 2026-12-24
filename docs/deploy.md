# Runbook de deploy / atualização em produção

Passos para subir uma atualização depois de um merge na `main`. **O site
(Cloudflare Pages) tem deploy automático**: o projeto é Git-connected ao repo e
cada merge na `main` dispara build + publish sozinho (root `apps/web`, build
com `--prefix ../..`, output `dist`; as `functions/` vão junto). **Os Workers
(bot e api-limiter) também têm deploy automático por GitHub Actions**, com
aprovação manual do dono no Environment `production` (seções 5 e 6). O que fica
manual: registrar comandos do bot e a primeira execução do workflow de deploy.
Bot e site são independentes, mas **a ordem importa quando os dois mudaram**:
o workflow publica o limitador antes do bot; quando só o site mudou, esperar o
deploy do site terminar antes de atualizar o bot à mão, porque ele consome
a API do site em produção. (O PR da multi-região, por exemplo, exigiu site +
bot + `npm run bot:register`, pela nova descrição do `/config`; o PR seguinte,
do rodapé de região + best buy city, exigiu site + bot + `bot:register` de
novo — choices novas no `/craft`.)

## 1. Site e bot publicam separadamente

- O **site** (Pages, inclui as `functions/` da API) publica sozinho a cada
  merge na `main` — integração Git, nada a fazer.
- O **bot** e o **api-limiter** são Workers e só publicam com `npm run deploy`
  em `apps/bot` e `apps/api-limiter`, respectivamente.
- Sempre que um PR mudar `apps/bot` **ou o contrato de resposta de `/api/*`**,
  publicar o bot logo após o merge: o bot consome a API publicada, e versões
  desencontradas quebram comandos. Caso real: em 2026-12-16 o `/transmutar` em
  produção mostrava "Station fee NaN%" — o bot publicado em 07/12 lia
  `stationFeePct` e a API publicada em 09/12 passou a devolver
  `stationFeePer100Nutrition`.
- Ver a versão publicada do bot e reverter:

  ```
  cd apps/bot
  npx wrangler deployments list
  npx wrangler rollback <id-da-versão>   # id vem da saída do comando acima
  ```

## 2. Atualizar o repositório

```
git checkout main
git pull
```

## 3. Registrar os comandos do bot no Discord

**Rodar sempre que um PR mudar `apps/bot/scripts/register-commands.mjs`**
(comando novo, opção nova, descrição). O PUT substitui a lista inteira — os
comandos antigos saem e os novos entram de uma vez (hoje são 10, incluindo
`/config`):

```
npm run bot:register
```

- Lê `DISCORD_BOT_TOKEN` e `DISCORD_APPLICATION_ID` de `apps/bot/.dev.vars`
  (ou do ambiente). O arquivo não existe por padrão (é gitignored); criá-lo a
  partir de `apps/bot/.dev.vars.example` quando preciso. Esse token só é usado
  **aqui, na máquina de quem registra os comandos** — nada em `apps/bot/src`
  o referencia (o segredo do Worker não inclui token de bot).
- **Cache do cliente do Discord:** os comandos são globais e o cliente pode
  demorar (até ~1h) para mostrar a lista nova. `Ctrl+R` no Discord acelera.
- Se o token for RESETADO no Developer Portal, basta rodar este registro de
  novo com o token novo (env ou `apps/bot/.dev.vars`); nada em produção muda.

## 4. Site + API (Cloudflare Pages) — automático

**Nada a fazer**: PRs que tocam `apps/web/` (funções da API ou interface) sobem
sozinhos quando o merge entra na `main`. Acompanhar o build no dashboard
(Workers & Pages → `albion-market-web` → Deployments) e verificar o healthcheck
depois: `https://albion-market-web.pages.dev/api/` deve listar todos os
endpoints vigentes.

- **Node do build fixado por arquivo**: o painel do projeto não gerencia
  variáveis de ambiente (aparece "gerenciado via wrangler.toml; só segredos no
  dashboard"), então o Node do build do Pages é fixado pelos arquivos
  `.node-version` (na raiz e em `apps/web/`) com `24`, alinhados com o
  `engines` da raiz e com a CI. Doc: Cloudflare Pages → Build image
  (https://developers.cloudflare.com/pages/configuration/build-image/). Segundo
  essa doc em 2026-11-28, o default do build v3 é Node 22.23.4 — não é fato
  permanente; o log do build do preview prova qual versão foi lida.
- O aviso "chunks larger than 1600 kB" do Vite é esperado (índices de itens
  gerados são pesados) e não impede nada.
- **Fallback de emergência** (Git integration fora do ar, rollback pontual):

```
npm run build:web
cd apps/web
npx wrangler pages deploy dist
```

## 5. Bot (Worker)

**Automático desde 2026-12**: um merge na `main` que tocar `apps/bot/` (exceto
`*.md`) dispara o workflow **Deploy Workers** (`.github/workflows/deploy-workers.yml`),
que roda os testes e o build de dry-run do bot e **só publica depois da
aprovação do dono no Environment `production`** — um clique no run do GitHub
Actions. A ordem é sempre **limitador antes do bot**. Alternativa manual:

```
cd apps/bot
npm run deploy
```

- O registro de comandos do Discord (`npm run bot:register`, seção 3) continua
  **manual e fora do GitHub**: o token do bot não existe como segredo do
  Actions. Se `apps/bot/scripts/register-commands.mjs` mudou, o job `changes`
  do workflow avisa no resumo do run para rodar o registro depois do deploy.
- Smoke test opcional: com a variável `BOT_URL` definida no Environment
  `production`, o workflow confere que a URL responde com o corpo
  `albion-market-bot online`. Sem a variável, o passo é pulado.
- O bot é HTTP puro (sem gateway): ele nunca aparece "online" no Discord —
  isso é normal e não indica nada.
- O que o Worker usa do Discord é a assinatura Ed25519 (public key e
  application id, já em `wrangler.toml`); o followup do `/oportunidades`
  monta a URL do webhook com o `application_id` e o `interaction_token` da
  própria interação — o código do Worker não lê token de bot.

### 5a. KV do painel de configurações (uma vez só)

O `/config` salva o idioma E a região de mercado por usuário em Workers KV. O
binding `USER_SETTINGS` é opcional — sem ele o bot funciona e usa o idioma do
Discord / região `west` de cada um, mas a escolha não persiste. **O bloco
`[[kv_namespaces]]` está declarado em `apps/bot/wrangler.toml`.** O comando
abaixo só é necessário numa conta nova —
nele, o `id` do namespace criado substitui o atual no bloco
`[[kv_namespaces]]`. Depois faça `npm run deploy` de novo (o binding entra
junto do worker):

```
cd apps/bot
npx wrangler kv namespace create USER_SETTINGS
```

### 5b. compatibility_date e smoke do runtime

- Mantenha `compatibility_date` atualizado de forma deliberada: escolha uma data
  suportada pelo workerd da versão do Wrangler instalada e já provada em
  produção; nunca use uma data futura ou posterior à suportada pelo binário.
  Antes de mudar, revise as flags em
  https://developers.cloudflare.com/workers/configuration/compatibility-flags/
  e rode `npm run test:bot-runtime` **e** `npm run test:pages-runtime` com a data
  antiga e de novo com a nova. Os smokes usam somente loopback, geram dados
  fictícios quando necessário e matam os processos e filhos ao final. As
  avaliações estão em [compatibilidade-bot-2026-11-25.md](compatibilidade-bot-2026-11-25.md)
  e [compatibilidade-pages-2026-11-25.md](compatibilidade-pages-2026-11-25.md).
- Bot, Pages e api-limiter estão em `2026-11-25`; o teste
  `scripts/ci/compatibility-dates.test.mjs` impede que uma das três datas fique
  para trás ou seja mascarada por comentário.
- Na API, respostas de sucesso mantêm
  `public, s-maxage=60, stale-while-revalidate=300`; respostas com status >= 400
  usam `no-store`.

## 6. Rate limiter (Worker interno)

**Automático desde 2026-12**: o mesmo workflow **Deploy Workers** publica o
limitador quando um merge na `main` tocar `apps/api-limiter/` (exceto `*.md`),
com testes e build de dry-run antes e aprovação no Environment `production`.
Alternativa manual:

```
cd apps/api-limiter
npm run deploy
```

Smoke test opcional: com `SITE_URL` definida no Environment, o workflow confere
que `GET ${SITE_URL}/api/search?q=T4_BAG` responde 200 (o limitador não tem
endpoint público próprio).

### 6a. Ver e reverter versões publicadas

```
cd apps/bot            # ou apps/api-limiter
npx wrangler deployments list
npx wrangler rollback <id-da-versão>   # id copiado da saída acima; nunca inventar
```

O workflow marca cada versão com `--message "git <sha curto>"` para casar a
versão publicada com o commit.

### 6b. Primeira execução (validar token e permissões)

**A primeira execução é sempre por `workflow_dispatch`** — nunca por merge:
Actions → Deploy Workers → Run workflow → `api-limiter`, aprovar no
Environment, conferir; repetir com `bot`. Assim o token e as permissões do
Environment são validados sem pressa de merge. O deploy manual com
`npm run deploy` (seções 5 e 6) é só a alternativa geral para qualquer outra
situação — não é exigido na primeira execução.

### 6c. Limitações conhecidas do deploy automático

**Concorrência do GitHub Actions** (doc oficial "Control the concurrency of
workflows and jobs", https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency,
consultada em 2026-12-17): "Any existing pending job or workflow in the same
concurrency group ... will be canceled and the new queued job or workflow will
take its place" e "Ordering is not guaranteed". Duas consequências para o
grupo `deploy-workers`:

1. **Run antigo aprovado tarde**: se dois merges tocarem os Workers em
   sequência, o run do primeiro pode ficar pendente na fila e, quando
   aprovado tarde, publicar código mais velho por cima do novo (a ordem de
   execução não é garantida).
2. **Run pendente substituído**: o run pendente que der lugar ao novo é
   cancelado, e cada run só enxerga o diff BEFORE..SHA do próprio push —
   então a mudança daquele push não chega a ser publicada por ninguém.

**A guarda de run obsoleto** (passo "Guarda de run obsoleto" nos dois jobs de
deploy, `scripts/ci/assert-main-tip.mjs`) fecha a primeira lacuna: antes de
publicar, compara o commit disparado com `git ls-remote origin refs/heads/main`
e recusa o deploy (fail-closed) se a main avançou. Quando a guarda recusar,
publicar o estado atual: Actions → Deploy Workers → Run workflow → **both**
(publica limitador e depois bot, sem segredos em risco — é o mesmo caminho
aprovado do Environment).

**Recomendação operacional**: antes de mergear outro PR que toque os Workers,
aprovar ou rejeitar o run pendente de `Deploy Workers` — assim a fila de
concorrência nunca acumula runs cuja ordem fique ambígua.

## 7. Verificação pós-deploy

- Healthcheck da API: `curl https://albion-market-web.pages.dev/api/`
- Logs ao vivo do bot: `cd apps/bot && npx wrangler tail --format pretty`
  (usar um comando no Discord e ver a interação chegar)
- Última versão publicada: `cd apps/bot && npx wrangler deployments list`
- Testar no Discord os comandos tocados pelo update.

## Deploy NÃO é deste runbook

- `npm run build:data` (regenerar dados dos dumps) — só quando os dumps do
  jogo atualizarem; requer rede e os artefatos derivados entram no MESMO
  commit da mudança.
- Segredos em produção (`wrangler secret put`) — só quando um segredo mudar;
  nunca commitar `.dev.vars`.
