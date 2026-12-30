package domain

import (
	"context"
)

// User-related repositories
type UserRepository interface {
	Create(ctx context.Context, user *User) error
	GetByID(ctx context.Context, id string) (*User, error)
	GetByEmail(ctx context.Context, email string) (*User, error)
	// GetByStripeSubscriptionID returns (nil, nil) when no user owns the subscription.
	GetByStripeSubscriptionID(ctx context.Context, subscriptionID string) (*User, error)
	Update(ctx context.Context, user *User) error
	// Delete returns ErrNotFound, and deletes nothing, while a paid plan is running.
	Delete(ctx context.Context, id string) error
}

type UserLibraryRepository interface {
	AddToLibrary(ctx context.Context, userID string, novel LibraryNovel) error
	RemoveFromLibrary(ctx context.Context, userID, novelID string) error
	ClearLibrary(ctx context.Context, userID string) error
	GetUserLibrary(ctx context.Context, userID string) ([]UserLibrary, error)
	UpdateProgress(ctx context.Context, userID, novelID string, progress float64, lastChapter int) error
	GetByUserAndNovel(ctx context.Context, userID, novelID string) (*UserLibrary, error)
}

type UserTerminologyRepository interface {
	Create(ctx context.Context, term *UserTerminology) error
	GetByUserID(ctx context.Context, userID string) ([]UserTerminology, error)
	Update(ctx context.Context, term *UserTerminology) error
	// Delete removes the term only when userID owns it; ErrNotFound otherwise.
	Delete(ctx context.Context, userID, id string) error
}

// Novel-related repositories
type NovelRepository interface {
	Create(ctx context.Context, novel *Novel) error
	GetByID(ctx context.Context, id string) (*Novel, error)
	List(ctx context.Context, limit, offset int, status string) ([]*Novel, int, error)
	Update(ctx context.Context, novel *Novel) error
}

type ChapterRepository interface {
	Create(ctx context.Context, chapter *Chapter) error
	GetByID(ctx context.Context, id string) (*Chapter, error)
	ListByNovelID(ctx context.Context, novelID string, limit, offset int) ([]*Chapter, int, error)
	// CountBefore is how many chapters come before this number; past the end, before the last chapter.
	CountBefore(ctx context.Context, novelID string, chapterNumber int) (int, error)
	Update(ctx context.Context, chapter *Chapter) error
	// SaveTranslation replaces the translated text and its report (nil: none is known).
	SaveTranslation(ctx context.Context, chapterID, text string, report *TranslationReport) error
	GetByNovelIDAndNumber(ctx context.Context, novelID string, chapterNumber int) (*Chapter, error)
	// SaveStory returns ErrNotFound when there is no such chapter.
	SaveStory(ctx context.Context, chapterID string, story Story) error
	// StoryBefore is the story of the closest chapter before this one that has it, or nil.
	StoryBefore(ctx context.Context, novelID string, chapterNumber int) (*ChapterStory, error)
}

type TerminologyRepository interface {
	// Save stores all the terms or none. A term the novel already has is replaced, or kept as it is when replace is false.
	Save(ctx context.Context, terms []*Terminology, replace bool) error
	GetByNovelID(ctx context.Context, novelID string) ([]*Terminology, error)
	Update(ctx context.Context, term *Terminology) error
	GetByID(ctx context.Context, id string) (*Terminology, error)
	// Delete returns ErrNotFound when there is no such term.
	Delete(ctx context.Context, id string) error
}

type TranslationHistoryRepository interface {
	Create(ctx context.Context, history *TranslationHistory) error
	GetByChapterID(ctx context.Context, chapterID string) ([]*TranslationHistory, error)
	GetLatestByChapterID(ctx context.Context, chapterID string) (*TranslationHistory, error)
	GetCachedTranslation(ctx context.Context, chapterID string, sourceHash string) (*TranslationHistory, error)
	ListByNovelID(ctx context.Context, novelID string, limit, offset int) ([]*TranslationHistory, int, error)
}
