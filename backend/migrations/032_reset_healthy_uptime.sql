UPDATE panels
SET uptime_pct = 100.00
WHERE is_active = TRUE
  AND (quality_status = 'healthy' OR COALESCE(last_error, '') = '');
