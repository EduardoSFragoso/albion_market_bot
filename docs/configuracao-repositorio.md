# Configuração do repositório (remoto + proteções)

Adaptada para este monorepo npm/TypeScript, com site no **Cloudflare Pages** e bot em
**Cloudflare Workers**. Este repositório já está conectado ao GitHub e ao Pages; os
passos de criação abaixo servem para um projeto novo ou para reconstruir a configuração.
Merge em `main` inicia o deploy automático do site; o Worker do bot é implantado à parte.

**Regra central: alterações em conta e dashboards do GitHub ou Cloudflare exigem
autorização explícita, conforme `AGENTS.md`. Este documento registra o estado atual e
serve de guia de bootstrap; não repita passos de criação em uma instalação existente.**

## 1. Criar o remoto (somente para um projeto novo)

1. GitHub → New repository → nome `albion_market_bot` → **público ou privado, sem nenhum arquivo inicial** (nada de README/licença gerada, para o primeiro push não conflitar).
2. Não colar segredo em lugar nenhum — nem em issue, nem em descrição.

```bash
# na raiz do repositório
git remote add origin git@github.com:SEU-USUARIO/albion_market_bot.git   # ou https
git push -u origin main
```

3. Se usar SSH e ainda não tiver chave: `ssh-keygen -t ed25519` e cadastrar a pública no GitHub. **Nunca** enviar a chave privada para uma IA ou colar em chat.

## 2. Ruleset da branch principal

Neste repositório, `main` já exige PR, CI e CodeQL, e somente **Rebase and merge** está
habilitado. Confira o estado atual em GitHub → Settings → Rules →
Rulesets antes de alterar a configuração. Para outro repositório, use esta lista como
configuração inicial:

GitHub → Settings → Rules → Rulesets → criar regra para `main`:

| Regra | Por quê |
|---|---|
| Require pull request before merging | Toda mudança passa por PR revisável |
| Require status checks: **`check`**, **`Analyze (javascript-typescript)`** e **`Analyze (go)`** | Merge só com a CI completa e as análises de código verdes |
| Require linear history | Histórico limpo, fácil de reverter |
| Block force pushes | Impossibilita histórico reescrito por acidente |

O fluxo natural fica: mudança → branch → PR → **`check` + CodeQL (JavaScript/TypeScript e Go) verdes** → **Rebase and merge** em `main`
(único método permitido: merge commit e squash estão desativados no repo).

## 3. CI e verificações de PR

`.github/workflows/ci.yml` é a fonte da verdade para a verificação agregada `check` de GitHub Actions;
`.github/workflows/codeql.yml` define a análise CodeQL avançada. O ruleset ativo exige
`check`, `Analyze (javascript-typescript)` e `Analyze (go)`:

| Verificação | Comando |
|---|---|
| Typecheck de todos os workspaces | `npm run typecheck` |
| Sanity do core | `npx tsx packages/core/test/sanity.ts` |
| Testes do bot | `npm run test:bot` |
| Testes do cache do core | `npm run test:api-cache` |
| Validação da API web | `npm run test:web-validation` |
| Testes do rate limiter | `npm run test:api-rate-limit` |
| Build dry-run do limitador | `npm run build:api-limiter` |
| Build do site | `npm run build:web` |
| Sintaxe do registro de comandos | `node --check apps/bot/scripts/register-commands.mjs` |
| Testes e build do frontend desktop | `npm ci`, `npm test`, `npm run build` em `desktop-client/frontend` (Windows) |
| Testes Go e compilação do app desktop | `go test ./...` e `go build -o <temp>\albion-market-archive.exe .` em `desktop-client` (Windows) |

O Cloudflare Pages também publica uma verificação de preview nos PRs. A CI não faz deploy
de produção, não chama a API real do Albion e não publica secrets.

O workflow declara `permissions: contents: read`, reduzindo o poder do token. Atualize esta tabela
junto do workflow se os checks mudarem.

O job `desktop-client-windows` gera os assets da interface antes de testar e compilar o
aplicativo; não inicia o executável. O check obrigatório `check` agrega os resultados dos
jobs Linux (core/site/bot) e Windows (app desktop), de modo que a proteção existente cubra
ambos sem trocar o nome do status check obrigatório.

O workflow CodeQL também limita permissões a `actions: read`, `contents: read` e
`security-events: write`, e analisa Actions, Go e JavaScript/TypeScript nos PRs para `main`,
pushes em `main` e semanalmente. Go usa `autobuild`; as linguagens interpretadas usam
`none`. A configuração CodeQL do repositório deve estar em
**Advanced setup**; o **Default setup** desativa workflows avançados e bloqueia uploads.
Os jobs `Analyze (javascript-typescript)` e `Analyze (go)` devem continuar com esses
nomes porque são checks obrigatórios no ruleset.

