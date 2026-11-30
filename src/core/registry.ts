/**
 * ContentRegistry — the Zero-Code Modding Registry.
 *
 * Content arrives as ContentPacks (core content and mods use the same format).
 * Every entry is validated against its kind's JSON Schema. Entries are merged by
 * id, so a later pack overrides an earlier definition. crossCheck() verifies
 * references between kinds (e.g. an occupation's start location must exist).
 */
import type {
  ContentPack, ACSTaxonomy, ProcgenTables, EconomyDef, NameTables, IsorropiaRule,
} from '../content/types.ts';
import { SchemaSet, type JsonSchema, type SchemaError } from './schema.ts';

type ArrayKeys<T> = { [K in keyof T]-?: NonNullable<T[K]> extends Array<{ id: string }> ? K : never }[keyof T];
export type ContentKind = ArrayKeys<ContentPack>;
export type DefOf<K extends ContentKind> = NonNullable<ContentPack[K]> extends Array<infer E> ? E : never;

export const KIND_SCHEMAS: Record<ContentKind, string> = {
  eras: 'era.schema.json',
  species: 'species.schema.json',
  threatTypes: 'threat-type.schema.json',
  occupations: 'occupation.schema.json',
  departments: 'department.schema.json',
  mtfs: 'mtf.schema.json',
  careers: 'career.schema.json',
  gois: 'goi-faction.schema.json',
  locations: 'site-facility.schema.json',
  ways: 'way.schema.json',
  drugs: 'drug.schema.json',
  items: 'item.schema.json',
  rituals: 'ritual.schema.json',
  augments: 'augment.schema.json',
  blueprints: 'entity-blueprint.schema.json',
  scps: 'scp-anomaly.schema.json',
  scp001Seeds: 'scp001-seed.schema.json',
  kclass: 'kclass-scenario.schema.json',
  sprites: 'sprite.schema.json',
};

const SINGLETON_SCHEMAS = {
  acs: 'acs.schema.json',
  procgen: 'procgen.schema.json',
  economy: 'economy.schema.json',
  names: 'names.schema.json',
} as const;
const ISORROPIA_SCHEMA = 'isorropia-rule.schema.json';

export const CONTENT_KINDS = Object.keys(KIND_SCHEMAS) as ContentKind[];

export class ContentError extends Error {
  override name = 'ContentError';
  readonly errors: string[];
  constructor(message: string, errors: string[]) {
    super(`${message}\n  ${errors.slice(0, 25).join('\n  ')}${errors.length > 25 ? `\n  …and ${errors.length - 25} more` : ''}`);
    this.errors = errors;
  }
}

export interface LoadReport {
  pack: string;
  added: number;
  overridden: number;
  errors: string[];
}

export interface LoadOptions {
  /** Validate against schemas (default true). */
  validate?: boolean;
  /** Throw ContentError on any validation error (default true). */
  strict?: boolean;
}

export class ContentRegistry {
  readonly schemas: SchemaSet;
  private stores = new Map<ContentKind, Map<string, unknown>>();
  acs: ACSTaxonomy | null = null;
  procgen: ProcgenTables | null = null;
  economy: EconomyDef | null = null;
  names: NameTables | null = null;
  isorropia: IsorropiaRule[] = [];
  readonly packs: { id: string; name?: string; version?: string }[] = [];
  /** Bumped on every load; consumers can cache on it. */
  revision = 0;

  constructor(schemas: SchemaSet | Record<string, JsonSchema> = {}) {
    this.schemas = schemas instanceof SchemaSet ? schemas : new SchemaSet(schemas);
    for (const k of CONTENT_KINDS) this.stores.set(k, new Map());
  }

