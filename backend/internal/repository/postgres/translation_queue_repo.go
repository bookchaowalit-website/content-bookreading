package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/bookreading/backend/internal/domain"
	"github.com/jmoiron/sqlx"
)

type translationQueueRepository struct {
	db *sqlx.DB
}

func NewTranslationQueueRepository(db *sqlx.DB) domain.TranslationQueueRepository {
	return &translationQueueRepository{db: db}
}

func (r *translationQueueRepository) one(ctx context.Context, query string, args ...any) (*domain.TranslationQueue, error) {
	q := &domain.TranslationQueue{}
	err := r.db.GetContext(ctx, q, query, args...)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return q, nil
}

func (r *translationQueueRepository) Get(ctx context.Context, novelID string) (*domain.TranslationQueue, error) {
	return r.one(ctx, `SELECT * FROM translation_queues WHERE novel_id = $1`, novelID)
}

// The lease stays as it is: whoever is at a chapter finishes it, and nobody starts beside them.
func (r *translationQueueRepository) Start(ctx context.Context, q domain.TranslationQueue, allowance int64) error {
	_, err := r.db.ExecContext(ctx, `
		INSERT INTO translation_queues AS old (novel_id, user_id, from_chapter, status, options, max_tokens)
		VALUES ($1, $2, $3, 'running', $4::jsonb, $5)
		ON CONFLICT (novel_id) DO UPDATE SET
			user_id = EXCLUDED.user_id, from_chapter = EXCLUDED.from_chapter, status = 'running', reason = '',
			options = EXCLUDED.options, failures = 0, next_try_at = NULL, updated_at = NOW(),
			translated = CASE WHEN old.from_chapter = EXCLUDED.from_chapter THEN old.translated ELSE 0 END,
			tokens_used = CASE WHEN old.from_chapter = EXCLUDED.from_chapter THEN old.tokens_used ELSE 0 END,
			max_tokens = EXCLUDED.max_tokens + CASE WHEN old.from_chapter = EXCLUDED.from_chapter THEN old.tokens_used ELSE 0 END
	`, q.NovelID, q.UserID, q.FromChapter, q.Options, allowance)
	return err
}

func (r *translationQueueRepository) Pause(ctx context.Context, novelID string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE translation_queues SET status = 'paused', reason = $2, updated_at = NOW()
		WHERE novel_id = $1 AND status = 'running'
	`, novelID, domain.QueueReasonAsked)
	return err
}

func (r *translationQueueRepository) Claim(ctx context.Context, lease time.Duration) (*domain.TranslationQueue, error) {
	return r.one(ctx, `
		UPDATE translation_queues SET lease_until = NOW() + make_interval(secs => $1)
		WHERE novel_id = (
			SELECT novel_id FROM translation_queues
			WHERE status = 'running' AND (lease_until IS NULL OR lease_until <= NOW())
				AND (next_try_at IS NULL OR next_try_at <= NOW())
			ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED
		)
		RETURNING *
	`, lease.Seconds())
}

func (r *translationQueueRepository) Finish(ctx context.Context, novelID string, step domain.QueueStep) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE translation_queues SET
			translated = translated + CASE WHEN $2::boolean THEN 1 ELSE 0 END,
			tokens_used = tokens_used + $3,
			failures = CASE WHEN $2::boolean THEN 0 WHEN $5::text = '' THEN failures ELSE failures + 1 END,
			reason = CASE WHEN status = 'running' THEN $5::text ELSE reason END,
			status = CASE WHEN status = 'running' THEN $4::text ELSE status END,
			lease_until = NULL,
			next_try_at = NOW() + make_interval(secs => $6),
			updated_at = NOW()
		WHERE novel_id = $1
	`, novelID, step.Translated, step.Tokens, step.Status, step.Reason, step.Wait.Seconds())
	return err
}

func (r *translationQueueRepository) Next(ctx context.Context, novelID string, from int) (*domain.Chapter, int, error) {
	const waiting = ` WHERE c.novel_id = $1 AND c.chapter_number >= $2 AND NOT c.is_translated`
	var left int
	if err := r.db.GetContext(ctx, &left, `SELECT COUNT(*) FROM chapters c`+waiting, novelID, from); err != nil || left == 0 {
		return nil, 0, err
	}
	chapter := &domain.Chapter{}
	err := r.db.GetContext(ctx, chapter, selectChapter+waiting+` ORDER BY c.chapter_number LIMIT 1`, novelID, from)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, 0, nil
	}
	if err != nil {
		return nil, 0, err
	}
	return chapter, left, nil
}

func (r *translationQueueRepository) SaveOriginal(ctx context.Context, chapterID, text string, letters int) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE chapters SET original_content = $2, word_count = $3, is_scraped = TRUE WHERE id = $1
	`, chapterID, text, letters)
	return err
}
