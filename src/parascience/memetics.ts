/**
 * Information, memetic and antimemetic warfare.
 *
 *  - Cognitohazards are sensory. Visual ones are blocked by SCRAMBLE optics
 *    when the hazard is scrambleable.
 *  - Infohazards are communicative. The observer must comprehend them, so
 *    non-sapient observers are immune.
 *  - Antimemes censor themselves. They cannot be perceived unless
 *    mnestic level × 25 + CRV reaches the antimeme's strength.
 *
 * The contest uses the Cognitive Resistance Value (CRV) against hazard
 * strength, adjusted by morale, Identity Warfare Training and narrative weight.
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import type { HazardDef } from '../content/types.ts';
import type { Rng } from '../core/rng.ts';
import { addStatus, damage, hasTrait, kill } from './biology.ts';
import { forget } from './memory.ts';
import { equippedTagged } from './items.ts';
import type { ContentRegistry } from '../core/registry.ts';

export interface ExposureResult {
  perceived: boolean;
  affected: boolean;
  blockedBy?: string;
  margin: number;
}

export function effectiveCrv(world: ReadonlyWorld, id: EntityId, hazard: HazardDef): number {
  const c = world.get(id, 'Cognition');
  if (!c) return 0;
  let crv = c.crv + Math.min(0, c.morale) * 0.2;
  if (hasTrait(world, id, 'iwt') && hazard.kind !== 'cognitohazard') crv += 30;
  crv += (world.get(id, 'Narrative')?.weight ?? 0) * 2;
  return crv;
}

export function canPerceiveAntimeme(world: ReadonlyWorld, id: EntityId, strength: number): boolean {
  const c = world.get(id, 'Cognition');
  if (!c) return false;
  return c.mnestic * 25 + c.crv >= strength;
}

export function resolveExposure(world: ReadonlyWorld, content: ContentRegistry, observer: EntityId, hazard: HazardDef, rng: Rng): ExposureResult {
  if (!world.has(observer, 'Cognition')) return { perceived: false, affected: false, blockedBy: 'mindless', margin: 0 };
  if (hazard.kind === 'antimeme') {
    const perceived = canPerceiveAntimeme(world, observer, hazard.strength);
    if (!perceived) return { perceived: false, affected: false, blockedBy: 'antimemetic', margin: 0 };
    const margin = hazard.strength - effectiveCrv(world, observer, hazard) + rng.int(-10, 10);
    return { perceived: true, affected: hazard.effect !== 'reveal' && margin > 0, margin };
  }
  if (hazard.kind === 'cognitohazard' && hazard.channel === 'visual' && hazard.scrambleable && equippedTagged(world, content, observer, 'scramble')) {
    return { perceived: true, affected: false, blockedBy: 'SCRAMBLE', margin: 0 };
  }
  if (hazard.kind === 'cognitohazard' && hazard.channel === 'visual' && hasTrait(world, observer, 'blind')) {
    return { perceived: false, affected: false, blockedBy: 'blind', margin: 0 };
  }
  if (hazard.kind === 'infohazard' && !(world.get(observer, 'Actor')?.sapient ?? true)) {
    return { perceived: true, affected: false, blockedBy: 'non-sapient', margin: 0 };
  }
  const margin = hazard.strength - effectiveCrv(world, observer, hazard) + rng.int(-10, 10);
  return { perceived: true, affected: margin > 0, margin };
}

/** Resolve and apply a hazard to an observer. Returns the exposure result. */
export function exposeTo(ctx: Ctx, observer: EntityId, hazard: HazardDef, source: string): ExposureResult {
  const rng = ctx.rng(`hazard:${observer}:${source}`);
  const r = resolveExposure(ctx.world, ctx.content, observer, hazard, rng);
  if (!r.affected) {
    if (r.blockedBy === 'SCRAMBLE') ctx.emit({ type: 'hazard-blocked', entity: observer, source, by: 'SCRAMBLE' });
    return r;
  }
  const w = ctx.world;
  const c = w.get(observer, 'Cognition');
  switch (hazard.effect) {
    case 'kill':
      ctx.emit({ type: 'hazard', entity: observer, source, effect: 'kill' });
      if (hasTrait(w, observer, 'digital')) damage(ctx, observer, 20, { type: 'memetic', cause: `${hazard.kind} (${source})` });
      else kill(ctx, observer, `${hazard.kind} exposure (${source})`);
      break;
    case 'madness':
      addStatus(w, observer, { id: 'madness', until: ctx.tick + 120 + Math.round(r.margin * 10), magnitude: Math.max(1, r.margin), note: source });
      if (c) { c.crv = Math.max(0, c.crv - 2); c.morale -= 10; }
      ctx.emit({ type: 'hazard', entity: observer, source, effect: 'madness' });
      break;
    case 'compel':
      addStatus(w, observer, { id: 'compelled', until: ctx.tick + 30 + Math.round(r.margin * 3), magnitude: r.margin, note: source });
      ctx.emit({ type: 'hazard', entity: observer, source, effect: 'compel' });
      break;
    case 'forget':
      forget(w, observer, (e) => e.subject === source || e.tags.includes(source));
      ctx.emit({ type: 'hazard', entity: observer, source, effect: 'forget' });
      break;
    case 'reveal':
      if (c) c.mnestic = Math.max(c.mnestic, 1);
      ctx.emit({ type: 'hazard', entity: observer, source, effect: 'reveal' });
      break;
  }
  if (ctx.world.hasRes('noosphere')) {
    const n = ctx.world.res('noosphere');
    n[source] = (n[source] ?? 0) + 1;
  }
  return r;
}
