/**
 * Character generation for players and NPCs.
 *
 * Species, GOC threat overlays and occupation stay decoupled. Every
 * combination yields a valid actor. Combinations that canon would find odd
 * (a .aic Class-D, a Type Beige thaumatologist) are adapted and the
 * adaptation is recorded in the returned notes, never rejected.
 */
import type { World } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Rng } from '../core/rng.ts';
import type { EntityId } from '../core/components.ts';
import type { EntityBlueprint, OccupationDef, SpeciesDef, ThreatTypeDef } from '../content/types.ts';
import { humeBaseline } from '../parascience/fields.ts';
import { newMemory, remember } from '../parascience/memory.ts';
import { addTrait } from '../parascience/biology.ts';
import { applyModifiers, emptySkills } from './stats.ts';
import { addItem, autoEquip, canHold } from './inventory.ts';
import { adjustReputation, adjustWanted, ensureAffiliation } from './factions.ts';

export interface CharacterSpec {
  name: string;
  species: string;
  overlays?: string[];
  occupation: string;
  player?: boolean;
  age?: number;
  /** Optional placement; the atlas layer places actors at their start location otherwise. */
  position?: { district: string; x: number; y: number };
}

export interface CharacterResult { id: EntityId; notes: string[] }

const DIGITAL_KIT = ['aic-subroutine', 'aic-firewall', 'aic-scanner'];
const PHYSICAL_OVERLAYS = new Set(['beige', 'red', 'pink', 'white', 'silver', 'grey', 'indigo', 'cyan']);

/** Apply a GOC threat overlay (chargen or mid-campaign acquisition). Returns notes. */
export function applyOverlay(world: World, content: ContentRegistry, id: EntityId, overlayId: string): string[] {
  const notes: string[] = [];
  const o = content.get('threatTypes', overlayId);
  const actor = world.get(id, 'Actor');
  if (!o || !actor) return [`unknown overlay '${overlayId}'`];
  if (actor.overlays.includes(o.id)) return notes;
  actor.overlays.push(o.id);
  for (const t of o.traits) addTrait(world, id, t);
  addTrait(world, id, 'anomalous');
  const ab = world.get(id, 'Abilities') ?? world.add(id, 'Abilities', { list: [], cooldowns: {} });
  for (const a of o.abilities) if (!ab.list.includes(a)) ab.list.push(a);
  applyModifiers(world, id, o.modifiers);
  const v = world.get(id, 'VeilProfile');
  if (v) v.signature = Math.min(100, v.signature + o.arl * 8);
  if (o.id === 'black') {
    const f = world.get(id, 'Faith') ?? world.add(id, 'Faith', { devotion: 0, deity: 'self', charge: 0 });
    f.devotion = Math.max(f.devotion, 80);
    f.deity = 'self';
    f.charge = Math.max(f.charge, 40);
  }
  if (o.id === 'grey') {
    const h = world.get(id, 'Health');
    if (h) h.regen = Math.max(0, h.regen - 0.05);
  }
  const species = content.get('species', actor.species);
  if (species && !species.physical && PHYSICAL_OVERLAYS.has(o.id)) {
    notes.push(`${o.name} (${o.designation}) is expressed as a data analogue in a non-physical ${species.name}.`);
  }
  return notes;
}

function deityFor(occupation: OccupationDef, species: SpeciesDef): string {
  if (occupation.faction === 'church-broken-god' || species.id === 'mekhanite') return 'Mekhane';
  if (occupation.faction === 'sarkic-cults' || species.id === 'sarkic') return 'Yaldabaoth';
  if (occupation.faction === 'children-scarlet-king') return 'the Scarlet King';
  return 'the Divine (unspecified)';
}

export function careerTrackFor(content: ContentRegistry, faction: string | undefined): string {
  if (!faction) return 'generic';
  const t = content.list('careers').find((c) => c.id === faction || (c.faction === faction && c.id !== 'generic'));
  return t?.id ?? 'generic';
}

