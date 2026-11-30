/**
 * K-Class End-of-the-World state machine. Scenarios trigger on conditions
 * over world metrics and flags, apply persistent effects (destroy layers,
 * kill the unprotected, rewrite metrics) and transform the sandbox. None of
 * them forces a game over. Recovery runs through SCP-2000, temporal resets
 * or global amnestic dispersal, depending on the scenario.
 */
import type { ReadonlyWorld, World } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import type { Condition, KClassDef, ScenarioEffect } from '../content/types.ts';
import { isAliveActor, hasTrait, kill } from '../parascience/biology.ts';
import { isTemporallyProtected, narrativeWeight } from '../parascience/pataphysics.ts';
import { devastate, updateDestructionMetrics } from '../atlas/facility.ts';
import { locationState } from '../atlas/atlas.ts';
import { setFlag, setMetric } from '../sandbox/index.ts';
import { holdsOverwatch } from './governance.ts';

export function evaluateCondition(c: Condition, metrics: Record<string, number>, flags: Record<string, boolean>): boolean {
  if ('all' in c) return c.all.every((x) => evaluateCondition(x, metrics, flags));
  if ('any' in c) return c.any.some((x) => evaluateCondition(x, metrics, flags));
  if ('flag' in c) return !!flags[c.flag];
  const v = metrics[c.metric];
  if (v === undefined) return false;
  switch (c.op) {
    case '>=': return v >= c.value;
    case '<=': return v <= c.value;
    case '>': return v > c.value;
    case '<': return v < c.value;
    case '==': return v === c.value;
  }
}

export function initKClass(world: World): void {
  world.setRes('kclass', { active: [], history: [], scheduled: [], recoveries: 0 });
  world.setRes('death', { pending: false, options: [], cause: '', tick: 0 });
}

export function activeScenarios(world: ReadonlyWorld): string[] {
  return world.hasRes('kclass') ? world.res('kclass').active : [];
}

function isProtected(ctx: Ctx, id: EntityId, protectedBy: string[]): boolean {
  const w = ctx.world;
  const pos = w.get(id, 'Position');
  if (!pos) return protectedBy.includes('off-world') || protectedBy.includes('extradimensional');
  const loc = ctx.content.get('locations', pos.district);
  if (loc && protectedBy.includes(loc.layer)) return true;
  if (protectedBy.includes('scp-2000') && loc?.contains?.includes('scp-2000')) return true;
  if (protectedBy.includes('pataphysical') && narrativeWeight(w, id) >= 5) return true;
  if (protectedBy.includes('temporal-sink') && isTemporallyProtected(w, id)) return true;
  for (const t of ['digital', 'undead', 'iwt']) if (protectedBy.includes(t) && hasTrait(w, id, t)) return true;
  return false;
}

function applyEffect(ctx: Ctx, k: KClassDef, e: ScenarioEffect): void {
  const w = ctx.world;
  const rng = ctx.rng(`kclass:${k.id}:${e.kind}`);
  switch (e.kind) {
    case 'set-metric': setMetric(w, e.metric, e.value); break;
    case 'add-metric': setMetric(w, e.metric, Math.max(0, (w.res('metrics')[e.metric] ?? 0) + e.value)); break;
    case 'set-flag': setFlag(w, e.flag); break;
    case 'veil': w.res('veil').global = Math.max(0, Math.min(100, e.value)); w.res('metrics').veil = w.res('veil').global; break;
    case 'destroy-layer': {
      const targets = rng.shuffle(ctx.content.list('locations').filter((l) => l.layer === e.layer && !l.contains?.includes('scp-2000')).map((l) => l.id));
      for (const id of targets.slice(0, Math.round(targets.length * e.fraction))) devastate(ctx, id, `${k.code}: ${k.name}`);
      updateDestructionMetrics(w, ctx);
      break;
    }
    case 'kill-unprotected': {
      for (const id of w.query('Health')) {
        if (!isAliveActor(w, id) || w.has(id, 'Anomaly') || isProtected(ctx, id, e.protectedBy)) continue;
        if (rng.chance(e.fraction)) kill(ctx, id, `${k.code}: ${k.name}`);
      }
      break;
    }
    case 'unlock-location': setFlag(w, `unlocked:${e.location}`); break;
    case 'schedule': w.res('kclass').scheduled.push({ id: e.scenario, at: ctx.tick + e.afterTicks }); break;
    case 'faction-strength': {
      const g = w.res('gois')[e.faction];
      if (g) { g.status = 'active'; g.strength = e.value; }
      break;
    }
  }
}

export function triggerScenario(ctx: Ctx, id: string): boolean {
  const w = ctx.world;
  const k = ctx.content.get('kclass', id);
  const state = w.res('kclass');
  if (!k || state.active.includes(id)) return false;
  state.active.push(id);
  state.history.push({ id, tick: ctx.tick });
  ctx.log(`══ ${k.code} SCENARIO: ${k.name.toUpperCase()} ══`, 'bad');
  ctx.log(k.description, 'bad');
  for (const e of k.effects) applyEffect(ctx, k, e);
  ctx.log(`Continuation: ${k.continuation.description}${k.recoverable ? ` Recovery: ${(k.recoveryVia ?? []).join(', ')}.` : ' This cannot be undone.'}`, 'lore');
  ctx.emit({ type: 'kclass', id, code: k.code });
  return true;
}

