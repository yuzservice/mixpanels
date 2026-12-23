package panels

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type InboundInfo struct {
	ID       int    `json:"id"`
	Tag      string `json:"tag"`
	Protocol string `json:"protocol"`
	Port     int    `json:"port"`
	Remark   string `json:"remark"`
}

type CreateUserRequest struct {
	Username       string                 `json:"username"`
	DataLimitBytes int64                  `json:"data_limit_bytes"`
	ExpireAt       *time.Time             `json:"expire_at"`
	IPLimit        int                    `json:"ip_limit"`
	Enabled        bool                   `json:"enabled"`
	Note           string                 `json:"note"`
	InboundID      int                    `json:"inbound_id,omitempty"` // Used by 3x-ui
	PanelOptions   map[string]interface{} `json:"panel_options,omitempty"`
}

type UpdateUserRequest struct {
	RemoteUserID   string                 `json:"remote_user_id"`
	InboundID      int                    `json:"inbound_id,omitempty"`
	DataLimitBytes int64                  `json:"data_limit_bytes"`
	ExpireAt       *time.Time             `json:"expire_at"`
	IPLimit        int                    `json:"ip_limit"`
	Enabled        bool                   `json:"enabled"`
	Note           string                 `json:"note"`
	PanelOptions   map[string]interface{} `json:"panel_options,omitempty"`
}

type PanelUserResult struct {
	RemoteUserID string   `json:"remote_user_id"`
	InboundID    int      `json:"inbound_id"`
	UsedBytes    int64    `json:"used_bytes"`
	LimitBytes   int64    `json:"limit_bytes"`
	Status       string   `json:"status"`
	SubURL       string   `json:"sub_url"`
	Links        []string `json:"links,omitempty"`
}

// PanelProvider is the unified interface all V2Ray panel adapters must implement.
type PanelProvider interface {
	Type() string
	TestConnection(ctx context.Context) error
	ListInbounds(ctx context.Context) ([]InboundInfo, error)
	CreateUser(ctx context.Context, req CreateUserRequest) (*PanelUserResult, error)
	UpdateUser(ctx context.Context, req UpdateUserRequest) (*PanelUserResult, error)
	DeleteUser(ctx context.Context, remoteUserID string, inboundID int) error
	GetUser(ctx context.Context, remoteUserID string, inboundID int) (*PanelUserResult, error)
	ListAllUsers(ctx context.Context) ([]PanelUserResult, error)
	SetUserEnabled(ctx context.Context, remoteUserID string, inboundID int, enabled bool) error
	GetSubscriptionConfigs(ctx context.Context, subURL string, remoteUserID string) ([]string, error)
}

func ValidatePanelURL(rawURL string, allowPrivate bool) error {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return errors.New("invalid panel URL: must be http or https with a valid host")
	}
	if allowPrivate {
		return nil
	}
	host := u.Hostname()
	if strings.EqualFold(host, "localhost") {
		return errors.New("loopback panel URLs are blocked")
	}
	ips, err := net.LookupIP(host)
	if err == nil {
		for _, ip := range ips {
			if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
				return fmt.Errorf("private/internal IP %s is blocked (SSRF protection)", ip.String())
			}
		}
	}
	return nil
}

func newHTTPClient(insecureTLS bool) *http.Client {
	tr := &http.Transport{
		TLSClientConfig: &tls.Config{InsecureSkipVerify: insecureTLS}, //nolint:gosec
	}
	return &http.Client{
		Timeout:   20 * time.Second,
		Transport: tr,
	}
}

func fetchAndParseSubLinks(ctx context.Context, client *http.Client, fullURL string) ([]string, error) {
	if fullURL == "" {
		return nil, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fullURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "v2rayNG/1.8.5")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("sub fetch returned status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, err
	}
	return decodeConfigLines(string(body)), nil
}

func decodeConfigLines(raw string) []string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	// If it doesn't already look like proxy URIs or JSON, try base64 decoding.
	if !strings.Contains(trimmed, "://") && !strings.HasPrefix(trimmed, "[") && !strings.HasPrefix(trimmed, "{") {
		if dec, err := base64.StdEncoding.DecodeString(trimmed); err == nil {
			trimmed = string(dec)
		} else if dec, err := base64.RawStdEncoding.DecodeString(trimmed); err == nil {
			trimmed = string(dec)
		}
	}
	trimmed = strings.TrimSpace(trimmed)
	if strings.HasPrefix(trimmed, "[") {
		if uris := convertXrayJSONToURIs(trimmed); len(uris) > 0 {
			return uris
		}
	}
	var links []string
	for _, line := range strings.Split(trimmed, "\n") {
		line = strings.TrimSpace(line)
		if line != "" && !strings.HasPrefix(line, "#") {
			links = append(links, line)
		}
	}
	return links
}

