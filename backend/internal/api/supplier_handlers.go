package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
)

type SupplierDailyStat struct {
	Date    string  `json:"date"`
	GB      float64 `json:"gb"`
	Revenue float64 `json:"revenue"`
}

type SupplierPanelStat struct {
	PanelID     string  `json:"panel_id"`
	PanelName   string  `json:"panel_name"`
	PanelType   string  `json:"panel_type"`
	ActiveUsers int     `json:"active_users"`
	TotalGB     float64 `json:"total_gb"`
}

type PayoutRequest struct {
	ID           string     `json:"id"`
	SupplierID   string     `json:"supplier_id"`
	SupplierName string     `json:"supplier_name,omitempty"`
	Amount       float64    `json:"amount"`
	Method       string     `json:"method"`
	Destination  string     `json:"destination"`
	Status       string     `json:"status"`
	AdminNote    string     `json:"admin_note"`
	TxHash       string     `json:"tx_hash"`
	CreatedAt    time.Time  `json:"created_at"`
	ProcessedAt  *time.Time `json:"processed_at,omitempty"`
}

func (h *Handler) SupplierStats(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	supplierID := claims.AccountID
	if claims.Role == "superadmin" {
		if q := r.URL.Query().Get("supplier_id"); q != "" {
			supplierID = q
		}
	}

	acc, err := h.walletSvc.GetAccount(r.Context(), supplierID)
	if err != nil {
		writeError(w, http.StatusNotFound, "supplier not found")
		return
	}

	currentRate := h.marketplaceSvc.GetTierRate(r.Context(), "supplier", acc.TotalConsumedBytes, acc.CommissionRate)
	consumedGB := acc.TotalConsumedBytes / (1024 * 1024 * 1024)

	var nextTierGB *int64
	var nextTierRate *float64
	var ntGB int64
	var ntRate float64
	err = h.pool.QueryRow(r.Context(), `
		SELECT min_consumed_gb, commission_rate FROM commission_tiers
		WHERE role = 'supplier' AND min_consumed_gb > $1
		ORDER BY min_consumed_gb ASC LIMIT 1
	`, consumedGB).Scan(&ntGB, &ntRate)
	if err == nil {
		nextTierGB = &ntGB
		nextTierRate = &ntRate
	}

	// Active connected users & per-panel traffic
	rows, err := h.pool.Query(r.Context(), `
		SELECT p.id, p.name, p.panel_type,
		       COUNT(DISTINCT upa.sub_user_id) FILTER (WHERE upa.is_active = TRUE) AS active_users,
		       COALESCE(SUM(upa.last_synced_used_bytes + upa.archived_used_bytes), 0) AS total_bytes
		FROM panels p
		LEFT JOIN user_panel_accounts upa ON upa.panel_id = p.id
		WHERE p.supplier_id = $1
		GROUP BY p.id
		ORDER BY p.name ASC
	`, supplierID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	var panelStats []SupplierPanelStat
	totalActiveUsers := 0
	for rows.Next() {
		var ps SupplierPanelStat
		var totalBytes int64
		if err := rows.Scan(&ps.PanelID, &ps.PanelName, &ps.PanelType, &ps.ActiveUsers, &totalBytes); err == nil {
			ps.TotalGB = float64(totalBytes) / (1024 * 1024 * 1024)
			totalActiveUsers += ps.ActiveUsers
			panelStats = append(panelStats, ps)
		}
	}

	// Last 7 days daily traffic & estimated revenue
	dRows, err := h.pool.Query(r.Context(), `
		SELECT to_char(date_trunc('day', ul.recorded_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
		       COALESCE(SUM(ul.delta_bytes), 0) AS bytes,
		       COALESCE(SUM((ul.delta_bytes::numeric / 1073741824.0) * p.price_per_gb), 0) AS est_rev
		FROM usage_logs ul
		JOIN user_panel_accounts upa ON upa.id = ul.user_panel_account_id
		JOIN panels p ON p.id = upa.panel_id
		WHERE p.supplier_id = $1 AND ul.recorded_at >= NOW() - INTERVAL '7 days'
		GROUP BY 1
		ORDER BY 1 ASC
	`, supplierID)
	dailyMap := make(map[string]SupplierDailyStat)
	if err == nil {
		defer dRows.Close()
		for dRows.Next() {
			var day string
			var b int64
			var rev float64
			if dRows.Scan(&day, &b, &rev) == nil {
				dailyMap[day] = SupplierDailyStat{
					Date:    day,
					GB:      float64(b) / (1024 * 1024 * 1024),
					Revenue: rev,
				}
			}
		}
	}

	daily := make([]SupplierDailyStat, 0, 7)
	for i := 6; i >= 0; i-- {
		d := time.Now().UTC().AddDate(0, 0, -i).Format("2006-01-02")
		if st, ok := dailyMap[d]; ok {
			daily = append(daily, st)
		} else {
			daily = append(daily, SupplierDailyStat{Date: d, GB: 0, Revenue: 0})
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"total_active_users": totalActiveUsers,
		"current_tier_rate":  currentRate,
		"consumed_gb":        consumedGB,
		"next_tier_gb":       nextTierGB,
		"next_tier_rate":     nextTierRate,
		"panel_stats":        panelStats,
		"daily_stats":        daily,
	})
}

func (h *Handler) ListSupplierPayouts(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT id, supplier_id, amount, method, destination, status, admin_note, tx_hash, created_at, processed_at
		FROM payout_requests WHERE supplier_id = $1 ORDER BY created_at DESC LIMIT 50
	`, claims.AccountID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var out []PayoutRequest
	for rows.Next() {
		var p PayoutRequest
		if err := rows.Scan(&p.ID, &p.SupplierID, &p.Amount, &p.Method, &p.Destination, &p.Status, &p.AdminNote, &p.TxHash, &p.CreatedAt, &p.ProcessedAt); err == nil {
			out = append(out, p)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) CreateSupplierPayout(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Amount      float64 `json:"amount"`
		Method      string  `json:"method"`
		Destination string  `json:"destination"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Amount <= 0 || strings.TrimSpace(req.Destination) == "" {
		writeError(w, http.StatusBadRequest, "amount > 0 and destination are required")
		return
	}
	if req.Method != "usdt_trc20" && req.Method != "sheba" && req.Method != "card" {
		req.Method = "usdt_trc20"
	}

	acc, err := h.walletSvc.GetAccount(r.Context(), claims.AccountID)
	if err != nil {
		writeError(w, http.StatusNotFound, "account not found")
		return
	}
	if acc.WalletBalance < req.Amount {
		writeError(w, http.StatusBadRequest, "insufficient wallet balance")
		return
	}

	var id string
	err = h.pool.QueryRow(r.Context(), `
		INSERT INTO payout_requests (supplier_id, amount, method, destination, status)
		VALUES ($1, $2, $3, $4, 'pending') RETURNING id
	`, claims.AccountID, req.Amount, req.Method, strings.TrimSpace(req.Destination)).Scan(&id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	_, _, err = h.walletSvc.ApplyLedgerEntry(r.Context(), claims.AccountID, -req.Amount, "commission", id, "Payout withdrawal request ("+req.Method+")")
	if err != nil {
		_, _ = h.pool.Exec(r.Context(), `DELETE FROM payout_requests WHERE id = $1`, id)
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": id})
}

func (h *Handler) AdminListPayouts(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT pr.id, pr.supplier_id, a.name, pr.amount, pr.method, pr.destination, pr.status, pr.admin_note, pr.tx_hash, pr.created_at, pr.processed_at
		FROM payout_requests pr
		JOIN accounts a ON a.id = pr.supplier_id
		ORDER BY pr.created_at DESC LIMIT 100
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var out []PayoutRequest
	for rows.Next() {
		var p PayoutRequest
		if err := rows.Scan(&p.ID, &p.SupplierID, &p.SupplierName, &p.Amount, &p.Method, &p.Destination, &p.Status, &p.AdminNote, &p.TxHash, &p.CreatedAt, &p.ProcessedAt); err == nil {
			out = append(out, p)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) AdminResolvePayout(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		Status    string `json:"status"` // approved | rejected
		AdminNote string `json:"admin_note"`
		TxHash    string `json:"tx_hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || (req.Status != "approved" && req.Status != "rejected") {
		writeError(w, http.StatusBadRequest, "status must be approved or rejected")
		return
	}

	var supplierID, curStatus string
	var amount float64
	err := h.pool.QueryRow(r.Context(), `SELECT supplier_id, amount, status FROM payout_requests WHERE id = $1`, id).Scan(&supplierID, &amount, &curStatus)
	if err != nil || curStatus != "pending" {
		writeError(w, http.StatusBadRequest, "payout request not found or already processed")
		return
	}

	_, err = h.pool.Exec(r.Context(), `
		UPDATE payout_requests SET status = $1, admin_note = $2, tx_hash = $3, processed_at = NOW() WHERE id = $4
	`, req.Status, req.AdminNote, req.TxHash, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if req.Status == "rejected" {
		_, _, _ = h.walletSvc.ApplyLedgerEntry(r.Context(), supplierID, amount, "refund", id, "Payout request rejected & refunded")
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": req.Status})
}
