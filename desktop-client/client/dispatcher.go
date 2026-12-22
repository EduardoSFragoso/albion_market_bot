package client

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"sync"
	"time"

	"strings"

	"github.com/ao-data/albiondata-client/internal/dashboard"
	"github.com/ao-data/albiondata-client/internal/marketarchive"
	"github.com/ao-data/albiondata-client/internal/preferences"
	"github.com/ao-data/albiondata-client/lib"
	"github.com/ao-data/albiondata-client/log"
)

type dispatcher struct{}

var (
	wsHub *WSHub
	dis   *dispatcher

	// uploaderCacheMu guards uploaderCache.
	uploaderCacheMu sync.Mutex
	// uploaderCache holds one uploader per ingest target, reused across
	// every upload. Every market order, gold price, or mail upload calls
	// createUploaders, and building a fresh uploader per call used to open
	// a brand new, never-closed NATS connection (with its own internal
	// reconnect/buffering goroutines) or a fresh http.Transport whose idle
	// keep-alive connections were never reclaimed - both leaked memory
	// continuously, and far more sharply during network instability, when
	// abandoned NATS connections would sit retrying with buffered data.
	uploaderCache   = map[string]uploader{}
	marketArchiveMu sync.RWMutex
	marketArchive   *marketarchive.Store
	uploadPrefsMu   sync.RWMutex
	uploadPrefs     *preferences.Store
)

// SetMarketArchiveStore configures the local copy written alongside the
// public market-order upload.
func SetMarketArchiveStore(store *marketarchive.Store) {
	marketArchiveMu.Lock()
	marketArchive = store
	marketArchiveMu.Unlock()
}

// SetUploadPreferencesStore configures saved category choices for public AODP uploads.
func SetUploadPreferencesStore(store *preferences.Store) {
	uploadPrefsMu.Lock()
	uploadPrefs = store
	uploadPrefsMu.Unlock()
}

func currentUploadPreferences() preferences.UploadCategories {
	uploadPrefsMu.RLock()
	store := uploadPrefs
	uploadPrefsMu.RUnlock()
	if store == nil {
		return preferences.DefaultUploadCategories()
	}
	return store.Get()
}

func currentMarketArchiveStore() *marketarchive.Store {
	marketArchiveMu.RLock()
	defer marketArchiveMu.RUnlock()
	return marketArchive
}

func createDispatcher() {
	dis = &dispatcher{}

	if ConfigGlobal.EnableWebsockets {
		wsHub = newHub()
		go wsHub.run()
		if err := runHTTPServer(); err != nil {
			// A websocket failure must not take down packet capture or uploads.
			ConfigGlobal.EnableWebsockets = false
		}
	}
}

func createUploaders(targets []string) []uploader {
	uploaderCacheMu.Lock()
	defer uploaderCacheMu.Unlock()

	var uploaders []uploader
	for _, target := range targets {
		target = strings.TrimSpace(target)
		if target == "" {
			continue
		}
		if strings.EqualFold(target, "noop") {
			log.Infof("Ingest target %q is disabled (noop)", target)
			continue
		}

		if cached, ok := uploaderCache[target]; ok {
			uploaders = append(uploaders, cached)
			continue
		}

		var u uploader
		switch {
		case strings.HasPrefix(target, "https+pow://"), strings.HasPrefix(target, "http+pow://"):
			u = newHTTPUploaderPow(target)
		case strings.HasPrefix(target, "https://"), strings.HasPrefix(target, "http://"):
			u = newHTTPUploader(target)
		case strings.HasPrefix(target, "nats://"):
			u = newNATSUploader(target)
		default:
			log.Infof("An invalid ingest target was specified (length %d)", len(target))
			continue
		}

		uploaderCache[target] = u
		uploaders = append(uploaders, u)
	}

	return uploaders
}

func sendMsgToPublicUploaders(upload interface{}, topic string, state *albionState, identifier string, recordCount int) {
	data, err := json.Marshal(upload)
	if err != nil {
		log.Errorf("Error while marshalling payload for %v: %v", err, topic)
		return
	}
	if topic == lib.NatsMarketOrdersIngest {
		if archive := currentMarketArchiveStore(); archive != nil {
			serverID := 0
			if state != nil {
				serverID, _ = state.GetServer()
			}
			if err := archive.AppendPayload(data, serverName(serverID)); err != nil {
				log.Errorf("Could not save market orders to local archive; continuing with AODP upload: %v", err)
			}
		}
	}
	dashboard.RecordDataObserved(topic, int64(recordCount))
	if !publicTopicEnabled(topic, currentUploadPreferences()) {
		log.Infof("Skipped public upload for disabled category %s", topic)
		return
	}
	dashboard.IncrementCounterBy(topic, int64(recordCount))

	var PublicIngestBaseUrls = ConfigGlobal.PublicIngestBaseUrls
	// http+pow://albion-online-data.com is used as a magic placeholder for every realm there is
	if strings.Contains(ConfigGlobal.PublicIngestBaseUrls, "https+pow://albion-online-data.com") {
		// we replace the placeholder with the correct one based on the serverID from albionState
		PublicIngestBaseUrls = strings.Replace(PublicIngestBaseUrls, "https+pow://albion-online-data.com", state.AODataIngestBaseURL, -1)
	}

	var publicUploaders = createUploaders(strings.Split(PublicIngestBaseUrls, ","))
	var privateUploaders = createUploaders(strings.Split(ConfigGlobal.PrivateIngestBaseUrls, ","))

	sendMsgToUploaders(data, topic, publicUploaders, state, identifier)
	sendMsgToUploaders(data, topic, privateUploaders, state, identifier)

	// If websockets are enabled, send the data there too
	if ConfigGlobal.EnableWebsockets {
		sendMsgToWebSockets(data, topic)
	}
}

