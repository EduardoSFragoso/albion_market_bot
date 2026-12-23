# Arrays aninhados de tipos sem corpo no Photon

## Decisão (PR 16)

O decodificador **mantém** o limite de contagem por bytes restantes e o orçamento
total de alocações. A premissa de que cada elemento consome pelo menos 1 byte é
necessária para impedir alocações maliciosas, mas não vale para tipos sem
corpo: `null`, bools constantes (`typeBoolFalse`/`typeBoolTrue`) e os zeros de
byte, short, int, long, float e double. `typeUnknown` também retorna `nil` sem
consumir bytes, embora não seja um tipo de valor válido do Protocol18.

Não há evidência nos fixtures, nos trackers ou em gravações versionadas de que o
jogo use um array aninhado (`0x40`) cujo tipo compartilhado seja sem corpo. A
decisão é, portanto, manter o comportamento de segurança e fixá-lo por testes,
não alterar o decoder para dados válidos com elementos com corpo.

## Comportamento travado pelos testes

O wire do array aninhado é `compressed-count | typeCode | element*`. O clamp é
aplicado **antes** de ler `typeCode`:

- com contagem 100, 1.000, 65.535 ou `0xFFFFFFFF` e zero bytes de elementos, o
  resultado isolado tem **1 elemento**, porque ainda há 1 byte restante — o
  `typeCode` compartilhado;
- dentro de uma tabela com parâmetros seguintes, esses bytes também entram no
  cálculo do clamp, mas os elementos sem corpo não os consomem. O evento completo
  continua sendo entregue por `OnEvent`, com os parâmetros seguintes intactos;
- arrays aninhados válidos com 10.000 strings e 10.000 arrays de bytes como
  elementos continuam decodificando por inteiro, sem truncamento.

Os testes estão em `client/photon/bodyless_test.go`; os casos novos também entram
nos corpora de `FuzzDeserializeParameterTable` e `FuzzReceivePacket`.

## Fonte e limitações de evidência

Consulta em 2026-12-23. Não foi encontrada uma especificação normativa do Photon
que diga quando o jogo usa esse formato; as fontes abaixo são implementações C#,
não prova de tráfego real:

- implementação histórica com o formato de tipo compartilhado
  (`count`, um `typeCode` e `Deserialize(input, typeCode)` por elemento) e o enum
  com os tipos sem corpo:
  https://github.com/JPCodeCraft/AlbionDataAvalonia/blob/6f2b61b11510a2b61531f80d7f5d94794d6561d6/Protocol16/Protocol18Deserializer.cs
- implementação atual, que passou a usar `DeserializeArrayInArray` com leitura de
  cada elemento por `Deserialize(input)`; ela não esclarece o caso compartilhado:
  https://github.com/JPCodeCraft/AFMDataClientCore/blob/60cd06ddf9fdeee66b8579b0b1b6aa0dd9249331/src/AFMDataClient.Core/Protocol/Protocol18/Protocol18Deserializer.cs

## Reavaliação

Se o app passar a mostrar dados faltando de um evento com arrays, o dono deve
reportar o evento e o arquivo de gravação definido por `-record` (`RecordPath`)
para reavaliar esta decisão. O arquivo bruto pode conter dados de jogadores e não
deve ser compartilhado publicamente.
