package client

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/sirupsen/logrus"
)

type fakeNATSMessage struct {
	subject string
	body    []byte
}

type fakeNATSServer struct {
	listener   net.Listener
	addr       string
	maxPayload int
	received   chan fakeNATSMessage

	mu        sync.Mutex
	conns     map[net.Conn]struct{}
	closed    bool
	wg        sync.WaitGroup
	closeOnce sync.Once
}

func newFakeNATSServer(t *testing.T, addr string, maxPayload int) *fakeNATSServer {
	t.Helper()
	if addr == "" {
		addr = "127.0.0.1:0"
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatalf("listen for fake NATS server: %v", err)
	}
	server := &fakeNATSServer{
		listener:   listener,
		addr:       listener.Addr().String(),
		maxPayload: maxPayload,
		received:   make(chan fakeNATSMessage, 128),
		conns:      make(map[net.Conn]struct{}),
	}
	server.wg.Add(1)
	go server.acceptLoop()
	t.Cleanup(server.close)
	return server
}

func (s *fakeNATSServer) acceptLoop() {
	defer s.wg.Done()
	for {
		conn, err := s.listener.Accept()
		if err != nil {
			return
		}
		s.mu.Lock()
		if s.closed {
			s.mu.Unlock()
			conn.Close()
			return
		}
		s.conns[conn] = struct{}{}
		s.wg.Add(1)
		s.mu.Unlock()
		go s.handleConn(conn)
	}
}

func (s *fakeNATSServer) handleConn(conn net.Conn) {
	defer s.wg.Done()
	defer func() {
		s.mu.Lock()
		delete(s.conns, conn)
		s.mu.Unlock()
		conn.Close()
	}()

	if _, err := fmt.Fprintf(conn, "INFO {\"max_payload\":%d}\r\n", s.maxPayload); err != nil {
		return
	}
	reader := bufio.NewReader(conn)
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimSpace(line)
		switch {
		case line == "PING":
			if _, err := io.WriteString(conn, "PONG\r\n"); err != nil {
				return
			}
		case strings.HasPrefix(line, "PUB "):
			fields := strings.Fields(line)
			if len(fields) < 3 {
				return
			}
			size, err := strconv.Atoi(fields[len(fields)-1])
			if err != nil || size < 0 {
				return
			}
			payload := make([]byte, size)
			if _, err := io.ReadFull(reader, payload); err != nil {
				return
			}
			var crlf [2]byte
			if _, err := io.ReadFull(reader, crlf[:]); err != nil {
				return
			}
			if string(crlf[:]) != "\r\n" {
				return
			}
			message := fakeNATSMessage{subject: fields[1], body: payload}
			select {
			case s.received <- message:
			default:
			}
		case strings.HasPrefix(line, "CONNECT "), line == "PONG",
			strings.HasPrefix(line, "SUB "), strings.HasPrefix(line, "UNSUB "):
			// The uploader only publishes; these handshake lines need no response.
		}
	}
}

func (s *fakeNATSServer) close() {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closed = true
		s.listener.Close()
		for conn := range s.conns {
			conn.Close()
		}
		s.mu.Unlock()
	})
	s.wg.Wait()
}

func waitFakeNATSMessage(t *testing.T, server *fakeNATSServer, timeout time.Duration) fakeNATSMessage {
	t.Helper()
	select {
	case message := <-server.received:
		return message
	case <-time.After(timeout):
		t.Fatal("timed out waiting for a message at the fake NATS server")
		return fakeNATSMessage{}
	}
}

func unusedTCPAddr(t *testing.T) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("reserve a TCP address: %v", err)
	}
	addr := listener.Addr().String()
	if err := listener.Close(); err != nil {
		t.Fatalf("release the reserved TCP address: %v", err)
	}
	return addr
}

type synchronizedLogBuffer struct {
	mu     sync.Mutex
	buffer bytes.Buffer
}

func (b *synchronizedLogBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.Write(p)
}

func (b *synchronizedLogBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.String()
}

