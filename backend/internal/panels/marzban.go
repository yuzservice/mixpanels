package panels

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
)

type MarzbanAdapter struct {
	baseURL  string
	username string
	password string
	token    string
	client   *http.Client
	mu       sync.Mutex
}

func NewMarzbanAdapter(baseURL, username, password, token string, insecureTLS bool) *MarzbanAdapter {
	return &MarzbanAdapter{
		baseURL:  strings.TrimRight(baseURL, "/"),
		username: username,
		password: password,
		token:    token,
		client:   newHTTPClient(insecureTLS),
	}
}

func (m *MarzbanAdapter) Type() string { return "marzban" }

func (m *MarzbanAdapter) authenticate(ctx context.Context) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.username == "" && m.token != "" {
		return nil
	}
	form := url.Values{}
	form.Set("username", m.username)
	form.Set("password", m.password)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.baseURL+"/api/admin/token", strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := m.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("marzban auth failed (%d): %s", resp.StatusCode, string(body))
	}
	var res struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(body, &res); err != nil || res.AccessToken == "" {
		return fmt.Errorf("marzban auth invalid token response")
	}
	m.token = res.AccessToken
	return nil
}

func (m *MarzbanAdapter) doJSON(ctx context.Context, method, path string, body any) ([]byte, error) {
	if m.token == "" {
		if err := m.authenticate(ctx); err != nil {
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
		req, err := http.NewRequestWithContext(ctx, method, m.baseURL+path, r)
		if err != nil {
			return nil, 0, err
		}
		req.Header.Set("Authorization", "Bearer "+m.token)
		req.Header.Set("Accept", "application/json")
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := m.client.Do(req)
		if err != nil {
			return nil, 0, err
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		return b, resp.StatusCode, err
	}

	b, status, err := exec()
	if err != nil {
		return nil, err
	}
	if status == http.StatusUnauthorized && m.username != "" {
		if err := m.authenticate(ctx); err != nil {
			return nil, err
		}
		b, status, err = exec()
		if err != nil {
			return nil, err
		}
	}
	if status >= 400 {
		return nil, fmt.Errorf("marzban API %s returned %d: %s", path, status, string(b))
	}
	return b, nil
}

func (m *MarzbanAdapter) TestConnection(ctx context.Context) error {
	_, err := m.ListInbounds(ctx)
	return err
}

func (m *MarzbanAdapter) ListInbounds(ctx context.Context) ([]InboundInfo, error) {
	b, err := m.doJSON(ctx, http.MethodGet, "/api/inbounds", nil)
	if err != nil {
		return nil, err
	}
	var raw map[string][]struct {
		Tag      string `json:"tag"`
		Protocol string `json:"protocol"`
		Port     int    `json:"port"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil, err
	}
	var out []InboundInfo
	idx := 1
	for proto, items := range raw {
		for _, item := range items {
			p := item.Protocol
			if p == "" {
				p = proto
			}
			out = append(out, InboundInfo{
				ID:       idx,
				Tag:      item.Tag,
				Protocol: p,
				Port:     item.Port,
				Remark:   item.Tag,
			})
			idx++
		}
	}
	return out, nil
}

func (m *MarzbanAdapter) CreateUser(ctx context.Context, req CreateUserRequest) (*PanelUserResult, error) {
	var expire int64
	if req.ExpireAt != nil {
		expire = req.ExpireAt.Unix()
	}
	status := "active"
	if !req.Enabled {
		status = "disabled"
	}

	proxies := map[string]any{"vless": map[string]any{}}
	if req.PanelOptions != nil {
		if p, ok := req.PanelOptions["proxies"].(map[string]any); ok {
			proxies = p
		}
	}

	payload := map[string]any{
		"username":                  req.Username,
		"proxies":                   proxies,
		"expire":                    expire,
		"data_limit":                req.DataLimitBytes,
		"data_limit_reset_strategy": "no_reset",
		"status":                    status,
		"note":                      req.Note,
	}
	if req.PanelOptions != nil {
		if inb, ok := req.PanelOptions["inbounds"]; ok {
			payload["inbounds"] = inb
		}
	}

	b, err := m.doJSON(ctx, http.MethodPost, "/api/user", payload)
	if err != nil {
		return nil, err
	}
	return m.parseUserResponse(b)
}

func (m *MarzbanAdapter) UpdateUser(ctx context.Context, req UpdateUserRequest) (*PanelUserResult, error) {
	var expire int64
	if req.ExpireAt != nil {
		expire = req.ExpireAt.Unix()
	}
	status := "active"
	if !req.Enabled {
		status = "disabled"
	}
	payload := map[string]any{
		"expire":     expire,
		"data_limit": req.DataLimitBytes,
		"status":     status,
		"note":       req.Note,
	}
	b, err := m.doJSON(ctx, http.MethodPut, "/api/user/"+url.PathEscape(req.RemoteUserID), payload)
	if err != nil {
		return nil, err
	}
	return m.parseUserResponse(b)
}

func (m *MarzbanAdapter) DeleteUser(ctx context.Context, remoteUserID string, _ int) error {
	_, err := m.doJSON(ctx, http.MethodDelete, "/api/user/"+url.PathEscape(remoteUserID), nil)
	return err
}

func (m *MarzbanAdapter) GetUser(ctx context.Context, remoteUserID string, _ int) (*PanelUserResult, error) {
	b, err := m.doJSON(ctx, http.MethodGet, "/api/user/"+url.PathEscape(remoteUserID), nil)
	if err != nil {
		return nil, err
	}
	return m.parseUserResponse(b)
}

// ListAllUsers paginates /api/users?offset=...&limit=500 to fetch all users in bulk.
func (m *MarzbanAdapter) ListAllUsers(ctx context.Context) ([]PanelUserResult, error) {
	const limit = 500
	var out []PanelUserResult
	for page := 0; page < 100; page++ {
		offset := page * limit
		b, err := m.doJSON(ctx, http.MethodGet, fmt.Sprintf("/api/users?offset=%d&limit=%d", offset, limit), nil)
		if err != nil {
			return nil, err
		}
		var res struct {
			Users []struct {
				Username    string `json:"username"`
				UsedTraffic int64  `json:"used_traffic"`
				DataLimit   int64  `json:"data_limit"`
				Status      string `json:"status"`
			} `json:"users"`
			Total int `json:"total"`
		}
		if err := json.Unmarshal(b, &res); err != nil {
			return nil, err
		}
		for _, u := range res.Users {
			if u.Username == "" {
				continue
			}
			out = append(out, PanelUserResult{
				RemoteUserID: u.Username,
				UsedBytes:    u.UsedTraffic,
				LimitBytes:   u.DataLimit,
				Status:       u.Status,
			})
		}
		if len(res.Users) < limit || (res.Total > 0 && len(out) >= res.Total) {
			break
		}
	}
	return out, nil
}

func (m *MarzbanAdapter) SetUserEnabled(ctx context.Context, remoteUserID string, _ int, enabled bool) error {
	status := "active"
	if !enabled {
		status = "disabled"
	}
	_, err := m.doJSON(ctx, http.MethodPut, "/api/user/"+url.PathEscape(remoteUserID), map[string]any{
		"status": status,
	})
	return err
}

func (m *MarzbanAdapter) GetSubscriptionConfigs(ctx context.Context, subURL string, remoteUserID string) ([]string, error) {
	fullURL := subURL
	if fullURL == "" {
		u, err := m.GetUser(ctx, remoteUserID, 0)
		if err != nil {
			return nil, err
		}
		if len(u.Links) > 0 {
			return u.Links, nil
		}
		fullURL = u.SubURL
	}
	if strings.HasPrefix(fullURL, "/") {
		fullURL = m.baseURL + fullURL
	}
	return fetchAndParseSubLinks(ctx, m.client, fullURL)
}

func (m *MarzbanAdapter) parseUserResponse(b []byte) (*PanelUserResult, error) {
	var res struct {
		Username        string   `json:"username"`
		UsedTraffic     int64    `json:"used_traffic"`
		DataLimit       int64    `json:"data_limit"`
		Status          string   `json:"status"`
		SubscriptionURL string   `json:"subscription_url"`
		Links           []string `json:"links"`
	}
	if err := json.Unmarshal(b, &res); err != nil {
		return nil, err
	}
	subURL := res.SubscriptionURL
	if strings.HasPrefix(subURL, "/") {
		subURL = m.baseURL + subURL
	}
	return &PanelUserResult{
		RemoteUserID: res.Username,
		UsedBytes:    res.UsedTraffic,
		LimitBytes:   res.DataLimit,
		Status:       res.Status,
		SubURL:       subURL,
		Links:        res.Links,
	}, nil
}
