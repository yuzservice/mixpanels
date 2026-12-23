package service

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type BackupSettings struct {
	Enabled        bool   `json:"enabled"`
	IntervalHours  int    `json:"interval_hours"`
	KeepCount      int    `json:"keep_count"`
	SendToTelegram bool   `json:"send_to_telegram"`
	TelegramChatID string `json:"telegram_chat_id"`
	LastRunAt      string `json:"last_run_at,omitempty"`
	LastStatus     string `json:"last_status,omitempty"`
	LastFile       string `json:"last_file,omitempty"`
	LastSizeBytes  int64  `json:"last_size_bytes,omitempty"`
	LastError      string `json:"last_error,omitempty"`
}

type BackupFileInfo struct {
	Name      string `json:"name"`
	SizeBytes int64  `json:"size_bytes"`
	CreatedAt string `json:"created_at"`
}

type BackupService struct {
	pool           *pgxpool.Pool
	dbURL          string
	aesFingerprint string
	backupDir      string
	client         *http.Client
	mu             sync.Mutex
}

func NewBackupService(pool *pgxpool.Pool, dbURL, aesKey string) *BackupService {
	sum := sha256.Sum256([]byte(aesKey))
	dir := "/app/backups"
	_ = os.MkdirAll(dir, 0o755)
	return &BackupService{
		pool:           pool,
		dbURL:          dbURL,
		aesFingerprint: hex.EncodeToString(sum[:8]),
		backupDir:      dir,
		client:         &http.Client{Timeout: 60 * time.Second},
	}
}

func (s *BackupService) BackupDir() string {
	return s.backupDir
}

func (s *BackupService) GetSettings(ctx context.Context) BackupSettings {
	cfg := BackupSettings{
		Enabled:        true,
		IntervalHours:  6,
		KeepCount:      14,
		SendToTelegram: true,
	}
	var raw string
	if err := s.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = 'backup_settings'`).Scan(&raw); err == nil {
		_ = json.Unmarshal([]byte(raw), &cfg)
	}
	if cfg.IntervalHours <= 0 {
		cfg.IntervalHours = 6
	}
	if cfg.KeepCount <= 0 {
		cfg.KeepCount = 14
	}
	return cfg
}

func (s *BackupService) SaveSettings(ctx context.Context, cfg BackupSettings) error {
	if cfg.IntervalHours <= 0 {
		cfg.IntervalHours = 6
	}
	if cfg.KeepCount <= 0 {
		cfg.KeepCount = 14
	}
	b, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO system_settings (key, value, updated_at)
		VALUES ('backup_settings', $1, NOW())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
	`, string(b))
	return err
}

func (s *BackupService) Start(ctx context.Context) {
	log.Println("[backup] automated backup scheduler started")
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			cfg := s.GetSettings(ctx)
			if !cfg.Enabled {
				continue
			}
			due := true
			if cfg.LastRunAt != "" {
				if t, err := time.Parse(time.RFC3339, cfg.LastRunAt); err == nil {
					if time.Since(t) < time.Duration(cfg.IntervalHours)*time.Hour {
						due = false
					}
				}
			}
			if due {
				if _, err := s.RunBackup(ctx, cfg.SendToTelegram); err != nil {
					log.Printf("[backup] scheduled backup failed: %v", err)
				}
			}
		}
	}
}

func (s *BackupService) RunBackup(ctx context.Context, sendToTG bool) (*BackupFileInfo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := os.MkdirAll(s.backupDir, 0o755); err != nil {
		return nil, err
	}

	cfg := s.GetSettings(ctx)
	filename := fmt.Sprintf("mixpanels_db_%s.sql.gz", time.Now().UTC().Format("20060102_150405"))
	fullPath := filepath.Join(s.backupDir, filename)

	dumpCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()

	cmd := exec.CommandContext(dumpCtx, "pg_dump", "--clean", "--if-exists", "--no-owner", "--no-privileges", s.dbURL)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		s.recordStatus(ctx, cfg, "error", "", 0, err.Error())
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		s.recordStatus(ctx, cfg, "error", "", 0, err.Error())
		return nil, fmt.Errorf("pg_dump start failed: %w", err)
	}

	outFile, err := os.Create(fullPath)
	if err != nil {
		_ = cmd.Process.Kill()
		s.recordStatus(ctx, cfg, "error", "", 0, err.Error())
		return nil, err
	}
	gz := gzip.NewWriter(outFile)
	_, copyErr := io.Copy(gz, stdout)
	gzCloseErr := gz.Close()
	fileCloseErr := outFile.Close()
	waitErr := cmd.Wait()

	if copyErr != nil || gzCloseErr != nil || fileCloseErr != nil || waitErr != nil {
		_ = os.Remove(fullPath)
		errMsg := strings.TrimSpace(stderr.String())
		if errMsg == "" {
			for _, e := range []error{waitErr, copyErr, gzCloseErr, fileCloseErr} {
				if e != nil {
					errMsg = e.Error()
					break
				}
			}
		}
		s.recordStatus(ctx, cfg, "error", "", 0, errMsg)
		return nil, fmt.Errorf("pg_dump failed: %s", errMsg)
	}

	stat, err := os.Stat(fullPath)
	if err != nil {
		return nil, err
	}

	s.pruneOldBackups(cfg.KeepCount)
	s.recordStatus(ctx, cfg, "ok", filename, stat.Size(), "")

	info := &BackupFileInfo{
		Name:      filename,
		SizeBytes: stat.Size(),
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	}

	if sendToTG {
		if err := s.sendBackupToTelegram(ctx, fullPath, info, cfg.TelegramChatID); err != nil {
			log.Printf("[backup] telegram delivery warning: %v", err)
		}
	}

	return info, nil
}

