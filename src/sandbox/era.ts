/**
 * Chronological & multiversal Era engine.
 *
 * Every GoI carries a per-era status. Switching eras (natural passage of
 * time, RCT-Δt timejumps, timeline mixing) recomputes each status and emits
 * activation, retirement and transformation events. Precursor organisations
 * consolidate into their successor, and members migrate with them.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { GoIState } from '../core/components.ts';
import type { EraDef, GoIDef, GoIStatus } from '../content/types.ts';
import { dateAt, TICKS_PER_DAY, TICKS_PER_YEAR, START_OFFSET } from '../core/time.ts';
import { isTemporallyProtected } from '../parascience/pataphysics.ts';

export const STATUS_RANK: Record<GoIStatus, number> = {
  inactive: 0, defunct: 1, transformed: 2, nascent: 3, precursor: 4, splintered: 5, active: 6,
};
const STRENGTH_SCALE: Record<GoIStatus, number> = {
  inactive: 0, defunct: 0, transformed: 0, nascent: 0.4, precursor: 0.8, splintered: 0.6, active: 1,
};
export const OPERATING: ReadonlySet<string> = new Set(['active', 'splintered', 'nascent', 'precursor']);

export function erasInOrder(content: ContentRegistry): EraDef[] {
  return content.list('eras').slice().sort((a, b) => a.ordinal - b.ordinal);
}

export function statusIn(goi: GoIDef, eras: string[]): GoIStatus {
  let best: GoIStatus = 'inactive';
  for (const e of eras) {
    const s = goi.eraStatus[e] ?? 'inactive';
    if (STATUS_RANK[s] > STATUS_RANK[best]) best = s;
  }
  return best;
}

export function transformTarget(content: ContentRegistry, goi: GoIDef, eraId: string): string | undefined {
  const era = content.get('eras', eraId);
  if (!era || !goi.transforms) return undefined;
  let into: string | undefined;
  for (const t of goi.transforms) {
    const te = content.get('eras', t.era);
    if (te && te.ordinal <= era.ordinal) into = t.into;
  }
  return into;
}

export function goiStatus(world: ReadonlyWorld, id: string): string {
  return world.hasRes('gois') ? (world.res('gois')[id]?.status ?? 'inactive') : 'active';
}

export function isOperating(world: ReadonlyWorld, id: string): boolean {
  return OPERATING.has(goiStatus(world, id));
}

/** Initialise era + GoI resources for a new world. */
export function initEra(world: World, content: ContentRegistry, eraId: string, mixed: string[] = []): void {
  const era = content.must('eras', eraId);
  world.setRes('era', { current: era.id, mixed: mixed.filter((m) => m !== era.id), history: [{ era: era.id, tick: world.tick }] });
  const states: Record<string, GoIState> = {};
  for (const g of content.list('gois')) {
    const status = statusIn(g, [era.id, ...mixed]);
    const st: GoIState = { status, strength: Math.round(g.strength * STRENGTH_SCALE[status]), lastOp: '', ops: 0 };
    if (status === 'transformed') st.transformedInto = transformTarget(content, g, era.id);
    states[g.id] = st;
  }
  world.setRes('gois', states);
}

export interface EraTransition { from: string; to: string; activated: string[]; retired: string[]; transformed: Array<{ id: string; into: string }> }

