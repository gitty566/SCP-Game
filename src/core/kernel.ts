/**
 * Deterministic tick kernel.
 *
 *   tick += 1
 *   PRE      mutation systems          (stage 'pre')
 *   PLAN     world frozen; planners propose actions (pure; parallelisable)
 *   SORT     initiative desc → priority desc → actor asc → seq asc
 *   MUTATE   single-threaded resolution through registered handlers
 *   EVENTS   flush
 *   POST     mutation systems          (stage 'post', optional cadence)
 *   MACRO    macro systems over inactive districts every `macroInterval` ticks
 *   EVENTS   flush
 */
import type { ReadonlyWorld } from './ecs.ts';
import { World } from './ecs.ts';
import type { EntityId, LogKind, LogState } from './components.ts';
import { Rng, streamFor } from './rng.ts';
import type { ContentRegistry } from './registry.ts';

export interface Action<D = Record<string, unknown>> {
  type: string;
  actor: EntityId;
  initiative?: number;
  priority?: number;
  data?: D;
}

export interface QueuedAction<D = Record<string, unknown>> extends Action<D> {
  seq: number;
  initiative: number;
  priority: number;
  data: D;
}

export interface GameEvent {
  type: string;
  [key: string]: unknown;
}

export interface PlanCtx {
  readonly world: ReadonlyWorld;
  readonly tick: number;
  readonly content: ContentRegistry;
  rng(label: string): Rng;
  /** Entities in active districts (ascending id). */
  activeEntities(): EntityId[];
}

export interface Ctx {
  readonly world: World;
  readonly kernel: Kernel;
  readonly tick: number;
  readonly content: ContentRegistry;
  rng(label: string): Rng;
  emit(event: GameEvent): void;
  log(text: string, kind?: LogKind, district?: string): void;
  queue(action: Action): void;
}

export interface Planner {
  name: string;
  plan(ctx: PlanCtx, out: Action[]): void;
}

export type ActionHandler = (ctx: Ctx, action: QueuedAction) => void;
export type EventHandler = (ctx: Ctx, event: GameEvent) => void;

export interface TickSystem {
  name: string;
  stage: 'pre' | 'post';
  /** Run every N ticks (default 1). */
  every?: number;
  run(ctx: Ctx): void;
}

export interface MacroSystem {
  name: string;
  run(ctx: Ctx, inactiveDistricts: string[]): void;
}

export interface TickReport {
  tick: number;
  actions: number;
  resolved: number;
  unhandled: number;
  events: number;
  macro: boolean;
}

export const LOG_LIMIT = 400;
export const DEFAULT_MACRO_INTERVAL = 60;
const MAX_EVENTS_PER_FLUSH = 20000;

export function compareActions(a: QueuedAction, b: QueuedAction): number {
  if (a.initiative !== b.initiative) return b.initiative - a.initiative;
  if (a.priority !== b.priority) return b.priority - a.priority;
  if (a.actor !== b.actor) return a.actor - b.actor;
  return a.seq - b.seq;
}

export function appendLog(world: World, text: string, kind: LogKind = 'info', district?: string): void {
  if (!world.hasRes('log')) world.setRes('log', { seq: 0, entries: [] });
  const log = world.res('log') as LogState;
  log.seq += 1;
  log.entries.push({ seq: log.seq, tick: world.tick, text, kind, district });
  if (log.entries.length > LOG_LIMIT) log.entries.splice(0, log.entries.length - LOG_LIMIT);
}

export class Kernel {
  world: World;
  readonly content: ContentRegistry;
  private planners: Planner[] = [];
  private handlers = new Map<string, ActionHandler>();
  private systems: TickSystem[] = [];
  private macros: MacroSystem[] = [];
  private listeners = new Map<string, EventHandler[]>();
  private external: Action[] = [];
  private eventQueue: GameEvent[] = [];
  private installed = new Set<string>();
  macroInterval = DEFAULT_MACRO_INTERVAL;

  constructor(world: World, content: ContentRegistry) {
    this.world = world;
    this.content = content;
  }

  /** Guard so that each module installs its systems exactly once. */
  install(moduleName: string, fn: (k: Kernel) => void): void {
    if (this.installed.has(moduleName)) return;
    this.installed.add(moduleName);
    fn(this);
  }

  isInstalled(moduleName: string): boolean {
    return this.installed.has(moduleName);
  }

  addPlanner(p: Planner): void {
    if (this.planners.some((x) => x.name === p.name)) throw new Error(`Planner '${p.name}' already registered`);
    this.planners.push(p);
  }

  handle(type: string, fn: ActionHandler): void {
    if (this.handlers.has(type)) throw new Error(`Handler for action '${type}' already registered`);
    this.handlers.set(type, fn);
  }

  hasHandler(type: string): boolean {
    return this.handlers.has(type);
  }

