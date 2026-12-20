ALTER TABLE sub_users
    ADD COLUMN IF NOT EXISTS lifetime_used_bytes BIGINT NOT NULL DEFAULT 0;

UPDATE sub_users
SET lifetime_used_bytes = used_bytes
WHERE lifetime_used_bytes = 0 AND used_bytes > 0;

CREATE TABLE IF NOT EXISTS panel_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#0ea5e9',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS panel_group_members (
    group_id UUID NOT NULL REFERENCES panel_groups(id) ON DELETE CASCADE,
    panel_id UUID NOT NULL REFERENCES panels(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, panel_id)
);
