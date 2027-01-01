package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type ResellerGroup struct {
	ID                   string             `json:"id"`
	Name                 string             `json:"name"`
	Description          string             `json:"description"`
	ProfitRate           float64            `json:"profit_rate"`
	PanelProfitRates     map[string]float64 `json:"panel_profit_rates"`
	AllowedPanelIDs      []string           `json:"allowed_panel_ids"`
	AllowedPanelGroupIDs []string           `json:"allowed_panel_group_ids"`
	DefaultPanelGroupID  *string            `json:"default_panel_group_id"`
	WelcomeCredit        float64            `json:"welcome_credit"`
	IsDefault            bool               `json:"is_default"`
	Features             json.RawMessage    `json:"features"`
	MembersCount         int                `json:"members_count"`
	CreatedAt            time.Time          `json:"created_at"`
	UpdatedAt            time.Time          `json:"updated_at"`
}

func normalizePanelIDList(in []string) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(in))
	for _, raw := range in {
		id := strings.TrimSpace(raw)
		if id != "" && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

func (h *Handler) resolveResellerGroupIDList(ctx context.Context, resellerID, column string) map[string]bool {
	if resellerID == "" || (column != "allowed_panel_ids" && column != "allowed_panel_group_ids") {
		return nil
	}
	var raw json.RawMessage
	err := h.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT COALESCE(rg.%s, '[]'::jsonb)
		FROM accounts a
		JOIN reseller_groups rg ON rg.id = a.reseller_group_id
		WHERE a.id = $1
	`, column), resellerID).Scan(&raw)
	if err != nil {
		_ = h.pool.QueryRow(ctx, fmt.Sprintf(`
			SELECT COALESCE(%s, '[]'::jsonb)
			FROM reseller_groups WHERE is_default = TRUE LIMIT 1
		`, column)).Scan(&raw)
	}
	if len(raw) == 0 {
		return nil
	}
	var ids []string
	if json.Unmarshal(raw, &ids) != nil || len(ids) == 0 {
		return nil
	}
	allowed := make(map[string]bool, len(ids))
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id != "" {
			allowed[id] = true
		}
	}
	if len(allowed) == 0 {
		return nil
	}
	return allowed
}

func (h *Handler) resolveResellerAllowedPanels(ctx context.Context, resellerID string) map[string]bool {
	return h.resolveResellerGroupIDList(ctx, resellerID, "allowed_panel_ids")
}

func (h *Handler) resolveResellerAllowedPanelGroups(ctx context.Context, resellerID string) map[string]bool {
	return h.resolveResellerGroupIDList(ctx, resellerID, "allowed_panel_group_ids")
}

func (h *Handler) resolveResellerDefaultPanelGroup(ctx context.Context, resellerID string) string {
	if resellerID == "" {
		return ""
	}
	var pgID string
	err := h.pool.QueryRow(ctx, `
		SELECT COALESCE(rg.default_panel_group_id::text, '')
		FROM accounts a
		JOIN reseller_groups rg ON rg.id = a.reseller_group_id
		WHERE a.id = $1
	`, resellerID).Scan(&pgID)
	if err != nil || pgID == "" {
		_ = h.pool.QueryRow(ctx, `
			SELECT COALESCE(default_panel_group_id::text, '')
			FROM reseller_groups WHERE is_default = TRUE LIMIT 1
		`).Scan(&pgID)
	}
	return strings.TrimSpace(pgID)
}

func (h *Handler) AdminListResellerGroups(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT rg.id, rg.name, rg.description, rg.profit_rate, COALESCE(rg.panel_profit_rates, '{}'::jsonb), COALESCE(rg.allowed_panel_ids, '[]'::jsonb), COALESCE(rg.allowed_panel_group_ids, '[]'::jsonb), rg.default_panel_group_id::text, COALESCE(rg.welcome_credit, 0), rg.is_default, rg.features,
		       COUNT(a.id) AS members_count, rg.created_at, rg.updated_at
		FROM reseller_groups rg
		LEFT JOIN accounts a ON a.reseller_group_id = rg.id
		GROUP BY rg.id
		ORDER BY rg.is_default DESC, rg.created_at ASC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	out := []ResellerGroup{}
	for rows.Next() {
		var g ResellerGroup
		var prRaw, apRaw, apgRaw json.RawMessage
		if err := rows.Scan(
			&g.ID, &g.Name, &g.Description, &g.ProfitRate, &prRaw, &apRaw, &apgRaw, &g.DefaultPanelGroupID, &g.WelcomeCredit, &g.IsDefault, &g.Features,
			&g.MembersCount, &g.CreatedAt, &g.UpdatedAt,
		); err == nil {
			if len(prRaw) > 0 {
				_ = json.Unmarshal(prRaw, &g.PanelProfitRates)
			}
			if len(apRaw) > 0 {
				_ = json.Unmarshal(apRaw, &g.AllowedPanelIDs)
			}
			if len(apgRaw) > 0 {
				_ = json.Unmarshal(apgRaw, &g.AllowedPanelGroupIDs)
			}
			if g.AllowedPanelIDs == nil {
				g.AllowedPanelIDs = []string{}
			}
			if g.AllowedPanelGroupIDs == nil {
				g.AllowedPanelGroupIDs = []string{}
			}
			out = append(out, g)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) AdminCreateResellerGroup(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	var req struct {
		Name                 string             `json:"name"`
		Description          string             `json:"description"`
		ProfitRate           float64            `json:"profit_rate"`
		PanelProfitRates     map[string]float64 `json:"panel_profit_rates"`
		AllowedPanelIDs      []string           `json:"allowed_panel_ids"`
		AllowedPanelGroupIDs []string           `json:"allowed_panel_group_ids"`
		DefaultPanelGroupID  string             `json:"default_panel_group_id"`
		WelcomeCredit        float64            `json:"welcome_credit"`
		IsDefault            bool               `json:"is_default"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "نام گروه الزامی است")
		return
	}
	if req.ProfitRate < 0 {
		writeError(w, http.StatusBadRequest, "درصد سود نمی‌تواند منفی باشد")
		return
	}
	if req.WelcomeCredit < 0 {
		writeError(w, http.StatusBadRequest, "مبلغ شارژ هدیه نمی‌تواند منفی باشد")
		return
	}
	cleanRates := make(map[string]float64)
	for k, v := range req.PanelProfitRates {
		key := strings.TrimSpace(k)
		if strings.HasPrefix(key, "panel:") && v >= 0 {
			cleanRates[key] = v
		}
	}
	prJSON, _ := json.Marshal(cleanRates)
	apJSON, _ := json.Marshal(normalizePanelIDList(req.AllowedPanelIDs))
	apgJSON, _ := json.Marshal(normalizePanelIDList(req.AllowedPanelGroupIDs))

	tx, err := h.pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	if req.IsDefault {
		_, _ = tx.Exec(r.Context(), `UPDATE reseller_groups SET is_default = FALSE`)
	}

	var g ResellerGroup
	var prRaw, apRaw, apgRaw json.RawMessage
	err = tx.QueryRow(r.Context(), `
		INSERT INTO reseller_groups (name, description, profit_rate, panel_profit_rates, allowed_panel_ids, allowed_panel_group_ids, default_panel_group_id, welcome_credit, is_default)
		VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, '')::uuid, $8, $9)
		RETURNING id, name, description, profit_rate, COALESCE(panel_profit_rates, '{}'::jsonb), COALESCE(allowed_panel_ids, '[]'::jsonb), COALESCE(allowed_panel_group_ids, '[]'::jsonb), default_panel_group_id::text, COALESCE(welcome_credit, 0), is_default, features, created_at, updated_at
	`, req.Name, strings.TrimSpace(req.Description), req.ProfitRate, prJSON, apJSON, apgJSON, strings.TrimSpace(req.DefaultPanelGroupID), req.WelcomeCredit, req.IsDefault).
		Scan(&g.ID, &g.Name, &g.Description, &g.ProfitRate, &prRaw, &apRaw, &apgRaw, &g.DefaultPanelGroupID, &g.WelcomeCredit, &g.IsDefault, &g.Features, &g.CreatedAt, &g.UpdatedAt)
	if len(prRaw) > 0 {
		_ = json.Unmarshal(prRaw, &g.PanelProfitRates)
	}
	if len(apRaw) > 0 {
		_ = json.Unmarshal(apRaw, &g.AllowedPanelIDs)
	}
	if len(apgRaw) > 0 {
		_ = json.Unmarshal(apgRaw, &g.AllowedPanelGroupIDs)
	}
	if g.AllowedPanelIDs == nil {
		g.AllowedPanelIDs = []string{}
	}
	if g.AllowedPanelGroupIDs == nil {
		g.AllowedPanelGroupIDs = []string{}
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, g)
}

