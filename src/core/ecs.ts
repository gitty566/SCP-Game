/**
 * World: entity allocation, typed component stores, world resources and a
 * built-in spatial index (district → entities, cell → entities).
 *
 * Determinism contract
 *  - Entity ids are allocated monotonically and never reused.
 *  - query()/entitiesIn()/at() always return ascending id order.
 *  - While frozen (kernel plan stage) every structural mutation throws.
 *  - Position objects are frozen; move entities with world.move().
 */
import type { ComponentMap, ComponentName, EntityId, Position, ResourceMap, ResourceName } from './components.ts';
import { StateHasher, stableStringify, clone } from './hash.ts';

export type { EntityId };

export class DeterminismError extends Error {
  override name = 'DeterminismError';
}

export const SNAPSHOT_FORMAT = 'omniversal-foundation/world';
export const SNAPSHOT_VERSION = 1;

export interface WorldSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  version: number;
  seed: string;
  tick: number;
  nextId: number;
  alive: number[];
  active: string[];
  components: Record<string, Array<[number, unknown]>>;
  resources: Record<string, unknown>;
}

/** Read-only view handed to planners. */
export interface ReadonlyWorld {
  readonly seed: string;
  readonly tick: number;
  isAlive(id: EntityId): boolean;
  get<K extends ComponentName>(id: EntityId, name: K): Readonly<ComponentMap[K]> | undefined;
  has(id: EntityId, name: ComponentName): boolean;
  query(...names: ComponentName[]): EntityId[];
  res<K extends ResourceName>(name: K): Readonly<ResourceMap[K]>;
  hasRes(name: ResourceName): boolean;
  entitiesIn(district: string): EntityId[];
  at(district: string, x: number, y: number): EntityId[];
  isActiveDistrict(district: string): boolean;
  activeDistricts(): string[];
  count(): number;
}

const cellKey = (x: number, y: number): number => y * 65536 + x;

export class World implements ReadonlyWorld {
  readonly seed: string;
  private _tick = 0;
  private nextId = 1;
  private alive = new Set<EntityId>();
  private stores = new Map<string, Map<EntityId, unknown>>();
  private resources = new Map<string, unknown>();
  private frozen = 0;
  private active = new Set<string>();
  private byDistrict = new Map<string, Set<EntityId>>();
  private byCell = new Map<string, Map<number, EntityId[]>>();

  constructor(seed: string) {
    this.seed = seed;
  }

  get tick(): number {
    return this._tick;
  }

  advanceTick(): number {
    this.assertMutable('advanceTick');
    this._tick += 1;
    return this._tick;
  }

  // ------------------------------------------------------------------ guard
  freeze(): void { this.frozen++; }
  thaw(): void { if (this.frozen > 0) this.frozen--; }
  isFrozen(): boolean { return this.frozen > 0; }

  private assertMutable(op: string): void {
    if (this.frozen > 0) throw new DeterminismError(`World mutation '${op}' attempted during the read-only plan stage`);
  }

  // ------------------------------------------------------------------ entities
  create(): EntityId {
    this.assertMutable('create');
    const id = this.nextId++;
    this.alive.add(id);
    return id;
  }

  destroy(id: EntityId): void {
    this.assertMutable('destroy');
    if (!this.alive.has(id)) return;
    this.unindex(id);
    for (const store of this.stores.values()) store.delete(id);
    this.alive.delete(id);
  }

  isAlive(id: EntityId): boolean {
    return this.alive.has(id);
  }

  count(): number {
    return this.alive.size;
  }

  entities(): EntityId[] {
    return [...this.alive].sort((a, b) => a - b);
  }

  // ------------------------------------------------------------------ components
  add<K extends ComponentName>(id: EntityId, name: K, data: ComponentMap[K]): ComponentMap[K] {
    this.assertMutable(`add ${name}`);
    if (!this.alive.has(id)) throw new Error(`add ${name}: entity ${id} is not alive`);
    let store = this.stores.get(name);
    if (!store) {
      store = new Map();
      this.stores.set(name, store);
    }
    if (name === 'Position') {
      this.unindex(id);
      const p = Object.freeze({ ...(data as Position) });
      store.set(id, p);
      this.index(id, p);
      return p as ComponentMap[K];
    }
    store.set(id, data);
    return data;
  }

  get<K extends ComponentName>(id: EntityId, name: K): ComponentMap[K] | undefined {
    return this.stores.get(name)?.get(id) as ComponentMap[K] | undefined;
  }

  /** get() that throws when absent: for code paths where absence is a bug. */
  must<K extends ComponentName>(id: EntityId, name: K): ComponentMap[K] {
    const v = this.get(id, name);
    if (v === undefined) throw new Error(`Entity ${id} has no ${name}`);
    return v;
  }

  has(id: EntityId, name: ComponentName): boolean {
    return this.stores.get(name)?.has(id) ?? false;
  }

  remove(id: EntityId, name: ComponentName): void {
    this.assertMutable(`remove ${name}`);
    if (name === 'Position') this.unindex(id);
    this.stores.get(name)?.delete(id);
  }

  /** All entities having every listed component, ascending id. */
  query(...names: ComponentName[]): EntityId[] {
    if (names.length === 0) return this.entities();
    let smallest: Map<EntityId, unknown> | undefined;
    for (const n of names) {
      const s = this.stores.get(n);
      if (!s || s.size === 0) return [];
      if (!smallest || s.size < smallest.size) smallest = s;
    }
    const out: EntityId[] = [];
    for (const id of smallest!.keys()) {
      let ok = true;
      for (const n of names) {
        if (!this.stores.get(n)!.has(id)) { ok = false; break; }
      }
      if (ok) out.push(id);
    }
    return out.sort((a, b) => a - b);
  }

