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
  idleRules: IdleRules;
}

export interface EntityState {
  id: string;
  kind: "player" | "monster";
  name: string;
  spriteKey: string;
  outfitId?: number;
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