func publicTopicEnabled(topic string, prefs preferences.UploadCategories) bool {
	switch topic {
	case lib.NatsMarketOrdersIngest:
		return prefs.MarketOrders
	case lib.NatsMarketHistoriesIngest:
		return prefs.MarketHistories
	case lib.NatsGoldPricesIngest:
		return prefs.GoldPrices
	case lib.NatsMapDataIngest, lib.NatsFestivitiesIngest, lib.NatsBanditEvent:
		return prefs.WorldData
	default:
		return true
	}
}

func serverName(serverID int) string {
	switch serverID {
	case 1:
		return "West"
	case 2:
		return "East"
	case 3:
		return "Europe"
	default:
		return "Unknown"
	}
}

func sendMsgToPrivateUploaders(upload lib.PersonalizedUpload, topic string, state *albionState, identifier string) {
	if ConfigGlobal.DisableUpload {
		log.Info("Upload is disabled.")
		return
	}

	// TODO: Re-enable this when issue #14 is fixed
	// Will personalize with blanks for now in order to allow people to see the format
	// if state.CharacterName == "" || state.CharacterId == "" {
	// 	log.Error("The player name or id has not been set. Please restart the game and make sure the client is running.")
	// 	notification.Push("The player name or id has not been set. Please restart the game and make sure the client is running.")
	// 	return
	// }

	upload.Personalize(state.CharacterId, state.CharacterName)

	data, err := json.Marshal(upload)
	if err != nil {
		log.Errorf("Error while marshalling payload for %v: %v", err, topic)
		return
	}

	var privateUploaders = createUploaders(strings.Split(ConfigGlobal.PrivateIngestBaseUrls, ","))
	if len(privateUploaders) > 0 {
		sendMsgToUploaders(data, topic, privateUploaders, state, identifier)
	}

	// If websockets are enabled, send the data there too
	if ConfigGlobal.EnableWebsockets {
		sendMsgToWebSockets(data, topic)
	}
}

func sendMsgToUploaders(msg []byte, topic string, uploaders []uploader, state *albionState, identifier string) {
	if ConfigGlobal.DisableUpload {
		log.Info("Upload is disabled.")
		return
	}

	for _, u := range uploaders {
		u.sendToIngest(msg, topic, state, identifier)
	}
}

const (
	websocketListenAddr        = "127.0.0.1:8099"
	websocketReadHeaderTimeout = 5 * time.Second
	websocketIdleTimeout       = 60 * time.Second
	websocketMaxHeaderBytes    = 16 * 1024
)

type wsHTTPServer struct {
	server   *http.Server
	listener net.Listener
}

func (s *wsHTTPServer) Close() error {
	return s.server.Close()
}

func runHTTPServer() error {
	_, err := startHTTPServer(websocketListenAddr, wsHub)
	if err != nil {
		log.Errorf("WebSocket server failed: %v", err)
	}
	return err
}

// startHTTPServer binds before starting Serve so a busy port is returned to
// the caller instead of becoming a panic in a goroutine.
func startHTTPServer(addr string, hub *WSHub) (*wsHTTPServer, error) {
	if hub == nil {
		return nil, errors.New("websocket hub is nil")
	}

	listener, err := listenWebsocket(addr)
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		serveWs(hub, w, r)
	})
	server := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: websocketReadHeaderTimeout,
		IdleTimeout:       websocketIdleTimeout,
		MaxHeaderBytes:    websocketMaxHeaderBytes,
	}
	wsServer := &wsHTTPServer{server: server, listener: listener}

	go func() {
		// WebSocket connections are hijacked; their read/write deadlines live
		// in ws_client.go after the upgrade.
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Errorf("WebSocket server stopped: %v", err)
		}
	}()
	return wsServer, nil
}

func listenWebsocket(addr string) (net.Listener, error) {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, fmt.Errorf("invalid websocket listen address %q: %w", addr, err)
	}
	ip := net.ParseIP(host)
	if ip == nil || !ip.IsLoopback() {
		return nil, fmt.Errorf("websocket listen address %q is not loopback", addr)
	}

	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("listen websocket on %s: %w", addr, err)
	}
	return listener, nil
}

func sendMsgToWebSockets(msg []byte, topic string) {
	// TODO (gradius): send JSON data with topic string
	// TODO (gradius): this seems super hacky, and I'm sure there's a better way.
	var result string
	result = "{\"topic\": \"" + topic + "\", \"data\": " + string(msg) + "}"
	wsHub.broadcast <- []byte(result)
}
