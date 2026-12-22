package client

import (
	"bytes"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/sirupsen/logrus"
)

func allowWebsocketTestHosts(t *testing.T) {
	t.Helper()
	previous := ConfigGlobal.AllowedWSHosts
	ConfigGlobal.AllowedWSHosts = []string{"localhost", "127.0.0.1"}
	t.Cleanup(func() { ConfigGlobal.AllowedWSHosts = previous })
}

// startTestWebsocketServer registers the expected clients before starting the
// production hub loop. This makes the first broadcast deterministic without
// sleeps or access to the hub's map from another goroutine.
func startTestWebsocketServer(t *testing.T, expectedClients int) (*wsHTTPServer, *WSHub, <-chan struct{}) {
	t.Helper()
	hub := newHub()
	ready := make(chan struct{})
	go func() {
		for i := 0; i < expectedClients; i++ {
			client := <-hub.register
			hub.clients[client] = true
		}
		close(ready)
		hub.run()
	}()

	server, err := startHTTPServer("127.0.0.1:0", hub)
	if err != nil {
		t.Fatalf("startHTTPServer: %v", err)
	}
	t.Cleanup(func() { _ = server.Close() })
	return server, hub, ready
}

func waitForWebsocketClients(t *testing.T, ready <-chan struct{}) {
	t.Helper()
	select {
	case <-ready:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for websocket clients to register")
	}
}

func useWebsocketTestHub(t *testing.T, hub *WSHub) {
	t.Helper()
	previous := wsHub
	wsHub = hub
	t.Cleanup(func() { wsHub = previous })
}

func dialTestWebsocket(server *wsHTTPServer, origin string) (*websocket.Conn, *http.Response, error) {
	header := make(http.Header)
	if origin != "" {
		header.Set("Origin", origin)
	}
	dialer := websocket.Dialer{HandshakeTimeout: 2 * time.Second}
	return dialer.Dial("ws://"+server.listener.Addr().String()+"/ws", header)
}

func TestWebsocketServerBroadcastAndOriginHandshake(t *testing.T) {
	allowWebsocketTestHosts(t)
	server, hub, ready := startTestWebsocketServer(t, 1)
	useWebsocketTestHub(t, hub)

	conn, resp, err := dialTestWebsocket(server, "http://localhost")
	if err != nil {
		if resp != nil {
			t.Fatalf("allowed Origin was rejected with %s: %v", resp.Status, err)
		}
		t.Fatalf("allowed Origin could not connect: %v", err)
	}
	defer conn.Close()
	waitForWebsocketClients(t, ready)

	sent := make(chan struct{})
	go func() {
		sendMsgToWebSockets([]byte(`{"orders":[]}`), "test.topic")
		close(sent)
	}()
	select {
	case <-sent:
	case <-time.After(3 * time.Second):
		t.Fatal("broadcast blocked the application goroutine")
	}

	if err := conn.SetReadDeadline(time.Now().Add(3 * time.Second)); err != nil {
		t.Fatal(err)
	}
	_, message, err := conn.ReadMessage()
	if err != nil {
		t.Fatalf("read broadcast: %v", err)
	}
	want := `{"topic": "test.topic", "data": {"orders":[]}}`
	if string(message) != want {
		t.Fatalf("message = %s, want %s", message, want)
	}

	for _, origin := range []string{"http://evil.example", ""} {
		badConn, badResp, dialErr := dialTestWebsocket(server, origin)
		if badConn != nil {
			badConn.Close()
		}
		if dialErr == nil {
			t.Fatalf("Origin %q unexpectedly connected", origin)
		}
		if badResp == nil || badResp.StatusCode != http.StatusForbidden {
			t.Fatalf("Origin %q response = %v, want 403 (error %v)", origin, badResp, dialErr)
		}
		if badResp.Body != nil {
			_ = badResp.Body.Close()
		}
	}
}

func TestWebsocketReadLimitClosesOversizedClientMessage(t *testing.T) {
	allowWebsocketTestHosts(t)
	server, _, ready := startTestWebsocketServer(t, 1)
	conn, _, err := dialTestWebsocket(server, "http://localhost")
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	waitForWebsocketClients(t, ready)

	if err := conn.WriteMessage(websocket.TextMessage, bytes.Repeat([]byte("x"), maxMessageSize+1)); err != nil {
		t.Fatalf("write oversized message: %v", err)
	}
	if err := conn.SetReadDeadline(time.Now().Add(3 * time.Second)); err != nil {
		t.Fatal(err)
	}
	_, _, err = conn.ReadMessage()
	if err == nil {
		t.Fatal("oversized client message was accepted")
	}
	if netErr, ok := err.(net.Error); ok && netErr.Timeout() {
		t.Fatal("connection stayed open; the server read limit was not enforced")
	}
}

