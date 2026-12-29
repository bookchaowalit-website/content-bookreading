package postgres

import (
	"context"
	"database/sql"
	"github.com/bookreading/backend/internal/domain"
	"github.com/jmoiron/sqlx"
)

// A chapter with the report of its current text, if there is one.
const selectChapter = `
	SELECT c.*, r.report AS translation_report
	FROM chapters c
	LEFT JOIN chapter_translation_reports r ON r.chapter_id = c.id AND r.content_md5 = md5(c.content)
`

type chapterRepository struct {
	db *sqlx.DB
}

func NewChapterRepository(db *sqlx.DB) domain.ChapterRepository {
	return &chapterRepository{db: db}
}

func (r *chapterRepository) Create(ctx context.Context, chapter *domain.Chapter) error {
	query := `
		INSERT INTO chapters (id, novel_id, chapter_number, title, original_title, source_url, content, original_content, word_count, is_translated, is_scraped)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
	`
	_, err := r.db.ExecContext(ctx, query,
		chapter.ID, chapter.NovelID, chapter.ChapterNumber, chapter.Title,
		chapter.OriginalTitle, chapter.SourceURL, chapter.Content,
		chapter.OriginalContent, chapter.WordCount, chapter.IsTranslated, chapter.IsScraped,
	)
	return err
}

func (r *chapterRepository) GetByID(ctx context.Context, id string) (*domain.Chapter, error) {
	query := selectChapter + `WHERE c.id = $1`
	chapter := &domain.Chapter{}
	err := r.db.GetContext(ctx, chapter, query, id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return chapter, err
}

func (r *chapterRepository) ListByNovelID(ctx context.Context, novelID string, limit, offset int) ([]*domain.Chapter, int, error) {
	query := selectChapter + `WHERE c.novel_id = $1 ORDER BY c.chapter_number ASC LIMIT $2 OFFSET $3`
	countQuery := `SELECT COUNT(*) FROM chapters WHERE novel_id = $1`

	chapters := make([]*domain.Chapter, 0)
	err := r.db.SelectContext(ctx, &chapters, query, novelID, limit, offset)
	if err != nil {
		return nil, 0, err
	}

	var total int
	err = r.db.GetContext(ctx, &total, countQuery, novelID)
	if err != nil {
		return nil, 0, err
	}

	return chapters, total, nil
}

func (r *chapterRepository) Update(ctx context.Context, chapter *domain.Chapter) error {
	query := `
		UPDATE chapters 
		SET title = $2, original_title = $3, source_url = $4, content = $5, 
		    original_content = $6, word_count = $7, is_translated = $8, is_scraped = $9
		WHERE id = $1
	`
	_, err := r.db.ExecContext(ctx, query,
		chapter.ID, chapter.Title, chapter.OriginalTitle, chapter.SourceURL,
		chapter.Content, chapter.OriginalContent, chapter.WordCount,
		chapter.IsTranslated, chapter.IsScraped,
	)
	return err
}

func (r *chapterRepository) SaveTranslation(ctx context.Context, chapterID, text string, report *domain.TranslationReport) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx, `UPDATE chapters SET content = $2, is_translated = TRUE WHERE id = $1`, chapterID, text); err != nil {
		return err
	}
	if report == nil {
		_, err = tx.ExecContext(ctx, `DELETE FROM chapter_translation_reports WHERE chapter_id = $1`, chapterID)
	} else {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO chapter_translation_reports (chapter_id, content_md5, report)
			VALUES ($1, md5($2::text), $3)
			ON CONFLICT (chapter_id) DO UPDATE
			SET content_md5 = EXCLUDED.content_md5, report = EXCLUDED.report, updated_at = NOW()
		`, chapterID, text, report)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (r *chapterRepository) GetByNovelIDAndNumber(ctx context.Context, novelID string, chapterNumber int) (*domain.Chapter, error) {
	query := selectChapter + `WHERE c.novel_id = $1 AND c.chapter_number = $2`
	chapter := &domain.Chapter{}
	err := r.db.GetContext(ctx, chapter, query, novelID, chapterNumber)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return chapter, err
}
