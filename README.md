# Albion Market Tools (site, bot do Discord e app pessoal)

[English version](README.en.md) | Versão em português

Ferramentas de mercado para **Albion Online** — servidor **Americas (oeste)**:

- 🌐 **Site** (Cloudflare Pages):
  - Busca de itens (PT-BR/EN, light/dark)
  - **Calculadora de custo de craft** (retorno de recursos, impostos, modo de compra, opção de vender na melhor cidade — Caerleon e Black Market fora por padrão, opt-in)
  - **Lucro/arbitragem** (incluindo flip pro Black Market)
  - Aba **Oportunidades** — scan em massa de FLIP (instant buy numa cidade → instant sell noutra, qualquer item de mercado), com filtros de tier, encantamento, categoria e qualidade (nomes do jogo, com opção "todas"), escopo de cidades (seguras / todas / só Caerleon+Black Market) — um scan cobre as qualidades e trocar filtro depois é instantâneo, com cache da sessão — e card de histórico com gráfico por item
  - Aba **Encantamento** — comprar pronto vs. craftar em cada nível (.0–.3), com card expansível do que comprar em cada cidade
  - Aba **Refino** — custo e lucro de refinar por cidade, com RRR e taxa de estação
  - Aba **Diários** — lucro de trabalhadores com lootlist, custo e preço dos journals direto do cliente do jogo
  - Aba **Transmutação** — transformar recursos na Artifact Foundry (runas/almas/relíquias/pedras encantadas) vs. comprar pronto, com a taxa do dono da estação
  - Aba **Facção** — quanto prata vale 1.000 Favor nas lojas das 6 cidades, com a Energia Engarrafada como referência de conversão
  - Aba **Fundição** — o caminho mais barato para runas, almas, relíquias e Estilhaços Avalonianos (combinar 5×, prata + insumo ou Energia Sugada), além dos trades do Antiquarian's Den (Ornamentos/Favor) e mounts de guerra, com preços vivos
  - **Preço do ouro** fixo no cabeçalho (variação 24h/7d e histórico no clique)
  - **Guia de ilhas** (custos e materiais de upgrade, bônus por cidade, arquétipos com prós e contras)
