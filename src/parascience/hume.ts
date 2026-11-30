/**
 * Hume & Reality solver.
 *
 *   Limiting Hume:   h_l = 4·h_e − h_i
 *
 * An ontokinetic edit of magnitude m against a target with interior Humes
 * h_t requires a willpower expenditure (in Bretons) of
 *
 *   required = m · 10 · (max(0, h_l) + h_t) / baseline
 *
 * Reality benders are ontological vacuums (h_i → 0), so ambient humic
 * pressure rushes inward and the limiting Hume is close to 4·h_e. Scranton
 * Reality Anchors raise h_e, which raises h_l and suppresses edits. Normal
 * people (h_i ≈ h_e) lack Bretons entirely. When h_l ≤ 0 the exterior can no
 * longer confine the actor's interior and only the target's own mass resists.
 *
 * Kant Counters suffer the Impact Paradox: low-h_i actors exerting will read
 * as massive humic storms rather than as low values, and reality fractures
 * drive readings negative.
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId, Position } from '../core/components.ts';
import { chebyshev, isPassable, lineOfSight, setTile, tileAt } from '../core/grid.ts';
import { anchorStrengthAt, ensureField, exteriorHume, getField, humeBaseline } from './fields.ts';
import { addStatus, damage, hasTrait, heal, isAliveActor } from './biology.ts';
import { witness } from './memory.ts';

export function limitingHume(he: number, hi: number): number {
  return 4 * he - hi;
}

export interface EditContest {
  bretons: number;
  he: number;
  hi: number;
  targetHi?: number;
  magnitude: number;
  baseline: number;
}

export interface EditResult {
  hl: number;
  required: number;
  success: boolean;
  margin: number;
  backlash: number;
}

export function resolveEdit(c: EditContest): EditResult {
  const hl = limitingHume(c.he, c.hi);
  const required = (c.magnitude * 10 * (Math.max(0, hl) + Math.max(0, c.targetHi ?? 0))) / c.baseline;
  const success = c.bretons >= required;
  const margin = c.bretons - required;
  const backlash = success ? 0 : Math.min(25, Math.ceil((required - c.bretons) / 10));
  return { hl, required: round2(required), success, margin: round2(margin), backlash };
}

export interface KantSource { hi: number; bretons: number; distance: number; active: boolean }

/** Kant Counter reading in absolute Humes, including the Impact Paradox. */
export function kantReading(he: number, sources: KantSource[], fracture = 0): number {
  let storm = 0;
  for (const s of sources) {
    const deficit = Math.max(0, he - s.hi);
    storm += ((s.active ? 1 : 0.1) * deficit * (s.bretons / 10) * 25) / (1 + s.distance * s.distance);
  }
  return round2(he + storm - fracture);
}

/** Kant Counter reading at a tile, sampling every Hume-bearing actor in the district. */
export function kantReadingAt(world: ReadonlyWorld, district: string, x: number, y: number): number {
  const he = exteriorHume(world, district, x, y);
  const sources: KantSource[] = [];
  for (const id of world.entitiesIn(district)) {
    const h = world.get(id, 'Hume');
    if (!h || h.bretons <= 0 || !isAliveActor(world, id)) continue;
    const p = world.get(id, 'Position') as Position;
    const active = (world.get(id, 'Status')?.effects ?? []).some((e) => e.id === 'ontokinesis' && e.until > world.tick);
    sources.push({ hi: h.hi, bretons: h.bretons, distance: chebyshev(p.x, p.y, x, y), active });
  }
  return kantReading(he, sources, getField(world, district).fracture);
}

// ------------------------------------------------------------------ ontokinetic edits
export type EditKind = 'mend' | 'blink' | 'harm' | 'unmake' | 'shape' | 'conjure' | 'rewrite';

export const EDIT_MAGNITUDE: Record<EditKind, number> = {
  mend: 1, blink: 1.5, harm: 2, unmake: 2, shape: 1, conjure: 1.5, rewrite: 50,
};

export interface EditData {
  kind: EditKind;
  target?: EntityId;
  x?: number;
  y?: number;
  item?: string;
}

export function canEdit(world: ReadonlyWorld, id: EntityId): string | null {
  const h = world.get(id, 'Hume');
  if (!h || h.maxBretons <= 0) return 'You have no ontokinetic capacity.';
  if (h.lockedUntil > world.tick) return 'A Scranton field holds your will in place.';
  return null;
}

