package postgres

import (
	"context"
	"database/sql"
	"errors"

	"github.com/bookreading/backend/internal/domain"
	"github.com/jmoiron/sqlx"
)

type userTranslationRepository struct {
	db *sqlx.DB
}

func NewUserTranslationRepository(db *sqlx.DB) domain.UserTranslationRepository {
	return &userTranslationRepository{db: db}
}

func (r *userTranslationRepository) Get(ctx context.Context, userID, chapterID string) (*domain.UserTranslation, error) {
	t := &domain.UserTranslation{}
	err := r.db.GetContext(ctx, t, `
		SELECT chapter_id, content, report, updated_at FROM user_translations
		WHERE user_id = $1 AND chapter_id::text = $2
	`, userID, chapterID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return t, nil
}

func (r *userTranslationRepository) Save(ctx context.Context, userID string, t domain.UserTranslation) error {
	result, err := r.db.ExecContext(ctx, `
		INSERT INTO user_translations (user_id, chapter_id, content, report)
		SELECT $1, id, $3, $4::jsonb FROM chapters WHERE id::text = $2
		ON CONFLICT (user_id, chapter_id) DO UPDATE
		SET content = EXCLUDED.content, report = EXCLUDED.report, updated_at = NOW()
	`, userID, t.ChapterID, t.Content, t.Report)
	if err != nil {
		return err
	}
	saved, err := result.RowsAffected()
	if err == nil && saved == 0 {
		return domain.ErrNotFound
	}
	return err
}
