package usecase

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/bookreading/backend/internal/domain"
	"github.com/bookreading/backend/internal/infrastructure/aiservice"
)

const (
	// A chapter took 106,000 tokens on average and 155,000 at most (23 chapters, 2026-12-31).
	tokensPerChapter = 130_000
	queueLease       = 20 * time.Minute // longer than every call for one chapter together
	queueIdle        = 10 * time.Second
	queueMaxFailures = 5
	knownTermsLimit  = 500
)

var (
	// ErrNoAPIKey means the account has no key to translate with.
	ErrNoAPIKey = errors.New("no AI key in the account")
	// ErrNothingToTranslate means every chapter asked for has a translation.
	ErrNothingToTranslate = errors.New("nothing to translate")

	notLetters = regexp.MustCompile(`[^\p{L}\p{N}]`)
	// Trying again does not help until a person does something.
	needsPerson = map[string]bool{
		"API_KEY_MISSING": true, "API_KEY_INVALID": true, "API_KEY_EXPIRED": true, "QUOTA_EXCEEDED": true,
	}
)

// TranslateAhead translates the chapters of a novel one after another, the way the reader page does
// (frontend/src/app/app/reader/page.tsx, lib/glossary.ts, lib/story.ts): each chapter builds on the names and the
// story of the one before, so there is never more than one at a time.
type TranslateAhead struct {
	queues   domain.TranslationQueueRepository
	chapters domain.ChapterUseCase
	terms    domain.TerminologyUseCase
	users    domain.UserRepository
	keys     func(ctx context.Context, userID string) (map[string]string, error)
	ai       aiservice.AIServiceClient
}

func NewTranslateAhead(queues domain.TranslationQueueRepository, chapters domain.ChapterUseCase, terms domain.TerminologyUseCase,
	users domain.UserRepository, keys func(context.Context, string) (map[string]string, error), ai aiservice.AIServiceClient) *TranslateAhead {
	return &TranslateAhead{queues: queues, chapters: chapters, terms: terms, users: users, keys: keys, ai: ai}
}

// QueueState is a novel's queue (nil when it never had one) and what is left to translate.
type QueueState struct {
	Queue       *domain.TranslationQueue `json:"queue"`
	NextChapter int                      `json:"next_chapter"` // 0 when nothing is left
	Remaining   int                      `json:"remaining"`
	Allowance   int64                    `json:"allowance"` // the most tokens a start now may use
}

// State tells about the queue; from counts when it is not running.
func (t *TranslateAhead) State(ctx context.Context, novelID string, from int) (*QueueState, error) {
	queue, err := t.queues.Get(ctx, novelID)
	if err != nil {
		return nil, err
	}
	if queue != nil && queue.Status == domain.QueueRunning {
		from = queue.FromChapter
	}
	next, left, err := t.queues.Next(ctx, novelID, from)
	if err != nil {
		return nil, err
	}
	state := &QueueState{Queue: queue, Remaining: left, Allowance: int64(left) * tokensPerChapter}
	if next != nil {
		state.NextChapter = next.ChapterNumber
	}
	return state, nil
}

// Start queues every chapter from a number on that has no translation.
func (t *TranslateAhead) Start(ctx context.Context, q domain.TranslationQueue) error {
	keys, err := t.keys(ctx, q.UserID)
	if err != nil {
		return err
	}
	if keys[q.Options.Provider] == "" {
		return ErrNoAPIKey
	}
	_, left, err := t.queues.Next(ctx, q.NovelID, q.FromChapter)
	if err != nil {
		return err
	}
	if left == 0 {
		return ErrNothingToTranslate
	}
	return t.queues.Start(ctx, q, int64(left)*tokensPerChapter)
}

// Pause stops after the chapter that is being translated.
func (t *TranslateAhead) Pause(ctx context.Context, novelID string) error {
	return t.queues.Pause(ctx, novelID)
}

// Run works on the queues until ctx ends.
func (t *TranslateAhead) Run(ctx context.Context) {
	for ctx.Err() == nil {
		if t.step(ctx) {
			continue
		}
		select {
		case <-ctx.Done():
		case <-time.After(queueIdle):
		}
	}
}

