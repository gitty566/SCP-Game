/** Shared test fixtures. */
import { World } from '../src/core/ecs.ts';
import { Kernel } from '../src/core/kernel.ts';
import { emptyMap } from '../src/core/grid.ts';
import type { ContentPack } from '../src/content/types.ts';
import type { EntityId } from '../src/core/components.ts';
import { createRegistry } from '../src/content/core-pack.ts';
import { installParascience, ensureField, newMemory } from '../src/parascience/index.ts';

export function parascienceKernel(seed = 'test', mods: ContentPack[] = []): Kernel {
  const world = new World(seed);
  const k = new Kernel(world, createRegistry(mods));
  world.setRes('config', { humePreset: 'classic', humeBaseline: 20, scp001: [], playerId: 0, startYear: 2026, canon: {}, macroInterval: 60 });
  world.setRes('maps', { lab: emptyMap('lab', 'Test Lab', 30, 16) });
  world.setRes('metrics', {});
  world.setRes('noosphere', {});
  world.setActiveDistricts(['lab']);
  ensureField(world, 'lab', { network: true });
  installParascience(k);
  return k;
}

export interface ActorOpts { hi?: number; bretons?: number; crv?: number; eve?: number; traits?: string[]; abilities?: string[]; species?: string; sapient?: boolean }

export function spawnActor(k: Kernel, x: number, y: number, o: ActorOpts = {}, district = 'lab'): EntityId {
  const w = k.world;
  const id = w.create();
  w.move(id, x, y, district);
  w.add(id, 'Name', { name: `Subject ${id}` });
  w.add(id, 'Actor', { species: o.species ?? 'human', overlays: [], age: 30, lifespanYears: 80, sapient: o.sapient ?? true });
  w.add(id, 'Health', { hp: 30, maxHp: 30, dead: false, regen: 0, armor: 0 });
  w.add(id, 'Hume', { hi: o.hi ?? 20, bretons: o.bretons ?? 0, maxBretons: o.bretons ?? 0, anchorExposure: 0, lockedUntil: 0 });
  w.add(id, 'Cognition', { crv: o.crv ?? 30, mnestic: 0, strain: 0, complacentUntil: 0, morale: 0 });
  w.add(id, 'Memory', newMemory(`Subject ${id}`));
  w.add(id, 'Stats', { str: 5, agi: 5, int: 5, wil: 5, cha: 5 });
  w.add(id, 'Skills', { firearms: 0, melee: 0, science: 0, medicine: 0, thaumaturgy: 2, theology: 2, occult: 0, stealth: 0, diplomacy: 0, hacking: 0, engineering: 0, memetics: 0 });
  w.add(id, 'Abilities', { list: o.abilities ?? [], cooldowns: {} });
  w.add(id, 'Inventory', { items: [], equipped: {}, nextUid: 1 });
  w.add(id, 'Thauma', { eve: o.eve ?? 0, maxEve: o.eve ?? 0, regen: 0 });
  w.add(id, 'Traits', { list: o.traits ?? [] });
  return id;
}

import { installActors } from '../src/actors/index.ts';

export function actorsKernel(seed = 'actors', mods: ContentPack[] = []): Kernel {
  const k = parascienceKernel(seed, mods);
  installActors(k);
  return k;
}

import { installAtlas, enterLocation, stepBlocked } from '../src/atlas/index.ts';
import { findPath } from '../src/core/grid.ts';
import { createCharacter, type CharacterSpec } from '../src/actors/index.ts';
import { Rng } from '../src/core/rng.ts';

export function atlasKernel(seed = 'atlas', mods: ContentPack[] = []): Kernel {
  const world = new World(seed);
  const k = new Kernel(world, createRegistry(mods));
  world.setRes('config', { humePreset: 'classic', humeBaseline: 20, scp001: [], playerId: 0, startYear: 2026, canon: {}, macroInterval: 60 });
  world.setRes('maps', {});
  world.setRes('fields', {});
  world.setRes('atlas', {});
  world.setRes('metrics', {});
  world.setRes('noosphere', {});
  world.setRes('log', { seq: 0, entries: [] });
  installAtlas(k);
  return k;
}

export function spawnPlayer(k: Kernel, spec: Omit<CharacterSpec, 'name'> & { name?: string }, location?: string): EntityId {
  const { id } = createCharacter(k.world, k.content, { name: spec.name ?? 'Player', ...spec, player: true }, new Rng(`${k.world.seed}:player`));
  enterLocation(k.ctx(), id, location ?? k.content.must('occupations', spec.occupation).startLocation);
  k.flushEvents();
  return id;
}

/** Walk step by step (one tick per step) until adjacent to or on the target. */
export function walkTo(k: Kernel, id: EntityId, tx: number, ty: number, adjacent = false, maxSteps = 400): boolean {
  for (let i = 0; i < maxSteps; i++) {
    const p = k.world.get(id, 'Position');
    if (!p) return false;
    const d = Math.max(Math.abs(p.x - tx), Math.abs(p.y - ty));
    if (d === 0 || (adjacent && d <= 1)) return true;
    const map = k.world.res('maps')[p.district];
    const path = findPath(map, p.x, p.y, tx, ty, (x, y) => stepBlocked(k.world, k.content, id, x, y) === null, 6000);
    if (!path || !path.length) { k.step(); continue; }
    const [nx, ny] = path[0];
    if (adjacent && nx === tx && ny === ty) return true;
    k.queue({ type: 'move', actor: id, data: { dx: nx - p.x, dy: ny - p.y } });
    k.step();
  }
  return false;
}

export function runUntil(k: Kernel, pred: () => boolean, max = 5000): boolean {
  for (let i = 0; i < max; i++) { if (pred()) return true; k.step(); }
  return pred();
}

import { initSandboxWorld, installSandbox } from '../src/sandbox/index.ts';

export function sandboxKernel(seed = 'sandbox', era = 'V', mods: ContentPack[] = [], extra: Partial<import('../src/sandbox/index.ts').WorldOptions> = {}): Kernel {
  const world = new World(seed);
  const k = new Kernel(world, createRegistry(mods));
  initSandboxWorld(world, k.content, { era, ...extra });
  installSandbox(k);
  return k;
}

import { initWorld, installRegistry } from '../src/registry/index.ts';

export function fullKernel(seed = 'full', era = 'V', mods: ContentPack[] = [], extra: Partial<import('../src/sandbox/index.ts').WorldOptions> = {}): Kernel {
  const world = new World(seed);
  const k = new Kernel(world, createRegistry(mods));
  initWorld(world, k.content, { era, ...extra });
  installRegistry(k);
  return k;
}
