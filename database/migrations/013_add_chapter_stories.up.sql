-- What a translator must remember after a chapter: who is who, and the story so
-- far. The next chapter is translated with the notes of the closest one before it.
CREATE TABLE IF NOT EXISTS chapter_stories (
    chapter_id UUID PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
    story JSONB NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
