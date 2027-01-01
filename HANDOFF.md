# MixPanels (formerly SubMix) — Master Handoff & Architecture Guide

> **Purpose:** This document is the single source of truth for any developer or AI coding agent working on **MixPanels**. Keep this file updated whenever business rules, database schemas, panel adapters, UI conventions, or deployment flows change.
>
> **Important:** The project was renamed from `SubMix` / `mixpanel` to **`MixPanels`**. Never reintroduce `submix` commands, paths, container names, or `@submix.local` emails.

---

## 1. Environments, Repository & Identifiers

| Item | Value |
| :--- | :--- |
| **Product Name** | **MixPanels** (`https://github.com/yuzservice/mixpanels`) |
| **GitHub Repo** | `https://github.com/yuzservice/mixpanels.git` (branch: `main`) |
| **Local MacBook Path** | `/Users/rezasoltani/Documents/mixpanels` |
| **Local URLs** | Frontend: `http://localhost:3000` • Backend API: `http://localhost:8081` (`API_PORT` in `.env`, container listens on `:8080`) |
| **Production Server Path** | `/opt/mixpanels` (Ubuntu 24.04, Docker Compose `--profile prod` with Caddy Auto-SSL on ports `80`/`443`) |
| **CLI Binary** | `mixpanels` (`scripts/mixpanels-cli.sh`, symlinked to **both** `/usr/local/bin/mixpanels` and `/usr/bin/mixpanels` for `sudo` `secure_path`) |
| **Docker Containers** | `mixpanels-postgres`, `mixpanels-redis`, `mixpanels-backend`, `mixpanels-frontend`, `mixpanels-caddy` (`prod` profile) |
| **Seeded Demo Accounts** | SuperAdmin: `admin@mixpanels.local` (`admin123`) • Supplier: `supplier@mixpanels.local` (`supplier123`) • Reseller/Seller: `yuz@mixpanels.local` (`reseller123`) |

> **Legacy DB Volume Note:** If a production server was migrated from an older `submix` installation, its PostgreSQL volume may still use the old `POSTGRES_USER` / `POSTGRES_DB` role name. Inside scripts/commands, always read `"$POSTGRES_USER"` and `"$POSTGRES_DB"` from the container environment rather than hardcoding `mixpanels`.

---

## 2. Project Overview & Business Rules

**MixPanels** is a B2B multi-supplier VPN Marketplace & Telegram Mini App connecting **VPN Suppliers** (`تامین‌کننده`) who own `3x-ui`, `Marzban`, or `PasarGuard` panels with **Sellers / Resellers** (`فروشنده` — e.g., mobile shop owners, retail bots `yuz`, `wolf`, `hiworld`, and third-party resellers).

### Core Value Proposition
1. **Suppliers** connect their panels, expose inbounds/configs, and set per-GB pricing (`price_per_gb`).
2. **Sellers (`فروشنده`)** group one or more suppliers (or use SuperAdmin-recommended ready-made groups) and create a single subscriber. MixPanels **simultaneously creates and continuously syncs** that subscriber across all selected supplier panels, returning **one unified anti-filter subscription link** (`/sub/{token}`) so a single panel outage never disconnects end-users.

### Locked-in Business Rules (Do Not Violate)
1. **Terminology (Persian UI):**
   - Always use **`همکار فروش`** (never `خرده‌فروش` or `فروشنده`) for the reseller role in user-facing UI.
   - Always use **`تامین‌کننده‌ها`** (not `ویترین پنل‌ها`) for the marketplace tab.
   - Always use **`ویرایش لینک‌ها`** (not `کانفینگ‌های من` or `هاست‌های من`) for the config rename/reorder page so sellers do not confuse it with the Users page.
   - Use Persian **`گیگ`** (not `GB`) in user-facing UI labels, and `/` as the thousands separator for Toman amounts where compact Persian formatting is used (e.g., `۱۵/۰۰۰ تومان`).
2. **Commission Model:**
   - Very low commission from **Suppliers** (to incentivize supply onboarding).
   - Higher commission from **Sellers / Resellers**.
3. **Tiered Pricing (پلکانی):**
   - Controlled exclusively by the **MixPanels SuperAdmin** (`commission_tiers`).
   - Higher cumulative traffic volume reduces the platform commission rate for both suppliers and buyers.
4. **Quality Monitoring (پایش کیفیت — No Payout Penalty):**
   - Quality degradation does **not** deduct payout penalties (`penalty_rate` deduction was removed).
   - Instead, it triggers a visible **status badge** (`سالم` / `افت کیفیت` / `قطع`) and **lower ranking** in the marketplace list.
5. **Payment & Wallet (Pay-as-you-go):**
   - **Wallet-first** & **usage-based billing**.
   - **Negative Balance Grace Limit (حد منفی):** When a seller's wallet hits `0`, users are not cut off immediately; each account has a configurable negative grace limit before auto-suspension triggers across all mapped panels.
   - **Billing Sync vs Ledger Rollup:** `wallet_balance` updates every sync tick (`SYNC_INTERVAL_SECONDS=300`, i.e., 5 minutes), while `wallet_ledger` rolls up `usage_charge` / `commission` into `1h` buckets per `(account_id, entry_type, panel_id)` via `rollup_key`. Per-tick detail stays in `usage_logs`.
6. **Seasonal Campaigns:**
   - MixPanels funds campaign discounts from its own commission margin.
7. **Group Pricing Transparency:**
   - On user creation, display the **ceiling price** (`حداکثر مبلغ کل (در صورت مصرف کامل حجم)`) computed from the highest `price_per_gb` in the selected group, plus an expandable **`مشاهده جزئیات نرخ پنل‌های این گروه`** breakdown.

---

## 3. Critical Technical & Architectural Rules

### A. Multi-Panel User Sync Engine (`backend/internal/service/sync.go`)
- **MixPanels is the Source of Truth** for user limits (`data_limit_bytes`, `expire_at`, `status`).
- **Unified Username Resolution (`resolveFinalUsername`):**
  - Before creating a `sub_user`, MixPanels resolves the final username **once** using:
    1. The reseller's personal rule (`system_settings` key `username_rule_<accountID>`), or
    2. The SuperAdmin global default (`system_settings` key `username_rule_global`), or
    3. Default `{ suffix_mode: "random4" }`.
  - Supported `suffix_mode` values: `random4` (`_a7f2`), `random_digits` (`_4821`), `custom` (fixed `suffix_value`), `none`.
  - The **exact same resolved username** is saved in `sub_users.username` AND sent to **every** supplier panel (no per-panel divergent suffixes).
- **Concurrent Creation & Partial Failure Handling:**
  - `CreateUser` runs concurrently across selected panels; mappings are stored in `user_panel_accounts` (`sync_status`: `synced`, `pending`, `error`).
  - Partial failures leave successful panels active so `/sub/{token}` works immediately; failed panels retry via the background worker.
- **Traffic Aggregation & Soft-Unlink Archival:**
  - Worker computes `delta_bytes = max(0, current_panel_used - last_synced_used)` (safe against panel resets) and adds to `sub_users.used_bytes` and `lifetime_used_bytes`.
  - **Soft-Unlink (`007_archive_panel_accounts.sql`):** Removing a panel deletes the remote user on that panel, adds `last_synced_used_bytes` into `archived_used_bytes`, and sets `is_active = FALSE` so historical consumption is never lost.
- **Enforcement:** When `used_bytes >= data_limit_bytes` (if `> 0`), `now() > expire_at`, or wallet drops past the negative grace limit, MixPanels disables the user on all mapped panels.

### B. Panel Adapter Interface (`backend/internal/panels/provider.go`)
All adapters implement `PanelProvider`:
- `Type() string` (`"3x-ui"`, `"marzban"`, `"pasarguard"`)
- `TestConnection(ctx) error`
- `ListInbounds(ctx) ([]InboundInfo, error)`
- `CreateUser(ctx, req CreateUserRequest) (*PanelUserResult, error)`
- `UpdateUser(ctx, remoteID string, req UpdateUserRequest) (*PanelUserResult, error)`
- `DeleteUser(ctx, remoteID string) error`
- `GetUser(ctx, remoteID string) (*PanelUserResult, error)`
- `SetUserEnabled(ctx, remoteID string, enabled bool) error`
- `GetSubscriptionConfigs(ctx, subURL string, remoteID string) ([]string, error)`

### C. Panel-Specific Quirks
1. **3x-ui (MHSanaei) — `xui.go`:**
   - Auth: `POST /login` (cookie) OR `Authorization: Bearer <token>`.
   - v2.x endpoints with automatic v3.x+ 404 fallback (`/panel/api/inbounds/*` → `/panel/api/clients/*`).
   - `tgId` must be integer `0` (not `""`). `totalGB` is in **bytes**. `expiryTime` is Unix ms (`0` = unlimited).
2. **Marzban — `marzban.go`:**
   - Auth: `POST /api/admin/token` (`application/x-www-form-urlencoded`) → Bearer JWT.
   - `expire` is Unix seconds (`0` = unlimited); `data_limit` is in bytes.