function handleEdit(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const data = a.data as unknown as EditData;
  const h = w.get(a.actor, 'Hume');
  const pos = w.get(a.actor, 'Position');
  if (!h || !pos || !isAliveActor(w, a.actor)) return;
  const blocked = canEdit(w, a.actor);
  if (blocked) { ctx.log(blocked, 'warn', pos.district); return; }
  const magnitude = EDIT_MAGNITUDE[data.kind];
  const he = exteriorHume(w, pos.district, pos.x, pos.y);
  const targetHi = data.target !== undefined ? (w.get(data.target, 'Hume')?.hi ?? 0) : 0;
  const res = resolveEdit({ bretons: h.bretons, he, hi: h.hi, targetHi, magnitude, baseline: humeBaseline(w) });
  addStatus(w, a.actor, { id: 'ontokinesis', until: ctx.tick + 3, magnitude });
  ctx.emit({ type: 'ontokinesis', entity: a.actor, kind: data.kind, success: res.success, hl: res.hl, required: res.required });

  if (!res.success) {
    h.bretons = round2(h.bretons * 0.5);
    ctx.log(`Reality resists (h_l ${res.hl.toFixed(1)} Hm; ${res.required.toFixed(0)} Br needed). Backlash tears at you.`, 'bad', pos.district);
    damage(ctx, a.actor, res.backlash, { type: 'ontological', cause: 'ontokinetic backlash' });
    return;
  }
  h.bretons = round2(h.bretons - res.required);
  const field = ensureField(w, pos.district);
  const baseline = humeBaseline(w);
  field.fracture = round2(field.fracture + magnitude * baseline * 0.05);
  field.he = Math.max(0.05, round2(field.he - magnitude * 0.01));

  const tag = ['anomalous', 'hume', `edit:${data.kind}`];
  switch (data.kind) {
    case 'mend': {
      const healed = heal(w, a.actor, 15 + res.margin * 0.2);
      ctx.log(`Flesh remembers being whole. (+${healed.toFixed(0)} HP)`, 'good', pos.district);
      break;
    }
    case 'blink': {
      if (data.x === undefined || data.y === undefined) return;
      const map = w.res('maps')[pos.district];
      if (!map || !isPassable(map, data.x, data.y) || chebyshev(pos.x, pos.y, data.x, data.y) > 12) {
        ctx.log('There is nowhere real to go.', 'warn', pos.district);
        return;
      }
      w.move(a.actor, data.x, data.y);
      ctx.log('You are simply elsewhere.', 'good', pos.district);
      break;
    }
    case 'harm': {
      if (data.target === undefined) return;
      const dealt = damage(ctx, data.target, 12 + res.margin * 0.3, { type: 'ontological', source: a.actor, cause: 'unwritten by a reality bender' });
      ctx.log(`You edit them slightly less alive. (${dealt.toFixed(0)} dmg)`, 'combat', pos.district);
      break;
    }
    case 'unmake':
    case 'shape': {
      if (data.x === undefined || data.y === undefined) return;
      const map = w.res('maps')[pos.district];
      if (!map) return;
      const t = tileAt(map, data.x, data.y);
      if (data.kind === 'unmake' && (t === '#' || t === 'X' || t === 'Y' || t === '[' || t === 'c')) setTile(map, data.x, data.y, ',');
      else if (data.kind === 'shape' && t === '.') setTile(map, data.x, data.y, '#');
      ctx.log(data.kind === 'unmake' ? 'The wall forgets it was ever there.' : 'Matter agrees to be a wall.', 'good', pos.district);
      break;
    }
    case 'conjure': {
      ctx.emit({ type: 'conjure', entity: a.actor, item: data.item ?? 'ration' });
      ctx.log(`Something that was not there now is: ${data.item ?? 'ration'}.`, 'good', pos.district);
      break;
    }
    case 'rewrite': {
      ctx.emit({ type: 'reality-rewrite', entity: a.actor, margin: res.margin });
      ctx.log('The world shudders as its premises change.', 'warn', pos.district);
      break;
    }
  }
  witness(ctx, pos.district, pos.x, pos.y, `Saw someone bend reality (${data.kind})`, tag, { radius: 10, exclude: [a.actor], anomalous: true, subject: `entity:${a.actor}` });
}

/** SRA exposure, ontokinesis locks, willpower recovery. */
function sraSystem(ctx: Ctx): void {
  const w = ctx.world;
  for (const id of w.query('Hume', 'Position')) {
    const h = w.get(id, 'Hume')!;
    const p = w.get(id, 'Position')!;
    if (!w.isActiveDistrict(p.district)) {
      if (h.bretons < h.maxBretons) h.bretons = round2(Math.min(h.maxBretons, h.bretons + h.maxBretons / 600));
      continue;
    }
    const s = anchorStrengthAt(w, p.district, p.x, p.y);
    if (s > 0) {
      h.anchorExposure = round2(h.anchorExposure + s);
      if (h.maxBretons > 0 && s >= 0.5) h.lockedUntil = ctx.tick + 5;
      if (h.anchorExposure > 600) addStatus(w, id, { id: 'sra-nausea', until: ctx.tick + 60, magnitude: 1, note: 'Scranton exposure' });
      if (h.anchorExposure > 1440 && ctx.tick % 30 === 0) damage(ctx, id, 1, { type: 'ontological', cause: 'prolonged Scranton field exposure', piercing: true });
      // Type Green actors inside chamber-grade fields are trapped; the lock is lethal over time.
      if (h.maxBretons >= 30 && s >= 2 && ctx.tick % 10 === 0) {
        damage(ctx, id, 1, { type: 'ontological', cause: 'ontological lock in a Scranton chamber', piercing: true });
      }
    } else {
      h.anchorExposure = Math.max(0, round2(h.anchorExposure - 2));
      if (h.bretons < h.maxBretons) h.bretons = round2(Math.min(h.maxBretons, h.bretons + h.maxBretons / 600));
    }
  }
}

export function installHume(k: Kernel): void {
  k.install('hume', () => {
    k.handle('reality-edit', handleEdit);
    k.addSystem({ name: 'hume.sra', stage: 'post', run: sraSystem });
  });
}

/** Utility used by AI and UI: is the actor currently a detectable reality bender? */
export function isRealityBender(world: ReadonlyWorld, id: EntityId): boolean {
  const h = world.get(id, 'Hume');
  return !!h && h.maxBretons >= 30 && !hasTrait(world, id, 'anchored');
}

export function canSee(world: ReadonlyWorld, a: EntityId, b: EntityId, range = 12): boolean {
  const pa = world.get(a, 'Position'), pb = world.get(b, 'Position');
  if (!pa || !pb || pa.district !== pb.district) return false;
  const map = world.hasRes('maps') ? world.res('maps')[pa.district] : undefined;
  if (!map) return chebyshev(pa.x, pa.y, pb.x, pb.y) <= range;
  return lineOfSight(map, pa.x, pa.y, pb.x, pb.y, range);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
