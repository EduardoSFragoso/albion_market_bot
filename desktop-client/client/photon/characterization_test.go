package photon

// Testes de caracterização: fixam o comportamento ATUAL do deserializador
// para dados válidos (e truncamento de cauda benigno). Os limites do
// deserializador (PR fix/photon-limites) não podem mudar nenhum resultado
// aqui — dado válido decodifica igual antes e depois.

import (
	"encoding/binary"
	"fmt"
	"math"
	"testing"
)

// ── encoders de teste ────────────────────────────────────────────────────────

// writeTestVarint escreve um compressed-varint little-endian de 7 bits/grupo.
func writeTestVarint(v uint32) []byte {
	var out []byte
	for {
		b := byte(v & 0x7F)
		v >>= 7
		if v != 0 {
			b |= 0x80
		}
		out = append(out, b)
		if v == 0 {
			return out
		}
	}
}

// writeTestVarint64 é o varint de 64 bits usado pelo compressedLong.
func writeTestVarint64(v uint64) []byte {
	var out []byte
	for {
		b := byte(v & 0x7F)
		v >>= 7
		if v != 0 {
			b |= 0x80
		}
		out = append(out, b)
		if v == 0 {
			return out
		}
	}
}

// zigzag32 codifica int32 para o formato compressedInt do Protocol18.
func zigzag32(v int32) uint32 { return uint32(v<<1) ^ uint32(v>>31) }

// zigzag64 codifica int64 para o formato compressedLong do Protocol18.
func zigzag64(v int64) uint64 { return uint64(v<<1) ^ uint64(v>>63) }

func strWire(s string) []byte {
	out := writeTestVarint(uint32(len(s)))
	return append(out, s...)
}

// tableWire monta uma tabela de parâmetros: varint(count) + entradas.
func tableWire(entries ...[]byte) []byte {
	out := writeTestVarint(uint32(len(entries)))
	for _, e := range entries {
		out = append(out, e...)
	}
	return out
}

// eventPacket embute uma tabela de parâmetros num pacote Photon válido
// (12-byte header + 12-byte command header + sinal + MsgEvent + código).
func eventPacket(paramTable []byte) []byte {
	body := append([]byte{0, MsgEvent, 1}, paramTable...)
	cmdHdr := make([]byte, commandHeaderLength)
	cmdHdr[0] = cmdSendReliable
	binary.BigEndian.PutUint32(cmdHdr[4:], uint32(commandHeaderLength+len(body)))
	pkt := append([]byte{0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0}, cmdHdr...)
	return append(pkt, body...)
}

func decodeTable(t *testing.T, wire []byte) map[byte]interface{} {
	t.Helper()
	return deserializeParameterTable(wire)
}

// ── escalares ────────────────────────────────────────────────────────────────

