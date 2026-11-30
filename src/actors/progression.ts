/** Merit, promotion along career tracks, clearance, and augmentation trees. */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { applyModifiers } from './stats.ts';
import { applyOverlay } from './chargen.ts';
import { addTrait } from '../parascience/biology.ts';
import { allFactions } from './factions.ts';

export function awardMerit(ctx: Ctx, id: EntityId, amount: number, reason: string): void {
  const w = ctx.world;
  const career = w.get(id, 'Career');
  if (!career || amount === 0) return;
  career.merit = Math.max(0, Math.round((career.merit + amount) * 10) / 10);
  ctx.emit({ type: 'merit-awarded', entity: id, amount, reason });
  checkPromotion(ctx, id);
}

export function checkPromotion(ctx: Ctx, id: EntityId): void {
  const w = ctx.world;
  const career = w.get(id, 'Career');
  const aff = w.get(id, 'Affiliation');
  const track = career ? ctx.content.get('careers', career.track) : undefined;
  if (!career || !track || !aff) return;
  // Class-D never promote by merit alone; the Foundation does not promote prisoners.
  if (track.id === 'foundation' && career.rankIndex === 0) return;
  while (career.rankIndex + 1 < track.ranks.length && career.merit >= track.ranks[career.rankIndex + 1].merit) {
    career.rankIndex++;
    const rank = track.ranks[career.rankIndex];
    career.title = rank.name;
    if (track.id === 'foundation') aff.clearance = Math.max(aff.clearance, rank.clearance);
    const m = aff.memberships.find((x) => x.faction === track.faction);
    if (m) m.rank = career.rankIndex;
    const name = w.get(id, 'Name');
    if (name) name.title = rank.name;
    ctx.emit({ type: 'promoted', entity: id, rank: rank.name, clearance: aff.clearance });
    ctx.log(`Promotion: you are now ${rank.name}${track.id === 'foundation' ? ` (Clearance ${aff.clearance})` : ''}.`, 'good');
  }
}

export function canInstall(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, augId: string): string | null {
  const a = content.get('augments', augId);
  if (!a) return `Unknown augment '${augId}'.`;
  const installed = world.get(id, 'Augments')?.installed ?? [];
  if (installed.includes(a.id)) return `${a.name} is already installed.`;
  for (const p of a.prereqs ?? []) if (!installed.includes(p)) return `${a.name} requires ${content.get('augments', p)?.name ?? p}.`;
  for (const x of a.incompatibleWith ?? []) if (installed.includes(x)) return `${a.name} is incompatible with ${content.get('augments', x)?.name ?? x}.`;
  const actor = world.get(id, 'Actor');
  if (a.requires?.species && !a.requires.species.includes(actor?.species ?? '')) return `${a.name} is incompatible with your physiology.`;
  if (a.requires?.overlays && !a.requires.overlays.some((o) => actor?.overlays.includes(o))) return `${a.name} requires a specific anomalous nature.`;
  if (a.requires?.faction && !a.requires.faction.some((f) => allFactions(world, id).includes(f))) return `${a.name} is only available to ${a.requires.faction.join('/')} members.`;
  if (a.requires?.location) {
    const d = world.get(id, 'Position')?.district;
    if (!d || !a.requires.location.includes(d)) return `${a.name} must be installed at ${a.requires.location.join(' or ')}.`;
  }
  if ((a.cost.cash ?? 0) > (world.get(id, 'Wallet')?.cash ?? 0)) return `${a.name} costs $${a.cost.cash}.`;
  if ((a.cost.merit ?? 0) > (world.get(id, 'Career')?.merit ?? 0)) return `${a.name} requires ${a.cost.merit} merit.`;
  if ((a.cost.eve ?? 0) > (world.get(id, 'Thauma')?.eve ?? 0)) return `${a.name} requires ${a.cost.eve} EVE.`;
  return null;
}

/** Install an augment: pay, apply modifiers, grant abilities/traits, and possibly an overlay. */
export function installAugment(ctx: Ctx, id: EntityId, augId: string): string | null {
  const w = ctx.world;
  const err = canInstall(w, ctx.content, id, augId);
  if (err) return err;
  const a = ctx.content.must('augments', augId);
  const wallet = w.get(id, 'Wallet');
  if (wallet && a.cost.cash) wallet.cash -= a.cost.cash;
  const t = w.get(id, 'Thauma');
  if (t && a.cost.eve) t.eve -= a.cost.eve;
  const aug = w.get(id, 'Augments') ?? w.add(id, 'Augments', { installed: [] });
  aug.installed.push(a.id);
  applyModifiers(w, id, a.modifiers);
  const ab = w.get(id, 'Abilities') ?? w.add(id, 'Abilities', { list: [], cooldowns: {} });
  for (const g of a.grantsAbilities ?? []) {
    if (g.startsWith('trait:')) addTrait(w, id, g.slice(6));
    else if (!ab.list.includes(g)) ab.list.push(g);
  }
  ctx.emit({ type: 'augment-installed', entity: id, augment: a.id });
  if (a.grantsOverlayAt) {
    const sameTree = aug.installed.filter((x) => ctx.content.get('augments', x)?.grantsOverlayAt?.overlay === a.grantsOverlayAt!.overlay).length;
    const actor = w.get(id, 'Actor');
    if (sameTree >= a.grantsOverlayAt.count && actor && !actor.overlays.includes(a.grantsOverlayAt.overlay)) {
      applyOverlay(w, ctx.content, id, a.grantsOverlayAt.overlay);
      const o = ctx.content.get('threatTypes', a.grantsOverlayAt.overlay);
      ctx.log(`Your transformation is complete: the GOC would now classify you as ${o?.name} (${o?.designation}).`, 'warn');
      ctx.emit({ type: 'overlay-acquired', entity: id, overlay: a.grantsOverlayAt.overlay });
    }
  }
  ctx.log(`Installed ${a.name}.`, 'good');
  return null;
}

/** Grant an overlay outside the augment trees (exposure, death continuity, apotheosis). */
export function acquireOverlay(ctx: Ctx, id: EntityId, overlay: string, reason: string): void {
  const actor = ctx.world.get(id, 'Actor');
  if (!actor || actor.overlays.includes(overlay)) return;
  applyOverlay(ctx.world, ctx.content, id, overlay);
  ctx.emit({ type: 'overlay-acquired', entity: id, overlay, reason });
}

export function clearanceOf(world: ReadonlyWorld, id: EntityId): number {
  return world.get(id, 'Affiliation')?.clearance ?? 0;
}

export function setClearance(world: World, id: EntityId, level: number): void {
  const aff = world.get(id, 'Affiliation');
  if (aff) aff.clearance = Math.max(0, Math.min(6, level));
}
