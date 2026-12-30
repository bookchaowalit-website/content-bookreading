package http

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/bookreading/backend/internal/domain"
)

// ai-service keeps a story to 60 names and 1,500 characters; this is well above it.
const (
	storyMaxBody   = 256 << 10
	storyMaxPeople = 200
)

// GetStoryBefore answers with the story up to the closest earlier chapter that has one; data is null when none has.
func (h *Handler) GetStoryBefore(w http.ResponseWriter, r *http.Request) {
	novelID := r.URL.Query().Get("novel_id")
	chapterNumber, err := strconv.Atoi(r.URL.Query().Get("chapter_number"))
	if novelID == "" || err != nil {
		h.respond(w, http.StatusBadRequest, Response{Error: "novel_id and a valid chapter_number are required"})
		return
	}
	story, err := h.chapterUsecase.StoryBefore(r.Context(), novelID, chapterNumber)
	if err != nil {
		h.respond(w, http.StatusInternalServerError, Response{Error: "Failed to get the story"})
		return
	}
	h.respond(w, http.StatusOK, Response{Success: true, Data: story})
}

// SaveStory keeps the story up to and with a chapter.
func (h *Handler) SaveStory(w http.ResponseWriter, r *http.Request) {
	var input struct {
		ChapterID string       `json:"chapter_id"`
		Story     domain.Story `json:"story"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, storyMaxBody)).Decode(&input); err != nil {
		h.respond(w, http.StatusBadRequest, Response{Error: "Invalid request body"})
		return
	}
	people := len(input.Story.People)
	if input.ChapterID == "" || people > storyMaxPeople || (people == 0 && input.Story.SoFar == "") {
		h.respond(w, http.StatusBadRequest, Response{Error: "chapter_id and a story are required"})
		return
	}
	if input.Story.People == nil {
		input.Story.People = []domain.StoryPerson{} // null would be refused by ai-service
	}
	switch err := h.chapterUsecase.SaveStory(r.Context(), input.ChapterID, input.Story); {
	case errors.Is(err, domain.ErrNotFound):
		h.respond(w, http.StatusNotFound, Response{Error: "Chapter not found"})
	case err != nil:
		h.respond(w, http.StatusInternalServerError, Response{Error: "Failed to save the story"})
	default:
		h.respond(w, http.StatusOK, Response{Success: true})
	}
}
