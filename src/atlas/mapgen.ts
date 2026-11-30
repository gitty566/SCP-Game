/**
 * Deterministic district generators. The same (seed, location) pair always
 * yields the same map.
 *
 *  - facility: Sites/Areas. Sector rooms hang off service halls. Containment
 *    sectors hold sealed cells. Units are self-sealing behind seal doors and
 *    decontamination tiles. Areas carry a warhead vault.
 *  - town: Nexuses and Free Ports. A street grid of shops, faction offices,
 *    houses and a plaza with the Way gates.
 *  - realm: extradimensional spaces, themed by tags (library, maze, forest,
 *    water, court, city, flesh, abyss, abstract).
 *  - region: mundane cities and wilderness with exits at the edges.
 */
import type { DistrictMap, FeatureKind, MapFeature, MapZone } from '../core/components.ts';
import type { LocationDef, SectorKind, WayDef } from '../content/types.ts';
import { Rng } from '../core/rng.ts';
import { DIRS, inBounds, isPassable, reachable, setTile, tileAt } from '../core/grid.ts';

export interface SpawnPlan { blueprint: string; x: number; y: number; faction?: string; ai?: string }
export interface GeneratedDistrict { map: DistrictMap; spawns: SpawnPlan[] }

const SLOT_W = 16;
const SLOT_H = 11;

function blank(loc: LocationDef, w: number, h: number, fill: string, template: string): DistrictMap {
  const rows: string[] = [];
  for (let y = 0; y < h; y++) rows.push(fill.repeat(w));
  return { id: loc.id, name: loc.name, width: w, height: h, rows, template, features: [], zones: [] };
}

function fillRect(map: DistrictMap, x0: number, y0: number, w: number, h: number, ch: string): void {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) setTile(map, x, y, ch);
}

function addFeature(map: DistrictMap, x: number, y: number, kind: FeatureKind, ch: string, ref?: string, label?: string): void {
  setTile(map, x, y, ch);
  map.features.push({ x, y, kind, ref, label });
}

/** Ways touching a location; the location's end of each Way gets a gate. */
export function waysAt(ways: readonly WayDef[], locationId: string): WayDef[] {
  return ways.filter((w) => w.from === locationId || w.to === locationId);
}

interface Room { kind: SectorKind; x: number; y: number; w: number; h: number; doorX: number; doorY: number }

