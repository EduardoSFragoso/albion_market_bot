package photon

// Testes hostis: pacotes malformados que, sem os limites do deserializador,
// alocam gigabytes (fatal error: out of memory), estouram a pilha (fatal
// error: stack overflow) ou simplesmente estouram o orçamento de memória.
// Estes testes FALHAM no código anterior aos limites.
//
// Os casos que matam o processo no código antigo (OOM e estouro de pilha)
// rodam em processo filho (re-exec do binário de teste com a variável de
// ambiente PHOTON_HOSTILE_CHILD): o pai afirma código de saída 0 e ausência
// de "fatal error" na saída, então uma regressão falha com mensagem clara
// em vez de abortar a suíte inteira.

import (
	"bytes"
	"encoding/binary"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"testing"
	"time"
)

const hostileAllocLimit = 32 << 20 // 32 MiB

// hostileWire monta a tabela de um parâmetro com contagem declarada huge e
// poucos bytes reais de elemento: tabela de 1 entrada (key=7, tc) cujo valor
// declara a contagem huge.
func hostileWire(tc byte, count uint32, realBytes []byte) []byte {
	wire := []byte{1, 7, tc}
	wire = append(wire, writeTestVarint(count)...)
	return append(wire, realBytes...)
}

// hostileDictWire monta dicionário/hashtable direto, cujo wire é
// keyTC|valTC|count (sem contagem antes de keyTC/valTC). keyTC e valTC são
// typeIntZero (consomem 0 bytes por entrada): no código sem o clamp de
// contagem, o laço roda a contagem declarada inteira.
func hostileDictWire(tc byte, count uint32) []byte {
	wire := []byte{1, 7, tc, typeIntZero, typeIntZero}
	wire = append(wire, writeTestVarint(count)...)
	return append(wire, []byte{1, 2, 3, 4, 5, 6}...)
}

func measureDecode(t *testing.T, wire []byte) (interface{}, int) {
	t.Helper()
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	start := time.Now()
	val := deserializeParameterTable(wire)
	elapsed := time.Since(start)
	runtime.ReadMemStats(&after)
	if elapsed > 5*time.Second {
		t.Fatalf("decodificação demorou %v (deveria retornar rápido)", elapsed)
	}
	return val, int(after.TotalAlloc - before.TotalAlloc)
}

func assertBounded(t *testing.T, name string, wire []byte) {
	t.Helper()
	_, alloc := measureDecode(t, wire)
	if alloc >= hostileAllocLimit {
		t.Fatalf("%s: alocação = %.1f MiB, limite 32 MiB", name, float64(alloc)/(1<<20))
	}
}

// TestHostile_HugeCountsBoundedAllocation cobre cada tipo de array tipado e
// objeto/dicionário/hashtable com contagem declarada 0xFFFFFFFF e 50.000.000
// e poucos bytes reais.
func TestHostile_HugeCountsBoundedAllocation(t *testing.T) {
	huge := []uint32{0xFFFFFFFF, 50000000}
	eightBytes := []byte{1, 2, 3, 4, 5, 6, 7, 8}

	typedCases := []struct {
		name string
		tc   byte
	}{
		{"boolean empacotado", 0x40 | typeBoolean},
		{"byte", 0x40 | typeByte},
		{"short", 0x40 | typeShort},
		{"float", 0x40 | typeFloat},
		{"double", 0x40 | typeDouble},
		{"string", 0x40 | typeString},
		{"compressedInt", 0x40 | typeCompressedInt},
		{"compressedLong", 0x40 | typeCompressedLong},
		{"custom", 0x40 | typeCustom},
		{"dictionary", 0x40 | typeDictionary},
		{"hashtable", 0x40 | typeHashtable},
		{"default (Int1)", 0x40 | typeInt1},
		{"object array", typeObjectArray},
		{"nested array", typeArray},
		{"dictionary direto", typeDictionary},
		{"hashtable direto", typeHashtable},
	}

	for _, tc := range typedCases {
		for _, count := range huge {
			name := tc.name
			var wire []byte
			switch tc.tc {
			case typeDictionary, typeHashtable:
				// direto: keyTC|valTC|count (ver hostileDictWire)
				wire = hostileDictWire(tc.tc, count)
			case typeArray:
				// nested: contagem huge + tc dos elementos + poucos bytes
				wire = hostileWire(tc.tc, count, append([]byte{typeByte}, eightBytes...))
			default:
				wire = hostileWire(tc.tc, count, eightBytes)
			}
			t.Run(name+"/"+func() string {
				if count == 0xFFFFFFFF {
					return "0xFFFFFFFF"
				}
				return "50000000"
			}(), func(t *testing.T) {
				assertBounded(t, name, wire)
			})
		}
	}
}

