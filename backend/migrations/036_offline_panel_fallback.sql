ALTER TABLE user_panel_accounts
ADD COLUMN IF NOT EXISTS cached_links JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE panels
ADD COLUMN IF NOT EXISTS cached_raw_links JSONB NOT NULL DEFAULT '[]'::jsonb;
