package http

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/bookreading/backend/internal/domain"
	"github.com/bookreading/backend/internal/usecase"
)

// GetTranslationQueue tells how far a novel's queue is, and what a start from a chapter on would take.
func (h *Handler) GetTranslationQueue(w http.ResponseWriter, r *http.Request) {
	novelID := r.URL.Query().Get("novel_id")
	from, err := strconv.Atoi(r.URL.Query().Get("from_chapter"))
	if novelID == "" || err != nil {
		h.respond(w, http.StatusBadRequest, Response{Error: "novel_id and a valid from_chapter are required"})
		return
	}
	state, err := h.translateAhead.State(r.Context(), novelID, from)
	if err != nil {
		h.respond(w, http.StatusInternalServerError, Response{Error: "Failed to get the queue"})
		return
	}
	h.respond(w, http.StatusOK, Response{Success: true, Data: state})
}

// ChangeTranslationQueue starts or pauses the queue. It runs on the caller's own stored AI key.
func (h *Handler) ChangeTranslationQueue(w http.ResponseWriter, r *http.Request) {
	userID, _ := r.Context().Value(UserIDKey).(string)
	var input struct {
		NovelID     string              `json:"novel_id"`
		Action      string              `json:"action"`
		FromChapter int                 `json:"from_chapter"`
		Options     domain.QueueOptions `json:"options"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&input); err != nil {
		h.respond(w, http.StatusBadRequest, Response{Error: "Invalid request body"})
		return
	}
	var err error
	switch {
	case input.NovelID != "" && input.Action == "pause":
		err = h.translateAhead.Pause(r.Context(), input.NovelID)
	case input.NovelID != "" && input.Action == "start" && input.FromChapter > 0:
		err = h.translateAhead.Start(r.Context(), domain.TranslationQueue{
			NovelID: input.NovelID, UserID: userID, FromChapter: input.FromChapter, Options: input.Options,
		})
	default:
		h.respond(w, http.StatusBadRequest, Response{Error: "novel_id, from_chapter and the action start or pause are required"})
		return
	}
	switch {
	case errors.Is(err, usecase.ErrNoAPIKey):
		h.respond(w, http.StatusBadRequest, Response{Error: domain.QueueReasonNoKey})
	case errors.Is(err, usecase.ErrNothingToTranslate):
		h.respond(w, http.StatusConflict, Response{Error: "NOTHING_LEFT"})
	case err != nil:
		log.Printf("[ERROR] translation queue: %v", err)
		h.respond(w, http.StatusInternalServerError, Response{Error: "Failed to change the queue"})
	default:
		h.respond(w, http.StatusOK, Response{Success: true})
	}
}
