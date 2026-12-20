CREATE TABLE IF NOT EXISTS commission_tiers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role TEXT NOT NULL CHECK (role IN ('supplier', 'reseller')),
    min_consumed_gb BIGINT NOT NULL DEFAULT 0,
    commission_rate NUMERIC(5, 4) NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (role, min_consumed_gb)
);

CREATE TABLE IF NOT EXISTS campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    discount_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.10,
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE panels
    ADD COLUMN IF NOT EXISTS penalty_rate NUMERIC(5, 4) NOT NULL DEFAULT 0;

INSERT INTO commission_tiers (role, min_consumed_gb, commission_rate, label) VALUES
    ('supplier', 0, 0.0200, 'Starter Supplier (2%)'),
    ('supplier', 1000, 0.0150, 'Silver Supplier 1TB+ (1.5%)'),
    ('supplier', 5000, 0.0100, 'Gold Supplier 5TB+ (1%)'),
    ('reseller', 0, 0.0800, 'Starter Reseller (8%)'),
    ('reseller', 500, 0.0600, 'Pro Reseller 500GB+ (6%)'),
    ('reseller', 2000, 0.0400, 'VIP Reseller 2TB+ (4%)')
ON CONFLICT (role, min_consumed_gb) DO NOTHING;
