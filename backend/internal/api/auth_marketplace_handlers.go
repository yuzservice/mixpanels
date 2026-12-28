package api

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/models"
)

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Identifier string `json:"identifier"`
		Email      string `json:"email"`
		Mobile     string `json:"mobile"`
		Username   string `json:"username"`
		Password   string `json:"password"`
		AccountID  string `json:"account_id"`
		InitData   string `json:"init_data"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	ident := strings.TrimSpace(req.Identifier)
	if ident == "" {
		ident = strings.TrimSpace(req.Mobile)
	}
	if ident == "" {
		ident = strings.TrimSpace(req.Username)
	}
	if ident == "" {
		ident = strings.TrimSpace(req.Email)
	}
	if ident == "" || req.Password == "" {
		writeError(w, http.StatusUnauthorized, "نام کاربری/موبایل و رمز عبور الزامی است")
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT id, name, COALESCE(email, ''), role, password_hash, wallet_balance, negative_grace_limit, commission_rate, total_consumed_bytes, quality_score, is_active, created_at
		FROM accounts
		WHERE (mobile <> '' AND mobile = $1)
		   OR LOWER(name) = LOWER($1)
		   OR (telegram_username <> '' AND LOWER(REPLACE(telegram_username, '@', '')) = LOWER(REPLACE($1, '@', '')))
		   OR (email IS NOT NULL AND email <> '' AND LOWER(email) = LOWER($1))
		ORDER BY CASE WHEN LOWER(name) = LOWER($1) OR LOWER(COALESCE(email, '')) = LOWER($1) THEN 0 ELSE 1 END,
		         CASE WHEN role = 'superadmin' THEN 0 ELSE 1 END,
		         created_at ASC
	`, ident)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "نام کاربری/موبایل یا رمز عبور اشتباه است")
		return
	}
	defer rows.Close()

	var matched []models.Account
	var exactMatched []models.Account
	reqAccID := strings.TrimSpace(req.AccountID)
	for rows.Next() {
		var candidate models.Account
		var pwHash string
		if err := rows.Scan(
			&candidate.ID, &candidate.Name, &candidate.Email, &candidate.Role, &pwHash, &candidate.WalletBalance,
			&candidate.NegativeGraceLimit, &candidate.CommissionRate, &candidate.TotalConsumedBytes, &candidate.QualityScore, &candidate.IsActive, &candidate.CreatedAt,
		); err != nil {
			continue
		}
		if !candidate.IsActive || !auth.CheckPassword(pwHash, req.Password) {
			continue
		}
		if reqAccID != "" && candidate.ID != reqAccID {
			continue
		}
		matched = append(matched, candidate)
		if strings.EqualFold(strings.TrimSpace(candidate.Name), ident) || (candidate.Email != "" && strings.EqualFold(strings.TrimSpace(candidate.Email), ident)) {
			exactMatched = append(exactMatched, candidate)
		}
	}
	if len(exactMatched) == 1 && exactMatched[0].Role == "superadmin" {
		matched = exactMatched
	}
	if len(matched) == 0 {
		writeError(w, http.StatusUnauthorized, "نام کاربری/موبایل یا رمز عبور اشتباه است")
		return
	}
	if len(matched) > 1 {
		writeJSON(w, http.StatusOK, map[string]any{
			"choose_account": true,
			"accounts":       matched,
		})
		return
	}
	acc := matched[0]
	if strings.TrimSpace(req.InitData) != "" {
		botToken := h.getSetting(r, "telegram_bot_token", os.Getenv("TELEGRAM_BOT_TOKEN"))
		if botToken != "" {
			if tgID, tgUser, _, ok := verifyTelegramInitData(req.InitData, botToken); ok && tgID > 0 {
				_, _ = h.pool.Exec(r.Context(), `
					UPDATE accounts
					SET telegram_id = $1,
					    telegram_username = CASE WHEN $2 <> '' THEN $2 ELSE telegram_username END,
					    name = CASE WHEN $2 <> '' AND role <> 'superadmin' THEN $2 ELSE name END
					WHERE id = $3
				`, tgID, tgUser, acc.ID)
				if tgUser != "" && acc.Role != "superadmin" {
					acc.Name = tgUser
				}
			}
		}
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
		Mobile           string `json:"mobile"`
		TelegramUsername string `json:"telegram_username"`
		Password         string `json:"password"`
		Role             string `json:"role"` // supplier | reseller
		InitData         string `json:"init_data"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "اطلاعات ارسالی نامعتبر است")
		return
	}
	cleanMobile := strings.TrimSpace(req.Mobile)
	cleanTG := strings.TrimPrefix(strings.TrimSpace(req.TelegramUsername), "@")
	if cleanMobile == "" || cleanTG == "" || len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "شماره موبایل، آیدی تلگرام و رمز عبور (حداقل ۶ کاراکتر) الزامی است")
		return
	}
	if req.Role != "supplier" && req.Role != "reseller" {
		req.Role = "reseller"
	}

	var verifiedTGID int64
	if strings.TrimSpace(req.InitData) != "" {
		botToken := h.getSetting(r, "telegram_bot_token", os.Getenv("TELEGRAM_BOT_TOKEN"))
		if botToken != "" {
			if tgID, _, _, ok := verifyTelegramInitData(req.InitData, botToken); ok && tgID > 0 {
				verifiedTGID = tgID
			}
		}
	}

	var dupExists bool
	_ = h.pool.QueryRow(r.Context(), `
		SELECT EXISTS(
			SELECT 1 FROM accounts
			WHERE role = $1
			  AND (
			    (mobile <> '' AND mobile = $2)
			    OR (telegram_username <> '' AND LOWER(REPLACE(telegram_username, '@', '')) = LOWER($3))
			  )
		)
	`, req.Role, cleanMobile, cleanTG).Scan(&dupExists)
	if dupExists {
		writeError(w, http.StatusBadRequest, "برای این شماره موبایل یا آیدی تلگرام قبلاً در این نقش درخواست ثبت شده است")
		return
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
		INSERT INTO accounts (name, mobile, telegram_username, role, password_hash, commission_rate, is_active)
		VALUES ($1, $2, $3, $4, $5, $6, FALSE)
		RETURNING id, name, COALESCE(email, ''), role, wallet_balance, negative_grace_limit, commission_rate, total_consumed_bytes, quality_score, is_active, created_at
	`, cleanTG, cleanMobile, cleanTG, req.Role, pwHash, commRate).Scan(
		&acc.ID, &acc.Name, &acc.Email, &acc.Role, &acc.WalletBalance,
		&acc.NegativeGraceLimit, &acc.CommissionRate, &acc.TotalConsumedBytes, &acc.QualityScore, &acc.IsActive, &acc.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusBadRequest, "این شماره موبایل قبلاً برای این نقش ثبت شده یا اطلاعات نامعتبر است")
		return
	}
	if verifiedTGID > 0 {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET telegram_id = $1 WHERE id = $2 AND telegram_id IS NULL`, verifiedTGID, acc.ID)
	}
	_, _ = h.pool.Exec(r.Context(), `
		INSERT INTO reseller_settings (account_id, mobile, display_name)
		VALUES ($1, $2, $3)
		ON CONFLICT (account_id) DO UPDATE SET mobile = EXCLUDED.mobile, display_name = EXCLUDED.display_name
	`, acc.ID, cleanMobile, acc.Name)
	writeJSON(w, http.StatusCreated, map[string]any{
		"pending": true,
		"message": "درخواست نمایندگی شما با موفقیت ثبت شد و پس از تایید مدیریت فعال می‌شود.",
		"account": acc,
	})
}

func (h *Handler) findLinkedActiveAccounts(r *http.Request, accountID string) ([]models.Account, error) {
	var tgID *int64
	var tgUser, mobile string
	if err := h.pool.QueryRow(r.Context(), `
		SELECT telegram_id, COALESCE(telegram_username, ''), COALESCE(mobile, '')
		FROM accounts WHERE id = $1
	`, accountID).Scan(&tgID, &tgUser, &mobile); err != nil {
		return nil, err
	}
	cleanTG := strings.TrimPrefix(strings.TrimSpace(tgUser), "@")
	cleanMobile := strings.TrimSpace(mobile)
	var tgIDVal int64
	if tgID != nil {
		tgIDVal = *tgID
	}

	rows, err := h.pool.Query(r.Context(), `
		SELECT id, name, COALESCE(email, ''), role, wallet_balance, negative_grace_limit, commission_rate, total_consumed_bytes, quality_score, is_active, created_at
		FROM accounts
		WHERE is_active = TRUE
		  AND (
		    id = $1
		    OR ($2 > 0 AND telegram_id = $2)
		    OR ($3 <> '' AND LOWER(REPLACE(telegram_username, '@', '')) = LOWER($3))
		    OR ($4 <> '' AND mobile = $4)
		  )
		ORDER BY CASE role WHEN 'superadmin' THEN 0 WHEN 'reseller' THEN 1 ELSE 2 END, created_at ASC
	`, accountID, tgIDVal, cleanTG, cleanMobile)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []models.Account
	for rows.Next() {
		var a models.Account
		if rows.Scan(
			&a.ID, &a.Name, &a.Email, &a.Role, &a.WalletBalance,
			&a.NegativeGraceLimit, &a.CommissionRate, &a.TotalConsumedBytes, &a.QualityScore, &a.IsActive, &a.CreatedAt,
		) == nil {
			list = append(list, a)
		}
	}
	return list, nil
}

func (h *Handler) ListSwitchableAccounts(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	list, err := h.findLinkedActiveAccounts(r, claims.AccountID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if list == nil {
		list = []models.Account{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (h *Handler) SwitchAccount(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		AccountID string `json:"account_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.AccountID) == "" {
		writeError(w, http.StatusBadRequest, "account_id required")
		return
	}
	list, err := h.findLinkedActiveAccounts(r, claims.AccountID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	var target *models.Account
	for i := range list {
		if list[i].ID == strings.TrimSpace(req.AccountID) {
			target = &list[i]
			break
		}
	}
	if target == nil {
		writeError(w, http.StatusForbidden, "حساب انتخابی در دسترس نیست")
		return
	}
	token, err := auth.SignJWT(target.ID, target.Role, target.Name, h.jwtSecret, 7*24*time.Hour)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "token error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":   token,
		"account": target,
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

func (h *Handler) UpdateMe(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Name            string `json:"name"`
		Mobile          string `json:"mobile"`
		AvatarURL       string `json:"avatar_url"`
		CurrentPassword string `json:"current_password"`
		Password        string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	cleanName := strings.TrimSpace(req.Name)
	if cleanName != "" {
		if _, err := h.pool.Exec(r.Context(), `UPDATE accounts SET name = $1, updated_at = NOW() WHERE id = $2`, cleanName, claims.AccountID); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	cleanMobile := strings.TrimSpace(req.Mobile)
	if cleanMobile != "" {
		if _, err := h.pool.Exec(r.Context(), `UPDATE accounts SET mobile = $1, updated_at = NOW() WHERE id = $2`, cleanMobile, claims.AccountID); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	if strings.TrimSpace(req.AvatarURL) != "" {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET avatar_url = $1, updated_at = NOW() WHERE id = $2`, strings.TrimSpace(req.AvatarURL), claims.AccountID)
	}
	if req.Password != "" {
		if len(req.Password) < 6 {
			writeError(w, http.StatusBadRequest, "رمز عبور جدید باید حداقل ۶ کاراکتر باشد")
			return
		}
		var curHash string
		if err := h.pool.QueryRow(r.Context(), `SELECT COALESCE(password_hash, '') FROM accounts WHERE id = $1`, claims.AccountID).Scan(&curHash); err != nil || curHash == "" || !auth.CheckPassword(curHash, req.CurrentPassword) {
			writeError(w, http.StatusBadRequest, "رمز عبور فعلی اشتباه است")
			return
		}
		pwHash, err := auth.HashPassword(req.Password)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "hash error")
			return
		}
		if _, err := h.pool.Exec(r.Context(), `UPDATE accounts SET password_hash = $1, updated_at = NOW() WHERE id = $2`, pwHash, claims.AccountID); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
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
		SELECT a.id, a.name, COALESCE(a.email, ''), COALESCE(a.mobile, ''), COALESCE(a.telegram_username, ''),
		       COALESCE(a.active_market_users, 0), a.role, a.wallet_balance, a.negative_grace_limit,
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
			&a.ID, &a.Name, &a.Email, &a.Mobile, &a.TelegramUsername, &a.ActiveMarketUsers,
			&a.Role, &a.WalletBalance,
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
		Name               string  `json:"name"`
		Password           string  `json:"password"`
		TelegramUsername   *string `json:"telegram_username"`
		Mobile             *string `json:"mobile"`
		Email              *string `json:"email"`
		NegativeGraceLimit float64 `json:"negative_grace_limit"`
		IsActive           bool    `json:"is_active"`
		SuspendUsers       bool    `json:"suspend_users"`
		ResumeUsers        bool    `json:"resume_users"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.Password != "" && len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "رمز عبور جدید باید حداقل ۶ کاراکتر باشد")
		return
	}
	cleanName := strings.TrimSpace(req.Name)
	if cleanName != "" {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET name = $1 WHERE id = $2`, cleanName, id)
	}
	if req.TelegramUsername != nil {
		tgClean := strings.TrimPrefix(strings.TrimSpace(*req.TelegramUsername), "@")
		if tgClean == "" {
			_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET telegram_username = '', telegram_id = NULL WHERE id = $1`, id)
		} else {
			_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET telegram_username = $1 WHERE id = $2`, tgClean, id)
		}
	}
	if req.Mobile != nil {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET mobile = $1 WHERE id = $2`, strings.TrimSpace(*req.Mobile), id)
	}
	if req.Email != nil {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET email = NULLIF($1, '') WHERE id = $2`, strings.TrimSpace(*req.Email), id)
	}
	if req.Password != "" {
		pwHash, err := auth.HashPassword(req.Password)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "hash error")
			return
		}
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET password_hash = $1 WHERE id = $2`, pwHash, id)
	}
	tx, err := h.pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	if _, err := tx.Exec(r.Context(), `
		UPDATE accounts SET negative_grace_limit = $1, is_active = $2, updated_at = NOW() WHERE id = $3
	`, req.NegativeGraceLimit, req.IsActive, id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.IsActive {
		if _, err := grantWelcomeCreditIfEligible(r.Context(), tx, id); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !req.IsActive && req.SuspendUsers {
		_, _ = h.syncSvc.BulkQueueResellerUsersStatus(r.Context(), id, false)
	} else if req.IsActive && req.ResumeUsers {
		_, _ = h.syncSvc.BulkQueueResellerUsersStatus(r.Context(), id, true)
	}
	writeJSON(w, http.StatusOK, map[string]string{"updated": id})
}

func (h *Handler) AdminCreateAccount(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		Name               string  `json:"name"`
		Mobile             string  `json:"mobile"`
		TelegramUsername   string  `json:"telegram_username"`
		Password           string  `json:"password"`
		Role               string  `json:"role"`
		NegativeGraceLimit float64 `json:"negative_grace_limit"`
		ResellerGroupID    string  `json:"reseller_group_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	req.Mobile = strings.TrimSpace(req.Mobile)
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		req.Name = req.Mobile
	}
	if req.Mobile == "" && req.Name == "" {
		writeError(w, http.StatusBadRequest, "شماره موبایل یا نام کاربری الزامی است")
		return
	}
	if len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "رمز عبور باید حداقل ۶ کاراکتر باشد")
		return
	}
	if req.Role != "reseller" && req.Role != "supplier" && req.Role != "superadmin" {
		req.Role = "reseller"
	}
	pwHash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "hash error")
		return
	}
	tgClean := strings.TrimPrefix(strings.TrimSpace(req.TelegramUsername), "@")

	var groupID any
	if strings.TrimSpace(req.ResellerGroupID) != "" {
		groupID = strings.TrimSpace(req.ResellerGroupID)
	}

	var newID string
	err = h.pool.QueryRow(r.Context(), `
		INSERT INTO accounts (name, mobile, telegram_username, password_hash, role, negative_grace_limit, reseller_group_id, is_active)
		VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
		RETURNING id::text
	`, req.Name, req.Mobile, tgClean, pwHash, req.Role, req.NegativeGraceLimit, groupID).Scan(&newID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "خطا در ایجاد حساب (احتمالاً موبایل یا نام تکراری است)")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": newID})
}

func (h *Handler) AdminGrantRole(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		Role string `json:"role"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	targetRole := strings.TrimSpace(req.Role)
	if targetRole != "reseller" && targetRole != "supplier" {
		writeError(w, http.StatusBadRequest, "نقش هدف باید reseller یا supplier باشد")
		return
	}

	var srcName, srcMobile, srcTg, srcEmail, srcHash, srcRole string
	var srcTgID int64
	err := h.pool.QueryRow(r.Context(), `
		SELECT name, COALESCE(mobile, ''), COALESCE(telegram_username, ''), COALESCE(telegram_id, 0), COALESCE(email, ''), password_hash, role
		FROM accounts WHERE id = $1
	`, id).Scan(&srcName, &srcMobile, &srcTg, &srcTgID, &srcEmail, &srcHash, &srcRole)
	if err != nil {
		writeError(w, http.StatusNotFound, "حساب کاربری یافت نشد")
		return
	}
	if srcRole == targetRole {
		writeError(w, http.StatusBadRequest, "کاربر هم‌اکنون این نقش را دارد")
		return
	}

	// Check if matching sibling account already exists
	var existingID string
	if srcMobile != "" {
		_ = h.pool.QueryRow(r.Context(), `SELECT id::text FROM accounts WHERE mobile = $1 AND role = $2 LIMIT 1`, srcMobile, targetRole).Scan(&existingID)
	}
	if existingID == "" && srcTg != "" {
		_ = h.pool.QueryRow(r.Context(), `SELECT id::text FROM accounts WHERE LOWER(telegram_username) = LOWER($1) AND role = $2 LIMIT 1`, srcTg, targetRole).Scan(&existingID)
	}
	if existingID == "" && srcTgID != 0 {
		_ = h.pool.QueryRow(r.Context(), `SELECT id::text FROM accounts WHERE telegram_id = $1 AND role = $2 LIMIT 1`, srcTgID, targetRole).Scan(&existingID)
	}
	if existingID != "" {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET is_active = TRUE WHERE id = $1`, existingID)
		writeJSON(w, http.StatusOK, map[string]string{"id": existingID, "role": targetRole})
		return
	}

	tx, err := h.pool.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback(r.Context())

	var mobileArg any
	if srcMobile != "" {
		mobileArg = srcMobile
	}
	var tgIDArg any
	if srcTgID != 0 {
		tgIDArg = srcTgID
	}

	newName := srcName
	var newID string
	err = tx.QueryRow(r.Context(), `
		INSERT INTO accounts (name, mobile, telegram_username, telegram_id, password_hash, role, is_active)
		VALUES ($1, $2, $3, $4, $5, $6, TRUE)
		RETURNING id::text
	`, newName, mobileArg, srcTg, tgIDArg, srcHash, targetRole).Scan(&newID)
	if err != nil {
		// Retry with role suffix if name collided
		_ = tx.Rollback(r.Context())
		tx, err = h.pool.Begin(r.Context())
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		defer tx.Rollback(r.Context())
		newName = srcName + "_" + targetRole
		err = tx.QueryRow(r.Context(), `
			INSERT INTO accounts (name, mobile, telegram_username, telegram_id, password_hash, role, is_active)
			VALUES ($1, $2, $3, $4, $5, $6, TRUE)
			RETURNING id::text
		`, newName, mobileArg, srcTg, tgIDArg, srcHash, targetRole).Scan(&newID)
		if err != nil {
			writeError(w, http.StatusBadRequest, "خطا در اعطای نقش دوم: "+err.Error())
			return
		}
	}

	if targetRole == "reseller" {
		_, _ = grantWelcomeCreditIfEligible(r.Context(), tx, newID)
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": newID, "role": targetRole})
}

func (h *Handler) AdminImpersonateAccount(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var acc models.Account
	err := h.pool.QueryRow(r.Context(), `
		SELECT id::text, name, COALESCE(email, ''), COALESCE(mobile, ''), COALESCE(telegram_username, ''), role, wallet_balance, negative_grace_limit, commission_rate, is_active
		FROM accounts WHERE id = $1
	`, id).Scan(&acc.ID, &acc.Name, &acc.Email, &acc.Mobile, &acc.TelegramUsername, &acc.Role, &acc.WalletBalance, &acc.NegativeGraceLimit, &acc.CommissionRate, &acc.IsActive)
	if err != nil {
		writeError(w, http.StatusNotFound, "account not found")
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
