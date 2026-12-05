import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActionSlot, ClientOptions, Datapack, IdleRules, NpcDef, OfflineReport, OutfitSpec, ScreenMessage, StatePacket } from "./types";
import { LoginScreen } from "./ui/LoginScreen";
import { GameViewport, TileUpdate } from "./game/GameViewport";
import { HelperModal } from "./ui/HelperModal";
import { DeathModal, OptionsModal, OutfitModal } from "./ui/ClientModals";
import { FloatingWindow } from "./ui/FloatingWindow";
import { BurnbladeHUD } from "./ui/BurnbladeHUD";
import { BattleWindow } from "./ui/BattleWindow";
import { SkillsWindow } from "./ui/SkillsWindow";
import { NpcDialog } from "./ui/NpcDialog";
import { ShopWindow } from "./ui/ShopWindow";
import { tibia14Assets } from "./game/Tibia14Assets";
import "./burnblade.css";

const API_BASE = "http://127.0.0.1:8080";
const WS_BASE = "ws://127.0.0.1:8080/ws";

const DEFAULT_OPTIONS: ClientOptions = {
  dynamicLighting: true,
  nightMode: false,
  floorFading: true,
  healthCircle: false,
  showNames: true,
  chatOn: false,
};

const DEFAULT_ACTION_SLOTS: ActionSlot[] = Array.from({ length: 12 }, (_, i) => ({
  key: `F${i + 1}`,
  kind: "empty",
}));

type WindowId =
  | "hunts"
  | "shop"
  | "outfit"
  | "options"
  | "depot"
  | "helper"
  | "character"
  | "battle"
  | "skills"
  | "npc";