// ------------------------------------------------------------------ facility
export function generateFacility(loc: LocationDef, ways: WayDef[], rng: Rng, populationScale = 1): GeneratedDistrict {
  const sectors = (loc.sectors && loc.sectors.length ? loc.sectors : ['entrance', 'security', 'research', 'containment', 'storage']).slice(0, 12) as SectorKind[];
  if (!sectors.includes('entrance')) sectors.unshift('entrance');
  const cols = Math.min(4, sectors.length);
  const rowsN = Math.ceil(sectors.length / cols);
  const W = cols * SLOT_W + 2;
  const H = rowsN * SLOT_H + 2;
  const map = blank(loc, W, H, '#', 'facility');
  const spawns: SpawnPlan[] = [];
  const rooms: Room[] = [];

  // Service halls under each slot row, joined by side spines.
  for (let r = 0; r < rowsN; r++) fillRect(map, 1, (r + 1) * SLOT_H - 0, W - 2, 1, '.');
  fillRect(map, 1, SLOT_H, 1, H - SLOT_H - 1, '.');
  fillRect(map, W - 2, SLOT_H, 1, H - SLOT_H - 1, '.');

  sectors.forEach((kind, i) => {
    const r = Math.floor(i / cols);
    const c = r % 2 === 0 ? i % cols : cols - 1 - (i % cols);
    const sx = 1 + c * SLOT_W, sy = 1 + r * SLOT_H;
    const needCells = kind === 'containment';
    const rw = needCells ? 12 : rng.int(11, 13);
    const rh = needCells ? 9 : rng.int(7, 9);
    const rx = sx + 1 + rng.int(0, Math.max(0, SLOT_W - rw - 2));
    const ry = sy + Math.max(0, SLOT_H - 2 - rh);
    fillRect(map, rx + 1, ry + 1, rw - 2, rh - 2, '.');
    const doorX = rx + 1 + rng.int(1, rw - 4);
    const doorY = ry + rh - 1;
    const isUnit = kind === 'unit-bio' || kind === 'unit-dimensional';
    const secured = kind === 'containment' || kind === 'warhead' || kind === 'overwatch' || kind === 'reliquary';
    setTile(map, doorX, doorY, isUnit ? '=' : secured ? 'c' : '+');
    for (let y = doorY + 1; y < (r + 1) * SLOT_H; y++) setTile(map, doorX, y, '.');
    rooms.push({ kind, x: rx, y: ry, w: rw, h: rh, doorX, doorY });
    map.zones.push({ id: `${kind}-${i}`, kind, x: rx, y: ry, w: rw, h: rh, label: sectorLabel(kind) });
  });

  let cellN = 0;
  const pickInterior = (room: Room, avoidBottom = true): [number, number] => {
    for (let t = 0; t < 50; t++) {
      const x = rng.int(room.x + 1, room.x + room.w - 2);
      const y = rng.int(room.y + 1, room.y + room.h - (avoidBottom ? 3 : 2));
      if (tileAt(map, x, y) === '.' && Math.abs(x - room.doorX) > 0) return [x, y];
    }
    return [room.x + 1, room.y + 1];
  };

  for (const room of rooms) {
    const ix = room.x + 1, iy = room.y + 1, iw = room.w - 2, ih = room.h - 2;
    switch (room.kind) {
      case 'entrance': {
        addFeature(map, ix, iy + ih - 1, 'exit', '>', undefined, 'Surface exit');
        addFeature(map, ix + iw - 1, iy, 'terminal', 'T', 'security', 'Reception terminal');
        for (let i = 0; i < 2 + Math.round(populationScale); i++) { const [x, y] = pickInterior(room); spawns.push({ blueprint: loc.tags?.includes('overwatch') ? 'alpha-1-operative' : 'foundation-guard', x, y }); }
        break;
      }
      case 'containment': {
        const count = Math.floor(iw / 5);
        for (let k = 0; k < count; k++) {
          const cx = ix + k * 5;
          fillRect(map, cx, iy, 5, 5, '#');
          fillRect(map, cx + 1, iy + 1, 3, 3, '.');
          setTile(map, cx + 2, iy + 4, 'c');
          map.zones.push({ id: `cell-${cellN++}`, kind: 'cell', x: cx + 1, y: iy + 1, w: 3, h: 3, label: 'Containment cell' });
        }
        if (rng.chance(0.7)) spawns.push({ blueprint: 'foundation-guard', x: ix + iw - 1, y: iy + ih - 1 });
        break;
      }
      case 'unit-bio':
      case 'unit-dimensional': {
        for (let dx = -1; dx <= 1; dx++) if (tileAt(map, room.doorX + dx, room.doorY - 1) === '.') setTile(map, room.doorX + dx, room.doorY - 1, 'D');
        const z = map.zones.find((zz) => zz.x === room.x && zz.y === room.y)!;
        z.kind = room.kind;
        addFeature(map, ix, iy, 'terminal', 'T', 'unit', 'Unit control');
        const [x, y] = pickInterior(room);
        spawns.push({ blueprint: 'foundation-researcher', x, y });
        break;
      }
      case 'warhead':
        addFeature(map, ix + Math.floor(iw / 2), iy + Math.floor(ih / 2) - 1, 'warhead', 'N', undefined, 'Nuclear fail-safe warhead');
        addFeature(map, ix, iy, 'terminal', 'T', 'warhead', 'Fail-safe console');
        break;
      case 'overwatch': {
        for (let x = ix + 2; x < ix + iw - 2; x++) setTile(map, x, iy + 2, '&');
        map.features.push({ x: ix + 2, y: iy + 2, kind: 'overwatch', label: 'Overwatch Command table' });
        for (let i = 0; i < 3; i++) { const [x, y] = pickInterior(room); spawns.push({ blueprint: 'alpha-1-operative', x, y }); }
        break;
      }
      case 'admin':
        addFeature(map, ix, iy, 'terminal', 'T', 'admin', 'Administrative terminal');
        setTile(map, ix + 2, iy, '&');
        for (let i = 0; i < 2; i++) { const [x, y] = pickInterior(room); spawns.push({ blueprint: 'foundation-staff', x, y }); }
        break;
      case 'research': {
        addFeature(map, ix, iy, 'terminal', 'T', 'research', 'Research terminal');
        setTile(map, ix + iw - 1, iy, 'W');
        if ((loc.contains ?? []).includes('scp-914') && !map.features.some((f) => f.kind === 'refinery')) {
          addFeature(map, ix + Math.floor(iw / 2), iy, 'refinery', 'R', 'scp-914', 'SCP-914');
        }
        for (let i = 0; i < 2; i++) { const [x, y] = pickInterior(room); spawns.push({ blueprint: 'foundation-researcher', x, y }); }
        break;
      }
      case 'security': {
        addFeature(map, ix, iy, 'terminal', 'T', 'security', 'Security console (lockdown control)');
        const n = 1 + Math.round(populationScale);
        for (let i = 0; i < n; i++) { const [x, y] = pickInterior(room); spawns.push({ blueprint: loc.tags?.includes('overwatch') ? 'alpha-1-operative' : 'foundation-guard', x, y }); }
        break;
      }
      case 'server':
        for (let x = ix + 1; x < ix + iw - 1; x += 2) for (let y = iy; y < iy + ih - 2; y++) setTile(map, x, y, 'H');
        addFeature(map, ix, iy + ih - 1, 'terminal', 'T', 'server', 'Intranet node');
        break;
      case 'medical': {
        const [x, y] = pickInterior(room);
        addFeature(map, x, y, 'clinic', '&', undefined, 'Medical bay (amnestic hardware)');
        spawns.push({ blueprint: 'foundation-staff', x: ix, y: iy + ih - 1 });
        break;
      }
      case 'storage':
        for (let x = ix + 1; x < ix + iw - 1; x += 3) setTile(map, x, iy, '[');
        break;
      case 'archive':
        for (let x = ix + 1; x < ix + iw - 1; x += 2) setTile(map, x, iy, '[');
        map.features.push({ x: ix + 1, y: iy, kind: 'archive', label: 'Archive stacks' });
        addFeature(map, ix, iy + 1, 'terminal', 'T', 'archive', 'Archive terminal');
        break;
      case 'barracks': {
        setTile(map, ix + 1, iy, '%');
        setTile(map, ix + 3, iy, '%');
        const bp = loc.tags?.includes('overwatch') ? 'alpha-1-operative' : (loc.id === 'site-19' || loc.id === 'site-17') ? 'class-d-subject' : 'foundation-guard';
        for (let i = 0; i < 3; i++) { const [x, y] = pickInterior(room); spawns.push({ blueprint: bp, x, y }); }
        break;
      }
      case 'reliquary':
        addFeature(map, ix + Math.floor(iw / 2), iy, 'altar', '^', undefined, 'Reliquary altar');
        break;
      case 'workshop':
        addFeature(map, ix + 1, iy, 'workshop', 'W', undefined, 'Paratech workshop');
        break;
      case 'hangar':
        map.features.push({ x: ix + 1, y: iy + 1, kind: 'office', ref: 'hangar', label: 'Launch hangar' });
        break;
    }
  }

  // Way gates go in the entrance (or hangar) room.
  const gateRoom = rooms.find((r) => r.kind === 'hangar') ?? rooms.find((r) => r.kind === 'entrance')!;
  for (const way of waysAt(ways, loc.id)) {
    const [x, y] = freeInterior(map, gateRoom, rng);
    addFeature(map, x, y, 'way', 'O', way.id, `Way: ${way.id}`);
  }
  return { map, spawns };
}

