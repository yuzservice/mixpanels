package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"github.com/yuzservice/mixpanels/backend/internal/crypto"
	"github.com/yuzservice/mixpanels/backend/internal/models"
	"github.com/yuzservice/mixpanels/backend/internal/panels"
)

type cachedProviderEntry struct {
	prov      panels.PanelProvider
	panel     models.Panel
	updatedAt time.Time
	cachedAt  time.Time
}

type SyncService struct {
	pool                  *pgxpool.Pool
	rdb                   *redis.Client
	cipher                *crypto.Cipher
	wallet                *WalletService
	marketplace           *MarketplaceService
	publicBaseURL         string
	allowPrivatePanelURLs bool

	provMu    sync.RWMutex
	provCache map[string]cachedProviderEntry

	groupSyncMu  sync.Mutex
	groupSyncing map[string]bool
}

func NewSyncService(
	pool *pgxpool.Pool,
	rdb *redis.Client,
	cipher *crypto.Cipher,
	wallet *WalletService,
	marketplace *MarketplaceService,
	publicBaseURL string,
	allowPrivate bool,
) *SyncService {
	s := &SyncService{
		pool:                  pool,
		rdb:                   rdb,
		cipher:                cipher,
		wallet:                wallet,
		marketplace:           marketplace,
		publicBaseURL:         strings.TrimRight(publicBaseURL, "/"),
		allowPrivatePanelURLs: allowPrivate,
		provCache:             make(map[string]cachedProviderEntry),
	}
	var savedDomain string
	if pool.QueryRow(context.Background(), `SELECT value FROM system_settings WHERE key = 'panel_domain'`).Scan(&savedDomain) == nil && strings.TrimSpace(savedDomain) != "" {
		s.publicBaseURL = strings.TrimRight(savedDomain, "/")
	}
	return s
}

func (s *SyncService) GetPublicBaseURL() string {
	return s.publicBaseURL
}

func (s *SyncService) SetPublicBaseURL(u string) {
	s.publicBaseURL = strings.TrimRight(u, "/")
}

func (s *SyncService) LoadProvider(ctx context.Context, panelID string) (panels.PanelProvider, *models.Panel, error) {
	var p models.Panel
	var encCreds string
	var updatedAt time.Time
	err := s.pool.QueryRow(ctx, `
		SELECT id, supplier_id, name, panel_type, base_url, auth_type, encrypted_credentials,
		       price_per_gb, quality_score, quality_status, latency_ms, uptime_pct, cached_inbounds, is_active, panel_options, last_health_check, COALESCE(last_error, ''), created_at, updated_at
		FROM panels WHERE id = $1
	`, panelID).Scan(
		&p.ID, &p.SupplierID, &p.Name, &p.PanelType, &p.BaseURL, &p.AuthType, &encCreds,
		&p.PricePerGB, &p.QualityScore, &p.QualityStatus, &p.LatencyMS, &p.UptimePct, &p.CachedInbounds, &p.IsActive, &p.PanelOptions,
		&p.LastHealthCheck, &p.LastError, &p.CreatedAt, &updatedAt,
	)
	if err != nil {
		return nil, nil, err
	}

	s.provMu.RLock()
	if cached, ok := s.provCache[panelID]; ok && cached.updatedAt.Equal(updatedAt) && time.Since(cached.cachedAt) < 45*time.Minute {
		s.provMu.RUnlock()
		pCopy := p
		return cached.prov, &pCopy, nil
	}
	s.provMu.RUnlock()

	plainCreds, err := s.cipher.Decrypt(encCreds)
	if err != nil {
		return nil, nil, fmt.Errorf("decrypt panel credentials: %w", err)
	}
	var creds models.PanelCredentials
	if err := json.Unmarshal([]byte(plainCreds), &creds); err != nil {
		return nil, nil, err
	}
	prov, err := panels.NewProvider(p.PanelType, p.BaseURL, creds, p.PanelOptions, s.allowPrivatePanelURLs)
	if err != nil {
		return nil, nil, err
	}

	s.provMu.Lock()
	s.provCache[panelID] = cachedProviderEntry{
		prov:      prov,
		panel:     p,
		updatedAt: updatedAt,
		cachedAt:  time.Now(),
	}
	s.provMu.Unlock()

	return prov, &p, nil
}

type CreateMultiPanelUserInput struct {
	ResellerID           string         `json:"reseller_id"`
	GroupID              *string        `json:"group_id,omitempty"`
	PanelGroupID         *string        `json:"panel_group_id,omitempty"`
	Username             string         `json:"username"`
	DataLimitBytes       int64          `json:"data_limit_bytes"`
	ExpireAt             *time.Time     `json:"expire_at"`
	OnHoldDays           int            `json:"on_hold_days"`
	IPLimit              int            `json:"ip_limit"`
	Note                 string         `json:"note"`
	PanelIDs             []string       `json:"panel_ids"`
	InboundOverrides     map[string]int `json:"inbound_overrides,omitempty"`
	PanelSpecificOptions map[string]any `json:"panel_specific_options,omitempty"`
	SkipUsernameRule     bool           `json:"skip_username_rule,omitempty"`
}

