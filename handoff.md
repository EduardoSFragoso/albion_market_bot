# handoff.md — contrato vivo do projeto

Leia este arquivo **antes** de mexer no repositório. Ele descreve estrutura, comandos,
contratos que não podem quebrar, armadilhas conhecidas e pendências. Atualizar **na
mesma alteração** que mudar algo estrutural (regra do [AGENTS.md](AGENTS.md)).

## Estado depois da auditoria (2026-12)

Este bloco resume o estado verificado em 2026-12-27; o histórico anterior é
preservado abaixo. O relatório final e as correções de conferência estão em
[docs/auditoria-2026-12.md](docs/auditoria-2026-12.md).

### Produção e publicação

- **Site e API (Pages):** projeto Git-connected; merge na `main` dispara build e
  publish. Root `apps/web`, build `npm ci --prefix ../.. && npm run build:web --prefix ../..`,
  output `dist`; Node 24 fixado por `engines`, `.node-version` na raiz e em
  `apps/web/` e pela CI. A configuração efetiva do painel não foi auditada.
- **Workers (bot e api-limiter):** workflow **Deploy Workers** no push da `main` ou
  `workflow_dispatch`, com aprovação no Environment `production`; o limitador
  publica antes do bot. O registro dos comandos continua manual e usa o token
  somente na máquina de quem registra.
- **Desktop:** workflow **Desktop release** com prepare → build → verify-artifacts
  → publish, Environment `release`, checksum SHA-256 e atestado de procedência.
  O `workflow_dispatch` tem `modo=ensaio` (sem publicar) e `modo=publicar`; push
  de tag `desktop-v*` também publica. O release atual é `desktop-v0.2.0` (2026-12-27,
  commit `7d121a7`); `desktop-v0.1.4` é anterior. O ZIP 0.2.0 passou no SHA-256
  publicado e o executável confirma Go 1.27.5, Wails v3.1.0 e nats.go 1.56.0.
- **Segurança:** CSP bloqueante no site e cabeçalhos de segurança na API;
  Security audit informativo e Dependabot completo. Detalhes em
  [docs/cabecalhos-de-seguranca.md](docs/cabecalhos-de-seguranca.md).

### PR 12 — websocket local (`fix/desktop-ws-local`)

- O servidor opt-in usa um mux próprio e escuta somente em `127.0.0.1:8099`, com
  timeouts e listener criado antes do `Serve`; falha de porta desativa o websocket
  sem derrubar o aplicativo. `CheckOrigin` valida HTTP(S) e o host sem fatiar.
  A fila de saída de 256 mensagens desconecta clientes lentos sem bloquear os
  demais; a carga completa de 200×1.000×100 KiB é opt-in e usa ritmo de 10 ms.
- **Estado:** implementação mergeada no #122 e incluída no release 0.2.0; o teste
  manual específico com cliente na porta 8099 não foi registrado neste fechamento.

### PR 13 — cache de erros e compatibility_date do bot

- A API usa `no-store` para respostas com status >= 400 e mantém o cache público
  dos sucessos. O bot foi para `2026-11-25` depois do smoke real nas duas datas;
  o Pages foi atualizado em PR próprio (PR 17, abaixo). Detalhes e as 85 flags do
  bot: [compatibilidade-bot-2026-11-25.md](docs/compatibilidade-bot-2026-11-25.md).
- **Estado:** deploy automático ativado e runs recentes do Deploy Workers concluídos;
  a validação manual no Discord não foi reexecutada neste fechamento.

### PR 14 — arquivos privados e URLs sem credenciais (`fix/desktop-arquivos-privados`)

- `internal/privatefs` cria novos arquivos com `0600` e pastas com `0700`; o log,
  a gravação bruta de `-record` e o estado da janela usam esse pacote. Escritas de
  estado são atômicas. Abrir um arquivo existente não muda seu modo atual; em
  sistemas que respeitam `FileMode`, novos arquivos ficam privados.
- No Windows, `FileMode` não substitui a ACL: a proteção efetiva depende da pasta
  de extração. URLs de ingestão têm userinfo e query sensíveis mascarados nos logs
  HTTP, HTTP+PoW e NATS; entradas inválidas aparecem somente pelo tamanho.
- **Estado:** o release 0.2.0 contém os arquivos privados e a redação de URLs;
  a ACL efetiva da pasta de extração continua não confirmada. O arquivo de `-record`
  pode conter jogadores e e-mails e não deve ser compartilhado.

### PR 15 — checkouts sem credenciais persistidas (`chore/zizmor-artipacked`)

- Os dois checkouts de `ci.yml` e o checkout de `codeql.yml` usam
  `persist-credentials: false`, mantendo SHAs fixados. Todos os demais workflows
  já seguiam a mesma regra; nenhum job precisa de credenciais git após o checkout.
- `scripts/ci/zizmor-baseline.json` está vazia (`[]`). O teste
  `checkout-credentials.test.mjs` valida todos os workflows reais e a baseline;
  qualquer achado novo do zizmor falha o job e só entra na baseline com
  justificativa no PR. A forma `"false"` entre aspas é aceita deliberadamente
  porque o zizmor a normaliza para `false`; `true`, opção comentada ou ausente
  são rejeitados pelos testes. Detalhes em
  [docs/configuracao-repositorio.md](docs/configuracao-repositorio.md).

### PR 16 — arrays aninhados sem corpo (`docs/photon-arrays-sem-corpo`)

- A decisão é manter o clamp de contagem e o orçamento de alocações: a premissa
  de 1 byte por elemento não vale para null, bools constantes e zeros, mas não
  há evidência de tráfego real com esse formato. Comentários, testes de regressão
  e [desktop-client/docs/photon-arrays.md](desktop-client/docs/photon-arrays.md)
  documentam o truncamento e preservam arrays válidos com elementos com corpo.
- **Dono:** se o app mostrar dados faltando de um evento com arrays, reportar o
  evento e o arquivo de gravação (`RecordPath`, definido por `-record`) para
  reavaliar a decisão. O arquivo bruto pode conter dados de jogadores.

### PR 17 — compatibility_date das Pages (`chore/compat-pages`)

- Bot, Pages e api-limiter estão em `2026-11-25`. O smoke real das Pages Functions
  foi executado com a data antiga e com a nova, incluindo cache de erros, carga,
  429, fail-closed e `_headers`; a avaliação das 85 flags e o probe do cache
  concorrente estão em
  [compatibilidade-pages-2026-11-25.md](docs/compatibilidade-pages-2026-11-25.md).
  O teste das três datas lê os arquivos reais e não aceita comentário.
- **Estado:** deploy do Pages é automático e a configuração de build usa `npm ci`.
  A conferência manual do preview e de produção não foi reexecutada neste fechamento;
  previews públicos e configuração efetiva continuam como risco aceito documentado.

### PR 18 — Wails v3.1.0 (`build/wails-3.1.0`)

- O desktop foi atualizado para o par estável `wails/v3` `v3.1.0` +
  `@wailsio/runtime` `3.1.0`, com bindings regenerados pela CLI da mesma versão.
  As APIs usadas pelo app continuam presentes; não houve mudança manual em
  `albiondata-client.go` nem nos usos de Events/Dialogs/Browser.
- Os ignores do Dependabot para o Wails foram removidos. O teste
  `scripts/ci/wails-contract.test.mjs` travou a consistência entre serviços Go,
  bindings, eventos do frontend e versões do Go/npm.
- O comando e a checklist manual estão em
  [desktop-client/docs/migracao-wails-3.1.0.md](desktop-client/docs/migracao-wails-3.1.0.md).
- **Estado:** o release 0.2.0 foi ensaiado/publicado pelo dono e o app foi aberto
  manualmente com sucesso; o atestado foi confirmado pelo dono. A CI compila o app,
  mas não abre a interface; detalhes individuais da checklist não foram reexecutados aqui.

### PR combinado — Wails v3.2.0 (`build/wails-3.2.0-combined`)

- Combina os PRs #140 e #141: o desktop passa ao par `wails/v3` `v3.2.0` +
  `@wailsio/runtime` `3.2.0`, com a CLI da mesma versão usada para regenerar os
  bindings. O PR #139 é independente e já está mergeado.
- Não houve mudança manual em `albiondata-client.go` nem diff semântico nos
  bindings. O comando, as dependências e a checklist manual estão em
  [desktop-client/docs/migracao-wails-3.2.0.md](desktop-client/docs/migracao-wails-3.2.0.md);
  o documento 3.1.0 permanece como histórico.
- **Dono:** executar a checklist do Windows antes do merge e reportar cada item.
  Este PR não cria tag, release nem deploy; o app instalado só muda com um release
  `desktop-v*` posterior.

### Correção de vulnerabilidade npm — `ws` (`fix/npm-ws-dos`)

- O override restrito `miniflare.ws` para `8.23.4` corrige o achado de DoS sem
  downgrade do Wrangler; o lock resolve `node_modules/ws` na versão corrigida.
- `npm audit` da raiz e do frontend desktop passaram sem vulnerabilidades; o smoke
  real das Pages Functions e a suíte de scripts continuaram verdes.

### Correção de vulnerabilidade Go — `x/crypto` (`fix/go-x-crypto`)

- `golang.org/x/crypto` foi atualizado de `v0.57.0` para `v0.62.0`; `x/term` e
  `x/text` acompanharam as dependências, sem mudança no código do app.
- O `govulncheck -show verbose ./...` passou sem achados, inclusive no módulo
  requerido que antes aparentava o aviso de `openpgp`.

### PR 19 — medição do limitador (`docs/medicao-limitador`)

- O smoke local prova a ligação do peso: 60 respostas de `/search` antes do primeiro
  429 (requisição 61) e 6 respostas inválidas de `/rank` antes do primeiro 429
  (requisição 7). Isso é regressão do workerd, não prova de produção.
- A sonda manual e os testes com servidor falso estão em `scripts/ops/`; o protocolo,
  as hipóteses de IP e a árvore de decisão estão em
  [docs/limitador-medicao.md](docs/limitador-medicao.md).
- A medição manual foi feita pelo dono em 2026-12-26; os resultados e a decisão de
  risco aceito estão registrados no PR 20. Nenhum comportamento de produção foi
  alterado.

### PR 20 — resultado da medição do limitador (`docs/limitador-resultado`)

- A sonda ganhou `--fresh-connections`, com `Connection: close` e agente sem
  keep-alive por requisição, além de blocos de status e interpretação revisada para
  contadores aproximados por instância.
- O dono mediu em 2026-12-26: a leitura antiga de peso não aplicado foi revista;
  a hipótese é que conexões novas alcancem instâncias diferentes. A medição do bot
  no Discord não foi feita e não há sinal de abuso.
- **Decisão do dono: RISCO ACEITO.** Um Durable Object para contagem exata foi
  descartado por complexidade e custo de uma chamada extra por requisição. Reabrir
  somente com aumento de chamadas ao AODP, relatos de usuários ou picos por IP.
  Detalhes em [docs/limitador-medicao.md](docs/limitador-medicao.md).

### PR 21 — fechamento da auditoria (`docs/fechamento-final`)

- O retrato final substitui a lista desatualizada de pendências, registra o release
  `desktop-v0.2.0` e separa riscos aceitos, pendências do dono e Não verificado.
- `scripts/ci/docs-hygiene.test.mjs` impede domínios públicos de Cloudflare, e-mails reais,
  IDs isolados, caminhos pessoais e tokens nos Markdown; entra em `test:ci-scripts`.
- **Dono:** revisar o retrato e as confirmações externas antes do merge; não há deploy
  nem release associado a este PR.

### Pendências manuais do dono — concluídas

Confirmadas pelo dono no fechamento de 2026-12: Environments `production` e `release`
com revisor obrigatório; segredos de Environment da Cloudflare; ruleset de tags
`desktop-v*`; build do Pages com `npm ci`; remoção do `DISCORD_BOT_TOKEN` do Worker;
ensaio e publicação do `desktop-v0.2.0`; checksum, atestado e abertura manual do app.

### Pendências aceitas

**Dono**
- Token da Cloudflare dos deploys sem data de expiração: trocar por volta de 12
  meses (docs/configuracao-repositorio.md).
- Previews do Pages públicos (sem Cloudflare Access): risco baixo aceito; a
  configuração efetiva do painel não foi auditada.
- Access-Control-Allow-Origin: * na API pública, sem cookies: risco baixo aceito.
- Limitador aproximado por instância/localidade: risco aceito; hipótese e resultados
  em [docs/limitador-medicao.md](docs/limitador-medicao.md), PRs #135 e #137.
  Reabrir com aumento de chamadas ao AODP, relatos de usuários ou picos por IP.
- ACL efetiva da pasta de extração no Windows não confirmada; modos `0600`/`0700`
  não substituem ACL. Executável sem assinatura de código: integridade por SHA-256
  e atestado confirmado pelo dono.
- `zizmor --offline --persona pedantic` retorna 13 achados (9 informativos, 3 baixos,
  1 médio); o modo padrão e a baseline vazia passam. Não tratar o pedante como limpo.

**Próxima IA (cada item em PR próprio, com passo 0 e mutação)**
- Arrays aninhados de tipos sem corpo: decisão documentada no PR #130; reavaliar
  somente com evidência de tráfego real ([desktop-client/docs/photon-arrays.md](desktop-client/docs/photon-arrays.md)).
- Lacunas conhecidas de teste: parâmetro depois de array aninhado vazio; evento Go
  presente apenas em comentário de fim de linha.
- govulncheck: código afetado = 0; há 1 vulnerabilidade em módulo requerido que o
  código não chama. Manter no Dependabot.

### Verificação e rollback

Os runbooks e os comandos já documentados estão em
[docs/deploy.md](docs/deploy.md) e
[docs/cabecalhos-de-seguranca.md](docs/cabecalhos-de-seguranca.md).

