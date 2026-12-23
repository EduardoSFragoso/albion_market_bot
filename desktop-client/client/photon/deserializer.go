// Package photon implements a pure-Go port of the C# Protocol18Deserializer
// from https://github.com/JPCodeCraft/AlbionDataAvalonia.
package photon

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"math"
	"reflect"
)

// Exported type code aliases for use in tests and external packages.
const (
	TypeNull    = typeNull
	TypeBoolean = typeBoolean
	TypeString  = typeString
	TypeIntZero = typeIntZero
)

// Protocol18 type codes (matches C# Protocol18Type enum)
const (
	typeUnknown          = byte(0)
	typeBoolean          = byte(2)
	typeByte             = byte(3)
	typeShort            = byte(4)
	typeFloat            = byte(5)
	typeDouble           = byte(6)
	typeString           = byte(7)
	typeNull             = byte(8)
	typeCompressedInt    = byte(9)
	typeCompressedLong   = byte(10)
	typeInt1             = byte(11) // 1-byte unsigned int
	typeInt1Neg          = byte(12) // 1-byte unsigned int, negated
	typeInt2             = byte(13) // 2-byte unsigned int
	typeInt2Neg          = byte(14) // 2-byte unsigned int, negated
	typeLong1            = byte(15) // 1-byte unsigned long
	typeLong1Neg         = byte(16) // 1-byte unsigned long, negated
	typeLong2            = byte(17) // 2-byte unsigned long
	typeLong2Neg         = byte(18) // 2-byte unsigned long, negated
	typeCustom           = byte(19)
	typeDictionary       = byte(20)
	typeHashtable        = byte(21)
	typeObjectArray      = byte(23)
	typeOperationRequest = byte(24)
	typeOperationResp    = byte(25)
	typeEventData        = byte(26)
	typeBoolFalse        = byte(27)
	typeBoolTrue         = byte(28)
	typeShortZero        = byte(29)
	typeIntZero          = byte(30)
	typeLongZero         = byte(31)
	typeFloatZero        = byte(32)
	typeDoubleZero       = byte(33)
	typeByteZero         = byte(34)
	typeArray            = byte(0x40) // bare array; 0x40|elemType = typed array
	customTypeSlimBase   = byte(0x80) // gpType >= 0x80: slim custom type, id in low 7 bits
)

// deserializeParameterTable parses a Protocol18 parameter table from raw bytes.
// Wire format: compressed-varint count | (key | typeCode | value)*
func deserializeParameterTable(data []byte) map[byte]interface{} {
	budget := len(data)
	return readParameterTable(bytes.NewBuffer(data), 0, &budget)
}

// maxDeserializeDepth limita a recursão do deserializador. Pacotes malformados
// podem declarar aninhamento arbitrário (array de arrays de arrays...); sem o
// limite, o estoque de pilha estoura com "fatal error: stack overflow", que
// não é recuperável por recover. A profundidade máxima observada nos fixtures
// reais e nos testes de caracterização é 3 (evento → operação aninhada →
// tabela → valor); 64 dá folga de mais de 10x para dados legítimos.
const maxDeserializeDepth = 64

// Orçamento total de alocação por decodificação: toda tabela de parâmetros
// parte com um orçamento igual ao tamanho da entrada em bytes, compartilhado
// por toda a recursão (passado junto com a profundidade). Antes de cada make
// dependente de contagem do pacote, a contagem cobre o orçamento: elementos
// de array tipado, de array de objetos, aninhado e a capacidade dos maps de
// dictionary/hashtable/tabela pagam 1 por elemento; bools empacotados pagam
// (contagem+7)/8. Contagem acima do orçamento restante é reduzida ao que
// resta (mesmo tratamento de dado malformado: devolver o que foi decodificado,
// sem panic). Para elementos COM corpo, dado válido nunca estoura o orçamento,
// porque cada elemento consome ao menos 1 byte da entrada. Tipos SEM corpo
// (null, bool constante e zeros) são a exceção documentada em
// saneElementCount/deserializeNestedArray: a contagem declarada pode ser
// truncada mesmo sem bytes de elemento. O limite resultante é alocação total
// <= cerca de 16x o tamanho da entrada (maior elemento: interface{} de 16
// bytes; bools empacotados custam 1 byte por elemento). Sem o orçamento, uma
// entrada de ~1 MiB com contagens de 1.000.000 aninhadas em 60 níveis
// amplifica para ~916 MiB (razão ~916x), porque "contagem <= bytes restantes"
// passa em todos os níveis.
//
// Exceção tratada à parte: make(map, N) pré-aloca ~84 bytes por slot no
// runtime atual — muito acima do custo de 1 por elemento cobrado no
// orçamento — então hints de map acima de maxMapHint não são passados ao
// make; o map cresce por inserção e o número de chaves distintas é limitado
// pelos bytes da entrada.
const maxMapHint = 1024

