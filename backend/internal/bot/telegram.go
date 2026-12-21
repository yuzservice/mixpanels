package bot

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

type TelegramBot struct {
	pool       *pgxpool.Pool
	syncSvc    *service.SyncService
	client     *http.Client
	offset     int64
	lastMenu   string
}

func NewTelegramBot(pool *pgxpool.Pool, syncSvc *service.SyncService) *TelegramBot {
	return &TelegramBot{
		pool:    pool,
		syncSvc: syncSvc,
		client:  &http.Client{Timeout: 30 * time.Second},
	}
}

func (b *TelegramBot) loadConfig(ctx context.Context) (token, apiBase, webAppURL string) {
	apiBase = "https://api.telegram.org"
	token = os.Getenv("TELEGRAM_BOT_TOKEN")
	rows, err := b.pool.Query(ctx, `
		SELECT key, value FROM system_settings
		WHERE key IN ('telegram_bot_token', 'telegram_api_base', 'panel_domain', 'telegram_miniapp_url')
	`)
	var miniAppURL string
	if err == nil {
		for rows.Next() {
			var k, v string
			if rows.Scan(&k, &v) == nil && strings.TrimSpace(v) != "" {
				switch k {
				case "telegram_bot_token":
					token = strings.TrimSpace(v)
				case "telegram_api_base":
					apiBase = strings.TrimRight(strings.TrimSpace(v), "/")
				case "panel_domain":
					webAppURL = strings.TrimRight(strings.TrimSpace(v), "/")
				case "telegram_miniapp_url":
					miniAppURL = strings.TrimRight(strings.TrimSpace(v), "/")
				}
			}
		}
		rows.Close()
	}
	if miniAppURL != "" {
		webAppURL = miniAppURL
	} else if webAppURL == "" {
		webAppURL = b.syncSvc.GetPublicBaseURL()
	}
	return token, apiBase, webAppURL
}

func (b *TelegramBot) Start(ctx context.Context) {
	for {
		if ctx.Err() != nil {
			return
		}
		token, apiBase, webAppURL := b.loadConfig(ctx)
		if token == "" {
			select {
			case <-ctx.Done():
				return
			case <-time.After(15 * time.Second):
				continue
			}
		}
		if strings.HasPrefix(webAppURL, "https://") && b.lastMenu != token+"|"+webAppURL {
			if err := b.callMethod(ctx, token, apiBase, "setChatMenuButton", map[string]any{
				"menu_button": map[string]any{
					"type":    "web_app",
					"text":    "Open",
					"web_app": map[string]string{"url": webAppURL},
				},
			}); err == nil {
				b.lastMenu = token + "|" + webAppURL
			}
		}
		if err := b.pollOnce(ctx, token, apiBase, webAppURL); err != nil {
			log.Printf("[tg-bot] poll error: %v", err)
			select {
			case <-ctx.Done():
				return
			case <-time.After(5 * time.Second):
			}
		}
	}
}

type tgUpdate struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		Chat struct {
			ID int64 `json:"id"`
		} `json:"chat"`
		From *struct {
			ID        int64  `json:"id"`
			FirstName string `json:"first_name"`
			Username  string `json:"username"`
		} `json:"from"`
		Text string `json:"text"`
	} `json:"message"`
	CallbackQuery *struct {
		ID   string `json:"id"`
		From struct {
			ID int64 `json:"id"`
		} `json:"from"`
		Data    string `json:"data"`
		Message *struct {
			Chat struct {
				ID int64 `json:"id"`
			} `json:"chat"`
		} `json:"message"`
	} `json:"callback_query"`
}

