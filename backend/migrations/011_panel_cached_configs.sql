ALTER TABLE panels
    ADD COLUMN IF NOT EXISTS cached_configs JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE panels SET latency_ms = 0;
