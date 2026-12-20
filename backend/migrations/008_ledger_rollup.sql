ALTER TABLE wallet_ledger
    ADD COLUMN IF NOT EXISTS rollup_key TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_ledger_rollup
    ON wallet_ledger(account_id, rollup_key)
    WHERE rollup_key <> '';
