/**
 * Synthetic amnestics (A–I) and mnestics (W–Z).
 *
 * Doses are scheduled into the target's Pharma component with a route-
 * dependent onset, then applied to the Episodic Memory Graph by the
 * metabolism system. Combining an active amnestic with an active mnestic
 * produces severe neurotoxicity. Class Z guarantees retention and schedules
 * a fatal seizure within hours.
 */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { Dose, EntityId, Pharma } from '../core/components.ts';
import type { DrugDef, Route } from '../content/types.ts';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '../core/time.ts';
import { chebyshev } from '../core/grid.ts';
import { forget } from './memory.ts';
import { addStatus, damage, hasTrait, kill } from './biology.ts';

export const ROUTE_ONSET: Record<Route, number> = { iv: 1, inhalant: 5, oral: 30 };
/** How long an amnestic counts as "active" for interaction checks. */
const AMNESTIC_ACTIVE_WINDOW = 6 * TICKS_PER_HOUR;
const MNESTIC_DURATION = 12 * TICKS_PER_HOUR;

export interface AdministerRequest {
  by: EntityId;
  target: EntityId;
  drug: string;
  mg?: number;
  route?: Route;
  /** Subject/tag to target (Class A reconsolidation, Class C excision) or persona (Class F). */
  subject?: string;
}

export function ensurePharma(world: World, id: EntityId): Pharma {
  return world.get(id, 'Pharma') ?? world.add(id, 'Pharma', { doses: [], toxicity: 0, seizureAt: null });
}

export function activeDoses(world: ReadonlyWorld, id: EntityId, kind: 'amnestic' | 'mnestic', drugs: (id: string) => DrugDef | undefined): Dose[] {
  const p = world.get(id, 'Pharma');
  if (!p) return [];
  return p.doses.filter((d) => d.appliedAt !== null && d.expiresAt > world.tick && drugs(d.drug)?.kind === kind);
}

/** Schedule a dose. Returns an error message or null. */
export function administer(ctx: Ctx, req: AdministerRequest): string | null {
  const drug = ctx.content.get('drugs', req.drug);
  if (!drug) return `Unknown compound '${req.drug}'.`;
  if (!ctx.world.has(req.target, 'Memory') && !ctx.world.has(req.target, 'Cognition')) return 'The target has no memory to act upon.';
  if (hasTrait(ctx.world, req.target, 'digital')) return 'Chemical compounds cannot reach a digital mind.';
  const route = req.route ?? 'oral';
  const mg = req.mg ?? drug.standardDose;
  if (!(mg > 0)) return 'Dose must be positive.';
  const p = ensurePharma(ctx.world, req.target);
  const onsetAt = ctx.tick + ROUTE_ONSET[route];
  p.doses.push({ drug: drug.id, mg, route, onsetAt, appliedAt: null, expiresAt: onsetAt + 1, target: req.subject, by: req.by });
  if (route === 'oral' && ctx.world.hasRes('config') && req.target === ctx.world.res('config').playerId) ctx.log('It tastes of batteries and peppermint.', 'lore');
  ctx.emit({ type: 'dosed', by: req.by, target: req.target, drug: drug.id, mg, route });
  return null;
}

function efficacy(ctx: Ctx, target: EntityId): number {
  const actor = ctx.world.get(target, 'Actor');
  const species = actor ? ctx.content.get('species', actor.species) : undefined;
  const compat = species?.amnesticCompatibility ?? 1;
  const mnestic = ctx.world.get(target, 'Cognition')?.mnestic ?? 0;
  return Math.max(0, Math.min(1, compat * (1 - 0.3 * mnestic)));
}

function hasSiteHardware(world: ReadonlyWorld, dose: Dose, target: EntityId): boolean {
  if (dose.by !== undefined) {
    const inv = world.get(dose.by, 'Inventory');
    if (inv?.items.some((s) => s.id === 'mobile-amnestic-clinic')) return true;
  }
  const p = world.get(target, 'Position');
  if (!p || !world.hasRes('maps')) return false;
  const map = world.res('maps')[p.district];
  return !!map && map.features.some((f) => f.kind === 'clinic' && chebyshev(f.x, f.y, p.x, p.y) <= 4);
}

