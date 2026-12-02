import React, { useEffect, useState } from "react";
import { Datapack, IdleRules, MapFile, StatePacket } from "../types";
import { ItemSprite } from "./ItemSprite";
import { Minimap } from "./Minimap";

interface Props {
  state: StatePacket;
  mapFile: MapFile | null;
  datapack: Datapack;
  onUpdateRules: (rules: IdleRules) => void;
  onOpenHelper: (tab?: "combat" | "healing" | "presets") => void;
  onOpenHunts: () => void;
  onOpenShop: () => void;
  onReturnHub: () => void;
  onEquipItem: (itemId: number) => void;
  onSellItem: (itemId: number) => void;
}

export const RightSidebar: React.FC<Props> = ({
  state,
  mapFile,
  datapack,
  onUpdateRules,
  onOpenHelper,
  onOpenHunts,
  onOpenShop,
  onReturnHub,
  onEquipItem,
  onSellItem,
}) => {
  const [sessionStart, setSessionStart] = useState<number>(() => Date.now());
  const [baseStats, setBaseStats] = useState<{ xp: number; gold: number; kills: number }>({
    xp: 0,
    gold: 0,
    kills: 0,
  });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const c = state.character;
  const rules = c.idleRules;
  const presets = rules.presets ?? [];
  const monsters = (state.entities ?? []).filter((e) => e.kind === "monster");
  const backpack = c.backpack ?? [];
  const equipment = c.equipment ?? {};

  const elapsedSecs = Math.max(1, Math.floor((nowMs - sessionStart) / 1000));
  const elapsedHours = elapsedSecs / 3600;
  const deltaXP = Math.max(0, state.sessionXp - baseStats.xp);
  const deltaGold = Math.max(0, state.sessionGold - baseStats.gold);
  const xpPerHour = Math.round(deltaXP / elapsedHours);
  const goldPerHour = Math.round(deltaGold / elapsedHours);

  const renderSlot = (slotKey: string, label: string) => {
    const itemId = equipment[slotKey];
    const def = itemId ? datapack.items[String(itemId)] : undefined;
    return (
      <div className="eq-slot tibia-inset" title={def ? def.name : label}>
        {def ? (
          <ItemSprite clientId={def.clientId} size={26} alt={def.name} />
        ) : (
          <span className="eq-slot-empty">{label}</span>
        )}
      </div>
    );
  };

  const switchPreset = (idx: number) => {
    const p = presets[idx];
    if (!p) return;
    onUpdateRules({
      ...rules,
      activePreset: idx,
      targetPriority: p.targetPriority,
      healRules: p.healRules,
      manaRules: p.manaRules,
      attackRules: p.attackRules,
    });
  };

  return (
    <div className="sidebar-area tibia-bevel">
      {/* 1. Compact Default Tibia 14 Minimap + Compass */}
      <Minimap state={state} mapFile={mapFile} />

      {/* 2. Classic 3-column Equipment + Side Control Strip */}
      <div className="classic-equip-layout">
        <div className="eq-col offset">
          {renderSlot("amulet", "Neck")}
          {renderSlot("weapon", "Wpn")}
          {renderSlot("ring", "Ring")}
          <div className="eq-stat tibia-inset">Soul<br /><b>200</b></div>
        </div>
        <div className="eq-col">
          {renderSlot("helmet", "Head")}
          {renderSlot("armor", "Body")}
          {renderSlot("legs", "Legs")}
          {renderSlot("boots", "Feet")}
        </div>
        <div className="eq-col offset">
          {renderSlot("backpack", "Bag")}
          {renderSlot("shield", "Shld")}
          {renderSlot("ammo", "Ammo")}
          <div className="eq-stat tibia-inset">Cap<br /><b style={{ color: "#4ade80" }}>{400 + c.level * 25}</b></div>
        </div>
        <div className="eq-actions-col">
          <button
            className={`tibia-btn ${rules.autoHunt ? "active" : ""}`}
            style={{ padding: "2px 2px", fontSize: 9 }}
            title="Toggle Auto-Hunt"
            onClick={() => onUpdateRules({ ...rules, autoHunt: !rules.autoHunt })}
          >
            {rules.autoHunt ? "Auto" : "Man"}
          </button>
          <button
            className={`tibia-btn ${rules.autoLoot ? "active" : ""}`}
            style={{ padding: "2px 2px", fontSize: 9 }}
            title="Toggle Auto-Loot"
            onClick={() => onUpdateRules({ ...rules, autoLoot: !rules.autoLoot })}
          >
            Loot
          </button>
          <button
            className="tibia-btn"
            style={{ padding: "2px 2px", fontSize: 9 }}
            title="Shop"
            onClick={onOpenShop}
          >
            Shop
          </button>
          <button
            className="tibia-btn danger"
            style={{ padding: "2px 2px", fontSize: 9 }}
            title={state.isHub ? "Stop Auto-Hunt" : "Return to Hub"}
            onClick={() => (state.isHub ? onUpdateRules({ ...rules, autoHunt: false }) : onReturnHub())}
          >
            {state.isHub ? "Stop" : "Hub"}
          </button>
        </div>
      </div>

      {/* 3. Blue Store-style Main Button (Hunts) + Helper Toolbar */}
      <div style={{ display: "flex", gap: 3 }}>
        <button className="tibia-btn blue" style={{ flex: 1, fontWeight: "bold" }} onClick={onOpenHunts}>
          Hunts
        </button>
        <button className="tibia-btn" style={{ padding: "3px 6px" }} onClick={() => onOpenHelper("combat")}>
          Helper
        </button>
      </div>

      {/* 4. Battle List */}
      <div className="tibia-window tibia-bevel">
        <div className="tibia-window-title">
          <span className="tibia-window-title-left">
            <img className="ui-icon" src="/assets/tibia14-ui/images/skin/classic/icon-battlelist-monster.png" alt="" />
            Battle List
          </span>
          <span style={{ fontSize: 9, color: "#bbb" }}>{monsters.length}</span>
        </div>
        <div className="tibia-window-body" style={{ maxHeight: 84, overflowY: "auto" }}>
          {monsters.length === 0 ? (
            <div style={{ color: "#777", fontSize: 9 }}>Empty</div>
          ) : (
            monsters.map((m) => (
              <div key={m.id} className={`battle-row ${state.targetId === m.id ? "target" : ""}`}>
                <span>{m.name}</span>
                <span style={{ color: "#f87171" }}>{m.hp}/{m.maxHp}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* 5. Backpack */}
      <div className="tibia-window tibia-bevel">
        <div className="tibia-window-title">
          <span>Backpack</span>
          <span style={{ fontSize: 9, color: "#f0d040" }}>{c.gold} gp</span>
        </div>
        <div className="tibia-window-body">
          <div className="bp-grid">
            {backpack.map((stack, i) => {
              const def = datapack.items[String(stack.itemId)];
              if (!def) return null;
              return (
                <div
                  key={`${stack.itemId}-${i}`}
                  className="slot-box tibia-inset"
                  style={{ position: "relative" }}
                  title={`${def.name} x${stack.count} — Click to ${def.slot ? "equip" : "sell"}`}
                  onClick={() => (def.slot ? onEquipItem(def.id) : onSellItem(def.id))}
                >
                  <ItemSprite clientId={def.clientId} size={24} alt={def.name} />
                  {stack.count > 1 && (
                    <span
                      style={{
                        position: "absolute",
                        bottom: 0,
                        right: 2,
                        fontSize: 8,
                        fontWeight: "bold",
                        color: "#fff",
                        textShadow: "1px 1px 0 #000",
                      }}
                    >
                      {stack.count}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 6. Helper Stats */}
      <div className="tibia-window tibia-bevel">
        <div className="tibia-window-title">
          <span className="tibia-window-title-left">
            <img className="ui-icon" src="/assets/tibia14-ui/images/skin/classic/icon-analyticsselector-widget.png" alt="" />
            Helper Stats
          </span>
          <span style={{ fontSize: 8, color: "#f0d040" }}>{presets[rules.activePreset]?.name ?? "P1"}</span>
        </div>
        <div className="tibia-window-body" style={{ fontSize: 9, lineHeight: 1.45 }}>
          <div className="helper-stat-line" onClick={() => onUpdateRules({ ...rules, autoHunt: !rules.autoHunt })}>
            <span>Auto-Hunt</span>
            <b style={{ color: rules.autoHunt ? "#4ade80" : "#f87171" }}>{rules.autoHunt ? "Active" : "Inactive"}</b>
          </div>
          <div className="helper-stat-line">
            <span>Target</span>
            <b style={{ color: "#93c5fd" }}>{rules.targetPriority || "nearest"}</b>
          </div>
          <div style={{ display: "flex", gap: 2, marginTop: 3 }}>
            {presets.map((p, idx) => (
              <button
                key={idx}
                className={`tibia-btn ${rules.activePreset === idx ? "active" : ""}`}
                style={{ flex: 1, padding: "1px 0", fontSize: 9 }}
                title={p.name}
                onClick={() => switchPreset(idx)}
              >
                P{idx + 1}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 7. XP Analyser */}
      <div className="tibia-window tibia-bevel">
        <div className="tibia-window-title">
          <span>XP Analyser</span>
          <button
            className="tibia-btn"
            style={{ padding: "0 4px", fontSize: 8 }}
            onClick={() => {
              setSessionStart(Date.now());
              setBaseStats({ xp: state.sessionXp, gold: state.sessionGold, kills: state.sessionKills });
            }}
          >
            Reset
          </button>
        </div>
        <div className="tibia-window-body" style={{ fontSize: 9, lineHeight: 1.45 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#aaa" }}>XP/h:</span>
            <span style={{ color: "#86efac" }}>{xpPerHour.toLocaleString()}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#aaa" }}>Gold/h:</span>
            <span style={{ color: "#f0d040" }}>{goldPerHour.toLocaleString()} gp</span>
          </div>
        </div>
      </div>
    </div>
  );
};
