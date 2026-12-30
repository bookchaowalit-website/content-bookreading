package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/bookreading/backend/internal/domain"
	"github.com/jmoiron/sqlx"
)

type PasswordResetRepository struct {
	db *sqlx.DB
}

func NewPasswordResetRepository(db *sqlx.DB) *PasswordResetRepository {
	return &PasswordResetRepository{db: db}
}

// Create allows one link in two minutes and five a day, so nobody can fill another person's mailbox.
func (r *PasswordResetRepository) Create(ctx context.Context, userID, tokenHash string, expiresAt time.Time) (bool, error) {
	// Longer than any session lives: LastUsed no longer needs these.
	if _, err := r.db.ExecContext(ctx, `DELETE FROM password_resets WHERE created_at < NOW() - INTERVAL '30 days'`); err != nil {
		return false, err
	}
	res, err := r.db.ExecContext(ctx, `
		INSERT INTO password_resets (token_hash, user_id, expires_at)
		SELECT $1, $2, $3
		WHERE NOT EXISTS (SELECT 1 FROM password_resets WHERE user_id = $2 AND created_at > NOW() - INTERVAL '2 minutes')
		  AND (SELECT count(*) FROM password_resets WHERE user_id = $2 AND created_at > NOW() - INTERVAL '1 day') < 5
	`, tokenHash, userID, expiresAt)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n == 1, err
}

func (r *PasswordResetRepository) Use(ctx context.Context, tokenHash, passwordHash string, at time.Time) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var userID string
	err = tx.GetContext(ctx, &userID, `
		UPDATE password_resets SET used_at = $2
		WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2
		RETURNING user_id
	`, tokenHash, at)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ErrNotFound
	}
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, userID, passwordHash); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE password_resets SET expires_at = $2 WHERE user_id = $1 AND used_at IS NULL`, userID, at); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *PasswordResetRepository) LastUsed(ctx context.Context, userID string) (time.Time, error) {
	var at sql.NullTime
	err := r.db.GetContext(ctx, &at, `SELECT max(used_at) FROM password_resets WHERE user_id = $1`, userID)
	return at.Time, err
}