```bash
npm run typecheck
npm run test:ci-scripts
(cd desktop-client && go vet ./... && go test ./...)
(cd apps/bot && npx wrangler deployments list)
(cd apps/bot && npx wrangler rollback <id-da-versão>)
curl -sI <url>
```

Site: rollback do deployment no Pages ou `git revert`. Workers: listar deployments
e fazer rollback pelo ID copiado. Desktop: publicar uma versão nova; o ruleset
ativo de tags `desktop-v*` bloqueia apagar e atualizar tags.

### Regra de trabalho

- Um PR por risco.
- Passo 0 com prova de premissa antes de editar.
- Mutação em cópia descartável, restaurando o original depois.
- Teste do artefato real (dist, Function, workflow ou binário), não só do código-fonte.

## Ponto salvo — 2026-11-29 (catálogo confirmado pelo scan do mercado)

- O scan local de Thetford continha 305.046 registros válidos e 7.028 IDs distintos; nenhum dado bruto, preço ou ordem foi incluído no repositório.
- O catálogo agora inclui 69 IDs exatos observados no mercado. IDs sem tradução no dump oficial usam o próprio ID como nome; não foram inventadas traduções.
- `build-data.mjs` permite tokens apenas quando listados em `packages/core/data/market-confirmed-item-ids.json`; recursos só convertem `_LEVELn` em `@n` nas famílias conhecidas. O nível explícito do dump gera a forma exata do ID de mercado.
- A regeneração com o dump comunitário atualizado também acrescentou 23 outros registros disponíveis nessa fonte e removeu seis IDs incorretos de extratos/molhos T1 com `@n`; esses 23 não são alegados como observados no scan.
- Totais gerados: 11.244 itens e 9.097 receitas. O fixture versionado contém somente os 69 IDs; o dump bruto fica local/ignorado.
## Ponto salvo — 2026-11-26 (CodeQL + CI do app desktop)

- PR #29 restaurou o CodeQL avançado; Default setup foi desabilitado. O ruleset exige
  `check` e `Analyze (javascript-typescript)` — preserve esse nome e integração.
- PR #30 incluiu Go na matriz CodeQL e corrigiu os dois achados `go/incorrect-integer-conversion`
  em `client/config.go`; `parseDebugID` limita a entrada a `uint16`, e os testes provam
  rejeição de valores fora da faixa e precedência da blacklist. A API do GitHub confirmou
  zero alertas Code Scanning abertos após a análise de `main`.
- PR #28 atualizou `golang.org/x/crypto` para `v0.52.0`; a API do GitHub confirmou zero
  alertas Dependabot abertos em 2026-11-26.
- A CI usa um check agregado obrigatório `check`: exige a suíte core/web em Ubuntu e o job
  `desktop-client-windows`, que executa `npm ci`, testes/build do frontend, `go test ./...`
  e compila o executável Wails sem iniciá-lo. O frontend é compilado antes dos testes Go
  porque o pacote raiz incorpora `frontend/dist`.

## Ponto salvo — 2026-11-26 (após merge e deploy)

- PR #21 (`codex/api-rate-limiter`) foi mesclado em `main` no commit `a327a67`.
  As verificações obrigatórias do PR passaram.
- Worker privado `albion-market-api-limiter` publicado no Cloudflare. As Pages de
  produção publicaram o commit mesclado e receberam o Service Binding `API_LIMITER`.
  Smoke test HTTPS ao endpoint `/api/search` na implantação específica retornou `200`.
- O limite é best-effort: 60 unidades por 60 segundos e por IP; `/rank` consome 10.
  Não foi feito teste de carga para provocar `429` em produção. O comportamento `429`
  está coberto pelos testes do Worker; o limitador é aproximado por localidade Cloudflare.
- Verificações locais: typecheck, sanity do core, testes de bot/API/cache/validação e
  builds passaram; `npm audit` reportou zero vulnerabilidades. O sanity do core precisou
  ser executado fora do isolamento do ambiente; isolado, Node pode falhar com
  `uv_os_get_passwd returned ENOMEM`. O build web mantém um aviso de chunk grande.
- A alteração também invalida cálculo de `/craft` quando preços estão ausentes ou velhos,
  valida cidades em `/craft` e `/rank`, limita o corpo de interações do bot a 64 KiB,
  limita chamadas AODP únicas em voo a 64 por isolate e valida preferências locais do
  navegador. O Worker do bot foi modularizado e seus comandos foram caracterizados.

## 1. Visão geral

Toolkit de mercado do Albion Online (multi-região: `west` Américas, `europe`
Europa, `east` Ásia — seletor no site e no painel /config do bot): site com
calculadoras + bot do Discord, pareados, ambos consultando o mesmo backend.

```
Discord  ─┐
          ├─► apps/web/functions/api/*  (Pages Functions, proxy cacheado do AODP)
Site     ─┘         ├─► apps/api-limiter (Worker interno; rate limit por IP)
                    └─► packages/core (@albion/core) ──► west.albion-online-data.com
```


- **Regra central (DRY):** toda lógica de negócio (impostos, RRR, parsing de IDs,
  convenções de preço) vive em `packages/core`. Site e bot não duplicam cálculo.
- Ver [docs/auditoria-infra.md](docs/auditoria-infra.md) (segurança/infra) e
  [docs/configuracao-repositorio.md](docs/configuracao-repositorio.md) (remoto/proteções).

## 2. Estrutura

```
packages/core/            @albion/core
  scripts/build-data.mjs  baixa dumps (ao-data/ao-bin-dumps) e gera src/data/*.json
  src/api.ts              fetchPrices/fetchHistory/fetchGold, MAIN_CITIES (cache LRU em memória: até 256 chaves; preços 90s, história 600s, gold 300s; chamadas idênticas concorrentes são deduplicadas)
  src/items.ts            índice de itens + RECIPES, searchItems (aceita sufixo .1/@n), displayName (pt/en), iconUrl
  src/calc/craft.ts       calcCraft, cheapestCityFor, unitPrice/livePrice, RRR_PRESETS, SALES_TAX, SETUP_FEE
  src/calc/flip.ts        calcBestFlip, calcFlipBetween, craftMaterialCost (custo de materiais por cidade mais barata, RRR)
  src/calc/rank.ts        rankOpportunities/rankUniverse/scoreFlipItem, RANK_GROUPS/rankGroupPredicate — scan em massa de oportunidades (FLIP: instant buy → instant sell)
  src/calc/enchant.ts     compareEnchants/enchantFamilyIds — comprar pronto vs. craftar por nível (.0–.3); EnchantRow.buyPlan agrupa por cidade o que comprar (craftMaterialCost.plan: cidade mais barata por insumo, quantidade efetiva com RRR, sem a prata fixa)
  src/calc/refining.ts    calcRefining — refino (RRR na receita, taxa da estação, custo/lucro)
  src/calc/journals.ts    calcJournal, journalPriceIds, JOURNAL_TYPES, JOURNALS — calculadora de diários/trabalhadores (lootlist gerada do dump + preços AODP)
  src/calc/transmute.ts   planTransmute, calcTransmute, transmuteResourceId — transmutação de recursos (caminho mais barato, taxa da estação em %)
  src/data/items.json     11.244 itens (nomes PT-BR) — GERADO, não editar à mão
  src/data/recipes.json   9.097 receitas — GERADO; inclui alternativas e limites individuais de RRR
  src/data/journals.json  133 diários de trabalhador (lootlist com pesos, baselootamount, maxfame e custo NPC, dos <journalitem> do dump) — GERADO; alimenta calc/journals.ts
  src/data/transmute.json taxas base de transmutação (115 recursos → 191 conversões, das receitas com botão TRANSMUTE do dump) — GERADO; alimenta calc/transmute.ts
  src/data/factions.json  lojas de facção das cidades (58 itens: capas FW, token, mounts baby, baús, vanity — currency FACTION_<CIDADE> do dump) — GERADO; alimenta calc/faction.ts
  test/sanity.ts          rede de segurança (npx tsx)
apps/web/                 site (Vite + React + Tailwind v4)
  functions/api/[[route]].ts   backend compartilhado site+bot
  src/components/         SearchBar, CraftPanel, FlipPanel, HistoryPanel, OpportunitiesPanel (FLIP: instant buy numa cidade → instant sell noutra. UM scan cobre as 5 qualidades (`quality=all`) e o resultado fica em cache EM MEMÓRIA por (tier, encantamento, escopo) — revisitar combinação já escaneada é instantâneo, sem re-scan; qualidade (com opção "Todas" = melhor flip por item), categoria e ordenação são filtrados/ordenados NO CLIENTE sem tocar na rede; encantamento e escopo disparam rescan automático (servido do cache se já visitado), tier fica no botão; seletor de qualidade rotulado com os nomes do jogo (Normal a Obra-prima, `QUALITY_LABELS` exportado do i18n) e dropdown de escopo de cidades — safe (padrão, sem Caerleon/BM nos dois lados) / all / risky (venda só em Caerleon+BM); filtros por RANK_GROUPS; scan manual — só o botão dispara /api/rank, com coluna de frescor por scannedAt; ordenação por lucro líquido ou margem %; cada linha abre um card com o HistoryPanel do item na qualidade escaneada; a busca do topo abre o item no Craft), EnchantPanel, RefiningPanel, JournalsPanel (diários de trabalhador: coleta, pesca, craft, mercenário e troféu — todos com lootlist do dump), TransmutePanel (transmutação de recursos: caminho mais barato, taxa da estação em %, comparação com comprar o destino direto), FactionPanel (lojas de facção: prata por 1.000 Favor; a Energia Engarrafada — 150 Favor = 1 SE — é a PRIMEIRA LINHA da tabela na visão "todas" e a nota acima explica só a referência; cálculo local instantâneo sobre preços buscados na montagem — a aba já abre preenchida com a última opção, e modo de venda/risco recalculam sem nova busca; itens sem preço vivo (baús/vanity não-tradeáveis) ficam fora da tabela; tabela é `table-fixed` com colunas % justamente para não estourar a página), GoldWidget (resumo do ouro no header + popover de histórico), IslandGuide (guia de ilhas). **Filtros dos painéis persistem em localStorage** (`usePersistedState`, prefixo `vibe-market:`) — só estado de CONTROLE (cidades, modos, tiers, quantidade); dados buscados e loading/error ficam fora
  src/i18n.ts             dicionário PT/EN (site tem toggle de idioma + tema claro/escuro)
apps/api-limiter/         Worker interno sem URL pública, chamado por Service Binding das Pages Functions
  src/worker.ts           rate limit aproximado por IP: 60 unidades/60s; /rank custa 10
apps/bot/                 Worker puro (sem SDK): Ed25519 + comandos /preco /craft /lucro /encantamento /oportunidades /diarios /transmutar /fundicao /faccao /config
  src/worker.ts           verificação de assinatura com janela temporal de ±5 min, PING, handlers; /oportunidades usa DEFERRED (type 5) + followup via webhook da interação; interações de COMPONENTE (type 3, painel /config) atualizam a própria mensagem (type 7)
                          Comandos com opções ENXUTAS de propósito: cidade de compra/quantidade/taxa/encantamento ficam no site — na API, buyCity ausente elege a cidade mais barata automaticamente e sellCity padrão é `best` (journals/transmutar)
  src/i18n.ts             dicionário PT/EN do bot (independente do i18n.ts do site); t(locale, key, vars) com placeholders {nome} + rótulos de domínio (journals/recursos/foundry)
  src/settings.ts         idioma e região por usuário em Workers KV (binding opcional USER_SETTINGS, chaves `lang:<userId>` e `region:<userId>`); sem preferência, cai no `locale` do Discord / `west`
  src/config.ts           painel /config ephemeral (estilo bots de notificação): 2 ActionRows — idioma (`custom_id: config:lang`) e região de mercado (`custom_id: config:region`) — persistem e re-renderizam
  scripts/register-commands.mjs   registra os 10 comandos (PUT /applications/<id>/commands)
desktop-client/           app pessoal Windows (Go + Wails + Svelte): captura passiva, dump local de ordens e preferências de envio ao AODP
docs/                     auditoria-infra.md, configuracao-repositorio.md, auditoria-catalogo-2026-11-27.md, scan-daemon.md (guia; execução manual)
```

Namespace de imports no bot: **`@albion/core` não é importado pelo worker** (JSONs de
dados estourariam o bundle free). Os tipos usados são espelhados localmente e os nomes
vêm de `/api/search`.

## 3. Comandos

| Comando | O que faz |
|---|---|
| `npm run build:data` | regenera `src/data/*.json` dos dumps (requer rede) |
| `npm run dev:web` | Vite dev (UI apenas; functions rodar com wrangler pages dev) |
| `npm run dev:bot` | `wrangler dev` do bot local |
| `npm run bot:register` | registra comandos no Discord (lê token de env/`.dev.vars`) |
| `docs/deploy.md` | runbook de deploy: o que subir (register/Pages/Worker/limiter) após cada merge e a verificação pós-deploy |
| `npm run typecheck` | tsc em todos os workspaces |
| `npx vite build` em apps/web | build do site (o que o Pages publica) |
| `npx tsx packages/core/test/sanity.ts` | sanity do core |
| `npm run test:bot` | testes de assinatura Discord, PING e janela temporal |
| `npm run test:bot-contract` | contrato real do bot: Pages Function REAL + core REAL (só AODP stubado) e o registro dos comandos capturado em processo filho — nada sai da máquina (loader tsx) |
| `npm run test:api-cache` | deduplicação de fetch e limite do cache do core |
| `npm run test:web-validation` | limites e validação de entradas da API web |
| `npm run test:api-rate-limit` | gate Pages + rate limit Worker (inclui IP, 429 e peso do `/rank`) |
| `npm run test:ci-scripts` | testes dos scripts de CI: detecção de Workers afetados (repo git real temporário) e invariantes de segurança do workflow de deploy |
| `npm run build:api-limiter` | empacota o Worker em dry-run, sem publicar |
| `npm run build:bot` | empacota o Worker do bot em dry-run, sem publicar (passo próprio na CI) |
| `go test ./...` em `desktop-client` | testes do app Go (captura, arquivo, preferências e interface de rede) |
| `go vet ./...` em `desktop-client` | análise estática do app Go; executada na CI Windows |
| `npm test` em `desktop-client/frontend` | testes de formatação e rótulos do arquivo local |
| `npm run build` em `desktop-client/frontend` | gera interface e índices de nomes localizados |
| `.\scripts\build-windows.ps1 -OutputPath .\bin\albion-market-archive.exe -Version dev` em `desktop-client` | embute e verifica o ícone Windows, compila o app; não o inicia |

