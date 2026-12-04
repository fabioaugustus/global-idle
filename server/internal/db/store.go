package db

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
)

var (
	ErrUserExists   = errors.New("account or character already exists")
	ErrInvalidCreds = errors.New("invalid account or password")
)

type HealRule struct {
	Enabled    bool   `json:"enabled"`
	HPPercent  int    `json:"hpPercent"`  // Trigger when HP% <= HPPercent
	ActionType string `json:"actionType"` // "spell" or "potion"
	ActionID   string `json:"actionId"`   // e.g. "exura", "exura_gran", or item ID "200"
}

type ManaRule struct {
	Enabled   bool   `json:"enabled"`
	MPPercent int    `json:"mpPercent"`
	ItemID    int    `json:"itemId"`
}

type AttackRule struct {
	Enabled     bool   `json:"enabled"`
	MinMonsters int    `json:"minMonsters"`
	SpellID     string `json:"spellId"`
}

type IdlePreset struct {
	Name           string       `json:"name"`
	TargetPriority string       `json:"targetPriority"` // "nearest", "lowest_hp", "highest_hp", "farthest"
	HealRules      []HealRule   `json:"healRules"`
	ManaRules      []ManaRule   `json:"manaRules"`
	AttackRules    []AttackRule `json:"attackRules"`
}

type IdleRules struct {
	AutoHunt       bool         `json:"autoHunt"`
	AutoLoot       bool         `json:"autoLoot"`
	TargetPriority string       `json:"targetPriority"` // "nearest", "lowest_hp", "highest_hp", "farthest"
	ActivePreset   int          `json:"activePreset"`
	Presets        []IdlePreset `json:"presets,omitempty"`
	HealRules      []HealRule   `json:"healRules"`
	ManaRules      []ManaRule   `json:"manaRules"`
	AttackRules    []AttackRule `json:"attackRules"`
}

type ItemStack struct {
	ItemID int `json:"itemId"`
	Count  int `json:"count"`
}

type OutfitSpec struct {
	ID   uint32 `json:"id"`
	Head string `json:"head"`
	Body string `json:"body"`
	Legs string `json:"legs"`
	Feet string `json:"feet"`
}

func DefaultOutfit() OutfitSpec {
	return OutfitSpec{
		ID:   128,
		Head: "#d7af78",
		Body: "#345ca8",
		Legs: "#4e4840",
		Feet: "#382a20",
	}
}

// SkillProgress stores a Tibia-style skill level plus the percentage towards
// the next level. Percent is always 0..99.
type SkillProgress struct {
	Level   int `json:"level"`
	Percent int `json:"percent"`
}

type Skills struct {
	Fist      SkillProgress `json:"fist"`
	Club      SkillProgress `json:"club"`
	Sword     SkillProgress `json:"sword"`
	Axe       SkillProgress `json:"axe"`
	Distance  SkillProgress `json:"distance"`
	Shielding SkillProgress `json:"shielding"`
	Fishing   SkillProgress `json:"fishing"`
	Magic     SkillProgress `json:"magic"`
}

// DefaultSkills keeps the values the old client used to invent, so existing
// characters do not suddenly look weaker after the skill system lands.
func DefaultSkills(level int, vocation string) Skills {
	if level < 1 {
		level = 1
	}
	melee := 10 + level*2
	shield := 10 + (level*18)/10
	dist := 10 + level
	if vocation == "Paladin" {
		dist = 10 + (level*22)/10
	}
	magic := level/2 + 2
	if vocation == "Sorcerer" || vocation == "Druid" {
		magic = level/2 + 8
	}
	capSkill := func(v int) int {
		if v > 200 {
			return 200
		}
		return v
	}
	return Skills{
		Fist:      SkillProgress{Level: capSkill(melee)},
		Club:      SkillProgress{Level: capSkill(melee)},
		Sword:     SkillProgress{Level: capSkill(melee)},
		Axe:       SkillProgress{Level: capSkill(melee)},
		Distance:  SkillProgress{Level: capSkill(dist)},
		Shielding: SkillProgress{Level: capSkill(shield)},
		Fishing:   SkillProgress{Level: 10},
		Magic:     SkillProgress{Level: capSkill(magic)},
	}
}

