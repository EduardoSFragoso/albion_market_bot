package client

import (
	"strings"
	"time"

	"github.com/ao-data/albiondata-client/log"
	"github.com/nats-io/nats.go"
)

const invalidNATSURL = "<invalid NATS URL>"

// redactNATSURL keeps the original invalid-URL marker for compatibility with
// the NATS uploader's logs; valid URLs use the shared redactor.
func redactNATSURL(raw string) string {
	redacted := redactTarget(raw)
	if strings.HasPrefix(redacted, invalidTargetPrefix) {
		return invalidNATSURL
	}
	return redacted
}

func redactNATSLogText(text string) string {
	return redactLogText(text)
}

// O erro do nats.go pode repetir a URL completa; redactir só o argumento do
// target não seria suficiente. A expressão também cobre URLs malformadas.
func natsErrorMessage(err error, rawURL string) string {
	if err == nil {
		return ""
	}
	redactedURL := ""
	if rawURL != "" {
		redactedURL = redactNATSURL(rawURL)
		if redactedURL == invalidNATSURL {
			// nats.go and net/url quote and escape malformed URLs in their
			// errors. Never return that raw text for an invalid target.
			return "invalid NATS URL"
		}
	}
	message := err.Error()
	if redactedURL != "" {
		message = strings.ReplaceAll(message, rawURL, redactedURL)
	}
	return redactNATSLogText(message)
}

func natsErrorf(format string, args ...interface{}) {
	log.Errorf(format, args...)
}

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
		natsErrorf("Error connecting to NATS ingest target %s: %s", redactNATSURL(url), natsErrorMessage(err, url))
	}

	return &natsUploader{
		url: url,
		nc:  nc,
	}
}

func (u *natsUploader) sendToIngest(body []byte, topic string, state *albionState, identifier string) {
	// not handling sending identifier since the official usage is with http_pow

	if u.nc == nil {
		natsErrorf("NATS ingest target %s has no connection; topic=%s bytes=%d", redactNATSURL(u.url), topic, len(body))
		return
	}
	if err := u.nc.Publish(topic, body); err != nil {
		natsErrorf("Error while sending ingest to NATS target %s (topic=%s bytes=%d): %s", redactNATSURL(u.url), topic, len(body), natsErrorMessage(err, u.url))
	}
}