func (b *TelegramBot) pollOnce(ctx context.Context, token, apiBase, webAppURL string) error {
	url := fmt.Sprintf("%s/bot%s/getUpdates?timeout=20&offset=%d", apiBase, token, b.offset)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	resp, err := b.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	var parsed struct {
		OK     bool       `json:"ok"`
		Result []tgUpdate `json:"result"`
	}
	if json.Unmarshal(body, &parsed) != nil || !parsed.OK {
		return fmt.Errorf("telegram getUpdates failed (%d): %s", resp.StatusCode, string(body))
	}

	for _, u := range parsed.Result {
		if u.UpdateID >= b.offset {
			b.offset = u.UpdateID + 1
		}
		if u.Message != nil && strings.HasPrefix(strings.TrimSpace(u.Message.Text), "/start") {
			name := "نماینده"
			if u.Message.From != nil && u.Message.From.FirstName != "" {
				name = u.Message.From.FirstName
			}
			b.sendStartMenu(ctx, token, apiBase, webAppURL, u.Message.Chat.ID, name)
		} else if u.CallbackQuery != nil && u.CallbackQuery.Message != nil {
			b.answerCallback(ctx, token, apiBase, u.CallbackQuery.ID)
			b.handleCallback(ctx, token, apiBase, u.CallbackQuery.Message.Chat.ID, u.CallbackQuery.From.ID, u.CallbackQuery.Data)
		}
	}
	return nil
}

func (b *TelegramBot) sendStartMenu(ctx context.Context, token, apiBase, webAppURL string, chatID int64, firstName string) {
	text := fmt.Sprintf("سلام %s عزیز 👋\nبه ربات و مینی‌اپ **MixPanels** خوش آمدید.\n\nاز طریق دکمه زیر می‌توانید مستقیماً وارد پنل نمایندگی چندتامین‌کننده شوید:", firstName)

	var rows [][]map[string]any
	if strings.HasPrefix(webAppURL, "https://") {
		rows = append(rows, []map[string]any{{
			"text":    "🚀 ورود به مینی‌اپ MixPanels",
			"web_app": map[string]string{"url": webAppURL},
		}})
	}
	rows = append(rows, []map[string]any{
		{"text": "💳 موجودی کیف پول", "callback_data": "balance"},
		{"text": "👥 تعداد کاربران من", "callback_data": "users"},
	})

	_ = b.callMethod(ctx, token, apiBase, "sendMessage", map[string]any{
		"chat_id":      chatID,
		"text":         text,
		"parse_mode":   "Markdown",
		"reply_markup": map[string]any{"inline_keyboard": rows},
	})
}

func (b *TelegramBot) handleCallback(ctx context.Context, token, apiBase string, chatID, tgID int64, data string) {
	var accID string
	var balance float64
	err := b.pool.QueryRow(ctx, `SELECT id::text, wallet_balance FROM accounts WHERE telegram_id = $1`, tgID).Scan(&accID, &balance)
	if err != nil {
		_ = b.callMethod(ctx, token, apiBase, "sendMessage", map[string]any{
			"chat_id": chatID,
			"text":    "حساب تلگرام شما هنوز متصل نشده است؛ ابتدا دکمه «ورود به مینی‌اپ MixPanels» را بزنید تا حساب نمایندگی شما ساخته شود.",
		})
		return
	}

	switch data {
	case "balance":
		_ = b.callMethod(ctx, token, apiBase, "sendMessage", map[string]any{
			"chat_id": chatID,
			"text":    fmt.Sprintf("💳 موجودی فعلی کیف پول شما:\n**%.0f تومان**", balance),
			"parse_mode": "Markdown",
		})
	case "users":
		var total, active int
		_ = b.pool.QueryRow(ctx, `SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'active') FROM sub_users WHERE reseller_id = $1`, accID).Scan(&total, &active)
		_ = b.callMethod(ctx, token, apiBase, "sendMessage", map[string]any{
			"chat_id": chatID,
			"text":    fmt.Sprintf("👥 آمار کاربران شما:\n• فعال: **%d**\n• کل کاربران: **%d**", active, total),
			"parse_mode": "Markdown",
		})
	}
}

func (b *TelegramBot) answerCallback(ctx context.Context, token, apiBase, callbackID string) {
	_ = b.callMethod(ctx, token, apiBase, "answerCallbackQuery", map[string]any{"callback_query_id": callbackID})
}

func (b *TelegramBot) callMethod(ctx context.Context, token, apiBase, method string, payload any) error {
	raw, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, fmt.Sprintf("%s/bot%s/%s", apiBase, token, method), bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := b.client.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	return nil
}