func (s *Skills) ByKey(key string) *SkillProgress {
	switch key {
	case "fist":
		return &s.Fist
	case "club":
		return &s.Club
	case "sword":
		return &s.Sword
	case "axe":
		return &s.Axe
	case "distance":
		return &s.Distance
	case "shielding":
		return &s.Shielding
	case "fishing":
		return &s.Fishing
	case "magic":
		return &s.Magic
	default:
		return nil
	}
}

// TrainSkill adds progress to a skill and levels it up when it reaches 100%.
// The curve is intentionally simple and idle-friendly.
func TrainSkill(c *Character, key string, amount int) {
	if c == nil || amount <= 0 {
		return
	}
	sp := c.Skills.ByKey(key)
	if sp == nil {
		return
	}
	if sp.Level < 10 {
		sp.Level = 10
	}
	sp.Percent += amount
	for sp.Percent >= 100 {
		sp.Percent -= 100
		sp.Level++
	}
	if sp.Level > 200 {
		sp.Level = 200
		sp.Percent = 0
	}
}

type Character struct {
	ID         int64          `json:"id"`
	AccountID  int64          `json:"accountId"`
	Name       string         `json:"name"`
	Vocation   string         `json:"vocation"`
	Level      int            `json:"level"`
	Experience int64          `json:"experience"`
	HP         int            `json:"hp"`
	MaxHP      int            `json:"maxHp"`
	MP         int            `json:"mp"`
	MaxMP      int            `json:"maxMp"`
	Gold       int64          `json:"gold"`
	ActiveHunt string         `json:"activeHunt"` // "" = Hub, or hunt ID
	Equipment  map[string]int `json:"equipment"`  // slot -> itemID
	Backpack   []ItemStack    `json:"backpack"`
	Depot      []ItemStack    `json:"depot"`
	Outfit     OutfitSpec     `json:"outfit"`
	Skills     Skills         `json:"skills"`
	IdleRules  IdleRules      `json:"idleRules"`
	LastSeenAt int64          `json:"lastSeenAt"`
}

func DefaultIdleRules() IdleRules {
	balancedHeal := []HealRule{
		{Enabled: true, HPPercent: 45, ActionType: "potion", ActionID: "200"},
		{Enabled: true, HPPercent: 75, ActionType: "spell", ActionID: "exura"},
	}
	balancedMana := []ManaRule{
		{Enabled: true, MPPercent: 35, ItemID: 201},
	}
	balancedAtk := []AttackRule{
		{Enabled: true, MinMonsters: 2, SpellID: "exori"},
		{Enabled: false, MinMonsters: 3, SpellID: "gfb"},
	}
	return IdleRules{
		AutoHunt:       true,
		AutoLoot:       true,
		TargetPriority: "nearest",
		ActivePreset:   0,
		HealRules:      balancedHeal,
		ManaRules:      balancedMana,
		AttackRules:    balancedAtk,
		Presets: []IdlePreset{
			{
				Name:           "Balanced",
				TargetPriority: "nearest",
				HealRules:      balancedHeal,
				ManaRules:      balancedMana,
				AttackRules:    balancedAtk,
			},
			{
				Name:           "Rush XP",
				TargetPriority: "lowest_hp",
				HealRules: []HealRule{
					{Enabled: true, HPPercent: 55, ActionType: "potion", ActionID: "200"},
					{Enabled: true, HPPercent: 80, ActionType: "spell", ActionID: "exura_gran"},
				},
				ManaRules: []ManaRule{{Enabled: true, MPPercent: 50, ItemID: 201}},
				AttackRules: []AttackRule{
					{Enabled: true, MinMonsters: 1, SpellID: "exori"},
					{Enabled: true, MinMonsters: 2, SpellID: "gfb"},
				},
			},
			{
				Name:           "Profit",
				TargetPriority: "nearest",
				HealRules: []HealRule{
					{Enabled: true, HPPercent: 35, ActionType: "potion", ActionID: "200"},
					{Enabled: true, HPPercent: 70, ActionType: "spell", ActionID: "exura"},
				},
				ManaRules:   []ManaRule{{Enabled: false, MPPercent: 25, ItemID: 201}},
				AttackRules: []AttackRule{{Enabled: false, MinMonsters: 3, SpellID: "exori"}},
			},
			{
				Name:           "Boss",
				TargetPriority: "highest_hp",
				HealRules: []HealRule{
					{Enabled: true, HPPercent: 65, ActionType: "potion", ActionID: "200"},
					{Enabled: true, HPPercent: 85, ActionType: "spell", ActionID: "exura_gran"},
				},
				ManaRules:   []ManaRule{{Enabled: true, MPPercent: 45, ItemID: 201}},
				AttackRules: []AttackRule{{Enabled: true, MinMonsters: 1, SpellID: "exori"}},
			},
		},
	}
}

