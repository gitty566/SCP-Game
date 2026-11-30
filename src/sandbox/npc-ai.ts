/**
 * Tactical NPC AI. A read-only planner over active districts: it perceives,
 * picks targets and proposes 'move' and 'attack' actions that the kernel
 * resolves.
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Action, Kernel, PlanCtx } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import type { Rng } from '../core/rng.ts';
import { chebyshev, DIRS, euclid2, findPath, lineOfSight } from '../core/grid.ts';
import { hasStatus, isAliveActor } from '../parascience/biology.ts';
import { isHostile } from '../actors/factions.ts';
import { initiativeOf } from '../actors/stats.ts';
import { stepBlocked } from '../atlas/movement.ts';

const SIGHT = 10;

export function stepToward(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, tx: number, ty: number): [number, number] | null {
  const p = world.get(id, 'Position');
  if (!p) return null;
  let best: [number, number] | null = null;
  let bestD = euclid2(p.x, p.y, tx, ty);
  for (const [dx, dy] of DIRS) {
    const nx = p.x + dx, ny = p.y + dy;
    const d = euclid2(nx, ny, tx, ty);
    if (d < bestD && stepBlocked(world, content, id, nx, ny) === null) { best = [dx, dy]; bestD = d; }
  }
  if (best) return best;
  const map = world.res('maps')[p.district];
  if (!map) return null;
  const path = findPath(map, p.x, p.y, tx, ty, (x, y) => stepBlocked(world, content, id, x, y) === null, 400);
  return path && path.length ? [path[0][0] - p.x, path[0][1] - p.y] : null;
}

function stepAway(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, fx: number, fy: number): [number, number] | null {
  const p = world.get(id, 'Position')!;
  let best: [number, number] | null = null;
  let bestD = euclid2(p.x, p.y, fx, fy);
  for (const [dx, dy] of DIRS) {
    const d = euclid2(p.x + dx, p.y + dy, fx, fy);
    if (d > bestD && stepBlocked(world, content, id, p.x + dx, p.y + dy) === null) { best = [dx, dy]; bestD = d; }
  }
  return best;
}

function wander(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, rng: Rng, home?: { x: number; y: number }, leash = 6): [number, number] | null {
  const p = world.get(id, 'Position')!;
  if (home && chebyshev(p.x, p.y, home.x, home.y) > leash) return stepToward(world, content, id, home.x, home.y);
  const [dx, dy] = rng.pick(DIRS);
  return stepBlocked(world, content, id, p.x + dx, p.y + dy) === null ? [dx, dy] : null;
}

/** Is a breached anomaly or hostile actor close enough to frighten a civilian? */
function nearestThreat(world: ReadonlyWorld, content: ContentRegistry, id: EntityId): EntityId | null {
  const p = world.get(id, 'Position')!;
  let best: EntityId | null = null;
  let bestD = 7;
  for (const o of world.entitiesIn(p.district)) {
    if (o === id || !isAliveActor(world, o)) continue;
    const an = world.get(o, 'Anomaly');
    const scary = (an && an.status === 'breached') || isHostile(world, content, id, o);
    if (!scary) continue;
    const q = world.get(o, 'Position')!;
    const d = chebyshev(p.x, p.y, q.x, q.y);
    if (d < bestD) { bestD = d; best = o; }
  }
  return best;
}

function pickTarget(world: ReadonlyWorld, content: ContentRegistry, id: EntityId): EntityId | null {
  const npc = world.get(id, 'Npc')!;
  const p = world.get(id, 'Position')!;
  if (npc.target !== undefined && isAliveActor(world, npc.target) && world.get(npc.target, 'Position')?.district === p.district) return npc.target;
  const map = world.res('maps')[p.district];
  let best: EntityId | null = null;
  let bestD = SIGHT + 1;
  for (const o of world.entitiesIn(p.district)) {
    if (o === id || !world.has(o, 'Health') || !isAliveActor(world, o)) continue;
    if (hasStatus(world, o, 'hidden')) continue;
    if (!isHostile(world, content, id, o)) continue;
    const q = world.get(o, 'Position')!;
    const d = chebyshev(p.x, p.y, q.x, q.y);
    if (d >= bestD || (map && !lineOfSight(map, p.x, p.y, q.x, q.y, SIGHT))) continue;
    best = o;
    bestD = d;
  }
  return best;
}

