/**
 * Global and location-scale anomalies plus derived world metrics.
 *
 *  - SCP-2317: chains break over time. Ritual Calabasas does nothing.
 *  - SCP-4494: Archon. Containing it erodes law enforcement.
 *  - SCP-3999: studying it deepens narrative instability (ZK risk).
 *  - SCP-871: replicator mass grows exponentially while it is loose (NK risk).
 *  - SCP-2932: portal pressure (DK risk).
 *  - SCP-3000: Y-909 harvesting at the Bay of Bengal.
 * Derived metrics: realityFracture, memeticCorruption, dominanceShift.
 */
import type { World } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import { TICKS_PER_DAY } from '../core/time.ts';
import { addItem } from '../actors/inventory.ts';
import { noosphereLoad } from '../parascience/pataphysics.ts';
import { exposeTo } from '../parascience/memetics.ts';
import { bumpMetric, hasFlag, metric, setMetric, adjustVeil } from '../sandbox/index.ts';
import { eraActive, scpDef } from './anomalies.ts';

export function initGlobalAnomalies(world: World, content: import('../core/registry.ts').ContentRegistry): void {
  const m = world.res('metrics');
  const has = (id: string) => { const d = content.get('scps', id); return !!d && eraActive(world, d); };
  m.humanity ??= 100;
  m.habitability ??= 100;
  m.devourerChains ??= has('scp-2317') ? Number(content.get('scps', 'scp-2317')!.behavior.params?.chains ?? 6) : 6;
  m.narrativeInstability ??= 0;
  m.daeviteResurgence ??= 0;
  m.hkPressure ??= 0;
  m.deificFollowers ??= 0;
  m.dominanceShift ??= 0;
  m.memeticCorruption ??= 0;
  m.portalPressure ??= 0;
  m.lawEnforcement ??= 100;
  m.realityFracture ??= 0;
  m.deathFailure ??= 0;
  m.replicatorMass ??= 0;
  m.y909Supply ??= 10;
  if (!world.hasRes('flags')) world.setRes('flags', {});
  const f = world.res('flags');
  f.scp4494Contained ??= false;
  f.scp2000Operational ??= has('scp-2000');
}

function daily(ctx: Ctx): void {
  const w = ctx.world;
  const rng = ctx.rng('globals');
  const s2317 = ctx.content.get('scps', 'scp-2317');
  if (s2317 && eraActive(w, s2317) && metric(w, 'devourerChains', 6) > 0) {
    const p = Number(s2317.behavior.params?.breakChancePerDay ?? 0.008) * (hasFlag(w, 'scarlet-king') ? 2 : 1);
    if (rng.chance(p)) {
      const left = bumpMetric(w, ctx.content, 'devourerChains', -1);
      ctx.log(`SCP-2317: another chain has broken. ${Math.max(0, left)} remain. Ritual Calabasas was performed on schedule. It did nothing.`, 'bad');
      ctx.emit({ type: 'chain-broken', remaining: left });
    }
  }
  if (hasFlag(w, 'scp4494Contained')) {
    setMetric(w, 'lawEnforcement', Math.max(0, metric(w, 'lawEnforcement', 100) - 5));
    adjustVeil(w, -0.5);
    bumpMetric(w, ctx.content, 'infrastructure', -0.5);
  } else {
    setMetric(w, 'lawEnforcement', Math.min(100, metric(w, 'lawEnforcement', 100) + 2));
  }
  setMetric(w, 'narrativeInstability', Math.max(0, metric(w, 'narrativeInstability') - 0.3));
  const s2932 = ctx.content.get('scps', 'scp-2932');
  if (s2932 && eraActive(w, s2932)) bumpMetric(w, ctx.content, 'portalPressure', Number(s2932.behavior.params?.perDay ?? 0.2));
  // SCP-871 grows exponentially while any instance is loose and unwatched.
  const cakes = w.query('Anomaly').filter((id) => w.get(id, 'Anomaly')!.scp === 'scp-871');
  const loose = cakes.filter((id) => w.get(id, 'Anomaly')!.status !== 'contained');
  const looseUnwatched = loose.filter((id) => { const p = w.get(id, 'Position'); return !p || !w.isActiveDistrict(p.district); });
  const mass = metric(w, 'replicatorMass');
  if (looseUnwatched.length) setMetric(w, 'replicatorMass', Math.max(loose.length, mass * 1.6 + loose.length));
  else if (!loose.length) setMetric(w, 'replicatorMass', Math.max(0, Math.floor(mass * 0.5)));
  else setMetric(w, 'replicatorMass', Math.max(mass, loose.length));
  // Dominance shift: SCP-1000 at large plus non-human faction strength.
  const bigfoot = w.query('Anomaly').some((id) => w.get(id, 'Anomaly')!.scp === 'scp-1000' && w.get(id, 'Anomaly')!.status !== 'contained');
  if (bigfoot) bumpMetric(w, ctx.content, 'dominanceShift', 12);
  // Habitability loss under a hostile sun world-seed.
  if (hasFlag(w, 'sun-hazard')) bumpMetric(w, ctx.content, 'habitabilityLoss', 0.1);
}

