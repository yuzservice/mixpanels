UPDATE accounts
SET email = REGEXP_REPLACE(email, '@(submix|mixpanel)\.local$', '@mixpanels.local'),
    name = REGEXP_REPLACE(name, '(SubMix|MixPanel)(?!s)', 'MixPanels')
WHERE email LIKE '%@submix.local' OR email LIKE '%@mixpanel.local';
