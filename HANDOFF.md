# MixPanels (formerly SubMix) — Master Handoff & Architecture Guide

> **Purpose:** This document is the single source of truth for any developer or AI coding agent (Claude Code, Codex, Antigravity, Cursor) working on **SubMix**. Keep this file updated whenever business rules, database schemas, panel adapters, or deployment flows change.

---

## 1. Project Overview & Business Rules

**SubMix** is a B2B VPN Marketplace connecting **VPN Suppliers** (who own `3x-ui`, `Marzban`, `PasarGuard` panels) with **Resellers/Retailers** (e.g., existing retail bots `yuz`, `wolf`, `hiworld`, and third-party resellers).

### Core Value Proposition
1. **Suppliers** connect their panels to SubMix, expose inbounds/groups, and set base pricing.
2. **Resellers** select multiple suppliers/panels, create a single user with full panel-like configuration, and SubMix **simultaneously creates and continuously syncs** that user across all selected supplier panels, returning **one unified subscription link** (`/sub/{token}`).

### Locked-in Business Rules (Do Not Violate)
1. **Commission Model:**
   - Very low commission from **Suppliers** (to incentivize supply onboarding).
   - Higher commission from **Resellers/Buyers**.
2. **Tiered Pricing (پلکانی):**
   - Controlled exclusively by the **SubMix Super Admin**.
   - Higher traffic consumption reduces the platform commission rate for both suppliers and buyers.
3. **Quality Monitoring (پایش کیفیت):**
   - Quality degradation does **not** raise prices for the buyer.
   - Instead, it triggers a visible **"Quality Drop / Risk" status** and **lower ranking** in the marketplace list (no payout penalty deduction).
4. **Payment & Wallet (Pay-as-you-go):**
   - **Wallet-first** & **Pay-as-you-go** (usage-based billing).
   - **Negative Balance Grace Limit (حد منفی):** When a reseller's wallet hits `0`, users are not cut off immediately; they have a configurable negative grace limit per reseller before auto-suspension triggers across all mapped panels.
5. **Seasonal Campaigns:**
   - SubMix funds campaign discounts from its own commission margin.

---

## 2. Critical Technical & Architectural Rules

### A. Multi-Panel User Sync (The Core Engine)
- **SubMix is the Source of Truth** for user limits (`data_limit_bytes`, `expire_at`, `status`).
- When a reseller creates a user `U` across panels `[P1, P2, P3]`:
  1. SubMix creates a master record in `sub_users` with a unique `sub_token`.
  2. SubMix concurrently calls `CreateUser` on `P1`, `P2`, `P3` via the `PanelProvider` interface.
  3. Each panel mapping is stored in `user_panel_accounts` with `sync_status` (`synced`, `pending`, `error`).
  4. **Partial Failure Handling:** If `P1` and `P2` succeed and `P3` fails/times out, `P1` and `P2` remain active so the unified sub link works immediately, while `P3` is marked `pending`/`error` for automatic retry by the background sync worker.
- **Traffic Aggregation & Enforcement:**
  - The background sync worker polls `GetUserTraffic` on each mapped panel, computes `delta_bytes = max(0, current_panel_used - last_synced_used)` (handling panel traffic resets safely), and adds `delta_bytes` to `sub_users.used_bytes`.
  - **Billing:** `delta_bytes * panel_rate` is deducted atomically via the immutable `wallet_ledger` table.
  - **Enforcement:** When `sub_users.used_bytes >= sub_users.data_limit_bytes` (if > 0), or `now() > expire_at`, or the reseller's wallet exceeds their negative grace limit, SubMix **disables the user on ALL mapped panels**.

### B. Panel Adapter Interface (`backend/internal/panels/provider.go`)
All panel integrations MUST implement `PanelProvider`:
- `Type() string` (`"3x-ui"`, `"marzban"`, `"pasarguard"`)
- `TestConnection(ctx) error`
- `ListInbounds(ctx) ([]InboundInfo, error)`
- `CreateUser(ctx, req CreateUserRequest) (*PanelUserResult, error)`
- `UpdateUser(ctx, remoteID string, req UpdateUserRequest) (*PanelUserResult, error)`
- `DeleteUser(ctx, remoteID string) error`
- `GetUser(ctx, remoteID string) (*PanelUserResult, error)`
- `SetUserEnabled(ctx, remoteID string, enabled bool) error`
- `GetSubscriptionConfigs(ctx, subURL string, remoteID string) ([]string, error)`