func TestCharacterization_ScalarTypes(t *testing.T) {
	le16 := func(v int) []byte { b := make([]byte, 2); binary.LittleEndian.PutUint16(b, uint16(v)); return b }
	le32 := func(v uint32) []byte { b := make([]byte, 4); binary.LittleEndian.PutUint32(b, v); return b }
	le64 := func(v uint64) []byte { b := make([]byte, 8); binary.LittleEndian.PutUint64(b, v); return b }

	cases := []struct {
		name string
		wire []byte // entrada de UM parâmetro (key, tc, valor)
		key  byte
		want interface{}
	}{
		{"boolean true", []byte{1, typeBoolean, 1}, 1, true},
		{"boolean false", []byte{1, typeBoolean, 0}, 1, false},
		{"boolTrue sentinel", []byte{1, typeBoolTrue}, 1, true},
		{"boolFalse sentinel", []byte{1, typeBoolFalse}, 1, false},
		{"byte", []byte{1, typeByte, 0xAB}, 1, byte(0xAB)},
		{"byteZero", []byte{1, typeByteZero}, 1, byte(0)},
		{"short", append([]byte{1, typeShort}, le16(12345)...), 1, int16(12345)},
		{"short negative", append([]byte{1, typeShort}, le16(-2)...), 1, int16(-2)},
		{"shortZero", []byte{1, typeShortZero}, 1, int16(0)},
		{"float", append([]byte{1, typeFloat}, le32(math.Float32bits(3.5))...), 1, float32(3.5)},
		{"floatZero", []byte{1, typeFloatZero}, 1, float32(0)},
		{"double", append([]byte{1, typeDouble}, le64(math.Float64bits(2.718281828))...), 1, float64(2.718281828)},
		{"doubleZero", []byte{1, typeDoubleZero}, 1, float64(0)},
		{"string", append([]byte{1, typeString}, strWire("Albion Online")...), 1, "Albion Online"},
		{"string vazia", []byte{1, typeString, 0}, 1, ""},
		{"null", []byte{1, typeNull}, 1, nil},
		{"unknown 0x01", []byte{1, 0x01}, 1, "ERROR - unknown type 0x01"},
		{"intZero", []byte{1, typeIntZero}, 1, int32(0)},
		{"longZero", []byte{1, typeLongZero}, 1, int64(0)},
		{"compressedInt 1", append([]byte{1, typeCompressedInt}, writeTestVarint(zigzag32(1))...), 1, int32(1)},
		{"compressedInt -1", append([]byte{1, typeCompressedInt}, writeTestVarint(zigzag32(-1))...), 1, int32(-1)},
		{"compressedLong 1", append([]byte{1, typeCompressedLong}, writeTestVarint(uint32(zigzag64(1)))...), 1, int64(1)},
		{"compressedLong -1", append([]byte{1, typeCompressedLong}, writeTestVarint(uint32(zigzag64(-1)))...), 1, int64(-1)},
		{"Int1", []byte{1, typeInt1, 200}, 1, int32(200)},
		{"Int1Neg", []byte{1, typeInt1Neg, 200}, 1, int32(-200)},
		{"Int2", append([]byte{1, typeInt2}, le16(40000)...), 1, int32(40000)},
		{"Int2Neg", append([]byte{1, typeInt2Neg}, le16(40000)...), 1, int32(-40000)},
		{"Long1", []byte{1, typeLong1, 250}, 1, int64(250)},
		{"Long1Neg", []byte{1, typeLong1Neg, 250}, 1, int64(-250)},
		{"Long2", append([]byte{1, typeLong2}, le16(60000)...), 1, int64(60000)},
		{"Long2Neg", append([]byte{1, typeLong2Neg}, le16(60000)...), 1, int64(-60000)},
		{"custom", []byte{1, typeCustom, 42, 4, 1, 2, 3, 4}, 1, map[string]interface{}{"type": byte(42), "data": []byte{1, 2, 3, 4}}},
		{"custom slim", []byte{1, 0x80 | 7, 3, 9, 9, 9}, 1, map[string]interface{}{"type": byte(7), "data": []byte{9, 9, 9}}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			params := decodeTable(t, tableWire(tc.wire))
			if len(params) != 1 {
				t.Fatalf("params tem %d entradas, quer 1: %#v", len(params), params)
			}
			got, ok := params[tc.key]
			if !ok {
				t.Fatalf("chave %d ausente em %#v", tc.key, params)
			}
			if !equalValue(got, tc.want) {
				t.Fatalf("valor = %#v, quer %#v", got, tc.want)
			}
		})
	}
}

// equalValue compara decodificados sem depender de == em slices/maps.
func equalValue(got, want interface{}) bool {
	switch w := want.(type) {
	case []byte:
		g, ok := got.([]byte)
		if !ok || len(g) != len(w) {
			return false
		}
		for i := range w {
			if g[i] != w[i] {
				return false
			}
		}
		return true
	case map[string]interface{}:
		g, ok := got.(map[string]interface{})
		if !ok || len(g) != len(w) {
			return false
		}
		for k, wv := range w {
			if !equalValue(g[k], wv) {
				return false
			}
		}
		return true
	default:
		return got == want
	}
}

