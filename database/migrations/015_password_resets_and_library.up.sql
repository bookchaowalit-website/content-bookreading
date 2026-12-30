-- Links to choose a new password. Only the SHA-256 of a link's secret is stored.
CREATE TABLE IF NOT EXISTS password_resets (
    token_hash CHAR(64) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user_id ON password_resets(user_id);

-- The library lists any novel a reader opens, also one read from its source that is not in novels. The two ways to
-- build this table (001 and init.sql) differ; this brings both to the same columns. Adds only, keeps every row.
ALTER TABLE user_library DROP CONSTRAINT IF EXISTS user_library_novel_id_fkey;
ALTER TABLE user_library ADD COLUMN IF NOT EXISTS title VARCHAR(500) NOT NULL DEFAULT '';
ALTER TABLE user_library ADD COLUMN IF NOT EXISTS author VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE user_library ADD COLUMN IF NOT EXISTS reading_progress FLOAT DEFAULT 0;
ALTER TABLE user_library ADD COLUMN IF NOT EXISTS last_chapter_read INTEGER DEFAULT 0;
ALTER TABLE user_library ADD COLUMN IF NOT EXISTS is_bookmarked BOOLEAN DEFAULT FALSE;
ALTER TABLE user_library ADD COLUMN IF NOT EXISTS saved_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE user_library ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
