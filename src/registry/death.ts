/**
 * Multi-path post-mortem continuity. When the player dies, available paths
 * depend on canon, faction, equipment and world state:
 * ΩK (death has ended), Type Grey reanimation, MTF Omega-0 informational
 * construct, SCP-2000 neural-imprint clone, Corbenic, Eitoth, or a legacy
 * character in the same persistent world.
 */
import type { World } from '../core/ecs.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { addTrait, isAliveActor, revive } from '../parascience/biology.ts';
import { getField } from '../parascience/fields.ts';
import { isTemporallyProtected } from '../parascience/pataphysics.ts';
import { applyOverlay } from '../actors/chargen.ts';
import { addItem, autoEquip } from '../actors/inventory.ts';
import { isMember } from '../actors/factions.ts';
import { enterLocation } from '../atlas/atlas.ts';
import { dropItem } from '../atlas/movement.ts';
import { hasFlag } from '../sandbox/index.ts';

export type DeathPath = 'type-grey' | 'omega-0' | 'scp-2000-clone' | 'corbenic' | 'eitoth' | 'legacy';

export const DEATH_PATH_TEXT: Record<DeathPath, string> = {
  'type-grey': 'Rise again as a Type Grey (reanimated post-mortem).',
  'omega-0': 'Persist as an informational construct, a "saint" of MTF Omega-0 (Ará Orún).',
  'scp-2000-clone': 'Wake in SCP-2000 as a neural-imprint clone.',
  corbenic: 'Wake in Corbenic (SCP-2922-C), beyond the bridge.',
  eitoth: 'Pass to the Ortothan Eitoth.',
  legacy: 'Begin a new life in this same world.',
};

function destroyed(world: World, loc: string): boolean {
  return !!world.res('atlas')[loc]?.destroyed;
}

export function deathOptions(ctx: Ctx, id: EntityId, cause: string): DeathPath[] {
  const w = ctx.world;
  const opts: DeathPath[] = [];
  const pos = w.get(id, 'Position');
  const aff = w.get(id, 'Affiliation');
  const foundation = isMember(w, id, 'foundation') && !aff?.memberships.find((m) => m.faction === 'foundation')?.covert;
  const overlays = w.get(id, 'Actor')?.overlays ?? [];
  const necro = /049|necro|grave|undead/i.test(cause) || w.get(id, 'Abilities')?.list.includes('school:necromancy');
  if (!overlays.includes('grey') && (necro || ctx.rng(`grey:${id}:${ctx.tick}`).chance(0.25))) opts.push('type-grey');
  if (foundation && (aff?.clearance ?? 0) >= 2 && pos && getField(w, pos.district).network && w.get(id, 'Actor')?.species !== 'saint') opts.push('omega-0');
  if (foundation && (aff?.clearance ?? 0) >= 3 && hasFlag(w, 'scp2000Operational') && !destroyed(w, 'yellowstone')) opts.push('scp-2000-clone');
  if (w.res('config').canon.corbenic !== false && ctx.content.has('locations', 'corbenic') && !destroyed(w, 'corbenic')) opts.push('corbenic');
  if (isMember(w, id, 'church-second-hytoth') || /ortoth/i.test(w.get(id, 'Faith')?.deity ?? '')) opts.push('eitoth');
  opts.push('legacy');
  return opts;
}

function onPlayerDeath(ctx: Ctx, id: EntityId, cause: string): void {
  const w = ctx.world;
  const player = w.get(id, 'Player');
  if (!player) return;
  if (hasFlag(w, 'deathEnded')) {
    revive(w, id, 1);
    w.add(id, 'Blocker', {});
    ctx.log('You do not die. Nobody does anymore. The pain stays.', 'bad');
    return;
  }
  player.deaths++;
  const options = deathOptions(ctx, id, cause);
  w.setRes('death', { pending: true, options, cause, tick: ctx.tick });
  ctx.log(`YOU HAVE DIED: ${cause}.`, 'bad');
  ctx.log(`Continue: ${options.map((o) => `"${o}"`).join(', ')}. (use: continue <path>)`, 'system');
  ctx.emit({ type: 'player-died', entity: id, cause, options });
}

