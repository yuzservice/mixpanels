package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

type Claims struct {
	AccountID string `json:"sub"`
	Role      string `json:"role"`
	Name      string `json:"name"`
	Exp       int64  `json:"exp"`
}

type ctxKey string

const claimsCtxKey ctxKey = "mixpanels_claims"

func HashPassword(pw string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	return string(b), err
}

func CheckPassword(hash, pw string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pw)) == nil
}

func SignJWT(accountID, role, name, secret string, ttl time.Duration) (string, error) {
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	claimsBytes, _ := json.Marshal(Claims{
		AccountID: accountID,
		Role:      role,
		Name:      name,
		Exp:       time.Now().Add(ttl).Unix(),
	})
	payload := base64.RawURLEncoding.EncodeToString(claimsBytes)
	signingInput := header + "." + payload

	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signingInput))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return signingInput + "." + sig, nil
}

func VerifyJWT(token, secret string) (*Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("invalid token format")
	}
	signingInput := parts[0] + "." + parts[1]
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signingInput))
	expectedSig := mac.Sum(nil)
	gotSig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || !hmac.Equal(expectedSig, gotSig) {
		return nil, errors.New("invalid token signature")
	}
	claimsBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, err
	}
	var c Claims
	if err := json.Unmarshal(claimsBytes, &c); err != nil {
		return nil, err
	}
	if time.Now().Unix() > c.Exp {
		return nil, errors.New("token expired")
	}
	return &c, nil
}

func RequireAuth(jwtSecret string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader := r.Header.Get("Authorization")
		if !strings.HasPrefix(authHeader, "Bearer ") {
			http.Error(w, `{"error":"missing bearer token"}`, http.StatusUnauthorized)
			return
		}
		token := strings.TrimPrefix(authHeader, "Bearer ")
		claims, err := VerifyJWT(token, jwtSecret)
		if err != nil {
			http.Error(w, `{"error":"`+err.Error()+`"}`, http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), claimsCtxKey, claims)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func RequireAuthOrAPIKey(jwtSecret string, pool *pgxpool.Pool, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		apiKey := strings.TrimSpace(r.Header.Get("X-API-Key"))
		if apiKey == "" {
			if authz := strings.TrimSpace(r.Header.Get("Authorization")); strings.HasPrefix(strings.ToLower(authz), "bearer ") {
				bearer := strings.TrimSpace(authz[7:])
				// Treat non-JWT bearer tokens (e.g. MixPanels API keys used by PasarGuard bots) as API keys
				if bearer != "" && strings.Count(bearer, ".") != 2 {
					apiKey = bearer
				}
			}
		}
		if apiKey != "" && pool != nil {
			sum := sha256.Sum256([]byte(apiKey))
			keyHash := strings.ToLower(fmtHex(sum[:]))
			var accID, role, name string
			var active bool
			err := pool.QueryRow(r.Context(), `
				SELECT a.id, a.role, a.name, (ak.is_active AND a.is_active)
				FROM api_keys ak
				JOIN accounts a ON a.id = ak.account_id
				WHERE ak.key_hash = $1
			`, keyHash).Scan(&accID, &role, &name, &active)
			if err != nil || !active {
				http.Error(w, `{"error":"invalid or inactive API key"}`, http.StatusUnauthorized)
				return
			}
			_, _ = pool.Exec(r.Context(), `UPDATE api_keys SET last_used_at = NOW() WHERE key_hash = $1`, keyHash)
			ctx := context.WithValue(r.Context(), claimsCtxKey, &Claims{
				AccountID: accID,
				Role:      role,
				Name:      name,
				Exp:       time.Now().Add(time.Hour).Unix(),
			})
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}
		RequireAuth(jwtSecret, next).ServeHTTP(w, r)
	})
}

func fmtHex(b []byte) string {
	const hexdigits = "0123456789abcdef"
	out := make([]byte, len(b)*2)
	for i, v := range b {
		out[i*2] = hexdigits[v>>4]
		out[i*2+1] = hexdigits[v&0x0f]
	}
	return string(out)
}

func ClaimsFromContext(ctx context.Context) *Claims {
	if c, ok := ctx.Value(claimsCtxKey).(*Claims); ok {
		return c
	}
	return nil
}

func HasRole(ctx context.Context, roles ...string) bool {
	c := ClaimsFromContext(ctx)
	if c == nil {
		return false
	}
	for _, r := range roles {
		if c.Role == r {
			return true
		}
	}
	return false
}