// mapHint devolve a capacidade inicial segura para um map: a contagem já
// coberta pelo orçamento, ou nenhuma quando o hint pré-alocaria mais do que
// o orçamento permite (ver maxMapHint).
func mapHint(count int) int {
	if count > maxMapHint {
		return 0
	}
	return count
}

// Comportamento com dado malformado (contagem maior que os bytes restantes,
// profundidade acima do limite): nunca alocar mais que min(contagem, bytes
// restantes) elementos, nunca dar panic, nunca recursar além do limite, e
// devolver o que já foi decodificado — o mesmo tratamento do laço de
// readParameterTable para dados truncados. Dados válidos com elementos com
// corpo não mudam de resultado (garantido pelos testes de caracterização);
// o caso de elementos sem corpo é fixado pelos testes de regressão do PR 16.

// saneElementCount valida uma contagem lida do pacote contra os bytes
// restantes com uma premissa de segurança, não um invariante do protocolo:
// elementos COM corpo ocupam no mínimo 1 byte. Null, bool constante e zeros
// NÃO consomem bytes, então a premissa não vale para eles. Nesse caso a
// contagem declarada é truncada silenciosamente para min(contagem, restantes);
// como a checagem ocorre antes do typeCode do array aninhado, "restantes"
// pode incluir esse typeCode e parâmetros seguintes. Devolve esse mínimo para
// limitar a alocação (um count de 0xFFFFFFFF não pode virar um make de 4 GiB).
// A decisão de manter o clamp está documentada em deserializeNestedArray.
func saneElementCount(buf *bytes.Buffer, count uint32) int {
	if remaining := buf.Len(); int64(count) > int64(remaining) {
		return remaining
	}
	return int(count)
}

func readParameterTable(buf *bytes.Buffer, depth int, budget *int) map[byte]interface{} {
	count := saneElementCount(buf, readCount(buf))
	// capacidade do map cobre o orçamento: 1 por elemento
	if count > *budget {
		count = *budget
	}
	*budget -= count
	params := make(map[byte]interface{}, mapHint(count))
	for i := 0; i < count && buf.Len() > 0; i++ {
		key, err := buf.ReadByte()
		if err != nil {
			break
		}
		tc, err := buf.ReadByte()
		if err != nil {
			break
		}
		params[key] = deserializeDepth(buf, tc, depth+1, budget)
	}
	return params
}

// deserialize decodes a single Protocol18 value given its type code.
func deserialize(buf *bytes.Buffer, tc byte) interface{} {
	budget := buf.Len()
	return deserializeDepth(buf, tc, 0, &budget)
}

