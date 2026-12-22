package client

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	applog "github.com/ao-data/albiondata-client/log"
	"github.com/sirupsen/logrus"
)

type redactionLogBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (b *redactionLogBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.b.Write(p)
}

func (b *redactionLogBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.b.String()
}

func captureRedactionLogs(t *testing.T, level logrus.Level) *redactionLogBuffer {
	t.Helper()
	logger := logrus.StandardLogger()
	oldOutput, oldLevel := logger.Out, logger.Level
	buffer := &redactionLogBuffer{}
	logger.SetOutput(buffer)
	logger.SetLevel(level)
	t.Cleanup(func() {
		logger.SetOutput(oldOutput)
		logger.SetLevel(oldLevel)
	})
	return buffer
}

func assertNoLogSecrets(t *testing.T, output string, secrets ...string) {
	t.Helper()
	for _, secret := range secrets {
		if secret != "" && strings.Contains(output, secret) {
			t.Fatalf("log contains secret %q: %s", secret, output)
		}
	}
}

func TestRedactTargetTable(t *testing.T) {
	longPrefix := "https://user:password@h/x?token="
	longRaw := longPrefix + strings.Repeat("x", 100000-len(longPrefix))
	tests := []struct {
		name     string
		raw      string
		want     string
		invalid  bool
		secrets  []string
		wantHost string
		wantPath string
	}{
		{name: "NATS password", raw: "nats://user:pass@h:4222", want: "nats://h:4222", secrets: []string{"user", "pass"}, wantHost: "h:4222"},
		{name: "TLS userinfo", raw: "tls://u:p@h", want: "tls://h", secrets: []string{"u:p"}, wantHost: "h"},
		{name: "HTTPS query", raw: "https://u:p@h/x?token=abc&y=1", secrets: []string{"u:p", "abc"}, wantHost: "h", wantPath: "/x"},
		{name: "API key query", raw: "http://h/x?api_key=zzz", secrets: []string{"zzz"}, wantHost: "h", wantPath: "/x"},
		{name: "already clean", raw: "https://h/", want: "https://h/", wantHost: "h", wantPath: "/"},
		{name: "ordinary query", raw: "https://h/?foo=bar", want: "https://h/?foo=bar", wantHost: "h", wantPath: "/"},
		{name: "noop is not a URL", raw: "noop", invalid: true},
		{name: "malformed", raw: "::bad::", invalid: true},
		{name: "empty", raw: "", invalid: true},
		{name: "large URL", raw: longRaw, secrets: []string{"password", "xxxx"}, wantHost: "h", wantPath: "/x"},
		{name: "user without password", raw: "https://user@h/", want: "https://h/", secrets: []string{"user"}, wantHost: "h", wantPath: "/"},
		{name: "escaped password characters", raw: "https://user:p%40%3A%2F%25@h/x", want: "https://h/x", secrets: []string{"p%40%3A%2F%25"}, wantHost: "h", wantPath: "/x"},
		{name: "IPv6", raw: "https://u:p@[::1]:8443/x", want: "https://[::1]:8443/x", secrets: []string{"u:p"}, wantHost: "[::1]:8443", wantPath: "/x"},
		{name: "bad query escape", raw: "https://h/x?token=abc%", invalid: true, secrets: []string{"abc%"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := redactTarget(tt.raw)
			if tt.invalid {
				want := fmt.Sprintf("%s%d>", invalidTargetPrefix, len(tt.raw))
				if got != want {
					t.Fatalf("redactTarget() = %q, want %q", got, want)
				}
			} else {
				if tt.want != "" && got != tt.want {
					t.Fatalf("redactTarget() = %q, want %q", got, tt.want)
				}
				parsed, err := url.Parse(got)
				if err != nil {
					t.Fatalf("redacted URL does not parse: %v", err)
				}
				if parsed.User != nil {
					t.Fatalf("redacted URL retains userinfo: %q", got)
				}
				if tt.wantHost != "" && parsed.Host != tt.wantHost {
					t.Fatalf("host = %q, want %q", parsed.Host, tt.wantHost)
				}
				if tt.wantPath != "" && parsed.Path != tt.wantPath {
					t.Fatalf("path = %q, want %q", parsed.Path, tt.wantPath)
				}
				query, err := url.ParseQuery(parsed.RawQuery)
				if err != nil {
					t.Fatalf("redacted query does not parse: %v", err)
				}
				for key, values := range query {
					if sensitiveQueryKey(key) {
						for _, value := range values {
							if value != "***" {
								t.Fatalf("sensitive query %s was not masked: %q", key, value)
							}
						}
					}
				}
			}
			assertNoLogSecrets(t, got, tt.secrets...)
		})
	}
}

func TestRedactLogTextEmbeddedURL(t *testing.T) {
	input := `Post "http://u:p@127.0.0.1:1/x?token=abc/topic": dial tcp failed`
	got := redactLogText(input)
	assertNoLogSecrets(t, got, "u:p", "abc")
	if !strings.Contains(got, "127.0.0.1:1") || !strings.Contains(got, "token=") {
		t.Fatalf("redacted error lost useful target information: %s", got)
	}
}