// TestCharacterization_CompressedIntSweep varre centenas de valores e fixa a
// decodificação atual dos ints comprimidos e das variantes Int1/Int2/Long1/Long2.
func TestCharacterization_CompressedIntSweep(t *testing.T) {
	for v := int32(-150); v <= 150; v++ {
		params := decodeTable(t, tableWire(append([]byte{7, typeCompressedInt}, writeTestVarint(zigzag32(v))...)))
		if got := params[7]; got != v {
			t.Fatalf("compressedInt(%d) = %v", v, got)
		}
	}
	for v := int64(-150); v <= 150; v++ {
		params := decodeTable(t, tableWire(append([]byte{7, typeCompressedLong}, writeTestVarint(uint32(zigzag64(v)))...)))
		if got := params[7]; got != v {
			t.Fatalf("compressedLong(%d) = %v", v, got)
		}
	}
	for b := 0; b <= 255; b++ {
		params := decodeTable(t, tableWire([]byte{7, typeInt1, byte(b)}))
		if got := params[7]; got != int32(b) {
			t.Fatalf("Int1(%d) = %v", b, got)
		}
		params = decodeTable(t, tableWire([]byte{7, typeInt1Neg, byte(b)}))
		if got := params[7]; got != -int32(b) {
			t.Fatalf("Int1Neg(%d) = %v", b, got)
		}
	}
	for v := 0; v <= 65535; v += 97 {
		b := make([]byte, 2)
		binary.LittleEndian.PutUint16(b, uint16(v))
		params := decodeTable(t, tableWire(append([]byte{7, typeInt2}, b...)))
		if got := params[7]; got != int32(v) {
			t.Fatalf("Int2(%d) = %v", v, got)
		}
		params = decodeTable(t, tableWire(append([]byte{7, typeInt2Neg}, b...)))
		if got := params[7]; got != -int32(v) {
			t.Fatalf("Int2Neg(%d) = %v", v, got)
		}
		params = decodeTable(t, tableWire(append([]byte{7, typeLong2}, b...)))
		if got := params[7]; got != int64(v) {
			t.Fatalf("Long2(%d) = %v", v, got)
		}
	}
}

// ── arrays tipados ───────────────────────────────────────────────────────────

func TestCharacterization_TypedArrays(t *testing.T) {
	le16 := func(v int) []byte { b := make([]byte, 2); binary.LittleEndian.PutUint16(b, uint16(v)); return b }
	le32 := func(v uint32) []byte { b := make([]byte, 4); binary.LittleEndian.PutUint32(b, v); return b }
	le64 := func(v uint64) []byte { b := make([]byte, 8); binary.LittleEndian.PutUint64(b, v); return b }

	// byte array
	wire := tableWire(append([]byte{1, 0x40 | typeByte, 4}, []byte{10, 20, 30, 40}...))
	params := decodeTable(t, wire)
	if got, ok := params[1].([]byte); !ok || len(got) != 4 || got[3] != 40 {
		t.Fatalf("byte array = %#v", params[1])
	}

	// short array
	wire = tableWire(append([]byte{1, 0x40 | typeShort, 3}, append(le16(1), append(le16(-2), le16(3)...)...)...))
	params = decodeTable(t, wire)
	if got, ok := params[1].([]int16); !ok || len(got) != 3 || got[1] != -2 {
		t.Fatalf("short array = %#v", params[1])
	}

	// float array
	wire = tableWire(append([]byte{1, 0x40 | typeFloat, 2}, append(le32(math.Float32bits(1.5)), le32(math.Float32bits(-0.25))...)...))
	params = decodeTable(t, wire)
	if got, ok := params[1].([]float32); !ok || len(got) != 2 || got[0] != 1.5 || got[1] != -0.25 {
		t.Fatalf("float array = %#v", params[1])
	}

	// double array
	wire = tableWire(append([]byte{1, 0x40 | typeDouble, 2}, append(le64(math.Float64bits(6.5)), le64(math.Float64bits(-1.25))...)...))
	params = decodeTable(t, wire)
	if got, ok := params[1].([]float64); !ok || len(got) != 2 || got[1] != -1.25 {
		t.Fatalf("double array = %#v", params[1])
	}

	// string array
	wire = tableWire(append([]byte{1, 0x40 | typeString, 3}, append(strWire("um"), append(strWire(""), strWire("três")...)...)...))
	params = decodeTable(t, wire)
	if got, ok := params[1].([]string); !ok || len(got) != 3 || got[0] != "um" || got[1] != "" || got[2] != "três" {
		t.Fatalf("string array = %#v", params[1])
	}

	// compressedInt array
	wire = tableWire(append([]byte{1, 0x40 | typeCompressedInt, 3},
		append(writeTestVarint(zigzag32(7)), append(writeTestVarint(zigzag32(-7)), writeTestVarint(zigzag32(0))...)...)...))
	params = decodeTable(t, wire)
	if got, ok := params[1].([]int32); !ok || len(got) != 3 || got[0] != 7 || got[1] != -7 || got[2] != 0 {
		t.Fatalf("compressedInt array = %#v", params[1])
	}

	// compressedLong array (varint de 64 bits)
	wire = tableWire(append([]byte{1, 0x40 | typeCompressedLong, 2},
		append(writeTestVarint64(zigzag64(1<<33)), writeTestVarint64(zigzag64(-(1<<33)))...)...))
	params = decodeTable(t, wire)
	if got, ok := params[1].([]int64); !ok || len(got) != 2 || got[0] != 1<<33 || got[1] != -(1<<33) {
		t.Fatalf("compressedLong array = %#v", params[1])
	}

	// default path: 0x40|typeInt1 → []interface{} de int32
	wire = tableWire(append([]byte{1, 0x40 | typeInt1, 3}, []byte{1, 2, 3}...))
	params = decodeTable(t, wire)
	got, ok := params[1].([]interface{})
	if !ok || len(got) != 3 || got[0] != int32(1) || got[2] != int32(3) {
		t.Fatalf("Int1 typed array = %#v", params[1])
	}

	// bool empacotado: 9 bits em 2 bytes
	// posições true: 0,2,3,4,6,7,8 → packed[0]=0b11011101=0xDD, packed[1] bit0=1
	wire = tableWire([]byte{1, 0x40 | typeBoolean, 9, 0xDD, 0x01})
	params = decodeTable(t, wire)
	bools, ok := params[1].([]bool)
	if !ok || len(bools) != 9 {
		t.Fatalf("bool packed array = %#v", params[1])
	}
	want := []bool{true, false, true, true, true, false, true, true, true}
	for i := range want {
		if bools[i] != want[i] {
			t.Fatalf("bool[%d] = %v, quer %v (array %#v)", i, bools[i], want[i], bools)
		}
	}
}

