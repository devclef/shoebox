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
-- Events are named day spans; clip membership is derived from local_date (D2.3).
CREATE TABLE IF NOT EXISTS events (
    id VARCHAR(36) PRIMARY KEY NOT NULL,
    name VARCHAR(300) NOT NULL UNIQUE,
    first_day DATE NOT NULL,
    last_day DATE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (first_day <= last_day)
);
CREATE INDEX IF NOT EXISTS idx_events_span ON events (first_day, last_day);

-- One optional note per day (D2.4).
CREATE TABLE IF NOT EXISTS day_notes (
    local_date DATE PRIMARY KEY NOT NULL,
    note TEXT NOT NULL CHECK (char_length(note) <= 10000),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Settings are keyed by name (D2.5). Only short_clip_seconds exists;
-- the insert keeps a rerun from overwriting a changed value.
CREATE TABLE IF NOT EXISTS settings (
    key VARCHAR(100) PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO settings (key, value) VALUES ('short_clip_seconds', '3')
ON CONFLICT (key) DO NOTHING;
-- Review queue and Best indexes (D3).
CREATE INDEX IF NOT EXISTS idx_videos_local_date ON videos (local_date);
CREATE INDEX IF NOT EXISTS idx_videos_review_queue ON videos (local_date)
    WHERE reviewed_at IS NULL AND discarded_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_videos_best ON videos (local_date) WHERE is_best;
