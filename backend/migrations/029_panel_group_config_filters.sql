ALTER TABLE panel_groups
    ADD COLUMN IF NOT EXISTS config_filters JSONB NOT NULL DEFAULT '{}'::jsonb;
