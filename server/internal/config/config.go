package config

import (
	"os"
	"path/filepath"
	"time"
)

type Config struct {
	Addr            string
	DBPath          string
	DatapackDir     string
	TickInterval    time.Duration
	MaxOfflineHours float64
}

func Default() Config {
	datapackDir := os.Getenv("TIBIA_IDLE_DATAPACK")
	if datapackDir == "" {
		// Default relative to server/ working directory
		datapackDir = filepath.Clean("../datapack")
	}
	dbPath := os.Getenv("TIBIA_IDLE_DB")
	if dbPath == "" {
		dbPath = "tibia_idle.db"
	}
	addr := os.Getenv("TIBIA_IDLE_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	return Config{
		Addr:            addr,
		DBPath:          dbPath,
		DatapackDir:     datapackDir,
		TickInterval:    100 * time.Millisecond,
		MaxOfflineHours: 12.0,
	}
}
