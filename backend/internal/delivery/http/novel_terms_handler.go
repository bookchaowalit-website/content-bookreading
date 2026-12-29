package http

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/bookreading/backend/internal/domain"
)

const novelTermsMaxBody = 1 << 20

// GetNovelTerms lists the names and terms every chapter of a novel is translated with.
func (h *Handler) GetNovelTerms(w http.ResponseWriter, r *http.Request) {
	novelID := r.URL.Query().Get("novel_id")
	if novelID == "" {
		h.respond(w, http.StatusBadRequest, Response{Error: "novel_id is required"})
		return
	}
	terms, err := h.terminologyUseCase.GetTerminology(r.Context(), novelID)
	if err != nil {
		h.respond(w, http.StatusInternalServerError, Response{Error: "Failed to get terms"})
		return
	}
	h.respond(w, http.StatusOK, Response{Success: true, Data: terms})
}

// SaveNovelTerms adds or changes terms and answers with the novel's whole glossary.
func (h *Handler) SaveNovelTerms(w http.ResponseWriter, r *http.Request) {
	var input struct {
		NovelID   string                `json:"novel_id"`
		Terms     []*domain.Terminology `json:"terms"`
		Suggested bool                  `json:"suggested"` // found by the AI: never replaces a term the novel has
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, novelTermsMaxBody)).Decode(&input); err != nil {
		h.respond(w, http.StatusBadRequest, Response{Error: "Invalid request body"})
		return
	}
	for _, term := range input.Terms {
		if term == nil {
			h.respond(w, http.StatusBadRequest, Response{Error: "Invalid request body"})
			return
		}
	}
	terms, err := h.terminologyUseCase.SaveNovelTerms(r.Context(), input.NovelID, input.Terms, input.Suggested)
	if err != nil {
		h.respondTermError(w, err, "Failed to save terms")
		return
	}
	h.respond(w, http.StatusOK, Response{Success: true, Data: terms})
}

func (h *Handler) DeleteNovelTerm(w http.ResponseWriter, r *http.Request) {
	if err := h.terminologyUseCase.DeleteTerminology(r.Context(), r.URL.Query().Get("id")); err != nil {
		h.respondTermError(w, err, "Failed to delete term")
		return
	}
	h.respond(w, http.StatusOK, Response{Success: true})
}

func (h *Handler) respondTermError(w http.ResponseWriter, err error, message string) {
	switch {
	case errors.Is(err, domain.ErrInvalidInput):
		h.respond(w, http.StatusBadRequest, Response{Error: err.Error()})
	case errors.Is(err, domain.ErrNotFound):
		h.respond(w, http.StatusNotFound, Response{Error: "Not found"})
	default:
		h.respond(w, http.StatusInternalServerError, Response{Error: message})
	}
}
