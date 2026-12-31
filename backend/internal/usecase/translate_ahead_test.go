package usecase

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/bookreading/backend/internal/domain"
	"github.com/bookreading/backend/internal/infrastructure/aiservice"
)

// ahead is a novel of three chapters, its queue and an ai-service, all in memory.
type ahead struct {
	domain.ChapterUseCase
	domain.TerminologyUseCase
	domain.UserRepository
	aiservice.AIServiceClient

	mu       sync.Mutex
	queue    *domain.TranslationQueue
	wait     time.Duration
	chapters []*domain.Chapter
	stories  map[int]domain.Story
	terms    []*domain.Terminology
	role     string
	provider string                      // the one the account can use
	answers  map[string]string           // path to answer
	asked    map[string][]map[string]any // path to the requests
	during   func(path string)           // while ai-service works
}

func newAhead() *ahead {
	a := &ahead{role: "admin", provider: "openai", stories: map[int]domain.Story{}, asked: map[string][]map[string]any{}}
	for n := 1; n <= 3; n++ {
		a.chapters = append(a.chapters, &domain.Chapter{ID: string(rune('a' + n)), ChapterNumber: n, SourceURL: "https://example.test/" + string(rune('0'+n))})
	}
	a.chapters[0].IsTranslated = true
	a.stories[1] = domain.Story{People: []domain.StoryPerson{{Name: "林远", Who: "ชาย"}}, SoFar: "after 1"}
	a.answers = map[string]string{
		"/chapter":           `{"content": "林远走进青云门。"}`,
		"/names/find":        `{"names": [{"original": "青云门", "translation": "สำนักเมฆคราม", "type": "place"}], "tokens_used": 10}`,
		"/story/update":      `{"story": {"people": [{"name": "林远", "who": "ศิษย์"}], "so_far": "after this"}, "tokens_used": 20}`,
		"/translate/agentic": `{"translated_text": "คำแปล", "model_used": "m", "tokens_used": 70, "total_chunks": 1}`,
	}
	return a
}

func (a *ahead) usecase() *TranslateAhead {
	return NewTranslateAhead(a, a, a, a, func(context.Context, string) (map[string]string, error) {
		return map[string]string{a.provider: "x"}, nil
	}, a)
}

func (a *ahead) start(t *testing.T) *TranslateAhead {
	t.Helper()
	u := a.usecase()
	if err := u.Start(context.Background(), domain.TranslationQueue{NovelID: "n", UserID: "u", FromChapter: 2, Options: domain.QueueOptions{Provider: "openai", Tone: "dark"}}); err != nil {
		t.Fatal(err)
	}
	return u
}

func (a *ahead) Forward(_ context.Context, _, path, _, _ string, body io.Reader) (*http.Response, error) {
	var request map[string]any
	if err := json.NewDecoder(body).Decode(&request); err != nil {
		return nil, err
	}
	if a.during != nil {
		a.during(path)
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.asked[path] = append(a.asked[path], request)
	answer, status := a.answers[path], http.StatusOK
	if answer == "" {
		status = http.StatusBadGateway
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(answer))}, nil
}

func (a *ahead) GetByID(context.Context, string) (*domain.User, error) {
	return &domain.User{Role: a.role}, nil
}

func (a *ahead) GetTerminology(context.Context, string) ([]*domain.Terminology, error) {
	return a.terms, nil
}

func (a *ahead) SaveNovelTerms(_ context.Context, _ string, terms []*domain.Terminology, _ bool) ([]*domain.Terminology, error) {
	a.terms = append(a.terms, terms...)
	return a.terms, nil
}

func (a *ahead) GetChapter(_ context.Context, id string) (*domain.Chapter, error) {
	for _, ch := range a.chapters {
		if ch.ID == id {
			return ch, nil
		}
	}
	return nil, nil
}

func (a *ahead) SaveTranslatedContent(ctx context.Context, id, text, _ string, report *domain.TranslationReport) error {
	ch, _ := a.GetChapter(ctx, id)
	ch.Content, ch.IsTranslated, ch.TranslationReport = text, true, report
	return nil
}

func (a *ahead) SaveStory(ctx context.Context, id string, story domain.Story) error {
	ch, _ := a.GetChapter(ctx, id)
	a.stories[ch.ChapterNumber] = story
	return nil
}

func (a *ahead) StoryBefore(_ context.Context, _ string, number int) (*domain.ChapterStory, error) {
	for n := number - 1; n > 0; n-- {
		if story, ok := a.stories[n]; ok {
			return &domain.ChapterStory{ChapterNumber: n, Story: story}, nil
		}
	}
	return nil, nil
}

func (a *ahead) Get(context.Context, string) (*domain.TranslationQueue, error) { return a.queue, nil }

