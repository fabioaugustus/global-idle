export interface ItemDef {
  id: number;
  clientId: number;
  name: string;
  type: string;
  slot?: string;
  attack?: number;
  defense?: number;
  armor?: number;
  healHp?: number;
  healMp?: number;
  price?: number;
  sellValue?: number;
  stackable?: boolean;
  spriteKey: string;
}

export interface SpellDef {
  id: string;
  name: string;
  words: string;
  type: string;
  manaCost: number;
  minLevel: number;
  cooldownMs: number;
  minValue: number;
  maxValue: number;
  radius?: number;
  effectKey: string;
}

export interface HuntDef {
  id: string;
  name: string;
  description: string;
  minLevel: number;
  mapFile: string;
  entryX: number;
  entryY: number;
}

export interface MapFile {
  id: string;
  name: string;
  width: number;
  height: number;
  defaultZ?: number;
  tiles?: string[];
  layers?: (number[] | null)[][];
  floors?: Record<string, (number[] | null)[][]>;
}

export interface Datapack {
  items: Record<string, ItemDef>;
  spells: Record<string, SpellDef>;
  hunts: HuntDef[];
  maps: Record<string, MapFile>;
  npcs?: NpcDef[];
  shops?: Record<string, ShopDef>;
}

export interface HealRule {
  enabled: boolean;
  hpPercent: number;
  actionType: "spell" | "potion";
  actionId: string;
}

export interface ManaRule {
  enabled: boolean;
  mpPercent: number;
  itemId: number;
}

export interface AttackRule {
  enabled: boolean;
  minMonsters: number;
  spellId: string;
}

export type TargetPriority = "nearest" | "lowest_hp" | "highest_hp" | "farthest";

export interface IdlePreset {
  name: string;
  targetPriority: TargetPriority;
  healRules: HealRule[];
  manaRules: ManaRule[];
  attackRules: AttackRule[];
}

export interface IdleRules {
  autoHunt: boolean;
  autoLoot: boolean;
  targetPriority: TargetPriority;
  activePreset: number;
  presets?: IdlePreset[];
  healRules: HealRule[];
  manaRules: ManaRule[];
  attackRules: AttackRule[];
}

export interface ItemStack {
  itemId: number;
  count: number;
}

export interface OutfitSpec {
  id: number;
  head: string;
  body: string;
  legs: string;
  feet: string;
}

export interface SkillProgress {
  level: number;
  percent: number;
}

export interface Skills {
  fist: SkillProgress;
  club: SkillProgress;
  sword: SkillProgress;
  axe: SkillProgress;
  distance: SkillProgress;
  shielding: SkillProgress;
  fishing: SkillProgress;
  magic: SkillProgress;
}

export interface NpcDef {
  id: string;
  name: string;
  outfitId: number;
  x: number;
  y: number;
  z: number;
  shopId?: string;
  greeting?: string;
}

export interface ShopDef {
  id: string;
  name: string;
  buy: number[];
  sell: number[];
}

export interface ActionSlot {
  key: string; // "F1" .. "F12"
  kind: "empty" | "spell" | "item" | "text";
  actionId?: string;
  text?: string;
}

export interface ClientOptions {
  dynamicLighting: boolean;
  nightMode: boolean;
  floorFading: boolean;
  healthCircle: boolean;
  showNames: boolean;
  chatOn: boolean;
}

export interface Character {
  id: number;
  name: string;
  vocation: string;
  level: number;
  experience: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  gold: number;
  activeHunt: string;
  equipment: Record<string, number>;
  backpack: ItemStack[];
  depot?: ItemStack[];
  outfit?: OutfitSpec;
  skills?: Skills;
  idleRules: IdleRules;
}

export interface EntityState {
  id: string;
  kind: "player" | "monster" | "npc";
  name: string;
  spriteKey: string;
  outfitId?: number;
  outfit?: OutfitSpec;
  x: number;
  y: number;
  z?: number;
  dir: string;
  hp: number;
  maxHp: number;
  level?: number;
}

export interface GroundLoot {
  id: string;
  itemId: number;
  spriteKey: string;
  count: number;
  x: number;
  y: number;
}

export interface VisualEffect {
  x: number;
  y: number;
  effectKey: string;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface VisualMissile {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  missileId: number;
}

export interface ScreenMessage {
  kind: "look" | "loot" | "warn" | "info";
  text: string;
}

export interface ChatBubble {
  entityId: string;
  name: string;
  text: string;
  x: number;
  y: number;
}

export interface StatePacket {
  type: "state";
  zoneId: string;
  zoneName: string;
  isHub: boolean;
  mapId: string;
  character: Character;
  xpNextLevel: number;
  entities: EntityState[];
  loot?: GroundLoot[];
  effects?: VisualEffect[];
  missiles?: VisualMissile[];
  screenMessages?: ScreenMessage[];
  chatBubbles?: ChatBubble[];
  floatingTexts?: FloatingText[];
  logs?: string[];
  sessionKills: number;
  sessionXp: number;
  sessionGold: number;
  targetId?: string;
}

export interface OfflineReport {
  huntId: string;
  huntName: string;
  durationSecs: number;
  kills: number;
  xpGained: number;
  levelsGained: number;
  goldGained: number;
  itemsGained?: ItemStack[];
}
