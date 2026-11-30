/**
 * The typed data model. Every component and resource must be plain JSON.
 * Grouped by the build phase that introduces it.
 */
import type { SkillId, StatId, SCPDef, Layer, Route } from '../content/types.ts';

export type EntityId = number;

// ============================================================ Phase 1 — kernel
export interface Position { district: string; x: number; y: number }
export interface Name { name: string; title?: string }
export interface Glyph { char: string; color: string; z?: number }
export interface Initiative { value: number }
export interface Wanderer { chance: number }
export interface Blocker { soft?: boolean }
export interface Tags { list: string[] }

export interface LogEntry { seq: number; tick: number; text: string; kind: LogKind; district?: string }
export type LogKind = 'info' | 'good' | 'bad' | 'warn' | 'combat' | 'system' | 'lore' | 'speech';
export interface LogState { seq: number; entries: LogEntry[] }

/** A district's tile map. Rows are strings of tile glyphs (see src/core/grid.ts). */
export interface DistrictMap {
  id: string;
  name: string;
  width: number;
  height: number;
  rows: string[];
  template: string;
  features: MapFeature[];
  /** Named rectangles: sectors, cells, units. */
  zones: MapZone[];
}
export interface MapFeature { x: number; y: number; kind: FeatureKind; ref?: string; label?: string }
export type FeatureKind =
  | 'exit' | 'way' | 'terminal' | 'warhead' | 'refinery' | 'shop' | 'restaurant' | 'insurer' | 'auction'
  | 'workshop' | 'office' | 'clinic' | 'altar' | 'spring' | 'archive' | 'overwatch';
export interface MapZone { id: string; kind: string; x: number; y: number; w: number; h: number; sealed?: boolean; label?: string }

// ============================================================ Phase 2 — parascience & biology
export interface Health {
  hp: number;
  maxHp: number;
  dead: boolean;
  cause?: string;
  regen: number;
  armor: number;
}
export interface Hume {
  /** Interior Humes (h_i), absolute units. */
  hi: number;
  /** Current willpower in Bretons. */
  bretons: number;
  maxBretons: number;
  /** Accumulated Scranton Reality Anchor exposure. */
  anchorExposure: number;
  /** Ticks remaining during which ontokinesis is locked by an SRA field. */
  lockedUntil: number;
}
export interface Thauma { eve: number; maxEve: number; regen: number }
export interface Faith { devotion: number; deity: string; charge: number }
export interface Cognition {
  /** Cognitive Resistance Value. */
  crv: number;
  /** Current mnestic protection level 0..4 (W=1, X=2, Y=3, Z=4). */
  mnestic: number;
  strain: number;
  /** Ennui (Class E) complacency active until tick. */
  complacentUntil: number;
  morale: number;
}
export interface Episode {
  id: number;
  tick: number;
  text: string;
  tags: string[];
  subject?: string;
  implicit: boolean;
  origin: 'real' | 'implanted';
  doubted: boolean;
  anomalous: boolean;
}
export interface Memory {
  episodes: Episode[];
  nextId: number;
  anterogradeUntil: number;
  recallBlockedUntil: number;
  fugue: boolean;
  identity: string;
  persona?: string;
}
export interface Dose {
  drug: string;
  mg: number;
  route: Route;
  onsetAt: number;
  appliedAt: number | null;
  expiresAt: number;
  target?: string;
  by?: EntityId;
}
export interface Pharma { doses: Dose[]; toxicity: number; seizureAt: number | null }
export interface Narrative { weight: number }
export interface TemporalSink { active: boolean }
export interface Pistiphage { rate: number }
export interface RealityAnchor { mode: 'portable' | 'buoy' | 'chamber'; strength: number; radius: number; active: boolean }
export interface StatusEffect { id: string; until: number; magnitude: number; note?: string }
export interface Status { effects: StatusEffect[] }
export interface Traits { list: string[] }

