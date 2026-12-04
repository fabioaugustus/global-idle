import React from "react";
import { Character, SkillProgress } from "../types";
import { FloatingWindow } from "./FloatingWindow";

const FALLBACK: SkillProgress = { level: 10, percent: 0 };

function skill(char: Character, key: keyof NonNullable<Character["skills"]>): SkillProgress {
  return char.skills?.[key] ?? FALLBACK;
}

const ROWS: { key: keyof NonNullable<Character["skills"]>; label: string; color: string }[] = [
  { key: "magic", label: "Magic Level", color: "#60a5fa" },
  { key: "fist", label: "Fist Fighting", color: "#f8fafc" },
  { key: "club", label: "Club Fighting", color: "#f8fafc" },
  { key: "sword", label: "Sword Fighting", color: "#f8fafc" },
  { key: "axe", label: "Axe Fighting", color: "#f8fafc" },
  { key: "distance", label: "Distance Fighting", color: "#f8fafc" },
  { key: "shielding", label: "Shielding", color: "#f8fafc" },
  { key: "fishing", label: "Fishing", color: "#38bdf8" },
];

export const SkillsWindow: React.FC<{
  char: Character;
  xpNextLevel: number;
  onClose: () => void;
}> = ({ char, xpNextLevel, onClose }) => {
  const xpPct = Math.min(100, Math.round((char.experience / Math.max(1, xpNextLevel)) * 100));
  const hpPct = Math.min(100, Math.round((char.hp / Math.max(1, char.maxHp)) * 100));
  const mpPct = Math.min(100, Math.round((char.mp / Math.max(1, char.maxMp)) * 100));

  const bar = (label: string, value: string, pct: number, color: string) => (
    <div style={{ marginBottom: 5 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10 }}>
        <span style={{ color: "#cbd5e1" }}>{label}</span>
        <b style={{ color: "#f8fafc" }}>{value}</b>
      </div>
      <div className="bar-track" style={{ height: 5, marginTop: 2 }}>
        <div className="bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );

  return (
    <FloatingWindow
      windowId="skills"
      title={`Skills — ${char.name}`}
      width={330}
      initialX={28}
      initialY={190}
      onClose={onClose}
    >
      <div style={{ padding: 6 }}>
        <div className="tibia-inset" style={{ padding: 8, marginBottom: 8 }}>
          {bar("Level", `${char.level} (${char.vocation})`, xpPct, "#dc2626")}
          {bar("Experience", `${char.experience.toLocaleString()} / ${xpNextLevel.toLocaleString()}`, xpPct, "#dc2626")}
          {bar("Hit Points", `${char.hp} / ${char.maxHp}`, hpPct, "#22c55e")}
          {bar("Mana", `${char.mp} / ${char.maxMp}`, mpPct, "#3b82f6")}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 12px" }}>
          {ROWS.map((row) => {
            const sp = skill(char, row.key);
            return (
              <div key={row.key} style={{ marginBottom: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10 }}>
                  <span style={{ color: "#cbd5e1" }}>{row.label}</span>
                  <b style={{ color: row.color }}>{sp.level}</b>
                </div>
                <div className="bar-track" style={{ height: 5, marginTop: 2 }}>
                  <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, sp.percent))}%`, background: row.color }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </FloatingWindow>
  );
};