  load(pack: ContentPack, opts: LoadOptions = {}): LoadReport {
    const validate = opts.validate ?? true;
    const strict = opts.strict ?? true;
    const report: LoadReport = { pack: pack.id ?? '(unnamed)', added: 0, overridden: 0, errors: [] };
    if (!pack || typeof pack !== 'object' || typeof pack.id !== 'string') {
      report.errors.push('pack: missing string id');
      if (strict) throw new ContentError('Invalid content pack', report.errors);
      return report;
    }
    const fmt = (kind: string, idx: number | string, e: SchemaError) => `${pack.id}:${kind}[${idx}] ${e.path}: ${e.message}`;

    const staged: Array<[ContentKind, { id: string }]> = [];
    for (const kind of CONTENT_KINDS) {
      const arr = pack[kind] as Array<{ id: string }> | undefined;
      if (arr === undefined) continue;
      if (!Array.isArray(arr)) { report.errors.push(`${pack.id}:${kind} must be an array`); continue; }
      const seen = new Set<string>();
      arr.forEach((def, i) => {
        const label = def && typeof def.id === 'string' ? def.id : i;
        if (validate && this.schemas.has(KIND_SCHEMAS[kind])) {
          for (const e of this.schemas.validate(KIND_SCHEMAS[kind], def)) report.errors.push(fmt(kind, label, e));
        }
        if (!def || typeof def.id !== 'string') return;
        if (seen.has(def.id)) report.errors.push(`${pack.id}:${kind} duplicate id '${def.id}' within pack`);
        seen.add(def.id);
        staged.push([kind, def]);
      });
    }
    const singles: Array<[keyof typeof SINGLETON_SCHEMAS, unknown]> = [];
    for (const key of Object.keys(SINGLETON_SCHEMAS) as Array<keyof typeof SINGLETON_SCHEMAS>) {
      const v = pack[key];
      if (v === undefined) continue;
      if (validate && this.schemas.has(SINGLETON_SCHEMAS[key])) {
        for (const e of this.schemas.validate(SINGLETON_SCHEMAS[key], v)) report.errors.push(fmt(key, '-', e));
      }
      singles.push([key, v]);
    }
    if (pack.isorropia !== undefined) {
      if (!Array.isArray(pack.isorropia)) report.errors.push(`${pack.id}:isorropia must be an array`);
      else if (validate && this.schemas.has(ISORROPIA_SCHEMA)) {
        pack.isorropia.forEach((r, i) => { for (const e of this.schemas.validate(ISORROPIA_SCHEMA, r)) report.errors.push(fmt('isorropia', i, e)); });
      }
    }

    if (report.errors.length && strict) throw new ContentError(`Content pack '${pack.id}' failed validation`, report.errors);

    for (const [kind, def] of staged) {
      const store = this.stores.get(kind)!;
      if (store.has(def.id)) report.overridden++; else report.added++;
      store.set(def.id, def);
    }
    for (const [key, v] of singles) {
      if (key === 'acs') this.acs = v as ACSTaxonomy;
      else if (key === 'procgen') this.procgen = v as ProcgenTables;
      else if (key === 'economy') this.economy = v as EconomyDef;
      else if (key === 'names') this.names = v as NameTables;
    }
    if (Array.isArray(pack.isorropia)) this.isorropia.push(...pack.isorropia);
    this.packs.push({ id: pack.id, name: pack.name, version: pack.version });
    this.revision++;
    return report;
  }

  get<K extends ContentKind>(kind: K, id: string): DefOf<K> | undefined {
    return this.stores.get(kind)!.get(id) as DefOf<K> | undefined;
  }

  must<K extends ContentKind>(kind: K, id: string): DefOf<K> {
    const v = this.get(kind, id);
    if (v === undefined) throw new Error(`Unknown ${String(kind)} '${id}'`);
    return v;
  }

  has(kind: ContentKind, id: string): boolean {
    return this.stores.get(kind)!.has(id);
  }

  list<K extends ContentKind>(kind: K): DefOf<K>[] {
    return [...this.stores.get(kind)!.values()] as DefOf<K>[];
  }

  ids(kind: ContentKind): string[] {
    return [...this.stores.get(kind)!.keys()];
  }

  /** Register a definition at runtime (procedural anomalies, player-built sites). */
  put<K extends ContentKind>(kind: K, def: DefOf<K>): void {
    this.stores.get(kind)!.set((def as { id: string }).id, def);
    this.revision++;
  }

