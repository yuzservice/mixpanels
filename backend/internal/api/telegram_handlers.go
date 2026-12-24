package api

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/models"
)

func (h *Handler) getSetting(ctxReq *http.Request, key, fallback string) string {
	var val string
	if err := h.pool.QueryRow(ctxReq.Context(), `SELECT value FROM system_settings WHERE key = $1`, key).Scan(&val); err == nil && strings.TrimSpace(val) != "" {
		return strings.TrimSpace(val)
	}
	return fallback
}

func verifyTelegramInitData(initData, botToken string) (int64, string, string, bool) {
	vals, err := url.ParseQuery(initData)
	if err != nil {
		return 0, "", "", false
	}
	hashHex := vals.Get("hash")
	if hashHex == "" {
		return 0, "", "", false
	}
	authDateStr := vals.Get("auth_date")
	if authDate, err := strconv.ParseInt(authDateStr, 10, 64); err != nil || time.Since(time.Unix(authDate, 0)) > 24*time.Hour {
		return 0, "", "", false
	}

	var pairs []string
	for k := range vals {
		if k == "hash" {
			continue
		}
		pairs = append(pairs, k+"="+vals.Get(k))
	}
	sort.Strings(pairs)
	dataCheckString := strings.Join(pairs, "\n")

	secretMac := hmac.New(sha256.New, []byte("WebAppData"))
	secretMac.Write([]byte(botToken))
	secretKey := secretMac.Sum(nil)

	sigMac := hmac.New(sha256.New, secretKey)
	sigMac.Write([]byte(dataCheckString))
	expected := hex.EncodeToString(sigMac.Sum(nil))
	if !hmac.Equal([]byte(strings.ToLower(hashHex)), []byte(expected)) {
		return 0, "", "", false
	}

	var tgUser struct {
		ID        int64  `json:"id"`
		Username  string `json:"username"`
		FirstName string `json:"first_name"`
		LastName  string `json:"last_name"`
	}
	if json.Unmarshal([]byte(vals.Get("user")), &tgUser) != nil || tgUser.ID == 0 {
		return 0, "", "", false
	}
	displayName := strings.TrimSpace(tgUser.FirstName + " " + tgUser.LastName)
	if displayName == "" {
		displayName = tgUser.Username
	}
	if displayName == "" {
		displayName = fmt.Sprintf("TG_%d", tgUser.ID)
	}
	return tgUser.ID, tgUser.Username, displayName, true
}

