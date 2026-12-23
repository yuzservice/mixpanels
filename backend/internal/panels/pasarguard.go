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

type PasarGuardAdapter struct {
	baseURL  string
	username string
	password string
	token    string
	client   *http.Client
	mu       sync.Mutex
}

func NewPasarGuardAdapter(baseURL, username, password, token string, insecureTLS bool) *PasarGuardAdapter {
	return &PasarGuardAdapter{
		baseURL:  strings.TrimRight(baseURL, "/"),
		username: username,
		password: password,
		token:    token,
		client:   newHTTPClient(insecureTLS),
	}
}

func (p *PasarGuardAdapter) Type() string { return "pasarguard" }

func originOf(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return raw
	}
	return u.Scheme + "://" + u.Host
}

func (p *PasarGuardAdapter) authenticate(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.username == "" && p.token != "" {
		return nil
	}

	tryAuth := func(fullURL, contentType, payload string) (int, []byte, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, fullURL, strings.NewReader(payload))
		if err != nil {
			return 0, nil, err
		}
		req.Header.Set("Content-Type", contentType)
		req.Header.Set("Accept", "application/json")
		resp, err := p.client.Do(req)
		if err != nil {
			return 0, nil, err
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, b, nil
	}

	form := url.Values{}
	form.Set("username", p.username)
	form.Set("password", p.password)
	formPayload := form.Encode()
	jsonBytes, _ := json.Marshal(map[string]string{"username": p.username, "password": p.password})
	jsonPayload := string(jsonBytes)

	orig := originOf(p.baseURL)
	candidates := []struct {
		base string
		path string
	}{
		{p.baseURL, "/api/admin/token"},
		{orig, "/api/admin/token"},
		{p.baseURL, "/api/token"},
		{orig, "/api/token"},
	}
	if orig != p.baseURL {
		// Also try origin with trailing subpath stripped cleanly
		trimmed := strings.TrimRight(p.baseURL, "/")
		if trimmed != p.baseURL {
			candidates = append([]struct{ base, path string }{{trimmed, "/api/admin/token"}}, candidates...)
		}
	}

	// Avoid downgrading POST -> GET on 301/302/303 redirects
	oldCheckRedirect := p.client.CheckRedirect
	p.client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return fmt.Errorf("stopped after 5 redirects")
		}
		if len(via) > 0 && via[0].Method == http.MethodPost {
			req.Method = http.MethodPost
		}
		return nil
	}
	defer func() { p.client.CheckRedirect = oldCheckRedirect }()

	var status int
	var body []byte
	var lastErr error
	seen := map[string]bool{}
	authenticated := false

	for _, c := range candidates {
		full := strings.TrimRight(c.base, "/") + c.path
		if seen[full] {
			continue
		}
		seen[full] = true

		st, b, err := tryAuth(full, "application/x-www-form-urlencoded", formPayload)
		if err != nil {
			lastErr = err
			continue
		}
		status, body = st, b
		if st < 400 {
			p.baseURL = strings.TrimRight(c.base, "/")
			authenticated = true
			break
		}
		// Fallback to JSON login payload for newer PasarGuard builds
		if st == http.StatusUnsupportedMediaType || st == http.StatusUnprocessableEntity || st == http.StatusMethodNotAllowed {
			if st2, b2, err2 := tryAuth(full, "application/json", jsonPayload); err2 == nil {
				if st2 < 400 {
					status, body = st2, b2
					p.baseURL = strings.TrimRight(c.base, "/")
					authenticated = true
					break
				}
			}
		}
		// Real credential failure (401/403) — stop trying other paths
		if st == http.StatusUnauthorized || st == http.StatusForbidden {
			break
		}
	}
	if !authenticated {
		if status == 0 && lastErr != nil {
			return lastErr
		}
		return fmt.Errorf("pasarguard auth failed (%d): %s", status, string(body))
	}
	var res struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(body, &res); err != nil || res.AccessToken == "" {
		return fmt.Errorf("pasarguard auth invalid token response")
	}
	p.token = res.AccessToken
	return nil
}

