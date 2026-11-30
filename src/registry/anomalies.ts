/**
 * Anomaly lifecycle: spawning into containment cells on district generation,
 * containment drift (ACS class × site condition × staffing), breaches (MTF
 * dispatch by signature, self-sealing Units, Veil drain by Disruption class),
 * abstract escapes and recontainment in inactive districts, player
 * recontainment, sabotage, research and the clearance-gated codex.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId, MapZone } from '../core/components.ts';
import type { SCPDef, SignatureKind } from '../content/types.ts';
import { chebyshev, isPassable, zonesAt } from '../core/grid.ts';
import { Rng } from '../core/rng.ts';
import { addStatus, hasStatus, isAliveActor, revive } from '../parascience/biology.ts';
import { remember } from '../parascience/memory.ts';
import { awardMerit } from '../actors/progression.ts';
import { adjustReputation, isMember } from '../actors/factions.ts';
import { distanceKm, locationState, nearestFree } from '../atlas/atlas.ts';
import { sealUnits, unitAt } from '../atlas/facility.ts';
import { adjustVeil, mtfForSignature, requestDispatch } from '../sandbox/index.ts';

export const HOSTILE_TEMPLATES = new Set([
  'unobserved-stalker', 'face-trigger', 'adaptive-predator', 'plague-doctor', 'corroder', 'berserker',
  'hostile-pursuer', 'polymorph-predator', 'antimeme-predator', 'generic-hostile',
]);

export function scpDef(content: ContentRegistry, world: ReadonlyWorld, id: string): SCPDef | undefined {
  return content.get('scps', id) ?? (world.hasRes('registry') ? world.res('registry').procedural.find((p) => p.id === id) : undefined);
}

export function ensureRegistry(world: World): import('../core/components.ts').RegistryState {
  if (!world.hasRes('registry')) world.setRes('registry', { procedural: [], discovered: [], tests: [], entities: {}, overrides: {}, sites: [] });
  return world.res('registry');
}

export function eraActive(world: ReadonlyWorld, def: SCPDef): boolean {
  if (!def.activeEras?.length || !world.hasRes('era')) return true;
  const e = world.res('era');
  return def.activeEras.includes(e.current) || e.mixed.some((m) => def.activeEras!.includes(m));
}

export function dominantSignature(def: SCPDef): SignatureKind {
  let best: SignatureKind = 'general';
  let v = -1;
  for (const [k, n] of Object.entries(def.signature)) if ((n ?? 0) > v) { v = n ?? 0; best = k as SignatureKind; }
  return best;
}

function freeCell(world: ReadonlyWorld, district: string): MapZone | undefined {
  const map = world.res('maps')[district];
  if (!map) return undefined;
  const used = new Set<string>();
  for (const id of world.entitiesIn(district)) {
    const an = world.get(id, 'Anomaly');
    if (an?.cell) used.add(`${an.cell.x},${an.cell.y}`);
    if (world.has(id, 'ItemPile')) {
      const p = world.get(id, 'Position')!;
      const z = zonesAt(map, p.x, p.y).find((zz) => zz.kind === 'cell');
      if (z) used.add(`${z.x},${z.y}`);
    }
  }
  return map.zones.find((z) => z.kind === 'cell' && !used.has(`${z.x},${z.y}`));
}

/** Spawn an anomaly entity (actor or item) into a district, preferably inside a free cell. */
export function spawnAnomaly(ctx: Ctx, def: SCPDef, district: string, opts: { status?: 'contained' | 'breached' | 'uncontained'; x?: number; y?: number } = {}): EntityId | null {
  const w = ctx.world;
  const reg = ensureRegistry(w);
  if (reg.entities[def.id] !== undefined && w.isAlive(reg.entities[def.id])) return reg.entities[def.id];
  const map = w.res('maps')[district];
  if (!map) return null;
  const rng = new Rng(`${w.seed}:spawn-anomaly:${def.id}`);
  const zoneTile = (kinds: string[]): [number, number] | null => {
    const zones = map.zones.filter((z) => kinds.includes(z.kind));
    for (let t = 0; t < 60 && zones.length; t++) {
      const z = rng.pick(zones);
      const tx = rng.int(z.x + 1, z.x + z.w - 2), ty = rng.int(z.y + 1, z.y + z.h - 2);
      if (isPassable(map, tx, ty) && !zonesAt(map, tx, ty).some((zz) => zz.kind === 'cell') && !w.at(district, tx, ty).some((e) => w.has(e, 'Blocker') || w.has(e, 'ItemPile'))) return [tx, ty];
    }
    return null;
  };
  const isItem = def.manifestation === 'item';
  let cell = opts.x === undefined && !isItem ? freeCell(w, district) : undefined;
  let makeshift: [number, number] | null = null;
  if (opts.x === undefined && !isItem && !cell) makeshift = zoneTile(['containment', 'reliquary', 'unit-bio', 'unit-dimensional', 'storage']);
  const itemSpot = opts.x === undefined && isItem ? zoneTile(['storage', 'reliquary', 'archive', 'research']) : null;
  let x = opts.x ?? (cell ? cell.x + 1 : makeshift ? makeshift[0] : itemSpot ? itemSpot[0] : Math.floor(map.width / 2));
  let y = opts.y ?? (cell ? cell.y + 1 : makeshift ? makeshift[1] : itemSpot ? itemSpot[1] : Math.floor(map.height / 2));
  if (!isPassable(map, x, y)) { const f = nearestFree(w, map, x, y); if (f) [x, y] = f; }
  if (makeshift) cell = { id: `makeshift-${def.id}`, kind: 'cell', x: x - 1, y: y - 1, w: 1, h: 1 } as MapZone;
  const id = w.create();
  if (isItem) {
    const itemId = String(def.behavior.params?.item ?? '');
    if (!ctx.content.has('items', itemId)) { w.destroy(id); return null; }
    w.add(id, 'ItemPile', { items: [{ uid: 1, id: itemId, qty: def.id === 'scp-500' ? 3 : 1 }] });
    w.add(id, 'Glyph', { char: def.glyph?.char ?? '!', color: def.glyph?.color ?? '#ff55ff', z: 2 });
    w.add(id, 'Name', { name: `${def.designation} (${def.name})` });
    w.move(id, x, y, district);
    reg.entities[def.id] = id;
    return id;
  }
  const hp = def.stats?.hp ?? 50;
  w.add(id, 'Name', { name: def.designation, title: def.name });
  w.add(id, 'Glyph', { char: def.glyph?.char ?? 'x', color: def.glyph?.color ?? '#ff55ff', z: 6 });
  w.add(id, 'Health', { hp, maxHp: hp, dead: false, regen: (def.tags ?? []).includes('regenerating') ? 1 : 0.05, armor: def.stats?.armor ?? 0 });
  w.add(id, 'Stats', { str: 8, agi: 4 + (def.stats?.speed ?? 1) * 2, int: 5, wil: 8, cha: 3 });
  w.add(id, 'Traits', { list: ['anomalous', ...(def.tags ?? [])] });
  w.add(id, 'Combatant', { skill: 6, damage: def.stats?.damage ?? 8, damageType: 'anomalous', range: 1, baseArmor: def.stats?.armor ?? 0 });
  w.add(id, 'Status', { effects: [] });
  if ((def.tags ?? []).includes('corroder')) w.get(id, 'Traits')!.list.push('corroder');
  if (def.hazards?.some((h) => h.kind === 'antimeme')) w.get(id, 'Traits')!.list.push('antimemetic');
  if ((def.tags ?? []).includes('sapient') || (def.tags ?? []).includes('humanoid')) {
    w.add(id, 'Actor', { species: 'human', overlays: [], age: 0, lifespanYears: 1000, sapient: true });
  }
  const status = opts.status ?? (cell ? 'contained' : 'uncontained');
  const cellRect = makeshift ? { x, y, w: 1, h: 1 } : cell ? { x: cell.x, y: cell.y, w: cell.w, h: cell.h } : null;
  w.add(id, 'Anomaly', { scp: def.id, status, integrity: 100, cell: cellRect, home: def.home ?? district, state: makeshift ? { makeshift: true } : {} });
  w.add(id, 'Blocker', {});
  if (def.behavior.template === 'reality-child' || (def.signature.hume ?? 0) >= 200) {
    w.add(id, 'Hume', { hi: 2, bretons: 120, maxBretons: 120, anchorExposure: 0, lockedUntil: 0 });
    if (cell) {
      const sra = w.create();
      w.add(sra, 'RealityAnchor', { mode: 'chamber', strength: 3, radius: 3, active: true });
      w.add(sra, 'Name', { name: 'Scranton chamber anchor' });
      w.move(sra, cell.x + 1, cell.y + 1, district);
    }
  }
  if (def.behavior.template === 'polymorph-predator') w.add(id, 'Disguise', { as: 'civilian', until: Number.MAX_SAFE_INTEGER });
  w.move(id, x, y, district);
  if (status !== 'contained' && HOSTILE_TEMPLATES.has(def.behavior.template)) setHostile(w, id, true);
  reg.entities[def.id] = id;
  return id;
}

