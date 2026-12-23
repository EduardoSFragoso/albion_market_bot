package photon

import (
	"bytes"
	"testing"
)

// TestBudget_DictionaryCharge fixa a cobrança de 1 por entrada, inclusive
// quando o clamp de bytes restantes já limitou a contagem.
func TestBudget_DictionaryCharge(t *testing.T) {
	wire := []byte{typeByte, typeByte, 2, 1, 10, 2, 20}
	buf := bytes.NewBuffer(wire)
	budget := 100
	got := deserializeDictionary(buf, 0, &budget)
	if len(got) != 2 {
		t.Fatalf("dictionary tem %d entradas, esperado 2", len(got))
	}
	if budget != 98 {
		t.Fatalf("orçamento restante = %d, esperado 98 (2 entradas cobradas)", budget)
	}
}

// TestBudget_BoolPackedCharge fixa a cobrança de (contagem+7)/8 bytes para
// bools empacotados, separando-a do clamp de bits pelos bytes restantes.
func TestBudget_BoolPackedCharge(t *testing.T) {
	buf := bytes.NewBuffer([]byte{16, 0xFF, 0xFF})
	budget := 100
	got := deserializeTypedArray(buf, typeBoolean, 0, &budget)
	array, ok := got.([]bool)
	if !ok || len(array) != 16 {
		t.Fatalf("bool array = %#v, esperado 16 elementos", got)
	}
	if budget != 98 {
		t.Fatalf("orçamento restante = %d, esperado 98 (2 bytes de bool cobrados)", budget)
	}
}

// TestBudget_BoolPackedCountClamp separa o clamp de bits do clamp de orçamento:
// 16 bits declarados com apenas 1 byte restante devem virar 8 elementos.
func TestBudget_BoolPackedCountClamp(t *testing.T) {
	buf := bytes.NewBuffer([]byte{16, 0xFF})
	budget := 1000
	got := deserializeTypedArray(buf, typeBoolean, 0, &budget)
	array, ok := got.([]bool)
	if !ok || len(array) != 8 {
		t.Fatalf("bool array tem %d elementos, esperado 8", len(array))
	}
	if budget != 999 {
		t.Fatalf("orçamento restante = %d, esperado 999 (1 byte cobrado)", budget)
	}
}

// TestBudget_ObjectArrayCountClamp usa elementos sem corpo para separar a
// contagem declarada dos bytes realmente presentes na entrada.
func TestBudget_ObjectArrayCountClamp(t *testing.T) {
	wire := []byte{20}
	for i := 0; i < 16; i++ {
		wire = append(wire, typeBoolTrue)
	}
	buf := bytes.NewBuffer(wire)
	budget := 1000
	got := deserializeObjectArray(buf, 0, &budget)
	array, ok := got.([]interface{})
	if !ok || len(array) != 16 {
		t.Fatalf("object array tem %d elementos, esperado 16", len(array))
	}
	if budget != 984 {
		t.Fatalf("orçamento restante = %d, esperado 984 (16 elementos cobrados)", budget)
	}
}

// TestBudget_DictionaryCountClamp fixa min(contagem, bytes restantes) também
// para dicionários, não só a subtração do orçamento.
func TestBudget_DictionaryCountClamp(t *testing.T) {
	wire := []byte{typeByte, typeByte, 20}
	for i := 0; i < 8; i++ {
		wire = append(wire, byte(i+1), byte(10+i))
	}
	buf := bytes.NewBuffer(wire)
	budget := 1000
	got := deserializeDictionary(buf, 0, &budget)
	if len(got) != 8 {
		t.Fatalf("dictionary tem %d entradas, esperado 8", len(got))
	}
	if budget != 984 {
		t.Fatalf("orçamento restante = %d, esperado 984 (16 bytes de entradas cobrados)", budget)
	}
}

// TestBudget_ParameterTableCountClamp fixa o mesmo limite na própria tabela de
// parâmetros, cujo laço também para quando o buffer se esgota.
func TestBudget_ParameterTableCountClamp(t *testing.T) {
	wire := []byte{20, 1, typeByte, 7}
	buf := bytes.NewBuffer(wire)
	budget := 1000
	got := readParameterTable(buf, 0, &budget)
	if len(got) != 1 {
		t.Fatalf("tabela tem %d entradas, esperado 1", len(got))
	}
	if budget != 997 {
		t.Fatalf("orçamento restante = %d, esperado 997 (3 bytes restantes cobrados)", budget)
	}
}
