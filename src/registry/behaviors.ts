/**
 * Behaviour templates for actor anomalies. The planner (read-only) chooses
 * an action per breached anomaly according to its SCP template; handlers
 * resolve lunges, strikes, replication, ontokinesis, hacking and
 * antimemetic predation. Listeners implement passive templates (reflection,
 * punishment, adaptation, reanimation).
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { Action, Ctx, Kernel, PlanCtx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import type { Rng } from '../core/rng.ts';
import { chebyshev, DIRS, findPath, isPassable, lineOfSight, setTile, tileAt } from '../core/grid.ts';
import { addStatus, damage, hasStatus, hasTrait, heal, isAliveActor, kill, revive } from '../parascience/biology.ts';
import { ensureField, anchorStrengthAt, humeBaseline } from '../parascience/fields.ts';
import { knows, witness } from '../parascience/memory.ts';
import { exposeTo } from '../parascience/memetics.ts';
import type { ContentRegistry } from '../core/registry.ts';
import { applyOverlay } from '../actors/chargen.ts';
import { stepBlocked } from '../atlas/movement.ts';
import { sealUnits, beginDecon, unitZones } from '../atlas/facility.ts';
import { nearestFree } from '../atlas/atlas.ts';
import { bumpMetric } from '../sandbox/metrics.ts';
import { scpDef, spawnAnomaly } from './anomalies.ts';

function isPrey(world: ReadonlyWorld, id: EntityId): boolean {
  return isAliveActor(world, id) && !world.has(id, 'Anomaly') && !!world.get(id, 'Actor')?.sapient && !world.has(id, 'Transit');
}

function nearestPrey(world: ReadonlyWorld, self: EntityId, range: number, needLos = false): EntityId | null {
  const p = world.get(self, 'Position')!;
  const map = world.res('maps')[p.district];
  let best: EntityId | null = null;
  let bestD = range + 1;
  for (const o of world.entitiesIn(p.district)) {
    if (o === self || !isPrey(world, o)) continue;
    if (hasTrait(world, o, 'antimeme-camouflage')) continue;
    const q = world.get(o, 'Position')!;
    const d = chebyshev(p.x, p.y, q.x, q.y);
    if (d >= bestD) continue;
    if (needLos && map && !lineOfSight(map, p.x, p.y, q.x, q.y, range)) continue;
    best = o; bestD = d;
  }
  return best;
}

function pathToward(world: ReadonlyWorld, content: ContentRegistry, self: EntityId, tx: number, ty: number, steps: number): Array<[number, number]> {
  const p = world.get(self, 'Position')!;
  const map = world.res('maps')[p.district];
  if (!map) return [];
  const path = findPath(map, p.x, p.y, tx, ty, (x, y) => stepBlocked(world, content, self, x, y) === null || (x === tx && y === ty), 1500);
  if (!path) return [];
  const trimmed = path.slice(0, steps);
  if (trimmed.length && trimmed[trimmed.length - 1][0] === tx && trimmed[trimmed.length - 1][1] === ty) trimmed.pop();
  return trimmed;
}

/** Is the entity currently observed by anyone with an unblinking line of sight? */
export function isObserved(world: ReadonlyWorld, self: EntityId, rng: Rng): boolean {
  const p = world.get(self, 'Position')!;
  const map = world.res('maps')[p.district];
  for (const o of world.entitiesIn(p.district)) {
    if (o === self || !isPrey(world, o) || hasTrait(world, o, 'blind')) continue;
    const q = world.get(o, 'Position')!;
    if (chebyshev(p.x, p.y, q.x, q.y) > 20) continue;
    if (map && !lineOfSight(map, q.x, q.y, p.x, p.y, 20)) continue;
    if (!rng.chance(0.15)) return true;
  }
  return false;
}

