/**
 * Stat/skill access and the single code path that applies Modifiers (species,
 * GOC overlays, augments) to an actor's components, both at chargen and
 * mid-campaign.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { EntityId } from '../core/components.ts';
import type { Modifiers, SkillId, StatId } from '../content/types.ts';
import { SKILL_IDS, STAT_IDS } from '../content/types.ts';
import { statusMagnitude } from '../parascience/biology.ts';

export function stat(world: ReadonlyWorld, id: EntityId, s: StatId): number {
  const base = world.get(id, 'Stats')?.[s] ?? 5;
  const bonus = s === 'str' ? statusMagnitude(world, id, 'empowered') : 0;
  return base + bonus;
}

export function skill(world: ReadonlyWorld, id: EntityId, s: SkillId): number {
  return world.get(id, 'Skills')?.[s] ?? 0;
}

export function emptySkills(): Record<SkillId, number> {
  const out = {} as Record<SkillId, number>;
  for (const s of SKILL_IDS) out[s] = 0;
  return out;
}

export function initiativeOf(world: ReadonlyWorld, id: EntityId): number {
  return stat(world, id, 'agi') * 2 + (statusMagnitude(world, id, 'precog') > 0 ? 5 : 0) + (world.get(id, 'Npc') ? 0 : 1);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Apply (sign = 1) or revert (sign = -1) a modifier block. */
export function applyModifiers(world: World, id: EntityId, mods: Modifiers | undefined, sign: 1 | -1 = 1): void {
  if (!mods) return;
  const stats = world.get(id, 'Stats');
  if (stats && mods.stats) for (const s of STAT_IDS) if (mods.stats[s]) stats[s] = Math.max(1, stats[s] + sign * mods.stats[s]!);
  const skills = world.get(id, 'Skills');
  if (skills && mods.skills) for (const s of SKILL_IDS) if (mods.skills[s]) skills[s] = Math.max(0, skills[s] + sign * mods.skills[s]!);
  const h = world.get(id, 'Health');
  if (h && mods.hp) {
    h.maxHp = Math.max(1, h.maxHp + sign * mods.hp);
    h.hp = Math.max(1, Math.min(h.maxHp, h.hp + sign * mods.hp));
  }
  if (h && mods.regen) h.regen = Math.max(0, r2(h.regen + sign * mods.regen));
  const c = world.get(id, 'Cognition');
  if (c && mods.crv) c.crv = Math.max(0, c.crv + sign * mods.crv);
  const t = world.get(id, 'Thauma');
  if (t && mods.eve) {
    t.maxEve = Math.max(0, t.maxEve + sign * mods.eve);
    t.eve = Math.max(0, Math.min(t.maxEve, t.eve + sign * mods.eve));
  }
  if (t && mods.eveRegen) t.regen = Math.max(0, r2(t.regen + sign * mods.eveRegen));
  const hu = world.get(id, 'Hume');
  if (hu && mods.bretons) {
    hu.maxBretons = Math.max(0, hu.maxBretons + sign * mods.bretons);
    hu.bretons = Math.max(0, Math.min(hu.maxBretons, hu.bretons + sign * mods.bretons));
  }
  if (hu && mods.humeInteriorMult !== undefined && mods.humeInteriorMult > 0) {
    hu.hi = r2(sign === 1 ? hu.hi * mods.humeInteriorMult : hu.hi / mods.humeInteriorMult);
  }
  if (mods.akiva) {
    const f = world.get(id, 'Faith') ?? world.add(id, 'Faith', { devotion: 0, deity: 'unspecified', charge: 0 });
    f.devotion = Math.max(0, Math.min(100, f.devotion + sign * mods.akiva));
  }
  const v = world.get(id, 'VeilProfile');
  if (v && mods.veilSignature) v.signature = Math.max(0, v.signature + sign * mods.veilSignature);
  if (mods.narrative) {
    const n = world.get(id, 'Narrative') ?? world.add(id, 'Narrative', { weight: 0 });
    n.weight = Math.max(0, r2(n.weight + sign * mods.narrative));
  }
  const cb = world.get(id, 'Combatant');
  if (cb && mods.armor) cb.baseArmor = Math.max(0, cb.baseArmor + sign * mods.armor);
}