## 4. Dependabot

`.github/dependabot.yml` com quatro entradas:

- `npm` — diretório `/` (workspaces pegam os manifests dos pacotes); limite 5
- `npm` — diretório `/desktop-client/frontend` (package-lock.json próprio, independente da raiz); limite 5
- `gomod` — diretório `/desktop-client`; limite 5
- `github-actions` — diretório `/`; limite 1, todas as actions agrupadas em um único PR (o CodeQL exige que init/analyze usem a MESMA versão — updates separados quebram o workflow, visto em #94)

As entradas de dependências agrupam minor/patch em um PR (`groups.minor-and-patch`); major vira PR individual. O `open-pull-requests-limit` conta só atualizações de versão: as de **segurança** têm limite próprio fixo do Dependabot (10 PRs abertos) e não são afetadas por esse número (doc: "Dependabot options reference", docs.github.com).

### Workflow "Security audit" (`.github/workflows/security-audit.yml`)

Informativo — **não** é check obrigatório do ruleset e não faz parte do job `check` do ci.yml; falha aqui não bloqueia merge. Dispara em: PR que toque `.github/workflows/**` ou `.github/dependabot.yml` (roda actionlint + zizmor), schedule semanal (segunda, 06:17 UTC) e `workflow_dispatch` (roda tudo, inclusive os audits de dependências). O que roda:

- `workflows-lint` — actionlint + zizmor (`--offline`) em todos os workflows, em todo disparo.
- `dependency-audit` — `npm audit --audit-level=high` na raiz e em `desktop-client/frontend`; só em schedule/dispatch.
- `go-vulncheck` — govulncheck fixado em `desktop-client` (Windows); só em schedule/dispatch.

**Quando falhar:** abrir issue ou registrar no handoff, investigar o achado e consertar em PR próprio (como os achados pré-existentes de zizmor, listados no handoff). **Para torná-lo obrigatório:** adicionar os jobs como checks obrigatórios no ruleset da branch principal (seção 2) — antes disso, procure o resultado na aba Actions → "Security audit".

**Baseline do zizmor:** o passo `zizmor (comparação com a baseline)` do workflow compara os achados com `scripts/ci/zizmor-baseline.json` — a baseline casa achados por **regra + arquivo + linha**. Consequência: editar um workflow **acima** de um achado conhecido desloca a linha e faz o job falhar até a baseline ser regenerada. Regenerar é legítimo **só no MESMO PR que moveu a linha**, e o diff da baseline precisa ficar visível na revisão; um achado novo nunca entra na baseline sem revisão. Comando exato para regenerar (o mesmo usado para criar a baseline):

```sh
zizmor --offline --format=json .github/workflows > /tmp/z.json || true
python3 scripts/ci/zizmor-check.py --write-baseline /tmp/z.json scripts/ci/zizmor-baseline.json
```

## 5. Projeto, issues e colaboradores

- **Issues/labels:** usar para ideias e bugs (ex.: label `api`, `bot`, `site`, `rank`). O agente usa issues para planejar mudanças multi-arquivo quando pedido.
- **Colaboradores:** só quem realmente trabalha no projeto; github convidado como write, nunca owner.
- **Licença:** este repositório já inclui `LICENSE` (MIT). Para outro projeto, escolha a licença antes de publicar.

## 6. Higiene de arquivos (já resolvido, conferir de vez em quando)

`.gitignore` cobre: `node_modules/`, `dist/`, `.dev.vars`, `.env*`, `.scratch/` (dumps de itens), `wrangler` local, `.vite/`.

Conferir:

```bash
git ls-files | grep -Ei '\.dev\.vars$|\.env$|node_modules|dist/|scratch'   # deve ser vazio
```

Se algo desses aparecer versionado: remover do índice (`git rm --cached`), commit, e tratar como possível segredo seguindo [auditoria-infra.md](auditoria-infra.md#se-achar-um-segredo).

## 7. Cloudflare: configuração atual e bootstrap

Configuração deste projeto: Pages `albion-market-web`, site em
`https://albion-market-web.pages.dev`, root `apps/web`, build
`npm install --prefix ../.. && npm run build:web --prefix ../..`, saída `dist` e
`AODP_SERVER=west`. O Pages também empacota `apps/web/functions`; o binding `API_LIMITER`
chama o Worker privado `albion-market-api-limiter`. Merge em `main` inicia o deploy
automático do Pages.

Para reconstruir a configuração em outra conta: **Workers & Pages → Create → Pages →
Connect to Git**, selecione o repositório e configure os valores acima. Publique primeiro
o Worker privado do limitador com `cd apps/api-limiter && npm run deploy`. Antes disso,
defina em `apps/api-limiter/wrangler.toml` um `namespace_id` numérico ainda não usado
naquela conta Cloudflare.

O bot é independente do Pages: faça deploy de `apps/bot` com `npx wrangler deploy`.
`DISCORD_PUBLIC_KEY`, `DISCORD_APPLICATION_ID` e `SITE_URL` são vars públicas do Worker;
o código do Worker não lê token de bot — o `DISCORD_BOT_TOKEN` só é usado por
`apps/bot/scripts/register-commands.mjs`, na máquina de quem registra os comandos
(ver [deploy.md](deploy.md), seção 3).

Alterações de conta, secrets reais e deploy seguem a autorização explícita definida em
`AGENTS.md`; não copie valores secretos para o repositório ou para o chat.

## 8. Environment `production` (deploy automático dos Workers)

O workflow `.github/workflows/deploy-workers.yml` publica os Workers (bot e
api-limiter) depois da aprovação do dono no Environment **`production`**,
configurado FORA do repositório (GitHub → Settings → Environments). Estado
atual, para reconstruir em outra conta:

| Item | Configuração |
|---|---|
| Nome | `production` |
| Required reviewers | o dono (obrigatório; **Prevent self-review desmarcado**, pois há um único revisor e ele aprova os próprios merges) |
| Deployment branches | só `main` pode publicar |
| Administradores podem pular a proteção | **não** (sem bypass) |
| Segredo `CLOUDFLARE_API_TOKEN` | *secret* de Environment; permissão **Workers Edit** na conta, sem permissão de criar ou apagar Workers |
| Segredo `CLOUDFLARE_ACCOUNT_ID` | *secret* de Environment |
| Variáveis opcionais `BOT_URL` / `SITE_URL` | *variables* de Environment; habilitam os smoke tests pós-deploy (seção 5 e 6 de [deploy.md](deploy.md)) |

Nenhum valor de segredo ou ID de conta entra no repositório — aqui valem só os
NOMES. Os segredos existem apenas no Environment `production`; a CI comum
(`ci.yml`) continua sem segredos.

**Rotação do `CLOUDFLARE_API_TOKEN`:** o token atual não tem validade configurada.
Revisar a cada 12 meses (ou imediatamente se houver suspeita de vazamento):
revogar e criar o token novo no painel de tokens de CONTA da Cloudflare
(**Manage Account → Account API tokens** — a mesma página onde o token foi
criado; o rótulo exato do menu pode variar conforme a versão do dashboard),
com a mesma permissão (Workers Edit, sem criar/apagar Workers), e atualizar o
valor do segredo no Environment `production`. O deploy manual com `wrangler`
usa as credenciais locais de quem executa e não depende desse token.

## 9. Environment `release` (release do app desktop)

O workflow `.github/workflows/desktop-release.yml` tem o job `publish`
vinculado ao Environment **`release`**, criado FORA do repositório (GitHub →
Settings → Environments) **ANTES do merge** que introduz o workflow em três
jobs — se o Environment não existir, o GitHub o cria sem proteção. Configuração
alvo, para reconstruir em outra conta (somente NOMES, sem valores):

| Item | Configuração |
|---|---|
| Nome | `release` |
| Required reviewers | o dono (obrigatório) |
| Deployment branches and tags | **Selected branches and tags**: branch `main` e tags no padrão `desktop-v*` (regras individuais por Branch/Tag, com name pattern) |
| Administradores podem pular a proteção | **não** (sem bypass) |
| Segredos de Environment | nenhum necessário — o publish usa apenas `github.token` |

O job `publish` só roda com `contents: write`; `prepare` e `build` rodam com
`contents: read`, sem cache e sem credencial persistida. O ensaio é um
`workflow_dispatch` com `modo=ensaio` (compila, valida e confere o checksum,
sem publicar); o release real exige `modo=publicar` e a aprovação do dono.

**Ruleset de tags `desktop-v*` (recomendado):** configurar no ruleset de tags
(bloquear **apagar** e **atualizar** tags `desktop-v*`, permitindo a **criação**
apenas ao dono), para que tags de release não sejam reescritas ou removidas.
A tag criada pelo `gh release create --target` é **leve** (não anotada).