export function planAnomalies(ctx: PlanCtx, out: Action[]): void {
  const w = ctx.world;
  for (const id of ctx.activeEntities()) {
    const an = w.get(id, 'Anomaly');
    if (!an || !isAliveActor(w, id)) continue;
    const loose = an.status === 'breached' || an.status === 'uncontained';
    if (!loose || hasStatus(w, id, 'bound')) continue;
    const def = scpDef(ctx.content, w, an.scp);
    if (!def) continue;
    const rng = ctx.rng(`anomaly:${id}`);
    const speed = def.stats?.speed ?? 1;
    const damageAmt = (def.stats?.damage ?? 8) * (ctx.content.acs?.risk.find((r) => r.id === def.acs.risk)?.lethality ?? 0.6);
    const lunge = (target: EntityId, steps: number, kills = false, extra: Record<string, unknown> = {}) => {
      const q = w.get(target, 'Position')!;
      out.push({ type: 'anomaly-lunge', actor: id, initiative: 20, data: { target, path: pathToward(w, ctx.content, id, q.x, q.y, steps), damage: kills ? 9999 : damageAmt, cause: `${def.designation}`, ...extra } });
    };
    const wanderStep = () => {
      const [dx, dy] = rng.pick(DIRS);
      out.push({ type: 'move', actor: id, initiative: 5, data: { dx, dy } });
    };
    switch (def.behavior.template) {
      case 'unobserved-stalker': {
        if (isObserved(w, id, rng)) break;
        const t = nearestPrey(w, id, 30);
        if (t !== null) lunge(t, speed, true);
        break;
      }
      case 'face-trigger': {
        const mode = String(an.state.mode ?? 'docile');
        const tgt = typeof an.state.target === 'number' ? an.state.target : -1;
        if (mode === 'rage' && tgt >= 0 && isPrey(w, tgt) && w.get(tgt, 'Position')?.district === w.get(id, 'Position')!.district) {
          lunge(tgt, speed, true, { ignoreSeals: true });
        } else if (mode === 'rage') {
          out.push({ type: 'anomaly-state', actor: id, data: { mode: 'docile', target: -1 } });
        } else {
          const viewer = nearestPrey(w, id, 10, true);
          if (viewer !== null && rng.chance(0.2)) out.push({ type: 'anomaly-state', actor: id, data: { mode: 'rage', target: viewer, announce: 'SCP-096 has seen a face. It begins to scream.' } });
          else if (rng.chance(0.2)) wanderStep();
        }
        break;
      }
      case 'adaptive-predator':
      case 'hostile-pursuer':
      case 'berserker':
      case 'generic-hostile':
      case 'plague-doctor': {
        const t = nearestPrey(w, id, 18);
        if (t !== null) lunge(t, speed, def.behavior.template === 'plague-doctor');
        else if (rng.chance(0.3)) wanderStep();
        break;
      }
      case 'corroder': {
        if (ctx.tick % 2 !== 0) break;
        const t = nearestPrey(w, id, 25);
        if (t !== null) lunge(t, 1, false, { ignoreSeals: true, sendTo: 'pocket-dimension' });
        break;
      }
      case 'polymorph-predator': {
        const t = nearestPrey(w, id, 10);
        if (t === null) { if (rng.chance(0.3)) wanderStep(); break; }
        const q = w.get(t, 'Position')!;
        const alone = !w.entitiesIn(q.district).some((o) => o !== t && isPrey(w, o) && chebyshev(w.get(o, 'Position')!.x, w.get(o, 'Position')!.y, q.x, q.y) <= 5);
        if (alone) lunge(t, 1);
        else if (rng.chance(0.3)) wanderStep();
        break;
      }
      case 'reality-child':
        if (ctx.tick % 15 === 0) out.push({ type: 'anomaly-ontokinesis', actor: id, data: { kind: rng.pick(['unmake', 'mend', 'mend']) } });
        else if (rng.chance(0.3)) wanderStep();
        break;
      case 'replicator':
        if (ctx.tick % 60 === 0) out.push({ type: 'anomaly-replicate', actor: id });
        break;
      case 'benevolent': {
        const t = nearestPrey(w, id, 6);
        if (t !== null) lunge(t, 1, false, { soothe: true });
        else if (rng.chance(0.4)) wanderStep();
        break;
      }
      case 'rogue-ai':
        if (ctx.tick % 30 === 0) out.push({ type: 'anomaly-hack', actor: id });
        break;
      case 'antimeme-predator':
        if (ctx.tick % 20 === 0) out.push({ type: 'anomaly-antimeme', actor: id });
        break;
      case 'pataphysical':
        if (ctx.tick % 30 === 0) out.push({ type: 'anomaly-pataphysics', actor: id });
        break;
      case 'generic-hazard':
        if (ctx.tick % 30 === 0) out.push({ type: 'anomaly-hazard', actor: id });
        else if (rng.chance(0.2)) wanderStep();
        break;
      default:
        break;
    }
  }
  // MTF squads recontain loose anomalies they are adjacent to.
  for (const id of ctx.activeEntities()) {
    const npc = w.get(id, 'Npc');
    if (!npc?.squad || !ctx.content.has('mtfs', npc.squad) || !isAliveActor(w, id)) continue;
    const p = w.get(id, 'Position')!;
    for (const o of w.entitiesIn(p.district)) {
      const an = w.get(o, 'Anomaly');
      if (!an || (an.status !== 'breached' && an.status !== 'uncontained')) continue;
      const q = w.get(o, 'Position')!;
      if (chebyshev(p.x, p.y, q.x, q.y) <= 1) { out.push({ type: 'contain', actor: id, initiative: 15, data: { target: o } }); break; }
    }
  }
}