func (s *SyncService) CreateMultiPanelUser(ctx context.Context, in CreateMultiPanelUserInput) (*models.SubUser, error) {
	if len(in.PanelIDs) == 0 {
		return nil, fmt.Errorf("at least one panel_id is required")
	}
	if err := s.wallet.CheckCanCreateUser(ctx, in.ResellerID); err != nil {
		return nil, err
	}

	subToken := generateToken(16)
	optsBytes, _ := json.Marshal(in.PanelSpecificOptions)
	if len(optsBytes) == 0 {
		optsBytes = []byte("{}")
	}

	var groupID *string
	if in.GroupID != nil && *in.GroupID != "" {
		groupID = in.GroupID
	}
	var panelGroupID *string
	if in.PanelGroupID != nil && *in.PanelGroupID != "" {
		panelGroupID = in.PanelGroupID
	}

	subDomain := s.pickSubDomain(ctx)
	finalUsername := strings.TrimSpace(in.Username)
	if !in.SkipUsernameRule {
		finalUsername = s.resolveFinalUsername(ctx, in.ResellerID, in.Username)
	}

	expireAt := in.ExpireAt
	onHoldDays := in.OnHoldDays
	if onHoldDays > 0 {
		expireAt = nil
	}

	var user models.SubUser
	err := s.pool.QueryRow(ctx, `
		INSERT INTO sub_users (reseller_id, group_id, panel_group_id, username, sub_token, sub_domain, data_limit_bytes, expire_at, on_hold_days, status, ip_limit, note, panel_specific_options)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10, $11, $12)
		RETURNING id, reseller_id, group_id, panel_group_id, username, sub_token, sub_domain, data_limit_bytes, used_bytes, expire_at, on_hold_days, status, ip_limit, note, panel_specific_options, created_at, updated_at
	`, in.ResellerID, groupID, panelGroupID, finalUsername, subToken, subDomain, in.DataLimitBytes, expireAt, onHoldDays, in.IPLimit, in.Note, optsBytes).Scan(
		&user.ID, &user.ResellerID, &user.GroupID, &user.PanelGroupID, &user.Username, &user.SubToken, &user.SubDomain, &user.DataLimitBytes,
		&user.UsedBytes, &user.ExpireAt, &user.OnHoldDays, &user.Status, &user.IPLimit, &user.Note,
		&user.PanelSpecificOptions, &user.CreatedAt, &user.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	user.SubURL = s.buildSubURL(user.SubDomain, user.SubToken)

	// Concurrently create user across all selected supplier panels
	var wg sync.WaitGroup
	var mu sync.Mutex
	accounts := make([]models.UserPanelAccount, 0, len(in.PanelIDs))

	for _, pid := range in.PanelIDs {
		wg.Add(1)
		go func(panelID string) {
			defer wg.Done()
			acc := s.createOnSinglePanel(ctx, user, panelID, in.InboundOverrides[panelID], in.PanelSpecificOptions)
			mu.Lock()
			accounts = append(accounts, acc)
			mu.Unlock()
		}(pid)
	}
	wg.Wait()
	user.PanelAccounts = accounts

	s.invalidateSubCache(ctx, user.SubToken)
	return &user, nil
}

func (s *SyncService) createOnSinglePanel(ctx context.Context, user models.SubUser, panelID string, inboundID int, panelOpts map[string]any) models.UserPanelAccount {
	acc := models.UserPanelAccount{
		SubUserID:  user.ID,
		PanelID:    panelID,
		InboundID:  inboundID,
		SyncStatus: "pending",
	}

	prov, pModel, err := s.LoadProvider(ctx, panelID)
	if err != nil {
		acc.SyncStatus = "error"
		acc.SyncError = err.Error()
		s.upsertPanelAccount(ctx, &acc)
		return acc
	}
	acc.PanelName = pModel.Name
	acc.PanelType = pModel.PanelType

	// Use the exact same resolved username across MixPanels and all supplier panels
	remoteUsername := user.Username
	targetLimit := user.DataLimitBytes
	if targetLimit > 0 && user.UsedBytes > 0 {
		rem := targetLimit - user.UsedBytes
		if rem < 1024*1024 {
			rem = 1024 * 1024
		}
		targetLimit = rem
	}

	res, err := prov.CreateUser(ctx, panels.CreateUserRequest{
		Username:       remoteUsername,
		DataLimitBytes: targetLimit,
		ExpireAt:       user.ExpireAt,
		IPLimit:        user.IPLimit,
		Enabled:        user.Status == "active",
		Note:           user.Note,
		InboundID:      inboundID,
		PanelOptions:   panelOpts,
	})
	if err != nil && pModel.PanelType != "3x-ui" {
		lowErr := strings.ToLower(err.Error())
		if strings.Contains(lowErr, "already") || strings.Contains(lowErr, "exists") || strings.Contains(lowErr, "409") || strings.Contains(lowErr, "duplicate") {
			if existingRemote, gerr := prov.GetUser(ctx, remoteUsername, inboundID); gerr == nil && existingRemote != nil {
				if ures, uerr := prov.UpdateUser(ctx, panels.UpdateUserRequest{
					RemoteUserID:   existingRemote.RemoteUserID,
					InboundID:      inboundID,
					DataLimitBytes: targetLimit,
					ExpireAt:       user.ExpireAt,
					IPLimit:        user.IPLimit,
					Enabled:        user.Status == "active",
					Note:           user.Note,
				}); uerr == nil {
					res = ures
					err = nil
				}
			}
		}
	}
	if err != nil {
		acc.SyncStatus = "error"
		acc.SyncError = err.Error()
		s.upsertPanelAccount(ctx, &acc)
		return acc
	}

	now := time.Now()
	acc.RemoteUserID = res.RemoteUserID
	acc.InboundID = res.InboundID
	acc.RemoteSubURL = res.SubURL
	if len(res.Links) > 0 {
		acc.CachedLinks = res.Links
	}
	acc.SyncStatus = "synced"
	acc.SyncError = ""
	acc.LastSyncedAt = &now
	s.upsertPanelAccount(ctx, &acc)

	go s.refreshPanelConfigsIfEmpty(panelID)
	return acc
}

func (s *SyncService) refreshPanelConfigsIfEmpty(panelID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	var cfgLen int
	if err := s.pool.QueryRow(ctx, `SELECT jsonb_array_length(COALESCE(cached_configs, '[]'::jsonb)) FROM panels WHERE id = $1`, panelID).Scan(&cfgLen); err != nil || cfgLen > 0 {
		return
	}
	prov, _, err := s.LoadProvider(ctx, panelID)
	if err != nil {
		return
	}
	configs, tcpLatency := s.ProbePanelConfigs(ctx, prov, panelID)
	if len(configs) > 0 {
		cfgJSON, _ := json.Marshal(configs)
		_, _ = s.pool.Exec(ctx, `
			UPDATE panels SET cached_configs = $1, latency_ms = $2, updated_at = NOW() WHERE id = $3
		`, cfgJSON, tcpLatency, panelID)
	}
}

func (s *SyncService) upsertPanelAccount(ctx context.Context, acc *models.UserPanelAccount) {
	cachedJSON := []byte("[]")
	if len(acc.CachedLinks) > 0 {
		if b, err := json.Marshal(acc.CachedLinks); err == nil {
			cachedJSON = b
		}
	}
	_ = s.pool.QueryRow(ctx, `
		INSERT INTO user_panel_accounts (sub_user_id, panel_id, remote_user_id, inbound_id, remote_sub_url, cached_links, last_synced_used_bytes, is_active, sync_status, sync_error, last_synced_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, $9, $10)
		ON CONFLICT (sub_user_id, panel_id) DO UPDATE SET
			remote_user_id = EXCLUDED.remote_user_id,
			inbound_id = EXCLUDED.inbound_id,
			remote_sub_url = EXCLUDED.remote_sub_url,
			cached_links = CASE WHEN jsonb_array_length(EXCLUDED.cached_links) > 0 THEN EXCLUDED.cached_links ELSE user_panel_accounts.cached_links END,
			last_synced_used_bytes = 0,
			is_active = TRUE,
			sync_status = EXCLUDED.sync_status,
			sync_error = EXCLUDED.sync_error,
			last_synced_at = EXCLUDED.last_synced_at,
			updated_at = NOW()
		RETURNING id
	`, acc.SubUserID, acc.PanelID, acc.RemoteUserID, acc.InboundID, acc.RemoteSubURL, cachedJSON,
		acc.LastSyncedUsedBytes, acc.SyncStatus, acc.SyncError, acc.LastSyncedAt).Scan(&acc.ID)
}

type UpdateMultiPanelUserInput struct {
	GroupID          *string        `json:"group_id,omitempty"`
	PanelGroupID     *string        `json:"panel_group_id,omitempty"`
	DataLimitBytes   int64          `json:"data_limit_bytes"`
	ExpireAt         *time.Time     `json:"expire_at"`
	IPLimit          int            `json:"ip_limit"`
	Status           string         `json:"status"`
	Note             string         `json:"note"`
	SyncPanels       bool           `json:"sync_panels"`
	PanelIDs         []string       `json:"panel_ids,omitempty"`
	InboundOverrides map[string]int `json:"inbound_overrides,omitempty"`
}

func (s *SyncService) UpdateMultiPanelUser(ctx context.Context, userID string, in UpdateMultiPanelUserInput) (*models.SubUser, error) {
	if in.Status == "" {
		in.Status = "active"
	}
	var groupID *string
	if in.GroupID != nil && *in.GroupID != "" {
		groupID = in.GroupID
	}
	if in.PanelGroupID != nil && *in.PanelGroupID != "" {
		_, _ = s.pool.Exec(ctx, `UPDATE sub_users SET panel_group_id = $1 WHERE id = $2`, *in.PanelGroupID, userID)
	}
	var subToken string
	err := s.pool.QueryRow(ctx, `
		UPDATE sub_users
		SET group_id = $1, data_limit_bytes = $2, expire_at = $3, ip_limit = $4, status = $5, note = $6, updated_at = NOW()
		WHERE id = $7
		RETURNING sub_token
	`, groupID, in.DataLimitBytes, in.ExpireAt, in.IPLimit, in.Status, in.Note, userID).Scan(&subToken)
	if err != nil {
		return nil, err
	}

	user, err := s.GetSubUser(ctx, userID)
	if err != nil {
		return nil, err
	}

	existingByPanel := make(map[string]models.UserPanelAccount)
	for _, a := range user.PanelAccounts {
		existingByPanel[a.PanelID] = a
	}

	desiredPanels := make(map[string]bool)
	if in.SyncPanels {
		for _, pid := range in.PanelIDs {
			desiredPanels[pid] = true
		}
	}

	var wg sync.WaitGroup
	// 1. Update existing active panels (or archive if SyncPanels is true and unchecked)
	for _, a := range user.PanelAccounts {
		if !a.IsActive {
			continue
		}
		if in.SyncPanels && !desiredPanels[a.PanelID] {
			wg.Add(1)
			go func(acc models.UserPanelAccount) {
				defer wg.Done()
				if acc.RemoteUserID != "" {
					if prov, _, err := s.LoadProvider(ctx, acc.PanelID); err == nil {
						_ = prov.DeleteUser(ctx, acc.RemoteUserID, acc.InboundID)
					}
				}
				_, _ = s.pool.Exec(ctx, `
					UPDATE user_panel_accounts
					SET archived_used_bytes = archived_used_bytes + last_synced_used_bytes,
					    last_synced_used_bytes = 0,
					    remote_user_id = '',
					    remote_sub_url = '',
					    is_active = FALSE,
					    sync_status = 'synced',
					    sync_error = '',
					    updated_at = NOW()
					WHERE id = $1
				`, acc.ID)
			}(a)
			continue
		}

		wg.Add(1)
		go func(acc models.UserPanelAccount) {
			defer wg.Done()
			if acc.RemoteUserID == "" {
				return
			}
			_ = s.ExecuteOrEnqueueUpdateUser(ctx, userID, acc.PanelID, acc.RemoteUserID, acc.InboundID, user.Username, panels.UpdateUserRequest{
				RemoteUserID:   acc.RemoteUserID,
				InboundID:      acc.InboundID,
				DataLimitBytes: in.DataLimitBytes,
				ExpireAt:       in.ExpireAt,
				IPLimit:        in.IPLimit,
				Enabled:        in.Status == "active",
				Note:           in.Note,
			})
		}(a)
	}

	// 2. Add newly selected (or previously archived) panels
	if in.SyncPanels {
		for _, pid := range in.PanelIDs {
			if existing, exists := existingByPanel[pid]; exists && existing.IsActive && existing.RemoteUserID != "" {
				continue
			}
			wg.Add(1)
			go func(panelID string) {
				defer wg.Done()
				s.createOnSinglePanel(ctx, *user, panelID, in.InboundOverrides[panelID], nil)
			}(pid)
		}
	}
	wg.Wait()

	s.invalidateSubCache(ctx, subToken)
	return s.GetSubUser(ctx, userID)
}

type BulkUsersInput struct {
	UserIDs   []string `json:"user_ids"`
	Action    string   `json:"action"` // enable | disable | add_panel | remove_panel | set_group | extend_days | add_traffic_gb | delete
	PanelID   string   `json:"panel_id,omitempty"`
	InboundID int      `json:"inbound_id,omitempty"`
	GroupID   *string  `json:"group_id,omitempty"`
	Days      int      `json:"days,omitempty"`
	TrafficGB int64    `json:"traffic_gb,omitempty"`
}

func (s *SyncService) BulkUsers(ctx context.Context, in BulkUsersInput) (int, error) {
	if len(in.UserIDs) == 0 {
		return 0, fmt.Errorf("user_ids cannot be empty")
	}
	processed := 0
	for _, uid := range in.UserIDs {
		user, err := s.GetSubUser(ctx, uid)
		if err != nil {
			continue
		}
		switch in.Action {
		case "enable", "disable":
			newStatus := "active"
			if in.Action == "disable" {
				newStatus = "disabled"
			}
			_, err = s.UpdateMultiPanelUser(ctx, uid, UpdateMultiPanelUserInput{
				GroupID:        user.GroupID,
				DataLimitBytes: user.DataLimitBytes,
				ExpireAt:       user.ExpireAt,
				IPLimit:        user.IPLimit,
				Status:         newStatus,
				Note:           user.Note,
			})
		case "add_panel":
			if in.PanelID == "" {
				return processed, fmt.Errorf("panel_id is required for add_panel")
			}
			panelIDs := []string{in.PanelID}
			for _, a := range user.PanelAccounts {
				if a.PanelID != in.PanelID {
					panelIDs = append(panelIDs, a.PanelID)
				}
			}
			_, err = s.UpdateMultiPanelUser(ctx, uid, UpdateMultiPanelUserInput{
				GroupID:          user.GroupID,
				DataLimitBytes:   user.DataLimitBytes,
				ExpireAt:         user.ExpireAt,
				IPLimit:          user.IPLimit,
				Status:           user.Status,
				Note:             user.Note,
				SyncPanels:       true,
				PanelIDs:         panelIDs,
				InboundOverrides: map[string]int{in.PanelID: in.InboundID},
			})
		case "remove_panel":
			if in.PanelID == "" {
				return processed, fmt.Errorf("panel_id is required for remove_panel")
			}
			var panelIDs []string
			for _, a := range user.PanelAccounts {
				if a.PanelID != in.PanelID {
					panelIDs = append(panelIDs, a.PanelID)
				}
			}
			_, err = s.UpdateMultiPanelUser(ctx, uid, UpdateMultiPanelUserInput{
				GroupID:        user.GroupID,
				DataLimitBytes: user.DataLimitBytes,
				ExpireAt:       user.ExpireAt,
				IPLimit:        user.IPLimit,
				Status:         user.Status,
				Note:           user.Note,
				SyncPanels:     true,
				PanelIDs:       panelIDs,
			})
		case "set_group":
			var gid *string
			if in.GroupID != nil && *in.GroupID != "" {
				gid = in.GroupID
			}
			_, err = s.pool.Exec(ctx, `UPDATE sub_users SET group_id = $1, updated_at = NOW() WHERE id = $2`, gid, uid)
		case "extend_days":
			base := time.Now()
			if user.ExpireAt != nil && user.ExpireAt.After(base) {
				base = *user.ExpireAt
			}
			nextExp := base.Add(time.Duration(in.Days) * 24 * time.Hour)
			_, err = s.UpdateMultiPanelUser(ctx, uid, UpdateMultiPanelUserInput{
				GroupID:        user.GroupID,
				DataLimitBytes: user.DataLimitBytes,
				ExpireAt:       &nextExp,
				IPLimit:        user.IPLimit,
				Status:         "active",
				Note:           user.Note,
			})
		case "add_traffic_gb":
			newLimit := user.DataLimitBytes + in.TrafficGB*1024*1024*1024
			_, err = s.UpdateMultiPanelUser(ctx, uid, UpdateMultiPanelUserInput{
				GroupID:        user.GroupID,
				DataLimitBytes: newLimit,
				ExpireAt:       user.ExpireAt,
				IPLimit:        user.IPLimit,
				Status:         "active",
				Note:           user.Note,
			})
		case "delete":
			err = s.DeleteMultiPanelUser(ctx, uid)
		case "reset_traffic":
			_, err = s.ResetUserTraffic(ctx, uid)
		case "renew":
			_, err = s.RenewUser(ctx, uid, RenewUserInput{
				Days:         in.Days,
				ResetTraffic: true,
			})
		default:
			return processed, fmt.Errorf("unsupported bulk action: %s", in.Action)
		}
		if err == nil {
			processed++
		}
	}
	return processed, nil
}

func (s *SyncService) DeleteMultiPanelUser(ctx context.Context, userID string) error {
	user, err := s.GetSubUser(ctx, userID)
	if err != nil {
		return err
	}
	if _, err = s.pool.Exec(ctx, `DELETE FROM sub_users WHERE id = $1`, userID); err != nil {
		return err
	}
	s.invalidateSubCache(ctx, user.SubToken)

	// Run remote panel deletions in the background with bounded concurrency so HTTP returns
	// immediately and supplier panels aren't flooded during bulk/concurrent deletes.
	accounts := append([]models.UserPanelAccount(nil), user.PanelAccounts...)
	username := user.Username
	go func() {
		delCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		sem := make(chan struct{}, 4)
		var wg sync.WaitGroup
		for _, a := range accounts {
			if a.RemoteUserID == "" {
				continue
			}
			wg.Add(1)
			go func(acc models.UserPanelAccount) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()

				s.ExecuteOrEnqueueDeleteUser(delCtx, acc.PanelID, acc.RemoteUserID, acc.InboundID, username)
			}(a)
		}
		wg.Wait()
	}()

	return nil
}

