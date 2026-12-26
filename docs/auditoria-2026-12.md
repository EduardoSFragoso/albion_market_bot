# Auditoria do albion_market_bot (dezembro de 2026)

Escopo: monorepo com packages/core, apps/web (Pages), apps/bot e apps/api-limiter (Workers), desktop-client (Go/Wails) e a CI. Método: um auditor leu o código, rodou o que o ambiente permitiu e fez mutação em cópia descartável de cada PR; outra IA implementou. Tudo o que está escrito nos docs anteriores foi tratado como alegação a verificar.

## Resolvido (por severidade, com o PR)

Média
- Parser Photon do desktop: um pacote de 34 bytes alocava cerca de 1,9 GiB, contagem enorme dava falta de memória e aninhamento de 8 MB dava estouro de pilha; depois do primeiro conserto ainda havia amplificação de cerca de 916 vezes por aninhamento. Resolvido com limite de contagem por bytes restantes, limite de profundidade, orçamento total de alocação (cerca de 16 vezes a entrada) e recover. PR #99.
- Arrays aninhados de tipos sem corpo: a contagem declarada pode ser truncada porque o clamp de segurança presume 1 byte por elemento. Decisão documentada no PR 16: manter o limite por necessidade de limitar alocações e por não haver evidência de tráfego real com esse formato; testes fixam o truncamento, o orçamento e os arrays válidos com corpo.
- Build do desktop com Go 1.25.0 (o go.mod): 42 vulnerabilidades da biblioteca padrão alcançadas pelo código (achadas pelo govulncheck do Security audit). go.mod passou para 1.27.5; o executável do release desktop-v0.1.4 embute go1.27.5 (confirmado com `go version -m` no binário publicado). PR #107.
- Atualização deliberada do Wails no desktop: resolvida no PR 18 com o par estável `wails/v3` `v3.1.0` + `@wailsio/runtime` `3.1.0`, bindings regenerados, testes de contrato Go↔frontend e remoção dos ignores do Dependabot. Nenhuma adaptação de API foi necessária; a execução manual da interface continua na checklist do dono.
- Release do desktop: um job com escrita e credencial persistida fazia o build; cache envenenável no setup-node e setup-go; ninguém barrava a publicação. Resolvido com os jobs prepare, build, verify-artifacts e publish, sem cache, Environment release com revisor obrigatório, verificação de SHA-256, atestado de procedência e ruleset de tags desktop-v* ativo com bloqueio de apagar/atualizar. PRs #110, #111.
- Bot do Discord em produção defasado em relação à API (o /transmutar mostrava "Station fee NaN%"), e os testes do bot usavam um mock do contrato antigo. Corrigido com republicação do bot, teste de contrato contra a Pages Function real e deploy automático dos Workers com aprovação. PRs #98, #100.
- Segredo DISCORD_BOT_TOKEN guardado no Worker sem nenhum uso no código: removido; docs e README deixaram de mandar recriá-lo no Worker. O token continua apenas no registro local dos comandos. PRs #97, #98 e ação do dono.
- Respostas de erro da API (400/404/502) herdavam cache público compartilhado de 60 s; 429/503 já usavam `no-store`. Resolvido no PR 13: `json()` usa `no-store` para status >= 400 e mantém o cache antigo para sucessos, com testes da Function real.
- Uploaders do desktop: alvos de ingestão de 4 a 8 caracteres (inclusive o `noop` documentado) davam panic por fatia fixa; o erro de conexão do NATS era descartado; biblioteca go-nats de 2018 impedia o Dependabot. Resolvido com HasPrefix, noop tratado e migração para nats.go v1.25.0 com reconexão. O follow-up do mesmo PR também removeu userinfo das URLs dos logs NATS, com testes para senha e token. PR #118.
- Arquivos do desktop eram criados com modos amplos no log, na gravação de pacotes e no estado da janela. Resolvido no PR 14 com `internal/privatefs` (`0600`/`0700`), escrita atômica e testes de modos e AST. Em sistemas que respeitam `FileMode`, novos arquivos ficam privados; arquivos existentes abertos sem substituição mantêm o modo atual. No Windows, a proteção efetiva depende da ACL da pasta, não desses bits.
- URLs de ingestão do desktop podían vazar userinfo e valores de query nos logs HTTP e NATS. Resolvido no PR 14 com redação de userinfo e de parâmetros sensíveis, inclusive em erros de rede; entradas inválidas são registradas apenas pelo tamanho.
- Dependabot sem cobertura de módulos Go e do frontend do desktop, limite de 1 PR e sem auditorias na CI. PRs #101 e #112 (ignore deliberado do Wails); workflow Security audit com actionlint, zizmor, npm audit e govulncheck.
- Checkouts do CI e do CodeQL persistiam credenciais do GitHub Actions nos artefatos. Resolvido no PR 15 com `persist-credentials: false` nos três checkouts, testes sobre todos os workflows e baseline do zizmor vazia; qualquer achado novo falha o job.

