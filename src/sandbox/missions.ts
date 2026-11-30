/**
 * Faction mission boards: the sandbox's gameplay loop. Each day every faction
 * the player belongs to (openly or covertly) offers jobs suited to its
 * ideology. Progress is tracked from world events.
 */
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId, Mission } from '../core/components.ts';
import type { GoIDef } from '../content/types.ts';
import { Rng } from '../core/rng.ts';
import { absoluteDay, TICKS_PER_DAY } from '../core/time.ts';
import { allFactions, adjustReputation, publicFactions, relation } from '../actors/factions.ts';
import { awardMerit } from '../actors/progression.ts';
import { isOperating } from './era.ts';
import { eraAllows } from '../atlas/atlas.ts';

export const MAX_ACTIVE = 3;

function playerId(ctx: Ctx): EntityId {
  return ctx.world.hasRes('config') ? ctx.world.res('config').playerId : 0;
}

function kindsFor(g: GoIDef): Mission['kind'][] {
  switch (g.ideology.anomalies) {
    case 'contain': return ['investigate', 'amnesticize', 'recontain', 'test'];
    case 'destroy': return ['investigate', 'raid'];
    case 'liberate': return ['raid', 'leak', 'investigate'];
    case 'worship': return ['ritual', 'deliver', 'raid'];
    case 'exploit': return ['deliver', 'retrieve', 'investigate'];
    case 'study': return ['investigate', 'retrieve', 'test'];
    case 'protect': return ['investigate', 'deliver'];
  }
}

function generateFor(ctx: Ctx, faction: string, day: number): Mission[] {
  const w = ctx.world;
  const g = ctx.content.get('gois', faction);
  if (!g || !isOperating(w, faction)) return [];
  const rng = new Rng(`${w.seed}:missions:${faction}:${day}`);
  const reachable = ctx.content.list('locations').filter((l) => ['baseline', 'nexus', 'freeport'].includes(l.layer) && eraAllows(w, l) && !w.res('atlas')[l.id]?.destroyed);
  const hostile = reachable.filter((l) => l.control !== 'none' && relation(w, ctx.content, faction, l.control) <= -40 && !l.protected);
  const regions = reachable.filter((l) => l.kind === 'region' || l.kind === 'nexus');
  const out: Mission[] = [];
  const m = w.res('missions');
  for (let i = 0; i < 2; i++) {
    const kind = rng.pick(kindsFor(g));
    let location = rng.pick(reachable).id;
    let title = '';
    let need = 1;
    let target: string | undefined;
    switch (kind) {
      case 'investigate': title = `Investigate reports at ${ctx.content.must('locations', location).name}`; break;
      case 'amnesticize': location = rng.pick(regions).id; need = 2; title = `Amnesticize witnesses in ${ctx.content.must('locations', location).name}`; break;
      case 'recontain': location = g.hq && ctx.content.has('locations', g.hq) ? 'site-19' : 'site-19'; title = 'Assist with a recontainment'; break;
      case 'test': location = 'site-19'; title = 'Run an Isorropia cross-test'; break;
      case 'raid': {
        if (!hostile.length) continue;
        const l = rng.pick(hostile);
        location = l.id; target = l.control; need = 2;
        title = `Strike ${ctx.content.get('gois', l.control)?.name ?? l.control} at ${l.name}`;
        break;
      }
      case 'leak': title = 'Leak evidence of the anomalous to the public'; break;
      case 'ritual': location = g.hq && ctx.content.has('locations', g.hq) ? g.hq : location; title = `Perform a working at ${ctx.content.must('locations', location).name}`; break;
      case 'deliver': {
        const items = ctx.content.list('items').filter((it) => it.value >= 50 && it.value <= 5000 && !it.digital && it.kind !== 'key');
        target = rng.pick(items).id;
        location = g.hq && ctx.content.has('locations', g.hq) ? g.hq : location;
        title = `Deliver ${ctx.content.get('items', target)?.name} to ${ctx.content.must('locations', location).name}`;
        break;
      }
      case 'retrieve': title = `Recover a lost asset from ${ctx.content.must('locations', location).name}`; target = 'anomalous-footage'; break;
      case 'escort': continue;
    }
    const scale = 1 + rng.int(0, 3);
    out.push({
      id: m.nextId++, faction, kind, title, location, target, need, progress: 0, status: 'open',
      deadline: (day + 3) * TICKS_PER_DAY,
      reward: { cash: 300 * scale, merit: 25 * scale, rep: 4 + scale },
    });
  }
  return out;
}

