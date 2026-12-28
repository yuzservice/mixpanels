package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/yuzservice/mixpanels/backend/internal/panels"
)

type SyncQueueItem struct {
	ID           string     `json:"id"`
	SubUserID    string     `json:"sub_user_id"`
	PanelID      string     `json:"panel_id"`
	PanelName    string     `json:"panel_name"`
	PanelType    string     `json:"panel_type"`
	RemoteUserID string     `json:"remote_user_id"`
	InboundID    int        `json:"inbound_id"`
	Username     string     `json:"username"`
	Action       string     `json:"action"`
	Status       string     `json:"status"`
	Attempts     int        `json:"attempts"`
	LastError    string     `json:"last_error"`
	NextRetryAt  time.Time  `json:"next_retry_at"`
	CompletedAt  *time.Time `json:"completed_at,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
}

type updateQueuePayload struct {
	DataLimitBytes int64      `json:"data_limit_bytes"`
	ExpireAt       *time.Time `json:"expire_at,omitempty"`
	IPLimit        int        `json:"ip_limit"`
	Enabled        bool       `json:"enabled"`
	Note           string     `json:"note"`
}

var (
	alertMu        sync.Mutex
	alertCooldowns = make(map[string]time.Time)
)

// SendAdminTelegramAlert sends an operational alert to all active SuperAdmin Telegram accounts
// with a cooldown per dedupKey to prevent flooding.
func (s *SyncService) SendAdminTelegramAlert(ctx context.Context, dedupKey string, cooldown time.Duration, text string) {
	if dedupKey != "" && cooldown > 0 {
		alertMu.Lock()
		if until, ok := alertCooldowns[dedupKey]; ok && time.Now().Before(until) {
			alertMu.Unlock()
			return
		}
		alertCooldowns[dedupKey] = time.Now().Add(cooldown)
		alertMu.Unlock()
	}

	var token, apiBase string
	_ = s.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = 'telegram_bot_token'`).Scan(&token)
	token = strings.TrimSpace(token)
	if token == "" {
		token = strings.TrimSpace(os.Getenv("TELEGRAM_BOT_TOKEN"))
	}
	if token == "" {
		return
	}
	_ = s.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = 'telegram_api_base'`).Scan(&apiBase)
	apiBase = strings.TrimRight(strings.TrimSpace(apiBase), "/")
	if apiBase == "" {
		apiBase = "https://api.telegram.org"
	}

	rows, err := s.pool.Query(ctx, `
		SELECT DISTINCT telegram_id::text
		FROM accounts
		WHERE role = 'superadmin' AND is_active = TRUE AND telegram_id IS NOT NULL
	`)
	if err != nil {
		return
	}
	defer rows.Close()

	var chatIDs []string
	for rows.Next() {
		var cid string
		if rows.Scan(&cid) == nil && cid != "" {
			chatIDs = append(chatIDs, cid)
		}
	}
	if len(chatIDs) == 0 {
		return
	}

	client := &http.Client{Timeout: 8 * time.Second}
	for _, cid := range chatIDs {
		body, _ := json.Marshal(map[string]any{
			"chat_id": cid,
			"text":    text,
		})
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, apiBase+"/bot"+token+"/sendMessage", bytes.NewReader(body))
		if err != nil {
			continue
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(req)
		if err == nil {
			_ = resp.Body.Close()
		}
	}
}

func (s *SyncService) enqueuePanelOp(ctx context.Context, subUserID, panelID, remoteUserID string, inboundID int, username, action string, payload any, opErr error) {
	errMsg := ""
	if opErr != nil {
		errMsg = opErr.Error()
		if len(errMsg) > 500 {
			errMsg = errMsg[:500]
		}
	}
	payloadBytes, _ := json.Marshal(payload)
	if len(payloadBytes) == 0 {
		payloadBytes = []byte("{}")
	}

	// Coalesce conflicting pending operations for the same (sub_user_id, panel_id)
	if subUserID != "" {
		switch action {
		case "enable", "disable":
			_, _ = s.pool.Exec(ctx, `
				DELETE FROM panel_sync_queue
				WHERE sub_user_id = $1 AND panel_id = $2 AND status = 'pending' AND action IN ('enable', 'disable')
			`, subUserID, panelID)
		case "update_limits":
			_, _ = s.pool.Exec(ctx, `
				DELETE FROM panel_sync_queue
				WHERE sub_user_id = $1 AND panel_id = $2 AND status = 'pending' AND action = 'update_limits'
			`, subUserID, panelID)
		case "delete":
			_, _ = s.pool.Exec(ctx, `
				DELETE FROM panel_sync_queue
				WHERE sub_user_id = $1 AND panel_id = $2 AND status = 'pending'
			`, subUserID, panelID)
		}
	}

	var subUIDArg any
	if subUserID != "" {
		subUIDArg = subUserID
	}

	_, _ = s.pool.Exec(ctx, `
		INSERT INTO panel_sync_queue (sub_user_id, panel_id, remote_user_id, inbound_id, username, action, payload, status, attempts, last_error, next_retry_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'pending', 1, $8, NOW() + INTERVAL '1 minute')
	`, subUIDArg, panelID, remoteUserID, inboundID, username, action, string(payloadBytes), errMsg)

	if subUserID != "" && action != "delete" {
		_, _ = s.pool.Exec(ctx, `
			UPDATE user_panel_accounts
			SET sync_status = 'pending', sync_error = $1, updated_at = NOW()
			WHERE sub_user_id = $2 AND panel_id = $3
		`, errMsg, subUserID, panelID)
	}
}

func (s *SyncService) markPanelOpResolved(ctx context.Context, subUserID, panelID string, actions ...string) {
	if subUserID == "" || len(actions) == 0 {
		return
	}
	_, _ = s.pool.Exec(ctx, `
		UPDATE panel_sync_queue
		SET status = 'completed', last_error = '', completed_at = NOW(), updated_at = NOW()
		WHERE sub_user_id = $1 AND panel_id = $2 AND status = 'pending' AND action = ANY($3)
	`, subUserID, panelID, actions)
	_, _ = s.pool.Exec(ctx, `
		UPDATE user_panel_accounts
		SET sync_status = 'synced', sync_error = '', last_synced_at = NOW(), updated_at = NOW()
		WHERE sub_user_id = $1 AND panel_id = $2 AND sync_status IN ('pending', 'error')
	`, subUserID, panelID)
}

// ExecuteOrEnqueueSetEnabled tries SetUserEnabled immediately; if the panel is unreachable or errors,
// it persists the operation in panel_sync_queue for automatic durable retry.
func (s *SyncService) ExecuteOrEnqueueSetEnabled(ctx context.Context, subUserID, panelID, remoteUserID string, inboundID int, username string, enabled bool) {
	if remoteUserID == "" {
		return
	}
	action := "disable"
	if enabled {
		action = "enable"
	}
	prov, _, err := s.LoadProvider(ctx, panelID)
	if err == nil {
		err = prov.SetUserEnabled(ctx, remoteUserID, inboundID, enabled)
	}
	if err != nil {
		log.Printf("[sync-queue] %s failed for user=%s panel=%s: %v (queued for retry)", action, username, panelID, err)
		s.enqueuePanelOp(ctx, subUserID, panelID, remoteUserID, inboundID, username, action, nil, err)
		return
	}
	s.markPanelOpResolved(ctx, subUserID, panelID, "enable", "disable")
}

// ExecuteOrEnqueueUpdateUser tries UpdateUser immediately; on failure, queues update_limits for retry.
func (s *SyncService) ExecuteOrEnqueueUpdateUser(ctx context.Context, subUserID, panelID, remoteUserID string, inboundID int, username string, req panels.UpdateUserRequest) error {
	if remoteUserID == "" {
		return nil
	}
	prov, _, err := s.LoadProvider(ctx, panelID)
	if err == nil {
		_, err = prov.UpdateUser(ctx, req)
	}
	if err != nil {
		log.Printf("[sync-queue] update_limits failed for user=%s panel=%s: %v (queued for retry)", username, panelID, err)
		s.enqueuePanelOp(ctx, subUserID, panelID, remoteUserID, inboundID, username, "update_limits", updateQueuePayload{
			DataLimitBytes: req.DataLimitBytes,
			ExpireAt:       req.ExpireAt,
			IPLimit:        req.IPLimit,
			Enabled:        req.Enabled,
			Note:           req.Note,
		}, err)
		return err
	}
	s.markPanelOpResolved(ctx, subUserID, panelID, "update_limits", "enable", "disable")
	return nil
}

// ExecuteOrEnqueueDeleteUser tries DeleteUser immediately; on failure, queues delete for retry even after sub_users deletion.
func (s *SyncService) ExecuteOrEnqueueDeleteUser(ctx context.Context, panelID, remoteUserID string, inboundID int, username string) {
	if remoteUserID == "" {
		return
	}
	prov, _, err := s.LoadProvider(ctx, panelID)
	if err == nil {
		err = prov.DeleteUser(ctx, remoteUserID, inboundID)
	}
	if err != nil {
		log.Printf("[sync-queue] delete failed for user=%s panel=%s: %v (queued for retry)", username, panelID, err)
		s.enqueuePanelOp(ctx, "", panelID, remoteUserID, inboundID, username, "delete", nil, err)
	}
}

// BulkQueueResellerUsersStatus atomically suspends or resumes all eligible subscribers of a reseller
// in PostgreSQL, clears their Redis sub cache, and bulk-enqueues panel_sync_queue operations
// so even thousands of users are handled in <20ms HTTP time with throttled background execution.
func (s *SyncService) BulkQueueResellerUsersStatus(ctx context.Context, resellerID string, resume bool) (int, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	var affected int64
	if !resume {
		tag, err := tx.Exec(ctx, `
			UPDATE sub_users
			SET status = 'disabled', updated_at = NOW()
			WHERE reseller_id = $1 AND status = 'active'
		`, resellerID)
		if err != nil {
			return 0, err
		}
		affected = tag.RowsAffected()

		_, _ = tx.Exec(ctx, `
			DELETE FROM panel_sync_queue q
			USING sub_users su
			WHERE q.sub_user_id = su.id AND su.reseller_id = $1 AND q.status = 'pending' AND q.action IN ('enable', 'disable')
		`, resellerID)

		_, err = tx.Exec(ctx, `
			INSERT INTO panel_sync_queue (sub_user_id, panel_id, remote_user_id, inbound_id, username, action, payload, status, attempts, next_retry_at)
			SELECT su.id, upa.panel_id, upa.remote_user_id, upa.inbound_id, su.username, 'disable', '{}'::jsonb, 'pending', 0, NOW()
			FROM user_panel_accounts upa
			JOIN sub_users su ON su.id = upa.sub_user_id
			WHERE su.reseller_id = $1 AND su.status = 'disabled' AND upa.is_active = TRUE AND upa.remote_user_id <> ''
		`, resellerID)
		if err != nil {
			return 0, err
		}
	} else {
		tag, err := tx.Exec(ctx, `
			UPDATE sub_users
			SET status = 'active', updated_at = NOW()
			WHERE reseller_id = $1
			  AND status = 'disabled'
			  AND (data_limit_bytes = 0 OR used_bytes < data_limit_bytes)
			  AND (expire_at IS NULL OR expire_at > NOW())
		`, resellerID)
		if err != nil {
			return 0, err
		}
		affected = tag.RowsAffected()

		_, _ = tx.Exec(ctx, `
			DELETE FROM panel_sync_queue q
			USING sub_users su
			WHERE q.sub_user_id = su.id AND su.reseller_id = $1 AND q.status = 'pending' AND q.action IN ('enable', 'disable')
		`, resellerID)

		_, err = tx.Exec(ctx, `
			INSERT INTO panel_sync_queue (sub_user_id, panel_id, remote_user_id, inbound_id, username, action, payload, status, attempts, next_retry_at)
			SELECT su.id, upa.panel_id, upa.remote_user_id, upa.inbound_id, su.username, 'enable', '{}'::jsonb, 'pending', 0, NOW()
			FROM user_panel_accounts upa
			JOIN sub_users su ON su.id = upa.sub_user_id
			WHERE su.reseller_id = $1 AND su.status = 'active' AND upa.is_active = TRUE AND upa.remote_user_id <> ''
		`, resellerID)
		if err != nil {
			return 0, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	s.InvalidateResellerSubCache(ctx, resellerID)
	go s.ProcessPanelSyncQueue(context.Background())
	return int(affected), nil
}

var processSyncQueueMu sync.Mutex

// ProcessPanelSyncQueue retries all due pending panel operations in durable FIFO order.
// Drains up to 10 batches of 100 items using a 6-worker concurrent pool with gentle pacing.
func (s *SyncService) ProcessPanelSyncQueue(ctx context.Context) {
	if !processSyncQueueMu.TryLock() {
		return
	}
	defer processSyncQueueMu.Unlock()

	type qRow struct {
		id, subUserID, panelID, panelName, remoteUserID, username, action string
		inboundID, attempts                                               int
		payload                                                           []byte
	}

	for batch := 0; batch < 10; batch++ {
		if ctx.Err() != nil {
			return
		}
		rows, err := s.pool.Query(ctx, `
			SELECT q.id::text, COALESCE(q.sub_user_id::text, ''), q.panel_id::text, COALESCE(p.name, ''),
			       q.remote_user_id, q.inbound_id, q.username, q.action, q.payload, q.attempts
			FROM panel_sync_queue q
			JOIN panels p ON p.id = q.panel_id
			WHERE q.status = 'pending' AND q.next_retry_at <= NOW() AND p.is_active = TRUE
			ORDER BY q.created_at ASC
			LIMIT 100
		`)
		if err != nil {
			return
		}
		var due []qRow
		for rows.Next() {
			var r qRow
			if rows.Scan(&r.id, &r.subUserID, &r.panelID, &r.panelName, &r.remoteUserID, &r.inboundID, &r.username, &r.action, &r.payload, &r.attempts) == nil {
				due = append(due, r)
			}
		}
		rows.Close()

		if len(due) == 0 {
			break
		}

		sem := make(chan struct{}, 6)
		var wg sync.WaitGroup

		for _, item := range due {
			if ctx.Err() != nil {
				break
			}
			wg.Add(1)
			go func(item qRow) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()

				if ctx.Err() != nil {
					return
				}

				// Verify Source of Truth before applying enable/disable so stale ops are discarded
				if item.subUserID != "" && (item.action == "enable" || item.action == "disable") {
					var currentStatus string
					if err := s.pool.QueryRow(ctx, `SELECT status FROM sub_users WHERE id = $1`, item.subUserID).Scan(&currentStatus); err == nil {
						if item.action == "disable" && currentStatus == "active" {
							_, _ = s.pool.Exec(ctx, `DELETE FROM panel_sync_queue WHERE id = $1`, item.id)
							return
						}
						if item.action == "enable" && currentStatus != "active" {
							_, _ = s.pool.Exec(ctx, `DELETE FROM panel_sync_queue WHERE id = $1`, item.id)
							return
						}
					}
				}

				opErr := s.executeQueuedItem(ctx, item.panelID, item.remoteUserID, item.inboundID, item.action, item.payload)
				if opErr == nil {
					_, _ = s.pool.Exec(ctx, `
						UPDATE panel_sync_queue
						SET status = 'completed', last_error = '', completed_at = NOW(), updated_at = NOW()
						WHERE id = $1
					`, item.id)
					if item.subUserID != "" && item.action != "delete" {
						_, _ = s.pool.Exec(ctx, `
							UPDATE user_panel_accounts
							SET sync_status = 'synced', sync_error = '', last_synced_at = NOW(), updated_at = NOW()
							WHERE sub_user_id = $1 AND panel_id = $2
						`, item.subUserID, item.panelID)
					}
					log.Printf("[sync-queue] recovered %s for user=%s on panel=%s after %d attempts", item.action, item.username, item.panelName, item.attempts)
				} else {
					nextAttempts := item.attempts + 1
					backoff := retryBackoffDuration(nextAttempts)
					errMsg := opErr.Error()
					if len(errMsg) > 500 {
						errMsg = errMsg[:500]
					}
					_, _ = s.pool.Exec(ctx, `
						UPDATE panel_sync_queue
						SET attempts = $1, last_error = $2, next_retry_at = $3, updated_at = NOW()
						WHERE id = $4
					`, nextAttempts, errMsg, time.Now().Add(backoff), item.id)

					if item.subUserID != "" && item.action != "delete" {
						_, _ = s.pool.Exec(ctx, `
							UPDATE user_panel_accounts
							SET sync_status = 'error', sync_error = $1, updated_at = NOW()
							WHERE sub_user_id = $2 AND panel_id = $3
						`, errMsg, item.subUserID, item.panelID)
					}

					if nextAttempts == 3 || nextAttempts%10 == 0 {
						s.SendAdminTelegramAlert(
							ctx,
							"sync_stuck:"+item.panelID+":"+item.action,
							20*time.Minute,
							fmt.Sprintf(
								"⚠️ هشدار صف همگام‌سازی MixPanels\nعملیات: %s\nکاربر: %s\nپنل: %s\nتعداد تلاش ناموفق: %d\nخطا: %s\n\nسیستم به صورت خودکار به تلاش ادامه می‌دهد.",
								item.action, item.username, item.panelName, nextAttempts, errMsg,
							),
						)
					}
				}
				time.Sleep(50 * time.Millisecond)
			}(item)
		}

		wg.Wait()
		if len(due) < 100 {
			break
		}
	}

	// Clean up completed queue records older than 7 days
	_, _ = s.pool.Exec(ctx, `DELETE FROM panel_sync_queue WHERE status = 'completed' AND completed_at < NOW() - INTERVAL '7 days'`)
}

func (s *SyncService) executeQueuedItem(ctx context.Context, panelID, remoteUserID string, inboundID int, action string, payloadBytes []byte) error {
	prov, _, err := s.LoadProvider(ctx, panelID)
	if err != nil {
		return err
	}
	switch action {
	case "disable":
		return prov.SetUserEnabled(ctx, remoteUserID, inboundID, false)
	case "enable":
		return prov.SetUserEnabled(ctx, remoteUserID, inboundID, true)
	case "delete":
		err := prov.DeleteUser(ctx, remoteUserID, inboundID)
		if err != nil && strings.Contains(strings.ToLower(err.Error()), "not found") {
			return nil
		}
		return err
	case "update_limits":
		var p updateQueuePayload
		if err := json.Unmarshal(payloadBytes, &p); err != nil {
			return err
		}
		_, err := prov.UpdateUser(ctx, panels.UpdateUserRequest{
			RemoteUserID:   remoteUserID,
			InboundID:      inboundID,
			DataLimitBytes: p.DataLimitBytes,
			ExpireAt:       p.ExpireAt,
			IPLimit:        p.IPLimit,
			Enabled:        p.Enabled,
			Note:           p.Note,
		})
		return err
	default:
		return fmt.Errorf("unknown sync queue action: %s", action)
	}
}

func retryBackoffDuration(attempts int) time.Duration {
	switch {
	case attempts <= 2:
		return 1 * time.Minute
	case attempts <= 4:
		return 2 * time.Minute
	case attempts <= 7:
		return 5 * time.Minute
	case attempts <= 12:
		return 10 * time.Minute
	default:
		return 15 * time.Minute
	}
}

func (s *SyncService) ListSyncQueue(ctx context.Context, limit int) ([]SyncQueueItem, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `
		SELECT q.id::text, COALESCE(q.sub_user_id::text, ''), q.panel_id::text, COALESCE(p.name, ''), COALESCE(p.panel_type, ''),
		       q.remote_user_id, q.inbound_id, q.username, q.action, q.status, q.attempts, COALESCE(q.last_error, ''),
		       q.next_retry_at, q.completed_at, q.created_at, q.updated_at
		FROM panel_sync_queue q
		LEFT JOIN panels p ON p.id = q.panel_id
		ORDER BY (CASE WHEN q.status = 'pending' THEN 0 ELSE 1 END), q.updated_at DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SyncQueueItem
	for rows.Next() {
		var it SyncQueueItem
		if rows.Scan(
			&it.ID, &it.SubUserID, &it.PanelID, &it.PanelName, &it.PanelType,
			&it.RemoteUserID, &it.InboundID, &it.Username, &it.Action, &it.Status, &it.Attempts, &it.LastError,
			&it.NextRetryAt, &it.CompletedAt, &it.CreatedAt, &it.UpdatedAt,
		) == nil {
			out = append(out, it)
		}
	}
	return out, nil
}