// TestCharacterization_BigTypedArrays cobre arrays válidos de milhares de
// elementos e fixa primeiro/meio/último.
func TestCharacterization_BigTypedArrays(t *testing.T) {
	// 5000 bytes
	data := make([]byte, 5000)
	for i := range data {
		data[i] = byte(i * 7)
	}
	wire := tableWire(append([]byte{1, 0x40 | typeByte}, append(writeTestVarint(5000), data...)...))
	if got := decodeTable(t, wire)[1].([]byte); len(got) != 5000 || got[0] != 0 || got[2500] != byte(2500*7%256) || got[4999] != byte(4999*7%256) {
		t.Fatal("byte array de 5000 divergiu")
	}

	// 2000 strings
	var wireStrings []byte
	wireStrings = append(wireStrings, 1, 0x40|typeString)
	wireStrings = append(wireStrings, writeTestVarint(2000)...)
	for i := 0; i < 2000; i++ {
		wireStrings = append(wireStrings, strWire(fmt.Sprintf("s%04d", i))...)
	}
	gotStrings := decodeTable(t, tableWire(wireStrings))[1].([]string)
	if len(gotStrings) != 2000 || gotStrings[0] != "s0000" || gotStrings[1500] != "s1500" || gotStrings[1999] != "s1999" {
		t.Fatal("string array de 2000 divergiu")
	}

	// 3000 compressedInts
	var wireInts []byte
	wireInts = append(wireInts, 1, 0x40|typeCompressedInt)
	wireInts = append(wireInts, writeTestVarint(3000)...)
	for i := 0; i < 3000; i++ {
		wireInts = append(wireInts, writeTestVarint(zigzag32(int32(i)-1500))...)
	}
	gotInts := decodeTable(t, tableWire(wireInts))[1].([]int32)
	if len(gotInts) != 3000 || gotInts[0] != -1500 || gotInts[2999] != 1499 {
		t.Fatal("compressedInt array de 3000 divergiu")
	}

	// 10000 bools empacotados: tudo true exceto múltiplos de 7
	n := 10000
	packed := make([]byte, (n+7)/8)
	for i := 0; i < n; i++ {
		if i%7 != 0 {
			packed[i/8] |= 1 << uint(i%8)
		}
	}
	wire = tableWire(append([]byte{1, 0x40 | typeBoolean}, append(writeTestVarint(uint32(n)), packed...)...))
	gotBools := decodeTable(t, wire)[1].([]bool)
	if len(gotBools) != n {
		t.Fatalf("bool array: len = %d", len(gotBools))
	}
	for i := 0; i < n; i += 999 {
		if gotBools[i] != (i%7 != 0) {
			t.Fatalf("bool[%d] = %v", i, gotBools[i])
		}
	}
}

