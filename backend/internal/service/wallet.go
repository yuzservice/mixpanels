package service

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yuzservice/mixpanels/backend/internal/models"
)

type WalletService struct {
	pool *pgxpool.Pool
}

func NewWalletService(pool *pgxpool.Pool) *WalletService {
	return &WalletService{pool: pool}
}

func (w *WalletService) GetAccount(ctx context.Context, accountID string) (*models.Account, error) {
	var a models.Account
	err := w.pool.QueryRow(ctx, `
		SELECT id, name, COALESCE(email, ''), COALESCE(mobile, ''), COALESCE(avatar_url, ''), role, wallet_balance, negative_grace_limit, commission_rate, total_consumed_bytes, quality_score, is_active, created_at
		FROM accounts WHERE id = $1
	`, accountID).Scan(
		&a.ID, &a.Name, &a.Email, &a.Mobile, &a.AvatarURL, &a.Role, &a.WalletBalance, &a.NegativeGraceLimit,
		&a.CommissionRate, &a.TotalConsumedBytes, &a.QualityScore, &a.IsActive, &a.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &a, nil
}

func (w *WalletService) ListLedger(ctx context.Context, accountID string, limit int) ([]models.WalletLedgerEntry, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := w.pool.Query(ctx, `
		SELECT id, account_id, amount, balance_after, entry_type, reference_id, description, created_at
		FROM wallet_ledger
		WHERE account_id = $1
		ORDER BY created_at DESC
		LIMIT $2
	`, accountID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var entries []models.WalletLedgerEntry
	for rows.Next() {
		var e models.WalletLedgerEntry
		if err := rows.Scan(&e.ID, &e.AccountID, &e.Amount, &e.BalanceAfter, &e.EntryType, &e.ReferenceID, &e.Description, &e.CreatedAt); err != nil {
			return nil, err
		}
		entries = append(entries, e)
	}
	return entries, nil
}

// ApplyLedgerEntry atomically updates wallet_balance and appends an immutable ledger row.
func (w *WalletService) ApplyLedgerEntry(ctx context.Context, accountID string, amount float64, entryType, refID, desc string) (float64, bool, error) {
	tx, err := w.pool.Begin(ctx)
	if err != nil {
		return 0, false, err
	}
	defer tx.Rollback(ctx)

	var balance, graceLimit float64
	err = tx.QueryRow(ctx, `
		SELECT wallet_balance, negative_grace_limit
		FROM accounts WHERE id = $1 FOR UPDATE
	`, accountID).Scan(&balance, &graceLimit)
	if err != nil {
		return 0, false, fmt.Errorf("lock account: %w", err)
	}

	newBalance := balance + amount
	exceededGrace := newBalance < -graceLimit

	if _, err := tx.Exec(ctx, `
		UPDATE accounts SET wallet_balance = $1, updated_at = NOW() WHERE id = $2
	`, newBalance, accountID); err != nil {
		return 0, false, err
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO wallet_ledger (account_id, amount, balance_after, entry_type, reference_id, description)
		VALUES ($1, $2, $3, $4, $5, $6)
	`, accountID, amount, newBalance, entryType, refID, desc); err != nil {
		return 0, false, err
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, false, err
	}
	return newBalance, exceededGrace, nil
}

// ApplyRolledUpLedgerEntry atomically updates wallet_balance and upserts a single rolled-up ledger row per rollupKey (e.g. daily per panel).
func (w *WalletService) ApplyRolledUpLedgerEntry(ctx context.Context, accountID string, amount float64, entryType, refID, rollupKey, desc string) (float64, bool, error) {
	if rollupKey == "" {
		return w.ApplyLedgerEntry(ctx, accountID, amount, entryType, refID, desc)
	}
	tx, err := w.pool.Begin(ctx)
	if err != nil {
		return 0, false, err
	}
	defer tx.Rollback(ctx)

	var balance, graceLimit float64
	err = tx.QueryRow(ctx, `
		SELECT wallet_balance, negative_grace_limit
		FROM accounts WHERE id = $1 FOR UPDATE
	`, accountID).Scan(&balance, &graceLimit)
	if err != nil {
		return 0, false, fmt.Errorf("lock account: %w", err)
	}

	newBalance := balance + amount
	exceededGrace := newBalance < -graceLimit

	if _, err := tx.Exec(ctx, `
		UPDATE accounts SET wallet_balance = $1, updated_at = NOW() WHERE id = $2
	`, newBalance, accountID); err != nil {
		return 0, false, err
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO wallet_ledger (account_id, amount, balance_after, entry_type, reference_id, rollup_key, description)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (account_id, rollup_key) WHERE rollup_key <> '' DO UPDATE SET
			amount = wallet_ledger.amount + EXCLUDED.amount,
			balance_after = EXCLUDED.balance_after,
			description = EXCLUDED.description,
			created_at = NOW()
	`, accountID, amount, newBalance, entryType, refID, rollupKey, desc); err != nil {
		return 0, false, err
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, false, err
	}
	return newBalance, exceededGrace, nil
}

func (w *WalletService) CheckCanCreateUser(ctx context.Context, accountID string) error {
	acc, err := w.GetAccount(ctx, accountID)
	if err != nil {
		return err
	}
	if acc.Role == "superadmin" {
		return nil
	}
	if acc.WalletBalance <= -acc.NegativeGraceLimit {
		return errors.New("reseller wallet balance exceeded negative grace limit")
	}
	return nil
}
