package api

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/models"
)

// VerifySubDomainCaddy is called by Caddy's on_demand_tls `ask` endpoint to authorize SSL issuance.
func (h *Handler) VerifySubDomainCaddy(w http.ResponseWriter, r *http.Request) {
	dom := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("domain")))
	if dom == "" {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	var count int
	err := h.pool.QueryRow(r.Context(), `
		SELECT (
			SELECT COUNT(*) FROM sub_domains
			WHERE is_active = TRUE
			  AND (LOWER(domain) = $1 OR LOWER(domain) = $2 OR LOWER(domain) = $3)
		) + (
			SELECT COUNT(*) FROM system_settings
			WHERE key IN ('panel_domain', 'telegram_miniapp_url')
			  AND (LOWER(value) = $1 OR LOWER(value) = $2 OR LOWER(value) = $3)
		)
	`, dom, "https://"+dom, "http://"+dom).Scan(&count)
	if err != nil || count == 0 {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusOK)
}

func (h *Handler) AdminGetPanelDomain(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"panel_domain": h.syncSvc.GetPublicBaseURL()})
}

func (h *Handler) AdminSetPanelDomain(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		PanelDomain string `json:"panel_domain"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.PanelDomain) == "" {
		writeError(w, http.StatusBadRequest, "panel_domain is required")
		return
	}
	raw := strings.TrimSpace(req.PanelDomain)
	if !strings.HasPrefix(raw, "http://") && !strings.HasPrefix(raw, "https://") {
		raw = "https://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		writeError(w, http.StatusBadRequest, "invalid domain format")
		return
	}
	clean := strings.ToLower(u.Scheme + "://" + u.Host)
	_, err = h.pool.Exec(r.Context(), `
		INSERT INTO system_settings (key, value, updated_at) VALUES ('panel_domain', $1, NOW())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
	`, clean)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.syncSvc.SetPublicBaseURL(clean)
	writeJSON(w, http.StatusOK, map[string]string{"panel_domain": clean})
}

func (h *Handler) AdminListSubDomains(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT id, domain, max_users, assigned_users, is_active, priority, created_at
		FROM sub_domains
		ORDER BY priority ASC, created_at ASC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var out []models.SubDomain
	for rows.Next() {
		var d models.SubDomain
		if rows.Scan(&d.ID, &d.Domain, &d.MaxUsers, &d.AssignedUsers, &d.IsActive, &d.Priority, &d.CreatedAt) == nil {
			out = append(out, d)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) AdminCreateSubDomain(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		Domain   string `json:"domain"`
		MaxUsers int    `json:"max_users"`
		Priority int    `json:"priority"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Domain) == "" {
		writeError(w, http.StatusBadRequest, "domain is required")
		return
	}
	raw := strings.TrimSpace(req.Domain)
	if !strings.HasPrefix(raw, "http://") && !strings.HasPrefix(raw, "https://") {
		raw = "https://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		writeError(w, http.StatusBadRequest, "invalid domain format")
		return
	}
	cleanDomain := strings.ToLower(u.Scheme + "://" + u.Host)
	if req.MaxUsers <= 0 {
		req.MaxUsers = 100
	}

	var id string
	err = h.pool.QueryRow(r.Context(), `
		INSERT INTO sub_domains (domain, max_users, priority)
		VALUES ($1, $2, $3) RETURNING id
	`, cleanDomain, req.MaxUsers, req.Priority).Scan(&id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": id, "domain": cleanDomain})
}

func (h *Handler) AdminToggleSubDomain(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		IsActive *bool `json:"is_active"`
		MaxUsers *int  `json:"max_users"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.IsActive != nil {
		_, _ = h.pool.Exec(r.Context(), `UPDATE sub_domains SET is_active = $1 WHERE id = $2`, *req.IsActive, id)
	}
	if req.MaxUsers != nil && *req.MaxUsers > 0 {
		_, _ = h.pool.Exec(r.Context(), `UPDATE sub_domains SET max_users = $1 WHERE id = $2`, *req.MaxUsers, id)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// AdminRotateSubDomainUsers disables a filtered domain and migrates all its users to the next active domain.
func (h *Handler) AdminRotateSubDomainUsers(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")

	var oldDomain string
	if err := h.pool.QueryRow(r.Context(), `SELECT domain FROM sub_domains WHERE id = $1`, id).Scan(&oldDomain); err != nil {
		writeError(w, http.StatusNotFound, "subdomain not found")
		return
	}
	_, _ = h.pool.Exec(r.Context(), `UPDATE sub_domains SET is_active = FALSE WHERE id = $1`, id)

	var newID, newDomain string
	err := h.pool.QueryRow(r.Context(), `
		SELECT id::text, domain FROM sub_domains
		WHERE is_active = TRUE AND id <> $1
		ORDER BY assigned_users ASC, priority ASC, created_at ASC
		LIMIT 1
	`, id).Scan(&newID, &newDomain)
	if err != nil {
		writeError(w, http.StatusBadRequest, "هیچ ساب‌دامنه فعال جایگزینی وجود ندارد")
		return
	}

	res, err := h.pool.Exec(r.Context(), `
		UPDATE sub_users SET sub_domain = $1, updated_at = NOW() WHERE sub_domain = $2
	`, newDomain, oldDomain)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	moved := res.RowsAffected()
	_, _ = h.pool.Exec(r.Context(), `UPDATE sub_domains SET assigned_users = assigned_users + $1 WHERE id = $2`, moved, newID)
	_, _ = h.pool.Exec(r.Context(), `UPDATE sub_domains SET assigned_users = 0 WHERE id = $1`, id)

	writeJSON(w, http.StatusOK, map[string]any{"moved_users": moved, "new_domain": newDomain})
}

func (h *Handler) AdminDeleteSubDomain(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	_, _ = h.pool.Exec(r.Context(), `DELETE FROM sub_domains WHERE id = $1`, id)
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}
