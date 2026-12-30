package usecase

import (
	"context"
	"fmt"
	"log"

	"github.com/bookreading/backend/internal/domain"
	"github.com/bookreading/backend/internal/infrastructure/aiservice"
	"github.com/google/uuid"
)

type chapterUseCase struct {
	chapterRepo         domain.ChapterRepository
	terminologyRepo     domain.TerminologyRepository
	translationHistRepo domain.TranslationHistoryRepository
	aiClient            aiservice.AIServiceClient
}

func NewChapterUseCase(
	chapterRepo domain.ChapterRepository,
	terminologyRepo domain.TerminologyRepository,
	translationHistRepo domain.TranslationHistoryRepository,
	aiClient aiservice.AIServiceClient,
) domain.ChapterUseCase {
	return &chapterUseCase{
		chapterRepo:         chapterRepo,
		terminologyRepo:     terminologyRepo,
		translationHistRepo: translationHistRepo,
		aiClient:            aiClient,
	}
}

func (uc *chapterUseCase) GetChapter(ctx context.Context, id string) (*domain.Chapter, error) {
	return uc.chapterRepo.GetByID(ctx, id)
}

func (uc *chapterUseCase) GetChapterByNumber(ctx context.Context, novelID string, chapterNumber int) (*domain.Chapter, error) {
	return uc.chapterRepo.GetByNovelIDAndNumber(ctx, novelID, chapterNumber)
}

func (uc *chapterUseCase) ListChapters(ctx context.Context, novelID string, limit, offset int) ([]*domain.Chapter, int, error) {
	limit, offset = domain.NormalizePage(limit, offset, 50)
	return uc.chapterRepo.ListByNovelID(ctx, novelID, limit, offset)
}

func (uc *chapterUseCase) ListChaptersAround(ctx context.Context, novelID string, limit, chapterNumber int) ([]*domain.Chapter, int, int, error) {
	before, err := uc.chapterRepo.CountBefore(ctx, novelID, chapterNumber)
	if err != nil {
		return nil, 0, 0, err
	}
	limit, _ = domain.NormalizePage(limit, 0, 50)
	offset := before / limit * limit
	chapters, total, err := uc.chapterRepo.ListByNovelID(ctx, novelID, limit, offset)
	return chapters, total, offset, err
}

func (uc *chapterUseCase) SaveTranslatedContent(ctx context.Context, chapterID, translatedText, targetLang string, report *domain.TranslationReport) error {
	chapter, err := uc.chapterRepo.GetByID(ctx, chapterID)
	if err != nil {
		return err
	}
	if chapter == nil {
		return fmt.Errorf("chapter not found")
	}
	if err := uc.chapterRepo.SaveTranslation(ctx, chapterID, translatedText, report); err != nil {
		return err
	}

	// /api/translations/cached answers with the newest history entry, so the saved text must be in it.
	history := &domain.TranslationHistory{
		ID:             uuid.New().String(),
		ChapterID:      chapterID,
		SourceText:     chapter.OriginalContent,
		TranslatedText: translatedText,
		SourceLang:     "zh",
		TargetLang:     targetLang,
	}
	if report != nil {
		history.ModelUsed = report.ModelUsed
		history.TokensUsed = report.TokensUsed
	}
	if err := uc.translationHistRepo.Create(ctx, history); err != nil {
		log.Printf("[WARN] failed to save translation history for chapter %s: %v", chapterID, err)
	}
	return nil
}

func (uc *chapterUseCase) SaveStory(ctx context.Context, chapterID string, story domain.Story) error {
	return uc.chapterRepo.SaveStory(ctx, chapterID, story)
}

func (uc *chapterUseCase) StoryBefore(ctx context.Context, novelID string, chapterNumber int) (*domain.ChapterStory, error) {
	return uc.chapterRepo.StoryBefore(ctx, novelID, chapterNumber)
}

func (uc *chapterUseCase) UpdateChapter(ctx context.Context, chapter *domain.Chapter) error {
	return uc.chapterRepo.Update(ctx, chapter)
}

