package postgres

import (
	"context"
	"testing"
	"time"

	"github.com/bookreading/backend/internal/domain"
	"github.com/google/uuid"
)

// On init.sql, which the live database was made from: the migrations alone lack columns of chapters.
func TestTranslationQueue(t *testing.T) {
	ctx := context.Background()
	db := initSQLDB(t)
	user := createTestUser(t, NewUserRepository(db))
	novelID := "novel-" + uuid.NewString()
	db.MustExec(`INSERT INTO novels (id, title, source_url) VALUES ($1, 't', 'https://example.test')`, novelID)
	t.Cleanup(func() { db.MustExec(`DELETE FROM novels WHERE id = $1`, novelID) })
	for n := 1; n <= 4; n++ {
		db.MustExec(`INSERT INTO chapters (id, novel_id, chapter_number, title, original_title, source_url, content, original_content, is_translated) VALUES ($1, $2, $3, 't', '', '', '', '', $4)`,
			uuid.NewString(), novelID, n, n == 2)
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	queues := NewTranslationQueueRepository(db)
	get := func() *domain.TranslationQueue {
		t.Helper()
		q, err := queues.Get(ctx, novelID)
		must(err)
		return q
	}
	if get() != nil {
		t.Fatal("no queue yet")
	}
	next, left, err := queues.Next(ctx, novelID, 2)
	must(err)
	if next == nil || next.ChapterNumber != 3 || left != 2 {
		t.Fatalf("next: %+v, %d left", next, left)
	}
	must(queues.SaveOriginal(ctx, next.ID, "林远", 2))
	if next, _, err = queues.Next(ctx, novelID, 2); err != nil || next.OriginalContent != "林远" {
		t.Fatalf("original: %+v %v", next, err)
	}
	if none, left, err := queues.Next(ctx, novelID, 5); none != nil || left != 0 || err != nil {
		t.Fatalf("nothing after the last: %+v %d %v", none, left, err)
	}

	start := domain.TranslationQueue{NovelID: novelID, UserID: user.ID, FromChapter: 2, Options: domain.QueueOptions{Tone: "dark", Provider: "openai"}}
	must(queues.Start(ctx, start, 1000))
	q, err := queues.Claim(ctx, time.Minute)
	must(err)
	if q == nil || q.NovelID != novelID || q.Options != start.Options || q.MaxTokens != 1000 {
		t.Fatalf("claimed: %+v", q)
	}
	if again, err := queues.Claim(ctx, time.Minute); again != nil || err != nil {
		t.Fatalf("one at a time: %+v %v", again, err)
	}
	must(queues.Finish(ctx, novelID, domain.QueueStep{Translated: true, Tokens: 100, Status: domain.QueueRunning}))
	if q = get(); q.Translated != 1 || q.TokensUsed != 100 || q.Status != domain.QueueRunning {
		t.Fatalf("after a chapter: %+v", q)
	}
	if q, err = queues.Claim(ctx, time.Minute); q == nil || err != nil {
		t.Fatalf("free again: %+v %v", q, err)
	}
	must(queues.Finish(ctx, novelID, domain.QueueStep{Tokens: 5, Status: domain.QueueRunning, Reason: "TIMEOUT", Wait: time.Hour}))
	if q = get(); q.Failures != 1 || q.Reason != "TIMEOUT" {
		t.Fatalf("after a failure: %+v", q)
	}
	if early, err := queues.Claim(ctx, time.Minute); early != nil || err != nil {
		t.Fatalf("waits before the next try: %+v %v", early, err)
	}

	must(queues.Pause(ctx, novelID))
	must(queues.Start(ctx, start, 1000))
	if q, err = queues.Claim(ctx, time.Minute); q == nil || err != nil {
		t.Fatalf("a start by hand does not wait: %+v %v", q, err)
	}

	// A pause during a chapter holds when that chapter is done
	must(queues.Pause(ctx, novelID))
	must(queues.Finish(ctx, novelID, domain.QueueStep{Translated: true, Tokens: 100, Status: domain.QueueRunning}))
	if q = get(); q.Status != domain.QueuePaused || q.Reason != domain.QueueReasonAsked || q.Translated != 2 || q.Failures != 0 {
		t.Fatalf("paused: %+v", q)
	}
	must(queues.Start(ctx, start, 500))
	if q = get(); q.Status != domain.QueueRunning || q.Translated != 2 || q.MaxTokens != 705 {
		t.Fatalf("goes on counting: %+v", q)
	}
	start.FromChapter = 3
	must(queues.Start(ctx, start, 500))
	if q = get(); q.Translated != 0 || q.TokensUsed != 0 || q.MaxTokens != 500 {
		t.Fatalf("a new range counts from zero: %+v", q)
	}
}