func deserializeDepth(buf *bytes.Buffer, tc byte, depth int, budget *int) interface{} {
	if depth > maxDeserializeDepth {
		return nil // malformado: aninhamento além do limite
	}
	if tc >= customTypeSlimBase {
		return deserializeCustom(buf, tc)
	}
	switch tc {
	case typeUnknown, typeNull:
		return nil
	case typeBoolean:
		b, _ := buf.ReadByte()
		return b != 0
	case typeByte:
		b, _ := buf.ReadByte()
		return b
	case typeShort:
		return readInt16(buf)
	case typeFloat:
		return readFloat32(buf)
	case typeDouble:
		return readFloat64(buf)
	case typeString:
		return readString(buf)
	case typeCompressedInt:
		return readCompressedInt32(buf)
	case typeCompressedLong:
		return readCompressedInt64(buf)
	case typeInt1:
		b, _ := buf.ReadByte()
		return int32(b)
	case typeInt1Neg:
		b, _ := buf.ReadByte()
		return -int32(b)
	case typeInt2:
		return int32(readUint16(buf))
	case typeInt2Neg:
		return -int32(readUint16(buf))
	case typeLong1:
		b, _ := buf.ReadByte()
		return int64(b)
	case typeLong1Neg:
		b, _ := buf.ReadByte()
		return -int64(b)
	case typeLong2:
		return int64(readUint16(buf))
	case typeLong2Neg:
		return -int64(readUint16(buf))
	case typeCustom:
		return deserializeCustom(buf, 0)
	case typeDictionary:
		return deserializeDictionary(buf, depth, budget)
	case typeHashtable:
		return deserializeHashtable(buf, depth, budget)
	case typeObjectArray:
		return deserializeObjectArray(buf, depth, budget)
	case typeOperationRequest:
		return deserializeOperationRequestInner(buf, depth, budget)
	case typeOperationResp:
		return deserializeOperationResponseInner(buf, depth, budget)
	case typeEventData:
		return deserializeEventDataInner(buf, depth, budget)
	case typeBoolFalse:
		return false
	case typeBoolTrue:
		return true
	case typeShortZero:
		return int16(0)
	case typeIntZero:
		return int32(0)
	case typeLongZero:
		return int64(0)
	case typeFloatZero:
		return float32(0)
	case typeDoubleZero:
		return float64(0)
	case typeByteZero:
		return byte(0)
	case typeArray:
		return deserializeNestedArray(buf, depth, budget)
	default:
		if tc&typeArray == typeArray {
			return deserializeTypedArray(buf, tc&^typeArray, depth, budget)
		}
		return fmt.Sprintf("ERROR - unknown type 0x%02X", tc)
	}
}

// deserializeTypedArray decodes a typed array where all elements share the same type.
// Wire: compressed-count | element*
func deserializeTypedArray(buf *bytes.Buffer, elemType byte, depth int, budget *int) interface{} {
	declared := readCount(buf)
	if elemType == typeBoolean {
		// bools são empacotados em bits: 8 elementos por byte, logo a regra
		// de contagem é própria (contagem <= 8x os bytes restantes).
		size := int(declared)
		if remaining := buf.Len(); size > remaining*8 {
			size = remaining * 8 // malformado: mais bits declarados que bytes disponíveis
		}
		// orçamento: bools empacotados pagam (contagem+7)/8
		if packed := (size + 7) / 8; packed > *budget {
			size = *budget * 8
			*budget = 0
		} else {
			*budget -= packed
		}
		result := make([]bool, size)
		packedBytes := (size + 7) / 8
		packed := make([]byte, packedBytes)
		buf.Read(packed)
		for i := 0; i < size; i++ {
			result[i] = (packed[i/8] & (1 << uint(i%8))) != 0
		}
		return result
	}
	size := saneElementCount(buf, declared)
	// orçamento: 1 por elemento
	if size > *budget {
		size = *budget
	}
	*budget -= size
	switch elemType {
	case typeByte:
		data := make([]byte, size)
		buf.Read(data)
		return data
	case typeShort:
		result := make([]int16, size)
		for i := range result {
			result[i] = readInt16(buf)
		}
		return result
	case typeFloat:
		result := make([]float32, size)
		for i := range result {
			result[i] = readFloat32(buf)
		}
		return result
	case typeDouble:
		result := make([]float64, size)
		for i := range result {
			result[i] = readFloat64(buf)
		}
		return result
	case typeString:
		result := make([]string, size)
		for i := range result {
			result[i] = readString(buf)
		}
		return result
	case typeCustom:
		// Shared custom type id for all elements
		customTypeID, _ := buf.ReadByte()
		result := make([]interface{}, size)
		for i := range result {
			result[i] = deserializeCustomPayload(buf, customTypeID, false)
		}
		return result
	case typeDictionary:
		result := make([]interface{}, size)
		for i := range result {
			result[i] = deserializeDictionary(buf, depth, budget)
		}
		return result
	case typeHashtable:
		result := make([]interface{}, size)
		for i := range result {
			result[i] = deserializeHashtable(buf, depth, budget)
		}
		return result
	case typeCompressedInt:
		result := make([]int32, size)
		for i := range result {
			result[i] = readCompressedInt32(buf)
		}
		return result
	case typeCompressedLong:
		result := make([]int64, size)
		for i := range result {
			result[i] = readCompressedInt64(buf)
		}
		return result
	default:
		result := make([]interface{}, size)
		for i := range result {
			result[i] = deserializeDepth(buf, elemType, depth+1, budget)
		}
		return result
	}
}

