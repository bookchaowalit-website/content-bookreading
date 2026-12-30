package http

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/bookreading/backend/internal/domain"
	"github.com/bookreading/backend/internal/infrastructure/aiservice"
	"github.com/bookreading/backend/internal/usecase"
)

// Made up: the shape of a key, and nobody's
var storedOpenAI = "stored-" + strings.Repeat("a", 24)

func withStoredKeys(p *AIProxyHandler, keys map[string]string, err error) (asked *string) {
	asked = new(string)
	p.keys = func(_ context.Context, userID string) (map[string]string, error) {
		*asked = userID
		return keys, err
	}
	return asked
}

func signedIn(token string) func(*http.Request) {
	return func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+token) }
}

func TestProxyAddsTheStoredKeysOfTheSignedInUser(t *testing.T) {
	p, up, token := newAIProxyFixture(t)
	asked := withStoredKeys(p, map[string]string{"openai": storedOpenAI}, nil)
	for path, route := range aiProxyRoutes {
		if route.method != http.MethodPost || route.admin {
			continue
		}
		before := len(up.snapshot())
		body := `{"text":"\u4ed6 <b>","chapter_number":12345678901234567,"openai_api_key":"left-in-an-old-browser","gemini_api_key":"typed"}`
		w := serveAI(p, http.MethodPost, AIProxyPrefix+path, body, signedIn(token))
		if w.Code != http.StatusOK || len(up.snapshot()) != before+1 {
			t.Fatalf("%s: %d", path, w.Code)
		}
		sent := up.snapshot()[before].body
		if !route.userKeys {
			if sent != body {
				t.Errorf("%s was changed: %s", path, sent)
			}
			continue
		}
		var got map[string]any
		if err := json.Unmarshal([]byte(sent), &got); err != nil {
			t.Fatal(err)
		}
		if *asked != "user-1" || got["openai_api_key"] != storedOpenAI || got["gemini_api_key"] != "typed" || got["text"] != "他 <b>" {
			t.Errorf("%s for %q got %v", path, *asked, got)
		}
		if !strings.Contains(sent, "12345678901234567") {
			t.Errorf("%s: number changed: %s", path, sent)
		}
	}
}

func TestProxyLeavesOtherBodiesToAIService(t *testing.T) {
	keys := map[string]string{"openai": storedOpenAI}
	for _, body := range []string{"", "null", "[1]", "{broken", `"text"`} {
		if got := string(withUserKeys([]byte(body), keys)); got != body {
			t.Errorf("%q became %q", body, got)
		}
	}
	if got := string(withUserKeys([]byte(`{"a": 1}`), nil)); got != `{"a": 1}` {
		t.Errorf("without keys: %q", got)
	}
}

func TestProxyNeverAnswersWithAStoredKey(t *testing.T) {
	// ai-service refuses a request by quoting it, as FastAPI does
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in json.RawMessage
		_ = json.NewDecoder(r.Body).Decode(&in)
		w.WriteHeader(http.StatusUnprocessableEntity)
		_ = json.NewEncoder(w).Encode(map[string]any{"detail": "field required", "input": in})
	}))
	defer srv.Close()
	p, _, token := newAIProxyFixture(t)
	p.ai = aiservice.NewAIServiceClient(srv.URL, aiProxyServiceToken)
	withStoredKeys(p, map[string]string{"openai": storedOpenAI}, nil)
	w := serveAI(p, http.MethodPost, AIProxyPrefix+"/translate/agentic", `{}`, signedIn(token))
	if w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Body.String(), "field required") {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if strings.Contains(w.Body.String(), storedOpenAI) {
		t.Fatal("the stored key is in the answer")
	}
	if w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal("a browser may guess the type of the answer")
	}
}

func TestProxyStopsWhenStoredKeysCannotBeRead(t *testing.T) {
	p, up, token := newAIProxyFixture(t)
	withStoredKeys(p, nil, errors.New("damaged"))
	w := serveAI(p, http.MethodPost, AIProxyPrefix+"/translate/agentic", `{"text":"x"}`, signedIn(token))
	if w.Code != http.StatusServiceUnavailable || len(up.snapshot()) != 0 {
		t.Fatalf("%d, %d calls", w.Code, len(up.snapshot()))
	}
}

type memoryKeys map[string]domain.UserAPIKey

func (m memoryKeys) Upsert(_ context.Context, k *domain.UserAPIKey) error {
	m[k.UserID+k.Provider] = *k
	return nil
}
func (m memoryKeys) GetByUserID(context.Context, string) ([]domain.UserAPIKey, error) {
	return nil, nil
}
func (m memoryKeys) GetByKeyPrefix(_ context.Context, user, provider string) (*domain.UserAPIKey, error) {
	if k, ok := m[user+provider]; ok {
		return &k, nil
	}
	return nil, nil
}
func (m memoryKeys) Delete(_ context.Context, user, provider string) error {
	delete(m, user+provider)
	return nil
}

// This package's tests run without API_KEY_ENCRYPTION_KEY.
func TestAKeyIsNotStoredWithoutEncryption(t *testing.T) {
	repo := memoryKeys{}
	err := usecase.NewAPIKeyUseCase(repo).SaveAPIKey(context.Background(), "user-1", "openai", storedOpenAI)
	if !errors.Is(err, usecase.ErrAPIKeyStorage) || len(repo) != 0 {
		t.Fatalf("%v, stored %d", err, len(repo))
	}
}
