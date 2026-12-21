package worker

import (
	"context"
	"log"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

type SyncWorker struct {
	pool     *pgxpool.Pool
	syncSvc  *service.SyncService
	interval time.Duration
}

func NewSyncWorker(pool *pgxpool.Pool, syncSvc *service.SyncService, interval time.Duration) *SyncWorker {
	return &SyncWorker{pool: pool, syncSvc: syncSvc, interval: interval}
}

func (w *SyncWorker) Start(ctx context.Context) {
	go w.syncSvc.EvaluatePanelQuality(ctx)

	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			w.runOnce(ctx)
		}
	}
}

func (w *SyncWorker) runOnce(ctx context.Context) {
	w.syncSvc.EvaluatePanelQuality(ctx)

	rows, err := w.pool.Query(ctx, `SELECT id FROM sub_users WHERE status = 'active'`)
	if err != nil {
		log.Printf("[worker] query active users error: %v", err)
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	for _, id := range ids {
		if ctx.Err() != nil {
			return
		}
		if _, err := w.syncSvc.SyncUserTraffic(ctx, id); err != nil {
			log.Printf("[worker] sync user %s error: %v", id, err)
		}
	}
}
