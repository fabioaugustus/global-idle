import React, { useEffect, useRef } from "react";
import { Application, Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import { ClientOptions, ItemDef, MapFile, StatePacket } from "../types";
import { outfitSpecToColors, tibia14Assets } from "./Tibia14Assets";

const TILE_SIZE = 32;
const ZOOM = 2;
// Text is rasterized at the final on-screen scale so the ZOOM upscale doesn't blow up the glyphs.
const TEXT_RESOLUTION = ZOOM * Math.max(1, Math.ceil(window.devicePixelRatio || 1));
const STEP_MS = 220;

const DIR_KEYS = new Set([
  "w", "a", "s", "d",
  "q", "e", "z", "c",
  "arrowup", "arrowdown", "arrowleft", "arrowright",
]);

function deltaForKey(k: string): [number, number] {
  switch (k) {
    case "w":
    case "arrowup":
      return [0, -1];
    case "s":
    case "arrowdown":
      return [0, 1];
    case "a":
    case "arrowleft":
      return [-1, 0];
    case "d":
    case "arrowright":
      return [1, 0];
    case "q":
      return [-1, -1];
    case "e":
      return [1, -1];
    case "z":
      return [-1, 1];
    case "c":
      return [1, 1];
    default:
      return [0, 0];
  }
}

const TILE_CLIENT_IDS: Record<string, number> = {
  ".": 106,
  ",": 431,
  "#": 1030,
  "~": 4609,
  "P": 1949,
  "S": 431,
  "T": 431,
};

export interface TileUpdate {
  mapId: string;
  x: number;
  y: number;
  z: number;
  layers: number[];
  seq: number;
}

interface Props {
  state: StatePacket | null;
  mapFile: MapFile | null;
  items: Record<string, ItemDef>;
  options: ClientOptions;
  tileUpdate?: TileUpdate | null;
  externalWalkTarget?: { x: number; y: number; seq: number } | null;
  onMove: (dx: number, dy: number) => void;
  onTurn: (dx: number, dy: number) => void;
  onMoveTo: (x: number, y: number) => void;
  onUseTile: (x: number, y: number) => void;
  onLookTile: (x: number, y: number) => void;
  onRotateTile: (x: number, y: number) => void;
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
  sprite?: Sprite;
}

const EFFECT_KEY_TO_ID: Record<string, number> = {
  blood: 1,
  poff: 3,
  exori: 7,
  teleport: 11,
  heal: 13,
  fire: 16,
  levelup: 30,
};

// Mirrors OTClient's MapView::calcFirstVisibleFloor / calcLastVisibleFloor
function calcVisibleFloors(mf: MapFile, curZ: number, tileX: number, tileY: number): { firstZ: number; lastZ: number } {
  if (!mf.floors) return { firstZ: curZ, lastZ: curZ };
  const avail = Object.keys(mf.floors).map(Number).filter((n) => !Number.isNaN(n));
  if (avail.length === 0) return { firstZ: curZ, lastZ: curZ };
  const minAvail = Math.min(...avail);
  const maxAvail = Math.max(...avail);

  // Last (lowest) visible floor: sea level (7) when above ground, or curZ + 2 underground
  const lastZ = curZ <= 7 ? Math.min(7, maxAvail) : Math.min(curZ + 2, maxAvail);

  // First (highest) visible floor: hide roofs above player if any tile in 3x3 physically or geometrically above has ground
  let firstZ = curZ <= 7 ? minAvail : Math.max(8, curZ - 2);
  const hasRoofAt = (z: number, x: number, y: number): boolean => {
    const stack = mf.floors?.[String(z)]?.[y]?.[x];
    if (!stack || stack.length === 0) return false;
    for (const cid of stack) {
      const meta = tibia14Assets.getObjectMeta(cid);
      if (meta?.ground) return true;
    }
    return false;
  };

  for (let ix = -1; ix <= 1 && firstZ < curZ; ix++) {
    for (let iy = -1; iy <= 1 && firstZ < curZ; iy++) {
      // Check center tile and cardinal neighbors (like OTClient's isLookPossible)
      if (ix !== 0 && iy !== 0) continue;
      for (let dz = 1; curZ - dz >= firstZ; dz++) {
        const uz = curZ - dz;
        // Physically above (x, y, z-dz) OR geometrically above coveredUp (x+dz, y+dz, z-dz)
        if (hasRoofAt(uz, tileX + ix, tileY + iy) || hasRoofAt(uz, tileX + ix + dz, tileY + iy + dz)) {
          firstZ = Math.max(firstZ, uz + 1);
          break;
        }
      }
    }
  }
  return { firstZ: Math.min(curZ, firstZ), lastZ: Math.max(curZ, lastZ) };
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

function getTileStepMs(mf: MapFile | null, x: number, y: number, z: number): number {
  if (!mf) return STEP_MS;
  const grid = mf.floors ? mf.floors[String(z)] : mf.layers;
  const stack = grid?.[y]?.[x];
  if (stack && stack.length > 0) {
    for (const cid of stack) {
      const meta = tibia14Assets.getObjectMeta(cid);
      if (meta?.ground && meta.groundSpeed && meta.groundSpeed > 0) {
        // Tibia groundSpeed: ~100 (stone paving) is fast, ~150 (cobble) is baseline, ~250 (sand/mud) is slower
        const scaled = Math.round(STEP_MS * (meta.groundSpeed / 150));
        return Math.max(150, Math.min(340, scaled));
      }
    }
  }
  return STEP_MS;
}

interface ActiveMissile {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  missileId: number;
  born: number;
  sprite?: Sprite;
}

interface ActiveChat {
  x: number;
  y: number;
  born: number;
  node: Text;
}

interface LightSource {
  wx: number;
  wy: number;
  radius: number;
}

export const GameViewport: React.FC<Props> = ({
  state,
  mapFile,
  items,
  options,
  tileUpdate,
  externalWalkTarget,
  onMove,
  onTurn,
  onMoveTo,
  onUseTile,
  onLookTile,
  onRotateTile,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const lightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<StatePacket | null>(state);
  const mapRef = useRef<MapFile | null>(mapFile);
  const itemsRef = useRef<Record<string, ItemDef>>(items);
  const optionsRef = useRef<ClientOptions>(options);
  const tileUpdateRef = useRef<TileUpdate | null>(tileUpdate ?? null);
  const motionsRef = useRef<Map<string, VisualMotion>>(new Map());
  const zoneRef = useRef<string>("");
  const camOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const highlightRef = useRef<TileHighlight | null>(null);
  const floatsRef = useRef<ActiveFloat[]>([]);
  const effectsRef = useRef<ActiveEffect[]>([]);
  const missilesRef = useRef<ActiveMissile[]>([]);
  const chatsRef = useRef<ActiveChat[]>([]);
  const floatLayerRef = useRef<Container | null>(null);
  const effectLayerRef = useRef<Container | null>(null);
  const lastMoveSentRef = useRef<number>(0);
  const heldKeysRef = useRef<string[]>([]);
  const autoWalkRef = useRef<{ x: number; y: number; z: number; lastSentPos: string; stuck: number } | null>(null);
  const onMoveRef = useRef(onMove);
  const onTurnRef = useRef(onTurn);
  const onMoveToRef = useRef(onMoveTo);
  onMoveRef.current = onMove;
  onTurnRef.current = onTurn;
  onMoveToRef.current = onMoveTo;

  stateRef.current = state;
  mapRef.current = mapFile;
  itemsRef.current = items;
  optionsRef.current = options;
  tileUpdateRef.current = tileUpdate ?? null;

  // Trigger A* auto-walk when user clicks on the Minimap
  useEffect(() => {
    if (!externalWalkTarget) return;
    const st = stateRef.current;
    const me = st?.entities?.find((e) => e.id === `p-${st.character.id}`);
    const curZ = me?.z ?? mapRef.current?.defaultZ ?? 7;
    highlightRef.current = { x: externalWalkTarget.x, y: externalWalkTarget.y, color: 0x38bdf8, born: performance.now() };
    autoWalkRef.current = { x: externalWalkTarget.x, y: externalWalkTarget.y, z: curZ, lastSentPos: "", stuck: 0 };
    lastMoveSentRef.current = performance.now();
    onMoveToRef.current(externalWalkTarget.x, externalWalkTarget.y);
  }, [externalWalkTarget]);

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
          const tileBaseMs = getTileStepMs(mapRef.current, ent.x, ent.y, entZ);
          // Constant pixel velocity adjusted for official Tibia groundSpeed (stone vs grass vs mud/sand)
          prev.durationMs = Math.max(80, Math.round(tileBaseMs * Math.max(0.35, dist)));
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
          resolution: TEXT_RESOLUTION,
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
    if (state.missiles) {
      for (const ms of state.missiles) {
        missilesRef.current.push({ ...ms, born: now });
      }
    }
    if (state.chatBubbles && floatLayerRef.current) {
      for (const cb of state.chatBubbles) {
        const node = new Text({
          resolution: TEXT_RESOLUTION,
          text: `${cb.name} says:\n${cb.text}`,
          style: new TextStyle({
            fontFamily: "Verdana",
            fontSize: 9,
            fontWeight: "bold",
            fill: "#fde047",
            align: "center",
            stroke: { color: "#000000", width: 2.5 },
          }),
        });
        node.anchor.set(0.5, 1);
        floatLayerRef.current.addChild(node);
        chatsRef.current.push({ x: cb.x, y: cb.y, born: now, node });
      }
    }
  }, [state]);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
      const k = e.key.toLowerCase();
      if (!DIR_KEYS.has(k)) return;
      // In Chat On mode, letter keys (WASD/QEZC) are reserved for chat; arrow keys still move
      if (optionsRef.current.chatOn && !k.startsWith("arrow")) return;
      e.preventDefault();
      if (e.repeat) return;

      // Any manual key cancels click auto-walk (classic Tibia behavior)
      autoWalkRef.current = null;

      // Ctrl + WASD / Arrows rotates the character in place without walking
      if (e.ctrlKey) {
        const [dx, dy] = deltaForKey(k);
        if (dx !== 0 || dy !== 0) onTurnRef.current(dx, dy);
        return;
      }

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

      const lowerFloorsLayer = new Container();
      const groundLayer = new Container();
      const depthLayer = new Container();
      depthLayer.sortableChildren = true;
      const upperFloorsLayer = new Container();
      const effectLayer = new Container();
      const gBars = new Graphics();
      const gEffects = new Graphics();
      const labelLayer = new Container();
      const floatLayer = new Container();
      floatLayerRef.current = floatLayer;
      effectLayerRef.current = effectLayer;

      cameraContainer.addChild(
        lowerFloorsLayer,
        groundLayer,
        depthLayer,
        upperFloorsLayer,
        effectLayer,
        gBars,
        gEffects,
        labelLayer,
        floatLayer
      );

      let builtMapRef: MapFile | null = null;
      let builtZRef = -999;
      let builtLastZRef = -999;
      let roofFadeTarget = 1;
      let staticDepthSprites: Sprite[] = [];
      let animatedTiles: AnimatedTileRef[] = [];
      let lightSources: LightSource[] = [];
      const entitySprites = new Map<string, Sprite>();
      const lootSprites = new Map<string, Sprite>();
      const labelCache = new Map<string, Text>();

      const renderFloorInto = (container: Container, mf: MapFile, z: number, curZ: number) => {
        const grid = mf.floors?.[String(z)];
        if (!grid) return;
        const offsetPx = (z - curZ) * TILE_SIZE;
        for (let wy = 0; wy < mf.height; wy++) {
          for (let wx = 0; wx < mf.width; wx++) {
            const stack = grid[wy]?.[wx];
            if (!stack || stack.length === 0) continue;
            const px = wx * TILE_SIZE + offsetPx;
            const py = wy * TILE_SIZE + offsetPx;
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
              container.addChild(sp);
              if (meta?.elevation) elev = Math.min(24, elev + meta.elevation);
            }
          }
        }
      };

      const currentTileSprites = new Map<string, Sprite[]>();
      const tileKey = (z: number, x: number, y: number) => `${z}:${x}:${y}`;

      // Adds one current-floor tile to the ground/depth layers and remembers its
      // sprites so a door/window tile_update can replace only that tile.
      const addCurrentTile = (mf: MapFile, curZ: number, wx: number, wy: number) => {
        const grid = mf.floors ? mf.floors[String(curZ)] : mf.layers;
        const stack = grid?.[wy]?.[wx];
        if (!stack || stack.length === 0) return;
        const px = wx * TILE_SIZE;
        const py = wy * TILE_SIZE;
        const baseZ = (wy * 1000 + wx) * 20;
        const sprites: Sprite[] = [];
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
          sprites.push(sp);

          if (meta?.elevation) {
            elev = Math.min(24, elev + meta.elevation);
          }
          if (meta?.lightBrightness && meta.lightBrightness > 0) {
            lightSources.push({ wx, wy, radius: Math.min(8, Math.max(2, meta.lightBrightness)) });
          }

          // Track only genuinely animated objects (water, portals, fire)
          const tex1 = assetMgr.getObjectTexture(cid, wx, wy, 1);
          if (tex1 && tex1 !== tex) {
            animatedTiles.push({ sprite: sp, cid, wx, wy });
          }
        }
        currentTileSprites.set(tileKey(curZ, wx, wy), sprites);
      };

      const rebuildStaticMap = (mf: MapFile, curZ: number, firstZ: number, lastZ: number) => {
        lowerFloorsLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
        upperFloorsLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
        groundLayer.removeChildren().forEach((c) => c.destroy());
        for (const sp of staticDepthSprites) {
          depthLayer.removeChild(sp);
          sp.destroy();
        }
        staticDepthSprites = [];
        animatedTiles = [];
        lightSources = [];
        currentTileSprites.clear();

        // 1. Lower floors (z > curZ, drawn below current floor with oblique +(z - curZ)*32 offset)
        if (mf.floors && lastZ > curZ) {
          for (let z = lastZ; z > curZ; z--) {
            renderFloorInto(lowerFloorsLayer, mf, z, curZ);
          }
        }

        // 2. Current floor (curZ) with shared 45° depth sorting
        if (mf.floors) {
          for (let wy = 0; wy < mf.height; wy++) {
            for (let wx = 0; wx < mf.width; wx++) {
              addCurrentTile(mf, curZ, wx, wy);
            }
          }
        } else if (mf.tiles) {
          for (let wy = 0; wy < mf.height; wy++) {
            for (let wx = 0; wx < mf.width; wx++) {
              const px = wx * TILE_SIZE;
              const py = wy * TILE_SIZE;
              const baseZ = (wy * 1000 + wx) * 20;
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

        // 3. Upper floors / roofs. Build the whole range that can ever be
        // visible for this curZ. The layer fades out when the player is under
        // a roof, without rebuilding the sprites.
        if (mf.floors && curZ - 1 >= 4) {
          const avail = Object.keys(mf.floors).map(Number).filter((n) => !Number.isNaN(n));
          const minAvail = avail.length ? Math.min(...avail) : curZ;
          const upperMinZ = curZ <= 7 ? minAvail : Math.max(8, curZ - 2);
          if (upperMinZ < curZ) {
            for (let z = curZ - 1; z >= upperMinZ; z--) {
              renderFloorInto(upperFloorsLayer, mf, z, curZ);
            }
          }
        }

        upperFloorsLayer.alpha = firstZ < curZ ? 1 : 0;
        roofFadeTarget = upperFloorsLayer.alpha;

        builtMapRef = mf;
        builtZRef = curZ;
        builtLastZRef = lastZ;
      };

      // Replaces only the affected tile after a door/window/rotate update.
      const applyTileUpdate = (update: TileUpdate, mf: MapFile, curZ: number) => {
        if (update.mapId !== mf.id || update.z !== curZ) return;
        if (mf.floors) {
          const grid = mf.floors[String(curZ)];
          if (grid && grid[update.y]) {
            grid[update.y][update.x] = update.layers;
          }
        }
        const key = tileKey(curZ, update.x, update.y);
        const old = currentTileSprites.get(key);
        if (old) {
          for (const sp of old) {
            if (sp.parent) sp.parent.removeChild(sp);
            sp.destroy();
          }
          currentTileSprites.delete(key);
          staticDepthSprites = staticDepthSprites.filter((sp) => !old.includes(sp));
        }
        animatedTiles = animatedTiles.filter((at) => !(at.wx === update.x && at.wy === update.y));
        lightSources = lightSources.filter((ls) => !(ls.wx === update.x && ls.wy === update.y));
        addCurrentTile(mf, curZ, update.x, update.y);
      };

      let lastWaterTick = -1;
      let lastTileSeq = 0;

      app.ticker.add(() => {
        const st = stateRef.current;
        const mf = mapRef.current;
        if (!st || !mf) return;

        const myId = `p-${st.character.id}`;
        const me = (st.entities ?? []).find((e) => e.id === myId);
        const curZ = me?.z ?? mf.defaultZ ?? 7;
        const curTileX = me ? me.x : Math.floor(mf.width / 2);
        const curTileY = me ? me.y : Math.floor(mf.height / 2);

        const { firstZ, lastZ } = assetMgr.ready
          ? calcVisibleFloors(mf, curZ, curTileX, curTileY)
          : { firstZ: curZ, lastZ: curZ };

        // Rebuild the static map only when the map or the current floor changes.
        // Roof visibility is a layer fade, so it never rebuilds sprites.
        if (assetMgr.ready) {
          if (builtMapRef?.id !== mf.id || builtZRef !== curZ || builtLastZRef !== lastZ) {
            rebuildStaticMap(mf, curZ, firstZ, lastZ);
          }
          const tu = tileUpdateRef.current;
          if (tu && tu.seq !== lastTileSeq) {
            lastTileSeq = tu.seq;
            applyTileUpdate(tu, mf, curZ);
          }
        }

        // Smooth roof fade: hides all upper floors while the player is under a
        // roof, without the old rebuild/alpha-reset flicker.
        roofFadeTarget = firstZ < curZ ? 1 : 0;
        if (optionsRef.current.floorFading && Math.abs(upperFloorsLayer.alpha - roofFadeTarget) > 0.01) {
          upperFloorsLayer.alpha += (roofFadeTarget - upperFloorsLayer.alpha) * 0.18;
        } else {
          upperFloorsLayer.alpha = roofFadeTarget;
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

        // 60fps-synchronized continuous stepping (WASD/QEZC) or A* Click Auto-Walk
        if (heldKeysRef.current.length > 0) {
          autoWalkRef.current = null;
          const topKey = heldKeysRef.current[heldKeysRef.current.length - 1];
          const [dx, dy] = deltaForKey(topKey);
          const curTileMs = myMotion
            ? getTileStepMs(mf, Math.round(myMotion.toX), Math.round(myMotion.toY), curZ)
            : STEP_MS;
          const stepDelay = dx !== 0 && dy !== 0 ? Math.round(curTileMs * Math.SQRT2) : curTileMs;
          const remainingMs = myMotion?.moving
            ? myMotion.durationMs - (now - myMotion.startMs)
            : 0;
          if ((dx !== 0 || dy !== 0) && remainingMs <= 20 && now - lastMoveSentRef.current >= stepDelay - 20) {
            lastMoveSentRef.current = now;
            onMoveRef.current(dx, dy);
          }
        } else if (autoWalkRef.current && me) {
          const aw = autoWalkRef.current;
          if (aw.z !== curZ || (me.x === aw.x && me.y === aw.y)) {
            autoWalkRef.current = null;
          } else {
            const curTileMs = getTileStepMs(mf, me.x, me.y, curZ);
            const remainingMs = myMotion?.moving
              ? myMotion.durationMs - (now - myMotion.startMs)
              : 0;
            if (remainingMs <= 20 && now - lastMoveSentRef.current >= curTileMs - 15) {
              const posKey = `${me.x},${me.y}`;
              if (aw.lastSentPos === posKey) {
                aw.stuck++;
                if (aw.stuck >= 2) {
                  autoWalkRef.current = null;
                }
              } else {
                aw.lastSentPos = posKey;
                aw.stuck = 0;
                lastMoveSentRef.current = now;
                onMoveToRef.current(aw.x, aw.y);
              }
            }
          }
        }

        const camWorldX = myMotion ? myMotion.renderX : Math.floor(mf.width / 2);
        const camWorldY = myMotion ? myMotion.renderY : Math.floor(mf.height / 2);

        const camOriginX = camWorldX - viewTilesX / 2;
        const camOriginY = camWorldY - viewTilesY / 2 + 0.2;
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
            ? assetMgr.getOutfitTexture(ent.outfitId, ent.dir, isMoving, walkAnimTick, outfitSpecToColors(ent.outfit))
            : null;

          let sp = entitySprites.get(ent.id);
          if (outfitTex) {
            if (!sp) {
              sp = new Sprite(outfitTex);
              depthLayer.addChild(sp);
              entitySprites.set(ent.id, sp);
            } else if (sp.texture !== outfitTex) {
              sp.texture = outfitTex;
            }
          }
          if (sp) {
            // Keep the previous texture while a new outfit sheet is loading,
            // instead of making the creature disappear for a frame.
            const tex = outfitTex ?? sp.texture;
            // Tibia 45° oblique creature displacement (-8px, -8px)
            sp.x = px + TILE_SIZE - tex.width - 8;
            sp.y = py + TILE_SIZE - tex.height - 8;
            sp.zIndex = (Math.round(ry) * 1000 + Math.round(rx)) * 20 + 12;
          }

          // HP bar above creature (shifted -8, -8 to match creature displacement)
          const pct = Math.max(0, Math.min(1, ent.hp / Math.max(1, ent.maxHp)));
          const barCol = pct > 0.6 ? 0x22c55e : pct > 0.3 ? 0xeab308 : 0xef4444;
          if (optionsRef.current.showNames && ent.kind !== "npc") {
            gBars.rect(px - 5, py - 13, 26, 4).fill(0x000000);
            gBars.rect(px - 4, py - 12, Math.round(24 * pct), 2).fill(barCol);
          }

          // Optional OTClient Health & Mana Circle around player
          if (ent.id === myId && optionsRef.current.healthCircle) {
            const cx = px + 8;
            const cy = py + 8;
            const r = 22;
            const mpPct = Math.max(0, Math.min(1, st.character.mp / Math.max(1, st.character.maxMp)));
            // Left arc (HP)
            gBars.arc(cx, cy, r, Math.PI * 0.72, Math.PI * 1.28).stroke({ color: 0x111111, width: 3.5, alpha: 0.7 });
            gBars.arc(cx, cy, r, Math.PI * (1.28 - 0.56 * pct), Math.PI * 1.28).stroke({ color: barCol, width: 2.2, alpha: 0.92 });
            // Right arc (Mana)
            gBars.arc(cx, cy, r, -Math.PI * 0.28, Math.PI * 0.28).stroke({ color: 0x111111, width: 3.5, alpha: 0.7 });
            gBars.arc(cx, cy, r, Math.PI * (0.28 - 0.56 * mpPct), Math.PI * 0.28).stroke({ color: 0x3b82f6, width: 2.2, alpha: 0.92 });
          }

          let label = labelCache.get(ent.id);
          if (!label) {
            label = new Text({
              resolution: TEXT_RESOLUTION,
              text: ent.name,
              style: new TextStyle({
                fontFamily: "Verdana",
                fontSize: 9,
                fontWeight: "bold",
                fill: ent.kind === "player" ? "#86efac" : ent.kind === "npc" ? "#fde047" : "#fca5a5",
                stroke: { color: "#000000", width: 2 },
              }),
            });
            label.anchor.set(0.5, 1);
            labelLayer.addChild(label);
            labelCache.set(ent.id, label);
          }
          label.visible = optionsRef.current.showNames;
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

        // Official Tibia 14 Animated Magic Effects (sprites from appearances-index.json)
        const nextEffects: ActiveEffect[] = [];
        for (const ef of effectsRef.current) {
          const age = now - ef.born;
          if (age >= 550) {
            if (ef.sprite) {
              effectLayer.removeChild(ef.sprite);
              ef.sprite.destroy();
            }
            continue;
          }
          const progress = age / 550;
          const effId = EFFECT_KEY_TO_ID[ef.key] ?? 1;
          const tex = assetMgr.getEffectTexture(effId, progress);
          if (tex) {
            if (!ef.sprite) {
              ef.sprite = new Sprite(tex);
              effectLayer.addChild(ef.sprite);
            } else if (ef.sprite.texture !== tex) {
              ef.sprite.texture = tex;
            }
            ef.sprite.x = ef.x * TILE_SIZE + TILE_SIZE - tex.width;
            ef.sprite.y = ef.y * TILE_SIZE + TILE_SIZE - tex.height;
          } else {
            const px = ef.x * TILE_SIZE + 16;
            const py = ef.y * TILE_SIZE + 16;
            gEffects.circle(px, py, 6 + progress * 10).stroke({ color: 0x38bdf8, width: 2, alpha: 1 - progress });
          }
          nextEffects.push(ef);
        }
        effectsRef.current = nextEffects;

        // Official Tibia 14 Animated Missiles (GFB, SD, arrows, spears)
        const nextMissiles: ActiveMissile[] = [];
        for (const ms of missilesRef.current) {
          const age = now - ms.born;
          if (age >= 240) {
            if (ms.sprite) {
              effectLayer.removeChild(ms.sprite);
              ms.sprite.destroy();
            }
            continue;
          }
          const t = age / 240;
          const tex = assetMgr.getMissileTexture(ms.missileId, ms.toX - ms.fromX, ms.toY - ms.fromY);
          if (tex) {
            if (!ms.sprite) {
              ms.sprite = new Sprite(tex);
              effectLayer.addChild(ms.sprite);
            }
            const curX = ms.fromX + (ms.toX - ms.fromX) * t;
            const curY = ms.fromY + (ms.toY - ms.fromY) * t;
            ms.sprite.x = curX * TILE_SIZE + TILE_SIZE - tex.width;
            ms.sprite.y = curY * TILE_SIZE + TILE_SIZE - tex.height;
          }
          nextMissiles.push(ms);
        }
        missilesRef.current = nextMissiles;

        // Yellow Local Chat Bubbles above speaker heads (3.5s)
        const nextChats: ActiveChat[] = [];
        for (const cb of chatsRef.current) {
          const age = now - cb.born;
          if (age >= 3500) {
            floatLayer.removeChild(cb.node);
            cb.node.destroy();
            continue;
          }
          cb.node.x = cb.x * TILE_SIZE + 8;
          cb.node.y = cb.y * TILE_SIZE - 26;
          cb.node.alpha = age > 2800 ? Math.max(0, (3500 - age) / 700) : 1;
          nextChats.push(cb);
        }
        chatsRef.current = nextChats;

        // Dynamic Lighting Overlay (caves z >= 8 or Night Mode + torch/magic light sources)
        const lCanvas = lightCanvasRef.current;
        if (lCanvas) {
          const cw = app.screen.width;
          const ch = app.screen.height;
          if (lCanvas.width !== cw || lCanvas.height !== ch) {
            lCanvas.width = cw;
            lCanvas.height = ch;
          }
          const lctx = lCanvas.getContext("2d");
          if (lctx) {
            lctx.clearRect(0, 0, cw, ch);
            const wantDark = optionsRef.current.dynamicLighting && (curZ >= 8 || optionsRef.current.nightMode);
            if (wantDark) {
              const darkness = curZ >= 8 ? 0.72 : 0.44;
              lctx.globalCompositeOperation = "source-over";
              lctx.fillStyle = `rgba(6, 10, 22, ${darkness})`;
              lctx.fillRect(0, 0, cw, ch);

              lctx.globalCompositeOperation = "destination-out";
              const punchLight = (wx: number, wy: number, radiusTiles: number) => {
                const sx = (wx - camOriginX + 0.5) * TILE_SIZE * ZOOM;
                const sy = (wy - camOriginY + 0.5) * TILE_SIZE * ZOOM;
                const rPx = radiusTiles * TILE_SIZE * ZOOM;
                if (sx + rPx < 0 || sy + rPx < 0 || sx - rPx > cw || sy - rPx > ch) return;
                const grad = lctx.createRadialGradient(sx, sy, rPx * 0.12, sx, sy, rPx);
                grad.addColorStop(0, "rgba(0,0,0,1)");
                grad.addColorStop(0.65, "rgba(0,0,0,0.65)");
                grad.addColorStop(1, "rgba(0,0,0,0)");
                lctx.fillStyle = grad;
                lctx.beginPath();
                lctx.arc(sx, sy, rPx, 0, Math.PI * 2);
                lctx.fill();
              };

              // Player aura light (classic Tibia utevo lux / ambient light)
              punchLight(camWorldX, camWorldY, 4.2);
              // Map torches, fires, lamps, and braziers from appearances.dat lightBrightness
              for (const ls of lightSources) {
                punchLight(ls.wx, ls.wy, ls.radius);
              }
            }
          }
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
      className="full-viewport-canvas"
      style={{ position: "relative" }}
      onClick={(e) => {
        const pos = getTileFromPointer(e);
        if (!pos) return;
        if (e.shiftKey) {
          highlightRef.current = { x: pos.wx, y: pos.wy, color: 0x4ade80, born: performance.now() };
          onLookTile(pos.wx, pos.wy);
          return;
        }
        highlightRef.current = { x: pos.wx, y: pos.wy, color: 0x38bdf8, born: performance.now() };
        const st = stateRef.current;
        const me = st?.entities?.find((en) => en.id === `p-${st.character.id}`);
        const curZ = me?.z ?? mapRef.current?.defaultZ ?? 7;
        // Start continuous A* auto-walk to clicked destination
        autoWalkRef.current = { x: pos.wx, y: pos.wy, z: curZ, lastSentPos: "", stuck: 0 };
        lastMoveSentRef.current = performance.now();
        onMoveTo(pos.wx, pos.wy);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const pos = getTileFromPointer(e);
        if (!pos) return;
        if (e.shiftKey) {
          highlightRef.current = { x: pos.wx, y: pos.wy, color: 0x4ade80, born: performance.now() };
          onLookTile(pos.wx, pos.wy);
          return;
        }
        if (e.ctrlKey) {
          highlightRef.current = { x: pos.wx, y: pos.wy, color: 0xc084fc, born: performance.now() };
          onRotateTile(pos.wx, pos.wy);
          return;
        }
        highlightRef.current = { x: pos.wx, y: pos.wy, color: 0xfacc15, born: performance.now() };
        onUseTile(pos.wx, pos.wy);
      }}
    >
      <div ref={hostRef} style={{ width: "100%", height: "100%" }} />
      <canvas
        ref={lightCanvasRef}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
      />
    </div>
  );
};
