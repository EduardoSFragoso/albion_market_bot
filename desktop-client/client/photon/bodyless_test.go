package photon

import (
	"bytes"
	"reflect"
	"runtime"
	"strconv"
	"testing"
)

// bodylessTypeCases lista todos os códigos que deserializeDepth trata sem
// consumir bytes de valor. typeUnknown é incluído porque também é tratado como
// nil; os demais são tipos de valor válidos do Protocol18.
type bodylessTypeCase struct {
	name string
	tc   byte
	want interface{}
}

var bodylessTypeCases = []bodylessTypeCase{
	{"typeUnknown", typeUnknown, nil},
	{"typeNull", typeNull, nil},
	{"typeBoolFalse", typeBoolFalse, false},
	{"typeBoolTrue", typeBoolTrue, true},
	{"typeShortZero", typeShortZero, int16(0)},
	{"typeIntZero", typeIntZero, int32(0)},
	{"typeLongZero", typeLongZero, int64(0)},
	{"typeFloatZero", typeFloatZero, float32(0)},
	{"typeDoubleZero", typeDoubleZero, float64(0)},
	{"typeByteZero", typeByteZero, byte(0)},
}

// bodylessNestedWire monta count | typeCode, sem bytes de elementos.
func bodylessNestedWire(count uint32, tc byte) []byte {
	return append(writeTestVarint(count), tc)
}

// bodylessEventTable coloca o array sem corpo antes de dois parâmetros válidos.
// Depois do count do array restam 9 bytes: o typeCode compartilhado (1), a
// segunda entrada (3) e a terceira entrada (5). Os elementos sem corpo não
// consomem esses bytes; o clamp atual usa os 9 bytes restantes na contagem.
func bodylessEventTable(count uint32, tc byte) []byte {
	first := append([]byte{1, typeArray}, bodylessNestedWire(count, tc)...)
	second := []byte{2, typeByte, 7}
	third := append([]byte{3, typeString}, strWire("ok")...)
	return tableWire(first, second, third)
}

const nestedTestBudget = 1 << 20

// decodeNestedMeasured chama a função de produção com um orçamento alto e
// conhecido e mede a alocação total da decodificação.
func decodeNestedMeasured(t *testing.T, wire []byte) (values []interface{}, remaining, budget int, alloc uint64) {
	t.Helper()
	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("deserializeNestedArray deu panic: %v", r)
		}
	}()

	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	buf := bytes.NewBuffer(wire)
	budget = nestedTestBudget
	got := deserializeNestedArray(buf, 0, &budget)
	runtime.ReadMemStats(&after)
	values, _ = got.([]interface{})
	remaining = buf.Len()
	alloc = after.TotalAlloc - before.TotalAlloc
	return values, remaining, budget, alloc
}

// TestBodylessNestedArrayTruncationAndBudget fixa o comportamento escolhido:
// sem bytes de elementos, saneElementCount ainda vê o typeCode compartilhado
// como 1 byte restante e trunca a contagem para 1. O orçamento paga esse 1
// elemento; nenhum caso pode panic nem alocar acima de 1 MiB para entrada tiny.
func TestBodylessNestedArrayTruncationAndBudget(t *testing.T) {
	for _, typ := range bodylessTypeCases {
		for _, count := range []uint32{100, 1000, 65535} {
			name := typ.name + "/" + strconv.FormatUint(uint64(count), 10)
			t.Run(name, func(t *testing.T) {
				wire := bodylessNestedWire(count, typ.tc)
				values, remaining, budget, alloc := decodeNestedMeasured(t, wire)
				if len(values) != 1 {
					t.Fatalf("len = %d, esperado 1 (um byte restante era o typeCode)", len(values))
				}
				if !reflect.DeepEqual(values[0], typ.want) {
					t.Fatalf("elemento = %#v (%T), esperado %#v (%T)", values[0], values[0], typ.want, typ.want)
				}
				if remaining != 0 {
					t.Fatalf("restaram %d bytes; os elementos sem corpo não devem consumir o typeCode", remaining)
				}
				if budget != nestedTestBudget-1 {
					t.Fatalf("orçamento restante = %d, esperado %d (1 elemento cobrado)", budget, nestedTestBudget-1)
				}
				if alloc >= nestedTestBudget {
					t.Fatalf("alocação = %d bytes para entrada de %d bytes; limite %d", alloc, len(wire), nestedTestBudget)
				}
			})
		}
	}
}