function freeInterior(map: DistrictMap, room: { x: number; y: number; w: number; h: number }, rng: Rng): [number, number] {
  for (let t = 0; t < 80; t++) {
    const x = rng.int(room.x + 1, room.x + room.w - 2), y = rng.int(room.y + 1, room.y + room.h - 3);
    if (tileAt(map, x, y) === '.') return [x, y];
  }
  return [room.x + 1, room.y + 1];
}

function sectorLabel(k: SectorKind): string {
  const labels: Record<SectorKind, string> = {
    entrance: 'Entrance', admin: 'Administration', research: 'Research Sector', containment: 'Containment Sector',
    storage: 'Storage', medical: 'Medical', security: 'Security', 'unit-bio': 'Biological Unit (self-sealing)',
    'unit-dimensional': 'Dimensional Unit (self-sealing)', warhead: 'Warhead Vault', overwatch: 'Overwatch Command',
    archive: 'Archives', barracks: 'Barracks', reliquary: 'Reliquary', server: 'Server Hall', workshop: 'Workshop', hangar: 'Hangar',
  };
  return labels[k];
}

// ------------------------------------------------------------------ town
const SHOP_FEATURE: Record<string, { kind: FeatureKind; ch: string; blueprint: string; label: string }> = {
  auction: { kind: 'auction', ch: '$', blueprint: 'mcd-broker', label: 'MC&D auction house' },
  restaurant: { kind: 'restaurant', ch: '%', blueprint: 'ambrose-chef', label: 'Ambrose Restaurant' },
  insurer: { kind: 'insurer', ch: '&', blueprint: 'merchant', label: 'Goldbaker-Reinz office' },
  workshop: { kind: 'workshop', ch: 'W', blueprint: 'merchant', label: 'Paratech workshop' },
  clinic: { kind: 'clinic', ch: '&', blueprint: 'merchant', label: 'Clinic' },
};

