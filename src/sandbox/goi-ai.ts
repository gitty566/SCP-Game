/**
 * Strategic Group-of-Interest AI and the diplomacy graph.
 *
 * Every macro tick each operating GoI may run one operation, chosen by its
 * content-defined weights: raid, recruit, leak, coverup, research, ritual,
 * trade or hunt. Raids degrade the containment of hostile-controlled sites
 * and, when the player is present, spawn a squad at the entrance.
 * Operations move world metrics that later feed the K-Class scenarios.
 */
import type { World } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, Kernel } from '../core/kernel.ts';
import type { GoIDef, OpKind } from '../content/types.ts';
import type { Rng } from '../core/rng.ts';
import { relKey, relation } from '../actors/factions.ts';
import { locationState } from '../atlas/atlas.ts';
import { seedIdea } from '../parascience/pataphysics.ts';
import { ensureField } from '../parascience/fields.ts';
import { isOperating } from './era.ts';
import { adjustVeil } from './veil.ts';
import { requestDispatch, spawnSquad, UNIT_BLUEPRINT } from './dispatch.ts';

export function initDiplomacy(world: World, content: ContentRegistry): void {
  const d: Record<string, number> = {};
  for (const g of content.list('gois')) {
    for (const [other, v] of Object.entries(g.relations ?? {})) {
      if (!content.has('gois', other)) continue;
      const k = relKey(g.id, other);
      d[k] = d[k] === undefined ? v : Math.min(d[k], v);
    }
  }
  world.setRes('diplomacy', d);
}

export function shiftRelation(world: World, content: ContentRegistry, a: string, b: string, delta: number): number {
  if (a === b) return 100;
  const d = world.res('diplomacy');
  const k = relKey(a, b);
  const v = Math.max(-100, Math.min(100, (d[k] ?? relation(world, content, a, b)) + delta));
  d[k] = v;
  return v;
}

const RESEARCH_METRIC: Record<string, string> = {
  maxwellism: 'wanProgress',
  'church-broken-god': 'mekhaneReassembly',
  'cogwork-orthodox': 'mekhaneReassembly',
  'sarkic-cults': 'sarkicAscension',
  'the-factory': 'factoryOutput',
  'prometheus-labs': 'paratech',
  'anderson-robotics': 'paratech',
  pentagram: 'paratech',
  'gru-p': 'paratech',
};
const RITUAL_METRIC: Record<string, string> = {
  'children-scarlet-king': 'hkPressure',
  daevites: 'daeviteResurgence',
  'church-second-hytoth': 'rakmouLeusan',
  fifthism: 'fifthistPressure',
  'sarkic-cults': 'sarkicAscension',
};

function bump(world: World, metric: string, amount: number): void {
  const m = world.res('metrics');
  m[metric] = Math.round(((m[metric] ?? 0) + amount) * 100) / 100;
}

function pickRaidTarget(ctx: Ctx, g: GoIDef, rng: Rng): string | null {
  const candidates = ctx.content.list('locations').filter((l) => {
    if (l.protected || l.control === 'none' || l.control === g.id) return false;
    if (!['site', 'area', 'joint-site', 'freeport', 'nexus', 'realm', 'region'].includes(l.kind)) return false;
    if (ctx.world.hasRes('atlas') && ctx.world.res('atlas')[l.id]?.destroyed) return false;
    return relation(ctx.world, ctx.content, g.id, l.control) <= -40;
  });
  return candidates.length ? rng.pick(candidates).id : null;
}

export function runOperation(ctx: Ctx, g: GoIDef, op: OpKind, rng: Rng): void {
  const w = ctx.world;
  const state = w.res('gois')[g.id];
  const s = state.strength;
  state.lastOp = op;
  state.ops++;
  switch (op) {
    case 'raid': {
      const target = pickRaidTarget(ctx, g, rng);
      if (!target) break;
      const loc = ctx.content.must('locations', target);
      const ls = locationState(w, ctx.content, target);
      ls.containment = Math.max(0, ls.containment - rng.int(5, 15) * Math.max(0.3, s / 50));
      ls.alert = Math.min(100, ls.alert + 30);
      ls.lastRaid = ctx.tick;
      shiftRelation(w, ctx.content, g.id, loc.control, -3);
      ctx.emit({ type: 'raid', goi: g.id, location: target });
      if (w.isActiveDistrict(target) && w.res('maps')[target]) {
        spawnSquad(ctx, g.id, target, { hostileTo: [loc.control], size: 3 + Math.floor(s / 40) });
        ctx.log(`ALERT: ${g.name} raiders are breaching ${loc.name}!`, 'bad', target);
      }
      break;
    }
    case 'recruit': state.strength = Math.min(100, s + 1); break;
    case 'leak': adjustVeil(w, -0.3 * Math.max(0.3, s / 30)); w.res('veil').leaks++; seedIdea(w, `leak:${g.id}`, 1); break;
    case 'coverup': adjustVeil(w, 0.4 * Math.max(0.3, s / 50)); break;
    case 'research': bump(w, RESEARCH_METRIC[g.id] ?? `research:${g.id}`, 1); break;
    case 'ritual': {
      bump(w, RITUAL_METRIC[g.id] ?? `ritual:${g.id}`, g.id === 'church-second-hytoth' ? 0.5 : 0.5);
      if (g.hq && w.hasRes('fields')) {
        const f = ensureField(w, g.hq);
        f.akiva = Math.min(5, f.akiva + 0.01);
      }
      seedIdea(w, `faith:${g.id}`, 0.5);
      break;
    }
    case 'trade': state.strength = Math.min(100, s + 0.3); if (w.hasRes('economy')) w.res('economy').treasury += Math.round(s * 10); break;
    case 'hunt': {
      const pid = w.hasRes('config') ? w.res('config').playerId : 0;
      const p = pid ? w.get(pid, 'Position') : undefined;
      const wanted = pid ? (w.get(pid, 'Affiliation')?.wanted[g.id] ?? 0) : 0;
      if (p && wanted >= 30 && UNIT_BLUEPRINT[g.id]) requestDispatch(ctx, g.id, p.district, 'a hunt is called', 'general', pid, 30);
      break;
    }
  }
}

function goiMacro(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('gois')) return;
  for (const g of ctx.content.list('gois').slice().sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (!isOperating(w, g.id)) continue;
    const state = w.res('gois')[g.id];
    const rng = ctx.rng(`goi:${g.id}`);
    if (!rng.chance(0.12 + state.strength / 500)) continue;
    const ops = Object.entries(g.ops).filter(([, wt]) => (wt ?? 0) > 0) as Array<[OpKind, number]>;
    if (!ops.length) continue;
    const [op] = rng.weighted(ops, ([, wt]) => wt);
    runOperation(ctx, g, op, rng);
  }
  // Relations relax slowly toward their content defaults.
  const d = w.res('diplomacy');
  for (const k of Object.keys(d).sort()) {
    const [a, b] = k.split('|');
    const base = ctx.content.get('gois', a)?.relations?.[b] ?? ctx.content.get('gois', b)?.relations?.[a] ?? 0;
    d[k] = Math.round((d[k] + (base - d[k]) * 0.02) * 100) / 100;
  }
}

export function installGoIAI(k: Kernel): void {
  k.install('goi-ai', () => {
    k.addMacro({ name: 'goi.ops', run: (ctx) => goiMacro(ctx) });
  });
}