function applyDose(ctx: Ctx, id: EntityId, dose: Dose, drug: DrugDef, drugs: (id: string) => DrugDef | undefined): void {
  const w = ctx.world;
  const p = w.get(id, 'Pharma')!;
  const m = w.get(id, 'Memory');
  const c = w.get(id, 'Cognition');
  const rng = ctx.rng(`dose:${id}:${dose.drug}:${dose.onsetAt}`);
  const scale = dose.mg / drug.standardDose;
  const now = ctx.tick;
  dose.appliedAt = now;

  // Interaction check before applying: amnestic + mnestic ⇒ neurotoxicity.
  const other = activeDoses(w, id, drug.kind === 'amnestic' ? 'mnestic' : 'amnestic', drugs).filter((d) => d !== dose);
  if (other.length) {
    p.toxicity += 35 * Math.max(1, scale);
    ctx.log('Amnestic and mnestic compounds collide: severe neurotoxic reaction.', 'bad');
    ctx.emit({ type: 'neurotoxicity', entity: id, toxicity: p.toxicity });
    damage(ctx, id, 10 + p.toxicity / 5, { type: 'neurological', cause: 'amnestic–mnestic neurotoxicity' });
    if (p.toxicity >= 100) kill(ctx, id, 'amnestic–mnestic neurotoxicity');
  }

  const eff = efficacy(ctx, id);
  switch (drug.effect) {
    case 'general-retrograde': {
      dose.expiresAt = now + AMNESTIC_ACTIVE_WINDOW;
      const window = 6 * TICKS_PER_HOUR * scale;
      let n = forget(w, id, (e) => e.tick >= now - window, eff, rng);
      if (dose.target) n += forget(w, id, (e) => e.subject === dose.target || e.tags.includes(dose.target!), eff * 0.6, rng);
      ctx.emit({ type: 'amnesticized', entity: id, drug: drug.id, erased: n });
      break;
    }
    case 'regressive-retrograde': {
      dose.expiresAt = now + AMNESTIC_ACTIVE_WINDOW;
      const window = (dose.mg / (drug.mgPerDay ?? 75)) * TICKS_PER_DAY;
      const n = forget(w, id, (e) => e.tick >= now - window, eff, rng);
      ctx.emit({ type: 'amnesticized', entity: id, drug: drug.id, erased: n });
      break;
    }
    case 'targeted-retrograde': {
      dose.expiresAt = now + AMNESTIC_ACTIVE_WINDOW;
      if (!hasSiteHardware(w, dose, id)) {
        ctx.log('Class-C excision failed: it requires Site hardware or a mobile amnestic clinic.', 'warn');
        ctx.emit({ type: 'amnestic-failed', entity: id, drug: drug.id, reason: 'hardware' });
        break;
      }
      const subject = dose.target ?? 'anomalous';
      const n = forget(w, id, (e) => e.subject === subject || e.tags.includes(subject), eff, rng);
      ctx.emit({ type: 'amnesticized', entity: id, drug: drug.id, erased: n });
      break;
    }
    case 'progressive-retrograde': {
      dose.expiresAt = now + AMNESTIC_ACTIVE_WINDOW;
      if (m) {
        const explicit = m.episodes.filter((e) => !e.implicit).sort((a, b) => a.tick - b.tick || a.id - b.id);
        const count = Math.ceil(explicit.length * Math.min(1, 0.4 * scale) * eff);
        const doomed = new Set(explicit.slice(0, count).map((e) => e.id));
        m.episodes = m.episodes.filter((e) => !doomed.has(e.id));
        ctx.emit({ type: 'amnesticized', entity: id, drug: drug.id, erased: count });
      }
      if (rng.chance(drug.sideEffectChance ?? 0.35)) {
        const stats = w.get(id, 'Stats');
        if (stats) stats.int = Math.max(1, stats.int - 1);
        if (c) c.crv = Math.max(0, c.crv - 5);
        damage(ctx, id, 5, { type: 'neurological', cause: 'Class-D progressive retrograde side effects' });
        ctx.log('Class-D side effects: lasting neurological damage.', 'bad');
      }
      break;
    }
    case 'ennui': {
      const until = now + Math.round(3 * TICKS_PER_DAY * scale * Math.max(0.2, eff));
      dose.expiresAt = until;
      if (c) c.complacentUntil = Math.max(c.complacentUntil, until);
      if (m) for (const e of m.episodes) if (e.anomalous && rng.chance(eff)) e.anomalous = false;
      ctx.emit({ type: 'ennui', entity: id, until });
      break;
    }
    case 'fugue': {
      dose.expiresAt = now + AMNESTIC_ACTIVE_WINDOW;
      if (m && rng.chance(Math.max(0.05, eff))) {
        m.episodes = m.episodes.filter((e) => e.implicit);
        m.fugue = true;
        if (dose.target) {
          m.persona = dose.target;
          m.identity = dose.target;
          const name = w.get(id, 'Name');
          if (name) name.name = dose.target;
        } else {
          m.identity = 'unknown';
        }
        ctx.emit({ type: 'fugue', entity: id, persona: dose.target ?? null });
      }
      break;
    }
    case 'gaslighting': {
      dose.expiresAt = now + AMNESTIC_ACTIVE_WINDOW;
      if (m) for (const e of m.episodes) {
        if ((dose.target ? e.subject === dose.target || e.tags.includes(dose.target) : e.anomalous) && rng.chance(eff)) e.doubted = true;
      }
      const anomalousTarget = hasTrait(w, id, 'anomalous') || w.has(id, 'Anomaly');
      if (drug.ethicsRestricted && !anomalousTarget) {
        ctx.emit({ type: 'ethics-violation', by: dose.by ?? 0, target: id, violation: `Class-${drug.class} on a non-anomalous subject` });
        ctx.log('Ethics Committee flag: Class-G gaslighting administered to a non-anomalous subject.', 'warn');
      }
      break;
    }
    case 'anterograde': {
      const until = now + Math.round((dose.mg / (drug.mgPerDay ?? 75)) * TICKS_PER_DAY * Math.max(0.2, eff));
      dose.expiresAt = until;
      if (m) m.anterogradeUntil = Math.max(m.anterogradeUntil, until);
      break;
    }
    case 'transient': {
      const until = now + Math.round((dose.mg / (drug.mgPerDay ?? 75)) * TICKS_PER_DAY * Math.max(0.2, eff));
      dose.expiresAt = until;
      if (m) m.recallBlockedUntil = Math.max(m.recallBlockedUntil, until);
      break;
    }
    case 'mnestic': {
      dose.expiresAt = now + Math.round(MNESTIC_DURATION * scale);
      if (c) {
        c.mnestic = Math.max(c.mnestic, drug.mnesticLevel ?? 1);
        c.strain += (drug.strain ?? 10) * scale;
        if (c.strain > 100) damage(ctx, id, Math.ceil((c.strain - 100) / 10), { type: 'neurological', cause: 'mnestic strain' });
      }
      if (m && (drug.mnesticLevel ?? 1) >= 2) m.recallBlockedUntil = Math.min(m.recallBlockedUntil, now);
      if (m) for (const e of m.episodes) if (e.doubted && rng.chance(0.5)) e.doubted = false;
      break;
    }
    case 'mnestic-terminal': {
      dose.expiresAt = now + (drug.fatal?.maxTicks ?? 12 * TICKS_PER_HOUR) + 1;
      if (c) { c.mnestic = 4; c.strain += drug.strain ?? 80; }
      if (m) { m.recallBlockedUntil = now; for (const e of m.episodes) e.doubted = false; }
      const f = drug.fatal ?? { minTicks: 2 * TICKS_PER_HOUR, maxTicks: 12 * TICKS_PER_HOUR };
      const at = now + rng.int(f.minTicks, f.maxTicks);
      p.seizureAt = p.seizureAt === null ? at : Math.min(p.seizureAt, at);
      addStatus(w, id, { id: 'class-z', until: at + 1, magnitude: 1, note: 'Terminal mnestic: perfect recall, fatal seizure pending' });
      ctx.log('Class-Z: every memory snaps into perfect focus. Something in the brain begins counting down.', 'warn');
      break;
    }
  }
  ctx.emit({ type: 'dose-applied', entity: id, drug: drug.id });
}