func (p *PasarGuardAdapter) doJSON(ctx context.Context, method, path string, body any) ([]byte, error) {
	if p.token == "" {
		if err := p.authenticate(ctx); err != nil {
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
		req, err := http.NewRequestWithContext(ctx, method, p.baseURL+path, r)
		if err != nil {
			return nil, 0, err
		}
		req.Header.Set("Authorization", "Bearer "+p.token)
		req.Header.Set("Accept", "application/json")
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := p.client.Do(req)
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
	if (status == http.StatusNotFound || status == http.StatusMethodNotAllowed || strings.HasPrefix(strings.TrimSpace(string(b)), "<")) && originOf(p.baseURL) != p.baseURL {
		p.baseURL = originOf(p.baseURL)
		b, status, err = exec()
		if err != nil {
			return nil, err
		}
	}
	if status == http.StatusUnauthorized && p.username != "" {
		if err := p.authenticate(ctx); err != nil {
			return nil, err
		}
		b, status, err = exec()
		if err != nil {
			return nil, err
		}
	}
	if status >= 400 {
		return nil, fmt.Errorf("pasarguard API %s returned %d: %s", path, status, string(b))
	}
	return b, nil
}

func (p *PasarGuardAdapter) TestConnection(ctx context.Context) error {
	_, err := p.ListInbounds(ctx)
	return err
}

func (p *PasarGuardAdapter) ListInbounds(ctx context.Context) ([]InboundInfo, error) {
	// PasarGuard exposes /api/groups (or /api/groups/simple) in recent versions
	b, err := p.doJSON(ctx, http.MethodGet, "/api/groups/simple", nil)
	if err != nil {
		b, err = p.doJSON(ctx, http.MethodGet, "/api/groups", nil)
		if err != nil {
			return nil, err
		}
	}
	type pgGroup struct {
		ID          int      `json:"id"`
		Name        string   `json:"name"`
		InboundTags []string `json:"inbound_tags"`
	}
	var groups []pgGroup
	if err := json.Unmarshal(b, &groups); err != nil {
		var wrapped struct {
			Groups []pgGroup `json:"groups"`
			Items  []pgGroup `json:"items"`
			Data   []pgGroup `json:"data"`
		}
		if err2 := json.Unmarshal(b, &wrapped); err2 != nil {
			return nil, fmt.Errorf("unable to parse pasarguard groups: %s", string(b))
		}
		if len(wrapped.Groups) > 0 {
			groups = wrapped.Groups
		} else if len(wrapped.Items) > 0 {
			groups = wrapped.Items
		} else {
			groups = wrapped.Data
		}
	}
	out := make([]InboundInfo, 0, len(groups))
	for _, g := range groups {
		out = append(out, InboundInfo{
			ID:       g.ID,
			Tag:      g.Name,
			Protocol: "group",
			Remark:   strings.Join(g.InboundTags, ", "),
		})
	}
	return out, nil
}

func (p *PasarGuardAdapter) CreateUser(ctx context.Context, req CreateUserRequest) (*PanelUserResult, error) {
	var expire int64
	if req.ExpireAt != nil {
		expire = req.ExpireAt.Unix()
	}
	status := "active"
	if !req.Enabled {
		status = "disabled"
	}
	payload := map[string]any{
		"username":                  req.Username,
		"expire":                    expire,
		"data_limit":                req.DataLimitBytes,
		"data_limit_reset_strategy": "no_reset",
		"status":                    status,
		"note":                      req.Note,
	}
	if req.PanelOptions != nil {
		if gids, ok := req.PanelOptions["group_ids"]; ok {
			payload["group_ids"] = gids
		}
		if proxies, ok := req.PanelOptions["proxies"]; ok {
			payload["proxies"] = proxies
		}
	}
	if _, hasGroups := payload["group_ids"]; !hasGroups {
		if req.InboundID > 0 {
			payload["group_ids"] = []int{req.InboundID}
		} else if groups, gerr := p.ListInbounds(ctx); gerr == nil && len(groups) > 0 {
			payload["group_ids"] = []int{groups[0].ID}
		}
	}

	b, err := p.doJSON(ctx, http.MethodPost, "/api/user", payload)
	if err != nil {
		return nil, err
	}
	return p.parseUserResponse(b)
}

func (p *PasarGuardAdapter) UpdateUser(ctx context.Context, req UpdateUserRequest) (*PanelUserResult, error) {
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
	b, err := p.doJSON(ctx, http.MethodPut, "/api/user/"+url.PathEscape(req.RemoteUserID), payload)
	if err != nil {
		return nil, err
	}
	return p.parseUserResponse(b)
}

func (p *PasarGuardAdapter) DeleteUser(ctx context.Context, remoteUserID string, _ int) error {
	_, err := p.doJSON(ctx, http.MethodDelete, "/api/user/"+url.PathEscape(remoteUserID), nil)
	return err
}

func (p *PasarGuardAdapter) GetUser(ctx context.Context, remoteUserID string, _ int) (*PanelUserResult, error) {
	b, err := p.doJSON(ctx, http.MethodGet, "/api/user/"+url.PathEscape(remoteUserID), nil)
	if err != nil {
		return nil, err
	}
	return p.parseUserResponse(b)
}

// ListAllUsers paginates /api/users?offset=...&limit=500 to fetch all users in bulk.
func (p *PasarGuardAdapter) ListAllUsers(ctx context.Context) ([]PanelUserResult, error) {
	const limit = 500
	var out []PanelUserResult
	type pgUser struct {
		Username    string `json:"username"`
		UsedTraffic int64  `json:"used_traffic"`
		DataLimit   int64  `json:"data_limit"`
		Status      string `json:"status"`
	}
	for page := 0; page < 100; page++ {
		offset := page * limit
		b, err := p.doJSON(ctx, http.MethodGet, fmt.Sprintf("/api/users?offset=%d&limit=%d", offset, limit), nil)
		if err != nil {
			return nil, err
		}
		var batch []pgUser
		var total int
		var wrapped struct {
			Users []pgUser `json:"users"`
			Items []pgUser `json:"items"`
			Total int      `json:"total"`
		}
		if json.Unmarshal(b, &wrapped) == nil && (len(wrapped.Users) > 0 || len(wrapped.Items) > 0 || wrapped.Total > 0) {
			batch = wrapped.Users
			if len(batch) == 0 {
				batch = wrapped.Items
			}
			total = wrapped.Total
		} else {
			var direct []pgUser
			if err := json.Unmarshal(b, &direct); err != nil {
				return nil, err
			}
			batch = direct
		}
		for _, u := range batch {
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
		if len(batch) < limit || (total > 0 && len(out) >= total) {
			break
		}
	}
	return out, nil
}

func (p *PasarGuardAdapter) SetUserEnabled(ctx context.Context, remoteUserID string, _ int, enabled bool) error {
	status := "active"
	if !enabled {
		status = "disabled"
	}
	_, err := p.doJSON(ctx, http.MethodPut, "/api/user/"+url.PathEscape(remoteUserID), map[string]any{
		"status": status,
	})
	return err
}

func (p *PasarGuardAdapter) GetSubscriptionConfigs(ctx context.Context, subURL string, remoteUserID string) ([]string, error) {
	tryFetch := func(raw string) ([]string, error) {
		if raw == "" {
			return nil, nil
		}
		if strings.HasPrefix(raw, "/") {
			raw = originOf(p.baseURL) + raw
		}
		links, err := fetchAndParseSubLinks(ctx, p.client, raw)
		if err == nil && len(links) > 0 {
			return links, nil
		}
		// If the stored sub URL accidentally included a dashboard subpath (e.g. /hub/sub/...), retry at origin
		if u, perr := url.Parse(raw); perr == nil && u.Host != "" {
			if idx := strings.Index(u.Path, "/sub/"); idx > 0 {
				origSub := u.Scheme + "://" + u.Host + u.Path[idx:]
				if u.RawQuery != "" {
					origSub += "?" + u.RawQuery
				}
				if links2, err2 := fetchAndParseSubLinks(ctx, p.client, origSub); err2 == nil && len(links2) > 0 {
					return links2, nil
				}
			}
		}
		return links, err
	}

	// 1. Try stored subURL first
	if links, err := tryFetch(subURL); err == nil && len(links) > 0 {
		return links, nil
	}

	// 2. Fallback: fetch user directly from PasarGuard API and read links or fresh subscription_url
	if remoteUserID == "" {
		return nil, nil
	}
	u, err := p.GetUser(ctx, remoteUserID, 0)
	if err != nil {
		return nil, err
	}
	if len(u.Links) > 0 {
		return u.Links, nil
	}
	return tryFetch(u.SubURL)
}

func (p *PasarGuardAdapter) parseUserResponse(b []byte) (*PanelUserResult, error) {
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
		subURL = originOf(p.baseURL) + subURL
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