export function generateTown(loc: LocationDef, ways: WayDef[], rng: Rng, opts: { exits: boolean; template?: string } = { exits: true }): GeneratedDistrict {
  const W = 62, H = 31;
  const map = blank(loc, W, H, '.', opts.template ?? 'town');
  const spawns: SpawnPlan[] = [];
  fillRect(map, 0, 0, W, 1, '#'); fillRect(map, 0, H - 1, W, 1, '#'); fillRect(map, 0, 0, 1, H, '#'); fillRect(map, W - 1, 0, 1, H, '#');
  const streetsY = [1, 10, 20, 29];
  const streetsX = [1, 13, 25, 37, 49, 60];
  for (const y of streetsY) fillRect(map, 1, y, W - 2, 1, ':');
  for (const x of streetsX) fillRect(map, x, 1, 1, H - 2, ':');
  const blocks: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < streetsY.length - 1; i++) for (let j = 0; j < streetsX.length - 1; j++) {
    blocks.push({ x: streetsX[j] + 1, y: streetsY[i] + 1, w: streetsX[j + 1] - streetsX[j] - 1, h: streetsY[i + 1] - streetsY[i] - 1 });
  }
  const order = rng.shuffle(blocks.map((_, i) => i));
  const plaza = blocks[order[0]];
  fillRect(map, plaza.x, plaza.y, plaza.w, plaza.h, '"');
  map.zones.push({ id: 'plaza', kind: 'plaza', x: plaza.x, y: plaza.y, w: plaza.w, h: plaza.h, label: 'Plaza' });
  for (const way of waysAt(ways, loc.id)) {
    let x = 0, y = 0;
    for (let t = 0; t < 40; t++) { x = rng.int(plaza.x + 1, plaza.x + plaza.w - 2); y = rng.int(plaza.y + 1, plaza.y + plaza.h - 2); if (tileAt(map, x, y) === '"') break; }
    addFeature(map, x, y, 'way', 'O', way.id, `Way: ${way.id}`);
  }

  const purposes: Array<{ feature?: { kind: FeatureKind; ch: string; blueprint: string; label: string; ref?: string; faction?: string } }> = [];
  for (const s of loc.shops ?? []) {
    if (s.startsWith('vendor:')) purposes.push({ feature: { kind: 'shop', ch: '$', blueprint: 'merchant', label: 'Vendor', ref: s.slice(7) } });
    else if (SHOP_FEATURE[s]) purposes.push({ feature: { ...SHOP_FEATURE[s] } });
  }
  for (const g of loc.gois ?? []) purposes.push({ feature: { kind: 'office', ch: '&', blueprint: 'recruiter', label: `Office: ${g}`, ref: g, faction: g } });

  const buildings: Array<{ x: number; y: number; w: number; h: number; zone: MapZone }> = [];
  order.slice(1).forEach((bi, k) => {
    const b = blocks[bi];
    const bw = Math.max(7, b.w - rng.int(1, 3)), bh = Math.max(5, b.h - rng.int(1, 2));
    const bx = b.x + Math.floor((b.w - bw) / 2), by = b.y + Math.floor((b.h - bh) / 2);
    fillRect(map, bx, by, bw, bh, '#');
    fillRect(map, bx + 1, by + 1, bw - 2, bh - 2, '.');
    const doorX = bx + Math.floor(bw / 2);
    const doorY = by + bh - 1;
    setTile(map, doorX, doorY, '+');
    for (let y = doorY + 1; y < b.y + b.h; y++) setTile(map, doorX, y, '.');
    const zone: MapZone = { id: `bldg-${k}`, kind: 'house', x: bx, y: by, w: bw, h: bh, label: 'Building' };
    map.zones.push(zone);
    buildings.push({ x: bx, y: by, w: bw, h: bh, zone });
  });
  purposes.forEach((p, k) => {
    if (!p.feature || !buildings.length) return;
    const bld = buildings[k % buildings.length];
    const slot = Math.floor(k / buildings.length);
    const fx = slot === 0 ? bld.x + 1 + Math.floor((bld.w - 2) / 2) : bld.x + 1 + ((slot * 2) % Math.max(1, bld.w - 2));
    const fy = bld.y + 1;
    addFeature(map, fx, fy, p.feature.kind, p.feature.ch, p.feature.ref, p.feature.label);
    if (slot === 0) { bld.zone.kind = p.feature.kind; bld.zone.label = p.feature.label; }
    else bld.zone.label = `${bld.zone.label} / ${p.feature.label}`;
    spawns.push({ blueprint: p.feature.blueprint, x: fx, y: Math.min(fy + 1, bld.y + bld.h - 2), faction: p.feature.faction, ai: 'merchant' });
  });

  if (opts.exits) {
    addFeature(map, 1, 10, 'exit', '>', undefined, 'Road out');
    addFeature(map, W - 2, 20, 'exit', '>', undefined, 'Road out');
  }
  const civilians = Math.max(2, Math.min(14, Math.round(Math.log10(Math.max(10, loc.population)) * 3)));
  for (let i = 0; i < civilians; i++) {
    const pt = randomOn(map, rng, ':');
    if (pt) spawns.push({ blueprint: 'civilian', x: pt[0], y: pt[1] });
  }
  return { map, spawns };
}

