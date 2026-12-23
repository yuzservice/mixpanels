package panels

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"sync"

	"github.com/google/uuid"
)

type XUIAdapter struct {
	baseURL  string
	username string
	password string
	token    string
	client   *http.Client
	mu       sync.Mutex
	loggedIn bool
}

func NewXUIAdapter(baseURL, username, password, token string, insecureTLS bool) *XUIAdapter {
	jar, _ := cookiejar.New(nil)
	c := newHTTPClient(insecureTLS)
	c.Jar = jar
	return &XUIAdapter{
		baseURL:  normalizeXUIBaseURL(baseURL),
		username: username,
		password: password,
		token:    strings.TrimSpace(token),
		client:   c,
	}
}

func normalizeXUIBaseURL(raw string) string {
	u := strings.TrimRight(strings.TrimSpace(raw), "/")
	for _, suffix := range []string{"/panel/api-docs", "/panel/inbounds", "/panel/settings", "/panel/api", "/panel"} {
		if strings.HasSuffix(u, suffix) {
			u = strings.TrimSuffix(u, suffix)
			break
		}
	}
	return strings.TrimRight(u, "/")
}

func (x *XUIAdapter) Type() string { return "3x-ui" }

func (x *XUIAdapter) login(ctx context.Context) error {
	x.mu.Lock()
	defer x.mu.Unlock()

	payload, _ := json.Marshal(map[string]string{
		"username": x.username,
		"password": x.password,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, x.baseURL+"/login", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := x.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	var res struct {
		Success bool   `json:"success"`
		Msg     string `json:"msg"`
	}
	if err := json.Unmarshal(body, &res); err != nil {
		return fmt.Errorf("3x-ui login decode error (status %d): %w", resp.StatusCode, err)
	}
	if !res.Success {
		return fmt.Errorf("3x-ui login failed: %s", res.Msg)
	}
	x.loggedIn = true
	return nil
}

func (x *XUIAdapter) doJSON(ctx context.Context, method, path string, body any) ([]byte, error) {
	if x.token == "" && !x.loggedIn {
		if err := x.login(ctx); err != nil {
			return nil, err
		}
	}

	exec := func() ([]byte, int, error) {
		var r io.Reader
		if body != nil {
			b, err := json.Marshal(body)
			if err != nil {
				return nil, 0, err
			}
			r = bytes.NewReader(b)
		}
		req, err := http.NewRequestWithContext(ctx, method, x.baseURL+path, r)
		if err != nil {
			return nil, 0, err
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		if x.token != "" {
			req.Header.Set("Authorization", "Bearer "+x.token)
		}
		req.Header.Set("Accept", "application/json")
		resp, err := x.client.Do(req)
		if err != nil {
			return nil, 0, err
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		return b, resp.StatusCode, err
	}

	respBytes, status, err := exec()
	if err != nil {
		return nil, err
	}
	if x.token == "" && (status == http.StatusUnauthorized || status == http.StatusForbidden || strings.HasPrefix(strings.TrimSpace(string(respBytes)), "<")) {
		if err := x.login(ctx); err != nil {
			return nil, err
		}
		respBytes, status, err = exec()
		if err != nil {
			return nil, err
		}
	}
	if status >= 400 {
		return nil, fmt.Errorf("3x-ui API %s returned %d: %s", path, status, string(respBytes))
	}
	return respBytes, nil
}

func (x *XUIAdapter) TestConnection(ctx context.Context) error {
	_, err := x.ListInbounds(ctx)
	return err
}

func (x *XUIAdapter) ListInbounds(ctx context.Context) ([]InboundInfo, error) {
	data, err := x.doJSON(ctx, http.MethodGet, "/panel/api/inbounds/list", nil)
	if err != nil {
		return nil, err
	}
	var res struct {
		Success bool   `json:"success"`
		Msg     string `json:"msg"`
		Obj     []struct {
			ID       int    `json:"id"`
			Tag      string `json:"tag"`
			Protocol string `json:"protocol"`
			Port     int    `json:"port"`
			Remark   string `json:"remark"`
		} `json:"obj"`
	}
	if err := json.Unmarshal(data, &res); err != nil {
		return nil, err
	}
	if !res.Success {
		return nil, fmt.Errorf("3x-ui list inbounds: %s", res.Msg)
	}
	out := make([]InboundInfo, 0, len(res.Obj))
	for _, inb := range res.Obj {
		out = append(out, InboundInfo{
			ID:       inb.ID,
			Tag:      inb.Tag,
			Protocol: inb.Protocol,
			Port:     inb.Port,
			Remark:   inb.Remark,
		})
	}
	return out, nil
}

func (x *XUIAdapter) CreateUser(ctx context.Context, req CreateUserRequest) (*PanelUserResult, error) {
	inboundID := req.InboundID
	if inboundID == 0 {
		inbounds, err := x.ListInbounds(ctx)
		if err != nil || len(inbounds) == 0 {
			return nil, fmt.Errorf("no inbounds found on 3x-ui panel: %v", err)
		}
		inboundID = inbounds[0].ID
	}

	clientUUID := uuid.NewString()
	subID := strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
	var expiryMs int64
	if req.ExpireAt != nil {
		expiryMs = req.ExpireAt.UnixMilli()
	}

	flow := ""
	if req.PanelOptions != nil {
		if f, ok := req.PanelOptions["flow"].(string); ok {
			flow = f
		}
	}

	clientObj := map[string]any{
		"id":         clientUUID,
		"email":      req.Username,
		"limitIp":    req.IPLimit,
		"totalGB":    req.DataLimitBytes,
		"expiryTime": expiryMs,
		"enable":     req.Enabled,
		"tgId":       0,
		"subId":      subID,
		"flow":       flow,
		"comment":    req.Note,
	}
	settingsJSON, _ := json.Marshal(map[string]any{"clients": []any{clientObj}})
	payload := map[string]any{
		"id":       inboundID,
		"settings": string(settingsJSON),
	}

	respBytes, err := x.doJSON(ctx, http.MethodPost, "/panel/api/inbounds/addClient", payload)
	if err != nil && isHTTP404(err) {
		v3Payload := map[string]any{
			"inboundIds": []int{inboundID},
			"client":     clientObj,
		}
		respBytes, err = x.doJSON(ctx, http.MethodPost, "/panel/api/clients/add", v3Payload)
	}
	if err != nil {
		return nil, err
	}
	var res struct {
		Success bool   `json:"success"`
		Msg     string `json:"msg"`
	}
	if err := json.Unmarshal(respBytes, &res); err != nil {
		return nil, err
	}
	if !res.Success {
		return nil, fmt.Errorf("3x-ui addClient failed: %s", res.Msg)
	}

	// Store remoteID as "uuid|email" so we have both for update/delete and traffic lookup
	remoteID := clientUUID + "|" + req.Username
	subURL := x.buildSubURL(subID)

	return &PanelUserResult{
		RemoteUserID: remoteID,
		InboundID:    inboundID,
		LimitBytes:   req.DataLimitBytes,
		Status:       statusFromBool(req.Enabled),
		SubURL:       subURL,
	}, nil
}

func (x *XUIAdapter) UpdateUser(ctx context.Context, req UpdateUserRequest) (*PanelUserResult, error) {
	clientUUID, email := splitXUIID(req.RemoteUserID)
	var expiryMs int64
	if req.ExpireAt != nil {
		expiryMs = req.ExpireAt.UnixMilli()
	}
	clientObj := map[string]any{
		"id":         clientUUID,
		"email":      email,
		"limitIp":    req.IPLimit,
		"totalGB":    req.DataLimitBytes,
		"expiryTime": expiryMs,
		"enable":     req.Enabled,
		"comment":    req.Note,
	}
	settingsJSON, _ := json.Marshal(map[string]any{"clients": []any{clientObj}})
	payload := map[string]any{
		"id":       req.InboundID,
		"settings": string(settingsJSON),
	}

	respBytes, err := x.doJSON(ctx, http.MethodPost, "/panel/api/inbounds/updateClient/"+url.PathEscape(clientUUID), payload)
	if err != nil && isHTTP404(err) {
		respBytes, err = x.doJSON(ctx, http.MethodPost, "/panel/api/clients/update/"+url.PathEscape(email), clientObj)
	}
	if err != nil {
		return nil, err
	}
	var res struct {
		Success bool   `json:"success"`
		Msg     string `json:"msg"`
	}
	if err := json.Unmarshal(respBytes, &res); err != nil {
		return nil, err
	}
	if !res.Success {
		return nil, fmt.Errorf("3x-ui updateClient failed: %s", res.Msg)
	}
	return x.GetUser(ctx, req.RemoteUserID, req.InboundID)
}

func (x *XUIAdapter) DeleteUser(ctx context.Context, remoteUserID string, inboundID int) error {
	clientUUID, email := splitXUIID(remoteUserID)
	path := fmt.Sprintf("/panel/api/inbounds/%d/delClient/%s", inboundID, url.PathEscape(clientUUID))
	respBytes, err := x.doJSON(ctx, http.MethodPost, path, nil)
	if err != nil && isHTTP404(err) && email != "" {
		respBytes, err = x.doJSON(ctx, http.MethodPost, "/panel/api/clients/bulkDel", map[string]any{
			"emails":      []string{email},
			"keepTraffic": false,
		})
	}
	if err != nil {
		return err
	}
	var res struct {
		Success bool   `json:"success"`
		Msg     string `json:"msg"`
	}
	if err := json.Unmarshal(respBytes, &res); err == nil && !res.Success {
		return fmt.Errorf("3x-ui delClient failed: %s", res.Msg)
	}
	return nil
}

func (x *XUIAdapter) GetUser(ctx context.Context, remoteUserID string, inboundID int) (*PanelUserResult, error) {
	_, email := splitXUIID(remoteUserID)
	if email == "" {
		email = remoteUserID
	}
	respBytes, err := x.doJSON(ctx, http.MethodGet, "/panel/api/inbounds/getClientTraffics/"+url.PathEscape(email), nil)
	if err != nil && isHTTP404(err) {
		respBytes, err = x.doJSON(ctx, http.MethodGet, "/panel/api/clients/traffic/"+url.PathEscape(email), nil)
	}
	if err != nil {
		return nil, err
	}
	var res struct {
		Success bool   `json:"success"`
		Msg     string `json:"msg"`
		Obj     *struct {
			Up     int64 `json:"up"`
			Down   int64 `json:"down"`
			Total  int64 `json:"total"`
			Enable bool  `json:"enable"`
		} `json:"obj"`
	}
	if err := json.Unmarshal(respBytes, &res); err != nil {
		return nil, err
	}
	if !res.Success || res.Obj == nil {
		return nil, fmt.Errorf("3x-ui getClientTraffics failed: %s", res.Msg)
	}
	return &PanelUserResult{
		RemoteUserID: remoteUserID,
		InboundID:    inboundID,
		UsedBytes:    res.Obj.Up + res.Obj.Down,
		LimitBytes:   res.Obj.Total,
		Status:       statusFromBool(res.Obj.Enable),
	}, nil
}

// ListAllUsers fetches traffic for all clients across all inbounds in a single HTTP request.
func (x *XUIAdapter) ListAllUsers(ctx context.Context) ([]PanelUserResult, error) {
	data, err := x.doJSON(ctx, http.MethodGet, "/panel/api/inbounds/list", nil)
	if err != nil {
		return nil, err
	}
	var res struct {
		Success bool   `json:"success"`
		Msg     string `json:"msg"`
		Obj     []struct {
			ID          int `json:"id"`
			ClientStats []struct {
				Email  string `json:"email"`
				Up     int64  `json:"up"`
				Down   int64  `json:"down"`
				Total  int64  `json:"total"`
				Enable bool   `json:"enable"`
			} `json:"clientStats"`
		} `json:"obj"`
	}
	if err := json.Unmarshal(data, &res); err != nil {
		return nil, err
	}
	if !res.Success {
		return nil, fmt.Errorf("3x-ui list users: %s", res.Msg)
	}
	var out []PanelUserResult
	for _, inb := range res.Obj {
		for _, cs := range inb.ClientStats {
			if strings.TrimSpace(cs.Email) == "" {
				continue
			}
			out = append(out, PanelUserResult{
				RemoteUserID: cs.Email,
				InboundID:    inb.ID,
				UsedBytes:    cs.Up + cs.Down,
				LimitBytes:   cs.Total,
				Status:       statusFromBool(cs.Enable),
			})
		}
	}
	return out, nil
}

func (x *XUIAdapter) SetUserEnabled(ctx context.Context, remoteUserID string, inboundID int, enabled bool) error {
	cur, err := x.GetUser(ctx, remoteUserID, inboundID)
	if err != nil {
		return err
	}
	_, err = x.UpdateUser(ctx, UpdateUserRequest{
		RemoteUserID:   remoteUserID,
		InboundID:      inboundID,
		DataLimitBytes: cur.LimitBytes,
		Enabled:        enabled,
	})
	return err
}

func (x *XUIAdapter) GetSubscriptionConfigs(ctx context.Context, subURL string, remoteUserID string) ([]string, error) {
	if subURL != "" {
		if links, err := fetchAndParseSubLinks(ctx, x.client, subURL); err == nil && len(links) > 0 {
			return links, nil
		}
	}
	return x.buildConfigsFromInbounds(ctx, remoteUserID)
}

func unmarshalFlexJSON(raw json.RawMessage, dst any) {
	if len(raw) == 0 {
		return
	}
	// If it's a JSON string containing JSON, unquote first
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		_ = json.Unmarshal([]byte(s), dst)
		return
	}
	_ = json.Unmarshal(raw, dst)
}

func (x *XUIAdapter) buildConfigsFromInbounds(ctx context.Context, remoteUserID string) ([]string, error) {
	clientUUID, email := splitXUIID(remoteUserID)
	data, err := x.doJSON(ctx, http.MethodGet, "/panel/api/inbounds/list", nil)
	if err != nil {
		return nil, err
	}
	var res struct {
		Success bool `json:"success"`
		Obj     []struct {
			ID             int             `json:"id"`
			Port           int             `json:"port"`
			Protocol       string          `json:"protocol"`
			Remark         string          `json:"remark"`
			Settings       json.RawMessage `json:"settings"`
			StreamSettings json.RawMessage `json:"streamSettings"`
		} `json:"obj"`
	}
	if err := json.Unmarshal(data, &res); err != nil || !res.Success {
		return nil, fmt.Errorf("failed to parse 3x-ui inbounds: %s", string(data))
	}

	panelHost := ""
	if u, err := url.Parse(x.baseURL); err == nil {
		panelHost = u.Hostname()
	}

	var links []string
	for _, inb := range res.Obj {
		var settings struct {
			Clients []struct {
				ID       string `json:"id"`
				Password string `json:"password"`
				Email    string `json:"email"`
				Flow     string `json:"flow"`
			} `json:"clients"`
		}
		unmarshalFlexJSON(inb.Settings, &settings)

		var matchedID, matchedFlow string
		for _, c := range settings.Clients {
			if (clientUUID != "" && (c.ID == clientUUID || c.Password == clientUUID)) || (email != "" && c.Email == email) {
				matchedID = c.ID
				if matchedID == "" {
					matchedID = c.Password
				}
				matchedFlow = c.Flow
				break
			}
		}
		// In 3x-ui v3, /inbounds/list may omit clients; fallback to matching inbound or /inbounds/get/{id}
		if matchedID == "" {
			if detBytes, derr := x.doJSON(ctx, http.MethodGet, fmt.Sprintf("/panel/api/inbounds/get/%d", inb.ID), nil); derr == nil {
				var det struct {
					Success bool `json:"success"`
					Obj     struct {
						Settings json.RawMessage `json:"settings"`
					} `json:"obj"`
				}
				if json.Unmarshal(detBytes, &det) == nil && det.Success {
					unmarshalFlexJSON(det.Obj.Settings, &settings)
					for _, c := range settings.Clients {
						if (clientUUID != "" && (c.ID == clientUUID || c.Password == clientUUID)) || (email != "" && c.Email == email) {
							matchedID = c.ID
							if matchedID == "" {
								matchedID = c.Password
							}
							matchedFlow = c.Flow
							break
						}
					}
				}
			}
		}
		if matchedID == "" {
			continue
		}

		var stream struct {
			Network       string `json:"network"`
			Security      string `json:"security"`
			ExternalProxy []struct {
				Dest string `json:"dest"`
				Port int    `json:"port"`
			} `json:"externalProxy"`
			TLSSettings struct {
				ServerName string `json:"serverName"`
				Settings   struct {
					Fingerprint string `json:"fingerprint"`
				} `json:"settings"`
			} `json:"tlsSettings"`
			RealitySettings struct {
				ServerNames []string `json:"serverNames"`
				ShortIds    []string `json:"shortIds"`
				Settings    struct {
					PublicKey   string `json:"publicKey"`
					Fingerprint string `json:"fingerprint"`
					SpiderX     string `json:"spiderX"`
				} `json:"settings"`
			} `json:"realitySettings"`
			WSSettings struct {
				Path    string            `json:"path"`
				Headers map[string]string `json:"headers"`
				Host    string            `json:"host"`
			} `json:"wsSettings"`
			GRPCSettings struct {
				ServiceName string `json:"serviceName"`
			} `json:"grpcSettings"`
			HTTPUpgradeSettings struct {
				Path string `json:"path"`
				Host string `json:"host"`
			} `json:"httpupgradeSettings"`
		}
		unmarshalFlexJSON(inb.StreamSettings, &stream)

		host := panelHost
		port := inb.Port
		if len(stream.ExternalProxy) > 0 && stream.ExternalProxy[0].Dest != "" {
			host = stream.ExternalProxy[0].Dest
			if stream.ExternalProxy[0].Port > 0 {
				port = stream.ExternalProxy[0].Port
			}
		}
		netType := stream.Network
		if netType == "" {
			netType = "tcp"
		}
		sec := stream.Security
		if sec == "" {
			sec = "none"
		}
		tag := inb.Remark
		if tag == "" {
			tag = fmt.Sprintf("%s-%d", inb.Protocol, port)
		}
		if email != "" {
			tag = tag + "-" + email
		}

		switch strings.ToLower(inb.Protocol) {
		case "vless", "trojan":
			q := url.Values{}
			q.Set("type", netType)
			q.Set("security", sec)
			if matchedFlow != "" {
				q.Set("flow", matchedFlow)
			}
			if sec == "tls" {
				if stream.TLSSettings.ServerName != "" {
					q.Set("sni", stream.TLSSettings.ServerName)
				}
				if stream.TLSSettings.Settings.Fingerprint != "" {
					q.Set("fp", stream.TLSSettings.Settings.Fingerprint)
				}
			} else if sec == "reality" {
				if len(stream.RealitySettings.ServerNames) > 0 {
					q.Set("sni", stream.RealitySettings.ServerNames[0])
				}
				if stream.RealitySettings.Settings.PublicKey != "" {
					q.Set("pbk", stream.RealitySettings.Settings.PublicKey)
				}
				if len(stream.RealitySettings.ShortIds) > 0 {
					q.Set("sid", stream.RealitySettings.ShortIds[0])
				}
				if stream.RealitySettings.Settings.Fingerprint != "" {
					q.Set("fp", stream.RealitySettings.Settings.Fingerprint)
				}
				if stream.RealitySettings.Settings.SpiderX != "" {
					q.Set("spx", stream.RealitySettings.Settings.SpiderX)
				}
			}
			switch netType {
			case "ws":
				if stream.WSSettings.Path != "" {
					q.Set("path", stream.WSSettings.Path)
				}
				wsHost := stream.WSSettings.Host
				if wsHost == "" {
					wsHost = stream.WSSettings.Headers["Host"]
				}
				if wsHost != "" {
					q.Set("host", wsHost)
				}
			case "httpupgrade":
				if stream.HTTPUpgradeSettings.Path != "" {
					q.Set("path", stream.HTTPUpgradeSettings.Path)
				}
				if stream.HTTPUpgradeSettings.Host != "" {
					q.Set("host", stream.HTTPUpgradeSettings.Host)
				}
			case "grpc":
				if stream.GRPCSettings.ServiceName != "" {
					q.Set("serviceName", stream.GRPCSettings.ServiceName)
				}
			}
			uri := fmt.Sprintf("%s://%s@%s:%d?%s#%s", strings.ToLower(inb.Protocol), url.PathEscape(matchedID), host, port, q.Encode(), url.PathEscape(tag))
			links = append(links, uri)

		case "vmess":
			vmessObj := map[string]any{
				"v":    "2",
				"ps":   tag,
				"add":  host,
				"port": port,
				"id":   matchedID,
				"aid":  0,
				"net":  netType,
				"type": "none",
				"tls":  sec,
				"path": stream.WSSettings.Path,
				"host": stream.WSSettings.Host,
				"sni":  stream.TLSSettings.ServerName,
			}
			vb, _ := json.Marshal(vmessObj)
			links = append(links, "vmess://"+base64.StdEncoding.EncodeToString(vb))
		}
	}
	return links, nil
}

func (x *XUIAdapter) buildSubURL(subID string) string {
	u, err := url.Parse(x.baseURL)
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%s://%s/sub/%s", u.Scheme, u.Host, subID)
}

func splitXUIID(remoteID string) (string, string) {
	parts := strings.SplitN(remoteID, "|", 2)
	if len(parts) == 2 {
		return parts[0], parts[1]
	}
	return remoteID, ""
}

func statusFromBool(enabled bool) string {
	if enabled {
		return "active"
	}
	return "disabled"
}

func isHTTP404(err error) bool {
	return err != nil && strings.Contains(err.Error(), "returned 404")
}