func captureNATSLogs(t *testing.T) *synchronizedLogBuffer {
	t.Helper()
	logger := logrus.StandardLogger()
	previousOutput := logger.Out
	previousLevel := logger.Level
	buffer := &synchronizedLogBuffer{}
	logger.SetOutput(buffer)
	logger.SetLevel(logrus.ErrorLevel)
	t.Cleanup(func() {
		logger.SetOutput(previousOutput)
		logger.SetLevel(previousLevel)
	})
	return buffer
}

func TestNATSUploaderPublishsSmallBody(t *testing.T) {
	server := newFakeNATSServer(t, "", 1048576)
	u := newNATSUploader("nats://" + server.addr)
	t.Cleanup(func() { closeUploaderForTest(u) })

	body := []byte(`{"item":"T4_BAG"}`)
	const topic = "marketorders.ingest"
	u.sendToIngest(body, topic, nil, "")
	message := waitFakeNATSMessage(t, server, 2*time.Second)
	if message.subject != topic {
		t.Fatalf("subject = %q, want %q", message.subject, topic)
	}
	if !bytes.Equal(message.body, body) {
		t.Fatalf("body = %q, want %q", message.body, body)
	}
}

func TestNATSUploaderOversizedPayloadDoesNotStopNextSend(t *testing.T) {
	server := newFakeNATSServer(t, "", 1048576)
	u := newNATSUploader("nats://" + server.addr)
	t.Cleanup(func() { closeUploaderForTest(u) })
	logs := captureNATSLogs(t)

	largeBody := bytes.Repeat([]byte("x"), 2*1024*1024)
	u.sendToIngest(largeBody, "oversized.topic", nil, "")
	smallBody := []byte("small")
	u.sendToIngest(smallBody, "small.topic", nil, "")

	message := waitFakeNATSMessage(t, server, 2*time.Second)
	if message.subject != "small.topic" || !bytes.Equal(message.body, smallBody) {
		t.Fatalf("next message = %q %q, want small.topic %q", message.subject, message.body, smallBody)
	}
	output := logs.String()
	if !strings.Contains(output, "topic=oversized.topic") || !strings.Contains(output, "bytes=2097152") {
		t.Fatalf("oversized publish error does not include topic and body size: %s", output)
	}
	if !strings.Contains(output, "maximum payload exceeded") {
		t.Fatalf("oversized publish error = %s, want ErrMaxPayload", output)
	}
}

func TestNATSUploaderReconnectsAfterInitialFailure(t *testing.T) {
	addr := unusedTCPAddr(t)
	u := newNATSUploader("nats://" + addr)
	if u == nil {
		t.Fatal("newNATSUploader returned nil when the server was down")
	}
	t.Cleanup(func() { closeUploaderForTest(u) })

	body := []byte("after-reconnect")
	const topic = "reconnect.topic"
	// Publish while the initial connection is still retrying; nats.go buffers it.
	u.sendToIngest(body, topic, nil, "")
	server := newFakeNATSServer(t, addr, 1048576)
	message := waitFakeNATSMessage(t, server, 10*time.Second)
	if message.subject != topic || !bytes.Equal(message.body, body) {
		t.Fatalf("reconnected message = %q %q, want %q %q", message.subject, message.body, topic, body)
	}
}

func TestNATSUploaderConnectErrorIsLogged(t *testing.T) {
	logs := captureNATSLogs(t)
	u := newNATSUploader("nats://%")
	if u == nil {
		t.Fatal("newNATSUploader returned nil for a malformed URL")
	}
	t.Cleanup(func() { closeUploaderForTest(u) })
	u.sendToIngest([]byte("x"), "invalid-url.topic", nil, "")
	if !strings.Contains(logs.String(), "Error connecting to NATS ingest target") {
		t.Fatalf("Connect error was not logged: %s", logs.String())
	}
}

