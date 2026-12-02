package engine

import (
	"fmt"
	"math/rand"
	"strconv"
	"sync"
	"time"

	"tibia-idle/server/internal/datapack"
	"tibia-idle/server/internal/db"
	"tibia-idle/server/internal/idle"
	"tibia-idle/server/internal/world"
)

type FloatingText struct {
	X     int    `json:"x"`
	Y     int    `json:"y"`
	Text  string `json:"text"`
	Color string `json:"color"`
}

type VisualEffect struct {
	X         int    `json:"x"`
	Y         int    `json:"y"`
	EffectKey string `json:"effectKey"`
}

type EntityState struct {
	ID        string `json:"id"`
	Kind      string `json:"kind"` // "player" or "monster"
	Name      string `json:"name"`
	SpriteKey string `json:"spriteKey"`
	OutfitID  uint32 `json:"outfitId,omitempty"`
	X         int    `json:"x"`
	Y         int    `json:"y"`
	Z         int    `json:"z"`
	Dir       string `json:"dir"`
	HP        int    `json:"hp"`
	MaxHP     int    `json:"maxHp"`
	Level     int    `json:"level,omitempty"`
}

type GroundLoot struct {
	ID        string `json:"id"`
	ItemID    int    `json:"itemId"`
	SpriteKey string `json:"spriteKey"`
	Count     int    `json:"count"`
	X         int    `json:"x"`
	Y         int    `json:"y"`
}

type StatePacket struct {
	Type          string          `json:"type"`
	ZoneID        string          `json:"zoneId"`
	ZoneName      string          `json:"zoneName"`
	IsHub         bool            `json:"isHub"`
	MapID         string          `json:"mapId"`
	Character     *db.Character   `json:"character"`
	XPNextLevel   int64           `json:"xpNextLevel"`
	Entities      []EntityState   `json:"entities"`
	Loot          []GroundLoot    `json:"loot,omitempty"`
	Effects       []VisualEffect  `json:"effects,omitempty"`
	FloatingTexts []FloatingText  `json:"floatingTexts,omitempty"`
	Logs          []string        `json:"logs,omitempty"`
	SessionKills  int             `json:"sessionKills"`
	SessionXP     int64           `json:"sessionXp"`
	SessionGold   int64           `json:"sessionGold"`
	TargetID      string          `json:"targetId,omitempty"`
}

type Sender interface {
	SendJSON(v any) error
}

type PlayerSession struct {
	Char             *db.Character
	Sender           Sender
	Pos              world.Pos
	Dir              string
	TargetID         string
	WaypointIdx      int
	MoveCooldown     int
	AttackCooldown   int
	HealCooldown     int
	SpellCooldown    int
	RegenTicks       int
	SessionKills     int
	SessionXP        int64
	SessionGold      int64
	PendingEffects   []VisualEffect
	PendingTexts     []FloatingText
	PendingLogs      []string
	Instance         *HuntInstance
	mu               sync.Mutex
}

type MonsterEntity struct {
	ID             string
	Def            datapack.MonsterDef
	Spawn          datapack.SpawnPoint
	Pos            world.Pos
	Dir            string
	HP             int
	Alive          bool
	RespawnCounter int
	MoveCooldown   int
	AttackCooldown int
}

type HuntInstance struct {
	ID       string
	Hunt     datapack.HuntDef
	Map      *world.MapTemplate
	Session  *PlayerSession
	Monsters []*MonsterEntity
	Loot     []GroundLoot
	stopCh   chan struct{}
	stopOnce sync.Once
	mgr      *Manager
	rng      *rand.Rand
	lootSeq  int
}

type Manager struct {
	DP           *datapack.Datapack
	Store        *db.Store
	Maps         map[string]*world.MapTemplate
	TickInterval time.Duration
	MaxOfflineH  float64

	mu         sync.RWMutex
	hubPlayers map[int64]*PlayerSession
	allPlayers map[int64]*PlayerSession
	hubStop    chan struct{}
}

func NewManager(dp *datapack.Datapack, store *db.Store, tickInterval time.Duration, maxOfflineH float64) *Manager {
	// If canary.otbm is present, load Montag sample city floors z=4..10 as the live Open Hub!
	if dp.OTBMPath != "" {
		if mf, err := world.LoadOTBMMultiFloor(dp.OTBMPath, 4, 10, 0, 0, 40, 30); err == nil {
			hubName := "Montag Hub"
			if len(mf.Towns) > 0 {
				hubName = mf.Towns[0].Name + " Hub"
			}
			floorsMap := make(map[string][][][]uint32, len(mf.Floors))
			for z, grid := range mf.Floors {
				floorsMap[strconv.Itoa(z)] = grid
			}
			dp.Maps["hub"] = &datapack.MapFile{
				ID:       "hub",
				Name:     hubName,
				Width:    mf.Width,
				Height:   mf.Height,
				DefaultZ: mf.DefaultZ,
				Floors:   floorsMap,
			}
		}
	}

	maps := make(map[string]*world.MapTemplate, len(dp.Maps))
	for id, mf := range dp.Maps {
		maps[id] = world.NewMapTemplate(mf, dp.BlockingIDs, dp.GroundIDs, dp.FloorChanges)
	}
	m := &Manager{
		DP:           dp,
		Store:        store,
		Maps:         maps,
		TickInterval: tickInterval,
		MaxOfflineH:  maxOfflineH,
		hubPlayers:   make(map[int64]*PlayerSession),
		allPlayers:   make(map[int64]*PlayerSession),
		hubStop:      make(chan struct{}),
	}
	go m.runHubLoop()
	return m
}

