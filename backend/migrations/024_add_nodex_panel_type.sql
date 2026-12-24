ALTER TABLE panels DROP CONSTRAINT IF EXISTS panels_panel_type_check;
ALTER TABLE panels ADD CONSTRAINT panels_panel_type_check CHECK (panel_type IN ('3x-ui', 'marzban', 'pasarguard', 'nodex'));
