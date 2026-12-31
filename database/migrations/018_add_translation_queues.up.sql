-- Chapters of a novel that the server translates one after another, on the AI key of the admin who asked for it.
CREATE TABLE IF NOT EXISTS translation_queues (
    novel_id VARCHAR(100) PRIMARY KEY REFERENCES novels(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    from_chapter INTEGER NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('running', 'paused', 'done')),
    reason VARCHAR(50) NOT NULL DEFAULT '',
    options JSONB NOT NULL,
    translated INTEGER NOT NULL DEFAULT 0,
    tokens_used BIGINT NOT NULL DEFAULT 0,
    max_tokens BIGINT NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    lease_until TIMESTAMP WITH TIME ZONE,
    next_try_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
