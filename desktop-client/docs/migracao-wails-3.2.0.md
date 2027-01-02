# Migração do Wails para v3.2.0

## Estado e fontes

O desktop usa o par estável **Wails Go `v3.2.0` + `@wailsio/runtime` `3.2.0`**.
Esta branch combina as atualizações anteriormente separadas nos PRs #140 e #141;
o PR #139, de `@cloudflare/workers-types`, é independente e já foi mergeado.

Fontes oficiais consultadas:

- release do Wails: https://github.com/wailsapp/wails/releases/tag/v3.2.0
- changelog: https://v3.wails.io/changelog/
- runtime frontend: https://v3.wails.io/reference/frontend-runtime/
- módulo Go: https://github.com/wailsapp/wails/blob/v3.2.0/v3/go.mod

O npm confirma `3.2.0` como `latest` do `@wailsio/runtime`, e o Git confirma a
tag `v3.2.0` do Wails. O módulo `v3.2.0` declara Go `1.26.0`, compatível com a
diretiva `go 1.27.5` deste projeto.

## Dependências alteradas

- `github.com/wailsapp/wails/v3`: `v3.1.0` → `v3.2.0`;
- `github.com/ebitengine/purego`: `v0.11.1` → `v0.11.3` (indireta);
- `@wailsio/runtime`: `3.1.0` → `3.2.0`;
- `vite`: `^8.4.5` → `^8.4.6`.

O `package-lock.json` também registra as resoluções transitivas do npm
dessas atualizações. Não foi feita uma atualização deliberada de outras
dependências diretas.

## Bindings e código

Execute a partir de `desktop-client`, com a CLI da mesma versão do módulo Go:

```powershell
go run github.com/wailsapp/wails/v3/cmd/wails3@v3.2.0 generate bindings ./...
```

A geração processou 343 pacotes, 1 serviço, 10 métodos, 0 enums, 9 modelos e 4
eventos. Não houve diff semântico nos bindings versionados; uma linha em branco
adicional em `frontend/bindings/events/index.js` foi descartada. Não foi
necessário alterar `albiondata-client.go` nem os usos de `Events`, `Dialogs` ou
`Browser`.

O contrato em `scripts/ci/wails-contract.test.mjs` confere serviços, métodos,
eventos e as versões Go/npm nos arquivos reais.

## Checklist manual do dono no Windows

Substitua `<número do PR>` pelo número do PR combinado:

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

Verifique um a um:

1. a janela abre e o tema carrega;
2. o painel de contadores atualiza;
3. o painel de log mostra linhas novas;
4. a aba de configurações de upload abre e salva;
5. a exportação CSV de mercado e o diálogo de arquivo funcionam;
6. os links externos são abertos pelo botão do app;
7. fechar e reabrir mantém tamanho e posição da janela;
8. o ícone aparece na barra de tarefas;
9. o app fecha sem travar.

Reporte o resultado de cada item antes do merge. A CI compila, mas não abre a
interface; o app instalado só muda com um release `desktop-v*` do dono.

## Rollback

O rollback é o `git revert` do PR combinado, que restaura o par 3.1.0 e os
lockfiles anteriores. Nada é publicado em produção pelo PR.
