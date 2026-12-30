-- Which chapters a reader read on which day (days of Thailand). reading_progress keeps only the last place in each novel.
CREATE TABLE IF NOT EXISTS reading_days (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_on DATE NOT NULL,
    novel_id VARCHAR(100) NOT NULL,
    chapter_number INTEGER NOT NULL,
    PRIMARY KEY (user_id, read_on, novel_id, chapter_number)
);
-- The one day already known for each novel. last_read_at is UTC without a zone.
INSERT INTO reading_days (user_id, read_on, novel_id, chapter_number)
SELECT user_id, (last_read_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Bangkok')::date, novel_id, COALESCE(chapter_number, 0)
FROM reading_progress WHERE last_read_at IS NOT NULL
ON CONFLICT DO NOTHING;
