/**
 * Pataphysics & temporal mechanics.
 *
 *  - Narrative weight: actors with narrative weight (Type Ochre, Sloth's Pit
 *    natives) may have a failed outcome rewritten by the story.
 *  - Noosphere: idea-forms accumulate as infohazards and memes spread.
 *  - SWANN author-layer events: occur in high-narrative districts.
 *  - Temporal Sinks: protected actors keep their memories through CK-Class
 *    restructurings and SCP-2000 resets.
 *  - Meta-save awareness: loading a save is a temporal discontinuity that
 *    RCT-Δt (and pataphysically aware characters) can notice.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx, Kernel } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { getField } from './fields.ts';
import { addStatus, hasTrait } from './biology.ts';

export function narrativeWeight(world: ReadonlyWorld, id: EntityId): number {
  const pos = world.get(id, 'Position');
  const w = world.get(id, 'Narrative')?.weight ?? 0;
  return pos ? w * getField(world, pos.district).narrative : w;
}

/** Plot armour: a failed outcome may be rewritten in the actor's favour. */
export function narrativeSave(ctx: Ctx, id: EntityId, label: string): boolean {
  const weight = narrativeWeight(ctx.world, id);
  if (weight <= 0) return false;
  const saved = ctx.rng(`narrative:${id}:${label}`).chance(Math.min(0.5, weight * 0.05));
  if (saved) ctx.emit({ type: 'narrative-save', entity: id, label });
  return saved;
}

export function seedIdea(world: World, idea: string, amount = 1): void {
  if (!world.hasRes('noosphere')) world.setRes('noosphere', {});
  const n = world.res('noosphere');
  n[idea] = Math.round(((n[idea] ?? 0) + amount) * 100) / 100;
}

export function noosphereLoad(world: ReadonlyWorld): number {
  if (!world.hasRes('noosphere')) return 0;
  let s = 0;
  for (const v of Object.values(world.res('noosphere'))) s += v;
  return s;
}

export function isTemporallyProtected(world: ReadonlyWorld, id: EntityId): boolean {
  return (world.get(id, 'TemporalSink')?.active ?? false) || hasTrait(world, id, 'temporal-anchor');
}

export function isPataphysicallyAware(world: ReadonlyWorld, id: EntityId): boolean {
  return narrativeWeight(world, id) >= 5 || world.get(id, 'Affiliation')?.department === 'pataphysics' || hasTrait(world, id, 'narrative-manipulator');
}

/** Called by the game layer after a save is loaded. */
export function registerTemporalDiscontinuity(ctx: Ctx, playerId: EntityId): void {
  const w = ctx.world;
  if (w.hasRes('metrics')) {
    const m = w.res('metrics');
    m.temporalAnomalies = (m.temporalAnomalies ?? 0) + 1;
  }
  if (isPataphysicallyAware(w, playerId)) {
    ctx.log('RCT-Δt flags a temporal discontinuity. You remember a version of this moment that did not happen.', 'lore');
  }
  ctx.emit({ type: 'temporal-discontinuity', entity: playerId });
}

const SWANN_EVENTS = [
  'The ceiling lights spell out a correction in Morse, then forget they did.',
  'For a moment, every sign in view reads "[REDACTED BY AUTHOR]".',
  'Someone, somewhere above the page, deletes a sentence. You feel lighter.',
  'A footnote appears in the air beside you, citing a document that does not exist yet.',
  'The narration hesitates, rereads you, and decides to keep you in.',
];

function swannSystem(ctx: Ctx): void {
  const w = ctx.world;
  for (const d of w.activeDistricts()) {
    if (getField(w, d).narrative < 2) continue;
    const r = ctx.rng(`swann:${d}`);
    if (!r.chance(0.15)) continue;
    ctx.log(`[SWANN] ${r.pick(SWANN_EVENTS)}`, 'lore', d);
    for (const id of w.entitiesIn(d)) {
      if (w.has(id, 'Narrative') && r.chance(0.5)) {
        w.get(id, 'Narrative')!.weight = Math.round((w.get(id, 'Narrative')!.weight + 0.5) * 100) / 100;
        addStatus(w, id, { id: 'author-attention', until: ctx.tick + 120, magnitude: 1 });
      }
    }
    ctx.emit({ type: 'swann-event', district: d });
  }
}

export function installPataphysics(k: Kernel): void {
  k.install('pataphysics', () => {
    k.addSystem({ name: 'pataphysics.swann', stage: 'post', every: 360, run: swannSystem });
  });
}
