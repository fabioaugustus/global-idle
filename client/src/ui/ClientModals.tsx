import React, { useState } from "react";
import { Character, ClientOptions, OutfitSpec, StatePacket } from "../types";
import { FloatingWindow } from "./FloatingWindow";

const OUTFIT_PRESETS: { id: number; name: string }[] = [
  { id: 128, name: "Citizen" },
  { id: 129, name: "Hunter" },
  { id: 130, name: "Mage" },
  { id: 131, name: "Knight" },
  { id: 132, name: "Nobleman" },
  { id: 133, name: "Summoner" },
  { id: 134, name: "Warrior" },
  { id: 143, name: "Barbarian" },
  { id: 144, name: "Druid" },
  { id: 145, name: "Wizard" },
  { id: 146, name: "Oriental" },
  { id: 151, name: "Pirate" },
  { id: 152, name: "Assassin" },
];

const COLOR_SWATCHES = [
  "#f8fafc", "#d7af78", "#facc15", "#f97316", "#dc2626", "#991b1b",
  "#22c55e", "#15803d", "#38bdf8", "#2563eb", "#1e3a8a", "#7c3aed",
  "#db2777", "#78716c", "#4e4840", "#18181b",
];

export const OutfitModal: React.FC<{
  current: OutfitSpec;
  onApply: (o: OutfitSpec) => void;
  onClose: () => void;
}> = ({ current, onApply, onClose }) => {
  const [draft, setDraft] = useState<OutfitSpec>({ ...current });
  const [part, setPart] = useState<"head" | "body" | "legs" | "feet">("body");

  return (
    <FloatingWindow title="Customize Outfit" width={360} onClose={onClose}>
      <div style={{ padding: 6 }}>
          <div style={{ fontSize: 10, color: "#ccc", marginBottom: 4 }}>Outfit:</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 4, marginBottom: 10, maxHeight: 130, overflowY: "auto" }}>
            {OUTFIT_PRESETS.map((o) => (
              <button
                key={o.id}
                className={`tibia-btn ${draft.id === o.id ? "active" : ""}`}
                style={{ fontSize: 10, padding: "4px 6px" }}
                onClick={() => setDraft((d) => ({ ...d, id: o.id }))}
              >
                {o.name}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
            {(["head", "body", "legs", "feet"] as const).map((p) => (
              <button
                key={p}
                className={`tibia-btn ${part === p ? "active" : ""}`}
                style={{ flex: 1, fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}
                onClick={() => setPart(p)}
              >
                <span style={{ width: 8, height: 8, background: draft[p], border: "1px solid #000", display: "inline-block" }} />
                {p.toUpperCase()}
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 4, marginBottom: 12 }}>
            {COLOR_SWATCHES.map((col) => (
              <button
                key={col}
                style={{
                  height: 20,
                  background: col,
                  border: draft[part] === col ? "2px solid #facc15" : "1px solid #111",
                  cursor: "pointer",
                }}
                onClick={() => setDraft((d) => ({ ...d, [part]: col }))}
              />
            ))}
          </div>

          <div style={{ display: "flex", gap: 6 }}>
            <button
              className="tibia-btn active"
              style={{ flex: 1 }}
              onClick={() => {
                onApply(draft);
                onClose();
              }}
            >
              OK
            </button>
            <button className="tibia-btn" style={{ flex: 1 }} onClick={onClose}>
              Cancel
            </button>
          </div>
      </div>
    </FloatingWindow>
  );
};

export const SkillsModal: React.FC<{
  char: Character;
  state: StatePacket;
  sessionStartMs: number;
  onClose: () => void;
}> = ({ char, state, sessionStartMs, onClose }) => {
  const elapsedHours = Math.max(1 / 3600, (Date.now() - sessionStartMs) / 3_600_000);
  const xpPerHour = Math.round(state.sessionXp / elapsedHours);
  const goldPerHour = Math.round(state.sessionGold / elapsedHours);
  const xpPct = Math.min(100, Math.round((char.experience / Math.max(1, state.xpNextLevel)) * 100));

  const ml = Math.max(1, Math.floor(char.level / 2) + (char.vocation === "Sorcerer" || char.vocation === "Druid" ? 8 : 2));
  const melee = 10 + char.level * 2;
  const shield = 10 + Math.floor(char.level * 1.8);
  const dist = 10 + Math.floor(char.level * (char.vocation === "Paladin" ? 2.2 : 1));
  const speed = 220 + (char.level - 1) * 2;

  const row = (label: string, val: string | number, barPct?: number, barCol = "#22c55e") => (
    <div style={{ marginBottom: 5 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10 }}>
        <span style={{ color: "#cbd5e1" }}>{label}</span>
        <b style={{ color: "#f8fafc" }}>{val}</b>
      </div>
      {barPct !== undefined && (
        <div className="bar-track" style={{ height: 5, marginTop: 2 }}>
          <div className="bar-fill" style={{ width: `${barPct}%`, background: barCol }} />
        </div>
      )}
    </div>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box tibia-bevel" style={{ width: 340 }} onClick={(e) => e.stopPropagation()}>
        <div className="tibia-window-title">
          <span>Skills & Analyser — {char.name}</span>
          <button className="tibia-btn" onClick={onClose}>X</button>
        </div>
        <div className="tibia-window-body" style={{ padding: 10 }}>
          {row("Level", `${char.level} (${char.vocation})`, xpPct, "#dc2626")}
          {row("Experience", `${char.experience.toLocaleString()} / ${state.xpNextLevel.toLocaleString()}`)}
          {row("Hit Points", `${char.hp} / ${char.maxHp}`)}
          {row("Mana", `${char.mp} / ${char.maxMp}`)}
          {row("Speed", speed)}
          {row("Stamina", "42:00 (150% XP)", 100, "#22c55e")}
          <hr style={{ borderColor: "#27272a", margin: "6px 0" }} />
          {row("Magic Level", ml, (char.level * 17) % 100, "#3b82f6")}
          {row("Melee Fighting", melee, (char.level * 23) % 100)}
          {row("Distance Fighting", dist, (char.level * 13) % 100)}
          {row("Shielding", shield, (char.level * 19) % 100)}
          <hr style={{ borderColor: "#27272a", margin: "6px 0" }} />
          {row("Session XP/h", `${xpPerHour.toLocaleString()} xp/h`)}
          {row("Session Gold/h", `${goldPerHour.toLocaleString()} gp/h`)}
          {row("Session Kills", state.sessionKills)}
        </div>
      </div>
    </div>
  );
};

export const OptionsModal: React.FC<{
  options: ClientOptions;
  onChange: (next: ClientOptions) => void;
  onClose: () => void;
}> = ({ options, onChange, onClose }) => {
  const toggle = (key: keyof ClientOptions, label: string, desc: string) => (
    <label
      key={key}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "6px 4px",
        borderBottom: "1px solid #27272a",
        cursor: "pointer",
        fontSize: 11,
      }}
    >
      <div>
        <div style={{ color: "#f4f4f5", fontWeight: 600 }}>{label}</div>
        <div style={{ color: "#9ca3af", fontSize: 9 }}>{desc}</div>
      </div>
      <input
        type="checkbox"
        className="bb-checkbox"
        checked={options[key]}
        onChange={(e) => onChange({ ...options, [key]: e.target.checked })}
      />
    </label>
  );

  return (
    <FloatingWindow title="Client Options" width={350} onClose={onClose}>
      <div style={{ padding: 6 }}>
        {toggle("dynamicLighting", "Dynamic Lighting", "Cavernas escuras (z ≥ 8) com luz de tochas e aura")}
        {toggle("nightMode", "Night Mode (Surface)", "Simula noite na superfície iluminada por postes e tochas")}
        {toggle("floorFading", "Smooth Floor Fading", "Fade suave de telhados ao entrar/sair de construções")}
        {toggle("healthCircle", "Health & Mana Circle", "Arcos de HP e Mana ao redor do personagem")}
        {toggle("showNames", "Show Names & HP Bars", "Exibe nomes e barras de vida sobre criaturas")}
        {toggle("chatOn", "Chat On (Disable WASD)", "Libera teclado para digitar no chat; desmarque para andar com WASD/QEZC")}
        <button className="tibia-btn active" style={{ marginTop: 10, width: "100%" }} onClick={onClose}>
          Close
        </button>
      </div>
    </FloatingWindow>
  );
};

export const DeathModal: React.FC<{
  killer: string;
  onRespawn: () => void;
}> = ({ killer, onRespawn }) => (
  <div className="modal-backdrop">
    <div className="bb-notif-box">
      <div className="bb-notif-icon">
        <img src="/assets/burnblade-ui/Part_9/Notification Window/swords_icon.png" alt="" />
      </div>
      <div style={{ fontFamily: "Georgia, serif", fontSize: 17, fontWeight: 800, color: "#ef4444", textShadow: "0 1px 3px #000" }}>
        You are dead.
      </div>
      <div style={{ fontSize: 11, color: "#e7dfd3", lineHeight: 1.45 }}>
        Alas! Brave adventurer, you have met a sad fate at the hands of <b style={{ color: "#fde68a" }}>{killer}</b>.
      </div>
      <button className="bb-btn primary" style={{ width: "100%", padding: "6px 0", marginTop: 4 }} onClick={onRespawn}>
        Respawn in Montag Temple
      </button>
    </div>
  </div>
);