func (m *Manager) Stop() {
	close(m.hubStop)
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, ps := range m.allPlayers {
		if ps.Instance != nil {
			ps.Instance.Stop()
		}
		_ = m.Store.SaveCharacter(ps.Char)
	}
}

func (m *Manager) Join(char *db.Character, sender Sender) (*PlayerSession, *idle.OfflineReport) {
	report := idle.SimulateOffline(char, m.DP, m.MaxOfflineH, time.Now().Unix())
	if report != nil {
		_ = m.Store.SaveCharacter(char)
	}

	ps := &PlayerSession{
		Char:   char,
		Sender: sender,
		Pos:    world.Pos{X: 10, Y: 8},
		Dir:    "south",
	}

	m.mu.Lock()
	if old, ok := m.allPlayers[char.ID]; ok {
		if old.Instance != nil {
			old.Instance.Stop()
		}
		delete(m.hubPlayers, char.ID)
	}
	m.allPlayers[char.ID] = ps
	m.mu.Unlock()

	if char.ActiveHunt != "" {
		if _, ok := m.DP.Hunts[char.ActiveHunt]; ok {
			m.EnterHunt(ps, char.ActiveHunt)
			return ps, report
		}
		char.ActiveHunt = ""
	}

	m.EnterHub(ps)
	return ps, report
}

func (m *Manager) Leave(ps *PlayerSession) {
	if ps == nil {
		return
	}
	m.mu.Lock()
	if ps.Instance != nil {
		ps.Instance.Stop()
		ps.Instance = nil
	}
	delete(m.hubPlayers, ps.Char.ID)
	delete(m.allPlayers, ps.Char.ID)
	m.mu.Unlock()

	_ = m.Store.SaveCharacter(ps.Char)
}

func (m *Manager) EnterHub(ps *PlayerSession) {
	m.mu.Lock()
	if ps.Instance != nil {
		ps.Instance.Stop()
		ps.Instance = nil
	}
	hubSpawn := world.Pos{X: 10, Y: 8, Z: 7}
	if hubMap, ok := m.Maps["hub"]; ok {
		z := hubMap.DefaultZ
		if z == 0 {
			z = 7
		}
		hubSpawn = world.Pos{X: hubMap.Width / 2, Y: hubMap.Height / 2, Z: z}
	}
	ps.mu.Lock()
	ps.Char.ActiveHunt = ""
	ps.Pos = hubSpawn
	ps.TargetID = ""
	ps.Char.HP = ps.Char.MaxHP
	ps.Char.MP = ps.Char.MaxMP
	ps.PendingLogs = append(ps.PendingLogs, "You returned to Hub. HP and Mana restored.")
	ps.mu.Unlock()

	m.hubPlayers[ps.Char.ID] = ps
	m.mu.Unlock()

	_ = m.Store.SaveCharacter(ps.Char)
	m.broadcastHubState()
}

func (m *Manager) EnterHunt(ps *PlayerSession, huntID string) error {
	hunt, ok := m.DP.Hunts[huntID]
	if !ok {
		return fmt.Errorf("hunt %q not found", huntID)
	}
	if ps.Char.Level < hunt.MinLevel {
		return fmt.Errorf("minimum level %d required for %s", hunt.MinLevel, hunt.Name)
	}
	mt, ok := m.Maps[hunt.MapFile]
	if !ok {
		return fmt.Errorf("map %q not found", hunt.MapFile)
	}

	m.mu.Lock()
	delete(m.hubPlayers, ps.Char.ID)
	if ps.Instance != nil {
		ps.Instance.Stop()
	}

	ps.mu.Lock()
	ps.Char.ActiveHunt = hunt.ID
	ps.Pos = world.Pos{X: hunt.EntryX, Y: hunt.EntryY}
	ps.TargetID = ""
	ps.WaypointIdx = 0
	ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("Entered instanced hunt: %s.", hunt.Name))
	ps.mu.Unlock()

	inst := &HuntInstance{
		ID:      fmt.Sprintf("%s-%d", hunt.ID, ps.Char.ID),
		Hunt:    hunt,
		Map:     mt,
		Session: ps,
		stopCh:  make(chan struct{}),
		mgr:     m,
		rng:     rand.New(rand.NewSource(time.Now().UnixNano() + ps.Char.ID)),
	}
	for i, sp := range hunt.Spawns {
		def, exists := m.DP.Monsters[sp.MonsterID]
		if !exists {
			continue
		}
		inst.Monsters = append(inst.Monsters, &MonsterEntity{
			ID:    fmt.Sprintf("m-%d", i+1),
			Def:   def,
			Spawn: sp,
			Pos:   world.Pos{X: sp.X, Y: sp.Y},
			Dir:   "south",
			HP:    def.MaxHP,
			Alive: true,
		})
	}
	ps.Instance = inst
	m.mu.Unlock()

	_ = m.Store.SaveCharacter(ps.Char)
	go inst.runLoop()
	return nil
}

