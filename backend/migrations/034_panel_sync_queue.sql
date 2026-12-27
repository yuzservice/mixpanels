CREATE TABLE IF NOT EXISTS panel_sync_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sub_user_id UUID REFERENCES sub_users(id) ON DELETE SET NULL,
    panel_id UUID NOT NULL REFERENCES panels(id) ON DELETE CASCADE,
    remote_user_id TEXT NOT NULL DEFAULT '',
    inbound_id INT NOT NULL DEFAULT 0,
    username TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_panel_sync_queue_pending
    ON panel_sync_queue (status, next_retry_at)
    WHERE status IN ('pending', 'failed');

CREATE INDEX IF NOT EXISTS idx_panel_sync_queue_panel_user
    ON panel_sync_queue (panel_id, sub_user_id, action)
    WHERE status = 'pending';