export function setHostile(world: World, id: EntityId, hostile: boolean): void {
  if (hostile) {
    const n = world.get(id, 'Npc');
    if (n) n.hostileTo = ['all'];
    else world.add(id, 'Npc', { role: 'creature', blueprint: 'anomaly', ai: 'anomaly', faction: 'anomaly', state: 'hunting', hostileTo: ['all'] });
  } else if (world.has(id, 'Npc') && world.get(id, 'Npc')!.blueprint === 'anomaly') {
    world.remove(id, 'Npc');
  }
}

/** On first generation of a district, place the SCPs it contains. */
function onDistrictGenerated(ctx: Ctx, district: string): void {
  const loc = ctx.content.get('locations', district);
  if (!loc) return;
  const w = ctx.world;
  const st = w.res('atlas')[district];
  for (const sid of loc.contains ?? []) {
    const def = scpDef(ctx.content, w, sid);
    if (!def || !eraActive(w, def) || def.manifestation === 'location' || def.manifestation === 'global') continue;
    const reg = ensureRegistry(w);
    if (reg.entities[sid] !== undefined && w.isAlive(reg.entities[sid])) continue;
    const id = spawnAnomaly(ctx, def, district);
    if (id !== null && st && st.containment < 40 && w.has(id, 'Anomaly')) w.get(id, 'Anomaly')!.integrity = st.containment;
  }
  for (const p of ensureRegistry(w).procedural) {
    if (p.home === district && (p.manifestation === 'actor' || p.manifestation === 'item')) {
      const reg = ensureRegistry(w);
      if (reg.entities[p.id] === undefined || !w.isAlive(reg.entities[p.id])) spawnAnomaly(ctx, p, district);
    }
  }
}

