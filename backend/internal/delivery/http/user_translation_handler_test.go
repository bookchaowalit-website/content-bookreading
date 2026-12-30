package http

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/bookreading/backend/internal/domain"
)

type fakeUserTranslations struct {
	domain.UserTranslationRepository
	savedFor []string
}

func (f *fakeUserTranslations) Save(_ context.Context, userID string, _ domain.UserTranslation) error {
	f.savedFor = append(f.savedFor, userID)
	return nil
}

func (f *fakeUserTranslations) Get(context.Context, string, string) (*domain.UserTranslation, error) {
	return &domain.UserTranslation{Content: "private"}, nil
}

func TestGetMyTranslationRefusesAnotherReadersPage(t *testing.T) {
	for reader, want := range map[string]int{"": http.StatusOK, "u": http.StatusOK, "other": http.StatusConflict} {
		h := &Handler{userTranslationRepo: &fakeUserTranslations{}}
		w := httptest.NewRecorder()
		h.GetMyTranslation(w, httptest.NewRequest(http.MethodGet, "/?chapter_id=c&reader_id="+reader, nil).WithContext(context.WithValue(context.Background(), UserIDKey, "u")))
		if shown := strings.Contains(w.Body.String(), "private"); w.Code != want || shown != (want == http.StatusOK) {
			t.Fatalf("page of %q: code %d, body %s", reader, w.Code, w.Body)
		}
	}
}

func TestSaveMyTranslationRefusesAnotherReadersPage(t *testing.T) {
	for name, c := range map[string]struct {
		reader string
		want   int
	}{
		"own page":            {`,"reader_id":"u"`, http.StatusOK},
		"page does not say":   {"", http.StatusOK},
		"someone else's page": {`,"reader_id":"other"`, http.StatusConflict},
	} {
		t.Run(name, func(t *testing.T) {
			repo := &fakeUserTranslations{}
			h := &Handler{userTranslationRepo: repo}
			body := strings.NewReader(`{"chapter_id":"c","translated_text":"t"` + c.reader + `}`)
			w := httptest.NewRecorder()
			h.SaveMyTranslation(w, httptest.NewRequest(http.MethodPost, "/", body).WithContext(context.WithValue(context.Background(), UserIDKey, "u")))
			if saved := len(repo.savedFor) == 1; w.Code != c.want || saved != (c.want == http.StatusOK) {
				t.Fatalf("code %d, saved for %v", w.Code, repo.savedFor)
			}
		})
	}
}