export function rankIndexFor(content: ContentRegistry, track: string, clearance: number, merit: number): number {
  const t = content.get('careers', track);
  if (!t) return 0;
  let idx = 0;
  t.ranks.forEach((r, i) => {
    if (track === 'foundation' ? r.clearance <= clearance : r.merit <= merit) idx = i;
  });
  return idx;
}

export function createCharacter(world: World, content: ContentRegistry, spec: CharacterSpec, rng: Rng): CharacterResult {
  const species = content.must('species', spec.species);
  const occupation = content.must('occupations', spec.occupation);
  const overlays: ThreatTypeDef[] = (spec.overlays ?? []).map((o) => content.must('threatTypes', o));
  const notes: string[] = [];
  const id = world.create();
  const baseline = humeBaseline(world);

  world.add(id, 'Name', { name: spec.name, title: occupation.rank });
  world.add(id, 'Actor', { species: species.id, overlays: [], age: spec.age ?? rng.int(19, 52), lifespanYears: species.lifespanYears, sapient: true });
  world.add(id, 'Stats', { ...species.baseStats });
  const skills = emptySkills();
  for (const [k, v] of Object.entries(occupation.skills ?? {})) skills[k as keyof typeof skills] += v;
  world.add(id, 'Skills', skills);
  const st = species.baseStats;
  world.add(id, 'Health', { hp: 20 + st.str * 2, maxHp: 20 + st.str * 2, dead: false, regen: 0.1, armor: 0 });
  world.add(id, 'Hume', { hi: baseline, bretons: 0, maxBretons: 0, anchorExposure: 0, lockedUntil: 0 });
  world.add(id, 'Cognition', { crv: st.wil * 4, mnestic: 0, strain: 0, complacentUntil: 0, morale: 0 });
  world.add(id, 'Thauma', { eve: st.int * 2, maxEve: st.int * 2, regen: 0.02 });
  world.add(id, 'Traits', { list: [...species.traits] });
  world.add(id, 'Abilities', { list: [], cooldowns: {} });
  world.add(id, 'Inventory', { items: [], equipped: {}, nextUid: 1 });
  world.add(id, 'Wallet', { cash: occupation.cash, budget: occupation.category === 'foundation' ? occupation.clearance * 1000 : 0 });
  world.add(id, 'VeilProfile', { signature: species.veilSignature, heat: 0 });
  world.add(id, 'Combatant', { skill: 0, damage: 2, damageType: 'melee', range: 1, baseArmor: 0 });
  world.add(id, 'Status', { effects: [] });
  world.add(id, 'Memory', newMemory(spec.name));
  if (species.id !== 'human') addTrait(world, id, 'anomalous');

  applyModifiers(world, id, species.modifiers);
  for (const o of overlays) notes.push(...applyOverlay(world, content, id, o.id));

  // Abilities from occupation tags, department and species traits.
  const ab = world.get(id, 'Abilities')!;
  const grant = (a: string) => { if (!ab.list.includes(a)) ab.list.push(a); };
  for (const t of occupation.tags ?? []) if (t.startsWith('school:')) grant(t);
  if (occupation.department) for (const a of content.get('departments', occupation.department)?.abilities ?? []) grant(a);
  if (species.traits.includes('biothaumaturgy') || species.traits.includes('innate-eve')) grant('school:thaumaturgy');
  if (species.traits.includes('blood-ritual')) grant('school:sarkic');
  if (species.traits.includes('mechanical-faith')) grant('school:mekhanite');
  if (species.traits.includes('fleshcraft')) grant('school:sarkic');
  if (species.traits.includes('innate-ways') || species.traits.includes('glamour')) grant('knock-sense');

  // Faith.
  if ((occupation.tags ?? []).includes('faith') || ab.list.includes('school:theurgy') || ab.list.includes('school:mekhanite')) {
    const f = world.get(id, 'Faith') ?? world.add(id, 'Faith', { devotion: 0, deity: deityFor(occupation, species), charge: 0 });
    f.devotion = Math.max(f.devotion, 40 + st.wil * 3);
    f.charge = Math.max(f.charge, 20);
    if (f.deity === 'unspecified') f.deity = deityFor(occupation, species);
  }

  // Narrative & temporal.
  if ((occupation.tags ?? []).includes('narrative')) applyModifiers(world, id, { narrative: 3 });
  if ((occupation.tags ?? []).includes('temporal') || occupation.items.includes('temporal-sink')) world.add(id, 'TemporalSink', { active: true });

  // Digital lineages.
  const digital = species.traits.includes('digital');
  if (digital) {
    world.add(id, 'Digital', { networkOnly: species.traits.includes('network-bound') });
    const h = world.get(id, 'Health')!;
    h.regen = 0.3;
  }

  // Inventory.
  for (const itemId of occupation.items) {
    if (canHold(world, content, id, itemId)) addItem(world, content, id, itemId);
    else notes.push(`${content.get('items', itemId)?.name ?? itemId} has no digital equivalent and stays in storage.`);
  }
  if (digital) for (const d of DIGITAL_KIT) addItem(world, content, id, d);
  if (world.get(id, 'Traits')!.list.includes('no-hands')) notes.push('Without hands, weapons stay in the inventory.');
  autoEquip(world, content, id);
  const cb = world.get(id, 'Combatant')!;
  const sk = world.get(id, 'Skills')!;
  cb.skill = Math.max(sk.firearms, sk.melee);

  // Affiliation & career.
  const aff = ensureAffiliation(world, id);
  aff.clearance = occupation.clearance;
  aff.department = occupation.department;
  aff.mtf = occupation.mtf;
  const track = careerTrackFor(content, occupation.faction);
  const merit = occupation.merit ?? 0;
  const rankIndex = rankIndexFor(content, track, occupation.clearance, merit);
  if (occupation.faction) {
    aff.memberships.push({ faction: occupation.faction, rank: rankIndex, covert: false, since: world.tick });
    adjustReputation(world, id, occupation.faction, 25);
  }
  for (const c of occupation.covertMemberships ?? []) {
    aff.memberships.push({ faction: c, rank: 0, covert: true, since: world.tick });
    adjustReputation(world, id, c, 20);
  }
  for (const f of species.friendlyFactions ?? []) adjustReputation(world, id, f, 15);
  for (const f of species.hostileFactions ?? []) { adjustReputation(world, id, f, -40); adjustWanted(world, id, f, 30); }
  world.add(id, 'Career', { occupation: occupation.id, track, rankIndex, merit, title: occupation.rank });

  // Veil heat for anomalous starts; immediate hunting for high-ARL overlays outside the Foundation.
  const maxArl = Math.max(0, ...overlays.map((o) => o.arl));
  const v = world.get(id, 'VeilProfile')!;
  v.heat = Math.round(v.signature * 0.3);
  if (maxArl >= 3) adjustWanted(world, id, 'goc', maxArl * 12);
  if (maxArl >= 4 && occupation.faction !== 'foundation') adjustWanted(world, id, 'foundation', 30);
  if ((occupation.tags ?? []).includes('wanted-foundation')) adjustWanted(world, id, 'foundation', 60);

  // Memories: implicit training plus background.
  const mem = world.get(id, 'Memory')!;
  const implanted = (occupation.tags ?? []).includes('implanted-memories');
  remember(world, id, `A childhood ${implanted ? 'that feels slightly rehearsed' : 'among ordinary things'}`, { tags: ['background'], origin: implanted ? 'implanted' : 'real', tick: world.tick - 525600 * 15 });
  for (const [k, val] of Object.entries(world.get(id, 'Skills')!)) {
    if (val >= 2) remember(world, id, `Training in ${k}`, { tags: ['skill', k], implicit: true, tick: world.tick - 525600 });
  }
  remember(world, id, `Began work as ${occupation.name}`, { tags: ['career', occupation.id], tick: world.tick - 10080 });
  mem.identity = spec.name;

  // Player / NPC wiring.
  world.add(id, 'Glyph', { char: species.glyph?.char ?? '@', color: spec.player ? '#ffffff' : (species.glyph?.color ?? '#e8e8e8'), z: 10 });
  world.add(id, 'Blocker', {});
  if (spec.player) {
    world.add(id, 'Player', { createdTick: world.tick, deaths: 0, legacy: 0 });
    if (world.hasRes('config')) world.res('config').playerId = id;
  }
  if (spec.position) world.move(id, spec.position.x, spec.position.y, spec.position.district);
  return { id, notes };
}

