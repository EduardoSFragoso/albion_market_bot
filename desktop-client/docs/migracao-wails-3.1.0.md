# Migração do Wails para v3.1.0

## Decisão e fontes

O desktop usa o par estável **Wails Go `v3.1.0` + `@wailsio/runtime` `3.1.0`**.
A consulta às fontes oficiais foi feita em 2026-12-24:

- release do Wails: https://github.com/wailsapp/wails/releases/tag/v3.1.0
  (publicada em 2026-11-01);
- changelog: https://github.com/wailsapp/wails/blob/v3.1.0/docs/mpress/content/changelog.md;
- runtime frontend: https://v3.wails.io/reference/frontend-runtime/;
- módulo Go: https://github.com/wailsapp/wails/blob/v3.1.0/v3/go.mod.

Existiam tags `v3.0.0`, `v3.1.0` e `v3.2.0`, e o npm já anunciava
`@wailsio/runtime` `3.2.0` como `latest`. O alvo deste PR continua sendo
`v3.1.0` + `3.1.0`, como pedido; a versão mais nova não foi adotada por fora do
escopo. O runtime está fixado em `3.1.0` exato no `package.json` e no lock para
impedir que uma faixa como `^3.1.0` resolva `3.2.0` sem revisão.

O módulo `v3.1.0` declara `go 1.26.0` e `toolchain go1.26.10`; é compatível com
a diretiva `go 1.27.5` deste projeto.

## O que mudou no código

A comparação entre `v3.0.0-beta.5` e `v3.1.0` mostrou que as APIs usadas pelo
aplicativo continuam disponíveis: `application.New`, `Options`, `NewService`,
`AssetFileServerFS`, `WebviewWindowOptions`, `Window.NewWithOptions`, hooks,
`Event.Emit`, `OnApplicationEvent`, tray e menu. Os tipos e implementações de
`Events`, `Dialogs` e `Browser` do runtime não mudaram nos arquivos usados; o
índice de tipos apenas acrescenta exports novos.

Portanto **não foi necessário alterar `albiondata-client.go` nem os usos de
Events/Dialogs/Browser**. O `go test ./...` do desktop compilou todos os pacotes
com o novo módulo. Não foi criado commit vazio para o item de adaptação de API.

As mudanças de dependências no `go.mod` foram:

- `github.com/wailsapp/wails/v3`: `v3.0.0-beta.5` → `v3.1.0`;
- removidos `github.com/adrg/xdg` e `github.com/jchv/go-winloader`;
- adicionados `github.com/ebitengine/purego` e `golang.org/x/term`.

O frontend foi atualizado com:

```powershell
npm install @wailsio/runtime@3.1.0 --save-exact
```

Os ignores correspondentes do Dependabot para `github.com/wailsapp/wails/v3` e
`@wailsio/runtime` foram removidos de `.github/dependabot.yml`; o teste de
configuração passou a rejeitar qualquer `dependency-name` ignorado.

## Regenerar os bindings

Execute a partir de `desktop-client`, usando a CLI da mesma versão do módulo Go:

```powershell
go run github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0 generate bindings ./...
```

A geração relatou 342 pacotes, 1 serviço, 10 métodos, 0 enums, 9 modelos e 4
eventos. O único conteúdo novo commitado foi o índice de eventos em
`frontend/bindings/events/index.js`; diferenças apenas de fim de linha nos
demais bindings não foram commitadas.

O teste `scripts/ci/wails-contract.test.mjs`, incluído em `test:ci-scripts`,
verifica nos arquivos reais que:

- as chamadas `DashboardService.*` do frontend existem nos bindings e no serviço Go;
- os métodos exportados dos bindings e do serviço Go estão consistentes;
- os eventos usados no frontend e os emitidos/ouvidos no Go estão consistentes;
- o módulo Go e o runtime npm estão no mesmo `major.minor` e são estáveis;
- o `package-lock.json` resolve exatamente a versão exigida pelo módulo Go.

## Checklist manual do dono no Windows

Execute no PowerShell, substituindo `<número do PR>` pelo número do PR desta
mudança. Não é necessário iniciar o jogo nem acessar a rede externa para esta
checklist de interface:

```powershell
git fetch origin pull/<número do PR>/head:teste-wails
git checkout teste-wails
cd desktop-client\frontend
npm ci
npm run build
cd ..
.\scripts\build-windows.ps1 -OutputPath .\teste.exe -Version 0.0.0-teste
.\teste.exe
```

Ao abrir `teste.exe`, confira um a um:

1. a janela abre e o tema carrega;
2. o painel de contadores atualiza;
3. o painel de log mostra linhas novas;
4. a aba de configurações de upload abre e salva;
5. a exportação CSV de mercado e o diálogo de arquivo funcionam;
6. os links externos são abertos pelo botão do app;
7. fechar e reabrir o app mantém o tamanho e a posição da janela;
8. o ícone aparece na barra de tarefas;
9. o app fecha sem travar.

Reporte o resultado de cada item antes do merge. O build compila o executável,
mas não o inicia; a CI também não abre a interface. O app instalado só muda
quando o dono publicar um release `desktop-v*`.

## Rollback

O rollback é o `git revert` deste PR, que restaura o par beta.5, os bindings
antigos e os ignores do Dependabot. Nada é publicado em produção pelo PR; o
desktop só muda com um release novo feito pelo dono.