3. **PasarGuard — `pasarguard.go`:**
   - Dashboard often lives under a subpath (e.g., `/hub`) while `/api/*` lives at domain origin.
   - `authenticate` preserves **`POST` method across `301`/`302`/`303` redirects** (preventing Go's default `POST` → `GET` downgrade that caused FastAPI `405 Method Not Allowed`).
   - Tries `/api/admin/token` and `/api/token` on both `baseURL` and `originOf(baseURL)`, with `application/json` fallback on `405`/`415`/`422`.
   - `group_ids` is required so created users receive configs.

### D. Real V2Ray Ping & Hidden Info Configs
- `Xray-core` is bundled inside `backend/Dockerfile`.
- `ProbePanelConfigs` (`sync.go`) extracts real subscription configs into `cached_configs` and measures HTTP 204 delay (`cp.cloudflare.com/generate_204`) via a temporary Xray SOCKS5 instance (`xray_probe.go`, `config_probe.go`).
- **Hidden Panel Configs (SuperAdmin):**
  - Stored in `panels.panel_options.hidden_configs` (no extra DB migration).
  - Endpoint: `PUT /api/panels/{id}/hidden-configs` (SuperAdmin only) saves hidden remarks (such as fake info labels like `👤 user · v4.1.5` or `☘️ 50.0 GB · 30`) and immediately recalculates `latency_ms` excluding them.
  - `ProbePanelConfigs` skips hidden remarks when averaging `latency_ms`; `SupplierMarketplace.tsx` hides them from resellers.

### E. Security Rules
- Panel credentials encrypted at rest with **AES-256-GCM** (`AES_ENCRYPTION_KEY`, 32-byte hex/base64). Never return decrypted credentials in API responses.
- SSRF guard blocks loopback/link-local IPs in production (`ALLOW_PRIVATE_PANEL_URLS=true` only for local dev).
- Wallet mutations must always write a matching `wallet_ledger` row inside a transactional lock (`FOR UPDATE`).

---

## 4. Tech Stack & Directory Layout

- **Backend:** Go 1.24 (`chi/v5`, `pgx/v5`, `go-redis/v9`, bundled `Xray-core`)
- **Database:** PostgreSQL 16 + Redis 7
- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS v4 + `lucide-react`
- **Reverse Proxy / SSL:** Caddy 2 (`profiles: ["prod"]`, `on_demand_tls` via `GET /api/sub-domains/verify`)

```text
mixpanels/
├── docker-compose.yml                  # postgres, redis, backend, frontend, caddy (prod profile)
├── Caddyfile                           # Auto-SSL reverse proxy using on_demand_tls ask endpoint
├── install.sh                          # Ubuntu 24.04 one-command installer (migrates legacy dirs/volumes)
├── HANDOFF.md                          # This guide
├── prototype-reseller-home.html        # Interactive RTL mobile/Mini-App HTML prototype
├── scripts/
│   └── mixpanels-cli.sh                # `mixpanels` CLI (incremental update, status, logs, restart, backup)
├── backend/
│   ├── Dockerfile                      # Go builder + Alpine + Xray-core
│   ├── cmd/server/main.go              # HTTP server, worker, Telegram bot bootstrap & seed
│   ├── migrations/                     # Embedded SQL migrations (001–017)
│   └── internal/
│       ├── api/
│       │   ├── handlers.go             # Panels, users, bulk, hidden-configs, username-rule, jobs
│       │   ├── auth_marketplace_handlers.go # Login, Register, Me, tiers, campaigns, apikeys, wallet
│       │   ├── supplier_handlers.go    # Supplier stats, inline pricing, payouts
│       │   ├── reseller_handlers.go    # Reseller stats, topups
│       │   ├── hosts_handlers.go       # Reseller config rename/toggle/reorder (/api/reseller/hosts)
│       │   ├── subdomains_handlers.go  # Subdomain rotation, panel_domain, Caddy ask endpoint
│       │   ├── telegram_handlers.go    # Mini-App initData auth, bot settings, support tickets
│       │   ├── announcements_handlers.go # Announcements CRUD, media upload/streaming, UI settings
│       │   └── sub_template.go         # Persian RTL HTML subscription page (/sub/{token}) with QR
│       ├── auth/                       # HS256 JWT, bcrypt, RBAC & X-API-Key middleware
│       ├── bot/telegram.go             # Internal Telegram bot (uses telegram_miniapp_url if set)
│       ├── config/
│       ├── crypto/                     # AES-256-GCM
│       ├── db/
│       ├── models/
│       ├── panels/                     # factory.go, provider.go, xui.go, marzban.go, pasarguard.go
│       ├── service/                    # sync.go, wallet.go, marketplace.go, bulk_job.go, xray_probe.go, config_probe.go
│       └── worker/                     # Background sync, billing & quality polling worker
└── frontend/
    ├── Dockerfile                      # Node 22 build + Nginx Alpine
    ├── nginx.conf                      # Gzip + no-cache on index.html + 30d immutable /assets/
    ├── index.html                      # RTL Vazirmatn + async telegram-web-app.js
    └── src/
        ├── App.tsx                     # Root shell, header (no hamburger), auth/agency request, Users, Admin, lazy routes
        ├── index.css                   # Midnight Dark & clean Light Mode overrides, .mp-wave-card, .mp-btn-primary
        ├── api/client.ts               # Typed REST client
        └── components/
            ├── MixPanelsLogo.tsx       # Brand SVG logo
            ├── ResellerDashboard.tsx   # Seller home, wallet/announcement hero, Quick Start trigger, card-to-card topup
            ├── SupplierDashboard.tsx   # Supplier KPIs, 7-day chart, inline price edit, payouts
            ├── SupplierMarketplace.tsx # Suppliers & Groups tabs, 3 metric pills, expandable configs, edit group sheet
            ├── MyHosts.tsx             # "ویرایش لینک‌ها" with Pointer Events touch drag-and-drop & On/Off switches
            ├── QuickStartWizard.tsx    # 3-step onboarding wizard with tutorial video
            ├── SupportView.tsx         # Telegram support CTA + quick ticket form + recent tickets
            ├── AccountView.tsx         # Profile view, edit form (mandatory mobile), personal UsernameRuleCard
            ├── UsernameRuleCard.tsx    # Reusable prefix/suffix username rule editor (global & personal)
            └── AdminAnnouncementsCard.tsx # SuperAdmin announcements, media upload, UI text/video settings
```

---

## 5. Database Migrations (`backend/migrations/`)

| File | Purpose |
| :--- | :--- |
| `001_init.sql` | Core tables: `accounts`, `panels`, `sub_users`, `user_panel_accounts`, `usage_logs`, `wallet_ledger` |
| `002_user_groups.sql` | `user_groups` for organizing reseller subscribers |
| `003_lifetime_and_panel_groups.sql` | `lifetime_used_bytes` + `panel_groups` |
| `004_bulk_jobs.sql` | `bulk_jobs` for async 1,000+ user bulk operations |
| `005_auth_rbac.sql` | Auth/RBAC (`email`, `password_hash`, `role`) |
| `006_marketplace_rules_and_apikeys.sql` | `commission_tiers`, `campaigns`, `api_keys` |
| `007_archive_panel_accounts.sql` | Soft-unlink (`archived_used_bytes`, `is_active`) |
| `008_ledger_rollup.sql` | `rollup_key` for ledger bucket rollups (`1h`) |
| `009_payout_requests.sql` | `payout_requests` for supplier withdrawals |
| `010_reseller_topups_and_metrics.sql` | `topup_requests`, `latency_ms`, `uptime_pct`, `is_recommended` |
| `011_panel_cached_configs.sql` | `cached_configs` JSONB for real V2Ray config ping results |
| `012_reseller_host_overrides.sql` | Per-reseller config rename/toggle/order overrides |
| `013_sub_domains_rotation.sql` | `sub_domains` anti-filter rotation & `sub_users.sub_domain` |
| `014_system_settings.sql` | Generic `system_settings (key, value, updated_at)` KV store (domains, Telegram, username rules, UI settings) |
| `015_telegram_integration.sql` | Telegram bot/Mini-App columns & `support_tickets` |
| `016_rename_seed_emails.sql` | Migrates seeded demo accounts from `@submix.local` to `@mixpanels.local` |
| `017_announcements.sql` | `announcements` & PostgreSQL-backed `uploaded_media` |
| `018_reseller_groups.sql` | `reseller_groups` (`profit_rate`, `is_default`, `features` JSONB) & `accounts.reseller_group_id` |

---

## 6. Key `system_settings` Keys

| Key | Purpose |
| :--- | :--- |
| `panel_domain` | Primary website & fallback subscription base URL (`https://panel.domain.ir`) |
| `telegram_bot_token` | Telegram bot token |
| `telegram_api_base` | Telegram Bot API base URL (set to Cloudflare Worker URL on Iran servers) |
| `telegram_miniapp_url` | Dedicated Mini-App subdomain (`https://mini.domain.ir`) — allows enabling Cloudflare Proxy separately from the main domain; authorized in Caddy `VerifySubDomainCaddy` and prioritized by `internal/bot/telegram.go` |
| `telegram_support_url` | Telegram support link shown in `SupportView` |
| `username_rule_global` | SuperAdmin default JSON `{ prefix, suffix_mode, suffix_value }` |
| `username_rule_<accountID>` | Per-reseller custom username rule override |
| `marketplace_intro` | SuperAdmin-configurable intro text for `SupplierMarketplace` |
| `quickstart_video_url` | SuperAdmin-configurable onboarding video URL for `QuickStartWizard` |

---

## 7. Local & Production Commands

### Local MacBook (Docker Desktop)
```bash
cd ~/Documents/mixpanels
cp .env.example .env   # only on first setup; ensure POSTGRES_* uses mixpanels
docker compose up -d --build
# Frontend: http://localhost:3000
# Backend API: http://localhost:8081/api/health
```

### Ubuntu 24.04 Production Server
```bash
# Fresh install / migrate legacy install:
curl -sSL https://raw.githubusercontent.com/yuzservice/mixpanels/main/install.sh | sudo bash

# Incremental update (rebuilds ONLY backend or frontend if changed):
sudo mixpanels update

# Other CLI commands:
sudo mixpanels status
sudo mixpanels logs backend
sudo mixpanels restart
sudo mixpanels backup
```

### Reset Panel Uptime & Quality Scores (if needed)
```bash
sudo docker exec mixpanels-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "UPDATE panels SET uptime_pct = 100.0, quality_score = 100.0, quality_status = '\''healthy'\'', penalty_rate = 0, last_error = '\'''\'';"'
```

---

## 8. Frontend & UX Conventions (Do Not Break)

- **Header:** No hamburger menu on mobile. Show logo + `MixPanels` + role badge on the right (no user name/email subtitle in header), and **Theme Toggle** + **User Avatar Dropdown (`اطلاعات حساب کاربری` / `کیف پول` / `خروج از حساب`)** on the left.
- **Toast / Notifications:** Always render `banner` as a fixed top floating toast (`z-[120]`) with a close button so errors are visible above modals.
- **Light & Dark Mode Parity (`frontend/src/index.css`):**
  - Any new `bg-slate-900/*` or `bg-slate-950/*` opacity variant used on cards MUST have a matching override in `html.light`.
  - `.mp-btn-primary` and `.mp-wave-card` text (`h2`, `h3`, `p`, `.text-sky-100`, `.text-white`) must stay `#ffffff !important` in light mode while white CTA buttons inside `.mp-wave-card` keep dark indigo text (`#4338ca`).
- **Touch Drag & Drop (`MyHosts.tsx`):** Use Pointer Events (`onPointerDown` + `touch-none` on the `⋮⋮` handle, global `pointermove`/`pointerup` with `document.elementFromPoint`) — HTML5 `draggable` alone does not work on mobile/Telegram Mini App WebViews.
- **Performance:** Keep `telegram-web-app.js` `async` in `frontend/index.html` (blocked in Iran), keep `gzip on;` and `no-store, no-cache` on `index.html` in `frontend/nginx.conf` (prevents stale Telegram WebView cache), and keep route components lazy-loaded via `React.lazy`.
- **QR Codes:** Separate **Sub Link & large QR modal** (`کپی ساب`) from **Configs modal** (`کانفیگ‌ها` with SVG `<QrCode />` icon popup per single config).

---

## 9. Changelog Summary

- **[2026-12-20] Phase 1 MVP:** Go + PostgreSQL + Redis + React/TS + Docker Compose; `3x-ui` (v2/v3), `Marzban`, `PasarGuard` adapters; multi-panel sync, edit user panels, bulk actions, user groups, lifetime vs current traffic, supplier panel groups, async bulk jobs (`001`–`004`).
- **[2026-12-21] Phase 2 Marketplace & Infrastructure:** RBAC JWT auth (`005`), commission tiers/campaigns/API keys (`006`), soft-unlink panel archival (`007`), ledger rollup (`008`), supplier dashboard & payouts (`009`), reseller topups & quality metrics (`010`), bundled `Xray-core` real V2Ray ping (`011`), `MyHosts` config overrides (`012`), anti-filter `sub_domains` rotation + Caddy Auto-SSL (`013`), `system_settings` (`014`), Telegram bot & Mini-App + support tickets (`015`), seed email rename to `@mixpanels.local` (`016`).
- **[2026-12-22] Prototype Parity, Performance & Multi-Domain:**
  - Renamed local workspace to `/Users/rezasoltani/Documents/mixpanels` and updated `.env` to `mixpanels`.
  - Mobile header cleanup (no hamburger, user avatar dropdown, removed header subtitle), `فروشنده` terminology, `گیگ` units, `ویرایش لینک‌ها` pointer-event drag-and-drop & On/Off switches, card-to-card topup form, mandatory mobile in Account/Agency Request UI, ceiling price invoice + expandable panel rates, separated large QR modals, and redesigned Persian RTL `sub_template.go`.
  - Separate Mini-App domain support (`telegram_miniapp_url` in SuperAdmin, bot, and Caddy `VerifySubDomainCaddy`).
  - `/usr/bin/mixpanels` symlink for `sudo` `secure_path` + incremental `mixpanels update` (`git diff` per service + `DOCKER_BUILDKIT=1`).
  - Load optimizations (`async` Telegram script, Nginx `gzip`, `no-cache` on `index.html`, `React.lazy`).
  - Light-mode CSS parity fixes (`/75`, `/90`, `.mp-btn-primary`, `.mp-wave-card`).
  - SuperAdmin **hide info/timeout panel configs** (`PUT /api/panels/{id}/hidden-configs`, excluded from `latency_ms` and marketplace).
  - Bug fixes: floating toast `z-[120]` above modals, PasarGuard `405` redirect/path/JSON auth fix, and unified username prefix/suffix rules (`UsernameRuleCard.tsx`, `/api/settings/username-rule`).
- **[2026-12-23] Announcements, Media Upload, Quick Start Wizard & Marketplace Redesign (`d784656`):**
  - Announcements & PostgreSQL-backed media upload (`017_announcements.sql`, `AdminAnnouncementsCard.tsx`, `/api/admin/media`, `/api/media/{id}`, `/api/settings/ui`, `/api/settings/brand-name`).
  - Unified wallet + announcement hero on `ResellerDashboard.tsx` with `آموزش و راه‌اندازی` trigger.
  - 3-step `QuickStartWizard.tsx` with configurable tutorial video, group builder, brand/prefix setup, and first user creation.
  - Streamlined `SupplierMarketplace.tsx` matching Quick Start Step 1.
  - Removed quality payout penalty (`penalty_rate` deduction removed; ranking & status badges kept).
  - Elevated Midnight Indigo-Slate dark mode parity in `index.css`.
  - **Reseller Groups & Profit Margin (`018_reseller_groups.sql`, `reseller_groups_handlers.go`, `AdminResellerGroupsCard.tsx`):** SuperAdmin creates/edits `reseller_groups` with `profit_rate` (added on top of supplier `baseCost` in `sync.go` billing, with `is_default` fallback) and assigns reseller accounts to groups. Renamed reseller role UI terminology across the entire app from `فروشنده` to **`همکار فروش`**.
  - **Bulk Panel Sync & Provider Cache (`ListAllUsers`, `SyncAllPanelsTraffic`, `LoadProvider` cache):** Replaced per-user `GetUser` polling loops with per-panel bulk user listing (`3x-ui` `/panel/api/inbounds/list`, `Marzban`/`PasarGuard` `/api/users?offset=...&limit=500`) across a 6-worker panel pool + `updated_at`-aware provider/token caching (reducing 80k–120k API requests down to ~40–70 requests per 5-minute sync tick).
- **[2026-12-23] Self-Hosted Vazirmatn, Faster BuildKit Updates & Full Reseller UI/UX Parity:**
  - Self-hosted variable `Vazirmatn-Variable.woff2` in `frontend/public/fonts/` with `immutable` 30-day Nginx caching and `<link rel="preload">` in `frontend/index.html`.
  - Optimized `scripts/mixpanels-cli.sh` (`--no-deps` per-service rebuilds) and added BuildKit `--mount=type=cache` in `backend/Dockerfile` & `frontend/Dockerfile` + `.dockerignore` files.
  - Full reseller UI/UX alignment with `prototype-reseller-home.html`: header Support button, bottom nav Settings tab, 3-tabbed `AccountView.tsx` (`تنظیمات برند`, `اطلاعات حساب`, `تنظیمات بسته‌ها` via `lib/presets.ts`), reordered `ResellerDashboard.tsx` (Wallet+Announcement → KPIs → Quick Create → Usage → Tx/Topups → Groups), redesigned Users KPI cards, `ویرایش گروهی`, Create/Renew/Configs modals, `SectionHeaderWithTutorial` on all reseller pages, Profile Title field in `MyHosts.tsx`, and redesigned `/sub/{token}` HTML in `sub_template.go`.
  - **Per-Reseller Settings DB, 6s Sub Timeout & Selective Refresh (`019_reseller_settings.sql`, `reseller_settings_handlers.go`):** Persisted per-reseller `brand_name`, `sub_title` (used in `Profile-Title` Base64 header and `/sub/{token}` HTML), `default_gb`/`default_days`, `preset_packages` JSONB, `mobile`, and `display_name` in PostgreSQL via `/api/reseller/settings`. Added 6s per-panel timeout in `BuildUnifiedSubscription`, `refreshUsersAndWallet()` selective refresh, 30-user incremental pagination in `App.tsx`, `@custom-variant dark` in `index.css` (fixing OS dark-mode bleed into light mode), and Urgent (`is_pinned=true`) vs General (`is_pinned=false`) announcements in the Wallet Hero Card.
  - **SuperAdmin-Editable Section Tutorials (`section_tutorials`):** Added friendly default Persian tutorials in `SectionTutorialModal.tsx` and made every section's tutorial title, body, and image/video media editable from `AdminAnnouncementsCard.tsx` via `/api/settings/ui` and `/api/admin/settings/ui` (`system_settings` key `section_tutorials`).
  - **Animated Logo & Splash Logo-Motion (`MixPanelsLogo.tsx`, `App.tsx`, `index.css`):** Animated SVG `MixPanelsLogo` (stroke-draw + pulsing connection nodes) and replaced the initial loading text with an orbital splash logo-motion (~2s minimum display while data preloads, gradient `MixPanels` wordmark, slogan `بهترین پنل‌های ایران در ساب کاربری شما`, and animated loading bar). Applied full prototype micro-animations (`mpShimmer`, `mpWaveFlow`, `mpChartDraw`, `mpGaugeDraw`, `mpGlowPulse`, `mpOrbFloat`, `mpStagger`), compact dual-tone KPI icon badges, and full-width 2-tab `تراکنش‌های اخیر` / `درخواست‌های شارژ` card in `ResellerDashboard.tsx`.
  - **Apple-Style Compact Users List, Pro Search/Filters & App-Wide Animations (`index.css`, `App.tsx`, `ResellerDashboard.tsx`, `SupplierMarketplace.tsx`, `MyHosts.tsx`, `AccountView.tsx`, `SupportView.tsx`, `SectionTutorialModal.tsx`):** Added `.mp-page-in` and `.mp-sheet-up` transitions in `index.css`. Upgraded the Users page in `App.tsx` with animated KPI cards (`mp-stagger`, `mp-float`), pro search bar (clear `✕` button, sort dropdown `newest`/`low_gb`/`low_days`/`name`, spinning refresh button, status-dot filter pills), and an Apple-style unified compact single-card list (`divide-y`) with 4 compact `w-7 h-7` icon buttons (`Copy`, `Layers`, `RefreshCw`, `Pencil`). Extended card/icon/sheet animations across `ResellerDashboard.tsx`, `SupplierMarketplace.tsx` (plus 3 animated summary KPI cards: total/healthy suppliers, lowest price per GB, and total configs/groups), `MyHosts.tsx`, `AccountView.tsx`, `SupportView.tsx`, and `SectionTutorialModal.tsx`. Fixed `.mp-splash-screen` light-mode contrast override in `index.css` so the `MixPanels` wordmark and slogan stay crisp regardless of theme, added a fixed outside-click backdrop to the header user menu in `App.tsx`, renamed its `اطلاعات حساب کاربری` item to `تنظیمات`, and redesigned `#page-configs` in `prototype-reseller-home.html` as a compact Apple-style unified list with 3 summary KPI cards and quick `↑`/`↓` reorder controls.
  - **Start Timer on First Connection (`020_sub_users_on_hold.sql`, `sync.go`, `App.tsx`):** Added `on_hold_days` to `sub_users` (`SubUser.OnHoldDays`). When enabled during user creation (`CreateMultiPanelUser`) or renewal (`RenewUser`), `expire_at` stays `NULL` until the first traffic sync reports `used_bytes > 0`, at which point `activateOnHoldIfConnected` sets `expire_at = NOW() + on_hold_days` and pushes the concrete expiry to all linked panels (`syncUserExpireToPanels`). Also simplified the reset-traffic label in the Renew modal (`صفر کردن حجم مصرف‌شده (تاریخچه کل حفظ می‌شود)`) and removed the unused `renewStartFromNow` option.
  - **Redesigned Configs (`MyHosts.tsx`) & Settings (`AccountView.tsx`) Pages & Compact Mobile Inputs (`index.html`, `index.css`):** Applied the compact Apple-style unified list (`divide-y`), 3 animated KPI summary cards (`mp-stagger`, `mp-float`), pro search + status/panel/group filters, clickable Sub variable chips, and quick `↑`/`↓` reorder controls to `MyHosts.tsx`. Upgraded `AccountView.tsx` with 3 summary KPI cards, icon-equipped segmented tabs, unified Apple-style account metrics and preset packages list, and responsive 2-column profile inputs. Replaced the `16px !important` mobile input override in `index.css` with `maximum-scale=1.0, user-scalable=no` in `index.html` + `touch-action: manipulation`, keeping search/select inputs compact without iOS auto-zoom.
  - **Compact Non-Scrolling Users Filters, Custom Select Pills, Settings Compact Inputs & Persistent Header Logo Animation (`MixPanelsLogo.tsx`, `App.tsx`, `SupplierMarketplace.tsx`, `MyHosts.tsx`, `AccountView.tsx`):** Fitted all 5 status-dot filter pills into a single 5-column row (`grid-cols-5`) without horizontal scroll, styled all `<select>` dropdowns across Users/Suppliers/Configs with `appearance-none` + custom `ChevronDown` tinted pills, compacted Settings inputs (`h-8 text-[11px]`), and enabled `mp-logo-draw-loop` on the header `MixPanelsLogo` so it animates continuously after splash.
  - **Reserved Renewal Package (`021_sub_users_reserved_package.sql`, `sync.go`, `App.tsx`):** Added `reserved_days`, `reserved_gb`, and `reserved_on_hold` to `sub_users` and a `ذخیره به عنوان بسته رزرو` toggle in the Renew modal (also removed the `وضعیت فعلی` / `پس از تمدید` preview box per user request). When checked, the current package remains untouched; as soon as the current package runs out of data or expires during `SyncUserTraffic` or `SyncAllPanels`, `activateReservedPackageIfNeeded` automatically resets `used_bytes = 0`, applies the reserved GB/days (or `on_hold_days`), keeps `status = 'active'`, and syncs to all linked panels.
  - **Login/Register & SuperAdmin Prototypes + Demo Login Removal (`prototype-login.html`, `prototype-superadmin.html`, `App.tsx`):** Removed all 3 quick-login demo buttons (`quickLogin`) from `App.tsx` for production launch readiness. Created interactive `prototype-login.html` (Login + Reseller/Supplier application without demo buttons) and `prototype-superadmin.html` (5-tab SuperAdmin dashboard covering Overview/Topups, Panels/Domains, Resellers/Markup Groups, Announcements/Tutorials, and Telegram/System Settings).
  - **Sub Page App Import Deep Links Fix (`sub_template.go`):** Fixed `streisand://import/...` and `hiddify://import/...` passing URL-encoded `encodedParam` (`https%3A%2F%2F...`) which caused Streisand "Nothing to import", switching them to raw `escapedURL`, and updated `shadowrocket://add/...` to `sub://<base64(fullSubURL)>`.
  - **Production Login/Register UI (`App.tsx`) & Mini App SuperAdmin Prototype (`prototype-superadmin.html`):** Implemented the animated, icon-equipped Login & Reseller/Supplier Application screen in `App.tsx` (`ShoppingBag`, `Server`, `Mail`, `Lock`, `Phone`, `Send`, `mp-orb-float`, `mp-stagger`) matching `prototype-login.html`. Updated `prototype-superadmin.html` to a dedicated 430px Telegram Mini App mobile frame including all real SuperAdmin features (Overview/Pending Approvals, Panels + Recommended Groups + Panel Domain SSL + Subdomain Rotation/Anti-Filter Migration, Reseller Markup Groups + Wallet Topups, Urgent/General Announcements + Section Tutorials, Telegram Bot + Global Username Rule).
  - **Redesigned Header Profile Menu & Reliable Outside-Click Close (`App.tsx`):** Replaced the header-trapped `fixed inset-0` backdrop (which Safari/iOS `backdrop-blur-md` clipped to the header height) with a `document` `pointerdown` listener via `userMenuRef` so tapping anywhere outside closes the menu reliably. Redesigned the dropdown as an Apple-style `divide-y` card with avatar/role header, live wallet balance pill, and dual-tone icon rows (`تنظیمات`, `کیف پول`, `پشتیبانی`, `خروج از حساب`).
  - **SuperAdmin Mini App Prototype v2 (`prototype-superadmin.html`):** Upgraded with MixPanels design system animations (`mp-wave-card` shimmer + `mp-wave-flow`, `mp-chart-draw`, `mp-float`, `mp-orb-float`, `mp-logo-draw-loop`), crisp SVG icons, 7d/30d Revenue & Profit chart, 2-tab Approval/Live-Profit queue, and Top Resellers Leaderboard.
  - **Passwordless-Email Auth & Auto-Filled Telegram ID (`022_accounts_mobile.sql`, `auth_marketplace_handlers.go`, `App.tsx`, `AccountView.tsx`, `prototype-login.html`):** Removed email completely from Login, Registration, and Account Profile forms. Login now accepts `mobile`, `name`, `telegram_username`, or legacy `email`; Registration requires `mobile` + `password` (+ optional `telegram_username`, which auto-fills from `Telegram.WebApp.initDataUnsafe.user.username` while remaining editable). Scoped the Telegram Login button in `prototype-login.html` exclusively to the Login tab in non-Mini-App browsers (`!window.Telegram?.WebApp?.initData`).
  - **Disable Unknown Telegram Auto-Registration & Require SuperAdmin Approval (`telegram_handlers.go`, `auth_marketplace_handlers.go`, `App.tsx`):** Removed auto-creation of active reseller accounts in `TelegramMiniAppAuth`; unknown Telegram users now receive 401 and see the Login / Request Access screen (existing approved accounts with matching `telegram_username` automatically bind `telegram_id`). `Register` now creates accounts with `is_active = FALSE` (pending) and returns `{ pending: true }`, and SuperAdmin's Accounts list now includes a 1-click `تایید و فعال‌سازی` / `غیرفعال‌سازی` button (`adminUpdateAccount`).
  - **Quick Create User Payload Fix (`ResellerDashboard.tsx`):** Fixed `handleQuickCreate` sending `panels` and `expire_days` instead of `panel_ids` and `expire_at`, resolving the `at least one panel_id is required` error.
  - **Auto-Sync Users When Panel Group Changes (`023_sub_users_panel_group.sql`, `sync.go`, `handlers.go`, `App.tsx`, `ResellerDashboard.tsx`):** Added `panel_group_id` to `sub_users` (populated on Quick Create and Create User). When a Panel Group is updated via `PUT /api/panel-groups/{id}`, `SyncPanelGroupUsers` automatically syncs all users belonging to that group (or legacy users of the owner matching the group's previous panels), removing disabled/removed panels from their configs & sub links and adding newly enabled panels.
  - **Throttled Soft-Disable Group Sync, 20s Orange Cooldown & SuperAdmin Sync-Error Monitor (`sync.go`, `handlers.go`, `SupplierMarketplace.tsx`, `App.tsx`):** Upgraded `SyncPanelGroupUsers` with a per-group concurrency lock, immediate DB `is_active = FALSE` + Redis sub-cache invalidation for removed panels, and a throttled 3-worker pool (`100ms` pacing) that soft-disables removed panels on remote (`SetUserEnabled(..., false)`) instead of hard-deleting. Added 20s orange `'warn'` cooldowns on `handleSaveEditGroup` and `handleBulkRun`, plus lightweight SuperAdmin endpoints (`GET /api/admin/sync-errors`, `POST /api/admin/sync-errors/{id}/retry`) and UI card with 1-click Retry.
  - **Auto-Bind `telegram_id` on Mini App Login & Registration (`auth_marketplace_handlers.go`, `App.tsx`, `client.ts`):** When logging in or registering from inside Telegram Mini App (`init_data`), `Login` and `Register` verify `init_data` and automatically bind `telegram_id` (and `telegram_username`) to the account, so subsequent `OPEN` taps log in seamlessly while still blocking unknown unregistered Telegram users.
  - **Delete User Button & Confirmation Modal (`App.tsx`):** Added a compact `Trash2` delete icon button to mobile and desktop Users rows (`setDeletingUser`), opening a confirmation sheet (`بله، حذف شود` / `انصراف`) before calling `api.deleteUser`.
  - **Read-Only Recommended Groups for Resellers (`SupplierMarketplace.tsx`):** Hid Edit and Delete buttons on `is_recommended` SuperAdmin groups for non-superadmin users and added a `پیشنهادی` badge (matching backend `owner_id` enforcement).
  - **Preserve & Enforce `hidden_configs` (`handlers.go`, `hosts_handlers.go`):** Merged `panel_options` JSONB on `UpdatePanel` (`COALESCE(panel_options, '{}'::jsonb) || $n::jsonb`) so editing a panel no longer wipes `hidden_configs`, and filtered `hidden_configs` in `ListResellerHosts` so SuperAdmin-hidden configs stay hidden on the Reseller Configs page too.
  - **100% Feature-Complete Mini App SuperAdmin UI (`SuperAdminView.tsx`, `App.tsx`):** Implemented `SuperAdminView.tsx` matching `prototype-superadmin.html` with 5 sub-tabs (`داشبورد` | `همکاران` | `دامنه‌ها` | `محتوا` | `سیستم`) + 5-tab mobile bottom navigation (`داشبورد`, `پنل‌ها`, `کاربران`, `مالی`, `پشتیبانی`), bringing 100% of SuperAdmin capabilities (wave hero + KPIs, pending approvals, topups/payouts, tiers/campaigns, leaderboard, sync-error monitor + retry, reseller markup groups + grace limits, panel domain SSL + subdomain rotation, announcements + section tutorials, Telegram bot + global username rule).
  - **Self & Admin Username/Password Editing (`PUT /api/auth/me`, `AdminUpdateAccount`, `SuperAdminView.tsx`, `AccountView.tsx`):** Added `UpdateMe` (`PUT /api/auth/me`) and extended `AdminUpdateAccount` (`PUT /api/admin/accounts/{id}`) to update `name` and `password_hash`. SuperAdmin can now edit their own username/password in the `سیستم` sub-tab as well as edit any account's username/password in `اکانت‌های مارکت‌پلیس`, and resellers/suppliers can update their password in `AccountView.tsx`.
  - **Full Telegram Bot Management (`backend/internal/bot/telegram.go`, `backend/cmd/server/main.go`):** Expanded `TelegramBot` with role-aware `accounts` authentication (`telegram_id` + `is_active = TRUE`, blocking unregistered users with a Mini App link), an in-memory per-chat conversational state machine (`botSession`), and inline workflows for: (1) Create User (panel group -> preset/custom GB & days -> custom or auto username via `SyncService.CreateMultiPanelUser`), (2) User Management (paginated list, search, detail view with copyable sub link, `+30d/+50G` and `+30d/+20G` renew, traffic reset, enable/disable toggle, and confirmed delete), (3) Wallet & Top-Up (`wallet_menu` balance/history, card-to-card / USDT TRC20 top-up request submission into `topup_requests`, plus SuperAdmin pending top-up approval/rejection using `WalletService.ApplyLedgerEntry`), and (4) Suppliers & Panel Groups (panel health/pricing/latency list, panel groups list, and SuperAdmin panel active toggle). Also cleared any stale webhook on startup (`deleteWebhook`), gated `web_app` buttons on `https://`, and added `sendMessage` error logging + fallback without `reply_markup` so `/start` always replies.
  - **Full Infrastructure Backup & Restore System (`scripts/mixpanels-cli.sh`, `docker-compose.yml`, `backend/Dockerfile`, `backend/internal/service/backup.go`, `backend/internal/api/backup_handlers.go`, `frontend/src/components/AdminBackupCard.tsx`):** Added `mixpanels backup`, `mixpanels restore <archive>`, and `mixpanels backup-cron [hours|off]` packaging PostgreSQL dump (`database.sql.gz`), Redis snapshot, `.env` (including `AES_ENCRYPTION_KEY`), `Caddyfile`, `docker-compose.yml`, and `caddy_data` TLS volume into `/opt/mixpanels/backups/mixpanels_full_*.tar.gz` with retention. Added in-backend `BackupService` (`postgresql16-client` in `backend/Dockerfile`, `./backups:/app/backups` mount) with scheduled `pg_dump` backups, Telegram `sendDocument` delivery to SuperAdmin, and `AdminBackupCard` in SuperAdmin `سیستم` sub-tab (`GET/PUT/POST/DELETE /api/admin/backup*`) plus `📦 بکاپ فوری` in the Telegram bot.
  - **Multi-Panel Sync & Sub Hardening (`sync.go`):** Audited all multi-panel edge cases at 50k+ scale: (1) `BuildUnifiedSubscription` now filters out disabled supplier panels (`panels.is_active = TRUE`) so dead/disabled panels never stall `/sub` requests; (2) skips Redis caching (`!hadPanelError`) whenever any panel fails or times out so transient errors don't stick for 2 minutes; (3) `createOnSinglePanel` passes remaining quota (`DataLimitBytes - UsedBytes`) when lazily adding a new panel to an active user; and (4) adopts existing remote users on `Marzban`/`PasarGuard` if `CreateUser` returns a duplicate/already-exists error.
  - **Reseller Alerts, Header Bell, Cleaner Create/Renew/Edit & Configs/Suppliers UX (`ResellerDashboard.tsx`, `App.tsx`, `SupplierMarketplace.tsx`, `MyHosts.tsx`):** Added actionable Follow-up Alerts + configurable thresholds (`mp_reseller_alerts`) on `ResellerDashboard.tsx` (expired, limited, expiring-soon, low-balance, rejected top-ups) and a Header Notification `Bell` dropdown in `App.tsx` for system announcements & status alerts. Reordered Create User (English username -> Volume/Days + compact preset chips -> Supplier Group -> On-Hold ON by default), defaulted Quick Create to On-Hold ON + preset package chips, converted Renew User to quick preset packages with a unified `divide-y` options box and high-contrast reserved-package colors, replaced Edit User status `<select>` with a toggle pill, fixed `SupplierMarketplace.tsx` showing `فعال` instead of `قطع` for healthy panels when `cfg.latency_ms === 0`, and removed redundant up/down buttons in `MyHosts.tsx`.
  - **Trust-Focused Support Center & Admin Contacts (`SupportView.tsx`, `AdminSupportContactsCard.tsx`, `SuperAdminView.tsx`, `telegram_handlers.go`, `handlers.go`):** Redesigned `SupportView.tsx` with a live SLA trust hero (`همه‌روزه ۹ تا ۲۳` / `میانگین پاسخ زیر ۱۵ دقیقه`), direct Telegram chat, direct phone call (`tel:` + 1-tap copy), optional WhatsApp & official channel cards, quick-preset ticket form, unified Light/Dark recent tickets list, and FAQ accordion. Added `PUT /api/admin/settings/support` (`AdminSaveSupportContacts`) + `GET /api/support/info` fields and `AdminSupportContactsCard` in SuperAdmin `سیستم` sub-tab.
  - **Nodex Panel Adapter (`024_add_nodex_panel_type.sql`, `nodex.go`, `factory.go`, `models.go`, `sync.go`, `App.tsx`, `SupplierMarketplace.tsx`, `QuickStartWizard.tsx`, `client.ts`):** Added `nodex` panel type and `NodexAdapter` implementing `PanelProvider` (`POST /api/admins/token`, `GET /api/services`, `POST/PUT/DELETE/GET /api/subscriptions`, `POST /api/subscriptions/{enable,disable}`, and `GET /api/subscriptions/{username}/links` with `subURL` fallback) plus UI selectors and filters across frontend.
  - **Mandatory Prefix + Numeric Suffix, Hidden Commission Rate, Mandatory Mobile Lock, Current Password Check, User Avatar Upload & Rotating Card-to-Card + Receipt Upload (`025_accounts_mobile_avatar_and_receipt.sql`, `handlers.go`, `auth_marketplace_handlers.go`, `announcements_handlers.go`, `reseller_handlers.go`, `sync.go`, `AccountView.tsx`, `ResellerDashboard.tsx`, `AdminPaymentCardsCard.tsx`, `App.tsx`):** Enforced mandatory non-empty prefix + `random_digits` default suffix; removed `commission_rate` from `AccountView.tsx`; added `accounts.mobile` + `accounts.avatar_url` with a non-dismissible mobile lock modal in `App.tsx` and `POST /api/auth/me/avatar`; enforced `current_password` verification in `UpdateMe` (`PUT /api/auth/me`); restricted top-up to `card_to_card` with text ref and/or image receipt (`POST /api/wallet/receipt`) and SuperAdmin-managed rotating bank cards (`GET /api/reseller/payment-card`, `GET/PUT /api/admin/payment-cards`).
  - **Wallet Page Redesign & 15-Minute Persian Ledger Rollup (`WalletView.tsx`, `sync.go`, `reseller_handlers.go`, `App.tsx`):** Switched `SyncService.recordPanelUsage` ledger rollups from 1-hour (`1h:`) to 15-minute buckets (`15m:` via `Truncate(15 * time.Minute)`) with Persian descriptions (`مصرف ترافیک ...`, `درآمد از ...`). Built `WalletView.tsx` matching our Light/Dark Apple/Fintech design system with hero balance card, rotating card-to-card top-up + receipt image upload, collapsible 15-minute accordion rows, and fully Persian-localized ledger rows.
  - **Multi-Account Telegram Binding & Account Chooser (`026_multi_account_telegram_id.sql`, `telegram_handlers.go`, `auth_marketplace_handlers.go`, `bot/telegram.go`, `App.tsx`, `client.ts`):** Dropped the `UNIQUE` constraint on `accounts.telegram_id` (`026`) so the same Telegram ID can own multiple accounts (e.g. `superadmin` + `reseller`). Updated `TelegramMiniAppAuth` to return `{ choose_account: true, accounts: [...] }` when >1 active account matches and accept `account_id` to sign in, plus an in-app `"انتخاب حساب برای ورود"` modal and `"ورود با تلگرام من"` button in `App.tsx` (while `TelegramBot` deterministically prefers `superadmin`).
  - **Locked Telegram Username, Password Confirm & Active Market Users in Registration (`027_accounts_market_users.sql`, `auth_marketplace_handlers.go`, `App.tsx`, `client.ts`):** Auto-fills and locks the Telegram username field (`readOnly`) when opened from Telegram Mini App, enforces unique `telegram_username` on `Register`, adds mandatory `تکرار رمز عبور` confirmation, and adds mandatory `الان تو بازار چندتا کاربر فعال داری؟` (`accounts.active_market_users`).
  - **SuperAdmin Fast Approval with Reseller Group Assignment & Applicant Details (`models.go`, `auth_marketplace_handlers.go`, `client.ts`, `SuperAdminView.tsx`):** Extended `AdminListAccounts` & `WalletAccount` with `mobile`, `telegram_username`, and `active_market_users`; updated SuperAdmin's `درخواست‌های نمایندگی در انتظار تایید` card to display `@telegram_username`, clickable `tel:` mobile, active market users count, and an inline `گروه همکاری` selector (`adminListResellerGroups`) that assigns `reseller_group_id` (`adminAssignResellerGroup`) in the same 1-click `تایید و فعال‌سازی` flow.
  - **Per-Group Automatic Welcome Credit (`028_reseller_group_welcome_credit.sql`, `reseller_groups_handlers.go`, `auth_marketplace_handlers.go`, `AdminResellerGroupsCard.tsx`, `SuperAdminView.tsx`, `client.ts`):** Added `reseller_groups.welcome_credit` (configurable per reseller group, default `500000` Toman in form) and `accounts.welcome_credit_granted` so each newly approved active reseller atomically receives their group's welcome gift credit once (`wallet_balance` + `wallet_ledger` `topup` entry inside a DB transaction).
  - **Supplier Config Ping Display (`SupplierMarketplace.tsx`):** Replaced the generic `فعال` fallback on supplier configs with `Timeout` whenever `cfg.latency_ms <= 0` so every config displays either its real measured latency (`Xms`) or `Timeout`, and updated `activeCfgCount` to count only configs with `latency_ms > 0`.
  - **Nodex `access_key` 32-char Fix & Xray Probe Guard (`nodex.go`, `xray_probe.go`):** Fixed `NodexAdapter.CreateUser` generating a 16-char `access_key` (`[8]byte` -> `[16]byte` = 32 hex chars required by Nodex API validation). Hardened `xrayPingAll` to skip info-line configs, validate `reality` `pbk`, support `alpn` and `allowInsecure`, capture `xray` stderr, and fall back cleanly to `tcpPing` if `xray` fails to listen.
  - **Dynamic Info-Line Matching for `hidden_configs` (`config_probe.go`, `sync.go`, `handlers.go`, `hosts_handlers.go`, `SupplierMarketplace.tsx`):** Added `BuildHiddenConfigMatcher` (and matching `isConfigHidden` helper in `SupplierMarketplace.tsx`) so hiding dynamic panel info lines (e.g. `👤 <user> · v...`, `☘ ... · 🗓 ...`) keeps them hidden across probe user changes and excludes them from panel latency averaging and reseller host lists.
  - **Desktop UI Phase 1 (`prototype-desktop.html`, `index.html`, `index.css`, `App.tsx`, `ResellerDashboard.tsx`):** Designed interactive desktop prototype (`prototype-desktop.html`) and implemented Phase 1 in React: Desktop 50/50 split-screen Auth (Logo Motion, `Outfit` display font, bold Persian headlines, 3 animated-icon boxes), Desktop sticky right Sidebar (`lg:flex w-64`) with role-aware navigation & wallet mini-card, `1440px` workspace container, and Desktop `xl:grid-cols-12` Reseller Dashboard Hero + 2x2 KPI Grid (`مصرف دوره`, `در آستانه انقضا / فرصت تمدید`).
  - **Desktop Logout & SuperAdmin Desktop Layout (`App.tsx`, `SuperAdminView.tsx`):** Added persistent Theme toggle + `خروج از حساب` (`logout`) button in the Desktop Sidebar footer for all roles (`superadmin`, `supplier`, `reseller`), added `فیش‌ها، تسویه و تعرفه` (`wallet`) to SuperAdmin's Desktop Sidebar, and expanded `SuperAdminView.tsx` (`lg:max-w-none`, `lg:grid-cols-12` split Hero + KPIs).
  - **Light-Mode Desktop Auth Showcase Fix & Desktop Multi-Account Login Chooser (`index.css`, `App.tsx`, `client.ts`, `auth_marketplace_handlers.go`):** Excluded `.mp-keep-bg` and `.mp-wave-card *` from `html.light` white-background/dark-text overrides so the Logo glass box, Gift box, and showcase cards stay crisp in Light Mode; updated `Login` (`POST /api/auth/login`) and `App.tsx` to return and display the `"انتخاب حساب برای ورود"` modal when the same `telegram_username` / identifier + password matches multiple active accounts on Desktop.
  - **Desktop 2-Column Layouts for Reseller Dashboard, Wallet & Account Settings (`ResellerDashboard.tsx`, `WalletView.tsx`, `AccountView.tsx`):** Paired Quick Create + Usage Report and Recent Transactions + My Supplier Groups side-by-side (`lg:grid-cols-12`) in `ResellerDashboard.tsx`, and upgraded `WalletView.tsx` and `AccountView.tsx` from narrow mobile-width columns to full-width 2-column Desktop layouts (`lg:max-w-none`, `lg:grid-cols-12`).
  - **Per-Config Selection in Panel Groups (`029_panel_group_config_filters.sql`, `models.go`, `config_probe.go`, `sync.go`, `handlers.go`, `PanelConfigPicker.tsx`, `SupplierMarketplace.tsx`, `App.tsx`, `client.ts`):** Added `panel_groups.config_filters` JSONB (`panel_id -> string[]` selected remarks) and `FilterRawLinksByConfigFilters` in `GetSubscription` so both SuperAdmin and Resellers can check either an entire supplier or only specific configs when creating/editing a Panel Group via the new `+ ساخت گروه جدید` modal and `PanelConfigPicker`.
  - **Mandatory Receipt Box (No Ref Code) & Balanced Dashboard Grid (`WalletView.tsx`, `ResellerDashboard.tsx`):** Removed tracking/ref-code inputs across wallet top-up forms and replaced them with a bold mandatory 2-mode receipt box (`تصویر رسید | متن رسید`), and balanced `ResellerDashboard.tsx` desktop rows with `items-stretch` + wider `Quick Create` (`lg:col-span-7` + `lg:col-span-5` `Usage Report`).
  - **Per-Panel Reseller Group Profit Overrides + Create User Price Box (`030_reseller_group_panel_rates.sql`, `config_probe.go`, `reseller_groups_handlers.go`, `handlers.go`, `sync.go`, `AdminResellerGroupsCard.tsx`, `SuperAdminView.tsx`, `App.tsx`, `client.ts`):** Added `reseller_groups.panel_profit_rates` JSONB (`panel:<id>` -> `profit_rate` resolution via `ResolveResellerProfitRate`, with uncapped `>= 0` profit percentages), live price preview per supplier panel in `AdminResellerGroupsCard`, and a dedicated bottom price-breakdown box in the Reseller Create User modal showing max price/GB and per-panel exact pricing details.
  - **Desktop PWA Support & Weekly Install Prompt (`manifest.webmanifest`, `sw.js`, `index.html`, `main.tsx`, `PwaInstallPrompt.tsx`, `App.tsx`):** Added Web App Manifest and lightweight Service Worker (network-only for `/api/` & `/sub/`) plus a Desktop-only floating install notification (`PwaInstallPrompt`) with a 7-day dismiss cooldown (`mixpanels_pwa_dismissed_at`).
  - **Desktop Configs & Sub Redesign + Deduplicated Page Headers (`MyHosts.tsx`, `SectionTutorialModal.tsx`):** Removed duplicate `<h2>` page titles on Desktop (`lg:hidden`) inside `SectionHeaderWithTutorial` (aligning the intro strip + tutorial button + action slot into a single sleek horizontal bar on `lg:`) and redesigned `MyHosts.tsx` into a 2-column Desktop workspace (`lg:col-span-4` sticky controls/KPIs/Sub Title/filters + `lg:col-span-8` single-line compact config rows).
  - **Account Settings Brand & Prefix Side-by-Side (`AccountView.tsx`):** Placed `تنظیمات برند و پنل‌ها` and `پیشوند و قالب نام کاربری پنل‌ها` (`UsernameRuleCard`) side-by-side (`lg:grid-cols-12`, 6+6 columns with `items-stretch`) on Desktop so inputs aren't over-stretched across the full width.
  - **Compact Quick Create Price Preview (`ResellerDashboard.tsx`, `App.tsx`):** Added a compact price preview strip (`حداکثر تعرفه` + expandable per-panel `جزئیات`) inside Quick Create on `ResellerDashboard.tsx` using the selected supplier group's panels.
  - **Desktop Wallet Redesign (`WalletView.tsx`):** Implemented the approved Desktop Wallet prototype (`prototype-wallet-desktop.html`) in `WalletView.tsx`: balanced top row (`5` cols Hero Balance Card + `7` cols 3 Financial KPIs: today's usage, total credits, pending topup requests), sticky `5`-col Card-to-Card topup form, and `7`-col unified `گردش حساب و درخواست‌ها` with `دفتر کل` / `درخواست‌های شارژ` tabs, usage/credit filters, summary chips, and pagination.
  - **Desktop Configs & Sub v3 Layout (`MyHosts.tsx`):** Implemented the approved `prototype-configs-desktop.html` v3 layout: 3 KPI cards across the top, sticky right column (`lg:col-span-4`) with Sub Title + variable chips + Supplier Groups + bulk Enable/Disable buttons, and left column (`lg:col-span-8`) with integrated search/filter header and single-line config rows.
  - **SuperAdmin Access to Reseller-Style Groups & Config Display (`App.tsx`, `SupplierMarketplace.tsx`):** Added `تامین‌کننده‌ها و گروه‌ها` (`marketplace`) and `کانفیگ‌ها و ساب` (`hosts`) to SuperAdmin's Desktop sidebar and tab routing, and added the `is_recommended` («گروه پیشنهادی MixPanels») checkbox in `SupplierMarketplace.tsx`'s Create/Edit Group modals when `me.role === 'superadmin'`.
  - **Custom Info & Traffic Configs (`031_custom_info_configs.sql`, `reseller_settings_handlers.go`, `sync.go`, `client.ts`, `MyHosts.tsx`):** Added `reseller_settings.custom_info_configs` JSONB; in `MyHosts.tsx` clicking «افزودن کانفیگ اطلاعات و حجم» inserts an editable info config directly at the top of the main configs list; fixed `InvalidateResellerSubCache` to also clear `:rev` group cache keys and fall back to superadmin `custom_info_configs` when a reseller has none.
  - **Subscription Ordering & SuperAdmin Override Inheritance (`config_probe.go`, `sync.go`, `hosts_handlers.go`, `reseller_settings_handlers.go`):** Added `prefixByKey` matching in `ApplyHostOverrides` so `3x-ui` per-user remarks (`<inbound>-<username>`) match their saved `sort_order`/`custom_remark` across all users, added SuperAdmin `reseller_host_overrides` fallback for resellers without overrides, and added `InvalidateAllSubCache` on SuperAdmin save.
  - **Group `config_filters` Enforcement in Configs Settings & 3x-ui Remarks (`MyHosts.tsx`, `config_probe.go`):** Filtered `groupScopedHosts` and `filtered` in `MyHosts.tsx` by `activeGroup.config_filters` (including `3x-ui` per-user remark prefix matching), and added `3x-ui` per-user remark prefix matching to `BuildHiddenConfigMatcher` for `FilterRawLinksByConfigFilters`.
  - **Reset Configs to Admin Defaults (`hosts_handlers.go`, `MyHosts.tsx`):** Updated `ListResellerHosts` to fall back to SuperAdmin's `reseller_host_overrides` when a reseller has no custom overrides (so clicking `بازنشانی` resets config names, enabled states, and sort order to the Admin's configured layout).
  - **Custom Supplier Short Code Prefix in Subscription (`config_probe.go`, `sync.go`, `handlers.go`, `App.tsx`):** Added `panel_options.supplier_code` input in Add/Edit Panel (`App.tsx`), cache invalidation on `UpdatePanel`, and mandatory `[CODE] ` prefix injection at the start of real config remarks in `ApplyHostOverrides`.
  - **Panel Health Recovery Fix (`sync.go`, `handlers.go`):** Fixed `EvaluatePanelQuality` so an online panel (`testErr == nil`) never stays stuck as `down` (`قطع`) while `quality_score` recovers, and updated `TestPanel` to boost `quality_score` to at least `85` when healthy.
  - **SuperAdmin Panels Management Redesign (`App.tsx`):** Redesigned `مدیریت پنل‌ها` and the `ویرایش پنل` modal to match the Light/Dark Apple/Fintech `soft-card` UI (3 top KPI cards, sticky `4`-col Add Panel card, `8`-col Connected Panels list with `[CODE]` badge & quick actions), removed the redundant `گروه‌بندی پنل‌ها` button from this page, and made auth credentials required with `autoComplete="new-password"` in `ویرایش پنل`.
  - **PasarGuard / Marzban Compatible API for Bots (`pasarguard_compat_handlers.go`, `handlers.go`, `auth.go`, `Caddyfile`, `frontend/nginx.conf`):** Added a PasarGuard/Marzban-compatible REST API mounted at `/pg/api/*` (and non-colliding root `/api/*` aliases) supporting Bearer API Key auth in `RequireAuthOrAPIKey`, `POST /admin/token`, `GET /admin`, `GET /system`, `GET /groups`, `GET /groups/simple`, `GET /user_template`, `GET /inbounds`, `GET /users`, `POST /user`, `GET /user/{username}`, `PUT /user/{username}` (including `on_hold_expire_duration`), `POST /user/{username}/reset`, `POST /user/{username}/revoke_sub`, and `DELETE /user/{username}` so Telegram sales bots (`ddbot`) can connect via API Key directly to `https://dash.mixpanels.site/pg`.
  - **Edit User Redesign, Reserved Package Visibility & Direct Login (`App.tsx`, `auth_marketplace_handlers.go`):** Redesigned the `ویرایش کاربر` modal (`editingUser`) for Light/Dark mode with a dedicated `بسته رزرو فعال` banner and clearer `رزرو` badge in the Users list, and updated `Login` so an exact `name`/`email` match (e.g. `Rezasoltani74`) signs directly into that account without triggering the shared `telegram_username` account chooser.
  - **SuperAdmin Site Members Management Redesign (`SuperAdminView.tsx`, `auth_marketplace_handlers.go`, `client.ts`):** Redesigned `مدیریت کاربران عضو در سایت` inside SuperAdmin `اکانت‌ها و همکاران` with search, role filters (`همه`, `همکاران`, `تامین‌کننده‌ها`, `سوپرادمین`), 2-column Desktop cards, reseller group assignment dropdown, and editable `telegram_username` (allowing empty string to unlink `telegram_username`/`telegram_id` and separate SuperAdmin from Reseller) and `mobile` fields via `AdminUpdateAccount`.
  - **Reseller «سرورها» Menu & Unified Server Selection (`ResellerServersView.tsx`, `SupplierMarketplace.tsx`, `App.tsx`, `ResellerDashboard.tsx`):** Replaced Reseller's `تامین‌کننده‌ها و گروه‌ها` menu with `سرورها` and renamed `کانفیگ‌ها و ساب` to `ساب` across Reseller Desktop Sidebar, Header, and Mobile Bottom Nav (keeping SuperAdmin's `تامین‌کننده‌ها و گروه‌ها` intact). Built `ResellerServersView.tsx` for Desktop + Mobile/Mini App showing a unified flat list of active configs across all healthy suppliers with `[CODE] supplier_name` badges (instead of protocol), search, country filter, ping/price/uptime sorting, saved-state (`ذخیره‌شده`) indicators, personal package create/edit/delete (clearing previous selections on `new`), and direct save to `panel_groups.config_filters` so selected servers immediately populate `ساب` and Create User.
  - **15-Minute Accurate Xray Ping Probe (`sync_worker.go`, `xray_probe.go`, `config_probe.go`):** Reduced `SyncWorker.qualityInterval` default from 1 hour to `15 * time.Minute`, upgraded `socksHTTP204Ping` to real end-to-end **HTTPS 204** (`https://www.gstatic.com/generate_204` with `https://cp.cloudflare.com/generate_204` fallback) over SOCKS5 (`7s` per-config / `90s` batch timeout) so plain HTTP interception can never produce fake `2-3ms` pings, disabled `tcpPing` fallback whenever `xray` is installed, and added full Xray transport parsing (`httpupgrade`, `splithttp`, `xhttp` host, `tcp` `headerType=http`, `grpc` `authority`/`multiMode`, VMess `alpn`/`allowInsecure`, Reality default `fp: chrome`) + chunk (`10`) and 1-by-1 isolation to eliminate false `Timeout` results.
  - **Streamlined Auth, Multi-Role Registration & In-Panel Role Switcher (`033_multi_role_mobile_unique.sql`, `auth_marketplace_handlers.go`, `handlers.go`, `client.ts`, `App.tsx`):** Simplified Reseller and Supplier registration forms to 4 required fields (`mobile`, editable auto-filled `telegram_username`, `password`, `confirm_password`), removed the redundant role toggle from Login (auto-detecting across roles with multi-account chooser when both roles exist), replaced `idx_accounts_mobile_unique` with `(mobile, role)` so the same mobile/Telegram can hold both `reseller` and `supplier` accounts, and added `GET /api/auth/accounts` + `POST /api/auth/switch` with an in-panel Profile dropdown switcher on both Desktop and Mobile.
  - **Formal Navy-Blue Reseller Dashboard & Brand Header (`index.css`, `App.tsx`, `ResellerDashboard.tsx`):** Applied the approved formal navy-blue/white/slate palette (`#0B1B36 -> #1B4180`), added `.mp-logo-glow` animated header logo with organized `MixPanels` + role badge + page subtitle, redesigned the Wallet Hero Card (removed negative credit and top-right transactions link, added taller layout with flowing SVG waves, balanced `افزایش موجودی` + `گزارش مالی` buttons, and eye-catching announcement strip without `فعال`), and updated Dashboard KPIs to Active Users (`کل و آنلاین`), Expiring Soon, and Consumed vs Unused Profit Traffic (`مصرف‌نشده / سود شما`).
  - **PasarGuard-Style Users List, Compact Servers List & Durable Panel Sync Queue (`034_panel_sync_queue.sql`, `sync_queue.go`, `sync.go`, `sync_worker.go`, `handlers.go`, `App.tsx`, `ResellerServersView.tsx`, `SuperAdminView.tsx`):** Implemented PasarGuard-style accordion Users rows + simplified header/filters and short traffic units (`formatShortBytes`), compact formal Servers list with clear horizontal group tabs and supplier sub-line, Xray 26.12+ flat outbound settings fix (`xray_probe.go`), and a PostgreSQL-backed durable `panel_sync_queue` (coalescing conflicting ops, verifying `sub_users` Source of Truth before applying, 1-minute retry worker + immediate trigger on panel recovery, SuperAdmin Sync Queue UI with 1-click `اجرای فوری`, and deduplicated Telegram alerts for panel outages, recoveries, and stuck sync operations).
  - **Strict Recommended vs Personal Group Sub Ownership (`sync.go`, `hosts_handlers.go`, `MyHosts.tsx`, `client.ts`, `App.tsx`):** Simplified `MyHosts.tsx` (removed KPI cards, reset/refresh/info rows, moved Server Group into filter bar, added `{USERNAME}`/`{DATA_LEFT}`/`{DAYS_LEFT}` copyable guide, and matched single-row prototype list) and enforced strict ownership separation: Recommended groups (`is_recommended = TRUE`) always use SuperAdmin's `reseller_host_overrides` in `BuildUnifiedSubscription` and `ListResellerHosts` (and are read-only for resellers in `MyHosts.tsx`), while personal groups use only the reseller's own overrides.
- **SuperAdmin Members Redesign, Impersonation, Wallet Adjust & Bulk Suspend/Resume (`sync_queue.go`, `auth_marketplace_handlers.go`, `handlers.go`, `SuperAdminView.tsx`, `App.tsx`, `client.ts`):** Redesigned SuperAdmin's Members section into a compact single-row list with search, role/pending filters, instant `تایید فوری`, `+ عضو جدید` modal (`POST /api/admin/accounts`), and a 2-tab Edit Member Modal (`اطلاعات و دسترسی` + `شارژ / کسر کیف پول` supporting positive/negative `TopupWallet` ledger adjustments). Added 1-click `ورود با اکانت همکار` (`POST /api/admin/accounts/{id}/impersonate`) with a persistent `بازگشت به پنل سوپرادمین` top banner (`mixpanels_admin_return_token`), quick Telegram/Phone links, and `BulkQueueResellerUsersStatus` + 6-worker concurrent `ProcessPanelSyncQueue` for fast bulk suspend/resume of reseller subscribers.
- **3x-ui Prefix & Dynamic Override Matching in `ListResellerHosts` (`hosts_handlers.go`):** Added `prefixOverrides` (`<prefix>-<username>`) and full `dynOverrides` (`custom_remark`, `is_enabled`, `sort_order` ordered by `updated_at ASC`) to `ListResellerHosts` so when a `3x-ui` panel's 15-minute probe picks up a different active user's remark, the saved custom config name and sort order no longer revert in the `ساب` settings list.
- **Modular Grouped SuperAdmin Sidebar & Dedicated Section Pages (`App.tsx`, `SuperAdminView.tsx`):** Removed the nested 6-tab «مرکز مدیریت کل» wrapper and split SuperAdmin navigation into a clean, collapsible grouped sidebar (plus mobile Drawer & 5-item bottom bar): `داشبورد کل`, `اعضا و اشتراک‌ها` (`کاربران سایت و همکاران`, `گروه‌های همکاری`, `همه اشتراک‌ها`), `زیرساخت و ساب` (`مدیریت پنل‌ها`, `گروه‌های سرور`, `تنظیمات ساب`, `دامنه‌ها و SSL`), `مالی و پشتیبانی` (`فیش‌ها، تسویه و تعرفه` unified with `WalletView`, `تیکت‌های پشتیبانی`), and `سیستم و نگهداری` (`اعلان‌ها و محتوا`, `ربات تلگرام و بکاپ`, `کلیدهای API`, `لاگ‌ها و صف همگام‌سازی`).
- **SuperAdmin Dual-Role Grant (`POST /api/admin/accounts/{id}/grant-role`) & Light-Mode Impersonate Button Fix (`auth_marketplace_handlers.go`, `handlers.go`, `SuperAdminView.tsx`, `client.ts`):** Added `AdminGrantRole` so SuperAdmin can grant an existing reseller or supplier the opposite role (`supplier` or `reseller`) with one click—cloning credentials, mobile, and Telegram identity so the user can switch roles in-panel. Also fixed the impersonate button in `SuperAdminView.tsx` using `bg-[#0B1B36]` so it is no longer overridden to white-on-white in Light mode.
- **Reseller Owner Badge in All-Subscriptions & Per-Group Allowed Panels (`035_reseller_group_allowed_panels.sql`, `reseller_groups_handlers.go`, `handlers.go`, `hosts_handlers.go`, `AdminResellerGroupsCard.tsx`, `App.tsx`, `client.ts`):** Added owner reseller name badges next to each subscription in SuperAdmin's `همه اشتراک‌ها` view, redesigned `AdminResellerGroupsCard.tsx` with the formal Light/Dark 2-column `soft-card` layout, and added `reseller_groups.allowed_panel_ids` JSONB with backend enforcement in `ListPanels`, `ListResellerHosts`, and `CreateUser` so a reseller group can restrict members to only selected supplier panels.
- **Per-Panel Offline Config Preservation & Persistent Link Cache (`036_offline_panel_fallback.sql`, `offline_fallback.go`, `sync.go`, `models.go`, `handlers.go`, `client.ts`, `App.tsx`):** Added `user_panel_accounts.cached_links` and `panels.cached_raw_links` JSONB columns plus per-panel `panel_options.keep_configs_when_offline` toggle (`PATCH /api/panels/{id}/offline-fallback` + 1-click button on panel cards and Edit Panel modal). When enabled on a panel whose URL is unreachable, `BuildUnifiedSubscription` falls back in order to: (1) optional `offline_sub_base_url` alternate sub origin, (2) persistent per-user `cached_links`, and (3) manual `offline_fallback_links` or `panels.cached_raw_links` (automatically personalizing VLESS/Trojan/VMess credentials with each user's real UUID on `3x-ui`), while immediately invalidating Redis sub caches on toggle.
- **5-Minute Auto-Curated Recommended Group & Single-Group Consolidation (`037_consolidate_recommended_group.sql`, `sync_worker.go`, `sync.go`, `handlers.go`, `ResellerServersView.tsx`):** Changed `SyncWorker.qualityInterval` default to `5 * time.Minute`, added `AutoCurateRecommendedGroups` at the end of `EvaluatePanelQuality` to automatically update `is_recommended = TRUE` groups (`panel_group_members` + `config_filters`) using healthy configs (`latency_ms > 0` plus `keep_configs_when_offline` panels) and invalidate sub caches on changes. Consolidated all `sub_users` onto the recommended group, removed non-recommended groups via migration `037`, restricted `CreatePanelGroup`/`UpdatePanelGroup`/`DeletePanelGroup` to `superadmin` only, and disabled personal group creation/editing in `ResellerServersView.tsx`.
- **Per-Reseller-Group Allowed Server Groups (`038_reseller_group_allowed_panel_groups.sql`, `reseller_groups_handlers.go`, `handlers.go`, `AdminResellerGroupsCard.tsx`, `SuperAdminView.tsx`, `App.tsx`, `client.ts`):** Added `reseller_groups.allowed_panel_group_ids` JSONB (`DEFAULT '[]'::jsonb`) alongside `allowed_panel_ids`, unified the backend lookup via `resolveResellerGroupIDList`, enforced server-group filtering in `ListPanelGroups` and `403` validation in `CreateUser`, and added the `دسترسی گروه‌های سرور مجاز` multi-select picker in `AdminResellerGroupsCard.tsx`.
- **Unrestricted Server Group Visibility for Resellers (`handlers.go`, `pasarguard_compat_handlers.go`, `telegram.go`, `ResellerServersView.tsx`):** Removed the `pg.is_recommended = TRUE OR pg.owner_id = $1 OR pg.owner_id IS NULL` filter so resellers can see all server groups (both recommended and non-recommended) unless restricted by `allowed_panel_group_ids` on their reseller group, and updated `ResellerServersView.tsx` to display all accessible server groups.
- **Per-Reseller-Group Default Server Group (`039_reseller_group_default_panel_group.sql`, `reseller_groups_handlers.go`, `handlers.go`, `pasarguard_compat_handlers.go`, `AdminResellerGroupsCard.tsx`, `client.ts`):** Added `reseller_groups.default_panel_group_id` (`UUID REFERENCES panel_groups(id) ON DELETE SET NULL`), prioritized that group first in `ListPanelGroups` / `pgResolveGroupList` and used it as the fallback in `CreateUser` when no explicit `panel_group_id` is sent, and added a `گروه سرور پیش‌فرض` selector inside `AdminResellerGroupsCard.tsx`.
- **Idempotent Migration Tracking (`db.go`, `037_consolidate_recommended_group.sql`):** Added `schema_migrations` table tracking in `RunMigrations` so each migration runs at most once instead of re-running on every backend restart, and neutralized `037_consolidate_recommended_group.sql` so SuperAdmin-created `panel_groups` are never deleted on update/restart.
- **Nodex 365-Day Expire Clamp (`nodex.go`):** Added `nodexClampExpire` in `CreateUser` and `UpdateUser` to clamp `limit_expire` to at most `364` days from now so Nodex's `expire time must be at most 365 days` validation never blocks long-lived users.
- **Strict Default Group Selection & Removal of Manual Panel Picker (`App.tsx`, `handlers.go`):** Removed `localStorage`/`dbUsersCount` scoring in `App.tsx`'s Create User modal so it always defaults to `panelGroups[0]` (the reseller group's `default_panel_group_id` prioritized by backend), removed the `انتخاب تکی پنل‌ها` manual panel checkboxes from the Create User modal, and enforced `panel_group_id` presence in `CreateUser` when `allowed_panel_group_ids` is configured.
- **Compact Navy/Black/White Bottom-Sheet Create User Modal (`App.tsx`):** Redesigned the Create User modal as a compact Light/Dark bottom-sheet matching the approved `prototype-create-user.html` (`#0B1B36`/`#132D58` navy, black, and white palette) with random username generator, server group selector, 4 quick preset/unlimited chips, inline GB/day inputs, first-connection toggle, and sticky cost/CTA footer.
- **Nodex 10 GB Minimum Usage Clamp (`nodex.go`):** Added `nodexClampUsage` in `CreateUser` and `UpdateUser` to clamp positive `limit_usage` to at least `10 GB` (`10 * 1024^3` bytes) so Nodex's `usage must be at least 10 GB` validation never blocks small-volume test/starter accounts (while SubMix remains Source of Truth for the user's real quota).

---

## 10. Pending / Optional Backend Decisions

1. **Agency Request Mobile Column on `accounts`:** `AccountView.tsx` now persists `mobile`, `display_name`, `brand_name`, `sub_title`, and `preset_packages` in `reseller_settings`; optionally add `mobile` / `telegram_id` columns on `accounts` for initial Agency Request signup.
2. **Agency Request Approval Workflow:** Decide whether new registrations stay instant-active or enter a `pending_approval` state reviewed by SuperAdmin.
3. **Configurable Card-to-Card Destination:** Move the sample destination card number/owner in `ResellerDashboard.tsx` to SuperAdmin `system_settings`.
4. **Live Online User Count:** Sync active/online status from supplier panel APIs if real-time online counts are needed in the Users header KPI card.
5. **Phase 3:** Payment Gateway / automated crypto (`USDT`) top-up.
