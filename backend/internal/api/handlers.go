package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/crypto"
	"github.com/yuzservice/mixpanels/backend/internal/models"
	"github.com/yuzservice/mixpanels/backend/internal/panels"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

type Handler struct {
	pool                  *pgxpool.Pool
	cipher                *crypto.Cipher
	syncSvc               *service.SyncService
	walletSvc             *service.WalletService
	marketplaceSvc        *service.MarketplaceService
	backupSvc             *service.BackupService
	jwtSecret             string
	allowPrivatePanelURLs bool
}

func NewRouter(
	pool *pgxpool.Pool,
	cipher *crypto.Cipher,
	syncSvc *service.SyncService,
	walletSvc *service.WalletService,
	marketplaceSvc *service.MarketplaceService,
	backupSvc *service.BackupService,
	jwtSecret string,
	allowPrivate bool,
) http.Handler {
	h := &Handler{
		pool:                  pool,
		cipher:                cipher,
		syncSvc:               syncSvc,
		walletSvc:             walletSvc,
		marketplaceSvc:        marketplaceSvc,
		backupSvc:             backupSvc,
		jwtSecret:             jwtSecret,
		allowPrivatePanelURLs: allowPrivate,
	}

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins: []string{"*"},
		AllowedMethods: []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders: []string{"Accept", "Authorization", "Content-Type", "X-API-Key"},
	}))

	r.Get("/sub/{token}", h.ServeUnifiedSub)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", h.Health)
		r.Get("/sub-domains/verify", h.VerifySubDomainCaddy)
		r.Get("/media/{id}", h.ServeMedia)
		r.Post("/auth/login", h.Login)
		r.Post("/auth/register", h.Register)
		r.Post("/auth/telegram", h.TelegramMiniAppAuth)
		r.Post("/admin/token", h.PgAdminToken)

		r.Group(func(r chi.Router) {
			r.Use(func(next http.Handler) http.Handler {
				return auth.RequireAuthOrAPIKey(h.jwtSecret, h.pool, next)
			})

			r.Get("/auth/me", h.Me)
			r.Get("/auth/accounts", h.ListSwitchableAccounts)
			r.Post("/auth/switch", h.SwitchAccount)
			r.Put("/auth/me", h.UpdateMe)
			r.Post("/auth/me/avatar", h.UploadMyAvatar)
			r.Post("/wallet/receipt", h.UploadTopupReceipt)
			r.Get("/reseller/payment-card", h.GetRotatingPaymentCard)
			r.Get("/admin/payment-cards", h.AdminGetPaymentCards)
			r.Put("/admin/payment-cards", h.AdminSavePaymentCards)

			r.Get("/panels", h.ListPanels)
			r.Post("/panels", h.CreatePanel)
			r.Put("/panels/{id}", h.UpdatePanel)
			r.Patch("/panels/{id}/price", h.UpdatePanelPrice)
			r.Put("/panels/{id}/hidden-configs", h.UpdatePanelHiddenConfigs)
			r.Patch("/panels/{id}/offline-fallback", h.UpdatePanelOfflineFallback)
			r.Get("/settings/username-rule", h.GetUsernameRule)
			r.Put("/settings/username-rule", h.SaveUsernameRule)
			r.Get("/settings/ui", h.GetUISettings)
			r.Put("/settings/brand-name", h.SaveResellerBrandName)
			r.Get("/announcements", h.ListAnnouncements)
			r.Get("/admin/announcements", h.AdminListAnnouncements)
			r.Post("/admin/announcements", h.AdminCreateAnnouncement)
			r.Put("/admin/announcements/{id}", h.AdminUpdateAnnouncement)
			r.Delete("/admin/announcements/{id}", h.AdminDeleteAnnouncement)
			r.Post("/admin/media", h.AdminUploadMedia)
			r.Put("/admin/settings/ui", h.AdminSaveUISettings)
			r.Delete("/panels/{id}", h.DeletePanel)
			r.Post("/panels/{id}/test", h.TestPanel)
			r.Get("/panels/{id}/inbounds", h.ListPanelInbounds)

			r.Get("/panel-groups", h.ListPanelGroups)
			r.Post("/panel-groups", h.CreatePanelGroup)
			r.Put("/panel-groups/{id}", h.UpdatePanelGroup)
			r.Post("/panel-groups/{id}/sync", h.SyncPanelGroup)
			r.Delete("/panel-groups/{id}", h.DeletePanelGroup)

			r.Get("/reseller/stats", h.ResellerStats)
			r.Get("/reseller/settings", h.GetResellerSettings)
			r.Put("/reseller/settings", h.SaveResellerSettings)
			r.Get("/reseller/topups", h.ListResellerTopups)
			r.Post("/reseller/topups", h.CreateResellerTopup)
			r.Get("/reseller/hosts", h.ListResellerHosts)
			r.Put("/reseller/hosts", h.SaveResellerHosts)
			r.Post("/reseller/hosts/reset", h.ResetResellerHosts)
			r.Post("/reseller/hosts/refresh", h.RefreshResellerHosts)

			r.Get("/admin/topups", h.AdminListTopups)
			r.Post("/admin/topups/{id}/resolve", h.AdminResolveTopup)
			r.Get("/admin/sub-domains", h.AdminListSubDomains)
			r.Post("/admin/sub-domains", h.AdminCreateSubDomain)
			r.Patch("/admin/sub-domains/{id}", h.AdminToggleSubDomain)
			r.Post("/admin/sub-domains/{id}/rotate", h.AdminRotateSubDomainUsers)
			r.Delete("/admin/sub-domains/{id}", h.AdminDeleteSubDomain)
			r.Get("/admin/settings/domain", h.AdminGetPanelDomain)
			r.Put("/admin/settings/domain", h.AdminSetPanelDomain)
			r.Get("/admin/settings/telegram", h.AdminGetTelegramSettings)
			r.Put("/admin/settings/telegram", h.AdminSaveTelegramSettings)
			r.Put("/admin/settings/support", h.AdminSaveSupportContacts)
			r.Get("/support/info", h.GetSupportInfo)
			r.Get("/support/tickets", h.ListSupportTickets)
			r.Post("/support/tickets", h.CreateSupportTicket)
			r.Post("/admin/support/tickets/{id}/reply", h.AdminReplySupportTicket)

			r.Get("/users", h.ListUsers)
			r.Post("/users", h.CreateUser)
			r.Post("/users/bulk", h.BulkUsers)
			r.Post("/users/bulk-async", h.BulkUsersAsync)
			r.Put("/users/{id}", h.UpdateUser)
			r.Delete("/users/{id}", h.DeleteUser)
			r.Post("/users/{id}/sync", h.SyncUser)
			r.Post("/users/{id}/reset", h.ResetUserTraffic)
			r.Post("/users/{id}/renew", h.RenewUser)

			r.Get("/jobs", h.ListBulkJobs)
			r.Get("/jobs/{id}", h.GetBulkJob)

			r.Get("/groups", h.ListGroups)
			r.Post("/groups", h.CreateGroup)
			r.Delete("/groups/{id}", h.DeleteGroup)

			r.Get("/wallet/{accountId}", h.GetWallet)
			r.Post("/wallet/{accountId}/topup", h.TopupWallet)

			r.Get("/marketplace/tiers", h.ListTiers)
			r.Get("/marketplace/campaigns", h.ListCampaigns)

			r.Get("/apikeys", h.ListAPIKeys)
			r.Post("/apikeys", h.CreateAPIKey)
			r.Delete("/apikeys/{id}", h.DeleteAPIKey)

			r.Get("/supplier/stats", h.SupplierStats)
			r.Get("/supplier/payouts", h.ListSupplierPayouts)
			r.Post("/supplier/payouts", h.CreateSupplierPayout)

			r.Get("/admin/accounts", h.AdminListAccounts)
			r.Post("/admin/accounts", h.AdminCreateAccount)
			r.Put("/admin/accounts/{id}", h.AdminUpdateAccount)
			r.Post("/admin/accounts/{id}/impersonate", h.AdminImpersonateAccount)
			r.Post("/admin/accounts/{id}/grant-role", h.AdminGrantRole)
			r.Get("/admin/sync-errors", h.AdminListSyncErrors)
			r.Post("/admin/sync-errors/{id}/retry", h.AdminRetryUserSync)
			r.Post("/admin/sync-queue/{id}/retry", h.AdminRetrySyncQueueItem)
			r.Get("/admin/backup", h.AdminGetBackups)
			r.Put("/admin/backup/settings", h.AdminSaveBackupSettings)
			r.Post("/admin/backup/run", h.AdminRunBackup)
			r.Get("/admin/backup/download/{filename}", h.AdminDownloadBackup)
			r.Delete("/admin/backup/{filename}", h.AdminDeleteBackup)
			r.Put("/admin/accounts/{id}/reseller-group", h.AdminAssignResellerGroup)
			r.Get("/admin/reseller-groups", h.AdminListResellerGroups)
			r.Post("/admin/reseller-groups", h.AdminCreateResellerGroup)
			r.Put("/admin/reseller-groups/{id}", h.AdminUpdateResellerGroup)
			r.Delete("/admin/reseller-groups/{id}", h.AdminDeleteResellerGroup)
			r.Post("/admin/tiers", h.AdminCreateTier)
			r.Delete("/admin/tiers/{id}", h.AdminDeleteTier)
			r.Post("/admin/campaigns", h.AdminCreateCampaign)
			r.Delete("/admin/campaigns/{id}", h.AdminDeleteCampaign)
			r.Get("/admin/payouts", h.AdminListPayouts)
			r.Post("/admin/payouts/{id}/resolve", h.AdminResolvePayout)

			// PasarGuard / Marzban compatible endpoints (non-colliding root /api/* aliases)
			r.Get("/admin", h.PgAdminCurrent)
			r.Get("/system", h.PgSystemStats)
			r.Get("/groups/simple", h.PgListGroupsSimple)
			r.Get("/settings/general", h.PgGeneralSettings)
			r.Get("/user_template", h.PgListUserTemplates)
			r.Get("/user_template/{id}", h.PgGetUserTemplate)
			r.Get("/inbounds", h.PgListInbounds)
			r.Post("/user", h.PgCreateUser)
			r.Get("/user/{username}", h.PgGetUser)
			r.Put("/user/{username}", h.PgUpdateUser)
			r.Delete("/user/{username}", h.PgDeleteUser)
			r.Post("/user/{username}/reset", h.PgResetUser)
			r.Post("/user/{username}/revoke_sub", h.PgRevokeSub)
		})
	})

	// Dedicated PasarGuard / Marzban compatible base path: https://domain/pg
	r.Route("/pg/api", func(r chi.Router) {
		r.Post("/admin/token", h.PgAdminToken)
		r.Group(func(r chi.Router) {
			r.Use(func(next http.Handler) http.Handler {
				return auth.RequireAuthOrAPIKey(h.jwtSecret, h.pool, next)
			})
			r.Get("/admin", h.PgAdminCurrent)
			r.Get("/system", h.PgSystemStats)
			r.Get("/groups", h.PgListGroups)
			r.Get("/groups/simple", h.PgListGroupsSimple)
			r.Get("/settings/general", h.PgGeneralSettings)
			r.Get("/user_template", h.PgListUserTemplates)
			r.Get("/user_template/{id}", h.PgGetUserTemplate)
			r.Get("/inbounds", h.PgListInbounds)
			r.Get("/users", h.PgListUsers)
			r.Post("/user", h.PgCreateUser)
			r.Get("/user/{username}", h.PgGetUser)
			r.Put("/user/{username}", h.PgUpdateUser)
			r.Delete("/user/{username}", h.PgDeleteUser)
			r.Post("/user/{username}/reset", h.PgResetUser)
			r.Post("/user/{username}/revoke_sub", h.PgRevokeSub)
		})
	})

	return r
}