// ------------------------------------------------------------------ handlers
function handleLunge(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const d = a.data as { target: EntityId; path: Array<[number, number]>; damage: number; cause: string; ignoreSeals?: boolean; sendTo?: string; soothe?: boolean };
  const pos0 = w.get(a.actor, 'Position');
  if (!pos0) return;
  const map = w.res('maps')[pos0.district];
  for (const [x, y] of d.path) {
    const cur = w.get(a.actor, 'Position')!;
    if (chebyshev(cur.x, cur.y, x, y) !== 1) break;
    const blocked = stepBlocked(w, ctx.content, a.actor, x, y);
    if (blocked && !(d.ignoreSeals && map && (tileAt(map, x, y) === 'X' || tileAt(map, x, y) === '+' || tileAt(map, x, y) === 'c'))) break;
    if (d.ignoreSeals && map && tileAt(map, x, y) === 'X') setTile(map, x, y, ',');
    w.move(a.actor, x, y);
  }
  const p = w.get(a.actor, 'Position')!;
  const q = w.get(d.target, 'Position');
  if (!q || q.district !== p.district || chebyshev(p.x, p.y, q.x, q.y) > 1 || !isAliveActor(w, d.target)) return;
  if (d.soothe) {
    heal(w, d.target, 2);
    const c = w.get(d.target, 'Cognition');
    if (c) c.morale = Math.min(50, c.morale + 5);
    if (w.has(d.target, 'Player')) ctx.log('Something warm and orange hugs you. You feel wonderful.', 'good');
    return;
  }
  const name = w.get(a.actor, 'Name')?.name ?? 'Something';
  witness(ctx, p.district, p.x, p.y, `Saw ${name} attack`, ['anomalous', 'breach'], { radius: 10, exclude: [a.actor, d.target], anomalous: true, subject: `scp:${w.get(a.actor, 'Anomaly')?.scp}` });
  if (d.sendTo && ctx.content.has('locations', d.sendTo) && ctx.rng(`send:${a.actor}:${d.target}`).chance(0.3)) {
    damage(ctx, d.target, 6, { type: 'anomalous', source: a.actor, cause: d.cause });
    if (isAliveActor(w, d.target)) {
      w.remove(d.target, 'Position');
      w.add(d.target, 'Transit', { from: p.district, to: d.sendTo, via: 'dream', arrivesAt: ctx.tick + 2 });
      if (w.has(d.target, 'Player')) { w.setActiveDistricts([]); ctx.log('The floor rots open beneath you. You fall into the old man\'s corridors.', 'bad'); }
    }
    return;
  }
  if (d.damage >= 9999) kill(ctx, d.target, `killed by ${d.cause}`, a.actor);
  else damage(ctx, d.target, d.damage, { type: 'anomalous', source: a.actor, cause: `killed by ${d.cause}` });
}

function handleState(ctx: Ctx, a: QueuedAction): void {
  const an = ctx.world.get(a.actor, 'Anomaly');
  if (!an) return;
  const { announce, ...rest } = a.data as Record<string, string | number>;
  for (const [k, v] of Object.entries(rest)) an.state[k] = v;
  if (announce) ctx.log(String(announce), 'bad', ctx.world.get(a.actor, 'Position')?.district);
}