  addSystem(s: TickSystem): void {
    if (this.systems.some((x) => x.name === s.name)) throw new Error(`System '${s.name}' already registered`);
    this.systems.push(s);
  }

  addMacro(m: MacroSystem): void {
    if (this.macros.some((x) => x.name === m.name)) throw new Error(`Macro system '${m.name}' already registered`);
    this.macros.push(m);
  }

  on(eventType: string, fn: EventHandler): void {
    const arr = this.listeners.get(eventType);
    if (arr) arr.push(fn); else this.listeners.set(eventType, [fn]);
  }

  /** Queue an action for resolution on the next tick. */
  queue(action: Action): void {
    this.external.push(action);
  }

  pendingActions(): readonly Action[] {
    return this.external;
  }

  rng(label: string, tick = this.world.tick): Rng {
    return streamFor(this.world.seed, tick, label);
  }

  /** Mutation context bound to the current tick. Usable outside step() for setup code. */
  ctx(): Ctx {
    const world = this.world;
    const tick = world.tick;
    return {
      world,
      kernel: this,
      tick,
      content: this.content,
      rng: (label: string) => streamFor(world.seed, tick, label),
      emit: (e: GameEvent) => { this.eventQueue.push(e); },
      log: (text: string, kind?: LogKind, district?: string) => appendLog(world, text, kind, district),
      queue: (a: Action) => { this.external.push(a); },
    };
  }

  /** Deliver queued events immediately (used by setup code and the step loop). */
  flushEvents(ctx: Ctx = this.ctx()): number {
    let delivered = 0;
    while (this.eventQueue.length) {
      const e = this.eventQueue.shift()!;
      delivered++;
      if (delivered > MAX_EVENTS_PER_FLUSH) {
        this.eventQueue.length = 0;
        appendLog(this.world, 'Event storm suppressed (cascade exceeded flush limit).', 'system');
        break;
      }
      const specific = this.listeners.get(e.type);
      if (specific) for (const fn of specific) fn(ctx, e);
      const any = this.listeners.get('*');
      if (any) for (const fn of any) fn(ctx, e);
    }
    return delivered;
  }

  step(): TickReport {
    const world = this.world;
    const tick = world.advanceTick();
    const ctx = this.ctx();
    let events = 0;

    for (const s of this.systems) if (s.stage === 'pre' && tick % (s.every ?? 1) === 0) s.run(ctx);
    events += this.flushEvents(ctx);

    // PLAN (read-only)
    const proposed: Action[] = [];
    const active = world.activeDistricts();
    let activeCache: EntityId[] | null = null;
    const planCtx: PlanCtx = {
      world,
      tick,
      content: this.content,
      rng: (label: string) => streamFor(world.seed, tick, label),
      activeEntities: () => {
        if (!activeCache) {
          const all: EntityId[] = [];
          for (const d of active) all.push(...world.entitiesIn(d));
          activeCache = all.sort((a, b) => a - b);
        }
        return activeCache;
      },
    };
    world.freeze();
    try {
      for (const p of this.planners) p.plan(planCtx, proposed);
    } finally {
      world.thaw();
    }

    // SORT
    const queued: QueuedAction[] = [];
    let seq = 0;
    const ext = this.external;
    this.external = [];
    for (const a of ext) queued.push(normalise(a, seq++));
    for (const a of proposed) queued.push(normalise(a, seq++));
    queued.sort(compareActions);

    // MUTATE
    let resolved = 0;
    let unhandled = 0;
    for (const a of queued) {
      if (a.actor !== 0 && !world.isAlive(a.actor)) continue;
      const fn = this.handlers.get(a.type);
      if (!fn) { unhandled++; continue; }
      fn(ctx, a);
      resolved++;
    }
    events += this.flushEvents(ctx);

    // POST
    for (const s of this.systems) if (s.stage === 'post' && tick % (s.every ?? 1) === 0) s.run(ctx);
    events += this.flushEvents(ctx);

    // MACRO
    let macro = false;
    if (this.macros.length && tick % this.macroInterval === 0) {
      macro = true;
      const known = new Set<string>(world.districtsWithEntities());
      if (world.hasRes('maps')) for (const d of Object.keys(world.res('maps'))) known.add(d);
      const inactive = [...known].filter((d) => !world.isActiveDistrict(d)).sort();
      for (const m of this.macros) m.run(ctx, inactive);
      events += this.flushEvents(ctx);
    }

    return { tick, actions: queued.length, resolved, unhandled, events, macro };
  }

  run(ticks: number): TickReport[] {
    const out: TickReport[] = [];
    for (let i = 0; i < ticks; i++) out.push(this.step());
    return out;
  }
}

function normalise(a: Action, seq: number): QueuedAction {
  return {
    type: a.type,
    actor: a.actor,
    initiative: a.initiative ?? 0,
    priority: a.priority ?? 0,
    data: (a.data ?? {}) as Record<string, unknown>,
    seq,
  };
}
