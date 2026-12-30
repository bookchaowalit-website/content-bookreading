// Package mailer sends mail over Resend's HTTPS API.
package mailer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/bookreading/backend/internal/domain"
)

const resendURL = "https://api.resend.com/emails"

type resend struct {
	url, key, from string
	client         *http.Client
}

// FromEnv returns nil when RESEND_API_KEY or MAIL_FROM is not set: the app then says that mail is not available.
func FromEnv(getenv func(string) string) domain.Mailer {
	key, from := getenv("RESEND_API_KEY"), getenv("MAIL_FROM")
	if key == "" || from == "" {
		return nil
	}
	return &resend{url: resendURL, key: key, from: from, client: &http.Client{Timeout: 15 * time.Second}}
}

func (m *resend) Send(ctx context.Context, to, subject, text string) error {
	body, err := json.Marshal(map[string]any{"from": m.from, "to": []string{to}, "subject": subject, "text": text})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+m.key)
	req.Header.Set("Content-Type", "application/json")
	res, err := m.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1<<16))
	if res.StatusCode >= 500 {
		return fmt.Errorf("mail service: status %d", res.StatusCode)
	}
	if res.StatusCode >= 300 {
		// Not the answer's text: it can repeat the address.
		return fmt.Errorf("%w: status %d", domain.ErrMailRefused, res.StatusCode)
	}
	return nil
}