func (m *Manager) MovePlayerManual(ps *PlayerSession, dx, dy int) {
	if dx < -1 || dx > 1 || dy < -1 || dy > 1 || (dx == 0 && dy == 0) {
		return
	}
	ps.mu.Lock()

	var mt *world.MapTemplate
	isHub := ps.Instance == nil
	if ps.Instance != nil {
		mt = ps.Instance.Map
	} else {
		mt = m.Maps["hub"]
	}
	if mt == nil {
		ps.mu.Unlock()
		return
	}

	next := world.Pos{X: ps.Pos.X + dx, Y: ps.Pos.Y + dy, Z: ps.Pos.Z}
	ps.Dir = dirFromDelta(dx, dy)
	if mt.IsWalkable(next) {
		ps.Pos = m.applyFloorChange(mt, ps, next)
	}
	ps.mu.Unlock()

	if isHub {
		m.broadcastHubState()
	}
}

func (m *Manager) MovePlayerToward(ps *PlayerSession, tx, ty int) {
	ps.mu.Lock()
	var mt *world.MapTemplate
	isHub := ps.Instance == nil
	if ps.Instance != nil {
		mt = ps.Instance.Map
	} else {
		mt = m.Maps["hub"]
	}
	if mt == nil {
		ps.mu.Unlock()
		return
	}
	next := world.FindNextStep(mt, ps.Pos, world.Pos{X: tx, Y: ty, Z: ps.Pos.Z}, nil, false)
	if next != ps.Pos {
		ps.Dir = dirFromDelta(next.X-ps.Pos.X, next.Y-ps.Pos.Y)
		ps.Pos = m.applyFloorChange(mt, ps, next)
	}
	ps.mu.Unlock()
	if isHub {
		m.broadcastHubState()
	}
}

func (m *Manager) applyFloorChange(mt *world.MapTemplate, ps *PlayerSession, landed world.Pos) world.Pos {
	fc := mt.FloorChangeAt(landed, m.DP.FloorChanges)
	if fc == "" || len(mt.Floors) == 0 {
		return landed
	}
	dest := landed
	switch fc {
	case "north", "northalt":
		dest.Z--
		dest.Y--
	case "south", "southalt":
		dest.Z--
		dest.Y++
	case "east", "eastalt":
		dest.Z--
		dest.X++
	case "west", "westalt":
		dest.Z--
		dest.X--
	case "up":
		dest.Z--
	case "down":
		dest.Z++
		// If landing directly on another stair/hole on z+1, step 1 tile south/north/east/west
		if !mt.IsWalkable(dest) || mt.FloorChangeAt(dest, m.DP.FloorChanges) != "" {
			for _, off := range [4][2]int{{0, 1}, {0, -1}, {1, 0}, {-1, 0}} {
				cand := world.Pos{X: dest.X + off[0], Y: dest.Y + off[1], Z: dest.Z}
				if mt.IsWalkable(cand) && mt.FloorChangeAt(cand, m.DP.FloorChanges) == "" {
					dest = cand
					break
				}
			}
		}
	}
	if mt.IsWalkable(dest) {
		ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("Changed floor to z=%d.", dest.Z))
		return dest
	}
	return landed
}

func (m *Manager) UseTile(ps *PlayerSession, tx, ty int) {
	ps.mu.Lock()
	var mt *world.MapTemplate
	isHub := ps.Instance == nil
	if ps.Instance != nil {
		mt = ps.Instance.Map
	} else {
		mt = m.Maps["hub"]
	}
	target := world.Pos{X: tx, Y: ty, Z: ps.Pos.Z}
	if mt == nil || !mt.InBounds(target) {
		ps.mu.Unlock()
		return
	}
	dist := world.Chebyshev(ps.Pos, target)
	if dist > 2 {
		ps.PendingLogs = append(ps.PendingLogs, "You are too far away to use that.")
		ps.mu.Unlock()
		if isHub {
			m.broadcastHubState()
		}
		return
	}

	// Check if right-clicked tile is a ladder/sewer/stair
	if fc := mt.FloorChangeAt(target, m.DP.FloorChanges); fc != "" {
		newPos := m.applyFloorChange(mt, ps, target)
		if newPos != target {
			ps.Pos = newPos
			ps.mu.Unlock()
			if isHub {
				m.broadcastHubState()
			}
			return
		}
	}

	changed, newLayers, opened := mt.ToggleDoorAt(target, m.DP.BlockingIDs, m.DP.GroundIDs, m.DP.FloorChanges)
	if changed {
		if opened {
			ps.PendingLogs = append(ps.PendingLogs, "You opened the door.")
		} else {
			ps.PendingLogs = append(ps.PendingLogs, "You closed the door.")
		}
		zKey := strconv.Itoa(target.Z)
		ps.mu.Unlock()
		// Broadcast tile update to clients
		updatePkt := map[string]any{
			"type":   "tile_update",
			"mapId":  mt.ID,
			"x":      tx,
			"y":      ty,
			"z":      zKey,
			"layers": newLayers,
		}
		if isHub {
			m.mu.RLock()
			for _, p := range m.hubPlayers {
				_ = p.Sender.SendJSON(updatePkt)
			}
			m.mu.RUnlock()
			m.broadcastHubState()
		} else {
			_ = ps.Sender.SendJSON(updatePkt)
		}
		return
	}

	ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("You inspect tile (%d, %d).", tx, ty))
	ps.mu.Unlock()
	if isHub {
		m.broadcastHubState()
	}
}

