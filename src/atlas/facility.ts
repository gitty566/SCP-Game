/**
 * Facility mechanics: self-sealing Units with decontamination cycles,
 * site-wide lockdowns, and Area nuclear fail-safes (arm → countdown →
 * detonation that craters the district).
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx } from '../core/kernel.ts';
import type { DistrictMap, EntityId, MapZone } from '../core/components.ts';
import { setTile, tileAt, zonesAt, chebyshev } from '../core/grid.ts';
import { kill, isAliveActor, hasTrait, hasStatus } from '../parascience/biology.ts';
import { ensureField } from '../parascience/fields.ts';
import { locationState } from './atlas.ts';
import { craterise } from './mapgen.ts';

export const DECON_TICKS = 30;
export const WARHEAD_COUNTDOWN = 30;

export function unitZones(map: DistrictMap): MapZone[] {
  return map.zones.filter((z) => z.kind === 'unit-bio' || z.kind === 'unit-dimensional');
}

export function unitAt(map: DistrictMap, x: number, y: number): MapZone | undefined {
  return zonesAt(map, x, y).find((z) => z.kind === 'unit-bio' || z.kind === 'unit-dimensional');
}

function setZoneDoors(map: DistrictMap, z: MapZone, from: string, to: string): number {
  let n = 0;
  for (let y = z.y; y < z.y + z.h; y++) for (let x = z.x; x < z.x + z.w; x++) {
    if (tileAt(map, x, y) === from) { setTile(map, x, y, to); n++; }
  }
  return n;
}

/** Seal one Unit (or every Unit when zoneId is omitted). Returns sealed zone ids. */
export function sealUnits(ctx: Ctx, district: string, zoneId?: string, reason = 'manual lockdown'): string[] {
  const w = ctx.world;
  const map = w.res('maps')[district];
  if (!map) return [];
  const targets = unitZones(map).filter((z) => !zoneId || z.id === zoneId);
  const sealed: string[] = [];
  for (const z of targets) {
    if (z.sealed) continue;
    z.sealed = true;
    setZoneDoors(map, z, '=', 'X');
    sealed.push(z.id);
    const st = locationState(w, ctx.content, district);
    delete st.decon[z.id];
  }
  if (sealed.length) {
    const st = locationState(w, ctx.content, district);
    if (!zoneId) st.lockdown = true;
    st.alert = Math.min(100, st.alert + 20);
    ctx.emit({ type: 'lockdown', district, zones: sealed, reason });
    ctx.log(`LOCKDOWN (${reason}): ${sealed.map((id) => map.zones.find((z) => z.id === id)?.label ?? id).join(', ')} sealed.`, 'warn', district);
  }
  return sealed;
}

/** Begin lifting a lockdown: seals open after a full decontamination cycle. */
export function beginDecon(ctx: Ctx, district: string, zoneId?: string): string[] {
  const w = ctx.world;
  const map = w.res('maps')[district];
  if (!map) return [];
  const st = locationState(w, ctx.content, district);
  const started: string[] = [];
  for (const z of unitZones(map)) {
    if (!z.sealed || (zoneId && z.id !== zoneId) || st.decon[z.id] !== undefined) continue;
    st.decon[z.id] = ctx.tick + DECON_TICKS;
    started.push(z.id);
  }
  if (started.length) ctx.log(`Decontamination cycle started (${DECON_TICKS} min).`, 'info', district);
  return started;
}

function deconSystem(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('atlas') || !w.hasRes('maps')) return;
  const atlas = w.res('atlas');
  for (const district of Object.keys(atlas).sort()) {
    const st = atlas[district];
    const map = w.res('maps')[district];
    if (!map) continue;
    for (const zoneId of Object.keys(st.decon).sort()) {
      if (st.decon[zoneId] > ctx.tick) continue;
      delete st.decon[zoneId];
      const z = map.zones.find((zz) => zz.id === zoneId);
      if (!z || !z.sealed) continue;
      z.sealed = false;
      setZoneDoors(map, z, 'X', '=');
      for (const id of w.entitiesIn(district)) {
        const p = w.get(id, 'Position')!;
        if (p.x >= z.x && p.y >= z.y && p.x < z.x + z.w && p.y < z.y + z.h) {
          const s = w.get(id, 'Status');
          if (s) s.effects = s.effects.filter((e) => e.id !== 'infected');
        }
      }
      ctx.emit({ type: 'lockdown-lifted', district, zone: zoneId });
      ctx.log(`${z.label ?? zoneId}: decontamination complete, seals open.`, 'good', district);
    }
    if (st.lockdown && unitZones(map).every((z) => !z.sealed)) st.lockdown = false;
  }
}

