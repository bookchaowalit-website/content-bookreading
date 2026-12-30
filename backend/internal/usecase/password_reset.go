package usecase

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/bookreading/backend/internal/domain"
	"golang.org/x/crypto/bcrypt"
)

const resetLinkLife = time.Hour

// SetPasswordResets turns on choosing a new password. Without a mailer or a site address no link can be sent, but
// sessions from before an earlier reset still end.
func (u *UserUsecase) SetPasswordResets(repo domain.PasswordResetRepository, mailer domain.Mailer, site string) {
	u.resets, u.mailer, u.site = repo, mailer, strings.TrimRight(site, "/")
}

// CanSendResetLinks reports whether a link can reach a reader.
func (u *UserUsecase) CanSendResetLinks() bool {
	return u.resets != nil && u.mailer != nil && u.site != ""
}

// SendResetLink mails a link to the account with this address. An unknown address is no error, and neither is asking
// too often: the caller must answer the same in every case, or it would tell who has an account.
func (u *UserUsecase) SendResetLink(ctx context.Context, email string) error {
	user, err := u.userRepo.GetByEmail(ctx, email)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && user == nil) {
		return nil
	}
	if err != nil {
		return err
	}
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return err
	}
	token := base64.RawURLEncoding.EncodeToString(secret)
	made, err := u.resets.Create(ctx, user.ID, hashResetToken(token), time.Now().Add(resetLinkLife))
	if err != nil || !made {
		return err
	}
	// After "#", so the secret is in no server's log.
	link := fmt.Sprintf("%s/reset-password#%s", u.site, token)
	return u.mailer.Send(ctx, user.Email, "ตั้งรหัสผ่านใหม่ BookReading",
		"มีคำขอตั้งรหัสผ่านใหม่ของบัญชี BookReading นี้\n\nเปิดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่ (ใช้ได้ 1 ชั่วโมง ครั้งเดียว):\n"+
			link+"\n\nถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้")
}

// ResetPassword sets the password by a mailed link; domain.ErrNotFound when the link is no longer good.
func (u *UserUsecase) ResetPassword(ctx context.Context, token, password string) error {
	if u.resets == nil {
		return domain.ErrNotFound
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	return u.resets.Use(ctx, hashResetToken(token), string(hash), time.Now())
}

// SessionStillGood is false for a session from before the last password reset: whoever had the old password is out.
func (u *UserUsecase) SessionStillGood(ctx context.Context, claims *Claims) (bool, error) {
	if u.resets == nil {
		return true, nil
	}
	at, err := u.resets.LastUsed(ctx, claims.UserID)
	if err != nil || at.IsZero() {
		return err == nil, err
	}
	// Sessions carry whole seconds.
	return claims.IssuedAt != nil && !claims.IssuedAt.Before(at.Truncate(time.Second)), nil
}

func hashResetToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
