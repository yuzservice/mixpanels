package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
)

type TopupRequest struct {
	ID            string     `json:"id"`
	ResellerID    string     `json:"reseller_id"`
	ResellerName  string     `json:"reseller_name,omitempty"`
	Amount        float64    `json:"amount"`
	Method        string     `json:"method"`
	ReferenceCode string     `json:"reference_code"`
	ReceiptURL    string     `json:"receipt_url"`
	Status        string     `json:"status"`
	AdminNote     string     `json:"admin_note"`
	CreatedAt     time.Time  `json:"created_at"`
	ProcessedAt   *time.Time `json:"processed_at,omitempty"`
}

type PaymentCard struct {
	ID         string `json:"id"`
	CardNumber string `json:"card_number"`
	OwnerName  string `json:"owner_name"`
	BankName   string `json:"bank_name"`
	IsActive   bool   `json:"is_active"`
}

var paymentCardRR uint64

func (h *Handler) UpdatePanelPrice(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	id := chi.URLParam(r, "id")
	var req struct {
		PricePerGB float64 `json:"price_per_gb"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.PricePerGB < 0 {
		writeError(w, http.StatusBadRequest, "price_per_gb must be >= 0")
		return
	}
	if claims != nil && claims.Role == "supplier" {
		_, err := h.pool.Exec(r.Context(), `UPDATE panels SET price_per_gb = $1, updated_at = NOW() WHERE id = $2 AND supplier_id = $3`, req.PricePerGB, id, claims.AccountID)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	} else {
		_, err := h.pool.Exec(r.Context(), `UPDATE panels SET price_per_gb = $1, updated_at = NOW() WHERE id = $2`, req.PricePerGB, id)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "price_per_gb": req.PricePerGB})
}

func (h *Handler) ResellerStats(w http.ResponseWriter, r *http.Request) {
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

	var totalUsers, activeUsers int
	var totalUsedBytes, totalLifetimeBytes int64
	_ = h.pool.QueryRow(r.Context(), `
		SELECT COUNT(*),
		       COUNT(*) FILTER (WHERE status = 'active'),
		       COALESCE(SUM(used_bytes), 0),
		       COALESCE(SUM(lifetime_used_bytes), 0)
		FROM sub_users WHERE reseller_id = $1
	`, claims.AccountID).Scan(&totalUsers, &activeUsers, &totalUsedBytes, &totalLifetimeBytes)

	currentRate := h.marketplaceSvc.GetTierRate(r.Context(), "reseller", acc.TotalConsumedBytes, acc.CommissionRate)
	consumedGB := acc.TotalConsumedBytes / (1024 * 1024 * 1024)
	var nextTierGB *int64
	var nextTierRate *float64
	var ntGB int64
	var ntRate float64
	if err := h.pool.QueryRow(r.Context(), `
		SELECT min_consumed_gb, commission_rate FROM commission_tiers
		WHERE role = 'reseller' AND min_consumed_gb > $1
		ORDER BY min_consumed_gb ASC LIMIT 1
	`, consumedGB).Scan(&ntGB, &ntRate); err == nil {
		nextTierGB = &ntGB
		nextTierRate = &ntRate
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"total_users":          totalUsers,
		"active_users":         activeUsers,
		"total_used_bytes":     totalUsedBytes,
		"total_lifetime_bytes": totalLifetimeBytes,
		"current_tier_rate":    currentRate,
		"consumed_gb":          consumedGB,
		"next_tier_gb":         nextTierGB,
		"next_tier_rate":       nextTierRate,
	})
}

func (h *Handler) ListResellerTopups(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT id, reseller_id, amount, method, reference_code, COALESCE(receipt_url, ''), status, admin_note, created_at, processed_at
		FROM topup_requests WHERE reseller_id = $1 ORDER BY created_at DESC LIMIT 50
	`, claims.AccountID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var out []TopupRequest
	for rows.Next() {
		var t TopupRequest
		if rows.Scan(&t.ID, &t.ResellerID, &t.Amount, &t.Method, &t.ReferenceCode, &t.ReceiptURL, &t.Status, &t.AdminNote, &t.CreatedAt, &t.ProcessedAt) == nil {
			out = append(out, t)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) CreateResellerTopup(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Amount        float64 `json:"amount"`
		Method        string  `json:"method"`
		ReferenceCode string  `json:"reference_code"`
		ReceiptURL    string  `json:"receipt_url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Amount <= 0 || (strings.TrimSpace(req.ReferenceCode) == "" && strings.TrimSpace(req.ReceiptURL) == "") {
		writeError(w, http.StatusBadRequest, "مبلغ و کد پیگیری یا تصویر رسید الزامی است")
		return
	}
	req.Method = "card_to_card"
	var id string
	err := h.pool.QueryRow(r.Context(), `
		INSERT INTO topup_requests (reseller_id, amount, method, reference_code, receipt_url, status)
		VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING id
	`, claims.AccountID, req.Amount, req.Method, strings.TrimSpace(req.ReferenceCode), strings.TrimSpace(req.ReceiptURL)).Scan(&id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": id})
}

func (h *Handler) AdminListTopups(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT tr.id, tr.reseller_id, a.name, tr.amount, tr.method, tr.reference_code, COALESCE(tr.receipt_url, ''), tr.status, tr.admin_note, tr.created_at, tr.processed_at
		FROM topup_requests tr
		JOIN accounts a ON a.id = tr.reseller_id
		ORDER BY tr.created_at DESC LIMIT 100
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var out []TopupRequest
	for rows.Next() {
		var t TopupRequest
		if rows.Scan(&t.ID, &t.ResellerID, &t.ResellerName, &t.Amount, &t.Method, &t.ReferenceCode, &t.ReceiptURL, &t.Status, &t.AdminNote, &t.CreatedAt, &t.ProcessedAt) == nil {
			out = append(out, t)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) AdminResolveTopup(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		Status    string `json:"status"` // approved | rejected
		AdminNote string `json:"admin_note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || (req.Status != "approved" && req.Status != "rejected") {
		writeError(w, http.StatusBadRequest, "status must be approved or rejected")
		return
	}

	var resellerID, method, curStatus string
	var amount float64
	err := h.pool.QueryRow(r.Context(), `SELECT reseller_id, method, amount, status FROM topup_requests WHERE id = $1`, id).Scan(&resellerID, &method, &amount, &curStatus)
	if err != nil || curStatus != "pending" {
		writeError(w, http.StatusBadRequest, "topup request not found or already processed")
		return
	}

	if _, err := h.pool.Exec(r.Context(), `
		UPDATE topup_requests SET status = $1, admin_note = $2, processed_at = NOW() WHERE id = $3
	`, req.Status, req.AdminNote, id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if req.Status == "approved" {
		_, _, _ = h.walletSvc.ApplyLedgerEntry(r.Context(), resellerID, amount, "topup", id, "Approved wallet topup ("+method+")")
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": req.Status})
}

func (h *Handler) loadPaymentCards(r *http.Request) []PaymentCard {
	var raw string
	if err := h.pool.QueryRow(r.Context(), `SELECT value FROM system_settings WHERE key = 'payment_cards'`).Scan(&raw); err != nil {
		return nil
	}
	var cards []PaymentCard
	_ = json.Unmarshal([]byte(raw), &cards)
	return cards
}

func (h *Handler) GetRotatingPaymentCard(w http.ResponseWriter, r *http.Request) {
	cards := h.loadPaymentCards(r)
	var active []PaymentCard
	for _, c := range cards {
		if c.IsActive && strings.TrimSpace(c.CardNumber) != "" {
			active = append(active, c)
		}
	}
	if len(active) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"card": nil})
		return
	}
	idx := atomic.AddUint64(&paymentCardRR, 1) - 1
	chosen := active[idx%uint64(len(active))]
	writeJSON(w, http.StatusOK, map[string]any{"card": chosen})
}

func (h *Handler) AdminGetPaymentCards(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	cards := h.loadPaymentCards(r)
	if cards == nil {
		cards = []PaymentCard{}
	}
	writeJSON(w, http.StatusOK, cards)
}

func (h *Handler) AdminSavePaymentCards(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var cards []PaymentCard
	if err := json.NewDecoder(r.Body).Decode(&cards); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	b, _ := json.Marshal(cards)
	_, err := h.pool.Exec(r.Context(), `
		INSERT INTO system_settings (key, value, updated_at) VALUES ('payment_cards', $1, NOW())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
	`, string(b))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cards)
}