// deserializeNestedArray decodes a bare array (0x40) whose elements share one type.
// Wire: compressed-count | typeCode | element*
//
// A contagem é limitada ANTES de ler typeCode porque o orçamento precisa ser
// decidido sem conhecer o tamanho do elemento. Para tipos sem corpo, zero bytes
// de elementos ainda deixa o typeCode (e possivelmente parâmetros seguintes)
// na contagem de bytes restantes; a contagem declarada é truncada para esse
// valor, não preservada. DECISÃO: manter o clamp, porque ele é necessário para
// limitar alocação maliciosa e não há evidência de tráfego real do jogo com
// arrays aninhados cujo tipo compartilhado seja sem corpo. Testes de regressão
// fixam esse comportamento e os arrays válidos com elementos com corpo.
// Se dados faltando em um evento com arrays aparecerem, reavaliar com o
// arquivo de gravação (RecordPath).
func deserializeNestedArray(buf *bytes.Buffer, depth int, budget *int) interface{} {
	size := saneElementCount(buf, readCount(buf))
	// orçamento: 1 por elemento
	if size > *budget {
		size = *budget
	}
	*budget -= size
	tc, err := buf.ReadByte()
	if err != nil {
		return nil
	}
	result := make([]interface{}, size)
	for i := range result {
		result[i] = deserializeDepth(buf, tc, depth+1, budget)
	}
	return result
}

// deserializeObjectArray decodes an array where each element carries its own type byte.
// Wire: compressed-count | (typeCode | value)*
func deserializeObjectArray(buf *bytes.Buffer, depth int, budget *int) interface{} {
	size := saneElementCount(buf, readCount(buf))
	// orçamento: 1 por elemento
	if size > *budget {
		size = *budget
	}
	*budget -= size
	result := make([]interface{}, size)
	for i := range result {
		tc, err := buf.ReadByte()
		if err != nil {
			break
		}
		result[i] = deserializeDepth(buf, tc, depth+1, budget)
	}
	return result
}

// deserializeDictionary decodes a Protocol18 Dictionary.
// Wire: keyTypeCode | valueTypeCode | compressed-count | (key | value)*
// typeCode == 0 means each entry carries its own type byte.
func deserializeDictionary(buf *bytes.Buffer, depth int, budget *int) map[interface{}]interface{} {
	keyTC, _ := buf.ReadByte()
	valTC, _ := buf.ReadByte()
	count := saneElementCount(buf, readCount(buf))
	// capacidade do map cobre o orçamento: 1 por elemento
	if count > *budget {
		count = *budget
	}
	*budget -= count
	out := make(map[interface{}]interface{}, mapHint(count))
	for i := 0; i < count && buf.Len() > 0; i++ {
		var kt byte
		if keyTC == 0 {
			kt, _ = buf.ReadByte()
		} else {
			kt = keyTC
		}
		var vt byte
		if valTC == 0 {
			vt, _ = buf.ReadByte()
		} else {
			vt = valTC
		}
		key := deserializeDepth(buf, kt, depth+1, budget)
		val := deserializeDepth(buf, vt, depth+1, budget)
		if isComparable(key) {
			out[key] = val
		} else {
			out[fmt.Sprintf("UNHASHABLE_%d_%T", i, key)] = val
		}
	}
	return out
}

// deserializeHashtable decodes a Protocol18 Hashtable (same wire format as Dictionary).
func deserializeHashtable(buf *bytes.Buffer, depth int, budget *int) map[interface{}]interface{} {
	return deserializeDictionary(buf, depth, budget)
}

// deserializeCustom handles both regular (typeCustom=19) and slim (>=0x80) custom types.
func deserializeCustom(buf *bytes.Buffer, gpType byte) interface{} {
	var customID byte
	isSlim := gpType >= customTypeSlimBase
	if isSlim {
		customID = gpType & 0x7F
	} else {
		customID, _ = buf.ReadByte()
	}
	return deserializeCustomPayload(buf, customID, isSlim)
}

