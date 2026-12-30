package usecase

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/bookreading/backend/internal/domain"
)

func TestMain(m *testing.M) {
	// Read once by the crypto package, so it is set before any test
	_ = os.Setenv("API_KEY_ENCRYPTION_KEY", strings.Repeat("0123456789abcdef", 2))
	os.Exit(m.Run())
}

type memoryAPIKeys map[string]domain.UserAPIKey

func (m memoryAPIKeys) Upsert(_ context.Context, k *domain.UserAPIKey) error {
	m[k.UserID+"/"+k.Provider] = *k
	return nil
}
func (m memoryAPIKeys) GetByUserID(_ context.Context, user string) (rows []domain.UserAPIKey, _ error) {
	for _, k := range m {
		if k.UserID == user {
			rows = append(rows, k)
		}
	}
	return rows, nil
}
func (m memoryAPIKeys) GetByKeyPrefix(_ context.Context, user, provider string) (*domain.UserAPIKey, error) {
	if k, ok := m[user+"/"+provider]; ok {
		return &k, nil
	}
	return nil, nil
}
func (m memoryAPIKeys) Delete(_ context.Context, user, provider string) error {
	delete(m, user+"/"+provider)
	return nil
}

func TestAPIKeysAreStoredEncryptedPerUser(t *testing.T) {
	ctx, repo := context.Background(), memoryAPIKeys{}
	uc := NewAPIKeyUseCase(repo)
	made := "made-up-" + strings.Repeat("k", 24)
	if err := uc.SaveAPIKey(ctx, "alice", "openai", made); err != nil {
		t.Fatal(err)
	}
	row := repo["alice/openai"]
	if strings.Contains(row.EncryptedKey, made) || row.KeyPrefix != made[:8] {
		t.Fatalf("stored as %+v", row)
	}
	if keys, err := uc.GetAPIKeys(ctx, "alice"); err != nil || len(keys) != 1 || keys["openai"] != made {
		t.Fatalf("alice: %d keys, %v", len(keys), err)
	}
	if keys, err := uc.GetAPIKeys(ctx, "bob"); err != nil || len(keys) != 0 {
		t.Fatalf("bob: %d keys, %v", len(keys), err)
	}
	// One that is not encrypted is not used or listed, and the other provider still works
	if err := uc.SaveAPIKey(ctx, "alice", "gemini", made); err != nil {
		t.Fatal(err)
	}
	row.EncryptedKey = made
	repo["alice/openai"] = row
	if keys, err := uc.GetAPIKeys(ctx, "alice"); err != nil || len(keys) != 1 || keys["gemini"] != made {
		t.Fatalf("with one unreadable: %d keys, %v", len(keys), err)
	}
	if rows, err := uc.GetAPIKeyPrefixes(ctx, "alice"); err != nil || len(rows) != 1 || rows[0].Provider != "gemini" {
		t.Fatalf("listed %v, %v", rows, err)
	}
}

func TestSaveAPIKeyRefusesWhatIsNotAKey(t *testing.T) {
	repo := memoryAPIKeys{}
	for _, key := range []string{"", "short", strings.Repeat("a", 513), "with space " + strings.Repeat("a", 20), strings.Repeat("a", 20) + "\"", strings.Repeat("ก", 20)} {
		if NewAPIKeyUseCase(repo).SaveAPIKey(context.Background(), "alice", "openai", key) == nil {
			t.Errorf("%q was stored", key)
		}
	}
	if NewAPIKeyUseCase(repo).SaveAPIKey(context.Background(), "alice", "other", strings.Repeat("a", 30)) == nil || len(repo) != 0 {
		t.Error("an unknown provider was stored")
	}
}
