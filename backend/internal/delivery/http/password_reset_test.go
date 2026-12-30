package http

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/bookreading/backend/internal/domain"
	"github.com/bookreading/backend/internal/usecase"
)

type fakeResets struct {
	links map[string]string // token hash -> user
	users *fakeUserRepo
	used  bool
}

func (f *fakeResets) Create(_ context.Context, userID, hash string, _ time.Time) (bool, error) {
	f.links[hash] = userID
	return true, nil
}

func (f *fakeResets) Use(_ context.Context, hash, password string, _ time.Time) error {
	id, ok := f.links[hash]
	if !ok {
		return domain.ErrNotFound
	}
	delete(f.links, hash)
	f.users.users[id].PasswordHash = password
	f.used = true
	return nil
}

func (f *fakeResets) Drop(_ context.Context, hash string) error { delete(f.links, hash); return nil }

func (f *fakeResets) PasswordState(_ context.Context, id string) (string, bool, error) {
	u, ok := f.users.users[id]
	if !ok {
		return "", false, domain.ErrNotFound
	}
	return u.PasswordHash, f.used, nil
}

type fakeMailer chan string

func (m fakeMailer) Send(_ context.Context, to, _, text string) error {
	m <- to + " " + text
	return nil
}

func post(h http.HandlerFunc, body string) int {
	w := httptest.NewRecorder()
	h(w, httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body)))
	return w.Code
}

func TestPasswordResetByMail(t *testing.T) {
	user := &domain.User{ID: "u", Email: "reader@example.test"}
	repo := newFakeUserRepo(user)
	users := usecase.NewUserUsecase(repo, nil, nil, "fixture-jwt-secret")
	h := &Handler{userUsecase: users}

	if code := post(h.ForgotPassword, `{"email":"reader@example.test"}`); code != http.StatusServiceUnavailable {
		t.Fatalf("without mail: %d", code)
	}
	resets := &fakeResets{links: map[string]string{}, users: repo}
	mails := make(fakeMailer, 2)
	users.SetPasswordResets(resets, mails, "https://site.test/")

	oldSession, _ := users.GenerateToken(user)
	inside := func(token string) int {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		h.AuthMiddleware(func(w http.ResponseWriter, _ *http.Request) {})(w, r)
		return w.Code
	}
	if code := inside(oldSession); code != http.StatusOK {
		t.Fatalf("session before the reset: %d", code)
	}

	if code := post(h.ForgotPassword, `{"email":"nobody@example.test"}`); code != http.StatusOK {
		t.Fatalf("an unknown address must get the same answer: %d", code)
	}
	if code := post(h.ForgotPassword, `{"email":"reader@example.test"}`); code != http.StatusOK {
		t.Fatalf("ask: %d", code)
	}
	var mail string
	select {
	case mail = <-mails:
	case <-time.After(5 * time.Second):
		t.Fatal("no mail")
	}
	_, after, found := strings.Cut(mail, "https://site.test/reset-password#")
	if !found || !strings.HasPrefix(mail, "reader@example.test ") {
		t.Fatalf("mail: %s", mail)
	}
	secret := strings.Fields(after)[0]
	if _, stored := resets.links[secret]; stored {
		t.Fatal("the secret itself is stored")
	}

	if code := post(h.ResetPassword, `{"token":"`+secret+`","password":"short"}`); code != http.StatusBadRequest {
		t.Fatalf("short password: %d", code)
	}
	if code := post(h.ResetPassword, `{"token":"wrong","password":"fixture-new-1"}`); code != http.StatusGone {
		t.Fatalf("wrong link: %d", code)
	}
	if code := post(h.ResetPassword, `{"token":"`+secret+`","password":"fixture-new-1"}`); code != http.StatusOK {
		t.Fatalf("reset: %d", code)
	}
	if code := post(h.ResetPassword, `{"token":"`+secret+`","password":"fixture-new-2"}`); code != http.StatusGone {
		t.Fatalf("the link worked twice: %d", code)
	}
	in, err := users.Login(context.Background(), usecase.LoginInput{Email: user.Email, Password: "fixture-new-1"})
	if err != nil {
		t.Fatal(err)
	}
	if code := inside(in.Token); code != http.StatusOK {
		t.Fatalf("session after the reset: %d", code)
	}
	if code := inside(oldSession); code != http.StatusUnauthorized {
		t.Fatalf("a session from before the reset still works: %d", code)
	}
	delete(repo.users, user.ID)
	if code := inside(in.Token); code != http.StatusUnauthorized {
		t.Fatalf("the session of a deleted account still works: %d", code)
	}
}

func TestCheckoutOfADeletedAccountIsCanceled(t *testing.T) {
	t.Setenv("STRIPE_WEBHOOK_SECRET", testWebhookSecret)
	t.Setenv("FRONTEND_URL", "https://site.test")
	for name, c := range map[string]struct {
		site string
		want int
	}{"ours": {"https://site.test", 1}, "another app on the same Stripe account": {"", 0}} {
		t.Run(name, func(t *testing.T) {
			h := NewPaymentHandlerWithPlans(newFakeUserRepo(), nil)
			var canceled []string
			h.cancelNow = func(id string) error { canceled = append(canceled, id); return nil }
			payload, sig := signedEvent(t, "checkout.session.completed", map[string]any{
				"id": "cs_1", "object": "checkout.session", "subscription": "sub_9",
				"metadata": map[string]string{"user_id": "gone", "plan": "pro", "site": c.site},
			})
			if code := postWebhook(t, h, payload, sig); code != http.StatusOK || len(canceled) != c.want {
				t.Fatalf("code %d, canceled %v", code, canceled)
			}
		})
	}
}