func (s *SyncService) SyncUserTraffic(ctx context.Context, userID string) (*models.SubUser, error) {
	user, err := s.GetSubUser(ctx, userID)
	if err != nil {
		return nil, err
	}

	if user.PanelGroupID != nil && *user.PanelGroupID != "" {
		pgRows, pgErr := s.pool.Query(ctx, `SELECT panel_id::text FROM panel_group_members WHERE group_id = $1`, *user.PanelGroupID)
		if pgErr == nil {
			var grpPIDs []string
			for pgRows.Next() {
				var pid string
				if pgRows.Scan(&pid) == nil {
					grpPIDs = append(grpPIDs, pid)
				}
			}
			pgRows.Close()
			if len(grpPIDs) > 0 {
				existingMap := make(map[string]models.UserPanelAccount, len(user.PanelAccounts))
				for _, a := range user.PanelAccounts {
					existingMap[a.PanelID] = a
				}
				changed := false
				for _, pid := range grpPIDs {
					acc, has := existingMap[pid]
					if has && acc.RemoteUserID != "" {
						if !acc.IsActive {
							_, _ = s.pool.Exec(ctx, `UPDATE user_panel_accounts SET is_active = TRUE, updated_at = NOW() WHERE id = $1`, acc.ID)
							s.ExecuteOrEnqueueSetEnabled(ctx, user.ID, pid, acc.RemoteUserID, acc.InboundID, user.Username, user.Status == "active")
							changed = true
						}
					} else {
						_ = s.createOnSinglePanel(ctx, *user, pid, 0, nil)
						changed = true
					}
				}
				if changed {
					s.invalidateSubCache(ctx, user.SubToken)
				}
			}
		}
	}

	var totalDelta int64
	for _, acc := range user.PanelAccounts {
		if !acc.IsActive || acc.RemoteUserID == "" {
			continue
		}
		prov, pModel, err := s.LoadProvider(ctx, acc.PanelID)
		if err != nil {
			continue
		}
		remote, err := prov.GetUser(ctx, acc.RemoteUserID, acc.InboundID)
		if err != nil {
			_, _ = s.pool.Exec(ctx, `
				UPDATE user_panel_accounts SET sync_status = 'error', sync_error = $1, updated_at = NOW() WHERE id = $2
			`, err.Error(), acc.ID)
			continue
		}

		delta, exceededGrace := s.recordPanelUsage(ctx, pModel, user.ID, user.ResellerID, acc.ID, acc.LastSyncedUsedBytes, remote.UsedBytes)
		totalDelta += delta
		if exceededGrace {
			_ = s.DisableUserEverywhere(ctx, user.ID, "disabled")
		}
	}

	if totalDelta > 0 {
		var newUsed int64
		_ = s.pool.QueryRow(ctx, `
			UPDATE sub_users SET used_bytes = used_bytes + $1, lifetime_used_bytes = lifetime_used_bytes + $1, updated_at = NOW()
			WHERE id = $2 RETURNING used_bytes
		`, totalDelta, user.ID).Scan(&newUsed)
		s.activateOnHoldIfConnected(ctx, user.ID)
		if user.DataLimitBytes > 0 && newUsed >= user.DataLimitBytes {
			if !s.activateReservedPackageIfNeeded(ctx, user.ID) {
				_ = s.DisableUserEverywhere(ctx, user.ID, "limited")
			}
		}
	}
	if user.ExpireAt != nil && time.Now().After(*user.ExpireAt) && user.Status == "active" {
		if !s.activateReservedPackageIfNeeded(ctx, user.ID) {
			_ = s.DisableUserEverywhere(ctx, user.ID, "expired")
		}
	}

	return s.GetSubUser(ctx, user.ID)
}

// recordPanelUsage computes billing deltas for one user_panel_account, updates wallet/ledger,
// and persists last_synced_used_bytes. Returns deltaBytes and whether grace limit was exceeded.
func (s *SyncService) recordPanelUsage(
	ctx context.Context,
	pModel *models.Panel,
	userID, resellerID, upaID string,
	lastSyncedUsed, remoteUsed int64,
) (int64, bool) {
	delta := remoteUsed - lastSyncedUsed
	if delta < 0 {
		delta = remoteUsed // Panel traffic was reset
	}
	exceededGrace := false
	if delta > 0 {
		gb := float64(delta) / (1024 * 1024 * 1024)
		baseCost := gb * pModel.PricePerGB
		resellerTotalCharge := baseCost

		if baseCost > 0 && s.marketplace != nil {
			resellerAcc, _ := s.wallet.GetAccount(ctx, resellerID)
			supplierAcc, _ := s.wallet.GetAccount(ctx, pModel.SupplierID)
			campaignDisc := s.marketplace.GetActiveCampaignDiscount(ctx)

			resRate := 0.08
			var grpRate float64
			var grpRatesRaw json.RawMessage
			grpErr := s.pool.QueryRow(ctx, `
				SELECT rg.profit_rate, COALESCE(rg.panel_profit_rates, '{}'::jsonb)
				FROM accounts a
				JOIN reseller_groups rg ON rg.id = a.reseller_group_id
				WHERE a.id = $1
			`, resellerID).Scan(&grpRate, &grpRatesRaw)
			if grpErr == nil {
				var grpPanelRates map[string]float64
				if len(grpRatesRaw) > 0 {
					_ = json.Unmarshal(grpRatesRaw, &grpPanelRates)
				}
				resRate = ResolveResellerProfitRate(grpRate, grpPanelRates, pModel.ID)
			} else if defErr := s.pool.QueryRow(ctx, `
				SELECT profit_rate, COALESCE(panel_profit_rates, '{}'::jsonb) FROM reseller_groups WHERE is_default = TRUE LIMIT 1
			`).Scan(&grpRate, &grpRatesRaw); defErr == nil {
				var grpPanelRates map[string]float64
				if len(grpRatesRaw) > 0 {
					_ = json.Unmarshal(grpRatesRaw, &grpPanelRates)
				}
				resRate = ResolveResellerProfitRate(grpRate, grpPanelRates, pModel.ID)
			} else if resellerAcc != nil {
				resRate = s.marketplace.GetTierRate(ctx, "reseller", resellerAcc.TotalConsumedBytes, resellerAcc.CommissionRate)
			}
			resRate = resRate * (1.0 - campaignDisc)
			resellerFee := baseCost * resRate
			resellerTotalCharge = baseCost + resellerFee

			supRate := 0.02
			if supplierAcc != nil {
				supRate = s.marketplace.GetTierRate(ctx, "supplier", supplierAcc.TotalConsumedBytes, supplierAcc.CommissionRate)
			}
			supRate = supRate * (1.0 - campaignDisc)
			if supRate > 0.50 {
				supRate = 0.50
			}
			supplierPayout := baseCost * (1.0 - supRate)
			bucket15m := time.Now().UTC().Truncate(15 * time.Minute).Format("2006-01-02T15:04")
			if supplierPayout > 0 {
				desc := fmt.Sprintf("درآمد از %s (%s)", pModel.Name, bucket15m)
				supRollup := fmt.Sprintf("15m:%s:commission:%s", bucket15m, pModel.ID)
				_, _, _ = s.wallet.ApplyRolledUpLedgerEntry(ctx, pModel.SupplierID, supplierPayout, "commission", pModel.ID, supRollup, desc)
			}
		}

		if resellerTotalCharge > 0 {
			bucket15m := time.Now().UTC().Truncate(15 * time.Minute).Format("2006-01-02T15:04")
			resRollup := fmt.Sprintf("15m:%s:usage_charge:%s", bucket15m, pModel.ID)
			_, ex, err := s.wallet.ApplyRolledUpLedgerEntry(
				ctx, resellerID, -resellerTotalCharge, "usage_charge", pModel.ID, resRollup,
				fmt.Sprintf("مصرف ترافیک %s (%s)", pModel.Name, bucket15m),
			)
			if err == nil && ex {
				exceededGrace = true
			}
		}
		_, _ = s.pool.Exec(ctx, `UPDATE accounts SET total_consumed_bytes = total_consumed_bytes + $1 WHERE id IN ($2, $3)`, delta, resellerID, pModel.SupplierID)
		_, _ = s.pool.Exec(ctx, `
			INSERT INTO usage_logs (user_panel_account_id, delta_bytes, cost_amount) VALUES ($1, $2, $3)
		`, upaID, delta, resellerTotalCharge)
	}

	_, _ = s.pool.Exec(ctx, `
		UPDATE user_panel_accounts
		SET last_synced_used_bytes = $1, sync_status = 'synced', sync_error = '', last_synced_at = NOW(), updated_at = NOW()
		WHERE id = $2
	`, remoteUsed, upaID)

	return delta, exceededGrace
}