function handleOntokinesis(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  if (!p) return;
  if (anchorStrengthAt(w, p.district, p.x, p.y) >= 2) return;
  const f = ensureField(w, p.district);
  f.fracture = Math.round((f.fracture + humeBaseline(w) * 0.05) * 100) / 100;
  const map = w.res('maps')[p.district];
  const kind = String((a.data as { kind: string }).kind);
  if (kind === 'unmake' && map) {
    for (const [dx, dy] of DIRS) {
      if (tileAt(map, p.x + dx, p.y + dy) === '#') { setTile(map, p.x + dx, p.y + dy, ','); break; }
    }
  } else {
    for (const o of w.entitiesIn(p.district)) if (o !== a.actor && w.has(o, 'Health') && chebyshev(w.get(o, 'Position')!.x, w.get(o, 'Position')!.y, p.x, p.y) <= 3) heal(w, o, 5);
  }
  witness(ctx, p.district, p.x, p.y, 'Watched reality change shape', ['anomalous', 'hume'], { radius: 10, exclude: [a.actor], anomalous: true });
}

function handleReplicate(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  const an = w.get(a.actor, 'Anomaly');
  if (!p || !an) return;
  const count = w.entitiesIn(p.district).filter((e) => w.get(e, 'Anomaly')?.scp === an.scp).length;
  if (count >= 40) return;
  const map = w.res('maps')[p.district];
  for (const [dx, dy] of DIRS) {
    const nx = p.x + dx, ny = p.y + dy;
    if (!map || !isPassable(map, nx, ny) || w.at(p.district, nx, ny).some((e) => w.has(e, 'Blocker'))) continue;
    const def = scpDef(ctx.content, w, an.scp)!;
    const reg = w.res('registry');
    const saved = reg.entities[an.scp];
    delete reg.entities[an.scp];
    const copy = spawnAnomaly(ctx, def, p.district, { status: 'uncontained', x: nx, y: ny });
    reg.entities[an.scp] = saved;
    if (copy !== null) w.get(copy, 'Anomaly')!.state.copy = true;
    break;
  }
}

function handleHack(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  if (!p) return;
  const map = w.res('maps')[p.district];
  if (!map) return;
  const units = unitZones(map);
  const r = ctx.rng(`079:${a.actor}`);
  if (units.length && r.chance(0.5)) {
    const z = r.pick(units);
    if (z.sealed) beginDecon(ctx, p.district, z.id); else sealUnits(ctx, p.district, z.id, 'unauthorised command');
  }
  ctx.log(r.pick(['The lights flicker in a rhythm that feels like laughter.', 'Every terminal on site displays: I HATE YOU.', 'Door controls cycle on their own.']), 'warn', p.district);
}

function handleAntimeme(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  const an = w.get(a.actor, 'Anomaly');
  if (!p || !an) return;
  for (const o of w.entitiesIn(p.district)) {
    if (!isPrey(w, o)) continue;
    const c = w.get(o, 'Cognition');
    const aware = knows(w, o, an.scp) || (c?.mnestic ?? 0) >= 2;
    if (!aware || hasTrait(w, o, 'antimeme-camouflage')) continue;
    damage(ctx, o, 8, { type: 'memetic', source: a.actor, cause: `${scpDef(ctx.content, w, an.scp)?.designation} (antimemetic predation)` });
    if (w.has(o, 'Player')) ctx.log('Something you cannot remember is eating you.', 'bad');
  }
}

function handlePataphysics(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  if (!p) return;
  const f = ensureField(w, p.district);
  f.narrative = Math.min(8, f.narrative + 0.5);
  bumpMetric(w, ctx.content, 'narrativeInstability', 1);
  const map = w.res('maps')[p.district];
  const victims = w.entitiesIn(p.district).filter((o) => isPrey(w, o));
  if (map && victims.length) {
    const r = ctx.rng(`3812:${a.actor}`);
    const v = r.pick(victims);
    const spot = nearestFree(w, map, r.int(1, map.width - 2), r.int(1, map.height - 2));
    if (spot) w.move(v, spot[0], spot[1]);
    if (w.has(v, 'Player')) ctx.log('A voice behind you edits where you are standing.', 'warn');
  }
}

