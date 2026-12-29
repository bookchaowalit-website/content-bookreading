-- How the saved translation of a chapter was made and what the checks found.
-- Its own table, so a backend from before it keeps working. A report counts
-- only while content_md5 is the md5 of chapters.content: a text that was
-- replaced another way has no report instead of a wrong one.
CREATE TABLE IF NOT EXISTS chapter_translation_reports (
    chapter_id UUID PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
    content_md5 CHAR(32) NOT NULL,
    report JSONB NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