func (h *Handler) AdminUpdateResellerGroup(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		Name                 string             `json:"name"`
		Description          string             `json:"description"`
		ProfitRate           float64            `json:"profit_rate"`
		PanelProfitRates     map[string]float64 `json:"panel_profit_rates"`
		AllowedPanelIDs      []string           `json:"allowed_panel_ids"`
		AllowedPanelGroupIDs []string           `json:"allowed_panel_group_ids"`
		DefaultPanelGroupID  string             `json:"default_panel_group_id"`
		WelcomeCredit        float64            `json:"welcome_credit"`
		IsDefault            bool               `json:"is_default"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "نام گروه الزامی است")
		return
	}
	if req.ProfitRate < 0 {
		writeError(w, http.StatusBadRequest, "درصد سود نمی‌تواند منفی باشد")
		return
	}
	if req.WelcomeCredit < 0 {
		writeError(w, http.StatusBadRequest, "مبلغ شارژ هدیه نمی‌تواند منفی باشد")
		return
	}
	cleanRates := make(map[string]float64)
	for k, v := range req.PanelProfitRates {
		key := strings.TrimSpace(k)
		if strings.HasPrefix(key, "panel:") && v >= 0 {
			cleanRates[key] = v
		}
	}
	prJSON, _ := json.Marshal(cleanRates)
	apJSON, _ := json.Marshal(normalizePanelIDList(req.AllowedPanelIDs))
	apgJSON, _ := json.Marshal(normalizePanelIDList(req.AllowedPanelGroupIDs))

	tx, err := h.pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	if req.IsDefault {
		_, _ = tx.Exec(r.Context(), `UPDATE reseller_groups SET is_default = FALSE WHERE id <> $1`, id)
	}

	var g ResellerGroup
	var prRaw, apRaw, apgRaw json.RawMessage
	err = tx.QueryRow(r.Context(), `
		UPDATE reseller_groups
		SET name = $1, description = $2, profit_rate = $3, panel_profit_rates = $4, allowed_panel_ids = $5, allowed_panel_group_ids = $6, default_panel_group_id = NULLIF($7, '')::uuid, welcome_credit = $8, is_default = $9, updated_at = NOW()
		WHERE id = $10
		RETURNING id, name, description, profit_rate, COALESCE(panel_profit_rates, '{}'::jsonb), COALESCE(allowed_panel_ids, '[]'::jsonb), COALESCE(allowed_panel_group_ids, '[]'::jsonb), default_panel_group_id::text, COALESCE(welcome_credit, 0), is_default, features, created_at, updated_at
	`, req.Name, strings.TrimSpace(req.Description), req.ProfitRate, prJSON, apJSON, apgJSON, strings.TrimSpace(req.DefaultPanelGroupID), req.WelcomeCredit, req.IsDefault, id).
		Scan(&g.ID, &g.Name, &g.Description, &g.ProfitRate, &prRaw, &apRaw, &apgRaw, &g.DefaultPanelGroupID, &g.WelcomeCredit, &g.IsDefault, &g.Features, &g.CreatedAt, &g.UpdatedAt)
	if len(prRaw) > 0 {
		_ = json.Unmarshal(prRaw, &g.PanelProfitRates)
	}
	if len(apRaw) > 0 {
		_ = json.Unmarshal(apRaw, &g.AllowedPanelIDs)
	}
	if len(apgRaw) > 0 {
		_ = json.Unmarshal(apgRaw, &g.AllowedPanelGroupIDs)
	}
	if g.AllowedPanelIDs == nil {
		g.AllowedPanelIDs = []string{}
	}
	if g.AllowedPanelGroupIDs == nil {
		g.AllowedPanelGroupIDs = []string{}
	}
	if err != nil {
		writeError(w, http.StatusNotFound, "گروه یافت نشد")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, g)
}

func (h *Handler) AdminDeleteResellerGroup(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	id := chi.URLParam(r, "id")
	if _, err := h.pool.Exec(r.Context(), `DELETE FROM reseller_groups WHERE id = $1`, id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func grantWelcomeCreditIfEligible(ctx context.Context, tx pgx.Tx, accountID string) (float64, error) {
	var role string
	var isActive, granted bool
	var groupID, groupName string
	var welcomeCredit float64
	err := tx.QueryRow(ctx, `
		SELECT a.role, a.is_active, COALESCE(a.welcome_credit_granted, FALSE),
		       COALESCE(rg.id::text, ''), COALESCE(rg.name, ''), COALESCE(rg.welcome_credit, 0)
		FROM accounts a
		LEFT JOIN reseller_groups rg ON rg.id = a.reseller_group_id
		WHERE a.id = $1
		FOR UPDATE OF a
	`, accountID).Scan(&role, &isActive, &granted, &groupID, &groupName, &welcomeCredit)
	if err != nil {
		return 0, err
	}
	if role != "reseller" || !isActive || granted || welcomeCredit <= 0 || groupID == "" {
		return 0, nil
	}

	var balanceAfter float64
	err = tx.QueryRow(ctx, `
		UPDATE accounts
		SET wallet_balance = wallet_balance + $1,
		    welcome_credit_granted = TRUE,
		    updated_at = NOW()
		WHERE id = $2 AND COALESCE(welcome_credit_granted, FALSE) = FALSE
		RETURNING wallet_balance
	`, welcomeCredit, accountID).Scan(&balanceAfter)
	if err != nil {
		return 0, err
	}

	desc := fmt.Sprintf("شارژ هدیه خوش‌آمدگویی (%s)", groupName)
	if _, err := tx.Exec(ctx, `
		INSERT INTO wallet_ledger (account_id, amount, balance_after, entry_type, reference_id, description)
		VALUES ($1, $2, $3, 'topup', $4, $5)
	`, accountID, welcomeCredit, balanceAfter, "welcome_credit:"+groupID, desc); err != nil {
		return 0, err
	}
	return welcomeCredit, nil
}

func (h *Handler) AdminAssignResellerGroup(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	accountID := chi.URLParam(r, "id")
	var req struct {
		ResellerGroupID string `json:"reseller_group_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	groupID := strings.TrimSpace(req.ResellerGroupID)

	tx, err := h.pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	if _, err := tx.Exec(r.Context(), `
		UPDATE accounts
		SET reseller_group_id = NULLIF($1, '')::uuid, updated_at = NOW()
		WHERE id = $2
	`, groupID, accountID); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	grantedAmount, err := grantWelcomeCreditIfEligible(r.Context(), tx, accountID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"account_id":             accountID,
		"reseller_group_id":      groupID,
		"welcome_credit_granted": grantedAmount,
	})
}