// TestHostile_TableHugeCount: a própria tabela de parâmetros com contagem
// declarada huge — a capacidade do map é min(contagem, restantes).
func TestHostile_TableHugeCount(t *testing.T) {
	assertBounded(t, "tabela 0xFFFFFFFF",
		append(writeTestVarint(0xFFFFFFFF), []byte{1, typeBoolTrue, 2, typeByte, 7}...))
	assertBounded(t, "tabela 50000000",
		append(writeTestVarint(50000000), []byte{1, typeBoolTrue, 2, typeByte, 7}...))
}

// TestHostile_CountBetweenOneAndTenTimesRemaining: contagem entre 1x e 10x os
// bytes restantes é malformada — o resultado trunca para min(contagem,
// restantes) e não para a contagem declarada.
func TestHostile_CountBetweenOneAndTenTimesRemaining(t *testing.T) {
	// byte array: contagem 20, 8 bytes reais → 20 está entre 1x (8) e 10x (80)
	wire := hostileWire(0x40|typeByte, 20, []byte{1, 2, 3, 4, 5, 6, 7, 8})
	val := deserializeParameterTable(wire)
	arr, ok := val[7].([]byte)
	if !ok {
		t.Fatalf("valor = %#v, quer []byte", val[7])
	}
	if len(arr) != 8 {
		t.Fatalf("byte array truncado para %d elementos, quer min(20, 8) = 8", len(arr))
	}
	// dicionário: contagem 12, 2 entradas completas → trunca para os bytes
	wire = hostileWire(typeDictionary, 12, []byte{typeByte, typeByte, 1, 9, 2, 10})
	val = deserializeParameterTable(wire)
	dict, ok := val[7].(map[interface{}]interface{})
	if !ok {
		t.Fatalf("valor = %#v, quer map", val[7])
	}
	if len(dict) != 2 {
		t.Fatalf("dictionary truncado para %d entradas, quer min(12, 2) = 2", len(dict))
	}
}

// TestHostile_34BytePacket: o pacote do Passo 0b (evento com array de objetos
// de contagem huge) via ReceivePacket — alocação < 32 MiB e sem panic.
func TestHostile_34BytePacket(t *testing.T) {
	table := []byte{1, 0, 0x40 | typeObjectArray, 0x80, 0xE1, 0xEB, 0x17}
	body := append([]byte{0, MsgEvent, 1}, table...)
	cmdHdr := make([]byte, commandHeaderLength)
	cmdHdr[0] = cmdSendReliable
	binary.BigEndian.PutUint32(cmdHdr[4:], uint32(commandHeaderLength+len(body)))
	pkt := append([]byte{0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0}, cmdHdr...)
	pkt = append(pkt, body...)

	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	p := NewPhotonParser(nil, nil, func(code byte, params map[byte]interface{}) {})
	p.ReceivePacket(pkt)
	runtime.ReadMemStats(&after)
	alloc := after.TotalAlloc - before.TotalAlloc
	if alloc >= hostileAllocLimit {
		t.Fatalf("alocação do pacote de 34 bytes = %.1f MiB, limite 32 MiB", float64(alloc)/(1<<20))
	}
}

