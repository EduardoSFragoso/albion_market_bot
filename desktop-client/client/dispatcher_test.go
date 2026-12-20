package client

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"sync"
	"testing"

	"github.com/ao-data/albiondata-client/internal/dashboard"
	"github.com/ao-data/albiondata-client/internal/marketarchive"
	"github.com/ao-data/albiondata-client/internal/preferences"
	"github.com/ao-data/albiondata-client/lib"
	"github.com/sirupsen/logrus"
)

func TestPublicUploadCategoriesAreAllSentByDefault(t *testing.T) {
	var mu sync.Mutex
	got := make(map[string]bool)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		got[r.URL.Path] = true
		mu.Unlock()
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	previousPublic := ConfigGlobal.PublicIngestBaseUrls
	previousPrivate := ConfigGlobal.PrivateIngestBaseUrls
	previousDisabled := ConfigGlobal.DisableUpload
	previousWebsockets := ConfigGlobal.EnableWebsockets
	ConfigGlobal.PublicIngestBaseUrls = server.URL
	ConfigGlobal.PrivateIngestBaseUrls = ""
	ConfigGlobal.DisableUpload = false
	ConfigGlobal.EnableWebsockets = false
	t.Cleanup(func() {
		ConfigGlobal.PublicIngestBaseUrls = previousPublic
		ConfigGlobal.PrivateIngestBaseUrls = previousPrivate
		ConfigGlobal.DisableUpload = previousDisabled
		ConfigGlobal.EnableWebsockets = previousWebsockets
	})

	topics := []string{
		lib.NatsMarketOrdersIngest,
		lib.NatsMarketHistoriesIngest,
		lib.NatsGoldPricesIngest,
		lib.NatsMapDataIngest,
		lib.NatsFestivitiesIngest,
		lib.NatsBanditEvent,
	}
	for _, topic := range topics {
		sendMsgToPublicUploaders(struct{}{}, topic, &albionState{AODataServerID: 1}, "test", 1)
	}

	mu.Lock()
	defer mu.Unlock()
	for _, topic := range topics {
		if !got["/"+topic] {
			t.Errorf("default behavior did not send topic %q", topic)
		}
	}
}