// TestBodylessNestedArrayEventKeepsFollowingParameters exercita o pacote
// completo por ReceivePacket. O array trunca para 9 pelo clamp atual, mas os
// elementos sem corpo não consomem bytes; OnEvent recebe os dois parâmetros
// seguintes intactos e o evento é entregue uma vez.
func TestBodylessNestedArrayEventKeepsFollowingParameters(t *testing.T) {
	for _, typ := range bodylessTypeCases {
		for _, count := range []uint32{100, 1000, 65535} {
			name := typ.name + "/" + strconv.FormatUint(uint64(count), 10)
			t.Run(name, func(t *testing.T) {
				table := bodylessEventTable(count, typ.tc)
				calls := 0
				var gotCode byte
				var gotParams map[byte]interface{}
				parser := NewPhotonParser(nil, nil, func(code byte, params map[byte]interface{}) {
					calls++
					gotCode = code
					gotParams = params
				})
				if ok := parser.ReceivePacket(eventPacket(table)); !ok {
					t.Fatal("ReceivePacket rejeitou o pacote completo")
				}
				if calls != 1 || gotCode != 1 {
					t.Fatalf("OnEvent calls = %d, code = %d; esperado 1 e 1", calls, gotCode)
				}
				if len(gotParams) != 3 {
					t.Fatalf("parâmetros = %#v; esperado 3 entradas", gotParams)
				}
				array, ok := gotParams[1].([]interface{})
				if !ok || len(array) != 9 {
					t.Fatalf("array = %#v; esperado []interface{} de 9 elementos", gotParams[1])
				}
				for i, value := range array {
					if !reflect.DeepEqual(value, typ.want) {
						t.Fatalf("array[%d] = %#v (%T), esperado %#v (%T)", i, value, value, typ.want, typ.want)
					}
				}
				if gotParams[2] != byte(7) || gotParams[3] != "ok" {
					t.Fatalf("parâmetros seguintes corrompidos: %#v", gotParams)
				}
			})
		}
	}
}

// TestNestedArrayValidStringsRemainExact prova que a decisão para tipos sem
// corpo não trunca arrays válidos com elementos que consomem bytes.
func TestNestedArrayValidStringsRemainExact(t *testing.T) {
	const count = 10000
	nested := append(writeTestVarint(count), typeString)
	for i := 0; i < count; i++ {
		nested = append(nested, strWire(strconv.Itoa(i))...)
	}
	wire := tableWire(append([]byte{1, typeArray}, nested...))
	params := deserializeParameterTable(wire)
	array, ok := params[1].([]interface{})
	if !ok || len(array) != count {
		t.Fatalf("array de strings tem len %d, esperado %d", len(array), count)
	}
	for i, value := range array {
		if value != strconv.Itoa(i) {
			t.Fatalf("string[%d] = %#v, esperado %q", i, value, strconv.Itoa(i))
		}
	}
}

// TestNestedArrayValidByteArraysRemainExact cobre 10.000 arrays de bytes como
// elementos de um array aninhado: cada elemento interno tem corpo e deve ser
// decodificado por inteiro, sem truncamento pelo orçamento.
func TestNestedArrayValidByteArraysRemainExact(t *testing.T) {
	const count = 10000
	outer := append(writeTestVarint(count), typeArray)
	for i := 0; i < count; i++ {
		outer = append(outer, writeTestVarint(1)...)
		outer = append(outer, typeByte, byte(i))
	}
	wire := tableWire(append([]byte{1, typeArray}, outer...))
	params := deserializeParameterTable(wire)
	array, ok := params[1].([]interface{})
	if !ok || len(array) != count {
		t.Fatalf("array externo tem len %d, esperado %d", len(array), count)
	}
	for i, value := range array {
		inner, ok := value.([]interface{})
		if !ok || len(inner) != 1 || inner[0] != byte(i) {
			t.Fatalf("array de bytes[%d] = %#v, esperado [byte(%d)]", i, value, byte(i))
		}
	}
}

// bodylessFuzzSeeds inclui os casos novos nos dois corpora de fuzz.
func bodylessFuzzSeeds() [][]byte {
	var seeds [][]byte
	for _, typ := range bodylessTypeCases {
		for _, count := range []uint32{100, 65535} {
			nested := bodylessNestedWire(count, typ.tc)
			seeds = append(seeds, tableWire(append([]byte{1, typeArray}, nested...)))
			seeds = append(seeds, eventPacket(bodylessEventTable(count, typ.tc)))
		}
	}
	return seeds
}
