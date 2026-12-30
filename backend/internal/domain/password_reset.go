package domain

import (
	"context"
	"errors"
	"time"
)

// PasswordResetRepository keeps the links to choose a new password, by the hash of their secret.
type PasswordResetRepository interface {
	// Create stores a link. It returns false, and stores nothing, when the user asked too often.
	Create(ctx context.Context, userID, tokenHash string, expiresAt time.Time) (bool, error)
	// Use sets the password of the link's owner and ends all their links, or returns ErrNotFound when the link is
	// unknown, used or expired.
	Use(ctx context.Context, tokenHash, passwordHash string, at time.Time) error
	// Drop forgets a link that could not be sent.
	Drop(ctx context.Context, tokenHash string) error
	// PasswordState is the user's password hash and whether they ever used a link; ErrNotFound when there is no such user.
	PasswordState(ctx context.Context, userID string) (hash string, reset bool, err error)
}

// ErrMailRefused means that the mail was certainly not sent; after any other error it may still arrive.
var ErrMailRefused = errors.New("mail was refused")

// Mailer sends one plain-text mail.
type Mailer interface {
	Send(ctx context.Context, to, subject, text string) error
}
