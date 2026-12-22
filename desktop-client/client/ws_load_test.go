package client

import (
	"bytes"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

const websocketLoadPayloadSize = 100 * 1024

type websocketLoadResult struct {
	index    int
	messages int
	bytes    int
	err      error
}

func TestWebsocket200ConnectionsBroadcast(t *testing.T) {
	runWebsocketLoadTest(t, 200, 1)
}

// The full requested load transfers about 20 GiB on loopback. Keep it opt-in
// so a normal developer or CI run does not allocate that much network traffic.
func TestWebsocketLoad200x1000x100KB(t *testing.T) {
	if os.Getenv("ALBION_WS_LOAD_TEST") != "1" {
		t.Skip("set ALBION_WS_LOAD_TEST=1 to run the 200x1000x100KB load test")
	}
	runWebsocketLoadTest(t, 200, 1000)
}

func runWebsocketLoadTest(t *testing.T, connections, messages int) {
	allowWebsocketTestHosts(t)
	server, hub, ready := startTestWebsocketServer(t, connections)
	useWebsocketTestHub(t, hub)
	conns := dialWebsocketLoad(t, server, connections)
	waitForWebsocketClients(t, ready)

	payload := makeWebsocketLoadPayload()
	results := make(chan websocketLoadResult, connections)
	for i, conn := range conns {
		go readWebsocketLoadMessages(conn, i, messages, results)
	}

	broadcastDone := make(chan struct{})
	go func() {
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for i := 0; i < messages; i++ {
			sendMsgToWebSockets(payload, "load.test")
			if i+1 < messages {
				<-ticker.C
			}
		}
		close(broadcastDone)
	}()

	timeout := 30 * time.Second
	if messages > 1 {
		timeout = 5 * time.Minute
	}
	for i := 0; i < connections; i++ {
		select {
		case result := <-results:
			if result.err != nil {
				t.Fatalf("client %d: %v", result.index, result.err)
			}
			if result.messages != messages {
				t.Fatalf("client %d received %d messages, want %d", result.index, result.messages, messages)
			}
		case <-time.After(timeout):
			t.Fatalf("timed out waiting for client %d of %d", i+1, connections)
		}
	}
	select {
	case <-broadcastDone:
	case <-time.After(timeout):
		t.Fatal("broadcast did not finish")
	}
}

func dialWebsocketLoad(t *testing.T, server *wsHTTPServer, count int) []*websocket.Conn {
	t.Helper()
	type dialResult struct {
		index int
		conn  *websocket.Conn
		err   error
	}
	results := make(chan dialResult, count)
	for i := 0; i < count; i++ {
		go func(index int) {
			header := make(http.Header)
			header.Set("Origin", "http://localhost")
			dialer := websocket.Dialer{HandshakeTimeout: 10 * time.Second}
			conn, _, err := dialer.Dial("ws://"+server.listener.Addr().String()+"/ws", header)
			results <- dialResult{index: index, conn: conn, err: err}
		}(i)
	}

	conns := make([]*websocket.Conn, count)
	for i := 0; i < count; i++ {
		select {
		case result := <-results:
			if result.err != nil {
				for _, conn := range conns {
					if conn != nil {
						_ = conn.Close()
					}
				}
				t.Fatalf("websocket dial %d: %v", result.index, result.err)
			}
			conns[result.index] = result.conn
		case <-time.After(20 * time.Second):
			t.Fatal("timed out establishing websocket connections")
		}
	}
	t.Cleanup(func() {
		for _, conn := range conns {
			if conn != nil {
				_ = conn.Close()
			}
		}
	})
	return conns
}

func makeWebsocketLoadPayload() []byte {
	prefix := []byte(`{"data":"`)
	suffix := []byte(`"}`)
	payload := make([]byte, 0, websocketLoadPayloadSize)
	payload = append(payload, prefix...)
	payload = append(payload, bytes.Repeat([]byte("x"), websocketLoadPayloadSize-len(prefix)-len(suffix))...)
	payload = append(payload, suffix...)
	return payload
}

// writePump batches queued messages separated by newlines. Count those messages
// instead of assuming that each WebSocket ReadMessage has only one JSON value.
func readWebsocketLoadMessages(conn *websocket.Conn, index, expected int, results chan<- websocketLoadResult) {
	count := 0
	totalBytes := 0
	for count < expected {
		if err := conn.SetReadDeadline(time.Now().Add(15 * time.Second)); err != nil {
			results <- websocketLoadResult{index: index, err: err}
			return
		}
		_, batch, err := conn.ReadMessage()
		if err != nil {
			results <- websocketLoadResult{index: index, messages: count, err: err}
			return
		}
		for _, message := range bytes.Split(batch, newline) {
			if len(message) == 0 {
				continue
			}
			count++
			totalBytes += len(message)
			if len(message) < websocketLoadPayloadSize {
				results <- websocketLoadResult{index: index, messages: count, err: fmt.Errorf("message %d has %d bytes, want at least %d", count, len(message), websocketLoadPayloadSize)}
				return
			}
		}
	}
	results <- websocketLoadResult{index: index, messages: count, bytes: totalBytes}
}
