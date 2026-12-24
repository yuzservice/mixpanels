ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_telegram_id_key;
CREATE INDEX IF NOT EXISTS idx_accounts_telegram_id ON accounts(telegram_id);
