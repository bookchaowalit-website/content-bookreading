package domain

import (
	"context"
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"time"
)

// The states of a queue, and why it is paused besides the codes ai-service gives for a failure (llm_models.failure_code).
const (
	QueueRunning = "running"
	QueuePaused  = "paused"
	QueueDone    = "done"

	QueueReasonAsked  = "ASKED"
	QueueReasonBudget = "TOKEN_LIMIT"
	QueueReasonNoKey  = "API_KEY_MISSING"
	QueueReasonAdmin  = "NOT_ADMIN"
	QueueReasonServer = "SERVER_ERROR"
	QueueReasonNoText = "CONTENT_EMPTY"
	QueueReasonAnswer = "INCOMPLETE_ANSWER"
)

// QueueOptions are what the reader page sends along with a chapter it translates itself.
type QueueOptions struct {
	NovelTitle   string `json:"novel_title"`
	NovelTitleTh string `json:"novel_title_th"`
	Author       string `json:"author"`
	Genre        string `json:"genre"`
	Tone         string `json:"tone"`
	PronounStyle string `json:"pronoun_style"`
	Provider     string `json:"provider"`
}

// Value stores the options as JSON.
func (o QueueOptions) Value() (driver.Value, error) {
	b, err := json.Marshal(o)
	return string(b), err
}

// Scan reads the JSON column.
func (o *QueueOptions) Scan(src any) error {
	b, ok := src.([]byte)
	if !ok {
		return fmt.Errorf("queue options: unexpected type %T", src)
	}
	return json.Unmarshal(b, o)
}

// TranslationQueue translates every chapter of a novel from FromChapter on that has no translation yet.
type TranslationQueue struct {
	NovelID     string       `json:"novel_id" db:"novel_id"`
	UserID      string       `json:"-" db:"user_id"`
	FromChapter int          `json:"from_chapter" db:"from_chapter"`
	Status      string       `json:"status" db:"status"`
	Reason      string       `json:"reason" db:"reason"`
	Options     QueueOptions `json:"-" db:"options"`
	Translated  int          `json:"translated" db:"translated"`
	TokensUsed  int64        `json:"tokens_used" db:"tokens_used"`
	MaxTokens   int64        `json:"max_tokens" db:"max_tokens"`
	Failures    int          `json:"failures" db:"failures"` // in a row, at the same chapter
	LeaseUntil  *time.Time   `json:"-" db:"lease_until"`     // nobody else works on it until then
	NextTryAt   *time.Time   `json:"-" db:"next_try_at"`     // the wait after a failure
	UpdatedAt   time.Time    `json:"updated_at" db:"updated_at"`
}

// QueueStep is what one try at a chapter did.
type QueueStep struct {
	Translated bool
	Tokens     int
	Status     string // the new status, unless the queue was paused meanwhile
	Reason     string
	Wait       time.Duration // before the next try
}

type TranslationQueueRepository interface {
	// Get is nil when the novel never had a queue.
	Get(ctx context.Context, novelID string) (*TranslationQueue, error)
	// Start makes the queue run. One with the same first chapter goes on counting; allowance is added to what it used.
	Start(ctx context.Context, q TranslationQueue, allowance int64) error
	Pause(ctx context.Context, novelID string) error
	// Claim takes a running queue nobody works on; nil when there is none.
	Claim(ctx context.Context, lease time.Duration) (*TranslationQueue, error)
	// Finish adds a step to the queue and gives it back.
	Finish(ctx context.Context, novelID string, step QueueStep) error
	// Next is the first chapter without a translation, nil when there is none, and how many there are.
	Next(ctx context.Context, novelID string, from int) (*Chapter, int, error)
	SaveOriginal(ctx context.Context, chapterID, text string, letters int) error
}