// step translates one chapter of one queue; false when there was nothing to do.
func (t *TranslateAhead) step(ctx context.Context) bool {
	queue, err := t.queues.Claim(ctx, queueLease)
	if err != nil {
		if ctx.Err() == nil {
			log.Printf("[WARN] translate ahead: %v", err)
		}
		return false
	}
	if queue == nil {
		return false
	}
	work, cancel := context.WithTimeout(ctx, queueLease-time.Minute)
	result := t.work(work, queue)
	cancel()
	if ctx.Err() != nil && !result.Translated {
		// The server is being stopped, which is no failure: the next one goes on with this chapter at once.
		result = domain.QueueStep{Status: domain.QueueRunning, Tokens: result.Tokens}
	}
	save, done := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
	defer done()
	if err := t.queues.Finish(save, queue.NovelID, result); err != nil {
		log.Printf("[WARN] translate ahead, %s: %v", queue.NovelID, err)
		return false
	}
	return true
}

// failure is a try that did not give a translation.
type failure struct {
	code   string
	detail error
}

func (f *failure) Error() string { return fmt.Sprintf("%s: %v", f.code, f.detail) }

func (t *TranslateAhead) work(ctx context.Context, queue *domain.TranslationQueue) (step domain.QueueStep) {
	defer func() { // One odd chapter must not take the whole server down
		if r := recover(); r != nil {
			log.Printf("[ERROR] translate ahead: %s: panic: %v", queue.NovelID, r)
			step = domain.QueueStep{Status: domain.QueuePaused, Reason: domain.QueueReasonServer}
		}
	}()
	user, err := t.users.GetByID(ctx, queue.UserID)
	if err == nil && !user.IsAdmin() { // The translations are for every reader
		return domain.QueueStep{Status: domain.QueuePaused, Reason: domain.QueueReasonAdmin}
	}
	tokens := 0
	var chapter *domain.Chapter
	if err == nil {
		chapter, _, err = t.queues.Next(ctx, queue.NovelID, queue.FromChapter)
	}
	if err == nil && chapter == nil {
		return domain.QueueStep{Status: domain.QueueDone}
	}
	if err == nil && queue.TokensUsed >= queue.MaxTokens {
		return domain.QueueStep{Status: domain.QueuePaused, Reason: domain.QueueReasonBudget}
	}
	if err == nil {
		err = t.translate(ctx, queue, chapter, &tokens)
	}
	if err == nil {
		log.Printf("[INFO] translate ahead: %s chapter %d, %d tokens", queue.NovelID, chapter.ChapterNumber, tokens)
		return domain.QueueStep{Translated: true, Tokens: tokens, Status: domain.QueueRunning}
	}
	code := domain.QueueReasonServer
	var failed *failure
	if errors.As(err, &failed) {
		code = failed.code
	}
	log.Printf("[WARN] translate ahead: %s, try %d: %v", queue.NovelID, queue.Failures+1, err)
	if needsPerson[code] || queue.Failures+1 >= queueMaxFailures {
		return domain.QueueStep{Tokens: tokens, Status: domain.QueuePaused, Reason: code}
	}
	// 1, 4, then 16 minutes
	return domain.QueueStep{Tokens: tokens, Status: domain.QueueRunning, Reason: code, Wait: time.Minute << (2 * min(queue.Failures, 2))}
}

type aiTerm struct {
	Original    string `json:"original"`
	Translation string `json:"translation"`
	Type        string `json:"type,omitempty"`
	Description string `json:"description,omitempty"`
	Suggested   bool   `json:"suggested"`
}

func toAITerms(stored []*domain.Terminology) []aiTerm {
	terms := make([]aiTerm, 0, len(stored))
	for _, term := range stored {
		terms = append(terms, aiTerm{term.OriginalTerm, term.Translation, term.TermType, term.Description, term.IsAutoGenerated})
	}
	return terms
}

// inText keeps the terms that occur in the text. Only letters count: a page may have invisible characters inside a name.
func inText(terms []aiTerm, text string) []aiTerm {
	text = notLetters.ReplaceAllString(text, "")
	found := []aiTerm{}
	for _, term := range terms {
		if strings.Contains(text, notLetters.ReplaceAllString(term.Original, "")) {
			found = append(found, term)
		}
	}
	return found
}

