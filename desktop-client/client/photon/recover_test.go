package photon

// Testes do recover em ReceivePacket: um callback em pânico não pode derrubar
// a captura nem travar o parser para os próximos pacotes.

import "testing"

func TestRecover_CallbackPanicDoesNotKillParser(t *testing.T) {
	var events int
	p := NewPhotonParser(nil, nil, func(code byte, params map[byte]interface{}) {
		events++
		if events == 1 {
			panic("callback explodiu de propósito")
		}
	})

	// Primeiro pacote: o callback dá panic; ReceivePacket não pode propagar.
	func() {
		defer func() {
			if r := recover(); r != nil {
				t.Fatalf("ReceivePacket deixou o panic escapar: %v", r)
			}
		}()
		p.ReceivePacket(eventPacket(tableWire([]byte{5, typeBoolTrue})))
	}()
	if events != 1 {
		t.Fatalf("events = %d, quer 1", events)
	}

	// Segundo pacote, válido: o parser precisa estar pronto para processá-lo.
	if !p.ReceivePacket(eventPacket(tableWire([]byte{5, typeByte, 42}))) {
		t.Fatal("ReceivePacket do segundo pacote retornou false")
	}
	if events != 2 {
		t.Fatalf("events = %d, quer 2 (parser morreu após o panic)", events)
	}
}

func TestRecover_PanicInRequestCallback(t *testing.T) {
	var requests int
	p := NewPhotonParser(func(op byte, params map[byte]interface{}) {
		requests++
		panic("request callback em pânico")
	}, nil, nil)

	func() {
		defer func() {
			if r := recover(); r != nil {
				t.Fatalf("ReceivePacket deixou o panic escapar: %v", r)
			}
		}()
		pkt := eventPacket(tableWire([]byte{5, typeBoolTrue}))
		pkt[24+1] = MsgRequest
		p.ReceivePacket(pkt)
	}()

	p.OnEvent = func(code byte, params map[byte]interface{}) { requests++ }
	if !p.ReceivePacket(eventPacket(tableWire([]byte{6, typeBoolTrue}))) {
		t.Fatal("ReceivePacket do pacote seguinte retornou false")
	}
	if requests != 2 {
		t.Fatalf("requests = %d, quer 2", requests)
	}
}
