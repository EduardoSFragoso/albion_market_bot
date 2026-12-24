# Build e validação

Este repositório contém o app pessoal portátil para Windows. A publicação de
releases é manual por tag: o GitHub Actions compila o `.exe` com o ícone do app,
coloca-o numa pasta dentro de um ZIP e anexa o ZIP e seu checksum SHA-256 à
release. O app não publica nem instala atualizações por conta própria.

## Gerar o executável no Windows

Pré-requisitos: Go 1.27.5+ (a versão mínima é a diretiva `go` de `go.mod`,
usada pela CI e pelo release via `go-version-file`), Node.js 24+, npm, WebView2
Runtime e Npcap em modo compatível com WinPcap. Os bindings são regenerados com
a CLI Wails `v3.1.0` via `go run`, sem exigir instalação no PATH. Na raiz do monorepo, gere os
dados de itens se quiser nomes localizados; essa etapa requer rede:

```powershell
npm run build:data
```

Depois, na pasta `desktop-client`:

```powershell
Set-Location frontend
npm ci
npm run build
Set-Location ..
go run github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0 generate bindings ./...
.\scripts\build-windows.ps1 -OutputPath .\bin\albion-market-archive.exe -Version dev
```

Compile a interface antes de `go test` ou `go build`: o ponto de entrada Go
incorpora `frontend/dist` e falha se a pasta ainda não existir.
O script chama `go-winres` v0.3.3 com `go run` para embutir e validar o ícone;
a ferramenta fica no cache de módulos do Go, sem instalação no `PATH`.

O `prebuild` gera os índices estáticos de nomes PT-BR e inglês. Sem o banco de
itens do core, o build continua possível e a interface usa IDs legíveis. O
executável é compilado sem ser iniciado.

## Publicar uma versão

O workflow **Desktop release** está dividido em três jobs:

1. **prepare** (Ubuntu): resolve e valida a tag/versão e confirma que o commit
   está mergeado em `main`. Não cria tag nem publica nada.
2. **build** (Windows): compila o frontend e o app, gera o ZIP com
   `SHA256SUMS.txt` e envia os dois como artifact (retenção de 7 dias). Este job
   **não tem cache** (npm nem Go) e **não tem permissão de escrita** nem
   credencial persistida.
3. **verify-artifacts** (Ubuntu): roda **sempre** (push de tag e dispatch,
   inclusive no ensaio), baixa o artifact e **confere o SHA-256 do ZIP**
   (`sha256sum -c SHA256SUMS.txt`). Sem Environment, sem segredos, só leitura.
4. **publish** (Ubuntu): exige aprovação no Environment `release` (revisor
   obrigatório = dono). Baixa o artifact, **reconfere o SHA-256 do ZIP baixado**
   (`sha256sum -c SHA256SUMS.txt`, falha se divergir), gera o **atestado de
   procedência** do ZIP e só então cria a release com
   `gh release create --target`.

### Ensaio e release real

- **Ensaio (sem publicar):** Actions → Desktop release → Run workflow, branch
  `main`, informe a versão e deixe **modo = ensaio** (o padrão). Os jobs
  prepare+build+**verify-artifacts** rodam: o ensaio **baixa o artifact e
  confere o checksum**, mas **NÃO exercita a criação do release nem o
  atestado** — só o release real (modo=publicar ou push de tag) faz isso. O
  workflow termina sem criar release.
- **Release real:** o mesmo dispatch com **modo = publicar** (a aprovação no
  Environment `release` é exigida antes do job publish), ou o push da tag
  `desktop-vX.Y.Z`, que publica diretamente.

```powershell
# ensaio: compila e valida, sem release
gh workflow run desktop-release.yml --ref main -f version=1.2.3 -f modo=ensaio
# release real: precisa de modo=publicar e da aprovação no Environment
gh workflow run desktop-release.yml --ref main -f version=1.2.3 -f modo=publicar
```

Disparo por tag continua disponível (aceita tag leve ou anotada):

```powershell
git tag desktop-v1.2.3
git push origin desktop-v1.2.3
```

**Diferença da forma antiga:** a tag criada pelo `gh release create --target`
no dispatch é **leve** (não anotada), ao contrário do `git tag -a` de antes.
Eventos criados com o `GITHUB_TOKEN` não disparam outros workflows.

A release publica estes dois arquivos:

- `albion-market-archive-windows-x64.zip` — contém a pasta `AlbionMarketArchive`,
  o `.exe` e um README curto para uso portátil
- `SHA256SUMS.txt`

O workflow confere que o ZIP contém a pasta, o executável e o README (o ícone é
embutido e validado pelo `build-windows.ps1`). Para verificar o checksum
localmente depois de baixar os anexos da release:

```powershell
Get-FileHash .\albion-market-archive-windows-x64.zip -Algorithm SHA256
# compare o hash com o conteúdo de SHA256SUMS.txt
```

O **atestado de procedência** do ZIP pode ser verificado com:

```powershell
gh attestation verify albion-market-archive-windows-x64.zip --repo <dono>/<repo>
```

Se a compilação falhar antes de criar a release, corrija a causa e reexecute o
workflow com a mesma versão e o mesmo commit. No dispatch, a tag só é
reutilizada quando já aponta para esse commit; se existir em outro commit, o
prepare recusa. Uma release já criada não é sobrescrita; publique uma nova
versão se precisar substituir os arquivos.

O app grava `albiondata-client.log` ao lado do executável e mantém até 10 cópias
antigas. O arquivo é texto simples e pode ser aberto por um editor de texto.

## Testes

Em `desktop-client`:

```powershell
go test ./...
go vet ./...
```

Em `desktop-client/frontend`:

```powershell
npm test
npm run build
```

`go test` e `go vet` podem sinalizar dependências nativas ou avisos de código
herdado do cliente de captura. Registre a saída e diferencie limitações do
ambiente de falhas introduzidas neste app. O teste manual da captura requer
Windows, Npcap e o jogo; só deve ser feito com a autorização do usuário.

## Licença e origem

O cliente de captura deriva de `ao-data/albiondata-client` v0.1.61. A licença
MIT original está em [`LICENSE`](../LICENSE). As alterações deste projeto
acrescentam arquivo local, interface e preferências de envio; o app não é
afiliado à Albion Online nem ao AODP.
