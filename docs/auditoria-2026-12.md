# Auditoria de 2026-12 — retrato final

Fechamento em 2026-12-27, sobre a `main` `7d121a7` (origem da auditoria: `9da97f9`).
Levantamento: 34 PRs mergeados desde a origem; o PR #96 é anterior e foi excluído.
Este relatório substitui a lista anterior de pendências; o histórico permanece no handoff.

## 1. Resumo

- A auditoria de segurança, CI, release, desktop, API, bot, site e docs foi executada por PRs,
  com passo 0, testes sobre artefatos reais e mutação em cópia descartável.
- Site e API estão no Pages; bot e limitador usam deploys dos Workers com aprovação no Environment `production`.
- O desktop publicou `desktop-v0.2.0` em 2026-12-27; `desktop-v0.1.4` é release anterior.
- O ZIP 0.2.0 passou no SHA-256 publicado; o executável confirma Go 1.27.5, Wails 3.1.0 e nats.go 1.56.0.
- Abertura manual do app e atestado de procedência foram confirmados pelo dono; não foram reexecutados aqui.
- Riscos aceitos e limites de verificação ficam separados abaixo; nada aqui altera produção.

## 2. Estado em produção e publicação

- **Site/Pages:** repositório Git-connected, root `apps/web`, build `npm ci --prefix ../.. && npm run build:web --prefix ../..`,
  saída `dist`; Node 24 fixado por `engines`, `.node-version` na raiz e em `apps/web/` e pela CI.
  A configuração efetiva do painel e o patch exato do Node no build não foram auditados.
- **Workers:** workflow **Deploy Workers** publica limitador antes do bot, com revisor obrigatório no Environment `production`;
  runs recentes na `main` concluíram com sucesso. O registro dos comandos continua manual e o token fica só na máquina local.
- **Desktop:** workflow **Desktop release** tem prepare, build, verify-artifacts e publish, com Environment `release`,
  checksum e atestado; `desktop-v0.2.0` aponta para `7d121a7`. O ruleset de tags protege `desktop-v*`.
- **Dependabot/Security audit:** Dependabot cobre npm, frontend, gomod e GitHub Actions; a auditoria roda actionlint,
  zizmor, npm audit e govulncheck. O modo padrão do zizmor está com baseline vazia.

## 3. Resolvido, por severidade e PR

### Média

- Parser Photon: limites de contagem, profundidade, orçamento de alocações e recover; PR #99.
- Go do desktop: `go.mod` em 1.27.5 e release 0.2.0 com o mesmo runtime; PR #107.
- Release do desktop: jobs separados, Environment `release`, checksum, atestado e ruleset de tags; PRs #110 e #111.
- Bot defasado e contrato desatualizado: `/transmutar`, contrato real e deploy automático; PRs #98 e #100.
- `DISCORD_BOT_TOKEN` sem uso no Worker: removido pelo dono; registro continua local; PRs #97 e #98.
- Uploaders e NATS: alvos, `noop`, reconexão, redação de URLs e nats.go 1.56.0; PRs #118 e #121.
- Dependabot, auditorias e checkouts: cobertura completa, `persist-credentials: false` e baseline vazia; PRs #101, #112 e #129.

### Baixa

- Cabeçalhos e CSP do site/API, inclusive promoção da CSP bloqueante; PRs #117 e #119.
- `compatibility_date` do bot e do Pages em `2026-11-25`, com smokes nas datas antiga e nova; PRs #124 e #131.
- TypeScript único, engines e Node 24; PRs #112 e #116. O lock atual resolve TypeScript 7.1.2 e Wrangler 4.176.0.
- Erros da API sem cache compartilhado; PR #124.
- Websocket local em loopback, sem panic e com timeouts; PR #122.
- Arquivos privados e remoção de credenciais dos logs; PR #125.
- Wails `v3.1.0` + runtime `3.1.0`, bindings e contrato Go↔frontend; PR #132.
- Documentação, build do bot e versão em inglês: PRs #97, #98, #108, #120 e #128; este PR confere o retrato final.
- Testes estruturais de workflows e baseline do zizmor: PRs #100, #101, #107, #110 e #129.

## 4. Aceito e pendente

### Dono

- Token da Cloudflare dos deploys sem expiração: trocar por volta de 12 meses.
- Previews do Pages públicos, sem Cloudflare Access: risco baixo aceito; configuração efetiva não auditada.
- `Access-Control-Allow-Origin: *` da plataforma na API pública, sem cookies: risco baixo aceito.
- Limitador aproximado por instância/localidade: **risco aceito**; hipótese e resultados em
  [docs/limitador-medicao.md](limitador-medicao.md), PRs #135 e #137. A medição do bot no Discord não foi feita;
  reabrir com aumento de chamadas ao AODP, relatos de usuários ou picos por IP.
- Proteção efetiva da pasta de extração no Windows (ACL) não confirmada; os modos `0600`/`0700` não substituem ACL.
- Executável sem assinatura de código: integridade por SHA-256 e atestado; atestado confirmado pelo dono.
- `zizmor --offline --persona pedantic` retorna 13 achados (9 informativos, 3 baixos, 1 médio); o modo padrão
  e a baseline vazia passam. Não tratar o modo pedante como limpo nem alterar workflows neste PR.

### Próxima IA

- Arrays aninhados de tipos sem corpo: decisão documentada no PR #130; reavaliar somente com evidência de tráfego real.
  Detalhes em [desktop-client/docs/photon-arrays.md](../desktop-client/docs/photon-arrays.md).
- Lacunas conhecidas de teste: parâmetro depois de array aninhado vazio; evento Go presente apenas em comentário de fim de linha.
- govulncheck: código afetado = 0; há 1 vulnerabilidade em módulo requerido que o código não chama. Manter no Dependabot.

## 5. Não verificado

- Limites do plano gratuito da Cloudflare e latência real dos comandos do bot.
- Pacote hostil de ponta a ponta pela rede real, com pcap; menções no Discord conforme a documentação oficial.
- `go test -race`, logs de build/execução da Cloudflare e o patch exato do Node usado no preview do Pages.
- Comportamento específico do Windows além do teste manual do release 0.2.0; ACL efetiva da pasta de extração.
- Abertura do app e atestado foram confirmados pelo dono, não independentemente por este agente.
- A medição do limitador no tráfego real do bot no Discord não foi executada.

## 6. Como reverter

Site: rollback do deployment no Pages ou `git revert`. Workers: listar deployments e fazer rollback da versão.
Desktop: publicar uma nova versão `desktop-v*`; o ruleset bloqueia apagar ou atualizar tags. Runbooks:
[docs/deploy.md](deploy.md) e [docs/cabecalhos-de-seguranca.md](cabecalhos-de-seguranca.md).

## 7. Linha de base de testes no fechamento

Medição em 2026-12-27 na `main` `7d121a7`: typecheck e sanity do core passaram; `test:bot` 28/28,
`test:bot-contract` 3/3, `test:bot-runtime` e `test:pages-runtime` passaram (peso local: search 61, rank 7),
`test:api-cache` 5/5, `test:web-validation` 11/11, `test:web-format` 1/1, `test:api-rate-limit` 13/13
e `test:ci-scripts` 161/161. `go test ./...` e o frontend `npm test` 3/3 + build passaram;
npm audit na raiz e no frontend = 0; actionlint = 0; zizmor padrão = 0 com baseline `[]`.