func (s *BackupService) recordStatus(ctx context.Context, cfg BackupSettings, status, file string, size int64, errMsg string) {
	cfg.LastRunAt = time.Now().UTC().Format(time.RFC3339)
	cfg.LastStatus = status
	cfg.LastError = errMsg
	if file != "" {
		cfg.LastFile = file
		cfg.LastSizeBytes = size
	}
	_ = s.SaveSettings(ctx, cfg)
}

func (s *BackupService) pruneOldBackups(keep int) {
	if keep <= 0 {
		keep = 14
	}
	entries, err := os.ReadDir(s.backupDir)
	if err != nil {
		return
	}
	var dbFiles []os.FileInfo
	for _, e := range entries {
		if !e.IsDir() && strings.HasPrefix(e.Name(), "mixpanels_db_") && strings.HasSuffix(e.Name(), ".sql.gz") {
			if info, err := e.Info(); err == nil {
				dbFiles = append(dbFiles, info)
			}
		}
	}
	sort.Slice(dbFiles, func(i, j int) bool {
		return dbFiles[i].ModTime().After(dbFiles[j].ModTime())
	})
	for i := keep; i < len(dbFiles); i++ {
		_ = os.Remove(filepath.Join(s.backupDir, dbFiles[i].Name()))
	}
}

func (s *BackupService) ListBackups() ([]BackupFileInfo, error) {
	_ = os.MkdirAll(s.backupDir, 0o755)
	entries, err := os.ReadDir(s.backupDir)
	if err != nil {
		return nil, err
	}
	var out []BackupFileInfo
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if !strings.HasSuffix(name, ".sql.gz") && !strings.HasSuffix(name, ".tar.gz") {
			continue
		}
		if info, err := e.Info(); err == nil {
			out = append(out, BackupFileInfo{
				Name:      name,
				SizeBytes: info.Size(),
				CreatedAt: info.ModTime().UTC().Format(time.RFC3339),
			})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].CreatedAt > out[j].CreatedAt
	})
	return out, nil
}

func (s *BackupService) sendBackupToTelegram(ctx context.Context, filePath string, info *BackupFileInfo, overrideChatID string) error {
	var token, apiBase string
	_ = s.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = 'telegram_bot_token'`).Scan(&token)
	token = strings.TrimSpace(token)
	if token == "" {
		token = strings.TrimSpace(os.Getenv("TELEGRAM_BOT_TOKEN"))
	}
	_ = s.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = 'telegram_api_base'`).Scan(&apiBase)
	apiBase = strings.TrimRight(strings.TrimSpace(apiBase), "/")
	if apiBase == "" {
		apiBase = "https://api.telegram.org"
	}
	if token == "" {
		return fmt.Errorf("telegram bot token is unconfigured")
	}

	var chatIDs []string
	if strings.TrimSpace(overrideChatID) != "" {
		chatIDs = append(chatIDs, strings.TrimSpace(overrideChatID))
	} else {
		rows, err := s.pool.Query(ctx, `SELECT telegram_id::text FROM accounts WHERE role = 'superadmin' AND is_active = TRUE AND telegram_id IS NOT NULL`)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var cid string
				if rows.Scan(&cid) == nil && cid != "" {
					chatIDs = append(chatIDs, cid)
				}
			}
		}
	}
	if len(chatIDs) == 0 {
		return fmt.Errorf("no superadmin telegram_id found")
	}

	var userCount, panelCount int
	_ = s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM sub_users`).Scan(&userCount)
	_ = s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM panels`).Scan(&panelCount)

	caption := fmt.Sprintf(
		"📦 بکاپ خودکار دیتابیس MixPanels\n📁 فایل: %s\n📊 حجم: %.2f KB\n👥 کاربران: %d | 🖥️ پنل‌ها: %d\n🔑 AES Key ID: %s\n🕒 %s",
		info.Name,
		float64(info.SizeBytes)/1024.0,
		userCount,
		panelCount,
		s.aesFingerprint,
		time.Now().UTC().Format("2006-01-02 15:04 UTC"),
	)

	for _, chatID := range chatIDs {
		if err := s.uploadDocument(ctx, apiBase, token, chatID, filePath, info.Name, caption); err != nil {
			log.Printf("[backup] failed sending backup to chat %s: %v", chatID, err)
		}
	}
	return nil
}

func (s *BackupService) uploadDocument(ctx context.Context, apiBase, token, chatID, filePath, fileName, caption string) error {
	f, err := os.Open(filePath)
	if err != nil {
		return err
	}
	defer f.Close()

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	_ = writer.WriteField("chat_id", chatID)
	_ = writer.WriteField("caption", caption)
	part, err := writer.CreateFormFile("document", fileName)
	if err != nil {
		return err
	}
	if _, err := io.Copy(part, f); err != nil {
		return err
	}
	_ = writer.Close()

	url := fmt.Sprintf("%s/bot%s/sendDocument", apiBase, token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, &body)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", writer.FormDataContentType())
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("telegram sendDocument %d: %s", resp.StatusCode, string(raw))
	}
	return nil
}
