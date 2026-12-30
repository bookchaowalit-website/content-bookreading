-- A reader's own translation of a chapter. The text every reader sees stays in chapters.content (admin only).
CREATE TABLE IF NOT EXISTS user_translations (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chapter_id UUID NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    report JSONB,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, chapter_id)
);
CREATE INDEX IF NOT EXISTS idx_user_translations_chapter_id ON user_translations(chapter_id);
