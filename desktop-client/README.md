# Albion Market Archive

Aplicativo pessoal para Windows baseado na captura do cliente da comunidade.
Foi feito para manter um dump local das ordens de mercado além de alimentar o
Albion Online Data Project (AODP), ferramenta comunitária.

## O que ele faz

- Captura passiva dos pacotes de mercado observados pelo cliente de referência.
- Salva cada lote de ordens localmente em
  `%LOCALAPPDATA%\AlbionMarketPersonal\market-orders.jsonl`.
- Envia o mesmo lote ao AODP; falha ao gravar localmente não interrompe o envio.
- Permite pausar separadamente ordens, histórico, ouro e dados do mundo nos destinos de envio; todos seguem ligados por padrão.
- A interface alterna entre PT-BR e inglês e lembra a escolha localmente.
- Mostra até 200 ordens mais recentes por consulta, com nomes de itens no idioma
  selecionado quando o banco gerado do core está disponível, código original,
  tipo da ordem, qualidade, encantamento, cidade/local, servidor, preço em
  prata e filtros por item, cidade/local, servidor, intervalo de datas e
  qualidade. A tabela mostra o menor preço capturado no período por qualidade
  e a diferença em prata e percentual para a qualidade Normal, no mesmo item,
  local e tipo de ordem. É uma comparação histórica da amostra local, não uma
  cotação atual; sem preço Normal no período, a diferença fica indisponível.
- Exporta todas as ordens que correspondem aos filtros para CSV, mesmo quando a
  tabela mostra apenas as 200 mais recentes.
- Os índices PT-BR e EN são arquivos JSON estáticos separados; o painel carrega
  apenas o idioma ativo, fora do bundle JavaScript principal.
- Mostra duração da sessão, mensagens do jogo decodificadas e um feed limitado
  das mudanças de captura e dados observados.

O aplicativo não percorre o mercado sozinho nem automatiza ações no jogo. O dump
contém apenas os dados que o cliente de referência recebe durante a sessão.
Ordens com mais de 30 dias são removidas ao abrir o app e, enquanto ele estiver
aberto, diariamente. As preferências de envio ficam em
`%APPDATA%\AlbionMarketPersonal\upload-preferences.json`, fora do repositório.
Desligar uma categoria interrompe seu envio futuro; a cópia local de ordens
continua ativa. O app não se inicia com o Windows: abra-o manualmente. No
Windows, o console fica oculto por padrão e pode ser reaberto pelo menu do ícone
na bandeja. O projeto não distribui instalador nem atualiza o executável
automaticamente. O app grava `albiondata-client.log` ao lado do executável e
mantém até 10 cópias antigas. Versões publicadas em Releases do GitHub incluem
um ZIP com uma pasta própria e o `.exe`, além de `SHA256SUMS.txt` para validar o
ZIP antes de extrair.

## Arquivos locais e privacidade

Novos arquivos e pastas criados pelo app usam modo privado (`0600` para arquivos
e `0700` para pastas) em sistemas que respeitam esses bits. O log fica ao lado do
executável e mantém até 10 rotações; a gravação bruta é definida por `-record`;
o estado da janela fica em `%APPDATA%\albiondata-client\window.json`; as ordens
ficam em `%LOCALAPPDATA%\AlbionMarketPersonal\market-orders.jsonl` e as
preferências em `%APPDATA%\AlbionMarketPersonal\upload-preferences.json`.
Escritas de estado são atômicas e não deixam um arquivo parcial no destino.
Abrir um arquivo já existente com `OpenFile` ou `Create` não muda o modo dele;
logs antigos de versões anteriores podem, portanto, manter permissões anteriores.

**No Windows, esses bits não são uma ACL:** o Go usa `FileMode` principalmente
para o atributo somente-leitura. A proteção efetiva depende da ACL da pasta onde
o app foi extraído. Extraia o ZIP em uma pasta do próprio usuário, por exemplo
dentro de Documentos ou AppData, e não em uma pasta compartilhada.

O arquivo de `-record` guarda pacotes brutos e pode conter dados de jogadores e
e-mails do jogo; **não o compartilhe**. URLs de ingestão com usuário, senha ou
parâmetros sensíveis como `token` são mascaradas nos logs; entradas inválidas são
representadas apenas pelo tamanho. Corpos de requisição não são registrados.

## Alvos de ingestão

Os destinos de envio aceitos são `https+pow://`, `http+pow://`, `https://`,
`http://` e `nats://`. O valor `noop` (em qualquer combinação de maiúsculas)
desliga o envio para aquele alvo. Espaços ao redor do endereço são removidos;
alvos sem `://` ou com outro esquema são ignorados com uma mensagem de log e não
criam um uploader.

## Websocket local (opcional)

