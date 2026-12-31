package postgres

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/bookreading/backend/internal/domain"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// The live database was made from init.sql, which lacked these tables: the code passed its tests and failed there.
func TestReaderTablesOnBothSchemas(t *testing.T) {
	for name, open := range map[string]func(*testing.T) *sqlx.DB{"migrations": testDB, "init.sql": initSQLDB} {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			db := open(t)
			user := createTestUser(t, NewUserRepository(db))
			novelID := "novel-" + uuid.NewString()
			db.MustExec(`INSERT INTO novels (id, title, source_url) VALUES ($1, 't', 'https://example.test')`, novelID)
			t.Cleanup(func() {
				db.MustExec(`DELETE FROM users WHERE id = $1`, user.ID)
				db.MustExec(`DELETE FROM novel_update_history WHERE novel_id = $1`, novelID)
				db.MustExec(`DELETE FROM novels WHERE id = $1`, novelID)
			})
			must := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}

			progress := NewReadingProgressRepository(db)
			first := time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)
			must(progress.Upsert(ctx, &domain.ReadingProgress{UserID: user.ID, NovelID: novelID, ChapterNumber: 1, ProgressPercentage: 10}, first))
			must(progress.Upsert(ctx, &domain.ReadingProgress{UserID: user.ID, NovelID: novelID, ChapterNumber: 1, ProgressPercentage: 20}, first))
			must(progress.Upsert(ctx, &domain.ReadingProgress{UserID: user.ID, NovelID: novelID, ChapterNumber: 1, ProgressPercentage: 25}, first.AddDate(0, 0, 1)))
			must(progress.Upsert(ctx, &domain.ReadingProgress{UserID: user.ID, NovelID: novelID, ChapterNumber: 2, ProgressPercentage: 30}, first.AddDate(0, 0, 1)))
			read, err := progress.GetByUserID(ctx, user.ID)
			if err != nil || len(read) != 1 || read[0].ChapterNumber != 2 {
				t.Fatalf("progress: %+v %v", read, err)
			}

			days, err := progress.ReadingDays(ctx, user.ID)
			if err != nil || len(days) != 2 || days[0].Chapters != 2 || days[1].Chapters != 1 || days[1].Day.Format(time.DateOnly) != "2026-12-30" {
				t.Fatalf("days: %+v %v", days, err)
			}

			if chapters, err := progress.ReadChapters(ctx, user.ID, novelID); err != nil || len(chapters) != 2 || chapters[0] != 1 || chapters[1] != 2 {
				t.Fatalf("read chapters: %v %v", chapters, err)
			}
			// Three rows in two days: one chapter was read on both
			if count, err := progress.CountReadChapters(ctx, user.ID); err != nil || count != 2 {
				t.Fatalf("count of read chapters: %d %v", count, err)
			}
			db.MustExec(`DELETE FROM reading_days WHERE user_id = $1`, user.ID) // As for a place from before that table
			if chapters, err := progress.ReadChapters(ctx, user.ID, novelID); err != nil || len(chapters) != 1 || chapters[0] != 2 {
				t.Fatalf("read chapters without days: %v %v", chapters, err)
			}
			if chapters, err := progress.ReadChapters(ctx, user.ID, "another"); err != nil || chapters == nil || len(chapters) != 0 {
				t.Fatalf("nothing read: %v %v", chapters, err)
			}

			mine, stranger, chapterID := NewUserTranslationRepository(db), createTestUser(t, NewUserRepository(db)), uuid.NewString()
			t.Cleanup(func() { db.MustExec(`DELETE FROM users WHERE id = $1`, stranger.ID) })
			db.MustExec(`INSERT INTO chapters (id, novel_id, chapter_number, title, content) VALUES ($1, $2, 1, 't', 'shared')`, chapterID, novelID)
			if own, err := mine.Get(ctx, user.ID, chapterID); err != nil || own != nil {
				t.Fatalf("none yet: %+v %v", own, err)
			}
			must(mine.Save(ctx, user.ID, domain.UserTranslation{ChapterID: chapterID, Content: "first"}))
			must(mine.Save(ctx, user.ID, domain.UserTranslation{ChapterID: chapterID, Content: "second", Report: &domain.TranslationReport{ModelUsed: "m"}}))
			if own, err := mine.Get(ctx, user.ID, chapterID); err != nil || own == nil || own.Content != "second" || own.Report == nil || own.Report.ModelUsed != "m" {
				t.Fatalf("own translation: %+v %v", own, err)
			}
			if own, err := mine.Get(ctx, stranger.ID, chapterID); err != nil || own != nil {
				t.Fatalf("another reader sees it: %+v %v", own, err)
			}
			for _, missing := range []string{uuid.NewString(), "not-an-id"} {
				if err := mine.Save(ctx, user.ID, domain.UserTranslation{ChapterID: missing, Content: "x"}); !errors.Is(err, domain.ErrNotFound) {
					t.Fatalf("no such chapter %q: %v", missing, err)
				}
			}
			must(mine.Save(ctx, user.ID, domain.UserTranslation{ChapterID: chapterID, Content: "no report"}))
			if own, err := mine.Get(ctx, user.ID, chapterID); err != nil || own == nil || own.Report != nil {
				t.Fatalf("the old report stayed: %+v %v", own, err)
			}
			var shared string
			must(db.Get(&shared, `SELECT content FROM chapters WHERE id = $1`, chapterID))
			if shared != "shared" {
				t.Fatalf("the shared text changed: %q", shared)
			}

			bookmarks := NewBookmarkRepository(db)
			must(bookmarks.Create(ctx, &domain.Bookmark{UserID: user.ID, NovelID: novelID, ChapterNumber: 2, Position: 40}))
			if marks, err := bookmarks.GetByUserID(ctx, user.ID); err != nil || len(marks) != 1 {
				t.Fatalf("bookmarks: %+v %v", marks, err)
			}

			if keys, err := NewAPIKeyRepository(db).GetByUserID(ctx, user.ID); err != nil || len(keys) != 0 {
				t.Fatalf("keys: %d %v", len(keys), err)
			}

			library := NewUserLibraryRepository(db)
			must(library.AddToLibrary(ctx, user.ID, domain.LibraryNovel{NovelID: novelID, Title: "stored"}))
			must(library.AddToLibrary(ctx, user.ID, domain.LibraryNovel{NovelID: "only-at-its-source", Title: "x", Author: "y", ChapterNumber: 7}))
			must(library.AddToLibrary(ctx, user.ID, domain.LibraryNovel{NovelID: "only-at-its-source", Title: "z", Author: "y"}))
			saved, err := library.GetUserLibrary(ctx, user.ID)
			if err != nil || len(saved) != 2 {
				t.Fatalf("library: %+v %v", saved, err)
			}
			for _, n := range saved {
				if n.NovelID == novelID && (n.LastChapterRead != 2 || n.ReadingProgress != 30) {
					t.Fatalf("progress is not in the library: %+v", n)
				}
				if n.NovelID != novelID && (n.LastChapterRead != 7 || n.Title != "z") {
					t.Fatalf("unstored novel: %+v", n)
				}
			}
			must(library.RemoveFromLibrary(ctx, user.ID, "only-at-its-source"))

			resets := NewPasswordResetRepository(db)
			hash, other := strings.Repeat("a", 32)+strings.ReplaceAll(uuid.NewString(), "-", ""), strings.Repeat("b", 32)+strings.ReplaceAll(uuid.NewString(), "-", "")
			now := time.Now()
			if made, err := resets.Create(ctx, user.ID, hash, now.Add(time.Hour)); err != nil || !made {
				t.Fatalf("reset link: %v %v", made, err)
			}
			if made, err := resets.Create(ctx, user.ID, other, now.Add(time.Hour)); err != nil || made {
				t.Fatalf("a second link at once: %v %v", made, err)
			}
			if err := resets.Use(ctx, hash, "p", now.Add(2*time.Hour)); !errors.Is(err, domain.ErrNotFound) {
				t.Fatalf("expired link: %v", err)
			}
			must(resets.Drop(ctx, hash)) // not sent: asking again is allowed at once
			if made, err := resets.Create(ctx, user.ID, hash, now.Add(time.Hour)); err != nil || !made {
				t.Fatalf("after a failed mail: %v %v", made, err)
			}
			if _, reset, err := resets.PasswordState(ctx, user.ID); err != nil || reset {
				t.Fatalf("never used: %v %v", reset, err)
			}
			must(resets.Use(ctx, hash, "new-hash", now))
			if err := resets.Use(ctx, hash, "p", now); !errors.Is(err, domain.ErrNotFound) {
				t.Fatalf("used link: %v", err)
			}
			if h, reset, err := resets.PasswordState(ctx, user.ID); err != nil || !reset || h != "new-hash" {
				t.Fatalf("password not set: %v %v", reset, err)
			}

			paying := &domain.User{ID: uuid.NewString(), Email: uuid.NewString() + "@example.test", Name: "p", SubscriptionPlan: "pro", SubscriptionStatus: "active"}
			users, sub := NewUserRepository(db), "sub_"+uuid.NewString()
			must(users.Create(ctx, paying))
			paying.StripeSubscriptionID = &sub
			must(users.Update(ctx, paying))
			if err := users.Delete(ctx, paying.ID); !errors.Is(err, domain.ErrNotFound) {
				t.Fatalf("deleted while paying: %v", err)
			}
			paying.SubscriptionStatus = "canceled"
			must(users.Update(ctx, paying))
			must(users.Delete(ctx, paying.ID))
			must(library.ClearLibrary(ctx, user.ID))
			if left, err := library.GetUserLibrary(ctx, user.ID); err != nil || len(left) != 0 {
				t.Fatalf("library not cleared: %v %v", left, err)
			}

			history := NewNovelUpdateHistoryRepository(db)
			must(history.Create(&domain.NovelUpdateHistory{NovelID: novelID, ChaptersUpdated: 3, Status: "success"}))
			if runs, err := history.GetByNovelID(novelID, 5); err != nil || len(runs) != 1 || runs[0].ChaptersUpdated != 3 {
				t.Fatalf("history: %+v %v", runs, err)
			}
		})
	}
}
