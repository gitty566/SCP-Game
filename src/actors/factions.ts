/**
 * Faction membership, covert affiliations, reputation, wanted levels and the
 * hostility resolver used by AI, combat and dispatch.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx } from '../core/kernel.ts';
import type { Affiliation, EntityId } from '../core/components.ts';
import { isAliveActor } from '../parascience/biology.ts';

export const HOSTILE_RELATION = -50;
export const WANTED_THRESHOLD = 50;

export function relKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Faction-to-faction relation: diplomacy resource overrides content defaults. */
export function relation(world: ReadonlyWorld, content: ContentRegistry, a: string, b: string): number {
  if (a === b) return 100;
  if (world.hasRes('diplomacy')) {
    const v = world.res('diplomacy')[relKey(a, b)];
    if (v !== undefined) return v;
  }
  const ga = content.get('gois', a), gb = content.get('gois', b);
  if (ga?.parent === b || gb?.parent === a) return 60;
  return ga?.relations?.[b] ?? gb?.relations?.[a] ?? 0;
}

export function ensureAffiliation(world: World, id: EntityId): Affiliation {
  return world.get(id, 'Affiliation') ?? world.add(id, 'Affiliation', { memberships: [], reputation: {}, clearance: 0, wanted: {} });
}

/** Factions an observer would publicly attribute this actor to. */
export function publicFactions(world: ReadonlyWorld, id: EntityId): string[] {
  const out: string[] = [];
  const npc = world.get(id, 'Npc');
  if (npc?.faction) out.push(npc.faction);
  const aff = world.get(id, 'Affiliation');
  if (aff) for (const m of aff.memberships) if (!m.covert && !out.includes(m.faction)) out.push(m.faction);
  return out;
}

export function allFactions(world: ReadonlyWorld, id: EntityId): string[] {
  const aff = world.get(id, 'Affiliation');
  const npc = world.get(id, 'Npc');
  const out = new Set<string>(aff?.memberships.map((m) => m.faction) ?? []);
  if (npc?.faction) out.add(npc.faction);
  return [...out];
}

export function isMember(world: ReadonlyWorld, id: EntityId, faction: string): boolean {
  return allFactions(world, id).includes(faction);
}

export function reputation(world: ReadonlyWorld, id: EntityId, faction: string): number {
  return world.get(id, 'Affiliation')?.reputation[faction] ?? 0;
}

export function adjustReputation(world: World, id: EntityId, faction: string, delta: number): number {
  const aff = ensureAffiliation(world, id);
  const v = Math.max(-100, Math.min(100, (aff.reputation[faction] ?? 0) + delta));
  aff.reputation[faction] = v;
  return v;
}

export function adjustWanted(world: World, id: EntityId, faction: string, delta: number): number {
  const aff = ensureAffiliation(world, id);
  const v = Math.max(0, Math.min(100, (aff.wanted[faction] ?? 0) + delta));
  if (v === 0) delete aff.wanted[faction]; else aff.wanted[faction] = v;
  return v;
}

/** Hostility resolver: aggro, creature hostility, wanted levels, diplomacy and species enmities. */
export function isHostile(world: ReadonlyWorld, content: ContentRegistry, a: EntityId, b: EntityId): boolean {
  if (a === b || !isAliveActor(world, a) || !isAliveActor(world, b)) return false;
  const na = world.get(a, 'Npc'), nb = world.get(b, 'Npc');
  if (na?.target === b || nb?.target === a) return true;
  if (na?.hostileTo?.includes('all') || nb?.hostileTo?.includes('all')) return true;
  const fa = publicFactions(world, a), fb = publicFactions(world, b);
  if (na?.hostileTo?.some((f) => fb.includes(f))) return true;
  if (nb?.hostileTo?.some((f) => fa.includes(f))) return true;
  const wa = world.get(a, 'Affiliation')?.wanted ?? {}, wb = world.get(b, 'Affiliation')?.wanted ?? {};
  for (const f of fa) if ((wb[f] ?? 0) >= WANTED_THRESHOLD) return true;
  for (const f of fb) if ((wa[f] ?? 0) >= WANTED_THRESHOLD) return true;
  for (const x of fa) for (const y of fb) if (relation(world, content, x, y) <= HOSTILE_RELATION) return true;
  const sa = content.get('species', world.get(a, 'Actor')?.species ?? '');
  const sb = content.get('species', world.get(b, 'Actor')?.species ?? '');
  if (sb?.hostileFactions?.some((f) => fa.includes(f))) return true;
  if (sa?.hostileFactions?.some((f) => fb.includes(f))) return true;
  return false;
}