export function breach(ctx: Ctx, id: EntityId, reason: string): void {
  const w = ctx.world;
  const an = w.get(id, 'Anomaly');
  const pos = w.get(id, 'Position');
  if (!an || an.status === 'breached' || an.status === 'neutralized' || !pos) return;
  const def = scpDef(ctx.content, w, an.scp);
  an.status = 'breached';
  an.integrity = 0;
  if (def && HOSTILE_TEMPLATES.has(def.behavior.template)) setHostile(w, id, true);
  const map = w.res('maps')[pos.district];
  if (map) {
    const unit = unitAt(map, pos.x, pos.y);
    if (unit && !unit.sealed) sealUnits(ctx, pos.district, unit.id, `${def?.designation ?? 'anomaly'} breach — Unit self-sealed`);
  }
  const ls = locationState(w, ctx.content, pos.district);
  ls.alert = 100;
  const sig = def ? dominantSignature(def) : 'general';
  ctx.emit({ type: 'breach', entity: id, scp: an.scp, district: pos.district, signature: sig, reason });
  ctx.log(`CONTAINMENT BREACH: ${def?.designation ?? an.scp} (${def?.name ?? ''}) — ${reason}.`, 'bad', pos.district);
  if (ctx.world.isActiveDistrict(pos.district)) ctx.log(`Site-wide alert at ${ctx.content.get('locations', pos.district)?.name ?? pos.district}.`, 'bad');
  requestDispatch(ctx, mtfForSignature(ctx, sig), pos.district, `recontain ${def?.designation ?? an.scp}`, sig, undefined, 25);
}

