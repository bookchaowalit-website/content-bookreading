package mailer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/bookreading/backend/internal/domain"
)

func TestFromEnvNeedsBothSettings(t *testing.T) {
	for _, env := range []map[string]string{{}, {"RESEND_API_KEY": "k"}, {"MAIL_FROM": "a@example.test"}} {
		if FromEnv(func(k string) string { return env[k] }) != nil {
			t.Errorf("%d settings: want no mailer", len(env))
		}
	}
}

func TestSend(t *testing.T) {
	status := http.StatusOK
	var got map[string]any
	var auth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(status)
	}))
	defer srv.Close()
	m := &resend{url: srv.URL, key: "k", from: "a@example.test", client: srv.Client()}
	if err := m.Send(context.Background(), "b@example.test", "s", "t"); err != nil {
		t.Fatal(err)
	}
	if auth != "Bearer k" || got["from"] != "a@example.test" || got["subject"] != "s" || got["to"].([]any)[0] != "b@example.test" {
		t.Fatalf("sent %v", got)
	}
	status = http.StatusForbidden
	if err := m.Send(context.Background(), "b@example.test", "s", "t"); !errors.Is(err, domain.ErrMailRefused) {
		t.Fatalf("refused: %v", err)
	}
	status = http.StatusBadGateway // may have been sent all the same
	if err := m.Send(context.Background(), "b@example.test", "s", "t"); err == nil || errors.Is(err, domain.ErrMailRefused) {
		t.Fatalf("unknown outcome: %v", err)
	}
}
