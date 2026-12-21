UPDATE accounts
SET email = REPLACE(email, '@submix.local', '@mixpanel.local'),
    name = REPLACE(name, 'SubMix', 'MixPanel')
WHERE email LIKE '%@submix.local';
