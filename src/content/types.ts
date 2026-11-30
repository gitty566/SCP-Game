/**
 * Content definition interfaces — the data contract between JSON/YAML content
 * modules (content/*.json, mods) and the simulation engine.
 *
 * Every definition here has a matching JSON Schema in /schemas. Content is
 * validated against those schemas at load time (see src/core/registry.ts), so
 * a mod can add or override any Era, Species, GOC Threat Type, Occupation,
 * Department, MTF, GoI, Location, Way, Drug, Item, SCP, SCP-001 world-seed or
 * K-Class scenario without touching engine code.
 */

export type StatId = 'str' | 'agi' | 'int' | 'wil' | 'cha';
export const STAT_IDS: readonly StatId[] = ['str', 'agi', 'int', 'wil', 'cha'];

export type SkillId =
  | 'firearms' | 'melee' | 'science' | 'medicine' | 'thaumaturgy' | 'theology'
  | 'occult' | 'stealth' | 'diplomacy' | 'hacking' | 'engineering' | 'memetics';
export const SKILL_IDS: readonly SkillId[] = [
  'firearms', 'melee', 'science', 'medicine', 'thaumaturgy', 'theology',
  'occult', 'stealth', 'diplomacy', 'hacking', 'engineering', 'memetics',
];

/** Additive modifiers applied by species, overlays, augments and items. */
export interface Modifiers {
  stats?: Partial<Record<StatId, number>>;
  skills?: Partial<Record<SkillId, number>>;
  hp?: number;
  crv?: number;
  eve?: number;
  eveRegen?: number;
  bretons?: number;
  /** Multiplier applied to interior Humes (h_i). 0.1 = ontological vacuum. */
  humeInteriorMult?: number;
  akiva?: number;
  veilSignature?: number;
  narrative?: number;
  regen?: number;
  armor?: number;
}

export interface Glyph { char: string; color: string }

// ---------------------------------------------------------------- Eras
export type VeilState = 'pre-veil' | 'forming' | 'intact' | 'strained' | 'lifted';
export type HumePreset = 'classic' | 'modern' | 'legacy';

export interface EraDef {
  id: string;
  name: string;
  ordinal: number;
  years: [number, number];
  defaultStartYear: number;
  techTier: number;
  veilState: VeilState;
  startingVeil: number;
  humePreset?: HumePreset;
  description: string;
  flags?: string[];
}

// ---------------------------------------------------------------- Species & overlays
export interface SpeciesDef {
  id: string;
  name: string;
  latin?: string;
  description: string;
  baseStats: Record<StatId, number>;
  modifiers?: Modifiers;
  traits: string[];
  veilSignature: number;
  amnesticCompatibility: number;
  lifespanYears: number;
  physical: boolean;
  hostileFactions?: string[];
  friendlyFactions?: string[];
  glyph?: Glyph;
  canonNotes?: string;
}

export interface ThreatTypeDef {
  id: string;
  name: string;
  designation: string;
  color: string;
  description: string;
  modifiers?: Modifiers;
  abilities: string[];
  traits: string[];
  signature: { kant: number; akiva: number; eve: number; memetic?: number };
  arl: number;
  hunters: string[];
}

// ---------------------------------------------------------------- Occupations & institutions
export type OccupationCategory =
  | 'foundation' | 'class-d' | 'civilian' | 'enclave' | 'corporate' | 'government' | 'goi' | 'anomalous';

export interface OccupationDef {
  id: string;
  name: string;
  category: OccupationCategory;
  description: string;
  faction?: string;
  department?: string;
  mtf?: string;
  rank: string;
  clearance: number;
  startLocation: string;
  skills?: Partial<Record<SkillId, number>>;
  items: string[];
  cash: number;
  merit?: number;
  covertMemberships?: string[];
  tags?: string[];
}

export interface DepartmentDef {
  id: string;
  name: string;
  hq?: string;
  description: string;
  tools?: string[];
  abilities?: string[];
  minClearance: number;
  administrative?: boolean;
  canonGap?: boolean;
}

export type SignatureKind =
  | 'hume' | 'thaumic' | 'theological' | 'memetic' | 'antimemetic' | 'biological' | 'temporal'
  | 'narrative' | 'extraterrestrial' | 'narcotic' | 'ethics-violation' | 'o5-threat' | 'spatial' | 'general';

export interface MtfDef {
  id: string;
  designation: string;
  nickname: string;
  reportsTo: 'o5' | 'ethics' | 'site' | 'department';
  description: string;
  triggers: SignatureKind[];
  loadout: string[];
  squadSize: number;
  skill: number;
  editable?: boolean;
  canonGap?: boolean;
}