Baixa
- Site sem CSP, HSTS, X-Frame-Options, Permissions-Policy nem COOP; API sem nosniff e CSP restritiva. CSP primeiro em observação (#117), depois bloqueante (#119), com testes sobre o dist real e sobre o index.html.
- compatibility_date do Worker do bot estava em 2024-09-23; atualizado para 2026-11-25 no PR 13 após revisar as 85 flags e rodar o smoke real nas duas datas. O compatibility_date das Pages também foi para 2026-11-25 no PR 17, com a avaliação das flags, probe do cache concorrente e smokes antes/depois.
- TypeScript misto (5.9.3 em web, bot e core; 7.0.2 no limitador): alinhado em 7.0.2, com engines do Node 24 (#112) e .node-version com `24` para o build do Pages (#116). O patch exato do Node usado no build do Pages não foi verificado no log do preview.
- Docs desatualizados (KV, build:bot, caminho pessoal, token do Worker): #97, #98.
- Testes de estrutura de workflows (permissões, SHAs, segredos, comentários) e baseline do zizmor: #100, #101, #107, #110.

## Pendente e aceito
Dono
- Token da Cloudflare dos deploys sem data de expiração: trocar por volta de 12 meses (docs/configuracao-repositorio.md).
- Previews do Pages públicos (sem Cloudflare Access): risco baixo aceito; a configuração effective do painel não foi auditada neste PR.
- Access-Control-Allow-Origin: * na API (nas respostas JSON e de erro); os assets estáticos não definem esse cabeçalho no `_headers`. Dados públicos, sem cookie; risco baixo aceito.
- Conferir no painel do Pages se o build command usa `npm ci --prefix ../.. && npm run build:web --prefix ../..`; o README foi atualizado, mas a configuração effective do painel não foi auditada.
- Releases do desktop: o app instalado continua antigo até instalar um release `desktop-v*` posterior ao #118 e ao PR 14. O desktop-v0.1.4 é de 2026-12-19, é anterior à migração NATS e não deve ser tratado como contendo esses consertos.
- No próximo release do desktop (ensaio primeiro), conferir os arquivos criados no PC do dono e a ACL da pasta de extração; os bits `FileMode` não são a proteção efetiva no Windows.
- Peso do /rank no limitador (delta) e identidade por IP no tráfego do bot para o Pages: medição manual do dono em 2026-12-26 registrada em [docs/limitador-medicao.md](limitador-medicao.md). Decisão: **risco aceito** para o contador aproximado por instância (hipótese), com a prova local do peso no PR 19 (#135) e a sonda revisada neste PR 20. A medição do bot no Discord não foi feita; reabrir somente com aumento de chamadas ao AODP, relatos de usuários ou picos de requisições por IP.
Próxima IA (cada item em PR próprio, com passo 0 e mutação)
- Atualizar nats.go além da v1.25.0 (hoje é a última antes da dependência externa de compressão).
- Websocket local do desktop (opt-in): escuta em todas as interfaces e o CheckOrigin dá panic com Origin ausente.

## Não verificado
Limites do plano gratuito da Cloudflare, comportamento do Discord para menções em respostas de interação (só fonte secundária), latência real dos comandos síncronos do bot (limite de 3 s), caminho de pacote hostil de ponta a ponta com fragmentos pela rede real e pcap, código específico de Windows, a ACL efetiva da pasta de extração e o app Wails em execução, `go test -race`, e a leitura dos logs de build e de execução da Cloudflare (o auditor só viu o que o dono colou). Não há assinatura de código documentada no workflow de release: a integridade publicada é checksum SHA-256 e atestado de procedência do GitHub.

## Como reverter
Site: rollback do deployment no painel do Pages ou revert do PR. Workers: `npx wrangler deployments list` e `npx wrangler rollback <id-da-versão>`. Desktop: publicar uma versão nova; o ruleset ativo de tags desktop-v* bloqueia apagar e atualizar tags. Detalhes em docs/deploy.md e docs/cabecalhos-de-seguranca.md.
