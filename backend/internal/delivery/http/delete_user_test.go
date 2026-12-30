package http

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/bookreading/backend/internal/domain"
	"github.com/bookreading/backend/internal/usecase"
)

func TestDeleteUserKeepsAnAccountThatIsStillPaying(t *testing.T) {
	sub := "sub_1"
	for name, c := range map[string]struct {
		user *domain.User
		want int
	}{
		"free":     {&domain.User{ID: "u", SubscriptionStatus: "active"}, http.StatusOK},
		"paying":   {&domain.User{ID: "u", SubscriptionStatus: "active", StripeSubscriptionID: &sub}, http.StatusConflict},
		"past due": {&domain.User{ID: "u", SubscriptionStatus: "past_due", StripeSubscriptionID: &sub}, http.StatusConflict},
		"canceled": {&domain.User{ID: "u", SubscriptionStatus: "canceled", StripeSubscriptionID: &sub}, http.StatusOK},
	} {
		t.Run(name, func(t *testing.T) {
			repo := newFakeUserRepo(c.user)
			h := &Handler{userUsecase: usecase.NewUserUsecase(repo, nil, nil, "fixture-jwt-secret")}
			w := httptest.NewRecorder()
			h.DeleteUser(w, httptest.NewRequest(http.MethodDelete, "/", nil).WithContext(context.WithValue(context.Background(), UserIDKey, "u")))
			if _, left := repo.users["u"]; w.Code != c.want || left != (c.want != http.StatusOK) {
				t.Fatalf("code %d, account left: %v", w.Code, left)
			}
		})
	}
}
