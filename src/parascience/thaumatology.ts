/**
 * Thaumatology and the ritual schools.
 *
 * Elan-Vital Energy (EVE) is the actor's working reserve. Casting leaves
 * Aspect Radiation (ARad) in the district, which EVE scanners detect.
 * Everhart Resonators convert electrical charge into EVE. The Laws of
 * Similarity (effigies) and Contagion (hair, blood, worn objects) raise success
 * chance against a linked target. Theurgy draws on Akiva instead of EVE, and
 * Sarkic workings spend flesh (HP).
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import type { RitualDef } from '../content/types.ts';
import { chebyshev } from '../core/grid.ts';
import { addStatus, damage, heal, isAliveActor, statusMagnitude } from './biology.ts';
import { ensureField, getField } from './fields.ts';
import { theurgyPower } from './akiva.ts';
import { witness } from './memory.ts';
import { itemTags } from './items.ts';
import type { ContentRegistry } from '../core/registry.ts';

export const EVERHART_EVE_PER_CHARGE = 2;

export interface LinkBonus { similarity: number; contagion: number }

/** Laws of Similarity & Contagion: linked items in the caster's inventory. */
export function linkBonus(world: ReadonlyWorld, content: ContentRegistry, caster: EntityId, target: EntityId | undefined): LinkBonus {
  const inv = world.get(caster, 'Inventory');
  if (!inv || target === undefined) return { similarity: 0, contagion: 0 };
  let similarity = 0, contagion = 0;
  for (const s of inv.items) {
    if (s.link !== target) continue;
    const tags = itemTags(content, s.id);
    if (tags.includes('effigy')) similarity = 0.15;
    if (tags.includes('contagion')) contagion = 0.25;
  }
  return { similarity, contagion };
}

export function knowsRitual(world: ReadonlyWorld, id: EntityId, r: RitualDef): boolean {
  const ab = world.get(id, 'Abilities');
  return !!ab && (ab.list.includes(`school:${r.school}`) || ab.list.includes(`ritual:${r.id}`));
}

export function castChance(world: ReadonlyWorld, content: ContentRegistry, caster: EntityId, r: RitualDef, target?: EntityId): number {
  const skills = world.get(caster, 'Skills');
  const stats = world.get(caster, 'Stats');
  const skill = r.school === 'theurgy' ? (skills?.theology ?? 0) : r.school === 'thaumaturgy' ? (skills?.thaumaturgy ?? 0) : (skills?.occult ?? 0);
  const link = linkBonus(world, content, caster, target);
  const ward = target !== undefined && target !== caster ? statusMagnitude(world, target, 'ward') / 50 : 0;
  const base = 0.35 + skill * 0.06 + (stats?.int ?? 5) * 0.02 - r.difficulty * 0.05 + link.similarity + link.contagion - ward;
  return Math.max(0.05, Math.min(0.97, base));
}

export interface CastData { ritual: string; target?: EntityId }

