-- Weekly review schema (D2.1, D2.2)
-- Adds the clip-day function and the review columns on videos.
-- This file only adds; no existing migration is edited.

-- The clip's day is the date part of created_date as written, with no time
-- zone conversion. Falls back to created_at::date when created_date is NULL,
-- has no YYYY-MM-DD prefix, or holds an invalid date (D2.2).
CREATE OR REPLACE FUNCTION shoebox_clip_day(p_created_date VARCHAR, p_created_at TIMESTAMP)
RETURNS DATE LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF p_created_date ~ '^\d{4}-\d{2}-\d{2}' THEN
        RETURN substring(p_created_date FROM 1 FOR 10)::date;
    END IF;
    RETURN p_created_at::date;
EXCEPTION WHEN others THEN
    RETURN p_created_at::date;
END $$;

-- Review columns on videos (D2.1).
ALTER TABLE videos ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ NULL;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS is_best BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS discarded_at TIMESTAMPTZ NULL;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS hidden_override BOOLEAN NOT NULL DEFAULT false;

-- The clip's day, stored so every query, index and sort agrees (D2.2).
ALTER TABLE videos ADD COLUMN IF NOT EXISTS local_date DATE
    GENERATED ALWAYS AS (shoebox_clip_day(created_date, created_at)) STORED;
