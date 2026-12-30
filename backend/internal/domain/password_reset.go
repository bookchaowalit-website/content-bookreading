package domain

import (
	"context"
	"time"
)

// PasswordResetRepository keeps the links to choose a new password, by the hash of their secret.
type PasswordResetRepository interface {
	// Create stores a link. It returns false, and stores nothing, when the user asked too often.
	Create(ctx context.Context, userID, tokenHash string, expiresAt time.Time) (bool, error)
	// Use sets the password of the link's owner and ends all their links, or returns ErrNotFound when the link is
	// unknown, used or expired.
	Use(ctx context.Context, tokenHash, passwordHash string, at time.Time) error
	// LastUsed is when the user last chose a new password this way; the zero time when never.
	LastUsed(ctx context.Context, userID string) (time.Time, error)
}

// Mailer sends one plain-text mail.
type Mailer interface {
	Send(ctx context.Context, to, subject, text string) error
}