function evaluateAll(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('kclass')) return;
  const state = w.res('kclass');
  const due = state.scheduled.filter((s) => s.at <= ctx.tick);
  state.scheduled = state.scheduled.filter((s) => s.at > ctx.tick);
  for (const s of due) {
    if (s.id === 'adk') setFlag(w, 'adkForced');
    triggerScenario(ctx, s.id);
  }
  const metrics = w.res('metrics');
  const flags = w.res('flags');
  for (const k of ctx.content.list('kclass').slice().sort((a, b) => a.precedence - b.precedence)) {
    if (state.active.includes(k.id)) continue;
    if (evaluateCondition(k.trigger, metrics, flags)) triggerScenario(ctx, k.id);
  }
}

/** Restore the world: SCP-2000 rebuild, temporal reset or global amnestic (Lifted Veil only). */
export function performRecovery(ctx: Ctx, by: EntityId, method: 'scp-2000' | 'temporal' | 'global-amnestic'): string[] {
  const w = ctx.world;
  const state = w.res('kclass');
  const recovered = state.active.filter((id) => {
    const k = ctx.content.get('kclass', id);
    return !!k?.recoverable && (k.recoveryVia ?? []).includes(method);
  });
  if (!recovered.length) return [];
  state.active = state.active.filter((id) => !recovered.includes(id));
  state.recoveries++;
  if (method !== 'global-amnestic') {
    const atlas = w.res('atlas');
    const maps = w.res('maps');
    for (const loc of ctx.content.list('locations')) {
      const st = atlas[loc.id];
      if (!st?.destroyed || !['baseline', 'nexus', 'freeport'].includes(loc.layer)) continue;
      st.destroyed = false;
      st.population = loc.population;
      st.containment = 100;
      for (const id of w.entitiesIn(loc.id)) if (!w.has(id, 'Player') && (w.get(id, 'Health')?.dead || w.has(id, 'ItemPile'))) w.destroy(id);
      if (!w.entitiesIn(loc.id).some((id) => w.has(id, 'Player'))) { delete maps[loc.id]; st.generated = false; }
    }
    const m = w.res('metrics');
    Object.assign(m, { humanity: 100, habitability: 100, habitabilityLoss: 0, infrastructure: 100, replicatorMass: 0, memeticCorruption: 0, dominanceShift: 0, deathFailure: 0, hkPressure: 0, portalPressure: 0 });
    m.devourerChains = Math.max(1, m.devourerChains ?? 6);
    m.narrativeInstability = Math.min(m.narrativeInstability ?? 0, 50);
    m.rakmouLeusan = Math.max(m.rakmouLeusan ?? 50, 25);
    updateDestructionMetrics(w, ctx);
    for (const f of ['earthLost', 'earthSalted', 'greenhouse', 'perceptualMadness', 'deificDominion', 'adkForced', 'realityFailed']) delete w.res('flags')[f];
    state.scheduled = [];
    for (const id of w.query('Memory')) {
      if (isTemporallyProtected(w, id)) continue;
      const mem = w.get(id, 'Memory')!;
      for (const ep of mem.episodes) ep.origin = 'implanted';
    }
  }
  delete w.res('flags').veilLifted;
  delete w.res('flags').veilBroken;
  const era = ctx.content.get('eras', w.res('era').current);
  w.res('veil').global = Math.max(w.res('veil').global, method === 'global-amnestic' ? 50 : (era?.startingVeil ?? 80));
  w.res('metrics').veil = w.res('veil').global;
  ctx.emit({ type: 'recovered', method, scenarios: recovered, by });
  ctx.log(method === 'scp-2000'
    ? 'SCP-2000 cycles. Billions wake with implanted memories of an ordinary life. The world is restored; only the protected remember.'
    : method === 'temporal' ? 'RCT-Δt folds the timeline back. The catastrophe never happened, except to you.'
      : 'A global amnestic dispersal re-establishes normalcy. The public forgets what it learned.', 'good');
  return recovered;
}

export function handleActivate2000(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  const loc = p ? ctx.content.get('locations', p.district) : undefined;
  if (!loc?.contains?.includes('scp-2000')) { ctx.log('SCP-2000 is beneath Yellowstone. You are not there.', 'warn'); return; }
  if (!w.res('flags').scp2000Operational) { ctx.log('SCP-2000 is not operational in this world.', 'warn'); return; }
  if ((w.get(a.actor, 'Affiliation')?.clearance ?? 0) < 4 && !holdsOverwatch(w, a.actor)) { ctx.log('Activating SCP-2000 requires Level 4 clearance or Overwatch authority.', 'warn'); return; }
  const done = performRecovery(ctx, a.actor, 'scp-2000');
  if (!done.length) ctx.log('No active catastrophe that SCP-2000 can reverse. The machine waits.', 'info');
}

export function installKClass(k: Kernel): void {
  k.install('kclass', () => {
    k.addSystem({ name: 'kclass.evaluate', stage: 'post', every: 60, run: evaluateAll });
    k.handle('activate-2000', handleActivate2000);
    k.on('reality-rewrite', (ctx, e) => {
      if ((e.margin as number) >= 0) setFlag(ctx.world, 'realityRewritten');
    });
    k.on('timejump', (ctx, e) => { performRecovery(ctx, e.entity as EntityId, 'temporal'); });
    k.on('amnestic-dispersal', (ctx, e) => {
      if (e.scope === 'global' && (e.drug === 'E' || e.drug === 'G')) performRecovery(ctx, e.by as EntityId, 'global-amnestic');
    });
    k.on('devastated', (ctx, e) => { void locationState(ctx.world, ctx.content, String(e.district)); });
  });
}