export interface JoinOptions { covert?: boolean; rank?: number; force?: boolean }

/** Join a faction. Fails for unknown, unplayable or inactive factions unless forced. */
export function joinFaction(ctx: Ctx, id: EntityId, faction: string, opts: JoinOptions = {}): string | null {
  const w = ctx.world;
  const goi = ctx.content.get('gois', faction);
  if (!opts.force) {
    if (!goi) return `Unknown faction '${faction}'.`;
    if (!goi.playable) return `${goi.name} does not take recruits.`;
    if (w.hasRes('gois')) {
      const st = w.res('gois')[faction]?.status;
      if (st && !['active', 'splintered', 'nascent', 'precursor'].includes(st)) return `${goi.name} is ${st} in this era.`;
    }
    if (reputation(w, id, faction) < 0) return `${goi.name} does not trust you (reputation ${reputation(w, id, faction)}).`;
    if ((w.get(id, 'Affiliation')?.wanted[faction] ?? 0) > 0) return `${goi.name} wants you, but not as a member.`;
  }
  const aff = ensureAffiliation(w, id);
  const existing = aff.memberships.find((m) => m.faction === faction);
  if (existing) {
    if (existing.covert && !opts.covert) existing.covert = false;
    return null;
  }
  aff.memberships.push({ faction, rank: opts.rank ?? 0, covert: !!opts.covert, since: ctx.tick });
  adjustReputation(w, id, faction, 10);
  ctx.emit({ type: 'joined', entity: id, faction, covert: !!opts.covert });
  return null;
}

export function leaveFaction(ctx: Ctx, id: EntityId, faction: string, betrayal = false): void {
  const w = ctx.world;
  const aff = w.get(id, 'Affiliation');
  if (!aff) return;
  const before = aff.memberships.length;
  aff.memberships = aff.memberships.filter((m) => m.faction !== faction);
  if (aff.memberships.length === before) return;
  if (betrayal) {
    adjustReputation(w, id, faction, -60);
    adjustWanted(w, id, faction, 40);
  }
  ctx.emit({ type: 'left-faction', entity: id, faction, betrayal });
}

/** Defect: leave one faction in betrayal and openly join another. */
export function defect(ctx: Ctx, id: EntityId, from: string, to: string): string | null {
  const err = joinFaction(ctx, id, to, { force: !ctx.content.has('gois', to) });
  if (err) return err;
  leaveFaction(ctx, id, from, true);
  ctx.log(`You defect from ${ctx.content.get('gois', from)?.name ?? from} to ${ctx.content.get('gois', to)?.name ?? to}.`, 'warn');
  return null;
}

/** A covert membership is discovered: other factions react. */
export function exposeCovert(ctx: Ctx, id: EntityId, faction: string): void {
  const w = ctx.world;
  const aff = w.get(id, 'Affiliation');
  const m = aff?.memberships.find((x) => x.faction === faction && x.covert);
  if (!aff || !m) return;
  m.covert = false;
  for (const other of aff.memberships) {
    if (other.faction === faction) continue;
    if (relation(w, ctx.content, other.faction, faction) < 0) {
      adjustReputation(w, id, other.faction, -50);
      adjustWanted(w, id, other.faction, 60);
      other.rank = 0;
    }
  }
  ctx.emit({ type: 'covert-exposed', entity: id, faction });
  ctx.log(`Your covert ties to ${ctx.content.get('gois', faction)?.name ?? faction} have been exposed.`, 'bad');
}
