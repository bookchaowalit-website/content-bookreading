package domain

import (
	"context"
	"time"
)

// UserTranslation is a reader's own translation of a chapter; no other reader sees it.
type UserTranslation struct {
	ChapterID string             `json:"chapter_id" db:"chapter_id"`
	Content   string             `json:"content" db:"content"`
	Report    *TranslationReport `json:"translation_report,omitempty" db:"report"`
	UpdatedAt time.Time          `json:"updated_at" db:"updated_at"`
}

type UserTranslationRepository interface {
	// Get is nil when the reader has no translation of this chapter.
	Get(ctx context.Context, userID, chapterID string) (*UserTranslation, error)
	// Save replaces the reader's earlier translation. ErrNotFound: there is no such chapter.
	Save(ctx context.Context, userID string, t UserTranslation) error
}