export function recontain(ctx: Ctx, id: EntityId, by: EntityId | null): boolean {
  const w = ctx.world;
  const an = w.get(id, 'Anomaly');
  if (!an || an.status === 'contained') return false;
  an.status = 'contained';
  an.integrity = 70;
  setHostile(w, id, false);
  const s = w.get(id, 'Status');
  if (s) s.effects = s.effects.filter((e) => e.id !== 'bound');
  const homeMap = w.hasRes('maps') ? w.res('maps')[an.home] : undefined;
  if (homeMap) {
    const c0 = an.cell;
    const cx = c0 ? c0.x + Math.floor(c0.w / 2) : 0, cy = c0 ? c0.y + Math.floor(c0.h / 2) : 0;
    const cellFree = c0 && !w.at(an.home, cx, cy).some((e) => e !== id && w.has(e, 'Blocker'));
    if (c0 && cellFree) w.move(id, cx, cy, an.home);
    else {
      const cell = freeCell(w, an.home);
      if (cell) { an.cell = { x: cell.x, y: cell.y, w: cell.w, h: cell.h }; w.move(id, cell.x + 1, cell.y + 1, an.home); }
    }
  }
  const def = scpDef(ctx.content, w, an.scp);
  ctx.emit({ type: 'recontained', entity: id, scp: an.scp, by: by ?? 0 });
  ctx.log(`${def?.designation ?? an.scp} recontained.`, 'good');
  if (by !== null && w.has(by, 'Player')) {
    awardMerit(ctx, by, 60, `recontained ${def?.designation}`);
    adjustReputation(w, by, 'foundation', 5);
  }
  return true;
}

/** Hourly: drift, staffing, breaches, Veil drain, abstract escapes and recontainment. */
function containmentSystem(ctx: Ctx): void {
  const w = ctx.world;
  const acs = ctx.content.acs;
  for (const id of w.query('Anomaly')) {
    const an = w.get(id, 'Anomaly')!;
    const def = scpDef(ctx.content, w, an.scp);
    const pos = w.get(id, 'Position');
    if (!def || !pos) continue;
    const rng = ctx.rng(`drift:${id}`);
    if (an.status === 'dormant') {
      if (typeof an.state.respawnAt === 'number' && an.state.respawnAt <= ctx.tick) {
        revive(w, id, w.get(id, 'Health')?.maxHp ?? 50);
        w.add(id, 'Blocker', {});
        an.status = 'contained';
        an.integrity = 40;
        delete an.state.respawnAt;
        recontain(ctx, id, null);
      }
      continue;
    }
    if (an.status === 'contained') {
      const ls = w.hasRes('atlas') ? w.res('atlas')[pos.district] : undefined;
      const base = acs?.containment.find((c) => c.id === def.acs.containment)?.driftPerHour ?? 0.2;
      const flawMult = Number(def.behavior.params?.driftMult ?? 1);
      const condition = 1 + (100 - (ls?.containment ?? 100)) / 50;
      an.integrity -= base * flawMult * condition * rng.float(0.5, 1.5);
      const staffed = w.entitiesIn(pos.district).some((e) => w.get(e, 'Npc')?.faction === 'foundation' && isAliveActor(w, e));
      if (staffed) an.integrity = Math.min(100, an.integrity + 0.25);
      an.integrity = Math.round(an.integrity * 100) / 100;
      if (an.integrity <= 0) breach(ctx, id, 'containment failure');
      continue;
    }
    if (an.status === 'breached' || an.status === 'uncontained') {
      const loc = ctx.content.get('locations', pos.district);
      const drain = acs?.disruption.find((d) => d.id === def.acs.disruption)?.veilDrainPerHour ?? 0;
      if (loc?.veilRule === 'covert' && drain > 0) adjustVeil(w, -(loc.template === 'facility' ? drain * 0.25 : drain), loc.region);
      if (!w.isActiveDistrict(pos.district)) {
        if (an.status === 'breached' && loc?.template === 'facility' && rng.chance(0.08)) escape(ctx, id, loc.id);
        else if (rng.chance(0.2)) recontain(ctx, id, null);
      }
    }
  }
}

/** A breached anomaly slips out of its facility into the nearest mundane region. */
function escape(ctx: Ctx, id: EntityId, from: string): void {
  const w = ctx.world;
  const src = ctx.content.get('locations', from);
  if (!src) return;
  const regions = ctx.content.list('locations').filter((l) => l.kind === 'region' && l.layer === 'baseline' && l.control === 'none' && !w.res('atlas')[l.id]?.destroyed);
  if (!regions.length) return;
  const dest = regions.slice().sort((a, b) => distanceKm(src.coords, a.coords) - distanceKm(src.coords, b.coords))[0];
  const an = w.get(id, 'Anomaly')!;
  an.status = 'uncontained';
  const map = w.res('maps')[dest.id];
  if (map) {
    const spot = nearestFree(w, map, Math.floor(map.width / 2), Math.floor(map.height / 2));
    if (spot) w.move(id, spot[0], spot[1], dest.id);
  } else {
    w.remove(id, 'Position');
    an.state.escapedTo = dest.id;
  }
  ctx.emit({ type: 'escape', entity: id, scp: an.scp, to: dest.id });
  ctx.log(`Intel: ${scpDef(ctx.content, w, an.scp)?.designation ?? an.scp} has escaped toward ${dest.name}.`, 'warn');
}