function randomOn(map: DistrictMap, rng: Rng, ch: string): [number, number] | null {
  for (let t = 0; t < 400; t++) {
    const x = rng.int(1, map.width - 2), y = rng.int(1, map.height - 2);
    if (tileAt(map, x, y) === ch) return [x, y];
  }
  return null;
}

// ------------------------------------------------------------------ realm
export function generateRealm(loc: LocationDef, ways: WayDef[], rng: Rng): GeneratedDistrict {
  const tags = loc.tags ?? [];
  if (tags.includes('city')) return generateTown(loc, ways, rng, { exits: false, template: 'realm' });
  const W = 58, H = 29;
  const map = blank(loc, W, H, '#', 'realm');
  const spawns: SpawnPlan[] = [];
  if (tags.includes('library')) {
    fillRect(map, 1, 1, W - 2, H - 2, '.');
    for (let y = 3; y < H - 3; y += 3) for (let x = 3; x < W - 3; x++) if (x % 12 !== 0) setTile(map, x, y, '[');
    spawns.push(...Array.from({ length: 5 }, () => ({ blueprint: 'librarian', x: rng.int(2, W - 3), y: 4 + 3 * rng.int(0, 6) })));
  } else if (tags.includes('maze')) {
    carveMaze(map, rng);
  } else if (tags.includes('court')) {
    fillRect(map, 1, 1, W - 2, H - 2, '.');
    for (let y = 4; y < H - 3; y += 6) for (let x = 5; x < W - 4; x += 8) setTile(map, x, y, '#');
    addFeature(map, Math.floor(W / 2), 2, 'altar', '^', undefined, 'The empty throne');
    for (let i = 0; i < 6; i++) spawns.push({ blueprint: 'fae-courtier', x: rng.int(2, W - 3), y: rng.int(3, H - 3) });
  } else if (tags.includes('water') || tags.includes('afterlife')) {
    fillRect(map, 1, 1, W - 2, H - 2, '~');
    fillRect(map, 1, Math.floor(H / 2) - 1, W - 2, 3, '.');
    fillRect(map, W - 16, 3, 14, H - 6, '.');
    fillRect(map, W - 15, 4, 12, 4, '#');
    fillRect(map, W - 14, 5, 10, 2, '.');
    setTile(map, W - 9, 7, '+');
  } else if (tags.includes('forest')) {
    fillRect(map, 1, 1, W - 2, H - 2, '"');
    for (let i = 0; i < 160; i++) setTile(map, rng.int(1, W - 2), rng.int(1, H - 2), 'Y');
    addFeature(map, Math.floor(W / 2), Math.floor(H / 2), 'altar', '^', undefined, 'Shrine');
    for (let i = 0; i < 4; i++) spawns.push({ blueprint: 'fae-courtier', x: rng.int(2, W - 3), y: rng.int(2, H - 3) });
  } else {
    caves(map, rng, tags.includes('flesh') ? '"' : tags.includes('abyss') ? ' ' : '.');
  }
  const gateAnchors: Array<[number, number]> = [];
  for (const way of waysAt(ways, loc.id)) {
    const pt = randomPassable(map, rng) ?? [2, 2];
    addFeature(map, pt[0], pt[1], 'way', 'O', way.id, `Way: ${way.id}`);
    gateAnchors.push(pt);
  }
  ensureConnected(map, gateAnchors.length ? gateAnchors : [randomPassable(map, rng) ?? [2, 2]]);
  return { map, spawns };
}