func (uc *chapterUseCase) TranslateChapter(ctx context.Context, chapterID, targetLang string, useContext bool) (*domain.Chapter, error) {
	// Get chapter
	chapter, err := uc.chapterRepo.GetByID(ctx, chapterID)
	if err != nil {
		return nil, err
	}
	if chapter == nil {
		return nil, fmt.Errorf("chapter not found")
	}

	// If already translated, return cached result
	if chapter.IsTranslated && chapter.Content != "" {
		return chapter, nil
	}

	// Get terminology for context
	terms, err := uc.terminologyRepo.GetByNovelID(ctx, chapter.NovelID)
	if err != nil {
		return nil, err
	}

	// Build terminology list for AI
	termList := make([]aiservice.Term, 0, len(terms))
	for _, term := range terms {
		termList = append(termList, aiservice.Term{
			Original:    term.OriginalTerm,
			Translation: term.Translation,
		})
	}

	// Get translation history for context if requested
	var translationContext []aiservice.TranslationContext
	if useContext {
		// Get previous chapters' translations for context
		prevChapters, _, err := uc.chapterRepo.ListByNovelID(ctx, chapter.NovelID, int(chapter.ChapterNumber)-1, 0)
		if err == nil {
			for _, prevCh := range prevChapters {
				if prevCh.IsTranslated && prevCh.OriginalContent != "" {
					translationContext = append(translationContext, aiservice.TranslationContext{
						ChapterID:      prevCh.ID,
						SourceText:     prevCh.OriginalContent[:min(len(prevCh.OriginalContent), 1000)],
						TranslatedText: prevCh.Content[:min(len(prevCh.Content), 1000)],
					})
				}
			}
		}
	}

	// Call AI translation service
	translateReq := &aiservice.TranslateRequest{
		Text:               chapter.OriginalContent,
		SourceLang:         "zh", // Assuming Chinese source
		TargetLang:         targetLang,
		Terminology:        termList,
		TranslationContext: translationContext,
	}

	translateResp, err := uc.aiClient.TranslateContent(ctx, translateReq)
	if err != nil {
		return nil, fmt.Errorf("translation failed: %w", err)
	}

	// Update chapter with translation
	chapter.Content = translateResp.TranslatedText
	chapter.IsTranslated = true
	err = uc.chapterRepo.Update(ctx, chapter)
	if err != nil {
		return nil, err
	}

	// Save translation history
	history := &domain.TranslationHistory{
		ID:             uuid.New().String(),
		ChapterID:      chapter.ID,
		SourceText:     chapter.OriginalContent,
		TranslatedText: translateResp.TranslatedText,
		SourceLang:     "zh",
		TargetLang:     targetLang,
		ModelUsed:      translateResp.ModelUsed,
		TokensUsed:     translateResp.TokensUsed,
	}
	if err := uc.translationHistRepo.Create(ctx, history); err != nil {
		log.Printf("[WARN] failed to save translation history for chapter %s: %v", chapter.ID, err)
	}

	return chapter, nil
}

// SaveChapter saves a chapter to the database (used by auto-update)
func (uc *chapterUseCase) SaveChapter(ctx context.Context, novelID string, chapter *domain.ScrapedChapter) error {
	// Check if chapter already exists
	existing, _ := uc.chapterRepo.GetByNovelIDAndNumber(ctx, novelID, chapter.ChapterNumber)
	if existing != nil {
		return nil // Chapter already exists, skip
	}

	newChapter := &domain.Chapter{
		ID:                uuid.New().String(),
		NovelID:           novelID,
		ChapterNumber:     chapter.ChapterNumber,
		Title:             chapter.Title,
		OriginalTitle:     chapter.OriginalTitle,
		URL:               chapter.URL,
		Content:           chapter.Content,
		TranslatedContent: "",
	}

	return uc.chapterRepo.Create(ctx, newChapter)
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