function metabolism(ctx: Ctx): void {
  const w = ctx.world;
  const drugs = (id: string) => ctx.content.get('drugs', id);
  for (const id of w.query('Pharma')) {
    const p = w.get(id, 'Pharma')!;
    const h = w.get(id, 'Health');
    if (h?.dead) { p.doses = []; p.seizureAt = null; continue; }
    for (const dose of p.doses) {
      if (dose.appliedAt === null && dose.onsetAt <= ctx.tick) {
        const drug = drugs(dose.drug);
        if (drug) applyDose(ctx, id, dose, drug, drugs);
      }
    }
    if (p.seizureAt !== null && p.seizureAt <= ctx.tick) {
      p.seizureAt = null;
      ctx.log('A Class-Z mnestic seizure: total recall, then nothing.', 'bad');
      kill(ctx, id, 'Class-Z mnestic seizure');
    }
    const before = p.doses.length;
    p.doses = p.doses.filter((d) => d.appliedAt === null || d.expiresAt > ctx.tick);
    if (p.doses.length !== before) {
      const c = w.get(id, 'Cognition');
      if (c) {
        let level = 0;
        for (const d of p.doses) if (d.appliedAt !== null) level = Math.max(level, drugs(d.drug)?.kind === 'mnestic' ? (drugs(d.drug)?.mnesticLevel ?? 1) : 0);
        c.mnestic = level;
      }
    }
    if (p.toxicity > 0) p.toxicity = Math.max(0, Math.round((p.toxicity - 0.05) * 100) / 100);
    const c = w.get(id, 'Cognition');
    if (c && c.strain > 0) c.strain = Math.max(0, Math.round((c.strain - 0.02) * 100) / 100);
  }
}

export function installPharmacology(k: Kernel): void {
  k.install('pharmacology', () => {
    k.handle('administer', (ctx: Ctx, a: QueuedAction) => {
      const d = a.data as unknown as Omit<AdministerRequest, 'by'>;
      const err = administer(ctx, { ...d, by: a.actor });
      if (err) ctx.log(err, 'warn');
    });
    k.addSystem({ name: 'pharmacology.metabolism', stage: 'post', run: metabolism });
  });
}