Antes de declarar tarefa pronta: typecheck + build web + sanity (regra do AGENTS.md).

## 4. Contratos que NÃO PODEM quebrar

### 4a. `/api/*` (Pages Functions) — consumido pelo site E pelo bot

Respostas JSON com `content-type`, CORS `*`,
`cache-control: public, s-maxage=60, stale-while-revalidate=300`.

| Endpoint | Params principais | Resposta |
|---|---|---|
| `/api/` | — | `{ service, server, endpoints }` |
| `/api/search` | `q (≤100 chars), locale=pt\|en, limit (1-30)` | `{ results: ItemIndexEntry[] }` |
| `/api/prices` | `items` (1–200 IDs), `locations` (MAIN_CITIES, até 8), `qualities` (1–5) | `{ server, prices: MarketPrice[] }` |
| `/api/craft` | `item, buyCity ('best' = elege a cidade com menor custo total de materiais via `resolveBuyCity` sobre `safeBuyCities`), sellCity, buyMode=instant\|order, sellMode=instant\|order (padrão instant), salesTax, setupFee, rrr, risky`; `sellCity=best` resolve a melhor cidade de venda sobre os preços buscados (exclui Caerleon/Black Market; `risky=1` inclui) — o mesmo check de risco vale para a eleição de compra; preços buscados com `qualities=1..5` porque o output pode ter preço vivo só em qualidade maior (insumos ficam em q1) | `{ server, item, recipe, buyCity (RESOLVIDA quando 'best'), sellCity, result: CraftResult, cheapest }`; `recipe.resources` apresenta a alternativa selecionada por custo e expande os componentes (máx. 5 níveis/200 nós, quantidades acumuladas sem desconto de RRR); alternativas sem preço completo não vencem uma rota completa; `error:'no-recipe'` quando sem receita; 404 item desconhecido |
| `/api/refine` | `item (T2–8 PLANKS/CLOTH/STONEBLOCK/LEATHER/METALBAR, com `_LEVELn@n`), buyCity ('best' como em `/api/craft`), sellCity, refineCity, buyMode, rrr, salesTax, setupFee, stationFee, risky`; `sellCity=best` + `risky=1` como em `/api/craft` | `{ server, item, recipe (alternativa selecionada + árvore), buyCity (RESOLVIDA quando 'best'), sellCity, refineCity, result: RefiningResult, cheapest }`; `error:'no-recipe'` sem receita; 404 fora do padrão de refino |
| `/api/flip` | `item, salesTax, setupFee` | `{ server, item, prices, best: FlipResult\|null }` |
| `/api/history` | `item, days (1-30), timeScale=1\|6\|24, locations=, qualities=` | `{ server, history }` |
| `/api/rank` | `tierMin, tierMax, enchants, maxItems (≤1500), quality (1-5 ou 'all' — 'all' busca as 5 qualidades num scan só e devolve uma entrada por (item, qualidade) com preço vivo; padrão 1), sellCity ('best'=maior lance; cidade explícita vale sempre — bot), sellScope ('safe' padrão = sem Caerleon/BM nos DOIS lados; 'all' = tudo, BM nunca compra; 'risky' = venda só em Caerleon/BM, compra liberada), salesTax, setupFee, topN (≤2000 — o site pede 2000 e filtra/ordena NO CLIENTE), groups (lista de chaves de RANK_GROUPS, no core), sort ('profitPct' padrão | 'profit' = lucro líquido absoluto, ordena ANTES do corte topN)` | `{ universeSize, scanned, chunks, entries: RankEntry[], paramsOk }` — scan de FLIP: melhor cidade de compra instantânea (`sell_price_min`) → melhor cidade de venda instantânea (`buy_price_max`, nunca a mesma cidade); universo NÃO exige receita (qualquer item de mercado); cada `RankEntry` traz `quality` (da entrada) e `scannedAt` (epoch ms do lance de venda usado na pontuação; frescor real do preço do item). O bot `/oportunidades` consome este endpoint e mostra a rota (cidade → cidade) por linha |
| `/api/enchant` | `item (id ou id@n), buyMode=instant\|order, rrr` | `{ server, baseId, rows: EnchantRow[] }` — uma linha por nível .0–.3 existente; cada linha inclui `ingredients` da receita; `.0` é o item base sem encantamento; `craftCost/buyPrice: null` = sem dado vivo; sufixo `@n` no input é removido antes (usa `enchantBaseId`) |
| `/api/journals` | `type (wood|ore|fiber|hide|stone|fishing|warrior|hunter|mage|toolmaker|mercenary), tier (2-8), yield (1-400), buyCity (OPCIONAL — ausente, a API elege a cidade mais barata do vazio rodando o calc por cidade, com o check de risco de `safeBuyCities`), sellCity (padrão `best`, resolve via `bestSellCity` sobre o journal cheio + `risky`), buyMode, sellMode, salesTax, setupFee` | `{ server, type, tier, buyCity, sellCity, result: JournalResult }` — custo do vazio (mercado ou NPC), retorno da lootlist, líquido de rodar o job vs vender o cheio (`sellFullNet`) |
| `/api/transmute` | `resource (fiber|wood|hide|ore|stone), fromTier/toTier (4-8), fromEnch/toEnch (0-4), quantity, stationFee (prata/100 nutrição, 0-1.000.000 — o número que o jogo mostra na estação; o core converte: fee por passo = ceil(2,75 × itemvalue do output × fee/100), gerado em transmute-itemvalue.json), buyCity (OPCIONAL — ausente, elege a mais barata da origem com o check de risco de `safeBuyCities`), sellCity (padrão `best`), modes, taxes` | `{ server, plan, buyCity, sellCity, result: TransmuteResult }` — `plan` é o caminho mais barato do `planTransmute`; custo com taxa da estação vs comprar o destino pronto |
| `/api/foundry` | `item (id do alvo), quantity, buyCity (OPCIONAL — ausente, elege a mais barata entre as rotas com o check de risco de `safeBuyCities`), sellCity (padrão Caerleon), modes, taxes` | `{ server, item, buyCity, sellCity, result: FoundryResult }` — rotas da foundry (combinar/prata/Siphoned Energy/insumos/Favor), rota mais barata vs comprar pronto; 404 `unknown foundry item` |
| `/api/faction` | `risky, sellMode (instant padrão), salesTax, setupFee` | `{ server, sellMode, result: FactionResult }` — catálogo das lojas de facção (58 itens + Energia Sugada) ranqueado por prata/1.000 Favor; venda via `bestSellCity` por item (Caerleon/BM fora sem `risky=1`); itens sem preço ficam com `null` (nunca 0 silencioso) |
| `/api/gold` | `days (1–31, default 8)` | `{ server, prices: { timestamp, price }[] }` — fechamentos do ouro em prata (cache 300s); consumido pelo widget do header |

Importante na 4a: parâmetros **ausentes/empty → default do endpoint** (helper `num` trata `null`/`''` explicitamente — `Number(null)=0` já enganou uma vez: `/api/rank` primeira versão capava o universo em 1 item). Erros: `{ error: string }` com status 400/404/429/502/503 (nunca stack trace). Respostas 429/503 usam `Cache-Control: no-store`; o restante mantém cache público de 60s.

**Multi-região (2026-12):** todo endpoint `/api/*` (exceto `/api/search`, cujo índice de itens é igual em toda região) aceita `?server=west|east|europe` — allowlist (`AODP_SERVERS`/`isAodpServer` no topo de `functions/api/[[route]].ts`), default `env.AODP_SERVER ?? 'west'`, valor inválido → 400 `bad('invalid server')`. O `server` vai direto ao core (`fetchPrices` etc.), cujo cache já inclui o server na chave. O site guarda a região em localStorage (`vibe-market:region`) e injeta `server=` em todas as chamadas; o bot resolve `getUserRegion` (KV `region:<userId>`) no dispatcher e cada handler passa `server: region`. Cidades são idênticas entre regiões; a qualidade dos dados em Europe/East depende dos scans da comunidade — dado ausente aparece explicitamente ("sem preço"), nunca custo 0.

**Melhor cidade de compra (2026-12):** `/api/craft` e `/api/refine` aceitam `buyCity=best` — a API elege a cidade com menor custo total de materiais (`resolveBuyCity` sobre `safeBuyCities`) e devolve a cidade RESOLVIDA no campo `buyCity`. `/api/journals`, `/api/transmute` e `/api/foundry` aplicam o mesmo filtro na eleição automática (quando `buyCity` vem ausente). Regra do `safeBuyCities` (core): Caerleon e Black Market ficam fora salvo `risky=1` — e Black Market NUNCA entra no lado da compra, nem com `risky=1` (o mercado só paga itens, não tem ofertas de venda). No site, CraftPanel/RefiningPanel mandam `buyCity=best` + `risky` (checkbox) e mostram a cidade resolvida; no bot, `/craft` ganhou a choice "Melhor cidade (seguras)" em `cidade_compra` e o `incluir_risco` agora vale para as duas eleições (compra e venda) nos 4 comandos que elegem cidade.

Antes do dispatch, a Function exige `CF-Connecting-IP` e consulta o Service Binding
`API_LIMITER`; `X-Forwarded-For` não é usado. Sem IP/limitador ou se o serviço falhar,
responde 503 (fail-closed). O Worker interno usa Rate Limiting binding (60 unidades por
IP em 60s; `/rank` vale 10; demais rotas valem 1). O limite é aproximado por localidade,
e usuários atrás do mesmo NAT compartilham cota. Não é um limite global rígido.

Limites atuais da entrada: `search.q` até 100 caracteres; `/prices` aceita até 200 IDs
por chamada; IDs podem ter até 100 caracteres e devem usar letras/números/`_` e
sufixo opcional `@n`; cidades devem estar em `MAIN_CITIES`; qualidades vão de 1 a 5.
Listas repetidas são deduplicadas. `/history` aplica os mesmos formatos de ID, cidade
e qualidade; `/rank` aceita até quatro encantamentos entre 0 e 3.

### 4b. Semântica de preços e impostos (core)

