import React, { useEffect, useRef } from "react";
import { Application, Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import { ItemDef, MapFile, StatePacket } from "../types";
import { tibia14Assets } from "./Tibia14Assets";

const TILE_SIZE = 32;
const ZOOM = 1.5;
const STEP_MS = 220;

const TILE_CLIENT_IDS: Record<string, number> = {
  ".": 106,  // Grass
  ",": 431,  // Gray stone floor
  "#": 1030, // Stone wall
  "~": 4609, // Animated water
  "P": 1949, // Animated magic portal
  "S": 431,  // Shop floor
  "T": 431,  // Temple floor
};

interface Props {
  state: StatePacket | null;
  mapFile: MapFile | null;
  items: Record<string, ItemDef>;
  onMove: (dx: number, dy: number) => void;
  onMoveTo: (x: number, y: number) => void;
  onUseTile: (x: number, y: number) => void;
}

interface VisualMotion {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startMs: number;
  durationMs: number;
  renderX: number;
  renderY: number;
  moving: boolean;
}

interface ActiveFloat {
  x: number;
  y: number;
  text: string;
  color: string;
  born: number;
  node: Text;
}

interface ActiveEffect {
  x: number;
  y: number;
  key: string;
  born: number;
}

interface TileHighlight {
  x: number;
  y: number;
  color: number;
  born: number;
}

const SPRITE_COLORS: Record<string, number> = {
  player: 0x3b82f6,
  rat: 0x8d6e63,
  cave_rat: 0x5d4037,
  rotworm: 0xa16207,
  carrion_worm: 0x713f12,
  dragon_hatchling: 0x22c55e,
  dragon: 0x15803d,
  gold: 0xfacc15,
};

export const GameViewport: React.FC<Props> = ({ state, mapFile, items, onMove, onMoveTo, onUseTile }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<StatePacket | null>(state);
  const mapRef = useRef<MapFile | null>(mapFile);
  const itemsRef = useRef<Record<string, ItemDef>>(items);
  const motionsRef = useRef<Map<string, VisualMotion>>(new Map());
  const zoneRef = useRef<string>("");
  const camOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const highlightRef = useRef<TileHighlight | null>(null);
  const floatsRef = useRef<ActiveFloat[]>([]);
  const effectsRef = useRef<ActiveEffect[]>([]);
  const floatLayerRef = useRef<Container | null>(null);
  const lastMoveSentRef = useRef<number>(0);

  stateRef.current = state;
  mapRef.current = mapFile;
  itemsRef.current = items;

  useEffect(() => {
    if (!state) return;
    const now = performance.now();

    if (zoneRef.current !== state.zoneId) {
      zoneRef.current = state.zoneId;
      motionsRef.current.clear();
      highlightRef.current = null;
    }

    const activeIds = new Set<string>();
    for (const ent of state.entities ?? []) {
      activeIds.add(ent.id);
      const prev = motionsRef.current.get(ent.id);
      if (!prev) {
        motionsRef.current.set(ent.id, {
          fromX: ent.x,
          fromY: ent.y,
          toX: ent.x,
          toY: ent.y,
          startMs: now,
          durationMs: STEP_MS,
          renderX: ent.x,
          renderY: ent.y,
          moving: false,
        });
      } else if (prev.toX !== ent.x || prev.toY !== ent.y) {
        const dist = Math.hypot(ent.x - prev.renderX, ent.y - prev.renderY);
        if (dist > 3) {
          prev.fromX = prev.toX = prev.renderX = ent.x;
          prev.fromY = prev.toY = prev.renderY = ent.y;
          prev.moving = false;
        } else {
          prev.fromX = prev.renderX;
          prev.fromY = prev.renderY;
          prev.toX = ent.x;
          prev.toY = ent.y;
          prev.startMs = now;
          prev.durationMs = STEP_MS;
          prev.moving = true;
        }
      }
    }
    for (const id of motionsRef.current.keys()) {
      if (!activeIds.has(id)) motionsRef.current.delete(id);
    }

    if (state.floatingTexts && floatLayerRef.current) {
      for (const ft of state.floatingTexts) {
        const node = new Text({
          text: ft.text,
          style: new TextStyle({
            fontFamily: "Verdana",
            fontSize: 10,
            fontWeight: "bold",
            fill: ft.color,
            stroke: { color: "#000000", width: 2.5 },
          }),
        });
        node.anchor.set(0.5, 0.5);
        floatLayerRef.current.addChild(node);
        floatsRef.current.push({ ...ft, born: now, node });
      }
    }
    if (state.effects) {
      for (const ef of state.effects) {
        effectsRef.current.push({ x: ef.x, y: ef.y, key: ef.effectKey, born: now });
      }
    }
  }, [state]);

  useEffect(() => {
    const held = new Set<string>();
    const onDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        held.add(k);
        const now = performance.now();
        if (now - lastMoveSentRef.current >= STEP_MS - 30) {
          triggerDir();
        }
      }
    };
    const onUp = (e: KeyboardEvent) => held.delete(e.key.toLowerCase());
    const triggerDir = () => {
      let dx = 0, dy = 0;
      if (held.has("w") || held.has("arrowup")) dy = -1;
      else if (held.has("s") || held.has("arrowdown")) dy = 1;
      else if (held.has("a") || held.has("arrowleft")) dx = -1;
      else if (held.has("d") || held.has("arrowright")) dx = 1;
      if (dx !== 0 || dy !== 0) {
        lastMoveSentRef.current = performance.now();
        onMove(dx, dy);
      }
    };
    const interval = window.setInterval(() => {
      if (held.size > 0 && performance.now() - lastMoveSentRef.current >= STEP_MS - 20) {
        triggerDir();
      }
    }, 50);

    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [onMove]);

  useEffect(() => {
    let destroyed = false;
    let initialized = false;
    const host = hostRef.current;
    if (!host) return;

    const app = new Application();
    const assetMgr = tibia14Assets;
    assetMgr.init().catch(() => {});

    const init = async () => {
      await app.init({
        resizeTo: host,
        backgroundColor: 0x0b0b0b,
        antialias: false,
        resolution: 1,
      });
      initialized = true;

      if (destroyed || !hostRef.current) {
        app.destroy(true);
        return;
      }
      hostRef.current.innerHTML = "";
      hostRef.current.appendChild(app.canvas);
      app.canvas.style.display = "block";
      app.canvas.style.imageRendering = "pixelated";

      const worldRoot = new Container();
      worldRoot.scale.set(ZOOM);
      app.stage.addChild(worldRoot);

      const tileLayer = new Container();
      const gFallback = new Graphics();
      const spriteLayer = new Container();
      const gBars = new Graphics();
      const gEffects = new Graphics();
      const labelLayer = new Container();
      const floatLayer = new Container();
      floatLayerRef.current = floatLayer;
      worldRoot.addChild(tileLayer, gFallback, spriteLayer, gBars, gEffects, labelLayer, floatLayer);

      const labelCache = new Map<string, Text>();

      app.ticker.add(() => {
        const st = stateRef.current;
        const mf = mapRef.current;
        if (!st || !mf) return;

        const now = performance.now();
        const logicalW = app.screen.width / ZOOM;
        const logicalH = app.screen.height / ZOOM;
        // Offset camera slightly left to account for floating right sidebar
        const viewTilesX = logicalW / TILE_SIZE;
        const viewTilesY = logicalH / TILE_SIZE;

        for (const m of motionsRef.current.values()) {
          if (m.moving) {
            const t = Math.min(1, (now - m.startMs) / m.durationMs);
            m.renderX = m.fromX + (m.toX - m.fromX) * t;
            m.renderY = m.fromY + (m.toY - m.fromY) * t;
            if (t >= 1) {
              m.renderX = m.toX;
              m.renderY = m.toY;
              m.moving = false;
            }
          }
        }

        const myId = `p-${st.character.id}`;
        const myMotion = motionsRef.current.get(myId);
        const camWorldX = myMotion ? myMotion.renderX : Math.floor(mf.width / 2);
        const camWorldY = myMotion ? myMotion.renderY : Math.floor(mf.height / 2);

        const sidebarTiles = 196 / (TILE_SIZE * ZOOM);
        const camOriginX = camWorldX - (viewTilesX - sidebarTiles) / 2;
        const camOriginY = camWorldY - viewTilesY / 2 + 1.0;
        camOriginRef.current = { x: camOriginX, y: camOriginY };

        const startTileX = Math.floor(camOriginX) - 1;
        const startTileY = Math.floor(camOriginY) - 1;
        const endTileX = Math.ceil(camOriginX + viewTilesX) + 1;
        const endTileY = Math.ceil(camOriginY + viewTilesY) + 1;

        tileLayer.removeChildren();
        spriteLayer.removeChildren();
        gFallback.clear();
        gBars.clear();

        const waterAnimTick = Math.floor(now / 220);
        const walkAnimTick = Math.floor(now / 110);

        // 1. Tiles (multi-layer OTBM Client IDs OR ASCII maps)
        for (let wy = startTileY; wy <= endTileY; wy++) {
          for (let wx = startTileX; wx <= endTileX; wx++) {
            const px = Math.round((wx - camOriginX) * TILE_SIZE);
            const py = Math.round((wy - camOriginY) * TILE_SIZE);

            if (mf.layers && wy >= 0 && wy < mf.height && wx >= 0 && wx < mf.width) {
              const stack = mf.layers[wy]?.[wx];
              if (stack && stack.length > 0) {
                for (let li = 0; li < stack.length; li++) {
                  const cid = stack[li];
                  const tex = assetMgr.getObjectTexture(cid, wx, wy, waterAnimTick);
                  if (tex) {
                    const sp = new Sprite(tex);
                    sp.x = px + TILE_SIZE - tex.width;
                    sp.y = py + TILE_SIZE - tex.height;
                    tileLayer.addChild(sp);
                  }
                }
              } else {
                gFallback.rect(px, py, TILE_SIZE, TILE_SIZE).fill(0x0b0b0b);
              }
              continue;
            }

            if (wy < 0 || wy >= mf.height || wx < 0 || wx >= mf.width) {
              continue;
            }

            const ch = mf.tiles?.[wy]?.[wx] ?? "#";
            const clientId = TILE_CLIENT_IDS[ch];
            const tex = clientId ? assetMgr.getObjectTexture(clientId, wx, wy, waterAnimTick) : null;

            if (tex) {
              if (ch === "#" || ch === "P") {
                const underTex = assetMgr.getObjectTexture(431, wx, wy, waterAnimTick);
                if (underTex) {
                  const bg = new Sprite(underTex);
                  bg.x = px;
                  bg.y = py;
                  tileLayer.addChild(bg);
                }
              }
              const sp = new Sprite(tex);
              sp.x = px + TILE_SIZE - tex.width;
              sp.y = py + TILE_SIZE - tex.height;
              tileLayer.addChild(sp);
            } else {
              let color = 0x2b4d2b;
              if (ch === ",") color = 0x4b4b4b;
              else if (ch === "#") color = 0x262626;
              else if (ch === "~") color = 0x1e40af;
              else if (ch === "P") color = 0x7e22ce;
              gFallback.rect(px, py, TILE_SIZE, TILE_SIZE).fill(color);
            }
          }
        }

        // 2. Ground loot
        if (st.loot) {
          for (const drop of st.loot) {
            const px = Math.round((drop.x - camOriginX) * TILE_SIZE);
            const py = Math.round((drop.y - camOriginY) * TILE_SIZE);
            if (px < -64 || py < -64 || px > logicalW + 64 || py > logicalH + 64) continue;
            const def = itemsRef.current[String(drop.itemId)];
            const tex = def?.clientId ? assetMgr.getObjectTexture(def.clientId, drop.x, drop.y) : null;
            if (tex) {
              const sp = new Sprite(tex);
              sp.x = px + TILE_SIZE - tex.width;
              sp.y = py + TILE_SIZE - tex.height;
              spriteLayer.addChild(sp);
            } else {
              gFallback.circle(px + 16, py + 18, 5).fill(SPRITE_COLORS[drop.spriteKey] ?? 0xfacc15);
            }
          }
        }

        // 3. Entities
        const visibleIds = new Set<string>();
        const sortedEntities = [...(st.entities ?? [])].sort((a, b) => {
          const ma = motionsRef.current.get(a.id);
          const mb = motionsRef.current.get(b.id);
          const ay = ma ? ma.renderY : a.y;
          const by = mb ? mb.renderY : b.y;
          return ay - by || a.x - b.x;
        });

        for (const ent of sortedEntities) {
          visibleIds.add(ent.id);
          const mot = motionsRef.current.get(ent.id);
          const rx = mot ? mot.renderX : ent.x;
          const ry = mot ? mot.renderY : ent.y;
          const isMoving = mot ? mot.moving : false;

          const px = Math.round((rx - camOriginX) * TILE_SIZE);
          const py = Math.round((ry - camOriginY) * TILE_SIZE);
          if (px < -64 || py < -64 || px > logicalW + 64 || py > logicalH + 64) continue;

          if (st.targetId && ent.id === st.targetId) {
            gBars.rect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2).stroke({ color: 0xef4444, width: 2 });
          }

          const outfitTex = ent.outfitId
            ? assetMgr.getOutfitTexture(ent.outfitId, ent.dir, isMoving, walkAnimTick)
            : null;

          if (outfitTex) {
            const sp = new Sprite(outfitTex);
            sp.x = px + TILE_SIZE - outfitTex.width;
            sp.y = py + TILE_SIZE - outfitTex.height;
            spriteLayer.addChild(sp);
          } else {
            const bodyColor = SPRITE_COLORS[ent.spriteKey] ?? 0x94a3b8;
            gFallback.roundRect(px + 6, py + 9, 20, 17, 4).fill(bodyColor).stroke({ color: 0x111111, width: 1 });
          }

          const pct = Math.max(0, Math.min(1, ent.hp / Math.max(1, ent.maxHp)));
          const barCol = pct > 0.6 ? 0x22c55e : pct > 0.3 ? 0xeab308 : 0xef4444;
          gBars.rect(px + 3, py - 5, 26, 4).fill(0x000000);
          gBars.rect(px + 4, py - 4, Math.round(24 * pct), 2).fill(barCol);

          let label = labelCache.get(ent.id);
          if (!label) {
            label = new Text({
              text: ent.name,
              style: new TextStyle({
                fontFamily: "Verdana",
                fontSize: 9,
                fontWeight: "bold",
                fill: ent.kind === "player" ? "#86efac" : "#fca5a5",
                stroke: { color: "#000000", width: 2 },
              }),
            });
            label.anchor.set(0.5, 1);
            labelLayer.addChild(label);
            labelCache.set(ent.id, label);
          }
          label.x = px + 16;
          label.y = py - 6;
        }

        for (const [id, lbl] of labelCache.entries()) {
          if (!visibleIds.has(id)) {
            labelLayer.removeChild(lbl);
            lbl.destroy();
            labelCache.delete(id);
          }
        }

        // 4. Tile Highlight (glowing cyan/gold square on clicked SQM)
        gEffects.clear();
        const hl = highlightRef.current;
        if (hl) {
          const age = now - hl.born;
          if (age > 1100) {
            highlightRef.current = null;
          } else {
            const alpha = Math.max(0, 1 - age / 1100);
            const pulse = 0.65 + 0.35 * Math.sin(now / 80);
            const hx = Math.round((hl.x - camOriginX) * TILE_SIZE);
            const hy = Math.round((hl.y - camOriginY) * TILE_SIZE);
            gEffects
              .rect(hx + 1, hy + 1, TILE_SIZE - 2, TILE_SIZE - 2)
              .stroke({ color: hl.color, width: 2, alpha: alpha * pulse });
            gEffects
              .rect(hx + 3, hy + 3, TILE_SIZE - 6, TILE_SIZE - 6)
              .fill({ color: hl.color, alpha: alpha * 0.14 });
          }
        }

        // 5. Visual magic effects
        effectsRef.current = effectsRef.current.filter((ef) => now - ef.born < 450);
        for (const ef of effectsRef.current) {
          const progress = (now - ef.born) / 450;
          const px = Math.round((ef.x - camOriginX) * TILE_SIZE) + 16;
          const py = Math.round((ef.y - camOriginY) * TILE_SIZE) + 16;
          const col =
            ef.key === "heal" ? 0x38bdf8 :
            ef.key === "fire" ? 0xf97316 :
            ef.key === "exori" ? 0xfacc15 :
            ef.key === "levelup" ? 0xfef08a : 0xef4444;
          gEffects.circle(px, py, 6 + progress * 10).stroke({ color: col, width: 2, alpha: 1 - progress });
        }

        // 6. Floating text
        const nextFloats: ActiveFloat[] = [];
        for (const ft of floatsRef.current) {
          const age = now - ft.born;
          if (age >= 950) {
            floatLayer.removeChild(ft.node);
            ft.node.destroy();
            continue;
          }
          const progress = age / 950;
          ft.node.x = Math.round((ft.x - camOriginX) * TILE_SIZE) + 16;
          ft.node.y = Math.round((ft.y - camOriginY) * TILE_SIZE) + 4 - progress * 22;
          ft.node.alpha = 1 - progress * 0.8;
          nextFloats.push(ft);
        }
        floatsRef.current = nextFloats;
      });
    };

    init();
    return () => {
      destroyed = true;
      floatLayerRef.current = null;
      if (initialized) {
        app.destroy(true);
      }
    };
  }, []);

  const getTileFromPointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const canvas = hostRef.current?.querySelector("canvas");
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) / ZOOM;
    const cy = (e.clientY - rect.top) / ZOOM;
    const wx = Math.floor(camOriginRef.current.x + cx / TILE_SIZE);
    const wy = Math.floor(camOriginRef.current.y + cy / TILE_SIZE);
    return { wx, wy };
  };

  return (
    <div
      ref={hostRef}
      className="full-viewport-canvas"
      onClick={(e) => {
        const pos = getTileFromPointer(e);
        if (pos) {
          highlightRef.current = { x: pos.wx, y: pos.wy, color: 0x38bdf8, born: performance.now() };
          onMoveTo(pos.wx, pos.wy);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const pos = getTileFromPointer(e);
        if (pos) {
          highlightRef.current = { x: pos.wx, y: pos.wy, color: 0xfacc15, born: performance.now() };
          onUseTile(pos.wx, pos.wy);
        }
      }}
    />
  );
};
