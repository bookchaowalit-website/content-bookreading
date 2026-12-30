package usecase

import (
	"context"
	"testing"

	"github.com/bookreading/backend/internal/domain"
)

type savingChapterRepo struct {
	domain.ChapterRepository
	text   string
	report *domain.TranslationReport
}

func (r *savingChapterRepo) GetByID(_ context.Context, id string) (*domain.Chapter, error) {
	return &domain.Chapter{ID: id, OriginalContent: "少年"}, nil
}

func (r *savingChapterRepo) SaveTranslation(_ context.Context, _, text string, report *domain.TranslationReport) error {
	r.text, r.report = text, report
	return nil
}

type recordingHistoryRepo struct {
	domain.TranslationHistoryRepository
	last *domain.TranslationHistory
}

func (r *recordingHistoryRepo) Create(_ context.Context, history *domain.TranslationHistory) error {
	r.last = history
	return nil
}

// The cached translation is the newest history entry: without one, a refined
// chapter kept answering with the text from before.
func TestSavedTranslationIsAlsoTheCachedOne(t *testing.T) {
	chapters, history := &savingChapterRepo{}, &recordingHistoryRepo{}
	uc := NewChapterUseCase(chapters, nil, history, nil)
	report := &domain.TranslationReport{ModelUsed: "m", TokensUsed: 7}
	if err := uc.SaveTranslatedContent(context.Background(), "c1", "ใหม่", "th", report); err != nil {
		t.Fatal(err)
	}
	if chapters.text != "ใหม่" || chapters.report != report {
		t.Fatalf("saved %q %+v", chapters.text, chapters.report)
	}
	if h := history.last; h == nil || h.TranslatedText != "ใหม่" || h.SourceText != "少年" || h.ModelUsed != "m" || h.TokensUsed != 7 {
		t.Fatalf("history: %+v", history.last)
	}
}