export interface CareerTrackDef {
  id: string;
  faction: string;
  ranks: { id: string; name: string; clearance: number; merit: number; perks?: string[] }[];
}

// ---------------------------------------------------------------- Groups of Interest
export type GoIStatus = 'inactive' | 'nascent' | 'active' | 'splintered' | 'precursor' | 'transformed' | 'defunct';
export type GoICategory =
  | 'foundation' | 'insurgent' | 'government' | 'precursor' | 'corporate' | 'religious' | 'educational'
  | 'artistic' | 'online' | 'nonprofit' | 'criminal' | 'alternate' | 'international' | 'anomalous';
export type OpKind = 'raid' | 'recruit' | 'leak' | 'coverup' | 'research' | 'ritual' | 'trade' | 'hunt';

export interface GoIDef {
  id: string;
  name: string;
  short?: string;
  category: GoICategory;
  description: string;
  hq?: string;
  eraStatus: Record<string, GoIStatus>;
  transforms?: { era: string; into: string }[];
  parent?: string;
  ideology: {
    veil: 'maintain' | 'neutral' | 'break';
    anomalies: 'contain' | 'destroy' | 'exploit' | 'liberate' | 'worship' | 'study' | 'protect';
  };
  strength: number;
  ops: Partial<Record<OpKind, number>>;
  relations?: Record<string, number>;
  playable: boolean;
  ranks: string[];
  glyph?: Glyph;
  canonGap?: boolean;
}

// ---------------------------------------------------------------- Atlas
export type LocationKind = 'site' | 'area' | 'nexus' | 'freeport' | 'realm' | 'region' | 'joint-site';
export type Layer = 'baseline' | 'nexus' | 'freeport' | 'extradimensional' | 'cosmic' | 'off-world';
export type SectorKind =
  | 'entrance' | 'admin' | 'research' | 'containment' | 'storage' | 'medical' | 'security'
  | 'unit-bio' | 'unit-dimensional' | 'warhead' | 'overwatch' | 'archive' | 'barracks' | 'reliquary'
  | 'server' | 'workshop' | 'hangar';

export interface LocationField {
  hume?: number;
  akiva?: number;
  narrative?: number;
  arad?: number;
  network?: boolean;
}

export interface LocationDef {
  id: string;
  name: string;
  designation?: string;
  kind: LocationKind;
  layer: Layer;
  region: string;
  coords: [number, number];
  cover?: string;
  description: string;
  template: 'facility' | 'town' | 'realm' | 'region';
  sectors?: SectorKind[];
  contains?: string[];
  supervisingSite?: string;
  control: string;
  clearanceToEnter?: number;
  access: 'mundane' | 'way-only' | 'restricted' | 'dream' | 'periodic';
  field?: LocationField;
  nuke?: boolean;
  population: number;
  eras?: string[];
  nexusClass?: string;
  veilRule: 'covert' | 'enclave' | 'open';
  gois?: string[];
  shops?: string[];
  protected?: boolean;
  tags?: string[];
  canonGap?: boolean;
}

export interface KnockRequirements {
  eve?: number;
  item?: string;
  skill?: [SkillId, number];
  timeOfDay?: 'day' | 'night';
  species?: string[];
  overlays?: string[];
  faction?: string[];
  dayInterval?: number;
}

export interface WayDef {
  id: string;
  from: string;
  to: string;
  knock: { description: string; requires?: KnockRequirements };
  bidirectional: boolean;
  travelTicks: number;
  eras?: string[];
  canonGap?: boolean;
}

// ---------------------------------------------------------------- Pharmacology, items, rituals
export type DrugEffect =
  | 'general-retrograde' | 'regressive-retrograde' | 'targeted-retrograde' | 'progressive-retrograde'
  | 'ennui' | 'fugue' | 'gaslighting' | 'anterograde' | 'transient' | 'mnestic' | 'mnestic-terminal';
export type Route = 'oral' | 'inhalant' | 'iv';

export interface DrugDef {
  id: string;
  class: string;
  kind: 'amnestic' | 'mnestic';
  name: string;
  effect: DrugEffect;
  description: string;
  standardDose: number;
  mgPerDay?: number;
  risk: string;
  sideEffectChance?: number;
  requiresSiteHardware?: boolean;
  ethicsRestricted?: boolean;
  mnesticLevel?: number;
  strain?: number;
  fatal?: { minTicks: number; maxTicks: number };
}