- 🤖 **Bot do Discord** (Cloudflare Workers, free tier): `/preco`, `/craft`, `/lucro`, `/encantamento`, `/oportunidades`, `/diarios`, `/transmutar`, `/fundicao` e `/faccao` respondem usando **a mesma API do site**. `/craft` aceita venda na melhor cidade (Caerleon/Black Market fora por padrão, opt-in) e `/oportunidades` ordena por lucro líquido (opção de margem %).
- 🖥️ **App pessoal para Windows** (`desktop-client/`): interface PT-BR/EN, arquivo local das ordens de mercado observadas durante o jogo e envio do mesmo lote ao AODP.
- 📦 **`@albion/core`**: lógica compartilhada — cliente da API do [Albion Online Data Project](https://www.albion-online-data.com), banco de itens/receitas gerado dos dumps do jogo (`ao-data/ao-bin-dumps`), e as calculadoras.

```
albion_market_bot/
├── packages/core/        ← @albion/core: API, itens, receitas, calculadoras
│   └── scripts/build-data.mjs   (gera items.json + recipes.json dos dumps)
├── apps/web/             ← site (Vite/React/Tailwind) + functions/api/* (Pages Functions)
├── apps/api-limiter/      ← Worker interno de rate limit (sem endpoint público)
├── apps/bot/             ← bot do Discord (Cloudflare Worker + interactions webhook)
└── desktop-client/       ← app pessoal Windows: arquivo local + envio ao AODP
```

O app pessoal e seu fluxo de desenvolvimento estão descritos em
[`desktop-client/README.md`](desktop-client/README.md). Ele guarda localmente
as ordens de mercado observadas durante o jogo e continua enviando os mesmos
lotes ao AODP; a interface pode ser alternada entre português e inglês.
Versões do app são publicadas pelo workflow **Desktop release** do GitHub Actions,
com os jobs prepare, build, verify-artifacts e publish e aprovação no Environment
`release`. O `workflow_dispatch` aceita `modo=ensaio` (somente compila e valida) ou
`modo=publicar` (publica após a aprovação); um push de tag `desktop-v*` também
publica. O ZIP portátil leva checksum SHA-256 e atestado de procedência; o app
não se atualiza sozinho.

## Como funciona

1. Os preços vêm da API pública do **Albion Online Data Project** (`west.albion-online-data.com`), alimentada pelos uploads dos jogadores rodando o [cliente do projeto](https://github.com/ao-data/albiondata-client/releases).
2. Itens e receitas vêm dos dumps oficiais do jogo — o pipeline normaliza nomes **PT-BR**, encantamentos (`.1`–`.4`) e materiais (`T4_CLOTH_LEVEL1@1`, runas/souls/relics). Rotas alternativas mantêm seus próprios ingredientes, rendimento e prata; o cálculo aplica o RRR respeitando os limites de retorno informados pelo dump.
3. O site hospeda no Cloudflare Pages; as `functions/api/*` fazem proxy com cache e consultam o Worker interno de rate limit antes de processar pedidos. O bot (Workers) consulta essas mesmas URLs — nada de lógica duplicada.

## Desenvolvimento local

```bash
npm install
npm run build:data   # gera packages/core/src/data/{items,recipes}.json (já vem gerado no repo)
npm run dev:web      # interface Vite em http://localhost:5173 (sem Pages Functions/API local)
```

Para usar a API junto com o site, siga também a seção abaixo “Para testar a API localmente junto do site”;
ela inicia o Worker limitador e as Pages Functions locais.

O TypeScript é único na raiz da monorepo (`7.0.2`); os workspaces consomem a
mesma versão. Para validar as mudanças localmente (Node 24, como na CI):

```bash
npm run typecheck
npx tsc --noEmit -p packages/core/tsconfig.json
npm run test:bot
npm run test:api-cache
npm run test:api-rate-limit
npm run test:web-validation
npm run test:web-format
npm run build:api-limiter
npx tsx packages/core/test/sanity.ts
npm run build:web
```

Os testes do bot verificam assinatura, PING e janela temporal de cinco minutos. Os
testes do core cobrem deduplicação de chamadas simultâneas e limite de 256 entradas
no cache; os da API web cobrem formato e limites de entrada, e os do rate limiter
cobrem bloqueio antes do AODP, IP confiável e peso do `/rank`.

No PowerShell, se a política local bloquear `npm.ps1`/`npx.ps1`, use `npm.cmd` e
`npx.cmd` nos mesmos comandos.

Para testar a API localmente junto do site:

```bash
# Terminal 1 — Worker interno do limitador
cd apps/api-limiter && npm run dev
# Terminal 2 — Pages Functions + site
cd apps/web && npm run build && npx wrangler pages dev dist --service API_LIMITER=albion-market-api-limiter --port 8788
```

O `workers.dev` do limitador fica desativado; a Pages Function o chama por Service Binding.
O limite inicial é de 60 unidades por minuto por IP; `/api/rank` consome 10. O contador
é aproximado por localidade Cloudflare e IPs compartilhados dividem a mesma cota.

## Deploy do site (Cloudflare Pages)

1. Suba o repositório pro GitHub.
2. No dash do Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**.
3. Root directory: `apps/web`; build command: `npm ci --prefix ../.. && npm run build:web --prefix ../..`; output directory: `dist` (Node 24, como na CI).

**Nota sobre o Node do Pages:** o repositório fixa Node 24 no `engines.node` (`>=24`), nos arquivos `.node-version` da raiz e de `apps/web/` e no `setup-node` da CI. O build v3 não lê `engines`; como o painel deste projeto não gerencia variáveis, os arquivos `.node-version` são o canal de fixação. O `engines` só gera aviso do npm e não substitui o arquivo. Conferir o log do preview para confirmar o patch efetivamente usado no build.
4. Pronto — as functions em `apps/web/functions` vão junto automaticamente.

Antes de ativar a nova versão das Pages, publique o Worker interno uma vez:
`cd apps/api-limiter && npm run deploy`. Ele não tem URL pública; a Pages Function
usa o Service Binding `API_LIMITER`. A Pages passa a chamá-lo no deploy seguinte.

(Fallback manual — o normal é o deploy automático do Git integration no merge
na `main`: `cd apps/web && npm run build && npx wrangler pages deploy dist`.)

## Deploy do bot (Cloudflare Workers, free)

1. Crie o app no [Discord Developer Portal](https://discord.com/developers/applications):
   - Anote **Application ID** e **Public Key**.
   - Bot → **Reset Token** e copie o token.
   - *Instalação / bot*: sem intents necessários (só interações).
2. Configure o token e registre os comandos:

```bash
cd apps/bot
# .dev.vars local (não vai pro git): DISCORD_BOT_TOKEN=..., DISCORD_PUBLIC_KEY=..., DISCORD_APPLICATION_ID=..., SITE_URL=https://<seu-site>.pages.dev
npm run register          # registra os comandos do bot no Discord (usa DISCORD_BOT_TOKEN de .dev.vars/env, só nesta máquina)
npm run deploy            # npx wrangler deploy
```

   O token do bot é usado **apenas** pelo `register-commands.mjs`, na máquina
   de quem registra os comandos — o código do Worker não o lê.

3. No Developer Portal → General Information, cole o **Public Key** (conferir com o do wrangler.toml) e:
   - **Interactions Endpoint URL**: `https://albion-market-bot.<seu-subdominio>.workers.dev`

O deploy dos Workers é automático por GitHub Actions quando há push na `main`
que afete `apps/bot` ou `apps/api-limiter`: o workflow **Deploy Workers** usa o
Environment `production` com aprovação do dono, na ordem limitador → bot. O
registro dos comandos continua manual, com o token somente na máquina de quem
registra.

Para subir uma atualização depois de um merge (register, Pages, Worker, rate limiter e verificação), siga o **[runbook de deploy](docs/deploy.md)**.

Depois disso o bot responde `/preco T4_BAG`, `/craft item:T5_CLOTH`, `/lucro item:T6_MAIN_SWORD`, `/encantamento item:T4_BAG`, `/oportunidades tier_min:4 tier_max:5`, `/diarios tipo:ore tier:4`, `/transmutar recurso:ore tier_de:5 tier_para:6`, `/fundicao item:T4_RUNE_BENEFACTOR`, `/faccao` etc.

## Auditorias e segurança

- O workflow **Security audit** roda actionlint, zizmor, npm audit e govulncheck;
  é informativo e não substitui os checks obrigatórios da CI.
- O Dependabot cobre npm da raiz, npm do frontend do desktop, gomod e GitHub
  Actions; atualizações do Wails são deliberadas e devem ser testadas no app.
- O site usa cabeçalhos de segurança e CSP bloqueante; a API envia nosniff, CSP
  restritiva e os demais cabeçalhos. Veja [docs/cabecalhos-de-seguranca.md](docs/cabecalhos-de-seguranca.md).
- O fechamento da auditoria de dezembro está em
  [docs/auditoria-2026-12.md](docs/auditoria-2026-12.md).

## Limitações conhecidas

- Dados de mercado dependem de **scans da comunidade**: itens muito parados aparecem sem preço ou desatualizados (os painéis alertam quando os dados são antigos, e a calculadora de craft usa fallback com a cidade mais barata com dado vivo).
- A API do AODP tem throttle — o site e o bot consultam com cache (60s no site, 90s na API client). O cache do core retém até 256 chaves e compartilha chamadas simultâneas idênticas.
- A API rejeita buscas acima de 100 caracteres, mais de 200 IDs por pedido, IDs de mercado inválidos ou acima de 100 caracteres, cidades fora das cidades principais e qualidades fora de 1–5.
- A taxa de custo do uso da estação (usage fee variável por estação) **não** está incluída no modelo do craft; o desconto é manual (compare com o custo no jogo).
- Bot em Workers: sem *gateway*, então sem mensagem proativa/alertas automáticos — só responde a slash commands.

## Roadmap

- [x] Guia para contribuir scans com o cliente da comunidade (leitura passiva; execução manual na máquina do usuário, sem daemon próprio): [docs/scan-daemon.md](docs/scan-daemon.md)
- [x] Scan de FLIP entre vários itens (instant buy → instant sell, tipo ScanAlbion) — aba Oportunidades no site + `/oportunidades` no bot (rota cidade → cidade por linha)
- [x] Lucro de encantamento comparando comprar pronto vs. craftar .0/.1/.2 — aba Encantamento no site + `/encantamento` no bot
- [x] Arquivo local do app: filtra por qualidade e compara o menor preço histórico com Normal para o mesmo item, local e tipo de ordem.
- [x] Diários de trabalhador com lootlist e custo real do cliente do jogo — aba Diários no site.
- [x] "Melhor cidade" nas abas com venda de saída (Craft, Refino, Transmutação, Fundição, Diários): compara todas as cidades e usa a melhor; Caerleon e Black Market ficam fora por padrão (risco), com opt-in.
- [x] Calculadora de transmutação de recursos (foundry) com as taxas do cliente do jogo — aba Transmutação no site.
- [x] Calculadora da Artifact Foundry (runas/almas/relíquias/shards): combinar 5×, prata + insumo (markup NPC ×1,156) ou Energia Sugada — aba Fundição no site. Inclui os trades do Antiquarian's Den (crests e spiders por Favor, Demon Crest também por 50× runas) e mounts de guerra (mount base + materiais + Siphoned Energy).
- [x] Diários, transmutação e fundição no bot Discord — `/diarios`, `/transmutar` e `/fundicao` (mesma API do site).
- [x] Lojas de facção — aba Facção no site e `/faccao` no bot: prata por 1.000 Favor de cada item, com a Energia Engarrafada (150 Favor) como referência.
- [ ] Trackers locais de dungeon, dano, loot e coleta — dependem de fixtures reais mascaradas; plano em [docs/trackers-desktop-client.md](docs/trackers-desktop-client.md).

## Créditos e licenças

- Dados de jogo e de mercado: [Albion Online Data Project](https://www.albion-online-data.com) ([ao-data/ao-bin-dumps](https://github.com/ao-data/ao-bin-dumps)) e [Sandbox Interactive](https://albiononline.com).
- Inspirado em [AlbionKit](https://www.albionkit.com/bot), [ScanAlbion](https://scanalbion.com) e [albion-discord-bot](https://github.com/matchatealeaf/albion-discord-bot).
- Projeto de fã não afiliado à Sandbox Interactive. Albion Online é marca da Sandbox Interactive GmbH.