func convertXrayJSONToURIs(raw string) []string {
	var profiles []struct {
		Remarks   string `json:"remarks"`
		Outbounds []struct {
			Protocol string `json:"protocol"`
			Tag      string `json:"tag"`
			Settings struct {
				Vnext []struct {
					Address string `json:"address"`
					Port    int    `json:"port"`
					Users   []struct {
						ID         string `json:"id"`
						Encryption string `json:"encryption"`
						Flow       string `json:"flow"`
					} `json:"users"`
				} `json:"vnext"`
				Servers []struct {
					Address  string `json:"address"`
					Port     int    `json:"port"`
					Password string `json:"password"`
					Method   string `json:"method"`
				} `json:"servers"`
			} `json:"settings"`
			StreamSettings struct {
				Network         string `json:"network"`
				Security        string `json:"security"`
				RealitySettings struct {
					ServerName  string `json:"serverName"`
					Fingerprint string `json:"fingerprint"`
					PublicKey   string `json:"publicKey"`
					ShortId     string `json:"shortId"`
					SpiderX     string `json:"spiderX"`
				} `json:"realitySettings"`
				TLSSettings struct {
					ServerName  string `json:"serverName"`
					Fingerprint string `json:"fingerprint"`
				} `json:"tlsSettings"`
				WSSettings struct {
					Path    string            `json:"path"`
					Host    string            `json:"host"`
					Headers map[string]string `json:"headers"`
				} `json:"wsSettings"`
				XHTTPSettings struct {
					Path string `json:"path"`
					Host string `json:"host"`
					Mode string `json:"mode"`
				} `json:"xhttpSettings"`
				GRPCSettings struct {
					ServiceName string `json:"serviceName"`
				} `json:"grpcSettings"`
			} `json:"streamSettings"`
		} `json:"outbounds"`
	}
	if err := json.Unmarshal([]byte(raw), &profiles); err != nil {
		return nil
	}

	var out []string
	for _, prof := range profiles {
		for _, ob := range prof.Outbounds {
			if ob.Tag != "proxy" && ob.Protocol != "vless" && ob.Protocol != "vmess" && ob.Protocol != "trojan" && ob.Protocol != "shadowsocks" {
				continue
			}
			remark := prof.Remarks
			if remark == "" {
				remark = ob.Protocol
			}

			switch ob.Protocol {
			case "vless":
				if len(ob.Settings.Vnext) == 0 || len(ob.Settings.Vnext[0].Users) == 0 {
					continue
				}
				vn := ob.Settings.Vnext[0]
				u := vn.Users[0]
				q := url.Values{}
				netType := ob.StreamSettings.Network
				if netType == "" {
					netType = "tcp"
				}
				sec := ob.StreamSettings.Security
				if sec == "" {
					sec = "none"
				}
				q.Set("type", netType)
				q.Set("security", sec)
				if u.Encryption != "" && u.Encryption != "none" {
					q.Set("encryption", u.Encryption)
				}
				if u.Flow != "" {
					q.Set("flow", u.Flow)
				}
				if sec == "reality" {
					r := ob.StreamSettings.RealitySettings
					if r.ServerName != "" {
						q.Set("sni", r.ServerName)
					}
					if r.Fingerprint != "" {
						q.Set("fp", r.Fingerprint)
					}
					if r.PublicKey != "" {
						q.Set("pbk", r.PublicKey)
					}
					if r.ShortId != "" {
						q.Set("sid", r.ShortId)
					}
					if r.SpiderX != "" {
						q.Set("spx", r.SpiderX)
					}
				} else if sec == "tls" {
					t := ob.StreamSettings.TLSSettings
					if t.ServerName != "" {
						q.Set("sni", t.ServerName)
					}
					if t.Fingerprint != "" {
						q.Set("fp", t.Fingerprint)
					}
				}
				switch netType {
				case "ws":
					if ob.StreamSettings.WSSettings.Path != "" {
						q.Set("path", ob.StreamSettings.WSSettings.Path)
					}
					wsHost := ob.StreamSettings.WSSettings.Host
					if wsHost == "" {
						wsHost = ob.StreamSettings.WSSettings.Headers["Host"]
					}
					if wsHost != "" {
						q.Set("host", wsHost)
					}
				case "xhttp":
					if ob.StreamSettings.XHTTPSettings.Path != "" {
						q.Set("path", ob.StreamSettings.XHTTPSettings.Path)
					}
					if ob.StreamSettings.XHTTPSettings.Host != "" {
						q.Set("host", ob.StreamSettings.XHTTPSettings.Host)
					}
					if ob.StreamSettings.XHTTPSettings.Mode != "" {
						q.Set("mode", ob.StreamSettings.XHTTPSettings.Mode)
					}
				case "grpc":
					if ob.StreamSettings.GRPCSettings.ServiceName != "" {
						q.Set("serviceName", ob.StreamSettings.GRPCSettings.ServiceName)
					}
				}
				out = append(out, fmt.Sprintf("vless://%s@%s:%d?%s#%s", url.PathEscape(u.ID), vn.Address, vn.Port, q.Encode(), url.PathEscape(remark)))

			case "shadowsocks":
				if len(ob.Settings.Servers) == 0 {
					continue
				}
				srv := ob.Settings.Servers[0]
				cred := base64.StdEncoding.EncodeToString([]byte(srv.Method + ":" + srv.Password))
				out = append(out, fmt.Sprintf("ss://%s@%s:%d#%s", cred, srv.Address, srv.Port, url.PathEscape(remark)))

			case "trojan":
				if len(ob.Settings.Servers) == 0 {
					continue
				}
				srv := ob.Settings.Servers[0]
				q := url.Values{}
				if ob.StreamSettings.Network != "" {
					q.Set("type", ob.StreamSettings.Network)
				}
				if ob.StreamSettings.Security != "" {
					q.Set("security", ob.StreamSettings.Security)
				}
				if ob.StreamSettings.TLSSettings.ServerName != "" {
					q.Set("sni", ob.StreamSettings.TLSSettings.ServerName)
				}
				out = append(out, fmt.Sprintf("trojan://%s@%s:%d?%s#%s", url.PathEscape(srv.Password), srv.Address, srv.Port, q.Encode(), url.PathEscape(remark)))
			}
		}
	}
	return out
}
