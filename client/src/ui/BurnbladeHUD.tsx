import React, { useEffect, useRef, useState } from "react";
import { ActionSlot, ClientOptions, Datapack, IdleRules, ItemDef, MapFile, StatePacket } from "../types";
import { ItemSprite } from "./ItemSprite";
import { FloatingWindow } from "./FloatingWindow";

interface Props {
  state: StatePacket;
  mapFile: MapFile | null;
  datapack: Datapack;
  options: ClientOptions;
  actionSlots: ActionSlot[];
  hotkeyCooldowns: Record<string, number>;
  onUpdateActionSlot: (index: number, next: ActionSlot) => void;
  onTriggerActionSlot: (slot: ActionSlot) => void;
  consoleTab: "local" | "server" | "loot";
  setConsoleTab: (t: "local" | "server" | "loot") => void;
  localLogs: string[];
  serverLogs: string[];
  lootLogs: string[];
  chatInput: string;
  setChatInput: (v: string) => void;
  showDepot: boolean;
  onCloseDepot: () => void;
  onSendChat: (text: string) => void;
  onUpdateOptions: (next: ClientOptions) => void;
  onUpdateRules: (rules: IdleRules) => void;
  onOpenHelper: () => void;
  onOpenHunts: () => void;
  onOpenShop: () => void;
  onOpenOutfit: () => void;
  onOpenOptions: () => void;
  onReturnHub: () => void;
  onWalkTo: (x: number, y: number) => void;
  onSelectTarget: (targetId: string) => void;
  onEquipItem: (itemId: number) => void;
  onUnequipSlot: (slot: string) => void;
  onUseItem: (itemId: number) => void;
  onSellItem: (itemId: number) => void;
  onDepotDeposit: (itemId: number, count: number) => void;
  onDepotWithdraw: (itemId: number, count: number) => void;
  onDepotDepositAll: () => void;
}

const BB = "/assets/burnblade-ui";