function handleCast(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { ritual, target } = a.data as unknown as CastData;
  const r = ctx.content.get('rituals', ritual);
  const pos = w.get(a.actor, 'Position');
  if (!r || !pos || !isAliveActor(w, a.actor)) return;
  if (!knowsRitual(w, a.actor, r)) { ctx.log(`You do not know the ${r.name}.`, 'warn', pos.district); return; }
  const t = w.get(a.actor, 'Thauma');
  const faith = w.get(a.actor, 'Faith');
  const tgt = target ?? a.actor;
  const tp = w.get(tgt, 'Position');
  if (!tp || tp.district !== pos.district || chebyshev(pos.x, pos.y, tp.x, tp.y) > r.range) {
    ctx.log('The target is out of reach of the working.', 'warn', pos.district);
    return;
  }
  if (r.eveCost > 0 && (!t || t.eve < r.eveCost)) { ctx.log(`Not enough EVE (${t?.eve.toFixed(0) ?? 0}/${r.eveCost}).`, 'warn', pos.district); return; }
  if ((r.akivaCost ?? 0) > 0 && (!faith || faith.charge < r.akivaCost!)) { ctx.log('Your faith is not charged enough.', 'warn', pos.district); return; }
  if (t && r.eveCost > 0) t.eve = Math.round((t.eve - r.eveCost) * 100) / 100;
  if (faith && r.akivaCost) faith.charge = Math.round((faith.charge - r.akivaCost) * 100) / 100;
  if (r.hpCost) damage(ctx, a.actor, r.hpCost, { type: 'bleeding', cause: `the price of ${r.name}`, piercing: true });

  const field = ensureField(w, pos.district);
  field.arad = Math.round((field.arad + r.eveCost * 0.4) * 100) / 100;

  const chance = castChance(w, ctx.content, a.actor, r, tgt);
  const ok = ctx.rng(`cast:${a.actor}:${r.id}`).chance(chance);
  ctx.emit({ type: 'ritual', entity: a.actor, ritual: r.id, success: ok, target: tgt });
  witness(ctx, pos.district, pos.x, pos.y, `Saw a ritual: ${r.name}`, ['anomalous', 'thaumic'], { radius: 8, exclude: [a.actor], anomalous: true, subject: `entity:${a.actor}` });
  if (!ok) { ctx.log(`The ${r.name} fizzles (${Math.round(chance * 100)}% chance).`, 'bad', pos.district); return; }

  const power = r.school === 'theurgy' && faith ? r.effect.power * theurgyPower(w, a.actor) : r.effect.power;
  switch (r.effect.kind) {
    case 'heal': ctx.log(`${r.name}: +${heal(w, tgt, power).toFixed(0)} HP.`, 'good', pos.district); break;
    case 'harm': {
      const dealt = damage(ctx, tgt, power, { type: r.school === 'theurgy' ? 'theological' : 'thaumic', source: a.actor, cause: r.name });
      ctx.log(`${r.name} strikes for ${dealt.toFixed(0)}.`, 'combat', pos.district);
      break;
    }
    case 'ward': addStatus(w, tgt, { id: 'ward', until: ctx.tick + 240, magnitude: power, note: r.name }); ctx.log(`${r.name} settles over the target.`, 'good', pos.district); break;
    case 'bind': addStatus(w, tgt, { id: 'bound', until: ctx.tick + Math.round(power), magnitude: 1, note: r.name }); ctx.log(`${r.name}: the target is bound.`, 'good', pos.district); break;
    case 'empower': addStatus(w, tgt, { id: 'empowered', until: ctx.tick + 240, magnitude: power, note: r.name }); ctx.log(`${r.name}: strength floods in.`, 'good', pos.district); break;
    case 'scry':
    case 'detect': {
      const f = getField(w, pos.district);
      ctx.emit({ type: 'scry', entity: a.actor, power });
      ctx.log(`${r.name}: ARad ${f.arad.toFixed(1)}, Akiva ${(f.akiva * 100).toFixed(0)} Ak, fracture ${f.fracture.toFixed(1)} Hm.`, 'lore', pos.district);
      break;
    }
    case 'transfer': {
      const dealt = damage(ctx, tgt, power, { type: 'thaumic', source: a.actor, cause: r.name });
      heal(w, a.actor, dealt);
      ctx.log(`${r.name}: you take ${dealt.toFixed(0)} vitality.`, 'combat', pos.district);
      break;
    }
  }
}

function handleResonate(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const inv = w.get(a.actor, 'Inventory');
  const t = w.get(a.actor, 'Thauma');
  if (!inv || !t) return;
  const res = inv.items.find((s) => itemTags(ctx.content, s.id).includes('everhart') && (s.charges ?? 0) > 0);
  if (!res) { ctx.log('You need a charged Everhart Resonator.', 'warn'); return; }
  const want = Math.ceil((t.maxEve - t.eve) / EVERHART_EVE_PER_CHARGE);
  const use = Math.min(want, res.charges ?? 0, 10);
  if (use <= 0) { ctx.log('Your EVE reserves are already full.', 'info'); return; }
  res.charges = (res.charges ?? 0) - use;
  t.eve = Math.min(t.maxEve, t.eve + use * EVERHART_EVE_PER_CHARGE);
  ctx.log(`The Everhart Resonator hums: ${use} charge → ${use * EVERHART_EVE_PER_CHARGE} EVE.`, 'good');
  ctx.emit({ type: 'resonate', entity: a.actor, charges: use });
}

export function installThaumatology(k: Kernel): void {
  k.install('thaumatology', () => {
    k.handle('cast', handleCast);
    k.handle('resonate', handleResonate);
    k.addSystem({
      name: 'thaumatology.eve-regen',
      stage: 'post',
      every: 5,
      run(ctx) {
        for (const id of ctx.world.query('Thauma')) {
          const t = ctx.world.get(id, 'Thauma')!;
          if (t.eve < t.maxEve) t.eve = Math.min(t.maxEve, Math.round((t.eve + t.regen * 5) * 100) / 100);
        }
      },
    });
  });
}
