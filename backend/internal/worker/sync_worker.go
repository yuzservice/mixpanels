package worker

import (
	"context"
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
	qi := 5 * time.Minute // default: every 5 minutes for Xray config probe, quality check & recommended group auto-curation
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
	go w.syncSvc.ProcessPanelSyncQueue(ctx)

	trafficTicker := time.NewTicker(w.interval)
	defer trafficTicker.Stop()

	qualityTicker := time.NewTicker(w.qualityInterval)
	defer qualityTicker.Stop()

	queueTicker := time.NewTicker(1 * time.Minute)
	defer queueTicker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-queueTicker.C:
			go w.syncSvc.ProcessPanelSyncQueue(ctx)
		case <-qualityTicker.C:
			go w.syncSvc.EvaluatePanelQuality(ctx)
		case <-trafficTicker.C:
			w.runOnce(ctx)
		}
	}
}

func (w *SyncWorker) runOnce(ctx context.Context) {
	w.syncSvc.SyncAllPanelsTraffic(ctx)
}
