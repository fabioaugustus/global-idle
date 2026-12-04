import { Assets, Rectangle, Texture } from "pixi.js";
import { Datapack, OutfitSpec } from "../types";

interface SheetEntry {
  file: string;
  spriteType: number;
  firstSpriteId: number;
  lastSpriteId: number;
  tileWidth: number;
  tileHeight: number;
}

interface Manifest {
  version: string;
  sheets: SheetEntry[];
  indexFile: string;
}

export interface AppearanceSummary {
  id: number;
  name?: string;
  spriteIds?: number[];
  walkSpriteIds?: number[];
  patternWidth?: number;
  patternHeight?: number;
  patternDepth?: number;
  layers?: number;
  animated?: boolean;
  ground?: boolean;
  groundSpeed?: number;
  clip?: boolean;
  bottom?: boolean;
  top?: boolean;
  shiftX?: number;
  shiftY?: number;
  elevation?: number;
  lightBrightness?: number;
  lightColor?: number;
}

interface AppearancesIndex {
  objects: Record<string, AppearanceSummary>;
  outfits: Record<string, AppearanceSummary>;
  effects: Record<string, AppearanceSummary>;
  missiles?: Record<string, AppearanceSummary>;
}

export interface OutfitColors {
  head: [number, number, number];
  body: [number, number, number];
  legs: [number, number, number];
  feet: [number, number, number];
}

const DEFAULT_HERO_COLORS: OutfitColors = {
  head: [215, 175, 120],
  body: [52, 92, 168],
  legs: [78, 72, 64],
  feet: [56, 42, 32],
};

export const OUTFIT_PRESET_IDS = [128, 129, 130, 131, 132, 133, 134, 143, 144, 145, 146, 151, 152];

export function hexToRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function outfitSpecToColors(o?: OutfitSpec): OutfitColors | undefined {
  if (!o) return undefined;
  return {
    head: hexToRgb(o.head, DEFAULT_HERO_COLORS.head),
    body: hexToRgb(o.body, DEFAULT_HERO_COLORS.body),
    legs: hexToRgb(o.legs, DEFAULT_HERO_COLORS.legs),
    feet: hexToRgb(o.feet, DEFAULT_HERO_COLORS.feet),
  };
}

const DIR_INDEX: Record<string, number> = {
  north: 0,
  east: 1,
  south: 2,
  west: 3,
};

export class Tibia14AssetManager {
  private sheets: SheetEntry[] = [];
  private index: AppearancesIndex | null = null;
  private loadedSheets = new Map<string, Texture>();
  private loadingSheets = new Set<string>();
  private spriteTextures = new Map<number, Texture>();
  private coloredOutfits = new Map<string, Texture>();
  private itemDataURLs = new Map<number, string>();
  private initPromise: Promise<boolean> | null = null;
  public ready = false;