func (m *Manager) UpdateIdleRules(ps *PlayerSession, rules db.IdleRules) {
	ps.mu.Lock()
	ps.Char.IdleRules = rules
	ps.PendingLogs = append(ps.PendingLogs, "Idle rules updated.")
	ps.mu.Unlock()
	_ = m.Store.SaveCharacter(ps.Char)
}

func (m *Manager) BuyItem(ps *PlayerSession, itemID, count int) error {
	if count <= 0 || count > 100 {
		return fmt.Errorf("invalid count")
	}
	it, ok := m.DP.Items[itemID]
	if !ok || it.Price <= 0 {
		return fmt.Errorf("item not for sale")
	}
	cost := int64(it.Price * count)

	ps.mu.Lock()
	defer ps.mu.Unlock()
	if ps.Char.Gold < cost {
		return fmt.Errorf("not enough gold (need %d gp)", cost)
	}
	ps.Char.Gold -= cost
	idle.AddToBackpack(ps.Char, m.DP, itemID, count)
	ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("Bought %dx %s for %d gp.", count, it.Name, cost))
	_ = m.Store.SaveCharacter(ps.Char)
	return nil
}

func (m *Manager) SellItem(ps *PlayerSession, itemID int) error {
	it, ok := m.DP.Items[itemID]
	if !ok || it.SellValue <= 0 {
		return fmt.Errorf("item cannot be sold")
	}
	ps.mu.Lock()
	defer ps.mu.Unlock()
	for i := range ps.Char.Backpack {
		if ps.Char.Backpack[i].ItemID == itemID {
			earned := int64(it.SellValue * ps.Char.Backpack[i].Count)
			qty := ps.Char.Backpack[i].Count
			ps.Char.Gold += earned
			ps.Char.Backpack = append(ps.Char.Backpack[:i], ps.Char.Backpack[i+1:]...)
			ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("Sold %dx %s for %d gp.", qty, it.Name, earned))
			_ = m.Store.SaveCharacter(ps.Char)
			return nil
		}
	}
	return fmt.Errorf("item not found in backpack")
}

func (m *Manager) EquipItem(ps *PlayerSession, itemID int) error {
	it, ok := m.DP.Items[itemID]
	if !ok || it.Slot == "" {
		return fmt.Errorf("item cannot be equipped")
	}
	ps.mu.Lock()
	defer ps.mu.Unlock()
	idx := -1
	for i := range ps.Char.Backpack {
		if ps.Char.Backpack[i].ItemID == itemID {
			idx = i
			break
		}
	}
	if idx == -1 {
		return fmt.Errorf("item not in backpack")
	}
	// Remove 1 from backpack
	if ps.Char.Backpack[idx].Count > 1 {
		ps.Char.Backpack[idx].Count--
	} else {
		ps.Char.Backpack = append(ps.Char.Backpack[:idx], ps.Char.Backpack[idx+1:]...)
	}
	// Return previously equipped item to backpack
	if prevID, exists := ps.Char.Equipment[it.Slot]; exists && prevID > 0 {
		idle.AddToBackpack(ps.Char, m.DP, prevID, 1)
	}
	ps.Char.Equipment[it.Slot] = itemID
	ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("Equipped %s.", it.Name))
	_ = m.Store.SaveCharacter(ps.Char)
	return nil
}

func (m *Manager) runHubLoop() {
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-m.hubStop:
			return
		case <-ticker.C:
			m.broadcastHubState()
		}
	}
}

