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

type NpcDef struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	OutfitID uint32 `json:"outfitId"`
	X        int    `json:"x"`
	Y        int    `json:"y"`
	Z        int    `json:"z"`
	ShopID   string `json:"shopId,omitempty"`
	Greeting string `json:"greeting,omitempty"`
}

type ShopDef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Buy  []int  `json:"buy"`
	Sell []int  `json:"sell"`
}

type CanaryInteractions struct {
	Doors         map[uint32]uint32
	LockedDoors   map[uint32]bool
	Windows       map[uint32]uint32
	UseTransforms map[uint32]uint32
	RotateTo      map[uint32]uint32
	LaddersUp     map[uint32]bool
	SewersDown    map[uint32]bool
	RopeSpots     map[uint32]bool
	Depots        map[uint32]bool
}

type CanaryItemMeta struct {
	Name    string `json:"n"`
	Article string `json:"a,omitempty"`
	Desc    string `json:"d,omitempty"`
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
	Interactions CanaryInteractions
	ItemMeta     map[uint32]CanaryItemMeta
	NPCs         []NpcDef
	Shops        map[string]ShopDef
	OTBMPath     string
}

func Load(dir string) (*Datapack, error) {
	dp := &Datapack{
		Items:        make(map[int]ItemDef),
		Monsters:     make(map[string]MonsterDef),
		Spells:       make(map[string]SpellDef),
		Hunts:        make(map[string]HuntDef),
		Maps:         make(map[string]*MapFile),
		Shops:        make(map[string]ShopDef),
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

	// Optional NPC and shop definitions (hub merchants, dialogues and trade lists)
	if b, err := os.ReadFile(filepath.Join(dir, "npcs.json")); err == nil {
		_ = json.Unmarshal(b, &dp.NPCs)
	}
	if b, err := os.ReadFile(filepath.Join(dir, "shops.json")); err == nil {
		var shops []ShopDef
		if json.Unmarshal(b, &shops) == nil {
			for _, shop := range shops {
				dp.Shops[shop.ID] = shop
			}
		}
	}

	// Load floorchange stairs/ramps/holes map if present
	var fcRaw map[uint32]string
	if err := readJSON(filepath.Join(dir, "floorchanges.json"), &fcRaw); err == nil {
		dp.FloorChanges = fcRaw
	}

	// Load official Canary doors, windows, ladders, rope spots, rotateTo & transformOnUse tables
	dp.Interactions = CanaryInteractions{
		Doors:         make(map[uint32]uint32),
		LockedDoors:   make(map[uint32]bool),
		Windows:       make(map[uint32]uint32),
		UseTransforms: make(map[uint32]uint32),
		RotateTo:      make(map[uint32]uint32),
		LaddersUp:     make(map[uint32]bool),
		SewersDown:    make(map[uint32]bool),
		RopeSpots:     make(map[uint32]bool),
		Depots:        make(map[uint32]bool),
	}
	dp.ItemMeta = make(map[uint32]CanaryItemMeta)
	var interRaw struct {
		Doors         map[uint32]uint32 `json:"doors"`
		LockedDoors   map[uint32]bool   `json:"lockedDoors"`
		Windows       map[uint32]uint32 `json:"windows"`
		UseTransforms map[uint32]uint32 `json:"useTransforms"`
		RotateTo      map[uint32]uint32 `json:"rotateTo"`
		LaddersUp     []uint32          `json:"laddersUp"`
		SewersDown    []uint32          `json:"sewersDown"`
		RopeSpots     []uint32          `json:"ropeSpots"`
		Depots        []uint32          `json:"depots"`
	}
	if err := readJSON(filepath.Join(dir, "canary_interactions.json"), &interRaw); err == nil {
		if interRaw.Doors != nil {
			dp.Interactions.Doors = interRaw.Doors
		}
		if interRaw.LockedDoors != nil {
			dp.Interactions.LockedDoors = interRaw.LockedDoors
		}
		if interRaw.Windows != nil {
			dp.Interactions.Windows = interRaw.Windows
		}
		if interRaw.UseTransforms != nil {
			dp.Interactions.UseTransforms = interRaw.UseTransforms
		}
		if interRaw.RotateTo != nil {
			dp.Interactions.RotateTo = interRaw.RotateTo
		}
		for _, id := range interRaw.LaddersUp {
			dp.Interactions.LaddersUp[id] = true
		}
		for _, id := range interRaw.SewersDown {
			dp.Interactions.SewersDown[id] = true
		}
		for _, id := range interRaw.RopeSpots {
			dp.Interactions.RopeSpots[id] = true
		}
		for _, id := range interRaw.Depots {
			dp.Interactions.Depots[id] = true
		}
	}
	var metaRaw map[uint32]CanaryItemMeta
	if err := readJSON(filepath.Join(dir, "canary_items_meta.json"), &metaRaw); err == nil {
		dp.ItemMeta = metaRaw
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
