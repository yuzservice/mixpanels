package api

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/models"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

type pgUserResponse struct {
	ID                     int      `json:"id"`
	Username               string   `json:"username"`
	Status                 string   `json:"status"`
	UsedTraffic            int64    `json:"used_traffic"`
	LifetimeUsedTraffic    int64    `json:"lifetime_used_traffic"`
	DataLimit              *int64   `json:"data_limit"`
	DataLimitResetStrategy string   `json:"data_limit_reset_strategy"`
	Expire                 *int64   `json:"expire"`
	OnHoldExpireDuration   *int64   `json:"on_hold_expire_duration,omitempty"`
	SubscriptionURL        string   `json:"subscription_url"`
	Links                  []string `json:"links"`
	GroupIDs               []int    `json:"group_ids"`
	Note                   string   `json:"note"`
	CreatedAt              string   `json:"created_at"`
	OnlineAt               *string  `json:"online_at"`
}

func pgDetailErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"detail": msg})
}

func (h *Handler) pgResolveGroupList(ctx context.Context, claims *auth.Claims) ([]models.PanelGroup, error) {
	query := `
		SELECT pg.id, pg.owner_id, pg.is_recommended, pg.name, pg.color, pg.created_at,
		       COALESCE(array_agg(pgm.panel_id::text) FILTER (WHERE pgm.panel_id IS NOT NULL), '{}')
		FROM panel_groups pg
		LEFT JOIN panel_group_members pgm ON pgm.group_id = pg.id
		GROUP BY pg.id ORDER BY pg.is_recommended DESC, pg.name ASC`

	rows, err := h.pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var allowedPG map[string]bool
	if claims != nil && claims.Role == "reseller" {
		allowedPG = h.resolveResellerAllowedPanelGroups(ctx, claims.AccountID)
	}
	var out []models.PanelGroup
	for rows.Next() {
		var g models.PanelGroup
		if err := rows.Scan(&g.ID, &g.OwnerID, &g.IsRecommended, &g.Name, &g.Color, &g.CreatedAt, &g.PanelIDs); err == nil {
			if len(allowedPG) > 0 && !allowedPG[g.ID] {
				continue
			}
			out = append(out, g)
		}
	}
	if claims != nil && claims.Role == "reseller" {
		prioritizeDefaultPanelGroup(out, h.resolveResellerDefaultPanelGroup(ctx, claims.AccountID))
	}
	return out, nil
}

func (h *Handler) pgFindUserByUsername(ctx context.Context, claims *auth.Claims, username string) (*models.SubUser, error) {
	var id string
	var err error
	if claims.Role == "superadmin" {
		err = h.pool.QueryRow(ctx, `SELECT id::text FROM sub_users WHERE LOWER(username) = LOWER($1) LIMIT 1`, username).Scan(&id)
	} else {
		err = h.pool.QueryRow(ctx, `SELECT id::text FROM sub_users WHERE reseller_id = $1 AND LOWER(username) = LOWER($2) LIMIT 1`, claims.AccountID, username).Scan(&id)
	}
	if err != nil || id == "" {
		return nil, err
	}
	return h.syncSvc.GetSubUser(ctx, id)
}

func (h *Handler) pgToUserResponse(ctx context.Context, u *models.SubUser, groups []models.PanelGroup, withLinks bool) pgUserResponse {
	var dataLimit *int64
	if u.DataLimitBytes > 0 {
		v := u.DataLimitBytes
		dataLimit = &v
	}
	var expire *int64
	if u.ExpireAt != nil {
		v := u.ExpireAt.Unix()
		expire = &v
	}
	var onHoldDur *int64
	if u.OnHoldDays > 0 {
		v := int64(u.OnHoldDays) * 86400
		onHoldDur = &v
	}
	gids := []int{}
	if u.PanelGroupID != nil && *u.PanelGroupID != "" {
		for idx, g := range groups {
			if g.ID == *u.PanelGroupID {
				gids = append(gids, idx+1)
				break
			}
		}
	}
	if len(gids) == 0 && len(groups) > 0 {
		gids = []int{1}
	}

	links := []string{}
	if withLinks && u.SubToken != "" {
		if encoded, _, err := h.syncSvc.BuildUnifiedSubscription(ctx, u.SubToken); err == nil && encoded != "" {
			if raw, derr := base64.StdEncoding.DecodeString(encoded); derr == nil {
				for _, line := range strings.Split(strings.TrimSpace(string(raw)), "\n") {
					if t := strings.TrimSpace(line); t != "" {
						links = append(links, t)
					}
				}
			}
		}
	}

	return pgUserResponse{
		ID:                     1,
		Username:               u.Username,
		Status:                 u.Status,
		UsedTraffic:            u.UsedBytes,
		LifetimeUsedTraffic:    u.LifetimeUsedBytes,
		DataLimit:              dataLimit,
		DataLimitResetStrategy: "no_reset",
		Expire:                 expire,
		OnHoldExpireDuration:   onHoldDur,
		SubscriptionURL:        u.SubURL,
		Links:                  links,
		GroupIDs:               gids,
		Note:                   u.Note,
		CreatedAt:              u.CreatedAt.UTC().Format(time.RFC3339),
	}
}

