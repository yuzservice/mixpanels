CREATE TABLE IF NOT EXISTS topup_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reseller_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    amount NUMERIC(18, 4) NOT NULL CHECK (amount > 0),
    method TEXT NOT NULL CHECK (method IN ('usdt_trc20', 'card_to_card', 'gateway')),
    reference_code TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_topup_requests_reseller ON topup_requests(reseller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_topup_requests_status ON topup_requests(status, created_at DESC);

ALTER TABLE panels
    ADD COLUMN IF NOT EXISTS latency_ms INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS uptime_pct NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
    ADD COLUMN IF NOT EXISTS cached_inbounds JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE panel_groups
    ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES accounts(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS is_recommended BOOLEAN NOT NULL DEFAULT FALSE;
