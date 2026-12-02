import React from "react";
import { Datapack, IdleRules } from "../types";
import { ItemSprite } from "./ItemSprite";

interface Props {
  rules: IdleRules;
  datapack: Datapack;
  onUpdateRules: (rules: IdleRules) => void;
  onOpenHelper: (tab?: "combat" | "healing" | "presets") => void;
}

const SPELL_BADGE_COLORS: Record<string, string> = {
  exura: "#38bdf8",
  exura_gran: "#60a5fa",
  exori: "#facc15",
  gfb: "#f97316",
};

export const BottomDock: React.FC<Props> = ({ rules, datapack, onUpdateRules, onOpenHelper }) => {
  const presets = rules.presets ?? [];
  const healRules = rules.healRules ?? [];
  const manaRules = rules.manaRules ?? [];
  const attackRules = rules.attackRules ?? [];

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

  const toggleHeal = (idx: number) => {
    const next = healRules.map((r, i) => (i === idx ? { ...r, enabled: !r.enabled } : r));
    onUpdateRules({ ...rules, healRules: next });
  };

  const toggleMana = (idx: number) => {
    const next = manaRules.map((r, i) => (i === idx ? { ...r, enabled: !r.enabled } : r));
    onUpdateRules({ ...rules, manaRules: next });
  };

  const toggleAttack = (idx: number) => {
    const next = attackRules.map((r, i) => (i === idx ? { ...r, enabled: !r.enabled } : r));
    onUpdateRules({ ...rules, attackRules: next });
  };

  return (
    <div className="bottom-dock tibia-dialog">
      {/* Top strip: Presets + Auto-Hunt + Auto-Loot + Helper */}
      <div className="dock-top-row">
        <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
          {presets.map((p, idx) => (
            <button
              key={idx}
              className={`tibia-btn ${rules.activePreset === idx ? "active" : ""}`}
              style={{ padding: "2px 6px", fontSize: 10 }}
              title={`Switch to preset: ${p.name}`}
              onClick={() => switchPreset(idx)}
            >
              P{idx + 1}: {p.name}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            className={`tibia-btn ${rules.autoHunt ? "active" : ""}`}
            style={{ padding: "2px 7px", fontSize: 10 }}
            onClick={() => onUpdateRules({ ...rules, autoHunt: !rules.autoHunt })}
          >
            Auto-Hunt: {rules.autoHunt ? "ON" : "OFF"}
          </button>
          <button
            className={`tibia-btn ${rules.autoLoot ? "active" : ""}`}
            style={{ padding: "2px 7px", fontSize: 10 }}
            onClick={() => onUpdateRules({ ...rules, autoLoot: !rules.autoLoot })}
          >
            Loot: {rules.autoLoot ? "ON" : "OFF"}
          </button>
          <button
            className="tibia-btn"
            style={{ padding: "2px 8px", fontSize: 10, color: "#f0d040" }}
            onClick={() => onOpenHelper("combat")}
          >
            Helper ✎
          </button>
        </div>
      </div>

      {/* Bottom strip: Action Bars with threshold overlays */}
      <div className="dock-bars-row">
        {/* Healing & Potions Bar */}
        <div className="action-bar-group">
          <div className="action-bar-label">Cura & Poções</div>
          <div className="action-bar-slots">
            {healRules.map((rule, idx) => {
              const isPot = rule.actionType === "potion";
              const itemDef = isPot ? datapack.items[rule.actionId] : undefined;
              const spellDef = !isPot ? datapack.spells[rule.actionId] : undefined;
              return (
                <div
                  key={`h-${idx}`}
                  className={`action-slot tibia-inset ${rule.enabled ? "" : "disabled"}`}
                  title={`${isPot ? itemDef?.name : spellDef?.words} (HP ≤ ${rule.hpPercent}%) — Left-click: toggle | Right-click: edit`}
                  onClick={() => toggleHeal(idx)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onOpenHelper("healing");
                  }}
                >
                  {isPot && itemDef ? (
                    <ItemSprite clientId={itemDef.clientId} size={26} alt={itemDef.name} />
                  ) : (
                    <span className="spell-tag" style={{ color: SPELL_BADGE_COLORS[rule.actionId] ?? "#38bdf8" }}>
                      {spellDef?.words.slice(0, 5) ?? "heal"}
                    </span>
                  )}
                  <span className="slot-threshold hp">≤{rule.hpPercent}%</span>
                </div>
              );
            })}

            {manaRules.map((rule, idx) => {
              const itemDef = datapack.items[String(rule.itemId)];
              return (
                <div
                  key={`m-${idx}`}
                  className={`action-slot tibia-inset ${rule.enabled ? "" : "disabled"}`}
                  title={`${itemDef?.name ?? "Mana Potion"} (MP ≤ ${rule.mpPercent}%) — Left-click: toggle | Right-click: edit`}
                  onClick={() => toggleMana(idx)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onOpenHelper("healing");
                  }}
                >
                  {itemDef && <ItemSprite clientId={itemDef.clientId} size={26} alt={itemDef.name} />}
                  <span className="slot-threshold mp">≤{rule.mpPercent}%</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Attacks Bar */}
        <div className="action-bar-group">
          <div className="action-bar-label">
            Ataques <span style={{ color: "#aaa" }}>({rules.targetPriority || "nearest"})</span>
          </div>
          <div className="action-bar-slots">
            {attackRules.map((rule, idx) => {
              const spellDef = datapack.spells[rule.spellId];
              return (
                <div
                  key={`a-${idx}`}
                  className={`action-slot tibia-inset ${rule.enabled ? "" : "disabled"}`}
                  title={`${spellDef?.name ?? rule.spellId} (≥ ${rule.minMonsters} mobs) — Left-click: toggle | Right-click: edit`}
                  onClick={() => toggleAttack(idx)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onOpenHelper("combat");
                  }}
                >
                  <span className="spell-tag" style={{ color: SPELL_BADGE_COLORS[rule.spellId] ?? "#facc15" }}>
                    {rule.spellId.toUpperCase()}
                  </span>
                  <span className="slot-threshold atk">≥{rule.minMonsters}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
