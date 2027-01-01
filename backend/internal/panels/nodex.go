package panels

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

type NodexAdapter struct {
	baseURL  string
	username string
	password string
	token    string
	client   *http.Client
	mu       sync.Mutex
}

func NewNodexAdapter(baseURL, username, password, token string, insecureTLS bool) *NodexAdapter {
	return &NodexAdapter{
		baseURL:  strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		username: strings.TrimSpace(username),
		password: password,
		token:    strings.TrimSpace(token),
		client:   newHTTPClient(insecureTLS),
	}
}

func (n *NodexAdapter) Type() string { return "nodex" }

func (n *NodexAdapter) Authenticate(ctx context.Context) error {
	n.mu.Lock()
	defer n.mu.Unlock()

	if n.token != "" && n.username == "" {
		return nil
	}
	payload, _ := json.Marshal(map[string]string{
		"username": n.username,
		"password": n.password,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, n.baseURL+"/api/admins/token", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := n.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("nodex auth failed (%d): %s", resp.StatusCode, string(raw))
	}
	var out struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(raw, &out); err != nil || strings.TrimSpace(out.Token) == "" {
		return fmt.Errorf("nodex auth invalid token response")
	}
	n.token = strings.TrimSpace(out.Token)
	return nil
}

func (n *NodexAdapter) doJSON(ctx context.Context, method, path string, body any) ([]byte, error) {
	if n.token == "" {
		if err := n.Authenticate(ctx); err != nil {
			return nil, err
		}
	}
	exec := func(useAPIKey bool) (int, []byte, error) {
		var r io.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			r = bytes.NewReader(b)
		}
		req, err := http.NewRequestWithContext(ctx, method, n.baseURL+path, r)
		if err != nil {
			return 0, nil, err
		}
		if useAPIKey {
			req.Header.Set("X-API-Key", n.token)
		} else {
			req.Header.Set("Authorization", "Bearer "+n.token)
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := n.client.Do(req)
		if err != nil {
			return 0, nil, err
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, b, nil
	}

	useAPIKey := n.username == ""
	status, b, err := exec(useAPIKey)
	if err != nil {
		return nil, err
	}
	if status == http.StatusUnauthorized {
		if n.username != "" {
			if err := n.Authenticate(ctx); err != nil {
				return nil, err
			}
			status, b, err = exec(false)
			if err != nil {
				return nil, err
			}
		} else {
			// Fallback to Bearer in case a JWT was pasted into token field
			status, b, err = exec(false)
			if err != nil {
				return nil, err
			}
		}
	}
	if status >= 400 {
		return nil, fmt.Errorf("nodex API %s returned %d: %s", path, status, string(b))
	}
	return b, nil
}

func (n *NodexAdapter) TestConnection(ctx context.Context) error {
	if err := n.Authenticate(ctx); err != nil {
		return err
	}
	_, err := n.ListInbounds(ctx)
	return err
}

func (n *NodexAdapter) ListInbounds(ctx context.Context) ([]InboundInfo, error) {
	b, err := n.doJSON(ctx, http.MethodGet, "/api/services?limit=100", nil)
	if err != nil {
		return nil, err
	}
	var res struct {
		Items []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"items"`
	}
	if err := json.Unmarshal(b, &res); err != nil {
		return nil, fmt.Errorf("unable to parse nodex services: %s", string(b))
	}
	out := make([]InboundInfo, 0, len(res.Items))
	for _, it := range res.Items {
		out = append(out, InboundInfo{
			ID:       it.ID,
			Remark:   it.Name,
			Protocol: "nodex",
		})
	}
	return out, nil
}

type nodexSub struct {
	ID               int      `json:"id"`
	Username         string   `json:"username"`
	LimitUsage       int64    `json:"limit_usage"`
	CurrentUsage     int64    `json:"current_usage"`
	TotalUsage       int64    `json:"total_usage"`
	LimitExpire      int64    `json:"limit_expire"`
	Status           string   `json:"status"`
	IsActive         *bool    `json:"is_active"`
	SubscriptionLink string   `json:"subscription_link"`
	Links            []string `json:"links"`
	Services         []int    `json:"services"`
}

func (s nodexSub) toResult(baseURL string, defaultInb int) *PanelUserResult {
	used := s.CurrentUsage
	if used == 0 && s.TotalUsage > 0 {
		used = s.TotalUsage
	}
	status := strings.ToLower(strings.TrimSpace(s.Status))
	if status == "" {
		status = "active"
		if s.IsActive != nil && !*s.IsActive {
			status = "disabled"
		}
	}
	inb := defaultInb
	if inb == 0 && len(s.Services) > 0 {
		inb = s.Services[0]
	}
	subURL := strings.TrimSpace(s.SubscriptionLink)
	if subURL != "" && !strings.HasPrefix(subURL, "http") {
		subURL = baseURL + "/" + strings.TrimLeft(subURL, "/")
	}
	return &PanelUserResult{
		RemoteUserID: s.Username,
		InboundID:    inb,
		UsedBytes:    used,
		LimitBytes:   s.LimitUsage,
		Status:       status,
		SubURL:       subURL,
		Links:        s.Links,
	}
}

func (n *NodexAdapter) CreateUser(ctx context.Context, req CreateUserRequest) (*PanelUserResult, error) {
	var services []int
	if req.InboundID > 0 {
		services = []int{req.InboundID}
	} else if req.PanelOptions != nil {
		if gids, ok := req.PanelOptions["group_ids"].([]int); ok && len(gids) > 0 {
			services = gids
		}
	}
	if len(services) == 0 {
		inbounds, err := n.ListInbounds(ctx)
		if err != nil || len(inbounds) == 0 {
			return nil, fmt.Errorf("no services found on nodex panel: %v", err)
		}
		for _, ib := range inbounds {
			if ib.ID > 0 {
				services = append(services, ib.ID)
			}
		}
	}

	var rnd [16]byte
	_, _ = rand.Read(rnd[:])
	accessKey := hex.EncodeToString(rnd[:])

	limitUsage := nodexClampUsage(req.DataLimitBytes)
	limitExpire := nodexClampExpire(req.ExpireAt)

	uname := strings.ToLower(strings.TrimSpace(req.Username))
	payload := map[string]any{
		"username":     uname,
		"access_key":   accessKey,
		"services":     services,
		"limit_usage":  limitUsage,
		"limit_expire": limitExpire,
	}
	if strings.TrimSpace(req.Note) != "" {
		payload["note"] = req.Note
	}

	b, err := n.doJSON(ctx, http.MethodPost, "/api/subscriptions", payload)
	if err != nil {
		return nil, err
	}

	var created nodexSub
	var arr []nodexSub
	if json.Unmarshal(b, &arr) == nil && len(arr) > 0 {
		created = arr[0]
	} else if err := json.Unmarshal(b, &created); err != nil || created.Username == "" {
		// Fetch created user cleanly
		if fetched, ferr := n.GetUser(ctx, uname, services[0]); ferr == nil && fetched != nil {
			return fetched, nil
		}
		return &PanelUserResult{
			RemoteUserID: uname,
			InboundID:    services[0],
			LimitBytes:   req.DataLimitBytes,
			Status:       "active",
		}, nil
	}
	if !req.Enabled {
		_ = n.SetUserEnabled(ctx, created.Username, services[0], false)
	}
	return created.toResult(n.baseURL, services[0]), nil
}

func nodexClampUsage(limitBytes int64) int64 {
	const minNodexUsage int64 = 10 * 1024 * 1024 * 1024
	if limitBytes > 0 && limitBytes < minNodexUsage {
		return minNodexUsage
	}
	return limitBytes
}

func nodexClampExpire(expireAt *time.Time) int64 {
	if expireAt == nil {
		return 0
	}
	maxExpire := time.Now().Add(364 * 24 * time.Hour).Unix()
	ts := expireAt.Unix()
	if ts > maxExpire {
		return maxExpire
	}
	return ts
}

func (n *NodexAdapter) UpdateUser(ctx context.Context, req UpdateUserRequest) (*PanelUserResult, error) {
	limitUsage := nodexClampUsage(req.DataLimitBytes)
	limitExpire := nodexClampExpire(req.ExpireAt)
	payload := map[string]any{
		"usernames":    []string{req.RemoteUserID},
		"limit_usage":  limitUsage,
		"limit_expire": limitExpire,
	}
	if strings.TrimSpace(req.Note) != "" {
		payload["note"] = req.Note
	}
	b, err := n.doJSON(ctx, http.MethodPut, "/api/subscriptions", payload)
	if err != nil {
		return nil, err
	}
	_ = n.SetUserEnabled(ctx, req.RemoteUserID, req.InboundID, req.Enabled)

	var arr []nodexSub
	if json.Unmarshal(b, &arr) == nil && len(arr) > 0 {
		return arr[0].toResult(n.baseURL, req.InboundID), nil
	}
	return n.GetUser(ctx, req.RemoteUserID, req.InboundID)
}

func (n *NodexAdapter) DeleteUser(ctx context.Context, remoteUserID string, inboundID int) error {
	_, err := n.doJSON(ctx, http.MethodDelete, "/api/subscriptions", map[string]any{
		"usernames": []string{remoteUserID},
	})
	return err
}

func (n *NodexAdapter) GetUser(ctx context.Context, remoteUserID string, inboundID int) (*PanelUserResult, error) {
	b, err := n.doJSON(ctx, http.MethodGet, "/api/subscriptions?usernames="+url.QueryEscape(remoteUserID), nil)
	if err != nil {
		return nil, err
	}
	var res struct {
		Items []nodexSub `json:"items"`
	}
	if err := json.Unmarshal(b, &res); err != nil || len(res.Items) == 0 {
		return nil, fmt.Errorf("nodex user %s not found", remoteUserID)
	}
	return res.Items[0].toResult(n.baseURL, inboundID), nil
}

func (n *NodexAdapter) ListAllUsers(ctx context.Context) ([]PanelUserResult, error) {
	const limit = 500
	offset := 0
	var out []PanelUserResult
	for {
		b, err := n.doJSON(ctx, http.MethodGet, fmt.Sprintf("/api/subscriptions?offset=%d&limit=%d", offset, limit), nil)
		if err != nil {
			return out, err
		}
		var res struct {
			Items []nodexSub `json:"items"`
		}
		if err := json.Unmarshal(b, &res); err != nil {
			return out, err
		}
		if len(res.Items) == 0 {
			break
		}
		for _, it := range res.Items {
			out = append(out, *it.toResult(n.baseURL, 0))
		}
		if len(res.Items) < limit {
			break
		}
		offset += limit
	}
	return out, nil
}

func (n *NodexAdapter) SetUserEnabled(ctx context.Context, remoteUserID string, inboundID int, enabled bool) error {
	action := "disable"
	if enabled {
		action = "enable"
	}
	_, err := n.doJSON(ctx, http.MethodPost, "/api/subscriptions/"+action, map[string]any{
		"usernames": []string{remoteUserID},
	})
	return err
}

func (n *NodexAdapter) GetSubscriptionConfigs(ctx context.Context, subURL string, remoteUserID string) ([]string, error) {
	if remoteUserID != "" {
		if b, err := n.doJSON(ctx, http.MethodGet, "/api/subscriptions/"+url.PathEscape(remoteUserID)+"/links", nil); err == nil {
			var arr []string
			if json.Unmarshal(b, &arr) == nil && len(arr) > 0 {
				return arr, nil
			}
			var obj struct {
				Links []string `json:"links"`
			}
			if json.Unmarshal(b, &obj) == nil && len(obj.Links) > 0 {
				return obj.Links, nil
			}
		}
		if u, err := n.GetUser(ctx, remoteUserID, 0); err == nil && u != nil {
			if len(u.Links) > 0 {
				return u.Links, nil
			}
			if subURL == "" && u.SubURL != "" {
				subURL = u.SubURL
			}
		}
	}
	if subURL == "" {
		return nil, fmt.Errorf("empty nodex subscription URL")
	}
	return fetchAndParseSubLinks(ctx, n.client, subURL)
}
