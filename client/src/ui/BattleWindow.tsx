import React, { useMemo, useState } from "react";
import { EntityState, StatePacket } from "../types";
import { FloatingWindow } from "./FloatingWindow";

type Filter = "all" | "monster" | "player" | "npc";
type Sort = "distance" | "name" | "hp";

const KIND_COLOR: Record<EntityState["kind"], string> = {
  monster: "#fca5a5",
  player: "#86efac",
  npc: "#fde047",
};

export const BattleWindow: React.FC<{
  state: StatePacket;
  onSelectTarget: (id: string) => void;
  onClose: () => void;
}> = ({ state, onSelectTarget, onClose }) => {
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("distance");

  const me = state.entities.find((e) => e.id === `p-${state.character.id}`);

  const rows = useMemo(() => {
    return state.entities
      .filter((e) => e.id !== `p-${state.character.id}`)
      .filter((e) => filter === "all" || e.kind === filter)
      .map((e) => {
        const dist = me ? Math.max(Math.abs(e.x - me.x), Math.abs(e.y - me.y)) : 0;
        const pct = Math.max(0, Math.min(100, Math.round((e.hp / Math.max(1, e.maxHp)) * 100)));
        return { e, dist, pct };
      })
      .sort((a, b) => {
        if (sort === "name") return a.e.name.localeCompare(b.e.name);
        if (sort === "hp") return a.pct - b.pct;
        return a.dist - b.dist;
      });
  }, [state.entities, state.character.id, filter, sort, me]);

  const filterBtn = (id: Filter, label: string) => (
    <button
      key={id}
      className={`bb-btn ${filter === id ? "primary" : ""}`}
      style={{ flex: 1, padding: "2px 0", fontSize: 9 }}
      onClick={() => setFilter(id)}
    >
      {label}
    </button>
  );

  return (
    <FloatingWindow
      windowId="battle"
      title={`Battle (${rows.length})`}
      width={210}
      initialX={Math.max(20, window.innerWidth - 222)}
      initialY={200}
      onClose={onClose}
    >
      <div style={{ padding: 4, display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", gap: 3 }}>
          {filterBtn("all", "All")}
          {filterBtn("monster", "Mob")}
          {filterBtn("player", "Player")}
          {filterBtn("npc", "NPC")}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ fontSize: 9, color: "#a89984" }}>Sort</span>
          <select
            className="tibia-select"
            style={{ flex: 1, height: 22, fontSize: 10 }}
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
          >
            <option value="distance">Distance</option>
            <option value="name">Name</option>
            <option value="hp">Lowest HP</option>
          </select>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 300, overflowY: "auto" }}>
          {rows.length === 0 && (
            <div style={{ fontSize: 10, color: "#78716c", padding: 6, textAlign: "center" }}>No creatures nearby.</div>
          )}
          {rows.map(({ e, dist, pct }) => {
            const selected = state.targetId === e.id;
            return (
              <div
                key={e.id}
                onClick={() => onSelectTarget(e.id)}
                title={`${e.name} — click to target/untarget`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr auto",
                  gap: 4,
                  padding: "3px 5px",
                  borderRadius: 3,
                  cursor: "pointer",
                  background: selected ? "rgba(220, 38, 38, 0.35)" : "rgba(0,0,0,0.35)",
                  border: selected ? "1px solid #ef4444" : "1px solid #3f3226",
                }}
              >
                <span style={{ fontSize: 10, color: KIND_COLOR[e.kind], overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {e.name}
                </span>
                <span style={{ fontSize: 9, color: "#a89984" }}>{dist} sqm</span>
                {e.kind !== "npc" && (
                  <div className="bar-track" style={{ gridColumn: "1 / -1", height: 4 }}>
                    <div className="bar-fill" style={{ width: `${pct}%`, background: pct > 60 ? "#22c55e" : pct > 30 ? "#eab308" : "#ef4444" }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </FloatingWindow>
  );
};
