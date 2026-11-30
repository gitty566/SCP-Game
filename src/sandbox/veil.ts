/**
 * Veil Integrity & Disinformation engine.
 *
 * Integrity is tracked globally and per region (0..100). Civilian witnesses
 * holding unredacted anomalous memories, uncontained breaches and leaks drain
 * it. RAISA cover-ups (Foundation strength), amnestic squads and Class-E
 * dispersals restore it. Reaching 0 triggers the Lifted Veil K-Class (Phase 6).
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { chebyshev, lineOfSight } from '../core/grid.ts';
import { anomalousMemoryCount } from '../parascience/memory.ts';
import { carriedTagged } from '../parascience/items.ts';
import { addItem, removeItem } from '../actors/inventory.ts';
import { adjustReputation, adjustWanted } from '../actors/factions.ts';
import { seedIdea } from '../parascience/pataphysics.ts';
import { goiStatus } from './era.ts';

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v * 1000) / 1000));

export function adjustVeil(world: World, delta: number, region?: string): number {
  const v = world.res('veil');
  v.global = clamp(v.global + delta);
  if (region) v.regional[region] = clamp((v.regional[region] ?? v.global) + delta * 3);
  if (world.hasRes('metrics')) world.res('metrics').veil = v.global;
  if (v.global <= 0 && world.hasRes('flags')) world.res('flags').veilBroken = true;
  return v.global;
}

export function regionOf(world: ReadonlyWorld, content: import('../core/registry.ts').ContentRegistry, district: string): string {
  return content.get('locations', district)?.region ?? 'unknown';
}

export function isCivilianWitness(world: ReadonlyWorld, id: EntityId): boolean {
  const npc = world.get(id, 'Npc');
  if (npc) return npc.role === 'civilian' || npc.role === 'merchant';
  const aff = world.get(id, 'Affiliation');
  return !!world.get(id, 'Actor')?.sapient && (!aff || aff.memberships.length === 0);
}

function onWitnessed(ctx: Ctx, e: { district: string; witnesses: EntityId[]; anomalous: boolean }): void {
  if (!e.anomalous || !ctx.world.hasRes('veil')) return;
  const loc = ctx.content.get('locations', e.district);
  if (!loc || loc.veilRule !== 'covert') return;
  const civilians = e.witnesses.filter((id) => isCivilianWitness(ctx.world, id)).length;
  if (civilians) adjustVeil(ctx.world, -0.05 * civilians, loc.region);
}

/** Macro upkeep: lingering witnesses drain, RAISA cover-ups restore. */
function veilUpkeep(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('veil')) return;
  let lingering = 0;
  for (const id of w.query('Memory', 'Position')) {
    const p = w.get(id, 'Position')!;
    const loc = ctx.content.get('locations', p.district);
    if (loc?.veilRule !== 'covert' || !isCivilianWitness(w, id)) continue;
    if ((w.get(id, 'Cognition')?.complacentUntil ?? 0) > ctx.tick) continue;
    if (anomalousMemoryCount(w, id) > 0) lingering++;
  }
  const drain = Math.min(1.5, lingering * 0.02);
  const foundation = goiStatus(w, 'foundation');
  const strength = w.hasRes('gois') ? (w.res('gois').foundation?.strength ?? 0) : 0;
  const coverup = foundation === 'active' || foundation === 'splintered' ? 0.12 * (strength / 90) : 0;
  const v = w.res('veil');
  const era = w.hasRes('era') ? w.res('era').current : 'V';
  const ceiling = ctx.content.get('eras', era)?.startingVeil ?? 100;
  const restore = v.global < ceiling ? coverup : 0;
  adjustVeil(w, restore - drain);
  if (restore > 0) v.coverups++;
  for (const r of Object.keys(v.regional).sort()) v.regional[r] = clamp(v.regional[r] + (v.global - v.regional[r]) * 0.05);
}

/** Leak evidence of the anomalous to the public. */
export function handleLeak(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const ev = carriedTagged(w, ctx.content, a.actor, 'leak');
  if (!ev) { ctx.log('You have no evidence worth leaking. Record something anomalous first.', 'warn'); return; }
  removeItem(w, a.actor, ev.uid, 1);
  const r = ctx.rng(`leak:${a.actor}`);
  const p = w.get(a.actor, 'Position');
  const region = p ? regionOf(w, ctx.content, p.district) : undefined;
  const delta = -(3 + r.int(0, 4));
  const now = adjustVeil(w, delta, region);
  w.res('veil').leaks++;
  for (const f of ['awcy', 'serpents-hand', 'parawatch']) adjustReputation(w, a.actor, f, 8);
  adjustReputation(w, a.actor, 'foundation', -10);
  adjustWanted(w, a.actor, 'foundation', 15);
  seedIdea(w, 'the-anomalous-is-real', 5);
  ctx.emit({ type: 'leak', entity: a.actor, delta });
  ctx.log(`The footage spreads faster than RAISA can scrub it. Veil Integrity ${now.toFixed(1)}%.`, 'warn');
}

/** Record evidence of a visible anomaly with a camera or phone. */
export function handleRecord(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  if (!p) return;
  if (!carriedTagged(w, ctx.content, a.actor, 'evidence-capture')) { ctx.log('You need a camera or phone.', 'warn'); return; }
  const map = w.res('maps')[p.district];
  const subject = w.entitiesIn(p.district).find((id) => {
    if (id === a.actor) return false;
    const an = w.get(id, 'Anomaly');
    const visibleAnomaly = an && an.status !== 'contained';
    const anomalousActor = w.get(id, 'Traits')?.list.includes('anomalous') && !w.has(id, 'Disguise') && w.has(id, 'Actor') && w.get(id, 'Actor')!.species !== 'human';
    if (!visibleAnomaly && !anomalousActor && !(an && w.get(a.actor, 'Affiliation')!.clearance >= 2)) return false;
    const q = w.get(id, 'Position')!;
    return chebyshev(p.x, p.y, q.x, q.y) <= 8 && (!map || lineOfSight(map, p.x, p.y, q.x, q.y, 8));
  });
  if (subject === undefined) { ctx.log('Nothing anomalous in frame.', 'warn'); return; }
  addItem(w, ctx.content, a.actor, 'anomalous-footage', 1, { note: w.get(subject, 'Name')?.name ?? 'unknown subject', link: subject });
  ctx.emit({ type: 'recorded', entity: a.actor, subject });
  ctx.log(`Recorded: ${w.get(subject, 'Name')?.name ?? 'something impossible'}.`, 'good');
}

export function installVeil(k: Kernel): void {
  k.install('veil', () => {
    k.on('witnessed', (ctx, e) => onWitnessed(ctx, e as never));
    k.handle('leak', handleLeak);
    k.handle('record', handleRecord);
    k.addSystem({ name: 'veil.upkeep', stage: 'post', every: 60, run: veilUpkeep });
  });
}