// SyncAllPanelsTraffic performs bulk per-panel user listing (1-3 HTTP requests per panel)
// instead of per-user polling, reducing API traffic by ~1000x at scale.
func (s *SyncService) SyncAllPanelsTraffic(ctx context.Context) {
	rows, err := s.pool.Query(ctx, `SELECT id::text FROM panels WHERE is_active = TRUE`)
	if err != nil {
		log.Printf("[sync-bulk] list panels error: %v", err)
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
		return
	}

	var mu sync.Mutex
	userDeltas := make(map[string]int64)
	graceExceededUsers := make(map[string]bool)

	sem := make(chan struct{}, 6)
	var wg sync.WaitGroup
	for _, pid := range panelIDs {
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		go func(panelID string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			prov, pModel, err := s.LoadProvider(ctx, panelID)
			if err != nil {
				return
			}
			remoteList, err := prov.ListAllUsers(ctx)
			if err != nil {
				log.Printf("[sync-bulk] panel %s (%s) ListAllUsers error: %v", pModel.Name, pModel.PanelType, err)
				return
			}

			// Index remote users by exact remote_user_id and lowercase email/username
			byID := make(map[string]panels.PanelUserResult, len(remoteList)*2)
			for _, r := range remoteList {
				byID[r.RemoteUserID] = r
				byID[strings.ToLower(r.RemoteUserID)] = r
			}

			uRows, uErr := s.pool.Query(ctx, `
				SELECT upa.id::text, upa.sub_user_id::text, upa.remote_user_id, upa.last_synced_used_bytes, su.reseller_id::text
				FROM user_panel_accounts upa
				JOIN sub_users su ON su.id = upa.sub_user_id
				WHERE upa.panel_id = $1 AND upa.is_active = TRUE AND upa.remote_user_id <> '' AND su.status = 'active'
			`, panelID)
			if uErr != nil {
				return
			}
			type rowItem struct {
				upaID        string
				subUserID    string
				remoteUserID string
				lastSynced   int64
				resellerID   string
			}
			var items []rowItem
			for uRows.Next() {
				var it rowItem
				if uRows.Scan(&it.upaID, &it.subUserID, &it.remoteUserID, &it.lastSynced, &it.resellerID) == nil {
					items = append(items, it)
				}
			}
			uRows.Close()

			for _, it := range items {
				if ctx.Err() != nil {
					return
				}
				rem, ok := byID[it.remoteUserID]
				if !ok {
					// 3x-ui stores "<uuid>|<email>" while clientStats keys by email
					if idx := strings.Index(it.remoteUserID, "|"); idx != -1 && idx+1 < len(it.remoteUserID) {
						email := it.remoteUserID[idx+1:]
						rem, ok = byID[email]
						if !ok {
							rem, ok = byID[strings.ToLower(email)]
						}
					}
				}
				if !ok {
					rem, ok = byID[strings.ToLower(it.remoteUserID)]
				}
				if !ok {
					continue
				}
				delta, exGrace := s.recordPanelUsage(ctx, pModel, it.subUserID, it.resellerID, it.upaID, it.lastSynced, rem.UsedBytes)
				if delta > 0 || exGrace {
					mu.Lock()
					if delta > 0 {
						userDeltas[it.subUserID] += delta
					}
					if exGrace {
						graceExceededUsers[it.subUserID] = true
					}
					mu.Unlock()
				}
			}
		}(pid)
	}
	wg.Wait()

	// Apply aggregated deltas to sub_users and enforce limits
	for uid, delta := range userDeltas {
		var newUsed, limitBytes int64
		var expireAt *time.Time
		var status string
		if err := s.pool.QueryRow(ctx, `
			UPDATE sub_users
			SET used_bytes = used_bytes + $1, lifetime_used_bytes = lifetime_used_bytes + $1, updated_at = NOW()
			WHERE id = $2
			RETURNING used_bytes, data_limit_bytes, expire_at, status
		`, delta, uid).Scan(&newUsed, &limitBytes, &expireAt, &status); err == nil {
			s.activateOnHoldIfConnected(ctx, uid)
			if graceExceededUsers[uid] {
				_ = s.DisableUserEverywhere(ctx, uid, "disabled")
			} else if limitBytes > 0 && newUsed >= limitBytes {
				if !s.activateReservedPackageIfNeeded(ctx, uid) {
					_ = s.DisableUserEverywhere(ctx, uid, "limited")
				}
			} else if expireAt != nil && time.Now().After(*expireAt) && status == "active" {
				if !s.activateReservedPackageIfNeeded(ctx, uid) {
					_ = s.DisableUserEverywhere(ctx, uid, "expired")
				}
			}
		}
	}

	// Enforce expirations even when traffic delta == 0
	expRows, err := s.pool.Query(ctx, `
		SELECT id::text FROM sub_users WHERE status = 'active' AND expire_at IS NOT NULL AND expire_at < NOW()
	`)
	if err == nil {
		var expIDs []string
		for expRows.Next() {
			var id string
			if expRows.Scan(&id) == nil {
				expIDs = append(expIDs, id)
			}
		}
		expRows.Close()
		for _, id := range expIDs {
			if !s.activateReservedPackageIfNeeded(ctx, id) {
				_ = s.DisableUserEverywhere(ctx, id, "expired")
			}
		}
	}
}

func (s *SyncService) ResetUserTraffic(ctx context.Context, userID string) (*models.SubUser, error) {
	user, err := s.GetSubUser(ctx, userID)
	if err != nil {
		return nil, err
	}
	_, err = s.pool.Exec(ctx, `
		UPDATE sub_users SET used_bytes = 0, status = 'active', updated_at = NOW() WHERE id = $1
	`, userID)
	if err != nil {
		return nil, err
	}
	var wg sync.WaitGroup
	for _, a := range user.PanelAccounts {
		if a.RemoteUserID == "" {
			continue
		}
		wg.Add(1)
		go func(acc models.UserPanelAccount) {
			defer wg.Done()
			s.ExecuteOrEnqueueSetEnabled(ctx, userID, acc.PanelID, acc.RemoteUserID, acc.InboundID, user.Username, true)
		}(a)
	}
	wg.Wait()
	s.invalidateSubCache(ctx, user.SubToken)
	return s.GetSubUser(ctx, userID)
}

type RenewUserInput struct {
	Days         int   `json:"days"`
	ResetTraffic bool  `json:"reset_traffic"`
	AddGB        int64 `json:"add_gb"`
	StartFromNow bool  `json:"start_from_now"`
	OnHold       bool  `json:"on_hold"`
	Reserve      bool  `json:"reserve"`
}

func (s *SyncService) RenewUser(ctx context.Context, userID string, in RenewUserInput) (*models.SubUser, error) {
	user, err := s.GetSubUser(ctx, userID)
	if err != nil {
		return nil, err
	}
	if err := s.wallet.CheckCanCreateUser(ctx, user.ResellerID); err != nil {
		return nil, err
	}

	if in.Reserve {
		if in.Days <= 0 && in.AddGB <= 0 {
			return nil, fmt.Errorf("برای بسته رزرو باید حداقل حجم یا مدت را مشخص کنید")
		}
		_, err := s.pool.Exec(ctx, `
			UPDATE sub_users
			SET reserved_days = $1, reserved_gb = $2, reserved_on_hold = $3, updated_at = NOW()
			WHERE id = $4
		`, in.Days, in.AddGB, in.OnHold, userID)
		if err != nil {
			return nil, err
		}
		return s.GetSubUser(ctx, userID)
	}

	nextExpire := user.ExpireAt
	onHoldDays := 0
	if in.Days > 0 {
		if in.OnHold {
			nextExpire = nil
			onHoldDays = in.Days
		} else {
			base := time.Now()
			if !in.StartFromNow && user.ExpireAt != nil && user.ExpireAt.After(base) {
				base = *user.ExpireAt
			}
			exp := base.Add(time.Duration(in.Days) * 24 * time.Hour)
			nextExpire = &exp
		}
	}

	newLimit := user.DataLimitBytes
	if in.AddGB > 0 {
		newLimit += in.AddGB * 1024 * 1024 * 1024
	}
	if in.ResetTraffic {
		_, _ = s.pool.Exec(ctx, `UPDATE sub_users SET used_bytes = 0 WHERE id = $1`, userID)
	}
	_, _ = s.pool.Exec(ctx, `UPDATE sub_users SET on_hold_days = $1 WHERE id = $2`, onHoldDays, userID)

	return s.UpdateMultiPanelUser(ctx, userID, UpdateMultiPanelUserInput{
		GroupID:        user.GroupID,
		DataLimitBytes: newLimit,
		ExpireAt:       nextExpire,
		IPLimit:        user.IPLimit,
		Status:         "active",
		Note:           user.Note,
	})
}

func (s *SyncService) activateOnHoldIfConnected(ctx context.Context, userID string) {
	var newExpire time.Time
	err := s.pool.QueryRow(ctx, `
		UPDATE sub_users
		SET expire_at = NOW() + (on_hold_days * INTERVAL '1 day'),
		    on_hold_days = 0,
		    updated_at = NOW()
		WHERE id = $1 AND on_hold_days > 0 AND used_bytes > 0
		RETURNING expire_at
	`, userID).Scan(&newExpire)
	if err != nil {
		return
	}
	go s.syncUserExpireToPanels(context.Background(), userID, newExpire)
}

func (s *SyncService) syncUserExpireToPanels(ctx context.Context, userID string, expireAt time.Time) {
	user, err := s.GetSubUser(ctx, userID)
	if err != nil {
		return
	}
	for _, acc := range user.PanelAccounts {
		if acc.RemoteUserID == "" || !acc.IsActive {
			continue
		}
		_ = s.ExecuteOrEnqueueUpdateUser(ctx, userID, acc.PanelID, acc.RemoteUserID, acc.InboundID, user.Username, panels.UpdateUserRequest{
			RemoteUserID:   acc.RemoteUserID,
			InboundID:      acc.InboundID,
			DataLimitBytes: user.DataLimitBytes,
			ExpireAt:       &expireAt,
			IPLimit:        user.IPLimit,
			Enabled:        user.Status == "active",
			Note:           user.Note,
		})
	}
	s.invalidateSubCache(ctx, user.SubToken)
}

func (s *SyncService) activateReservedPackageIfNeeded(ctx context.Context, userID string) bool {
	var rDays int
	var rGB int64
	var rOnHold bool
	var curLimit int64
	err := s.pool.QueryRow(ctx, `
		SELECT reserved_days, reserved_gb, reserved_on_hold, data_limit_bytes
		FROM sub_users
		WHERE id = $1 AND (reserved_days > 0 OR reserved_gb > 0)
	`, userID).Scan(&rDays, &rGB, &rOnHold, &curLimit)
	if err != nil {
		return false
	}

	newLimit := curLimit
	if rGB > 0 {
		newLimit = rGB * 1024 * 1024 * 1024
	}
	var nextExpire *time.Time
	onHoldDays := 0
	if rDays > 0 {
		if rOnHold {
			onHoldDays = rDays
		} else {
			exp := time.Now().Add(time.Duration(rDays) * 24 * time.Hour)
			nextExpire = &exp
		}
	}

	var updatedToken string
	err = s.pool.QueryRow(ctx, `
		UPDATE sub_users
		SET data_limit_bytes = $1,
		    used_bytes = 0,
		    expire_at = $2,
		    on_hold_days = $3,
		    status = 'active',
		    reserved_days = 0,
		    reserved_gb = 0,
		    reserved_on_hold = FALSE,
		    updated_at = NOW()
		WHERE id = $4 AND (reserved_days > 0 OR reserved_gb > 0)
		RETURNING sub_token
	`, newLimit, nextExpire, onHoldDays, userID).Scan(&updatedToken)
	if err != nil {
		return false
	}

	go func() {
		bgCtx := context.Background()
		user, uerr := s.GetSubUser(bgCtx, userID)
		if uerr != nil {
			return
		}
		for _, acc := range user.PanelAccounts {
			if acc.RemoteUserID == "" || !acc.IsActive {
				continue
			}
			_ = s.ExecuteOrEnqueueUpdateUser(bgCtx, userID, acc.PanelID, acc.RemoteUserID, acc.InboundID, user.Username, panels.UpdateUserRequest{
				RemoteUserID:   acc.RemoteUserID,
				InboundID:      acc.InboundID,
				DataLimitBytes: newLimit,
				ExpireAt:       nextExpire,
				IPLimit:        user.IPLimit,
				Enabled:        true,
				Note:           user.Note,
			})
		}
		s.invalidateSubCache(bgCtx, updatedToken)
	}()
	return true
}