func (h *Handler) Health(w http.ResponseWriter, r *http.Request) {
	if err := h.pool.Ping(r.Context()); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"status": "unhealthy", "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "service": "mixpanels"})
}

func (h *Handler) ListPanels(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	query := `
		SELECT p.id, p.supplier_id, a.name, p.name, p.panel_type, p.base_url, p.auth_type, p.price_per_gb,
		       p.quality_score, p.quality_status, p.latency_ms, p.uptime_pct, p.cached_inbounds, p.cached_configs, p.is_active, p.panel_options, p.last_health_check, COALESCE(p.last_error, ''), p.created_at
		FROM panels p
		JOIN accounts a ON a.id = p.supplier_id `
	var args []any
	if claims != nil && claims.Role == "supplier" {
		query += `WHERE p.supplier_id = $1 `
		args = append(args, claims.AccountID)
	} else if claims != nil && claims.Role == "reseller" {
		query += `WHERE p.is_active = TRUE `
	}
	query += `ORDER BY p.quality_score DESC, p.created_at DESC`

	rows, err := h.pool.Query(r.Context(), query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	var resellerProfitRate float64
	var resellerPanelRates map[string]float64
	var allowedPanels map[string]bool
	if claims != nil && claims.Role == "reseller" {
		allowedPanels = h.resolveResellerAllowedPanels(r.Context(), claims.AccountID)
		var prRaw json.RawMessage
		if err := h.pool.QueryRow(r.Context(), `
			SELECT rg.profit_rate, COALESCE(rg.panel_profit_rates, '{}'::jsonb)
			FROM accounts a
			JOIN reseller_groups rg ON rg.id = a.reseller_group_id
			WHERE a.id = $1
		`, claims.AccountID).Scan(&resellerProfitRate, &prRaw); err != nil {
			_ = h.pool.QueryRow(r.Context(), `
				SELECT profit_rate, COALESCE(panel_profit_rates, '{}'::jsonb) FROM reseller_groups WHERE is_default = TRUE LIMIT 1
			`).Scan(&resellerProfitRate, &prRaw)
		}
		if len(prRaw) > 0 {
			_ = json.Unmarshal(prRaw, &resellerPanelRates)
		}
	}

	var out []models.Panel
	for rows.Next() {
		var p models.Panel
		if err := rows.Scan(
			&p.ID, &p.SupplierID, &p.SupplierName, &p.Name, &p.PanelType, &p.BaseURL, &p.AuthType,
			&p.PricePerGB, &p.QualityScore, &p.QualityStatus, &p.LatencyMS, &p.UptimePct, &p.CachedInbounds, &p.CachedConfigs, &p.IsActive, &p.PanelOptions,
			&p.LastHealthCheck, &p.LastError, &p.CreatedAt,
		); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if claims != nil && claims.Role == "reseller" {
			if len(allowedPanels) > 0 && !allowedPanels[p.ID] {
				continue
			}
			p.BaseURL = ""
			p.LastError = ""
			effRate := service.ResolveResellerProfitRate(resellerProfitRate, resellerPanelRates, p.ID)
			if effRate > 0 {
				p.PricePerGB = math.Round(p.PricePerGB * (1.0 + effRate))
			}
		}
		out = append(out, p)
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) CreatePanel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SupplierID   string                  `json:"supplier_id"`
		Name         string                  `json:"name"`
		PanelType    string                  `json:"panel_type"`
		BaseURL      string                  `json:"base_url"`
		AuthType     string                  `json:"auth_type"`
		Credentials  models.PanelCredentials `json:"credentials"`
		PricePerGB   float64                 `json:"price_per_gb"`
		PanelOptions map[string]any          `json:"panel_options"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	claims := auth.ClaimsFromContext(r.Context())
	if claims != nil && claims.Role == "supplier" {
		req.SupplierID = claims.AccountID
	} else if req.SupplierID == "" {
		req.SupplierID = "11111111-1111-1111-1111-111111111111"
	}
	if req.AuthType == "" {
		req.AuthType = "password"
	}
	if err := panels.ValidatePanelURL(req.BaseURL, h.allowPrivatePanelURLs); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	credsJSON, _ := json.Marshal(req.Credentials)
	encCreds, err := h.cipher.Encrypt(string(credsJSON))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "encryption error")
		return
	}
	optsJSON, _ := json.Marshal(req.PanelOptions)
	if len(optsJSON) == 0 || string(optsJSON) == "null" {
		optsJSON = []byte("{}")
	}

	var id string
	err = h.pool.QueryRow(r.Context(), `
		INSERT INTO panels (supplier_id, name, panel_type, base_url, auth_type, encrypted_credentials, price_per_gb, panel_options)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id
	`, req.SupplierID, req.Name, req.PanelType, strings.TrimRight(req.BaseURL, "/"), req.AuthType, encCreds, req.PricePerGB, optsJSON).Scan(&id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": id})
}

func (h *Handler) UpdatePanel(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req struct {
		Name         string                  `json:"name"`
		PanelType    string                  `json:"panel_type"`
		BaseURL      string                  `json:"base_url"`
		AuthType     string                  `json:"auth_type"`
		Credentials  models.PanelCredentials `json:"credentials"`
		PricePerGB   float64                 `json:"price_per_gb"`
		IsActive     bool                    `json:"is_active"`
		PanelOptions map[string]any          `json:"panel_options"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := panels.ValidatePanelURL(req.BaseURL, h.allowPrivatePanelURLs); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	optsJSON, _ := json.Marshal(req.PanelOptions)
	if len(optsJSON) == 0 || string(optsJSON) == "null" {
		optsJSON = []byte("{}")
	}

	hasNewCreds := req.Credentials.Username != "" || req.Credentials.Password != "" || req.Credentials.Token != ""
	if hasNewCreds {
		if req.AuthType == "password" && (req.Credentials.Username == "" || req.Credentials.Password == "") {
			var encOld string
			if err := h.pool.QueryRow(r.Context(), `SELECT encrypted_credentials FROM panels WHERE id = $1`, id).Scan(&encOld); err == nil && encOld != "" {
				if plainOld, derr := h.cipher.Decrypt(encOld); derr == nil {
					var oldCreds models.PanelCredentials
					if json.Unmarshal([]byte(plainOld), &oldCreds) == nil {
						if req.Credentials.Username == "" {
							req.Credentials.Username = oldCreds.Username
						}
						if req.Credentials.Password == "" {
							req.Credentials.Password = oldCreds.Password
						}
					}
				}
			}
		}
		credsJSON, _ := json.Marshal(req.Credentials)
		encCreds, err := h.cipher.Encrypt(string(credsJSON))
		if err != nil {
			writeError(w, http.StatusInternalServerError, "encryption error")
			return
		}
		_, err = h.pool.Exec(r.Context(), `
			UPDATE panels
			SET name = $1, panel_type = $2, base_url = $3, auth_type = $4, encrypted_credentials = $5,
			    price_per_gb = $6, is_active = $7, panel_options = COALESCE(panel_options, '{}'::jsonb) || $8::jsonb, updated_at = NOW()
			WHERE id = $9
		`, req.Name, req.PanelType, strings.TrimRight(req.BaseURL, "/"), req.AuthType, encCreds, req.PricePerGB, req.IsActive, optsJSON, id)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	} else {
		_, err := h.pool.Exec(r.Context(), `
			UPDATE panels
			SET name = $1, panel_type = $2, base_url = $3, auth_type = $4,
			    price_per_gb = $5, is_active = $6, panel_options = COALESCE(panel_options, '{}'::jsonb) || $7::jsonb, updated_at = NOW()
			WHERE id = $8
		`, req.Name, req.PanelType, strings.TrimRight(req.BaseURL, "/"), req.AuthType, req.PricePerGB, req.IsActive, optsJSON, id)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	h.syncSvc.InvalidateAllSubCache(r.Context())
	writeJSON(w, http.StatusOK, map[string]string{"updated": id})
}

func (h *Handler) DeletePanel(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if _, err := h.pool.Exec(r.Context(), `DELETE FROM panels WHERE id = $1`, id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (h *Handler) TestPanel(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	prov, _, err := h.syncSvc.LoadProvider(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	inbounds, testErr := prov.ListInbounds(r.Context())

	status, lastErr := "healthy", ""
	if testErr != nil {
		status, lastErr = "down", testErr.Error()
	}
	if len(inbounds) > 0 {
		inbJSON, _ := json.Marshal(inbounds)
		_, _ = h.pool.Exec(r.Context(), `
			UPDATE panels
			SET quality_status = $1,
			    quality_score = CASE WHEN $1 = 'healthy' THEN GREATEST(quality_score, 85) ELSE quality_score END,
			    cached_inbounds = $2, last_error = $3, last_health_check = NOW(), updated_at = NOW()
			WHERE id = $4
		`, status, inbJSON, lastErr, id)
	} else {
		_, _ = h.pool.Exec(r.Context(), `
			UPDATE panels
			SET quality_status = $1,
			    quality_score = CASE WHEN $1 = 'healthy' THEN GREATEST(quality_score, 85) ELSE quality_score END,
			    last_error = $2, last_health_check = NOW(), updated_at = NOW()
			WHERE id = $3
		`, status, lastErr, id)
	}

	// Probe configs in the background so "تست و ورودی‌ها" responds immediately without waiting 20-60s for Xray probing.
	go func(panelID string) {
		bgCtx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		defer cancel()
		configs, tcpLatency := h.syncSvc.ProbePanelConfigs(bgCtx, prov, panelID)
		if len(configs) > 0 {
			cfgJSON, _ := json.Marshal(configs)
			_, _ = h.pool.Exec(bgCtx, `
				UPDATE panels SET cached_configs = $1, latency_ms = $2, updated_at = NOW() WHERE id = $3
			`, cfgJSON, tcpLatency, panelID)
		}
	}(id)

	if testErr != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "error": testErr.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "healthy", "inbounds_count": len(inbounds)})
}

// UpdatePanelHiddenConfigs allows superadmin to hide info/timeout configs from supplier showcase & latency averaging.
func (h *Handler) UpdatePanelHiddenConfigs(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		HiddenConfigs []string `json:"hidden_configs"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	hiddenSet := make(map[string]bool, len(req.HiddenConfigs))
	cleanList := make([]string, 0, len(req.HiddenConfigs))
	for _, rm := range req.HiddenConfigs {
		rm = strings.TrimSpace(rm)
		if rm != "" && !hiddenSet[rm] {
			hiddenSet[rm] = true
			cleanList = append(cleanList, rm)
		}
	}

	var optsRaw, cfgRaw json.RawMessage
	if err := h.pool.QueryRow(r.Context(), `
		SELECT COALESCE(panel_options, '{}'::jsonb), COALESCE(cached_configs, '[]'::jsonb)
		FROM panels WHERE id = $1
	`, id).Scan(&optsRaw, &cfgRaw); err != nil {
		writeError(w, http.StatusNotFound, "panel not found")
		return
	}

	opts := map[string]any{}
	_ = json.Unmarshal(optsRaw, &opts)
	opts["hidden_configs"] = cleanList
	newOptsJSON, _ := json.Marshal(opts)

	// Recompute average latency excluding hidden configs
	isHidden := service.BuildHiddenConfigMatcher(cleanList)
	var cfgs []struct {
		Remark    string `json:"remark"`
		LatencyMs int    `json:"latency_ms"`
	}
	_ = json.Unmarshal(cfgRaw, &cfgs)
	sum, count := 0, 0
	for _, c := range cfgs {
		if isHidden(c.Remark) {
			continue
		}
		if c.LatencyMs > 0 {
			sum += c.LatencyMs
			count++
		}
	}
	avgLat := 0
	if count > 0 {
		avgLat = sum / count
	}

	_, err := h.pool.Exec(r.Context(), `
		UPDATE panels SET panel_options = $1, latency_ms = $2, updated_at = NOW() WHERE id = $3
	`, newOptsJSON, avgLat, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.syncSvc.InvalidateAllSubCache(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "hidden_configs": cleanList, "latency_ms": avgLat})
}

func (h *Handler) UpdatePanelOfflineFallback(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		KeepConfigsWhenOffline bool      `json:"keep_configs_when_offline"`
		OfflineSubBaseURL      *string   `json:"offline_sub_base_url,omitempty"`
		OfflineFallbackLinks   *[]string `json:"offline_fallback_links,omitempty"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}

	var optsRaw json.RawMessage
	if err := h.pool.QueryRow(r.Context(), `SELECT COALESCE(panel_options, '{}'::jsonb) FROM panels WHERE id = $1`, id).Scan(&optsRaw); err != nil {
		writeError(w, http.StatusNotFound, "panel not found")
		return
	}

	opts := map[string]any{}
	_ = json.Unmarshal(optsRaw, &opts)
	opts["keep_configs_when_offline"] = req.KeepConfigsWhenOffline
	if req.OfflineSubBaseURL != nil {
		opts["offline_sub_base_url"] = strings.TrimRight(strings.TrimSpace(*req.OfflineSubBaseURL), "/")
	}
	if req.OfflineFallbackLinks != nil {
		clean := make([]string, 0, len(*req.OfflineFallbackLinks))
		for _, l := range *req.OfflineFallbackLinks {
			if t := strings.TrimSpace(l); t != "" {
				clean = append(clean, t)
			}
		}
		opts["offline_fallback_links"] = clean
	}
	newOptsJSON, _ := json.Marshal(opts)

	if _, err := h.pool.Exec(r.Context(), `UPDATE panels SET panel_options = $1, updated_at = NOW() WHERE id = $2`, newOptsJSON, id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.syncSvc.InvalidateAllSubCache(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":                        true,
		"keep_configs_when_offline": req.KeepConfigsWhenOffline,
	})
}

type usernameRulePayload struct {
	Prefix      string `json:"prefix"`
	SuffixMode  string `json:"suffix_mode"` // none | random4 | random_digits | custom
	SuffixValue string `json:"suffix_value"`
	Scope       string `json:"scope,omitempty"` // global | personal
}

func (h *Handler) GetUsernameRule(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	scope := r.URL.Query().Get("scope")
	key := "username_rule_" + claims.AccountID
	if scope == "global" && claims.Role == "superadmin" {
		key = "username_rule_global"
	}
	rule := usernameRulePayload{SuffixMode: "random_digits"}
	var raw string
	if err := h.pool.QueryRow(r.Context(), `SELECT value FROM system_settings WHERE key = $1`, key).Scan(&raw); err == nil && raw != "" {
		_ = json.Unmarshal([]byte(raw), &rule)
	} else if scope != "global" {
		// Fall back to global rule if reseller hasn't customized yet
		if err2 := h.pool.QueryRow(r.Context(), `SELECT value FROM system_settings WHERE key = 'username_rule_global'`).Scan(&raw); err2 == nil && raw != "" {
			_ = json.Unmarshal([]byte(raw), &rule)
		}
	}
	writeJSON(w, http.StatusOK, rule)
}

func (h *Handler) SaveUsernameRule(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req usernameRulePayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	req.Prefix = strings.TrimSpace(req.Prefix)
	if req.Prefix == "" {
		writeError(w, http.StatusBadRequest, "پیشوند نام کاربری اجباری است")
		return
	}
	switch req.SuffixMode {
	case "none", "random4", "random_digits", "custom":
	default:
		req.SuffixMode = "random_digits"
	}
	key := "username_rule_" + claims.AccountID
	if req.Scope == "global" {
		if claims.Role != "superadmin" {
			writeError(w, http.StatusForbidden, "superadmin only")
			return
		}
		key = "username_rule_global"
	}
	req.Scope = ""
	b, _ := json.Marshal(req)
	_, err := h.pool.Exec(r.Context(), `
		INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
	`, key, string(b))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "rule": req})
}

