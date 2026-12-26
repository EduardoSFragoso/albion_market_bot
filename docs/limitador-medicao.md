# Medição do limitador em produção

## O que se quer saber

Há duas hipóteses independentes:

1. **Peso do `/rank`:** a Function envia a classe `rank` e o limitador aplica
   `delta: 10`, enquanto `/api/search` consome `delta: 1`. O teste local prova a
   ligação no workerd; a medição de produção foi registrada abaixo.
2. **Identidade do tráfego do bot:** o bot chama o site público sem enviar uma
   identidade de usuário. O `CF-Connecting-IP` visto pelo Pages pode ser um IP de
   saída compartilhado pelo bot, um IP por localidade ou outro valor definido pela
   topologia da sub-requisição. A documentação oficial distingue sub-requisições
   same-zone, cross-zone e destinos fora do Cloudflare, mas **não estabelece a
   topologia deste deploy nem prova que o IP final do usuário do Discord chegará
   ao Pages**. A medição no Discord não foi feita; não há sinal de problema que
   justifique repeti-la agora.

Fontes oficiais:

- Rate Limiting, consultada em **2026-12-26**:
  https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
  A documentação apresenta o binding como **permissivo e eventualemente
  consistente**, e não como um sistema de contagem exata. Os contadores são por
  Cloudflare location e as atualizações entre instâncias são feitas em segundo
  plano; portanto, uma requisição pode temporariamente exceder o limite configurado.
- Weighted requests, consultada em 2026-12-25:
  https://developers.cloudflare.com/changelog/post/2026-11-04-rate-limit-weighted-requests/
  (`delta` padrão 1; desenvolvimento local requer Wrangler 4.157.0 ou posterior).
- HTTP headers, consultada em 2026-12-25:
  https://developers.cloudflare.com/fundamentals/reference/http-headers/
  (CF-Connecting-IP em sub-requisições e as ressalvas de True-Client-IP/X-Forwarded-For).

## Prova local, não prova de produção

O smoke `npm run test:pages-runtime` sobe o limitador e o Pages no workerd local.
Com o binding local de 60 unidades por 60 s, as sequências sequenciais com IPs
isolados produziram:

| Sequência | Respostas antes do primeiro 429 | Primeiro 429 |
|---|---:|---:|
| `/api/search?q=T4_BAG` (peso 1) | 60 respostas 200 | requisição 61 |
| `/api/rank?enchants=9` (peso 10) | 6 respostas 400 | requisição 7 |

`enchants=9` é rejeitado depois do limitador e antes de `rankOpportunities`/AODP.
O exemplo `tier=abc` não é inválido no parser atual (`num` aplica o padrão), portanto
não deve ser usado para essa medição. Os números 61 e 7 são constantes do teste de
regressão local, não uma garantia de produção.

A sonda normal usa o `fetch` do Node, que reutiliza conexões. O modo
`--fresh-connections` usa um agente `http`/`https` sem keep-alive por requisição e
envia `Connection: close`, imitando o `curl` com uma conexão nova por requisição.
Os testes locais contam as conexões TCP e verificam esse cabeçalho; eles não são
executados contra produção.

## Outras camadas de proteção da API

Além do limitador, o caminho da Function e o core já limitam abuso:

| Camada | Localização |
|---|---|
| Validação da região antes do limitador | `apps/web/functions/api/[[route]].ts:89-92` |
| Exigência de IP e service binding; limitador antes da roteação e da validação das demais rotas | `apps/web/functions/api/[[route]].ts:105-122` |
| Classe `rank` com `delta: 10`; chave e classe validadas | `apps/api-limiter/src/worker.ts:17-23` |
| Consulta de busca limitada a 100 caracteres e `limit` entre 1 e 30 | `apps/web/api-validation.ts:1,23-25`; `apps/web/functions/api/[[route]].ts:155-163` |
| `/prices` limitado a 200 itens, 8 localizações e 5 qualidades | `apps/web/api-validation.ts:2-3,5-16,27-29`; `apps/web/functions/api/[[route]].ts:173-181` |
| `/rank` valida encantamentos (no máximo 4, valores 0–3), limita `maxItems` a 1.500 e limita os demais parâmetros | `apps/web/functions/api/[[route]].ts:290-318` |
| Cache em memória de até 256 entradas, com TTLs por tipo de dado | `packages/core/src/api.ts:25-31,33-62` |
| Deduplicação de chamadas idênticas em voo e teto de 64 chamadas AODP simultâneas por isolate | `packages/core/src/api.ts:28,43-47` |
| Chunk do scan de rank: `maxItems` limitado na Function e chunks/concurrency limitados no core | `apps/web/functions/api/[[route]].ts:302,319-324`; `packages/core/src/calc/rank.ts:208-229` |

Essas camadas reduzem o impacto, mas não transformam o contador do binding em
uma contagem global exata.

## Resultados da medição (2026-12-26)

Os números abaixo são **dados fornecidos pelo dono** na medição manual contra o site
de produção. O agente não executou a sonda contra produção; as conclusões ficam
restritas à hipótese explicitada a seguir.

