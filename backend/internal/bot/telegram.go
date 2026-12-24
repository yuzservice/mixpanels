package bot

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yuzservice/mixpanels/backend/internal/models"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

type TelegramBot struct {
	pool      *pgxpool.Pool
	syncSvc   *service.SyncService
	walletSvc *service.WalletService
	backupSvc *service.BackupService
	client    *http.Client
	offset    int64
	lastMenu  string
	lastToken string
	apiBase   string

	mu     sync.Mutex
	states map[int64]*botSession
}

type botSession struct {
	Step        string
	GroupID     string
	GroupName   string
	PanelIDs    []string
	GB          float64
	Days        int
	TopupMethod string
	TopupAmount float64
}

type botAccount struct {
	ID         string
	Name       string
	Role       string
	Balance    float64
	GraceLimit float64
}

func NewTelegramBot(pool *pgxpool.Pool, syncSvc *service.SyncService, walletSvc *service.WalletService, backupSvc *service.BackupService) *TelegramBot {
	return &TelegramBot{
		pool:      pool,
		syncSvc:   syncSvc,
		walletSvc: walletSvc,
		backupSvc: backupSvc,
		client:    &http.Client{Timeout: 35 * time.Second},
		states:    make(map[int64]*botSession),
	}
}

func (b *TelegramBot) getSession(chatID int64) *botSession {
	b.mu.Lock()
	defer b.mu.Unlock()
	s, ok := b.states[chatID]
	if !ok {
		s = &botSession{}
		b.states[chatID] = s
	}
	return s
}

func (b *TelegramBot) clearSession(chatID int64) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.states, chatID)
}

func (b *TelegramBot) Start(ctx context.Context) {
	log.Println("[bot] telegram bot manager started")
	for {
		select {
		case <-ctx.Done():
			return
		default:
			token, miniAppURL, enabled := b.loadConfig(ctx)
			if !enabled || token == "" {
				select {
				case <-ctx.Done():
					return
				case <-time.After(10 * time.Second):
				}
				continue
			}

			if token != b.lastToken {
				if err := b.callMethod(ctx, token, "deleteWebhook", map[string]any{"drop_pending_updates": false}, nil); err != nil {
					log.Printf("[bot] deleteWebhook warning: %v", err)
				} else {
					log.Println("[bot] webhook cleared; long-polling active")
				}
				b.lastToken = token
			}

			if strings.HasPrefix(miniAppURL, "https://") && miniAppURL != b.lastMenu {
				if err := b.setMenuButton(ctx, token, miniAppURL); err == nil {
					b.lastMenu = miniAppURL
				}
			}

			if err := b.pollOnce(ctx, token, miniAppURL); err != nil {
				log.Printf("[bot] poll error: %v", err)
				select {
				case <-ctx.Done():
					return
				case <-time.After(5 * time.Second):
				}
			}
		}
	}
}

func (b *TelegramBot) loadConfig(ctx context.Context) (token, miniAppURL string, enabled bool) {
	getSetting := func(k string) string {
		var v string
		if err := b.pool.QueryRow(ctx, `SELECT value FROM system_settings WHERE key = $1`, k).Scan(&v); err == nil {
			return strings.TrimSpace(v)
		}
		return ""
	}

	token = getSetting("telegram_bot_token")
	if token == "" {
		token = strings.TrimSpace(os.Getenv("TELEGRAM_BOT_TOKEN"))
	}
	miniAppURL = getSetting("telegram_miniapp_url")
	apiBase := strings.TrimRight(getSetting("telegram_api_base"), "/")
	if apiBase == "" {
		apiBase = "https://api.telegram.org"
	}
	b.apiBase = apiBase

	if token == "" {
		if raw := getSetting("telegram_bot"); raw != "" {
			var cfg struct {
				BotToken   string `json:"bot_token"`
				MiniAppURL string `json:"miniapp_url"`
				Enabled    bool   `json:"enabled"`
			}
			if json.Unmarshal([]byte(raw), &cfg) == nil && cfg.Enabled {
				token = strings.TrimSpace(cfg.BotToken)
				if miniAppURL == "" {
					miniAppURL = strings.TrimSpace(cfg.MiniAppURL)
				}
			}
		}
	}

	return token, miniAppURL, token != ""
}

func (b *TelegramBot) setMenuButton(ctx context.Context, token, miniAppURL string) error {
	payload := map[string]any{
		"menu_button": map[string]any{
			"type": "web_app",
			"text": "پنل مدیریت",
			"web_app": map[string]string{
				"url": miniAppURL,
			},
		},
	}
	return b.callMethod(ctx, token, "setChatMenuButton", payload, nil)
}

type tgUpdate struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		MessageID int64 `json:"message_id"`
		From      struct {
			ID        int64  `json:"id"`
			FirstName string `json:"first_name"`
			Username  string `json:"username"`
		} `json:"from"`
		Chat struct {
			ID int64 `json:"id"`
		} `json:"chat"`
		Text string `json:"text"`
	} `json:"message"`
	CallbackQuery *struct {
		ID   string `json:"id"`
		From struct {
			ID int64 `json:"id"`
		} `json:"from"`
		Data    string `json:"data"`
		Message struct {
			Chat struct {
				ID int64 `json:"id"`
			} `json:"chat"`
		} `json:"message"`
	} `json:"callback_query"`
}

func (b *TelegramBot) pollOnce(ctx context.Context, token, miniAppURL string) error {
	var resp struct {
		OK     bool       `json:"ok"`
		Result []tgUpdate `json:"result"`
	}
	payload := map[string]any{
		"offset":  b.offset,
		"timeout": 25,
	}
	if err := b.callMethod(ctx, token, "getUpdates", payload, &resp); err != nil {
		return err
	}
	for _, u := range resp.Result {
		if u.UpdateID >= b.offset {
			b.offset = u.UpdateID + 1
		}
		if u.Message != nil {
			txt := strings.TrimSpace(u.Message.Text)
			if strings.HasPrefix(txt, "/start") || strings.HasPrefix(txt, "/menu") {
				log.Printf("[bot] command %q from tg_id=%d chat_id=%d", txt, u.Message.From.ID, u.Message.Chat.ID)
				b.clearSession(u.Message.Chat.ID)
				b.sendStartMenu(ctx, token, miniAppURL, u.Message.Chat.ID, u.Message.From.ID, u.Message.From.FirstName)
			} else if strings.HasPrefix(txt, "/cancel") {
				b.clearSession(u.Message.Chat.ID)
				b.sendStartMenu(ctx, token, miniAppURL, u.Message.Chat.ID, u.Message.From.ID, u.Message.From.FirstName)
			} else if txt != "" {
				b.handleTextInput(ctx, token, miniAppURL, u.Message.Chat.ID, u.Message.From.ID, txt)
			}
		} else if u.CallbackQuery != nil {
			b.handleCallback(ctx, token, miniAppURL, u.CallbackQuery.ID, u.CallbackQuery.Message.Chat.ID, u.CallbackQuery.From.ID, u.CallbackQuery.Data)
		}
	}
	return nil
}