### C. Panel-Specific Quirks (Important!)
1. **3x-ui (MHSanaei):**
   - Auth: `POST /login` -> stores `session` cookie (or `3x-ui` cookie), OR `Authorization: Bearer <token>` when `auth_type == "token"`.
   - Endpoints (v2.x with automatic v3.x+ fallback):
     - v2.x: `/panel/api/inbounds/list`, `/panel/api/inbounds/addClient`, `/panel/api/inbounds/updateClient/{uuid}`, `/panel/api/inbounds/{inboundId}/delClient/{uuid}`, `/panel/api/inbounds/getClientTraffics/{email}`.
     - v3.x+ (on 404 fallback): `/panel/api/clients/add` (expects `{"inboundIds": [id], "client": {...}}`), `/panel/api/clients/update/{email}`, `/panel/api/clients/bulkDel`, `/panel/api/clients/traffic/{email}`.
   - Quirks: `tgId` must be integer `0` (not `""`) for v3.x+ compatibility. `totalGB` is in **bytes**. `expiryTime` is Unix milliseconds (`0` = unlimited). `normalizeXUIBaseURL` strips accidental `/panel/api-docs` or `/panel` suffixes while preserving panel subpaths.
2. **Marzban:**
   - Auth: `POST /api/admin/token` (`application/x-www-form-urlencoded` with `username`, `password`) -> Bearer JWT.
   - Endpoints: `GET /api/inbounds`, `POST /api/user`, `GET /api/user/{username}`, `PUT /api/user/{username}`, `DELETE /api/user/{username}`.
   - Quirks: `expire` is Unix seconds (`0` = unlimited). `data_limit` is in bytes. `proxies` & `inbounds` maps define protocols/tags.
3. **PasarGuard:**
   - Auth: `POST /api/admin/token` (`application/x-www-form-urlencoded`) or static API Key (`Authorization: Bearer <token>`).
   - Endpoints: `GET /api/groups/simple` (or `/api/groups`, supporting both direct array and wrapped `{groups/items/data}` responses), `POST /api/user`, `GET /api/user/{username}`, `PUT /api/user/{username}`, `DELETE /api/user/{username}`.
   - Quirks: PasarGuard serves its web UI under a `DASHBOARD_PATH` subpath (e.g. `/hub`), while `/api/*` lives at the domain origin (`https://host/api/...`). The adapter automatically strips dashboard subpaths on `405`/`404`. `group_ids` is required for the user to receive proxy configs (defaults to `InboundID` or the first available group).

### D. Security Rules
- **Credentials Encryption:** All panel passwords, API keys, and tokens are encrypted at rest using **AES-256-GCM** (`AES_ENCRYPTION_KEY`, 32-byte hex/base64) before storing in PostgreSQL. Never return decrypted credentials in any API response.
- **SSRF Protection:** Validate panel URLs to block loopback/link-local metadata IPs in production (configurable via `ALLOW_PRIVATE_PANEL_URLS=true` for local Docker testing).
- **Immutable Ledger:** Never mutate wallet balances without inserting a corresponding row in `wallet_ledger` inside a `SERIALIZABLE` or `FOR UPDATE` PostgreSQL transaction.

---

## 3. Tech Stack & Directory Layout

- **Backend:** Go 1.24 (Chi router, pgx/v5 for PostgreSQL, go-redis/v9 for Redis)
- **Database:** PostgreSQL 16 + Redis 7
- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS
- **Deployment:** Docker Compose (MacBook local dev & Ubuntu 24.04 production)

```
submix/
├── docker-compose.yml       # Full stack: postgres, redis, backend, frontend
├── install.sh               # Ubuntu 24.04 one-command installer
├── scripts/mixpanels-cli.sh # `mixpanels` CLI (update, logs, status, backup, restart)
├── backend/
│   ├── cmd/server/main.go
│   ├── migrations/          # Embedded SQL migrations
│   └── internal/
│       ├── api/             # REST handlers + /sub/{token} aggregator
│       ├── config/
│       ├── crypto/          # AES-256-GCM
│       ├── db/
│       ├── models/
│       ├── panels/          # PanelProvider + 3x-ui, Marzban, PasarGuard
│       ├── service/         # Sync engine, Sub aggregator, Wallet/Ledger
│       └── worker/          # Background polling & retry worker
└── frontend/                # React + Vite + TS dashboard
```

---

## 4. Local & Server Commands