// deepNestingWire monta aninhamento de N níveis de arrays de objetos:
// tabela {1, 0, 0x40|typeObjectArray} + N× {1, 0x40|typeObjectArray} + {1, typeNull}.
func deepNestingWire(levels int) []byte {
	wire := []byte{1, 0, 0x40 | typeObjectArray}
	for i := 0; i < levels; i++ {
		wire = append(wire, 1, 0x40|typeObjectArray)
	}
	return append(wire, 1, typeNull)
}

// deepObjectArrayWire usa o tipo exato de objeto em cada nível, para que o
// teste de corte meça a profundidade sem depender do tamanho do pacote.
func deepObjectArrayWire(levels int) []byte {
	wire := []byte{1, 0, typeObjectArray}
	for i := 0; i < levels; i++ {
		wire = append(wire, 1, typeObjectArray)
	}
	return append(wire, 1, typeNull)
}

func objectArrayNestingDepth(value interface{}) int {
	depth := 0
	for {
		array, ok := value.([]interface{})
		if !ok || len(array) != 1 {
			return depth
		}
		depth++
		value = array[0]
	}
}

// TestHostile_DepthLimitIsEnforced fixa o ponto de corte, não só a ausência de
// fatal error: com maxDeserializeDepth+6 níveis, há maxDeserializeDepth+1
// arrays antes do nil produzido pelo limite.
func TestHostile_DepthLimitIsEnforced(t *testing.T) {
	wire := deepObjectArrayWire(maxDeserializeDepth + 6)
	buf := bytes.NewBuffer(wire[3:])
	budget := len(wire[3:])
	value := deserializeDepth(buf, typeObjectArray, 0, &budget)
	if got := objectArrayNestingDepth(value); got != maxDeserializeDepth+1 {
		t.Fatalf("profundidade decodificada = %d, esperado %d", got, maxDeserializeDepth+1)
	}
}

// TestBodylessNestedArrayHugeCountChild isola o caso 0xFFFFFFFF: um mutante que
// remova o clamp pode tentar uma allocation gigante, mas o processo filho é
// contido pelo pai em vez de derrubar a suíte.
func TestBodylessNestedArrayHugeCountChild(t *testing.T) {
	if os.Getenv("PHOTON_BODYLESS_CHILD") == "1" {
		for _, typ := range bodylessTypeCases {
			wire := bodylessNestedWire(0xFFFFFFFF, typ.tc)
			buf := bytes.NewBuffer(wire)
			budget := len(wire)
			got := deserializeNestedArray(buf, 0, &budget)
			array, ok := got.([]interface{})
			if !ok || len(array) != 1 {
				panic("contagem huge não truncada para 1")
			}
		}
		print("CHILD-OK\n")
		return
	}

	cmd := exec.Command(os.Args[0], "-test.run=^TestBodylessNestedArrayHugeCountChild$", "-test.v")
	cmd.Env = append(os.Environ(), "PHOTON_BODYLESS_CHILD=1")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("processo filho falhou: %v\nsaída:\n%s", err, out)
	}
	if strings.Contains(string(out), "fatal error") {
		t.Fatalf("fatal error no processo filho:\n%s", out)
	}
	if !strings.Contains(string(out), "CHILD-OK") {
		t.Fatalf("processo filho não completou:\n%s", out)
	}
}

// TestHostile_DeepNestingNoFatal: 100.000, 1.000.000 e 4.000.000 níveis
// (8.000.005 bytes, dentro do teto de 8 MiB de fragmento) retornam sem fatal
// error no próprio processo — o limite de profundidade corta a recursão.
func TestHostile_DeepNestingNoFatal(t *testing.T) {
	for _, levels := range []int{100000, 1000000, 4000000} {
		wire := deepNestingWire(levels)
		if len(wire) > 8<<20 {
			t.Fatalf("wire de %d níveis = %d bytes, acima do teto de 8 MiB", levels, len(wire))
		}
		val := deserializeParameterTable(wire)
		if val == nil {
			t.Fatalf("%d níveis: tabela inteira virou nil", levels)
		}
	}
}