// ── object/nested arrays, dicionário, hashtable, custom ─────────────────────

func TestCharacterization_ObjectNestedArrayDictionaryHashtable(t *testing.T) {
	// object array: cada elemento com o próprio tc
	wire := tableWire(append([]byte{1, typeObjectArray, 3},
		append([]byte{typeCompressedInt}, append(writeTestVarint(zigzag32(5)),
			append([]byte{typeString}, append(strWire("ab"), []byte{typeNull}...)...)...)...)...))
	params := decodeTable(t, wire)
	objs, ok := params[1].([]interface{})
	if !ok || len(objs) != 3 || objs[0] != int32(5) || objs[1] != "ab" || objs[2] != nil {
		t.Fatalf("object array = %#v", params[1])
	}

	// object array de 1000 elementos alternando int/string
	var w []byte
	w = append(w, 1, typeObjectArray)
	w = append(w, writeTestVarint(1000)...)
	for i := 0; i < 1000; i++ {
		if i%2 == 0 {
			w = append(w, typeCompressedInt)
			w = append(w, writeTestVarint(zigzag32(int32(i)))...)
		} else {
			w = append(w, typeString)
			w = append(w, strWire(fmt.Sprintf("e%03d", i))...)
		}
	}
	objs = decodeTable(t, tableWire(w))[1].([]interface{})
	if len(objs) != 1000 || objs[0] != int32(0) || objs[999] != "e999" {
		t.Fatal("object array de 1000 divergiu")
	}

	// nested array (0x40): count + tc + elementos
	wire = tableWire(append([]byte{1, typeArray, 2, typeCompressedInt},
		append(writeTestVarint(zigzag32(3)), writeTestVarint(zigzag32(-3))...)...))
	params = decodeTable(t, wire)
	if nested, ok := params[1].([]interface{}); !ok || len(nested) != 2 || nested[0] != int32(3) || nested[1] != int32(-3) {
		t.Fatalf("nested array = %#v", params[1])
	}

	// dictionary com tipos fixos: keyTC=compressedInt, valTC=string
	wire = tableWire([]byte{1, typeDictionary, typeCompressedInt, typeString, 2,
		byte(zigzag32(1)), 2, 'u', 'm',
		byte(zigzag32(-2)), 4, 'd', 'o', 'i', 's'})
	params = decodeTable(t, wire)
	dict, ok := params[1].(map[interface{}]interface{})
	if !ok || dict[int32(1)] != "um" || dict[int32(-2)] != "dois" {
		t.Fatalf("dictionary = %#v", params[1])
	}

	// dictionary com tipos por entrada (keyTC=0, valTC=0) e chave não-comparável
	wire = tableWire([]byte{1, typeDictionary, 0, 0, 1,
		typeObjectArray, typeString, 1, typeNull, 2, 'x', 'y'})
	params = decodeTable(t, wire)
	dict = params[1].(map[interface{}]interface{})
	// chave não-comparável vira "UNHASHABLE_<índice>_<tipo>"
	if v, ok := dict["UNHASHABLE_0_[]interface {}"]; !ok || v != "xy" {
		t.Fatalf("dictionary com chave unhashable = %#v", dict)
	}

	// hashtable (mesmo formato)
	wire = tableWire([]byte{1, typeHashtable, typeByte, typeString, 2, 9, 2, 'a', 'b', 10, 2, 'c', 'd'})
	params = decodeTable(t, wire)
	dict = params[1].(map[interface{}]interface{})
	if dict[byte(9)] != "ab" || dict[byte(10)] != "cd" {
		t.Fatalf("hashtable = %#v", dict)
	}

	// hashtable array tipado (0x40|21)
	wire = tableWire(append([]byte{1, 0x40 | typeHashtable, 1}, []byte{typeByte, typeString, 1, 5, 1, 'z'}...))
	params = decodeTable(t, wire)
	arr, ok := params[1].([]interface{})
	if !ok || len(arr) != 1 {
		t.Fatalf("hashtable array = %#v", params[1])
	}
	if d := arr[0].(map[interface{}]interface{}); d[byte(5)] != "z" {
		t.Fatalf("hashtable array[0] = %#v", arr[0])
	}

	// custom array tipado (0x40|19): count + customID + payloads
	wire = tableWire(append([]byte{1, 0x40 | typeCustom, 2, 42}, []byte{2, 1, 1, 1, 9}...))
	params = decodeTable(t, wire)
	arr = params[1].([]interface{})
	if len(arr) != 2 {
		t.Fatalf("custom array len = %d", len(arr))
	}
	if d := arr[0].(map[string]interface{}); d["type"] != byte(42) || !equalValue(d["data"], []byte{1, 1}) {
		t.Fatalf("custom array[0] = %#v", arr[0])
	}
	if d := arr[1].(map[string]interface{}); d["type"] != byte(42) || !equalValue(d["data"], []byte{9}) {
		t.Fatalf("custom array[1] = %#v", arr[1])
	}

	// custom slim com tamanho maior que os bytes restantes: consome o resto
	wire = tableWire([]byte{1, 0x80 | 5, 100, 0xAA, 0xBB})
	params = decodeTable(t, wire)
	if d, ok := params[1].(map[string]interface{}); !ok || d["type"] != byte(5) || !equalValue(d["data"], []byte{0xAA, 0xBB}) {
		t.Fatalf("custom slim oversized = %#v", params[1])
	}
}

