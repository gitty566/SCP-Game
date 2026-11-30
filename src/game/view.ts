/**
 * Renderer-agnostic view model. Computes field of view, which entities the
 * player can perceive (antimemes need mnestics, polymorphs show their
 * disguise, the hidden stay hidden) and the status panels. The CLI and web
 * clients only paint this.
 */
import type { EntityId, DistrictMap, LogEntry } from '../core/components.ts';
import type { Game } from './game.ts';
import { TILES, chebyshev, lineOfSight, tileAt } from '../core/grid.ts';
import { formatDate, formatDuration } from '../core/time.ts';
import { hasStatus, hasTrait, isAliveActor } from '../parascience/biology.ts';
import { canPerceiveAntimeme } from '../parascience/memetics.ts';
import { carriedTagged } from '../parascience/items.ts';
import { kantReadingAt } from '../parascience/hume.ts';
import { akivaReading } from '../parascience/akiva.ts';
import { getField } from '../parascience/fields.ts';
import { isHostile } from '../actors/factions.ts';
import { scpDef } from '../registry/anomalies.ts';

export const VIEW_RADIUS = 14;

export interface Cell { ch: string; fg: string; bg?: string; dim?: boolean }

/** An entity drawn on the map, for renderers that pick sprites themselves. */
export interface MapEntity { id: EntityId; x: number; y: number; player: boolean; hostile: boolean; dead: boolean; anomaly?: 'contained' | 'breach' }

export interface NearbyEntity { id: EntityId; name: string; ch: string; fg: string; hostile: boolean; dist: number; kind: string; detail: string }

export interface GameView {
  location: { id: string; name: string; designation?: string; kind: string; layer: string };
  date: string;
  era: string;
  tick: number;
  player: {
    name: string; title: string; species: string; overlays: string[]; hp: number; maxHp: number; eve: number; maxEve: number;
    bretons: number; maxBretons: number; crv: number; mnestic: number; morale: number; clearance: number; cash: number; budget: number;
    statuses: string[]; wanted: Record<string, number>; heat: number; faith: number; x: number; y: number;
  } | null;
  readings: { kant?: number; arad?: number; akiva?: number; fracture?: number };
  veil: number;
  kclass: string[];
  /**
   * `rows` is the composed glyph grid; `terrain` the raw tile rows and
   * `template` the district theme, so tile renderers can autotile walls and
   * pick sprites for `entities` (bottom to top draw order).
   */
  map: { width: number; height: number; rows: Cell[][]; terrain: string[]; template: string; entities: MapEntity[] } | null;
  nearby: NearbyEntity[];
  features: string[];
  log: LogEntry[];
  death: { options: string[]; cause: string } | null;
  transit: { to: string; eta: string } | null;
  overwatch: boolean;
}

export function visibleTiles(map: DistrictMap, px: number, py: number, radius = VIEW_RADIUS): Set<number> {
  const out = new Set<number>();
  for (let y = Math.max(0, py - radius); y <= Math.min(map.height - 1, py + radius); y++) {
    for (let x = Math.max(0, px - radius); x <= Math.min(map.width - 1, px + radius); x++) {
      if (lineOfSight(map, px, py, x, y, radius)) out.add(y * map.width + x);
    }
  }
  return out;
}

/** Can the player perceive this entity right now? */
export function perceives(game: Game, id: EntityId, visible?: Set<number>): boolean {
  const w = game.world;
  const pid = game.player;
  if (id === pid) return true;
  const p = w.get(pid, 'Position'), q = w.get(id, 'Position');
  if (!p || !q || p.district !== q.district) return false;
  const map = w.res('maps')[p.district];
  if (map && visible && !visible.has(q.y * map.width + q.x)) return false;
  if (map && !visible && !lineOfSight(map, p.x, p.y, q.x, q.y, VIEW_RADIUS)) return false;
  if (hasStatus(w, id, 'hidden')) return false;
  if (hasTrait(w, id, 'antimemetic')) {
    const def = scpDef(game.content, w, w.get(id, 'Anomaly')?.scp ?? '');
    const strength = def?.hazards?.find((h) => h.kind === 'antimeme')?.strength ?? 60;
    if (!canPerceiveAntimeme(w, pid, strength)) return false;
  }
  return true;
}