func (a *ahead) Start(_ context.Context, q domain.TranslationQueue, allowance int64) error {
	q.Status, q.MaxTokens = domain.QueueRunning, allowance
	a.queue = &q
	return nil
}

func (a *ahead) Pause(context.Context, string) error {
	a.queue.Status, a.queue.Reason = domain.QueuePaused, domain.QueueReasonAsked
	return nil
}

func (a *ahead) Claim(context.Context, time.Duration) (*domain.TranslationQueue, error) {
	if a.queue == nil || a.queue.Status != domain.QueueRunning {
		return nil, nil
	}
	taken := *a.queue
	return &taken, nil
}

func (a *ahead) Finish(_ context.Context, _ string, step domain.QueueStep) error {
	a.queue.TokensUsed += int64(step.Tokens)
	a.wait = step.Wait
	switch {
	case step.Translated:
		a.queue.Translated++
		a.queue.Failures = 0
	case step.Reason != "":
		a.queue.Failures++
	}
	if a.queue.Status == domain.QueueRunning {
		a.queue.Status, a.queue.Reason = step.Status, step.Reason
	}
	return nil
}

func (a *ahead) Next(_ context.Context, _ string, from int) (*domain.Chapter, int, error) {
	var next *domain.Chapter
	left := 0
	for _, ch := range a.chapters {
		if ch.ChapterNumber >= from && !ch.IsTranslated {
			if left++; next == nil {
				next = ch
			}
		}
	}
	return next, left, nil
}

func (a *ahead) SaveOriginal(ctx context.Context, id, text string, _ int) error {
	ch, _ := a.GetChapter(ctx, id)
	ch.OriginalContent = text
	return nil
}

func TestTranslateAheadBuildsEachChapterOnTheOneBefore(t *testing.T) {
	a := newAhead()
	u := a.start(t)
	for u.step(context.Background()) {
	}
	if a.queue.Status != domain.QueueDone || a.queue.Translated != 2 || a.queue.TokensUsed != 200 {
		t.Fatalf("queue: %+v", a.queue)
	}
	third := a.chapters[2]
	if third.Content != "คำแปล" || third.OriginalContent == "" || third.TranslationReport.TokensUsed != 100 {
		t.Fatalf("chapter 3: %+v", third)
	}
	if len(a.terms) != 1 { // The second time the glossary has the name already
		t.Fatalf("terms: %+v", a.terms)
	}
	request := a.asked["/translate/agentic"][0]
	story := request["story"].(map[string]any)
	if story["so_far"] != "after 1" || story["people"].([]any)[0].(map[string]any)["who"] != "ศิษย์" {
		t.Fatalf("a chapter gets its own people and the story before it: %v", story)
	}
	if len(request["terminology"].([]any)) != 1 || request["tone"] != "dark" || request["provider"] != "openai" {
		t.Fatalf("request: %v", request)
	}
	if before := a.asked["/story/update"][1]["story"].(map[string]any); before["so_far"] != "after this" {
		t.Fatalf("chapter 3 goes on from chapter 2: %v", before)
	}
}

func TestTranslateAheadNeverKeepsAGoogleTranslation(t *testing.T) {
	a := newAhead()
	a.answers["/translate/agentic"] = `{"translated_text": "จากกูเกิล", "tokens_used": 5, "fallback_chunks": 1, "fallback_reason": "QUOTA_EXCEEDED"}`
	u := a.start(t)
	u.step(context.Background())
	if a.chapters[1].IsTranslated || a.queue.Status != domain.QueuePaused || a.queue.Reason != "QUOTA_EXCEEDED" || a.queue.TokensUsed != 35 {
		t.Fatalf("queue: %+v", a.queue)
	}
}

func TestTranslateAheadTriesAnIncompleteChapterOnceMore(t *testing.T) {
	a := newAhead()
	a.answers["/translate/agentic"] = `{"translated_text": "คำแปล", "tokens_used": 70, "incomplete": true, "issues": ["ขาด"]}`
	u := a.start(t)
	u.step(context.Background())
	if a.chapters[1].IsTranslated || a.queue.Failures != 1 {
		t.Fatalf("queue: %+v", a.queue)
	}
	u.step(context.Background())
	if !a.chapters[1].IsTranslated || a.chapters[1].TranslationReport.Issues[0] != "ขาด" {
		t.Fatalf("chapter: %+v", a.chapters[1])
	}
}