// knownTerms are the names of this chapter, then others that show the model how this novel spells them.
func knownTerms(terms []aiTerm, text string) []aiTerm {
	known, seen := []aiTerm{}, map[string]bool{}
	for _, term := range append(inText(terms, text), terms...) {
		if seen[term.Original] || len(known) == knownTermsLimit {
			continue
		}
		seen[term.Original] = true
		known = append(known, aiTerm{Original: term.Original, Translation: term.Translation, Suggested: term.Suggested})
	}
	return known
}

func (t *TranslateAhead) translate(ctx context.Context, queue *domain.TranslationQueue, chapter *domain.Chapter, tokens *int) error {
	keys, err := t.keys(ctx, queue.UserID)
	if err != nil {
		return err
	}
	provider := queue.Options.Provider
	if keys[provider] == "" {
		return &failure{domain.QueueReasonNoKey, ErrNoAPIKey}
	}
	withKey := func(body map[string]any) map[string]any {
		body["novel_id"], body["provider"], body[provider+"_api_key"] = queue.NovelID, provider, keys[provider]
		return body
	}
	text, err := t.original(ctx, chapter)
	if err != nil {
		return err
	}
	stored, err := t.terms.GetTerminology(ctx, queue.NovelID)
	if err != nil {
		return err
	}
	earlier, err := t.chapters.StoryBefore(ctx, queue.NovelID, chapter.ChapterNumber)
	if err != nil {
		return err
	}
	var before *domain.Story
	if earlier != nil {
		before = &earlier.Story
	}

	// The names and the story of this chapter
	terms := toAITerms(stored)
	known := knownTerms(terms, text)
	var names struct {
		Names  []aiTerm `json:"names"`
		Tokens int      `json:"tokens_used"`
		Failed string   `json:"failed_reason"`
	}
	var told struct {
		Story  *domain.Story `json:"story"`
		Tokens int           `json:"tokens_used"`
		Failed string        `json:"failed_reason"`
	}
	var namesErr, storyErr error
	var both sync.WaitGroup
	both.Add(2)
	go func() {
		defer both.Done()
		namesErr = t.ask(ctx, "/names/find", withKey(map[string]any{"text": text, "terminology": known, "story": before}), &names)
	}()
	go func() {
		defer both.Done()
		storyErr = t.ask(ctx, "/story/update", withKey(map[string]any{"text": text, "terminology": known, "story": before}), &told)
	}()
	both.Wait()
	*tokens += names.Tokens + told.Tokens
	if namesErr == nil && names.Failed != "" {
		namesErr = &failure{names.Failed, errors.New("no names")}
	}
	if storyErr == nil && told.Story == nil {
		storyErr = &failure{orElse(told.Failed, domain.QueueReasonAnswer), errors.New("no story")}
	}
	// Every later chapter needs them, so they are tried again first. In the end a chapter goes on without, as on the page.
	if err := errors.Join(namesErr, storyErr); err != nil && queue.Failures < 2 {
		return err
	}
	var warnings []string
	if storyErr != nil {
		warnings = append(warnings, "จดบันทึกเรื่องของบทนี้ไม่สำเร็จ สรรพนามและคำเรียกญาติอาจไม่ตรงกับเรื่อง")
	}
	if namesErr != nil {
		warnings = append(warnings, "หาชื่อใหม่ในบทนี้ไม่สำเร็จ ชื่อที่ยังไม่อยู่ในคลังคำอาจสะกดไม่ตรงกับบทอื่น")
	}
	if found := newTerms(names.Names, terms); len(found) > 0 {
		saved, err := t.terms.SaveNovelTerms(ctx, queue.NovelID, found, true)
		if err != nil {
			return err
		}
		terms = toAITerms(saved)
	}
	story := before
	if told.Story != nil {
		if told.Story.People == nil {
			told.Story.People = []domain.StoryPerson{} // null would be refused by ai-service
		}
		if err := t.chapters.SaveStory(ctx, chapter.ID, *told.Story); err != nil {
			return err
		}
		// Its own people, but only the story before it: see storyForTranslating in lib/story.ts
		story = &domain.Story{People: told.Story.People}
		if before != nil {
			story.SoFar = before.SoFar
		}
	}

	var answer struct {
		Text string `json:"translated_text"`
		domain.TranslationReport
	}
	options := queue.Options
	err = t.ask(ctx, "/translate/agentic", withKey(map[string]any{
		"text": text, "source_lang": "zh", "target_lang": "th", "two_step": true,
		"novel_title": options.NovelTitle, "novel_title_th": options.NovelTitleTh, "author": options.Author,
		"genre": options.Genre, "tone": options.Tone, "pronoun_style": options.PronounStyle,
		"chapter_number": chapter.ChapterNumber, "chapter_title": chapter.Title,
		"terminology": inText(terms, text), "story": story,
	}), &answer)
	if err != nil {
		*tokens += tokensPerChapter // Nobody told how many it took, so the limit counts a whole chapter
		return err
	}
	*tokens += answer.TokensUsed
	if answer.FallbackChunks > 0 {
		return &failure{orElse(answer.FallbackReason, domain.QueueReasonAnswer), errors.New("the AI did not translate all of it")}
	}
	// The check can be wrong about a chapter, so after one more try the text is kept with its warning, as on the page
	if strings.TrimSpace(answer.Text) == "" || (answer.Incomplete && queue.Reason != domain.QueueReasonAnswer) {
		return &failure{domain.QueueReasonAnswer, errors.New("text is missing")}
	}
	report := answer.TranslationReport
	report.TokensUsed = *tokens
	report.Issues = append(report.Issues, warnings...)

	// Someone may have translated it on the reader page meanwhile
	now, err := t.chapters.GetChapter(ctx, chapter.ID)
	if err != nil || now == nil || now.IsTranslated {
		return err
	}
	return t.chapters.SaveTranslatedContent(ctx, chapter.ID, answer.Text, "th", &report)
}