export function hostilesInView(game: Game, radius = 10): EntityId[] {
  const w = game.world;
  const pid = game.player;
  const p = w.get(pid, 'Position');
  if (!p) return [];
  return w.entitiesIn(p.district).filter((id) => {
    if (id === pid || !isAliveActor(w, id)) return false;
    const q = w.get(id, 'Position')!;
    if (chebyshev(p.x, p.y, q.x, q.y) > radius) return false;
    const an = w.get(id, 'Anomaly');
    const hostile = isHostile(w, game.content, id, pid) || (!!an && an.status !== 'contained' && !!w.get(id, 'Npc')?.hostileTo?.includes('all'));
    return hostile && perceives(game, id);
  });
}

function entityLabel(game: Game, id: EntityId): { name: string; ch: string; fg: string; kind: string; detail: string } {
  const w = game.world;
  const g = w.get(id, 'Glyph') ?? { char: '?', color: '#fff' };
  const name = w.get(id, 'Name');
  const d = w.get(id, 'Disguise');
  if (d && id !== game.player) return { name: d.as === 'civilian' ? 'Civilian' : d.as, ch: 'c', fg: '#d0c0a0', kind: 'person', detail: '' };
  const an = w.get(id, 'Anomaly');
  if (an) {
    const def = scpDef(game.content, w, an.scp);
    return { name: `${name?.name ?? an.scp}${def ? ` "${def.name}"` : ''}`, ch: g.char, fg: g.color, kind: 'anomaly', detail: `${an.status}${an.status === 'contained' ? ` (${Math.round(an.integrity)}%)` : ''}` };
  }
  if (w.has(id, 'ItemPile')) {
    const items = w.get(id, 'ItemPile')!.items.map((s) => game.content.get('items', s.id)?.name ?? s.id);
    return { name: items.join(', ') || 'items', ch: g.char, fg: g.color, kind: 'items', detail: '' };
  }
  const h = w.get(id, 'Health');
  const npc = w.get(id, 'Npc');
  const detail = [npc?.faction ? (game.content.get('gois', npc.faction)?.short ?? game.content.get('gois', npc.faction)?.name ?? npc.faction) : '', h?.dead ? 'dead' : h ? `${Math.max(0, Math.round(h.hp))}/${h.maxHp}` : ''].filter(Boolean).join(' · ');
  return { name: `${name?.name ?? `#${id}`}${name?.title && !name.name.includes(name.title) ? ` (${name.title})` : ''}`, ch: h?.dead ? '%' : g.char, fg: h?.dead ? '#7a2020' : g.color, kind: npc ? npc.role : 'actor', detail };
}

export function describeEntity(game: Game, id: EntityId): string {
  const l = entityLabel(game, id);
  return `${l.name}${l.detail ? ` [${l.detail}]` : ''}`;
}

export function buildView(game: Game): GameView {
  const w = game.world;
  const cfg = w.res('config');
  const eraDef = game.content.get('eras', w.res('era').current);
  const pid = game.player;
  const alive = game.hasPlayer();
  const pos = alive ? w.get(pid, 'Position') : undefined;
  const transitC = alive ? w.get(pid, 'Transit') : undefined;
  const district = pos?.district ?? transitC?.to ?? '';
  const loc = game.content.get('locations', district);
  const view: GameView = {
    location: { id: district, name: loc?.name ?? (transitC ? 'In transit' : '—'), designation: loc?.designation, kind: loc?.kind ?? '', layer: loc?.layer ?? '' },
    date: formatDate(cfg.startYear, w.tick),
    era: eraDef?.name ?? w.res('era').current,
    tick: w.tick,
    player: null,
    readings: {},
    veil: Math.round(w.res('veil').global * 10) / 10,
    kclass: w.res('kclass').active.map((id) => game.content.get('kclass', id)?.code ?? id),
    map: null,
    nearby: [],
    features: [],
    log: game.recentLog(60),
    death: w.res('death').pending ? { options: w.res('death').options, cause: w.res('death').cause } : null,
    transit: transitC ? { to: game.content.get('locations', transitC.to)?.name ?? transitC.to, eta: formatDuration(Math.max(0, transitC.arrivesAt - w.tick)) } : null,
    overwatch: alive && (w.res('council').playerSeat !== null || w.res('council').administrator.holder === 'player'),
  };
  if (alive) {
    const h = w.get(pid, 'Health')!, t = w.get(pid, 'Thauma'), hu = w.get(pid, 'Hume'), c = w.get(pid, 'Cognition');
    const aff = w.get(pid, 'Affiliation'), wallet = w.get(pid, 'Wallet'), actor = w.get(pid, 'Actor')!;
    view.player = {
      name: w.get(pid, 'Name')?.name ?? 'You', title: w.get(pid, 'Career')?.title ?? '', species: game.content.get('species', actor.species)?.name ?? actor.species,
      overlays: actor.overlays.map((o) => game.content.get('threatTypes', o)?.name ?? o), hp: Math.round(h.hp), maxHp: h.maxHp,
      eve: Math.round(t?.eve ?? 0), maxEve: t?.maxEve ?? 0, bretons: Math.round(hu?.bretons ?? 0), maxBretons: hu?.maxBretons ?? 0,
      crv: c?.crv ?? 0, mnestic: c?.mnestic ?? 0, morale: Math.round(c?.morale ?? 0), clearance: aff?.clearance ?? 0,
      cash: Math.round(wallet?.cash ?? 0), budget: Math.round(wallet?.budget ?? 0),
      statuses: (w.get(pid, 'Status')?.effects ?? []).filter((e) => e.until > w.tick).map((e) => e.id),
      wanted: { ...(aff?.wanted ?? {}) }, heat: Math.round(w.get(pid, 'VeilProfile')?.heat ?? 0), faith: Math.round(w.get(pid, 'Faith')?.charge ?? 0),
      x: pos?.x ?? 0, y: pos?.y ?? 0,
    };
    if (pos) {
      const content = game.content;
      if (carriedTagged(w, content, pid, 'kant')) view.readings.kant = Math.round(kantReadingAt(w, pos.district, pos.x, pos.y));
      if (carriedTagged(w, content, pid, 'eve')) view.readings.arad = Math.round(getField(w, pos.district).arad * 10) / 10;
      if (carriedTagged(w, content, pid, 'akiva')) view.readings.akiva = akivaReading(w, pos.district);
      if (carriedTagged(w, content, pid, 'kant')) view.readings.fracture = Math.round(getField(w, pos.district).fracture * 10) / 10;
    }
  }
  const map = pos ? w.res('maps')[pos.district] : undefined;
  if (map && pos) {
    const vis = visibleTiles(map, pos.x, pos.y);
    const rows: Cell[][] = [];
    for (let y = 0; y < map.height; y++) {
      const row: Cell[] = [];
      for (let x = 0; x < map.width; x++) {
        const ch = tileAt(map, x, y);
        const info = TILES[ch];
        const seen = vis.has(y * map.width + x);
        row.push({ ch: ch === ' ' ? ' ' : ch, fg: info?.color ?? '#ff00ff', dim: !seen });
      }
      rows.push(row);
    }
    const drawn = w.entitiesIn(pos.district)
      .filter((id) => w.has(id, 'Glyph') && perceives(game, id, vis))
      .map((id) => ({ id, z: (w.get(id, 'Glyph')!.z ?? 0) + (id === pid ? 100 : 0) + (w.get(id, 'Health')?.dead ? -50 : 0) }))
      .sort((a, b) => a.z - b.z || a.id - b.id);
    const hostile = new Set(hostilesInView(game, VIEW_RADIUS));
    const entities: MapEntity[] = [];
    for (const { id } of drawn) {
      const q = w.get(id, 'Position')!;
      const l = entityLabel(game, id);
      rows[q.y][q.x] = { ch: id === pid ? '@' : l.ch, fg: id === pid ? '#ffffff' : l.fg, bg: id === pid ? '#2b4a6f' : hostile.has(id) ? '#4a1515' : undefined };
      const an = l.kind === 'anomaly' ? w.get(id, 'Anomaly') : undefined;
      entities.push({ id, x: q.x, y: q.y, player: id === pid, hostile: hostile.has(id), dead: !!w.get(id, 'Health')?.dead, anomaly: an ? (an.status === 'contained' ? 'contained' : 'breach') : undefined });
      if (id !== pid && (w.has(id, 'Health') || w.has(id, 'ItemPile'))) {
        view.nearby.push({ id, ...l, hostile: hostile.has(id), dist: chebyshev(pos.x, pos.y, q.x, q.y) });
      }
    }
    view.nearby.sort((a, b) => a.dist - b.dist || a.id - b.id);
    const terrain: string[] = [];
    for (let y = 0; y < map.height; y++) {
      let line = '';
      for (let x = 0; x < map.width; x++) line += tileAt(map, x, y);
      terrain.push(line);
    }
    view.map = { width: map.width, height: map.height, rows, terrain, template: map.template, entities };
    view.features = map.features.filter((f) => chebyshev(f.x, f.y, pos.x, pos.y) <= 1).map((f) => f.label ?? f.kind);
  }
  return view;
}
