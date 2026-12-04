package net

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"log"
	"net/http"
	"sync"

	"github.com/gorilla/websocket"
	"tibia-idle/server/internal/db"
	"tibia-idle/server/internal/engine"
)

type Gateway struct {
	Mgr      *engine.Manager
	Store    *db.Store
	upgrader websocket.Upgrader
	mu       sync.RWMutex
	tokens   map[string]int64 // token -> accountID
}

func NewGateway(mgr *engine.Manager, store *db.Store) *Gateway {
	return &Gateway{
		Mgr:   mgr,
		Store: store,
		upgrader: websocket.Upgrader{
			CheckOrigin: func(r *http.Request) bool { return true },
		},
		tokens: make(map[string]int64),
	}
}

func (g *Gateway) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/register", g.withCORS(g.handleRegister))
	mux.HandleFunc("/api/login", g.withCORS(g.handleLogin))
	mux.HandleFunc("/api/datapack", g.withCORS(g.handleDatapack))
	mux.HandleFunc("/ws", g.handleWS)
	return mux
}

func (g *Gateway) withCORS(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next(w, r)
	}
}

func (g *Gateway) issueToken(accountID int64) string {
	var b [24]byte
	_, _ = rand.Read(b[:])
	tok := hex.EncodeToString(b[:])
	g.mu.Lock()
	g.tokens[tok] = accountID
	g.mu.Unlock()
	return tok
}

func (g *Gateway) handleRegister(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Name     string `json:"name"`
		Vocation string `json:"vocation"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Username == "" || req.Password == "" || req.Name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "username, password and name are required"})
		return
	}
	char, err := g.Store.Register(req.Username, req.Password, req.Name, req.Vocation)
	if err != nil {
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"token":     g.issueToken(char.AccountID),
		"character": char,
	})
}

func (g *Gateway) handleLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	char, err := g.Store.Authenticate(req.Username, req.Password)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid credentials"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":     g.issueToken(char.AccountID),
		"character": char,
	})
}

func (g *Gateway) handleDatapack(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"items":    g.Mgr.DP.Items,
		"monsters": g.Mgr.DP.Monsters,
		"spells":   g.Mgr.DP.Spells,
		"hunts":    g.Mgr.DP.HuntList,
		"maps":     g.Mgr.DP.Maps,
		"npcs":     g.Mgr.DP.NPCs,
		"shops":    g.Mgr.DP.Shops,
	})
}

type wsClient struct {
	conn *websocket.Conn
	mu   sync.Mutex
}

func (c *wsClient) SendJSON(v any) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.conn.WriteJSON(v)
}

type clientMessage struct {
	Type       string         `json:"type"`
	DX         int            `json:"dx,omitempty"`
	DY         int            `json:"dy,omitempty"`
	X          int            `json:"x,omitempty"`
	Y          int            `json:"y,omitempty"`
	HuntID     string         `json:"huntId,omitempty"`
	ItemID     int            `json:"itemId,omitempty"`
	Count      int            `json:"count,omitempty"`
	Slot       string         `json:"slot,omitempty"`
	Text       string         `json:"text,omitempty"`
	TargetID   string         `json:"targetId,omitempty"`
	NPCID      string         `json:"npcId,omitempty"`
	ActionType string         `json:"actionType,omitempty"`
	ActionID   string         `json:"actionId,omitempty"`
	Outfit     *db.OutfitSpec `json:"outfit,omitempty"`
	Rules      db.IdleRules   `json:"rules,omitempty"`
}

func (g *Gateway) handleWS(w http.ResponseWriter, r *http.Request) {
	tok := r.URL.Query().Get("token")
	g.mu.RLock()
	accID, ok := g.tokens[tok]
	g.mu.RUnlock()
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	char, err := g.Store.GetCharacterByAccount(accID)
	if err != nil {
		http.Error(w, "character not found", http.StatusNotFound)
		return
	}

	conn, err := g.upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("ws upgrade error: %v", err)
		return
	}
	defer conn.Close()

	client := &wsClient{conn: conn}
	ps, report := g.Mgr.Join(char, client)
	defer g.Mgr.Leave(ps)

	if report != nil {
		_ = client.SendJSON(map[string]any{
			"type":   "offline_report",
			"report": report,
		})
	}

	for {
		var msg clientMessage
		if err := conn.ReadJSON(&msg); err != nil {
			return
		}
		switch msg.Type {
		case "move":
			g.Mgr.MovePlayerManual(ps, msg.DX, msg.DY)
		case "turn":
			g.Mgr.TurnPlayer(ps, msg.DX, msg.DY)
		case "move_to":
			g.Mgr.MovePlayerToward(ps, msg.X, msg.Y)
		case "use_tile":
			g.Mgr.UseTile(ps, msg.X, msg.Y)
		case "look_tile":
			g.Mgr.LookTile(ps, msg.X, msg.Y)
		case "rotate_tile":
			g.Mgr.RotateTile(ps, msg.X, msg.Y)
		case "depot_deposit":
			g.Mgr.DepotDeposit(ps, msg.ItemID, msg.Count)
		case "depot_withdraw":
			g.Mgr.DepotWithdraw(ps, msg.ItemID, msg.Count)
		case "depot_deposit_all":
			g.Mgr.DepotDepositAll(ps)
		case "say":
			g.Mgr.SayChat(ps, msg.Text)
		case "set_target":
			g.Mgr.SetTarget(ps, msg.TargetID)
		case "cast_hotkey":
			g.Mgr.CastHotkey(ps, msg.ActionType, msg.ActionID)
		case "unequip_slot":
			g.Mgr.UnequipSlot(ps, msg.Slot)
		case "set_outfit":
			if msg.Outfit != nil {
				g.Mgr.SetOutfit(ps, *msg.Outfit)
			}
		case "respawn":
			g.Mgr.EnterHub(ps)
		case "enter_hunt":
			if err := g.Mgr.EnterHunt(ps, msg.HuntID); err != nil {
				_ = client.SendJSON(map[string]any{"type": "error", "message": err.Error()})
			}
		case "return_hub":
			g.Mgr.EnterHub(ps)
		case "update_rules":
			g.Mgr.UpdateIdleRules(ps, msg.Rules)
		case "buy_item":
			if err := g.Mgr.BuyItem(ps, msg.ItemID, msg.Count); err != nil {
				_ = client.SendJSON(map[string]any{"type": "error", "message": err.Error()})
			}
		case "sell_item":
			if err := g.Mgr.SellItem(ps, msg.ItemID, msg.Count); err != nil {
				_ = client.SendJSON(map[string]any{"type": "error", "message": err.Error()})
			}
		case "request_shop":
			if err := g.Mgr.RequestShop(ps); err != nil {
				_ = client.SendJSON(map[string]any{"type": "error", "message": err.Error()})
			}
		case "npc_trade":
			if err := g.Mgr.OpenNpcShop(ps, msg.NPCID); err != nil {
				_ = client.SendJSON(map[string]any{"type": "error", "message": err.Error()})
			}
		case "equip_item":
			if err := g.Mgr.EquipItem(ps, msg.ItemID); err != nil {
				_ = client.SendJSON(map[string]any{"type": "error", "message": err.Error()})
			}
		}
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
