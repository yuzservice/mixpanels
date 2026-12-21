package main

import (
	"context"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"
	"github.com/yuzservice/mixpanel/backend/internal/api"
	"github.com/yuzservice/mixpanel/backend/internal/auth"
	"github.com/yuzservice/mixpanel/backend/internal/bot"
	"github.com/yuzservice/mixpanel/backend/internal/config"
	"github.com/yuzservice/mixpanel/backend/internal/crypto"
	"github.com/yuzservice/mixpanel/backend/internal/db"
	"github.com/yuzservice/mixpanel/backend/internal/service"
	"github.com/yuzservice/mixpanel/backend/internal/worker"
)

func main() {
	cfg := config.Load()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("database connect failed: %v", err)
	}
	defer pool.Close()

	if err := db.RunMigrations(ctx, pool); err != nil {
		log.Fatalf("migrations failed: %v", err)
	}

	// Ensure seeded demo accounts have bcrypt password hashes
	seedPasswords := map[string]string{
		"admin@mixpanel.local":    "admin123",
		"supplier@mixpanel.local": "supplier123",
		"yuz@mixpanel.local":      "reseller123",
	}
	for email, pw := range seedPasswords {
		if hash, err := auth.HashPassword(pw); err == nil {
			_, _ = pool.Exec(ctx, `UPDATE accounts SET password_hash = $1 WHERE email = $2 AND password_hash = ''`, hash, email)
		}
	}

	rdb := redis.NewClient(&redis.Options{
		Addr:     cfg.RedisAddr,
		Password: cfg.RedisPassword,
	})
	if err := rdb.Ping(ctx).Err(); err != nil {
		log.Printf("warning: redis ping failed (%v), continuing without cache", err)
	}

	cipher, err := crypto.NewCipher(cfg.AESEncryptionKey)
	if err != nil {
		log.Fatalf("cipher init failed: %v", err)
	}

	walletSvc := service.NewWalletService(pool)
	marketplaceSvc := service.NewMarketplaceService(pool)
	syncSvc := service.NewSyncService(pool, rdb, cipher, walletSvc, marketplaceSvc, cfg.PublicBaseURL, cfg.AllowPrivatePanelURLs)

	syncWorker := worker.NewSyncWorker(pool, syncSvc, cfg.SyncInterval)
	go syncWorker.Start(ctx)

	tgBot := bot.NewTelegramBot(pool, syncSvc)
	go tgBot.Start(ctx)

	router := api.NewRouter(pool, cipher, syncSvc, walletSvc, marketplaceSvc, cfg.JWTSecret, cfg.AllowPrivatePanelURLs)
	srv := &http.Server{
		Addr:         ":" + cfg.Port,
		Handler:      router,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 30 * time.Second,
	}

	go func() {
		log.Printf("MixPanel backend listening on :%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("Shutting down MixPanel backend...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
