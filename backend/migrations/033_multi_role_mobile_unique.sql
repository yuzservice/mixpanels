DROP INDEX IF EXISTS idx_accounts_mobile_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_mobile_role_unique ON accounts (mobile, role) WHERE mobile <> '';
