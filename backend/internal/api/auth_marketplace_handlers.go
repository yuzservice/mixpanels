package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/models"
)

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	var acc models.Account
	var pwHash string
	err := h.pool.QueryRow(r.Context(), `
		SELECT id, name, COALESCE(email, ''), role, password_hash, wallet_balance, negative_grace_limit, commission_rate, total_consumed_bytes, quality_score, is_active, created_at
		FROM accounts WHERE LOWER(email) = LOWER($1)
	`, strings.TrimSpace(req.Email)).Scan(
		&acc.ID, &acc.Name, &acc.Email, &acc.Role, &pwHash, &acc.WalletBalance,
		&acc.NegativeGraceLimit, &acc.CommissionRate, &acc.TotalConsumedBytes, &acc.QualityScore, &acc.IsActive, &acc.CreatedAt,
	)
	if err != nil || !acc.IsActive || !auth.CheckPassword(pwHash, req.Password) {
		writeError(w, http.StatusUnauthorized, "invalid email or password")
		return
	}
	token, err := auth.SignJWT(acc.ID, acc.Role, acc.Name, h.jwtSecret, 7*24*time.Hour)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "token error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":   token,
		"account": acc,
	})
}

func (h *Handler) Register(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
		Role     string `json:"role"` // supplier | reseller
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Email) == "" || len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "name, valid email and password (min 6 chars) are required")
		return
	}
	if req.Role != "supplier" && req.Role != "reseller" {
		req.Role = "reseller"
	}
	if strings.TrimSpace(req.Name) == "" {
		req.Name = strings.Split(req.Email, "@")[0]
	}
	pwHash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "hash error")
		return
	}
	commRate := 0.08
	if req.Role == "supplier" {
		commRate = 0.02
	}

	var acc models.Account
	err = h.pool.QueryRow(r.Context(), `
		INSERT INTO accounts (name, email, role, password_hash, commission_rate)
		VALUES ($1, LOWER($2), $3, $4, $5)
		RETURNING id, name, email, role, wallet_balance, negative_grace_limit, commission_rate, total_consumed_bytes, quality_score, is_active, created_at
	`, strings.TrimSpace(req.Name), strings.TrimSpace(req.Email), req.Role, pwHash, commRate).Scan(
		&acc.ID, &acc.Name, &acc.Email, &acc.Role, &acc.WalletBalance,
		&acc.NegativeGraceLimit, &acc.CommissionRate, &acc.TotalConsumedBytes, &acc.QualityScore, &acc.IsActive, &acc.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusBadRequest, "email already exists or invalid data")
		return
	}
	token, _ := auth.SignJWT(acc.ID, acc.Role, acc.Name, h.jwtSecret, 7*24*time.Hour)
	writeJSON(w, http.StatusCreated, map[string]any{
		"token":   token,
		"account": acc,
	})
}

func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	acc, err := h.walletSvc.GetAccount(r.Context(), claims.AccountID)
	if err != nil {
		writeError(w, http.StatusNotFound, "account not found")
		return
	}
	writeJSON(w, http.StatusOK, acc)
}

func (h *Handler) ListTiers(w http.ResponseWriter, r *http.Request) {
	tiers, err := h.marketplaceSvc.ListTiers(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, tiers)
}

func (h *Handler) ListCampaigns(w http.ResponseWriter, r *http.Request) {
	camps, err := h.marketplaceSvc.ListCampaigns(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, camps)
}

func (h *Handler) ListAPIKeys(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	keys, err := h.marketplaceSvc.ListAPIKeys(r.Context(), claims.AccountID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, keys)
}

func (h *Handler) CreateAPIKey(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusBadRequest, "name is required (e.g. yuz-bot)")
		return
	}
	rawKey, info, err := h.marketplaceSvc.CreateAPIKey(r.Context(), claims.AccountID, strings.TrimSpace(req.Name))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"api_key": rawKey,
		"info":    info,
	})
}

func (h *Handler) DeleteAPIKey(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if claims.Role == "superadmin" {
		_, _ = h.pool.Exec(r.Context(), `DELETE FROM api_keys WHERE id = $1`, id)
	} else {
		_, _ = h.pool.Exec(r.Context(), `DELETE FROM api_keys WHERE id = $1 AND account_id = $2`, id, claims.AccountID)
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (h *Handler) AdminListAccounts(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT a.id, a.name, COALESCE(a.email, ''), a.role, a.wallet_balance, a.negative_grace_limit,
		       a.commission_rate, a.total_consumed_bytes, a.quality_score,
		       COALESCE(a.reseller_group_id::text, ''), COALESCE(rg.name, ''),
		       a.is_active, a.created_at
		FROM accounts a
		LEFT JOIN reseller_groups rg ON rg.id = a.reseller_group_id
		ORDER BY a.created_at ASC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var out []models.Account
	for rows.Next() {
		var a models.Account
		if err := rows.Scan(
			&a.ID, &a.Name, &a.Email, &a.Role, &a.WalletBalance,
			&a.NegativeGraceLimit, &a.CommissionRate, &a.TotalConsumedBytes, &a.QualityScore,
			&a.ResellerGroupID, &a.ResellerGroupName,
			&a.IsActive, &a.CreatedAt,
		); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		out = append(out, a)
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) AdminUpdateAccount(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		NegativeGraceLimit float64 `json:"negative_grace_limit"`
		IsActive           bool    `json:"is_active"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	_, err := h.pool.Exec(r.Context(), `
		UPDATE accounts SET negative_grace_limit = $1, is_active = $2, updated_at = NOW() WHERE id = $3
	`, req.NegativeGraceLimit, req.IsActive, id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"updated": id})
}

func (h *Handler) AdminCreateTier(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		Role           string  `json:"role"`
		MinConsumedGB  int64   `json:"min_consumed_gb"`
		CommissionRate float64 `json:"commission_rate"`
		Label          string  `json:"label"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	_, err := h.pool.Exec(r.Context(), `
		INSERT INTO commission_tiers (role, min_consumed_gb, commission_rate, label)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (role, min_consumed_gb) DO UPDATE SET commission_rate = EXCLUDED.commission_rate, label = EXCLUDED.label
	`, req.Role, req.MinConsumedGB, req.CommissionRate, req.Label)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"status": "saved"})
}

func (h *Handler) AdminDeleteTier(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	_, _ = h.pool.Exec(r.Context(), `DELETE FROM commission_tiers WHERE id = $1`, id)
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (h *Handler) AdminCreateCampaign(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		Name         string  `json:"name"`
		DiscountRate float64 `json:"discount_rate"`
		Days         int     `json:"days"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	if req.Days <= 0 {
		req.Days = 7
	}
	endsAt := time.Now().Add(time.Duration(req.Days) * 24 * time.Hour)
	_, err := h.pool.Exec(r.Context(), `
		INSERT INTO campaigns (name, discount_rate, starts_at, ends_at, is_active)
		VALUES ($1, $2, NOW(), $3, TRUE)
	`, strings.TrimSpace(req.Name), req.DiscountRate, endsAt)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"status": "created"})
}

func (h *Handler) AdminDeleteCampaign(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	_, _ = h.pool.Exec(r.Context(), `DELETE FROM campaigns WHERE id = $1`, id)
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}
