import React, { useCallback, useEffect, useRef, useState } from "react";
import { Datapack, IdleRules, OfflineReport, StatePacket } from "./types";
import { LoginScreen } from "./ui/LoginScreen";
import { GameViewport } from "./game/GameViewport";
import { RightSidebar } from "./ui/RightSidebar";
import { ItemSprite } from "./ui/ItemSprite";
import { HelperModal } from "./ui/HelperModal";
import { tibia14Assets } from "./game/Tibia14Assets";

const API_BASE = "http://127.0.0.1:8080";
const WS_BASE = "ws://127.0.0.1:8080/ws";

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(null);
  const [datapack, setDatapack] = useState<Datapack | null>(null);
  const [assetsReady, setAssetsReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState<{ done: number; total: number; label: string }>({
    done: 0,
    total: 1,
    label: "Conectando ao servidor...",
  });
  const [state, setState] = useState<StatePacket | null>(null);
  const [logs, setLogs] = useState<string[]>(["Welcome to Tibia Idle!"]);
  const [showHunts, setShowHunts] = useState(false);
  const [showShop, setShowShop] = useState(false);
  const [consoleTab, setConsoleTab] = useState<"local" | "server" | "loot">("server");
  const [chatInput, setChatInput] = useState("");
  const [helperTab, setHelperTab] = useState<"combat" | "healing" | "presets" | null>(null);
  const [offlineReport, setOfflineReport] = useState<OfflineReport | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const appendLogs = useCallback((lines: string[]) => {
    if (!lines.length) return;
    setLogs((prev) => [...prev, ...lines].slice(-150));
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setAssetsReady(false);

    (async () => {
      try {
        setLoadProgress({ done: 0, total: 1, label: "Baixando datapack do servidor..." });
        const dp: Datapack = await fetch(`${API_BASE}/api/datapack`).then((r) => r.json());
        if (!active) return;
        setDatapack(dp);

        await tibia14Assets.preloadForDatapack(dp, (done, total, label) => {
          if (active) setLoadProgress({ done, total, label });
        });
        if (active) setAssetsReady(true);
      } catch {
        if (active) setAssetsReady(true);
      }
    })();

    const ws = new WebSocket(`${WS_BASE}?token=${encodeURIComponent(token)}`);
    wsRef.current = ws;

    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "state") {
        const pkt = msg as StatePacket;
        setState(pkt);
        if (pkt.logs?.length) appendLogs(pkt.logs);
      } else if (msg.type === "tile_update") {
        setDatapack((prev) => {
          if (!prev) return prev;
          const m = prev.maps[msg.mapId];
          if (!m) return prev;
          if (m.floors && msg.z && m.floors[msg.z]?.[msg.y]) {
            m.floors[msg.z][msg.y][msg.x] = msg.layers;
          } else if (m.layers && m.layers[msg.y]) {
            m.layers[msg.y][msg.x] = msg.layers;
          }
          return { ...prev, maps: { ...prev.maps, [msg.mapId]: { ...m } } };
        });
      } else if (msg.type === "offline_report") {
        setOfflineReport(msg.report as OfflineReport);
      } else if (msg.type === "error") {
        appendLogs([`[Error] ${msg.message}`]);
      }
    };

    ws.onclose = () => {
      appendLogs(["Disconnected from server."]);
    };

    return () => {
      active = false;
      ws.close();
      wsRef.current = null;
    };
  }, [token, appendLogs]);

  const send = useCallback((payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const handleMove = useCallback((dx: number, dy: number) => send({ type: "move", dx, dy }), [send]);
  const handleMoveTo = useCallback((x: number, y: number) => send({ type: "move_to", x, y }), [send]);
  const handleUseTile = useCallback((x: number, y: number) => send({ type: "use_tile", x, y }), [send]);
  const handleUpdateRules = useCallback((rules: IdleRules) => send({ type: "update_rules", rules }), [send]);
  const handleEnterHunt = useCallback((huntId: string) => {
    send({ type: "enter_hunt", huntId });
    setShowHunts(false);
  }, [send]);

  if (!token) {
    return <LoginScreen apiBase={API_BASE} onAuthenticated={setToken} />;
  }

  if (!state || !datapack || !assetsReady) {
    const pct = Math.min(100, Math.round((loadProgress.done / Math.max(1, loadProgress.total)) * 100));
    return (
      <div className="login-wrapper">
        <img
          src="/assets/tibia14-ui/images/skin/classic/client-dragon-logo-regular.png"
          alt="Tibia"
          style={{ height: 68, imageRendering: "pixelated" }}
        />
        <div className="tibia-dialog" style={{ width: 340 }}>
          <div className="tibia-window-title">
            <span>Pré-carregando Sprites (Tibia 14)</span>
            <span style={{ color: "#f0d040" }}>{pct}%</span>
          </div>
          <div className="tibia-window-body" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 10, color: "#ddd" }}>{loadProgress.label}</div>
            <div className="bar-track" style={{ height: 14 }}>
              <div className="bar-fill" style={{ width: `${pct}%`, background: "#2ca63b" }} />
              <div className="bar-text">{pct}%</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentMap = datapack.maps[state.mapId] ?? null;
  const shopItems = Object.values(datapack.items).filter((it) => (it.price ?? 0) > 0);
  const c = state.character;
  const hpPct = Math.round((c.hp / Math.max(1, c.maxHp)) * 100);
  const mpPct = Math.round((c.mp / Math.max(1, c.maxMp)) * 100);
  const xpPct = Math.min(100, Math.round((c.experience / Math.max(1, state.xpNextLevel)) * 100));
  const healRules = c.idleRules.healRules ?? [];
  const manaRules = c.idleRules.manaRules ?? [];
  const attackRules = c.idleRules.attackRules ?? [];

  return (
    <div className="tibia-shell">
      {/* Full-Viewport PixiJS World */}
      <GameViewport
        state={state}
        mapFile={currentMap}
        items={datapack.items}
        onMove={handleMove}
        onMoveTo={handleMoveTo}
        onUseTile={handleUseTile}
      />

      {/* Official Default Tibia 14 HUD */}
      <div className="hud-overlay">
        {/* Top Split HP / Mana + XP Bar */}
        <div className="top-status-bar tibia-bevel">
          <div className="top-bars-split">
            <div className="bar-track" style={{ height: 14 }}>
              <div className="bar-fill" style={{ width: `${hpPct}%`, background: "#2ca63b" }} />
              <div className="bar-text">{c.hp} / {c.maxHp}</div>
            </div>
            <div className="bar-track" style={{ height: 14 }}>
              <div className="bar-fill" style={{ width: `${mpPct}%`, background: "#2e54c8" }} />
              <div className="bar-text">{c.mp} / {c.maxMp}</div>
            </div>
          </div>
          <div className="top-xp-row">
            <span style={{ color: "#ddd", fontSize: 9 }}>
              <b>{c.name}</b> • Lvl {c.level}
            </span>
            <div className="bar-track" style={{ height: 7, maxWidth: 260 }}>
              <div className="bar-fill" style={{ width: `${xpPct}%`, background: "#c83232" }} />
            </div>
            <span style={{ color: "#f0d040", fontSize: 9, marginLeft: "auto" }}>
              {state.zoneName} • Kills: {state.sessionKills} • +{state.sessionXp.toLocaleString()} XP
            </span>
          </div>
        </div>

        {/* Classic Top-Left Performance Indicator */}
        <div className="fps-indicator">
          <span style={{ color: "#4ade80" }}>●</span> Low lag • 60 fps
        </div>

        {/* Thin Cooldown / Threshold Strip right above Bottom Console */}
        <div className="cooldown-strip">
          {healRules.map((r, i) => {
            const isPot = r.actionType === "potion";
            const itDef = isPot ? datapack.items[r.actionId] : undefined;
            return (
              <div
                key={`cd-h-${i}`}
                className={`mini-slot tibia-inset ${r.enabled ? "" : "disabled"}`}
                title={`${isPot ? itDef?.name : r.actionId} ≤${r.hpPercent}% (Click: toggle | Right-click: Helper)`}
                onClick={() => {
                  const next = healRules.map((x, j) => (j === i ? { ...x, enabled: !x.enabled } : x));
                  handleUpdateRules({ ...c.idleRules, healRules: next });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setHelperTab("healing");
                }}
              >
                {isPot && itDef ? <ItemSprite clientId={itDef.clientId} size={18} /> : <span style={{ fontSize: 7, color: "#38bdf8" }}>{r.actionId.slice(0, 4)}</span>}
                <span className="mini-badge hp">≤{r.hpPercent}</span>
              </div>
            );
          })}
          {manaRules.map((r, i) => {
            const itDef = datapack.items[String(r.itemId)];
            return (
              <div
                key={`cd-m-${i}`}
                className={`mini-slot tibia-inset ${r.enabled ? "" : "disabled"}`}
                title={`Mana Potion ≤${r.mpPercent}%`}
                onClick={() => {
                  const next = manaRules.map((x, j) => (j === i ? { ...x, enabled: !x.enabled } : x));
                  handleUpdateRules({ ...c.idleRules, manaRules: next });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setHelperTab("healing");
                }}
              >
                {itDef && <ItemSprite clientId={itDef.clientId} size={18} />}
                <span className="mini-badge mp">≤{r.mpPercent}</span>
              </div>
            );
          })}
          {attackRules.map((r, i) => (
            <div
              key={`cd-a-${i}`}
              className={`mini-slot tibia-inset ${r.enabled ? "" : "disabled"}`}
              title={`${r.spellId} ≥${r.minMonsters} mobs`}
              onClick={() => {
                const next = attackRules.map((x, j) => (j === i ? { ...x, enabled: !x.enabled } : x));
                handleUpdateRules({ ...c.idleRules, attackRules: next });
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setHelperTab("combat");
              }}
            >
              <span style={{ fontSize: 7, color: "#facc15", fontWeight: "bold" }}>{r.spellId.toUpperCase()}</span>
              <span className="mini-badge atk">≥{r.minMonsters}</span>
            </div>
          ))}
        </div>

        {/* Classic Bottom Console (Local Chat | Server Log | Loot + input) */}
        <div className="console-area tibia-bevel">
          <div className="console-tabs">
            <div className={`console-tab ${consoleTab === "local" ? "active" : ""}`} onClick={() => setConsoleTab("local")}>
              Local Chat
            </div>
            <div className={`console-tab ${consoleTab === "server" ? "active" : ""}`} onClick={() => setConsoleTab("server")}>
              Server Log
            </div>
            <div className={`console-tab ${consoleTab === "loot" ? "active" : ""}`} onClick={() => setConsoleTab("loot")}>
              Loot
            </div>
          </div>
          <div className="console-log tibia-inset">
            {logs.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
          <form
            className="console-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatInput.trim()) return;
              appendLogs([`${c.name}: ${chatInput.trim()}`]);
              setChatInput("");
            }}
          >
            <input
              className="tibia-input"
              style={{ flex: 1, fontSize: 10, padding: "2px 6px" }}
              placeholder="Type here to chat"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button type="submit" className="tibia-btn" style={{ padding: "1px 8px", fontSize: 9 }}>
              Chat On
            </button>
          </form>
        </div>

        {/* Slim 196px Official Default Tibia 14 Right Sidebar */}
        <RightSidebar
          state={state}
          mapFile={currentMap}
          datapack={datapack}
          onUpdateRules={handleUpdateRules}
          onOpenHelper={(t) => setHelperTab(t ?? "combat")}
          onOpenHunts={() => setShowHunts(true)}
          onOpenShop={() => setShowShop(true)}
          onReturnHub={() => send({ type: "return_hub" })}
          onEquipItem={(itemId) => send({ type: "equip_item", itemId })}
          onSellItem={(itemId) => send({ type: "sell_item", itemId })}
        />
      </div>

      {helperTab && (
        <HelperModal
          initialTab={helperTab}
          rules={state.character.idleRules}
          datapack={datapack}
          onUpdateRules={handleUpdateRules}
          onClose={() => setHelperTab(null)}
        />
      )}

      {/* Hunt Selector Modal */}
      {showHunts && (
        <div className="modal-backdrop" onClick={() => setShowHunts(false)}>
          <div className="modal-box tibia-bevel" onClick={(e) => e.stopPropagation()}>
            <div className="tibia-window-title">
              <span>Instanced Hunts</span>
              <button className="tibia-btn" onClick={() => setShowHunts(false)}>X</button>
            </div>
            <div className="tibia-window-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {datapack.hunts.map((hunt) => {
                const locked = state.character.level < hunt.minLevel;
                return (
                  <div key={hunt.id} className="tibia-inset" style={{ padding: 8, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: "bold", color: "#f0d040" }}>
                        {hunt.name} <span style={{ color: locked ? "#f87171" : "#86efac" }}>(Lvl {hunt.minLevel}+)</span>
                      </div>
                      <div style={{ fontSize: 10, color: "#bbb", marginTop: 2 }}>{hunt.description}</div>
                    </div>
                    <button
                      className={`tibia-btn ${!locked ? "active" : ""}`}
                      disabled={locked}
                      onClick={() => handleEnterHunt(hunt.id)}
                    >
                      Enter
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Shop Modal */}
      {showShop && (
        <div className="modal-backdrop" onClick={() => setShowShop(false)}>
          <div className="modal-box tibia-bevel" onClick={(e) => e.stopPropagation()}>
            <div className="tibia-window-title">
              <span>Hub Shop — Gold: {state.character.gold} gp</span>
              <button className="tibia-btn" onClick={() => setShowShop(false)}>X</button>
            </div>
            <div className="tibia-window-body" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {shopItems.map((it) => (
                <div key={it.id} className="tibia-inset" style={{ padding: "5px 8px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <ItemSprite clientId={it.clientId} size={22} alt={it.name} />
                    <div>
                      <b>{it.name}</b>{" "}
                      <span style={{ color: "#aaa", fontSize: 10 }}>
                        {it.attack ? `Atk:${it.attack}` : it.defense ? `Def:${it.defense}` : it.armor ? `Arm:${it.armor}` : it.healHp ? `+${it.healHp} HP` : `+${it.healMp} MP`}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ color: "#f0d040" }}>{it.price} gp</span>
                    <button className="tibia-btn active" onClick={() => send({ type: "buy_item", itemId: it.id, count: 1 })}>
                      Buy x1
                    </button>
                    {it.stackable && (
                      <button className="tibia-btn" onClick={() => send({ type: "buy_item", itemId: it.id, count: 5 })}>
                        x5
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Offline Progress Report Modal */}
      {offlineReport && (
        <div className="modal-backdrop" onClick={() => setOfflineReport(null)}>
          <div className="modal-box tibia-bevel" onClick={(e) => e.stopPropagation()}>
            <div className="tibia-window-title">
              <span>Offline Hunt Report — {offlineReport.huntName}</span>
              <button className="tibia-btn" onClick={() => setOfflineReport(null)}>X</button>
            </div>
            <div className="tibia-window-body" style={{ padding: 12, lineHeight: 1.7 }}>
              <div>Time away: <b>{Math.round(offlineReport.durationSecs / 60)} min</b></div>
              <div>Monsters slain: <b>{offlineReport.kills}</b></div>
              <div>Experience gained: <b style={{ color: "#86efac" }}>+{offlineReport.xpGained} XP</b></div>
              {offlineReport.levelsGained > 0 && (
                <div>Levels advanced: <b style={{ color: "#f0d040" }}>+{offlineReport.levelsGained}</b></div>
              )}
              <div>Gold collected: <b style={{ color: "#f0d040" }}>+{offlineReport.goldGained} gp</b></div>
              <button className="tibia-btn active" style={{ marginTop: 10, width: "100%" }} onClick={() => setOfflineReport(null)}>
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
