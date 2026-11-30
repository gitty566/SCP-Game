/**
 * Procedural Anomaly Generator: Trigger × Parascience Vector × Containment
 * Flaw × ACS rating × GoI origin → a schema-valid SCPDef. Generated anomalies
 * are persisted in the registry resource so saves restore them.
 */
import type { World } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { Rng } from '../core/rng.ts';
import type { ACSRating, ContainmentClass, DisruptionClass, RiskClass, SCPDef, SecondaryClass } from '../content/types.ts';
import { chebyshev } from '../core/grid.ts';
import { ensureRegistry, spawnAnomaly } from './anomalies.ts';
import { awardMerit } from '../actors/progression.ts';

const CONTAINMENT: ContainmentClass[] = ['safe', 'safe', 'euclid', 'euclid', 'euclid', 'keter', 'keter', 'esoteric'];
const SECONDARY: SecondaryClass[] = ['thaumiel', 'cernunnos', 'ticonderoga', 'tiamat', 'maksur', 'archon'];
const DISRUPTION: DisruptionClass[] = ['dark', 'vlam', 'vlam', 'keneq', 'keneq', 'ekhi', 'amida'];
const RISK: RiskClass[] = ['notice', 'caution', 'warning', 'warning', 'danger', 'critical'];

export function nextProceduralNumber(world: World, content: ContentRegistry, rng: Rng): number {
  const used = new Set<string>([...content.ids('scps'), ...ensureRegistry(world).procedural.map((p) => p.id)]);
  for (let t = 0; t < 1000; t++) {
    const n = rng.int(5000, 9999);
    if (!used.has(`scp-${n}-omega`)) return n;
  }
  return 10000 + ensureRegistry(world).procedural.length;
}

export function generateAnomaly(world: World, content: ContentRegistry, rng: Rng, home?: string): SCPDef {
  const t = content.procgen;
  if (!t) throw new Error('No procgen tables loaded');
  const trigger = rng.pick(t.triggers);
  const vector = rng.pick(t.vectors);
  const flaw = rng.pick(t.flaws);
  const origin = rng.pick(t.origins);
  const form = rng.pick(t.forms);
  const adj = rng.pick(t.adjectives);
  const n = nextProceduralNumber(world, content, rng);
  const containment = rng.pick(CONTAINMENT);
  const acs: ACSRating = {
    clearance: Math.min(5, 2 + CONTAINMENT.indexOf(containment) % 3 + rng.int(0, 1)),
    containment,
    secondary: containment === 'esoteric' ? rng.pick(SECONDARY) : null,
    disruption: rng.pick(DISRUPTION),
    risk: rng.pick(RISK),
  };
  const noun = form.replace(/^an? /, '');
  const name = `The ${adj} ${noun.charAt(0).toUpperCase()}${noun.slice(1)}`;
  const strength = 30 + rng.int(0, 60);
  const def: SCPDef = {
    id: `scp-${n}-omega`,
    designation: `SCP-${n}-Ω`,
    name,
    series: Math.floor(n / 1000) + 1,
    acs,
    manifestation: vector.manifestation === 'item' ? 'actor' : vector.manifestation,
    behavior: { template: vector.template, params: { driftMult: flaw.driftMult, vector: vector.id, trigger: trigger.id } },
    home,
    glyph: { char: noun.charAt(0).toLowerCase(), color: '#ff7ad9' },
    signature: { [vector.signature]: strength },
    hazards: vector.id === 'memetic' || vector.id === 'thaumic'
      ? [{ kind: vector.id === 'memetic' ? 'infohazard' : 'cognitohazard', channel: 'visual', strength, effect: 'madness', scrambleable: true }]
      : vector.id === 'antimemetic' ? [{ kind: 'antimeme', channel: 'conceptual', strength, effect: 'forget' }] : undefined,
    stats: { hp: 40 + rng.int(0, 80), damage: 5 + rng.int(0, 15), speed: 1 },
    summary: `${form.charAt(0).toUpperCase()}${form.slice(1)} that ${vector.text} ${trigger.text}. It ${origin.text}. ${flaw.text}`,
    procedures: `Contain at ${home ?? 'the nearest secure facility'}. ${flaw.text}`,
    tags: ['procedural', `vector:${vector.id}`, ...(origin.faction ? [`origin:${origin.faction}`] : []), ...(vector.template === 'generic-hostile' ? ['hostile'] : [])],
    flagship: false,
  };
  if (!def.hazards) delete def.hazards;
  return def;
}

/** Register a generated anomaly (persisted) and make it visible to the content registry. */
export function registerProcedural(world: World, content: ContentRegistry, def: SCPDef): void {
  const reg = ensureRegistry(world);
  if (!reg.procedural.some((p) => p.id === def.id)) reg.procedural.push(def);
  content.put('scps', def);
}

/** Re-register persisted procedural anomalies and player Sites after loading a save. */
export function restoreProcedural(world: World, content: ContentRegistry): void {
  const reg = ensureRegistry(world);
  for (const def of reg.procedural) content.put('scps', def);
  for (const site of reg.sites) content.put('locations', site);
}

/** Field discovery: a researcher at a terminal catalogues a new anomaly into this Site. */
export function handleDiscover(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const p = w.get(a.actor, 'Position');
  const map = p ? w.res('maps')[p.district] : undefined;
  if (!p || !map || !map.features.some((f) => f.kind === 'terminal' && chebyshev(f.x, f.y, p.x, p.y) <= 1)) {
    ctx.log('Cataloguing a new anomaly requires a facility terminal.', 'warn');
    return;
  }
  if (!map.zones.some((z) => z.kind === 'cell')) { ctx.log('This facility has no containment cells.', 'warn'); return; }
  const def = generateAnomaly(w, ctx.content, ctx.rng(`discover:${a.actor}`), p.district);
  registerProcedural(w, ctx.content, def);
  const id = spawnAnomaly(ctx, def, p.district, { status: 'contained' });
  ensureRegistry(w).discovered.push(def.id);
  awardMerit(ctx, a.actor, 40, `catalogued ${def.designation}`);
  ctx.emit({ type: 'anomaly-discovered', scp: def.id, entity: id ?? 0 });
  ctx.log(`New anomaly catalogued: ${def.designation} "${def.name}" — ${def.summary}`, 'lore');
}
