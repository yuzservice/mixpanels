package service

import (
	"encoding/base64"
	"encoding/json"
	"net/url"
	"strings"
)

func stringSlicesEqual(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// replaceSubBaseURL swaps the scheme+host of origSubURL with newBaseURL while keeping its path and query.
func replaceSubBaseURL(origSubURL, newBaseURL string) string {
	origSubURL = strings.TrimSpace(origSubURL)
	newBaseURL = strings.TrimRight(strings.TrimSpace(newBaseURL), "/")
	if origSubURL == "" || newBaseURL == "" {
		return ""
	}
	if strings.HasPrefix(origSubURL, "/") {
		return newBaseURL + origSubURL
	}
	origU, err := url.Parse(origSubURL)
	if err != nil {
		return ""
	}
	baseU, err := url.Parse(newBaseURL)
	if err != nil || baseU.Scheme == "" || baseU.Host == "" {
		return ""
	}
	origU.Scheme = baseU.Scheme
	origU.Host = baseU.Host
	if baseU.Path != "" && baseU.Path != "/" && !strings.HasPrefix(origU.Path, baseU.Path) {
		origU.Path = strings.TrimRight(baseU.Path, "/") + "/" + strings.TrimLeft(origU.Path, "/")
	}
	return origU.String()
}

// personalizeOfflineLink adapts a template/cached VPN URI to a specific user when the origin panel is offline.
// For 3x-ui, remoteUserID is "<uuid>|<email>", so VLESS/Trojan/VMess credentials are swapped to the user's real UUID.
func personalizeOfflineLink(rawLink, panelType, remoteUserID, username string) string {
	link := strings.TrimSpace(rawLink)
	if link == "" {
		return ""
	}
	uuidPart := strings.TrimSpace(remoteUserID)
	if idx := strings.Index(uuidPart, "|"); idx > 0 {
		uuidPart = strings.TrimSpace(uuidPart[:idx])
	}
	if strings.Contains(link, "{UUID}") || strings.Contains(link, "{USERNAME}") {
		link = strings.NewReplacer("{UUID}", uuidPart, "{USERNAME}", username).Replace(link)
	}
	if panelType != "3x-ui" || uuidPart == "" {
		return link
	}

	lower := strings.ToLower(link)
	if strings.HasPrefix(lower, "vless://") || strings.HasPrefix(lower, "trojan://") {
		schemeEnd := strings.Index(link, "://") + 3
		atIdx := strings.Index(link[schemeEnd:], "@")
		if atIdx > 0 {
			return link[:schemeEnd] + uuidPart + link[schemeEnd+atIdx:]
		}
		return link
	}
	if strings.HasPrefix(lower, "vmess://") {
		payload := strings.TrimSpace(link[8:])
		if hashIdx := strings.Index(payload, "#"); hashIdx >= 0 {
			payload = payload[:hashIdx]
		}
		decoded, err := base64.StdEncoding.DecodeString(payload)
		if err != nil {
			decoded, err = base64.RawStdEncoding.DecodeString(payload)
		}
		if err != nil {
			return link
		}
		var obj map[string]any
		if json.Unmarshal(decoded, &obj) != nil || obj == nil {
			return link
		}
		obj["id"] = uuidPart
		if b, err := json.Marshal(obj); err == nil {
			return "vmess://" + base64.StdEncoding.EncodeToString(b)
		}
	}
	return link
}
