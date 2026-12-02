package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"tibia-idle/server/internal/config"
	"tibia-idle/server/internal/datapack"
	"tibia-idle/server/internal/db"
	"tibia-idle/server/internal/engine"
	wsnet "tibia-idle/server/internal/net"
)

func main() {
	cfg := config.Default()

	dp, err := datapack.Load(cfg.DatapackDir)
	if err != nil {
		log.Fatalf("Failed to load datapack from %s: %v", cfg.DatapackDir, err)
	}
	log.Printf("Datapack loaded: %d items, %d monsters, %d spells, %d hunts, %d maps",
		len(dp.Items), len(dp.Monsters), len(dp.Spells), len(dp.Hunts), len(dp.Maps))

	store, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("Failed to open SQLite DB %s: %v", cfg.DBPath, err)
	}
	defer store.Close()

	// Seed default test character if not present
	if _, err := store.Register("111111", "tibia", "Hero", "Knight"); err == nil {
		log.Printf("Seeded default account: 111111 / tibia (Hero)")
	}

	mgr := engine.NewManager(dp, store, cfg.TickInterval, cfg.MaxOfflineHours)
	defer mgr.Stop()

	gw := wsnet.NewGateway(mgr, store)
	srv := &http.Server{
		Addr:    cfg.Addr,
		Handler: gw.Handler(),
	}

	go func() {
		log.Printf("Tibia Idle Go Server listening on http://%s (WS: ws://%s/ws)", cfg.Addr, cfg.Addr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("HTTP server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("Shutting down Tibia Idle Go Server...")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