func TestTranslateAheadTriesAgainThenStops(t *testing.T) {
	a := newAhead()
	a.answers["/translate/agentic"] = ""
	u := a.start(t)
	a.queue.MaxTokens = 10 * tokensPerChapter
	var waits []time.Duration
	for u.step(context.Background()) {
		waits = append(waits, a.wait)
	}
	want := []time.Duration{time.Minute, 4 * time.Minute, 16 * time.Minute, 16 * time.Minute, 0}
	if len(waits) != len(want) || a.queue.Status != domain.QueuePaused || a.queue.Reason != domain.QueueReasonServer {
		t.Fatalf("waits %v, queue %+v", waits, a.queue)
	}
	for i := range want {
		if waits[i] != want[i] {
			t.Fatalf("waits: %v", waits)
		}
	}
}

func TestTranslateAheadStops(t *testing.T) {
	for name, c := range map[string]struct {
		change func(*ahead)
		reason string
	}{
		"at the token limit":                {func(a *ahead) { a.queue.TokensUsed = a.queue.MaxTokens }, domain.QueueReasonBudget},
		"when the account has lost its key": {func(a *ahead) { a.provider = "gemini" }, domain.QueueReasonNoKey},
		"when no admin any longer":          {func(a *ahead) { a.role = "user" }, domain.QueueReasonAdmin},
	} {
		t.Run(name, func(t *testing.T) {
			a := newAhead()
			u := a.start(t)
			c.change(a)
			u.step(context.Background())
			if a.queue.Status != domain.QueuePaused || a.queue.Reason != c.reason || len(a.asked) != 0 {
				t.Fatalf("queue %+v, asked %v", a.queue, a.asked)
			}
		})
	}
}

func TestTranslateAheadIsDoneEvenAtTheTokenLimit(t *testing.T) {
	a := newAhead()
	u := a.start(t)
	a.queue.TokensUsed = a.queue.MaxTokens
	a.chapters[1].IsTranslated, a.chapters[2].IsTranslated = true, true
	u.step(context.Background())
	if a.queue.Status != domain.QueueDone {
		t.Fatalf("queue: %+v", a.queue)
	}
}

func TestTranslateAheadSurvivesAPanic(t *testing.T) {
	a := newAhead()
	u := a.start(t)
	a.during = func(path string) {
		if path == "/chapter" {
			panic("odd page")
		}
	}
	u.step(context.Background())
	if a.queue.Status != domain.QueuePaused || a.queue.Reason != domain.QueueReasonServer {
		t.Fatalf("queue: %+v", a.queue)
	}
}

func TestTranslateAheadPausedDuringAChapterKeepsThatChapter(t *testing.T) {
	a := newAhead()
	u := a.start(t)
	a.during = func(path string) {
		if path == "/translate/agentic" {
			_ = u.Pause(context.Background(), "n")
		}
	}
	for u.step(context.Background()) {
	}
	if !a.chapters[1].IsTranslated || a.chapters[2].IsTranslated || a.queue.Reason != domain.QueueReasonAsked || a.queue.Translated != 1 {
		t.Fatalf("queue: %+v", a.queue)
	}
}

func TestTranslateAheadGoesOnAfterTheServerStopped(t *testing.T) {
	a := newAhead()
	u := a.start(t)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	a.answers["/translate/agentic"] = ""
	a.during = func(path string) {
		if path == "/translate/agentic" {
			stop()
		}
	}
	u.step(ctx)
	if a.queue.Status != domain.QueueRunning || a.queue.Failures != 0 || a.wait != 0 || a.queue.TokensUsed != 30+tokensPerChapter {
		t.Fatalf("queue: %+v", a.queue)
	}
}

func TestTranslateAheadLeavesATranslationMadeMeanwhile(t *testing.T) {
	a := newAhead()
	u := a.start(t)
	a.during = func(path string) {
		if path == "/translate/agentic" {
			a.chapters[1].Content, a.chapters[1].IsTranslated = "ของผู้ดูแล", true
		}
	}
	u.step(context.Background())
	if a.chapters[1].Content != "ของผู้ดูแล" {
		t.Fatal(a.chapters[1].Content)
	}
}

func TestTranslateAheadStartNeedsAKeyAndWork(t *testing.T) {
	a := newAhead()
	u := a.usecase()
	q := domain.TranslationQueue{NovelID: "n", FromChapter: 4, Options: domain.QueueOptions{Provider: "openai"}}
	if err := u.Start(context.Background(), q); err != ErrNothingToTranslate {
		t.Fatal(err)
	}
	q.Options.Provider = "gemini"
	if err := u.Start(context.Background(), q); err != ErrNoAPIKey {
		t.Fatal(err)
	}
	state, err := u.State(context.Background(), "n", 1)
	if err != nil || state.Queue != nil || state.NextChapter != 2 || state.Remaining != 2 || state.Allowance != 2*tokensPerChapter {
		t.Fatalf("%+v %v", state, err)
	}
}
