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