/** Switch the current era (natural advance, timejump or canon change). */
export function setEra(ctx: Ctx, eraId: string, opts: { mixed?: string[]; reason?: string } = {}): EraTransition {
  const w = ctx.world;
  const era = ctx.content.must('eras', eraId);
  const state = w.res('era');
  const from = state.current;
  if (opts.mixed) state.mixed = opts.mixed.filter((m) => m !== era.id);
  state.current = era.id;
  state.history.push({ era: era.id, tick: ctx.tick });
  const gois = w.res('gois');
  const result: EraTransition = { from, to: era.id, activated: [], retired: [], transformed: [] };
  for (const g of ctx.content.list('gois')) {
    const prev = gois[g.id] ?? { status: 'inactive', strength: 0, lastOp: '', ops: 0 };
    const next = statusIn(g, [era.id, ...state.mixed]);
    if (prev.status === next) continue;
    const wasOperating = OPERATING.has(prev.status), nowOperating = OPERATING.has(next);
    prev.status = next;
    if (nowOperating && !wasOperating) {
      prev.strength = Math.max(prev.strength, Math.round(g.strength * STRENGTH_SCALE[next]));
      result.activated.push(g.id);
      ctx.emit({ type: 'goi-activated', goi: g.id, era: era.id });
    } else if (!nowOperating && wasOperating) {
      if (next === 'transformed') {
        const into = transformTarget(ctx.content, g, era.id) ?? 'defunct';
        prev.transformedInto = into;
        result.transformed.push({ id: g.id, into });
        ctx.emit({ type: 'goi-transformed', goi: g.id, into, era: era.id });
        migrateMembers(ctx, g.id, into);
      } else {
        result.retired.push(g.id);
        ctx.emit({ type: 'goi-retired', goi: g.id, status: next, era: era.id });
      }
      prev.strength = 0;
    } else {
      prev.strength = Math.round(g.strength * STRENGTH_SCALE[next]);
    }
    gois[g.id] = prev;
  }
  ctx.log(`${era.name}${opts.reason ? ` (${opts.reason})` : ''}. ${result.activated.length} groups rise, ${result.retired.length} fade, ${result.transformed.length} consolidate.`, 'system');
  ctx.emit({ type: 'era-changed', from, to: era.id });
  return result;
}

function migrateMembers(ctx: Ctx, from: string, into: string): void {
  if (into === 'defunct') return;
  const w = ctx.world;
  for (const id of w.query('Affiliation')) {
    const aff = w.get(id, 'Affiliation')!;
    const m = aff.memberships.find((x) => x.faction === from);
    if (!m) continue;
    aff.memberships = aff.memberships.filter((x) => x.faction !== from);
    if (!aff.memberships.some((x) => x.faction === into)) aff.memberships.push({ ...m, faction: into, since: ctx.tick });
    aff.reputation[into] = Math.max(aff.reputation[into] ?? 0, aff.reputation[from] ?? 0);
    if (w.has(id, 'Player')) ctx.log(`${ctx.content.get('gois', from)?.name ?? from} consolidates into ${ctx.content.get('gois', into)?.name ?? into}. Your membership carries over.`, 'info');
  }
  for (const id of w.query('Npc')) {
    const n = w.get(id, 'Npc')!;
    if (n.faction === from) n.faction = into;
  }
}

/** Calendar year at the current tick. */
export function currentYear(world: ReadonlyWorld): number {
  return dateAt(world.res('config').startYear, world.tick).year;
}

/** Natural progression: when the calendar passes an era's final year, the next era begins. */
function eraClock(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('era') || !w.hasRes('config')) return;
  const era = ctx.content.get('eras', w.res('era').current);
  if (!era) return;
  if (currentYear(w) > era.years[1]) {
    const next = erasInOrder(ctx.content).find((e) => e.ordinal > era.ordinal);
    if (next) setEra(ctx, next.id, { reason: 'the years turn' });
  }
}

/** RCT-Δt timejump: requires the timejump ability or a personal temporal sink. */
export function handleTimejump(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const target = (a.data as { era: string }).era;
  const era = ctx.content.get('eras', target);
  if (!era) { ctx.log(`Unknown era '${target}'.`, 'warn'); return; }
  const can = w.get(a.actor, 'Abilities')?.list.includes('timejump') || isTemporallyProtected(w, a.actor);
  if (!can) { ctx.log('You have no means of moving through time (RCT-Δt clearance or a temporal sink).', 'warn'); return; }
  const cfg = w.res('config');
  const elapsedYears = Math.floor((ctx.tick + START_OFFSET) / TICKS_PER_YEAR);
  cfg.startYear = era.defaultStartYear - elapsedYears;
  setEra(ctx, era.id, { reason: 'temporal displacement' });
  const veil = w.res('veil');
  veil.global = era.startingVeil;
  ctx.emit({ type: 'timejump', entity: a.actor, era: era.id });
}

export function installEra(k: import('../core/kernel.ts').Kernel): void {
  k.install('era', () => {
    k.handle('timejump', handleTimejump);
    k.addSystem({ name: 'era.clock', stage: 'post', every: TICKS_PER_DAY, run: eraClock });
  });
}