func (b *TelegramBot) getActiveAccount(ctx context.Context, tgID int64) (botAccount, bool) {
	var acc botAccount
	err := b.pool.QueryRow(ctx, `
		SELECT id::text, name, role, wallet_balance, negative_grace_limit
		FROM accounts
		WHERE telegram_id = $1 AND is_active = TRUE
		ORDER BY CASE WHEN role = 'superadmin' THEN 0 WHEN role = 'supplier' THEN 1 ELSE 2 END, created_at ASC
		LIMIT 1
	`, tgID).Scan(&acc.ID, &acc.Name, &acc.Role, &acc.Balance, &acc.GraceLimit)
	if err != nil {
		return botAccount{}, false
	}
	return acc, true
}

func (b *TelegramBot) sendUnregisteredMessage(ctx context.Context, token, miniAppURL string, chatID int64, firstName string) {
	if firstName == "" {
		firstName = "کاربر"
	}
	text := fmt.Sprintf(
		"سلام <b>%s</b> عزیز 👋\n\nحساب کاربری تلگرام شما هنوز در <b>MixPanels</b> ثبت‌نام یا تایید نشده است.\nبرای درخواست نمایندگی یا ورود به حساب خود، لطفاً از طریق مینی‌اپ اقدام کنید.",
		html.EscapeString(firstName),
	)
	var rows [][]map[string]any
	if strings.HasPrefix(miniAppURL, "https://") {
		rows = append(rows, []map[string]any{
			{"text": "🚀 ورود / درخواست نمایندگی در مینی‌اپ", "web_app": map[string]string{"url": miniAppURL}},
		})
	}
	b.sendHTML(ctx, token, chatID, text, rows)
}

func roleLabel(role string) string {
	switch role {
	case "superadmin":
		return "مدیر کل"
	case "supplier":
		return "تامین‌کننده"
	default:
		return "همکار فروش"
	}
}

func (b *TelegramBot) sendStartMenu(ctx context.Context, token, miniAppURL string, chatID, tgID int64, firstName string) {
	acc, ok := b.getActiveAccount(ctx, tgID)
	if !ok {
		b.sendUnregisteredMessage(ctx, token, miniAppURL, chatID, firstName)
		return
	}

	text := fmt.Sprintf(
		"🌐 <b>پنل مدیریت MixPanels</b>\n\n👤 حساب: <b>%s</b> (%s)\n💰 موجودی کیف پول: <b>%s تومان</b>\n\nیکی از بخش‌های زیر را انتخاب کنید:",
		html.EscapeString(acc.Name),
		roleLabel(acc.Role),
		formatToman(acc.Balance),
	)

	rows := [][]map[string]any{
		{
			{"text": "➕ ساخت کاربر", "callback_data": "create_start"},
			{"text": "👥 مدیریت کاربران", "callback_data": "users_page:0"},
		},
		{
			{"text": "💳 شارژ کیف پول", "callback_data": "wallet_menu"},
			{"text": "🖥️ تامین‌کننده و گروه‌ها", "callback_data": "suppliers_menu"},
		},
	}
	if acc.Role == "superadmin" {
		var pendingCount int
		_ = b.pool.QueryRow(ctx, `SELECT COUNT(*) FROM topup_requests WHERE status = 'pending'`).Scan(&pendingCount)
		label := "🛡️ تایید درخواست‌های شارژ"
		if pendingCount > 0 {
			label = fmt.Sprintf("🛡️ تایید شارژها (%d در انتظار)", pendingCount)
		}
		rows = append(rows, []map[string]any{
			{"text": label, "callback_data": "admin_topups"},
			{"text": "📦 بکاپ فوری", "callback_data": "admin_backup"},
		})
	}
	if strings.HasPrefix(miniAppURL, "https://") {
		rows = append(rows, []map[string]any{
			{"text": "🚀 باز کردن مینی‌اپ", "web_app": map[string]string{"url": miniAppURL}},
		})
	}
	b.sendHTML(ctx, token, chatID, text, rows)
}

