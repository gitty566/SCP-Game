/**
 * District tile maps: tile semantics, passability, line of sight and pathing.
 * Maps are rows of single-character tiles so they serialise compactly and
 * render directly.
 */
import type { DistrictMap, MapZone } from './components.ts';
import type { Rng } from './rng.ts';

export interface TileInfo {
  name: string;
  passable: boolean;
  opaque: boolean;
  color: string;
  /** Requires clearance/keycard to pass (containment doors). */
  secured?: boolean;
  /** Only passable by incorporeal actors when false. */
  solid?: boolean;
}

export const TILES: Record<string, TileInfo> = {
  '#': { name: 'wall', passable: false, opaque: true, color: '#5b6270', solid: true },
  '.': { name: 'floor', passable: true, opaque: false, color: '#3a3f48' },
  '+': { name: 'door', passable: true, opaque: true, color: '#b08a4a' },
  '=': { name: 'seal door (open)', passable: true, opaque: false, color: '#5fb3b3' },
  'X': { name: 'sealed blast door', passable: false, opaque: true, color: '#e05252', solid: true },
  'c': { name: 'containment door', passable: true, opaque: true, color: '#d9a441', secured: true },
  'D': { name: 'decontamination floor', passable: true, opaque: false, color: '#4fa3d1' },
  '>': { name: 'exit', passable: true, opaque: false, color: '#f0f0f0' },
  'O': { name: 'Way', passable: true, opaque: false, color: '#c77dff' },
  'T': { name: 'terminal', passable: false, opaque: false, color: '#7bd88f' },
  'N': { name: 'nuclear warhead', passable: false, opaque: false, color: '#ff5555' },
  '~': { name: 'water', passable: true, opaque: false, color: '#3d6fb6' },
  '"': { name: 'growth', passable: true, opaque: false, color: '#5d9b4b' },
  ',': { name: 'rubble', passable: true, opaque: false, color: '#7d6b5a' },
  '*': { name: 'crater', passable: true, opaque: false, color: '#a04a2a' },
  ':': { name: 'street', passable: true, opaque: false, color: '#4a4a52' },
  '$': { name: 'counter', passable: false, opaque: false, color: '#e6c35c' },
  '%': { name: 'table', passable: false, opaque: false, color: '#a0724a' },
  '&': { name: 'desk', passable: false, opaque: false, color: '#8a7a6a' },
  '^': { name: 'altar', passable: false, opaque: false, color: '#e0b0ff' },
  'R': { name: 'refinery', passable: false, opaque: true, color: '#c0c0c0' },
  '0': { name: 'spring', passable: false, opaque: false, color: '#6fd3ff' },
  'W': { name: 'workbench', passable: false, opaque: false, color: '#b5865a' },
  'Y': { name: 'tree', passable: false, opaque: true, color: '#3f7a3a', solid: true },
  '[': { name: 'shelves', passable: false, opaque: true, color: '#8b6b3e', solid: true },
  'H': { name: 'server rack', passable: false, opaque: true, color: '#4fd0a0', solid: true },
  ' ': { name: 'void', passable: false, opaque: false, color: '#000000', solid: true },
};

const UNKNOWN: TileInfo = { name: 'unknown', passable: false, opaque: true, color: '#ff00ff', solid: true };

export function tileInfo(ch: string): TileInfo {
  return TILES[ch] ?? UNKNOWN;
}

export function inBounds(map: DistrictMap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < map.width && y < map.height;
}

export function tileAt(map: DistrictMap, x: number, y: number): string {
  if (!inBounds(map, x, y)) return ' ';
  return map.rows[y][x] ?? ' ';
}

export function setTile(map: DistrictMap, x: number, y: number, ch: string): void {
  if (!inBounds(map, x, y)) return;
  const row = map.rows[y];
  map.rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
}

export interface PassOptions {
  incorporeal?: boolean;
  /** May pass secured containment doors. */
  cleared?: boolean;
  /** Treat sealed blast doors as passable (e.g. SCP-106-style corroders). */
  ignoreSeals?: boolean;
}

export function isPassable(map: DistrictMap, x: number, y: number, opts: PassOptions = {}): boolean {
  if (!inBounds(map, x, y)) return false;
  const t = tileInfo(tileAt(map, x, y));
  if (t.passable) return !t.secured || !!opts.cleared || !!opts.incorporeal;
  if (opts.incorporeal && tileAt(map, x, y) !== ' ') return true;
  if (opts.ignoreSeals && tileAt(map, x, y) === 'X') return true;
  return false;
}