// ------------------------------------------------------------------ player actions
export function handleContain(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const target = (a.data as { target: EntityId }).target;
  const an = w.get(target, 'Anomaly');
  const pa = w.get(a.actor, 'Position'), pt = w.get(target, 'Position');
  const isPlayer = w.has(a.actor, 'Player');
  if (!an || !pa || !pt || pa.district !== pt.district || chebyshev(pa.x, pa.y, pt.x, pt.y) > 1) { if (isPlayer) ctx.log('You must be adjacent to a loose anomaly.', 'warn'); return; }
  if (an.status === 'contained') { if (isPlayer) ctx.log('It is already contained.', 'info'); return; }
  const def = scpDef(ctx.content, w, an.scp);
  const risk = ctx.content.acs?.risk.find((r) => r.id === def?.acs.risk)?.rank ?? 3;
  const sk = w.get(a.actor, 'Skills');
  const subdued = hasStatus(w, target, 'bound') || (w.get(target, 'Health')?.hp ?? 1) <= (w.get(target, 'Health')?.maxHp ?? 1) * 0.3;
  const mtf = !!w.get(a.actor, 'Npc')?.squad && ctx.content.has('mtfs', w.get(a.actor, 'Npc')!.squad!);
  const chance = Math.max(0.05, Math.min(0.95, 0.2 + Math.max(sk?.firearms ?? 0, sk?.science ?? 0) * 0.05 + (subdued ? 0.45 : 0) + (mtf ? 0.2 : 0) - risk * 0.05));
  if (ctx.rng(`contain:${a.actor}:${target}`).chance(chance)) recontain(ctx, target, a.actor);
  else if (isPlayer) ctx.log(`Recontainment attempt failed (${Math.round(chance * 100)}%).`, 'bad');
}

function nearbyTerminal(world: ReadonlyWorld, actor: EntityId): boolean {
  const p = world.get(actor, 'Position');
  const map = p ? world.res('maps')[p.district] : undefined;
  return !!p && !!map && map.features.some((f) => (f.kind === 'terminal' || f.kind === 'archive') && chebyshev(f.x, f.y, p.x, p.y) <= 1);
}

/** Sabotage: trigger a breach from a terminal (hacking or clearance 4). */
export function handleSabotage(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  if (!p || !nearbyTerminal(w, a.actor)) { ctx.log('You need a facility terminal.', 'warn'); return; }
  const scp = (a.data as { scp?: string }).scp;
  const candidates = w.entitiesIn(p.district).filter((id) => w.get(id, 'Anomaly')?.status === 'contained' && (!scp || w.get(id, 'Anomaly')!.scp === scp));
  if (!candidates.length) { ctx.log('No contained anomaly here matches.', 'warn'); return; }
  const hack = (w.get(a.actor, 'Skills')?.hacking ?? 0) + (w.get(a.actor, 'Inventory')?.items.some((s) => s.id === 'hacking-deck') ? 2 : 0);
  const clearance = w.get(a.actor, 'Affiliation')?.clearance ?? 0;
  if (clearance < 4 && !ctx.rng(`sabotage:${a.actor}`).chance(Math.max(0, (hack - 3) * 0.2))) { ctx.log('Access denied. Security has been alerted.', 'bad'); locationState(w, ctx.content, p.district).alert += 30; return; }
  breach(ctx, candidates[0], 'deliberate sabotage');
  ctx.emit({ type: 'sabotage', entity: a.actor, district: p.district });
}