func (s *SyncService) SyncPanelGroupUsers(ctx context.Context, panelGroupID string, newPanelIDs, oldPanelIDs []string, ownerID string) {
	if len(newPanelIDs) == 0 {
		return
	}

	s.groupSyncMu.Lock()
	if s.groupSyncing == nil {
		s.groupSyncing = make(map[string]bool)
	}
	if s.groupSyncing[panelGroupID] {
		s.groupSyncMu.Unlock()
		return
	}
	s.groupSyncing[panelGroupID] = true
	s.groupSyncMu.Unlock()
	defer func() {
		s.groupSyncMu.Lock()
		delete(s.groupSyncing, panelGroupID)
		s.groupSyncMu.Unlock()
	}()

	userIDs := make(map[string]bool)
	rows, err := s.pool.Query(ctx, `SELECT id::text FROM sub_users WHERE panel_group_id = $1`, panelGroupID)
	if err == nil {
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				userIDs[id] = true
			}
		}
		rows.Close()
	}

	// Fallback for legacy users created before panel_group_id column existed (or recommended groups):
	var isRecommended bool
	_ = s.pool.QueryRow(ctx, `SELECT COALESCE(is_recommended, FALSE) FROM panel_groups WHERE id = $1`, panelGroupID).Scan(&isRecommended)
	if len(oldPanelIDs) > 0 && (ownerID != "" || isRecommended) {
		oldSet := make(map[string]bool, len(oldPanelIDs))
		for _, pid := range oldPanelIDs {
			oldSet[pid] = true
		}
		legQuery := `
			SELECT su.id::text, COALESCE(array_agg(upa.panel_id::text) FILTER (WHERE upa.is_active), '{}')
			FROM sub_users su
			LEFT JOIN user_panel_accounts upa ON upa.sub_user_id = su.id
			WHERE su.panel_group_id IS NULL `
		var legArgs []any
		if !isRecommended && ownerID != "" {
			legQuery += `AND su.reseller_id = $1 `
			legArgs = append(legArgs, ownerID)
		}
		legQuery += `GROUP BY su.id`
		legRows, lerr := s.pool.Query(ctx, legQuery, legArgs...)
		if lerr == nil {
			for legRows.Next() {
				var uid string
				var activePIDs []string
				if legRows.Scan(&uid, &activePIDs) == nil && len(activePIDs) == len(oldSet) {
					allMatch := true
					for _, ap := range activePIDs {
						if !oldSet[ap] {
							allMatch = false
							break
						}
					}
					if allMatch {
						userIDs[uid] = true
						_, _ = s.pool.Exec(ctx, `UPDATE sub_users SET panel_group_id = $1 WHERE id = $2`, panelGroupID, uid)
					}
				}
			}
			legRows.Close()
		}
	}

	if len(userIDs) == 0 {
		return
	}

	uidList := make([]string, 0, len(userIDs))
	for uid := range userIDs {
		uidList = append(uidList, uid)
	}
	newSet := make(map[string]bool, len(newPanelIDs))
	for _, pid := range newPanelIDs {
		newSet[pid] = true
	}

	// 1. Instant DB + Sub-Cache update: deactivate any active panel_account NOT in newPanelIDs
	tokRows, terr := s.pool.Query(ctx, `
		UPDATE user_panel_accounts upa
		SET is_active = FALSE, updated_at = NOW()
		FROM sub_users su
		WHERE upa.sub_user_id = su.id
		  AND su.id = ANY($1::uuid[])
		  AND upa.is_active = TRUE
		  AND NOT (upa.panel_id = ANY($2::uuid[]))
		RETURNING su.sub_token
	`, uidList, newPanelIDs)
	if terr == nil {
		for tokRows.Next() {
			var tok string
			if tokRows.Scan(&tok) == nil && tok != "" {
				s.invalidateSubCache(ctx, tok)
			}
		}
		tokRows.Close()
	}

	log.Printf("[group-sync] group=%s matchedUsers=%d newPanels=%d", panelGroupID, len(uidList), len(newPanelIDs))

	// 2. Throttled remote sync (max 6 concurrent workers + 50ms pacing to prevent 429/DDoS)
	sem := make(chan struct{}, 6)
	var wg sync.WaitGroup
	for _, uid := range uidList {
		wg.Add(1)
		go func(userID string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() {
				time.Sleep(50 * time.Millisecond)
				<-sem
			}()

			u, uerr := s.GetSubUser(ctx, userID)
			if uerr != nil {
				return
			}
			existing := make(map[string]models.UserPanelAccount)
			for _, a := range u.PanelAccounts {
				existing[a.PanelID] = a
				// Soft-disable removed panels on remote (no immediate hard delete so re-enabling is instant)
				if !newSet[a.PanelID] && a.RemoteUserID != "" {
					s.ExecuteOrEnqueueSetEnabled(ctx, u.ID, a.PanelID, a.RemoteUserID, a.InboundID, u.Username, false)
				}
			}
			// Enable existing or create new panel accounts for newPanelIDs
			for _, pid := range newPanelIDs {
				acc, has := existing[pid]
				if has && acc.RemoteUserID != "" {
					if !acc.IsActive {
						_, _ = s.pool.Exec(ctx, `UPDATE user_panel_accounts SET is_active = TRUE, updated_at = NOW() WHERE id = $1`, acc.ID)
						s.ExecuteOrEnqueueSetEnabled(ctx, u.ID, pid, acc.RemoteUserID, acc.InboundID, u.Username, u.Status == "active")
					}
				} else {
					createdAcc := s.createOnSinglePanel(ctx, *u, pid, 0, nil)
					if createdAcc.SyncStatus == "error" {
						log.Printf("[group-sync] failed adding user=%s to panel=%s: %s", u.Username, pid, createdAcc.SyncError)
					}
				}
			}
			s.invalidateSubCache(ctx, u.SubToken)
		}(uid)
	}
	wg.Wait()
	log.Printf("[group-sync] completed group=%s users=%d panels=%d", panelGroupID, len(uidList), len(newPanelIDs))
}

func (s *SyncService) DisableUserEverywhere(ctx context.Context, userID, newStatus string) error {
	var subToken, username string
	err := s.pool.QueryRow(ctx, `UPDATE sub_users SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING sub_token, username`, newStatus, userID).Scan(&subToken, &username)
	if err != nil {
		return err
	}
	accs, _ := s.GetUserPanelAccounts(ctx, userID)
	for _, acc := range accs {
		if acc.RemoteUserID == "" {
			continue
		}
		s.ExecuteOrEnqueueSetEnabled(ctx, userID, acc.PanelID, acc.RemoteUserID, acc.InboundID, username, false)
	}
	s.invalidateSubCache(ctx, subToken)
	return nil
}

func (s *SyncService) InvalidateResellerSubCache(ctx context.Context, resellerID string) {
	if s.rdb == nil {
		return
	}
	rows, err := s.pool.Query(ctx, `SELECT sub_token, COALESCE(panel_group_id::text, '') FROM sub_users WHERE reseller_id = $1`, resellerID)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var tok, gid string
		if rows.Scan(&tok, &gid) == nil && tok != "" {
			_ = s.rdb.Del(ctx, "mixpanels:sub:"+tok).Err()
			if gid != "" {
				if rev, rerr := s.rdb.Get(ctx, "mixpanels:group_rev:"+gid).Result(); rerr == nil && rev != "" {
					_ = s.rdb.Del(ctx, "mixpanels:sub:"+tok+":"+rev).Err()
				}
			}
		}
	}
}

func (s *SyncService) InvalidateAllSubCache(ctx context.Context) {
	if s.rdb == nil {
		return
	}
	var cursor uint64
	for {
		keys, next, err := s.rdb.Scan(ctx, cursor, "mixpanels:sub:*", 200).Result()
		if err == nil && len(keys) > 0 {
			_ = s.rdb.Del(ctx, keys...).Err()
		}
		cursor = next
		if err != nil || cursor == 0 {
			break
		}
	}
}

func (s *SyncService) InvalidateGroupSubCache(ctx context.Context, groupID string) {
	if s.rdb == nil || groupID == "" {
		return
	}
	_ = s.rdb.Incr(ctx, "mixpanels:group_rev:"+groupID).Err()
}

