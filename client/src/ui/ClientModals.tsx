import React, { useEffect, useRef, useState } from "react";
import { ClientOptions, OutfitSpec } from "../types";
import { FloatingWindow } from "./FloatingWindow";
import { outfitSpecToColors, tibia14Assets } from "../game/Tibia14Assets";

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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const tex = tibia14Assets.getOutfitTexture(draft.id, "south", false, 0, outfitSpecToColors(draft));
      if (!tex) {
        raf = requestAnimationFrame(draw);
        return;
      }
      const img = tex.source.resource as CanvasImageSource;
      const fw = tex.frame.width;
      const fh = tex.frame.height;
      const scale = Math.max(1, Math.min(3, Math.floor(canvas.width / fw)));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        tex.frame.x,
        tex.frame.y,
        fw,
        fh,
        (canvas.width - fw * scale) / 2,
        (canvas.height - fh * scale) / 2,
        fw * scale,
        fh * scale
      );
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [draft.id, draft.head, draft.body, draft.legs, draft.feet]);

  return (
    <FloatingWindow windowId="outfit" title="Customize Outfit" width={360} onClose={onClose}>
      <div style={{ padding: 6 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10 }}>
            <div
              style={{
                width: 132,
                height: 132,
                borderRadius: 6,
                background: "radial-gradient(circle at 50% 35%, #3a2f26, #0e0b09 78%)",
                border: "1px solid #594633",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <canvas ref={canvasRef} width={128} height={128} style={{ imageRendering: "pixelated" }} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 10, color: "#ccc", marginBottom: 4 }}>Outfit:</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 4, maxHeight: 130, overflowY: "auto" }}>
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
            </div>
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
    <FloatingWindow windowId="options" title="Client Options" width={350} onClose={onClose}>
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
