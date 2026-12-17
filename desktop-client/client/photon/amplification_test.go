package photon

// Testes de amplificação por aninhamento: cada nível declara uma contagem
// enorme cujos elementos só existem no nível seguinte — "contagem <= bytes
// restantes" passa em todos os níveis, mas os makes somados amplificam a
// entrada (~916x no código sem orçamento). O orçamento total de alocação
// (compartilhado por toda a recursão) reduz a contagem ao que resta.
//
// Estes testes FALHAM no código sem orçamento: T1 media 916,0 MiB para uma
// entrada de ~1 MiB.

import (
	"os"
	"os/exec"
	"runtime"
	"strings"
	"testing"
	"time"
)

// ampWire monta a amplificação por array de objetos: tabela {1, 0,
// typeObjectArray}, depois `levels` níveis, cada um com a contagem declarada
// = count (varint) seguida de typeObjectArray (o último nível sem o
// typeObjectArray), e `filler` bytes zero de enchimento (para que "contagem
// <= bytes restantes" passe em todos os níveis).
func ampWire(levels int, count uint32, filler int) []byte {
	w := []byte{1, 0, typeObjectArray}
	for i := 0; i < levels; i++ {
		w = append(w, writeTestVarint(count)...)
		if i < levels-1 {
			w = append(w, typeObjectArray)
		}
	}
	for i := 0; i < filler; i++ {
		w = append(w, 0)
	}
	return w
}

// ampNestedWire é a mesma amplificação por array aninhado (typeArray 0x40):
// cada nível é varint(count) + typeCode dos elementos (0x40 para o próximo
// nível, typeByte no último, cujos elementos consomem o enchimento).
func ampNestedWire(levels int, count uint32, filler int) []byte {
	w := []byte{1, 0, typeArray}
	for i := 0; i < levels; i++ {
		w = append(w, writeTestVarint(count)...)
		if i < levels-1 {
			w = append(w, typeArray)
		}
	}
	w = append(w, typeByte)
	for i := 0; i < filler; i++ {
		w = append(w, 0)
	}
	return w
}

func measureAlloc(t *testing.T, wire []byte) int {
	t.Helper()
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	start := time.Now()
	_ = deserializeParameterTable(wire)
	if elapsed := time.Since(start); elapsed > 10*time.Second {
		t.Fatalf("decodificação demorou %v", elapsed)
	}
	runtime.ReadMemStats(&after)
	return int(after.TotalAlloc - before.TotalAlloc)
}

// T1: 60 níveis com contagem 1.000.000 — 1 MiB de enchimento deve ficar
// abaixo de 32 MiB; 4 MiB abaixo de 128 MiB.
func TestAmplification_ObjectArrayLevelsBounded(t *testing.T) {
	wire := ampWire(60, 1000000, 1<<20)
	if alloc := measureAlloc(t, wire); alloc >= 32<<20 {
		t.Fatalf("1 MiB de enchimento: alocação = %.1f MiB, limite 32 MiB", float64(alloc)/(1<<20))
	}
	wire = ampWire(60, 1000000, 4<<20)
	if alloc := measureAlloc(t, wire); alloc >= 128<<20 {
		t.Fatalf("4 MiB de enchimento: alocação = %.1f MiB, limite 128 MiB", float64(alloc)/(1<<20))
	}
}

// Variante por array aninhado (mata a mutação que remove a cobrança só no
// aninhado).
func TestAmplification_NestedArrayLevelsBounded(t *testing.T) {
	wire := ampNestedWire(60, 1000000, 1<<20)
	if alloc := measureAlloc(t, wire); alloc >= 32<<20 {
		t.Fatalf("1 MiB de enchimento (nested): alocação = %.1f MiB, limite 32 MiB", float64(alloc)/(1<<20))
	}
}

// Mata a mutação que remove a cobrança de orçamento só na capacidade dos
// maps de dictionary/hashtable. Dois cenários:
//
// 1. o primeiro dicionário consome o orçamento (contagem 1.000.000, entradas
//    que consomem 0 bytes), então o segundo não pode pré-alocar capacidade
//    para 1.000.000 — make(map, N) pré-aloca ~84 bytes por slot;
// 2. um array aninhado de elementos de 0 bytes (typeIntZero) esgota o
//    orçamento sem consumir o buffer; o dicionário irmão, sem a cobrança,
//    mantém a contagem = bytes restantes e cresce por inserção com chaves
//    distintas (varints do enchimento), alocando dezenas de MiB. Com a
//    cobrança, a contagem vira 0 e o mapa fica vazio.
func TestAmplification_DictionaryCapacityBounded(t *testing.T) {
	wire := []byte{2,
		1, typeDictionary, typeIntZero, typeIntZero}
	wire = append(wire, writeTestVarint(1000000)...)
	wire = append(wire, 2, typeDictionary, typeIntZero, typeIntZero)
	wire = append(wire, writeTestVarint(1000000)...)
	for i := 0; i < 1<<20; i++ {
		wire = append(wire, 0)
	}
	if alloc := measureAlloc(t, wire); alloc >= 32<<20 {
		t.Fatalf("dois dicionários de contagem 1.000.000: alocação = %.1f MiB, limite 32 MiB", float64(alloc)/(1<<20))
	}

	// cenário 2: aninhado 0-byte esgota o orçamento; dict irmão com chaves distintas
	wire = []byte{2,
		1, typeArray}
	wire = append(wire, writeTestVarint(100000000)...)
	wire = append(wire, typeIntZero)
	wire = append(wire, 2, typeDictionary, typeCompressedInt, typeIntZero)
	wire = append(wire, writeTestVarint(100000000)...)
	for i := 0; i < 1500000; i++ {
		wire = append(wire, writeTestVarint(zigzag32(int32(i)))...)
	}
	// limite: o make do aninhado 0-byte aloca 16x a entrada (~69 MiB aqui,
	// o pior caso documentado do orçamento); sem a cobrança no dictionary,
	// o crescimento do map por inserção soma outros ~165 MiB (medido 241,3
	// MiB no mutante).
	if alloc := measureAlloc(t, wire); alloc >= 96<<20 {
		t.Fatalf("dict irmão de aninhado 0-byte: alocação = %.1f MiB, limite 96 MiB", float64(alloc)/(1<<20))
	}
}