### Local MacBook (Docker)
```bash
cp .env.example .env
docker compose up -d --build
# Frontend: http://localhost:3000
# Backend API: http://localhost:8080/api/health
```

### Ubuntu 24.04 Server (One-Command Install & Update)
```bash
# Install:
curl -sSL https://raw.githubusercontent.com/yuzservice/mixpanels/main/install.sh | sudo bash
# Update:
mixpanels update
```

---

## 5. Changelog & Current Status

- **[2026-12-20] Phase 1 MVP Initialized & Verified:**
  - Business rules locked in (Commission, Tiered Pricing, Quality Payout Penalty, Pay-as-you-go Wallet + Grace Limit, Campaigns).
  - Stack chosen: Go + PostgreSQL + Redis + React/TS + Docker Compose.
  - Verified `3x-ui` (v2 & v3, Bearer API token & cookie auth, inbound-based config fallback) and `PasarGuard` (origin API resolution from dashboard subpath, group-based user creation, v2rayNG URI aggregation).
  - Added **Edit User Panel Access** (`PUT /api/users/{id}` with `sync_panels: true`), **Bulk User Actions** (`POST /api/users/bulk`), and **User Groups** (`002_user_groups.sql`, `/api/groups`).
  - Added **Lifetime vs Current Traffic** (`lifetime_used_bytes` + `used_bytes`, no periodic auto-reset), **Manual Reset Traffic** (`/api/users/{id}/reset`), **Renew** (`/api/users/{id}/renew`), **Supplier Panel Groups** (`003_lifetime_and_panel_groups.sql`, `/api/panel-groups`), and **Edit Panel** (`PUT /api/panels/{id}`).
  - Added **Async Bulk Job Engine** (`004_bulk_jobs.sql`, `POST /api/users/bulk-async`, `GET /api/jobs/{id}`) with 5-worker bounded pool and `scope` (`selected` | `group` | `all`) for 1,000+ user operations without HTTP timeouts or panel overload.
- **[2026-12-21] Phase 2 Marketplace Complete:**
  - **Auth & RBAC (`005_auth_rbac.sql`, `internal/auth`):** HS256 JWT + bcrypt password hashing, `/api/auth/login`, `/api/auth/register`, `/api/auth/me`, role-scoped `Panels`, `Users`, `Wallet`, and `Admin` views. Seeded demo accounts: `admin@submix.local` (`admin123`), `supplier@submix.local` (`supplier123`), `yuz@submix.local` (`reseller123`).
  - **Financial & Quality Rules (`006_marketplace_rules_and_apikeys.sql`, `internal/service/marketplace.go`):** SuperAdmin-managed `commission_tiers` (volume-based), `campaigns` (SubMix commission discount), and automated `EvaluatePanelQuality` + `penalty_rate` (Penalty on Supplier Payout + degraded/down status).
  - **Bot API Keys (`X-API-Key`):** `api_keys` table + `POST /api/apikeys` + `RequireAuthOrAPIKey` middleware for `yuz`, `wolf`, and `hiworld` Telegram bots.
  - **Soft-Unlink Panel Archival (`007_archive_panel_accounts.sql`):** Removing a panel from a user deletes the remote user on that panel but archives `archived_used_bytes += last_synced_used_bytes` and sets `is_active = FALSE` in `user_panel_accounts` (preserving `usage_logs` and enabling accurate `Active + Previous` per-panel consumption if the panel is later re-added).
  - **15-Minute Wallet Ledger Rollup (`008_ledger_rollup.sql`):** `wallet_balance` updates in real time every sync tick (`SYNC_INTERVAL_SECONDS=300`, i.e., 5 minutes), while `wallet_ledger` rolls up `usage_charge` and `commission` entries into 15-minute buckets per `(account_id, entry_type, panel_id)` via `rollup_key`. Granular per-tick records remain in `usage_logs`.
  - **Professional Supplier Dashboard & Payouts (`009_payout_requests.sql`, `SupplierDashboard.tsx`):** Persian RTL + Vazirmatn UI, Supplier KPI cards, 7-day traffic/revenue chart, commission tier progress bar, inline quick price editing (`PATCH /api/panels/{id}/price`), per-panel active user & sales stats (`/api/supplier/stats`), and full withdrawal/payout request workflow (`USDT TRC20` / `Sheba` / `Card`) with SuperAdmin approval/refund (`/api/admin/payouts`).
  - **Professional Reseller Dashboard, Topups & Filterable Marketplace (`010_reseller_topups_and_metrics.sql`, `ResellerDashboard.tsx`):** Reseller KPIs (`/api/reseller/stats`), wallet topup requests (`POST /api/reseller/topups` + `/api/admin/topups`), filterable/sortable supplier marketplace (showing supplier brand, panel type, `cached_inbounds`, price/GB, quality score, `latency_ms`, `uptime_pct`), personal & SuperAdmin-recommended `panel_groups` (`is_recommended`), and group-first user creation UI.
  - **Real V2Ray Config Ping (`011_panel_cached_configs.sql`, `xray_probe.go`, `config_probe.go`):** `Xray-core` is bundled in `backend/Dockerfile`; `EvaluatePanelQuality` & `TestPanel` extract real subscription configs (`cached_configs`) and measure end-to-end V2Ray HTTP 204 delay (`cp.cloudflare.com/generate_204`) via a temporary Xray SOCKS5 instance (no raw API HTTP latency).
  - **Dedicated Supplier Marketplace, My Hosts & PasarGuard-Style Users UI (`012_reseller_host_overrides.sql`, `SupplierMarketplace.tsx`, `MyHosts.tsx`):** Separated `SupplierMarketplace` tab with compact expandable config previews + `PUT /api/panel-groups/{id}` group editor; added `MyHosts` (`GET/PUT /api/reseller/hosts`) to rename, toggle, and reorder configs per reseller (supporting `{USERNAME}`, `{DATA_LEFT}`, `{DAYS_LEFT}` placeholders in `BuildUnifiedSubscription`); upgraded `Users` tab to PasarGuard-style table + modal creation + panel-group-first editing; switched `wallet_ledger` rollup to `1h` buckets while keeping 5-minute billing sync.
  - **Anti-Filter Subdomain Rotation & Auto-SSL (`013_sub_domains_rotation.sql`, `subdomains_handlers.go`, `Caddyfile`):** SuperAdmin manages `sub_domains` (`max_users` default `100`); `CreateMultiPanelUser` rotates across active subdomains (`sub_users.sub_domain`); `POST /api/admin/sub-domains/{id}/rotate` migrates users off filtered domains; Caddy (`profiles: ["prod"]`) auto-provisions Let's Encrypt SSL via `on_demand_tls` (`GET /api/sub-domains/verify`), and `install.sh` / `scripts/submix-cli.sh` preserve `--profile prod`.