export function randomName(content: ContentRegistry, rng: Rng): string {
  const n = content.names;
  if (!n) return `Subject-${rng.int(1000, 9999)}`;
  return `${rng.pick(n.given)} ${rng.pick(n.family)}`;
}

/** Spawn an NPC from an EntityBlueprint. */
export function spawnNpc(
  world: World, content: ContentRegistry, blueprint: string | EntityBlueprint, district: string, x: number, y: number, rng: Rng,
  overrides: { name?: string; faction?: string; ai?: string; hostileTo?: string[]; squad?: string; target?: EntityId } = {},
): EntityId {
  const bp = typeof blueprint === 'string' ? content.must('blueprints', blueprint) : blueprint;
  const species = content.get('species', bp.species ?? 'human') ?? content.list('species')[0];
  const id = world.create();
  const name = overrides.name ?? (bp.role === 'class-d' ? `D-${rng.int(1000, 99999)}` : `${bp.name} ${randomName(content, rng).split(' ')[1] ?? ''}`.trim());
  world.add(id, 'Name', { name, title: bp.name });
  world.add(id, 'Actor', { species: species?.id ?? 'human', overlays: [], age: rng.int(20, 60), lifespanYears: species?.lifespanYears ?? 80, sapient: bp.role !== 'creature' });
  const stats = species ? { ...species.baseStats } : { str: 5, agi: 5, int: 5, wil: 5, cha: 5 };
  world.add(id, 'Stats', stats);
  const skills = emptySkills();
  skills.firearms = bp.skill;
  skills.melee = bp.skill;
  skills.stealth = Math.floor(bp.skill / 2);
  if (bp.role === 'researcher') skills.science = 4;
  world.add(id, 'Skills', skills);
  world.add(id, 'Health', { hp: bp.hp, maxHp: bp.hp, dead: false, regen: 0.05, armor: 0 });
  world.add(id, 'Hume', { hi: humeBaseline(world), bretons: 0, maxBretons: 0, anchorExposure: 0, lockedUntil: 0 });
  world.add(id, 'Cognition', { crv: stats.wil * 4, mnestic: 0, strain: 0, complacentUntil: 0, morale: 0 });
  world.add(id, 'Memory', newMemory(name));
  world.add(id, 'Traits', { list: [...(species?.traits ?? []), ...(bp.tags ?? [])] });
  world.add(id, 'Abilities', { list: [], cooldowns: {} });
  world.add(id, 'Inventory', { items: [], equipped: {}, nextUid: 1 });
  world.add(id, 'Combatant', { skill: bp.skill, damage: 2, damageType: 'melee', range: 1, baseArmor: 0 });
  world.add(id, 'Glyph', { ...bp.glyph, z: 5 });
  world.add(id, 'Blocker', {});
  world.add(id, 'Status', { effects: [] });
  const faction = overrides.faction ?? bp.faction ?? '';
  world.add(id, 'Npc', {
    role: bp.role, blueprint: bp.id, ai: overrides.ai ?? bp.ai, faction, home: { x, y }, state: 'idle',
    hostileTo: overrides.hostileTo ?? (bp.role === 'creature' ? ['all'] : undefined), squad: overrides.squad, target: overrides.target,
  });
  const aff = ensureAffiliation(world, id);
  if (faction) aff.memberships.push({ faction, rank: 0, covert: false, since: world.tick });
  if (species) applyModifiers(world, id, species.modifiers);
  for (const o of bp.overlays ?? []) applyOverlay(world, content, id, o);
  for (const it of bp.items ?? []) addItem(world, content, id, it);
  autoEquip(world, content, id);
  if (bp.components) {
    for (const [k, v] of Object.entries(bp.components)) world.add(id, k as never, structuredClone(v) as never);
  }
  world.move(id, x, y, district);
  return id;
}
