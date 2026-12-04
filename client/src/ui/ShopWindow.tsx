import React, { useMemo, useState } from "react";
import { Character, Datapack, ShopDef } from "../types";
import { FloatingWindow } from "./FloatingWindow";
import { ItemSprite } from "./ItemSprite";

export const ShopWindow: React.FC<{
  shop: ShopDef | null;
  shopName: string;
  datapack: Datapack;
  character: Character;
  onBuy: (itemId: number, count: number) => void;
  onSell: (itemId: number, count: number) => void;
  onClose: () => void;
}> = ({ shop, shopName, datapack, character, onBuy, onSell, onClose }) => {
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [qty, setQty] = useState<Record<number, number>>({});

  const getQty = (itemId: number) => Math.max(1, qty[itemId] ?? 1);
  const setItemQty = (itemId: number, value: number) => {
    setQty((prev) => ({ ...prev, [itemId]: Math.max(1, Math.min(100, value || 1)) }));
  };

  const buyItems = useMemo(() => {
    if (!shop) return [];
    return shop.buy
      .map((id) => datapack.items[String(id)])
      .filter((it) => !!it && (it.price ?? 0) > 0);
  }, [shop, datapack.items]);

  const sellItems = useMemo(() => {
    if (!shop) return [];
    const wanted = new Set(shop.sell);
    return character.backpack
      .filter((st) => wanted.has(st.itemId))
      .map((st) => ({ stack: st, def: datapack.items[String(st.itemId)] }))
      .filter((row) => !!row.def && (row.def.sellValue ?? 0) > 0);
  }, [shop, character.backpack, datapack.items]);

  const statLine = (it: Datapack["items"][string]) =>
    it.attack ? `Atk ${it.attack}` :
    it.defense ? `Def ${it.defense}` :
    it.armor ? `Arm ${it.armor}` :
    it.healHp ? `+${it.healHp} HP` :
    it.healMp ? `+${it.healMp} MP` :
    it.type;

  return (
    <FloatingWindow
      windowId="shop"
      title={shop ? `${shopName} — ${character.gold.toLocaleString()} gp` : "Shop"}
      width={430}
      initialX={Math.max(20, Math.round(window.innerWidth * 0.16))}
      initialY={100}
      onClose={onClose}
    >
      <div style={{ padding: 4, display: "flex", flexDirection: "column", gap: 6 }}>
        {!shop ? (
          <div className="tibia-inset" style={{ padding: 12, fontSize: 11, color: "#e7dfd3", lineHeight: 1.5 }}>
            You are not trading with a merchant. Walk near a merchant and say <b>hi</b>, or click the merchant to open the dialogue.
          </div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 4 }}>
              <button className={`bb-btn ${tab === "buy" ? "primary" : ""}`} style={{ flex: 1 }} onClick={() => setTab("buy")}>
                Buy
              </button>
              <button className={`bb-btn ${tab === "sell" ? "primary" : ""}`} style={{ flex: 1 }} onClick={() => setTab("sell")}>
                Sell
              </button>
            </div>

            {tab === "buy" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: "58vh", overflowY: "auto" }}>
                {buyItems.map((it) => {
                  const count = getQty(it.id);
                  const total = (it.price ?? 0) * count;
                  return (
                    <div key={it.id} className="tibia-inset" style={{ padding: "5px 8px", display: "flex", alignItems: "center", gap: 6 }}>
                      <ItemSprite clientId={it.clientId} size={24} alt={it.name} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: "#f8fafc", fontSize: 11 }}>{it.name}</div>
                        <div style={{ fontSize: 9, color: "#a89984" }}>{statLine(it)}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                        <button className="bb-btn" style={{ padding: "0 5px" }} onClick={() => setItemQty(it.id, count - 1)}>−</button>
                        <input
                          className="tibia-input"
                          style={{ width: 38, height: 22, textAlign: "center" }}
                          type="number"
                          min={1}
                          max={100}
                          value={count}
                          onChange={(e) => setItemQty(it.id, Number(e.target.value))}
                        />
                        <button className="bb-btn" style={{ padding: "0 5px" }} onClick={() => setItemQty(it.id, count + 1)}>+</button>
                      </div>
                      <div style={{ width: 78, textAlign: "right" }}>
                        <div style={{ color: "#f0d040", fontSize: 10 }}>{total} gp</div>
                        <button
                          className="bb-btn primary"
                          style={{ padding: "2px 7px", fontSize: 9 }}
                          disabled={character.gold < total}
                          onClick={() => onBuy(it.id, count)}
                        >
                          Buy
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {tab === "sell" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: "58vh", overflowY: "auto" }}>
                {sellItems.length === 0 && (
                  <div style={{ fontSize: 10, color: "#78716c", padding: 8, textAlign: "center" }}>
                    No sellable items in your backpack.
                  </div>
                )}
                {sellItems.map(({ stack, def }) => {
                  const count = Math.min(getQty(stack.itemId), stack.count);
                  const total = (def.sellValue ?? 0) * count;
                  return (
                    <div key={stack.itemId} className="tibia-inset" style={{ padding: "5px 8px", display: "flex", alignItems: "center", gap: 6 }}>
                      <ItemSprite clientId={def.clientId} size={24} alt={def.name} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: "#f8fafc", fontSize: 11 }}>
                          {def.name} <span style={{ color: "#a89984", fontSize: 9 }}>(x{stack.count})</span>
                        </div>
                        <div style={{ fontSize: 9, color: "#a89984" }}>{def.sellValue} gp each</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                        <button className="bb-btn" style={{ padding: "0 5px" }} onClick={() => setItemQty(stack.itemId, count - 1)}>−</button>
                        <input
                          className="tibia-input"
                          style={{ width: 38, height: 22, textAlign: "center" }}
                          type="number"
                          min={1}
                          max={stack.count}
                          value={count}
                          onChange={(e) => setItemQty(stack.itemId, Number(e.target.value))}
                        />
                        <button className="bb-btn" style={{ padding: "0 5px" }} onClick={() => setItemQty(stack.itemId, count + 1)}>+</button>
                      </div>
                      <div style={{ width: 78, textAlign: "right" }}>
                        <div style={{ color: "#86efac", fontSize: 10 }}>{total} gp</div>
                        <button
                          className="bb-btn"
                          style={{ padding: "2px 7px", fontSize: 9 }}
                          onClick={() => onSell(stack.itemId, count)}
                        >
                          Sell
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </FloatingWindow>
  );
};
