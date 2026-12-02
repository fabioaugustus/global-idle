import React, { useEffect, useRef, useState } from "react";
import { MapFile, StatePacket } from "../types";

interface Props {
  state: StatePacket;
  mapFile: MapFile | null;
}

export const Minimap: React.FC<Props> = ({ state, mapFile }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState<number>(3);

  const me = (state.entities ?? []).find((e) => e.id === `p-${state.character.id}`);
  const curZ = me?.z ?? mapFile?.defaultZ ?? 7;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mapFile) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#080808";
    ctx.fillRect(0, 0, w, h);

    const scale = zoom;
    const cx = me ? me.x : Math.floor(mapFile.width / 2);
    const cy = me ? me.y : Math.floor(mapFile.height / 2);
    const halfW = Math.floor(w / (2 * scale));
    const halfH = Math.floor(h / (2 * scale));
    const activeGrid = mapFile.floors ? mapFile.floors[String(curZ)] : mapFile.layers;

    for (let dy = -halfH; dy <= halfH; dy++) {
      for (let dx = -halfW; dx <= halfW; dx++) {
        const wx = cx + dx;
        const wy = cy + dy;
        if (wx < 0 || wy < 0 || wx >= mapFile.width || wy >= mapFile.height) continue;

        let col = "#2f7d32";
        if (activeGrid) {
          const stack = activeGrid[wy]?.[wx];
          if (!stack || stack.length === 0) {
            col = "#080808";
          } else if (stack.length >= 2) {
            col = "#9ca3af";
          } else {
            const g = stack[0];
            if (g === 106) col = "#2e8b3c";
            else if (g >= 4590 && g <= 4620) col = "#2563eb";
            else col = "#6b7280";
          }
        } else if (mapFile.tiles) {
          const ch = mapFile.tiles[wy]?.[wx] ?? "#";
          if (ch === "#") col = "#525252";
          else if (ch === ",") col = "#787878";
          else if (ch === "~") col = "#2563eb";
          else if (ch === "P") col = "#a855f7";
          else col = "#2e8b3c";
        }

        ctx.fillStyle = col;
        ctx.fillRect((dx + halfW) * scale, (dy + halfH) * scale, scale, scale);
      }
    }

    for (const ent of state.entities ?? []) {
      if (ent.kind !== "monster") continue;
      ctx.fillStyle = "#ef4444";
      ctx.fillRect((ent.x - cx + halfW) * scale, (ent.y - cy + halfH) * scale, scale, scale);
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(halfW * scale, halfH * scale, scale, scale);
  }, [state, mapFile, zoom, curZ]);

  return (
    <div className="minimap-row">
      <div className="tibia-inset minimap-box">
        <canvas
          ref={canvasRef}
          width={112}
          height={108}
          style={{ width: "100%", height: "100%", display: "block", imageRendering: "pixelated" }}
        />
      </div>
      <div className="minimap-controls">
        <img
          src="/assets/tibia14-ui/images/automap-rose-idle.png"
          alt="Compass"
          style={{ width: 42, height: 42, imageRendering: "pixelated" }}
        />
        <div style={{ display: "flex", gap: 2 }}>
          <button
            className="tibia-btn"
            style={{ width: 20, height: 20, padding: 0, fontSize: 11 }}
            title="Zoom Out"
            onClick={() => setZoom((z) => Math.max(2, z - 1))}
          >
            −
          </button>
          <button
            className="tibia-btn"
            style={{ width: 20, height: 20, padding: 0, fontSize: 11 }}
            title="Zoom In"
            onClick={() => setZoom((z) => Math.min(6, z + 1))}
          >
            +
          </button>
        </div>
        <div className="tibia-inset" style={{ fontSize: 8, textAlign: "center", padding: "2px 0", width: "100%", color: "#ccc" }}>
          z: {curZ}
        </div>
      </div>
    </div>
  );
};
