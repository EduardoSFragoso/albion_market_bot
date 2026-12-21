package client

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/ao-data/albiondata-client/log"
	"github.com/nats-io/nats.go"
)

var natsURLUserinfoPattern = regexp.MustCompile(`(?i)([a-z][a-z0-9+.-]*://)[^\s]*@`)

// redactNATSURL remove todo o userinfo, inclusive usuário/token sem senha.
// URLs inválidas não podem ser devolvidas cruas para os logs.
func redactNATSURL(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return "<invalid NATS URL>"
	}
	parsed.User = nil
	return parsed.String()
}

// O erro do nats.go pode repetir a URL completa; redactir só o argumento do
// target não seria suficiente. A expressão também cobre URLs malformadas.
func redactNATSLogText(text string) string {
	return natsURLUserinfoPattern.ReplaceAllString(text, "$1")
}

func natsErrorMessage(err error, rawURL string) string {
	if err == nil {
		return ""
	}
	message := err.Error()
	if rawURL != "" {
		message = strings.ReplaceAll(message, rawURL, redactNATSURL(rawURL))
	}
	return redactNATSLogText(message)
}

func natsErrorf(format string, args ...interface{}) {
	log.Errorf("%s", redactNATSLogText(fmt.Sprintf(format, args...)))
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
