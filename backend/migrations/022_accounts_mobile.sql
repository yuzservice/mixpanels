ALTER TABLE accounts ADD COLUMN IF NOT EXISTS mobile TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_mobile_unique ON accounts (mobile) WHERE mobile <> '';