function dropEverything(ctx: Ctx, id: EntityId): void {
  const inv = ctx.world.get(id, 'Inventory');
  if (!inv || !ctx.world.get(id, 'Position')) return;
  for (const s of inv.items.slice()) dropItem(ctx, id, s.uid, s.qty);
}

/** Apply a continuation path. Legacy is completed by the game layer (new character). */
export function continueAfterDeath(ctx: Ctx, id: EntityId, path: DeathPath): string | null {
  const w = ctx.world;
  const state = w.res('death');
  if (!state.pending) return 'You are not dead.';
  if (!state.options.includes(path)) return `That path is not open to you. Options: ${state.options.join(', ')}.`;
  state.pending = false;
  const h = w.get(id, 'Health');
  const reviveFull = () => { revive(w, id, h?.maxHp ?? 30); w.add(id, 'Blocker', {}); };
  switch (path) {
    case 'type-grey':
      revive(w, id, Math.round((h?.maxHp ?? 30) * 0.5));
      w.add(id, 'Blocker', {});
      applyOverlay(w, ctx.content, id, 'grey');
      ctx.log('Your heart does not restart. You get up anyway. (You are now Type Grey.)', 'warn');
      break;
    case 'omega-0': {
      dropEverything(ctx, id);
      const a = w.get(id, 'Actor')!;
      a.species = 'saint';
      for (const t of ['digital', 'network-bound', 'iwt', 'post-mortem', 'anomalous']) addTrait(w, id, t);
      w.add(id, 'Digital', { networkOnly: true });
      for (const it of ['aic-subroutine', 'aic-firewall', 'aic-scanner']) addItem(w, ctx.content, id, it);
      autoEquip(w, ctx.content, id);
      const c = w.get(id, 'Cognition');
      if (c) c.crv += 30;
      const g = w.get(id, 'Glyph');
      if (g) { g.char = '&'; g.color = '#ffd76e'; }
      reviveFull();
      ctx.log('Light from a terminal screen. A chorus of the dead welcomes you to Ará Orún. You are a saint now.', 'lore');
      break;
    }
    case 'scp-2000-clone': {
      dropEverything(ctx, id);
      reviveFull();
      if (!isTemporallyProtected(w, id)) for (const ep of w.get(id, 'Memory')?.episodes ?? []) ep.origin = 'implanted';
      addItem(w, ctx.content, id, 'lab-coat');
      autoEquip(w, ctx.content, id);
      enterLocation(ctx, id, 'yellowstone');
      ctx.log('You wake in a vat beneath Yellowstone. Your memories feel like someone else\'s notes about you.', 'lore');
      break;
    }
    case 'corbenic':
      reviveFull();
      applyOverlay(w, ctx.content, id, 'cyan');
      enterLocation(ctx, id, 'corbenic');
      ctx.log('A bridge, a castle, a sky with no sun. Some of the dead wake here. You are one of them.', 'lore');
      break;
    case 'eitoth':
      reviveFull();
      enterLocation(ctx, id, 'eitoth');
      ctx.log('Your blood was given freely. Eitoth receives you.', 'lore');
      break;
    case 'legacy':
      w.remove(id, 'Player');
      ctx.emit({ type: 'legacy', entity: id });
      ctx.log('Your story ends. The world goes on, and so will someone else.', 'system');
      break;
  }
  ctx.emit({ type: 'continued', entity: id, path });
  return null;
}

export function installDeath(k: Kernel): void {
  k.install('death', () => {
    k.on('death', (ctx, e) => {
      const id = e.entity as EntityId;
      if (ctx.world.has(id, 'Player') && !isAliveActor(ctx.world, id)) onPlayerDeath(ctx, id, String(e.cause));
    });
    k.handle('continue', (ctx: Ctx, a: QueuedAction) => {
      const err = continueAfterDeath(ctx, a.actor, (a.data as { path: DeathPath }).path);
      if (err) ctx.log(err, 'warn');
    });
  });
}
