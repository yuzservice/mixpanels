ALTER TABLE reseller_groups
ADD COLUMN IF NOT EXISTS allowed_panel_group_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
