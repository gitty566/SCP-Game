/**
 * Episodic Memory Graph. Every sapient actor carries a bounded list of
 * episodes. Witnessing anomalous events creates episodes. Amnestics erase,
 * block or discredit them, and the Veil engine counts unredacted anomalous
 * memories held by civilians.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx } from '../core/kernel.ts';
import type { EntityId, Episode, Memory } from '../core/components.ts';
import { chebyshev, lineOfSight } from '../core/grid.ts';
import type { Rng } from '../core/rng.ts';

export const MEMORY_CAP = 160;

export interface RememberOptions {
  tags?: string[];
  subject?: string;
  implicit?: boolean;
  anomalous?: boolean;
  origin?: 'real' | 'implanted';
  tick?: number;
}

export function newMemory(identity: string): Memory {
  return { episodes: [], nextId: 1, anterogradeUntil: 0, recallBlockedUntil: 0, fugue: false, identity };
}

/** Form a new episode. Returns null when anterograde amnesia prevents consolidation. */
export function remember(world: World, id: EntityId, text: string, opts: RememberOptions = {}): Episode | null {
  const m = world.get(id, 'Memory');
  if (!m) return null;
  const tick = opts.tick ?? world.tick;
  if (!opts.implicit && opts.origin !== 'implanted' && m.anterogradeUntil > world.tick) return null;
  const complacent = (world.get(id, 'Cognition')?.complacentUntil ?? 0) > world.tick;
  const ep: Episode = {
    id: m.nextId++,
    tick,
    text,
    tags: opts.tags ?? [],
    subject: opts.subject,
    implicit: opts.implicit ?? false,
    origin: opts.origin ?? 'real',
    doubted: false,
    anomalous: (opts.anomalous ?? false) && !complacent,
  };
  m.episodes.push(ep);
  if (m.episodes.length > MEMORY_CAP) {
    const idx = m.episodes.findIndex((e) => !e.implicit && !e.anomalous);
    m.episodes.splice(idx >= 0 ? idx : 0, 1);
  }
  return ep;
}

export function canRecall(world: ReadonlyWorld, id: EntityId): boolean {
  const m = world.get(id, 'Memory');
  return !!m && m.recallBlockedUntil <= world.tick;
}

/** Episodes the actor can currently access (implicit memories survive recall blocks). */
export function recall(world: ReadonlyWorld, id: EntityId, pred?: (e: Episode) => boolean): Episode[] {
  const m = world.get(id, 'Memory');
  if (!m) return [];
  const blocked = m.recallBlockedUntil > world.tick;
  return m.episodes.filter((e) => (!blocked || e.implicit) && (!pred || pred(e)));
}

/** Does the actor credibly remember something about a subject? */
export function knows(world: ReadonlyWorld, id: EntityId, subject: string): boolean {
  return recall(world, id, (e) => !e.doubted && (e.subject === subject || e.tags.includes(subject))).length > 0;
}

/** Remove explicit episodes matching a predicate with per-episode probability. */
export function forget(world: World, id: EntityId, pred: (e: Episode) => boolean, chance = 1, rng?: Rng): number {
  const m = world.get(id, 'Memory');
  if (!m) return 0;
  let removed = 0;
  m.episodes = m.episodes.filter((e) => {
    if (e.implicit || !pred(e)) return true;
    if (chance < 1 && rng && !rng.chance(chance)) return true;
    removed++;
    return false;
  });
  return removed;
}

export function anomalousMemoryCount(world: ReadonlyWorld, id: EntityId): number {
  const m = world.get(id, 'Memory');
  if (!m) return 0;
  let n = 0;
  for (const e of m.episodes) if (e.anomalous && !e.doubted) n++;
  return n;
}

export interface WitnessOptions {
  radius?: number;
  exclude?: EntityId[];
  anomalous?: boolean;
  subject?: string;
  /** Antimemetic strength: only observers who can perceive it form memories. */
  antimeme?: number;
}

/** Every sapient actor with line of sight forms an episode. Returns the witnesses. */
export function witness(ctx: Ctx, district: string, x: number, y: number, text: string, tags: string[], opts: WitnessOptions = {}): EntityId[] {
  const w = ctx.world;
  const radius = opts.radius ?? 10;
  const map = w.hasRes('maps') ? w.res('maps')[district] : undefined;
  const out: EntityId[] = [];
  for (const id of w.entitiesIn(district)) {
    if (opts.exclude?.includes(id)) continue;
    if (!w.has(id, 'Memory')) continue;
    const h = w.get(id, 'Health');
    if (h?.dead) continue;
    const p = w.get(id, 'Position')!;
    if (chebyshev(p.x, p.y, x, y) > radius) continue;
    if (map && !lineOfSight(map, p.x, p.y, x, y, radius)) continue;
    if (opts.antimeme !== undefined) {
      const c = w.get(id, 'Cognition');
      if (!c || c.mnestic * 25 + c.crv < opts.antimeme) continue;
    }
    if (remember(w, id, text, { tags, subject: opts.subject, anomalous: opts.anomalous })) out.push(id);
  }
  if (out.length) ctx.emit({ type: 'witnessed', district, x, y, witnesses: out, anomalous: opts.anomalous ?? false, subject: opts.subject ?? '' });
  return out;
}
