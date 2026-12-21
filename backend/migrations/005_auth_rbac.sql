ALTER TABLE accounts
    ADD COLUMN IF NOT EXISTS email TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE accounts SET email = 'supplier@mixpanels.local' WHERE id = '11111111-1111-1111-1111-111111111111' AND email IS NULL;
UPDATE accounts SET email = 'yuz@mixpanels.local' WHERE id = '22222222-2222-2222-2222-222222222222' AND email IS NULL;

INSERT INTO accounts (id, name, email, role, wallet_balance, negative_grace_limit, commission_rate)
VALUES ('00000000-0000-0000-0000-000000000001', 'MixPanels SuperAdmin', 'admin@mixpanels.local', 'superadmin', 0, 0, 0)
ON CONFLICT (id) DO NOTHING;
