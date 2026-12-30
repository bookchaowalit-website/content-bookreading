package postgres

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/bookreading/backend/internal/domain"
	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
)

// initSQLDB is a throwaway schema built from database/init.sql. The migrations
// alone do not have every chapters column yet (docs/UPGRADE-PLAN.md, "Schema drift").
func initSQLDB(t *testing.T) *sqlx.DB {
	t.Helper()
	admin := testDB(t)
	schema := "chapter_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	admin.MustExec("CREATE SCHEMA " + schema)
	t.Cleanup(func() { admin.MustExec("DROP SCHEMA " + schema + " CASCADE") })

	dsn, err := url.Parse(os.Getenv("BOOKREADING_TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	query := dsn.Query()
	query.Set("search_path", schema+",public")
	dsn.RawQuery = query.Encode()
	db, err := sqlx.Connect("postgres", dsn.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	initSQL, err := os.ReadFile("../../../../database/init.sql")
	if err != nil {
		t.Fatal(err)
	}
	db.MustExec(string(initSQL))
	return db
}

func TestTranslationReportBelongsToTheTextItWasMadeFor(t *testing.T) {
	ctx := context.Background()
	db := initSQLDB(t)
	repo := NewChapterRepository(db)
	novelID := "novel-" + uuid.NewString()
	db.MustExec(`INSERT INTO novels (id, title, original_title, author, source_url) VALUES ($1, 't', 't', 'a', 'https://example.test')`, novelID)
	chapter := &domain.Chapter{ID: uuid.NewString(), NovelID: novelID, ChapterNumber: 1, Title: "t", OriginalContent: "少年"}
	if err := repo.Create(ctx, chapter); err != nil {
		t.Fatal(err)
	}

	load := func() *domain.Chapter {
		t.Helper()
		got, err := repo.GetByID(ctx, chapter.ID)
		if err != nil || got == nil {
			t.Fatalf("GetByID: %v %v", got, err)
		}
		list, total, err := repo.ListByNovelID(ctx, novelID, 10, 0)
		if err != nil || total != 1 || len(list) != 1 {
			t.Fatalf("ListByNovelID: %v %d %v", list, total, err)
		}
		byNumber, err := repo.GetByNovelIDAndNumber(ctx, novelID, 1)
		if err != nil {
			t.Fatal(err)
		}
		has := got.TranslationReport != nil
		if (list[0].TranslationReport != nil) != has || (byNumber.TranslationReport != nil) != has {
			t.Fatal("the three ways to read a chapter disagree about its report")
		}
		return got
	}

	if load().TranslationReport != nil {
		t.Fatal("a new chapter has a report")
	}

	score := 55.0
	report := &domain.TranslationReport{ModelUsed: "m", QualityScore: &score, Grade: "D", Incomplete: true, Issues: []string{"หาย"}}
	if err := repo.SaveTranslation(ctx, chapter.ID, "คำแปล", report); err != nil {
		t.Fatal(err)
	}
	got := load()
	if got.Content != "คำแปล" || !got.IsTranslated || got.OriginalContent != "少年" {
		t.Fatalf("saved chapter: %+v", got)
	}
	if r := got.TranslationReport; r == nil || !r.Incomplete || *r.QualityScore != 55 || r.Issues[0] != "หาย" {
		t.Fatalf("saved report: %+v", got.TranslationReport)
	}

	// A text saved another way does not carry the old report.
	got.Content = "แก้เอง"
	if err := repo.Update(ctx, got); err != nil {
		t.Fatal(err)
	}
	if load().TranslationReport != nil {
		t.Fatal("an edited text still shows the report of the old one")
	}

	report.Incomplete = false
	if err := repo.SaveTranslation(ctx, chapter.ID, "คำแปลใหม่", report); err != nil {
		t.Fatal(err)
	}
	if r := load().TranslationReport; r == nil || r.Incomplete {
		t.Fatalf("second report: %+v", r)
	}
	if err := repo.SaveTranslation(ctx, chapter.ID, "คำแปลใหม่", nil); err != nil {
		t.Fatal(err)
	}
	if load().TranslationReport != nil {
		t.Fatal("a save without a report kept the old one")
	}
}

func TestStoryComesFromTheClosestChapterBefore(t *testing.T) {
	ctx := context.Background()
	db := initSQLDB(t)
	repo := NewChapterRepository(db)
	ids := map[string]string{}
	for _, novel := range []string{"one", "two"} {
		db.MustExec(`INSERT INTO novels (id, title, original_title, author, source_url) VALUES ($1, 't', 't', 'a', $2)`, novel, "https://example.test/"+novel)
	}
	for _, c := range []struct {
		novel  string
		number int
	}{{"one", 1}, {"one", 3}, {"one", 5}, {"two", 4}} {
		id := uuid.NewString()
		ids[c.novel+string(rune('0'+c.number))] = id
		if err := repo.Create(ctx, &domain.Chapter{ID: id, NovelID: c.novel, ChapterNumber: c.number, Title: "t"}); err != nil {
			t.Fatal(err)
		}
	}
	save := func(chapter, soFar string) {
		t.Helper()
		story := domain.Story{People: []domain.StoryPerson{{Name: "天火", Who: "มือสังหาร"}}, SoFar: soFar}
		if err := repo.SaveStory(ctx, ids[chapter], story); err != nil {
			t.Fatal(err)
		}
	}
	save("one1", "ร่างแรก")
	save("one1", "หนึ่ง")
	save("one3", "สาม")
	save("two4", "เรื่องอื่น")

	for before, want := range map[int]string{1: "", 2: "หนึ่ง", 3: "หนึ่ง", 4: "สาม", 5: "สาม", 9: "สาม"} {
		got, err := repo.StoryBefore(ctx, "one", before)
		if err != nil {
			t.Fatal(err)
		}
		if want == "" {
			if got != nil {
				t.Errorf("before %d: %+v, want nothing", before, got)
			}
			continue
		}
		if got == nil || got.Story.SoFar != want || got.ChapterNumber >= before || got.Story.People[0].Name != "天火" {
			t.Errorf("before %d: %+v, want %q", before, got, want)
		}
	}
	for _, unknown := range []string{uuid.NewString(), "not-a-uuid"} {
		if err := repo.SaveStory(ctx, unknown, domain.Story{SoFar: "x"}); err != domain.ErrNotFound {
			t.Errorf("SaveStory(%s): %v", unknown, err)
		}
	}
}

func TestCountBeforeWithGapsInTheNumbers(t *testing.T) {
	ctx := context.Background()
	db := initSQLDB(t)
	repo := NewChapterRepository(db)
	novelID := "novel-" + uuid.NewString()
	db.MustExec(`INSERT INTO novels (id, title, original_title, author, source_url) VALUES ($1, 't', 't', 'a', 'https://example.test')`, novelID)
	if got, err := repo.CountBefore(ctx, novelID, 5); err != nil || got != 0 {
		t.Fatalf("no chapters: %d %v", got, err)
	}
	for _, number := range []int{1, 2, 50, 51} {
		if err := repo.Create(ctx, &domain.Chapter{ID: uuid.NewString(), NovelID: novelID, ChapterNumber: number, Title: "t"}); err != nil {
			t.Fatal(err)
		}
	}
	for number, want := range map[int]int{-1: 0, 1: 0, 2: 1, 30: 2, 50: 2, 51: 3, 9999: 3} {
		if got, err := repo.CountBefore(ctx, novelID, number); err != nil || got != want {
			t.Errorf("CountBefore(%d) = %d %v, want %d", number, got, err, want)
		}
	}
}
