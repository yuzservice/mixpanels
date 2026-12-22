package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type ResellerGroup struct {
	ID           string          `json:"id"`
	Name         string          `json:"name"`
	Description  string          `json:"description"`
	ProfitRate   float64         `json:"profit_rate"`
	IsDefault    bool            `json:"is_default"`
	Features     json.RawMessage `json:"features"`
	MembersCount int             `json:"members_count"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

func (h *Handler) AdminListResellerGroups(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT rg.id, rg.name, rg.description, rg.profit_rate, rg.is_default, rg.features,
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
		if err := rows.Scan(
			&g.ID, &g.Name, &g.Description, &g.ProfitRate, &g.IsDefault, &g.Features,
			&g.MembersCount, &g.CreatedAt, &g.UpdatedAt,
		); err == nil {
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
		Name        string  `json:"name"`
		Description string  `json:"description"`
		ProfitRate  float64 `json:"profit_rate"`
		IsDefault   bool    `json:"is_default"`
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
	if req.ProfitRate < 0 || req.ProfitRate > 2 {
		writeError(w, http.StatusBadRequest, "درصد سود باید بین ۰ تا ۲۰۰ درصد باشد")
		return
	}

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
	err = tx.QueryRow(r.Context(), `
		INSERT INTO reseller_groups (name, description, profit_rate, is_default)
		VALUES ($1, $2, $3, $4)
		RETURNING id, name, description, profit_rate, is_default, features, created_at, updated_at
	`, req.Name, strings.TrimSpace(req.Description), req.ProfitRate, req.IsDefault).
		Scan(&g.ID, &g.Name, &g.Description, &g.ProfitRate, &g.IsDefault, &g.Features, &g.CreatedAt, &g.UpdatedAt)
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
		Name        string  `json:"name"`
		Description string  `json:"description"`
		ProfitRate  float64 `json:"profit_rate"`
		IsDefault   bool    `json:"is_default"`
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
	if req.ProfitRate < 0 || req.ProfitRate > 2 {
		writeError(w, http.StatusBadRequest, "درصد سود باید بین ۰ تا ۲۰۰ درصد باشد")
		return
	}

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
	err = tx.QueryRow(r.Context(), `
		UPDATE reseller_groups
		SET name = $1, description = $2, profit_rate = $3, is_default = $4, updated_at = NOW()
		WHERE id = $5
		RETURNING id, name, description, profit_rate, is_default, features, created_at, updated_at
	`, req.Name, strings.TrimSpace(req.Description), req.ProfitRate, req.IsDefault, id).
		Scan(&g.ID, &g.Name, &g.Description, &g.ProfitRate, &g.IsDefault, &g.Features, &g.CreatedAt, &g.UpdatedAt)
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
	_, err := h.pool.Exec(r.Context(), `
		UPDATE accounts
		SET reseller_group_id = NULLIF($1, '')::uuid, updated_at = NOW()
		WHERE id = $2
	`, groupID, accountID)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"account_id": accountID, "reseller_group_id": groupID})
}