func TestCreateUploadersNATSConcurrency(t *testing.T) {
	server := newFakeNATSServer(t, "", 1048576)
	resetUploaderCacheForTest(t)
	target := "nats://" + server.addr

	const goroutines = 50
	results := make(chan []uploader, goroutines)
	var wg sync.WaitGroup
	wg.Add(goroutines)
	for i := 0; i < goroutines; i++ {
		go func() {
			defer wg.Done()
			results <- createUploaders([]string{target})
		}()
	}
	wg.Wait()
	close(results)

	var first uploader
	for got := range results {
		if len(got) != 1 {
			t.Fatalf("createUploaders returned %d uploaders, want 1", len(got))
		}
		if first == nil {
			first = got[0]
		} else if got[0] != first {
			t.Fatal("concurrent createUploaders calls returned different NATS uploaders")
		}
	}
	if first == nil {
		t.Fatal("no uploader was returned")
	}
	closeUploaderForTest(first)
}

func TestGoModUsesNATSGo(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "go.mod"))
	if err != nil {
		t.Fatalf("read go.mod: %v", err)
	}
	contents := string(data)
	for _, forbidden := range []string{"github.com/nats-io/go-nats", "github.com/nats-io/gnatsd"} {
		if strings.Contains(contents, forbidden) {
			t.Errorf("go.mod still contains %s", forbidden)
		}
	}
	if !strings.Contains(contents, "github.com/nats-io/nats.go") {
		t.Error("go.mod does not contain github.com/nats-io/nats.go")
	}
	foundGoDirective := false
	for _, line := range strings.Split(contents, "\n") {
		if strings.TrimSpace(line) == "go 1.27.5" {
			foundGoDirective = true
			break
		}
	}
	if !foundGoDirective {
		t.Error("go.mod go directive changed from 1.27.5")
	}
}

var natsCredentialTargets = []struct {
	name   string
	prefix string
}{
	{name: "password", prefix: "nats://user:password@"},
	{name: "token", prefix: "nats://token@"},
}

func assertNATSLogRedacted(t *testing.T, output, wantTarget string) {
	t.Helper()
	for _, secret := range []string{"user", "password", "token"} {
		if strings.Contains(output, secret) {
			t.Fatalf("log exposes NATS userinfo %q: %s", secret, output)
		}
	}
	if !strings.Contains(output, wantTarget) {
		t.Fatalf("log does not contain redacted target %q: %s", wantTarget, output)
	}
}

func TestNATSUploaderRedactsCredentialsInConnectError(t *testing.T) {
	for _, tt := range natsCredentialTargets {
		t.Run(tt.name, func(t *testing.T) {
			logs := captureNATSLogs(t)
			u := newNATSUploader(tt.prefix + "%")
			if u == nil {
				t.Fatal("newNATSUploader returned nil for a malformed URL")
			}
			t.Cleanup(func() { closeUploaderForTest(u) })
			assertNATSLogRedacted(t, logs.String(), "<invalid NATS URL>")
		})
	}
}

func TestNATSUploaderRedactsCredentialsWhenConnectionIsNil(t *testing.T) {
	for _, tt := range natsCredentialTargets {
		t.Run(tt.name, func(t *testing.T) {
			logs := captureNATSLogs(t)
			u := &natsUploader{url: tt.prefix + "127.0.0.1:4222"}
			u.sendToIngest([]byte("x"), "nilConnection.topic", nil, "")
			assertNATSLogRedacted(t, logs.String(), "nats://127.0.0.1:4222")
		})
	}
}

func TestNATSUploaderRedactsCredentialsInPublishError(t *testing.T) {
	for _, tt := range natsCredentialTargets {
		t.Run(tt.name, func(t *testing.T) {
			server := newFakeNATSServer(t, "", 1024)
			u := newNATSUploader("nats://" + server.addr).(*natsUploader)
			u.url = tt.prefix + server.addr
			t.Cleanup(func() { closeUploaderForTest(u) })
			logs := captureNATSLogs(t)

			u.sendToIngest(bytes.Repeat([]byte("x"), 2*1024*1024), "redacted.topic", nil, "")
			assertNATSLogRedacted(t, logs.String(), "nats://"+server.addr)
		})
	}
}
