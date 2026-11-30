/**
 * Atlas runtime: location state, lazy deterministic district streaming,
 * access rules and mundane travel times.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx } from '../core/kernel.ts';
import type { DistrictMap, EntityId, LocationState } from '../core/components.ts';
import type { LocationDef } from '../content/types.ts';
import { Rng } from '../core/rng.ts';
import { DIRS, isPassable } from '../core/grid.ts';
import { absoluteDay, TICKS_PER_HOUR } from '../core/time.ts';
import { ensureField } from '../parascience/fields.ts';
import { spawnNpc } from '../actors/chargen.ts';
import { allFactions } from '../actors/factions.ts';
import { generateMap, craterise } from './mapgen.ts';

export const MUNDANE_LAYERS = new Set(['baseline', 'nexus', 'freeport']);

export function getLocation(content: ContentRegistry, id: string): LocationDef | undefined {
  return content.get('locations', id);
}

export function defaultLocationState(loc: LocationDef): LocationState {
  return {
    generated: false,
    destroyed: false,
    lockdown: false,
    decon: {},
    warhead: loc.nuke ? { armed: false, detonateAt: null } : null,
    control: loc.control,
    containment: 100,
    population: loc.population,
    alert: 0,
    lastRaid: -1,
  };
}

export function locationState(world: World, content: ContentRegistry, id: string): LocationState {
  if (!world.hasRes('atlas')) world.setRes('atlas', {});
  const atlas = world.res('atlas');
  if (!atlas[id]) {
    const loc = content.must('locations', id);
    atlas[id] = defaultLocationState(loc);
  }
  return atlas[id];
}

export function peekLocationState(world: ReadonlyWorld, id: string): Readonly<LocationState> | undefined {
  return world.hasRes('atlas') ? world.res('atlas')[id] : undefined;
}

export function currentLocation(world: ReadonlyWorld, id: EntityId): string | undefined {
  return world.get(id, 'Position')?.district;
}

/** Great-circle distance in km between two [lon, lat] points. */
export function distanceKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]), dLon = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Mundane travel time in ticks (ground under 300 km, otherwise flight). */
export function travelTicks(from: LocationDef, to: LocationDef): number {
  const d = distanceKm(from.coords, to.coords);
  if (d < 300) return Math.round(15 + (d / 60) * TICKS_PER_HOUR);
  return Math.round(3 * TICKS_PER_HOUR + (d / 800) * TICKS_PER_HOUR);
}

export function periodicOpen(tick: number): boolean {
  return absoluteDay(tick) % (365 * 7) === 0;
}

export function eraAllows(world: ReadonlyWorld, loc: LocationDef): boolean {
  if (!loc.eras?.length || !world.hasRes('era')) return true;
  const era = world.res('era');
  return loc.eras.includes(era.current) || era.mixed.some((e) => loc.eras!.includes(e));
}

export type AccessMode = 'ok' | 'infiltrate';

/** Can this actor travel mundanely to the destination? */
export function checkMundaneAccess(world: ReadonlyWorld, content: ContentRegistry, actor: EntityId, to: LocationDef, opts: { infiltrate?: boolean } = {}): { mode: AccessMode } | { error: string } {
  if (!MUNDANE_LAYERS.has(to.layer)) return { error: `${to.name} is not on any road. Find a Way.` };
  if (!eraAllows(world, to)) return { error: `${to.name} does not exist in this era.` };
  if (world.get(actor, 'Digital')?.networkOnly && !to.field?.network) return { error: `${to.name} has no network for you to inhabit.` };
  switch (to.access) {
    case 'way-only': return { error: `${to.name} can only be reached through a Way.` };
    case 'dream': return { error: `${to.name} can only be reached in dreams.` };
    case 'periodic':
      if (!periodicOpen(world.tick)) return { error: `${to.name} is reachable by mundane means one day every seven years, and today is not that day.` };
      return { mode: 'ok' };
    case 'restricted': {
      const clearance = world.get(actor, 'Affiliation')?.clearance ?? 0;
      const member = to.control !== 'none' && allFactions(world, actor).includes(to.control);
      if (member && clearance >= (to.clearanceToEnter ?? 0)) return { mode: 'ok' };
      if (opts.infiltrate) return { mode: 'infiltrate' };
      return { error: `${to.name} requires ${to.control !== 'none' ? `${to.control} membership and ` : ''}clearance ${to.clearanceToEnter ?? 0}. (Use "travel ${to.id} infiltrate" to try anyway.)` };
    }
    default: return { mode: 'ok' };
  }
}