function carveMaze(map: DistrictMap, rng: Rng): void {
  const cw = Math.floor((map.width - 1) / 2), ch = Math.floor((map.height - 1) / 2);
  const seen = new Set<number>();
  const stack: Array<[number, number]> = [[0, 0]];
  seen.add(0);
  setTile(map, 1, 1, '.');
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const opts = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < cw && ny < ch && !seen.has(ny * cw + nx);
    });
    if (!opts.length) { stack.pop(); continue; }
    const [dx, dy] = rng.pick(opts);
    const nx = cx + dx, ny = cy + dy;
    seen.add(ny * cw + nx);
    setTile(map, 1 + cx * 2 + dx, 1 + cy * 2 + dy, '.');
    setTile(map, 1 + nx * 2, 1 + ny * 2, '.');
    stack.push([nx, ny]);
  }
  for (let i = 0; i < 40; i++) setTile(map, 1 + rng.int(0, cw - 1) * 2 + 1, 1 + rng.int(0, ch - 1) * 2, '.');
}

function caves(map: DistrictMap, rng: Rng, floor: string): void {
  let grid: boolean[][] = [];
  for (let y = 0; y < map.height; y++) {
    grid.push([]);
    for (let x = 0; x < map.width; x++) grid[y].push(x > 0 && y > 0 && x < map.width - 1 && y < map.height - 1 && rng.chance(0.56));
  }
  for (let it = 0; it < 4; it++) {
    const next = grid.map((row) => row.slice());
    for (let y = 1; y < map.height - 1; y++) for (let x = 1; x < map.width - 1; x++) {
      let n = 0;
      for (const [dx, dy] of DIRS) if (grid[y + dy][x + dx]) n++;
      next[y][x] = n >= 5 || (grid[y][x] && n >= 4);
    }
    grid = next;
  }
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (grid[y][x]) setTile(map, x, y, floor);
  if (floor === ' ') for (let y = 1; y < map.height - 1; y++) for (let x = 1; x < map.width - 1; x++) if (tileAt(map, x, y) === ' ') setTile(map, x, y, '.');
}