// PgAdminToken implements PasarGuard/Marzban POST /api/admin/token.
func (h *Handler) PgAdminToken(w http.ResponseWriter, r *http.Request) {
	var username, password string
	ct := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.Contains(ct, "application/json") {
		var req struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		username, password = strings.TrimSpace(req.Username), req.Password
	} else {
		_ = r.ParseForm()
		username = strings.TrimSpace(r.FormValue("username"))
		password = r.FormValue("password")
	}

	if username == "" || password == "" {
		pgDetailErr(w, http.StatusUnauthorized, "Incorrect username or password")
		return
	}

	rows, err := h.pool.Query(r.Context(), `
		SELECT id, name, role, password_hash, is_active
		FROM accounts
		WHERE LOWER(email) = LOWER($1)
		   OR LOWER(name) = LOWER($1)
		   OR LOWER(COALESCE(telegram_username, '')) = LOWER($1)
		   OR mobile = $1
		ORDER BY
		  CASE WHEN LOWER(email) = LOWER($1) OR LOWER(name) = LOWER($1) THEN 0 ELSE 1 END,
		  CASE WHEN role = 'reseller' THEN 0 ELSE 1 END,
		  created_at DESC
	`, username)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	var accID, accName, accRole string
	matched := false
	for rows.Next() {
		var id, name, role, pwHash string
		var active bool
		if rows.Scan(&id, &name, &role, &pwHash, &active) != nil || !active {
			continue
		}
		if auth.CheckPassword(pwHash, password) {
			accID, accName, accRole = id, name, role
			matched = true
			break
		}
	}
	if !matched {
		pgDetailErr(w, http.StatusUnauthorized, "Incorrect username or password")
		return
	}
	log.Printf("[pg-compat] PgAdminToken authenticated id=%s role=%s name=%s", accID, accRole, accName)

	tok, err := auth.SignJWT(accID, accRole, accName, h.jwtSecret, 30*24*time.Hour)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, "failed to issue token")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"access_token": tok,
		"token_type":   "bearer",
	})
}

func (h *Handler) PgAdminCurrent(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"username":        claims.Name,
		"is_sudo":         claims.Role == "superadmin",
		"telegram_id":     nil,
		"discord_webhook": nil,
	})
}

func (h *Handler) PgSystemStats(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	var totalUsers, activeUsers int64
	var usedTraffic int64
	if claims.Role == "superadmin" {
		_ = h.pool.QueryRow(r.Context(), `
			SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'active'), COALESCE(SUM(used_bytes), 0)
			FROM sub_users
		`).Scan(&totalUsers, &activeUsers, &usedTraffic)
	} else {
		_ = h.pool.QueryRow(r.Context(), `
			SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'active'), COALESCE(SUM(used_bytes), 0)
			FROM sub_users WHERE reseller_id = $1
		`, claims.AccountID).Scan(&totalUsers, &activeUsers, &usedTraffic)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"version":            "1.0.0-mixpanels",
		"mem_total":          8589934592,
		"mem_used":           2147483648,
		"cpu_cores":          4,
		"cpu_usage":          12.5,
		"total_user":         totalUsers,
		"users_active":       activeUsers,
		"incoming_bandwidth": 0,
		"outgoing_bandwidth": usedTraffic,
	})
}

