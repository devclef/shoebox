-- Weekly review data migration (D3.1, D3.2, D3.3, D3.5)
-- Maps legacy rating, event and review data into the weekly review columns.
-- This file only updates the new review columns and inserts events.

-- D3.1 Rating to Best: a rating of 4 or 5 becomes Best.
UPDATE videos SET is_best = true WHERE rating IN (4, 5);

-- D3.2 Old event values to Events: one Event per trimmed, non-empty event
-- value, spanning the first to last day of its clips. A value whose clips
-- fall in more than one calendar year becomes one Event per year.
WITH tagged AS (
    SELECT btrim(event) AS name, local_date
    FROM videos
    WHERE event IS NOT NULL AND btrim(event) <> ''
),
per_value AS (
    SELECT name, COUNT(DISTINCT EXTRACT(YEAR FROM local_date)) AS year_count
    FROM tagged GROUP BY name
),
groups AS (
    SELECT CASE WHEN p.year_count > 1
                THEN t.name || ' (' || EXTRACT(YEAR FROM t.local_date)::int || ')'
                ELSE t.name END AS event_name,
           MIN(t.local_date) AS first_day,
           MAX(t.local_date) AS last_day
    FROM tagged t JOIN per_value p USING (name)
    GROUP BY 1
)
INSERT INTO events (id, name, first_day, last_day)
SELECT gen_random_uuid()::text, event_name, first_day, last_day FROM groups
ON CONFLICT (name) DO UPDATE
    SET first_day = LEAST(events.first_day, EXCLUDED.first_day),
        last_day  = GREATEST(events.last_day, EXCLUDED.last_day);

-- D3.3 Reviewed state: a clip that today's unreviewed filter would not
-- return becomes reviewed at its updated_at, read as UTC.
UPDATE videos v SET reviewed_at = v.updated_at AT TIME ZONE 'UTC'
WHERE v.rating IS NOT NULL
   OR v.description IS NOT NULL
   OR v.location IS NOT NULL
   OR v.event IS NOT NULL
   OR EXISTS (SELECT 1 FROM video_tags WHERE video_id = v.id)
   OR EXISTS (SELECT 1 FROM video_people WHERE video_id = v.id);

-- D3.5 Check: every clip with an old event value must fall inside its
-- migrated Event span, or the whole migration rolls back.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM videos v
        WHERE v.event IS NOT NULL AND btrim(v.event) <> ''
          AND NOT EXISTS (
              SELECT 1 FROM events e
              WHERE e.name IN (btrim(v.event),
                               btrim(v.event) || ' (' || EXTRACT(YEAR FROM v.local_date)::int || ')')
                AND v.local_date BETWEEN e.first_day AND e.last_day)
    ) THEN
        RAISE EXCEPTION 'weekly review migration: a clip is outside its migrated Event';
    END IF;
END $$;