func (m *Manager) broadcastHubState() {
	m.mu.RLock()
	if len(m.hubPlayers) == 0 {
		m.mu.RUnlock()
		return
	}
	players := make([]*PlayerSession, 0, len(m.hubPlayers))
	entities := make([]EntityState, 0, len(m.hubPlayers))
	for _, ps := range m.hubPlayers {
		ps.mu.Lock()
		players = append(players, ps)
		entities = append(entities, EntityState{
			ID:        fmt.Sprintf("p-%d", ps.Char.ID),
			Kind:      "player",
			Name:      ps.Char.Name,
			SpriteKey: "player",
			OutfitID:  128,
			X:         ps.Pos.X,
			Y:         ps.Pos.Y,
			Z:         ps.Pos.Z,
			Dir:       ps.Dir,
			HP:        ps.Char.HP,
			MaxHP:     ps.Char.MaxHP,
			Level:     ps.Char.Level,
		})
		ps.mu.Unlock()
	}
	m.mu.RUnlock()

	hubName := "Hub"
	if hm, ok := m.Maps["hub"]; ok && hm.Name != "" {
		hubName = hm.Name
	}

	for _, ps := range players {
		ps.mu.Lock()
		pkt := StatePacket{
			Type:        "state",
			ZoneID:      "hub",
			ZoneName:    hubName,
			IsHub:       true,
			MapID:       "hub",
			Character:   ps.Char,
			XPNextLevel: db.XPForLevel(ps.Char.Level + 1),
			Entities:    entities,
			Logs:        ps.PendingLogs,
			SessionKills: ps.SessionKills,
			SessionXP:    ps.SessionXP,
			SessionGold:  ps.SessionGold,
		}
		ps.PendingLogs = nil
		ps.mu.Unlock()
		_ = ps.Sender.SendJSON(pkt)
	}
}

func (h *HuntInstance) Stop() {
	h.stopOnce.Do(func() {
		close(h.stopCh)
	})
}

func (h *HuntInstance) runLoop() {
	ticker := time.NewTicker(h.mgr.TickInterval)
	defer ticker.Stop()
	saveTick := 0

	for {
		select {
		case <-h.stopCh:
			return
		case <-ticker.C:
			h.tick()
			saveTick++
			if saveTick >= 100 { // Save every 10s
				saveTick = 0
				h.Session.mu.Lock()
				_ = h.mgr.Store.SaveCharacter(h.Session.Char)
				h.Session.mu.Unlock()
			}
		}
	}
}