// runHostileKillers roda no processo filho os casos que, no código antigo,
// matavam o processo: OOM (array tipado com contagem 0xFFFFFFFF) e estouro de
// pilha (aninhamento de 4.000.000 de níveis). Se sobreviver, imprime CHILD-OK.
func runHostileKillers() {
	// OOM do código antigo: make([]int32, 0xFFFFFFFF) = 17 GiB.
	deserializeParameterTable(hostileWire(0x40|typeCompressedInt, 0xFFFFFFFF, []byte{1, 2, 3, 4}))
	// OOM do código antigo: make([]float64, 0xFFFFFFFF) = 34 GiB.
	deserializeParameterTable(hostileWire(0x40|typeDouble, 0xFFFFFFFF, []byte{1, 2, 3, 4}))
	// Estouro de pilha do código antigo: recursão de 4.000.000 de níveis.
	deserializeParameterTable(deepNestingWire(4000000))
	// Pacote de 34 bytes completo via ReceivePacket.
	table := []byte{1, 0, 0x40 | typeObjectArray, 0x80, 0xE1, 0xEB, 0x17}
	body := append([]byte{0, MsgEvent, 1}, table...)
	cmdHdr := make([]byte, commandHeaderLength)
	cmdHdr[0] = cmdSendReliable
	binary.BigEndian.PutUint32(cmdHdr[4:], uint32(commandHeaderLength+len(body)))
	pkt := append([]byte{0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0}, cmdHdr...)
	pkt = append(pkt, body...)
	p := NewPhotonParser(nil, nil, func(code byte, params map[byte]interface{}) {})
	p.ReceivePacket(pkt)
	print("CHILD-OK\n")
}

// TestHostile_KillersRunInChildProcess re-executa o próprio binário de teste
// com PHOTON_HOSTILE_CHILD=1 e afirma exit 0 e ausência de "fatal error".
func TestHostile_KillersRunInChildProcess(t *testing.T) {
	if os.Getenv("PHOTON_HOSTILE_CHILD") == "1" {
		runHostileKillers()
		return
	}
	cmd := exec.Command(os.Args[0], "-test.run=TestHostile_KillersRunInChildProcess", "-test.v")
	cmd.Env = append(os.Environ(), "PHOTON_HOSTILE_CHILD=1")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("processo filho falhou (exit != 0): %v\nsaída:\n%s", err, out)
	}
	if strings.Contains(string(out), "fatal error") {
		t.Fatalf(`"fatal error" na saída do processo filho:
%s`, out)
	}
	if !strings.Contains(string(out), "CHILD-OK") {
		t.Fatalf("processo filho não completou os casos hostis:\n%s", out)
	}
}

// ── fuzz ─────────────────────────────────────────────────────────────────────