func (h *Handler) TelegramMiniAppAuth(w http.ResponseWriter, r *http.Request) {
	var req struct {
		InitData  string `json:"init_data"`
		AccountID string `json:"account_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.InitData) == "" {
		writeError(w, http.StatusBadRequest, "init_data is required")
		return
	}

	botToken := h.getSetting(r, "telegram_bot_token", os.Getenv("TELEGRAM_BOT_TOKEN"))
	if botToken == "" {
		writeError(w, http.StatusServiceUnavailable, "telegram bot token is not configured")
		return
	}

	tgID, tgUser, _, ok := verifyTelegramInitData(req.InitData, botToken)
	if !ok {
		writeError(w, http.StatusUnauthorized, "invalid telegram signature")
		return
	}

	rows, err := h.pool.Query(r.Context(), `
		SELECT id, name, COALESCE(email, ''), COALESCE(mobile, ''), COALESCE(avatar_url, ''), role, wallet_balance, negative_grace_limit, commission_rate, total_consumed_bytes, quality_score, is_active, created_at
		FROM accounts
		WHERE telegram_id = $1
		   OR (telegram_id IS NULL AND $2 <> '' AND telegram_username <> '' AND LOWER(REPLACE(telegram_username, '@', '')) = LOWER($2))
		ORDER BY CASE WHEN role = 'superadmin' THEN 0 WHEN role = 'supplier' THEN 1 ELSE 2 END, created_at ASC
	`, tgID, tgUser)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	var matched []models.Account
	for rows.Next() {
		var a models.Account
		if rows.Scan(
			&a.ID, &a.Name, &a.Email, &a.Mobile, &a.AvatarURL, &a.Role, &a.WalletBalance,
			&a.NegativeGraceLimit, &a.CommissionRate, &a.TotalConsumedBytes, &a.QualityScore, &a.IsActive, &a.CreatedAt,
		) == nil {
			matched = append(matched, a)
		}
	}
	if len(matched) == 0 {
		writeError(w, http.StatusUnauthorized, "حساب نمایندگی برای این تلگرام ثبت نشده است؛ لطفاً ابتدا درخواست نمایندگی بدهید")
		return
	}

	var active []models.Account
	for _, a := range matched {
		if a.IsActive {
			active = append(active, a)
		}
	}
	if len(active) == 0 {
		writeError(w, http.StatusForbidden, "حساب شما در انتظار تایید مدیریت یا غیرفعال است")
		return
	}

	var chosen *models.Account
	if strings.TrimSpace(req.AccountID) != "" {
		for i := range active {
			if active[i].ID == strings.TrimSpace(req.AccountID) {
				chosen = &active[i]
				break
			}
		}
		if chosen == nil {
			writeError(w, http.StatusForbidden, "اکانت انتخاب‌شده معتبر نیست")
			return
		}
	} else if len(active) > 1 {
		writeJSON(w, http.StatusOK, map[string]any{
			"choose_account": true,
			"accounts":       active,
		})
		return
	} else {
		chosen = &active[0]
	}

	if tgUser != "" {
		if chosen.Role != "superadmin" {
			_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET telegram_id = $1, telegram_username = $2, name = $2 WHERE id = $3`, tgID, tgUser, chosen.ID)
			chosen.Name = tgUser
		} else {
			_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET telegram_id = $1, telegram_username = $2 WHERE id = $3`, tgID, tgUser, chosen.ID)
		}
	} else {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET telegram_id = $1 WHERE id = $2 AND telegram_id IS NULL`, tgID, chosen.ID)
	}

	token, err := auth.SignJWT(chosen.ID, chosen.Role, chosen.Name, h.jwtSecret, 7*24*time.Hour)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "token error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"token": token, "account": chosen})
}

func (h *Handler) AdminGetTelegramSettings(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	token := h.getSetting(r, "telegram_bot_token", os.Getenv("TELEGRAM_BOT_TOKEN"))
	masked := ""
	if len(token) > 10 {
		masked = token[:6] + "..." + token[len(token)-4:]
	} else if token != "" {
		masked = "***"
	}
	apiBase := h.getSetting(r, "telegram_api_base", "https://api.telegram.org")
	supportURL := h.getSetting(r, "telegram_support_url", "")
	miniAppURL := h.getSetting(r, "telegram_miniapp_url", "")
	writeJSON(w, http.StatusOK, map[string]any{
		"has_token":   token != "",
		"token_mask":  masked,
		"api_base":    apiBase,
		"support_url": supportURL,
		"miniapp_url": miniAppURL,
	})
}