// ============================================================ Phase 3 — entities & progression
export interface Actor { species: string; overlays: string[]; age: number; lifespanYears: number; sapient: boolean }
export type Stats = Record<StatId, number>;
export type Skills = Record<SkillId, number>;
export interface Abilities { list: string[]; cooldowns: Record<string, number> }
export interface ItemStack { uid: number; id: string; qty: number; charges?: number; note?: string; link?: EntityId }
export interface Inventory { items: ItemStack[]; equipped: Record<string, number>; nextUid: number }
export interface Wallet { cash: number; budget: number }
export interface Membership { faction: string; rank: number; covert: boolean; since: number }
export interface Affiliation {
  memberships: Membership[];
  reputation: Record<string, number>;
  clearance: number;
  department?: string;
  mtf?: string;
  /** Wanted level per hunting faction (0..100). */
  wanted: Record<string, number>;
}
export interface Career { occupation: string; track: string; rankIndex: number; merit: number; title: string }
export interface Augments { installed: string[] }
export interface VeilProfile { signature: number; heat: number }
export interface Player { createdTick: number; deaths: number; legacy: number }
export interface Npc {
  role: string;
  blueprint: string;
  ai: string;
  faction: string;
  home?: { x: number; y: number };
  target?: EntityId;
  state: string;
  squad?: string;
  objective?: { x: number; y: number; district: string };
  hostileTo?: string[];
  talkedTo?: boolean;
  until?: number;
}
export interface Digital { networkOnly: boolean }
export interface Disguise { as: string; until: number }
export interface Combatant { skill: number; damage: number; damageType: string; range: number; baseArmor: number }

// ============================================================ Phase 4 — atlas & facilities
export interface ItemPile { items: ItemStack[] }
export interface Transit { from: string; to: string; via: string; arrivesAt: number }

// ============================================================ Phase 6 — anomalies
export type AnomalyStatus = 'contained' | 'breached' | 'neutralized' | 'uncontained' | 'dormant';
export interface Anomaly {
  scp: string;
  status: AnomalyStatus;
  integrity: number;
  cell: { x: number; y: number; w: number; h: number } | null;
  home: string;
  state: Record<string, number | string | boolean>;
}

export interface ComponentMap {
  Position: Position;
  Name: Name;
  Glyph: Glyph;
  Initiative: Initiative;
  Wanderer: Wanderer;
  Blocker: Blocker;
  Tags: Tags;
  Health: Health;
  Hume: Hume;
  Thauma: Thauma;
  Faith: Faith;
  Cognition: Cognition;
  Memory: Memory;
  Pharma: Pharma;
  Narrative: Narrative;
  TemporalSink: TemporalSink;
  Pistiphage: Pistiphage;
  RealityAnchor: RealityAnchor;
  Status: Status;
  Traits: Traits;
  Actor: Actor;
  Stats: Stats;
  Skills: Skills;
  Abilities: Abilities;
  Inventory: Inventory;
  Wallet: Wallet;
  Affiliation: Affiliation;
  Career: Career;
  Augments: Augments;
  VeilProfile: VeilProfile;
  Player: Player;
  Npc: Npc;
  Digital: Digital;
  Disguise: Disguise;
  Combatant: Combatant;
  ItemPile: ItemPile;
  Transit: Transit;
  Anomaly: Anomaly;
}
export type ComponentName = keyof ComponentMap & string;