| Medição | Resultados observados |
|---|---|
| 1. Sonda do repositório, uma conexão reaproveitada | Fase A `/api/search`: 61 respostas 200 e primeiro 429 na requisição 62, com `retry-after: 60`; fase B esperou 65 s; fase C `/api/rank?enchants=9`: 8 requisições, todas 400, nenhum 429. A interpretação antiga imprimiu `inconclusivo`. |
| 2. `curl`, uma conexão nova por requisição, `/api/rank?enchants=9` | 70 requisições seguidas: 59 respostas 400 e 11 respostas 429; primeiro 429 na requisição 37; 429 intercalados com 400. |
| 3. `curl`, uma conexão nova por requisição, `/api/search?q=T4_BAG` | 70 requisições: todas 200, nenhum 429; duração de 14 s. |
| 4. `curl`, uma conexão nova por requisição, `/api/rank?enchants=9` após 70 s de espera | 70 requisições em 13 s; sequência: `400x35 429x1 400x3 429x1 400x4 429x2 400x2 429x2 400x1 429x9 400x1 429x1 400x2 429x2 400x1 429x1 400x1 429x1`. |

### Hipótese para explicar os quatro resultados

Os contadores do binding são aproximados e por instância/localidade. Conexões novas
podem cair em instâncias diferentes; com conexão reaproveitada, a mesma instância
pode acumular a contagem. O peso 10 do `/rank` **parece** aplicado por instância
(cerca de seis requisições por instância), e o limite de 60 por minuto só é exato
quando as requisições reutilizam a mesma conexão. Esta é uma **hipótese**, não uma
prova da topologia de produção.

A primeira leitura do auditor — “peso 10 não aplicado” — foi revista por estes
controles. A ausência de 429 em oito requisições com conexão reaproveitada não basta
para concluir isso: pode indicar peso não aplicado **ou** contadores por instância.
A sonda foi alterada para orientar a repetição com `--fresh-connections` e até 70
requisições na fase C, e para mostrar os blocos de status.

A medição do bot no Discord **não foi feita**. Não há relato de erro de limite nem
outro sinal de abuso; a questão deve ser repetida somente se esses sinais surgirem.

## Protocolo para repetir a medição, se necessário

Faça fora do horário de pico. Ambas as sondas consomem a cota de IP da rede usada e
podem causar erros de limite para outros usuários durante aproximadamente 60
segundos. A sonda é sequencial, tem timeout de 15 s por requisição, aborta em qualquer
5xx, exige HTTPS (exceto localhost com `--allow-local`) e tem máximo de 200
requisições no total. Ela não é executada pela CI.

### Sonda com conexão reaproveitada

```sh
node scripts/ops/rate-limit-probe.mjs --site <URL> --i-understand-this-consumes-my-own-ip-quota
```

A flag é obrigatória; sem ela, a sonda explica o risco e sai com código 2. A fase A
faz até 70 requisições de peso 1, para no primeiro 429 e coleta até cinco respostas
depois dele. A fase B aguarda 65 s. A fase C faz até oito requisições
`/api/rank?enchants=9`, parando no primeiro 429; o rank inválido não chama o AODP.
Se a fase C terminar sem 429 em oito requisições, a saída orienta repetir com
`--fresh-connections` e 70 requisições, em vez de declarar `inconclusivo`.

### Sonda com conexões novas

```sh
node scripts/ops/rate-limit-probe.mjs --site <URL> --i-understand-this-consumes-my-own-ip-quota --fresh-connections
```

Este modo envia `Connection: close` e abre uma conexão nova por requisição. As fases
A e C aceitam até 70 requisições cada, coletando a sequência completa para exibir os
códigos em blocos (por exemplo, `200x61 429x9`). O teto total de 200 continua valendo.
429 intercalados são identificados como tais e a saída informa que isso indica
contadores por instância; 429 em um único bloco são identificados como `em bloco`.

Os testes da sonda usam somente um servidor HTTP falso local:

```sh
node --test scripts/ops/rate-limit-probe.test.mjs
```

## Árvore de decisão final

**Decisão do dono em 2026-12-26: RISCO ACEITO.** O limite aproximado é aceito; não
há mudança de produção neste PR. Um Durable Object para contagem exata foi
considerado e descartado por complexidade e pelo custo de uma chamada extra por
requisição, sem sinal de abuso.

| Sinal observado | Interpretação | Ação |
|---|---|---|
| Nenhum aumento de chamadas ao AODP, nenhum relato de usuários e nenhum pico de requisições por IP | Riscos dentro do limite aceito | Nenhuma ação; manter observação |
| 429 intercalados ou resultados variáveis entre conexões novas | Contadores aproximados por instância; não é prova de peso ausente | Não mudar produção com base nessa leitura isolada; repetir o controle se houver sinal |
| Peso não aplicado em um controle com a mesma instância/conexão | Possível falha do delta ou do binding | Investigar em um PR separado antes de mudar identidade ou limite |
| Relatos de erro de limite ou chave aparentemente compartilhada | Possível saturação da cota comum | Avaliar aumento do limite ou identidade por usuário em um PR separado, com custo e riscos |

A medição do bot no Discord não foi feita e não é obrigatória enquanto não houver
sinais. Para reabrir a questão, observe especialmente:

- aumento de chamadas ao AODP;
- relatos de usuários recebem erro de limite;
- picos de requisições por IP.

Qualquer reabertura deve ser tratada em um PR próprio, com passo 0 e mutação.

## O que não medir

- Nada de teste de carga com concorrência ou requisições paralelas.
- Nada contra o AODP; a fase C usa somente parâmetros inválidos que são rejeitados
  antes dele.
- A sonda não deve ser executada automaticamente na CI nem contra produção por
  este PR. A execução é manual e deliberada do dono.