func (h *HuntInstance) tick() {
	ps := h.Session
	ps.mu.Lock()
	defer ps.mu.Unlock()

	// Cooldowns & natural regen
	if ps.MoveCooldown > 0 {
		ps.MoveCooldown--
	}
	if ps.AttackCooldown > 0 {
		ps.AttackCooldown--
	}
	if ps.HealCooldown > 0 {
		ps.HealCooldown--
	}
	if ps.SpellCooldown > 0 {
		ps.SpellCooldown--
	}
	ps.RegenTicks++
	if ps.RegenTicks >= 20 { // every 2s
		ps.RegenTicks = 0
		if ps.Char.HP < ps.Char.MaxHP {
			ps.Char.HP = minInt(ps.Char.MaxHP, ps.Char.HP+3)
		}
		if ps.Char.MP < ps.Char.MaxMP {
			ps.Char.MP = minInt(ps.Char.MaxMP, ps.Char.MP+5)
		}
	}

	// 1. Evaluate Auto-Heal & Auto-Mana rules
	h.evaluateSupportRules(ps)

	// 2. Auto-Loot nearby drops
	if ps.Char.IdleRules.AutoLoot && len(h.Loot) > 0 {
		remaining := h.Loot[:0]
		for _, drop := range h.Loot {
			if world.Chebyshev(ps.Pos, world.Pos{X: drop.X, Y: drop.Y}) <= 2 {
				idle.AddToBackpack(ps.Char, h.mgr.DP, drop.ItemID, drop.Count)
				if it, ok := h.mgr.DP.Items[drop.ItemID]; ok {
					if it.Type == "currency" {
						ps.SessionGold += int64(drop.Count)
					}
					ps.PendingTexts = append(ps.PendingTexts, FloatingText{
						X: drop.X, Y: drop.Y,
						Text:  fmt.Sprintf("+%d %s", drop.Count, it.Name),
						Color: "#f0d040",
					})
				}
			} else {
				remaining = append(remaining, drop)
			}
		}
		h.Loot = remaining
	}

	// Build occupied map
	occupied := make(map[world.Pos]bool, len(h.Monsters)+1)
	occupied[ps.Pos] = true
	for _, mon := range h.Monsters {
		if mon.Alive {
			occupied[mon.Pos] = true
		}
	}

	// 3. Player Auto-Hunt AI (targeting by TargetPriority, movement, attacks & spells)
	var target *MonsterEntity
	targetDist := 9999
	adjacentCount := 0
	priority := ps.Char.IdleRules.TargetPriority
	if priority == "" {
		priority = "nearest"
	}

	for _, mon := range h.Monsters {
		if !mon.Alive {
			continue
		}
		d := world.Chebyshev(ps.Pos, mon.Pos)
		if d <= 1 {
			adjacentCount++
		}
		if target == nil {
			target = mon
			targetDist = d
			continue
		}
		better := false
		switch priority {
		case "lowest_hp":
			better = mon.HP < target.HP || (mon.HP == target.HP && d < targetDist)
		case "highest_hp":
			better = mon.HP > target.HP || (mon.HP == target.HP && d < targetDist)
		case "farthest":
			better = d > targetDist
		default: // "nearest"
			better = d < targetDist
		}
		if better {
			target = mon
			targetDist = d
		}
	}

	nearest := target
	nearestDist := targetDist

	if nearest != nil {
		ps.TargetID = nearest.ID
	} else {
		ps.TargetID = ""
	}

	if ps.Char.IdleRules.AutoHunt && ps.MoveCooldown == 0 {
		if nearest != nil && nearestDist > 1 {
			next := world.FindNextStep(h.Map, ps.Pos, nearest.Pos, occupied, true)
			if next != ps.Pos {
				delete(occupied, ps.Pos)
				ps.Dir = dirFromDelta(next.X-ps.Pos.X, next.Y-ps.Pos.Y)
				ps.Pos = next
				occupied[ps.Pos] = true
				ps.MoveCooldown = 3
			}
		} else if nearest == nil && len(h.Hunt.Waypoints) > 0 {
			wp := h.Hunt.Waypoints[ps.WaypointIdx%len(h.Hunt.Waypoints)]
			goal := world.Pos{X: wp[0], Y: wp[1]}
			if world.Chebyshev(ps.Pos, goal) <= 1 {
				ps.WaypointIdx = (ps.WaypointIdx + 1) % len(h.Hunt.Waypoints)
			} else {
				next := world.FindNextStep(h.Map, ps.Pos, goal, occupied, false)
				if next != ps.Pos {
					delete(occupied, ps.Pos)
					ps.Dir = dirFromDelta(next.X-ps.Pos.X, next.Y-ps.Pos.Y)
					ps.Pos = next
					occupied[ps.Pos] = true
					ps.MoveCooldown = 3
				}
			}
		}
	}

	// 4. Player Attack Spells & Basic Melee
	if nearest != nil {
		// AoE Attack Rules
		if ps.SpellCooldown == 0 {
			for _, rule := range ps.Char.IdleRules.AttackRules {
				if !rule.Enabled || adjacentCount < rule.MinMonsters {
					continue
				}
				sp, ok := h.mgr.DP.Spells[rule.SpellID]
				if !ok || ps.Char.Level < sp.MinLevel || ps.Char.MP < sp.ManaCost {
					continue
				}
				ps.Char.MP -= sp.ManaCost
				ps.SpellCooldown = maxInt(10, sp.CooldownMs/100)
				ps.PendingTexts = append(ps.PendingTexts, FloatingText{
					X: ps.Pos.X, Y: ps.Pos.Y, Text: sp.Words, Color: "#ff9933",
				})
				radius := sp.Radius
				if radius <= 0 {
					radius = 1
				}
				for _, mon := range h.Monsters {
					if mon.Alive && world.Chebyshev(ps.Pos, mon.Pos) <= radius {
						dmg := sp.MinValue + h.rng.Intn(maxInt(1, sp.MaxValue-sp.MinValue+1)) + ps.Char.Level*2
						h.damageMonster(ps, mon, dmg, sp.EffectKey)
					}
				}
				break
			}
		}

		// Basic melee attack
		if nearest.Alive && world.Chebyshev(ps.Pos, nearest.Pos) <= 1 && ps.AttackCooldown == 0 {
			dmg := h.rollPlayerDamage(ps.Char)
			h.damageMonster(ps, nearest, dmg, "hit")
			ps.AttackCooldown = 10 // 1 attack/sec
		}
	}

	// 5. Monsters AI (respawn, chase, attack)
	for _, mon := range h.Monsters {
		if !mon.Alive {
			mon.RespawnCounter--
			if mon.RespawnCounter <= 0 {
				mon.Alive = true
				mon.HP = mon.Def.MaxHP
				mon.Pos = world.Pos{X: mon.Spawn.X, Y: mon.Spawn.Y}
				ps.PendingEffects = append(ps.PendingEffects, VisualEffect{
					X: mon.Pos.X, Y: mon.Pos.Y, EffectKey: "teleport",
				})
			}
			continue
		}

		if mon.MoveCooldown > 0 {
			mon.MoveCooldown--
		}
		if mon.AttackCooldown > 0 {
			mon.AttackCooldown--
		}

		dist := world.Chebyshev(mon.Pos, ps.Pos)
		if dist > 1 && dist <= 8 && mon.MoveCooldown == 0 {
			next := world.FindNextStep(h.Map, mon.Pos, ps.Pos, occupied, true)
			if next != mon.Pos && !occupied[next] {
				delete(occupied, mon.Pos)
				mon.Dir = dirFromDelta(next.X-mon.Pos.X, next.Y-mon.Pos.Y)
				mon.Pos = next
				occupied[mon.Pos] = true
				mon.MoveCooldown = maxInt(3, mon.Def.SpeedTicks)
			}
		} else if dist <= 1 && mon.AttackCooldown == 0 {
			rawDmg := mon.Def.MinDamage + h.rng.Intn(maxInt(1, mon.Def.MaxDamage-mon.Def.MinDamage+1))
			mitigated := maxInt(1, rawDmg-h.playerArmor(ps.Char)/2)
			ps.Char.HP -= mitigated
			mon.AttackCooldown = maxInt(8, mon.Def.AttackTicks)
			ps.PendingEffects = append(ps.PendingEffects, VisualEffect{
				X: ps.Pos.X, Y: ps.Pos.Y, EffectKey: "blood",
			})
			ps.PendingTexts = append(ps.PendingTexts, FloatingText{
				X: ps.Pos.X, Y: ps.Pos.Y, Text: fmt.Sprintf("-%d", mitigated), Color: "#ff3333",
			})
			if ps.Char.HP <= 0 {
				ps.Char.HP = ps.Char.MaxHP
				ps.Char.MP = ps.Char.MaxMP
				ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("You were defeated by %s! Returned safely to Thais Hub.", mon.Def.Name))
				go h.mgr.EnterHub(ps)
				return
			}
		}
	}

	// 6. Send state delta to player
	entities := make([]EntityState, 0, len(h.Monsters)+1)
	entities = append(entities, EntityState{
		ID:        fmt.Sprintf("p-%d", ps.Char.ID),
		Kind:      "player",
		Name:      ps.Char.Name,
		SpriteKey: "player",
		OutfitID:  128,
		X:         ps.Pos.X,
		Y:         ps.Pos.Y,
		Dir:       ps.Dir,
		HP:        ps.Char.HP,
		MaxHP:     ps.Char.MaxHP,
		Level:     ps.Char.Level,
	})
	for _, mon := range h.Monsters {
		if !mon.Alive {
			continue
		}
		entities = append(entities, EntityState{
			ID:        mon.ID,
			Kind:      "monster",
			Name:      mon.Def.Name,
			SpriteKey: mon.Def.SpriteKey,
			OutfitID:  mon.Def.OutfitID,
			X:         mon.Pos.X,
			Y:         mon.Pos.Y,
			Dir:       mon.Dir,
			HP:        mon.HP,
			MaxHP:     mon.Def.MaxHP,
		})
	}

	pkt := StatePacket{
		Type:          "state",
		ZoneID:        h.Hunt.ID,
		ZoneName:      h.Hunt.Name,
		IsHub:         false,
		MapID:         h.Hunt.MapFile,
		Character:     ps.Char,
		XPNextLevel:   db.XPForLevel(ps.Char.Level + 1),
		Entities:      entities,
		Loot:          h.Loot,
		Effects:       ps.PendingEffects,
		FloatingTexts: ps.PendingTexts,
		Logs:          ps.PendingLogs,
		SessionKills:  ps.SessionKills,
		SessionXP:     ps.SessionXP,
		SessionGold:   ps.SessionGold,
		TargetID:      ps.TargetID,
	}
	ps.PendingEffects = nil
	ps.PendingTexts = nil
	ps.PendingLogs = nil

	_ = ps.Sender.SendJSON(pkt)
}

