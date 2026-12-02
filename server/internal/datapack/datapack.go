package datapack

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

type ItemDef struct {
	ID         int    `json:"id"`
	ClientID   uint32 `json:"clientId"` // Tibia 14 Client ID
	Name       string `json:"name"`
	Type       string `json:"type"` // "currency", "potion", "weapon", "shield", "helmet", "armor", "legs", "boots", "loot"
	Slot       string `json:"slot,omitempty"`
	Attack     int    `json:"attack,omitempty"`
	Defense    int    `json:"defense,omitempty"`
	Armor      int    `json:"armor,omitempty"`
	HealHP     int    `json:"healHp,omitempty"`
	HealMP     int    `json:"healMp,omitempty"`
	Price      int    `json:"price,omitempty"`
	SellValue  int    `json:"sellValue,omitempty"`
	Stackable  bool   `json:"stackable,omitempty"`
	SpriteKey  string `json:"spriteKey"`
}

type LootEntry struct {
	ItemID int     `json:"itemId"`
	Chance float64 `json:"chance"` // 0.0 - 1.0
	Min    int     `json:"min"`
	Max    int     `json:"max"`
}

type MonsterDef struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	OutfitID    uint32      `json:"outfitId"` // Tibia 14 Outfit ID
	SpriteKey   string      `json:"spriteKey"`
	MaxHP       int         `json:"maxHp"`
	MinDamage   int         `json:"minDamage"`
	MaxDamage   int         `json:"maxDamage"`
	Experience  int         `json:"experience"`
	SpeedTicks  int         `json:"speedTicks"`  // Ticks between steps (10 ticks = 1s)
	AttackTicks int         `json:"attackTicks"` // Ticks between attacks
	Loot        []LootEntry `json:"loot"`
}

type SpellDef struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Words       string `json:"words"`
	Type        string `json:"type"` // "heal", "attack_aoe", "attack_single"
	ManaCost    int    `json:"manaCost"`
	MinLevel    int    `json:"minLevel"`
	CooldownMs  int    `json:"cooldownMs"`
	MinValue    int    `json:"minValue"`
	MaxValue    int    `json:"maxValue"`
	Radius      int    `json:"radius,omitempty"`
	EffectKey   string `json:"effectKey"`
}

type SpawnPoint struct {
	MonsterID    string `json:"monsterId"`
	X            int    `json:"x"`
	Y            int    `json:"y"`
	RespawnTicks int    `json:"respawnTicks"`
}

type HuntDef struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Description string       `json:"description"`
	MinLevel    int          `json:"minLevel"`
	MapFile     string       `json:"mapFile"`
	EntryX      int          `json:"entryX"`
	EntryY      int          `json:"entryY"`
	Waypoints   [][2]int     `json:"waypoints"`
	Spawns      []SpawnPoint `json:"spawns"`
}

type MapFile struct {
	ID       string                  `json:"id"`
	Name     string                  `json:"name"`
	Width    int                     `json:"width"`
	Height   int                     `json:"height"`
	DefaultZ int                     `json:"defaultZ,omitempty"`
	Tiles    []string                `json:"tiles,omitempty"`
	Layers   [][][]uint32            `json:"layers,omitempty"` // Single-floor fallback
	Floors   map[string][][][]uint32 `json:"floors,omitempty"` // Multi-floor OTBM Client IDs keyed by z ("4".."10")
}

type Datapack struct {
	Items        map[int]ItemDef
	Monsters     map[string]MonsterDef
	Spells       map[string]SpellDef
	Hunts        map[string]HuntDef
	HuntList     []HuntDef
	Maps         map[string]*MapFile
	BlockingIDs  map[uint32]bool
	GroundIDs    map[uint32]bool
	FloorChanges map[uint32]string
	OTBMPath     string
}

func Load(dir string) (*Datapack, error) {
	dp := &Datapack{
		Items:        make(map[int]ItemDef),
		Monsters:     make(map[string]MonsterDef),
		Spells:       make(map[string]SpellDef),
		Hunts:        make(map[string]HuntDef),
		Maps:         make(map[string]*MapFile),
		BlockingIDs:  make(map[uint32]bool),
		GroundIDs:    make(map[uint32]bool),
		FloorChanges: make(map[uint32]string),
	}

	var items []ItemDef
	if err := readJSON(filepath.Join(dir, "items.json"), &items); err != nil {
		return nil, fmt.Errorf("items.json: %w", err)
	}
	for _, it := range items {
		dp.Items[it.ID] = it
	}

	var monsters []MonsterDef
	if err := readJSON(filepath.Join(dir, "monsters.json"), &monsters); err != nil {
		return nil, fmt.Errorf("monsters.json: %w", err)
	}
	for _, m := range monsters {
		dp.Monsters[m.ID] = m
	}

	var spells []SpellDef
	if err := readJSON(filepath.Join(dir, "spells.json"), &spells); err != nil {
		return nil, fmt.Errorf("spells.json: %w", err)
	}
	for _, s := range spells {
		dp.Spells[s.ID] = s
	}

	var hunts []HuntDef
	if err := readJSON(filepath.Join(dir, "hunts.json"), &hunts); err != nil {
		return nil, fmt.Errorf("hunts.json: %w", err)
	}
	dp.HuntList = hunts
	for _, h := range hunts {
		dp.Hunts[h.ID] = h
	}

	mapsDir := filepath.Join(dir, "maps")
	entries, err := os.ReadDir(mapsDir)
	if err != nil {
		return nil, fmt.Errorf("maps dir: %w", err)
	}
	for _, e := range entries {
		if e.IsDir() || filepath.Ext(e.Name()) != ".json" {
			continue
		}
		var mf MapFile
		if err := readJSON(filepath.Join(mapsDir, e.Name()), &mf); err != nil {
			return nil, fmt.Errorf("map %s: %w", e.Name(), err)
		}
		dp.Maps[mf.ID] = &mf
	}

	otbmCandidate := filepath.Join(mapsDir, "canary.otbm")
	if _, err := os.Stat(otbmCandidate); err == nil {
		dp.OTBMPath = otbmCandidate
	}

	// Load floorchange stairs/ramps/holes map if present
	var fcRaw map[uint32]string
	if err := readJSON(filepath.Join(dir, "floorchanges.json"), &fcRaw); err == nil {
		dp.FloorChanges = fcRaw
	}

	// Load blocking & ground flags from Tibia 14 appearances-index.json if available
	appIndexPath := filepath.Clean(filepath.Join(dir, "..", "client", "public", "assets", "tibia14", "appearances-index.json"))
	if raw, err := os.ReadFile(appIndexPath); err == nil {
		var appIdx struct {
			Objects map[uint32]struct {
				Blocking bool `json:"blocking"`
				Ground   bool `json:"ground"`
			} `json:"objects"`
		}
		if json.Unmarshal(raw, &appIdx) == nil {
			for id, obj := range appIdx.Objects {
				if obj.Blocking {
					dp.BlockingIDs[id] = true
				}
				if obj.Ground {
					dp.GroundIDs[id] = true
				}
			}
		}
	}

	return dp, nil
}

func readJSON(path string, target any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, target)
}