// original is the source text of a chapter, fetched and kept when nobody opened the chapter before.
func (t *TranslateAhead) original(ctx context.Context, chapter *domain.Chapter) (string, error) {
	if strings.TrimSpace(chapter.OriginalContent) != "" {
		return chapter.OriginalContent, nil
	}
	var page struct {
		Content string `json:"content"`
	}
	if err := t.ask(ctx, "/chapter", map[string]any{"url": chapter.SourceURL}, &page); err != nil {
		return "", err
	}
	if strings.TrimSpace(page.Content) == "" {
		return "", &failure{domain.QueueReasonNoText, errors.New("the source page has no text")}
	}
	return page.Content, t.queues.SaveOriginal(ctx, chapter.ID, page.Content, utf8.RuneCountInString(page.Content))
}

func orElse(text, other string) string {
	if text == "" {
		return other
	}
	return text
}

// newTerms are the names the glossary does not have and can keep.
func newTerms(names, known []aiTerm) []*domain.Terminology {
	has := map[string]bool{}
	for _, term := range known {
		has[term.Original] = true
	}
	var found []*domain.Terminology
	for _, name := range names {
		term := &domain.Terminology{
			OriginalTerm: strings.TrimSpace(name.Original), Translation: strings.TrimSpace(name.Translation),
			TermType: name.Type, Description: name.Description,
		}
		if has[term.OriginalTerm] || checkTerm(term) != nil || len(found) == maxTermsPerSave {
			continue
		}
		has[term.OriginalTerm] = true
		found = append(found, term)
	}
	return found
}

// ask posts to ai-service. An error never has the request or the answer in it: they can hold the key.
func (t *TranslateAhead) ask(ctx context.Context, path string, body map[string]any, out any) error {
	data, err := json.Marshal(body)
	if err != nil {
		return err
	}
	resp, err := t.ai.Forward(ctx, http.MethodPost, path, "", "application/json", bytes.NewReader(data))
	if err != nil {
		return &failure{"NETWORK_ERROR", fmt.Errorf("%s did not answer", path)}
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		code := domain.QueueReasonServer
		if resp.StatusCode == http.StatusTooManyRequests {
			code = "RATE_LIMITED"
		}
		return &failure{code, fmt.Errorf("%s answered %d", path, resp.StatusCode)}
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(out); err != nil {
		return &failure{domain.QueueReasonServer, fmt.Errorf("%s answered something else", path)}
	}
	return nil
}
