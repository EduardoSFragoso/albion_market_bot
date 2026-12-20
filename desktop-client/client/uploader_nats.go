package client

import (
	"time"

	"github.com/ao-data/albiondata-client/log"
	"github.com/nats-io/nats.go"
)

type natsUploader struct {
	url string
	nc  *nats.Conn
}

// newNATSUploader creates a new NATS uploader
func newNATSUploader(url string) uploader {
	nc, err := nats.Connect(url,
		nats.Name("albiondata-client"),
		nats.RetryOnFailedConnect(true),
		nats.MaxReconnects(-1),
		nats.ReconnectWait(2*time.Second),
		nats.Timeout(2*time.Second),
	)
	if err != nil {
		log.Errorf("Error connecting to NATS ingest target %s: %v", url, err)
	}

	return &natsUploader{
		url: url,
		nc:  nc,
	}
}

func (u *natsUploader) sendToIngest(body []byte, topic string, state *albionState, identifier string) {
	// not handling sending identifier since the official usage is with http_pow

	if u.nc == nil {
		log.Errorf("NATS ingest target %s has no connection; topic=%s bytes=%d", u.url, topic, len(body))
		return
	}
	if err := u.nc.Publish(topic, body); err != nil {
		log.Errorf("Error while sending ingest to NATS target %s (topic=%s bytes=%d): %v", u.url, topic, len(body), err)
	}
}