function hourly(ctx: Ctx): void {
  const w = ctx.world;
  let fracture = 0;
  if (w.hasRes('fields')) for (const f of Object.values(w.res('fields'))) fracture += f.fracture;
  setMetric(w, 'realityFracture', Math.round(fracture * 10) / 10);
  const corruption = noosphereLoad(w) / 20 + (hasFlag(w, 'perceptualMadness') ? 100 : 0);
  setMetric(w, 'memeticCorruption', Math.max(metric(w, 'memeticCorruption'), Math.round(corruption * 10) / 10));
  const loss = metric(w, 'habitabilityLoss');
  if (loss > 0) setMetric(w, 'habitability', Math.max(0, 100 - loss));
}

/** SCP-3000: harvest Y-909 at the Bay of Bengal (exposure erodes the self). */
export function handleHarvest(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  const def = scpDef(ctx.content, w, 'scp-3000');
  if (!p || !def || def.home !== p.district) { ctx.log('There is nothing to harvest here.', 'warn'); return; }
  if ((w.get(a.actor, 'Affiliation')?.clearance ?? 0) < 4) { ctx.log('Harvest operations require Level 4 clearance.', 'warn'); return; }
  addItem(w, ctx.content, a.actor, 'y-909');
  bumpMetric(w, ctx.content, 'y909Supply', 1);
  for (const h of def.hazards ?? []) exposeTo(ctx, a.actor, h, 'scp-3000');
  ctx.emit({ type: 'harvest', entity: a.actor });
  ctx.log('The submersible returns with Y-909. You try not to think about what you saw down there, and find you can\'t remember your middle name.', 'lore');
}

/** SCP-140: writing in the Chronicle makes the Daevite Empire more real. */
function onItemUsed(ctx: Ctx, e: { entity: number; item: string }): void {
  if (e.item !== 'scp-140-chronicle') return;
  const def = ctx.content.get('scps', 'scp-140');
  const per = Number(def?.behavior.params?.perUse ?? 12);
  const v = bumpMetric(ctx.world, ctx.content, 'daeviteResurgence', per);
  ctx.log(`You write in SCP-140. Somewhere, the Daevite Empire becomes a little more true (${v.toFixed(0)}/100).`, 'bad');
  if (v >= 50 && ctx.world.hasRes('gois') && ctx.world.res('gois').daevites?.status !== 'active') {
    ctx.world.res('gois').daevites.status = 'active';
    ctx.world.res('gois').daevites.strength = 30;
    ctx.emit({ type: 'goi-activated', goi: 'daevites', reason: 'SCP-140' });
  }
}

/** SCP-3999: studying it feeds narrative instability; SCP-4494 containment toggles the Archon flag. */
function onStudied(ctx: Ctx, e: { entity: number; scp: string }): void {
  if (e.scp === 'scp-3999') {
    const def = ctx.content.get('scps', 'scp-3999');
    bumpMetric(ctx.world, ctx.content, 'narrativeInstability', Number(def?.behavior.params?.perStudy ?? 6));
    const n = ctx.world.get(e.entity, 'Narrative') ?? ctx.world.add(e.entity, 'Narrative', { weight: 0 });
    n.weight += 1;
    ctx.log('You are at the center of everything that happens to you. Talloran would understand.', 'bad');
  }
}

export function installGlobals(k: Kernel): void {
  k.install('globals', () => {
    k.addSystem({ name: 'globals.daily', stage: 'post', every: TICKS_PER_DAY, run: daily });
    k.addSystem({ name: 'globals.hourly', stage: 'post', every: 60, run: hourly });
    k.handle('harvest', handleHarvest);
    k.on('item-used', (ctx, e) => onItemUsed(ctx, e as never));
    k.on('studied', (ctx, e) => onStudied(ctx, e as never));
  });
}
