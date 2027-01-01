ALTER TABLE reseller_groups
    ADD COLUMN IF NOT EXISTS default_panel_group_id UUID NULL REFERENCES panel_groups(id) ON DELETE SET NULL;