// ============================================================ Resources (world singletons)
export interface WorldConfig {
  humePreset: 'classic' | 'modern' | 'legacy';
  humeBaseline: number;
  scp001: string[];
  playerId: EntityId;
  startYear: number;
  canon: Record<string, string | number | boolean>;
  macroInterval: number;
}
export interface FieldState {
  /** Exterior Humes as a multiplier of the baseline. */
  he: number;
  akiva: number;
  arad: number;
  narrative: number;
  /** Reality fracture depth (absolute Humes subtracted from readings). */
  fracture: number;
  memetic: number;
  network: boolean;
  /** Values the field relaxes toward when undisturbed. */
  base: { he: number; akiva: number; narrative: number };
}
export interface LocationState {
  generated: boolean;
  destroyed: boolean;
  lockdown: boolean;
  decon: Record<string, number>;
  warhead: { armed: boolean; detonateAt: number | null } | null;
  control: string;
  containment: number;
  population: number;
  alert: number;
  lastRaid: number;
}
export interface VeilState { global: number; regional: Record<string, number>; leaks: number; coverups: number }
export interface EraState { current: string; mixed: string[]; history: { era: string; tick: number }[] }
export interface GoIState { status: string; strength: number; transformedInto?: string; lastOp: string; ops: number }
export interface KClassState {
  active: string[];
  history: { id: string; tick: number }[];
  scheduled: { id: string; at: number }[];
  recoveries: number;
}
export interface CouncilSeat {
  seat: number;
  name: string;
  holder: 'npc' | 'player' | 'vacant' | 'puppet';
  entity?: EntityId;
  loyalty: number;
  leverage: number;
  violations: number;
  evidence: number;
  dossier: string;
  vacatedBy?: EntityId;
}
export interface CouncilState {
  seats: CouncilSeat[];
  administrator: { holder: 'unknown' | 'player' | 'npc'; name: string };
  playerSeat: number | null;
  pathway: string | null;
  votes: { motion: string; tick: number; passed: boolean }[];
}
export interface Mission {
  id: number;
  faction: string;
  kind: 'recontain' | 'test' | 'amnesticize' | 'retrieve' | 'escort' | 'raid' | 'investigate' | 'deliver' | 'leak' | 'ritual';
  title: string;
  location: string;
  target?: string;
  reward: { cash: number; merit: number; rep: number };
  deadline: number;
  status: 'open' | 'active' | 'done' | 'failed';
  progress: number;
  need: number;
}
export interface EconomyState {
  auctionDay: number;
  lots: Record<string, { item: string; price: number; sold: boolean }[]>;
  policies: { id: string; holder: EntityId; since: number; lastPayoutDay?: number }[];
  frontCompanyIncome: number;
  treasury: number;
}
export interface RegistryState {
  procedural: SCPDef[];
  discovered: string[];
  tests: { a: string; b: string; result: string; tick: number }[];
  /** SCP id → entity id for spawned actor/item anomalies (prevents duplicate spawns). */
  entities: Record<string, EntityId>;
  /** Runtime secondary-class overrides from Isorropia cross-testing. */
  overrides: Record<string, string>;
  /** Player-constructed Sites (Overwatch). */
  sites: import('../content/types.ts').LocationDef[];
}
export interface DispatchOrder { id: number; unit: string; district: string; reason: string; signature: string; at: number; target?: EntityId; resolved: boolean }
export interface DispatchState { nextId: number; orders: DispatchOrder[] }
export interface DeathState { pending: boolean; options: string[]; cause: string; tick: number }

export interface ResourceMap {
  log: LogState;
  maps: Record<string, DistrictMap>;
  config: WorldConfig;
  fields: Record<string, FieldState>;
  atlas: Record<string, LocationState>;
  veil: VeilState;
  era: EraState;
  gois: Record<string, GoIState>;
  diplomacy: Record<string, number>;
  metrics: Record<string, number>;
  flags: Record<string, boolean>;
  kclass: KClassState;
  council: CouncilState;
  missions: { nextId: number; list: Mission[] };
  economy: EconomyState;
  registry: RegistryState;
  dispatch: DispatchState;
  noosphere: Record<string, number>;
  death: DeathState;
  /** Generic scratch for the Phase 1 gate and tests. */
  counters: Record<string, number>;
}
export type ResourceName = keyof ResourceMap & string;

export type { Layer };
