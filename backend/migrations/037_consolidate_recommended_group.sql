DO $$
DECLARE
  rec_id UUID;
BEGIN
  SELECT id INTO rec_id FROM panel_groups WHERE is_recommended = TRUE ORDER BY created_at ASC LIMIT 1;
  IF rec_id IS NULL THEN
    INSERT INTO panel_groups (is_recommended, name, color, config_filters)
    VALUES (TRUE, 'گروه پیشنهادی MixPanels', '#0ea5e9', '{}'::jsonb)
    RETURNING id INTO rec_id;
  END IF;

  UPDATE sub_users SET panel_group_id = rec_id WHERE panel_group_id IS DISTINCT FROM rec_id;
  DELETE FROM panel_groups WHERE id <> rec_id;
END $$;