func TestWebsocketServerConfigurationAndLoopback(t *testing.T) {
	server, err := startHTTPServer("127.0.0.1:0", newHub())
	if err != nil {
		t.Fatalf("startHTTPServer: %v", err)
	}
	defer server.Close()

	if server.server.Handler == http.DefaultServeMux {
		t.Fatal("websocket server uses http.DefaultServeMux")
	}
	if _, ok := server.server.Handler.(*http.ServeMux); !ok {
		t.Fatalf("handler type = %T, want a private *http.ServeMux", server.server.Handler)
	}
	if server.server.ReadHeaderTimeout != websocketReadHeaderTimeout || server.server.ReadHeaderTimeout <= 0 {
		t.Fatalf("ReadHeaderTimeout = %v, want %v", server.server.ReadHeaderTimeout, websocketReadHeaderTimeout)
	}
	if server.server.IdleTimeout <= 0 {
		t.Fatal("IdleTimeout was not configured")
	}
	if server.server.MaxHeaderBytes <= 0 {
		t.Fatal("MaxHeaderBytes was not configured")
	}

	host, _, err := net.SplitHostPort(server.listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
		t.Fatalf("listener address = %s, want loopback", server.listener.Addr())
	}

	host, port, err := net.SplitHostPort(websocketListenAddr)
	if err != nil {
		t.Fatal(err)
	}
	if port != "8099" {
		t.Fatalf("default websocket port = %s, want 8099", port)
	}
	if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
		t.Fatalf("default websocket address = %q, want loopback", websocketListenAddr)
	}
}

func TestWebsocketRejectsNonLoopbackAddress(t *testing.T) {
	server, err := startHTTPServer("0.0.0.0:0", newHub())
	if err == nil {
		if server != nil {
			_ = server.Close()
		}
		t.Fatal("non-loopback websocket address was accepted")
	}
}

func TestWebsocketPortOccupiedReturnsError(t *testing.T) {
	occupied, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Skipf("could not occupy an ephemeral port: %v", err)
	}
	defer occupied.Close()

	var server *wsHTTPServer
	var startErr error
	var recovered any
	func() {
		defer func() { recovered = recover() }()
		server, startErr = startHTTPServer(occupied.Addr().String(), newHub())
	}()
	if recovered != nil {
		t.Fatalf("startHTTPServer panicked for an occupied port: %v", recovered)
	}
	if startErr == nil {
		if server != nil {
			_ = server.Close()
		}
		t.Fatal("startHTTPServer returned nil error for an occupied port")
	}
}

func TestCreateDispatcherPortFailureDisablesWebsockets(t *testing.T) {
	occupied, err := net.Listen("tcp", websocketListenAddr)
	if err != nil {
		t.Skipf("could not occupy the default websocket port: %v", err)
	}
	defer occupied.Close()

	previousEnabled := ConfigGlobal.EnableWebsockets
	previousHub := wsHub
	previousDispatcher := dis
	ConfigGlobal.EnableWebsockets = true
	t.Cleanup(func() {
		ConfigGlobal.EnableWebsockets = previousEnabled
		wsHub = previousHub
		dis = previousDispatcher
	})

	logger := logrus.StandardLogger()
	previousOutput := logger.Out
	previousLevel := logger.Level
	var logs bytes.Buffer
	logger.SetOutput(&logs)
	logger.SetLevel(logrus.ErrorLevel)
	t.Cleanup(func() {
		logger.SetOutput(previousOutput)
		logger.SetLevel(previousLevel)
	})

	var recovered any
	func() {
		defer func() { recovered = recover() }()
		createDispatcher()
	}()
	if recovered != nil {
		t.Fatalf("createDispatcher panicked for an occupied port: %v", recovered)
	}
	if ConfigGlobal.EnableWebsockets {
		t.Fatal("websocket remained enabled after the listen failure")
	}
	if !strings.Contains(logs.String(), "WebSocket server failed") {
		t.Fatalf("listen failure was not logged: %s", logs.String())
	}
}

func TestWebsocketHubDropsSlowClientWithoutBlocking(t *testing.T) {
	hub := newHub()
	go hub.run()
	slow := &WSClient{hub: hub, send: make(chan []byte, 1)}
	fast := &WSClient{hub: hub, send: make(chan []byte, 1)}
	slow.send <- []byte("full")
	hub.register <- slow
	hub.register <- fast

	broadcastDone := make(chan struct{})
	go func() {
		hub.broadcast <- []byte("next")
		close(broadcastDone)
	}()
	select {
	case <-broadcastDone:
	case <-time.After(time.Second):
		t.Fatal("a full slow-client queue blocked the hub")
	}

	select {
	case message := <-fast.send:
		if string(message) != "next" {
			t.Fatalf("fast client message = %q, want next", message)
		}
	case <-time.After(time.Second):
		t.Fatal("fast client did not receive the broadcast")
	}
}

func TestWebsocketLoopbackRejectsNonLoopbackInterface(t *testing.T) {
	server, err := startHTTPServer("127.0.0.1:0", newHub())
	if err != nil {
		t.Fatalf("startHTTPServer: %v", err)
	}
	defer server.Close()

	_, port, err := net.SplitHostPort(server.listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	addresses, err := net.InterfaceAddrs()
	if err != nil {
		t.Skipf("could not enumerate interface addresses: %v", err)
	}
	var nonLoopback net.IP
	for _, address := range addresses {
		var ip net.IP
		switch value := address.(type) {
		case *net.IPNet:
			ip = value.IP
		case *net.IPAddr:
			ip = value.IP
		}
		if ip != nil && ip.To4() != nil && !ip.IsLoopback() && ip.IsGlobalUnicast() {
			nonLoopback = ip
			break
		}
	}
	if nonLoopback == nil {
		t.Skip("no non-loopback IPv4 address is available")
	}

	conn, err := net.DialTimeout("tcp", net.JoinHostPort(nonLoopback.String(), port), 750*time.Millisecond)
	if err == nil {
		conn.Close()
		t.Fatalf("websocket accepted a connection through non-loopback address %s", nonLoopback)
	}
}