func (h *Handler) ListPanelInbounds(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	prov, _, err := h.syncSvc.LoadProvider(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	inbounds, err := prov.ListInbounds(r.Context())
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, inbounds)
}

func (h *Handler) ListUsers(w http.ResponseWriter, r *http.Request) {
	if isPgBotRequest(r) {
		h.PgListUsers(w, r)
		return
	}
	resellerID := ""
	if claims := auth.ClaimsFromContext(r.Context()); claims != nil && claims.Role == "reseller" {
		resellerID = claims.AccountID
	}
	users, err := h.syncSvc.ListSubUsers(r.Context(), resellerID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, users)
}

func (h *Handler) CreateUser(w http.ResponseWriter, r *http.Request) {
	var req service.CreateMultiPanelUserInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if claims := auth.ClaimsFromContext(r.Context()); claims != nil && claims.Role == "reseller" {
		req.ResellerID = claims.AccountID
		if (req.PanelGroupID == nil || *req.PanelGroupID == "") && len(req.PanelIDs) == 0 {
			if defaultPG := h.resolveResellerDefaultPanelGroup(r.Context(), claims.AccountID); defaultPG != "" {
				req.PanelGroupID = &defaultPG
			}
		}
		allowedPG := h.resolveResellerAllowedPanelGroups(r.Context(), claims.AccountID)
		if req.PanelGroupID != nil && *req.PanelGroupID != "" {
			if len(allowedPG) > 0 && !allowedPG[*req.PanelGroupID] {
				writeError(w, http.StatusForbidden, "شما مجاز به استفاده از این گروه سرور نیستید")
				return
			}
		} else if len(allowedPG) > 0 {
			writeError(w, http.StatusForbidden, "انتخاب گروه سرور مجاز الزامی است")
			return
		}
		if allowed := h.resolveResellerAllowedPanels(r.Context(), claims.AccountID); len(allowed) > 0 && len(req.PanelIDs) > 0 {
			filtered := make([]string, 0, len(req.PanelIDs))
			for _, pid := range req.PanelIDs {
				if allowed[pid] {
					filtered = append(filtered, pid)
				}
			}
			if len(filtered) == 0 {
				writeError(w, http.StatusForbidden, "شما مجاز به استفاده از پنل‌های انتخاب‌شده نیستید")
				return
			}
			req.PanelIDs = filtered
		}
	} else if req.ResellerID == "" {
		req.ResellerID = "22222222-2222-2222-2222-222222222222"
	}
	user, err := h.syncSvc.CreateMultiPanelUser(r.Context(), req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, user)
}