func (h *Handler) AdminSaveTelegramSettings(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		BotToken   string `json:"bot_token"`
		APIBase    string `json:"api_base"`
		SupportURL string `json:"support_url"`
		MiniAppURL string `json:"miniapp_url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	upsert := func(k, v string) {
		_, _ = h.pool.Exec(r.Context(), `
			INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
		`, k, strings.TrimSpace(v))
	}
	if strings.TrimSpace(req.BotToken) != "" {
		upsert("telegram_bot_token", req.BotToken)
	}
	if strings.TrimSpace(req.APIBase) != "" {
		upsert("telegram_api_base", strings.TrimRight(req.APIBase, "/"))
	} else {
		upsert("telegram_api_base", "https://api.telegram.org")
	}
	upsert("telegram_support_url", req.SupportURL)
	cleanMini := strings.TrimRight(strings.TrimSpace(req.MiniAppURL), "/")
	if cleanMini != "" && !strings.HasPrefix(cleanMini, "http://") && !strings.HasPrefix(cleanMini, "https://") {
		cleanMini = "https://" + cleanMini
	}
	upsert("telegram_miniapp_url", cleanMini)
	writeJSON(w, http.StatusOK, map[string]bool{"saved": true})
}

func (h *Handler) GetSupportInfo(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{
		"support_url":      h.getSetting(r, "telegram_support_url", ""),
		"support_phone":    h.getSetting(r, "support_phone", ""),
		"support_whatsapp": h.getSetting(r, "support_whatsapp", ""),
		"support_channel":  h.getSetting(r, "support_channel", ""),
		"support_hours":    h.getSetting(r, "support_hours", "همه‌روزه ۹:۰۰ تا ۲۳:۰۰"),
	})
}

func (h *Handler) AdminSaveSupportContacts(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		SupportURL      string `json:"support_url"`
		SupportPhone    string `json:"support_phone"`
		SupportWhatsapp string `json:"support_whatsapp"`
		SupportChannel  string `json:"support_channel"`
		SupportHours    string `json:"support_hours"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	upsert := func(k, v string) {
		_, _ = h.pool.Exec(r.Context(), `
			INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
		`, k, strings.TrimSpace(v))
	}
	upsert("telegram_support_url", req.SupportURL)
	upsert("support_phone", req.SupportPhone)
	upsert("support_whatsapp", req.SupportWhatsapp)
	upsert("support_channel", req.SupportChannel)
	if strings.TrimSpace(req.SupportHours) != "" {
		upsert("support_hours", req.SupportHours)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"saved": true})
}

type SupportTicket struct {
	ID          string    `json:"id"`
	AccountID   string    `json:"account_id"`
	AccountName string    `json:"account_name,omitempty"`
	Subject     string    `json:"subject"`
	Message     string    `json:"message"`
	Status      string    `json:"status"`
	AdminReply  string    `json:"admin_reply"`
	CreatedAt   time.Time `json:"created_at"`
}

func (h *Handler) ListSupportTickets(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	query := `
		SELECT st.id, st.account_id, a.name, st.subject, st.message, st.status, st.admin_reply, st.created_at
		FROM support_tickets st
		JOIN accounts a ON a.id = st.account_id `
	var args []any
	if claims.Role != "superadmin" {
		query += `WHERE st.account_id = $1 `
		args = append(args, claims.AccountID)
	}
	query += `ORDER BY st.created_at DESC LIMIT 50`

	rows, err := h.pool.Query(r.Context(), query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var out []SupportTicket
	for rows.Next() {
		var t SupportTicket
		if rows.Scan(&t.ID, &t.AccountID, &t.AccountName, &t.Subject, &t.Message, &t.Status, &t.AdminReply, &t.CreatedAt) == nil {
			out = append(out, t)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) CreateSupportTicket(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Subject string `json:"subject"`
		Message string `json:"message"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Subject) == "" || strings.TrimSpace(req.Message) == "" {
		writeError(w, http.StatusBadRequest, "subject and message are required")
		return
	}
	var id string
	err := h.pool.QueryRow(r.Context(), `
		INSERT INTO support_tickets (account_id, subject, message) VALUES ($1, $2, $3) RETURNING id
	`, claims.AccountID, strings.TrimSpace(req.Subject), strings.TrimSpace(req.Message)).Scan(&id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": id})
}

func (h *Handler) AdminReplySupportTicket(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		Reply  string `json:"reply"`
		Status string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.Status == "" {
		req.Status = "answered"
	}
	_, _ = h.pool.Exec(r.Context(), `
		UPDATE support_tickets SET admin_reply = $1, status = $2, updated_at = NOW() WHERE id = $3
	`, strings.TrimSpace(req.Reply), req.Status, id)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