/** Self-sealing trigger: biohazards entering a biological Unit. */
export function checkSelfSeal(ctx: Ctx, entity: EntityId, district: string, x: number, y: number): void {
  const map = ctx.world.res('maps')[district];
  if (!map) return;
  const z = unitAt(map, x, y);
  if (!z || z.sealed || z.kind !== 'unit-bio') return;
  const w = ctx.world;
  const biohazard = hasTrait(w, entity, 'infectious') || hasStatus(w, entity, 'infected') || w.get(entity, 'Anomaly')?.status === 'breached';
  if (biohazard) sealUnits(ctx, district, z.id, 'biohazard detected — Unit self-sealed');
}

// ------------------------------------------------------------------ warheads
export function armWarhead(ctx: Ctx, district: string, countdown = WARHEAD_COUNTDOWN): string | null {
  const st = locationState(ctx.world, ctx.content, district);
  if (!st.warhead) return 'This facility has no nuclear fail-safe.';
  if (st.destroyed) return 'There is nothing left to destroy.';
  if (st.warhead.armed) return 'The warhead is already armed.';
  st.warhead.armed = true;
  st.warhead.detonateAt = ctx.tick + countdown;
  st.alert = 100;
  ctx.emit({ type: 'warhead-armed', district, detonateAt: st.warhead.detonateAt });
  ctx.log(`NUCLEAR FAIL-SAFE ARMED at ${ctx.content.get('locations', district)?.name ?? district}. Detonation in ${countdown} minutes.`, 'bad', district);
  return null;
}

export function disarmWarhead(ctx: Ctx, district: string): string | null {
  const st = locationState(ctx.world, ctx.content, district);
  if (!st.warhead?.armed) return 'The warhead is not armed.';
  st.warhead.armed = false;
  st.warhead.detonateAt = null;
  ctx.emit({ type: 'warhead-disarmed', district });
  ctx.log('Fail-safe disarmed. Breathe.', 'good', district);
  return null;
}

/**
 * Devastate a location: crater the map, kill unshielded occupants, update
 * planetary destruction metrics. Shared by warheads, eigenweapons and K-Class.
 */
export function devastate(ctx: Ctx, district: string, cause: string, opts: { killAll?: boolean } = {}): void {
  const w = ctx.world;
  const st = locationState(w, ctx.content, district);
  if (st.destroyed) return;
  st.destroyed = true;
  st.population = 0;
  st.containment = 0;
  if (st.warhead) { st.warhead.armed = false; st.warhead.detonateAt = null; }
  const map = w.hasRes('maps') ? w.res('maps')[district] : undefined;
  if (map) craterise(map);
  const field = ensureField(w, district);
  field.akiva = Math.max(0, field.akiva * 0.3);
  field.base.akiva = field.akiva;
  if (opts.killAll ?? true) {
    for (const id of w.entitiesIn(district)) {
      if (!isAliveActor(w, id) || hasTrait(w, id, 'invulnerable')) continue;
      kill(ctx, id, cause);
    }
    for (const id of w.entitiesIn(district)) if (w.has(id, 'ItemPile')) w.destroy(id);
  }
  updateDestructionMetrics(w, ctx);
  ctx.emit({ type: 'devastated', district, cause });
  ctx.log(`${ctx.content.get('locations', district)?.name ?? district} is gone: ${cause}.`, 'bad');
}

export function updateDestructionMetrics(w: World, ctx: Ctx): void {
  if (!w.hasRes('metrics')) w.setRes('metrics', {});
  const m = w.res('metrics');
  const baseline = ctx.content.list('locations').filter((l) => l.layer === 'baseline' || l.layer === 'nexus' || l.layer === 'freeport');
  const atlas = w.hasRes('atlas') ? w.res('atlas') : {};
  const destroyed = baseline.filter((l) => atlas[l.id]?.destroyed).length;
  m.destroyedLocations = destroyed;
  m.earthDestruction = Math.round((destroyed / Math.max(1, baseline.length)) * 1000) / 10;
  m.infrastructure = Math.max(0, 100 - m.earthDestruction * 1.2);
}

function warheadSystem(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('atlas')) return;
  const atlas = w.res('atlas');
  for (const district of Object.keys(atlas).sort()) {
    const wh = atlas[district].warhead;
    if (!wh?.armed || wh.detonateAt === null) continue;
    const left = wh.detonateAt - ctx.tick;
    if (left > 0 && (left === 10 || left === 5 || left === 1)) ctx.log(`Fail-safe countdown: ${left} min.`, 'bad', district);
    if (left <= 0) devastate(ctx, district, 'nuclear fail-safe detonation');
  }
}

export function warheadFeatureNear(world: ReadonlyWorld, map: DistrictMap, entity: EntityId): boolean {
  const p = world.get(entity, 'Position');
  return !!p && map.features.some((f) => f.kind === 'warhead' && chebyshev(f.x, f.y, p.x, p.y) <= 1);
}

export function installFacility(k: import('../core/kernel.ts').Kernel): void {
  k.install('facility', () => {
    k.addSystem({ name: 'facility.decon', stage: 'post', run: deconSystem });
    k.addSystem({ name: 'facility.warheads', stage: 'post', run: warheadSystem });
  });
}
