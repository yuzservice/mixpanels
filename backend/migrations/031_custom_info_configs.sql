ALTER TABLE reseller_settings
  ADD COLUMN IF NOT EXISTS custom_info_configs JSONB NOT NULL DEFAULT '[]'::jsonb;
