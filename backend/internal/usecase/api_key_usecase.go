package usecase

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"slices"

	"github.com/bookreading/backend/internal/crypto"
	"github.com/bookreading/backend/internal/domain"
)

// ErrAPIKeyStorage means keys cannot be kept safely (no usable API_KEY_ENCRYPTION_KEY).
var ErrAPIKeyStorage = errors.New("API key storage is not available")

// Providers whose keys a user can store
var apiKeyProviders = []string{"openai", "gemini"}

// The shape of both providers' keys. It also keeps a key free of anything JSON
// would escape, so the proxy can find it in an answer and take it out.
var allowedShape = regexp.MustCompile(`^[A-Za-z0-9._-]{20,512}$`)

// APIKeyUseCase handles user API key management
type APIKeyUseCase struct {
	repo domain.APIKeyRepository
}

// NewAPIKeyUseCase creates a new API key use case
func NewAPIKeyUseCase(repo domain.APIKeyRepository) *APIKeyUseCase {
	return &APIKeyUseCase{repo: repo}
}

// SaveAPIKey saves an API key for a user (encrypted)
func (uc *APIKeyUseCase) SaveAPIKey(ctx context.Context, userID, provider, apiKey string) error {
	if userID == "" {
		return errors.New("user_id is required")
	}
	if provider == "" {
		return errors.New("provider is required")
	}
	if apiKey == "" {
		return errors.New("api_key is required")
	}

	// Validate provider
	if !slices.Contains(apiKeyProviders, provider) {
		return fmt.Errorf("invalid provider: %s", provider)
	}

	if !allowedShape.MatchString(apiKey) {
		return errors.New("invalid API key format")
	}

	// Never stored without encryption
	encryptedKey, err := crypto.Encrypt(apiKey)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrAPIKeyStorage, err)
	}

	key := &domain.UserAPIKey{
		UserID:       userID,
		Provider:     provider,
		KeyPrefix:    apiKey[:8], // for display
		EncryptedKey: encryptedKey,
	}

	return uc.repo.Upsert(ctx, key)
}

// GetAPIKeyPrefixes returns the key prefixes (not actual keys) for display
func (uc *APIKeyUseCase) GetAPIKeyPrefixes(ctx context.Context, userID string) ([]domain.UserAPIKey, error) {
	if userID == "" {
		return nil, errors.New("user_id is required")
	}

	return uc.repo.GetByUserID(ctx, userID)
}

// GetAPIKey retrieves the actual API key (for server-side use only)
func (uc *APIKeyUseCase) GetAPIKey(ctx context.Context, userID, provider string) (string, error) {
	if userID == "" || provider == "" {
		return "", errors.New("user_id and provider are required")
	}

	key, err := uc.repo.GetByKeyPrefix(ctx, userID, provider)
	if err != nil {
		return "", fmt.Errorf("failed to get API key: %w", err)
	}
	if key == nil {
		return "", nil // No key stored
	}

	decryptedKey, err := crypto.Decrypt(key.EncryptedKey)
	if err != nil {
		return "", fmt.Errorf("stored %s key: %w", provider, err)
	}

	return decryptedKey, nil
}

// GetAPIKeys retrieves every key the user stored, by provider (for server-side use only)
func (uc *APIKeyUseCase) GetAPIKeys(ctx context.Context, userID string) (map[string]string, error) {
	keys := map[string]string{}
	for _, provider := range apiKeyProviders {
		key, err := uc.GetAPIKey(ctx, userID, provider)
		if err != nil {
			return nil, err
		}
		if key != "" {
			keys[provider] = key
		}
	}
	return keys, nil
}

// DeleteAPIKey removes an API key
func (uc *APIKeyUseCase) DeleteAPIKey(ctx context.Context, userID, provider string) error {
	return uc.repo.Delete(ctx, userID, provider)
}
