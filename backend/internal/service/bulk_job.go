package service

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"sync/atomic"
	"time"
)

type BulkJob struct {
	ID             string          `json:"id"`
	ResellerID     string          `json:"reseller_id"`
	Action         string          `json:"action"`
	Status         string          `json:"status"`
	TotalCount     int             `json:"total_count"`
	ProcessedCount int             `json:"processed_count"`
	FailedCount    int             `json:"failed_count"`
	Payload        json.RawMessage `json:"payload"`
	ErrorMessage   string          `json:"error_message"`
	CreatedAt      time.Time       `json:"created_at"`
	UpdatedAt      time.Time       `json:"updated_at"`
	CompletedAt    *time.Time      `json:"completed_at,omitempty"`
}

type BulkJobRequest struct {
	ResellerID string   `json:"reseller_id"`
	Scope      string   `json:"scope"` // selected | group | all
	GroupID    *string  `json:"group_id,omitempty"`
	UserIDs    []string `json:"user_ids,omitempty"`
	Action     string   `json:"action"` // enable | disable | add_panel | remove_panel | set_group | extend_days | add_traffic_gb | reset_traffic | renew | delete
	PanelID    string   `json:"panel_id,omitempty"`
	InboundID  int      `json:"inbound_id,omitempty"`
	Days       int      `json:"days,omitempty"`
	TrafficGB  int64    `json:"traffic_gb,omitempty"`
}

func (s *SyncService) StartBulkJob(ctx context.Context, req BulkJobRequest) (*BulkJob, error) {
	if req.ResellerID == "" {
		req.ResellerID = "22222222-2222-2222-2222-222222222222"
	}
	if req.Scope == "" {
		if len(req.UserIDs) > 0 {
			req.Scope = "selected"
		} else if req.GroupID != nil && *req.GroupID != "" {
			req.Scope = "group"
		} else {
			req.Scope = "all"
		}
	}

	targetIDs, err := s.resolveBulkTargetIDs(ctx, req)
	if err != nil {
		return nil, err
	}
	if len(targetIDs) == 0 {
		return nil, fmt.Errorf("no matching users found for scope %q", req.Scope)
	}

	payloadJSON, _ := json.Marshal(req)
	var job BulkJob
	err = s.pool.QueryRow(ctx, `
		INSERT INTO bulk_jobs (reseller_id, action, status, total_count, payload)
		VALUES ($1, $2, 'queued', $3, $4)
		RETURNING id, reseller_id, action, status, total_count, processed_count, failed_count, payload, error_message, created_at, updated_at, completed_at
	`, req.ResellerID, req.Action, len(targetIDs), payloadJSON).Scan(
		&job.ID, &job.ResellerID, &job.Action, &job.Status, &job.TotalCount,
		&job.ProcessedCount, &job.FailedCount, &job.Payload, &job.ErrorMessage,
		&job.CreatedAt, &job.UpdatedAt, &job.CompletedAt,
	)
	if err != nil {
		return nil, err
	}

	// Execute asynchronously with bounded worker pool (5 concurrent workers)
	go s.runBulkJobWorker(job.ID, targetIDs, req)

	return &job, nil
}

func (s *SyncService) resolveBulkTargetIDs(ctx context.Context, req BulkJobRequest) ([]string, error) {
	switch req.Scope {
	case "selected":
		return req.UserIDs, nil
	case "group":
		if req.GroupID == nil || *req.GroupID == "" {
			return nil, fmt.Errorf("group_id is required when scope=group")
		}
		rows, err := s.pool.Query(ctx, `SELECT id FROM sub_users WHERE reseller_id = $1 AND group_id = $2`, req.ResellerID, *req.GroupID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var ids []string
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		return ids, nil
	case "all":
		rows, err := s.pool.Query(ctx, `SELECT id FROM sub_users WHERE reseller_id = $1`, req.ResellerID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var ids []string
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		return ids, nil
	default:
		return nil, fmt.Errorf("invalid scope: %s", req.Scope)
	}
}

func (s *SyncService) runBulkJobWorker(jobID string, targetIDs []string, req BulkJobRequest) {
	ctx := context.Background()
	_, _ = s.pool.Exec(ctx, `UPDATE bulk_jobs SET status = 'running', updated_at = NOW() WHERE id = $1`, jobID)

	const workerCount = 5
	ch := make(chan string, len(targetIDs))
	for _, id := range targetIDs {
		ch <- id
	}
	close(ch)

	var processed atomic.Int64
	var failed atomic.Int64
	var wg sync.WaitGroup

	for i := 0; i < workerCount; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for uid := range ch {
				_, err := s.BulkUsers(ctx, BulkUsersInput{
					UserIDs:   []string{uid},
					Action:    req.Action,
					PanelID:   req.PanelID,
					InboundID: req.InboundID,
					GroupID:   req.GroupID,
					Days:      req.Days,
					TrafficGB: req.TrafficGB,
				})
				if err != nil {
					failed.Add(1)
				} else {
					processed.Add(1)
				}
				totalDone := processed.Load() + failed.Load()
				if totalDone%10 == 0 || int(totalDone) == len(targetIDs) {
					_, _ = s.pool.Exec(ctx, `
						UPDATE bulk_jobs SET processed_count = $1, failed_count = $2, updated_at = NOW() WHERE id = $3
					`, processed.Load(), failed.Load(), jobID)
				}
				time.Sleep(30 * time.Millisecond) // Gentle pacing for remote panels
			}
		}()
	}
	wg.Wait()

	finalStatus := "completed"
	if failed.Load() > 0 && processed.Load() == 0 {
		finalStatus = "failed"
	}
	_, _ = s.pool.Exec(ctx, `
		UPDATE bulk_jobs
		SET status = $1, processed_count = $2, failed_count = $3, completed_at = NOW(), updated_at = NOW()
		WHERE id = $4
	`, finalStatus, processed.Load(), failed.Load(), jobID)
}

func (s *SyncService) GetBulkJob(ctx context.Context, jobID string) (*BulkJob, error) {
	var job BulkJob
	err := s.pool.QueryRow(ctx, `
		SELECT id, reseller_id, action, status, total_count, processed_count, failed_count, payload, error_message, created_at, updated_at, completed_at
		FROM bulk_jobs WHERE id = $1
	`, jobID).Scan(
		&job.ID, &job.ResellerID, &job.Action, &job.Status, &job.TotalCount,
		&job.ProcessedCount, &job.FailedCount, &job.Payload, &job.ErrorMessage,
		&job.CreatedAt, &job.UpdatedAt, &job.CompletedAt,
	)
	if err != nil {
		return nil, err
	}
	return &job, nil
}

func (s *SyncService) ListBulkJobs(ctx context.Context) ([]BulkJob, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, reseller_id, action, status, total_count, processed_count, failed_count, payload, error_message, created_at, updated_at, completed_at
		FROM bulk_jobs ORDER BY created_at DESC LIMIT 50
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var jobs []BulkJob
	for rows.Next() {
		var job BulkJob
		if err := rows.Scan(
			&job.ID, &job.ResellerID, &job.Action, &job.Status, &job.TotalCount,
			&job.ProcessedCount, &job.FailedCount, &job.Payload, &job.ErrorMessage,
			&job.CreatedAt, &job.UpdatedAt, &job.CompletedAt,
		); err != nil {
			return nil, err
		}
		jobs = append(jobs, job)
	}
	return jobs, nil
}
