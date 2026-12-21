package config

import (
	"os"
	"strconv"
	"time"
)

type Config struct {
	Port                  string
	PublicBaseURL         string
	DatabaseURL           string
	RedisAddr             string
	RedisPassword         string
	AESEncryptionKey      string
	JWTSecret             string
	SyncInterval          time.Duration
	AllowPrivatePanelURLs bool
}

func Load() *Config {
	syncSec := 300
	if v := os.Getenv("SYNC_INTERVAL_SECONDS"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 {
			syncSec = parsed
		}
	}

	return &Config{
		Port:                  getEnv("PORT", "8080"),
		PublicBaseURL:         getEnv("PUBLIC_BASE_URL", "http://localhost:8080"),
		DatabaseURL:           getEnv("DATABASE_URL", "postgres://mixpanels:mixpanels_dev_password_change_me@localhost:5432/mixpanels?sslmode=disable"),
		RedisAddr:             getEnv("REDIS_ADDR", "localhost:6379"),
		RedisPassword:         os.Getenv("REDIS_PASSWORD"),
		AESEncryptionKey:      getEnv("AES_ENCRYPTION_KEY", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
		JWTSecret:             getEnv("JWT_SECRET", "dev_jwt_secret_change_me"),
		SyncInterval:          time.Duration(syncSec) * time.Second,
		AllowPrivatePanelURLs: getEnv("ALLOW_PRIVATE_PANEL_URLS", "true") == "true",
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
