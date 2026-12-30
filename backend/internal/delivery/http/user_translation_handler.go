package http

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/bookreading/backend/internal/domain"
)

// The longest chapters are about 100 KB in Thai.
const userTranslationMaxBody = 1 << 20

// otherReader refuses a page opened by someone else: another tab may have signed a second reader in since.
func (h *Handler) otherReader(w http.ResponseWriter, pageOf, userID string) bool {
	if pageOf == "" || pageOf == userID {
		return false
	}
	h.respond(w, http.StatusConflict, Response{Error: "Signed in as another reader"})
	return true
}

// GetMyTranslation answers with the caller's own translation of a chapter; data is absent when there is none.
func (h *Handler) GetMyTranslation(w http.ResponseWriter, r *http.Request) {
	userID, _ := r.Context().Value(UserIDKey).(string)
	chapterID := r.URL.Query().Get("chapter_id")
	if chapterID == "" {
		h.respond(w, http.StatusBadRequest, Response{Error: "chapter_id is required"})
		return
	}
	if h.otherReader(w, r.URL.Query().Get("reader_id"), userID) {
		return
	}
	t, err := h.userTranslationRepo.Get(r.Context(), userID, chapterID)
	if err != nil {
		h.respond(w, http.StatusInternalServerError, Response{Error: "Failed to get the translation"})
		return
	}
	if t == nil {
		h.respond(w, http.StatusOK, Response{Success: true})
		return
	}
	h.respond(w, http.StatusOK, Response{Success: true, Data: t})
}

// SaveMyTranslation keeps a translation for the caller only; the shared chapter text does not change.
func (h *Handler) SaveMyTranslation(w http.ResponseWriter, r *http.Request) {
	userID, _ := r.Context().Value(UserIDKey).(string)
	var input struct {
		ChapterID      string                    `json:"chapter_id"`
		TranslatedText string                    `json:"translated_text"`
		Report         *domain.TranslationReport `json:"report"`
		ReaderID       string                    `json:"reader_id"` // Whose page it was made on
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, userTranslationMaxBody)).Decode(&input); err != nil {
		h.respond(w, http.StatusBadRequest, Response{Error: "Invalid request body"})
		return
	}
	if input.ChapterID == "" || strings.TrimSpace(input.TranslatedText) == "" {
		h.respond(w, http.StatusBadRequest, Response{Error: "chapter_id and translated_text are required"})
		return
	}
	if h.otherReader(w, input.ReaderID, userID) {
		return
	}
	err := h.userTranslationRepo.Save(r.Context(), userID, domain.UserTranslation{
		ChapterID: input.ChapterID, Content: input.TranslatedText, Report: input.Report,
	})
	switch {
	case errors.Is(err, domain.ErrNotFound):
		h.respond(w, http.StatusNotFound, Response{Error: "Chapter not found"})
	case err != nil:
		h.respond(w, http.StatusInternalServerError, Response{Error: "Failed to save the translation"})
	default:
		h.respond(w, http.StatusOK, Response{Success: true})
	}
}