function randomPassable(map: DistrictMap, rng: Rng): [number, number] | null {
  for (let t = 0; t < 600; t++) {
    const x = rng.int(1, map.width - 2), y = rng.int(1, map.height - 2);
    if (isPassable(map, x, y)) return [x, y];
  }
  return null;
}

/** Carve L-shaped passages so every anchor is mutually reachable. */
export function ensureConnected(map: DistrictMap, anchors: Array<[number, number]>): void {
  if (!anchors.length) return;
  const [ax, ay] = anchors[0];
  const others = anchors.slice(1);
  // Also connect the largest open area to the first anchor.
  const best = largestRegionPoint(map);
  if (best) others.push(best);
  for (const [bx, by] of others) {
    if (reachable(map, ax, ay).has(by * map.width + bx)) continue;
    let x = ax, y = ay;
    while (x !== bx) { x += Math.sign(bx - x); if (!isPassable(map, x, y)) setTile(map, x, y, '.'); }
    while (y !== by) { y += Math.sign(by - y); if (!isPassable(map, x, y)) setTile(map, x, y, '.'); }
  }
}

function largestRegionPoint(map: DistrictMap): [number, number] | null {
  const seen = new Set<number>();
  let best: [number, number] | null = null;
  let bestSize = 0;
  for (let y = 1; y < map.height - 1; y++) for (let x = 1; x < map.width - 1; x++) {
    const k = y * map.width + x;
    if (seen.has(k) || !isPassable(map, x, y)) continue;
    const region = reachable(map, x, y, {});
    for (const r of region) seen.add(r);
    if (region.size > bestSize) { bestSize = region.size; best = [x, y]; }
  }
  return best;
}

// ------------------------------------------------------------------ region
export function generateRegion(loc: LocationDef, ways: WayDef[], rng: Rng): GeneratedDistrict {
  const gen = generateTown(loc, ways, rng, { exits: true, template: 'region' });
  const { map } = gen;
  // Parks and trees soften the grid; anomalous states get a border checkpoint.
  for (let i = 0; i < 30; i++) {
    const x = rng.int(2, map.width - 3), y = rng.int(2, map.height - 3);
    if (tileAt(map, x, y) === '.' && !map.zones.some((z) => z.kind !== 'plaza' && x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h)) setTile(map, x, y, 'Y');
  }
  ensureConnected(map, map.features.filter((f) => f.kind === 'exit' || f.kind === 'way').map((f) => [f.x, f.y] as [number, number]));
  return gen;
}

export function generateMap(loc: LocationDef, ways: WayDef[], seed: string): GeneratedDistrict {
  const rng = new Rng(`${seed}:map:${loc.id}`);
  const scale = Math.min(3, Math.max(0.5, loc.population / 60));
  switch (loc.template) {
    case 'facility': return generateFacility(loc, ways, rng, scale);
    case 'town': return generateTown(loc, ways, rng, { exits: loc.access !== 'way-only' && loc.access !== 'dream' });
    case 'realm': return generateRealm(loc, ways, rng);
    case 'region': return generateRegion(loc, ways, rng);
  }
}

/** Convert a district into a crater (nuclear fail-safe, eigenweapons, K-Class devastation). */
export function craterise(map: DistrictMap): void {
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const t = tileAt(map, x, y);
    if (t === '>' || t === 'O' || t === ' ') continue;
    const edge = x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1;
    setTile(map, x, y, edge ? '#' : (t === '#' || t === 'Y' || t === '[' || t === 'H' ? ',' : '*'));
  }
  map.features = map.features.filter((f) => f.kind === 'exit' || f.kind === 'way');
  for (const z of map.zones) z.sealed = false;
}

export function featureAt(map: DistrictMap, x: number, y: number): MapFeature | undefined {
  return map.features.find((f) => f.x === x && f.y === y);
}

export function featuresNear(map: DistrictMap, x: number, y: number, radius = 1): MapFeature[] {
  return map.features.filter((f) => Math.max(Math.abs(f.x - x), Math.abs(f.y - y)) <= radius);
}

export function zoneById(map: DistrictMap, id: string): MapZone | undefined {
  return map.zones.find((z) => z.id === id);
}

export { inBounds };
