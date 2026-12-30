package postgres

import (
	"context"
	"testing"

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
			must(progress.Upsert(ctx, &domain.ReadingProgress{UserID: user.ID, NovelID: novelID, ChapterNumber: 1, ProgressPercentage: 10}))
			must(progress.Upsert(ctx, &domain.ReadingProgress{UserID: user.ID, NovelID: novelID, ChapterNumber: 2, ProgressPercentage: 30}))
			read, err := progress.GetByUserID(ctx, user.ID)
			if err != nil || len(read) != 1 || read[0].ChapterNumber != 2 {
				t.Fatalf("progress: %+v %v", read, err)
			}

			bookmarks := NewBookmarkRepository(db)
			must(bookmarks.Create(ctx, &domain.Bookmark{UserID: user.ID, NovelID: novelID, ChapterNumber: 2, Position: 40}))
			if marks, err := bookmarks.GetByUserID(ctx, user.ID); err != nil || len(marks) != 1 {
				t.Fatalf("bookmarks: %+v %v", marks, err)
			}

			if keys, err := NewAPIKeyRepository(db).GetByUserID(ctx, user.ID); err != nil || len(keys) != 0 {
				t.Fatalf("keys: %d %v", len(keys), err)
			}

			history := NewNovelUpdateHistoryRepository(db)
			must(history.Create(&domain.NovelUpdateHistory{NovelID: novelID, ChaptersUpdated: 3, Status: "success"}))
			if runs, err := history.GetByNovelID(novelID, 5); err != nil || len(runs) != 1 || runs[0].ChaptersUpdated != 3 {
				t.Fatalf("history: %+v %v", runs, err)
			}
		})
	}
}
