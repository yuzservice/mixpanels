CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('superadmin', 'supplier', 'reseller')),
    wallet_balance NUMERIC(18, 4) NOT NULL DEFAULT 0,
    negative_grace_limit NUMERIC(18, 4) NOT NULL DEFAULT 100000,
    commission_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.05,
    total_consumed_bytes BIGINT NOT NULL DEFAULT 0,
    quality_score NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS panels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    panel_type TEXT NOT NULL CHECK (panel_type IN ('3x-ui', 'marzban', 'pasarguard')),
    base_url TEXT NOT NULL,
    auth_type TEXT NOT NULL DEFAULT 'password' CHECK (auth_type IN ('password', 'token')),
    encrypted_credentials TEXT NOT NULL,
    price_per_gb NUMERIC(18, 4) NOT NULL DEFAULT 0,
    quality_score NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
    quality_status TEXT NOT NULL DEFAULT 'healthy' CHECK (quality_status IN ('healthy', 'degraded', 'down')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    panel_options JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_health_check TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sub_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reseller_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    username TEXT NOT NULL UNIQUE,
    sub_token TEXT NOT NULL UNIQUE,
    data_limit_bytes BIGINT NOT NULL DEFAULT 0,
    used_bytes BIGINT NOT NULL DEFAULT 0,
    expire_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'limited', 'expired')),
    ip_limit INT NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    panel_specific_options JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_panel_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sub_user_id UUID NOT NULL REFERENCES sub_users(id) ON DELETE CASCADE,
    panel_id UUID NOT NULL REFERENCES panels(id) ON DELETE CASCADE,
    remote_user_id TEXT NOT NULL DEFAULT '',
    inbound_id INT NOT NULL DEFAULT 0,
    remote_sub_url TEXT NOT NULL DEFAULT '',
    last_synced_used_bytes BIGINT NOT NULL DEFAULT 0,
    sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('synced', 'pending', 'error')),
    sync_error TEXT NOT NULL DEFAULT '',
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (sub_user_id, panel_id)
);

CREATE TABLE IF NOT EXISTS wallet_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    amount NUMERIC(18, 4) NOT NULL,
    balance_after NUMERIC(18, 4) NOT NULL,
    entry_type TEXT NOT NULL CHECK (entry_type IN ('topup', 'usage_charge', 'commission', 'penalty', 'refund')),
    reference_id TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS usage_logs (
    id BIGSERIAL PRIMARY KEY,
    user_panel_account_id UUID NOT NULL REFERENCES user_panel_accounts(id) ON DELETE CASCADE,
    delta_bytes BIGINT NOT NULL,
    cost_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_panel_accounts_sub_user ON user_panel_accounts(sub_user_id);
CREATE INDEX IF NOT EXISTS idx_user_panel_accounts_panel ON user_panel_accounts(panel_id);
CREATE INDEX IF NOT EXISTS idx_user_panel_accounts_sync_status ON user_panel_accounts(sync_status);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_account ON wallet_ledger(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_logs_recorded ON usage_logs(recorded_at DESC);

-- Seed default MVP accounts (Supplier & Reseller) if empty
INSERT INTO accounts (id, name, role, wallet_balance, negative_grace_limit, commission_rate)
VALUES
    ('11111111-1111-1111-1111-111111111111', 'Default Supplier', 'supplier', 0, 0, 0.02),
    ('22222222-2222-2222-2222-222222222222', 'Yuz Reseller (MVP)', 'reseller', 500000, 100000, 0.08)
ON CONFLICT (id) DO NOTHING;