func (h *Handler) PgListGroups(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	groups, err := h.pgResolveGroupList(r.Context(), claims)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	items := make([]map[string]any, 0, len(groups))
	for i, g := range groups {
		items = append(items, map[string]any{
			"id":           i + 1,
			"name":         g.Name,
			"inbound_tags": []string{g.Name},
			"is_disabled":  false,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"groups": items,
		"total":  len(items),
	})
}

func (h *Handler) PgListGroupsSimple(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	groups, err := h.pgResolveGroupList(r.Context(), claims)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	items := make([]map[string]any, 0, len(groups))
	for i, g := range groups {
		items = append(items, map[string]any{
			"id":           i + 1,
			"name":         g.Name,
			"inbound_tags": []string{g.Name},
		})
	}
	writeJSON(w, http.StatusOK, items)
}

func (h *Handler) PgListInbounds(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	groups, err := h.pgResolveGroupList(r.Context(), claims)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	vlessList := make([]map[string]any, 0, len(groups))
	for i, g := range groups {
		vlessList = append(vlessList, map[string]any{
			"id":       i + 1,
			"tag":      g.Name,
			"protocol": "vless",
			"network":  "tcp",
			"tls":      "none",
			"port":     443,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"vless": vlessList,
	})
}

func pgFlexInt64(m map[string]any, key string) (int64, bool) {
	v, ok := m[key]
	if !ok || v == nil {
		return 0, false
	}
	switch t := v.(type) {
	case float64:
		return int64(t), true
	case int64:
		return t, true
	case int:
		return int64(t), true
	case json.Number:
		if i, err := t.Int64(); err == nil {
			return i, true
		}
		if f, err := t.Float64(); err == nil {
			return int64(f), true
		}
	case string:
		s := strings.TrimSpace(t)
		if s == "" {
			return 0, false
		}
		if i, err := strconv.ParseInt(s, 10, 64); err == nil {
			return i, true
		}
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			return int64(f), true
		}
		if tm, err := time.Parse(time.RFC3339, s); err == nil {
			return tm.Unix(), true
		}
	}
	return 0, false
}

func pgFlexString(m map[string]any, key string) string {
	v, ok := m[key]
	if !ok || v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func pgFlexIntSlice(m map[string]any, key string) []int {
	v, ok := m[key]
	if !ok || v == nil {
		return nil
	}
	arr, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]int, 0, len(arr))
	for _, item := range arr {
		switch t := item.(type) {
		case float64:
			out = append(out, int(t))
		case int:
			out = append(out, t)
		case string:
			if i, err := strconv.Atoi(strings.TrimSpace(t)); err == nil {
				out = append(out, i)
			}
		}
	}
	return out
}

func (h *Handler) PgCreateUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	rawBody, _ := io.ReadAll(r.Body)
	var m map[string]any
	if err := json.Unmarshal(rawBody, &m); err != nil {
		log.Printf("[pg-compat] PgCreateUser invalid JSON: %v body=%s", err, string(rawBody))
		pgDetailErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	username := strings.TrimSpace(pgFlexString(m, "username"))
	if username == "" {
		log.Printf("[pg-compat] PgCreateUser missing username body=%s", string(rawBody))
		pgDetailErr(w, http.StatusBadRequest, "username is required")
		return
	}
	dataLimit, _ := pgFlexInt64(m, "data_limit")
	expireVal, hasExpire := pgFlexInt64(m, "expire")
	onHoldDur, _ := pgFlexInt64(m, "on_hold_expire_duration")
	status := strings.TrimSpace(pgFlexString(m, "status"))
	note := pgFlexString(m, "note")
	groupIDs := pgFlexIntSlice(m, "group_ids")
	tmplID64, _ := pgFlexInt64(m, "user_template_id")
	userTemplateID := int(tmplID64)

	groups, err := h.pgResolveGroupList(r.Context(), claims)
	if err != nil || len(groups) == 0 {
		pgDetailErr(w, http.StatusBadRequest, "no panel group configured for this account")
		return
	}

	selectedGroup := groups[0]
	if len(groupIDs) > 0 && groupIDs[0] >= 1 && groupIDs[0] <= len(groups) {
		selectedGroup = groups[groupIDs[0]-1]
	} else if userTemplateID >= 1 && userTemplateID <= len(groups) {
		selectedGroup = groups[userTemplateID-1]
	} else if inbRaw, ok := m["inbounds"].(map[string]any); ok {
		for _, v := range inbRaw {
			if arr, ok := v.([]any); ok {
				for _, item := range arr {
					if t, ok := item.(string); ok {
						for _, g := range groups {
							if g.Name == t {
								selectedGroup = g
								break
							}
						}
					}
				}
			}
		}
	}

	var expireAt *time.Time
	onHoldDays := 0
	if (status == "on_hold" || !hasExpire || expireVal == 0) && onHoldDur > 0 {
		onHoldDays = int(onHoldDur / 86400)
		if onHoldDays <= 0 {
			onHoldDays = 1
		}
	} else if hasExpire && expireVal > 0 {
		t := time.Unix(expireVal, 0).UTC()
		expireAt = &t
	}

	pgID := selectedGroup.ID
	user, err := h.syncSvc.CreateMultiPanelUser(r.Context(), service.CreateMultiPanelUserInput{
		ResellerID:       claims.AccountID,
		PanelGroupID:     &pgID,
		Username:         username,
		DataLimitBytes:   dataLimit,
		ExpireAt:         expireAt,
		OnHoldDays:       onHoldDays,
		Note:             note,
		PanelIDs:         selectedGroup.PanelIDs,
		SkipUsernameRule: true,
	})
	if err != nil {
		pgDetailErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, h.pgToUserResponse(r.Context(), user, groups, true))
}

