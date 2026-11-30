/**
 * World metrics feed the K-Class scenario engine. Positive increments are
 * scaled by the active SCP-001 world-seeds' modifiers, so a Scarlet King
 * world accumulates HK pressure twice as fast.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';

export function seedMultiplier(world: ReadonlyWorld, content: ContentRegistry, metric: string): number {
  if (!world.hasRes('config')) return 1;
  let m = 1;
  for (const id of world.res('config').scp001) m *= content.get('scp001Seeds', id)?.modifiers[metric] ?? 1;
  return m;
}

export function metric(world: ReadonlyWorld, name: string, fallback = 0): number {
  return world.hasRes('metrics') ? (world.res('metrics')[name] ?? fallback) : fallback;
}

export function bumpMetric(world: World, content: ContentRegistry, name: string, amount: number): number {
  if (!world.hasRes('metrics')) world.setRes('metrics', {});
  const m = world.res('metrics');
  const scaled = amount > 0 ? amount * seedMultiplier(world, content, name) : amount;
  m[name] = Math.round(((m[name] ?? 0) + scaled) * 1000) / 1000;
  return m[name];
}

export function setMetric(world: World, name: string, value: number): void {
  if (!world.hasRes('metrics')) world.setRes('metrics', {});
  world.res('metrics')[name] = value;
}

export function hasFlag(world: ReadonlyWorld, flag: string): boolean {
  return world.hasRes('flags') && !!world.res('flags')[flag];
}

export function setFlag(world: World, flag: string, value = true): void {
  if (!world.hasRes('flags')) world.setRes('flags', {});
  world.res('flags')[flag] = value;
}