  /** Referential integrity across kinds. Returns human-readable problems. */
  crossCheck(): string[] {
    const problems: string[] = [];
    const factions = new Set(this.ids('gois'));
    const need = (ok: boolean, msg: string) => { if (!ok) problems.push(msg); };
    const hasLocations = this.stores.get('locations')!.size > 0;
    const hasScps = this.stores.get('scps')!.size > 0;
    const loc = (id: string | undefined, ctx: string) => { if (id !== undefined && hasLocations) need(this.has('locations', id), `${ctx}: unknown location '${id}'`); };
    const fac = (id: string | undefined, ctx: string) => { if (id !== undefined && factions.size) need(factions.has(id), `${ctx}: unknown faction '${id}'`); };
    const item = (id: string, ctx: string) => need(this.has('items', id), `${ctx}: unknown item '${id}'`);

    for (const o of this.list('occupations')) {
      loc(o.startLocation, `occupation ${o.id}`);
      fac(o.faction, `occupation ${o.id}`);
      if (o.department) need(this.has('departments', o.department), `occupation ${o.id}: unknown department '${o.department}'`);
      if (o.mtf) need(this.has('mtfs', o.mtf), `occupation ${o.id}: unknown MTF '${o.mtf}'`);
      for (const it of o.items) item(it, `occupation ${o.id}`);
      for (const c of o.covertMemberships ?? []) fac(c, `occupation ${o.id} covert`);
    }
    for (const d of this.list('departments')) loc(d.hq, `department ${d.id}`);
    for (const m of this.list('mtfs')) for (const it of m.loadout) item(it, `mtf ${m.id}`);
    for (const c of this.list('careers')) fac(c.faction, `career ${c.id}`);
    for (const g of this.list('gois')) {
      loc(g.hq, `goi ${g.id}`);
      if (g.parent) fac(g.parent, `goi ${g.id} parent`);
      for (const t of g.transforms ?? []) {
        need(t.into === 'defunct' || factions.has(t.into), `goi ${g.id}: transforms into unknown '${t.into}'`);
        if (this.stores.get('eras')!.size) need(this.has('eras', t.era), `goi ${g.id}: transform era '${t.era}' unknown`);
      }
      for (const era of Object.keys(g.eraStatus)) if (this.stores.get('eras')!.size) need(this.has('eras', era), `goi ${g.id}: unknown era '${era}'`);
    }
    for (const l of this.list('locations')) {
      fac(l.control === 'none' ? undefined : l.control, `location ${l.id} control`);
      if (l.supervisingSite) loc(l.supervisingSite, `location ${l.id} supervisor`);
      for (const s of l.contains ?? []) if (hasScps) need(this.has('scps', s), `location ${l.id}: unknown SCP '${s}'`);
      for (const g of l.gois ?? []) fac(g, `location ${l.id} goi`);
    }
    for (const w of this.list('ways')) {
      loc(w.from, `way ${w.id} from`);
      loc(w.to, `way ${w.id} to`);
      if (w.knock.requires?.item) item(w.knock.requires.item, `way ${w.id} knock`);
    }
    for (const it of this.list('items')) {
      if (it.drug) need(this.has('drugs', it.drug), `item ${it.id}: unknown drug '${it.drug}'`);
      if (it.anomaly && hasScps) need(this.has('scps', it.anomaly), `item ${it.id}: unknown SCP '${it.anomaly}'`);
    }
    for (const a of this.list('augments')) for (const p of a.prereqs ?? []) need(this.has('augments', p), `augment ${a.id}: unknown prereq '${p}'`);
    for (const b of this.list('blueprints')) {
      fac(b.faction, `blueprint ${b.id}`);
      if (b.species) need(this.has('species', b.species), `blueprint ${b.id}: unknown species '${b.species}'`);
      for (const it of b.items ?? []) item(it, `blueprint ${b.id}`);
    }
    for (const s of this.list('scps')) loc(s.home, `scp ${s.id} home`);
    for (const t of this.list('threatTypes')) for (const h of t.hunters) need(this.has('mtfs', h) || factions.has(h) || factions.size === 0, `threat ${t.id}: unknown hunter '${h}'`);
    const ids = new Set(this.ids('kclass'));
    for (const k of this.list('kclass')) for (const e of k.effects) if (e.kind === 'schedule') need(ids.has(e.scenario), `kclass ${k.id}: schedules unknown '${e.scenario}'`);
    if (this.economy) {
      for (const r of this.economy.recipes) { for (const i of r.inputs) item(i, `recipe ${r.id}`); item(r.output, `recipe ${r.id}`); }
      for (const r of this.economy.refinery) { item(r.input, 'refinery'); if (r.output) item(r.output, 'refinery'); }
      for (const v of this.economy.vendors) { fac(v.faction, `vendor ${v.id}`); for (const i of v.stock) item(i, `vendor ${v.id}`); }
    }
    for (const r of this.isorropia) for (const side of [r.a, r.b]) if (side !== '*' && this.procgen) need(this.procgen.vectors.some((v) => v.id === side), `isorropia: unknown vector '${side}'`);
    for (const sp of this.list('sprites')) {
      for (const k of Object.keys(sp.palette)) need([...k].length === 1 && k !== '.', `sprite ${sp.id}: palette key '${k}' must be one character other than '.'`);
      sp.frames.forEach((rows, f) => rows.forEach((row, y) => {
        for (const ch of row) if (ch !== '.' && !(ch in sp.palette)) { need(false, `sprite ${sp.id}: frame ${f} row ${y} uses '${ch}', which is not in the palette`); return; }
      }));
    }
    return problems;
  }
}