/** Generate a district on first visit: map, fields, location state and population. */
export function ensureDistrict(ctx: Ctx, locId: string): DistrictMap {
  const w = ctx.world;
  if (!w.hasRes('maps')) w.setRes('maps', {});
  const maps = w.res('maps');
  if (maps[locId]) return maps[locId];
  const loc = ctx.content.must('locations', locId);
  const ways = ctx.content.list('ways').filter((wy) => !wy.eras || eraAllows(w, { ...loc, eras: wy.eras }));
  const gen = generateMap(loc, ways, w.seed);
  maps[locId] = gen.map;
  ensureField(w, locId, { he: loc.field?.hume ?? 1, akiva: loc.field?.akiva ?? 1, narrative: loc.field?.narrative ?? 1, arad: loc.field?.arad ?? 0, network: loc.field?.network ?? false });
  const st = locationState(w, ctx.content, locId);
  st.generated = true;
  if (st.destroyed) {
    craterise(gen.map);
  } else {
    const rng = new Rng(`${w.seed}:spawn:${locId}`);
    for (const s of gen.spawns) {
      if (!ctx.content.has('blueprints', s.blueprint)) continue;
      const [x, y] = isPassable(gen.map, s.x, s.y) ? [s.x, s.y] : (nearestFree(w, gen.map, s.x, s.y) ?? [s.x, s.y]);
      spawnNpc(w, ctx.content, s.blueprint, locId, x, y, rng, { faction: s.faction, ai: s.ai });
    }
  }
  ctx.emit({ type: 'district-generated', location: locId });
  return gen.map;
}

/** Nearest passable tile without a living blocker, spiralling outward. */
export function nearestFree(world: ReadonlyWorld, map: DistrictMap, x: number, y: number, maxR = 12): [number, number] | null {
  const free = (px: number, py: number) => isPassable(map, px, py) && !world.at(map.id, px, py).some((e) => world.has(e, 'Blocker') && !(world.get(e, 'Health')?.dead ?? false));
  if (free(x, y)) return [x, y];
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (free(x + dx, y + dy)) return [x + dx, y + dy];
    }
  }
  return null;
}

export interface ArrivalOptions { way?: string; x?: number; y?: number }

/** Place an entity in a location, generating it if needed; activates it for the player. */
export function enterLocation(ctx: Ctx, entity: EntityId, locId: string, opts: ArrivalOptions = {}): void {
  const w = ctx.world;
  const map = ensureDistrict(ctx, locId);
  let x = opts.x, y = opts.y;
  if (x === undefined || y === undefined) {
    const gate = opts.way ? map.features.find((f) => f.kind === 'way' && f.ref === opts.way) : undefined;
    const exit = map.features.find((f) => f.kind === 'exit');
    const anchor = gate ?? exit ?? map.features[0];
    if (anchor) { x = anchor.x; y = anchor.y; } else { x = Math.floor(map.width / 2); y = Math.floor(map.height / 2); }
  }
  const spot = nearestFree(w, map, x, y) ?? [x, y];
  w.move(entity, spot[0], spot[1], locId);
  if (w.has(entity, 'Player')) {
    w.setActiveDistricts([locId]);
    const loc = ctx.content.must('locations', locId);
    ctx.log(`${loc.designation && loc.designation !== loc.name ? `${loc.designation} — ` : ''}${loc.name}. ${loc.description}`, 'lore', locId);
  }
  ctx.emit({ type: 'entered', entity, location: locId });
}

/** Neighbouring free tile helper for spawning next to something. */
export function freeNeighbour(world: ReadonlyWorld, map: DistrictMap, x: number, y: number): [number, number] | null {
  for (const [dx, dy] of DIRS) {
    const nx = x + dx, ny = y + dy;
    if (isPassable(map, nx, ny) && !world.at(map.id, nx, ny).some((e) => world.has(e, 'Blocker'))) return [nx, ny];
  }
  return nearestFree(world, map, x, y);
}