func (b *TelegramBot) handleTextInput(ctx context.Context, token, miniAppURL string, chatID, tgID int64, text string) {
	acc, ok := b.getActiveAccount(ctx, tgID)
	if !ok {
		b.clearSession(chatID)
		b.sendUnregisteredMessage(ctx, token, miniAppURL, chatID, "")
		return
	}

	sess := b.getSession(chatID)
	switch sess.Step {
	case "create_custom_gb":
		gb, err := strconv.ParseFloat(normalizeDigits(text), 64)
		if err != nil || gb < 0 || gb > 100000 {
			b.sendHTML(ctx, token, chatID, "❌ مقدار حجم نامعتبر است. لطفاً یک عدد به گیگابایت ارسال کنید (مثلاً <code>50</code> یا <code>0</code> برای نامحدود):", cancelRow())
			return
		}
		sess.GB = gb
		sess.Step = "create_custom_days"
		b.sendHTML(ctx, token, chatID, "⏳ مدت اعتبار اشتراک را به <b>روز</b> ارسال کنید (مثلاً <code>30</code>):", cancelRow())

	case "create_custom_days":
		days, err := strconv.Atoi(normalizeDigits(text))
		if err != nil || days <= 0 || days > 3650 {
			b.sendHTML(ctx, token, chatID, "❌ تعداد روز نامعتبر است. لطفاً عددی بین 1 تا 3650 ارسال کنید:", cancelRow())
			return
		}
		sess.Days = days
		sess.Step = "create_username"
		b.askUsername(ctx, token, chatID, sess)

	case "create_username":
		username := strings.TrimSpace(text)
		if len(username) < 2 || len(username) > 48 || strings.ContainsAny(username, " \t\n") {
			b.sendHTML(ctx, token, chatID, "❌ نام کاربری باید بین ۲ تا ۴۸ کاراکتر و بدون فاصله باشد. دوباره ارسال کنید یا دکمه ساخت خودکار را بزنید:", [][]map[string]any{
				{{"text": "🎲 ساخت با نام خودکار", "callback_data": "create_user_auto"}},
				{{"text": "❌ انصراف", "callback_data": "menu"}},
			})
			return
		}
		b.executeCreateUser(ctx, token, chatID, acc, sess, username)

	case "user_search":
		q := strings.ToLower(strings.TrimSpace(text))
		b.clearSession(chatID)
		b.sendUsersList(ctx, token, chatID, acc, 0, q)

	case "topup_amount":
		amt, err := strconv.ParseFloat(strings.ReplaceAll(normalizeDigits(text), ",", ""), 64)
		if err != nil || amt < 1000 {
			b.sendHTML(ctx, token, chatID, "❌ مبلغ نامعتبر است. لطفاً مبلغ شارژ را به <b>تومان</b> (حداقل ۱,۰۰۰) ارسال کنید:", cancelRow())
			return
		}
		sess.TopupAmount = amt
		sess.Step = "topup_ref"
		b.sendHTML(ctx, token, chatID, fmt.Sprintf("💳 مبلغ انتخابی: <b>%s تومان</b>\n\nلطفاً <b>کد پیگیری بانکی</b> یا <b>هش تراکنش (TXID)</b> را ارسال کنید:", formatToman(amt)), cancelRow())

	case "topup_ref":
		ref := strings.TrimSpace(text)
		if len(ref) < 3 {
			b.sendHTML(ctx, token, chatID, "❌ کد پیگیری خیلی کوتاه است. لطفاً دوباره ارسال کنید:", cancelRow())
			return
		}
		method := sess.TopupMethod
		if method == "" {
			method = "card_to_card"
		}
		amt := sess.TopupAmount
		b.clearSession(chatID)

		var reqID string
		err := b.pool.QueryRow(ctx, `
			INSERT INTO topup_requests (reseller_id, amount, method, reference_code, status)
			VALUES ($1, $2, $3, $4, 'pending') RETURNING id::text
		`, acc.ID, amt, method, ref).Scan(&reqID)
		if err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در ثبت درخواست شارژ: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendHTML(ctx, token, chatID, fmt.Sprintf(
			"✅ درخواست شارژ شما با موفقیت ثبت شد!\n\n💰 مبلغ: <b>%s تومان</b>\n🔖 کد پیگیری: <code>%s</code>\n⏳ وضعیت: <b>در انتظار تایید مدیر</b>",
			formatToman(amt), html.EscapeString(ref),
		), [][]map[string]any{
			{{"text": "💳 بازگشت به کیف پول", "callback_data": "wallet_menu"}},
			{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
		})

	default:
		b.sendStartMenu(ctx, token, miniAppURL, chatID, tgID, acc.Name)
	}
}

func (b *TelegramBot) handleCallback(ctx context.Context, token, miniAppURL, cbID string, chatID, tgID int64, data string) {
	b.answerCallback(ctx, token, cbID)

	acc, ok := b.getActiveAccount(ctx, tgID)
	if !ok {
		b.sendUnregisteredMessage(ctx, token, miniAppURL, chatID, "")
		return
	}

	switch {
	case data == "menu":
		b.clearSession(chatID)
		b.sendStartMenu(ctx, token, miniAppURL, chatID, tgID, acc.Name)

	case data == "balance" || data == "wallet_menu":
		b.clearSession(chatID)
		b.sendWalletMenu(ctx, token, chatID, acc)

	case strings.HasPrefix(data, "topup_start:"):
		method := strings.TrimPrefix(data, "topup_start:")
		sess := b.getSession(chatID)
		sess.TopupMethod = method
		sess.Step = "topup_amount"
		methodTitle := "کارت به کارت"
		if method == "usdt_trc20" {
			methodTitle = "تتر (TRC20)"
		}
		b.sendHTML(ctx, token, chatID, fmt.Sprintf(
			"💳 <b>ثبت درخواست شارژ (%s)</b>\n\nیک مبلغ آماده انتخاب کنید یا مبلغ دلخواه را به <b>تومان</b> تایپ و ارسال کنید:",
			methodTitle,
		), [][]map[string]any{
			{
				{"text": "۵۰۰,۰۰۰ تومان", "callback_data": "topup_amt:500000"},
				{"text": "۱,۰۰۰,۰۰۰ تومان", "callback_data": "topup_amt:1000000"},
			},
			{
				{"text": "۲,۰۰۰,۰۰۰ تومان", "callback_data": "topup_amt:2000000"},
				{"text": "۵,۰۰۰,۰۰۰ تومان", "callback_data": "topup_amt:5000000"},
			},
			{{"text": "❌ انصراف", "callback_data": "wallet_menu"}},
		})

	case strings.HasPrefix(data, "topup_amt:"):
		amtStr := strings.TrimPrefix(data, "topup_amt:")
		amt, err := strconv.ParseFloat(amtStr, 64)
		if err != nil || amt <= 0 {
			return
		}
		sess := b.getSession(chatID)
		sess.TopupAmount = amt
		sess.Step = "topup_ref"
		b.sendHTML(ctx, token, chatID, fmt.Sprintf("💳 مبلغ انتخابی: <b>%s تومان</b>\n\nلطفاً <b>کد پیگیری بانکی</b> یا <b>هش تراکنش</b> را ارسال کنید:", formatToman(amt)), cancelRow())

	case data == "admin_topups":
		if acc.Role != "superadmin" {
			b.sendHTML(ctx, token, chatID, "⛔ این بخش فقط مخصوص مدیر کل است.", backToMenuRow())
			return
		}
		b.sendAdminTopups(ctx, token, chatID)

	case strings.HasPrefix(data, "admin_topup_ok:"):
		if acc.Role != "superadmin" {
			return
		}
		id := strings.TrimPrefix(data, "admin_topup_ok:")
		b.resolveTopup(ctx, token, chatID, id, true)

	case strings.HasPrefix(data, "admin_topup_rej:"):
		if acc.Role != "superadmin" {
			return
		}
		id := strings.TrimPrefix(data, "admin_topup_rej:")
		b.resolveTopup(ctx, token, chatID, id, false)

	case data == "create_start":
		b.clearSession(chatID)
		b.sendCreateGroupStep(ctx, token, chatID, acc)

	case strings.HasPrefix(data, "create_grp:"):
		groupID := strings.TrimPrefix(data, "create_grp:")
		b.selectCreateGroup(ctx, token, chatID, groupID)

	case data == "create_pkg_custom":
		sess := b.getSession(chatID)
		if len(sess.PanelIDs) == 0 {
			b.sendCreateGroupStep(ctx, token, chatID, acc)
			return
		}
		sess.Step = "create_custom_gb"
		b.sendHTML(ctx, token, chatID, "📊 حجم اشتراک را به <b>گیگابایت</b> ارسال کنید (مثلاً <code>50</code> یا <code>0</code> برای نامحدود):", cancelRow())

	case strings.HasPrefix(data, "create_pkg:"):
		parts := strings.Split(strings.TrimPrefix(data, "create_pkg:"), "_")
		if len(parts) != 2 {
			return
		}
		gb, _ := strconv.ParseFloat(parts[0], 64)
		days, _ := strconv.Atoi(parts[1])
		sess := b.getSession(chatID)
		if len(sess.PanelIDs) == 0 {
			b.sendCreateGroupStep(ctx, token, chatID, acc)
			return
		}
		sess.GB = gb
		sess.Days = days
		sess.Step = "create_username"
		b.askUsername(ctx, token, chatID, sess)

	case data == "create_user_auto":
		sess := b.getSession(chatID)
		if len(sess.PanelIDs) == 0 {
			b.sendCreateGroupStep(ctx, token, chatID, acc)
			return
		}
		b.executeCreateUser(ctx, token, chatID, acc, sess, "")

	case data == "users" || strings.HasPrefix(data, "users_page:"):
		b.clearSession(chatID)
		page := 0
		if strings.HasPrefix(data, "users_page:") {
			page, _ = strconv.Atoi(strings.TrimPrefix(data, "users_page:"))
		}
		b.sendUsersList(ctx, token, chatID, acc, page, "")

	case data == "user_search":
		sess := b.getSession(chatID)
		sess.Step = "user_search"
		b.sendHTML(ctx, token, chatID, "🔍 بخشی از <b>نام کاربری</b> مورد نظر را ارسال کنید:", cancelRow())

	case strings.HasPrefix(data, "user_view:"):
		userID := strings.TrimPrefix(data, "user_view:")
		b.sendUserDetail(ctx, token, chatID, acc, userID)

	case strings.HasPrefix(data, "user_renew:"):
		parts := strings.Split(strings.TrimPrefix(data, "user_renew:"), ":")
		if len(parts) != 3 {
			return
		}
		userID := parts[0]
		days, _ := strconv.Atoi(parts[1])
		gb, _ := strconv.ParseFloat(parts[2], 64)
		if !b.canAccessUser(ctx, acc, userID) {
			return
		}
		_, err := b.syncSvc.RenewUser(ctx, userID, service.RenewUserInput{
			Days:         days,
			AddGB:        int64(gb),
			ResetTraffic: false,
		})
		if err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در تمدید کاربر: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendHTML(ctx, token, chatID, fmt.Sprintf("✅ اشتراک با موفقیت <b>%d روز / %.0f گیگ</b> تمدید شد.", days, gb), [][]map[string]any{
			{{"text": "👤 مشاهده کاربر", "callback_data": "user_view:" + userID}},
			{{"text": "👥 لیست کاربران", "callback_data": "users_page:0"}},
		})

	case strings.HasPrefix(data, "user_reset:"):
		userID := strings.TrimPrefix(data, "user_reset:")
		if !b.canAccessUser(ctx, acc, userID) {
			return
		}
		if _, err := b.syncSvc.ResetUserTraffic(ctx, userID); err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در ریست ترافیک: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendHTML(ctx, token, chatID, "✅ ترافیک کاربر با موفقیت صفر شد.", [][]map[string]any{
			{{"text": "👤 مشاهده کاربر", "callback_data": "user_view:" + userID}},
		})

	case strings.HasPrefix(data, "user_toggle:"):
		userID := strings.TrimPrefix(data, "user_toggle:")
		if !b.canAccessUser(ctx, acc, userID) {
			return
		}
		u, err := b.syncSvc.GetSubUser(ctx, userID)
		if err != nil {
			return
		}
		newStatus := "disabled"
		msg := "⛔ کاربر غیرفعال شد."
		if u.Status == "disabled" {
			newStatus = "active"
			msg = "✅ کاربر مجدداً فعال شد."
		}
		if err := b.syncSvc.DisableUserEverywhere(ctx, userID, newStatus); err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در تغییر وضعیت: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendHTML(ctx, token, chatID, msg, [][]map[string]any{
			{{"text": "👤 مشاهده کاربر", "callback_data": "user_view:" + userID}},
		})

	case strings.HasPrefix(data, "user_del_ask:"):
		userID := strings.TrimPrefix(data, "user_del_ask:")
		if !b.canAccessUser(ctx, acc, userID) {
			return
		}
		b.sendHTML(ctx, token, chatID, "⚠️ آیا از <b>حذف کامل</b> این کاربر از سیستم و تمام پنل‌ها مطمئن هستید؟", [][]map[string]any{
			{
				{"text": "🗑 بله، حذف شود", "callback_data": "user_del_ok:" + userID},
				{"text": "🔙 خیر، بازگشت", "callback_data": "user_view:" + userID},
			},
		})

	case strings.HasPrefix(data, "user_del_ok:"):
		userID := strings.TrimPrefix(data, "user_del_ok:")
		if !b.canAccessUser(ctx, acc, userID) {
			return
		}
		if err := b.syncSvc.DeleteMultiPanelUser(ctx, userID); err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در حذف کاربر: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendHTML(ctx, token, chatID, "🗑 کاربر با موفقیت حذف شد.", [][]map[string]any{
			{{"text": "👥 لیست کاربران", "callback_data": "users_page:0"}},
			{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
		})

	case data == "admin_backup":
		if acc.Role != "superadmin" || b.backupSvc == nil {
			return
		}
		b.sendHTML(ctx, token, chatID, "⏳ در حال تهیه بکاپ کامل دیتابیس و ارسال فایل...", nil)
		info, err := b.backupSvc.RunBackup(ctx, true)
		if err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در بکاپ‌گیری: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendHTML(ctx, token, chatID, fmt.Sprintf("✅ بکاپ <code>%s</code> (%.2f KB) با موفقیت تهیه و ارسال شد.", html.EscapeString(info.Name), float64(info.SizeBytes)/1024.0), backToMenuRow())

	case data == "suppliers_menu":
		b.sendSuppliersMenu(ctx, token, chatID)

	case data == "suppliers_list":
		b.sendSuppliersList(ctx, token, chatID, acc)

	case data == "groups_list":
		b.sendGroupsList(ctx, token, chatID, acc)

	case strings.HasPrefix(data, "panel_toggle:"):
		if acc.Role != "superadmin" {
			return
		}
		panelID := strings.TrimPrefix(data, "panel_toggle:")
		_, err := b.pool.Exec(ctx, `UPDATE panels SET is_active = NOT is_active WHERE id = $1`, panelID)
		if err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در تغییر وضعیت پنل: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendSuppliersList(ctx, token, chatID, acc)
	}
}

func (b *TelegramBot) sendWalletMenu(ctx context.Context, token string, chatID int64, acc botAccount) {
	var sb strings.Builder
	sb.WriteString("💳 <b>کیف پول و شارژ حساب</b>\n\n")
	sb.WriteString(fmt.Sprintf("💰 موجودی فعلی: <b>%s تومان</b>\n", formatToman(acc.Balance)))
	if acc.GraceLimit > 0 {
		sb.WriteString(fmt.Sprintf("🛡️ سقف اعتبار منفی: <b>%s تومان</b>\n", formatToman(acc.GraceLimit)))
	}

	rows, err := b.pool.Query(ctx, `
		SELECT amount, method, status, reference_code
		FROM topup_requests
		WHERE reseller_id = $1
		ORDER BY created_at DESC LIMIT 5
	`, acc.ID)
	if err == nil {
		defer rows.Close()
		var history []string
		for rows.Next() {
			var amt float64
			var method, status, ref string
			if rows.Scan(&amt, &method, &status, &ref) == nil {
				stIcon := "⏳"
				if status == "approved" {
					stIcon = "✅"
				} else if status == "rejected" {
					stIcon = "❌"
				}
				history = append(history, fmt.Sprintf("%s <b>%s ت</b> (%s)", stIcon, formatToman(amt), html.EscapeString(ref)))
			}
		}
		if len(history) > 0 {
			sb.WriteString("\n<b>آخرین درخواست‌های شارژ:</b>\n")
			sb.WriteString(strings.Join(history, "\n"))
		}
	}

	kb := [][]map[string]any{
		{{"text": "💳 ثبت شارژ کارت به کارت", "callback_data": "topup_start:card_to_card"}},
		{{"text": "🪙 ثبت شارژ تتر (TRC20)", "callback_data": "topup_start:usdt_trc20"}},
		{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
	}
	b.sendHTML(ctx, token, chatID, sb.String(), kb)
}

func (b *TelegramBot) sendAdminTopups(ctx context.Context, token string, chatID int64) {
	rows, err := b.pool.Query(ctx, `
		SELECT tr.id::text, a.name, tr.amount, tr.method, tr.reference_code
		FROM topup_requests tr
		JOIN accounts a ON a.id = tr.reseller_id
		WHERE tr.status = 'pending'
		ORDER BY tr.created_at ASC LIMIT 8
	`)
	if err != nil {
		b.sendHTML(ctx, token, chatID, "❌ خطا در دریافت لیست: "+html.EscapeString(err.Error()), backToMenuRow())
		return
	}
	defer rows.Close()

	var sb strings.Builder
	sb.WriteString("🛡️ <b>درخواست‌های شارژ در انتظار تایید</b>\n\n")
	var kb [][]map[string]any
	count := 0
	for rows.Next() {
		var id, name, method, ref string
		var amt float64
		if rows.Scan(&id, &name, &amt, &method, &ref) == nil {
			count++
			sb.WriteString(fmt.Sprintf("%d. 👤 <b>%s</b> | 💰 <b>%s ت</b>\n   🔖 کد پیگیری: <code>%s</code> (%s)\n\n",
				count, html.EscapeString(name), formatToman(amt), html.EscapeString(ref), method))
			kb = append(kb, []map[string]any{
				{"text": fmt.Sprintf("✅ تایید (%s)", name), "callback_data": "admin_topup_ok:" + id},
				{"text": "❌ رد", "callback_data": "admin_topup_rej:" + id},
			})
		}
	}
	if count == 0 {
		sb.WriteString("✅ در حال حاضر هیچ درخواست معلقی وجود ندارد.")
	}
	kb = append(kb, []map[string]any{{"text": "🏠 منوی اصلی", "callback_data": "menu"}})
	b.sendHTML(ctx, token, chatID, sb.String(), kb)
}

func (b *TelegramBot) resolveTopup(ctx context.Context, token string, chatID int64, id string, approve bool) {
	var resellerID, method, curStatus string
	var amount float64
	err := b.pool.QueryRow(ctx, `SELECT reseller_id::text, method, amount, status FROM topup_requests WHERE id = $1`, id).
		Scan(&resellerID, &method, &amount, &curStatus)
	if err != nil || curStatus != "pending" {
		b.sendHTML(ctx, token, chatID, "⚠️ این درخواست قبلاً بررسی شده یا یافت نشد.", [][]map[string]any{
			{{"text": "🛡️ بازگشت به لیست", "callback_data": "admin_topups"}},
		})
		return
	}

	status := "rejected"
	note := "Rejected via Telegram bot"
	if approve {
		status = "approved"
		note = "Approved via Telegram bot"
	}
	if _, err := b.pool.Exec(ctx, `
		UPDATE topup_requests SET status = $1, admin_note = $2, processed_at = NOW() WHERE id = $3
	`, status, note, id); err != nil {
		b.sendHTML(ctx, token, chatID, "❌ خطا در بروزرسانی درخواست: "+html.EscapeString(err.Error()), backToMenuRow())
		return
	}
	if approve {
		if _, _, err := b.walletSvc.ApplyLedgerEntry(ctx, resellerID, amount, "topup", id, "Approved wallet topup via bot ("+method+")"); err != nil {
			b.sendHTML(ctx, token, chatID, "❌ خطا در شارژ کیف پول: "+html.EscapeString(err.Error()), backToMenuRow())
			return
		}
		b.sendHTML(ctx, token, chatID, fmt.Sprintf("✅ درخواست به مبلغ <b>%s تومان</b> تایید و به کیف پول همکار اضافه شد.", formatToman(amount)), [][]map[string]any{
			{{"text": "🛡️ ادامه بررسی درخواست‌ها", "callback_data": "admin_topups"}},
			{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
		})
		return
	}
	b.sendHTML(ctx, token, chatID, "❌ درخواست شارژ رد شد.", [][]map[string]any{
		{{"text": "🛡️ ادامه بررسی درخواست‌ها", "callback_data": "admin_topups"}},
		{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
	})
}

func (b *TelegramBot) sendCreateGroupStep(ctx context.Context, token string, chatID int64, acc botAccount) {
	query := `
		SELECT pg.id::text, pg.name, pg.is_recommended, COUNT(pgm.panel_id)
		FROM panel_groups pg
		LEFT JOIN panel_group_members pgm ON pgm.group_id = pg.id `
	var args []any
	if acc.Role != "superadmin" {
		query += `WHERE pg.is_recommended = TRUE OR pg.owner_id = $1 OR pg.owner_id IS NULL `
		args = append(args, acc.ID)
	}
	query += `GROUP BY pg.id HAVING COUNT(pgm.panel_id) > 0 ORDER BY pg.is_recommended DESC, pg.name ASC`

	rows, err := b.pool.Query(ctx, query, args...)
	if err != nil {
		b.sendHTML(ctx, token, chatID, "❌ خطا در دریافت گروه‌های پنل: "+html.EscapeString(err.Error()), backToMenuRow())
		return
	}
	defer rows.Close()

	var kb [][]map[string]any
	for rows.Next() {
		var gid, gname string
		var rec bool
		var cnt int
		if rows.Scan(&gid, &gname, &rec, &cnt) == nil {
			prefix := "📦"
			if rec {
				prefix = "⭐"
			}
			kb = append(kb, []map[string]any{
				{"text": fmt.Sprintf("%s %s (%d پنل)", prefix, gname, cnt), "callback_data": "create_grp:" + gid},
			})
		}
	}
	if len(kb) == 0 {
		b.sendHTML(ctx, token, chatID, "⚠️ هیچ گروه پنل فعالی با تامین‌کننده متصل یافت نشد. ابتدا در مینی‌اپ یک گروه پنل بسازید.", backToMenuRow())
		return
	}
	kb = append(kb, []map[string]any{{"text": "🏠 منوی اصلی", "callback_data": "menu"}})
	b.sendHTML(ctx, token, chatID, "➕ <b>ساخت کاربر جدید (مرحله ۱ از ۳)</b>\n\nگروه تامین‌کننده مورد نظر را انتخاب کنید:", kb)
}

func (b *TelegramBot) selectCreateGroup(ctx context.Context, token string, chatID int64, groupID string) {
	var gname string
	var panelIDs []string
	err := b.pool.QueryRow(ctx, `
		SELECT pg.name, COALESCE(array_agg(pgm.panel_id::text) FILTER (WHERE pgm.panel_id IS NOT NULL), '{}')
		FROM panel_groups pg
		LEFT JOIN panel_group_members pgm ON pgm.group_id = pg.id
		WHERE pg.id = $1
		GROUP BY pg.id
	`, groupID).Scan(&gname, &panelIDs)
	if err != nil || len(panelIDs) == 0 {
		b.sendHTML(ctx, token, chatID, "⚠️ گروه انتخاب‌شده یافت نشد یا پنلی ندارد.", backToMenuRow())
		return
	}
	sess := b.getSession(chatID)
	sess.GroupID = groupID
	sess.GroupName = gname
	sess.PanelIDs = panelIDs

	kb := [][]map[string]any{
		{
			{"text": "۲۰ گیگ / ۳۰ روز", "callback_data": "create_pkg:20_30"},
			{"text": "۵۰ گیگ / ۳۰ روز", "callback_data": "create_pkg:50_30"},
		},
		{
			{"text": "۱۰۰ گیگ / ۳۰ روز", "callback_data": "create_pkg:100_30"},
			{"text": "نامحدود / ۳۰ روز", "callback_data": "create_pkg:0_30"},
		},
		{{"text": "✏️ حجم و روز دلخواه", "callback_data": "create_pkg_custom"}},
		{{"text": "🔙 تغییر گروه", "callback_data": "create_start"}},
	}
	b.sendHTML(ctx, token, chatID, fmt.Sprintf(
		"➕ <b>ساخت کاربر جدید (مرحله ۲ از ۳)</b>\n\n📦 گروه: <b>%s</b> (%d پنل)\nپکیج حجم و زمان را انتخاب کنید:",
		html.EscapeString(gname), len(panelIDs),
	), kb)
}

func (b *TelegramBot) askUsername(ctx context.Context, token string, chatID int64, sess *botSession) {
	volText := "نامحدود"
	if sess.GB > 0 {
		volText = fmt.Sprintf("%.0f گیگابایت", sess.GB)
	}
	b.sendHTML(ctx, token, chatID, fmt.Sprintf(
		"➕ <b>ساخت کاربر جدید (مرحله ۳ از ۳)</b>\n\n📦 گروه: <b>%s</b>\n📊 حجم: <b>%s</b> | ⏳ مدت: <b>%d روز</b>\n\nنام کاربری دلخواه را تایپ و ارسال کنید، یا روی دکمه <b>ساخت با نام خودکار</b> بزنید:",
		html.EscapeString(sess.GroupName), volText, sess.Days,
	), [][]map[string]any{
		{{"text": "🎲 ساخت با نام خودکار", "callback_data": "create_user_auto"}},
		{{"text": "❌ انصراف", "callback_data": "menu"}},
	})
}

func (b *TelegramBot) executeCreateUser(ctx context.Context, token string, chatID int64, acc botAccount, sess *botSession, username string) {
	exp := time.Now().UTC().Add(time.Duration(sess.Days) * 24 * time.Hour)
	dataLimit := int64(sess.GB * 1024 * 1024 * 1024)
	var pgID *string
	if sess.GroupID != "" {
		g := sess.GroupID
		pgID = &g
	}
	in := service.CreateMultiPanelUserInput{
		ResellerID:     acc.ID,
		PanelGroupID:   pgID,
		Username:       username,
		DataLimitBytes: dataLimit,
		ExpireAt:       &exp,
		PanelIDs:       sess.PanelIDs,
	}
	b.clearSession(chatID)

	u, err := b.syncSvc.CreateMultiPanelUser(ctx, in)
	if err != nil {
		b.sendHTML(ctx, token, chatID, "❌ خطا در ساخت کاربر: "+html.EscapeString(err.Error()), backToMenuRow())
		return
	}
	subURL := b.buildSubURL(u.SubToken)
	volText := "نامحدود"
	if u.DataLimitBytes > 0 {
		volText = fmt.Sprintf("%.1f گیگ", float64(u.DataLimitBytes)/(1024*1024*1024))
	}
	b.sendHTML(ctx, token, chatID, fmt.Sprintf(
		"✅ <b>کاربر با موفقیت ساخته شد!</b>\n\n👤 نام کاربری: <code>%s</code>\n📊 حجم: <b>%s</b>\n⏳ انقضا: <b>%s</b>\n\n🔗 <b>لینک اشتراک:</b>\n<code>%s</code>",
		html.EscapeString(u.Username), volText, exp.Format("2006-01-02"), html.EscapeString(subURL),
	), [][]map[string]any{
		{{"text": "👤 مدیریت این کاربر", "callback_data": "user_view:" + u.ID}},
		{{"text": "➕ ساخت کاربر دیگر", "callback_data": "create_start"}},
		{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
	})
}

func (b *TelegramBot) sendUsersList(ctx context.Context, token string, chatID int64, acc botAccount, page int, search string) {
	filterID := acc.ID
	if acc.Role == "superadmin" {
		filterID = ""
	}
	users, err := b.syncSvc.ListSubUsers(ctx, filterID)
	if err != nil {
		b.sendHTML(ctx, token, chatID, "❌ خطا در دریافت لیست کاربران: "+html.EscapeString(err.Error()), backToMenuRow())
		return
	}

	var filtered []models.SubUser
	for _, u := range users {
		if search == "" || strings.Contains(strings.ToLower(u.Username), search) {
			filtered = append(filtered, u)
		}
	}

	const pageSize = 6
	total := len(filtered)
	if total == 0 {
		msg := "👥 هیچ کاربری یافت نشد."
		if search != "" {
			msg = fmt.Sprintf("🔍 کاربری با عبارت <code>%s</code> یافت نشد.", html.EscapeString(search))
		}
		b.sendHTML(ctx, token, chatID, msg, [][]map[string]any{
			{{"text": "➕ ساخت کاربر جدید", "callback_data": "create_start"}},
			{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
		})
		return
	}

	if page < 0 {
		page = 0
	}
	start := page * pageSize
	if start >= total {
		page = (total - 1) / pageSize
		start = page * pageSize
	}
	end := start + pageSize
	if end > total {
		end = total
	}

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("👥 <b>مدیریت کاربران</b> (%d کاربر)\n\n", total))
	var kb [][]map[string]any
	for _, u := range filtered[start:end] {
		icon := statusEmoji(u.Status)
		usedGB := float64(u.UsedBytes) / (1024 * 1024 * 1024)
		limitStr := "نامحدود"
		if u.DataLimitBytes > 0 {
			limitStr = fmt.Sprintf("%.1fG", float64(u.DataLimitBytes)/(1024*1024*1024))
		}
		sb.WriteString(fmt.Sprintf("%s <b>%s</b> — %.2fG / %s\n", icon, html.EscapeString(u.Username), usedGB, limitStr))
		kb = append(kb, []map[string]any{
			{"text": fmt.Sprintf("%s %s (%.1fG / %s)", icon, u.Username, usedGB, limitStr), "callback_data": "user_view:" + u.ID},
		})
	}

	var nav []map[string]any
	if page > 0 {
		nav = append(nav, map[string]any{"text": "◀️ قبلی", "callback_data": fmt.Sprintf("users_page:%d", page-1)})
	}
	if end < total {
		nav = append(nav, map[string]any{"text": "▶️ بعدی", "callback_data": fmt.Sprintf("users_page:%d", page+1)})
	}
	if len(nav) > 0 {
		kb = append(kb, nav)
	}
	kb = append(kb, []map[string]any{
		{"text": "🔍 جستجو", "callback_data": "user_search"},
		{"text": "➕ ساخت کاربر", "callback_data": "create_start"},
	})
	kb = append(kb, []map[string]any{{"text": "🏠 منوی اصلی", "callback_data": "menu"}})
	b.sendHTML(ctx, token, chatID, sb.String(), kb)
}

func (b *TelegramBot) sendUserDetail(ctx context.Context, token string, chatID int64, acc botAccount, userID string) {
	if !b.canAccessUser(ctx, acc, userID) {
		b.sendHTML(ctx, token, chatID, "⛔ دسترسی به این کاربر ندارید.", backToMenuRow())
		return
	}
	u, err := b.syncSvc.GetSubUser(ctx, userID)
	if err != nil {
		b.sendHTML(ctx, token, chatID, "❌ کاربر یافت نشد.", backToMenuRow())
		return
	}

	usedGB := float64(u.UsedBytes) / (1024 * 1024 * 1024)
	limitStr := "نامحدود"
	if u.DataLimitBytes > 0 {
		limitStr = fmt.Sprintf("%.2f گیگ", float64(u.DataLimitBytes)/(1024*1024*1024))
	}
	expStr := "نامحدود"
	if u.ExpireAt != nil {
		expStr = u.ExpireAt.Format("2006-01-02")
	} else if u.OnHoldDays > 0 {
		expStr = fmt.Sprintf("%d روز پس از اولین اتصال", u.OnHoldDays)
	}

	subURL := b.buildSubURL(u.SubToken)
	toggleLabel := "⛔ غیرفعال کردن"
	if u.Status == "disabled" {
		toggleLabel = "✅ فعال کردن"
	}

	text := fmt.Sprintf(
		"%s <b>جزئیات کاربر: %s</b>\n\n📊 مصرف: <b>%.2f گیگ</b> از <b>%s</b>\n⏳ انقضا: <b>%s</b>\n📌 وضعیت: <b>%s</b>\n\n🔗 <b>لینک اشتراک:</b>\n<code>%s</code>",
		statusEmoji(u.Status), html.EscapeString(u.Username), usedGB, limitStr, expStr, html.EscapeString(u.Status), html.EscapeString(subURL),
	)
	kb := [][]map[string]any{
		{
			{"text": "🔄 تمدید ۳۰روز/۵۰گیگ", "callback_data": fmt.Sprintf("user_renew:%s:30:50", u.ID)},
			{"text": "🔄 تمدید ۳۰روز/۲۰گیگ", "callback_data": fmt.Sprintf("user_renew:%s:30:20", u.ID)},
		},
		{
			{"text": "🧹 ریست ترافیک", "callback_data": "user_reset:" + u.ID},
			{"text": toggleLabel, "callback_data": "user_toggle:" + u.ID},
		},
		{
			{"text": "🗑 حذف کاربر", "callback_data": "user_del_ask:" + u.ID},
			{"text": "🔙 لیست کاربران", "callback_data": "users_page:0"},
		},
	}
	b.sendHTML(ctx, token, chatID, text, kb)
}

func (b *TelegramBot) sendSuppliersMenu(ctx context.Context, token string, chatID int64) {
	b.sendHTML(ctx, token, chatID, "🖥️ <b>بخش تامین‌کننده‌ها و گروه‌بندی</b>\n\nلطفاً گزینه مورد نظر را انتخاب کنید:", [][]map[string]any{
		{
			{"text": "🖥️ لیست پنل‌های تامین‌کننده", "callback_data": "suppliers_list"},
			{"text": "📦 گروه‌های پنل", "callback_data": "groups_list"},
		},
		{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
	})
}

func (b *TelegramBot) sendSuppliersList(ctx context.Context, token string, chatID int64, acc botAccount) {
	query := `
		SELECT p.id::text, p.name, p.panel_type, p.price_per_gb, p.latency_ms, p.uptime_pct, p.quality_status, p.is_active
		FROM panels p `
	if acc.Role != "superadmin" {
		query += `WHERE p.is_active = TRUE `
	}
	query += `ORDER BY p.quality_score DESC, p.name ASC LIMIT 20`

	rows, err := b.pool.Query(ctx, query)
	if err != nil {
		b.sendHTML(ctx, token, chatID, "❌ خطا در دریافت تامین‌کننده‌ها: "+html.EscapeString(err.Error()), backToMenuRow())
		return
	}
	defer rows.Close()

	var sb strings.Builder
	sb.WriteString("🖥️ <b>لیست پنل‌های تامین‌کننده</b>\n\n")
	var kb [][]map[string]any
	count := 0
	for rows.Next() {
		var id, name, ptype, qstatus string
		var price, uptime float64
		var latency int
		var active bool
		if rows.Scan(&id, &name, &ptype, &price, &latency, &uptime, &qstatus, &active) == nil {
			count++
			icon := "🟢"
			if !active {
				icon = "🔴"
			} else if qstatus != "healthy" {
				icon = "🟡"
			}
			sb.WriteString(fmt.Sprintf("%s <b>%s</b> (%s)\n   💰 هر گیگ: <b>%s ت</b> | ⚡ پینگ: %dms | 📈 آپتایم: %.1f%%\n\n",
				icon, html.EscapeString(name), html.EscapeString(ptype), formatToman(price), latency, uptime))
			if acc.Role == "superadmin" {
				actLabel := "🔴 خاموش کردن " + name
				if !active {
					actLabel = "🟢 روشن کردن " + name
				}
				kb = append(kb, []map[string]any{
					{"text": actLabel, "callback_data": "panel_toggle:" + id},
				})
			}
		}
	}
	if count == 0 {
		sb.WriteString("هیچ پنل فعالی یافت نشد.")
	}
	kb = append(kb, []map[string]any{
		{"text": "📦 گروه‌های پنل", "callback_data": "groups_list"},
		{"text": "🏠 منوی اصلی", "callback_data": "menu"},
	})
	b.sendHTML(ctx, token, chatID, sb.String(), kb)
}

func (b *TelegramBot) sendGroupsList(ctx context.Context, token string, chatID int64, acc botAccount) {
	query := `
		SELECT pg.name, pg.is_recommended, COUNT(pgm.panel_id)
		FROM panel_groups pg
		LEFT JOIN panel_group_members pgm ON pgm.group_id = pg.id `
	var args []any
	if acc.Role != "superadmin" {
		query += `WHERE pg.is_recommended = TRUE OR pg.owner_id = $1 OR pg.owner_id IS NULL `
		args = append(args, acc.ID)
	}
	query += `GROUP BY pg.id ORDER BY pg.is_recommended DESC, pg.name ASC LIMIT 25`

	rows, err := b.pool.Query(ctx, query, args...)
	if err != nil {
		b.sendHTML(ctx, token, chatID, "❌ خطا در دریافت گروه‌ها: "+html.EscapeString(err.Error()), backToMenuRow())
		return
	}
	defer rows.Close()

	var sb strings.Builder
	sb.WriteString("📦 <b>گروه‌های پنل موجود</b>\n\n")
	count := 0
	for rows.Next() {
		var name string
		var rec bool
		var cnt int
		if rows.Scan(&name, &rec, &cnt) == nil {
			count++
			badge := "📦"
			if rec {
				badge = "⭐"
			}
			sb.WriteString(fmt.Sprintf("%s <b>%s</b> — %d پنل متصل\n", badge, html.EscapeString(name), cnt))
		}
	}
	if count == 0 {
		sb.WriteString("هنوز گروهی تعریف نشده است.")
	}
	b.sendHTML(ctx, token, chatID, sb.String(), [][]map[string]any{
		{{"text": "➕ ساخت کاربر با این گروه‌ها", "callback_data": "create_start"}},
		{{"text": "🖥️ لیست تامین‌کننده‌ها", "callback_data": "suppliers_list"}},
		{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
	})
}

func (b *TelegramBot) canAccessUser(ctx context.Context, acc botAccount, userID string) bool {
	if acc.Role == "superadmin" {
		return true
	}
	var exists bool
	_ = b.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM sub_users WHERE id = $1 AND reseller_id = $2)`, userID, acc.ID).Scan(&exists)
	return exists
}

func (b *TelegramBot) buildSubURL(token string) string {
	base := b.syncSvc.GetPublicBaseURL()
	if base == "" {
		return "/sub/" + token
	}
	return base + "/sub/" + token
}

func statusEmoji(st string) string {
	switch st {
	case "active":
		return "🟢"
	case "on_hold":
		return "⏳"
	case "disabled":
		return "⛔"
	case "expired", "limited":
		return "🔴"
	default:
		return "⚪"
	}
}

func formatToman(v float64) string {
	n := int64(v)
	neg := n < 0
	if neg {
		n = -n
	}
	s := strconv.FormatInt(n, 10)
	var out []byte
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			out = append(out, ',')
		}
		out = append(out, byte(c))
	}
	if neg {
		return "-" + string(out)
	}
	return string(out)
}

func normalizeDigits(s string) string {
	repl := strings.NewReplacer(
		"۰", "0", "۱", "1", "۲", "2", "۳", "3", "۴", "4",
		"۵", "5", "۶", "6", "۷", "7", "۸", "8", "۹", "9",
		"٠", "0", "١", "1", "٢", "2", "٣", "3", "٤", "4",
		"٥", "5", "٦", "6", "٧", "7", "٨", "8", "٩", "9",
	)
	return strings.TrimSpace(repl.Replace(s))
}

func cancelRow() [][]map[string]any {
	return [][]map[string]any{
		{{"text": "❌ انصراف", "callback_data": "menu"}},
	}
}

func backToMenuRow() [][]map[string]any {
	return [][]map[string]any{
		{{"text": "🏠 منوی اصلی", "callback_data": "menu"}},
	}
}

func (b *TelegramBot) sendHTML(ctx context.Context, token string, chatID int64, text string, keyboard [][]map[string]any) {
	payload := map[string]any{
		"chat_id":    chatID,
		"text":       text,
		"parse_mode": "HTML",
	}
	if len(keyboard) > 0 {
		payload["reply_markup"] = map[string]any{
			"inline_keyboard": keyboard,
		}
	}
	if err := b.callMethod(ctx, token, "sendMessage", payload, nil); err != nil {
		log.Printf("[bot] sendMessage failed (chat=%d): %v", chatID, err)
		if len(keyboard) > 0 {
			delete(payload, "reply_markup")
			if err2 := b.callMethod(ctx, token, "sendMessage", payload, nil); err2 != nil {
				log.Printf("[bot] sendMessage fallback failed (chat=%d): %v", chatID, err2)
			}
		}
	}
}

func (b *TelegramBot) answerCallback(ctx context.Context, token, cbID string) {
	_ = b.callMethod(ctx, token, "answerCallbackQuery", map[string]any{"callback_query_id": cbID}, nil)
}

func (b *TelegramBot) callMethod(ctx context.Context, token, method string, payload any, out any) error {
	body, _ := json.Marshal(payload)
	base := strings.TrimRight(b.apiBase, "/")
	if base == "" {
		base = "https://api.telegram.org"
	}
	url := fmt.Sprintf("%s/bot%s/%s", base, token, method)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := b.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("telegram %s http %d: %s", method, resp.StatusCode, string(raw))
	}
	if out != nil {
		return json.Unmarshal(raw, out)
	}
	var tgResp struct {
		OK          bool   `json:"ok"`
		Description string `json:"description"`
	}
	if json.Unmarshal(raw, &tgResp) == nil && !tgResp.OK {
		return fmt.Errorf("telegram %s error: %s", method, tgResp.Description)
	}
	return nil
}