func (h *Handler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req service.UpdateMultiPanelUserInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	user, err := h.syncSvc.UpdateMultiPanelUser(r.Context(), id, req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, user)
}

func (h *Handler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.syncSvc.DeleteMultiPanelUser(r.Context(), id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (h *Handler) SyncUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	user, err := h.syncSvc.SyncUserTraffic(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, user)
}

func (h *Handler) ResetUserTraffic(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	user, err := h.syncSvc.ResetUserTraffic(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, user)
}

func (h *Handler) RenewUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req service.RenewUserInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	user, err := h.syncSvc.RenewUser(r.Context(), id, req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, user)
}

func prioritizeDefaultPanelGroup(groups []models.PanelGroup, defaultID string) {
	if defaultID == "" || len(groups) < 2 {
		return
	}
	for i := range groups {
		if groups[i].ID == defaultID {
			if i > 0 {
				target := groups[i]
				copy(groups[1:i+1], groups[0:i])
				groups[0] = target
			}
			return
		}
	}
}

func (h *Handler) ListPanelGroups(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	query := `
		SELECT pg.id, pg.owner_id, pg.is_recommended, pg.name, pg.color, COALESCE(pg.config_filters, '{}'::jsonb), pg.created_at,
		       COALESCE(array_agg(pgm.panel_id::text) FILTER (WHERE pgm.panel_id IS NOT NULL), '{}')
		FROM panel_groups pg
		LEFT JOIN panel_group_members pgm ON pgm.group_id = pg.id
		GROUP BY pg.id ORDER BY pg.is_recommended DESC, pg.name ASC`

	rows, err := h.pool.Query(r.Context(), query)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()
	var allowedPG map[string]bool
	if claims != nil && claims.Role == "reseller" {
		allowedPG = h.resolveResellerAllowedPanelGroups(r.Context(), claims.AccountID)
	}
	var out []models.PanelGroup
	for rows.Next() {
		var g models.PanelGroup
		var cfRaw json.RawMessage
		if err := rows.Scan(&g.ID, &g.OwnerID, &g.IsRecommended, &g.Name, &g.Color, &cfRaw, &g.CreatedAt, &g.PanelIDs); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if len(allowedPG) > 0 && !allowedPG[g.ID] {
			continue
		}
		if len(cfRaw) > 0 {
			_ = json.Unmarshal(cfRaw, &g.ConfigFilters)
		}
		out = append(out, g)
	}
	if claims != nil && claims.Role == "reseller" {
		prioritizeDefaultPanelGroup(out, h.resolveResellerDefaultPanelGroup(r.Context(), claims.AccountID))
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) CreatePanelGroup(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil || claims.Role != "superadmin" {
		writeError(w, http.StatusForbidden, "ساخت گروه جدید فعلاً فقط توسط مدیریت انجام می‌شود")
		return
	}
	var req struct {
		Name          string              `json:"name"`
		Color         string              `json:"color"`
		PanelIDs      []string            `json:"panel_ids"`
		ConfigFilters map[string][]string `json:"config_filters"`
		IsRecommended bool                `json:"is_recommended"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	if req.Color == "" {
		req.Color = "#0ea5e9"
	}
	isRec := false
	var ownerID *string
	if claims != nil {
		ownerID = &claims.AccountID
		if claims.Role == "superadmin" && req.IsRecommended {
			isRec = true
		}
	}
	cfJSON, _ := json.Marshal(req.ConfigFilters)
	if len(cfJSON) == 0 || string(cfJSON) == "null" {
		cfJSON = []byte("{}")
	}
	var id string
	err := h.pool.QueryRow(r.Context(), `
		INSERT INTO panel_groups (owner_id, is_recommended, name, color, config_filters) VALUES ($1, $2, $3, $4, $5) RETURNING id
	`, ownerID, isRec, strings.TrimSpace(req.Name), req.Color, cfJSON).Scan(&id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	for _, pid := range req.PanelIDs {
		_, _ = h.pool.Exec(r.Context(), `
			INSERT INTO panel_group_members (group_id, panel_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
		`, id, pid)
	}
	writeJSON(w, http.StatusCreated, map[string]string{"id": id})
}

func (h *Handler) UpdatePanelGroup(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil || claims.Role != "superadmin" {
		writeError(w, http.StatusForbidden, "ویرایش گروه فعلاً فقط توسط مدیریت انجام می‌شود")
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		Name          string              `json:"name"`
		Color         string              `json:"color"`
		PanelIDs      []string            `json:"panel_ids"`
		ConfigFilters map[string][]string `json:"config_filters"`
		IsRecommended bool                `json:"is_recommended"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	if req.Color == "" {
		req.Color = "#0ea5e9"
	}
	cfJSON, _ := json.Marshal(req.ConfigFilters)
	if len(cfJSON) == 0 || string(cfJSON) == "null" {
		cfJSON = []byte("{}")
	}

	var tag int64
	if claims != nil && claims.Role != "superadmin" {
		res, err := h.pool.Exec(r.Context(), `
			UPDATE panel_groups SET name = $1, color = $2, config_filters = $3 WHERE id = $4 AND owner_id = $5
		`, strings.TrimSpace(req.Name), req.Color, cfJSON, id, claims.AccountID)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		tag = res.RowsAffected()
	} else {
		res, err := h.pool.Exec(r.Context(), `
			UPDATE panel_groups SET name = $1, color = $2, is_recommended = $3, config_filters = $4 WHERE id = $5
		`, strings.TrimSpace(req.Name), req.Color, req.IsRecommended, cfJSON, id)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		tag = res.RowsAffected()
	}
	if tag == 0 {
		writeError(w, http.StatusNotFound, "group not found or access denied")
		return
	}

	var ownerID string
	_ = h.pool.QueryRow(r.Context(), `SELECT owner_id::text FROM panel_groups WHERE id = $1`, id).Scan(&ownerID)

	oldRows, _ := h.pool.Query(r.Context(), `SELECT panel_id::text FROM panel_group_members WHERE group_id = $1`, id)
	var oldPanelIDs []string
	if oldRows != nil {
		for oldRows.Next() {
			var pid string
			if oldRows.Scan(&pid) == nil {
				oldPanelIDs = append(oldPanelIDs, pid)
			}
		}
		oldRows.Close()
	}

	_, _ = h.pool.Exec(r.Context(), `DELETE FROM panel_group_members WHERE group_id = $1`, id)
	for _, pid := range req.PanelIDs {
		_, _ = h.pool.Exec(r.Context(), `
			INSERT INTO panel_group_members (group_id, panel_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
		`, id, pid)
	}
	if len(req.PanelIDs) > 0 {
		_, _ = h.pool.Exec(r.Context(), `
			UPDATE sub_users su
			SET panel_group_id = $1
			WHERE su.panel_group_id IS NULL
			  AND EXISTS (
			    SELECT 1 FROM user_panel_accounts upa
			    WHERE upa.sub_user_id = su.id AND upa.is_active = TRUE
			  )
			  AND NOT EXISTS (
			    SELECT 1 FROM user_panel_accounts upa
			    WHERE upa.sub_user_id = su.id AND upa.is_active = TRUE
			      AND NOT (upa.panel_id = ANY($2::uuid[]))
			  )
		`, id, req.PanelIDs)
	}

	h.syncSvc.InvalidateGroupSubCache(r.Context(), id)
	_, _ = h.pool.Exec(r.Context(), `
		UPDATE user_panel_accounts upa
		SET is_active = FALSE, updated_at = NOW()
		FROM sub_users su
		WHERE upa.sub_user_id = su.id
		  AND su.panel_group_id = $1
		  AND upa.is_active = TRUE
		  AND NOT (upa.panel_id = ANY($2::uuid[]))
	`, id, req.PanelIDs)

	var userCount int
	_ = h.pool.QueryRow(r.Context(), `SELECT COUNT(*) FROM sub_users WHERE panel_group_id = $1`, id).Scan(&userCount)
	if userCount <= 20 {
		go h.syncSvc.SyncPanelGroupUsers(context.Background(), id, req.PanelIDs, oldPanelIDs, ownerID)
	}
	h.syncSvc.InvalidateAllSubCache(r.Context())
	writeJSON(w, http.StatusOK, map[string]string{"updated": id})
}

func (h *Handler) SyncPanelGroup(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	id := chi.URLParam(r, "id")

	var ownerID string
	var isRec bool
	err := h.pool.QueryRow(r.Context(), `
		SELECT COALESCE(owner_id::text, ''), COALESCE(is_recommended, FALSE)
		FROM panel_groups WHERE id = $1
	`, id).Scan(&ownerID, &isRec)
	if err != nil {
		writeError(w, http.StatusNotFound, "group not found")
		return
	}
	if claims != nil && claims.Role != "superadmin" && ownerID != claims.AccountID && !isRec {
		writeError(w, http.StatusForbidden, "access denied")
		return
	}

	rows, err := h.pool.Query(r.Context(), `SELECT panel_id::text FROM panel_group_members WHERE group_id = $1`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	var panelIDs []string
	for rows.Next() {
		var pid string
		if rows.Scan(&pid) == nil {
			panelIDs = append(panelIDs, pid)
		}
	}
	rows.Close()

	if len(panelIDs) == 0 {
		writeError(w, http.StatusBadRequest, "group has no panels")
		return
	}

	go func(groupID string, pIDs []string, oID string) {
		syncCtx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
		defer cancel()
		h.syncSvc.SyncPanelGroupUsers(syncCtx, groupID, pIDs, pIDs, oID)
	}(id, panelIDs, ownerID)
	writeJSON(w, http.StatusOK, map[string]bool{"synced": true})
}

func (h *Handler) DeletePanelGroup(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil || claims.Role != "superadmin" {
		writeError(w, http.StatusForbidden, "حذف گروه فعلاً فقط توسط مدیریت انجام می‌شود")
		return
	}
	id := chi.URLParam(r, "id")
	if claims != nil && claims.Role != "superadmin" {
		_, _ = h.pool.Exec(r.Context(), `DELETE FROM panel_groups WHERE id = $1 AND owner_id = $2`, id, claims.AccountID)
	} else {
		_, _ = h.pool.Exec(r.Context(), `DELETE FROM panel_groups WHERE id = $1`, id)
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (h *Handler) AdminListSyncErrors(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	type syncErrItem struct {
		ID        string    `json:"id"`
		SubUserID string    `json:"sub_user_id"`
		Username  string    `json:"username"`
		PanelName string    `json:"panel_name"`
		PanelType string    `json:"panel_type"`
		SyncError string    `json:"sync_error"`
		UpdatedAt time.Time `json:"updated_at"`
	}
	type bulkJobItem struct {
		ID         string    `json:"id"`
		Action     string    `json:"action"`
		Status     string    `json:"status"`
		TotalCount int       `json:"total_count"`
		DoneCount  int       `json:"done_count"`
		ErrorCount int       `json:"error_count"`
		CreatedAt  time.Time `json:"created_at"`
	}
	var syncErrors []syncErrItem
	rows, err := h.pool.Query(r.Context(), `
		SELECT upa.id::text, upa.sub_user_id::text, su.username, p.name, p.panel_type, COALESCE(upa.sync_error, ''), upa.updated_at
		FROM user_panel_accounts upa
		JOIN sub_users su ON su.id = upa.sub_user_id
		JOIN panels p ON p.id = upa.panel_id
		WHERE upa.sync_status = 'error' AND upa.is_active = TRUE
		ORDER BY upa.updated_at DESC
		LIMIT 30
	`)
	if err == nil {
		for rows.Next() {
			var it syncErrItem
			if rows.Scan(&it.ID, &it.SubUserID, &it.Username, &it.PanelName, &it.PanelType, &it.SyncError, &it.UpdatedAt) == nil {
				syncErrors = append(syncErrors, it)
			}
		}
		rows.Close()
	}
	var bulkJobs []bulkJobItem
	bRows, berr := h.pool.Query(r.Context(), `
		SELECT id::text, action, status, total_count, done_count, error_count, created_at
		FROM bulk_jobs
		ORDER BY created_at DESC
		LIMIT 15
	`)
	if berr == nil {
		for bRows.Next() {
			var bj bulkJobItem
			if bRows.Scan(&bj.ID, &bj.Action, &bj.Status, &bj.TotalCount, &bj.DoneCount, &bj.ErrorCount, &bj.CreatedAt) == nil {
				bulkJobs = append(bulkJobs, bj)
			}
		}
		bRows.Close()
	}
	syncQueue, _ := h.syncSvc.ListSyncQueue(r.Context(), 50)
	writeJSON(w, http.StatusOK, map[string]any{
		"sync_errors": syncErrors,
		"bulk_jobs":   bulkJobs,
		"sync_queue":  syncQueue,
	})
}

func (h *Handler) AdminRetrySyncQueueItem(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	queueID := chi.URLParam(r, "id")
	if err := h.syncSvc.RetrySyncQueueItem(r.Context(), queueID); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "completed"})
}

func (h *Handler) AdminRetryUserSync(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	userID := chi.URLParam(r, "id")
	user, err := h.syncSvc.SyncUserTraffic(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, user)
}

func (h *Handler) BulkUsers(w http.ResponseWriter, r *http.Request) {
	var req service.BulkUsersInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	count, err := h.syncSvc.BulkUsers(r.Context(), req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"processed": count})
}

func (h *Handler) BulkUsersAsync(w http.ResponseWriter, r *http.Request) {
	var req service.BulkJobRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	job, err := h.syncSvc.StartBulkJob(r.Context(), req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, job)
}

func (h *Handler) ListBulkJobs(w http.ResponseWriter, r *http.Request) {
	jobs, err := h.syncSvc.ListBulkJobs(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, jobs)
}

func (h *Handler) GetBulkJob(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	job, err := h.syncSvc.GetBulkJob(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (h *Handler) ListGroups(w http.ResponseWriter, r *http.Request) {
	if isPgBotRequest(r) {
		h.PgListGroups(w, r)
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT ug.id, ug.reseller_id, ug.name, ug.color, ug.description, ug.created_at,
		       COUNT(su.id) AS user_count
		FROM user_groups ug
		LEFT JOIN sub_users su ON su.group_id = ug.id
		GROUP BY ug.id
		ORDER BY ug.name ASC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer rows.Close()

	var out []models.UserGroup
	for rows.Next() {
		var g models.UserGroup
		if err := rows.Scan(&g.ID, &g.ResellerID, &g.Name, &g.Color, &g.Description, &g.CreatedAt, &g.UserCount); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		out = append(out, g)
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) CreateGroup(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ResellerID  string `json:"reseller_id"`
		Name        string `json:"name"`
		Color       string `json:"color"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	if req.ResellerID == "" {
		req.ResellerID = "22222222-2222-2222-2222-222222222222"
	}
	if req.Color == "" {
		req.Color = "#6366f1"
	}
	var g models.UserGroup
	err := h.pool.QueryRow(r.Context(), `
		INSERT INTO user_groups (reseller_id, name, color, description)
		VALUES ($1, $2, $3, $4)
		RETURNING id, reseller_id, name, color, description, created_at
	`, req.ResellerID, strings.TrimSpace(req.Name), req.Color, req.Description).Scan(
		&g.ID, &g.ResellerID, &g.Name, &g.Color, &g.Description, &g.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, g)
}

func (h *Handler) DeleteGroup(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if _, err := h.pool.Exec(r.Context(), `DELETE FROM user_groups WHERE id = $1`, id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (h *Handler) GetWallet(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "accountId")
	acc, err := h.walletSvc.GetAccount(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	ledger, _ := h.walletSvc.ListLedger(r.Context(), id, 50)
	writeJSON(w, http.StatusOK, map[string]any{
		"account": acc,
		"ledger":  ledger,
	})
}

func (h *Handler) TopupWallet(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "accountId")
	var req struct {
		Amount      float64 `json:"amount"`
		Description string  `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Amount == 0 {
		writeError(w, http.StatusBadRequest, "amount must be non-zero")
		return
	}
	if req.Amount < 0 && !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "only superadmin can deduct wallet balance")
		return
	}
	entryType := "topup"
	if req.Amount < 0 {
		entryType = "adjustment"
	}
	if req.Description == "" {
		if req.Amount < 0 {
			req.Description = "کسر دستی توسط سوپرادمین"
		} else {
			req.Description = "Manual MVP Topup"
		}
	}
	bal, _, err := h.walletSvc.ApplyLedgerEntry(r.Context(), id, req.Amount, entryType, "", req.Description)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"wallet_balance": bal})
}

func (h *Handler) ServeUnifiedSub(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	encoded, user, err := h.syncSvc.BuildUnifiedSubscription(r.Context(), token)
	if err != nil || user == nil {
		http.Error(w, "subscription not found", http.StatusNotFound)
		return
	}
	if user.Status != "active" {
		http.Error(w, "subscription "+user.Status, http.StatusForbidden)
		return
	}
	var expireSec int64
	if user.ExpireAt != nil {
		expireSec = user.ExpireAt.Unix()
	} else if user.OnHoldDays > 0 {
		expireSec = time.Now().Add(time.Duration(user.OnHoldDays) * 24 * time.Hour).Unix()
	}
	subTitle := getResellerSubTitle(r.Context(), h.pool, user.ResellerID)
	profileTitle := subTitle + " - " + user.Username
	w.Header().Set("Profile-Title", "base64:"+base64.StdEncoding.EncodeToString([]byte(profileTitle)))
	w.Header().Set("Profile-Update-Interval", "1")
	w.Header().Set("Subscription-Userinfo", fmt.Sprintf(
		"upload=0; download=%d; total=%d; expire=%d",
		user.UsedBytes, user.DataLimitBytes, expireSec,
	))
	if r.URL.Query().Get("raw") != "1" && strings.Contains(r.Header.Get("Accept"), "text/html") {
		renderSubHTML(w, r, user, encoded, subTitle)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(encoded))
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg, "timestamp": time.Now().UTC().Format(time.RFC3339)})
}