// Mata a mutação que remove a cobrança só nos bools empacotados: um
// dicionário de entradas sem consumo esgota o orçamento, e o bool empacotado
// com contagem enorme no irmão precisa truncar para o que resta do orçamento
// (não para os bytes restantes).
func TestAmplification_BoolPackedBounded(t *testing.T) {
	wire := []byte{2,
		1, typeDictionary, typeIntZero, typeIntZero}
	wire = append(wire, writeTestVarint(1000000)...)
	wire = append(wire, 2, 0x40|typeBoolean)
	wire = append(wire, 0xFF, 0xFF, 0xFF, 0xFF, 0x0F) // varint(0xFFFFFFFF)
	const filler = 4<<20 + 100000
	for i := 0; i < filler; i++ {
		wire = append(wire, 0)
	}
	if alloc := measureAlloc(t, wire); alloc >= 32<<20 {
		t.Fatalf("dicionário + bool empacotado huge: alocação = %.1f MiB, limite 32 MiB", float64(alloc)/(1<<20))
	}
}

// T2 (processo filho, como os outros hostis): 64 níveis com 8 MiB de
// enchimento; o pai afirma saída 0 e ausência de "fatal error"; o filho
// afirma alocação < 256 MiB.
func runAmpChild() {
	wire := ampWire(64, 1000000, 8<<20)
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	_ = deserializeParameterTable(wire)
	runtime.ReadMemStats(&after)
	alloc := after.TotalAlloc - before.TotalAlloc
	if alloc >= 256<<20 {
		print("CHILD-FAIL\n")
		return
	}
	print("CHILD-OK\n")
}

func TestAmplification_ChildProcess64Levels8MiB(t *testing.T) {
	if os.Getenv("PHOTON_AMP_CHILD") == "1" {
		runAmpChild()
		return
	}
	cmd := exec.Command(os.Args[0], "-test.run=TestAmplification_ChildProcess64Levels8MiB", "-test.v")
	cmd.Env = append(os.Environ(), "PHOTON_AMP_CHILD=1")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("processo filho falhou (exit != 0): %v\nsaída:\n%s", err, out)
	}
	if strings.Contains(string(out), "fatal error") {
		t.Fatalf(`"fatal error" na saída do processo filho:
%s`, out)
	}
	if !strings.Contains(string(out), "CHILD-OK") {
		t.Fatalf("processo filho não completou (CHILD-FAIL = alocação >= 256 MiB):\n%s", out)
	}
}

// T3: dado válido grande continua decodificando por inteiro — o orçamento
// (igual ao tamanho da entrada) nunca trunca dado legítimo, porque cada
// elemento consome ao menos 1 byte.
func TestAmplification_ValidLargeDataIntact(t *testing.T) {
	// array de 100.000 inteiros comprimidos
	var wire []byte
	wire = append(wire, 1, 1, 0x40|typeCompressedInt)
	wire = append(wire, writeTestVarint(100000)...)
	for i := 0; i < 100000; i++ {
		wire = append(wire, writeTestVarint(zigzag32(int32(i)))...)
	}
	params := deserializeParameterTable(wire)
	arr, ok := params[1].([]int32)
	if !ok || len(arr) != 100000 {
		t.Fatalf("array de 100.000 truncated: len = %d", len(arr))
	}
	if arr[0] != 0 || arr[50000] != 50000 || arr[99999] != 99999 {
		t.Fatalf("valores divergiram: %v %v %v", arr[0], arr[50000], arr[99999])
	}

	// dictionary de 10.000 entradas (keyTC=compressedInt, valTC=byte)
	wire = []byte{1, 1, typeDictionary, typeCompressedInt, typeByte}
	wire = append(wire, writeTestVarint(10000)...)
	for i := 0; i < 10000; i++ {
		wire = append(wire, writeTestVarint(zigzag32(int32(i)))...)
		wire = append(wire, byte(i%256))
	}
	params = deserializeParameterTable(wire)
	dict, ok := params[1].(map[interface{}]interface{})
	if !ok || len(dict) != 10000 {
		t.Fatalf("dictionary de 10.000 truncado: len = %d", len(dict))
	}
	if dict[int32(0)] != byte(0) || dict[int32(5000)] != byte(5000%256) || dict[int32(9999)] != byte(9999%256) {
		t.Fatalf("valores do dictionary divergiram")
	}
}

// T4: o cenário T1 embrulhado como evento completo via ReceivePacket — sem
// panic e alocação < 32 MiB.
func TestAmplification_ViaReceivePacket(t *testing.T) {
	pkt := eventPacket(ampWire(60, 1000000, 1<<20))
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	p := NewPhotonParser(nil, nil, func(code byte, params map[byte]interface{}) {})
	p.ReceivePacket(pkt)
	runtime.ReadMemStats(&after)
	alloc := after.TotalAlloc - before.TotalAlloc
	if alloc >= 32<<20 {
		t.Fatalf("ReceivePacket: alocação = %.1f MiB, limite 32 MiB", float64(alloc)/(1<<20))
	}
}