/** Refresh daily boards for the player's factions. */
export function refreshMissions(ctx: Ctx): void {
  const w = ctx.world;
  const pid = playerId(ctx);
  if (!pid || !w.hasRes('missions')) return;
  const day = absoluteDay(ctx.tick);
  const m = w.res('missions');
  for (const f of allFactions(w, pid).sort()) {
    if (m.list.some((x) => x.faction === f && x.status === 'open' && Math.floor(x.deadline / TICKS_PER_DAY) - 3 === day)) continue;
    m.list = m.list.filter((x) => !(x.faction === f && x.status === 'open'));
    m.list.push(...generateFor(ctx, f, day));
  }
  for (const x of m.list) {
    if ((x.status === 'active' || x.status === 'open') && x.deadline <= ctx.tick) {
      if (x.status === 'active') { adjustReputation(w, pid, x.faction, -5); ctx.log(`Mission failed (deadline): ${x.title}.`, 'bad'); }
      x.status = 'failed';
    }
  }
  if (m.list.length > 60) m.list = m.list.filter((x) => x.status === 'open' || x.status === 'active').concat(m.list.filter((x) => x.status === 'done').slice(-10));
}

export function handleAccept(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const id = (a.data as { mission: number }).mission;
  const m = w.res('missions').list.find((x) => x.id === id);
  if (!m || m.status !== 'open') { ctx.log('No such open mission.', 'warn'); return; }
  if (w.res('missions').list.filter((x) => x.status === 'active').length >= MAX_ACTIVE) { ctx.log(`You can run at most ${MAX_ACTIVE} missions at once.`, 'warn'); return; }
  m.status = 'active';
  ctx.log(`Mission accepted: ${m.title}.`, 'info');
  if (m.kind === 'retrieve') ctx.emit({ type: 'mission-retrieve-placed', mission: m.id, location: m.location });
}

function advance(ctx: Ctx, pred: (m: Mission) => boolean, amount = 1): void {
  const w = ctx.world;
  if (!w.hasRes('missions')) return;
  const pid = playerId(ctx);
  for (const m of w.res('missions').list) {
    if (m.status !== 'active' || !pred(m)) continue;
    m.progress += amount;
    if (m.progress >= m.need) {
      m.status = 'done';
      const wallet = w.get(pid, 'Wallet');
      if (wallet) wallet.cash += m.reward.cash;
      adjustReputation(w, pid, m.faction, m.reward.rep);
      awardMerit(ctx, pid, m.reward.merit, m.title);
      ctx.emit({ type: 'mission-complete', mission: m.id, faction: m.faction });
      ctx.log(`Mission complete: ${m.title}. +$${m.reward.cash}, +${m.reward.merit} merit.`, 'good');
    }
  }
}

export function installMissions(k: Kernel): void {
  k.install('missions', () => {
    k.handle('accept', handleAccept);
    k.addSystem({ name: 'missions.refresh', stage: 'post', every: 60, run: refreshMissions });
    k.on('entered', (ctx, e) => {
      if (e.entity !== playerId(ctx)) return;
      const loc = String(e.location);
      advance(ctx, (m) => m.location === loc && m.kind === 'investigate');
      const inv = ctx.world.get(playerId(ctx), 'Inventory');
      advance(ctx, (m) => m.location === loc && m.kind === 'deliver' && !!inv?.items.some((s) => s.id === m.target));
    });
    k.on('amnesticized', (ctx, e) => {
      const p = ctx.world.get(e.entity as EntityId, 'Position');
      if (p && (e.erased as number) > 0) advance(ctx, (m) => m.kind === 'amnesticize' && m.location === p.district);
    });
    k.on('leak', (ctx, e) => { if (e.entity === playerId(ctx)) advance(ctx, (m) => m.kind === 'leak'); });
    k.on('ritual', (ctx, e) => {
      if (e.entity !== playerId(ctx) || !e.success) return;
      const p = ctx.world.get(e.entity as EntityId, 'Position');
      advance(ctx, (m) => m.kind === 'ritual' && (!p || m.location === p.district));
    });
    k.on('death', (ctx, e) => {
      if (e.source !== playerId(ctx)) return;
      const victim = e.entity as EntityId;
      const p = ctx.world.get(victim, 'Position');
      const fs = publicFactions(ctx.world, victim);
      advance(ctx, (m) => m.kind === 'raid' && !!p && m.location === p.district && !!m.target && fs.includes(m.target));
    });
    k.on('recontained', (ctx) => advance(ctx, (m) => m.kind === 'recontain'));
    k.on('isorropia-test', (ctx) => advance(ctx, (m) => m.kind === 'test'));
    k.on('picked-up', (ctx, e) => {
      if (e.entity !== playerId(ctx)) return;
      const notes = e.notes as string[];
      advance(ctx, (m) => m.kind === 'retrieve' && notes.includes(`asset:${m.location}`));
    });
  });
}
