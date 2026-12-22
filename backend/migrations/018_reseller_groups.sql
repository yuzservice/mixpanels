CREATE TABLE IF NOT EXISTS reseller_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    profit_rate NUMERIC(6, 4) NOT NULL DEFAULT 0,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE accounts
    ADD COLUMN IF NOT EXISTS reseller_group_id UUID REFERENCES reseller_groups(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_accounts_reseller_group_id
    ON accounts (reseller_group_id);