// BuildUnifiedSubscription aggregates configs from all mapped panels and caches in Redis.
func (s *SyncService) BuildUnifiedSubscription(ctx context.Context, subToken string) (string, *models.SubUser, error) {
	user, err := s.GetSubUserByToken(ctx, subToken)
	if err != nil {
		return "", nil, err
	}

	cacheKey := "mixpanels:sub:" + subToken
	if s.rdb != nil && user.PanelGroupID != nil && *user.PanelGroupID != "" {
		if rev, rerr := s.rdb.Get(ctx, "mixpanels:group_rev:"+*user.PanelGroupID).Result(); rerr == nil && rev != "" {
			cacheKey += ":" + rev
		}
	}
	if s.rdb != nil {
		if cached, err := s.rdb.Get(ctx, cacheKey).Result(); err == nil && cached != "" {
			return cached, user, nil
		}
	}
	if user.Status != "active" {
		return "", user, nil
	}

	var rawItems []PanelLinkItem
	hadPanelError := false

	type panelSubCfg struct {
		supplierCode           string
		keepConfigsWhenOffline bool
		offlineSubBaseURL      string
		offlineFallbackLinks   []string
		cachedRawLinks         []string
	}
	panelCodes := make(map[string]string)
	panelCfgs := make(map[string]panelSubCfg)
	if pcRows, pcErr := s.pool.Query(ctx, `
		SELECT id::text, COALESCE(panel_options, '{}'::jsonb), COALESCE(cached_raw_links, '[]'::jsonb)
		FROM panels WHERE is_active = TRUE
	`); pcErr == nil {
		for pcRows.Next() {
			var pid string
			var optsRaw, rawLinksJSON json.RawMessage
			if pcRows.Scan(&pid, &optsRaw, &rawLinksJSON) == nil {
				var opts struct {
					SupplierCode           string   `json:"supplier_code"`
					KeepConfigsWhenOffline bool     `json:"keep_configs_when_offline"`
					OfflineSubBaseURL      string   `json:"offline_sub_base_url"`
					OfflineFallbackLinks   []string `json:"offline_fallback_links"`
				}
				_ = json.Unmarshal(optsRaw, &opts)
				var rawCached []string
				if len(rawLinksJSON) > 0 {
					_ = json.Unmarshal(rawLinksJSON, &rawCached)
				}
				code := strings.TrimSpace(opts.SupplierCode)
				if code != "" {
					panelCodes[pid] = code
				}
				panelCfgs[pid] = panelSubCfg{
					supplierCode:           code,
					keepConfigsWhenOffline: opts.KeepConfigsWhenOffline,
					offlineSubBaseURL:      strings.TrimSpace(opts.OfflineSubBaseURL),
					offlineFallbackLinks:   opts.OfflineFallbackLinks,
					cachedRawLinks:         rawCached,
				}
			}
		}
		pcRows.Close()
	}

	saveCachedLinksAsync := func(accountID, panelID string, links []string, prev []string, hasPanelRaw bool) {
		if len(links) == 0 {
			return
		}
		if !stringSlicesEqual(prev, links) && accountID != "" {
			if b, err := json.Marshal(links); err == nil {
				go func(accID string, data []byte) {
					c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
					defer cancel()
					_, _ = s.pool.Exec(c, `UPDATE user_panel_accounts SET cached_links = $1 WHERE id = $2`, data, accID)
				}(accountID, b)
			}
		}
		if !hasPanelRaw && panelID != "" {
			if b, err := json.Marshal(links); err == nil {
				go func(pID string, data []byte) {
					c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
					defer cancel()
					_, _ = s.pool.Exec(c, `UPDATE panels SET cached_raw_links = $1 WHERE id = $2 AND jsonb_array_length(COALESCE(cached_raw_links, '[]'::jsonb)) = 0`, data, pID)
				}(panelID, b)
			}
		}
	}

	var wg sync.WaitGroup
	var mu sync.Mutex

	activePanelIDs := make(map[string]bool)
	if apRows, apErr := s.pool.Query(ctx, `SELECT id::text FROM panels WHERE is_active = TRUE`); apErr == nil {
		for apRows.Next() {
			var apid string
			if apRows.Scan(&apid) == nil {
				activePanelIDs[apid] = true
			}
		}
		apRows.Close()
	}

	activeAccounts := make([]models.UserPanelAccount, 0, len(user.PanelAccounts))
	if user.PanelGroupID != nil && *user.PanelGroupID != "" {
		pgRows, pgErr := s.pool.Query(ctx, `
			SELECT pgm.panel_id::text
			FROM panel_group_members pgm
			JOIN panels p ON p.id = pgm.panel_id
			WHERE pgm.group_id = $1 AND p.is_active = TRUE
		`, *user.PanelGroupID)
		if pgErr == nil {
			var grpPIDs []string
			grpSet := make(map[string]bool)
			for pgRows.Next() {
				var pid string
				if pgRows.Scan(&pid) == nil {
					grpPIDs = append(grpPIDs, pid)
					grpSet[pid] = true
				}
			}
			pgRows.Close()

			if len(grpPIDs) > 0 {
				accByPanel := make(map[string]models.UserPanelAccount, len(user.PanelAccounts))
				for _, a := range user.PanelAccounts {
					accByPanel[a.PanelID] = a
					if grpSet[a.PanelID] && activePanelIDs[a.PanelID] && a.IsActive && a.RemoteUserID != "" {
						activeAccounts = append(activeAccounts, a)
					}
				}
				// Lazy on-demand provisioning for panels newly added to the group
				for _, pid := range grpPIDs {
					a, has := accByPanel[pid]
					if has && a.IsActive && a.RemoteUserID != "" {
						continue
					}
					wg.Add(1)
					go func(panelID string, existing models.UserPanelAccount, exists bool) {
						defer wg.Done()
						pCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
						defer cancel()
						var targetAcc models.UserPanelAccount
						if exists && existing.RemoteUserID != "" {
							_, _ = s.pool.Exec(pCtx, `UPDATE user_panel_accounts SET is_active = TRUE, updated_at = NOW() WHERE id = $1`, existing.ID)
							if prov, _, perr := s.LoadProvider(pCtx, panelID); perr == nil {
								_ = prov.SetUserEnabled(pCtx, existing.RemoteUserID, existing.InboundID, true)
							}
							existing.IsActive = true
							targetAcc = existing
						} else {
							targetAcc = s.createOnSinglePanel(pCtx, *user, panelID, 0, nil)
							if targetAcc.SyncStatus == "error" {
								log.Printf("[sub-lazy] createOnSinglePanel failed user=%s panel=%s err=%s", user.Username, panelID, targetAcc.SyncError)
								mu.Lock()
								hadPanelError = true
								mu.Unlock()
							}
						}
						if targetAcc.RemoteUserID == "" {
							mu.Lock()
							hadPanelError = true
							pcfg := panelCfgs[panelID]
							if pcfg.keepConfigsWhenOffline && len(pcfg.offlineFallbackLinks) > 0 {
								for _, rawL := range pcfg.offlineFallbackLinks {
									if pl := personalizeOfflineLink(rawL, "", "", user.Username); pl != "" {
										rawItems = append(rawItems, PanelLinkItem{PanelID: panelID, PanelCode: panelCodes[panelID], RawLink: pl})
									}
								}
							}
							mu.Unlock()
							return
						}
						prov, _, perr := s.LoadProvider(pCtx, panelID)
						if perr != nil {
							mu.Lock()
							hadPanelError = true
							mu.Unlock()
							return
						}
						if links, lerr := prov.GetSubscriptionConfigs(pCtx, targetAcc.RemoteSubURL, targetAcc.RemoteUserID); lerr == nil && len(links) > 0 {
							saveCachedLinksAsync(targetAcc.ID, panelID, links, targetAcc.CachedLinks, len(panelCfgs[panelID].cachedRawLinks) > 0)
							mu.Lock()
							for _, l := range links {
								rawItems = append(rawItems, PanelLinkItem{PanelID: panelID, PanelCode: panelCodes[panelID], RawLink: l})
							}
							mu.Unlock()
						} else if lerr != nil {
							mu.Lock()
							hadPanelError = true
							pcfg := panelCfgs[panelID]
							if pcfg.keepConfigsWhenOffline {
								fallback := targetAcc.CachedLinks
								if len(fallback) == 0 {
									fallback = pcfg.offlineFallbackLinks
								}
								if len(fallback) == 0 {
									fallback = pcfg.cachedRawLinks
								}
								for _, rawL := range fallback {
									if pl := personalizeOfflineLink(rawL, targetAcc.PanelType, targetAcc.RemoteUserID, user.Username); pl != "" {
										rawItems = append(rawItems, PanelLinkItem{PanelID: panelID, PanelCode: panelCodes[panelID], RawLink: pl})
									}
								}
							}
							mu.Unlock()
						}
					}(pid, a, has)
				}
			}
		}
	} else {
		for _, a := range user.PanelAccounts {
			if a.IsActive && a.RemoteUserID != "" && (len(activePanelIDs) == 0 || activePanelIDs[a.PanelID]) {
				activeAccounts = append(activeAccounts, a)
			}
		}
	}

	for _, acc := range activeAccounts {
		if !acc.IsActive || acc.RemoteUserID == "" {
			continue
		}
		wg.Add(1)
		go func(a models.UserPanelAccount) {
			defer wg.Done()
			pCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
			defer cancel()
			pcfg := panelCfgs[a.PanelID]
			prov, _, err := s.LoadProvider(pCtx, a.PanelID)
			var links []string
			if err == nil {
				links, err = prov.GetSubscriptionConfigs(pCtx, a.RemoteSubURL, a.RemoteUserID)
			}
			if err == nil && len(links) > 0 {
				saveCachedLinksAsync(a.ID, a.PanelID, links, a.CachedLinks, len(pcfg.cachedRawLinks) > 0)
				mu.Lock()
				for _, l := range links {
					rawItems = append(rawItems, PanelLinkItem{PanelID: a.PanelID, PanelCode: panelCodes[a.PanelID], RawLink: l})
				}
				mu.Unlock()
				return
			}

			if err != nil {
				log.Printf("[sub] panel %s (%s) GetSubscriptionConfigs error: %v", a.PanelName, a.PanelType, err)
				mu.Lock()
				hadPanelError = true
				mu.Unlock()
			} else {
				log.Printf("[sub] panel %s (%s) returned 0 links for %s", a.PanelName, a.PanelType, a.RemoteUserID)
			}

			if !pcfg.keepConfigsWhenOffline {
				return
			}

			// Fallback 1: Alternate subscription base URL if configured for this panel
			if pcfg.offlineSubBaseURL != "" && a.RemoteSubURL != "" && prov != nil {
				if altURL := replaceSubBaseURL(a.RemoteSubURL, pcfg.offlineSubBaseURL); altURL != "" {
					altCtx, altCancel := context.WithTimeout(ctx, 5*time.Second)
					altLinks, altErr := prov.GetSubscriptionConfigs(altCtx, altURL, a.RemoteUserID)
					altCancel()
					if altErr == nil && len(altLinks) > 0 {
						saveCachedLinksAsync(a.ID, a.PanelID, altLinks, a.CachedLinks, len(pcfg.cachedRawLinks) > 0)
						mu.Lock()
						for _, l := range altLinks {
							rawItems = append(rawItems, PanelLinkItem{PanelID: a.PanelID, PanelCode: panelCodes[a.PanelID], RawLink: l})
						}
						mu.Unlock()
						return
					}
				}
			}

			// Fallback 2: Persistent per-user cached links from last successful fetch
			if len(a.CachedLinks) > 0 {
				mu.Lock()
				for _, l := range a.CachedLinks {
					rawItems = append(rawItems, PanelLinkItem{PanelID: a.PanelID, PanelCode: panelCodes[a.PanelID], RawLink: l})
				}
				mu.Unlock()
				return
			}

			// Fallback 3: Manual offline template links or panel's last probed raw links (auto-personalized for 3x-ui UUID)
			tmplLinks := pcfg.offlineFallbackLinks
			if len(tmplLinks) == 0 {
				tmplLinks = pcfg.cachedRawLinks
			}
			if len(tmplLinks) > 0 {
				mu.Lock()
				for _, rawL := range tmplLinks {
					if pl := personalizeOfflineLink(rawL, a.PanelType, a.RemoteUserID, user.Username); pl != "" {
						rawItems = append(rawItems, PanelLinkItem{PanelID: a.PanelID, PanelCode: panelCodes[a.PanelID], RawLink: pl})
					}
				}
				mu.Unlock()
			}
		}(acc)
	}
	wg.Wait()

	isRecommendedGroup := false
	if user.PanelGroupID != nil && *user.PanelGroupID != "" {
		_ = s.pool.QueryRow(ctx, `SELECT COALESCE(is_recommended, FALSE) FROM panel_groups WHERE id = $1`, *user.PanelGroupID).Scan(&isRecommendedGroup)
	}

	overrides := make(map[string]HostOverride)
	if isRecommendedGroup {
		// Recommended groups are owned exclusively by SuperAdmin: always use SuperAdmin overrides
		// so SuperAdmin updates propagate immediately without reseller interference.
		adminRows, adminErr := s.pool.Query(ctx, `
			SELECT o.panel_id::text, o.original_remark, o.custom_remark, o.is_enabled, o.sort_order, o.updated_at
			FROM reseller_host_overrides o
			JOIN accounts a ON a.id = o.reseller_id
			WHERE a.role = 'superadmin'
			ORDER BY o.updated_at DESC
		`)
		if adminErr == nil {
			for adminRows.Next() {
				var pid, orig, cust string
				var en bool
				var ord int
				var upd time.Time
				if adminRows.Scan(&pid, &orig, &cust, &en, &ord, &upd) == nil {
					overrides[pid+"|"+orig] = HostOverride{CustomRemark: cust, IsEnabled: en, SortOrder: ord, UpdatedAt: upd}
				}
			}
			adminRows.Close()
		}
	} else {
		// Personal reseller groups use only that reseller's own overrides (never SuperAdmin's).
		ovRows, ovErr := s.pool.Query(ctx, `
			SELECT panel_id::text, original_remark, custom_remark, is_enabled, sort_order, updated_at
			FROM reseller_host_overrides WHERE reseller_id = $1
			ORDER BY updated_at DESC
		`, user.ResellerID)
		if ovErr == nil {
			for ovRows.Next() {
				var pid, orig, cust string
				var en bool
				var ord int
				var upd time.Time
				if ovRows.Scan(&pid, &orig, &cust, &en, &ord, &upd) == nil {
					overrides[pid+"|"+orig] = HostOverride{CustomRemark: cust, IsEnabled: en, SortOrder: ord, UpdatedAt: upd}
				}
			}
			ovRows.Close()
		}
	}

	dataLeft := "Unlimited"
	if user.DataLimitBytes > 0 {
		rem := user.DataLimitBytes - user.UsedBytes
		if rem < 0 {
			rem = 0
		}
		dataLeft = fmt.Sprintf("%.1f GB", float64(rem)/(1024*1024*1024))
	}
	daysLeft := "Unlimited"
	if user.ExpireAt != nil {
		d := int(time.Until(*user.ExpireAt).Hours() / 24)
		if d < 0 {
			d = 0
		}
		daysLeft = fmt.Sprintf("%d", d)
	}

	// Exclude configs hidden by SuperAdmin in panel_options.hidden_configs
	if len(rawItems) > 0 {
		panelIDSet := make(map[string]bool)
		panelIDs := make([]string, 0)
		for _, it := range rawItems {
			if it.PanelID != "" && !panelIDSet[it.PanelID] {
				panelIDSet[it.PanelID] = true
				panelIDs = append(panelIDs, it.PanelID)
			}
		}
		if len(panelIDs) > 0 {
			hiddenByPanel := make(map[string][]string)
			if pRows, err := s.pool.Query(ctx, `SELECT id::text, COALESCE(panel_options, '{}'::jsonb) FROM panels WHERE id::text = ANY($1)`, panelIDs); err == nil {
				for pRows.Next() {
					var pid string
					var optsRaw json.RawMessage
					if pRows.Scan(&pid, &optsRaw) == nil {
						var opts struct {
							HiddenConfigs []string `json:"hidden_configs"`
						}
						if json.Unmarshal(optsRaw, &opts) == nil && len(opts.HiddenConfigs) > 0 {
							hiddenByPanel[pid] = opts.HiddenConfigs
						}
					}
				}
				pRows.Close()
			}
			if len(hiddenByPanel) > 0 {
				rawItems = FilterOutHiddenLinks(rawItems, hiddenByPanel)
			}
		}
	}

	if user.PanelGroupID != nil && *user.PanelGroupID != "" {
		var cfRaw json.RawMessage
		if err := s.pool.QueryRow(ctx, `SELECT COALESCE(config_filters, '{}'::jsonb) FROM panel_groups WHERE id = $1`, *user.PanelGroupID).Scan(&cfRaw); err == nil && len(cfRaw) > 0 {
			var cfgFilters map[string][]string
			if json.Unmarshal(cfRaw, &cfgFilters) == nil && len(cfgFilters) > 0 {
				rawItems = FilterRawLinksByConfigFilters(rawItems, cfgFilters)
			}
		}
	}

	allLinks := ApplyHostOverrides(rawItems, overrides, user.Username, dataLeft, daysLeft)

	joined := strings.Join(allLinks, "\n")
	encoded := base64.StdEncoding.EncodeToString([]byte(joined))
	if s.rdb != nil && encoded != "" && !hadPanelError && len(rawItems) > 0 {
		_ = s.rdb.Set(ctx, cacheKey, encoded, 2*time.Minute).Err()
	}
	return encoded, user, nil
}

