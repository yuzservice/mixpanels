package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type CommissionTier struct {
	ID             string    `json:"id"`
	Role           string    `json:"role"`
	MinConsumedGB  int64     `json:"min_consumed_gb"`
	CommissionRate float64   `json:"commission_rate"`
	Label          string    `json:"label"`
	CreatedAt      time.Time `json:"created_at"`
}

type Campaign struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	DiscountRate float64   `json:"discount_rate"`
	StartsAt     time.Time `json:"starts_at"`
	EndsAt       time.Time `json:"ends_at"`
	IsActive     bool      `json:"is_active"`
	CreatedAt    time.Time `json:"created_at"`
}

type APIKeyInfo struct {
	ID         string     `json:"id"`
	AccountID  string     `json:"account_id"`
	Name       string     `json:"name"`
	KeyPrefix  string     `json:"key_prefix"`
	IsActive   bool       `json:"is_active"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
}

type MarketplaceService struct {
	pool *pgxpool.Pool
}

func NewMarketplaceService(pool *pgxpool.Pool) *MarketplaceService {
	return &MarketplaceService{pool: pool}
}

func (m *MarketplaceService) GetTierRate(ctx context.Context, role string, consumedBytes int64, fallback float64) float64 {
	consumedGB := consumedBytes / (1024 * 1024 * 1024)
	var rate float64
	err := m.pool.QueryRow(ctx, `
		SELECT commission_rate FROM commission_tiers
		WHERE role = $1 AND min_consumed_gb <= $2
		ORDER BY min_consumed_gb DESC LIMIT 1
	`, role, consumedGB).Scan(&rate)
	if err != nil {
		return fallback
	}
	return rate
}

func (m *MarketplaceService) GetActiveCampaignDiscount(ctx context.Context) float64 {
	var disc float64
	err := m.pool.QueryRow(ctx, `
		SELECT COALESCE(MAX(discount_rate), 0) FROM campaigns
		WHERE is_active = TRUE AND starts_at <= NOW() AND ends_at >= NOW()
	`).Scan(&disc)
	if err != nil {
		return 0
	}
	return disc
}

func (m *MarketplaceService) ListTiers(ctx context.Context) ([]CommissionTier, error) {
	rows, err := m.pool.Query(ctx, `
		SELECT id, role, min_consumed_gb, commission_rate, label, created_at
		FROM commission_tiers ORDER BY role ASC, min_consumed_gb ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []CommissionTier
	for rows.Next() {
		var t CommissionTier
		if err := rows.Scan(&t.ID, &t.Role, &t.MinConsumedGB, &t.CommissionRate, &t.Label, &t.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, nil
}

func (m *MarketplaceService) ListCampaigns(ctx context.Context) ([]Campaign, error) {
	rows, err := m.pool.Query(ctx, `
		SELECT id, name, discount_rate, starts_at, ends_at, is_active, created_at
		FROM campaigns ORDER BY created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Campaign
	for rows.Next() {
		var c Campaign
		if err := rows.Scan(&c.ID, &c.Name, &c.DiscountRate, &c.StartsAt, &c.EndsAt, &c.IsActive, &c.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func (m *MarketplaceService) CreateAPIKey(ctx context.Context, accountID, name string) (string, *APIKeyInfo, error) {
	rawBytes := make([]byte, 24)
	_, _ = rand.Read(rawBytes)
	rawKey := "smx_" + hex.EncodeToString(rawBytes)
	prefix := rawKey[:12]
	sum := sha256.Sum256([]byte(rawKey))
	keyHash := hex.EncodeToString(sum[:])

	var info APIKeyInfo
	err := m.pool.QueryRow(ctx, `
		INSERT INTO api_keys (account_id, name, key_prefix, key_hash)
		VALUES ($1, $2, $3, $4)
		RETURNING id, account_id, name, key_prefix, is_active, last_used_at, created_at
	`, accountID, name, prefix, keyHash).Scan(
		&info.ID, &info.AccountID, &info.Name, &info.KeyPrefix, &info.IsActive, &info.LastUsedAt, &info.CreatedAt,
	)
	if err != nil {
		return "", nil, err
	}
	return rawKey, &info, nil
}

func (m *MarketplaceService) ListAPIKeys(ctx context.Context, accountID string) ([]APIKeyInfo, error) {
	rows, err := m.pool.Query(ctx, `
		SELECT id, account_id, name, key_prefix, is_active, last_used_at, created_at
		FROM api_keys WHERE account_id = $1 ORDER BY created_at DESC
	`, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []APIKeyInfo
	for rows.Next() {
		var k APIKeyInfo
		if err := rows.Scan(&k.ID, &k.AccountID, &k.Name, &k.KeyPrefix, &k.IsActive, &k.LastUsedAt, &k.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, nil
}

func HashAPIKey(rawKey string) string {
	sum := sha256.Sum256([]byte(rawKey))
	return hex.EncodeToString(sum[:])
}
