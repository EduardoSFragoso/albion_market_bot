# Medição do limitador em produção

## O que se quer saber

Há duas hipóteses independentes:

1. **Peso do `/rank`:** a Function envia a classe `rank` e o limitador aplica
   `delta: 10`, enquanto `/api/search` consome `delta: 1`. O teste local prova a
   ligação no workerd, mas não mede o comportamento de produção.
2. **Identidade do tráfego do bot:** o bot chama o site público sem enviar uma
   identidade de usuário. O `CF-Connecting-IP` visto pelo Pages pode ser um IP de
   saída compartilhado pelo bot, um IP por localidade ou outro valor definido pela
   topologia da sub-requisição. A documentação oficial distingue sub-requisições
   same-zone, cross-zone e destinos fora do Cloudflare, mas **não estabelece a topologia
   deste deploy nem prova que o IP final do usuário do Discord chegará ao Pages**.
   A hipótese de chave compartilhada continua aberta.

Fontes oficiais consultadas em 2026-12-25:

- Rate Limiting: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
  (`limit({ key, delta })`, períodos de 10 ou 60 s, escopo por Cloudflare location,
  contadores aproximados e consistência eventual).
- Weighted requests: https://developers.cloudflare.com/changelog/post/2026-11-04-rate-limit-weighted-requests/
  (delta padrão 1; desenvolvimento local requer Wrangler 4.157.0 ou posterior).
- HTTP headers: https://developers.cloudflare.com/fundamentals/reference/http-headers/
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
regressão local, não uma garantia de produção: os contadores de produção são por
localidade, aproximados e eventualmente consistentes.

## Protocolo para o dono

Faça fora do horário de pico. A sonda consome a cota de IP da rede usada e pode
causar erros de limite para outros usuários durante aproximadamente 60 segundos.

### 1. Sonda do site

Execute manualmente, de uma rede que **não** seja compartilhada com outro usuário
do site:

```sh
node scripts/ops/rate-limit-probe.mjs --site <URL> --i-understand-this-consumes-my-own-ip-quota
```

A flag é obrigatória. Sem ela, a sonda explica o risco e sai com código 2. A sonda
é sequencial, tem timeout de 15 s por requisição, aborta em qualquer 5xx e tem
máximo de 200 requisições. Ela não é executada pela CI. `--allow-local` existe
somente para testes com servidor local e não deve ser usado contra produção.

A fase A faz até 70 requisições de peso 1, para no primeiro 429 e coleta até cinco
respostas depois dele. A fase B aguarda 65 s com contador regressivo. A fase C faz
até oito requisições `/api/rank?enchants=9`, parando no primeiro 429. O rank inválido
não chama o AODP. A saída traz status, `retry-after`, tempo, contagens por fase e
a interpretação do peso.

Os testes da sonda usam somente um servidor HTTP falso local:

```sh
node --test scripts/ops/rate-limit-probe.test.mjs
```

### 2. Medição do tráfego do bot no Discord

1. Execute `/oportunidades` **sete vezes em menos de 60 segundos**. Cada execução
   pesa 10; anote em qual execução o bot passa a mostrar erro de limite.
2. Se houver outra pessoa disponível, peça que ela execute `/oportunidades` **uma
   vez** enquanto a cota do dono já está esgotada. Se ela também receber erro de
   limite, a chave pode estar compartilhada; se não receber, a chave pode ser
   específica da rede/PoP. Isso é uma indicação, não uma prova absoluta de PoP.
3. Avise os outros usuários: durante cerca de 60 segundos eles também podem ver
   erro de limite. Faça a medição fora do horário de pico.

### 3. Tabela para preencher

| Campo | Valor observado |
|---|---|
| Data, horário, rede e localidade/PoP, se conhecido | |
| Fase A: primeira requisição 429 | |
| Fase A: `retry-after` | |
| Fase C: primeira requisição 429 | |
| Razão C/A e interpretação da sonda | |
| `/oportunidades`: execução em que o dono recebeu limite | |
| Resultado da segunda pessoa | |
| Conclusão e pendências | |

## Árvore de decisão

| Resultado | Interpretação | Ação possível |
|---|---|---|
| Peso aplicado e chave não compartilhada | O delta chega e cada rede/usuário tem cota separada | Nenhuma ação; manter observação |
| Peso aplicado e chave compartilhada | O delta funciona, mas usuários do bot podem consumir a mesma cota | Dono escolhe entre aumentar o limite ou preparar identidade por usuário |
| Peso não aplicado | O delta não está chegando ou o limitador o ignora | Corrigir isso em um PR separado antes de mudar identidade |
| Inconclusivo | Contadores aproximados, PoP diferente ou medição insuficiente | Repetir fora do pico e registrar localidade; não mudar produção com base nessa medição |

Opções quando a chave é compartilhada:

- **Aumentar o limite:** custo de mais consumo do limitador e potencialmente mais
  chamadas ao AODP; não resolve a identidade compartilhada e aumenta o impacto de
  um abuso.
- **Identidade por usuário no bot, assinada por segredo:** exige contrato novo,
  gerenciamento de segredo, proteção contra replay e validação de autoria; Adiciona complexidade
  e risco de segurança. Isso seria um **PR 20 separado**, somente sob decisão do dono.
- **Nenhuma ação:** menor custo imediato, mas outros usuários do bot podem ver
  erros de limite quando a cota compartilhada for esgotada.

## O que não medir

- Nada de teste de carga com concorrência ou requisições paralelas.
- Nada contra o AODP; a fase C usa somente parâmetros inválidos que são rejeitados
  antes dele.
- A sonda não deve ser executada automaticamente na CI nem contra produção por
  este PR. A execução é manual e deliberada do dono.