export type ItemKind =
  | 'weapon' | 'armor' | 'tool' | 'sensor' | 'drug' | 'consumable' | 'cyberware' | 'evidence'
  | 'anomalous' | 'material' | 'key' | 'digital' | 'device';

export interface ItemEffect {
  kind: 'heal' | 'eve' | 'crv' | 'cure' | 'longevity' | 'buff' | 'akiva' | 'bretons' | 'merit';
  amount: number;
  duration?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  description: string;
  value: number;
  slot?: 'hand' | 'body' | 'head' | 'eyes' | 'implant';
  damage?: number;
  damageType?: 'ballistic' | 'melee' | 'thaumic' | 'eigen' | 'fire' | 'memetic';
  armor?: number;
  charges?: number;
  tags?: string[];
  effects?: ItemEffect[];
  drug?: string;
  anomaly?: string;
  digital?: boolean;
  glyph?: Glyph;
}

export interface RitualDef {
  id: string;
  name: string;
  school: 'thaumaturgy' | 'theurgy' | 'sarkic' | 'mekhanite' | 'oneiric' | 'necromancy';
  description: string;
  eveCost: number;
  akivaCost?: number;
  hpCost?: number;
  difficulty: number;
  range: number;
  effect: { kind: 'heal' | 'harm' | 'ward' | 'scry' | 'bind' | 'detect' | 'empower' | 'transfer'; power: number };
}

export interface AugmentDef {
  id: string;
  name: string;
  tree: string;
  description: string;
  cost: { cash?: number; merit?: number; eve?: number };
  prereqs?: string[];
  requires?: { species?: string[]; overlays?: string[]; faction?: string[]; location?: string[] };
  modifiers?: Modifiers;
  grantsAbilities?: string[];
  grantsOverlayAt?: { overlay: string; count: number };
  incompatibleWith?: string[];
}

// ---------------------------------------------------------------- Entity blueprints
export interface EntityBlueprint {
  id: string;
  name: string;
  species?: string;
  overlays?: string[];
  faction?: string;
  role: 'guard' | 'researcher' | 'staff' | 'civilian' | 'class-d' | 'operative' | 'overseer' | 'merchant' | 'cultist' | 'creature' | 'recruiter';
  ai: 'idle' | 'wander' | 'guard' | 'hunter' | 'squad' | 'civilian' | 'merchant';
  glyph: Glyph;
  hp: number;
  skill: number;
  items?: string[];
  components?: Record<string, unknown>;
  tags?: string[];
}

// ---------------------------------------------------------------- Anomalies
export type ContainmentClass = 'safe' | 'euclid' | 'keter' | 'neutralized' | 'pending' | 'explained' | 'esoteric';
export type SecondaryClass =
  | 'thaumiel' | 'apollyon' | 'archon' | 'cernunnos' | 'hiemal' | 'tiamat' | 'ticonderoga'
  | 'decommissioned' | 'uncontained' | 'maksur' | 'aegis' | 'entos';
export type DisruptionClass = 'dark' | 'vlam' | 'keneq' | 'ekhi' | 'amida';
export type RiskClass = 'notice' | 'caution' | 'warning' | 'danger' | 'critical';

export interface ACSRating {
  clearance: number;
  containment: ContainmentClass;
  secondary?: SecondaryClass | null;
  disruption: DisruptionClass;
  risk: RiskClass;
}

export interface HazardDef {
  kind: 'cognitohazard' | 'infohazard' | 'antimeme';
  channel: 'visual' | 'auditory' | 'textual' | 'conceptual';
  strength: number;
  effect: 'kill' | 'compel' | 'madness' | 'forget' | 'reveal';
  scrambleable?: boolean;
}

export interface SCPDef {
  id: string;
  designation: string;
  name: string;
  series: number;
  acs: ACSRating;
  manifestation: 'actor' | 'item' | 'location' | 'global';
  behavior: { template: string; params?: Record<string, number | string | boolean> };
  home?: string;
  activeEras?: string[];
  glyph?: Glyph;
  signature: Partial<Record<SignatureKind, number>>;
  hazards?: HazardDef[];
  stats?: { hp?: number; damage?: number; speed?: number; armor?: number };
  summary: string;
  procedures?: string;
  tags?: string[];
  flagship?: boolean;
  source?: string;
  canonNotes?: string;
  canonGap?: boolean;
}

export interface SCP001SeedDef {
  id: string;
  title: string;
  proposer: string;
  summary: string;
  modifiers: Record<string, number>;
  flags?: string[];
  source: string;
}