export function isOpaque(map: DistrictMap, x: number, y: number): boolean {
  return tileInfo(tileAt(map, x, y)).opaque;
}

export function zonesAt(map: DistrictMap, x: number, y: number): MapZone[] {
  return map.zones.filter((z) => x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h);
}

export function chebyshev(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export function euclid2(ax: number, ay: number, bx: number, by: number): number {
  return (ax - bx) ** 2 + (ay - by) ** 2;
}

/** Bresenham line of sight. Endpoints themselves never block. */
export function lineOfSight(map: DistrictMap, x0: number, y0: number, x1: number, y1: number, maxRange = 999): boolean {
  if (chebyshev(x0, y0, x1, y1) > maxRange) return false;
  let x = x0, y = y0;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x === x1 && y === y1) return true;
    if (!(x === x0 && y === y0) && isOpaque(map, x, y)) return false;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

export const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1],
];

export const DIR_NAMES: Record<string, readonly [number, number]> = {
  n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0], ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1],
  north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0],
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};

/** Binary-heap A* on 8-connected grid. Returns path excluding start, or null. */
export function findPath(
  map: DistrictMap,
  sx: number, sy: number, tx: number, ty: number,
  passable: (x: number, y: number) => boolean,
  maxNodes = 4000,
): Array<[number, number]> | null {
  if (sx === tx && sy === ty) return [];
  const W = map.width;
  const key = (x: number, y: number) => y * W + x;
  const g = new Map<number, number>();
  const came = new Map<number, number>();
  const heap: Array<[number, number, number, number]> = []; // f, tie, x, y
  let tie = 0;
  const push = (f: number, x: number, y: number) => {
    heap.push([f, tie++, x, y]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(heap[i], heap[p])) { [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; } else break;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  const h = (x: number, y: number) => chebyshev(x, y, tx, ty);
  g.set(key(sx, sy), 0);
  push(h(sx, sy), sx, sy);
  let expanded = 0;
  while (heap.length) {
    const [, , x, y] = pop();
    const k = key(x, y);
    if (x === tx && y === ty) {
      const path: Array<[number, number]> = [];
      let cur = k;
      while (cur !== key(sx, sy)) {
        path.push([cur % W, Math.floor(cur / W)]);
        cur = came.get(cur)!;
      }
      return path.reverse();
    }
    if (++expanded > maxNodes) return null;
    const gk = g.get(k)!;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(map, nx, ny)) continue;
      const isTarget = nx === tx && ny === ty;
      if (!isTarget && !passable(nx, ny)) continue;
      const nk = key(nx, ny);
      const ng = gk + (dx !== 0 && dy !== 0 ? 1.001 : 1);
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        came.set(nk, k);
        push(ng + h(nx, ny), nx, ny);
      }
    }
  }
  return null;
}

function less(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
}

/** Pick a random tile satisfying the predicate (deterministic given rng). */
export function randomTile(
  map: DistrictMap, rng: Rng, pred: (x: number, y: number, ch: string) => boolean, tries = 2000,
): [number, number] | null {
  for (let i = 0; i < tries; i++) {
    const x = rng.int(0, map.width - 1), y = rng.int(0, map.height - 1);
    if (pred(x, y, tileAt(map, x, y))) return [x, y];
  }
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (pred(x, y, tileAt(map, x, y))) return [x, y];
  return null;
}

/** Flood-fill reachability count from a start tile using base passability. */
export function reachable(map: DistrictMap, sx: number, sy: number, opts: PassOptions = { cleared: true }): Set<number> {
  const seen = new Set<number>();
  const stack: Array<[number, number]> = [[sx, sy]];
  const W = map.width;
  while (stack.length) {
    const [x, y] = stack.pop()!;
    const k = y * W + x;
    if (seen.has(k)) continue;
    if (!isPassable(map, x, y, opts) && !(x === sx && y === sy)) continue;
    seen.add(k);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (inBounds(map, nx, ny) && !seen.has(ny * W + nx)) stack.push([nx, ny]);
    }
  }
  return seen;
}

export function emptyMap(id: string, name: string, width: number, height: number, fill = '.', template = 'test'): DistrictMap {
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) row += x === 0 || y === 0 || x === width - 1 || y === height - 1 ? '#' : fill;
    rows.push(row);
  }
  return { id, name, width, height, rows, template, features: [], zones: [] };
}