func (h *HuntInstance) evaluateSupportRules(ps *PlayerSession) {
	hpPct := (ps.Char.HP * 100) / maxInt(1, ps.Char.MaxHP)
	mpPct := (ps.Char.MP * 100) / maxInt(1, ps.Char.MaxMP)

	if ps.HealCooldown == 0 {
		for _, rule := range ps.Char.IdleRules.HealRules {
			if !rule.Enabled || hpPct > rule.HPPercent {
				continue
			}
			if rule.ActionType == "spell" {
				sp, ok := h.mgr.DP.Spells[rule.ActionID]
				if !ok || ps.Char.Level < sp.MinLevel || ps.Char.MP < sp.ManaCost {
					continue
				}
				heal := sp.MinValue + h.rng.Intn(maxInt(1, sp.MaxValue-sp.MinValue+1)) + ps.Char.Level*2
				ps.Char.MP -= sp.ManaCost
				ps.Char.HP = minInt(ps.Char.MaxHP, ps.Char.HP+heal)
				ps.HealCooldown = maxInt(10, sp.CooldownMs/100)
				ps.PendingEffects = append(ps.PendingEffects, VisualEffect{
					X: ps.Pos.X, Y: ps.Pos.Y, EffectKey: "heal",
				})
				ps.PendingTexts = append(ps.PendingTexts, FloatingText{
					X: ps.Pos.X, Y: ps.Pos.Y, Text: fmt.Sprintf("+%d (%s)", heal, sp.Words), Color: "#33ff66",
				})
				break
			} else if rule.ActionType == "potion" {
				itemID, err := strconv.Atoi(rule.ActionID)
				if err != nil {
					continue
				}
				if h.consumePotion(ps, itemID) {
					ps.HealCooldown = 10
					break
				}
			}
		}
	}

	for _, rule := range ps.Char.IdleRules.ManaRules {
		if !rule.Enabled || mpPct > rule.MPPercent {
			continue
		}
		if h.consumePotion(ps, rule.ItemID) {
			break
		}
	}
}