// ---------------------------------------------------------------- K-Class scenarios
export type Condition =
  | { metric: string; op: '>=' | '<=' | '>' | '<' | '=='; value: number }
  | { all: Condition[] }
  | { any: Condition[] }
  | { flag: string };

export type ScenarioEffect =
  | { kind: 'set-metric'; metric: string; value: number }
  | { kind: 'add-metric'; metric: string; value: number }
  | { kind: 'set-flag'; flag: string }
  | { kind: 'veil'; value: number }
  | { kind: 'destroy-layer'; layer: Layer; fraction: number }
  | { kind: 'kill-unprotected'; fraction: number; protectedBy: string[] }
  | { kind: 'unlock-location'; location: string }
  | { kind: 'schedule'; scenario: string; afterTicks: number }
  | { kind: 'faction-strength'; faction: string; value: number };

export interface KClassDef {
  id: string;
  code: string;
  name: string;
  description: string;
  trigger: Condition;
  effects: ScenarioEffect[];
  continuation: { modes: string[]; description: string };
  recoverable: boolean;
  recoveryVia?: string[];
  canonBasis: 'primary' | 'secondary';
  precedence: number;
}

// ---------------------------------------------------------------- ACS taxonomy
export interface ACSTaxonomy {
  clearance: { level: number; abbr: string; name: string; description: string }[];
  containment: { id: ContainmentClass; name: string; description: string; driftPerHour: number }[];
  secondary: { id: SecondaryClass; name: string; description: string }[];
  disruption: { id: DisruptionClass; rank: number; name: string; veilDrainPerHour: number; description: string }[];
  risk: { id: RiskClass; rank: number; name: string; lethality: number; description: string }[];
}

// ---------------------------------------------------------------- Procedural generation & Isorropia
export interface ProcgenTables {
  triggers: { id: string; text: string }[];
  vectors: { id: string; text: string; signature: SignatureKind; template: string; manifestation: SCPDef['manifestation'] }[];
  flaws: { id: string; text: string; driftMult: number }[];
  origins: { id: string; faction: string | null; text: string }[];
  forms: string[];
  adjectives: string[];
}

export interface IsorropiaRule {
  a: string;
  b: string;
  result: 'hiemal' | 'thaumiel' | 'inert' | 'amplified' | 'cascade-breach' | 'neutralized';
  chance: number;
  note: string;
}

// ---------------------------------------------------------------- Economy
export interface EconomyDef {
  menus: { id: string; name: string; price: number; effect: ItemEffect; description: string }[];
  insurance: { id: string; name: string; premium: number; payout: number; covers: ('death' | 'injury' | 'anomalous')[]; description: string }[];
  recipes: { id: string; name: string; inputs: string[]; output: string; skill: [SkillId, number]; station: string; description: string }[];
  refinery: { input: string; setting: 'rough' | 'coarse' | '1:1' | 'fine' | 'very fine'; output: string | null; note?: string }[];
  vendors: { id: string; faction: string; name: string; stock: string[]; markup: number }[];
}

export interface NameTables {
  given: string[];
  family: string[];
  callsigns: string[];
  overseerTitles: string[];
}

/**
 * A pixel-grid sprite supplied by content (mods): each frame is 16 rows of 16
 * characters; '.' is transparent and every other character maps through the
 * palette. An id equal to a built-in key (e.g. "scp:scp-173") replaces it.
 */
export interface SpriteDef {
  id: string;
  label?: string;
  category?: string;
  palette: Record<string, string>;
  frames: string[][];
}

/** A content pack: the unit of loading for both core content and mods. */
export interface ContentPack {
  id: string;
  name?: string;
  version?: string;
  eras?: EraDef[];
  species?: SpeciesDef[];
  threatTypes?: ThreatTypeDef[];
  occupations?: OccupationDef[];
  departments?: DepartmentDef[];
  mtfs?: MtfDef[];
  careers?: CareerTrackDef[];
  gois?: GoIDef[];
  locations?: LocationDef[];
  ways?: WayDef[];
  drugs?: DrugDef[];
  items?: ItemDef[];
  rituals?: RitualDef[];
  augments?: AugmentDef[];
  blueprints?: EntityBlueprint[];
  scps?: SCPDef[];
  scp001Seeds?: SCP001SeedDef[];
  kclass?: KClassDef[];
  acs?: ACSTaxonomy;
  procgen?: ProcgenTables;
  isorropia?: IsorropiaRule[];
  economy?: EconomyDef;
  names?: NameTables;
  sprites?: SpriteDef[];
}