func fuzzSeeds() [][]byte {
	seeds := [][]byte{
		// evento válido com escalares, string e compressedInt
		eventPacket(tableWire(
			[]byte{253, typeIntZero},
			append([]byte{8, typeString}, strWire("hi")...),
			append([]byte{9, typeCompressedInt}, writeTestVarint(zigzag32(-42))...),
		)),
		// request válido
		func() []byte {
			pkt := eventPacket(tableWire([]byte{253, typeIntZero}, append([]byte{8, typeString}, strWire("hi")...)))
			pkt[24+1] = MsgRequest
			return pkt
		}(),
		// fragmento completo (padrão do parser_test.go)
		func() []byte {
			msg := append([]byte{0, MsgEvent, 2}, tableWire([]byte{5, typeBoolTrue})...)
			return buildFragmentPacket(1, 1, 0, uint32(len(msg)), 0, msg)
		}(),
		// tabela com todos os escalares
		tableWire(
			[]byte{1, typeBoolean, 1},
			[]byte{2, typeByte, 0xFF},
			append([]byte{3, typeShort}, []byte{0x39, 0x30}...),
			append([]byte{4, typeDouble}, []byte{0, 0, 0, 0, 0, 0, 0x14, 0x40}...),
			append([]byte{5, typeString}, strWire("seed")...),
			[]byte{6, typeNull},
			[]byte{7, typeBoolTrue},
			append([]byte{8, typeCompressedInt}, writeTestVarint(zigzag32(7))...),
		),
		// arrays válidos
		tableWire(append([]byte{1, 0x40 | typeByte, 4}, []byte{1, 2, 3, 4}...)),
		tableWire(append([]byte{2, 0x40 | typeString, 2}, append(strWire("um"), strWire("dois")...)...)),
		tableWire([]byte{3, 0x40 | typeBoolean, 9, 0xDD, 0x01}),
		// dicionário e hashtable válidos
		tableWire([]byte{1, typeDictionary, typeCompressedInt, typeString, 1, byte(zigzag32(1)), 2, 'u', 'm'}),
		tableWire([]byte{2, typeHashtable, typeByte, typeString, 1, 9, 2, 'a', 'b'}),
		// custom regular e slim
		tableWire([]byte{1, typeCustom, 42, 4, 1, 2, 3, 4}),
		tableWire([]byte{2, 0x80 | 5, 100, 0xAA, 0xBB}),
		// objeto e nested
		tableWire(append([]byte{1, typeObjectArray, 3},
			append([]byte{typeCompressedInt}, append(writeTestVarint(zigzag32(5)),
				append([]byte{typeString}, append(strWire("ab"), []byte{typeNull}...)...)...)...)...)),
		tableWire(append([]byte{2, typeArray, 2, typeCompressedInt},
			append(writeTestVarint(zigzag32(3)), writeTestVarint(zigzag32(-3))...)...)),
		// operações aninhadas
		tableWire(append([]byte{1, typeOperationRequest, 77},
			tableWire([]byte{3, typeIntZero}, append([]byte{8, typeString}, strWire("v")...))...)),
		tableWire(append([]byte{1, typeEventData, 6}, tableWire([]byte{4, typeByteZero})...)),
		// hostis: pacote de 34 bytes, contagens huge, aninhamento profundo
		func() []byte {
			table := []byte{1, 0, 0x40 | typeObjectArray, 0x80, 0xE1, 0xEB, 0x17}
			body := append([]byte{0, MsgEvent, 1}, table...)
			cmdHdr := make([]byte, commandHeaderLength)
			cmdHdr[0] = cmdSendReliable
			binary.BigEndian.PutUint32(cmdHdr[4:], uint32(commandHeaderLength+len(body)))
			pkt := append([]byte{0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0}, cmdHdr...)
			return append(pkt, body...)
		}(),
		hostileWire(0x40|typeCompressedInt, 0xFFFFFFFF, []byte{1, 2, 3, 4}),
		hostileWire(typeObjectArray, 50000000, []byte{1, 2, 3, 4}),
		hostileWire(0x40|typeBoolean, 0xFFFFFFFF, []byte{0xDD, 0x01}),
		deepNestingWire(100), // acima do limite de profundidade (64)
		// amplificação por aninhamento (cenário T1 do orçamento de alocação):
		// 60 níveis com contagem 1.000.000 + 1 MiB de enchimento; sem
		// orçamento, amplifica ~916x a entrada
		ampWire(60, 1000000, 1<<20),
		// o mesmo cenário embrulhado como evento, para o FuzzReceivePacket
		eventPacket(ampWire(60, 1000000, 1<<20)),
		// truncamentos
		{1, 0x40 | typeShort, 3, 0x39, 0x30},
		{0, 0, 0},
		{0x80, 0x80, 0x80, 0x80, 0x80, 0x80},
	}
	seeds = append(seeds, bodylessFuzzSeeds()...)
	return seeds
}

func FuzzDeserializeParameterTable(f *testing.F) {
	for _, seed := range fuzzSeeds() {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, data []byte) {
		_ = deserializeParameterTable(data)
	})
}

func FuzzReceivePacket(f *testing.F) {
	for _, seed := range fuzzSeeds() {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, data []byte) {
		p := NewPhotonParser(func(op byte, params map[byte]interface{}) {},
			nil, func(code byte, params map[byte]interface{}) {})
		p.ReceivePacket(data)
	})
}
