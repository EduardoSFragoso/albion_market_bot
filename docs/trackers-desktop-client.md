# Trackers locais do app desktop

## Estado verificado

O app arquiva ordens de mercado em JSONL. O parser Photon já enumera códigos
como `evCastHit`, `evNewLoot`, `evHarvestFinished`, `evUpdateFame`,
`evNewRandomDungeonExit` e eventos de dungeons corrompidas, estáticas e Hell
Dungeons. Porém, `desktop-client/client/decode.go` só materializa handlers para
zona vermelha e festividades. `listener.go` registra parâmetros desconhecidos
em nível de debug, mas não existe modelo local de sessão nem contrato para os
trackers; ter o código do evento não comprova o formato de seus parâmetros.

O cliente de referência `ao-data/albiondata-client` também não fornece esses
trackers. O README público de `albionmarketgg/dataclient` descreve captura
opcional de loot, dano e gathering; o projeto
[`AlbionOnline-StatisticsAnalysis`](https://github.com/Triky313/AlbionOnline-StatisticsAnalysis)
documenta análise de combate e dungeons. São referências para estudar formatos
e limites, não dependências nem código a copiar.

## Regras antes de implementar

1. Manter tudo local, sem upload AODP ou outro serviço. Separar eventos de
   gameplay do arquivo de ordens de mercado e não reter pacotes brutos.
2. Não adivinhar índices/campos Photon. Primeiro obter fixtures pequenas,
   mascaradas e reproduzíveis de eventos reais; cobrir parsers e agregações com
   esses fixtures antes de ativar a captura na interface.
3. Distinguir “não observado” de zero: a captura é parcial, depende da zona,
   party e visibilidade do cliente, e pode perder eventos.
4. Implementar uma categoria por vez com toggle local: coleta/loot primeiro;
   dano e dungeon depois que identificação de ator, alvo, habilidade, entrada,
   saída e piso estiver comprovada. Não mostrar jogadores como identificados
   quando GUID/nome/equipamento não puderem ser associados com confiança.
5. Teste final de captura exige jogo aberto e confirmação manual do mantenedor;
   não iniciar o app/jogo automaticamente.

## Próximo recorte

Depois de haver fixtures de uma sessão normal, começar por coleta e loot:
validar `evHarvestFinished` e eventos de inventário/saque, agrupar por sessão e
item, e testar duplicatas, quantidades e mudança de zona. Só depois definir a
estrutura persistida e a visualização. Para dano e dungeon, preparar novos
fixtures antes de desenhar métricas como DPS ou divisão por andar.