  init(): Promise<boolean> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      try {
        const manRes = await fetch("/assets/tibia14/manifest.json");
        if (!manRes.ok) return false;
        const manifest: Manifest = await manRes.json();
        if (!manifest.sheets?.length) return false;

        const idxRes = await fetch(`/assets/tibia14/${manifest.indexFile}`);
        if (!idxRes.ok) return false;

        this.sheets = manifest.sheets.sort((a, b) => a.firstSpriteId - b.firstSpriteId);
        this.index = await idxRes.json();
        this.ready = true;
        return true;
      } catch {
        return false;
      }
    })();
    return this.initPromise;
  }

  private findSheet(spriteId: number): SheetEntry | null {
    let lo = 0;
    let hi = this.sheets.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const s = this.sheets[mid];
      if (spriteId < s.firstSpriteId) hi = mid - 1;
      else if (spriteId > s.lastSpriteId) lo = mid + 1;
      else return s;
    }
    return null;
  }

  private getSpriteFrame(spriteId: number): { baseTex: Texture; sheet: SheetEntry; frame: Rectangle } | null {
    if (!this.ready || spriteId <= 0) return null;
    const sheet = this.findSheet(spriteId);
    if (!sheet) return null;

    const baseTex = this.loadedSheets.get(sheet.file);
    if (!baseTex) {
      if (!this.loadingSheets.has(sheet.file)) {
        this.loadingSheets.add(sheet.file);
        Assets.load<Texture>(`/assets/tibia14/${sheet.file}`)
          .then((tex) => {
            tex.source.scaleMode = "nearest";
            this.loadedSheets.set(sheet.file, tex);
          })
          .catch(() => {})
          .finally(() => this.loadingSheets.delete(sheet.file));
      }
      return null;
    }

    const offset = spriteId - sheet.firstSpriteId;
    const cols = Math.floor(384 / sheet.tileWidth);
    const col = offset % cols;
    const row = Math.floor(offset / cols);
    const frame = new Rectangle(col * sheet.tileWidth, row * sheet.tileHeight, sheet.tileWidth, sheet.tileHeight);
    return { baseTex, sheet, frame };
  }

  public getSpriteTexture(spriteId: number): Texture | null {
    if (!this.ready || spriteId <= 0) return null;
    const cached = this.spriteTextures.get(spriteId);
    if (cached) return cached;

    const info = this.getSpriteFrame(spriteId);
    if (!info) return null;

    const subTex = new Texture({ source: info.baseTex.source, frame: info.frame });
    this.spriteTextures.set(spriteId, subTex);
    return subTex;
  }

  public getObjectMeta(clientId: number): AppearanceSummary | null {
    if (!this.index) return null;
    return this.index.objects[String(clientId)] ?? null;
  }

  public getObjectTexture(clientId: number, wx = 0, wy = 0, animTick = 0): Texture | null {
    if (!this.index) return null;
    const app = this.index.objects[String(clientId)];
    if (!app?.spriteIds?.length) return null;

    const pWidth = Math.max(1, app.patternWidth ?? 1);
    const pHeight = Math.max(1, app.patternHeight ?? 1);
    const pDepth = Math.max(1, app.patternDepth ?? 1);
    const layers = Math.max(1, app.layers ?? 1);
    const spritesPerPhase = pWidth * pHeight * pDepth * layers;
    const numPhases = Math.max(1, Math.floor(app.spriteIds.length / Math.max(1, spritesPerPhase)));

    const px = ((wx % pWidth) + pWidth) % pWidth;
    const py = ((wy % pHeight) + pHeight) % pHeight;
    const phase = app.animated && numPhases > 1 ? ((animTick % numPhases) + numPhases) % numPhases : 0;

    const idx = phase * spritesPerPhase + (py * pWidth + px) * layers;
    const sid = app.spriteIds[idx] ?? app.spriteIds[0];
    return this.getSpriteTexture(sid);
  }

  public getOutfitTexture(
    outfitId: number,
    dir: string,
    isMoving: boolean,
    animStep: number,
    colors: OutfitColors = DEFAULT_HERO_COLORS
  ): Texture | null {
    if (!this.index) return null;
    const app = this.index.outfits[String(outfitId)];
    if (!app?.spriteIds?.length) return null;

    const list = isMoving && app.walkSpriteIds?.length ? app.walkSpriteIds : app.spriteIds;
    const layers = Math.max(1, app.layers ?? 1);
    const pWidth = Math.max(1, app.patternWidth ?? 4);
    const pHeight = Math.max(1, app.patternHeight ?? 1);
    const pDepth = Math.max(1, app.patternDepth ?? 1);
    const spritesPerPhase = pWidth * pHeight * pDepth * layers;
    const numPhases = Math.max(1, Math.floor(list.length / Math.max(1, spritesPerPhase)));
    const phase = isMoving ? animStep % numPhases : 0;

    const dirIdx = (DIR_INDEX[dir] ?? 2) % pWidth;
    const baseIdx = phase * spritesPerPhase + dirIdx * layers;
    const baseSid = list[baseIdx] ?? list[0];

    if (layers < 2 || baseIdx + 1 >= list.length) {
      return this.getSpriteTexture(baseSid);
    }

    const maskSid = list[baseIdx + 1];
    const cacheKey = `${baseSid}:${maskSid}:${colors.head.join(",")}:${colors.body.join(",")}:${colors.legs.join(",")}:${colors.feet.join(",")}`;
    const cached = this.coloredOutfits.get(cacheKey);
    if (cached) return cached;

    const baseInfo = this.getSpriteFrame(baseSid);
    const maskInfo = this.getSpriteFrame(maskSid);
    if (!baseInfo || !maskInfo) return null;

    const w = baseInfo.frame.width;
    const h = baseInfo.frame.height;
    const baseImg = baseInfo.baseTex.source.resource as CanvasImageSource;
    const maskImg = maskInfo.baseTex.source.resource as CanvasImageSource;
    if (!baseImg || !maskImg) return this.getSpriteTexture(baseSid);

    const cBase = document.createElement("canvas");
    cBase.width = w;
    cBase.height = h;
    const ctxBase = cBase.getContext("2d");
    if (!ctxBase) return this.getSpriteTexture(baseSid);
    ctxBase.drawImage(baseImg, baseInfo.frame.x, baseInfo.frame.y, w, h, 0, 0, w, h);

    const cMask = document.createElement("canvas");
    cMask.width = w;
    cMask.height = h;
    const ctxMask = cMask.getContext("2d");
    if (!ctxMask) return this.getSpriteTexture(baseSid);
    ctxMask.drawImage(maskImg, maskInfo.frame.x, maskInfo.frame.y, w, h, 0, 0, w, h);

    const baseData = ctxBase.getImageData(0, 0, w, h);
    const maskData = ctxMask.getImageData(0, 0, w, h);
    const bd = baseData.data;
    const md = maskData.data;

    for (let i = 0; i < bd.length; i += 4) {
      if (bd[i + 3] === 0 || md[i + 3] === 0) continue;
      const mr = md[i];
      const mg = md[i + 1];
      const mb = md[i + 2];

      let tint: [number, number, number] | null = null;
      if (mr > 180 && mg > 180 && mb < 80) tint = colors.head;
      else if (mr > 180 && mg < 80 && mb < 80) tint = colors.body;
      else if (mr < 80 && mg > 180 && mb < 80) tint = colors.legs;
      else if (mr < 80 && mg < 80 && mb > 180) tint = colors.feet;

      if (tint) {
        bd[i] = Math.round((bd[i] * tint[0]) / 255);
        bd[i + 1] = Math.round((bd[i + 1] * tint[1]) / 255);
        bd[i + 2] = Math.round((bd[i + 2] * tint[2]) / 255);
      }
    }

    ctxBase.putImageData(baseData, 0, 0);
    const tex = Texture.from(cBase);
    tex.source.scaleMode = "nearest";
    this.coloredOutfits.set(cacheKey, tex);
    return tex;
  }

  public async getObjectDataURL(clientId: number): Promise<string | null> {
    if (clientId <= 0) return null;
    const cached = this.itemDataURLs.get(clientId);
    if (cached) return cached;

    const ok = await this.init();
    if (!ok || !this.index) return null;

    const app = this.index.objects[String(clientId)];
    if (!app?.spriteIds?.length) return null;
    const sid = app.spriteIds[0];
    const sheet = this.findSheet(sid);
    if (!sheet) return null;

    let baseTex = this.loadedSheets.get(sheet.file);
    if (!baseTex) {
      try {
        baseTex = await Assets.load<Texture>(`/assets/tibia14/${sheet.file}`);
        baseTex.source.scaleMode = "nearest";
        this.loadedSheets.set(sheet.file, baseTex);
      } catch {
        return null;
      }
    }

    const img = baseTex.source.resource as CanvasImageSource;
    if (!img) return null;

    const offset = sid - sheet.firstSpriteId;
    const cols = Math.floor(384 / sheet.tileWidth);
    const col = offset % cols;
    const row = Math.floor(offset / cols);

    const canvas = document.createElement("canvas");
    canvas.width = sheet.tileWidth;
    canvas.height = sheet.tileHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(
      img,
      col * sheet.tileWidth,
      row * sheet.tileHeight,
      sheet.tileWidth,
      sheet.tileHeight,
      0,
      0,
      sheet.tileWidth,
      sheet.tileHeight
    );
    const url = canvas.toDataURL();
    this.itemDataURLs.set(clientId, url);
    return url;
  }

  /**
   * Preloads all spritesheets required by the active datapack (maps, items, monsters, hero outfit)
   * and warms UI item icons before entering the game viewport.
   */
  public async preloadForDatapack(
    dp: Datapack,
    onProgress?: (loaded: number, total: number, label: string) => void
  ): Promise<void> {
    onProgress?.(0, 1, "Carregando índice de appearances (Tibia 14)...");
    const ok = await this.init();
    if (!ok || !this.index) return;

    const spriteIds = new Set<number>();
    const addObject = (cid: number) => {
      const app = this.index?.objects[String(cid)];
      if (!app?.spriteIds) return;
      for (const sid of app.spriteIds) {
        if (sid > 0) spriteIds.add(sid);
      }
    };
    const addOutfit = (oid: number) => {
      const app = this.index?.outfits[String(oid)];
      if (!app) return;
      for (const sid of app.spriteIds ?? []) {
        if (sid > 0) spriteIds.add(sid);
      }
      for (const sid of app.walkSpriteIds ?? []) {
        if (sid > 0) spriteIds.add(sid);
      }
    };

    // 1. Classic terrain IDs
    for (const cid of [106, 431, 1030, 4609, 1949]) addObject(cid);

    // 2. All OTBM multi-layer & multi-floor map Client IDs
    for (const mf of Object.values(dp.maps ?? {})) {
      if (mf.layers) {
        for (const row of mf.layers) {
          if (!row) continue;
          for (const stack of row) {
            if (!stack) continue;
            for (const cid of stack) addObject(cid);
          }
        }
      }
      if (mf.floors) {
        for (const grid of Object.values(mf.floors)) {
          if (!grid) continue;
          for (const row of grid) {
            if (!row) continue;
            for (const stack of row) {
              if (!stack) continue;
              for (const cid of stack) addObject(cid);
            }
          }
        }
      }
    }

    // 3. All datapack items
    const itemClientIds: number[] = [];
    for (const it of Object.values(dp.items ?? {})) {
      if (it.clientId > 0) {
        addObject(it.clientId);
        itemClientIds.push(it.clientId);
      }
    }

    // 4. Hero outfit + all catalog outfits + monster outfits + NPC outfits
    for (const oid of OUTFIT_PRESET_IDS) addOutfit(oid);
    for (const oid of [21, 56, 26, 192, 271, 34]) addOutfit(oid);
    const monsters = (dp as unknown as { monsters?: Record<string, { outfitId?: number }> }).monsters;
    if (monsters) {
      for (const m of Object.values(monsters)) {
        if (m.outfitId) addOutfit(m.outfitId);
      }
    }
    for (const npc of dp.npcs ?? []) {
      if (npc.outfitId) addOutfit(npc.outfitId);
    }

    // 5. Official Tibia 14 magic effect sprites (blood, poff, exori, teleport, heal, fire, levelup)
    for (const eid of [1, 3, 7, 11, 13, 16, 30]) {
      const eff = this.index.effects[String(eid)];
      if (eff?.spriteIds) {
        for (const sid of eff.spriteIds) {
          if (sid > 0) spriteIds.add(sid);
        }
      }
    }

    // 6. Official Tibia 14 missile sprites (spear, bolt, arrow, fire/GFB, SD)
    if (this.index.missiles) {
      for (const mid of [1, 2, 3, 4, 11, 31]) {
        const mis = this.index.missiles[String(mid)];
        if (mis?.spriteIds) {
          for (const sid of mis.spriteIds) {
            if (sid > 0) spriteIds.add(sid);
          }
        }
      }
    }

    // Resolve unique spritesheet PNG files
    const sheetFiles = new Set<string>();
    for (const sid of spriteIds) {
      const sh = this.findSheet(sid);
      if (sh && !this.loadedSheets.has(sh.file)) {
        sheetFiles.add(sh.file);
      }
    }

    const files = Array.from(sheetFiles);
    const total = Math.max(1, files.length);
    let done = 0;
    onProgress?.(0, total, `Pré-carregando ${files.length} spritesheets do Tibia 14...`);

    const CONCURRENCY = 8;
    for (let i = 0; i < files.length; i += CONCURRENCY) {
      const batch = files.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (file) => {
          try {
            const tex = await Assets.load<Texture>(`/assets/tibia14/${file}`);
            tex.source.scaleMode = "nearest";
            this.loadedSheets.set(file, tex);
          } catch {
            // ignore missing sheet
          } finally {
            done++;
            onProgress?.(done, total, `Pré-carregando spritesheets (${done}/${total})...`);
          }
        })
      );
    }

    // Warm UI item icons so Equipment / Backpack / Shop render immediately
    onProgress?.(total, total, "Preparando ícones de itens...");
    await Promise.all(itemClientIds.map((cid) => this.getObjectDataURL(cid)));
  }

  public getEffectTexture(effectId: number, progress: number): Texture | null {
    if (!this.ready || !this.index) return null;
    const eff = this.index.effects[String(effectId)];
    if (!eff || !eff.spriteIds?.length) return null;
    const pW = Math.max(1, eff.patternWidth ?? 1);
    const pH = Math.max(1, eff.patternHeight ?? 1);
    const stride = pW * pH;
    const phases = Math.max(1, Math.floor(eff.spriteIds.length / stride));
    const phase = Math.min(phases - 1, Math.max(0, Math.floor(progress * phases)));
    const sid = eff.spriteIds[phase * stride] ?? eff.spriteIds[0];
    return this.getSpriteTexture(sid);
  }

  public getMissileTexture(missileId: number, dx: number, dy: number): Texture | null {
    if (!this.ready || !this.index?.missiles) return null;
    const mis = this.index.missiles[String(missileId)];
    if (!mis || !mis.spriteIds?.length) return null;
    // Tibia 3x3 missile grid: px = sign(dx)+1 (0..2), py = sign(dy)+1 (0..2)
    const px = dx < 0 ? 0 : dx > 0 ? 2 : 1;
    const py = dy < 0 ? 0 : dy > 0 ? 2 : 1;
    const pW = Math.max(1, mis.patternWidth ?? 3);
    const idx = (py * pW + px) % mis.spriteIds.length;
    return this.getSpriteTexture(mis.spriteIds[idx] ?? mis.spriteIds[0]);
  }
}

export const tibia14Assets = new Tibia14AssetManager();