func (h *HuntInstance) consumePotion(ps *PlayerSession, itemID int) bool {
	it, ok := h.mgr.DP.Items[itemID]
	if !ok || it.Type != "potion" {
		return false
	}
	for i := range ps.Char.Backpack {
		if ps.Char.Backpack[i].ItemID == itemID && ps.Char.Backpack[i].Count > 0 {
			ps.Char.Backpack[i].Count--
			if ps.Char.Backpack[i].Count == 0 {
				ps.Char.Backpack = append(ps.Char.Backpack[:i], ps.Char.Backpack[i+1:]...)
			}
			if it.HealHP > 0 {
				ps.Char.HP = minInt(ps.Char.MaxHP, ps.Char.HP+it.HealHP)
				ps.PendingTexts = append(ps.PendingTexts, FloatingText{
					X: ps.Pos.X, Y: ps.Pos.Y, Text: fmt.Sprintf("+%d HP", it.HealHP), Color: "#44ff88",
				})
			}
			if it.HealMP > 0 {
				ps.Char.MP = minInt(ps.Char.MaxMP, ps.Char.MP+it.HealMP)
				ps.PendingTexts = append(ps.PendingTexts, FloatingText{
					X: ps.Pos.X, Y: ps.Pos.Y, Text: fmt.Sprintf("+%d MP", it.HealMP), Color: "#5599ff",
				})
			}
			ps.PendingEffects = append(ps.PendingEffects, VisualEffect{
				X: ps.Pos.X, Y: ps.Pos.Y, EffectKey: "heal",
			})
			return true
		}
	}
	return false
}

func (h *HuntInstance) damageMonster(ps *PlayerSession, mon *MonsterEntity, dmg int, effectKey string) {
	mon.HP -= dmg
	ps.PendingEffects = append(ps.PendingEffects, VisualEffect{
		X: mon.Pos.X, Y: mon.Pos.Y, EffectKey: effectKey,
	})
	ps.PendingTexts = append(ps.PendingTexts, FloatingText{
		X: mon.Pos.X, Y: mon.Pos.Y, Text: fmt.Sprintf("-%d", dmg), Color: "#ff5555",
	})

	if mon.HP <= 0 {
		mon.Alive = false
		mon.HP = 0
		mon.RespawnCounter = maxInt(25, mon.Spawn.RespawnTicks)

		ps.SessionKills++
		ps.SessionXP += int64(mon.Def.Experience)
		ps.Char.Experience += int64(mon.Def.Experience)
		ps.PendingTexts = append(ps.PendingTexts, FloatingText{
			X: mon.Pos.X, Y: mon.Pos.Y, Text: fmt.Sprintf("+%d XP", mon.Def.Experience), Color: "#ffffff",
		})

		for ps.Char.Experience >= db.XPForLevel(ps.Char.Level+1) {
			ps.Char.Level++
			db.RecalcStats(ps.Char)
			ps.Char.HP = ps.Char.MaxHP
			ps.Char.MP = ps.Char.MaxMP
			ps.PendingLogs = append(ps.PendingLogs, fmt.Sprintf("You advanced from Level %d to Level %d!", ps.Char.Level-1, ps.Char.Level))
			ps.PendingEffects = append(ps.PendingEffects, VisualEffect{
				X: ps.Pos.X, Y: ps.Pos.Y, EffectKey: "levelup",
			})
		}

		// Roll loot
		for _, drop := range mon.Def.Loot {
			if h.rng.Float64() <= drop.Chance {
				qty := drop.Min
				if drop.Max > drop.Min {
					qty += h.rng.Intn(drop.Max - drop.Min + 1)
				}
				it, ok := h.mgr.DP.Items[drop.ItemID]
				if !ok {
					continue
				}
				h.lootSeq++
				h.Loot = append(h.Loot, GroundLoot{
					ID:        fmt.Sprintf("l-%d", h.lootSeq),
					ItemID:    drop.ItemID,
					SpriteKey: it.SpriteKey,
					Count:     qty,
					X:         mon.Pos.X,
					Y:         mon.Pos.Y,
				})
			}
		}
	}
}

func (h *HuntInstance) rollPlayerDamage(c *db.Character) int {
	atk := 10
	if wID, ok := c.Equipment["weapon"]; ok {
		if it, exists := h.mgr.DP.Items[wID]; exists && it.Attack > 0 {
			atk = it.Attack
		}
	}
	maxDmg := atk + c.Level*2
	minDmg := maxInt(2, maxDmg/2)
	return minDmg + h.rng.Intn(maxInt(1, maxDmg-minDmg+1))
}

func (h *HuntInstance) playerArmor(c *db.Character) int {
	total := 0
	for _, itemID := range c.Equipment {
		if it, ok := h.mgr.DP.Items[itemID]; ok {
			total += it.Armor + it.Defense/2
		}
	}
	return total
}

func dirFromDelta(dx, dy int) string {
	switch {
	case dy < 0:
		return "north"
	case dy > 0:
		return "south"
	case dx > 0:
		return "east"
	default:
		return "west"
	}
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
