package client

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCheckWebsocketOriginTable(t *testing.T) {
	previousHosts := ConfigGlobal.AllowedWSHosts
	t.Cleanup(func() { ConfigGlobal.AllowedWSHosts = previousHosts })

	tests := []struct {
		name            string
		origin          string
		allowedWithList bool
	}{
		{name: "empty", origin: "", allowedWithList: false},
		{name: "null", origin: "null", allowedWithList: false},
		{name: "without scheme", origin: "foo", allowedWithList: false},
		{name: "scheme without host", origin: "http://", allowedWithList: false},
		{name: "localhost", origin: "http://localhost", allowedWithList: true},
		{name: "localhost with port", origin: "http://localhost:3000", allowedWithList: true},
		{name: "loopback IP with port", origin: "https://127.0.0.1:8443", allowedWithList: true},
		{name: "evil host", origin: "http://evil.example", allowedWithList: false},
		{name: "websocket scheme", origin: "ws://localhost", allowedWithList: false},
		{name: "host suffix attack", origin: "http://localhost.evil.example", allowedWithList: false},
		{name: "case insensitive host", origin: "http://LOCALHOST", allowedWithList: true},
		{name: "path is not an origin", origin: "http://localhost/path", allowedWithList: false},
		{name: "userinfo is not an origin", origin: "http://user@localhost", allowedWithList: false},
	}

	for _, withList := range []bool{false, true} {
		if withList {
			ConfigGlobal.AllowedWSHosts = []string{"localhost", "127.0.0.1"}
		} else {
			ConfigGlobal.AllowedWSHosts = nil
		}
		for _, tt := range tests {
			t.Run(fmt.Sprintf("%s/withList=%t", tt.name, withList), func(t *testing.T) {
				req := httptest.NewRequest(http.MethodGet, "http://localhost/ws", nil)
				if tt.origin != "" {
					req.Header.Set("Origin", tt.origin)
				}

				var got bool
				var recovered any
				func() {
					defer func() { recovered = recover() }()
					got = upgrader.CheckOrigin(req)
				}()
				if recovered != nil {
					t.Fatalf("CheckOrigin(%q) panicked: %v", tt.origin, recovered)
				}
				want := withList && tt.allowedWithList
				if got != want {
					t.Fatalf("CheckOrigin(%q) = %t with hosts %v, want %t", tt.origin, got, ConfigGlobal.AllowedWSHosts, want)
				}
			})
		}
	}
}
