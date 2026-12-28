package api

import (
	"encoding/json"
	"net/http"
	"sort"
	"strings"

	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

type ResellerHostItem struct {
	PanelID        string `json:"panel_id"`
	PanelName      string `json:"panel_name"`
	SupplierName   string `json:"supplier_name"`
	OriginalRemark string `json:"original_remark"`
	CustomRemark   string `json:"custom_remark"`
	Protocol       string `json:"protocol"`
	Address        string `json:"address"`
	Port           int    `json:"port"`
	LatencyMS      int    `json:"latency_ms"`
	IsEnabled      bool   `json:"is_enabled"`
	SortOrder      int    `json:"sort_order"`
}

func (h *Handler) ListResellerHosts(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	groupID := r.URL.Query().Get("group_id")
	isRecommendedGroup := false
	if groupID != "" && groupID != "all" {
		_ = h.pool.QueryRow(r.Context(), `SELECT COALESCE(is_recommended, FALSE) FROM panel_groups WHERE id = $1`, groupID).Scan(&isRecommendedGroup)
	}

	// Load overrides: if viewing a recommended group as a non-superadmin, show SuperAdmin's live overrides.
	// Otherwise show only the caller's own overrides (strict separation of ownership).
	type ov struct {
		custom  string
		enabled bool
		order   int
	}
	overrides := make(map[string]ov)
	dynOverrides := make(map[string]ov)
	prefixOverrides := make(map[string]ov)
	registerOverride := func(pid, orig, cust string, en bool, ord int) {
		val := ov{custom: cust, enabled: en, order: ord}
		overrides[pid+"|"+orig] = val
		if dk := service.DynamicRemarkKey(orig); dk != "" {
			dynOverrides[pid+"|"+dk] = val
		} else if dashIdx := strings.LastIndex(orig, "-"); dashIdx > 0 {
			suf := orig[dashIdx+1:]
			if len(suf) >= 3 && !strings.ContainsAny(suf, " \t") {
				prefixOverrides[pid+"|"+orig[:dashIdx]] = val
			}
		}
	}
	if isRecommendedGroup && claims.Role != "superadmin" {
		adminRows, adminErr := h.pool.Query(r.Context(), `
			SELECT o.panel_id::text, o.original_remark, o.custom_remark, o.is_enabled, o.sort_order
			FROM reseller_host_overrides o
			JOIN accounts a ON a.id = o.reseller_id
			WHERE a.role = 'superadmin'
			ORDER BY o.updated_at ASC
		`)
		if adminErr == nil {
			for adminRows.Next() {
				var pid, orig, cust string
				var en bool
				var ord int
				if adminRows.Scan(&pid, &orig, &cust, &en, &ord) == nil {
					registerOverride(pid, orig, cust, en, ord)
				}
			}
			adminRows.Close()
		}
	} else {
		ovRows, err := h.pool.Query(r.Context(), `
			SELECT panel_id::text, original_remark, custom_remark, is_enabled, sort_order
			FROM reseller_host_overrides WHERE reseller_id = $1
			ORDER BY updated_at ASC
		`, claims.AccountID)
		if err == nil {
			for ovRows.Next() {
				var pid, orig, cust string
				var en bool
				var ord int
				if ovRows.Scan(&pid, &orig, &cust, &en, &ord) == nil {
					registerOverride(pid, orig, cust, en, ord)
				}
			}
			ovRows.Close()
		}
	}

	rows, err := h.pool.Query(r.Context(), `
		SELECT p.id::text, p.name, a.name, p.cached_configs, COALESCE(p.panel_options, '{}'::jsonb)
		FROM panels p
		JOIN accounts a ON a.id = p.supplier_id
		WHERE p.is_active = TRUE
		ORDER BY p.name ASC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	var allowedPanels map[string]bool
	if claims.Role == "reseller" {
		allowedPanels = h.resolveResellerAllowedPanels(r.Context(), claims.AccountID)
	}

	var out []ResellerHostItem
	idx := 0
	for rows.Next() {
		var pid, pname, sname string
		var raw, optsRaw json.RawMessage
		if rows.Scan(&pid, &pname, &sname, &raw, &optsRaw) != nil {
			continue
		}
		if len(allowedPanels) > 0 && !allowedPanels[pid] {
			continue
		}
		var opts struct {
			HiddenConfigs []string `json:"hidden_configs"`
		}
		_ = json.Unmarshal(optsRaw, &opts)
		isHidden := service.BuildHiddenConfigMatcher(opts.HiddenConfigs)
		var cfgs []service.CachedConfig
		_ = json.Unmarshal(raw, &cfgs)
		for _, c := range cfgs {
			if isHidden(c.Remark) {
				continue
			}
			key := pid + "|" + c.Remark
			item := ResellerHostItem{
				PanelID:        pid,
				PanelName:      pname,
				SupplierName:   sname,
				OriginalRemark: c.Remark,
				CustomRemark:   c.Remark,
				Protocol:       c.Protocol,
				Address:        c.Address,
				Port:           c.Port,
				LatencyMS:      c.LatencyMS,
				IsEnabled:      true,
				SortOrder:      idx,
			}
			if o, ok := overrides[key]; ok {
				item.CustomRemark = o.custom
				item.IsEnabled = o.enabled
				item.SortOrder = o.order
			} else if dk := service.DynamicRemarkKey(c.Remark); dk != "" {
				if o, ok := dynOverrides[pid+"|"+dk]; ok {
					if o.custom != "" {
						item.CustomRemark = o.custom
					}
					item.IsEnabled = o.enabled
					item.SortOrder = o.order
				}
			} else if dashIdx := strings.LastIndex(c.Remark, "-"); dashIdx > 0 {
				suf := c.Remark[dashIdx+1:]
				if len(suf) >= 3 && !strings.ContainsAny(suf, " \t") {
					if o, ok := prefixOverrides[pid+"|"+c.Remark[:dashIdx]]; ok {
						if o.custom != "" {
							item.CustomRemark = o.custom
						}
						item.IsEnabled = o.enabled
						item.SortOrder = o.order
					}
				}
			}
			out = append(out, item)
			idx++
		}
	}

	sort.SliceStable(out, func(i, j int) bool {
		return out[i].SortOrder < out[j].SortOrder
	})

	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) SaveResellerHosts(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Hosts []struct {
			PanelID        string `json:"panel_id"`
			OriginalRemark string `json:"original_remark"`
			CustomRemark   string `json:"custom_remark"`
			IsEnabled      bool   `json:"is_enabled"`
			SortOrder      int    `json:"sort_order"`
		} `json:"hosts"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}

	for _, item := range req.Hosts {
		if item.PanelID == "" || item.OriginalRemark == "" {
			continue
		}
		cust := item.CustomRemark
		if cust == "" {
			cust = item.OriginalRemark
		}
		_, err := h.pool.Exec(r.Context(), `
			INSERT INTO reseller_host_overrides (reseller_id, panel_id, original_remark, custom_remark, is_enabled, sort_order, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, NOW())
			ON CONFLICT (reseller_id, panel_id, original_remark)
			DO UPDATE SET custom_remark = EXCLUDED.custom_remark, is_enabled = EXCLUDED.is_enabled, sort_order = EXCLUDED.sort_order, updated_at = NOW()
		`, claims.AccountID, item.PanelID, item.OriginalRemark, cust, item.IsEnabled, item.SortOrder)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		// Also keep any older 3x-ui per-user override rows sharing the same inbound prefix (<prefix>-<username>)
		// in sync so historical probe rows never shadow the latest custom_remark or sort_order.
		if dashIdx := strings.LastIndex(item.OriginalRemark, "-"); dashIdx > 0 {
			suf := item.OriginalRemark[dashIdx+1:]
			if len(suf) >= 3 && !strings.ContainsAny(suf, " \t") {
				pref := item.OriginalRemark[:dashIdx+1]
				_, _ = h.pool.Exec(r.Context(), `
					UPDATE reseller_host_overrides
					SET custom_remark = $1, is_enabled = $2, sort_order = $3, updated_at = NOW()
					WHERE reseller_id = $4 AND panel_id = $5 AND original_remark LIKE $6 AND original_remark <> $7
				`, cust, item.IsEnabled, item.SortOrder, claims.AccountID, item.PanelID, pref+"%", item.OriginalRemark)
			}
		}
		// Keep all historical dynamic info rows (e.g. "👤 ... · ..." / "☘️ ... GB · 🗓️ ...")
		// in sync when toggling ON/OFF so older rows never override the latest switch state.
		if dk := service.DynamicRemarkKey(item.OriginalRemark); dk != "" {
			if rows2, err2 := h.pool.Query(r.Context(), `
				SELECT original_remark FROM reseller_host_overrides
				WHERE reseller_id = $1 AND panel_id = $2
			`, claims.AccountID, item.PanelID); err2 == nil {
				var matched []string
				for rows2.Next() {
					var orig string
					if rows2.Scan(&orig) == nil && orig != item.OriginalRemark && service.DynamicRemarkKey(orig) == dk {
						matched = append(matched, orig)
					}
				}
				rows2.Close()
				for _, orig := range matched {
					_, _ = h.pool.Exec(r.Context(), `
						UPDATE reseller_host_overrides
						SET is_enabled = $1, updated_at = NOW()
						WHERE reseller_id = $2 AND panel_id = $3 AND original_remark = $4
					`, item.IsEnabled, claims.AccountID, item.PanelID, orig)
				}
			}
		}
	}

	if claims.Role == "superadmin" {
		h.syncSvc.InvalidateAllSubCache(r.Context())
	} else {
		h.syncSvc.InvalidateResellerSubCache(r.Context(), claims.AccountID)
	}
	writeJSON(w, http.StatusOK, map[string]any{"saved": len(req.Hosts)})
}

func (h *Handler) ResetResellerHosts(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	_, _ = h.pool.Exec(r.Context(), `DELETE FROM reseller_host_overrides WHERE reseller_id = $1`, claims.AccountID)
	if claims.Role == "superadmin" {
		h.syncSvc.InvalidateAllSubCache(r.Context())
	} else {
		h.syncSvc.InvalidateResellerSubCache(r.Context(), claims.AccountID)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"reset": true})
}

// RefreshResellerHosts triggers on-demand config extraction for active panels and returns updated hosts.
func (h *Handler) RefreshResellerHosts(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	rows, err := h.pool.Query(r.Context(), `SELECT id::text FROM panels WHERE is_active = TRUE`)
	if err == nil {
		var ids []string
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		rows.Close()
		for _, pid := range ids {
			if prov, _, err := h.syncSvc.LoadProvider(r.Context(), pid); err == nil {
				configs, avgPing := h.syncSvc.ProbePanelConfigs(r.Context(), prov, pid)
				if len(configs) > 0 {
					cfgJSON, _ := json.Marshal(configs)
					_, _ = h.pool.Exec(r.Context(), `
						UPDATE panels SET cached_configs = $1, latency_ms = $2, updated_at = NOW() WHERE id = $3
					`, cfgJSON, avgPing, pid)
				}
			}
		}
	}
	h.ListResellerHosts(w, r)
}