// ── operações aninhadas e pacotes completos ──────────────────────────────────

func TestCharacterization_NestedOperations(t *testing.T) {
	// OperationRequest aninhado como valor de parâmetro
	wire := tableWire(append([]byte{1, typeOperationRequest, 77},
		tableWire([]byte{3, typeIntZero}, append([]byte{8, typeString}, strWire("v")...))...))
	params := decodeTable(t, wire)
	req, ok := params[1].(map[string]interface{})
	if !ok || req["operationCode"] != byte(77) {
		t.Fatalf("operation request = %#v", params[1])
	}
	if p := req["parameters"].(map[byte]interface{}); p[3] != int32(0) || p[8] != "v" {
		t.Fatalf("operation request params = %#v", p)
	}

	// OperationResponse aninhado: opCode + returnCode(LE int16) + debug (tc+valor) + tabela
	resp := append([]byte{9, 0x10, 0x00}, append([]byte{typeString}, append(strWire("debug"),
		tableWire([]byte{2, typeByte, 0x55})...)...)...)
	wire = tableWire(append([]byte{1, typeOperationResp}, resp...))
	params = decodeTable(t, wire)
	r, ok := params[1].(map[string]interface{})
	if !ok || r["operationCode"] != byte(9) || r["returnCode"] != int16(0x0010) || r["debugMessage"] != "debug" {
		t.Fatalf("operation response = %#v", r)
	}
	if p := r["parameters"].(map[byte]interface{}); p[2] != byte(0x55) {
		t.Fatalf("operation response params = %#v", p)
	}

	// EventData aninhado
	wire = tableWire(append([]byte{1, typeEventData, 6}, tableWire([]byte{4, typeByteZero})...))
	params = decodeTable(t, wire)
	ev, ok := params[1].(map[string]interface{})
	if !ok || ev["code"] != byte(6) || ev["parameters"].(map[byte]interface{})[4] != byte(0) {
		t.Fatalf("event data = %#v", ev)
	}
}