function engage(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, target: EntityId, out: Action[], init: number): void {
  const p = world.get(id, 'Position')!;
  const q = world.get(target, 'Position')!;
  const cb = world.get(id, 'Combatant');
  const range = cb?.range ?? 1;
  const d = chebyshev(p.x, p.y, q.x, q.y);
  const map = world.res('maps')[p.district];
  if (d <= range && (range <= 1 || !map || lineOfSight(map, p.x, p.y, q.x, q.y, range))) {
    out.push({ type: 'attack', actor: id, initiative: init, data: { target } });
    return;
  }
  const step = stepToward(world, content, id, q.x, q.y);
  if (step) out.push({ type: 'move', actor: id, initiative: init, data: { dx: step[0], dy: step[1] } });
}

export function planNpcs(ctx: PlanCtx, out: Action[]): void {
  const w = ctx.world;
  for (const id of ctx.activeEntities()) {
    const npc = w.get(id, 'Npc');
    if (!npc || w.has(id, 'Anomaly') || !isAliveActor(w, id)) continue;
    if (hasStatus(w, id, 'bound') || hasStatus(w, id, 'decontaminating')) continue;
    const rng = ctx.rng(`ai:${id}`);
    const init = initiativeOf(w, id);
    const armed = (w.get(id, 'Combatant')?.damage ?? 0) > 4 || npc.role === 'guard' || npc.role === 'operative';
    const p = w.get(id, 'Position')!;
    const push = (s: [number, number] | null) => { if (s) out.push({ type: 'move', actor: id, initiative: init, data: { dx: s[0], dy: s[1] } }); };
    switch (npc.ai) {
      case 'merchant':
      case 'idle': {
        const t = pickTarget(w, ctx.content, id);
        if (t !== null && armed) {
          const q = w.get(t, 'Position')!;
          if (chebyshev(p.x, p.y, q.x, q.y) <= (w.get(id, 'Combatant')?.range ?? 1)) engage(w, ctx.content, id, t, out, init);
        }
        break;
      }
      case 'guard': {
        const t = pickTarget(w, ctx.content, id);
        if (t !== null) engage(w, ctx.content, id, t, out, init);
        else if (npc.home && chebyshev(p.x, p.y, npc.home.x, npc.home.y) > 3) push(stepToward(w, ctx.content, id, npc.home.x, npc.home.y));
        else if (rng.chance(0.1)) push(wander(w, ctx.content, id, rng, npc.home, 3));
        break;
      }
      case 'hunter':
      case 'squad': {
        const t = pickTarget(w, ctx.content, id);
        if (t !== null) engage(w, ctx.content, id, t, out, init);
        else if (npc.objective && npc.objective.district === p.district && chebyshev(p.x, p.y, npc.objective.x, npc.objective.y) > 1) push(stepToward(w, ctx.content, id, npc.objective.x, npc.objective.y));
        else if (rng.chance(0.3)) push(wander(w, ctx.content, id, rng));
        break;
      }
      case 'civilian':
      case 'wander':
      default: {
        const threat = nearestThreat(w, ctx.content, id);
        if (threat !== null && !armed) {
          const q = w.get(threat, 'Position')!;
          push(stepAway(w, ctx.content, id, q.x, q.y));
          break;
        }
        const t = armed ? pickTarget(w, ctx.content, id) : null;
        if (t !== null) { engage(w, ctx.content, id, t, out, init); break; }
        if (rng.chance(npc.ai === 'civilian' ? 0.25 : 0.3)) push(wander(w, ctx.content, id, rng, npc.home, 8));
      }
    }
  }
}

export function installNpcAI(k: Kernel): void {
  k.install('npc-ai', () => k.addPlanner({ name: 'npc-ai', plan: planNpcs }));
}
