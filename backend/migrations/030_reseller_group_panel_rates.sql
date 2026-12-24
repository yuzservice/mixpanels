ALTER TABLE reseller_groups
    ADD COLUMN IF NOT EXISTS panel_profit_rates JSONB NOT NULL DEFAULT '{}'::jsonb;