// TestCharacterization_FullPackets usa os padrões de pacote que o repositório
// já usa nos testes do parser (evento via ReceivePacket, request do estilo do
// client/decode_reliable_photon_test.go e o fragmento do parser_test.go).
func TestCharacterization_FullPackets(t *testing.T) {
	// evento completo com tabela de 3 parâmetros
	table := tableWire(
		[]byte{253, typeIntZero},
		append([]byte{8, typeString}, strWire("hi")...),
		append([]byte{9, typeCompressedInt}, writeTestVarint(zigzag32(-42))...),
	)
	var eventParams map[byte]interface{}
	var eventCode byte
	p := NewPhotonParser(nil, nil, func(code byte, params map[byte]interface{}) {
		eventCode = code
		eventParams = params
	})
	if !p.ReceivePacket(eventPacket(table)) {
		t.Fatal("ReceivePacket do evento retornou false")
	}
	if eventCode != 1 || eventParams[253] != int32(0) || eventParams[8] != "hi" || eventParams[9] != int32(-42) {
		t.Fatalf("evento decodificado: código=%d params=%#v", eventCode, eventParams)
	}

	// request no padrão do client/decode_reliable_photon_test.go:
	// key=253 IntZero, key=8 String "hi"
	reqTable := tableWire([]byte{253, typeIntZero}, append([]byte{8, typeString}, strWire("hi")...))
	var reqParams map[byte]interface{}
	var reqOp byte
	p2 := NewPhotonParser(func(op byte, params map[byte]interface{}) { reqOp = op; reqParams = params }, nil, nil)
	pkt := eventPacket(reqTable)
	pkt[24+1] = MsgRequest // troca MsgEvent por MsgRequest no corpo (corpo começa em 24; sinal em 24+0)
	if !p2.ReceivePacket(pkt) {
		t.Fatal("ReceivePacket do request retornou false")
	}
	if reqOp != 1 || reqParams[253] != int32(0) || reqParams[8] != "hi" {
		t.Fatalf("request decodificado: op=%d params=%#v", reqOp, reqParams)
	}

	// fragmento completo (padrão do parser_test.go): 1 fragmento, mensagem inteira
	msg := append([]byte{0, MsgEvent, 2}, tableWire([]byte{5, typeBoolTrue})...)
	frag := buildFragmentPacket(1, 1, 0, uint32(len(msg)), 0, msg)
	var fragParams map[byte]interface{}
	p3 := NewPhotonParser(nil, nil, func(code byte, params map[byte]interface{}) { fragParams = params })
	if !p3.ReceivePacket(frag) {
		t.Fatal("ReceivePacket do fragmento retornou false")
	}
	if fragParams == nil || fragParams[5] != true {
		t.Fatalf("mensagem refeita do fragmento: %#v", fragParams)
	}
}

// TestCharacterization_TruncatedTail: contagem pequena com bytes acabando no
// meio — o decodificador devolve o que deu e zeros/"" no que faltou (comportamento
// atual que os limites do deserializador preservam para cauda truncada benigna).
func TestCharacterization_TruncatedTail(t *testing.T) {
	// short array count=3 com bytes de só 2 elementos
	wire := tableWire(append([]byte{1, 0x40 | typeShort, 3}, []byte{0x39, 0x30, 0x39, 0x30}...))
	params := decodeTable(t, wire)
	got, ok := params[1].([]int16)
	if !ok || len(got) != 3 || got[0] != 12345 || got[1] != 12345 || got[2] != 0 {
		t.Fatalf("short array truncado = %#v", params[1])
	}

	// string array count=2, segunda string sem bytes de conteúdo
	wire = tableWire(append([]byte{1, 0x40 | typeString, 2}, strWire("a")...))
	params = decodeTable(t, wire)
	gotStr, ok := params[1].([]string)
	if !ok || len(gotStr) != 2 || gotStr[0] != "a" || gotStr[1] != "" {
		t.Fatalf("string array truncado = %#v", params[1])
	}

	// tabela count=3 com bytes para só 2 entradas: o laço para quando o buffer acaba
	wire = tableWire([]byte{1, typeByte, 1}, []byte{2, typeByte, 2}) // declara 3, tem 2
	params = decodeTable(t, wire)
	if len(params) != 2 || params[1] != byte(1) || params[2] != byte(2) {
		t.Fatalf("tabela truncada = %#v", params)
	}
}