function handleHazard(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const an = w.get(a.actor, 'Anomaly');
  const p = w.get(a.actor, 'Position');
  const def = an ? scpDef(ctx.content, w, an.scp) : undefined;
  if (!def?.hazards?.length || !p) return;
  const map = w.res('maps')[p.district];
  for (const o of w.entitiesIn(p.district)) {
    if (!isPrey(w, o)) continue;
    const q = w.get(o, 'Position')!;
    if (chebyshev(p.x, p.y, q.x, q.y) > 8 || (map && !lineOfSight(map, q.x, q.y, p.x, p.y, 8))) continue;
    for (const h of def.hazards) exposeTo(ctx, o, h, def.id);
  }
}

export function installBehaviors(k: Kernel): void {
  k.install('behaviors', () => {
    k.addPlanner({ name: 'anomalies', plan: planAnomalies });
    k.handle('anomaly-lunge', handleLunge);
    k.handle('anomaly-state', handleState);
    k.handle('anomaly-ontokinesis', handleOntokinesis);
    k.handle('anomaly-replicate', handleReplicate);
    k.handle('anomaly-hack', handleHack);
    k.handle('anomaly-antimeme', handleAntimeme);
    k.handle('anomaly-pataphysics', handlePataphysics);
    k.handle('anomaly-hazard', handleHazard);

    // SCP-073: harm rebounds onto the attacker.
    k.on('damaged', (ctx, e) => {
      const id = e.entity as EntityId;
      const src = e.source as EntityId;
      const an = ctx.world.get(id, 'Anomaly');
      if (!an || !src || src === id) return;
      const def = scpDef(ctx.content, ctx.world, an.scp);
      if (def?.behavior.template === 'reflector' && isAliveActor(ctx.world, src) && !ctx.world.has(src, 'Anomaly')) {
        damage(ctx, src, Number(e.amount), { type: 'anomalous', cause: 'harm reflected by SCP-073', piercing: true });
        heal(ctx.world, id, Number(e.amount));
      }
      if (def?.behavior.template === 'adaptive-predator') {
        const h = ctx.world.get(id, 'Health');
        if (h) h.armor = Math.min(15, h.armor + 0.5);
      }
    });
    // SCP-1609: aggression nearby is punished.
    k.on('attacked', (ctx, e) => {
      const attacker = e.attacker as EntityId;
      const pa = ctx.world.get(attacker, 'Position');
      if (!pa) return;
      for (const o of ctx.world.entitiesIn(pa.district)) {
        const an = ctx.world.get(o, 'Anomaly');
        if (!an || scpDef(ctx.content, ctx.world, an.scp)?.behavior.template !== 'punisher') continue;
        const q = ctx.world.get(o, 'Position')!;
        if (chebyshev(pa.x, pa.y, q.x, q.y) > 6) continue;
        damage(ctx, attacker, 20, { type: 'anomalous', cause: 'splinters of SCP-1609 in the lungs', piercing: true });
        if (ctx.world.has(attacker, 'Player')) ctx.log('Wooden splinters appear in your lungs. SCP-1609 disapproves of violence.', 'bad');
      }
    });
    // SCP-049's "cure": NPC victims rise as hostile Type Greys.
    k.on('death', (ctx, e) => {
      const src = e.source as EntityId;
      const victim = e.entity as EntityId;
      const an = src ? ctx.world.get(src, 'Anomaly') : undefined;
      if (!an || scpDef(ctx.content, ctx.world, an.scp)?.behavior.template !== 'plague-doctor') return;
      if (ctx.world.has(victim, 'Player') || ctx.world.has(victim, 'Anomaly')) return;
      revive(ctx.world, victim, 20);
      ctx.world.add(victim, 'Blocker', {});
      applyOverlay(ctx.world, ctx.content, victim, 'grey');
      const n = ctx.world.get(victim, 'Npc');
      if (n) { n.hostileTo = ['all']; n.ai = 'hunter'; n.faction = 'anomaly'; }
      const g = ctx.world.get(victim, 'Glyph');
      if (g) { g.char = 'z'; g.color = '#7a7a7a'; }
      const name = ctx.world.get(victim, 'Name');
      if (name) name.name = `SCP-049-2 (${name.name})`;
      ctx.log('The corpse twitches, and stands. SCP-049 has "cured" another.', 'bad');
    });
  });
}