func XPForLevel(level int) int64 {
	if level <= 1 {
		return 0
	}
	l := int64(level)
	return (50 * (l*l*l - 6*l*l + 17*l - 12)) / 3
}

func RecalcStats(c *Character) {
	c.MaxHP = 150 + (c.Level-1)*15
	c.MaxMP = 55 + (c.Level-1)*10
	if c.HP > c.MaxHP {
		c.HP = c.MaxHP
	}
	if c.MP > c.MaxMP {
		c.MP = c.MaxMP
	}
}

type Store struct {
	db *sql.DB
}

func Open(path string) (*Store, error) {
	sqlDB, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	sqlDB.SetMaxOpenConns(1)

	schema := `
	CREATE TABLE IF NOT EXISTS accounts (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		username TEXT NOT NULL UNIQUE,
		password_hash TEXT NOT NULL,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE IF NOT EXISTS characters (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		account_id INTEGER NOT NULL UNIQUE,
		name TEXT NOT NULL UNIQUE,
		vocation TEXT NOT NULL,
		level INTEGER NOT NULL,
		experience INTEGER NOT NULL,
		hp INTEGER NOT NULL,
		max_hp INTEGER NOT NULL,
		mp INTEGER NOT NULL,
		max_mp INTEGER NOT NULL,
		gold INTEGER NOT NULL,
		active_hunt TEXT NOT NULL,
		equipment_json TEXT NOT NULL,
		backpack_json TEXT NOT NULL,
		depot_json TEXT NOT NULL DEFAULT '[]',
		outfit_json TEXT NOT NULL DEFAULT '',
		skills_json TEXT NOT NULL DEFAULT '',
		idle_rules_json TEXT NOT NULL,
		last_seen_at INTEGER NOT NULL,
		FOREIGN KEY(account_id) REFERENCES accounts(id)
	);`
	if _, err := sqlDB.Exec(schema); err != nil {
		sqlDB.Close()
		return nil, fmt.Errorf("init schema: %w", err)
	}
	// Backfill depot_json & outfit_json columns for existing databases
	_, _ = sqlDB.Exec(`ALTER TABLE characters ADD COLUMN depot_json TEXT NOT NULL DEFAULT '[]'`)
	_, _ = sqlDB.Exec(`ALTER TABLE characters ADD COLUMN outfit_json TEXT NOT NULL DEFAULT ''`)
	_, _ = sqlDB.Exec(`ALTER TABLE characters ADD COLUMN skills_json TEXT NOT NULL DEFAULT ''`)
	return &Store{db: sqlDB}, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) Register(username, password, charName, vocation string) (*Character, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	now := time.Now().Unix()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(`INSERT INTO accounts (username, password_hash, created_at) VALUES (?, ?, ?)`, username, string(hash), now)
	if err != nil {
		return nil, ErrUserExists
	}
	accID, _ := res.LastInsertId()

	if vocation == "" {
		vocation = "Knight"
	}
	c := &Character{
		AccountID:  accID,
		Name:       charName,
		Vocation:   vocation,
		Level:      1,
		Experience: 0,
		HP:         150,
		MaxHP:      150,
		MP:         55,
		MaxMP:      55,
		Gold:       100,
		ActiveHunt: "",
		Equipment: map[string]int{
			"weapon": 100, // Short Sword
			"shield": 110, // Wooden Shield
			"armor":  120, // Leather Armor
		},
		Backpack: []ItemStack{
			{ItemID: 200, Count: 5}, // Health Potions
			{ItemID: 201, Count: 5}, // Mana Potions
		},
		IdleRules:  DefaultIdleRules(),
		Skills:     DefaultSkills(1, vocation),
		LastSeenAt: now,
	}

	eqBytes, _ := json.Marshal(c.Equipment)
	bpBytes, _ := json.Marshal(c.Backpack)
	rulesBytes, _ := json.Marshal(c.IdleRules)
	skillsBytes, _ := json.Marshal(c.Skills)

	cres, err := tx.Exec(`
		INSERT INTO characters
		(account_id, name, vocation, level, experience, hp, max_hp, mp, max_mp, gold, active_hunt, equipment_json, backpack_json, idle_rules_json, skills_json, last_seen_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.AccountID, c.Name, c.Vocation, c.Level, c.Experience, c.HP, c.MaxHP, c.MP, c.MaxMP,
		c.Gold, c.ActiveHunt, string(eqBytes), string(bpBytes), string(rulesBytes), string(skillsBytes), c.LastSeenAt,
	)
	if err != nil {
		return nil, ErrUserExists
	}
	c.ID, _ = cres.LastInsertId()

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *Store) Authenticate(username, password string) (*Character, error) {
	var accID int64
	var hash string
	err := s.db.QueryRow(`SELECT id, password_hash FROM accounts WHERE username = ?`, username).Scan(&accID, &hash)
	if err != nil {
		return nil, ErrInvalidCreds
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)); err != nil {
		return nil, ErrInvalidCreds
	}
	return s.GetCharacterByAccount(accID)
}

func (s *Store) GetCharacterByAccount(accountID int64) (*Character, error) {
	var c Character
	var eqJSON, bpJSON, depotJSON, outfitJSON, skillsJSON, rulesJSON string
	err := s.db.QueryRow(`
		SELECT id, account_id, name, vocation, level, experience, hp, max_hp, mp, max_mp, gold, active_hunt, equipment_json, backpack_json, depot_json, outfit_json, skills_json, idle_rules_json, last_seen_at
		FROM characters WHERE account_id = ?`, accountID).Scan(
		&c.ID, &c.AccountID, &c.Name, &c.Vocation, &c.Level, &c.Experience,
		&c.HP, &c.MaxHP, &c.MP, &c.MaxMP, &c.Gold, &c.ActiveHunt,
		&eqJSON, &bpJSON, &depotJSON, &outfitJSON, &skillsJSON, &rulesJSON, &c.LastSeenAt,
	)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(eqJSON), &c.Equipment)
	_ = json.Unmarshal([]byte(bpJSON), &c.Backpack)
	_ = json.Unmarshal([]byte(depotJSON), &c.Depot)
	if outfitJSON != "" {
		_ = json.Unmarshal([]byte(outfitJSON), &c.Outfit)
	}
	if c.Outfit.ID == 0 {
		c.Outfit = DefaultOutfit()
	}
	if skillsJSON != "" {
		_ = json.Unmarshal([]byte(skillsJSON), &c.Skills)
	}
	if c.Skills.Sword.Level == 0 {
		c.Skills = DefaultSkills(c.Level, c.Vocation)
	}
	_ = json.Unmarshal([]byte(rulesJSON), &c.IdleRules)
	if c.Equipment == nil {
		c.Equipment = make(map[string]int)
	}
	if c.Depot == nil {
		c.Depot = []ItemStack{}
	}
	if len(c.IdleRules.Presets) == 0 {
		def := DefaultIdleRules()
		c.IdleRules.Presets = def.Presets
	}
	if c.IdleRules.TargetPriority == "" {
		c.IdleRules.TargetPriority = "nearest"
	}
	return &c, nil
}

func (s *Store) SaveCharacter(c *Character) error {
	c.LastSeenAt = time.Now().Unix()
	eqBytes, _ := json.Marshal(c.Equipment)
	bpBytes, _ := json.Marshal(c.Backpack)
	depotBytes, _ := json.Marshal(c.Depot)
	outfitBytes, _ := json.Marshal(c.Outfit)
	skillsBytes, _ := json.Marshal(c.Skills)
	rulesBytes, _ := json.Marshal(c.IdleRules)
	_, err := s.db.Exec(`
		UPDATE characters
		SET level = ?, experience = ?, hp = ?, max_hp = ?, mp = ?, max_mp = ?, gold = ?,
		    active_hunt = ?, equipment_json = ?, backpack_json = ?, depot_json = ?, outfit_json = ?, skills_json = ?, idle_rules_json = ?, last_seen_at = ?
		WHERE id = ?`,
		c.Level, c.Experience, c.HP, c.MaxHP, c.MP, c.MaxMP, c.Gold,
		c.ActiveHunt, string(eqBytes), string(bpBytes), string(depotBytes), string(outfitBytes), string(skillsBytes), string(rulesBytes), c.LastSeenAt, c.ID,
	)
	return err
}