/** Research an SCP at a terminal: clearance-gated knowledge, merit and (sometimes) consequences. */
export function handleStudy(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const scp = (a.data as { scp: string }).scp;
  const def = scpDef(ctx.content, w, scp);
  if (!def) { ctx.log(`No registry entry '${scp}'.`, 'warn'); return; }
  if (!nearbyTerminal(w, a.actor)) { ctx.log('Research requires a terminal.', 'warn'); return; }
  const clearance = w.get(a.actor, 'Affiliation')?.clearance ?? 0;
  if (clearance < def.acs.clearance) { ctx.log(`${def.designation} requires Level ${def.acs.clearance} clearance.`, 'warn'); return; }
  const reg = ensureRegistry(w);
  if (!reg.discovered.includes(def.id)) reg.discovered.push(def.id);
  remember(w, a.actor, `Studied ${def.designation}: ${def.name}`, { subject: def.id, tags: ['research', def.id], anomalous: true });
  if (isMember(w, a.actor, 'foundation')) awardMerit(ctx, a.actor, 15, `research on ${def.designation}`);
  ctx.emit({ type: 'studied', entity: a.actor, scp: def.id });
  ctx.log(`Research logged: ${def.designation} — ${def.summary}`, 'lore');
}

// ------------------------------------------------------------------ codex
const REDACT = (s: string) => s.replace(/[A-Za-z0-9]{4,}/g, (m, off: number) => ((off * 7 + m.length) % 3 === 0 ? '█'.repeat(Math.min(m.length, 8)) : m));

export interface CodexEntry { id: string; designation: string; title: string; classes: string; body: string; locked: boolean }

export function codexEntry(world: ReadonlyWorld, content: ContentRegistry, viewer: EntityId, scpId: string): CodexEntry | null {
  const def = scpDef(content, world, scpId);
  if (!def) return null;
  const clearance = world.get(viewer, 'Affiliation')?.clearance ?? 0;
  const override = world.hasRes('registry') ? world.res('registry').overrides[def.id] : undefined;
  const secondary = override ?? def.acs.secondary ?? null;
  const classes = `${def.acs.containment.toUpperCase()}${secondary ? ` / ${secondary.toUpperCase()}` : ''} · ${def.acs.disruption} · ${def.acs.risk} · L${def.acs.clearance}`;
  if (clearance >= def.acs.clearance) {
    return { id: def.id, designation: def.designation, title: def.name, classes, body: `${def.summary}${def.procedures ? `\n\nSpecial Containment Procedures: ${def.procedures}` : ''}${def.canonGap ? '\n\n[Canon gap: details configurable in this world-seed.]' : ''}`, locked: false };
  }
  const gap = def.acs.clearance - clearance;
  const body = gap >= 3 ? '[DATA EXPUNGED]' : REDACT(def.summary);
  return { id: def.id, designation: def.designation, title: gap >= 2 ? '[REDACTED]' : def.name, classes: gap >= 3 ? '[REDACTED]' : classes, body: `${body}\n\nLevel ${def.acs.clearance} clearance required.`, locked: true };
}

export function installAnomalies(k: Kernel): void {
  k.install('anomalies', () => {
    k.on('district-generated', (ctx, e) => onDistrictGenerated(ctx, String(e.location)));
    k.handle('contain', handleContain);
    k.handle('sabotage', handleSabotage);
    k.handle('study', handleStudy);
    k.addSystem({ name: 'anomalies.containment', stage: 'post', every: 60, run: containmentSystem });
    k.on('death', (ctx, e) => {
      const id = e.entity as EntityId;
      const an = ctx.world.get(id, 'Anomaly');
      if (!an) return;
      const def = scpDef(ctx.content, ctx.world, an.scp);
      const tags = def?.tags ?? [];
      if (tags.includes('indestructible') || tags.includes('regenerating')) {
        revive(ctx.world, id, Math.round((ctx.world.get(id, 'Health')?.maxHp ?? 50) * 0.3));
        ctx.world.add(id, 'Blocker', {});
        addStatus(ctx.world, id, { id: 'bound', until: ctx.tick + 60, magnitude: 1, note: 'subdued' });
        ctx.log(`${def?.designation} is down — but not out. Recontain it now.`, 'warn');
      } else if (tags.includes('respawning')) {
        an.status = 'dormant';
        an.state.respawnAt = ctx.tick + 600;
        setHostile(ctx.world, id, false);
        ctx.log(`${def?.designation} falls. It will return.`, 'warn');
      } else {
        an.status = 'neutralized';
        setHostile(ctx.world, id, false);
        ctx.emit({ type: 'neutralized', entity: id, scp: an.scp });
        ctx.log(`${def?.designation ?? an.scp} has been neutralized.`, 'info');
      }
    });
  });
}

