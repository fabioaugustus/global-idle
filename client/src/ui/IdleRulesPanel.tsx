import React from "react";
import { IdleRules, SpellDef } from "../types";

interface Props {
  rules: IdleRules;
  spells: Record<string, SpellDef>;
  onChange: (rules: IdleRules) => void;
}

export const IdleRulesPanel: React.FC<Props> = ({ rules, spells, onChange }) => {
  const healSpells = Object.values(spells).filter((s) => s.type === "heal");
  const atkSpells = Object.values(spells).filter((s) => s.type === "attack_aoe");

  const healRules = rules.healRules ?? [];
  const attackRules = rules.attackRules ?? [];

  const updateHealRule = (idx: number, patch: Partial<IdleRules["healRules"][number]>) => {
    const next = healRules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange({ ...rules, healRules: next });
  };

  const updateAttackRule = (idx: number, patch: Partial<IdleRules["attackRules"][number]>) => {
    const next = attackRules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange({ ...rules, attackRules: next });
  };

  return (
    <div className="tibia-window tibia-bevel">
      <div className="tibia-window-title">
        <span className="tibia-window-title-left">
          <img className="ui-icon" src="/assets/tibia14-ui/images/skin/classic/icon-analyticsselector-widget.png" alt="" />
          Auto-Hunt & Rules
        </span>
        <span style={{ color: rules.autoHunt ? "#4ade80" : "#aaa" }}>
          {rules.autoHunt ? "ACTIVE" : "PAUSED"}
        </span>
      </div>
      <div className="tibia-window-body">
        <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
          <button
            className={`tibia-btn ${rules.autoHunt ? "active" : ""}`}
            style={{ flex: 1 }}
            onClick={() => onChange({ ...rules, autoHunt: !rules.autoHunt })}
          >
            Auto-Hunt: {rules.autoHunt ? "ON" : "OFF"}
          </button>
          <button
            className={`tibia-btn ${rules.autoLoot ? "active" : ""}`}
            style={{ flex: 1 }}
            onClick={() => onChange({ ...rules, autoLoot: !rules.autoLoot })}
          >
            Auto-Loot: {rules.autoLoot ? "ON" : "OFF"}
          </button>
        </div>

        <div style={{ fontSize: 10, color: "#f0d040", marginBottom: 3 }}>Auto-Heal:</div>
        {healRules.map((rule, idx) => (
          <div key={idx} className="rule-row">
            <input
              type="checkbox"
              checked={rule.enabled}
              onChange={(e) => updateHealRule(idx, { enabled: e.target.checked })}
            />
            <span>HP≤</span>
            <input
              type="number"
              className="tibia-input"
              style={{ width: 38 }}
              min={5}
              max={99}
              value={rule.hpPercent}
              onChange={(e) => updateHealRule(idx, { hpPercent: Number(e.target.value) })}
            />
            <span>%</span>
            <select
              className="tibia-select"
              style={{ flex: 1 }}
              value={`${rule.actionType}:${rule.actionId}`}
              onChange={(e) => {
                const [actionType, actionId] = e.target.value.split(":") as ["spell" | "potion", string];
                updateHealRule(idx, { actionType, actionId });
              }}
            >
              {healSpells.map((sp) => (
                <option key={sp.id} value={`spell:${sp.id}`}>{sp.words}</option>
              ))}
              <option value="potion:200">Health Potion</option>
            </select>
          </div>
        ))}

        <div style={{ fontSize: 10, color: "#f0d040", margin: "5px 0 3px" }}>Auto-Spell (AoE):</div>
        {attackRules.map((rule, idx) => (
          <div key={idx} className="rule-row">
            <input
              type="checkbox"
              checked={rule.enabled}
              onChange={(e) => updateAttackRule(idx, { enabled: e.target.checked })}
            />
            <span>≥</span>
            <input
              type="number"
              className="tibia-input"
              style={{ width: 32 }}
              min={1}
              max={8}
              value={rule.minMonsters}
              onChange={(e) => updateAttackRule(idx, { minMonsters: Number(e.target.value) })}
            />
            <span>mobs</span>
            <select
              className="tibia-select"
              style={{ flex: 1 }}
              value={rule.spellId}
              onChange={(e) => updateAttackRule(idx, { spellId: e.target.value })}
            >
              {atkSpells.map((sp) => (
                <option key={sp.id} value={sp.id}>{sp.words}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
};
