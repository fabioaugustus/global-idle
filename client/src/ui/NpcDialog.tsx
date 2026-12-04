import React from "react";
import { NpcDef } from "../types";
import { FloatingWindow } from "./FloatingWindow";

export const NpcDialog: React.FC<{
  npc: NpcDef;
  text: string;
  onTrade: () => void;
  onClose: () => void;
}> = ({ npc, text, onTrade, onClose }) => (
  <FloatingWindow
    windowId="npc"
    title={npc.name}
    width={380}
    initialX={Math.max(20, Math.round((window.innerWidth - 380) / 2))}
    initialY={Math.round(window.innerHeight * 0.28)}
    onClose={onClose}
  >
    <div style={{ padding: 6, display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="tibia-inset" style={{ padding: 10, fontSize: 11, lineHeight: 1.5, color: "#e7dfd3" }}>
        <b style={{ color: "#f3d082" }}>{npc.name}:</b> {text}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {npc.shopId && (
          <button className="bb-btn primary" style={{ flex: 1 }} onClick={onTrade}>
            Trade
          </button>
        )}
        <button className="bb-btn" style={{ flex: 1 }} onClick={onClose}>
          Bye
        </button>
      </div>
      <div style={{ fontSize: 9, color: "#a89984" }}>
        Tip: you can also say "hi", "trade" or "bye" in the chat.
      </div>
    </div>
  </FloatingWindow>
);
