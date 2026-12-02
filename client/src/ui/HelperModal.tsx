import React, { useState } from "react";
import { Datapack, IdleRules, TargetPriority } from "../types";

interface Props {
  initialTab: "combat" | "healing" | "presets";
  rules: IdleRules;
  datapack: Datapack;
  onUpdateRules: (rules: IdleRules) => void;
  onClose: () => void;
}

export const HelperModal: React.FC<Props> = ({ initialTab, rules, datapack, onUpdateRules, onClose }) => {
  const [tab, setTab] = useState<"combat" | "healing" | "presets">(initialTab);
  const healSpells = Object.values(datapack.spells).filter((s) => s.type === "heal");
  const atkSpells = Object.values(datapack.spells).filter((s) => s.type === "attack_aoe");
  const healRules = rules.healRules ?? [];
  const manaRules = rules.manaRules ?? [];
  const attackRules = rules.attackRules ?? [];
  const presets = rules.presets ?? [];

  const saveToActivePreset = (nextRules: IdleRules) => {
    const nextPresets = [...(nextRules.presets ?? [])];
    if (nextPresets[nextRules.activePreset]) {
      nextPresets[nextRules.activePreset] = {
        ...nextPresets[nextRules.activePreset],
        targetPriority: nextRules.targetPriority,
        healRules: nextRules.healRules,
        manaRules: nextRules.manaRules,
        attackRules: nextRules.attackRules,
      };
    }
    onUpdateRules({ ...nextRules, presets: nextPresets });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box tibia-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="tibia-window-title">
          <span className="tibia-window-title-left">
            <img className="ui-icon" src="/assets/tibia14-ui/images/skin/classic/icon-analyticsselector-widget.png" alt="" />
            Idle Helper — Preset {rules.activePreset + 1} ({presets[rules.activePreset]?.name ?? "Custom"})
          </span>
          <button className="tibia-btn" style={{ padding: "1px 6px" }} onClick={onClose}>X</button>
        </div>

        <div className="tibia-window-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 4 }}>
            <button className={`tibia-btn ${tab === "combat" ? "active" : ""}`} style={{ flex: 1 }} onClick={() => setTab("combat")}>
              Combate
            </button>
            <button className={`tibia-btn ${tab === "healing" ? "active" : ""}`} style={{ flex: 1 }} onClick={() => setTab("healing")}>
              Cura & Mana
            </button>
            <button className={`tibia-btn ${tab === "presets" ? "active" : ""}`} style={{ flex: 1 }} onClick={() => setTab("presets")}>
              Presets (1–4)
            </button>
          </div>

          {tab === "combat" && (
            <div className="tibia-inset" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>Prioridade de Alvo:</span>
                <select
                  className="tibia-select"
                  value={rules.targetPriority || "nearest"}
                  onChange={(e) => saveToActivePreset({ ...rules, targetPriority: e.target.value as TargetPriority })}
                >
                  <option value="nearest">Mais próximo (Nearest)</option>
                  <option value="lowest_hp">Menor HP (Lowest HP)</option>
                  <option value="highest_hp">Maior HP (Highest HP)</option>
                  <option value="farthest">Mais distante (Farthest)</option>
                </select>
              </label>

              <div style={{ fontSize: 10, color: "#f0d040" }}>Rotação de Magias (AoE):</div>
              {attackRules.map((rule, idx) => (
                <div key={idx} className="rule-row">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => {
                      const next = attackRules.map((r, i) => (i === idx ? { ...r, enabled: e.target.checked } : r));
                      saveToActivePreset({ ...rules, attackRules: next });
                    }}
                  />
                  <span>≥</span>
                  <input
                    type="number"
                    className="tibia-input"
                    style={{ width: 42 }}
                    min={1}
                    max={8}
                    value={rule.minMonsters}
                    onChange={(e) => {
                      const next = attackRules.map((r, i) => (i === idx ? { ...r, minMonsters: Number(e.target.value) } : r));
                      saveToActivePreset({ ...rules, attackRules: next });
                    }}
                  />
                  <span>monstros →</span>
                  <select
                    className="tibia-select"
                    style={{ flex: 1 }}
                    value={rule.spellId}
                    onChange={(e) => {
                      const next = attackRules.map((r, i) => (i === idx ? { ...r, spellId: e.target.value } : r));
                      saveToActivePreset({ ...rules, attackRules: next });
                    }}
                  >
                    {atkSpells.map((sp) => (
                      <option key={sp.id} value={sp.id}>{sp.name} ({sp.words})</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {tab === "healing" && (
            <div className="tibia-inset" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 10, color: "#f0d040" }}>Regras de Auto-Heal (ordem de prioridade):</div>
              {healRules.map((rule, idx) => (
                <div key={idx} className="rule-row">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => {
                      const next = healRules.map((r, i) => (i === idx ? { ...r, enabled: e.target.checked } : r));
                      saveToActivePreset({ ...rules, healRules: next });
                    }}
                  />
                  <span>HP ≤</span>
                  <input
                    type="number"
                    className="tibia-input"
                    style={{ width: 44 }}
                    min={5}
                    max={99}
                    value={rule.hpPercent}
                    onChange={(e) => {
                      const next = healRules.map((r, i) => (i === idx ? { ...r, hpPercent: Number(e.target.value) } : r));
                      saveToActivePreset({ ...rules, healRules: next });
                    }}
                  />
                  <span>% →</span>
                  <select
                    className="tibia-select"
                    style={{ flex: 1 }}
                    value={`${rule.actionType}:${rule.actionId}`}
                    onChange={(e) => {
                      const [actionType, actionId] = e.target.value.split(":") as ["spell" | "potion", string];
                      const next = healRules.map((r, i) => (i === idx ? { ...r, actionType, actionId } : r));
                      saveToActivePreset({ ...rules, healRules: next });
                    }}
                  >
                    {healSpells.map((sp) => (
                      <option key={sp.id} value={`spell:${sp.id}`}>{sp.name} ({sp.words})</option>
                    ))}
                    <option value="potion:200">Health Potion</option>
                  </select>
                </div>
              ))}

              <div style={{ fontSize: 10, color: "#60a5fa", marginTop: 4 }}>Auto-Mana:</div>
              {manaRules.map((rule, idx) => (
                <div key={idx} className="rule-row">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => {
                      const next = manaRules.map((r, i) => (i === idx ? { ...r, enabled: e.target.checked } : r));
                      saveToActivePreset({ ...rules, manaRules: next });
                    }}
                  />
                  <span>MP ≤</span>
                  <input
                    type="number"
                    className="tibia-input"
                    style={{ width: 44 }}
                    min={5}
                    max={99}
                    value={rule.mpPercent}
                    onChange={(e) => {
                      const next = manaRules.map((r, i) => (i === idx ? { ...r, mpPercent: Number(e.target.value) } : r));
                      saveToActivePreset({ ...rules, manaRules: next });
                    }}
                  />
                  <span>% → Mana Potion</span>
                </div>
              ))}
            </div>
          )}

          {tab === "presets" && (
            <div className="tibia-inset" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 10, color: "#bbb" }}>
                Alterações nas abas Combate e Cura são salvas automaticamente no preset ativo.
              </div>
              {presets.map((p, idx) => (
                <div key={idx} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button
                    className={`tibia-btn ${rules.activePreset === idx ? "active" : ""}`}
                    onClick={() =>
                      onUpdateRules({
                        ...rules,
                        activePreset: idx,
                        targetPriority: p.targetPriority,
                        healRules: p.healRules,
                        manaRules: p.manaRules,
                        attackRules: p.attackRules,
                      })
                    }
                  >
                    P{idx + 1}
                  </button>
                  <input
                    className="tibia-input"
                    style={{ flex: 1 }}
                    value={p.name}
                    onChange={(e) => {
                      const nextPresets = presets.map((pr, i) => (i === idx ? { ...pr, name: e.target.value } : pr));
                      onUpdateRules({ ...rules, presets: nextPresets });
                    }}
                  />
                  <span style={{ fontSize: 10, color: "#aaa" }}>{p.targetPriority}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
