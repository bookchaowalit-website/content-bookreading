package crypto

import (
	"encoding/base64"
	"strings"
	"testing"
)

const rawKey = "0123456789abcdef0123456789abcdef" // 32 bytes

func TestNewAEADKeyFormats(t *testing.T) {
	if _, err := newAEAD(""); err == nil {
		t.Fatal("empty key must be rejected")
	}
	if _, err := newAEAD("short"); err == nil {
		t.Fatal("short non-base64 key must be rejected")
	}
	if _, err := newAEAD(base64.StdEncoding.EncodeToString([]byte("too-short"))); err == nil {
		t.Fatal("base64 key that is not 32 bytes must be rejected")
	}
	if _, err := newAEAD(rawKey); err != nil {
		t.Fatalf("raw 32-byte key: %v", err)
	}
	if _, err := newAEAD(base64.StdEncoding.EncodeToString([]byte(rawKey))); err != nil {
		t.Fatalf("base64 32-byte key: %v", err)
	}
}

func TestEncryptDecryptRoundTrip(t *testing.T) {
	aead, err := newAEAD(rawKey)
	if err != nil {
		t.Fatal(err)
	}
	secret := "sk-test-value-1234567890"
	enc, err := encryptWith(aead, secret)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(enc, secret) {
		t.Fatal("ciphertext must not contain the plaintext")
	}
	enc2, _ := encryptWith(aead, secret)
	if enc == enc2 {
		t.Fatal("random nonce must make ciphertexts differ")
	}
	if got, err := decryptWith(aead, enc); err != nil || got != secret {
		t.Fatalf("round trip = %q, %v, want %q", got, err, secret)
	}
}

func TestDecryptRefusesWhatIsNotEncrypted(t *testing.T) {
	aead, err := newAEAD(rawKey)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []string{"", "not-base64!", "abcd", strings.Repeat("abcd", 10)} {
		if got, err := decryptWith(aead, c); err == nil || got != "" {
			t.Errorf("decryptWith(%q) = %q, %v, want an error", c, got, err)
		}
	}
}

func TestDecryptWithWrongKeyIsAnError(t *testing.T) {
	a, err := newAEAD(rawKey)
	if err != nil {
		t.Fatal(err)
	}
	b, err := newAEAD("fedcba9876543210fedcba9876543210")
	if err != nil {
		t.Fatal(err)
	}
	enc, _ := encryptWith(a, "secret")
	if got, err := decryptWith(b, enc); err == nil || got != "" {
		t.Fatalf("wrong key: %q, %v, want an error", got, err)
	}
}