- Instant buy → `sell_price_min`; buy order → `buy_price_max`; instant sell → `buy_price_max` (maior lance vivo); sell order → `sell_price_min`.
- Impostos de venda: base 8% (premium 4%) + setup 2.5% (premium 1.5%) — **calcCraft aplica AMBOS** desde a feature de rank (antes ignorava o setup fee; alinhamento com flip e bot).
- Resource Return Rate (RRR): presets 0.152 (base), 0.248 (cidade bônus/refineria), 0.435 (Caerleon). Focus soma 59 pontos percentuais ao bônus de produção antes de converter em RRR (`bonus / (100 + bonus)`); a especialização reduz o custo de Focus, não altera o RRR. A fama de craft considera Premium (+50%), nunca Focus. No Craft, a caixa Materiais e fama reúne Focus, materiais diretos, árvore de componentes e estimativas para a quantidade planejada; lote com saída múltipla usa `ceil(quantidade / amountPerCraft)` ações para custo e fama. Ícones aparecem em todos os níveis da árvore.
- **Mastery mínima por tier** (`minCraftMasteryLevel` em calc/fame.ts): breakpoints do destiny board 1→T4, 10→T5, 30→T6, 60→T7, 100→T8; encantamento não eleva o requisito (é nível da estação, não fame). O CraftPanel aplica o mínimo à maestria atual só na TROCA de item — a montagem preserva o valor persistido — e eleva o alvo se ficar abaixo.
- **Vender na melhor cidade** (`bestSellCity` em calc/craft.ts): dado um pacote de preços que cubra todas as `MAIN_CITIES`, devolve a cidade com maior preço do lado da venda — instant = maior buy order, order = maior sell order — preferindo quality 1 (outras qualities só se nenhuma q1 estiver viva; linha morta/zero nunca ganha). **Caerleon e Black Market ficam fora por padrão** (`RISKY_SELL_CITIES`, fator risco PvP) e entram só com `opts.includeRisky` — checkbox "Incluir Caerleon e Black Market" nos painéis, persistido na chave compartilhada `sell.riskyCities`. As 5 abas com venda de saída (Craft, Refinaria, Transmutação, Fundição, Diários) têm a opção "Melhor cidade" no select (`BEST_SELL_CITY = '__best__'` em `apps/web/src/bestSell.ts`): o painel resolve a cidade sobre os preços que já busca (Transmutação/Fundição/Diários) ou com um `api.prices` extra do output (Craft/Refinaria, que calculam no servidor), mostra `→ cidade` sob o select e passa a cidade resolvida ao cálculo. Oportunidades fica de fora (varre o universo inteiro numa cidade; por-item seria explosão de subrequests) e Flip é intrinsecamente entre duas cidades.
- **Abas do site (2026-12):** 6 abas de topo — Oportunidades, Craft, Processamento (sub-abas Refinaria/Transmutação/Fundição/Diários), Facção, Ilhas, Guias. **A aba Preços foi removida (2026-12)** — ficou redundante com o card de histórico por linha em Oportunidades; a busca do topo abre o item no Craft. Antes dela, `PriceTable` e `FlipPanel` já haviam sido fundidos no `PricesPanel`; `fmt`/`ageFromMs` vivem em `src/format.ts`. Idade de scan: `ageFromMs(Date.now() - epochMs)` — passar epoch direto infla a idade (20795d, queimou 2026-12). **Craft** tem sub-abas Equipamentos / Food + Poção (filtram a busca via `rankGroupPredicate` de core; grupos de equipamento em `EQUIP_GROUPS` no App) e Encantamento.
- **Bônus diário de cidade (2026-12):** checkboxes "+20%" e "+10%" (rotação diária do jogo, o usuário marca se hoje tem) somam pontos percentuais na RRR efetiva POR CIMA do Focus — chaves compartilhadas `rrr.daily20`/`rrr.daily10` nos painéis Craft, Encantamento e Refinaria. Transmutação/Fundição/Diários não têm RRR (taxa fixa), por isso ficam de fora.
- **Qualidade no craft (2026-12):** o CraftPanel tem tabela "Lucro por qualidade" (preço de venda q1–q5 na cidade de venda escolhida × quantidade × impostos − custo; q1 bate com o card de lucro). A tabela respeita o modo de venda selecionado (`sellMode`: instant = buy_price_max, order = sell_price_min). As chances exibidas são da **rolagem base** por craft: 68,9% / 25% / 5% / 1% / 0,1% — fonte: artigo "How Crafting Quality Chances Work" da Albion Free Market (atualizado 2026-09); Focus/spec dão rolagens extras e vale a melhor, nunca garantido. Comprar na melhor cidade: `buyCity=best` resolve no servidor (ver 4a).
- **Modo de venda no craft (2026-12):** `/api/craft` e CraftPanel aceitam `sellMode=instant|order` (default instant) — instant vende contra o melhor buy order, order coloca sell order ao preço mínimo de venda. Motivo do parâmetro: itens que só têm venda por ordem (buy=0) falhavam com "No safe city has a sell price"; o fetch de preços cobre qualities 1–5 para o fallback de qualidade do `bestSellCity`.
- **Bônus diário de RRR (2026-12):** checkboxes +20%/+10% existem só no CraftPanel; Encantamento e Refinaria aplicam os valores persistidos nas chaves compartilhadas `rrr.daily20`/`rrr.daily10` (via `usePersistedState`) sem repetir a UI.
- Em tabelas de painéis, texto do item sem `truncate`/nowrap: nowrap infla a largura mínima de `table-layout: auto` e empurra o card além da página (queimou na Facção, 2026-12).
- Receitas geradas preservam rotas alternativas com recursos, quantidade produzida e prata próprios por rota, `@enchantmentlevel` dos insumos e `@maxreturnamount`. Craft e ranking selecionam a rota com menos preços ausentes e menor custo por unidade; o custo inclui a prata fixa da receita. O RRR esperado por insumo é limitado ao máximo retornável quando o dump informa esse campo; itens com máximo zero não recebem desconto de RRR.
- **Campo `station`**: receitas de itens fabricados em estação de jogador trazem `station: string[]` (nomes EN das estações, ex. `["Forge","Toolmaker"]`), extraído das listas `<craftbuilding>` do `buildings.xml` do [ao-bin-dumps] — o mesmo dump das receitas, baixado pelo build-data. A aba Craft exibe o campo. `station` ausente = craft fora de estação no dump (transmutações na foundry/faction trader, mapas de atividade, equipamento de facção _HELL, recurso cru encantado) — ver regras de receitas fantasma abaixo.
- Quando há várias rotas de craft, cálculos escolhem a de menor custo com preço completo; se nenhuma estiver completa, preferem a rota com menos preços ausentes e depois menor custo parcial.
- Craft sem preço vivo do material → usa cidade mais barata com preço e marca `fallbackCity`; **nunca custo 0 silencioso**.
- **Transmutação (recursos)**: as taxas BASE vêm do cliente (`transmute.json`, gerado no build-data das receitas com botão TRANSMUTE) — a cotação na estação soma a taxa do DONO do prédio, configurável e ausente do dump. **Fórmula do NPC/prédio fechada (2026-12-06, validada em 12+ pontos in game): preço exibido = floor(base do dump × 1,156)** — souls/relics da foundry (625→722, 1.250→1.445, 2.500→2.890, 5.000→5.780, 10.000→11.560, 20.000→23.120, 40.000→46.240), mapas corrompidos (1.000→1.156, 3.000→3.468) e Crystal Tokens (50.000→57.800, 100.000→115.600, 200.000→231.200); 625×1,156=722,5→722 prova o floor. A estação de JOGADOR é diferente: o dono configura "usage fee per 100 Nutrition" (prata por nutrição, ex. 920/100 no print) — hipótese com 1 ponto: nutrição ≈ 2,75 × itemvalue do output, taxa = ceil(nutrição × fee/100) (T5→T6 minério: 1.250 + ceil(22×9,2) = 1.453 ✓). **A UI e a API pedem o número cru (prata/100 nutrição, param `stationFee`)** e o core converte por itemvalue — `transmute-itemvalue.json` (gerado no build-data junto do transmute.json) tem o itemvalue de todo destino de transmutação. **Catálogo do Energy Manipulator (`SEASONS_STORE`) e do Antiquarian's Den (`HIGHLAND_DEAD_HELL_DEN`, standing "hell") decifrado no dump**: 3 rotas por item — 5× do tier anterior, prata + 1 insumo, ou N× Siphoned Energy (`UNIQUE_GVGTOKEN_GENERIC`, 150 Favor); runas rendem 75/15/3 por craft (T4/T5/T6); shards Avalonian encadeiam sobre relíquias; mounts de guerra gastam 500–10.000 Siphoned Energy; Waystones = `T6..T8_RANDOM_DUNGEON_ELITE_DRAGON_TOKEN_D1..D4` (100/300/900/2.700 fragments ou 3× anterior); Royal Sigils = `QUESTITEM_TOKEN_ROYAL_T4..T8` (9× Arena Crystal ou 2× anterior); Tomes combinam 2× ou 5× do tier anterior; moeda Favor e gates de standing (hell/mistcity/smugglers) estão no dump com `@minstanding`. Vineheart = `T1_FACTION_SWAMP_TOKEN_1` (3.000 pontos OU 5.000 prata + 1 Shadowheart = `T1_FACTION_CAERLEON_TOKEN_1`) — pronta base pra calculadoras de foundry/facção (pendência #15).
- **Lojas de facção das cidades** (`calc/faction.ts` + `factions.json` GERADO no build-data das `craftingrequirements` com `currency FACTION_<CIDADE>`; 78 linhas no dump, 13 itens por loja, custos idênticos entre as 6 — confirmado in game pelo mantenedor): capas FW T4–T8 (400/2.250/3.000/7.500/15.000), token da facção (3.000), mounts baby (T5 3.000 / T8 50.000), baús de campanha (9.000) e vanity (8.000–40.000). Vendor price não existe na AODP — o valor de prata do Favor sai do mercado dos itens revendáveis, com a **Energia Engarrafada como referência de conversão (150 Favor = 1 SE, mesma constante `FAVOR_PER_ENERGY` da foundry)**. Métrica: prata líquida da venda (bestSellCity por item, Caerleon/BM opt-in) ÷ custo em Favor; baús e vanity não tradeam e ficam com `null` (nunca 0 silencioso). Mapeamento cidade→facção (do dump, capas FW): Bridgewatch=STEPPE, Fort Sterling=MOUNTAIN, Martlock=HIGHLAND, Lymhurst=FOREST, Thetford=SWAMP, Caerleon=CAERLEON. Aba Facção no site + `/faccao` no bot (top 5 + SE).
- Comprar PRONTO (comparação de encantamento) = menor **oferta viva** (`sell_price_min`) em qualquer cidade, **incluindo Black Market** — comprar de ofertas no BM é legítimo; excluir BM só vale para vender ao NPC (Black Market nunca é fonte de material).

### 4c. IDs de item do mercado (armadilha que já queimou)

