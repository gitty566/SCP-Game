/**
 * Per-district parascience fields (Hume, Akiva, ARad, narrative, memetic).
 * Fields are stored as multipliers of the world's calibration baselines and
 * relax toward their location's base values when undisturbed.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { EntityId, FieldState, Position } from '../core/components.ts';
import { chebyshev } from '../core/grid.ts';

export const HUME_PRESETS = { classic: 20, modern: 2, legacy: 100 } as const;
export type HumePresetName = keyof typeof HUME_PRESETS;

export function defaultField(init: Partial<Pick<FieldState, 'he' | 'akiva' | 'narrative' | 'arad' | 'network'>> = {}): FieldState {
  const he = init.he ?? 1;
  const akiva = init.akiva ?? 1;
  const narrative = init.narrative ?? 1;
  return {
    he, akiva, narrative,
    arad: init.arad ?? 0,
    fracture: 0,
    memetic: 0,
    network: init.network ?? false,
    base: { he, akiva, narrative },
  };
}

const FALLBACK = defaultField();

export function getField(world: ReadonlyWorld, district: string): Readonly<FieldState> {
  if (!world.hasRes('fields')) return FALLBACK;
  return world.res('fields')[district] ?? FALLBACK;
}

export function ensureField(world: World, district: string, init?: Parameters<typeof defaultField>[0]): FieldState {
  if (!world.hasRes('fields')) world.setRes('fields', {});
  const fields = world.res('fields');
  if (!fields[district]) fields[district] = defaultField(init);
  return fields[district];
}

export function humeBaseline(world: ReadonlyWorld): number {
  return world.hasRes('config') ? world.res('config').humeBaseline : HUME_PRESETS.classic;
}

export interface AnchorInfluence { entity: EntityId; strength: number; distance: number }

/** Scranton Reality Anchors influencing a tile, with linear falloff. */
export function anchorsAt(world: ReadonlyWorld, district: string, x: number, y: number): AnchorInfluence[] {
  const out: AnchorInfluence[] = [];
  for (const id of world.entitiesIn(district)) {
    const a = world.get(id, 'RealityAnchor');
    if (!a || !a.active) continue;
    const p = world.get(id, 'Position') as Position;
    const d = chebyshev(p.x, p.y, x, y);
    if (a.mode !== 'buoy' && d > a.radius) continue;
    // Buoy rings blanket the whole district (1 km perimeter at district scale).
    const falloff = a.mode === 'buoy' ? 1 : 1 - d / (a.radius + 1);
    out.push({ entity: id, strength: a.strength * falloff, distance: d });
  }
  return out;
}

export function anchorStrengthAt(world: ReadonlyWorld, district: string, x: number, y: number): number {
  let s = 0;
  for (const a of anchorsAt(world, district, x, y)) s += a.strength;
  return s;
}

/**
 * Exterior Humes (h_e) at a tile in absolute units. SRAs stabilise weakened
 * fields back to baseline and then stiffen them further.
 */
export function exteriorHume(world: ReadonlyWorld, district: string, x: number, y: number): number {
  const field = getField(world, district);
  const baseline = humeBaseline(world);
  const anchor = anchorStrengthAt(world, district, x, y);
  const stabilised = anchor > 0 ? Math.max(field.he, 1) : field.he;
  return baseline * stabilised * (1 + anchor);
}

/** Post system: fields relax toward base values; ARad decays. */
export function relaxFields(world: World): void {
  if (!world.hasRes('fields')) return;
  const fields = world.res('fields');
  for (const d of Object.keys(fields).sort()) {
    const f = fields[d];
    f.he += (f.base.he - f.he) * 0.002;
    f.akiva += (f.base.akiva - f.akiva) * 0.001;
    f.narrative += (f.base.narrative - f.narrative) * 0.002;
    f.arad *= 0.995;
    if (f.arad < 0.01) f.arad = 0;
    f.fracture = Math.max(0, f.fracture * 0.9995 - 0.0005);
    f.memetic = Math.max(0, f.memetic * 0.998);
    for (const k of ['he', 'akiva', 'narrative', 'arad', 'fracture', 'memetic'] as const) f[k] = Math.round(f[k] * 1e6) / 1e6;
  }
}