func (h *Handler) PgGetUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	username := chi.URLParam(r, "username")
	user, err := h.pgFindUserByUsername(r.Context(), claims, username)
	if err != nil || user == nil {
		pgDetailErr(w, http.StatusNotFound, "User not found")
		return
	}
	groups, _ := h.pgResolveGroupList(r.Context(), claims)
	writeJSON(w, http.StatusOK, h.pgToUserResponse(r.Context(), user, groups, true))
}

func (h *Handler) PgListUsers(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	resellerFilter := claims.AccountID
	if claims.Role == "superadmin" {
		resellerFilter = ""
	}
	users, err := h.syncSvc.ListSubUsers(r.Context(), resellerFilter)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	qSearch := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("search")))
	qUser := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("username")))
	qStatus := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))

	groups, _ := h.pgResolveGroupList(r.Context(), claims)
	filtered := make([]pgUserResponse, 0, len(users))
	for i := range users {
		u := users[i]
		if qUser != "" && !strings.Contains(strings.ToLower(u.Username), qUser) {
			continue
		}
		if qSearch != "" && !strings.Contains(strings.ToLower(u.Username), qSearch) && !strings.Contains(strings.ToLower(u.Note), qSearch) {
			continue
		}
		if qStatus != "" && strings.ToLower(u.Status) != qStatus {
			continue
		}
		filtered = append(filtered, h.pgToUserResponse(r.Context(), &u, groups, false))
	}
	total := len(filtered)
	if offset > 0 {
		if offset >= len(filtered) {
			filtered = []pgUserResponse{}
		} else {
			filtered = filtered[offset:]
		}
	}
	if limit > 0 && limit < len(filtered) {
		filtered = filtered[:limit]
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"users": filtered,
		"total": total,
	})
}

func (h *Handler) PgUpdateUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	username := chi.URLParam(r, "username")
	existing, err := h.pgFindUserByUsername(r.Context(), claims, username)
	if err != nil || existing == nil {
		pgDetailErr(w, http.StatusNotFound, "User not found")
		return
	}
	rawBody, _ := io.ReadAll(r.Body)
	var m map[string]any
	if err := json.Unmarshal(rawBody, &m); err != nil {
		pgDetailErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}

	dataLimit := existing.DataLimitBytes
	if v, ok := pgFlexInt64(m, "data_limit"); ok {
		dataLimit = v
	}
	expireAt := existing.ExpireAt
	if v, ok := pgFlexInt64(m, "expire"); ok {
		if v > 0 {
			t := time.Unix(v, 0).UTC()
			expireAt = &t
		} else {
			expireAt = nil
		}
	}
	status := existing.Status
	if s := strings.TrimSpace(pgFlexString(m, "status")); s != "" {
		status = s
	}
	note := existing.Note
	if _, hasNote := m["note"]; hasNote {
		note = pgFlexString(m, "note")
	}

	groups, _ := h.pgResolveGroupList(r.Context(), claims)
	panelGroupID := existing.PanelGroupID
	if gids := pgFlexIntSlice(m, "group_ids"); len(gids) > 0 && gids[0] >= 1 && gids[0] <= len(groups) {
		gid := groups[gids[0]-1].ID
		panelGroupID = &gid
	}
	if onHoldDur, ok := pgFlexInt64(m, "on_hold_expire_duration"); ok && onHoldDur > 0 && status == "on_hold" {
		days := int(onHoldDur / 86400)
		if days <= 0 {
			days = 1
		}
		_, _ = h.pool.Exec(r.Context(), `UPDATE sub_users SET on_hold_days = $1, expire_at = NULL WHERE id = $2`, days, existing.ID)
		expireAt = nil
	}

	updated, err := h.syncSvc.UpdateMultiPanelUser(r.Context(), existing.ID, service.UpdateMultiPanelUserInput{
		PanelGroupID:   panelGroupID,
		DataLimitBytes: dataLimit,
		ExpireAt:       expireAt,
		IPLimit:        existing.IPLimit,
		Status:         status,
		Note:           note,
	})
	if err != nil {
		pgDetailErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, h.pgToUserResponse(r.Context(), updated, groups, true))
}