  // ------------------------------------------------------------------ resources
  res<K extends ResourceName>(name: K): ResourceMap[K] {
    const v = this.resources.get(name);
    if (v === undefined) throw new Error(`Resource '${name}' is not initialised`);
    return v as ResourceMap[K];
  }

  hasRes(name: ResourceName): boolean {
    return this.resources.has(name);
  }

  setRes<K extends ResourceName>(name: K, value: ResourceMap[K]): void {
    this.assertMutable(`setRes ${name}`);
    this.resources.set(name, value);
  }

  // ------------------------------------------------------------------ spatial
  private index(id: EntityId, p: Position): void {
    let set = this.byDistrict.get(p.district);
    if (!set) { set = new Set(); this.byDistrict.set(p.district, set); }
    set.add(id);
    let cells = this.byCell.get(p.district);
    if (!cells) { cells = new Map(); this.byCell.set(p.district, cells); }
    const k = cellKey(p.x, p.y);
    const arr = cells.get(k);
    if (arr) arr.push(id); else cells.set(k, [id]);
  }

  private unindex(id: EntityId): void {
    const p = this.stores.get('Position')?.get(id) as Position | undefined;
    if (!p) return;
    this.byDistrict.get(p.district)?.delete(id);
    const cells = this.byCell.get(p.district);
    if (cells) {
      const k = cellKey(p.x, p.y);
      const arr = cells.get(k);
      if (arr) {
        const i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1);
        if (arr.length === 0) cells.delete(k);
      }
    }
  }

  /** Move (or place) an entity. Creates the Position component if absent. */
  move(id: EntityId, x: number, y: number, district?: string): void {
    const cur = this.get(id, 'Position');
    const d = district ?? cur?.district;
    if (d === undefined) throw new Error(`move: entity ${id} has no district`);
    this.add(id, 'Position', { district: d, x, y });
  }

  entitiesIn(district: string): EntityId[] {
    const set = this.byDistrict.get(district);
    return set ? [...set].sort((a, b) => a - b) : [];
  }

  at(district: string, x: number, y: number): EntityId[] {
    const arr = this.byCell.get(district)?.get(cellKey(x, y));
    return arr ? [...arr].sort((a, b) => a - b) : [];
  }

  districtsWithEntities(): string[] {
    const out: string[] = [];
    for (const [d, s] of this.byDistrict) if (s.size) out.push(d);
    return out.sort();
  }

  // ------------------------------------------------------------------ districts
  setActiveDistricts(list: Iterable<string>): void {
    this.assertMutable('setActiveDistricts');
    this.active = new Set(list);
  }

  isActiveDistrict(district: string): boolean {
    return this.active.has(district);
  }

  activeDistricts(): string[] {
    return [...this.active].sort();
  }

  // ------------------------------------------------------------------ persistence
  snapshot(): WorldSnapshot {
    const components: Record<string, Array<[number, unknown]>> = {};
    for (const name of [...this.stores.keys()].sort()) {
      const store = this.stores.get(name)!;
      if (store.size === 0) continue;
      const ids = [...store.keys()].sort((a, b) => a - b);
      components[name] = ids.map((id) => [id, clone(store.get(id))]);
    }
    const resources: Record<string, unknown> = {};
    for (const name of [...this.resources.keys()].sort()) resources[name] = clone(this.resources.get(name));
    return {
      format: SNAPSHOT_FORMAT,
      version: SNAPSHOT_VERSION,
      seed: this.seed,
      tick: this._tick,
      nextId: this.nextId,
      alive: this.entities(),
      active: this.activeDistricts(),
      components,
      resources,
    };
  }

  static fromSnapshot(s: WorldSnapshot): World {
    if (s.format !== SNAPSHOT_FORMAT) throw new Error(`Not a world snapshot (format=${String(s.format)})`);
    if (s.version > SNAPSHOT_VERSION) throw new Error(`Snapshot version ${s.version} is newer than engine ${SNAPSHOT_VERSION}`);
    const w = new World(s.seed);
    w._tick = s.tick;
    w.nextId = s.nextId;
    for (const id of s.alive) w.alive.add(id);
    w.active = new Set(s.active);
    for (const name of Object.keys(s.components).sort()) {
      for (const [id, data] of s.components[name]) {
        if (!w.alive.has(id)) throw new Error(`Snapshot component ${name} references dead entity ${id}`);
        w.add(id, name as ComponentName, clone(data) as never);
      }
    }
    for (const name of Object.keys(s.resources).sort()) w.resources.set(name, clone(s.resources[name]));
    return w;
  }

  /** Canonical hash of the entire simulation state. */
  hash(): string {
    const h = new StateHasher();
    h.update(`seed=${this.seed};tick=${this._tick};next=${this.nextId};alive=${this.alive.size};`);
    h.update(`active=${this.activeDistricts().join(',')};`);
    for (const name of [...this.stores.keys()].sort()) {
      const store = this.stores.get(name)!;
      if (store.size === 0) continue;
      h.update(`#${name}`);
      const ids = [...store.keys()].sort((a, b) => a - b);
      for (const id of ids) h.update(`@${id}=`).update(stableStringify(store.get(id)));
    }
    for (const name of [...this.resources.keys()].sort()) {
      h.update(`$${name}=`).update(stableStringify(this.resources.get(name)));
    }
    return h.digest();
  }
}
