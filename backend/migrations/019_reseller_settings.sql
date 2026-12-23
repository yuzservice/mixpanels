CREATE TABLE IF NOT EXISTS reseller_settings (
    account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    brand_name TEXT NOT NULL DEFAULT '',
    sub_title TEXT NOT NULL DEFAULT '',
    default_gb INTEGER NOT NULL DEFAULT 50,
    default_days INTEGER NOT NULL DEFAULT 30,
    preset_packages JSONB NOT NULL DEFAULT '[]'::jsonb,
    mobile TEXT NOT NULL DEFAULT '',
    display_name TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
