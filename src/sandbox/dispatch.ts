/**
 * Mobile Task Force / GOC / GoI squad dispatch.
 *
 * Breach and threat signatures select MTFs by their trigger lists. Wanted
 * actors attract hunter squads from the factions that want them; Free Ports
 * restrict Foundation and GOC jurisdiction. Squads spawn at the district's
 * entrance when the district is active, and resolve abstractly otherwise.
 */
import type { Ctx, Kernel } from '../core/kernel.ts';
import type { DispatchOrder, EntityId } from '../core/components.ts';
import type { SignatureKind } from '../content/types.ts';
import { Rng } from '../core/rng.ts';
import { isAliveActor } from '../parascience/biology.ts';
import { spawnNpc } from '../actors/chargen.ts';
import { adjustWanted } from '../actors/factions.ts';
import { freeNeighbour } from '../atlas/atlas.ts';
import { isOperating } from './era.ts';

export const UNIT_BLUEPRINT: Record<string, string> = {
  'alpha-1': 'alpha-1-operative',
  'omega-1': 'omega-1-operative',
  goc: 'goc-operative',
  physics: 'goc-operative',
  'chaos-insurgency': 'ci-raider',
  'ci-delta-command': 'ci-raider',
  'serpents-hand': 'serpents-hand-agent',
  'gru-p': 'gru-p-soldier',
  uiu: 'uiu-agent',
  'children-scarlet-king': 'scarlet-cultist',
  'sarkic-cults': 'sarkic-cultist',
  'church-broken-god': 'mekhanite-zealot',
};

export function unitFaction(ctx: Ctx, unit: string): string {
  if (ctx.content.has('mtfs', unit)) return 'foundation';
  return unit;
}

export function mtfForSignature(ctx: Ctx, sig: SignatureKind): string {
  const mtfs = ctx.content.list('mtfs');
  return mtfs.find((m) => m.triggers.includes(sig))?.id ?? mtfs.find((m) => m.triggers.includes('general'))?.id ?? 'epsilon-11';
}

export function requestDispatch(ctx: Ctx, unit: string, district: string, reason: string, signature: string, target?: EntityId, delay = 15): DispatchOrder | null {
  const w = ctx.world;
  if (!w.hasRes('dispatch')) w.setRes('dispatch', { nextId: 1, orders: [] });
  const d = w.res('dispatch');
  if (d.orders.some((o) => !o.resolved && o.unit === unit && o.district === district && o.target === target)) return null;
  const order: DispatchOrder = { id: d.nextId++, unit, district, reason, signature, at: ctx.tick + delay, target, resolved: false };
  d.orders.push(order);
  ctx.emit({ type: 'dispatch', unit, district, reason, target: target ?? 0 });
  if (w.isActiveDistrict(district)) {
    const name = ctx.content.get('mtfs', unit) ? `${ctx.content.get('mtfs', unit)!.designation} ("${ctx.content.get('mtfs', unit)!.nickname}")` : (ctx.content.get('gois', unit)?.name ?? unit);
    ctx.log(`Comms intercept: ${name} dispatched — ${reason}. ETA ${delay} min.`, 'warn', district);
  }
  return order;
}

export function spawnSquad(ctx: Ctx, unit: string, district: string, opts: { target?: EntityId; hostileTo?: string[]; size?: number; objective?: { x: number; y: number } } = {}): EntityId[] {
  const w = ctx.world;
  const map = w.res('maps')[district];
  if (!map) return [];
  const mtf = ctx.content.get('mtfs', unit);
  const faction = unitFaction(ctx, unit);
  const blueprint = UNIT_BLUEPRINT[unit] ?? (mtf ? 'mtf-operative' : 'ci-raider');
  const entry = map.features.find((f) => f.kind === 'exit') ?? map.features.find((f) => f.kind === 'way') ?? { x: 1, y: 1 };
  const size = opts.size ?? mtf?.squadSize ?? 4;
  const rng = new Rng(`${w.seed}:squad:${unit}:${district}:${ctx.tick}`);
  const ids: EntityId[] = [];
  const callsigns = ctx.content.names?.callsigns ?? ['Unit'];
  for (let i = 0; i < size; i++) {
    const spot = freeNeighbour(w, map, entry.x, entry.y);
    if (!spot) break;
    const name = mtf ? `${mtf.designation} "${rng.pick(callsigns)}"` : undefined;
    const id = spawnNpc(w, ctx.content, blueprint, district, spot[0], spot[1], rng, {
      name, faction, ai: 'squad', hostileTo: opts.hostileTo, squad: unit, target: opts.target,
    });
    const npc = w.get(id, 'Npc')!;
    npc.until = ctx.tick + 720;
    if (opts.objective) npc.objective = { ...opts.objective, district };
    if (mtf) {
      const sk = w.get(id, 'Skills')!;
      sk.firearms = mtf.skill;
      sk.melee = mtf.skill;
      w.get(id, 'Combatant')!.skill = mtf.skill;
      for (const it of mtf.loadout) if (it === 'sra-portable') w.add(id, 'RealityAnchor', { mode: 'portable', strength: 1, radius: 3, active: true });
    }
    ids.push(id);
  }
  if (ids.length) ctx.emit({ type: 'squad-arrived', unit, district, members: ids });
  return ids;
}

