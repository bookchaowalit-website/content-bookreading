package domain

import (
	"context"
)

type NovelUseCase interface {
	CreateNovel(ctx context.Context, novel *Novel) error
	GetNovel(ctx context.Context, id string) (*Novel, error)
	ListNovels(ctx context.Context, limit, offset int, status string) ([]*Novel, int, error)
	ScrapeNovel(ctx context.Context, url, sourceLang, targetLang, novelID string) (string, int, error)
}

type ChapterUseCase interface {
	GetChapter(ctx context.Context, id string) (*Chapter, error)
	GetChapterByNumber(ctx context.Context, novelID string, chapterNumber int) (*Chapter, error)
	ListChapters(ctx context.Context, novelID string, limit, offset int) ([]*Chapter, int, error)
	// ListChaptersAround is the page that has this chapter number, and where that page starts. Chapter numbers
	// can have gaps, so the number alone does not say which page it is on.
	ListChaptersAround(ctx context.Context, novelID string, limit, chapterNumber int) (chapters []*Chapter, total, offset int, err error)
	TranslateChapter(ctx context.Context, chapterID, targetLang string, useContext bool) (*Chapter, error)
	SaveChapter(ctx context.Context, novelID string, chapter *ScrapedChapter) error
	SaveTranslatedContent(ctx context.Context, chapterID, translatedText, targetLang string, report *TranslationReport) error
	UpdateChapter(ctx context.Context, chapter *Chapter) error
	SaveStory(ctx context.Context, chapterID string, story Story) error
	StoryBefore(ctx context.Context, novelID string, chapterNumber int) (*ChapterStory, error)
}

type TerminologyUseCase interface {
	GetTerminology(ctx context.Context, novelID string) ([]*Terminology, error)
	AddTerminology(ctx context.Context, term *Terminology) error
	// SaveNovelTerms adds terms to the novel's glossary and returns the whole glossary. Terms a person entered
	// replace what is there; suggested ones (found by the AI) never change a term the novel already has.
	SaveNovelTerms(ctx context.Context, novelID string, terms []*Terminology, suggested bool) ([]*Terminology, error)
	DeleteTerminology(ctx context.Context, id string) error
	UpdateTerminology(ctx context.Context, term *Terminology) error
}