func TestDisabledMarketOrderUploadStillKeepsLocalArchive(t *testing.T) {
	requests := make(chan string, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests <- r.URL.Path
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	store, err := marketarchive.New(t.TempDir() + "/market-orders.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	previousArchive := currentMarketArchiveStore()
	SetMarketArchiveStore(store)
	t.Cleanup(func() { SetMarketArchiveStore(previousArchive) })

	prefs, err := preferences.Open(t.TempDir() + "/upload-preferences.json")
	if err != nil {
		t.Fatal(err)
	}
	wantPrefs := preferences.DefaultUploadCategories()
	wantPrefs.MarketOrders = false
	if err := prefs.Set(wantPrefs); err != nil {
		t.Fatal(err)
	}
	previousPrefs := currentUploadPreferencesStore()
	SetUploadPreferencesStore(prefs)
	t.Cleanup(func() { SetUploadPreferencesStore(previousPrefs) })

	previousPublic := ConfigGlobal.PublicIngestBaseUrls
	previousPrivate := ConfigGlobal.PrivateIngestBaseUrls
	previousDisabled := ConfigGlobal.DisableUpload
	previousWebsockets := ConfigGlobal.EnableWebsockets
	ConfigGlobal.PublicIngestBaseUrls = server.URL
	ConfigGlobal.PrivateIngestBaseUrls = ""
	ConfigGlobal.DisableUpload = false
	ConfigGlobal.EnableWebsockets = false
	t.Cleanup(func() {
		ConfigGlobal.PublicIngestBaseUrls = previousPublic
		ConfigGlobal.PrivateIngestBaseUrls = previousPrivate
		ConfigGlobal.DisableUpload = previousDisabled
		ConfigGlobal.EnableWebsockets = previousWebsockets
	})

	upload := lib.MarketUpload{Orders: []*lib.MarketOrder{{ItemID: "T4_BAG", LocationID: "1001", AuctionType: "offer", Price: 1200, Amount: 1}}}
	beforeOrders := dashboard.GetUploadCounts()[lib.NatsMarketOrdersIngest]
	sendMsgToPublicUploaders(upload, lib.NatsMarketOrdersIngest, &albionState{AODataServerID: 1}, "disabled-test", 1)
	result, err := store.Query("T4_BAG", "1001", "West", 10)
	if err != nil {
		t.Fatal(err)
	}
	if result.Total != 1 {
		t.Fatalf("local archive has %d orders, want 1 with market upload disabled", result.Total)
	}
	if after := dashboard.GetUploadCounts()[lib.NatsMarketOrdersIngest]; after != beforeOrders {
		t.Fatalf("disabled market upload counter = %d, want unchanged %d", after, beforeOrders)
	}
	select {
	case path := <-requests:
		t.Fatalf("disabled market order category was uploaded to %s", path)
	default:
	}

	sendMsgToPublicUploaders(struct{}{}, lib.NatsGoldPricesIngest, &albionState{AODataServerID: 1}, "enabled-test", 1)
	select {
	case path := <-requests:
		if path != "/"+lib.NatsGoldPricesIngest {
			t.Fatalf("enabled gold category uploaded to %s", path)
		}
	default:
		t.Fatal("enabled gold category was not uploaded")
	}
}

func currentUploadPreferencesStore() *preferences.Store {
	uploadPrefsMu.RLock()
	defer uploadPrefsMu.RUnlock()
	return uploadPrefs
}

// TestCreateUploaders_ReusesUploaderForSameTarget guards against the
// memory leak where every upload call constructed brand new uploaders
// (a fresh NATS connection that was never closed, a fresh http.Transport
// whose idle connections were never reclaimed) instead of reusing one
// per ingest target.
func TestCreateUploaders_ReusesUploaderForSameTarget(t *testing.T) {
	target := "https://example.com/TestCreateUploaders_ReusesUploaderForSameTarget"

	first := createUploaders([]string{target})
	second := createUploaders([]string{target})

	if len(first) != 1 || len(second) != 1 {
		t.Fatalf("got %d and %d uploaders, want 1 and 1", len(first), len(second))
	}
	if first[0] != second[0] {
		t.Fatal("createUploaders returned a different uploader instance for the same target")
	}
}

func TestSendMsgToPublicUploaders_IncrementsCounterByRecordCount(t *testing.T) {
	// No configured ingest targets: createUploaders returns nothing for
	// both public and private, so this exercises the counter increment
	// without making any network calls.
	ConfigGlobal.PublicIngestBaseUrls = ""
	ConfigGlobal.PrivateIngestBaseUrls = ""

	before := dashboard.GetUploadCounts()["marketorders.ingest"]

	sendMsgToPublicUploaders(struct{}{}, lib.NatsMarketOrdersIngest, &albionState{}, "test-id", 50)

	after := dashboard.GetUploadCounts()["marketorders.ingest"]
	if after != before+50 {
		t.Fatalf("marketorders.ingest counter = %d, want %d", after, before+50)
	}
}

func TestSendMsgToPublicUploaders_ArchivesMarketOrders(t *testing.T) {
	store, err := marketarchive.New(t.TempDir() + "/market-orders.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	previousStore := currentMarketArchiveStore()
	SetMarketArchiveStore(store)
	t.Cleanup(func() { SetMarketArchiveStore(previousStore) })

	previousPublic := ConfigGlobal.PublicIngestBaseUrls
	previousPrivate := ConfigGlobal.PrivateIngestBaseUrls
	ConfigGlobal.PublicIngestBaseUrls = ""
	ConfigGlobal.PrivateIngestBaseUrls = ""
	t.Cleanup(func() {
		ConfigGlobal.PublicIngestBaseUrls = previousPublic
		ConfigGlobal.PrivateIngestBaseUrls = previousPrivate
	})

	upload := lib.MarketUpload{Orders: []*lib.MarketOrder{{
		ItemID:      "T4_BAG",
		LocationID:  "1001",
		AuctionType: "offer",
		Price:       1200,
		Amount:      4,
	}}}
	sendMsgToPublicUploaders(upload, lib.NatsMarketOrdersIngest, &albionState{AODataServerID: 1}, "test-id", 1)

	result, err := store.Query("T4_BAG", "1001", "West", 10)
	if err != nil {
		t.Fatal(err)
	}
	if result.Total != 1 || len(result.Orders) != 1 {
		t.Fatalf("local archive contains %d matches, want 1", result.Total)
	}
}

func resetUploaderCacheForTest(t *testing.T) {
	t.Helper()
	uploaderCacheMu.Lock()
	previous := uploaderCache
	uploaderCache = make(map[string]uploader)
	uploaderCacheMu.Unlock()
	t.Cleanup(func() {
		uploaderCacheMu.Lock()
		uploaderCache = previous
		uploaderCacheMu.Unlock()
	})
}

func uploaderCacheContainsExact(target string) bool {
	uploaderCacheMu.Lock()
	defer uploaderCacheMu.Unlock()
	_, ok := uploaderCache[target]
	return ok
}

func uploaderCacheContainsAnyForm(target string) bool {
	uploaderCacheMu.Lock()
	defer uploaderCacheMu.Unlock()
	if _, ok := uploaderCache[target]; ok {
		return true
	}
	_, ok := uploaderCache[strings.TrimSpace(target)]
	return ok
}

func closeUploaderForTest(u uploader) {
	if nats, ok := u.(*natsUploader); ok && nats.nc != nil {
		nats.nc.Close()
	}
}

func TestCreateUploadersTargetTable(t *testing.T) {
	resetUploaderCacheForTest(t)
	previousProcs := runtime.GOMAXPROCS(0)
	t.Cleanup(func() { runtime.GOMAXPROCS(previousProcs) })

	tests := []struct {
		name   string
		target string
		want   string
	}{
		{name: "empty", target: "", want: ""},
		{name: "spaces", target: "  ", want: ""},
		{name: "noop lowercase", target: "noop", want: ""},
		{name: "noop uppercase", target: "NOOP", want: ""},
		{name: "spaced pow target", target: " https+pow://x.example ", want: "pow"},
		{name: "default pow target", target: "https+pow://albion-online-data.com", want: "pow"},
		{name: "http pow target", target: "http+pow://h:1", want: "pow"},
		{name: "https target", target: "https://h", want: "http"},
		{name: "http target", target: "http://h", want: "http"},
		{name: "https scheme only", target: "https://", want: "http"},
		{name: "nats target", target: "nats://127.0.0.1:1", want: "nats"},
		{name: "nats short host", target: "nats://x", want: "nats"},
		{name: "short invalid", target: "abc", want: ""},
		{name: "pow without scheme separator", target: "http+pow", want: ""},
		{name: "pow with incomplete scheme", target: "https+pow:", want: ""},
		{name: "http without scheme separator", target: "http", want: ""},
		{name: "nats without scheme separator", target: "nats", want: ""},
		{name: "tls is not an accepted ingest scheme", target: "tls://h", want: ""},
		{name: "ftp is invalid", target: "ftp://h", want: ""},
		{name: "long invalid target", target: strings.Repeat("x", 100000), want: ""},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			var got []uploader
			var recovered any
			func() {
				defer func() { recovered = recover() }()
				got = createUploaders([]string{tt.target})
			}()
			if recovered != nil {
				t.Fatalf("createUploaders panicked for %q: %v", tt.target, recovered)
			}
			t.Cleanup(func() {
				for _, u := range got {
					closeUploaderForTest(u)
				}
			})

			if tt.want == "" {
				if len(got) != 0 {
					t.Fatalf("createUploaders returned %d uploaders for invalid target %q, want 0", len(got), tt.target)
				}
				if uploaderCacheContainsAnyForm(tt.target) {
					t.Fatalf("invalid target %q was cached", tt.target)
				}
				return
			}

			if len(got) != 1 {
				t.Fatalf("createUploaders returned %d uploaders for %q, want 1", len(got), tt.target)
			}
			switch tt.want {
			case "pow":
				if _, ok := got[0].(*httpUploaderPow); !ok {
					t.Fatalf("uploader type = %T, want *httpUploaderPow", got[0])
				}
			case "http":
				if _, ok := got[0].(*httpUploader); !ok {
					t.Fatalf("uploader type = %T, want *httpUploader", got[0])
				}
			case "nats":
				if _, ok := got[0].(*natsUploader); !ok {
					t.Fatalf("uploader type = %T, want *natsUploader", got[0])
				}
			}

			key := strings.TrimSpace(tt.target)
			if !uploaderCacheContainsExact(key) {
				t.Fatalf("valid target %q was not cached under its trimmed key %q", tt.target, key)
			}
			if key != tt.target && uploaderCacheContainsExact(tt.target) {
				t.Fatalf("valid target was cached under the untrimmed key %q", tt.target)
			}
			again := createUploaders([]string{tt.target})
			if len(again) != 1 || again[0] != got[0] {
				t.Fatal("createUploaders did not reuse the cached uploader for the same trimmed target")
			}
		})
	}
}

func TestCreateUploadersNoopLogsWithoutUploader(t *testing.T) {
	resetUploaderCacheForTest(t)
	logger := logrus.StandardLogger()
	previousOutput := logger.Out
	previousLevel := logger.Level
	var output bytes.Buffer
	logger.SetOutput(&output)
	logger.SetLevel(logrus.InfoLevel)
	t.Cleanup(func() {
		logger.SetOutput(previousOutput)
		logger.SetLevel(previousLevel)
	})

	if got := createUploaders([]string{"noop"}); len(got) != 0 {
		t.Fatalf("noop created %d uploaders, want 0", len(got))
	}
	if !strings.Contains(output.String(), "disabled (noop)") {
		t.Fatalf("noop did not emit the informative log: %s", output.String())
	}
}

func TestCreateUploadersPowSchemePrecedence(t *testing.T) {
	data, err := os.ReadFile("dispatcher.go")
	if err != nil {
		t.Fatalf("read dispatcher.go: %v", err)
	}
	contents := string(data)
	for _, pair := range [][2]string{{"https+pow://", "https://"}, {"http+pow://", "http://"}} {
		powCase := strings.Index(contents, `strings.HasPrefix(target, "`+pair[0]+`")`)
		httpCase := strings.Index(contents, `strings.HasPrefix(target, "`+pair[1]+`")`)
		if powCase < 0 || httpCase < 0 {
			t.Fatalf("could not find the %s and %s cases in dispatcher.go", pair[0], pair[1])
		}
		if powCase > httpCase {
			t.Fatalf("%s must be tested before %s", pair[0], pair[1])
		}
	}
}