function processOrders(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('dispatch')) return;
  const d = w.res('dispatch');
  for (const o of d.orders) {
    if (o.resolved || o.at > ctx.tick) continue;
    o.resolved = true;
    if (w.isActiveDistrict(o.district)) {
      const members = spawnSquad(ctx, o.unit, o.district, { target: o.target });
      if (members.length) ctx.log(`${ctx.content.get('mtfs', o.unit)?.designation ?? ctx.content.get('gois', o.unit)?.name ?? o.unit} has arrived.`, 'bad', o.district);
    } else if (o.target !== undefined && w.get(o.target, 'Position')?.district === o.district && !w.has(o.target, 'Player')) {
      if (ctx.rng(`abstract:${o.id}`).chance(0.6)) ctx.emit({ type: 'abstract-capture', unit: o.unit, target: o.target });
    }
  }
  if (d.orders.length > 200) d.orders = d.orders.filter((o) => !o.resolved).concat(d.orders.filter((o) => o.resolved).slice(-50));
}

/** Wanted actors attract hunters; overt anomalous activity draws GOC attention. */
function huntSystem(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('config')) return;
  const pid = w.res('config').playerId;
  if (!pid || !isAliveActor(w, pid)) return;
  const pos = w.get(pid, 'Position');
  if (!pos) return;
  const loc = ctx.content.get('locations', pos.district);
  if (!loc || loc.protected) return;
  const aff = w.get(pid, 'Affiliation');
  const veil = w.get(pid, 'VeilProfile');
  const anomalous = w.get(pid, 'Traits')?.list.includes('anomalous') ?? false;
  if (anomalous && veil && veil.heat >= 60 && !aff?.memberships.some((m) => m.faction === 'goc' && !m.covert)) adjustWanted(w, pid, 'goc', 10);
  if (!aff) return;
  for (const faction of Object.keys(aff.wanted).sort()) {
    const level = aff.wanted[faction];
    if (level < 50 || !isOperating(w, faction)) continue;
    const jurisdictionLimited = loc.kind === 'freeport' || loc.kind === 'realm';
    if ((faction === 'foundation' || faction === 'goc') && jurisdictionLimited && level < 90) continue;
    if (loc.control === faction && faction !== 'foundation') continue;
    const existing = w.entitiesIn(pos.district).some((id) => w.get(id, 'Npc')?.target === pid && isAliveActor(w, id));
    if (existing) continue;
    let unit = faction;
    if (faction === 'foundation') {
      const overlays = w.get(pid, 'Actor')?.overlays ?? [];
      const hunters = overlays.flatMap((o) => ctx.content.get('threatTypes', o)?.hunters ?? []).filter((h) => ctx.content.has('mtfs', h));
      unit = hunters[0] ?? 'epsilon-11';
    } else if (!UNIT_BLUEPRINT[faction] && !ctx.content.has('mtfs', faction)) {
      continue;
    }
    requestDispatch(ctx, unit, pos.district, faction === 'foundation' ? 'apprehend a wanted subject' : 'hunt a marked target', 'general', pid, 20);
  }
}

function squadUpkeep(ctx: Ctx): void {
  const w = ctx.world;
  for (const id of w.query('Npc')) {
    const n = w.get(id, 'Npc')!;
    if (!n.squad || n.until === undefined || n.until > ctx.tick) continue;
    const pos = w.get(id, 'Position');
    if (!pos || !w.isActiveDistrict(pos.district) || !isAliveActor(w, id)) w.destroy(id);
    else n.until = ctx.tick + 60;
  }
}

export function installDispatch(k: Kernel): void {
  k.install('dispatch', () => {
    k.addSystem({ name: 'dispatch.orders', stage: 'post', run: processOrders });
    k.addSystem({ name: 'dispatch.hunters', stage: 'post', every: 30, run: huntSystem });
    k.addSystem({ name: 'dispatch.upkeep', stage: 'post', every: 60, run: squadUpkeep });
  });
}
