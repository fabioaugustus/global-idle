package idle

import (
	"math"
	"math/rand"
	"time"

	"tibia-idle/server/internal/datapack"
	"tibia-idle/server/internal/db"
)

type OfflineReport struct {
	HuntID       string         `json:"huntId"`
	HuntName     string         `json:"huntName"`
	DurationSecs int64          `json:"durationSecs"`
	Kills        int            `json:"kills"`
	XPGained     int64          `json:"xpGained"`
	LevelsGained int            `json:"levelsGained"`
	GoldGained   int64          `json:"goldGained"`
	ItemsGained  []db.ItemStack `json:"itemsGained"`
}

// SimulateOffline computes offline gains when a player returns after being disconnected inside a hunt.
func SimulateOffline(char *db.Character, dp *datapack.Datapack, maxHours float64, now int64) *OfflineReport {
	if char.ActiveHunt == "" || char.LastSeenAt <= 0 {
		return nil
	}
	hunt, ok := dp.Hunts[char.ActiveHunt]
	if !ok || len(hunt.Spawns) == 0 {
		return nil
	}

	elapsed := now - char.LastSeenAt
	if elapsed < 30 {
		return nil
	}

	maxSecs := int64(maxHours * 3600)
	if elapsed > maxSecs {
		elapsed = maxSecs
	}

	// Estimate average monster stats in this hunt
	var totalHP, totalXP float64
	var monsters []datapack.MonsterDef
	for _, sp := range hunt.Spawns {
		if m, exists := dp.Monsters[sp.MonsterID]; exists {
			totalHP += float64(m.MaxHP)
			totalXP += float64(m.Experience)
			monsters = append(monsters, m)
		}
	}
	if len(monsters) == 0 {
		return nil
	}

	avgHP := totalHP / float64(len(monsters))
	avgXP := totalXP / float64(len(monsters))

	// Estimate player DPS from level + weapon attack
	weaponAtk := 12.0
	if wID, ok := char.Equipment["weapon"]; ok {
		if it, exists := dp.Items[wID]; exists && it.Attack > 0 {
			weaponAtk = float64(it.Attack)
		}
	}
	dps := math.Max(6.0, (weaponAtk*0.8+float64(char.Level)*1.4)*0.65)
	secsPerKill := math.Max(4.0, (avgHP/dps)+2.5) // includes walking between spawns
	kills := int(float64(elapsed) / secsPerKill)
	if kills <= 0 {
		return nil
	}

	xpGained := int64(float64(kills) * avgXP)
	rng := rand.New(rand.NewSource(time.Now().UnixNano()))
	var goldGained int64
	itemTotals := make(map[int]int)

	// Cap individual RNG rolls for performance while keeping expected value accurate
	sampleKills := kills
	scale := 1.0
	if sampleKills > 500 {
		scale = float64(kills) / 500.0
		sampleKills = 500
	}

	for i := 0; i < sampleKills; i++ {
		m := monsters[rng.Intn(len(monsters))]
		for _, drop := range m.Loot {
			if rng.Float64() <= drop.Chance {
				qty := drop.Min
				if drop.Max > drop.Min {
					qty += rng.Intn(drop.Max - drop.Min + 1)
				}
				qty = int(math.Round(float64(qty) * scale))
				if it, ok := dp.Items[drop.ItemID]; ok && it.Type == "currency" {
					goldGained += int64(qty)
				} else if char.IdleRules.AutoLoot {
					itemTotals[drop.ItemID] += qty
				}
			}
		}
	}

	startLevel := char.Level
	char.Experience += xpGained
	for char.Experience >= db.XPForLevel(char.Level+1) {
		char.Level++
	}
	db.RecalcStats(char)
	char.HP = char.MaxHP
	char.MP = char.MaxMP
	char.Gold += goldGained

	var gained []db.ItemStack
	for itemID, count := range itemTotals {
		if count <= 0 {
			continue
		}
		gained = append(gained, db.ItemStack{ItemID: itemID, Count: count})
		AddToBackpack(char, dp, itemID, count)
	}

	return &OfflineReport{
		HuntID:       hunt.ID,
		HuntName:     hunt.Name,
		DurationSecs: elapsed,
		Kills:        kills,
		XPGained:     xpGained,
		LevelsGained: char.Level - startLevel,
		GoldGained:   goldGained,
		ItemsGained:  gained,
	}
}

func CanAddToBackpack(char *db.Character, dp *datapack.Datapack, itemID, count int) bool {
	if it, ok := dp.Items[itemID]; ok && it.Type == "currency" {
		return true
	}
	if it, ok := dp.Items[itemID]; ok && it.Stackable {
		for i := range char.Backpack {
			if char.Backpack[i].ItemID == itemID {
				return true
			}
		}
	}
	return len(char.Backpack) < 20
}

func AddToBackpack(char *db.Character, dp *datapack.Datapack, itemID, count int) bool {
	if it, ok := dp.Items[itemID]; ok && it.Type == "currency" {
		char.Gold += int64(count)
		return true
	}
	for i := range char.Backpack {
		if char.Backpack[i].ItemID == itemID {
			if it, ok := dp.Items[itemID]; ok && it.Stackable {
				char.Backpack[i].Count += count
				return true
			}
		}
	}
	if len(char.Backpack) < 20 {
		char.Backpack = append(char.Backpack, db.ItemStack{ItemID: itemID, Count: count})
		return true
	}
	return false
}