- **[2026-12-23] Announcements, Media Upload, Quick Start Wizard & Marketplace Redesign:**
  - **Announcements & Media (`017_announcements.sql`, `announcements_handlers.go`):** Added `announcements` and PostgreSQL-backed `uploaded_media` tables; SuperAdmin CRUD (`/api/admin/announcements`), image/video upload (`POST /api/admin/media`, max 25MB), public media streaming (`GET /api/media/{id}`), and UI settings (`/api/settings/ui`, `/api/settings/brand-name`, `/api/admin/settings/ui`) for `marketplace_intro` and `quickstart_video_url`.
  - **Reseller Dashboard (`ResellerDashboard.tsx`):** Unified wallet + embedded important announcement hero card with full-detail announcement modal (supports image/video and next/prev navigation), plus top `آموزش و راه‌اندازی` button opening Quick Start.
  - **Quick Start Wizard (`QuickStartWizard.tsx`):** Added 3-step onboarding flow with SuperAdmin-configurable tutorial video at top, supplier group builder, general settings (brand display name in sub title + strict alphanumeric prefix frame without `_` + default GB), and first user creation.
  - **Supplier Marketplace (`SupplierMarketplace.tsx`):** Redesigned to match Quick Start Step 1 (single clean card, SuperAdmin-configurable intro text with no admin badge shown to users, compact selectable panel rows, expandable specs & configs drawer).
  - **SuperAdmin UI (`AdminAnnouncementsCard.tsx`):** Full announcements management with media upload, plus `marketplace_intro` and `quickstart_video_url` editor.
  - **Quality Penalty Removed:** Removed `penalty_rate` payout deduction, API field exposure, and UI badges (`sync.go`, `handlers.go`, `models.go`, `client.ts`, `SupplierDashboard.tsx`, `App.tsx`); marketplace ranking and status indicators remain active.
  - **Elevated Dark Mode (`index.css`):** Upgraded dark theme to Midnight Indigo-Slate with ambient radial glows and adapted `.soft-card`/light utility classes for full parity across Dark & Light modes.
- **Next Phases (Planned):**
  - Phase 3: Payment Gateway / Crypto (USDT) auto-topup.