func (s *SyncService) GetSubUser(ctx context.Context, id string) (*models.SubUser, error) {
	return s.scanSubUser(ctx, `WHERE su.id = $1`, id)
}

func (s *SyncService) GetSubUserByToken(ctx context.Context, token string) (*models.SubUser, error) {
	return s.scanSubUser(ctx, `WHERE su.sub_token = $1`, token)
}

func (s *SyncService) buildSubURL(subDomain, subToken string) string {
	base := strings.TrimRight(subDomain, "/")
	if base == "" {
		base = s.publicBaseURL
	}
	return base + "/sub/" + subToken
}

// pickSubDomain selects the next active subdomain with assigned_users < max_users,
// or cycles round-robin to the least-loaded active subdomain when all have reached max_users.
func (s *SyncService) resolveFinalUsername(ctx context.Context, resellerID, rawUsername string) string {
	type usernameRule struct {
		Prefix      string `json:"prefix"`
		SuffixMode  string `json:"suffix_mode"` // none | random4 | random_digits | custom
		SuffixValue string `json:"suffix_value"`
	}
	rule := usernameRule{SuffixMode: "random_digits"}
	loadRule := func(key string) bool {
		var val string
		if err := s.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = $1`, key).Scan(&val); err == nil && strings.TrimSpace(val) != "" {
			var parsed usernameRule
			if json.Unmarshal([]byte(val), &parsed) == nil {
				rule = parsed
				return true
			}
		}
		return false
	}
	if resellerID == "" || !loadRule("username_rule_"+resellerID) {
		loadRule("username_rule_global")
	}
	if strings.TrimSpace(rule.Prefix) == "" {
		var gVal string
		if err := s.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = 'username_rule_global'`).Scan(&gVal); err == nil {
			var gp usernameRule
			if json.Unmarshal([]byte(gVal), &gp) == nil && strings.TrimSpace(gp.Prefix) != "" {
				rule.Prefix = gp.Prefix
			}
		}
		if strings.TrimSpace(rule.Prefix) == "" {
			rule.Prefix = "mp"
		}
	}

	name := strings.TrimSpace(rule.Prefix) + strings.TrimSpace(rawUsername)
	switch rule.SuffixMode {
	case "none":
		return name
	case "random_digits":
		var b [2]byte
		_, _ = rand.Read(b[:])
		num := (int(b[0])<<8 | int(b[1])) % 10000
		return fmt.Sprintf("%s_%04d", name, num)
	case "custom":
		return name + strings.TrimSpace(rule.SuffixValue)
	default: // random4
		var b [2]byte
		_, _ = rand.Read(b[:])
		return fmt.Sprintf("%s_%s", name, hex.EncodeToString(b[:]))
	}
}

