import React, { useEffect, useRef } from "react";
import { Application, Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import { ItemDef, MapFile, StatePacket } from "../types";
import { tibia14Assets } from "./Tibia14Assets";

const TILE_SIZE = 32;
const ZOOM = 2;
const STEP_MS = 220;

const TILE_CLIENT_IDS: Record<string, number> = {
  ".": 106,
  ",": 431,
  "#": 1030,
  "~": 4609,
  "P": 1949,
  "S": 431,
  "T": 431,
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
  z: number;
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

interface AnimatedTileRef {
  sprite: Sprite;
  cid: number;
  wx: number;
  wy: number;
}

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
  const heldKeysRef = useRef<string[]>([]);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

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

    const defaultZ = mapRef.current?.defaultZ ?? 7;
    const activeIds = new Set<string>();
    for (const ent of state.entities ?? []) {
      activeIds.add(ent.id);
      const entZ = ent.z ?? defaultZ;
      const prev = motionsRef.current.get(ent.id);
      if (!prev) {
        motionsRef.current.set(ent.id, {
          fromX: ent.x,
          fromY: ent.y,
          toX: ent.x,
          toY: ent.y,
          z: entZ,
          startMs: now,
          durationMs: STEP_MS,
          renderX: ent.x,
          renderY: ent.y,
          moving: false,
        });
      } else if (prev.z !== entZ) {
        // Instant snap on floor change (stairs/ladders/holes)
        prev.fromX = prev.toX = prev.renderX = ent.x;
        prev.fromY = prev.toY = prev.renderY = ent.y;
        prev.z = entZ;
        prev.moving = false;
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
          // Constant pixel velocity (no lurching or braking between consecutive steps)
          prev.durationMs = Math.max(80, Math.round(STEP_MS * Math.max(0.35, dist)));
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
    const DIR_KEYS = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"]);
    const deltaForKey = (k: string): [number, number] => {
      if (k === "w" || k === "arrowup") return [0, -1];
      if (k === "s" || k === "arrowdown") return [0, 1];
      if (k === "a" || k === "arrowleft") return [-1, 0];
      if (k === "d" || k === "arrowright") return [1, 0];
      return [0, 0];
    };

    const onDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
      const k = e.key.toLowerCase();
      if (!DIR_KEYS.has(k)) return;
      e.preventDefault();
      if (e.repeat) return;

      // Most recently pressed key always takes priority (instant corner turning along walls)
      const list = heldKeysRef.current.filter((x) => x !== k);
      list.push(k);
      heldKeysRef.current = list;

      const st = stateRef.current;
      const myMot = st ? motionsRef.current.get(`p-${st.character.id}`) : undefined;
      const now = performance.now();
      // If standing still (e.g. just bumped a wall), respond with 0ms delay!
      if (!myMot?.moving || now - lastMoveSentRef.current >= STEP_MS - 30) {
        const [dx, dy] = deltaForKey(k);
        if (dx !== 0 || dy !== 0) {
          lastMoveSentRef.current = now;
          onMoveRef.current(dx, dy);
        }
      }
    };

    const onUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      heldKeysRef.current = heldKeysRef.current.filter((x) => x !== k);
    };

    const onBlur = () => {
      heldKeysRef.current = [];
    };

    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    let destroyed = false;
    let initialized = false;
    const host = hostRef.current;
    if (!host) return;

    const app = new Application();
    const assetMgr = tibia14Assets;

    const init = async () => {
      await app.init({
        resizeTo: host,
        backgroundColor: 0x0b0b0b,
        antialias: false,
        roundPixels: true,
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

      // Camera container moved smoothly each frame — static tiles are NEVER recreated!
      const cameraContainer = new Container();
      worldRoot.addChild(cameraContainer);

      const groundLayer = new Container();
      const depthLayer = new Container();
      depthLayer.sortableChildren = true;
      const gBars = new Graphics();
      const gEffects = new Graphics();
      const labelLayer = new Container();
      const floatLayer = new Container();
      floatLayerRef.current = floatLayer;

      cameraContainer.addChild(groundLayer, depthLayer, gBars, gEffects, labelLayer, floatLayer);

      let builtMapRef: MapFile | null = null;
      let builtZRef = -999;
      let staticDepthSprites: Sprite[] = [];
      let animatedTiles: AnimatedTileRef[] = [];
      const entitySprites = new Map<string, Sprite>();
      const lootSprites = new Map<string, Sprite>();
      const labelCache = new Map<string, Text>();

      const rebuildStaticMap = (mf: MapFile, z: number) => {
        groundLayer.removeChildren().forEach((c) => c.destroy());
        for (const sp of staticDepthSprites) {
          depthLayer.removeChild(sp);
          sp.destroy();
        }
        staticDepthSprites = [];
        animatedTiles = [];

        const activeGrid = mf.floors ? mf.floors[String(z)] : mf.layers;

        for (let wy = 0; wy < mf.height; wy++) {
          for (let wx = 0; wx < mf.width; wx++) {
            const px = wx * TILE_SIZE;
            const py = wy * TILE_SIZE;
            const baseZ = (wy * 1000 + wx) * 20;

            if (activeGrid) {
              const stack = activeGrid[wy]?.[wx];
              if (!stack || stack.length === 0) continue;
              let elev = 0;
              for (let li = 0; li < stack.length; li++) {
                const cid = stack[li];
                const tex = assetMgr.getObjectTexture(cid, wx, wy, 0);
                if (!tex) continue;
                const meta = assetMgr.getObjectMeta(cid);
                const shiftX = meta?.shiftX ?? 0;
                const shiftY = meta?.shiftY ?? 0;

                const sp = new Sprite(tex);
                sp.x = px + TILE_SIZE - tex.width - shiftX - elev;
                sp.y = py + TILE_SIZE - tex.height - shiftY - elev;

                if (meta?.ground || meta?.clip) {
                  groundLayer.addChild(sp);
                } else {
                  if (meta?.top) {
                    sp.zIndex = baseZ + 16 + Math.min(li, 3);
                  } else if (meta?.bottom) {
                    sp.zIndex = baseZ + 1 + Math.min(li, 4);
                  } else {
                    sp.zIndex = baseZ + 6 + Math.min(li, 4);
                  }
                  depthLayer.addChild(sp);
                  staticDepthSprites.push(sp);
                }

                if (meta?.elevation) {
                  elev = Math.min(24, elev + meta.elevation);
                }

                // Track only genuinely animated objects (water, portals, fire)
                const tex1 = assetMgr.getObjectTexture(cid, wx, wy, 1);
                if (tex1 && tex1 !== tex) {
                  animatedTiles.push({ sprite: sp, cid, wx, wy });
                }
              }
            } else if (mf.tiles) {
              const ch = mf.tiles[wy]?.[wx] ?? "#";
              const cid = TILE_CLIENT_IDS[ch];
              if (!cid) continue;
              if (ch === "#" || ch === "P") {
                const underTex = assetMgr.getObjectTexture(431, wx, wy, 0);
                if (underTex) {
                  const bg = new Sprite(underTex);
                  bg.x = px;
                  bg.y = py;
                  groundLayer.addChild(bg);
                }
              }
              const tex = assetMgr.getObjectTexture(cid, wx, wy, 0);
              if (!tex) continue;
              const sp = new Sprite(tex);
              sp.x = px + TILE_SIZE - tex.width;
              sp.y = py + TILE_SIZE - tex.height;
              if (ch === "#") {
                sp.zIndex = baseZ + 2;
                depthLayer.addChild(sp);
                staticDepthSprites.push(sp);
              } else {
                groundLayer.addChild(sp);
              }
              if (ch === "~" || ch === "P") {
                animatedTiles.push({ sprite: sp, cid, wx, wy });
              }
            }
          }
        }
        builtMapRef = mf;
        builtZRef = z;
      };

      let lastWaterTick = -1;

      app.ticker.add(() => {
        const st = stateRef.current;
        const mf = mapRef.current;
        if (!st || !mf) return;

        const myId = `p-${st.character.id}`;
        const me = (st.entities ?? []).find((e) => e.id === myId);
        const curZ = me?.z ?? mf.defaultZ ?? 7;

        // Rebuild static map ONLY when map, floor Z, or door state changes
        if ((builtMapRef !== mf || builtZRef !== curZ) && assetMgr.ready) {
          rebuildStaticMap(mf, curZ);
        }

        const now = performance.now();
        const logicalW = app.screen.width / ZOOM;
        const logicalH = app.screen.height / ZOOM;
        const viewTilesX = logicalW / TILE_SIZE;
        const viewTilesY = logicalH / TILE_SIZE;

        // Smoothly interpolate all entities at 60 FPS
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

        const myMotion = motionsRef.current.get(myId);

        // 60fps-synchronized continuous stepping (zero 50ms interval jitter / rubber-banding)
        if (heldKeysRef.current.length > 0) {
          const remainingMs = myMotion?.moving
            ? myMotion.durationMs - (now - myMotion.startMs)
            : 0;
          if (remainingMs <= 20 && now - lastMoveSentRef.current >= STEP_MS - 20) {
            const topKey = heldKeysRef.current[heldKeysRef.current.length - 1];
            let dx = 0, dy = 0;
            if (topKey === "w" || topKey === "arrowup") dy = -1;
            else if (topKey === "s" || topKey === "arrowdown") dy = 1;
            else if (topKey === "a" || topKey === "arrowleft") dx = -1;
            else if (topKey === "d" || topKey === "arrowright") dx = 1;
            if (dx !== 0 || dy !== 0) {
              lastMoveSentRef.current = now;
              onMoveRef.current(dx, dy);
            }
          }
        }

        const camWorldX = myMotion ? myMotion.renderX : Math.floor(mf.width / 2);
        const camWorldY = myMotion ? myMotion.renderY : Math.floor(mf.height / 2);

        const sidebarTiles = 196 / (TILE_SIZE * ZOOM);
        const camOriginX = camWorldX - (viewTilesX - sidebarTiles) / 2;
        const camOriginY = camWorldY - viewTilesY / 2 + 1.0;
        camOriginRef.current = { x: camOriginX, y: camOriginY };

        // Pan the entire static map in 1 GPU transform — ZERO flickering!
        cameraContainer.x = -Math.round(camOriginX * TILE_SIZE);
        cameraContainer.y = -Math.round(camOriginY * TILE_SIZE);

        // Update only animated tiles (water/portals) every 450ms
        const waterAnimTick = Math.floor(now / 450);
        if (waterAnimTick !== lastWaterTick) {
          lastWaterTick = waterAnimTick;
          for (const at of animatedTiles) {
            const nextTex = assetMgr.getObjectTexture(at.cid, at.wx, at.wy, waterAnimTick);
            if (nextTex) at.sprite.texture = nextTex;
          }
        }

        // Update persistent ground loot sprites inside shared depthLayer
        const activeLoot = new Set<string>();
        for (const drop of st.loot ?? []) {
          activeLoot.add(drop.id);
          let sp = lootSprites.get(drop.id);
          if (!sp) {
            const def = itemsRef.current[String(drop.itemId)];
            const tex = def?.clientId ? assetMgr.getObjectTexture(def.clientId, drop.x, drop.y, 0) : null;
            if (tex) {
              sp = new Sprite(tex);
              sp.x = drop.x * TILE_SIZE + TILE_SIZE - tex.width;
              sp.y = drop.y * TILE_SIZE + TILE_SIZE - tex.height;
              sp.zIndex = (drop.y * 1000 + drop.x) * 20 + 5;
              depthLayer.addChild(sp);
              lootSprites.set(drop.id, sp);
            }
          }
        }
        for (const [id, sp] of lootSprites.entries()) {
          if (!activeLoot.has(id)) {
            depthLayer.removeChild(sp);
            sp.destroy();
            lootSprites.delete(id);
          }
        }

        // Update persistent entity sprites in shared 45° depthLayer + crisp 8-frame walking animation (~40ms/frame)
        gBars.clear();
        const walkAnimTick = Math.floor(now / 40);
        const visibleIds = new Set<string>();

        for (const ent of st.entities ?? []) {
          if ((ent.z ?? curZ) !== curZ) continue;
          visibleIds.add(ent.id);
          const mot = motionsRef.current.get(ent.id);
          const rx = mot ? mot.renderX : ent.x;
          const ry = mot ? mot.renderY : ent.y;
          const isMoving = mot ? mot.moving : false;

          const px = Math.round(rx * TILE_SIZE);
          const py = Math.round(ry * TILE_SIZE);

          if (st.targetId && ent.id === st.targetId) {
            gBars.rect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2).stroke({ color: 0xef4444, width: 2 });
          }

          const outfitTex = ent.outfitId
            ? assetMgr.getOutfitTexture(ent.outfitId, ent.dir, isMoving, walkAnimTick)
            : null;

          if (outfitTex) {
            let sp = entitySprites.get(ent.id);
            if (!sp) {
              sp = new Sprite(outfitTex);
              depthLayer.addChild(sp);
              entitySprites.set(ent.id, sp);
            } else if (sp.texture !== outfitTex) {
              sp.texture = outfitTex;
            }
            // Tibia 45° oblique creature displacement (-8px, -8px)
            sp.x = px + TILE_SIZE - outfitTex.width - 8;
            sp.y = py + TILE_SIZE - outfitTex.height - 8;
            sp.zIndex = (Math.round(ry) * 1000 + Math.round(rx)) * 20 + 12;
          }

          // HP bar above creature (shifted -8, -8 to match creature displacement)
          const pct = Math.max(0, Math.min(1, ent.hp / Math.max(1, ent.maxHp)));
          const barCol = pct > 0.6 ? 0x22c55e : pct > 0.3 ? 0xeab308 : 0xef4444;
          gBars.rect(px - 5, py - 13, 26, 4).fill(0x000000);
          gBars.rect(px - 4, py - 12, Math.round(24 * pct), 2).fill(barCol);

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
          label.x = px + 8;
          label.y = py - 14;
        }

        for (const [id, sp] of entitySprites.entries()) {
          if (!visibleIds.has(id)) {
            depthLayer.removeChild(sp);
            sp.destroy();
            entitySprites.delete(id);
          }
        }
        for (const [id, lbl] of labelCache.entries()) {
          if (!visibleIds.has(id)) {
            labelLayer.removeChild(lbl);
            lbl.destroy();
            labelCache.delete(id);
          }
        }

        // Tile Highlight + Magic Effects (in world coords inside cameraContainer)
        gEffects.clear();
        const hl = highlightRef.current;
        if (hl) {
          const age = now - hl.born;
          if (age > 1100) {
            highlightRef.current = null;
          } else {
            const alpha = Math.max(0, 1 - age / 1100);
            const pulse = 0.65 + 0.35 * Math.sin(now / 80);
            const hx = hl.x * TILE_SIZE;
            const hy = hl.y * TILE_SIZE;
            gEffects
              .rect(hx + 1, hy + 1, TILE_SIZE - 2, TILE_SIZE - 2)
              .stroke({ color: hl.color, width: 2, alpha: alpha * pulse });
            gEffects
              .rect(hx + 3, hy + 3, TILE_SIZE - 6, TILE_SIZE - 6)
              .fill({ color: hl.color, alpha: alpha * 0.14 });
          }
        }

        effectsRef.current = effectsRef.current.filter((ef) => now - ef.born < 450);
        for (const ef of effectsRef.current) {
          const progress = (now - ef.born) / 450;
          const px = ef.x * TILE_SIZE + 16;
          const py = ef.y * TILE_SIZE + 16;
          const col =
            ef.key === "heal" ? 0x38bdf8 :
            ef.key === "fire" ? 0xf97316 :
            ef.key === "exori" ? 0xfacc15 :
            ef.key === "levelup" ? 0xfef08a : 0xef4444;
          gEffects.circle(px, py, 6 + progress * 10).stroke({ color: col, width: 2, alpha: 1 - progress });
        }

        // Floating text (in world coords)
        const nextFloats: ActiveFloat[] = [];
        for (const ft of floatsRef.current) {
          const age = now - ft.born;
          if (age >= 950) {
            floatLayer.removeChild(ft.node);
            ft.node.destroy();
            continue;
          }
          const progress = age / 950;
          ft.node.x = ft.x * TILE_SIZE + 16;
          ft.node.y = ft.y * TILE_SIZE + 4 - progress * 22;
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