func (h *Handler) PgResetUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	username := chi.URLParam(r, "username")
	existing, err := h.pgFindUserByUsername(r.Context(), claims, username)
	if err != nil || existing == nil {
		pgDetailErr(w, http.StatusNotFound, "User not found")
		return
	}
	updated, err := h.syncSvc.ResetUserTraffic(r.Context(), existing.ID)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	groups, _ := h.pgResolveGroupList(r.Context(), claims)
	writeJSON(w, http.StatusOK, h.pgToUserResponse(r.Context(), updated, groups, false))
}

func (h *Handler) PgRevokeSub(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	username := chi.URLParam(r, "username")
	existing, err := h.pgFindUserByUsername(r.Context(), claims, username)
	if err != nil || existing == nil {
		pgDetailErr(w, http.StatusNotFound, "User not found")
		return
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	newTok := hex.EncodeToString(b)
	_, err = h.pool.Exec(r.Context(), `UPDATE sub_users SET sub_token = $1, updated_at = NOW() WHERE id = $2`, newTok, existing.ID)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.syncSvc.InvalidateResellerSubCache(r.Context(), existing.ResellerID)
	updated, _ := h.syncSvc.GetSubUser(r.Context(), existing.ID)
	groups, _ := h.pgResolveGroupList(r.Context(), claims)
	writeJSON(w, http.StatusOK, h.pgToUserResponse(r.Context(), updated, groups, true))
}

func (h *Handler) PgDeleteUser(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		pgDetailErr(w, http.StatusUnauthorized, "Not authenticated")
		return
	}
	username := chi.URLParam(r, "username")
	existing, err := h.pgFindUserByUsername(r.Context(), claims, username)
	if err != nil || existing == nil {
		pgDetailErr(w, http.StatusNotFound, "User not found")
		return
	}
	if err := h.syncSvc.DeleteMultiPanelUser(r.Context(), existing.ID); err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"detail": "User successfully deleted"})
}

func (h *Handler) PgListUserTemplates(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	groups, err := h.pgResolveGroupList(r.Context(), claims)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	out := make([]map[string]any, 0, len(groups))
	for i, g := range groups {
		out = append(out, map[string]any{
			"id":              i + 1,
			"name":            g.Name,
			"data_limit":      0,
			"expire_duration": 0,
			"username_prefix": nil,
			"username_suffix": nil,
			"group_ids":       []int{i + 1},
			"inbounds":        map[string][]string{"vless": {g.Name}},
		})
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) PgGetUserTemplate(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	groups, err := h.pgResolveGroupList(r.Context(), claims)
	if err != nil {
		pgDetailErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	idNum, _ := strconv.Atoi(chi.URLParam(r, "id"))
	if idNum < 1 || idNum > len(groups) {
		pgDetailErr(w, http.StatusNotFound, "User template not found")
		return
	}
	g := groups[idNum-1]
	writeJSON(w, http.StatusOK, map[string]any{
		"id":              idNum,
		"name":            g.Name,
		"data_limit":      0,
		"expire_duration": 0,
		"username_prefix": nil,
		"username_suffix": nil,
		"group_ids":       []int{idNum},
		"inbounds":        map[string][]string{"vless": {g.Name}},
	})
}

func isPgBotRequest(r *http.Request) bool {
	return r.Header.Get("Referer") == "" && r.Header.Get("Origin") == "" && r.Header.Get("Sec-Fetch-Site") == ""
}

func (h *Handler) PgGeneralSettings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"default_flow":            "",
		"default_method":          "none",
		"subscription_url_prefix": h.syncSvc.GetPublicBaseURL(),
		"webhook_address":         nil,
		"webhook_secret":          nil,
	})
}
