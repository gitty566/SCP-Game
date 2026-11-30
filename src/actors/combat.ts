/** Attack resolution shared by players, NPCs, MTF squads and raiders. */
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { chebyshev, lineOfSight } from '../core/grid.ts';
import { damage, hasStatus, isAliveActor, statusMagnitude, type DamageType } from '../parascience/biology.ts';
import { witness } from '../parascience/memory.ts';
import { narrativeSave } from '../parascience/pataphysics.ts';
import { stat } from './stats.ts';
import { adjustReputation, adjustWanted, isHostile, publicFactions } from './factions.ts';

export interface AttackData { target: EntityId }

export function hitChance(ctx: Ctx, attacker: EntityId, target: EntityId): number {
  const w = ctx.world;
  const cb = w.get(attacker, 'Combatant');
  const skill = cb?.range && cb.range > 1 ? (w.get(attacker, 'Skills')?.firearms ?? 0) : (w.get(attacker, 'Skills')?.melee ?? 0);
  let p = 0.55 + skill * 0.05 + (stat(w, attacker, 'agi') - stat(w, target, 'agi')) * 0.02;
  if (hasStatus(w, target, 'precog')) p -= 0.2;
  if (hasStatus(w, target, 'hidden')) p -= 0.25;
  if (hasStatus(w, attacker, 'madness')) p -= 0.15;
  p -= statusMagnitude(w, attacker, 'sra-nausea') * 0.05;
  return Math.max(0.05, Math.min(0.95, p));
}

export function canAttack(ctx: Ctx, attacker: EntityId, target: EntityId): string | null {
  const w = ctx.world;
  if (!isAliveActor(w, attacker)) return 'You cannot act.';
  if (!isAliveActor(w, target)) return 'Your target is already down.';
  if (hasStatus(w, attacker, 'bound')) return 'You are bound.';
  const pa = w.get(attacker, 'Position'), pt = w.get(target, 'Position');
  if (!pa || !pt || pa.district !== pt.district) return 'Your target is not here.';
  const range = w.get(attacker, 'Combatant')?.range ?? 1;
  const d = chebyshev(pa.x, pa.y, pt.x, pt.y);
  if (d > range) return range > 1 ? 'Out of range.' : 'You need to be adjacent.';
  const map = w.hasRes('maps') ? w.res('maps')[pa.district] : undefined;
  if (range > 1 && map && !lineOfSight(map, pa.x, pa.y, pt.x, pt.y, range)) return 'No clear line of fire.';
  return null;
}

export function resolveAttack(ctx: Ctx, attacker: EntityId, target: EntityId): void {
  const w = ctx.world;
  const err = canAttack(ctx, attacker, target);
  const pa = w.get(attacker, 'Position');
  const isPlayer = w.has(attacker, 'Player');
  if (err) { if (isPlayer) ctx.log(err, 'warn'); return; }
  const cb = w.get(attacker, 'Combatant')!;
  const rng = ctx.rng(`attack:${attacker}:${target}`);
  const aName = w.get(attacker, 'Name')?.name ?? `#${attacker}`;
  const tName = w.get(target, 'Name')?.name ?? `#${target}`;

  // Retaliation, reputation and wanted levels.
  const tn = w.get(target, 'Npc');
  if (tn && tn.target === undefined) tn.target = attacker;
  if (!isHostile(w, ctx.content, attacker, target)) {
    for (const f of publicFactions(w, target)) {
      adjustReputation(w, attacker, f, -15);
      adjustWanted(w, attacker, f, 30);
    }
  }
  ctx.emit({ type: 'attacked', attacker, target });

  let hit = rng.chance(hitChance(ctx, attacker, target));
  if (!hit && narrativeSave(ctx, attacker, `attack:${target}`)) hit = true;
  if (!hit) {
    ctx.log(`${aName} misses ${tName}.`, 'combat', pa?.district);
    return;
  }
  const melee = cb.range <= 1;
  let dmg = cb.damage * rng.float(0.8, 1.2);
  if (melee) dmg += Math.max(0, stat(w, attacker, 'str') - 5) * 0.5;
  dmg = Math.round(dmg * 10) / 10;
  const dealt = damage(ctx, target, dmg, { type: (cb.damageType as DamageType) ?? 'melee', source: attacker, cause: `killed by ${aName}` });
  ctx.log(`${aName} hits ${tName} for ${dealt.toFixed(0)}.`, 'combat', pa?.district);
  if (pa) witness(ctx, pa.district, pa.x, pa.y, `Saw ${aName} attack ${tName}`, ['violence'], { radius: 8, exclude: [attacker, target] });
}

export function handleAttack(ctx: Ctx, a: QueuedAction): void {
  resolveAttack(ctx, a.actor, (a.data as unknown as AttackData).target);
}