func (s *SyncService) pickSubDomain(ctx context.Context) string {
	var id, domain string
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, domain
		FROM sub_domains
		WHERE is_active = TRUE AND assigned_users < max_users
		ORDER BY priority ASC, assigned_users ASC, created_at ASC
		LIMIT 1
	`).Scan(&id, &domain)
	if err != nil {
		err = s.pool.QueryRow(ctx, `
			SELECT id::text, domain
			FROM sub_domains
			WHERE is_active = TRUE
			ORDER BY assigned_users ASC, priority ASC, created_at ASC
			LIMIT 1
		`).Scan(&id, &domain)
		if err != nil {
			return ""
		}
	}
	_, _ = s.pool.Exec(ctx, `UPDATE sub_domains SET assigned_users = assigned_users + 1 WHERE id = $1`, id)
	return domain
}

func (s *SyncService) scanSubUser(ctx context.Context, whereClause, arg string) (*models.SubUser, error) {
	var u models.SubUser
	err := s.pool.QueryRow(ctx, `
		SELECT su.id, su.reseller_id, su.group_id, su.panel_group_id, COALESCE(ug.name, ''), COALESCE(ug.color, ''),
		       su.username, su.sub_token, COALESCE(su.sub_domain, ''), su.data_limit_bytes, su.used_bytes, su.lifetime_used_bytes, su.expire_at, su.on_hold_days, su.reserved_days, su.reserved_gb, su.reserved_on_hold, su.status, su.ip_limit, su.note, su.panel_specific_options, su.created_at, su.updated_at
		FROM sub_users su
		LEFT JOIN user_groups ug ON ug.id = su.group_id `+whereClause, arg).Scan(
		&u.ID, &u.ResellerID, &u.GroupID, &u.PanelGroupID, &u.GroupName, &u.GroupColor,
		&u.Username, &u.SubToken, &u.SubDomain, &u.DataLimitBytes,
		&u.UsedBytes, &u.LifetimeUsedBytes, &u.ExpireAt, &u.OnHoldDays, &u.ReservedDays, &u.ReservedGB, &u.ReservedOnHold, &u.Status, &u.IPLimit, &u.Note,
		&u.PanelSpecificOptions, &u.CreatedAt, &u.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	u.SubURL = s.buildSubURL(u.SubDomain, u.SubToken)
	u.PanelAccounts, _ = s.GetUserPanelAccounts(ctx, u.ID)
	return &u, nil
}

func (s *SyncService) ProbePanelConfigs(ctx context.Context, prov panels.PanelProvider, panelID string) ([]CachedConfig, int) {
	var remoteSubURL, remoteUserID string
	err := s.pool.QueryRow(ctx, `
		SELECT COALESCE(remote_sub_url, ''), COALESCE(remote_user_id, '')
		FROM user_panel_accounts
		WHERE panel_id = $1 AND is_active = TRUE AND remote_user_id <> ''
		ORDER BY last_synced_at DESC
		LIMIT 1
	`, panelID).Scan(&remoteSubURL, &remoteUserID)

	var links []string
	if err == nil && remoteUserID != "" {
		links, err = prov.GetSubscriptionConfigs(ctx, remoteSubURL, remoteUserID)
		if err != nil {
			log.Printf("[probe] panel %s user %s: links=%d err=%v (subURL=%q)", panelID, remoteUserID, len(links), err, remoteSubURL)
		}
	}

	// If the panel has no active MixPanels users yet (e.g., freshly added panel),
	// create a tiny temporary probe user, fetch its configs, and delete it immediately.
	if len(links) == 0 && (err != nil || remoteUserID == "") {
		inbounds, inbErr := prov.ListInbounds(ctx)
		if inbErr != nil {
			log.Printf("[probe] panel %s list inbounds for temp user failed: %v", panelID, inbErr)
			return nil, 0
		}
		inboundID := 0
		panelOpts := map[string]interface{}{}
		if len(inbounds) > 0 {
			inboundID = inbounds[0].ID
			if prov.Type() == "pasarguard" || prov.Type() == "nodex" {
				gids := make([]int, 0, len(inbounds))
				for _, ib := range inbounds {
					if ib.ID > 0 {
						gids = append(gids, ib.ID)
					}
				}
				if len(gids) > 0 {
					panelOpts["group_ids"] = gids
				}
			}
		}
		rndBytes := make([]byte, 3)
		_, _ = rand.Read(rndBytes)
		tmpUsername := "mp_probe_" + hex.EncodeToString(rndBytes)
		exp := time.Now().UTC().Add(1 * time.Hour)
		created, cErr := prov.CreateUser(ctx, panels.CreateUserRequest{
			Username:       tmpUsername,
			DataLimitBytes: 10 * 1024 * 1024, // 10 MB temporary limit
			ExpireAt:       &exp,
			Enabled:        true,
			Note:           "MixPanels temporary config probe",
			InboundID:      inboundID,
			PanelOptions:   panelOpts,
		})
		if cErr != nil {
			log.Printf("[probe] panel %s temp user create failed: %v", panelID, cErr)
			return nil, 0
		}
		defer func() {
			delCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			if dErr := prov.DeleteUser(delCtx, created.RemoteUserID, created.InboundID); dErr != nil {
				log.Printf("[probe] panel %s temp user delete failed (%s): %v", panelID, created.RemoteUserID, dErr)
			}
		}()

		if len(created.Links) > 0 {
			links = created.Links
		} else {
			links, err = prov.GetSubscriptionConfigs(ctx, created.SubURL, created.RemoteUserID)
			if err != nil {
				log.Printf("[probe] panel %s temp user %s fetch failed: %v", panelID, created.RemoteUserID, err)
			}
		}
	}

	if len(links) == 0 {
		return nil, 0
	}
	if rawB, err := json.Marshal(links); err == nil {
		_, _ = s.pool.Exec(ctx, `UPDATE panels SET cached_raw_links = $1 WHERE id = $2`, rawB, panelID)
	}
	configs, avgLatency := ParseAndPingConfigs(ctx, links)

	// Exclude superadmin-hidden info/timeout configs from panel average latency
	var optsRaw json.RawMessage
	if err := s.pool.QueryRow(ctx, `SELECT COALESCE(panel_options, '{}'::jsonb) FROM panels WHERE id = $1`, panelID).Scan(&optsRaw); err == nil {
		var opts struct {
			HiddenConfigs []string `json:"hidden_configs"`
		}
		if json.Unmarshal(optsRaw, &opts) == nil && len(opts.HiddenConfigs) > 0 {
			isHidden := BuildHiddenConfigMatcher(opts.HiddenConfigs)
			sum, cnt := 0, 0
			for _, c := range configs {
				if isHidden(c.Remark) {
					continue
				}
				if c.LatencyMS > 0 {
					sum += c.LatencyMS
					cnt++
				}
			}
			if cnt > 0 {
				avgLatency = sum / cnt
			} else {
				avgLatency = 0
			}
		}
	}
	return configs, avgLatency
}

func (s *SyncService) EvaluatePanelQuality(ctx context.Context) {
	// Immediately curate using existing DB probe data on startup before waiting for all panels
	s.AutoCurateRecommendedGroups(ctx)

	rows, err := s.pool.Query(ctx, `SELECT id, name, quality_score, uptime_pct, COALESCE(quality_status, 'healthy') FROM panels WHERE is_active = TRUE`)
	if err != nil {
		return
	}
	type item struct {
		id         string
		name       string
		score      float64
		uptime     float64
		prevStatus string
	}
	var list []item
	for rows.Next() {
		var it item
		if rows.Scan(&it.id, &it.name, &it.score, &it.uptime, &it.prevStatus) == nil {
			list = append(list, it)
		}
	}
	rows.Close()

	for _, it := range list {
		prov, _, err := s.LoadProvider(ctx, it.id)
		if err != nil {
			continue
		}
		pCtx, pCancel := context.WithTimeout(ctx, 15*time.Second)
		inbounds, testErr := prov.ListInbounds(pCtx)
		pCancel()

		newScore := it.score
		newUptime := it.uptime
		lastErr := ""
		if testErr != nil {
			newScore -= 15
			if newScore < 0 {
				newScore = 0
			}
			newUptime -= 5.0
			if newUptime < 0 {
				newUptime = 0
			}
			lastErr = testErr.Error()
		} else {
			newScore += 20
			if newScore < 60 {
				newScore = 60
			}
			if newScore > 100 {
				newScore = 100
			}
			newUptime = newUptime*0.85 + 15.0
			if newUptime >= 99.0 {
				newUptime = 100
			}
		}

		status := "healthy"
		if testErr != nil {
			if newScore < 40 {
				status = "down"
			} else {
				status = "degraded"
			}
		} else if newScore < 75 {
			status = "degraded"
		}

		probeCtx, probeCancel := context.WithTimeout(ctx, 45*time.Second)
		configs, tcpLatency := s.ProbePanelConfigs(probeCtx, prov, it.id)
		probeCancel()
		if len(inbounds) > 0 {
			inbJSON, _ := json.Marshal(inbounds)
			_, _ = s.pool.Exec(ctx, `
				UPDATE panels
				SET quality_score = $1, quality_status = $2, penalty_rate = 0, uptime_pct = $3,
				    cached_inbounds = $4, last_error = $5, last_health_check = NOW(), updated_at = NOW()
				WHERE id = $6
			`, newScore, status, newUptime, inbJSON, lastErr, it.id)
		} else {
			_, _ = s.pool.Exec(ctx, `
				UPDATE panels
				SET quality_score = $1, quality_status = $2, penalty_rate = 0, uptime_pct = $3,
				    last_error = $4, last_health_check = NOW(), updated_at = NOW()
				WHERE id = $5
			`, newScore, status, newUptime, lastErr, it.id)
		}

		if len(configs) > 0 {
			cfgJSON, _ := json.Marshal(configs)
			_, _ = s.pool.Exec(ctx, `
				UPDATE panels SET cached_configs = $1, latency_ms = $2, updated_at = NOW() WHERE id = $3
			`, cfgJSON, tcpLatency, it.id)
		}
		s.AutoCurateRecommendedGroups(ctx)

		if status == "down" {
			go s.SendAdminTelegramAlert(
				context.Background(),
				"panel_down:"+it.id,
				30*time.Minute,
				fmt.Sprintf("🔴 هشدار قطعی پنل در MixPanels\nپنل: %s\nخطا: %s\n\nعملیات کاربران روی این پنل در صف انتظار ذخیره می‌شوند و پس از وصل شدن خودکار اعمال خواهند شد.", it.name, lastErr),
			)
		} else if it.prevStatus == "down" && testErr == nil {
			go s.SendAdminTelegramAlert(
				context.Background(),
				"panel_up:"+it.id,
				5*time.Minute,
				fmt.Sprintf("🟢 پنل «%s» دوباره متصل شد.\nدر حال اجرای خودکار عملیات‌های معوق صف همگام‌سازی...", it.name),
			)
			go s.ProcessPanelSyncQueue(context.Background())
		}
	}

	s.AutoCurateRecommendedGroups(ctx)
}

// AutoCurateRecommendedGroups updates all SuperAdmin recommended groups (is_recommended = TRUE)
// using the latest 5-minute config ping results, keeping only reachable configs (latency_ms > 0)
// and panels with keep_configs_when_offline=true, without overwriting SuperAdmin custom remarks.
func (s *SyncService) AutoCurateRecommendedGroups(ctx context.Context) {
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, COALESCE(quality_status, 'healthy'), COALESCE(cached_configs, '[]'::jsonb), COALESCE(panel_options, '{}'::jsonb)
		FROM panels
		WHERE is_active = TRUE
		ORDER BY id::text ASC
	`)
	if err != nil {
		return
	}
	defer rows.Close()

	var healthyPanelIDs []string
	cfgFilters := make(map[string][]string)

	for rows.Next() {
		var pid, qStatus string
		var cfgRaw, optsRaw json.RawMessage
		if rows.Scan(&pid, &qStatus, &cfgRaw, &optsRaw) != nil {
			continue
		}
		var opts struct {
			HiddenConfigs          []string `json:"hidden_configs"`
			KeepConfigsWhenOffline bool     `json:"keep_configs_when_offline"`
		}
		_ = json.Unmarshal(optsRaw, &opts)
		if qStatus == "down" && !opts.KeepConfigsWhenOffline {
			continue
		}
		isHidden := BuildHiddenConfigMatcher(opts.HiddenConfigs)

		var cfgs []CachedConfig
		_ = json.Unmarshal(cfgRaw, &cfgs)

		var goodRemarks []string
		var allVisible []string
		seenGood := make(map[string]bool)
		seenVis := make(map[string]bool)

		for _, c := range cfgs {
			rem := strings.TrimSpace(c.Remark)
			if rem == "" || isHidden(rem) {
				continue
			}
			if !seenVis[rem] {
				seenVis[rem] = true
				allVisible = append(allVisible, rem)
			}
			if c.LatencyMS > 0 && !seenGood[rem] {
				seenGood[rem] = true
				goodRemarks = append(goodRemarks, rem)
			}
		}

		if len(goodRemarks) > 0 {
			healthyPanelIDs = append(healthyPanelIDs, pid)
			cfgFilters[pid] = goodRemarks
		} else if opts.KeepConfigsWhenOffline && len(allVisible) > 0 {
			healthyPanelIDs = append(healthyPanelIDs, pid)
			cfgFilters[pid] = allVisible
		}
	}

	// Safety guard: never wipe the recommended group if all panels fail simultaneously
	if len(healthyPanelIDs) == 0 {
		return
	}

	newCFBytes, _ := json.Marshal(cfgFilters)
	newCFStr := string(newCFBytes)

	grpRows, err := s.pool.Query(ctx, `
		SELECT pg.id::text, COALESCE(pg.config_filters::text, '{}'),
		       COALESCE(array_agg(pgm.panel_id::text ORDER BY pgm.panel_id) FILTER (WHERE pgm.panel_id IS NOT NULL), '{}')
		FROM panel_groups pg
		LEFT JOIN panel_group_members pgm ON pgm.group_id = pg.id
		WHERE pg.is_recommended = TRUE
		GROUP BY pg.id
	`)
	if err != nil {
		return
	}
	type grpInfo struct {
		id      string
		oldCF   string
		oldPIDs []string
	}
	var recGroups []grpInfo
	for grpRows.Next() {
		var g grpInfo
		if grpRows.Scan(&g.id, &g.oldCF, &g.oldPIDs) == nil {
			recGroups = append(recGroups, g)
		}
	}
	grpRows.Close()

	anyChanged := false
	for _, g := range recGroups {
		if stringSlicesEqual(g.oldPIDs, healthyPanelIDs) && g.oldCF == newCFStr {
			continue
		}
		_, _ = s.pool.Exec(ctx, `DELETE FROM panel_group_members WHERE group_id = $1`, g.id)
		for _, pid := range healthyPanelIDs {
			_, _ = s.pool.Exec(ctx, `INSERT INTO panel_group_members (group_id, panel_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, g.id, pid)
		}
		_, _ = s.pool.Exec(ctx, `UPDATE panel_groups SET config_filters = $1 WHERE id = $2`, newCFBytes, g.id)
		anyChanged = true
		log.Printf("[auto-curate] updated recommended group %s: %d healthy panels", g.id, len(healthyPanelIDs))
	}
	if anyChanged {
		s.InvalidateAllSubCache(ctx)
	}
}

func (s *SyncService) ListSubUsers(ctx context.Context, resellerID string) ([]models.SubUser, error) {
	query := `
		SELECT su.id, su.reseller_id, su.group_id, su.panel_group_id, COALESCE(ug.name, ''), COALESCE(ug.color, ''),
		       su.username, su.sub_token, COALESCE(su.sub_domain, ''), su.data_limit_bytes, su.used_bytes, su.lifetime_used_bytes, su.expire_at, su.on_hold_days, su.reserved_days, su.reserved_gb, su.reserved_on_hold, su.status, su.ip_limit, su.note, su.panel_specific_options, su.created_at, su.updated_at
		FROM sub_users su
		LEFT JOIN user_groups ug ON ug.id = su.group_id `
	var args []any
	if resellerID != "" {
		query += `WHERE su.reseller_id = $1 `
		args = append(args, resellerID)
	}
	query += `ORDER BY su.created_at DESC LIMIT 200`
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var users []models.SubUser
	for rows.Next() {
		var u models.SubUser
		if err := rows.Scan(
			&u.ID, &u.ResellerID, &u.GroupID, &u.PanelGroupID, &u.GroupName, &u.GroupColor,
			&u.Username, &u.SubToken, &u.SubDomain, &u.DataLimitBytes,
			&u.UsedBytes, &u.LifetimeUsedBytes, &u.ExpireAt, &u.OnHoldDays, &u.ReservedDays, &u.ReservedGB, &u.ReservedOnHold, &u.Status, &u.IPLimit, &u.Note,
			&u.PanelSpecificOptions, &u.CreatedAt, &u.UpdatedAt,
		); err != nil {
			return nil, err
		}
		u.SubURL = s.buildSubURL(u.SubDomain, u.SubToken)
		u.PanelAccounts, _ = s.GetUserPanelAccounts(ctx, u.ID)
		users = append(users, u)
	}
	return users, nil
}

func (s *SyncService) GetUserPanelAccounts(ctx context.Context, subUserID string) ([]models.UserPanelAccount, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT upa.id, upa.sub_user_id, upa.panel_id, p.name, p.panel_type,
		       upa.remote_user_id, upa.inbound_id, upa.remote_sub_url, COALESCE(upa.cached_links, '[]'::jsonb),
		       upa.last_synced_used_bytes, upa.archived_used_bytes, upa.is_active, upa.sync_status, upa.sync_error, upa.last_synced_at
		FROM user_panel_accounts upa
		JOIN panels p ON p.id = upa.panel_id
		WHERE upa.sub_user_id = $1
		ORDER BY upa.is_active DESC, p.name ASC
	`, subUserID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []models.UserPanelAccount
	for rows.Next() {
		var a models.UserPanelAccount
		var cachedRaw json.RawMessage
		if err := rows.Scan(
			&a.ID, &a.SubUserID, &a.PanelID, &a.PanelName, &a.PanelType,
			&a.RemoteUserID, &a.InboundID, &a.RemoteSubURL, &cachedRaw,
			&a.LastSyncedUsedBytes, &a.ArchivedUsedBytes, &a.IsActive, &a.SyncStatus, &a.SyncError, &a.LastSyncedAt,
		); err != nil {
			return nil, err
		}
		if len(cachedRaw) > 0 {
			_ = json.Unmarshal(cachedRaw, &a.CachedLinks)
		}
		out = append(out, a)
	}
	return out, nil
}

func (s *SyncService) invalidateSubCache(ctx context.Context, subToken string) {
	if s.rdb != nil && subToken != "" {
		_ = s.rdb.Del(ctx, "mixpanels:sub:"+subToken).Err()
		var pgID string
		if err := s.pool.QueryRow(ctx, `SELECT COALESCE(panel_group_id::text, '') FROM sub_users WHERE sub_token = $1`, subToken).Scan(&pgID); err == nil && pgID != "" {
			if rev, rerr := s.rdb.Get(ctx, "mixpanels:group_rev:"+pgID).Result(); rerr == nil && rev != "" {
				_ = s.rdb.Del(ctx, "mixpanels:sub:"+subToken+":"+rev).Err()
			}
		}
	}
}

func generateToken(numBytes int) string {
	b := make([]byte, numBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