func (s *SyncService) RetrySyncQueueItem(ctx context.Context, queueID string) error {
	var subUserID, panelID, remoteUserID, username, action string
	var inboundID, attempts int
	var payload []byte
	err := s.pool.QueryRow(ctx, `
		SELECT COALESCE(sub_user_id::text, ''), panel_id::text, remote_user_id, inbound_id, username, action, payload, attempts
		FROM panel_sync_queue WHERE id = $1
	`, queueID).Scan(&subUserID, &panelID, &remoteUserID, &inboundID, &username, &action, &payload, &attempts)
	if err != nil {
		return err
	}
	opErr := s.executeQueuedItem(ctx, panelID, remoteUserID, inboundID, action, payload)
	if opErr != nil {
		errMsg := opErr.Error()
		if len(errMsg) > 500 {
			errMsg = errMsg[:500]
		}
		_, _ = s.pool.Exec(ctx, `
			UPDATE panel_sync_queue SET attempts = attempts + 1, last_error = $1, next_retry_at = NOW() + INTERVAL '1 minute', updated_at = NOW()
			WHERE id = $2
		`, errMsg, queueID)
		return opErr
	}
	_, _ = s.pool.Exec(ctx, `
		UPDATE panel_sync_queue SET status = 'completed', last_error = '', completed_at = NOW(), updated_at = NOW()
		WHERE id = $1
	`, queueID)
	if subUserID != "" && action != "delete" {
		_, _ = s.pool.Exec(ctx, `
			UPDATE user_panel_accounts SET sync_status = 'synced', sync_error = '', last_synced_at = NOW(), updated_at = NOW()
			WHERE sub_user_id = $1 AND panel_id = $2
		`, subUserID, panelID)
	}
	return nil
}
