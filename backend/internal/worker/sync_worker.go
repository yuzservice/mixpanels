package worker

import (
	"context"
	"log"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

type SyncWorker struct {
	pool            *pgxpool.Pool
	syncSvc         *service.SyncService
	interval        time.Duration
	qualityInterval time.Duration
}

func NewSyncWorker(pool *pgxpool.Pool, syncSvc *service.SyncService, interval time.Duration) *SyncWorker {
	qi := time.Hour // default: every 1 hour for Xray config probe & quality check
	if raw := os.Getenv("QUALITY_CHECK_INTERVAL_SECONDS"); raw != "" {
		if sec, err := strconv.Atoi(raw); err == nil && sec >= 60 {
			qi = time.Duration(sec) * time.Second
		}
	}
	return &SyncWorker{
		pool:            pool,
		syncSvc:         syncSvc,
		interval:        interval,
		qualityInterval: qi,
	}
}

func (w *SyncWorker) Start(ctx context.Context) {
	go w.syncSvc.EvaluatePanelQuality(ctx)

	trafficTicker := time.NewTicker(w.interval)
	defer trafficTicker.Stop()

	qualityTicker := time.NewTicker(w.qualityInterval)
	defer qualityTicker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-qualityTicker.C:
			go w.syncSvc.EvaluatePanelQuality(ctx)
		case <-trafficTicker.C:
			w.runOnce(ctx)
		}
	}
}

func (w *SyncWorker) runOnce(ctx context.Context) {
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
