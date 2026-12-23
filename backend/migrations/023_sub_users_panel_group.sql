ALTER TABLE sub_users ADD COLUMN IF NOT EXISTS panel_group_id UUID REFERENCES panel_groups(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_sub_users_panel_group_id ON sub_users(panel_group_id);