func deserializeCustomPayload(buf *bytes.Buffer, customID byte, isSlim bool) interface{} {
	size := int(readCount(buf))
	if size < 0 || size > buf.Len() {
		if isSlim {
			data := make([]byte, buf.Len())
			buf.Read(data)
			return map[string]interface{}{"type": customID, "data": data}
		}
		return nil
	}
	data := make([]byte, size)
	buf.Read(data)
	return map[string]interface{}{"type": customID, "data": data}
}

// Nested operation types (24, 25, 26) — return as generic maps.
func deserializeOperationRequestInner(buf *bytes.Buffer, depth int, budget *int) interface{} {
	opCode, _ := buf.ReadByte()
	params := readParameterTable(buf, depth, budget)
	return map[string]interface{}{"operationCode": opCode, "parameters": params}
}

func deserializeOperationResponseInner(buf *bytes.Buffer, depth int, budget *int) interface{} {
	if buf.Len() < 3 {
		return nil
	}
	opCode, _ := buf.ReadByte()
	returnCode := readInt16(buf)
	debugMsg := ""
	if buf.Len() > 0 {
		tc, _ := buf.ReadByte()
		if v, ok := deserializeDepth(buf, tc, depth+1, budget).(string); ok {
			debugMsg = v
		}
	}
	params := readParameterTable(buf, depth, budget)
	return map[string]interface{}{
		"operationCode": opCode,
		"returnCode":    returnCode,
		"debugMessage":  debugMsg,
		"parameters":    params,
	}
}

func deserializeEventDataInner(buf *bytes.Buffer, depth int, budget *int) interface{} {
	code, _ := buf.ReadByte()
	params := readParameterTable(buf, depth, budget)
	return map[string]interface{}{"code": code, "parameters": params}
}

// ── low-level readers ────────────────────────────────────────────────────────

func readInt16(buf *bytes.Buffer) int16 {
	var v int16
	binary.Read(buf, binary.LittleEndian, &v)
	return v
}

func readUint16(buf *bytes.Buffer) uint16 {
	var v uint16
	binary.Read(buf, binary.LittleEndian, &v)
	return v
}

func readFloat32(buf *bytes.Buffer) float32 {
	var bits uint32
	binary.Read(buf, binary.LittleEndian, &bits)
	return math.Float32frombits(bits)
}

func readFloat64(buf *bytes.Buffer) float64 {
	var bits uint64
	binary.Read(buf, binary.LittleEndian, &bits)
	return math.Float64frombits(bits)
}

// readString reads a Protocol18 string: compressed-varint length | UTF-8 bytes.
func readString(buf *bytes.Buffer) string {
	length := int(readCompressedUint32(buf))
	if length <= 0 || length > buf.Len() {
		return ""
	}
	b := make([]byte, length)
	buf.Read(b)
	return string(b)
}

// readCount reads the collection/array length prefix (compressed varint).
func readCount(buf *bytes.Buffer) uint32 {
	return readCompressedUint32(buf)
}

func readCompressedUint32(buf *bytes.Buffer) uint32 {
	var value uint32
	shift := uint(0)
	for {
		b, err := buf.ReadByte()
		if err != nil {
			return 0
		}
		value |= uint32(b&0x7F) << shift
		if b&0x80 == 0 {
			return value
		}
		shift += 7
		if shift >= 35 {
			return 0
		}
	}
}

func readCompressedUint64(buf *bytes.Buffer) uint64 {
	var value uint64
	shift := uint(0)
	for {
		b, err := buf.ReadByte()
		if err != nil {
			return 0
		}
		value |= uint64(b&0x7F) << shift
		if b&0x80 == 0 {
			return value
		}
		shift += 7
		if shift >= 70 {
			return 0
		}
	}
}

func readCompressedInt32(buf *bytes.Buffer) int32 {
	v := readCompressedUint32(buf)
	return int32((v >> 1) ^ uint32(-(int32(v & 1))))
}

func readCompressedInt64(buf *bytes.Buffer) int64 {
	v := readCompressedUint64(buf)
	return int64((v >> 1) ^ uint64(-(int64(v & 1))))
}

func isComparable(v interface{}) bool {
	if v == nil {
		return true
	}
	return reflect.TypeOf(v).Comparable()
}