- Equipamento encantado: `T4_BAG@1`, `T4_BAG@2`, `T4_BAG@3`.
- Campo `@enchantmentlevel` do dump também converte insumos de equipamento, como `T4_CAPE` + nível 1 → `T4_CAPE@1`.
- **Recurso encantado: `T4_CLOTH_LEVEL1@1`** (formato `<BASE>_LEVEL<n>@<n>` — os formatos `T4_CLOTH@1` e `T4_CLOTH_LEVEL1` sem `@` NÃO retornam dados da API).
- Runes/souls/relics: sem sufixo (`T4_RUNE`).
- **Diários de trabalhador: o mercado usa `T{n}_JOURNAL_{X}_EMPTY` e `T{n}_JOURNAL_{X}_FULL`** — o id base do dump (`T6_JOURNAL_HIDE`) NÃO tem dado na AODP (nenhuma linha). Confirmado no capture completo de Thetford de 2026-11-27 (122 ids `_EMPTY/_FULL` observados) e ao vivo na AODP. `journalEmptyId`/`journalFullId` no core; os 122 ids + 3 `QUESTITEM_TOKEN_*` observados no capture continuam fora do índice (não são itens no items.xml — pendência #15 se um dia precisarem de busca/nome). **Lacuna de dados em item parado (2026-12-06)**: T4 lumberjack em Thetford tinha ordens reais in game (vazio 3.777, cheio 3.780 — vazio circula ~2× o custo NPC de 2.000), mas a AODP não tinha NADA da cidade; o único dado vivo vinha com localização `None` (não identificada), que a calculadora ignora de propósito — pode ser mercado de qualquer lugar. Mensagem da UI diferencia "sem dado na AODP" de mercado vazio.
- Runes entram nas receitas via `upgraderequirements` das entradas de encantamento.
- Receitas de faction e roads são filtradas; tokens continuam filtrados, exceto IDs confirmados pelo scan listados em `packages/core/data/market-confirmed-item-ids.json`.
- **Crests de facção de mobs (`T{n}_CAPEITEM_{DEMON|HERETIC|KEEPER|MORGANA|UNDEAD}_BP`) são drop-only**: o dump traz receita de 50 runas, mas o jogo não permite craftar (confirmado em jogo, 2026-12; Avaloniano compra-se por energia sugada, Smuggler/FW vêm de vendedor e já saem sem receita). O build-data zera `craftable` e apaga a receita deles — sem isso o scan de Oportunidades exibia lucro fantasma de dezenas de milhar por cento. Caso de teste no sanity.
- **Receitas fantasma (regra geral, 2026-12)**: receita no dump + item ausente de toda lista `<craftbuilding>` = fantasma em potencial. O build-data remove, por família confirmada in jogo pelo mantenedor: **artefatos** (`T{n}_ARTEFACT_*` — melding na foundry é aleatório: 3 arquétipos ou pool completa, nunca um artefato específico), **vanity/founder/lore** (`UNIQUE_*`), **skins de montaria** (drop/loja), **capes decorativas de facção** (evento/loja) e **trade packs de caravana** (itens internos). Mantêm receita apesar de sem estação: corações de facção (faction trader), tomes/sigilos/tokens de expedição/mapas de Hellgate/Corrupted/masmorra (transmutações reais), equipamento `_HELL` (recurso refinado + artefato de facção **ou** Crystallized Dread) e recurso cru encantado (transmutação por prata). Efeitos colaterais aceitos: itens sem nome localizado que só apareciam como ingrediente de receita de vanity saem do índice (ex. `QUESTITEM_TOKEN_ARENA_UNRANKED`). Casos no sanity cobrem cada família.
- Mudou algo nisso? Rodar `npm run build:data` e **validar contra a API real** antes de commitar.
- **Ícones (item render):** o CDN `render.albiononline.com/v1/item/{id}.png` só aceita `size=16/64/128` — os antigos 1/3/8 retornam **HTTP 500** (queimou no deploy: ícones quebrados no site e thumbnail vazia no bot; corrigido 2026-11).

### 4d. Bot do Discord

- Assinatura Ed25519 via WebCrypto sobre `timestamp + body` raw; sem/ruim assinatura → 401. Nunca desativar.
- O timestamp assinado precisa estar dentro de ±5 minutos do relógio do Worker; sincronização do relógio faz parte da validação do endpoint.
- PING (`type:1`) → `{ type: 1 }`. `/preco`, `/craft`, `/lucro`, `/encantamento` respondem type 4 síncronos. **`/oportunidades` é DEFERRED** (type 5 imediato; o scan pode passar dos 3s do Discord) e edita a resposta via `PATCH /webhooks/<app_id>/<interaction_token>/messages/@original` — usa só o token da interação, sem bot token. Novos comandos demorados devem seguir esse padrão.
- **Idioma das respostas (2026-12):** o dispatcher resolve o locale UMA vez por interação (`getUserLocale`: KV `lang:<userId>` → senão `locale` do Discord) e passa para todos os handlers; strings vivem em `src/i18n.ts` (PT/EN) e números usam `DF(locale)` (pt-BR × en-US). O binding KV `USER_SETTINGS` é OPCIONAL: sem ele (ou em dev/teste) o bot funciona e cai nos defaults. Nomes de comando continuam em PT para todo mundo (registro global único).
- **Região de mercado (2026-12):** o dispatcher também resolve `getUserRegion` (KV `region:<userId>`, default `west`) e passa como 4º argumento a todos os handlers de comando; cada `siteApi(...)` inclui `server: region`. `/config` abre painel ephemeral com **2 ActionRows**: idioma (`config:lang`) e região (`config:region`, opções 🌎 west / 🌍 europe / 🌏 east). Cliques chegam como interação type 3 e respondem **type 7** (UPDATE_MESSAGE) re-renderizando o painel com a confirmação no idioma efetivo do usuário. Armadilha: a confirmação usa o LABEL da opção (ex. `🌍 Europe`), não o valor cru.
- **Localização da UI dos comandos (2026-12):** `register-commands.mjs` registra `name_localizations`/`description_localizations` em `en-US`/`en-GB` (nomes `/price`, `/journals` etc., descrições e choices — o default continua PT). O Discord mostra pelo idioma do CLIENTE; a interação sempre chega com os nomes default, então o worker não muda. A preferência do `/config` NÃO afeta a lista de comandos (limitação da plataforma — mesmo comportamento do FreeStuff). Nomes de item nas respostas: todo handler usa `entryName`/locale — nunca `e.pt || e.en` hardcoded (armadilha já queimada no /oportunidades e no plano de compra do /encantamento).
- **Nomes de item:** `resolveItem` devolve `{ id, entry }` (entry do `/api/search`); títulos e menções usam `entryName` no idioma do usuário. Corrigido em 2026-12: antes o entry se perdia e o bot exibia o ID cru nos títulos de itens buscados por nome.
- Nomes de item aceitam sufixo de encantamento (`.1`, `@2`) — resolvidos por `/api/search`.
- `SITE_URL` aponta pro site (Pages); o bot usa os endpoints da 4a.
- Registro de comandos: `scripts/register-commands.mjs`, token vem de env ou `apps/bot/.dev.vars` (gitignored; template em `.dev.vars.example`).

## 5. Limites de plataforma que moldaram o design

- **Workers free ~1 MB gzip:** bot não importa os JSONs de dados; `rank` (planejado) precisa universar itens sem importar índice + chunking de fetch.
- **Subrequests do Cloudflare (free):** sem paralelismo agressivo contra o AODP; chunking com paralelismo 4 e cache. `/api/rank` T4–T6 ≈ 7 chunks de 200 ids (limite free ~50 subrequests/invocação).
- Cache do core limitado a 256 chaves LRU, com deduplicação de chamadas simultâneas iguais; os TTLs seguem acima.
- Chamadas únicas simultâneas ao AODP limitadas a 64 por isolate; acima do teto, novas chaves falham rápido.
- Rate limit fica num Worker separado porque Pages Functions não expõe diretamente o binding. `apps/web/wrangler.toml` chama `albion-market-api-limiter` por Service Binding `API_LIMITER`; o Worker tem `workers_dev = false` e não importa dados do core.
- Ordem de deploy: primeiro `npm run deploy --workspace @albion/api-limiter` (cria o Worker sem URL pública); depois o deploy automático de Pages na `main` ativa a chamada ao binding. `namespace_id` da configuração deve ser único na conta.
- **`wrangler pages dev` não recompila quando só `packages/core` muda** (core é symlink em node_modules, fora do watcher). Editar um arquivo de `functions/` força rebuild. Deploy em produção nunca deve pegar esse estado (build CI roda do zero).
- **Dashboard Cloudflare (2026):** o fluxo "Create application" mostra um formulário de **Worker** (com "Deploy command: npx wrangler deploy") — o create de **Pages** clássico fica escondido atrás do link **"Continue to Pages"** (última linha das opções). No formulário certo de Pages não existe Deploy command, e sim Build output directory + Root directory.
- **AODP é serviço comunitário:** sempre gzip, respeitar throttle (`Throttled, be nice...` volta non-JSON → tratar como erro, não quebrar). Cachear no core (TTLs acima: 90s/600s/300s). Consultas de preços abortam após 20s para uma indisponibilidade do AODP não deixar o scan de Oportunidades pendurado; o cliente do site também limita chamadas à API a 90s.

## 6. Git

- Remoto `origin` (GitHub). Toda mudança entra via PR: ruleset da `main` exige **CI + CodeQL** (`Analyze (javascript-typescript)`) e o único método de merge é **Rebase and merge** (merge/squash commit desativados). Branch do PR é apagado após o merge.
- **Rebase and merge gera SHAs novos**: para validar "esse branch já está na main" use `git cherry` (patch-id), **não** ancestralidade de SHA. Artefatos derivados (ex.: `src/data/*.json`) no MESMO commit do código que os gera.
- Nunca commitar: `.dev.vars`, `.env*`, dumps, `dist/`, `node_modules/`.
- Dependabot: minor/patch agrupados (dependabot.yml, automático); **majors 1 PR por vez, na ordem que o lockfile manda, com CI + Pages verdes** antes do próximo. PR recriado/fechado por supersessão é normal — não force reopen.
- `actions/checkout` e `actions/setup-node` ficam fixados por SHA; Dependabot monitora atualizações de GitHub Actions.
- Serviços externos/infra (Pages, Workers, secrets reais): só a pessoa mantenedora configura; o agente entrega comandos prontos.

## 7. Pendências / próximos passos

| # | Item | Status |
|---|---|---|
| 1 | `rank.ts` no core + `/api/rank` + aba Oportunidades + `/oportunidades` no bot | ✅ feito |
| 2 | Casos no sanity.ts com resultado conhecido (craft c/ setup fee, rank, universe) | ✅ feito |
| 3 | Comando `/oportunidades` — followup edit (deferido type 5 + PATCH no webhook) | ✅ validado em produção (2026-11) |
| 4 | CI (GitHub Actions) + Dependabot + template de PR | ✅ configurados; `main` protegida por ruleset com CI + CodeQL e Rebase and merge |
| 5 | Deploy — site: Cloudflare Pages GIT-CONNECTED (root `apps/web`, build c/ `--prefix ../..`, output via `pages_build_output_dir`); bot: `npx wrangler deploy`; o DISCORD_BOT_TOKEN só é necessário para `register-commands.mjs` (registro dos comandos), na máquina de quem registra — o código do Worker não o lê; Interactions Endpoint validado (PING verde) | ✅ no ar (2026-11) |
| 6 | Comparação de encantamento (`enchant.ts` no core + `/api/enchant` + aba Encantamento + `/encantamento` no bot) | ✅ feito |
| 7 | App pessoal de mercado: `desktop-client/` deriva de `ao-data/albiondata-client` v0.1.61; grava ordens em `%LOCALAPPDATA%\AlbionMarketPersonal\market-orders.jsonl` antes de encaminhar o mesmo lote ao AODP. O arquivo local guarda o preço **em prata normal**: o protocolo manda `UnitPriceSilver` ×10.000 (igual ao mail) e o `AppendPayload` divide ao gravar; o payload do upload segue bruto — o ingest da AODP é quem normaliza (hipótese consistente com todas as comparações captura×AODP; capturas antigas de antes desse fix estão ×10.000 no disco). O dump mantém 30 dias: limpa ao abrir e diariamente durante a execução; linhas inválidas são preservadas. Preferências locais permitem pausar ordens, histórico, preços do ouro ou dados do mundo; padrão mantém todas ligadas para preservar o envio atual, e dump local continua ativo com upload de ordens desligado. Preferências em `%APPDATA%\AlbionMarketPersonal\upload-preferences.json`. O painel mostra até 200 ordens mais recentes por consulta, com nomes PT-BR/EN gerados do banco de itens do core, ID original, tipo, qualidade, encantamento, região e preço; filtra por item, cidade/local, região, intervalo de datas e qualidade. A tabela compara o menor preço capturado por qualidade com Normal no mesmo item/local/tipo de ordem e período; é uma amostra histórica, não uma cotação atual. Exportação CSV inclui todos os registros que correspondem aos filtros, não só as 200 linhas da tabela; valores textuais com prefixo de fórmula são neutralizados para planilhas. Índices de nomes PT-BR/EN são estáticos e separados, gerados antes de `dev`/`build`; o painel carrega só o idioma ativo. O seletor PT/EN persiste localmente. Painel de sessão mostra duração, mensagens decodificadas e feed limitado a 100 eventos; contadores indicam registros liberados para envio, sem afirmar entrega. Marca e links AODP removidos da interface. Auto-updater do fork removido; release `.github/workflows/desktop-release.yml` usa `go-winres` v0.3.3 (somente ferramenta de build em CI) para embutir/validar o ícone e publica ZIP portátil com pasta própria + `SHA256SUMS.txt` do ZIP. O workflow pode ser iniciado por `workflow_dispatch` em `main` com versão `X.Y.Z` (cria a tag `desktop-vX.Y.Z`) ou por push de tag; valida que o commit já está em `main` e não reutiliza tag apontando para outro commit. Não executa o app e não atualiza automaticamente. Log `albiondata-client.log` fica ao lado do executável, com até 10 rotações. Preferência explícita: **não iniciar com Windows**; abrir manualmente. O console fica oculto por padrão e pode ser aberto pela bandeja. Startup não chama `Show/Focus` durante `ApplicationStarted`, pois Wails v3 beta pode executar fallback de visibilidade antes do controlador WebView2 existir. Teste manual confirmou que categorias desligadas não enviam; ordens habilitadas chegaram ao AODP West. `go test ./...`, `go build`, `npm ci`, `npm run build` passaram; `npm audit` zerado. `wails3 build` exige Taskfile ausente no upstream; compilação Go direta funcionou. Sem banco de nomes gerado, a interface mostra IDs legíveis como fallback. | ✅ implementação local validada |
| 8 | Migrar o runtime do bot (Worker) pra **máquina local com Linux** (decisão 2026-11) — desenho ainda a definir; abre com a escolha de acesso: webhook + Cloudflare Tunnel (mantém HTTP puro, mínimo de código novo) vs. gateway websocket (nada exposto, mas BOT_TOKEN passa a viver na VM e o código é novo). Só executar quando o usuário disser que tem servidor preparado; nada foi preparado ainda. **Não implementado — hoje o bot roda como Cloudflare Worker (`apps/bot`, `wrangler deploy`)** | não implementado — hoje o bot roda como Cloudflare Worker (apps/bot); pendência futura (só a pedido) |
| 9 | Majors do dependabot, 1 PR por vez: vite 8, @vitejs/plugin-react 6, react-dom 19, @cloudflare/workers-types 5, wrangler 4.166 (undici/esbuild/@fastify/busboy cobertos de brinde) — alertas de vuln zerados, CodeQL como check obrigatório do ruleset | ✅ feito (2026-11) |
| 10 | Re-deploy do bot com wrangler 4 (`npx wrangler deploy` em apps/bot) + smoke `/preco` no Discord | ✅ feito (2026-11; worker 200 no healthcheck) |
| 11 | Limite best-effort para `/api/*`: Worker interno + binding de serviço Pages; 60 unidades/60s/IP, `/rank` vale 10 | ✅ publicado e ativo (2026-11; PR #21, commit `a327a67`; smoke HTTPS `/api/search` = 200; sem teste de carga em produção) |
| 12 | Privacidade do IP de saída do app AODP: considerar túnel dividido por aplicativo ou proxy explícito com falha fechada; adiado junto com a infraestrutura do servidor. Hoje as conexões HTTP do app saem diretamente e o AODP observa o IP de saída | pendência de longo prazo (não implementar sem retomar o tópico) |
| 13 | Auditoria do catálogo: [relatório](docs/auditoria-catalogo-2026-11-27.md). Scan de mercado em Thetford confirmou 69 IDs ausentes; PR #43 adicionou esses IDs e regenerou o catálogo para 11.244 itens/9.097 receitas, sem versionar o dump bruto | ✅ feito (PR #43) |
| 14 | Calculadora de fama de craft e estimativa de crafts até maestria: usar somente curvas/categorias e materiais com referência conhecida; Premium considera +50%; dados sem cobertura devem aparecer indisponíveis, sem estimativa silenciosa | ✅ feita (PR #40; Focus afeta RRR/custo, não fama) |
| 16 | Trackers locais do app desktop: plano e limites em [docs/trackers-desktop-client.md](docs/trackers-desktop-client.md). Implementação depende de fixtures reais mascaradas e segue evento por evento | pendente; sem fixtures ainda |
| 17 | **PENDÊNCIA MANUAL PÓS-MERGE do PR da taxa_estacao (não executada pelo agente):** publicar o bot e registrar os comandos, NESSA ordem — `cd apps/bot && npm run deploy` e depois `npm run register` (ou `npm run bot:register` na raiz) — e validar no Discord: `/transmutar taxa_estacao:500` mostra "Taxa da estação 500/100 nutrição" com custo maior que o padrão; sem a opção mostra "0/100 nutrição". Adendo de docs: o `DISCORD_BOT_TOKEN` só é usado pelo script de registro, na máquina de quem registra (nada em `apps/bot/src` o referencia; o followup usa o `interaction_token` da interação) — a instrução de secret em produção saiu do deploy.md | ✅ executada em 2026-12-17; validada no Discord pelo dono |
| 18 | **PENDÊNCIA MANUAL do dono (PR do deploy automático dos Workers):** na primeira execução, disparar o workflow `Deploy Workers` por `workflow_dispatch` (limiter e depois bot) para validar token e permissões do Environment `production` — não esperar um merge validar no escuro. Opcional: definir as variáveis `BOT_URL` (corpo `albion-market-bot online`) e `SITE_URL` no Environment para habilitar os smoke tests pós-deploy. Configuração do Environment registrada em docs/configuracao-repositorio.md, seção 8 | ✅ Executado: Environment `production` configurado e runs recentes do Deploy Workers concluídos |
| 19 | **Achados das auditorias de dependências/workflows (PR do Dependabot/Security audit; NADA consertado aqui):** (a) govulncheck v1.1.4 (GOOS=windows, Go 1.27.4): código do desktop-client AFETADO por 5 vulns da stdlib, todas fixadas em go1.27.5 — GO-2026-7052 (net/http/internal/http2), GO-2026-7051, GO-2026-7049, GO-2026-7037 (net/http), GO-2026-7038 (encoding/json); conserto = atualizar o toolchain do desktop-client para go1.27.5+ — ENDEREÇADO pelo PR 6 (go.mod agora `go 1.27.5`; govulncheck com esse Go: ZERO achado da stdlib; o app instalado só muda com release desktop-v* do dono). Não chamadas: GO-2026-7039 (mime/multipart), GO-2026-5970 (x/text v0.37.0→v0.39.0); em módulos requeridos, não chamadas: GO-2026-6629 (x/text→v0.41.0), GO-2026-6355/6354/6303/5932 (x/crypto v0.52.0→v0.55/0.56/0.58.1). (b) zizmor 1.33.1 --offline (achados PRÉ-existentes, não introduzidos por este PR): 2× error cache-poisoning e 1× artipacked em desktop-release.yml — RESOLVIDOS pelo PR 7 (workflow reescrito em 3 jobs, sem cache, sem credencial persistida; baseline regenerada SEM entradas de desktop-release.yml); os que restam: 2× warning artipacked (ci.yml:17, ci.yml:68) e 1× (codeql.yml:32). (c) npm audit --audit-level=high: 0 vulns na raiz e em desktop-client/frontend. **TypeScript (alinhar 5.9.3 × 7.0.2 entre workspaces) e `engines` ficam para o PR 7** — afetam o build de produção do Pages | ✅ Itens principais resolvidos (#107, #112, #121, #123, #126); achados pedantes documentados no retrato final |
| 20 | **PENDÊNCIA MANUAL do dono (PR da toolchain do Go do desktop-client):** rodar de novo o workflow "Security audit" (job go-vulncheck) e confirmar ZERO achados da biblioteca stdlib com o go.mod em 1.27.5 — o run manual em 2026-12-18 com Go 1.25.0 acusava 42 vulns da stdlib. Os achados de terceiros (1 em pacote importado + 5 em módulos exigidos "não chamados" + as dependências Go antigas) SEGUEM como pendência: são resolvidos via Dependabot (gomod em /desktop-client), não por este PR. O release desktop-v* continua decisão do dono — o app instalado só compila com Go 1.27.5 no próximo release | ✅ Verificado localmente em 2026-12-27: govulncheck com código afetado = 0; release 0.2.0 com Go 1.27.5. Um módulo requerido não chamado permanece observação |
| 21 | **README em inglês:** criado `README.en.md`, versão em inglês do README.md da raiz (mesma estrutura, tom, comandos, links e precisão técnica), com link de idioma entre os dois arquivos (`README.md` ↔ `README.en.md`). Manter os dois em sincronia quando o README.md mudar | ✅ feito |
| 22 | **PENDÊNCIA MANUAL do dono (PR de endurecimento do release do desktop):** criar o Environment `release` (revisor obrigatório = dono; sem bypass; Deployment branches and tags = Selected: branch `main` + tags `desktop-v*`) ANTES do merge — se não existir, o GitHub o cria sem proteção. Depois: ensaio por workflow_dispatch com modo=ensaio (prepare+build+verify, sem publicar) e somente então um release real (modo=publicar ou push da tag). Recomendado: ruleset de tags desktop-v* bloqueando apagar/atualizar (criação só pelo dono). Configuração registrada em docs/configuracao-repositorio.md seção 9 | ✅ Executado: Environment `release`, ensaio, ruleset de tags e `desktop-v0.2.0` confirmados pelo dono |
| 23 | **PENDÊNCIA MANUAL do dono (PR de TypeScript único + engines + ignore do Wails):** antes do merge, conferir no painel do Cloudflare Pages a versão do Node do projeto (Settings → Variables and Secrets → `NODE_VERSION`; default do build v3 é 22.23.4) e rodar o preview do site — o `engines: >=24` da raiz só gera aviso do npm e NÃO altera o build do Pages. Depois do merge, conferir site e `/api` no ar. **Cabeçalhos de segurança ficam para o PR 9** (fora do escopo deste PR) | ✅ Node 24 fixado no repositório; o patch exato do preview do Pages continua não verificado |
| 24 | **PENDÊNCIA MANUAL do dono (PR de .node-version do Pages):** antes do merge, abrir o log do build do PREVIEW e confirmar a linha com a versão do Node (esperado 24.x). Se ainda mostrar 22.x, o arquivo não foi lido (o Pages pode esperar o arquivo na raiz do projeto apps/web ou na raiz do repo — a doc não esclarece em monorepo, por isso existem os DOIS) e o PR NÃO deve ser mergeado sem revisão | ✅ Os dois arquivos `.node-version` existem e são testados; o log do preview não foi auditado |
| 25 | **Observação da CSP (PR de cabeçalhos de segurança):** o dono confirmou no contexto do PR 9b que o Console do navegador do preview e da produção está sem violações `[Report Only] Refused to ...`; a CSP foi promovida a bloqueante pelo PR 9b. Doc: docs/cabecalhos-de-seguranca.md | ✅ observação confirmada pelo dono |
| 26 | **PENDÊNCIA MANUAL do dono (PR dos uploaders do desktop):** depois do merge, conferir em Insights > Dependency graph > Dependabot que o job go_modules não falha mais pelo caminho antigo do módulo NATS; o próximo release desktop-v* deve fazer primeiro um ensaio (modo=ensaio) e só então publicar, levando este conserto | ✅ nats.go 1.56.0 no #121 e release 0.2.0; a conferência no painel do Dependabot não foi auditada |
| 27 | **PENDÊNCIA MANUAL do dono (PR 9b, CSP bloqueante):** abrir o PREVIEW ANTES do merge, com o Console aberto, testar TODAS as telas e confirmar que as imagens dos itens carregam e não há nenhum `Refused to ...`; se houver violação, não fazer merge sem revisão. Doc: docs/cabecalhos-de-seguranca.md | ✅ CSP bloqueante e testes mergeados no #119; o preview manual de todas as telas não foi reexecutado neste fechamento |

## 8. Histórico estrutural

As entradas abaixo são histórico dos PRs; versões, statuses e pendências foram atualizados
no bloco inicial e no retrato final, sem apagar o registro original.

| Commit | Conteúdo |
|---|---|
| `a323062` | core (API + calculadoras + banco de itens/receitas) e site Cloudflare Pages |
| `94212a1` | bot do Discord (Worker) + busca com sufixo de encantamento |
| `418883a` | diretrizes (AGENTS.md, docs/), handoff.md, package-lock.json |
| `0378b8a` | ranking de oportunidades (core rank + /api/rank + aba + /oportunidades) |
| `2a965bf` | CI (ci.yml), dependabot, template de PR |
| (2026-11) | comparação de encantamento (core enchant.ts + /api/enchant + aba Encantamento + /encantamento no bot) |
| (este)    | refino, ouro e guia de ilhas (core refining.ts + /api/refine + /api/gold); guia de ilhas v2 (custos, materiais, prós/contras, ranking); ouro fixo no header com popover de histórico; histórico do item em card nas linhas de Oportunidades (eixo Y redondo, tooltip, legenda clicável); filtros de categoria no scan (RANK_GROUPS + param groups no /api/rank) |
| (2026-11) | deploy GitHub→Pages→Workers no ar; ícones 64px (CDN quebrou 16/8); embeds do bot redesenhados; majors: vite 8, plugin-react 6, react-dom 19, workers-types 5, wrangler 4.166; CodeQL no portão de merge (fix stack-trace em /api/*); licença MIT |
| (2026-12) | docs e build do bot: script `build:bot` (`wrangler deploy --dry-run`, padrão do api-limiter) + passo "Build do Worker do bot (dry-run)" na CI (travava o build do bot na CI); `docs/auditoria-infra.md` corrigido (o binding KV `USER_SETTINGS` do bot existe — idioma e região por usuário, opcional no código); `docs/configuracao-repositorio.md` sem caminho pessoal; `docs/deploy.md` com seção "Site e bot publicam separadamente" (Pages publica no merge; bot/limiter só com `npm run deploy`; mudança em `apps/bot` ou no contrato de `/api/*` exige publicar o bot junto — caso real 2026-12-16: `/transmutar` com "Station fee NaN%" por bot de 07/12 contra API de 09/12 que trocou `stationFeePct` por `stationFeePer100Nutrition`) |
| (2026-12) | `/transmutar` do bot ganha `taxa_estacao` (prata/100 nutrição, 0–1M, opcional; enviada só quando > 0 para manter a chave de cache do padrão) — o site já tinha o campo e o bot ficou para trás, mostrando "Station fee NaN%" em produção (bot de 07/12 × API de 09/12 que trocou `stationFeePct` por `stationFeePer100Nutrition`) sem nenhum teste falhar, porque o mock usava o contrato antigo. Testes de contrato real novos (`test:bot-contract`, loader tsx): Pages Function REAL + core REAL com só o AODP stubado, registro dos comandos capturado em processo filho com fetch substituído (nada sai da máquina); mutações M1–M4 mortas por T1–T4. Ajustes de auditoria: o stub do teste de contrato repassa o corpo e o status REAIS da Function em qualquer `/api/*` (antes o `/api/search` recebia o corpo do transmute e o nome do item caía no id cru — mutante M5, `results`→`resultsX` na rota /search, sobrevivia; agora morre na asserção de que o título do embed traz "Minério de Titânio", o entry real da Function para T5_ORE), e M1–M6 continuam mortos; deploy.md/README/pendência 5 sem afirmação de estado de produção não verificável e sem o `wrangler secret put DISCORD_BOT_TOKEN` (o token só vive no registro de comandos, na máquina local — o código do Worker não o lê); o estado real do KV no deploy.md é o do repositório (`[[kv_namespaces]]` declarado no wrangler.toml; `kv namespace create` só numa conta nova). Ajuste final: README do bot sem o `wrangler secret put` — o Worker de produção não tem mais esse segredo desde 2026-12-17 (removido pelo dono; `secret list` voltou []). Pendência manual pós-merge: pendência #17 |
| (2026-12) | **Parser Photon do desktop-client à prova de pacote malformado** (`desktop-client/client/photon`): contagens lidas do pacote são validadas contra os bytes restantes antes de alocar (`saneElementCount` — contagem > bytes restantes é malformada; bools empacotados: contagem ≤ 8× os restantes; capacidade dos maps de `readParameterTable`/`deserializeDictionary` = min(contagem, restantes)) e a recursão ganhou limite de profundidade (`maxDeserializeDepth = 64`; máxima observada nos fixtures: 3). Motivação real: um pacote de 34 bytes alocava ~1,9 GiB (fatal OOM em array tipado com contagem 0xFFFFFFFF — 17/34 GiB) e aninhamento de 4.000.000 de níveis dava "fatal error: stack overflow" (não recuperável). Segunda camada: `ReceivePacket` recupera panics (inclusive de callbacks), registra e fica pronto para o próximo pacote. Testes: caracterização de todos os tipos com dados válidos (fica verde com os limites — dado válido não muda de resultado), hostis com alocação medida < 32 MiB, casos que matavam o processo em processo filho (re-exec com `PHOTON_HOSTILE_CHILD=1`; o pai afirma exit 0 e ausência de "fatal error") e fuzz nativo (`FuzzDeserializeParameterTable`, `FuzzReceivePacket`, sementes rodam no `go test ./...`; 60s por alvo local, sem falhas). Mutações M1 (um por grupo: bool empacotado, tipado numérico/string, object, nested, dictionary/hashtable, cap da tabela), M2 (sem limite de profundidade), M3 (sem recover), M4 (limite 100M) e M5 (contagem > 10× restantes) todas mortas. **Para a correção chegar ao app instalado é preciso um release `desktop-v*` (manual, decisão do dono; não disparar sozinho)**. Ajuste posterior no mesmo PR (#99): **orçamento total de alocação por decodificação** — "contagem ≤ bytes restantes" por nível ainda amplificava: 60 níveis com contagem 1.000.000 + 1 MiB de enchimento alocavam ~916 MiB para ~1 MiB de entrada (razão ~916×; 4 MiB → ~3.662 MiB), porque os makes de cada nível somam. Agora toda tabela parte com orçamento = tamanho da entrada, compartilhado por toda a recursão: cada make dependente de contagem paga 1 por elemento (bools empacotados: (contagem+7)/8) e contagem acima do orçamento restante é reduzida ao que resta; limite resultante ≈ 16× a entrada (maior elemento: `interface{}`). Detalhe: `make(map, N)` pré-aloca ~84 bytes/slot no runtime atual — muito acima do 1/elem cobrado — então hints de map acima de `maxMapHint = 1024` não vão ao make. Testes de amplificação (falham no código sem orçamento: T1 916,0 MiB) incluídos ao corpus de sementes dos fuzz; mutações M6–M10 (sem cobrança em object/nested/dictionary, orçamento ×10, bools sem cobrança) todas mortas — a do dictionary exigiu cenário com aninhado de elementos 0-byte (typeIntZero) esgotando o orçamento e dict irmão crescendo por inserção com chaves distintas |
| (2026-12, PR 7) | **Release do desktop endurecido: três jobs (prepare → build → publish)** (.github/workflows/desktop-release.yml): permissions do workflow caem para `contents: read`; só `publish` tem `contents: write` (+ `id-token: write`/`attestations: write` SOMENTE lá, para o atestado de procedência do ZIP com actions/attest-build-provenance v1.4.4). `prepare` (ubuntu) roda scripts/ci/resolve-release-tag.mjs (Node, sem dependências; entradas por env: EVENT_NAME/REF_NAME/SHA/VERSION_INPUT) que move a lógica PowerShell anterior — valida formato da tag/versão, ancestralidade em origin/main e tag existente em outro commit, e NÃO cria tag nem faz push. `build` (windows) SEM cache (setup-node v7 com `package-manager-cache: false` — o default true liga cache automático; setup-go `cache: false`), checkout com persist-credentials: false, gera ZIP+SHA256SUMS e upload-artifact v5 (retenção 7 dias). `publish` (ubuntu, Environment `release`, só push de tag ou dispatch com publish=true): download-artifact v5, confere SHA-256 do ZIP baixado (`sha256sum -c`) ANTES de `gh release create --target` (tag LEVE, não anotada — eventos com GITHUB_TOKEN não disparam outros workflows). Novo input dispatch `publish` (boolean, default false = ensaio). concurrency desktop-release sem cancelamento; timeout em todos os jobs; actions fixadas por SHA (upload/download-artifact v5.0.0, attest-build-provenance v1.4.4 — SHAs confirmados via git ls-remote, tags leves). Baseline do zizmor regenerada NO MESMO PR: as 7 entradas de desktop-release.yml saíram; restam 3 pré-existentes (ci.yml ×2, codeql.yml ×1) — zero achados no workflow de release. Testes novos: resolve-release-tag.test.mjs (10 casos com repos git REAIS) e release-workflow.test.mjs (16 invariantes, comentários ignorados — M12 não gera falso positivo); mutações M1–M13: M1–M11 e M13 mortas com teste matador, M12 (cache em comentário) passa sem falso positivo. Docs: novo fluxo, Environment `release` (seção 9) e ruleset de tags recomendado. Pendência manual #22: Environment antes do merge + ensaio + release. Ajuste de auditoria no mesmo PR: job **verify-artifacts** novo (ubuntu, needs: build, contents: read, sem environment nem segredos) roda SEMPRE — no ensaio ele baixa o artifact e confere o checksum, exercitando download+sha256sum que antes só aconteciam no primeiro release real; publish passa a needs: [prepare, build, verify-artifacts] e mantém a própria conferência. Actions atualizadas para versões estáveis com >14 dias (confirmadas na API de releases em 2026-12-18): upload-artifact **v7.0.2** (2026-10-07), download-artifact **v8.0.2** (2026-10-07), attest-build-provenance **v4.2.2** (2026-08-06) — SHAs dos commits das tags fixados via git ls-remote; inputs name/path/retention-days/subject-path compatibles, sem mudança de permissões (v4 do atestado é wrapper do actions/attest mas keep compatibility documentada). Cabeçalho corrigido (gera), jobs com name: explícito e comentários inline em cada permissão do publish — zizmor --persona pedantic limpo. Novos testes: verify-artifacts sem environment/contents: read/sha256sum -c, publish com verify-artifacts em needs, verify-artifacts sem if:/inputs.publish. Mutações M17–M21 + M1–M13. | Inclui também a pendência #21 (README em inglês) que ficou da branch local para o próximo PR de auditoria | mergeado; histórico preservado |
| (2026-12, PR 8b) | **Node 24 do Pages fixado por `.node-version`**: arquivos `.node-version` com `24` na raiz do repo E em `apps/web/` (a doc do Cloudflare Build image diz "root directory of your project" sem esclarecer monorepo — por isso os dois; o preview prova qual é lido). Painel do projeto não aceita NODE_VERSION (variáveis gerenciadas via wrangler.toml), então o arquivo é o único canal. Não cria .nvmrc nem .npmrc; build v3 não lê engines. node-version.test.mjs estendido: os dois arquivos com a mesma linha coerente com engines e com os node-version dos workflows; sem .nvmrc; sem node-version-file nos workflows. docs/deploy.md, seção 4 documenta o motivo e a URL da doc (default 22.23.4 segundo a doc em 2026-11-28, não fato permanente). Pendência manual #24: confirmar 24.x no log do build do preview ANTES do merge | mergeado; histórico preservado |
| (2026-12, PR 9) | **Cabeçalhos de segurança do site (Pages) e da API**: `apps/web/public/_headers` com regra `/*` — CSP em MODO DE OBSERVAÇÃO (Content-Security-Policy-Report-Only: default-src 'none' + allowlist provada no passo 0: só render.albiononline.com é carregado de fora; hash sha256 do script inline hasheado com LF, como o git storja e o Pages serve), X-Frame-Options DENY (aplicado de verdade porque frame-ancestors não bloqueia em Report-Only), nosniff, Referrer-Policy, Permissions-Policy, HSTS max-age=31536000 SEM includeSubDomains/preload e COOP same-origin; SEM COEP/CORP (podem quebrar as imagens externas). API ([[route]].ts): objeto securityHeaders Único espalhado no json() e no gateError() — x-content-type-options nosniff, CSP default-src 'none'; frame-ancestors 'none', referrer-policy no-referrer, cross-origin-resource-policy same-origin em TODAS as respostas (200/400/404/429/502/503), sem mudar cache-control/status/corpo nem adicionar CORS. Testes: scripts/ci/security-headers.test.mjs (dist real: _headers, limites 100 regras/2000 chars, hash do script inline recalculado com normalização CRLF→LF, falha com "atualize o hash na CSP") e apps/web/test/security-headers-api.test.mjs (Function REAL com core stubado: 10+ caminhos, 4 cabeçalhos novos + antigos intactos). Docs: docs/cabecalhos-de-seguranca.md (o que cada um faz, como conferir com Console/curl, promoção e revert). Mutações M1–M14. Pendência manual #25: Console do preview antes de promover a CSP. Ajuste pós-rebase: o teste de cabeçalhos apaga e reconstrói `apps/web/dist` a cada execução (sem depender de dist pré-existente) e ganha asserção de que `report-only` aparece só no nome da CSP, sem coexistência das duas versões; o conflito foi resolvido mantendo PR 8b antes do PR 9 e pendências #24/#25 | mergeado; histórico preservado |
| (2026-12, PR 10) | **Uploaders do desktop sem panic e NATS migrado**: `createUploaders` apara espaços, trata `noop` sem criar uploader e escolhe pelos esquemas completos `https+pow://`, `http+pow://`, `https://`, `http://` e `nats://`; alvos inválidos não entram no cache. O uploader NATS usa `github.com/nats-io/nats.go` v1.25.0 (última versão estável antes da dependência externa de compressão; mantém o grafo e o govulncheck inalterados), trata erros de conexão/publicação, reconecta indefinidamente e registra tópico/tamanho em falhas. Testes com servidor NATS falso cobrem payload, reconexão e concorrência; go.mod/go.sum removem go-nats/gnatsd. Docs e pendência manual #26 registrados | mergeado; histórico preservado |
| (2026-12, PR 9b) | **CSP bloqueante e análise robusta do HTML**: `apps/web/public/_headers` renomeia somente `Content-Security-Policy-Report-Only` para `Content-Security-Policy`, sem mudar diretivas; `frame-ancestors` passa a valer e X-Frame-Options permanece. `scripts/ci/html-csp-check.mjs` analisa tags/atributos sem depender de regexp de `<script>` sem atributos, aceita o `index.html` real e rejeita scripts inline sem hash, scripts/links externos, tags proibidas, eventos e `javascript:`; fixtures hostis em `scripts/ci/html-csp-check.test.mjs` cobrem maiúsculas, espaços, aspas, quebras de linha e URLs hostis. Docs atualizam verificação no Console, reversão em um commit e fontes oficiais; pendência manual #27: preview com Console aberto ANTES do merge, todas as telas, imagens dos itens e nenhum `Refused to ...` | mergeado; histórico preservado |
| (2026-12, PR 8) | **TypeScript único 7.0.2, engines do Node e ignore do Wails no Dependabot** (sem código de aplicação; PR 9 de cabeçalhos de segurança fica de fora): (1) dependabot.yml ignora `github.com/wailsapp/wails/v3` (gomod) e `@wailsio/runtime` (npm do frontend) — JS e Go do Wails sobem juntos por PR deliberado (PRs #104/#105 fechados); testes travam que só esses dois estão ignorados e a raiz não ignora typescript. (2) go-toolchain.test.mjs passa a ignorar comentários YAML — chave `go-version-file` só comentada NÃO conta (mutante M4 vivo no teste antigo, morto no novo). (3) typescript removido das devDependencies de apps/web, apps/bot e packages/core (fica só a raiz ^7.0.2); lock sem as 3 cópias aninhadas 5.9.3; apps/web/test/api-rate-limit.test.mjs trocou `ts.transpileModule`/`ts.ModuleKind` (quebrado no TS 7 — TypeError reproduzido) por `stripTypeScriptTypes` de node:module mode 'strip' (suficiente: os arquivos só têm sintaxe apagável; transform removido no Node 26); 13 testes verde e typecheck nos 4 workspaces em 7.0.2; novo typescript-single-version.test.mjs (manifests, lock com UMA entrada 7.x, nenhum import de typescript em código). (4) engines.node >=24 na raiz (CI usa 24; Node 22.24 cancela 2 testes de api-cache — reproduzido); lock ganhou só o campo engines; READMEs alinhados para Node 24 com nota de que o Node do Pages é configurado no painel (default v3: 22.23.4) e engines só avisa. Novos testes node-version.test.mjs; test:ci-scripts estendido com os três testes novos. Mutações M1–M11 + antigos todas mortas | mergeado; histórico preservado |
| (2026-12, PR 7b) | **Input `modo` (choice) no lugar do boolean `publish`** no workflow de release: a caixa de seleção do GitHub mostrava a descrição "false = só compila e valida" MARCADA como publish=true — risco de publicar sem querer. Agora o dispatch tem `modo` (type: choice, required, default `ensaio`, options na ordem [ensaio, publicar]) com descrição explícita nos dois lados; o job publish roda com `github.event_name == 'push' || inputs.modo == 'publicar'` (igualdade EXATA, nada de `!=`). prepare ganha passo que escreve no GITHUB_STEP_SUMMARY o modo e a versão em linguagem clara (via env, nunca ${{ inputs.* }} no run:). Docs e testes atualizados; motivo da mudança registrado por causa da confusão da UI | mergeado; histórico preservado |
| (2026-12, PR 6) | **Toolchain do Go do desktop-client: 1.25.0 → 1.27.5** (sem release, sem tag, sem mudar dependências): desktop-client/go.mod ganhou `go 1.27.5` (SEM linha toolchain); `go mod tidy` só reordenou blocos require (mesmas versões) e foi revertido — o diff final é SOMENTE a diretiva go, go.sum intacto. Fonte oficial consultada em 2026-12-18: https://go.dev/dl/?mode=json mostra ramos suportados 1.27 (patch mais novo 1.27.5) e 1.26 (1.26.12); escolhida 1.27.5 = patch estável mais novo do ramo mais novo. govulncheck v1.1.4 com GOTOOLCHAIN=go1.27.5 GOOS=windows: "Your code is affected by 0 vulnerabilities" da stdlib (restam 1 em pacote importado + 5 em módulos exigidos, não chamadas — pendência #20/Dependabot). ci.yml, desktop-release.yml e security-audit.yml continuam com setup-go go-version-file: desktop-client/go.mod (nenhum go-version: fixo) — travado por scripts/ci/go-toolchain.test.mjs (PISO 1.27.5, sem toolchain mais antiga, docs com a mesma versão). Mutações M1–M5 todas mortas. Docs de versão mínima atualizados; pendência manual #20: rodar Security audit de novo e confirmar zero stdlib; release é decisão do dono | mergeado; histórico preservado |
| (2026-12, PR 5) | **Dependabot completo + workflow Security audit** (só configuração de CI; nenhum código de aplicação, nenhum lockfile): `.github/dependabot.yml` passa a cobrir 4 entradas — npm `/` (limite 1→5), npm `/desktop-client/frontend` (lockfile próprio da raiz), gomod `/desktop-client` e github-actions `/` (limite 1, agrupado em um único PR com patterns `*` — CodeQL exige init/analyze na mesma versão, visto em #94); entradas de dependências com limite 5 e grupo minor-and-patch. Documentado no arquivo: o limite conta só updates de versão — os de segurança têm limite próprio fixo (10 PRs abertos). Workflow novo `.github/workflows/security-audit.yml`, INFORMATIVO (fora do ruleset, não mexe no job `check` do ci.yml): schedule semanal (seg 06:17 UTC, fora da hora cheia), workflow_dispatch e pull_request com paths (`.github/workflows/**`, `.github/dependabot.yml`) — NUNCA pull_request_target; `permissions: contents: read`; concurrency por ref com cancelamento (aqui não há deploy). Jobs: `workflows-lint` (actionlint@v1.7.7 + zizmor 1.33.1 via pip `--require-hashes` de scripts/ci/zizmor-requirements.txt com hashes sha256; zizmor não tem dependências transitivas) em todo disparo; `dependency-audit` (npm audit --audit-level=high na raiz e no frontend do desktop) e `go-vulncheck` (govulncheck@v1.1.4, windows-latest) só em schedule/dispatch (`if: github.event_name != 'pull_request'`). Só checkout/setup-node/setup-go, MESMOS SHAs do ci.yml; nenhum `secrets.`/`environment:`; nenhuma interpolação `${{ github.event` em `run:`. Testes estruturais dos DOIS arquivos reais em scripts/ci/dependabot-config.test.mjs e security-audit-workflow.test.mjs (sem parser YAML nas dependências — leitura de texto normalizada, limitação documentada; validação contra o schema oficial do SchemaStore feita na revisão), estendendo `test:ci-scripts` (sem mexer no ci.yml — o passo já chama o script). Mutações M1–M10 todas mortas (M1 gomod fora, M2 diretório inexistente, M3 limite 1, M4 agrupamento das actions fora, M5 pull_request_target, M6 SHA→tag, M7 secrets.X, M8 audit em pull_request, M9 govulncheck@latest, M10 sem permissions). Achados pré-existentes NÃO consertados → pendência #19; TS/engines → PR 7 | Ajuste pós-auditoria no mesmo PR: o passo zizmor na CI falhava com os achados PRÉ-existentes (exit 14 — local era só relatório). Agora o job falha só em achado NOVO: `zizmor --offline --format=json` alimentado a `scripts/ci/zizmor-check.py`, que compara com a baseline versionada `scripts/ci/zizmor-baseline.json` (10 achados pré-existentes: 4× artipacked, 6× cache-poisoning; JSON do zizmor expõe mais que o resumo plain — por isso 10 e não 6). Nada é suprimido: os pré-existentes continuam no log, e achado fora da baseline recusa (mutações: achado fake novo → falha; JSON corrompido → falha; json real → passa). `|| true` no zizmor é seguro: a decisão é do check, e JSON inválido também falha o job. setup-go do workflows-lint com `cache: false` (go.mod fora da raiz — o cache padrão falhava com "Dependencies file not found") e o do go-vulncheck com `cache-dependency-path: desktop-client/go.sum`. Teste novo no security-audit-workflow.test.mjs trava o mecanismo (JSON + check + baseline presentes no workflow e no disco). | Ajuste de auditoria no mesmo PR: os mutantes (a) passo zizmor-check removido, (b) npm audit do frontend removido, (c) npm audit sem --audit-level=high e (d) persist-credentials: true no go-vulncheck SOBREVIVERAM (49/49). Agora cobertos: novas asserções em security-audit-workflow.test.mjs (ordem emissor→check do zizmor — o passo foi DIVIDIDO em dois; dois passos npm audit raiz+frontend com --audit-level=high e npm ci antes; persist-credentials: false nos 3 checkouts; go-version-file desktop-client/go.mod) e zizmor-check.test.mjs novo (6 casos contra o script REAL: baseline igual→0, achado novo ident/arquivo→1, JSON inválido→fail-closed, lista vazia→0, linha +1→1 porque a baseline casa por linha; pula com mensagem clara se python3 não existir — override ZIZMOR_CHECK_PYTHON para rodar local). docs/configuracao-repositorio.md documenta a regra de regeneração da baseline (somente no mesmo PR que moveu a linha, diff visível na revisão, achado novo nunca entra sem revisão) com o comando exato. Mutações (a)-(h) + M1-M10 todas mortas, cada uma com teste matador identificado. | mergeado; histórico preservado |
| (2026-12) | **Deploy automático dos Workers por GitHub Actions** (`.github/workflows/deploy-workers.yml`, novo): merge em `main` que tocar `apps/bot/` ou `apps/api-limiter/` (exceto `*.md`) dispara deploy com aprovação manual no Environment `production` (revisor obrigatório = dono; sem bypass; só `main`). Sem paths no gatilho e sem actions de terceiros: o script `scripts/ci/changed-workers.mjs` (sem dependências) roda `git diff --name-only BEFORE SHA` e publica `bot`/`limiter`/`register_changed` (com `core.quotePath=false` para espaços/acentos; base desconhecida — BEFORE zerado, vazio ou fora do clone — imprime `false` e avisa "use workflow_dispatch", nunca publica no escuro). Ordem limitador → bot (`deploy-bot` = `!cancelled() && bot==true && main && result != 'failure'`); versões marcadas com `--message "git <sha-curto>"`; registro de comandos do Discord continua MANUAL (token não vive no GitHub). Segredos `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` só no `env:` do passo de deploy de cada job (nunca em install/test/build); nenhuma interpolação `${{ }}` dentro de `run:` (tudo via `env:`); `permissions: contents: read`; concurrency `deploy-workers` sem cancelamento; actions fixadas nos MESMOS SHAs da ci.yml (checkout v7, setup-node v7, Node 24); smoke tests opcionais via `vars.BOT_URL`/`vars.SITE_URL`. Invariantes do workflow afirmados em `scripts/ci/deploy-workflow.test.mjs` (sem parser YAML nas dependências — verificação estrutural do arquivo real, limitação documentada); testes do script contra repositórios git REAIS temporários; ambos em `npm run test:ci-scripts`, passo novo na CI (nome do check `check` inalterado). Mutações M1–M10 todas mortas. Sem efeito em produção até o primeiro deploy; o deploy manual com `npm run deploy` continua valendo como alternativa. Ajuste posterior no mesmo PR: **guarda de run obsoleto** — a doc oficial de concorrência (consultada em 2026-12-17) garante que um run pendente do grupo é cancelado quando outro entra ("will be canceled and the new queued job or workflow will take its place") e que "Ordering is not guaranteed": run antigo aprovado tarde pode publicar código mais velho por cima do novo, e o run substituído perde a própria mudança (cada run só vê BEFORE..SHA do próprio push). Antes de cada deploy, `scripts/ci/assert-main-tip.mjs` compara `EXPECTED_SHA` com `git ls-remote origin refs/heads/main` e recusa (fail-closed: remoto inalcançável, resposta vazia ou ambígua, sha divergente) com a mensagem "run obsoleto: main avançou para <sha7>; use workflow_dispatch (both) para publicar o estado atual". Limitações documentadas em deploy.md (6c), com a recomendação de aprovar/rejeitar o run pendente antes de mergear outro PR dos Workers; testes da guarda contra bare + clones reais (M11–M15 mortas) |
| (2026-11, PRs #56–58) | cidade de venda explícita no scan + i18n "craftável"; crests de facção de mobs viraram drop-only; campo `station` nas receitas (buildings.xml) e limpeza de 960 receitas fantasma (melding, vanity, skins, trade packs) |
| (este)    | aba Diários: calculadora de diários de trabalhador (coleta, pesca, craft, mercenário e troféu) — `journals.json` GERADO dos `<journalitem>` do dump (lootlist com pesos, fama, custo NPC) + `journals.ts` no core (EV por rolagem ponderada) + `JournalsPanel` no site usando `/api/prices`; fallback do custo pro NPC quando o mercado não tem preço |
| (este)    | aba Transmutação: `transmute.json` GERADO das receitas com botão TRANSMUTE do dump (191 conversões; inclui pedra encantada, ausente na wiki, e corrige T8 .3→.4 = 748.440) + `transmute.ts` no core (caminho mais barato por Dijkstra, taxa da estação em %) + `TransmutePanel` no site (compra o recurso de origem, compara com comprar o destino direto) |
| (2026-12) | bot bilíngue: `/config` com painel ephemeral de configurações (menu de idioma PT/EN, estilo bots de notificação), preferência por usuário em Workers KV (binding opcional `USER_SETTINGS`), `src/i18n.ts` com dicionário PT/EN cobrindo os 10 comandos, números formatados por locale; fix em `resolveItem` (entry do search se perdia e títulos mostravam o ID cru) |
| (este)    | aba Diários revisada: `profit` do core virou lucro RECURRENTE (o trabalhador devolve o diário vazio — custo do diário NÃO é subtraído por preenchimento; `firstCycleProfit` cobre a 1ª rodada) + `sellFullNet` (venda do diário cheio líquida das mesmas taxas); `JournalsPanel` compara as duas estratégias lado a lado (job × vender cheio), renomeia a coluna de preço unitário e explica as quantidades fracionadas (média esperada da lootlist) |
| 15 | Roadmap do site — refino, ouro e guia de ilhas ✅ publicados e revisados (PRs #47 e #51–54): `refining.ts` + `/api/refine`, `fetchGold` + `/api/gold` (resumo do ouro fixo no header com popover de histórico de 31 dias), `IslandGuide` v2 (custo por nível, materiais de construção, bônus por cidade, prós/contras dos arquétipos, ranking de retorno por tempo), filtros de categoria no scan (`RANK_GROUPS`/`rankGroupPredicate` no core, param `groups` do `/api/rank`). **Diários de trabalhador ✅** (aba Diários): `journals.ts` no core consome `src/data/journals.json`, **gerado no build-data** a partir dos `<journalitem>` do dump do cliente (ao-bin-dumps items.json) — lootlist com pesos, `baselootamount` (rolagens a 100%), `maxfame` (fama pra encher) e custo NPC; cobre os 133 diários: coleta, pesca (distribuição real, com água salgada e raros — o modelo "só água doce" do AlbionKit estava incompleto), craft, mercenário (silveramount; acima de 100% = chance de dobrar) e **troféus** (sempre 1 troféu do tier por journal). Modelo validado: soma do loot de coleta = base da wiki (38/60/48/32/32/38,4/38,4); T8 pesca e T2 troféu de pesca fecham dígito a dígito com o albiononline.th.gl/laborer-calculator. **Custo do journal vazio consulta `T{n}_JOURNAL_{X}_EMPTY` na AODP** (id base não tem dado — ver 4c); o painel compara as duas estratégias lado a lado (rodar o job × vender o journal **cheio** (`_FULL`) líquido das taxas, com a melhor destacada). O card de custo mostra **mercado e NPC** lado a lado (marca qual está em uso) e o aviso de que o preço NPC só vale com o trabalhador contratado numa ilha do jogador — análise por tier (NPC é teto, não piso: empties de T6–T8 circulam abaixo do NPC) em `.scratch/wiki-transmute-factions.md`. **"Sem scan recente na AODP" ≠ sem oferta in game** (armadilha, 2026-12): a AODP só serve o que algum cliente capturou nos últimos dias (~7) — a captura é passiva, registra só os mercados abertos na tela do mantenedor; diário vazio "sem preço" num tipo/tier que ninguém escaneou é lacuna de cobertura, não de upload. O card distingue os dois motivos (`journalCostUnavailable`): `no-data` (sem linha viva) e `no-side-price` (tem linha, mas o lado do modo de compra está vazio — ex. só ofertas de venda com "ordem de compra" selecionado; o caso real de 2026-12-06 era este). O aviso de retorno incompleto **nomeia os itens faltantes** (rolls raros de loot encantado — ex. `T6_WOOD_LEVEL2@2`/`LEVEL3@3` — costumam não ter preço; a linha correspondente na tabela mostra "—"). **Lucro é recorrente** — o trabalhador devolve o diário vazio, então o custo do diário não entra por preenchimento (`firstCycleProfit` mostra a 1ª rodada amortizando a compra). Captura própria completa de Thetford (2026-11-27, 305k registros/7.028 ids) em `%LOCALAPPDATA%\AlbionMarketPersonal\market-orders.jsonl` — só confirmou as regras acima, nada divergente. **Transmutação ✅** (aba Transmutação): `transmute.json` GERADO das receitas com botão TRANSMUTE do dump do cliente (191 conversões; a wiki da época errava T8 .3→.4 — 784.440 vs 748.440 do cliente — e não listava pedra encantada); `transmute.ts` no core acha o caminho mais barato por Dijkstra (a ordem tier/encantamento muda o custo); `TransmutePanel` compara transmutar vs comprar o destino direto; o lucro mostrado é o **total da quantidade** (sub mostra o por-unidade), e quando falta preço vivo (fonte ou destino) o card exibe "—" com o item/cidade faltantes nomeados — nunca um "lucro" negativo que seria só o custo negado. A taxa do dono da estação não está no dump — campo % na UI, hipótese e medições na seção 4b. **Artifact Foundry ✅** (aba Fundição): `foundry.json` GERADO no build-data das receitas de `<simpleitem>` das famílias RUNE/SOUL/RELIC/SHARD_AVALONIAN T4–T8 + **Antiquarian's Den e mounts de guerra** (2026-12, 46 itens) — cada item tem até 5 rotas: combinar 5× do anterior da cadeia (runa→alma→relíquia→estilhaço), prata base + 1 insumo (o jogo cobra **floor(base × 1,156)**, markup global de NPC — o painel já mostra o preço cobrado), N × Energia Sugada (`UNIQUE_GVGTOKEN_GENERIC`, 150 Favor cada no SEASONS_STORE, mas **circula no mercado** e entra pelo preço vivo da AODP) com `@amountcrafted` por craft (runas T4/T5/T6 = 75/15/3; alma T4 = 7), **lista fixa de recursos** (mounts de guerra: mount base + materiais + Siphoned Energy; Demon Crest: 50× runa do tier com `@buildingfilter HIGHLAND_DEAD_HELL_DEN_NPC_SHOP`) e **Favor** (crests e spiders do Den; equivalente em prata = Favor/150 × preço vivo do SE, gate de standing exposto mas não precificado). Famílias novas no `FoundryFamily`: demon/avalon/brecilien/smuggler (crests T4–T8, `CAPEITEM_*_BP` — AVALON/FW_BRECILIEN/SMUGGLER só têm rota de Favor) e `FOUNDRY_SPECIAL_IDS` (spiders `T5/T8_FARM_SPIDER_HELL_BABY` — farmableitem, não simpleitem! — e os 4 mounts de guerra) aparecem num seletor próprio "Den e montarias" no painel. `T8_MOUNT_MAMMOTH_BATTLE` não existe nomeado no índice do jogo (só a variante @1 "Elder's Command Mammoth") — fallback de nome em `items.ts`. **Hipótese não confirmada in game**: a rota de 50× runa do Demon Crest vem do dump com buildingfilter do Den — se o den não oferecer essa troca, remover a rota. `foundry.ts` no core calcula as rotas com crafts inteiros (ceil(qtd/rendimento)) e aponta a mais barata; API nova: `calcFoundry({ targetId, ... })` (sem family/tier). O painel compara com comprar direto e com vender o destino (lucro só com preço completo, "—" com item/cidade nomeados — mesmo padrão da transmutação); mounts/crests/spiders não tradeam na AODP, então o painel mostra só o custo de aquisição. Casos no sanity: 625→722 (floor), 40.000→46.240, yield 75/7, 300 Favor = 2 SE, 50× runa, mount 165.000 com preços fictícios, rota incompleta nunca vira custo 0. **Recompensas de facção: custos extraídos do dump** — `craftingrequirements` traz `currency` (`FACTION_SWAMP/MOUNTAIN/STEPPE/FOREST/HIGHLAND/CAERLEON`) + `@minstanding` (78 linhas, 13 itens/facção, iguais entre as 6: token 3.000; crests 400/2.250/3.000/7.500/15.000; montaria baby 3.000/elite 50.000; chests 9.000; vanity 8.000–40.000) — confirmado in game pelo mantenedor. Vendor prices não existem na AODP; usar as constantes do dump (hipótese antiga 12,5×itemvalue descartada). Trackers = pendência #16 | transmutação e foundry publicadas; facção aguardando (dados mapeados, ver 4b) |