O websocket é desativado por padrão (`EnableWebsockets: false`). Quando ativado,
ele escuta **somente em `127.0.0.1:8099`**, na rota `/ws`. Se a porta estiver
ocupada ou o endereço não for loopback, o erro é registrado, o websocket é
desativado e o aplicativo continua funcionando.

`AllowedWebsocketHosts` lista os hosts aceitos no cabeçalho `Origin` de páginas
de navegador (sem porta, com schemes HTTP ou HTTPS). Esse controle protege contra
páginas de navegador, **não contra processos locais**, que podem falsificar o
cabeçalho. Mensagens recebidas do cliente são ignoradas; a leitura tem limite de
512 bytes e deadlines de leitura/pong. A fila de saída tem 256 mensagens por
cliente; se encher, o hub desconecta esse cliente lento para não bloquear os
demais. O teste de carga completo usa ritmo de 10 ms entre envios para não
classificar clientes locais como lentos.

## Requisitos no Windows

- Go 1.27.5 ou superior — a versão mínima é a diretiva `go` de `go.mod`,
  que é a que a CI e o release usam (setup-go com `go-version-file`).
- Node.js 24 ou superior e npm (a mesma versão da CI; ver engines na raiz).
- WebView2 Runtime.
- Npcap instalado em modo compatível com WinPcap para captura de pacotes.

## Desenvolvimento

Na raiz do repositório, rode `npm run build:data` para gerar nomes localizados
dos itens (sem esse arquivo, o app mostra IDs legíveis como fallback). Depois,
na pasta `desktop-client`, gere os bindings e compile a interface antes de
iniciar o aplicativo:

```powershell
Set-Location .\desktop-client\frontend
npm ci       # uma vez, usando as versões do package-lock.json
npm run build
Set-Location ..
go run github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0 generate bindings ./...
.\scripts\build-windows.ps1 -OutputPath .\bin\albion-market-archive.exe -Version dev
```

A regeneração dos bindings usa a CLI da mesma versão do módulo Go (`v3.1.0`),
sem exigir `wails3` instalado no PATH. Para instalá-la manualmente, use
`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`.
O script de build usa `go-winres` v0.3.3 via `go run` para embutir e conferir o
ícone; o Go baixa a ferramenta para o cache de módulos, sem instalá-la no PATH.
O executável é compilado, mas não iniciado. A migração para o par estável
Wails `v3.1.0` + `@wailsio/runtime` `3.1.0` e a checklist de teste manual estão
em [docs/migracao-wails-3.1.0.md](docs/migracao-wails-3.1.0.md).

## Publicar uma versão

Depois de mesclar as mudanças em `main`, abra **Actions → Desktop release → Run
workflow**, selecione `main` e informe a versão sem prefixo, por exemplo `1.2.3`.
O workflow cria a tag `desktop-v1.2.3`, compila o app e publica a GitHub Release.
Ele só aceita commits já mesclados em `main` e não substitui uma release
existente.

Também dá para iniciar a publicação pelo PowerShell, com GitHub CLI instalado e
autenticado:

```powershell
gh workflow run desktop-release.yml --ref main -f version=1.2.3
```

O processo por tag continua disponível:

```powershell
git tag -a desktop-v1.2.3 -m "Albion Market Archive v1.2.3"
git push origin desktop-v1.2.3
```

## Baixar uma versão publicada

Cada versão publicada gera uma GitHub Release com `albion-market-archive-windows-x64.zip` e
`SHA256SUMS.txt`. O ZIP contém a pasta `AlbionMarketArchive`, com o executável e
um README portátil. O checksum verifica o ZIP. No PowerShell, valide o arquivo
baixado antes de extraí-lo:

```powershell
Get-FileHash .\albion-market-archive-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

O hash calculado deve corresponder à linha `albion-market-archive-windows-x64.zip`
do arquivo de checksums. Depois de extrair, execute o `.exe` dentro da pasta
incluída. O workflow não inicia o app nem publica atualizações automáticas.
Para compilar localmente, use o guia
[`docs/build-and-release.md`](docs/build-and-release.md).

Para validar Go, use `go test ./...`; para validar formatação e labels do dump,
use `npm test` em `desktop-client/frontend`; para validar o frontend, execute
`npm run build` no mesmo diretório. Para compilar um executável Windows com
ícone, use `scripts/build-windows.ps1`; o runtime precisa do Npcap e do WebView2.

## Origem e licença

O cliente de captura deriva de [`ao-data/albiondata-client`](https://github.com/ao-data/albiondata-client),
versão `v0.1.61` (commit `c6edd9456bec4657755c25f173e8ebc7a31a17f7`), sob a licença
MIT incluída em [`LICENSE`](LICENSE). As mudanças locais adicionam o arquivo
JSONL e a interface de consulta; não são afiliadas ao Albion Online nem ao AODP.
