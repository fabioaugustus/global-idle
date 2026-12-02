package engine

import (
	"path/filepath"
	"testing"
	"time"

	"tibia-idle/server/internal/datapack"
	"tibia-idle/server/internal/db"
	"tibia-idle/server/internal/idle"
	"tibia-idle/server/internal/world"
)

func TestAStarPathfinding(t *testing.T) {
	mf := &datapack.MapFile{
		ID: "test", Width: 5, Height: 5,
		Tiles: []string{
			".....",
			".###.",
			".....",
			".....",
			".....",
		},
	}
	mt := world.NewMapTemplate(mf, nil, nil, nil)
	step := world.FindNextStep(mt, world.Pos{X: 2, Y: 0}, world.Pos{X: 2, Y: 2}, nil, false)
	if step == (world.Pos{X: 2, Y: 0}) || !mt.IsWalkable(step) {
		t.Fatalf("expected valid walkable step around wall, got %+v", step)
	}
}

func TestOfflineProgressSimulation(t *testing.T) {
	dp := &datapack.Datapack{
		Items: map[int]datapack.ItemDef{
			1:   {ID: 1, Name: "Gold Coin", Type: "currency", Stackable: true},
			100: {ID: 100, Name: "Short Sword", Type: "weapon", Slot: "weapon", Attack: 14},
		},
		Monsters: map[string]datapack.MonsterDef{
			"rat": {
				ID: "rat", Name: "Rat", MaxHP: 20, Experience: 10,
				Loot: []datapack.LootEntry{{ItemID: 1, Chance: 1.0, Min: 2, Max: 4}},
			},
		},
		Hunts: map[string]datapack.HuntDef{
			"sewers": {
				ID: "sewers", Name: "Town Sewers",
				Spawns: []datapack.SpawnPoint{{MonsterID: "rat", X: 5, Y: 5}},
			},
		},
	}

	now := time.Now().Unix()
	char := &db.Character{
		Level:      1,
		Experience: 0,
		HP:         150,
		MaxHP:      150,
		MP:         55,
		MaxMP:      55,
		ActiveHunt: "sewers",
		Equipment:  map[string]int{"weapon": 100},
		IdleRules:  db.DefaultIdleRules(),
		LastSeenAt: now - 3600, // 1 hour offline
	}

	report := idle.SimulateOffline(char, dp, 12.0, now)
	if report == nil {
		t.Fatal("expected offline report, got nil")
	}
	if report.Kills <= 0 || report.XPGained <= 0 || report.GoldGained <= 0 {
		t.Fatalf("expected positive offline gains, got %+v", report)
	}
	if char.Level <= 1 {
		t.Fatalf("expected player to level up after 1h offline, still level %d", char.Level)
	}
}

func TestSQLiteStoreRegisterAndAuth(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "test.db")
	store, err := db.Open(dbPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer store.Close()

	char, err := store.Register("tester", "secret123", "KnightTest", "Knight")
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	if char.Name != "KnightTest" || char.Level != 1 {
		t.Fatalf("unexpected char: %+v", char)
	}

	authed, err := store.Authenticate("tester", "secret123")
	if err != nil {
		t.Fatalf("authenticate: %v", err)
	}
	if authed.ID != char.ID {
		t.Fatalf("expected char id %d, got %d", char.ID, authed.ID)
	}
}