func TestHTTPUploaderRedactsConnectionError(t *testing.T) {
	logs := captureRedactionLogs(t, logrus.ErrorLevel)
	addr := unusedTCPAddr(t)
	target := "http://ingestUser:ingestPassword@" + addr + "/x?token=ingestToken"
	newHTTPUploader(target).sendToIngest([]byte(`{"x":1}`), "topic", &albionState{}, "")
	output := logs.String()
	assertNoLogSecrets(t, output, "ingestUser", "ingestPassword", "ingestToken")
	if !strings.Contains(output, addr) || !strings.Contains(output, "token=") {
		t.Fatalf("HTTP error lost redacted target: %s", output)
	}
}

func TestHTTPUploaderRedactsSuccessTarget(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	logs := captureRedactionLogs(t, logrus.InfoLevel)
	target := strings.Replace(server.URL, "http://", "http://ingestUser:ingestPassword@", 1) + "/x?token=ingestToken"
	newHTTPUploader(target).sendToIngest([]byte(`{"x":1}`), "topic", &albionState{}, "")
	output := logs.String()
	assertNoLogSecrets(t, output, "ingestUser", "ingestPassword", "ingestToken")
	if !strings.Contains(output, "127.0.0.1") || !strings.Contains(output, "token=") {
		t.Fatalf("success log lost redacted target: %s", output)
	}
}

func TestNATSUploaderRedactsPublishErrorQuery(t *testing.T) {
	server := newFakeNATSServer(t, "", 1024)
	target := "nats://ingestUser:ingestPassword@" + server.addr + "?token=ingestToken"
	uploader := newNATSUploader(target).(*natsUploader)
	t.Cleanup(func() { closeUploaderForTest(uploader) })
	logs := captureRedactionLogs(t, logrus.ErrorLevel)
	uploader.sendToIngest(bytes.Repeat([]byte("x"), 2048), "topic", &albionState{}, "")
	output := logs.String()
	assertNoLogSecrets(t, output, "ingestUser", "ingestPassword", "ingestToken")
	if !strings.Contains(output, server.addr) || !strings.Contains(output, "token=") {
		t.Fatalf("NATS error lost redacted target: %s", output)
	}
}

func TestHTTPPowUploaderRedactsConnectionErrors(t *testing.T) {
	for _, test := range []struct {
		name string
		send func(*httpUploaderPow)
	}{
		{name: "challenge", send: func(u *httpUploaderPow) { u.getPow(&Pow{}) }},
		{name: "proof", send: func(u *httpUploaderPow) { u.uploadWithPow(Pow{}, "", []byte("body"), "topic", 1, "") }},
	} {
		t.Run(test.name, func(t *testing.T) {
			logs := captureRedactionLogs(t, logrus.ErrorLevel)
			addr := unusedTCPAddr(t)
			target := "http+pow://ingestUser:ingestPassword@" + addr + "/x?token=ingestToken"
			uploader := newHTTPUploaderPow(target).(*httpUploaderPow)
			test.send(uploader)
			output := logs.String()
			assertNoLogSecrets(t, output, "ingestUser", "ingestPassword", "ingestToken")
			if !strings.Contains(output, addr) {
				t.Fatalf("PoW error lost redacted target: %s", output)
			}
		})
	}
}

func TestRedactionLargeLogBatch(t *testing.T) {
	logs := captureRedactionLogs(t, logrus.ErrorLevel)
	const line = `upload http://ingestUser:ingestPassword@127.0.0.1:1/x?token=ingestToken failed`
	start := time.Now()
	for i := 0; i < 10000; i++ {
		applog.Errorf("batch %d: %s", i, redactLogText(line))
	}
	if elapsed := time.Since(start); elapsed > 5*time.Second {
		t.Fatalf("10,000 redacted log lines took %s", elapsed)
	}
	assertNoLogSecrets(t, logs.String(), "ingestUser", "ingestPassword", "ingestToken")
}

func TestRedactLogTextEscapedQuotedURL(t *testing.T) {
	input := `parse "nats://quotedUser:\"quotedSecret\"@": net/url: invalid userinfo`
	got := redactLogText(input)
	assertNoLogSecrets(t, got, "quotedUser", "quotedSecret")
}

func TestNATSUploaderRedactsQuotedMalformedConnectionError(t *testing.T) {
	tests := []struct {
		name   string
		target string
	}{
		{name: "double quotes", target: `nats://quotedUser:"quotedSecret"@`},
		{name: "escaped double quotes", target: `nats://quotedUser:\"quotedSecret\"@`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			logs := captureRedactionLogs(t, logrus.ErrorLevel)
			uploader := newNATSUploader(tt.target)
			if uploader != nil {
				t.Cleanup(func() { closeUploaderForTest(uploader) })
			}
			output := logs.String()
			assertNoLogSecrets(t, output, "quotedUser", "quotedSecret")
			if !strings.Contains(output, "Error connecting to NATS ingest target") {
				t.Fatalf("connection error was not logged: %s", output)
			}
		})
	}
}

func TestHTTPUploaderRedactsQuotedMalformedRequestError(t *testing.T) {
	logs := captureRedactionLogs(t, logrus.ErrorLevel)
	target := `http://quotedUser:"quotedSecret"@127.0.0.1:1/x?token=quotedToken`
	newHTTPUploader(target).sendToIngest([]byte("x"), "topic", &albionState{}, "")
	assertNoLogSecrets(t, logs.String(), "quotedUser", "quotedSecret", "quotedToken")
}
