-- The app reads these columns; database/init.sql has had them from the start,
-- the table of migration 002 did not.
ALTER TABLE terminology ADD COLUMN IF NOT EXISTS term VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE terminology ADD COLUMN IF NOT EXISTS is_auto_generated BOOLEAN DEFAULT FALSE;
ALTER TABLE terminology ADD COLUMN IF NOT EXISTS confidence_score DOUBLE PRECISION DEFAULT 0;
