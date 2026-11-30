/**
 * Tactical Theology: Akiva radiation, theurgy, pistiphages, zero-Akiva
 * despair zones and Ortothan bloodletting transfers.
 *
 * Akiva fields are multipliers (1.0 = consensus baseline, read as 100 Ak).
 * Pistiphages feed on belief and drain the field. Below 0.1 the district is a
 * despair zone and morale collapses. Demi-deities (Type Black) radiate Akiva.
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { chebyshev } from '../core/grid.ts';
import { ensureField, getField } from './fields.ts';
import { damage, hasTrait, heal, isAliveActor } from './biology.ts';

export const AKIVA_UNITS = 100;
export const DESPAIR_THRESHOLD = 0.1;

export function akivaReading(world: ReadonlyWorld, district: string): number {
  return Math.round(getField(world, district).akiva * AKIVA_UNITS * 10) / 10;
}

export function theurgyPower(world: ReadonlyWorld, id: EntityId): number {
  const faith = world.get(id, 'Faith');
  const pos = world.get(id, 'Position');
  if (!faith || !pos) return 0;
  const theology = world.get(id, 'Skills')?.theology ?? 0;
  return (faith.devotion / 100) * getField(world, pos.district).akiva * (1 + theology / 10);
}

export interface BloodletData { target: EntityId; amount: number }

/** Ortothan bloodletting: the giver bleeds, the receiver is sustained, Rakmou-leusan is fed. */
function handleBloodlet(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { target, amount } = a.data as unknown as BloodletData;
  const pg = w.get(a.actor, 'Position'), pt = w.get(target, 'Position');
  if (!pg || !pt || !isAliveActor(w, a.actor) || pg.district !== pt.district || chebyshev(pg.x, pg.y, pt.x, pt.y) > 1) {
    ctx.log('Bloodletting requires an adjacent, living recipient.', 'warn');
    return;
  }
  const amt = Math.max(1, Math.min(amount, 30));
  const given = damage(ctx, a.actor, amt, { type: 'bleeding', cause: 'Ortothan bloodletting', piercing: true });
  const healed = heal(w, target, given * 1.5);
  const faith = w.get(target, 'Faith');
  if (faith) faith.charge = Math.round((faith.charge + given * 0.5) * 100) / 100;
  if (w.hasRes('metrics')) {
    const m = w.res('metrics');
    m.rakmouLeusan = Math.round(((m.rakmouLeusan ?? 50) + given * 0.1) * 100) / 100;
  }
  ctx.emit({ type: 'bloodletting', entity: a.actor, target, amount: given });
  ctx.log(`You let ${given.toFixed(0)} blood; the recipient is sustained (+${healed.toFixed(0)} HP).`, 'lore');
}

function handlePray(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const faith = w.get(a.actor, 'Faith');
  const pos = w.get(a.actor, 'Position');
  if (!faith || !pos) { ctx.log('You have no faith to channel.', 'warn'); return; }
  const f = getField(w, pos.district);
  const gain = Math.round(f.akiva * (faith.devotion / 20) * 100) / 100;
  faith.charge = Math.min(100, Math.round((faith.charge + gain) * 100) / 100);
  ctx.log(gain > 0.05 ? `You pray. Faith charge +${gain.toFixed(1)} (Akiva ${(f.akiva * AKIVA_UNITS).toFixed(0)} Ak).` : 'You pray into a silence that does not answer.', gain > 0.05 ? 'good' : 'bad', pos.district);
}

function akivaSystem(ctx: Ctx): void {
  const w = ctx.world;
  for (const id of w.query('Pistiphage', 'Position')) {
    const p = w.get(id, 'Position')!;
    if (!isAliveActor(w, id) && w.has(id, 'Health')) continue;
    const f = ensureField(w, p.district);
    f.akiva = Math.max(0, Math.round((f.akiva - w.get(id, 'Pistiphage')!.rate / 1000) * 1e6) / 1e6);
  }
  for (const id of w.query('Actor', 'Position')) {
    if (!hasTrait(w, id, 'demi-deity') || !isAliveActor(w, id)) continue;
    const p = w.get(id, 'Position')!;
    const f = ensureField(w, p.district);
    f.akiva = Math.min(5, Math.round((f.akiva + 0.002) * 1e6) / 1e6);
  }
  for (const d of w.activeDistricts()) {
    const f = getField(w, d);
    const despair = f.akiva < DESPAIR_THRESHOLD;
    for (const id of w.entitiesIn(d)) {
      const c = w.get(id, 'Cognition');
      if (!c) continue;
      if (despair) c.morale = Math.max(-50, Math.round((c.morale - 0.5) * 100) / 100);
      else if (c.morale < 0) c.morale = Math.min(0, Math.round((c.morale + 0.1) * 100) / 100);
    }
  }
}

export function installAkiva(k: Kernel): void {
  k.install('akiva', () => {
    k.handle('bloodlet', handleBloodlet);
    k.handle('pray', handlePray);
    k.addSystem({ name: 'akiva.fields', stage: 'post', run: akivaSystem });
  });
}
