/**
 * Project Isorropia cross-testing: pair two anomalies by their parascience
 * vectors and roll against the content rules. Outcomes can mark a pair
 * Hiemal, promote one to Thaumiel, neutralize, amplify, or set off a
 * cascading breach.
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { IsorropiaRule, SCPDef } from '../content/types.ts';
import { chebyshev } from '../core/grid.ts';
import { awardMerit } from '../actors/progression.ts';
import { breach, dominantSignature, ensureRegistry, scpDef } from './anomalies.ts';

const SIGNATURE_VECTOR: Record<string, string> = {
  hume: 'hume', thaumic: 'thaumic', theological: 'theological', memetic: 'memetic', antimemetic: 'antimemetic',
  biological: 'biological', temporal: 'temporal', spatial: 'spatial', narrative: 'narrative', general: 'predatory',
};

export function vectorOf(def: SCPDef): string {
  const tagged = def.tags?.find((t) => t.startsWith('vector:'));
  if (tagged) return tagged.slice(7);
  if (def.behavior.template === 'replicator') return 'replication';
  if (def.behavior.template === 'devourer') return 'consumptive';
  return SIGNATURE_VECTOR[dominantSignature(def)] ?? 'predatory';
}

export function findRule(content: ContentRegistry, va: string, vb: string): IsorropiaRule {
  // Later packs (mods) override earlier rules for the same pair.
  const rules = [...content.isorropia].reverse();
  return rules.find((r) => (r.a === va && r.b === vb) || (r.a === vb && r.b === va))
    ?? rules.find((r) => !(r.a === '*' && r.b === '*') && ((r.a === va && r.b === '*') || (r.a === vb && r.b === '*') || (r.b === va && r.a === '*') || (r.b === vb && r.a === '*')))
    ?? rules.find((r) => r.a === '*' && r.b === '*')
    ?? { a: '*', b: '*', result: 'inert', chance: 1, note: 'No interaction.' };
}

export interface CrossTestResult { a: string; b: string; result: IsorropiaRule['result'] | 'inconclusive'; note: string }

export function crossTest(ctx: Ctx, aId: string, bId: string, by?: number): CrossTestResult {
  const w = ctx.world;
  const a = scpDef(ctx.content, w, aId), b = scpDef(ctx.content, w, bId);
  if (!a || !b || a.id === b.id) return { a: aId, b: bId, result: 'inconclusive', note: 'Invalid pairing.' };
  const rule = findRule(ctx.content, vectorOf(a), vectorOf(b));
  const rng = ctx.rng(`isorropia:${a.id}:${b.id}`);
  const reg = ensureRegistry(w);
  let result: CrossTestResult['result'] = rng.chance(rule.chance) ? rule.result : 'inconclusive';
  switch (result) {
    case 'hiemal': reg.overrides[a.id] = 'hiemal'; reg.overrides[b.id] = 'hiemal'; break;
    case 'thaumiel': {
      const host = rule.a === vectorOf(a) ? b : a;
      reg.overrides[host.id] = 'thaumiel';
      break;
    }
    case 'neutralized': {
      for (const id of w.query('Anomaly')) {
        const an = w.get(id, 'Anomaly')!;
        if (an.scp === b.id) an.status = 'neutralized';
      }
      reg.overrides[b.id] = 'decommissioned';
      break;
    }
    case 'amplified':
      for (const id of w.query('Anomaly')) {
        const an = w.get(id, 'Anomaly')!;
        if (an.scp === a.id || an.scp === b.id) an.integrity = Math.max(0, an.integrity - 40);
      }
      break;
    case 'cascade-breach':
      for (const id of w.query('Anomaly')) {
        const an = w.get(id, 'Anomaly')!;
        if ((an.scp === a.id || an.scp === b.id) && an.status === 'contained') breach(ctx, id, 'Isorropia cross-test cascade');
      }
      break;
    default:
      break;
  }
  reg.tests.push({ a: a.id, b: b.id, result, tick: ctx.tick });
  ctx.emit({ type: 'isorropia-test', a: a.id, b: b.id, result, by: by ?? 0 });
  return { a: a.id, b: b.id, result, note: result === 'inconclusive' ? 'The results were inconclusive. Further testing approved.' : rule.note };
}

function atResearchTerminal(world: ReadonlyWorld, actor: number): boolean {
  const p = world.get(actor, 'Position');
  const map = p ? world.res('maps')[p.district] : undefined;
  return !!p && !!map && map.features.some((f) => f.kind === 'terminal' && (f.ref === 'research' || f.ref === 'admin') && chebyshev(f.x, f.y, p.x, p.y) <= 1);
}

export function handleCrossTest(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { a: aId, b: bId } = a.data as { a: string; b: string };
  if (!atResearchTerminal(w, a.actor)) { ctx.log('Isorropia testing requires a research terminal.', 'warn'); return; }
  if ((w.get(a.actor, 'Affiliation')?.clearance ?? 0) < 3) { ctx.log('Project Isorropia requires Level 3 clearance.', 'warn'); return; }
  const r = crossTest(ctx, aId, bId, a.actor);
  if (r.result === 'inconclusive' && r.note === 'Invalid pairing.') { ctx.log('Choose two different, registered anomalies.', 'warn'); return; }
  awardMerit(ctx, a.actor, 30, 'Project Isorropia test');
  ctx.log(`Project Isorropia — ${r.a.toUpperCase()} × ${r.b.toUpperCase()}: ${r.result.toUpperCase()}. ${r.note}`, r.result === 'cascade-breach' ? 'bad' : 'lore');
}