export const BurnbladeHUD: React.FC<Props> = ({
  state,
  mapFile,
  datapack,
  options,
  actionSlots,
  hotkeyCooldowns,
  onUpdateActionSlot,
  onTriggerActionSlot,
  consoleTab,
  setConsoleTab,
  localLogs,
  serverLogs,
  lootLogs,
  chatInput,
  setChatInput,
  showDepot,
  onCloseDepot,
  onSendChat,
  onUpdateOptions,
  onUpdateRules,
  onOpenHelper,
  onOpenHunts,
  onOpenShop,
  onOpenOutfit,
  onOpenOptions,
  onReturnHub,
  onWalkTo,
  onSelectTarget,
  onEquipItem,
  onUnequipSlot,
  onUseItem,
  onSellItem,
  onDepotDeposit,
  onDepotWithdraw,
  onDepotDepositAll,
}) => {
  const [drawer, setDrawer] = useState<"none" | "character" | "depot">("none");
  const [chatMinimized, setChatMinimized] = useState(false);
  const [zoom, setZoom] = useState(3);
  const [viewZOffset, setViewZOffset] = useState(0);
  const [sessionStart] = useState(() => Date.now());
  const [hoveredItem, setHoveredItem] = useState<{ def: ItemDef; count?: number; hint: string; x: number; y: number } | null>(null);
  const [slotMenu, setSlotMenu] = useState<{ idx: number; mode: "menu" | "spells" | "text" } | null>(null);
  const [customTextDraft, setCustomTextDraft] = useState<string>("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const c = state.character;
  const rules = c.idleRules;
  const presets = rules.presets ?? [];
  const equipment = c.equipment ?? {};
  const backpack = c.backpack ?? [];
  const depot = c.depot ?? [];
  const monsters = (state.entities ?? []).filter((e) => e.kind === "monster");

  const me = (state.entities ?? []).find((e) => e.id === `p-${c.id}`);
  const curZ = me?.z ?? mapFile?.defaultZ ?? 7;
  const displayZ = Math.max(4, Math.min(10, curZ + viewZOffset));

  useEffect(() => {
    setViewZOffset(0);
  }, [curZ]);

  useEffect(() => {
    if (showDepot) setDrawer("depot");
  }, [showDepot]);

  // Draw Round Minimap
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mapFile) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#0a0908";
    ctx.fillRect(0, 0, w, h);

    const scale = zoom;
    const cx = me ? me.x : Math.floor(mapFile.width / 2);
    const cy = me ? me.y : Math.floor(mapFile.height / 2);
    const halfW = Math.floor(w / (2 * scale));
    const halfH = Math.floor(h / (2 * scale));
    const activeGrid = mapFile.floors ? mapFile.floors[String(displayZ)] : mapFile.layers;

    for (let dy = -halfH; dy <= halfH; dy++) {
      for (let dx = -halfW; dx <= halfW; dx++) {
        const wx = cx + dx;
        const wy = cy + dy;
        if (wx < 0 || wy < 0 || wx >= mapFile.width || wy >= mapFile.height) continue;

        let col = "#2f7d32";
        if (activeGrid) {
          const stack = activeGrid[wy]?.[wx];
          if (!stack || stack.length === 0) col = "#0a0908";
          else if (stack.length >= 2) col = "#a8a29e";
          else {
            const g = stack[0];
            if (g === 106) col = "#2e8b3c";
            else if (g >= 4590 && g <= 4620) col = "#2563eb";
            else col = "#6b7280";
          }
        } else if (mapFile.tiles) {
          const ch = mapFile.tiles[wy]?.[wx] ?? "#";
          col = ch === "#" ? "#525252" : ch === "," ? "#787878" : ch === "~" ? "#2563eb" : "#2e8b3c";
        }
        ctx.fillStyle = col;
        ctx.fillRect((dx + halfW) * scale, (dy + halfH) * scale, scale, scale);
      }
    }

    if (displayZ === curZ) {
      for (const m of monsters) {
        ctx.fillStyle = "#ef4444";
        ctx.fillRect((m.x - cx + halfW) * scale, (m.y - cy + halfH) * scale, scale, scale);
      }
      ctx.fillStyle = "#fde047";
      ctx.fillRect(halfW * scale, halfH * scale, scale, scale);
    }
  }, [mapFile, zoom, curZ, displayZ, me?.x, me?.y, monsters.length]);

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!mapFile || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvasRef.current.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvasRef.current.height;
    const halfW = Math.floor(canvasRef.current.width / (2 * zoom));
    const halfH = Math.floor(canvasRef.current.height / (2 * zoom));
    const cx = me ? me.x : Math.floor(mapFile.width / 2);
    const cy = me ? me.y : Math.floor(mapFile.height / 2);
    const wx = Math.floor(cx + (px / zoom - halfW));
    const wy = Math.floor(cy + (py / zoom - halfH));
    if (wx >= 0 && wy >= 0 && wx < mapFile.width && wy < mapFile.height) {
      onWalkTo(wx, wy);
    }
  };

  const hpPct = Math.max(0, Math.min(100, Math.round((c.hp / Math.max(1, c.maxHp)) * 100)));
  const mpPct = Math.max(0, Math.min(100, Math.round((c.mp / Math.max(1, c.maxMp)) * 100)));
  const xpPct = Math.max(0, Math.min(100, Math.round((c.experience / Math.max(1, state.xpNextLevel)) * 100)));
  const elapsedHours = Math.max(1 / 3600, (Date.now() - sessionStart) / 3_600_000);
  const xpPerHour = Math.round(state.sessionXp / elapsedHours);

  const renderEquipSlot = (slotKey: string, label: string) => {
    const itemId = equipment[slotKey];
    const def = itemId ? datapack.items[String(itemId)] : undefined;
    return (
      <div
        key={slotKey}
        className={`bb-slot ${def ? "equipped" : ""}`}
        draggable={!!def}
        onMouseEnter={(e) => def && setHoveredItem({ def, hint: "Clique dir. ou arraste p/ Backpack para desequipar", x: e.clientX, y: e.clientY })}
        onMouseMove={(e) => def && setHoveredItem((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : null))}
        onMouseLeave={() => setHoveredItem(null)}
        onDragStart={(e) => {
          setHoveredItem(null);
          if (def) e.dataTransfer.setData("text/plain", JSON.stringify({ from: "equip", slot: slotKey, itemId: def.id }));
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          try {
            const p = JSON.parse(e.dataTransfer.getData("text/plain"));
            if (p.from === "backpack" && p.itemId) onEquipItem(p.itemId);
          } catch {}
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (def) onUnequipSlot(slotKey);
        }}
      >
        {def ? (
          <ItemSprite clientId={def.clientId} size={28} alt={def.name} />
        ) : (
          <span style={{ fontSize: 9, color: "#78716c" }}>{label}</span>
        )}
      </div>
    );
  };

  const countInBackpack = (itemId: number): number => {
    let total = 0;
    for (const s of backpack) {
      if (s.itemId === itemId) total += s.count;
    }
    return total;
  };

  const renderActionSlot = (slot: ActionSlot, idx: number) => {
    const onCd = (hotkeyCooldowns[slot.key] ?? 0) > Date.now();
    const spell = slot.kind === "spell" && slot.actionId ? datapack.spells[slot.actionId] : undefined;
    const itemDef = slot.kind === "item" && slot.actionId ? datapack.items[slot.actionId] : undefined;
    const itemCount = itemDef ? countInBackpack(itemDef.id) : 0;
    const emptyOfItem = slot.kind === "item" && itemDef && !itemDef.slot && itemCount === 0;

    const spellImg =
      slot.actionId === "gfb" ? `${BB}/- Potions/potion_burning.png` :
      slot.actionId === "exori" ? `${BB}/- Resources/swords.png` : null;

    const tooltip =
      slot.kind === "spell" && spell ? `${slot.key}: ${spell.name} (${spell.words}) — Botão direito: editar` :
      slot.kind === "item" && itemDef ? `${slot.key}: ${itemDef.name} (x${itemCount}) — Botão direito: editar` :
      slot.kind === "text" ? `${slot.key}: "${slot.text}" — Botão direito: editar` :
      `${slot.key}: Vazio — Arraste item da Backpack ou clique direito para configurar`;

    return (
      <div
        key={slot.key}
        title={tooltip}
        draggable={slot.kind !== "empty"}
        onDragStart={(e) => {
          if (slot.kind !== "empty") {
            e.dataTransfer.setData("text/plain", JSON.stringify({ from: "actionbar", slotIdx: idx, slot }));
          }
        }}
        onClick={() => onTriggerActionSlot(slot)}
        onContextMenu={(e) => {
          e.preventDefault();
          setCustomTextDraft(slot.text ?? "");
          setSlotMenu({ idx, mode: "menu" });
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          try {
            const p = JSON.parse(e.dataTransfer.getData("text/plain"));
            if (p.from === "actionbar" && typeof p.slotIdx === "number" && p.slotIdx !== idx) {
              const srcSlot = actionSlots[p.slotIdx];
              onUpdateActionSlot(idx, { ...srcSlot, key: slot.key });
              onUpdateActionSlot(p.slotIdx, { ...slot, key: srcSlot.key });
            } else if (p.itemId) {
              onUpdateActionSlot(idx, { key: slot.key, kind: "item", actionId: String(p.itemId) });
            }
          } catch {}
        }}
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          opacity: onCd || emptyOfItem ? 0.42 : 1,
          filter: onCd ? "grayscale(0.75)" : undefined,
        }}
      >
        {/* Shortcut key badge (ab2_shurtcut_frame.png) */}
        <span
          style={{
            position: "absolute",
            top: -3,
            left: -2,
            width: 17,
            height: 17,
            background: `url("${BB}/Part_3/Action Bar 2/ab2_shurtcut_frame.png") center / 100% 100% no-repeat`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 7,
            fontWeight: 800,
            color: "#f3e5d0",
            textShadow: "0 1px 1px #000",
            pointerEvents: "none",
          }}
        >
          {slot.key}
        </span>

        {slot.kind === "item" && itemDef && (
          <>
            <ItemSprite clientId={itemDef.clientId} size={28} alt={itemDef.name} />
            {!itemDef.slot && (
              <span
                style={{
                  position: "absolute",
                  bottom: 1,
                  right: 3,
                  fontSize: 9,
                  fontWeight: 800,
                  color: itemCount > 0 ? "#fff" : "#f87171",
                  textShadow: "1px 1px 0 #000",
                }}
              >
                {itemCount}
              </span>
            )}
          </>
        )}

        {slot.kind === "spell" && spell && (
          spellImg ? (
            <img src={spellImg} alt={spell.name} style={{ width: 26, height: 26, objectFit: "contain" }} />
          ) : (
            <span style={{ fontSize: 8, fontWeight: 800, color: spell.type === "heal" ? "#60a5fa" : "#facc15", textAlign: "center", lineHeight: 1.1, textShadow: "0 1px 2px #000" }}>
              {spell.words}
            </span>
          )
        )}

        {slot.kind === "text" && (
          <span style={{ fontSize: 8, fontWeight: 700, color: "#fde047", textAlign: "center", padding: "0 2px", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%", whiteSpace: "nowrap" }}>
            {slot.text}
          </span>
        )}
      </div>
    );
  };

  const ml = Math.max(1, Math.floor(c.level / 2) + (c.vocation === "Sorcerer" || c.vocation === "Druid" ? 8 : 2));
  const melee = 10 + c.level * 2;
  const dist = 10 + Math.floor(c.level * (c.vocation === "Paladin" ? 2.2 : 1));
  const shield = 10 + Math.floor(c.level * 1.8);

  return (
    <div className="bb-hud">
      {/* 1a. Real Burnblade Unitframe (Top-Left, aligned with Chat: uf_frame.png 362x177 -> 272x133) */}
      <div
        title={`${c.name} — Level ${c.level} ${c.vocation} | Clique para abrir Character`}
        onClick={() => setDrawer((d) => (d === "character" ? "none" : "character"))}
        style={{
          position: "fixed",
          top: 10,
          left: 12,
          width: 272,
          height: 133,
          pointerEvents: "auto",
          cursor: "pointer",
          filter: "drop-shadow(0 6px 14px rgba(0, 0, 0, 0.88))",
        }}
      >
        <img
          src={`${BB}/Part_1/Unitframes/uf_frame.png`}
          alt=""
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
        />
        {/* Avatar Circle */}
        <div
          style={{
            position: "absolute",
            left: "8.8%",
            top: "18%",
            width: "25.4%",
            height: "52%",
            borderRadius: "50%",
            background: "radial-gradient(circle at 40% 30%, #4b382a, #17120e 78%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          <img
            src={`${BB}/- Resources/swords.png`}
            alt=""
            style={{ width: 32, height: 32, objectFit: "contain", filter: "drop-shadow(0 2px 4px #000)" }}
          />
          <img
            src={`${BB}/Part_1/Unitframes/uf_avatar_overlay.png`}
            alt=""
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
          />
        </div>
        {/* Glowing Runes (bright when Auto-Hunt is ON) */}
        <img
          src={`${BB}/Part_1/Unitframes/uf_runes_fill_full.png`}
          alt=""
          style={{
            position: "absolute",
            left: "5.2%",
            top: "53%",
            width: "20.5%",
            height: "34%",
            pointerEvents: "none",
            opacity: rules.autoHunt ? 1 : 0.25,
            transition: "opacity 0.2s ease",
          }}
        />
        {/* HP Bar (Green, exact bevelled shape uf_fill_green.png) */}
        <div style={{ position: "absolute", left: "34.8%", top: "18.8%", width: "57.5%", height: "14%", overflow: "hidden" }}>
          <div style={{ width: `${hpPct}%`, height: "100%", overflow: "hidden", transition: "width 0.18s ease" }}>
            <img src={`${BB}/Part_1/Unitframes/uf_fill_green.png`} alt="" style={{ width: 156, height: 19, display: "block" }} />
          </div>
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 800, color: "#fff", textShadow: "0 1px 2px #000" }}>
            {c.hp} / {c.maxHp}
          </div>
        </div>
        {/* Mana Bar (Blue-tinted uf_fill_orange.png for exact bevelled slot fit) */}
        <div style={{ position: "absolute", left: "36.2%", top: "34.5%", width: "55.6%", height: "12.8%", overflow: "hidden" }}>
          <div style={{ width: `${mpPct}%`, height: "100%", overflow: "hidden", transition: "width 0.18s ease" }}>
            <img
              src={`${BB}/Part_1/Unitframes/uf_fill_orange.png`}
              alt=""
              style={{ width: 151, height: 17, display: "block", filter: "hue-rotate(195deg) saturate(1.45) brightness(1.05)" }}
            />
          </div>
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 800, color: "#fff", textShadow: "0 1px 2px #000" }}>
            {c.mp} / {c.maxMp}
          </div>
        </div>
        {/* Level Badge */}
        <div
          style={{
            position: "absolute",
            left: "30.8%",
            top: "47.5%",
            width: "17%",
            height: "24%",
            background: `url("${BB}/Part_1/Unitframes/uf_level_frame.png") center / 100% 100% no-repeat`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: 800,
            color: "#fff7ed",
            textShadow: "0 1px 2px #000",
          }}
        >
          {c.level}
        </div>
        {/* Character Name */}
        <div
          style={{
            position: "absolute",
            left: "49%",
            top: "52%",
            fontSize: 10,
            fontWeight: 700,
            color: "#f3d082",
            textShadow: "0 1px 2px #000",
            whiteSpace: "nowrap",
          }}
        >
          {c.name}
        </div>
      </div>

      {/* 1b. Real Burnblade Top Game Bar (tgb_frame.png + tgb_button_play.png) */}
      <div className="bb-topbar">
        <div className="bb-top-left">
          <div className="bb-avatar-box" title={`Level ${c.level} ${c.vocation}`}>
            {c.level}
          </div>
          <div style={{ lineHeight: 1.15, marginRight: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#f5efe6", textShadow: "0 1px 2px #000" }}>{c.name}</div>
            <div style={{ fontSize: 9, color: "#b4a38d" }}>{state.zoneName}</div>
          </div>
          <div className="bb-stat-chip" title="Gold">
            <img src={`${BB}/Part_1/Top Game Bar/tgb_currency_coin.png`} alt="gp" />
            <span>{c.gold.toLocaleString()}</span>
          </div>
          <div className="bb-stat-chip" title="XP por hora">
            <img src={`${BB}/Part_1/Top Game Bar/tgb_currency_swords.png`} alt="xp" />
            <span style={{ color: "#86efac" }}>{xpPerHour.toLocaleString()}/h</span>
          </div>
        </div>

        <div className="bb-play-wrap">
          <button
            className="bb-play-btn"
            onClick={state.isHub ? onOpenHunts : onReturnHub}
            title={state.isHub ? "Abrir Hunts Instanciadas" : "Voltar para Montag Hub"}
          >
            {state.isHub ? "HUNTS" : "HUB"}
          </button>
        </div>

        <div className="bb-top-right">
          <button
            className={`bb-btn ${rules.autoHunt ? "green" : ""}`}
            style={{ fontSize: 9, padding: "4px 7px" }}
            onClick={() => onUpdateRules({ ...rules, autoHunt: !rules.autoHunt })}
            title="Ligar/Desligar Auto-Hunt"
          >
            {rules.autoHunt ? "AUTO ON" : "AUTO OFF"}
          </button>
          <button
            className={`bb-icon-btn ${drawer === "character" ? "active" : ""}`}
            title="Character, Equipamento, Backpack & Skills"
            onClick={() => setDrawer((d) => (d === "character" ? "none" : "character"))}
          >
            <img src={`${BB}/Part_1/Top Game Bar/tgb_menu_button_user.png`} alt="Char" />
          </button>
          <button
            className="bb-icon-btn"
            title="Idle Helper (Combate, Cura & Presets)"
            onClick={onOpenHelper}
          >
            <img src={`${BB}/Part_1/Top Game Bar/tgb_menu_button_star.png`} alt="Helper" />
          </button>
          <button
            className="bb-icon-btn"
            title="Hub Shop"
            onClick={onOpenShop}
          >
            <img src={`${BB}/Part_1/Top Game Bar/tgb_menu_button_store.png`} alt="Shop" />
          </button>
          <button
            className="bb-icon-btn"
            title="Outfit & Cores"
            onClick={onOpenOutfit}
          >
            <img src={`${BB}/Part_1/Top Game Bar/tgb_menu_button_cup.png`} alt="Outfit" />
          </button>
          <button
            className="bb-icon-btn"
            title="Opções do Cliente"
            onClick={onOpenOptions}
          >
            <img src={`${BB}/Part_1/Top Game Bar/tgb_menu_button_settings.png`} alt="Opts" />
          </button>
        </div>
      </div>

      {/* 2. Real Burnblade Ornate Round Minimap (mp2_frame.png + mp2_map_overlay.png) */}
      <div className="bb-minimap-wrap">
        <div className="bb-minimap-canvas-mask" title="Clique no minimapa para andar até o ponto">
          <canvas
            ref={canvasRef}
            width={130}
            height={130}
            onClick={handleMapClick}
            style={{ width: "100%", height: "100%", display: "block", imageRendering: "pixelated", cursor: "crosshair" }}
          />
        </div>
        <img className="bb-minimap-overlay" src={`${BB}/Part_3/Minimap/mp2_map_overlay.png`} alt="" />
        <img className="bb-minimap-frame" src={`${BB}/Part_3/Minimap/mp2_frame.png`} alt="" />
        <div className="bb-minimap-controls">
          <button className="bb-mini-pill-btn" onClick={() => setZoom((z) => Math.max(2, z - 1))}>−</button>
          <button className="bb-mini-pill-btn" onClick={() => setZoom((z) => Math.min(6, z + 1))}>+</button>
          <span style={{ fontSize: 9, color: viewZOffset === 0 ? "#f3e5d0" : "#fde047", padding: "0 4px", fontWeight: 800, textShadow: "0 1px 2px #000" }}>
            z:{displayZ}
          </span>
          <button className="bb-mini-pill-btn" onClick={() => setViewZOffset((o) => Math.max(4 - curZ, o - 1))}>▲</button>
          <button className="bb-mini-pill-btn" onClick={() => setViewZOffset((o) => Math.min(10 - curZ, o + 1))}>▼</button>
        </div>
      </div>

      {/* 2b. Real Burnblade Target Unitframe (uf3_frame.png + uf3_fill_red.png) */}
      {(() => {
        const tgt = state.targetId ? monsters.find((m) => m.id === state.targetId) : undefined;
        if (!tgt) return null;
        const tgtPct = Math.max(0, Math.min(100, Math.round((tgt.hp / Math.max(1, tgt.maxHp)) * 100)));
        return (
          <div className="bb-target-frame" title="Alvo travado — clique para destravar" onClick={() => onSelectTarget(tgt.id)} style={{ cursor: "pointer" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 700, marginBottom: 2 }}>
              <span style={{ color: "#fca5a5", textShadow: "0 1px 2px #000" }}>{tgt.name}</span>
              <span style={{ color: "#f5efe6", textShadow: "0 1px 2px #000" }}>{tgt.hp}/{tgt.maxHp}</span>
            </div>
            <div className="bb-target-bar-clip">
              <div className="bb-target-bar-fill" style={{ width: `${tgtPct}%` }}>
                <img src={`${BB}/Part_1/Unitframes/uf3_fill_red.png`} alt="" />
              </div>
            </div>
          </div>
        );
      })()}

      {/* 3. Compact Battle List (visible when monsters are nearby) */}
      {monsters.length > 0 && drawer === "none" && (
        <div className="bb-battle-card">
          <div className="bb-drawer-header" style={{ padding: "4px 8px", fontSize: 11 }}>
            <span>Battle ({monsters.length})</span>
          </div>
          <div style={{ padding: 5, maxHeight: 130, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
            {monsters.map((m) => (
              <div
                key={m.id}
                onClick={() => onSelectTarget(m.id)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 10,
                  padding: "3px 6px",
                  borderRadius: 3,
                  cursor: "pointer",
                  background: state.targetId === m.id ? "rgba(220, 38, 38, 0.35)" : "rgba(0,0,0,0.35)",
                  border: state.targetId === m.id ? "1px solid #ef4444" : "1px solid #3f3226",
                }}
              >
                <span>{m.name}</span>
                <span style={{ color: "#fca5a5" }}>{m.hp}/{m.maxHp}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Draggable Burnblade Character Window (Classic Tibia 3-Column Staggered Equipment + Backpack + Skills) */}
      {drawer === "character" && (
        <FloatingWindow
          title={`${c.name} — Lvl ${c.level} ${c.vocation}`}
          width={356}
          initialX={Math.max(20, window.innerWidth - 380)}
          initialY={72}
          onClose={() => setDrawer("none")}
        >
          {/* Classic Tibia 3-Column Staggered Equipment Layout inside Burnblade cw_character_bg.png */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: 6,
              padding: "10px 18px",
              background: `url("${BB}/Part_7/Character Window/cw_character_bg.png") center / cover no-repeat`,
              border: "1px solid #4e3d2d",
              borderRadius: 4,
              justifyItems: "center",
            }}
          >
            {/* Left Column (staggered): Amulet, Weapon, Ring, Soul */}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center", paddingTop: 14 }}>
              {renderEquipSlot("amulet", "Neck")}
              {renderEquipSlot("weapon", "Wpn")}
              {renderEquipSlot("ring", "Ring")}
              <div
                style={{
                  width: 44,
                  padding: "3px 0",
                  textAlign: "center",
                  background: "rgba(12, 9, 7, 0.85)",
                  border: "1px solid #594633",
                  borderRadius: 3,
                  fontSize: 9,
                  lineHeight: 1.2,
                  color: "#b4a38d",
                }}
              >
                Soul<br /><b style={{ color: "#e7dfd3" }}>200</b>
              </div>
            </div>

            {/* Center Column: Helmet, Armor, Legs, Boots */}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
              {renderEquipSlot("helmet", "Head")}
              {renderEquipSlot("armor", "Body")}
              {renderEquipSlot("legs", "Legs")}
              {renderEquipSlot("boots", "Feet")}
            </div>

            {/* Right Column (staggered): Backpack, Shield, Ammo, Cap */}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center", paddingTop: 14 }}>
              <div
                className="bb-slot equipped"
                title="Backpack (1988) — Contém seus itens abaixo"
                style={{ cursor: "pointer" }}
              >
                <ItemSprite clientId={2854} size={28} alt="Backpack" />
              </div>
              {renderEquipSlot("shield", "Shld")}
              {renderEquipSlot("ammo", "Ammo")}
              <div
                style={{
                  width: 44,
                  padding: "3px 0",
                  textAlign: "center",
                  background: "rgba(12, 9, 7, 0.85)",
                  border: "1px solid #594633",
                  borderRadius: 3,
                  fontSize: 9,
                  lineHeight: 1.2,
                  color: "#b4a38d",
                }}
              >
                Cap<br /><b style={{ color: "#4ade80" }}>{400 + c.level * 25}</b>
              </div>
            </div>
          </div>

          <div className="bb-sep" />

          {/* Backpack Grid */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 10, color: "#d6c5ad", fontWeight: 700, textTransform: "uppercase" }}>
              Backpack ({backpack.length})
            </span>
            <span style={{ fontSize: 10, color: "#f3d082" }}>{c.gold.toLocaleString()} gp</span>
          </div>
          <div
            style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 5 }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              try {
                const p = JSON.parse(e.dataTransfer.getData("text/plain"));
                if (p.from === "equip" && p.slot) onUnequipSlot(p.slot);
                else if (p.from === "depot" && p.itemId) onDepotWithdraw(p.itemId, p.count ?? 1);
              } catch {}
            }}
          >
            {Array.from({ length: Math.max(12, backpack.length) }).map((_, i) => {
              const stack = backpack[i];
              const def = stack ? datapack.items[String(stack.itemId)] : undefined;
              const isPotion = def && (def.type === "potion" || def.healHp || def.healMp);
              return (
                <div
                  key={`bb-bp-${i}`}
                  className="bb-slot"
                  draggable={!!def}
                  onMouseEnter={(e) => def && setHoveredItem({ def, count: stack?.count, hint: isPotion ? "Clique p/ usar | Arraste p/ Action Bar" : def.slot ? "Clique ou arraste p/ equipar" : "Clique para vender", x: e.clientX, y: e.clientY })}
                  onMouseMove={(e) => def && setHoveredItem((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : null))}
                  onMouseLeave={() => setHoveredItem(null)}
                  onDragStart={(e) => {
                    setHoveredItem(null);
                    if (def && stack) e.dataTransfer.setData("text/plain", JSON.stringify({ from: "backpack", itemId: def.id, count: stack.count }));
                  }}
                  onClick={() => def && (isPotion ? onUseItem(def.id) : def.slot ? onEquipItem(def.id) : onSellItem(def.id))}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (!def) return;
                    if (isPotion) onUseItem(def.id);
                    else if (def.slot) onEquipItem(def.id);
                  }}
                >
                  {def && <ItemSprite clientId={def.clientId} size={26} alt={def.name} />}
                  {stack && stack.count > 1 && (
                    <span style={{ position: "absolute", bottom: 1, right: 3, fontSize: 9, fontWeight: 800, color: "#fff", textShadow: "1px 1px 0 #000" }}>
                      {stack.count}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="bb-sep" />

          {/* Compact Skills Summary */}
          <div style={{ fontSize: 10, color: "#d6c5ad", fontWeight: 700, textTransform: "uppercase" }}>Skills</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "3px 12px", fontSize: 10, background: "rgba(0,0,0,0.35)", padding: 8, borderRadius: 4, border: "1px solid #3f3226" }}>
            <div>Magic Level: <b style={{ color: "#60a5fa" }}>{ml}</b></div>
            <div>Melee: <b style={{ color: "#f8fafc" }}>{melee}</b></div>
            <div>Distance: <b style={{ color: "#f8fafc" }}>{dist}</b></div>
            <div>Shielding: <b style={{ color: "#f8fafc" }}>{shield}</b></div>
            <div>Speed: <b style={{ color: "#86efac" }}>{220 + (c.level - 1) * 2}</b></div>
            <div>Stamina: <b style={{ color: "#4ade80" }}>42:00</b></div>
          </div>
        </FloatingWindow>
      )}

      {drawer === "depot" && (
        <FloatingWindow
          title="Depot Chest"
          width={368}
          initialX={Math.max(20, window.innerWidth - 390)}
          initialY={90}
          onClose={() => {
            setDrawer("none");
            onCloseDepot();
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 10, color: "#d6c5ad" }}>Depot ({depot.length} stacks) — Clique para retirar</span>
            <button className="bb-btn primary" style={{ fontSize: 10, padding: "2px 8px" }} onClick={onDepotDepositAll}>
              Deposit All Loot
            </button>
          </div>
          <div
            style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 5 }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              try {
                const p = JSON.parse(e.dataTransfer.getData("text/plain"));
                if (p.from === "backpack" && p.itemId) onDepotDeposit(p.itemId, p.count ?? 1);
              } catch {}
            }}
          >
            {Array.from({ length: Math.max(18, depot.length) }).map((_, i) => {
              const stack = depot[i];
              const def = stack ? datapack.items[String(stack.itemId)] : undefined;
              return (
                <div
                  key={`bb-dep-${i}`}
                  className="bb-slot"
                  draggable={!!stack}
                  onDragStart={(e) => {
                    if (stack) e.dataTransfer.setData("text/plain", JSON.stringify({ from: "depot", itemId: stack.itemId, count: stack.count }));
                  }}
                  title={def ? `${def.name} x${stack.count} (Clique para retirar)` : "Arraste itens da Backpack aqui"}
                  onClick={() => stack && onDepotWithdraw(stack.itemId, stack.count)}
                >
                  {def && <ItemSprite clientId={def.clientId} size={26} alt={def.name} />}
                  {stack && (
                    <span style={{ position: "absolute", bottom: 1, right: 3, fontSize: 9, fontWeight: 800, color: "#fff", textShadow: "1px 1px 0 #000" }}>
                      {stack.count}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ fontSize: 10, color: "#d6c5ad", marginTop: 4 }}>Backpack — Clique para guardar no Depot</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 5 }}>
            {Array.from({ length: Math.max(12, backpack.length) }).map((_, i) => {
              const stack = backpack[i];
              const def = stack ? datapack.items[String(stack.itemId)] : undefined;
              return (
                <div
                  key={`bb-dep-bp-${i}`}
                  className="bb-slot"
                  title={def ? `${def.name} x${stack.count} (Clique para depositar)` : "Slot vazio"}
                  onClick={() => stack && onDepotDeposit(stack.itemId, stack.count)}
                >
                  {def && <ItemSprite clientId={def.clientId} size={26} alt={def.name} />}
                  {stack && (
                    <span style={{ position: "absolute", bottom: 1, right: 3, fontSize: 9, fontWeight: 800, color: "#fff", textShadow: "1px 1px 0 #000" }}>
                      {stack.count}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </FloatingWindow>
      )}

      {/* 5. Real Burnblade Translucent Chat (Part_9/Chat/) */}
      <div className="bb-chat-panel">
        <div className="bb-chat-tabs">
          <div className={`bb-chat-tab ${consoleTab === "local" ? "active" : ""}`} onClick={() => setConsoleTab("local")}>Local</div>
          <div className={`bb-chat-tab ${consoleTab === "server" ? "active" : ""}`} onClick={() => setConsoleTab("server")}>Server</div>
          <div className={`bb-chat-tab ${consoleTab === "loot" ? "active" : ""}`} onClick={() => setConsoleTab("loot")}>Loot</div>
          <button
            className="bb-mini-pill-btn"
            style={{ marginLeft: "auto", marginBottom: 2 }}
            title={chatMinimized ? "Expandir Chat" : "Recolher Chat"}
            onClick={() => setChatMinimized((v) => !v)}
          >
            {chatMinimized ? "+" : "−"}
          </button>
        </div>
        {!chatMinimized && (
          <div className="bb-chat-body-wrap">
            <div className="bb-chat-log">
              {(consoleTab === "local" ? localLogs : consoleTab === "loot" ? lootLogs : serverLogs).map((line, i) => (
                <div
                  key={i}
                  style={{
                    color: consoleTab === "local" ? "#fde047" : consoleTab === "loot" ? "#86efac" : "#e7dfd3",
                  }}
                >
                  {line}
                </div>
              ))}
            </div>
            <form
              className="bb-chat-input-row"
              onSubmit={(e) => {
                e.preventDefault();
                const txt = chatInput.trim();
                if (!txt) return;
                onSendChat(txt);
                setChatInput("");
              }}
            >
              <input
                className="bb-input"
                placeholder={options.chatOn ? "Chat On — digite e Enter" : "Chat Off (WASD ativo)"}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
              />
              <button
                type="button"
                className="bb-send-btn"
                title="Alterna Chat On / Chat Off"
                onClick={() => onUpdateOptions({ ...options, chatOn: !options.chatOn })}
              >
                {options.chatOn ? "ON" : "OFF"}
              </button>
            </form>
          </div>
        )}
      </div>

      {/* 6. Pixel-Aligned 12-Slot OTClient Action Bar (Starts empty — drag items from Backpack or right-click to Assign Spell) */}
      <div className="bb-actionbar-wrap" style={{ width: 698 }}>
        {/* Right-click Context Menu / Assign Spell / Assign Text */}
        {slotMenu !== null && actionSlots[slotMenu.idx] && (
          <div
            style={{
              position: "absolute",
              bottom: 108,
              left: "50%",
              transform: "translateX(-50%)",
              width: slotMenu.mode === "menu" ? 210 : 320,
              padding: "10px 12px",
              background: "linear-gradient(180deg, rgba(32,26,22,0.98), rgba(15,12,10,0.99))",
              border: "1.5px solid #6b543c",
              borderRadius: 6,
              boxShadow: "0 12px 30px rgba(0,0,0,0.9)",
              pointerEvents: "auto",
              zIndex: 60,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontFamily: "Georgia, serif", fontSize: 12, fontWeight: 700, color: "#f3d082" }}>
                {slotMenu.mode === "spells"
                  ? `Spells — ${actionSlots[slotMenu.idx].key}`
                  : slotMenu.mode === "text"
                  ? `Texto — ${actionSlots[slotMenu.idx].key}`
                  : `Slot ${actionSlots[slotMenu.idx].key}`}
              </span>
              <button className="bb-btn" style={{ padding: "1px 6px" }} onClick={() => setSlotMenu(null)}>×</button>
            </div>

            {slotMenu.mode === "menu" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <button
                  className="bb-btn primary"
                  style={{ width: "100%", textAlign: "left" }}
                  onClick={() => setSlotMenu({ idx: slotMenu.idx, mode: "spells" })}
                >
                  Assign Spell...
                </button>
                <button
                  className="bb-btn"
                  style={{ width: "100%", textAlign: "left" }}
                  onClick={() => setSlotMenu({ idx: slotMenu.idx, mode: "text" })}
                >
                  Assign Text...
                </button>
                <div style={{ fontSize: 9, color: "#a89984", padding: "2px 2px" }}>
                  Dica: arraste poções ou itens direto da Backpack para este slot.
                </div>
                {actionSlots[slotMenu.idx].kind !== "empty" && (
                  <button
                    className="bb-btn"
                    style={{ width: "100%", color: "#fca5a5" }}
                    onClick={() => {
                      onUpdateActionSlot(slotMenu.idx, { key: actionSlots[slotMenu.idx].key, kind: "empty" });
                      setSlotMenu(null);
                    }}
                  >
                    Clear Slot
                  </button>
                )}
              </div>
            )}

            {slotMenu.mode === "spells" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {Object.values(datapack.spells).map((sp) => (
                  <button
                    key={sp.id}
                    className="bb-btn"
                    style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 8px" }}
                    onClick={() => {
                      onUpdateActionSlot(slotMenu.idx, { key: actionSlots[slotMenu.idx].key, kind: "spell", actionId: sp.id });
                      setSlotMenu(null);
                    }}
                  >
                    <span>
                      <b style={{ color: sp.type === "heal" ? "#60a5fa" : "#facc15" }}>{sp.name}</b>{" "}
                      <span style={{ color: "#a89984" }}>({sp.words})</span>
                    </span>
                    <span style={{ fontSize: 9, color: "#93c5fd" }}>{sp.manaCost} MP</span>
                  </button>
                ))}
              </div>
            )}

            {slotMenu.mode === "text" && (
              <div style={{ display: "flex", gap: 4 }}>
                <input
                  className="bb-input"
                  style={{ height: 26 }}
                  placeholder="Ex: hi, trade, exiva..."
                  value={customTextDraft}
                  onChange={(e) => setCustomTextDraft(e.target.value)}
                  autoFocus
                />
                <button
                  className="bb-btn primary"
                  onClick={() => {
                    if (!customTextDraft.trim()) return;
                    onUpdateActionSlot(slotMenu.idx, { key: actionSlots[slotMenu.idx].key, kind: "text", text: customTextDraft.trim() });
                    setSlotMenu(null);
                  }}
                >
                  OK
                </button>
              </div>
            )}
          </div>
        )}

        {/* Real ab2_main_frame.png (969x117 -> 698x84) with 12 exact slots + 2 mini slots */}
        <div
          style={{
            position: "relative",
            width: 698,
            height: 84,
            background: `url("${BB}/Part_3/Action Bar 2/ab2_main_frame.png") center / 100% 100% no-repeat`,
            pointerEvents: "auto",
          }}
        >
          {/* 12 Primary Action Slots (F1..F12) aligned over the 12 carved squares */}
          <div
            style={{
              position: "absolute",
              left: "6.6%",
              top: "22%",
              width: "78.1%",
              height: "59%",
              display: "grid",
              gridTemplateColumns: "repeat(12, 1fr)",
              gap: 3,
            }}
          >
            {actionSlots.map((slot, idx) => renderActionSlot(slot, idx))}
          </div>

          {/* 2 Mini Utility Slots on the right side of ab2_main_frame.png */}
          <div
            style={{
              position: "absolute",
              left: "85.5%",
              top: "33%",
              width: "8.1%",
              height: "39%",
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 3,
            }}
          >
            <button
              title={`Auto-Loot: ${rules.autoLoot ? "ON" : "OFF"} (Clique para alternar)`}
              onClick={() => onUpdateRules({ ...rules, autoLoot: !rules.autoLoot })}
              style={{
                border: "none",
                background: rules.autoLoot ? "rgba(34,197,94,0.28)" : "transparent",
                color: rules.autoLoot ? "#4ade80" : "#78716c",
                fontSize: 8,
                fontWeight: 800,
                cursor: "pointer",
                padding: 0,
              }}
            >
              LT
            </button>
            <button
              title={`Helper Preset: P${rules.activePreset + 1} (${presets[rules.activePreset]?.name ?? ""}) — Clique para trocar`}
              onClick={() => {
                if (!presets.length) return;
                const nextIdx = (rules.activePreset + 1) % presets.length;
                const p = presets[nextIdx];
                onUpdateRules({
                  ...rules,
                  activePreset: nextIdx,
                  targetPriority: p.targetPriority,
                  healRules: p.healRules,
                  manaRules: p.manaRules,
                  attackRules: p.attackRules,
                });
              }}
              style={{
                border: "none",
                background: "rgba(245,158,11,0.22)",
                color: "#fde68a",
                fontSize: 8,
                fontWeight: 800,
                cursor: "pointer",
                padding: 0,
              }}
            >
              P{rules.activePreset + 1}
            </button>
          </div>
        </div>

        {/* Real Burnblade XP Bar */}
        <div className="bb-xp-frame" style={{ width: 698 }} title={`XP: ${c.experience.toLocaleString()} / ${state.xpNextLevel.toLocaleString()} (${xpPct}%)`}>
          <div className="bb-xp-fill-clip" style={{ width: `${Math.round(684 * (xpPct / 100))}px` }}>
            <img src={`${BB}/Part_3/Action Bar 2/ab2_xp_fill.png`} alt="" style={{ width: 684 }} />
          </div>
        </div>
      </div>

      {/* 7. Real Burnblade Dark-Fantasy Item Tooltip (Part_5/tooltip_frame_bg.png) */}
      {hoveredItem && (
        <div
          className="bb-tooltip"
          style={{
            left: Math.min(window.innerWidth - 248, hoveredItem.x + 14),
            top: Math.min(window.innerHeight - 130, hoveredItem.y + 14),
          }}
        >
          <div style={{ fontFamily: "Georgia, serif", fontSize: 12, fontWeight: 800, color: "#f3d082", marginBottom: 2 }}>
            {hoveredItem.def.name}{hoveredItem.count && hoveredItem.count > 1 ? ` (x${hoveredItem.count})` : ""}
          </div>
          <div style={{ fontSize: 9, color: "#a89984", textTransform: "uppercase", marginBottom: 4 }}>
            {hoveredItem.def.slot || hoveredItem.def.type}
          </div>
          {hoveredItem.def.attack ? <div>Attack: <b style={{ color: "#fca5a5" }}>{hoveredItem.def.attack}</b></div> : null}
          {hoveredItem.def.defense ? <div>Defense: <b style={{ color: "#93c5fd" }}>{hoveredItem.def.defense}</b></div> : null}
          {hoveredItem.def.armor ? <div>Armor: <b style={{ color: "#cbd5e1" }}>{hoveredItem.def.armor}</b></div> : null}
          {hoveredItem.def.healHp ? <div>Restores: <b style={{ color: "#4ade80" }}>+{hoveredItem.def.healHp} HP</b></div> : null}
          {hoveredItem.def.healMp ? <div>Restores: <b style={{ color: "#38bdf8" }}>+{hoveredItem.def.healMp} MP</b></div> : null}
          {hoveredItem.def.price ? <div>Value: <b style={{ color: "#fde047" }}>{hoveredItem.def.price} gp</b></div> : null}
          <div style={{ fontSize: 9, color: "#86efac", marginTop: 4 }}>{hoveredItem.hint}</div>
        </div>
      )}
    </div>
  );
};
