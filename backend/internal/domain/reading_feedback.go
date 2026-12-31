package domain

import (
	"context"
	"time"
)

// ReadingProgress represents a user's reading progress for a novel
type ReadingProgress struct {
	ID               string    `db:"id" json:"id"`
	UserID           string    `db:"user_id" json:"user_id"`
	NovelID          string    `db:"novel_id" json:"novel_id"`
	ChapterNumber    int       `db:"chapter_number" json:"chapter_number"`
	ProgressPercentage float64 `db:"progress_percentage" json:"progress_percentage"`
	LastReadAt       time.Time `db:"last_read_at" json:"last_read_at"`
	CreatedAt        time.Time `db:"created_at" json:"created_at"`
}

// ReadingDay is one calendar day in Thailand on which the user read
type ReadingDay struct {
	Day      time.Time `db:"read_on"` // midnight UTC of that date
	Chapters int       `db:"chapters"`
}

// ReadingStats sums up the days on which the user read
type ReadingStats struct {
	StreakDays     int     `json:"streak_days"`
	ChaptersPerDay float64 `json:"chapters_per_day"`
	ChaptersRead   int     `json:"chapters_read"` // Different chapters opened, over every novel
}

// Bookmark represents a user's bookmark in a novel
type Bookmark struct {
	ID            string     `db:"id" json:"id"`
	UserID        string     `db:"user_id" json:"user_id"`
	NovelID       string     `db:"novel_id" json:"novel_id"`
	ChapterNumber int        `db:"chapter_number" json:"chapter_number"`
	Position      int        `db:"position" json:"position"`
	Note          *string    `db:"note" json:"note,omitempty"`
	CreatedAt     time.Time  `db:"created_at" json:"created_at"`
}

// TranslationFeedback represents user feedback on a translation
type TranslationFeedback struct {
	ID           string     `db:"id" json:"id"`
	UserID       *string    `db:"user_id" json:"user_id,omitempty"`
	NovelID      string     `db:"novel_id" json:"novel_id"`
	ChapterNumber int       `db:"chapter_number" json:"chapter_number"`
	Rating       int        `db:"rating" json:"rating"`
	Comment      *string    `db:"comment" json:"comment,omitempty"`
	HasErrors    bool       `db:"has_errors" json:"has_errors"`
	ErrorDetails *string    `db:"error_details" json:"error_details,omitempty"`
	CreatedAt    time.Time  `db:"created_at" json:"created_at"`
}

// ChapterQualityScore represents aggregated quality score for a chapter
type ChapterQualityScore struct {
	NovelID       string  `json:"novel_id"`
	ChapterNumber int     `json:"chapter_number"`
	AvgRating     float64 `json:"avg_rating"`
	FeedbackCount int     `json:"feedback_count"`
}

// ReadingProgressRepository defines the interface for reading progress operations
type ReadingProgressRepository interface {
	Create(ctx context.Context, progress *ReadingProgress) error
	GetByUserID(ctx context.Context, userID string) ([]ReadingProgress, error)
	GetByNovelID(ctx context.Context, userID, novelID string) (*ReadingProgress, error)
	Update(ctx context.Context, progress *ReadingProgress) error
	// Upsert keeps the place in the novel and notes the chapter as read on the day `on`
	Upsert(ctx context.Context, progress *ReadingProgress, on time.Time) error
	// ReadingDays lists the days with reading, the newest first
	ReadingDays(ctx context.Context, userID string) ([]ReadingDay, error)
	// ReadChapters lists the numbers of the chapters of a novel that the user has opened, the lowest first
	ReadChapters(ctx context.Context, userID, novelID string) ([]int, error)
	// CountReadChapters counts the chapters that ReadChapters lists, over every novel
	CountReadChapters(ctx context.Context, userID string) (int, error)
	Delete(ctx context.Context, id string) error
}

// BookmarkRepository defines the interface for bookmark operations
type BookmarkRepository interface {
	Create(ctx context.Context, bookmark *Bookmark) error
	GetByID(ctx context.Context, id string) (*Bookmark, error)
	GetByUserID(ctx context.Context, userID string) ([]Bookmark, error)
	GetByNovelID(ctx context.Context, userID, novelID string) ([]Bookmark, error)
	Delete(ctx context.Context, id string) error
}

// TranslationFeedbackRepository defines the interface for feedback operations
type TranslationFeedbackRepository interface {
	Create(ctx context.Context, feedback *TranslationFeedback) error
	GetByChapter(ctx context.Context, novelID string, chapterNumber int) ([]TranslationFeedback, error)
	GetByUserID(ctx context.Context, userID string) ([]TranslationFeedback, error)
	GetQualityScore(ctx context.Context, novelID string, chapterNumber int) (*ChapterQualityScore, error)
}
