package panels

import (
	"encoding/base64"
	"testing"
)

func TestDecodeConfigLines(t *testing.T) {
	raw := "vless://abc@1.2.3.4:443#Node1\nvmess://xyz#Node2\n"
	encoded := base64.StdEncoding.EncodeToString([]byte(raw))

	links := decodeConfigLines(encoded)
	if len(links) != 2 {
		t.Fatalf("expected 2 links, got %d", len(links))
	}
	if links[0] != "vless://abc@1.2.3.4:443#Node1" {
		t.Fatalf("unexpected first link: %s", links[0])
	}
}

func TestValidatePanelURL(t *testing.T) {
	if err := ValidatePanelURL("http://127.0.0.1:2053", false); err == nil {
		t.Fatal("expected loopback to be blocked when allowPrivate=false")
	}
	if err := ValidatePanelURL("http://127.0.0.1:2053", true); err != nil {
		t.Fatalf("expected loopback to be allowed when allowPrivate=true: %v", err)
	}
	if err := ValidatePanelURL("https://panel.example.com:8443", false); err != nil {
		t.Fatalf("unexpected error for public domain: %v", err)
	}
}

func TestNormalizeXUIBaseURL(t *testing.T) {
	got := normalizeXUIBaseURL("https://de.wolfdigital.site:2084/8ovXKB1vluD5nHUKj4/panel/api-docs")
	want := "https://de.wolfdigital.site:2084/8ovXKB1vluD5nHUKj4"
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}
