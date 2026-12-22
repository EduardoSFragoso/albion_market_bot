package client

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

const invalidTargetPrefix = "<invalid URL length="

var sensitiveQueryKeys = map[string]struct{}{
	"token": {}, "key": {}, "secret": {}, "password": {}, "pass": {},
	"auth": {}, "sig": {}, "signature": {}, "apikey": {}, "api_key": {},
	"access_token": {}, "api-key": {}, "access-token": {},
	"client_secret": {}, "client-secret": {},
}

// logURLPattern matches a URL up to whitespace, quotes, angle brackets or a
// comma. Commas are excluded so a list of ingest targets is redacted item by
// item rather than as one URL with another target in its path.
var logURLPattern = regexp.MustCompile(`(?i)[a-z][a-z0-9+.-]*://[^\s<>"',]+`)

// These fallbacks cover URLs embedded in library error messages, including a
// nested URL in a query value. They are deliberately limited to URL authorities
// and sensitive query names; ordinary log text is left alone.
var logUserinfoPattern = regexp.MustCompile(`(?i)([a-z][a-z0-9+.-]*://)(?:\\.|[^/\s<>"'])*@`)
var logSensitiveQueryPattern = regexp.MustCompile(`(?i)([?&](?:token|key|secret|password|pass|auth|sig|signature|apikey|api_key|access_token|api-key|access-token|client_secret|client-secret)=)[^&\s<>"']*`)

func invalidTarget(raw string) string {
	return fmt.Sprintf("%s%d>", invalidTargetPrefix, len(raw))
}

func sensitiveQueryKey(key string) bool {
	_, ok := sensitiveQueryKeys[strings.ToLower(strings.TrimSpace(key))]
	return ok
}

// redactTarget removes userinfo and the values of sensitive query parameters
// from an absolute URL. A value that is not an absolute URL is represented only
// by its length, so malformed input is never returned verbatim to a log.
func redactTarget(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return invalidTarget(raw)
	}

	parsed.User = nil
	query, err := url.ParseQuery(parsed.RawQuery)
	if err != nil {
		return invalidTarget(raw)
	}
	for key, values := range query {
		if !sensitiveQueryKey(key) {
			continue
		}
		for i := range values {
			values[i] = "***"
		}
		query[key] = values
	}
	parsed.RawQuery = query.Encode()
	return parsed.String()
}

// redactTargetList redacts a comma-separated ingest-target setting without
// changing its separators or surrounding whitespace.
func redactTargetList(raw string) string {
	parts := strings.Split(raw, ",")
	for i, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed == "" {
			continue
		}
		parts[i] = strings.Replace(part, trimmed, redactTarget(trimmed), 1)
	}
	return strings.Join(parts, ",")
}

func redactURLCandidate(candidate string) string {
	suffix := ""
	for len(candidate) > 0 {
		last := candidate[len(candidate)-1]
		if !strings.ContainsRune(".,;)]}", rune(last)) {
			break
		}
		suffix = string(last) + suffix
		candidate = candidate[:len(candidate)-1]
	}
	return redactTarget(candidate) + suffix
}

// redactLogText redacts URLs embedded in an error or other log message. The
// fallbacks also cover malformed URLs and URLs nested in another URL's query.
func redactLogText(text string) string {
	// Redact authorities before splitting URL candidates at quotes. Library
	// errors escape embedded quotes, so the escaped-quote form must be consumed
	// as part of the userinfo rather than left as an unmatched suffix.
	redacted := logUserinfoPattern.ReplaceAllString(text, "$1")
	redacted = logURLPattern.ReplaceAllStringFunc(redacted, redactURLCandidate)
	redacted = logSensitiveQueryPattern.ReplaceAllString(redacted, "${1}***")
	return redacted
}

func redactError(err error) string {
	if err == nil {
		return ""
	}
	return redactLogText(err.Error())
}

// redactErrorForTarget fails closed when the configured target itself is not
// an absolute URL. Library errors quote and escape malformed URLs, so returning
// their text can otherwise leave credential suffixes outside the redacted part.
func redactErrorForTarget(err error, target string) string {
	if err == nil {
		return ""
	}
	if target != "" && strings.HasPrefix(redactTarget(target), invalidTargetPrefix) {
		return "invalid URL"
	}
	return redactError(err)
}
