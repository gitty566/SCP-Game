/**
 * Biology primitives shared by every later system: damage, healing, death,
 * status effects and trait queries.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx } from '../core/kernel.ts';
import type { EntityId, StatusEffect } from '../core/components.ts';

export type DamageType =
  | 'ballistic' | 'melee' | 'thaumic' | 'eigen' | 'fire' | 'memetic' | 'neurological'
  | 'asphyxiation' | 'bleeding' | 'radiation' | 'ontological' | 'theological' | 'anomalous';

export interface DamageOptions {
  type: DamageType;
  source?: EntityId;
  cause?: string;
  /** Ignore armour (e.g. neurological, ontological). */
  piercing?: boolean;
}

export function hasTrait(world: ReadonlyWorld, id: EntityId, trait: string): boolean {
  return world.get(id, 'Traits')?.list.includes(trait) ?? false;
}

export function addTrait(world: World, id: EntityId, trait: string): void {
  const t = world.get(id, 'Traits');
  if (!t) world.add(id, 'Traits', { list: [trait] });
  else if (!t.list.includes(trait)) t.list.push(trait);
}

export function removeTrait(world: World, id: EntityId, trait: string): void {
  const t = world.get(id, 'Traits');
  if (t) t.list = t.list.filter((x) => x !== trait);
}

export function isAliveActor(world: ReadonlyWorld, id: EntityId): boolean {
  const h = world.get(id, 'Health');
  return !!h && !h.dead && world.isAlive(id);
}

/** Damage after trait immunities and armour. Returns damage actually dealt. */
export function damage(ctx: Ctx, target: EntityId, amount: number, opts: DamageOptions): number {
  const w = ctx.world;
  const h = w.get(target, 'Health');
  if (!h || h.dead || amount <= 0) return 0;
  if (hasTrait(w, target, 'undead') && (opts.type === 'asphyxiation' || opts.type === 'bleeding')) return 0;
  if (hasTrait(w, target, 'digital') && (opts.type === 'asphyxiation' || opts.type === 'bleeding' || opts.type === 'radiation')) return 0;
  if (hasTrait(w, target, 'incorporeal') && (opts.type === 'ballistic' || opts.type === 'melee' || opts.type === 'fire')) {
    amount *= 0.1;
  }
  if (hasTrait(w, target, 'invulnerable')) return 0;
  const ward = statusMagnitude(w, target, 'ward');
  let dealt = amount;
  if (!opts.piercing && opts.type !== 'neurological' && opts.type !== 'ontological' && opts.type !== 'memetic') {
    dealt = Math.max(amount * 0.15, amount - h.armor - ward);
  }
  dealt = Math.round(dealt * 10) / 10;
  h.hp = Math.round((h.hp - dealt) * 10) / 10;
  ctx.emit({ type: 'damaged', entity: target, amount: dealt, damageType: opts.type, source: opts.source ?? 0 });
  if (h.hp <= 0 && statusMagnitude(w, target, 'plot-armor') > 0) {
    h.hp = 1;
    clearStatus(w, target, 'plot-armor');
    ctx.emit({ type: 'narrative-save', entity: target, label: 'plot-armor' });
    return dealt;
  }
  if (h.hp <= 0) kill(ctx, target, opts.cause ?? `${opts.type} trauma`, opts.source);
  return dealt;
}

export function heal(world: World, id: EntityId, amount: number): number {
  const h = world.get(id, 'Health');
  if (!h || h.dead) return 0;
  const before = h.hp;
  h.hp = Math.min(h.maxHp, h.hp + amount);
  return h.hp - before;
}

/**
 * Mark an actor dead and emit a 'death' event. Survival rules (ΩK End of Death,
 * Type Grey reanimation, Omega-0, Corbenic, SCP-2000 cloning) are decided by
 * listeners on that event in the registry layer.
 */
export function kill(ctx: Ctx, id: EntityId, cause: string, source?: EntityId): void {
  const h = ctx.world.get(id, 'Health');
  if (!h || h.dead) return;
  h.hp = 0;
  h.dead = true;
  h.cause = cause;
  ctx.world.remove(id, 'Blocker');
  ctx.emit({ type: 'death', entity: id, cause, source: source ?? 0 });
}

export function revive(world: World, id: EntityId, hp: number): void {
  const h = world.get(id, 'Health');
  if (!h) return;
  h.dead = false;
  h.cause = undefined;
  h.hp = Math.max(1, Math.min(h.maxHp, hp));
}

// ------------------------------------------------------------------ status effects
export function addStatus(world: World, id: EntityId, effect: StatusEffect): void {
  let s = world.get(id, 'Status');
  if (!s) s = world.add(id, 'Status', { effects: [] });
  const existing = s.effects.find((e) => e.id === effect.id);
  if (existing) {
    existing.until = Math.max(existing.until, effect.until);
    existing.magnitude = Math.max(existing.magnitude, effect.magnitude);
    if (effect.note) existing.note = effect.note;
  } else {
    s.effects.push({ ...effect });
  }
}

export function hasStatus(world: ReadonlyWorld, id: EntityId, statusId: string): boolean {
  const s = world.get(id, 'Status');
  return !!s && s.effects.some((e) => e.id === statusId && e.until > world.tick);
}

export function statusMagnitude(world: ReadonlyWorld, id: EntityId, statusId: string): number {
  const s = world.get(id, 'Status');
  if (!s) return 0;
  let m = 0;
  for (const e of s.effects) if (e.id === statusId && e.until > world.tick) m = Math.max(m, e.magnitude);
  return m;
}

export function clearStatus(world: World, id: EntityId, statusId: string): void {
  const s = world.get(id, 'Status');
  if (s) s.effects = s.effects.filter((e) => e.id !== statusId);
}

/** Post system: regeneration, status expiry. */
export function installBiology(k: import('../core/kernel.ts').Kernel): void {
  k.install('biology', () => {
    k.addSystem({
      name: 'biology.regen',
      stage: 'post',
      every: 10,
      run(ctx) {
        for (const id of ctx.world.query('Health')) {
          const h = ctx.world.get(id, 'Health')!;
          if (h.dead || h.hp >= h.maxHp) continue;
          const regen = h.regen + statusMagnitude(ctx.world, id, 'regen');
          if (regen > 0) h.hp = Math.min(h.maxHp, Math.round((h.hp + regen) * 10) / 10);
        }
      },
    });
    k.addSystem({
      name: 'biology.status-expiry',
      stage: 'post',
      every: 5,
      run(ctx) {
        for (const id of ctx.world.query('Status')) {
          const s = ctx.world.get(id, 'Status')!;
          const before = s.effects.length;
          s.effects = s.effects.filter((e) => e.until > ctx.tick);
          if (s.effects.length !== before) ctx.emit({ type: 'status-expired', entity: id });
        }
      },
    });
  });
}
