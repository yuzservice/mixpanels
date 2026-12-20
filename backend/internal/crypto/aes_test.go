package crypto

import "testing"

func TestCipherEncryptDecrypt(t *testing.T) {
	c, err := NewCipher("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
	if err != nil {
		t.Fatalf("NewCipher failed: %v", err)
	}
	secret := `{"username":"admin","password":"super-secret-password"}`
	enc, err := c.Encrypt(secret)
	if err != nil {
		t.Fatalf("Encrypt failed: %v", err)
	}
	if enc == secret {
		t.Fatal("ciphertext must not equal plaintext")
	}
	dec, err := c.Decrypt(enc)
	if err != nil {
		t.Fatalf("Decrypt failed: %v", err)
	}
	if dec != secret {
		t.Fatalf("got %q, want %q", dec, secret)
	}
}