const DEFAULT_WINDOWS: Record<WindowId, boolean> = {
  hunts: false,
  shop: false,
  outfit: false,
  options: false,
  depot: false,
  helper: false,
  character: false,
  battle: true,
  skills: false,
  npc: false,
};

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
  const [serverLogs, setServerLogs] = useState<string[]>(["Welcome to Tibia Idle!"]);
  const [localLogs, setLocalLogs] = useState<string[]>([]);
  const [lootLogs, setLootLogs] = useState<string[]>([]);
  const [screenMsgs, setScreenMsgs] = useState<(ScreenMessage & { id: number })[]>([]);
  const [windows, setWindows] = useState<Record<WindowId, boolean>>(DEFAULT_WINDOWS);
  const [deadBy, setDeadBy] = useState<string | null>(null);
  const [consoleTab, setConsoleTab] = useState<"local" | "server" | "loot">("server");
  const [chatInput, setChatInput] = useState("");
  const [helperTab, setHelperTab] = useState<"combat" | "healing" | "presets">("combat");
  const [offlineReport, setOfflineReport] = useState<OfflineReport | null>(null);
  const [externalWalkTarget, setExternalWalkTarget] = useState<{ x: number; y: number; seq: number } | null>(null);
  const [hotkeyCooldowns, setHotkeyCooldowns] = useState<Record<string, number>>({});
  const [tileUpdate, setTileUpdate] = useState<TileUpdate | null>(null);
  const [npcDialog, setNpcDialog] = useState<{ npc: NpcDef; text: string } | null>(null);
  const [activeShop, setActiveShop] = useState<{ id: string; name: string } | null>(null);
  const [actionSlots, setActionSlots] = useState<ActionSlot[]>(() => {
    try {
      const saved = localStorage.getItem("tibia_idle_actionbar_v2");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length === 12) return parsed;
      }
    } catch {}
    return DEFAULT_ACTION_SLOTS;
  });

  const openWindow = useCallback((id: WindowId) => {
    setWindows((w) => (w[id] ? w : { ...w, [id]: true }));
  }, []);
  const closeWindow = useCallback((id: WindowId) => {
    setWindows((w) => ({ ...w, [id]: false }));
  }, []);
  const toggleWindow = useCallback((id: WindowId) => {
    setWindows((w) => ({ ...w, [id]: !w[id] }));
  }, []);

  const updateActionSlot = useCallback((index: number, nextSlot: ActionSlot) => {
    setActionSlots((prev) => {
      const next = prev.map((s, i) => (i === index ? nextSlot : s));
      try {
        localStorage.setItem("tibia_idle_actionbar_v2", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  const [options, setOptions] = useState<ClientOptions>(() => {
    try {
      const saved = localStorage.getItem("tibia_idle_options");
      return saved ? { ...DEFAULT_OPTIONS, ...JSON.parse(saved) } : DEFAULT_OPTIONS;
    } catch {
      return DEFAULT_OPTIONS;
    }
  });
  const wsRef = useRef<WebSocket | null>(null);
  const msgSeqRef = useRef<number>(1);

  const updateOptions = useCallback((next: ClientOptions) => {
    setOptions(next);
    try {
      localStorage.setItem("tibia_idle_options", JSON.stringify(next));
    } catch {}
  }, []);

  const appendLogs = useCallback((lines: string[]) => {
    if (!lines.length) return;
    setServerLogs((prev) => [...prev, ...lines].slice(-150));
    const lootLines = lines.filter((l) => /loot|gold|deposited|withdrew|picked|bought|sold/i.test(l));
    if (lootLines.length) {
      setLootLogs((prev) => [...prev, ...lootLines].slice(-150));
    }
  }, []);

  const pushScreenMessages = useCallback((msgs: ScreenMessage[]) => {
    if (!msgs.length) return;
    const items = msgs.map((m) => ({ ...m, id: msgSeqRef.current++ }));
    setScreenMsgs((prev) => [...prev, ...items].slice(-4));
    for (const item of items) {
      window.setTimeout(() => {
        setScreenMsgs((prev) => prev.filter((x) => x.id !== item.id));
      }, 3600);
    }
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
        if (pkt.screenMessages?.length) pushScreenMessages(pkt.screenMessages);
        if (pkt.chatBubbles?.length) {
          const lines = pkt.chatBubbles.map((cb) => `${cb.name}: ${cb.text}`);
          setLocalLogs((prev) => [...prev, ...lines].slice(-150));
        }
      } else if (msg.type === "player_dead") {
        setDeadBy(msg.killer || "a creature");
      } else if (msg.type === "tile_update") {
        const zKey = String(msg.z);
        setTileUpdate({
          mapId: msg.mapId,
          x: msg.x,
          y: msg.y,
          z: Number(msg.z),
          layers: msg.layers,
          seq: msgSeqRef.current++,
        });
        setDatapack((prev) => {
          if (!prev) return prev;
          const m = prev.maps[msg.mapId];
          if (!m) return prev;
          if (m.floors && zKey && m.floors[zKey]?.[msg.y]) {
            m.floors[zKey][msg.y][msg.x] = msg.layers;
          } else if (m.layers && m.layers[msg.y]) {
            m.layers[msg.y][msg.x] = msg.layers;
          }
          return { ...prev, maps: { ...prev.maps, [msg.mapId]: { ...m } } };
        });
      } else if (msg.type === "open_depot") {
        openWindow("depot");
      } else if (msg.type === "npc_dialog") {
        setNpcDialog({ npc: msg.npc as NpcDef, text: String(msg.text ?? "") });
        openWindow("npc");
      } else if (msg.type === "npc_close") {
        setNpcDialog(null);
        closeWindow("npc");
      } else if (msg.type === "open_shop") {
        setActiveShop({ id: String(msg.shopId), name: String(msg.name ?? "Shop") });
        openWindow("shop");
      } else if (msg.type === "offline_report") {
        setOfflineReport(msg.report as OfflineReport);
      } else if (msg.type === "error") {
        appendLogs([`[Error] ${msg.message}`]);
        pushScreenMessages([{ kind: "warn", text: String(msg.message) }]);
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
  }, [token, appendLogs, pushScreenMessages, openWindow, closeWindow]);

  // Close merchant windows when the player changes zone.
  useEffect(() => {
    setNpcDialog(null);
    setActiveShop(null);
    closeWindow("npc");
    closeWindow("shop");
  }, [state?.zoneId, closeWindow]);

  const send = useCallback((payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const handleMove = useCallback((dx: number, dy: number) => send({ type: "move", dx, dy }), [send]);
  const handleTurn = useCallback((dx: number, dy: number) => send({ type: "turn", dx, dy }), [send]);
  const handleMoveTo = useCallback((x: number, y: number) => send({ type: "move_to", x, y }), [send]);
  const handleUseTile = useCallback((x: number, y: number) => send({ type: "use_tile", x, y }), [send]);
  const handleLookTile = useCallback((x: number, y: number) => send({ type: "look_tile", x, y }), [send]);
  const handleRotateTile = useCallback((x: number, y: number) => send({ type: "rotate_tile", x, y }), [send]);
  const handleUpdateRules = useCallback((rules: IdleRules) => send({ type: "update_rules", rules }), [send]);
  const handleEnterHunt = useCallback((huntId: string) => {
    send({ type: "enter_hunt", huntId });
    closeWindow("hunts");
  }, [send, closeWindow]);

  const handleOpenShop = useCallback(() => {
    if (windows.shop) {
      closeWindow("shop");
      return;
    }
    send({ type: "request_shop" });
  }, [windows.shop, closeWindow, send]);

  const handleOpenHelper = useCallback((tab: "combat" | "healing" | "presets" = "combat") => {
    if (windows.helper) {
      closeWindow("helper");
      return;
    }
    setHelperTab(tab);
    openWindow("helper");
  }, [windows.helper, closeWindow, openWindow]);

  const handleNpcTrade = useCallback(() => {
    if (!npcDialog) return;
    send({ type: "npc_trade", npcId: npcDialog.npc.id });
  }, [npcDialog, send]);

  const handleNpcClose = useCallback(() => {
    setNpcDialog(null);
    closeWindow("npc");
    send({ type: "say", text: "bye" });
  }, [closeWindow, send]);

  const triggerActionSlot = useCallback((slot: ActionSlot) => {
    if (slot.kind === "empty") return;
    const now = Date.now();
    setHotkeyCooldowns((prev) => {
      if ((prev[slot.key] ?? 0) > now) return prev;
      if (slot.kind === "spell" && slot.actionId) {
        send({ type: "cast_hotkey", actionType: "spell", actionId: slot.actionId });
        return { ...prev, [slot.key]: now + 1200 };
      }
      if (slot.kind === "item" && slot.actionId) {
        const def = datapack?.items[slot.actionId];
        if (def && def.slot) {
          send({ type: "equip_item", itemId: def.id });
        } else {
          send({ type: "cast_hotkey", actionType: "potion", actionId: slot.actionId });
        }
        return { ...prev, [slot.key]: now + 900 };
      }
      if (slot.kind === "text" && slot.text) {
        send({ type: "say", text: slot.text });
        return { ...prev, [slot.key]: now + 600 };
      }
      return prev;
    });
  }, [send, datapack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "SELECT" || target?.tagName === "TEXTAREA") return;
      const k = e.key.toUpperCase();
      if (k === "ESCAPE") {
        setWindows((w) => {
          const order: WindowId[] = ["npc", "shop", "outfit", "options", "helper", "skills", "hunts", "depot", "character", "battle"];
          for (const id of order) {
            if (w[id]) return { ...w, [id]: false };
          }
          return w;
        });
        return;
      }
      const match = actionSlots.find((s) => s.key === k);
      if (match) {
        e.preventDefault();
        triggerActionSlot(match);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [actionSlots, triggerActionSlot]);

  if (!token) {
    return <LoginScreen apiBase={API_BASE} onAuthenticated={setToken} />;
  }

  if (!state || !datapack || !assetsReady) {
    const pct = Math.min(100, Math.round((loadProgress.done / Math.max(1, loadProgress.total)) * 100));
    return (
      <div className="login-wrapper">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <img src="/assets/burnblade-ui/- Resources/swords.png" alt="" style={{ height: 38 }} />
          <span style={{ fontFamily: "Georgia, serif", fontSize: 30, fontWeight: 900, letterSpacing: 3, color: "#f3d082", textShadow: "0 3px 10px #000" }}>
            TIBIA IDLE
          </span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <div style={{ fontFamily: "Georgia, serif", fontSize: 13, color: "#f3d082", textShadow: "0 1px 3px #000" }}>
            {loadProgress.label} ({pct}%)
          </div>
          <div className="bb-loading-frame">
            <div className="bb-loading-fill" style={{ width: `${Math.round(458 * (pct / 100))}px` }}>
              <img src="/assets/burnblade-ui/Part_2/Loading Bar/lb_fill_orange.png" alt="" />
            </div>
          </div>
          <div style={{ fontSize: 10, color: "#a89984" }}>
            Pré-carregando sprites oficiais do Tibia 14 em memória...
          </div>
        </div>
      </div>
    );
  }

  const currentMap = datapack.maps[state.mapId] ?? null;
  const c = state.character;
  const shopDef = activeShop ? datapack.shops?.[activeShop.id] ?? null : null;

  return (
    <div className="tibia-shell">
      {/* Full-Viewport PixiJS World */}
      <GameViewport
        state={state}
        mapFile={currentMap}
        items={datapack.items}
        options={options}
        tileUpdate={tileUpdate}
        externalWalkTarget={externalWalkTarget}
        onMove={handleMove}
        onTurn={handleTurn}
        onMoveTo={handleMoveTo}
        onUseTile={handleUseTile}
        onLookTile={handleLookTile}
        onRotateTile={handleRotateTile}
      />

      {/* Classic Tibia Central Screen Messages (Look / Loot / Warning) */}
      {screenMsgs.length > 0 && (
        <div
          style={{
            position: "fixed",
            top: "38%",
            left: "calc((100vw - 196px) / 2)",
            transform: "translateX(-50%)",
            pointerEvents: "none",
            zIndex: 60,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 4,
            maxWidth: 460,
            textAlign: "center",
          }}
        >
          {screenMsgs.map((m) => (
            <div
              key={m.id}
              style={{
                fontFamily: "Verdana, sans-serif",
                fontSize: 12,
                fontWeight: "bold",
                color:
                  m.kind === "look" ? "#4ade80" :
                  m.kind === "warn" ? "#f87171" :
                  m.kind === "loot" ? "#f8fafc" : "#fde047",
                textShadow: "1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000",
              }}
            >
              {m.text}
            </div>
          ))}
        </div>
      )}

      {/* Burnblade Dark-Fantasy ARPG HUD */}
      <BurnbladeHUD
        state={state}
        mapFile={currentMap}
        datapack={datapack}
        options={options}
        actionSlots={actionSlots}
        hotkeyCooldowns={hotkeyCooldowns}
        onUpdateActionSlot={updateActionSlot}
        onTriggerActionSlot={triggerActionSlot}
        consoleTab={consoleTab}
        setConsoleTab={setConsoleTab}
        localLogs={localLogs}
        serverLogs={serverLogs}
        lootLogs={lootLogs}
        chatInput={chatInput}
        setChatInput={setChatInput}
        characterOpen={windows.character}
        depotOpen={windows.depot}
        onToggleCharacter={() => toggleWindow("character")}
        onCloseCharacter={() => closeWindow("character")}
        onCloseDepot={() => closeWindow("depot")}
        onToggleBattle={() => toggleWindow("battle")}
        onToggleSkills={() => toggleWindow("skills")}
        onSendChat={(text) => send({ type: "say", text })}
        onUpdateOptions={updateOptions}
        onUpdateRules={handleUpdateRules}
        onOpenHelper={() => handleOpenHelper("combat")}
        onOpenHunts={() => toggleWindow("hunts")}
        onOpenShop={handleOpenShop}
        onOpenOutfit={() => toggleWindow("outfit")}
        onOpenOptions={() => toggleWindow("options")}
        onReturnHub={() => send({ type: "return_hub" })}
        onWalkTo={(x, y) => setExternalWalkTarget({ x, y, seq: Date.now() })}
        onSelectTarget={(targetId) => send({ type: "set_target", targetId })}
        onEquipItem={(itemId) => send({ type: "equip_item", itemId })}
        onUnequipSlot={(slot) => send({ type: "unequip_slot", slot })}
        onUseItem={(itemId) => send({ type: "cast_hotkey", actionType: "potion", actionId: String(itemId) })}
        onDepotDeposit={(itemId, count) => send({ type: "depot_deposit", itemId, count })}
        onDepotWithdraw={(itemId, count) => send({ type: "depot_withdraw", itemId, count })}
        onDepotDepositAll={() => send({ type: "depot_deposit_all" })}
      />

      {windows.helper && (
        <HelperModal
          initialTab={helperTab}
          rules={state.character.idleRules}
          datapack={datapack}
          onUpdateRules={handleUpdateRules}
          onClose={() => closeWindow("helper")}
        />
      )}

      {windows.skills && (
        <SkillsWindow
          char={c}
          xpNextLevel={state.xpNextLevel}
          onClose={() => closeWindow("skills")}
        />
      )}

      {windows.battle && (
        <BattleWindow
          state={state}
          onSelectTarget={(targetId) => send({ type: "set_target", targetId })}
          onClose={() => closeWindow("battle")}
        />
      )}

      {windows.npc && npcDialog && (
        <NpcDialog
          npc={npcDialog.npc}
          text={npcDialog.text}
          onTrade={handleNpcTrade}
          onClose={handleNpcClose}
        />
      )}

      {windows.shop && (
        <ShopWindow
          shop={shopDef}
          shopName={activeShop?.name ?? "Shop"}
          datapack={datapack}
          character={c}
          onBuy={(itemId, count) => send({ type: "buy_item", itemId, count })}
          onSell={(itemId, count) => send({ type: "sell_item", itemId, count })}
          onClose={() => closeWindow("shop")}
        />
      )}

      {/* Non-blocking Floating Hunt Selector */}
      {windows.hunts && (
        <FloatingWindow windowId="hunts" title="Instanced Hunts" width={400} initialX={Math.max(20, Math.round(window.innerWidth * 0.22))} initialY={90} onClose={() => closeWindow("hunts")}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 4 }}>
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
        </FloatingWindow>
      )}

      {/* Outfit Customizer Floating Window */}
      {windows.outfit && (
        <OutfitModal
          current={c.outfit ?? { id: 128, head: "#d7af78", body: "#345ca8", legs: "#4e4840", feet: "#382a20" }}
          onApply={(o: OutfitSpec) => send({ type: "set_outfit", outfit: o })}
          onClose={() => closeWindow("outfit")}
        />
      )}

      {/* Client Options Floating Window */}
      {windows.options && (
        <OptionsModal
          options={options}
          onChange={updateOptions}
          onClose={() => closeWindow("options")}
        />
      )}

      {/* Classic Tibia Death Modal */}
      {deadBy && (
        <DeathModal
          killer={deadBy}
          onRespawn={() => {
            setDeadBy(null);
            send({ type: "respawn" });
          }}
        />
      )}

      {/* Offline Progress Report (Burnblade Notification Window) */}
      {offlineReport && (
        <div className="modal-backdrop" onClick={() => setOfflineReport(null)}>
          <div className="bb-notif-box" onClick={(e) => e.stopPropagation()}>
            <div className="bb-notif-icon">
              <img src="/assets/burnblade-ui/Part_9/Notification Window/star_icon.png" alt="" />
            </div>
            <div style={{ fontFamily: "Georgia, serif", fontSize: 14, fontWeight: 800, color: "#f3d082" }}>
              Offline Hunt — {offlineReport.huntName}
            </div>
            <div style={{ fontSize: 11, color: "#e7dfd3", lineHeight: 1.55 }}>
              <div>Time away: <b>{Math.round(offlineReport.durationSecs / 60)} min</b> • Kills: <b>{offlineReport.kills}</b></div>
              <div>XP: <b style={{ color: "#86efac" }}>+{offlineReport.xpGained}</b> • Gold: <b style={{ color: "#fde047" }}>+{offlineReport.goldGained} gp</b></div>
              {offlineReport.levelsGained > 0 && (
                <div>Levels advanced: <b style={{ color: "#fde047" }}>+{offlineReport.levelsGained}</b></div>
              )}
            </div>
            <button className="bb-btn primary" style={{ width: "100%", padding: "5px 0", marginTop: 4 }} onClick={() => setOfflineReport(null)}>
              Continue
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
