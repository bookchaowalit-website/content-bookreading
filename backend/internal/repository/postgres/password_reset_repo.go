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
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()
	if err := lockUser(ctx, tx, userID); err != nil {
		return false, err
	}
	// Longer than any session lives: PasswordState no longer needs these.
	if _, err := tx.ExecContext(ctx, `DELETE FROM password_resets WHERE user_id = $1 AND created_at < NOW() - INTERVAL '30 days'`, userID); err != nil {
		return false, err
	}
	res, err := tx.ExecContext(ctx, `
		INSERT INTO password_resets (token_hash, user_id, expires_at)
		SELECT $1, $2, $3
		WHERE NOT EXISTS (SELECT 1 FROM password_resets WHERE user_id = $2 AND created_at > NOW() - INTERVAL '2 minutes')
		  AND (SELECT count(*) FROM password_resets WHERE user_id = $2 AND created_at > NOW() - INTERVAL '1 day') < 5
	`, tokenHash, userID, expiresAt)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n == 1, tx.Commit()
}

func (r *PasswordResetRepository) Use(ctx context.Context, tokenHash, passwordHash string, at time.Time) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var userID string
	err = tx.GetContext(ctx, &userID, `SELECT user_id FROM password_resets WHERE token_hash = $1`, tokenHash)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ErrNotFound
	}
	if err != nil {
		return err
	}
	if err := lockUser(ctx, tx, userID); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE password_resets SET used_at = $2 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2
	`, tokenHash, at)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return errors.Join(err, domain.ErrNotFound)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, userID, passwordHash); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE password_resets SET expires_at = created_at WHERE user_id = $1 AND used_at IS NULL`, userID); err != nil {
		return err
	}
	return tx.Commit()
}

// lockUser makes everything about one user's links happen one after another.
func lockUser(ctx context.Context, tx *sqlx.Tx, userID string) error {
	var id string
	err := tx.GetContext(ctx, &id, `SELECT id FROM users WHERE id = $1 FOR UPDATE`, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ErrNotFound
	}
	return err
}

func (r *PasswordResetRepository) Drop(ctx context.Context, tokenHash string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM password_resets WHERE token_hash = $1 AND used_at IS NULL`, tokenHash)
	return err
}

func (r *PasswordResetRepository) PasswordState(ctx context.Context, userID string) (hash string, reset bool, err error) {
	err = r.db.QueryRowContext(ctx, `
		SELECT password_hash, EXISTS (SELECT 1 FROM password_resets WHERE user_id = users.id AND used_at IS NOT NULL)
		FROM users WHERE id = $1
	`, userID).Scan(&hash, &reset)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, domain.ErrNotFound
	}
	return hash, reset, err
}
