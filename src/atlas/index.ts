/** Phase 4 entry point: atlas, facilities, movement and travel. */
import type { Kernel, Ctx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { chebyshev } from '../core/grid.ts';
import { installActors } from '../actors/index.ts';
import { isAliveActor } from '../parascience/biology.ts';
import { handleMove, dropItem, pickUp } from './movement.ts';
import { handleTravel, handleKnock, arrivals, startDreamwalk } from './travel.ts';
import { sealUnits, beginDecon, armWarhead, disarmWarhead, installFacility, unitAt, warheadFeatureNear } from './facility.ts';

function nearTerminal(ctx: Ctx, actor: EntityId): boolean {
  const p = ctx.world.get(actor, 'Position');
  const map = p ? ctx.world.res('maps')[p.district] : undefined;
  return !!p && !!map && map.features.some((f) => f.kind === 'terminal' && chebyshev(f.x, f.y, p.x, p.y) <= 1);
}

function inUnitAtDoor(ctx: Ctx, actor: EntityId): string | undefined {
  const p = ctx.world.get(actor, 'Position');
  const map = p ? ctx.world.res('maps')[p.district] : undefined;
  if (!p || !map) return undefined;
  return unitAt(map, p.x, p.y)?.id;
}

function clearance(ctx: Ctx, actor: EntityId): number {
  return ctx.world.get(actor, 'Affiliation')?.clearance ?? 0;
}

function hackCheck(ctx: Ctx, actor: EntityId, difficulty: number): boolean {
  const w = ctx.world;
  const hasDeck = w.get(actor, 'Inventory')?.items.some((s) => s.id === 'hacking-deck' || s.id === 'aic-subroutine') ?? false;
  const skill = (w.get(actor, 'Skills')?.hacking ?? 0) + (hasDeck ? 2 : 0);
  return skill >= difficulty && ctx.rng(`hack:${actor}`).chance(0.4 + (skill - difficulty) * 0.15);
}

export function installAtlas(k: Kernel): void {
  installActors(k);
  installFacility(k);
  k.install('atlas', () => {
    k.handle('move', handleMove);
    k.handle('travel', handleTravel);
    k.handle('knock', handleKnock);
    k.handle('pickup', (ctx, a) => {
      const got = pickUp(ctx, a.actor);
      if (ctx.world.has(a.actor, 'Player')) ctx.log(got.length ? `Picked up: ${got.join(', ')}.` : 'Nothing here.', got.length ? 'info' : 'warn');
    });
    k.handle('drop', (ctx, a) => {
      const err = dropItem(ctx, a.actor, (a.data as { uid: number }).uid);
      if (err && ctx.world.has(a.actor, 'Player')) ctx.log(err, 'warn');
    });
    k.handle('lockdown', (ctx: Ctx, a: QueuedAction) => {
      const p = ctx.world.get(a.actor, 'Position');
      if (!p || !isAliveActor(ctx.world, a.actor)) return;
      const zone = (a.data as { zone?: string }).zone ?? inUnitAtDoor(ctx, a.actor);
      const authorised = (nearTerminal(ctx, a.actor) && clearance(ctx, a.actor) >= 2) || inUnitAtDoor(ctx, a.actor) !== undefined || hackCheck(ctx, a.actor, 4);
      if (!authorised) { ctx.log('Lockdown requires a terminal and clearance 2 (or a hack), or being inside the Unit.', 'warn'); return; }
      const sealed = sealUnits(ctx, p.district, zone, 'manual lockdown');
      if (!sealed.length) ctx.log('Nothing left to seal.', 'warn');
    });
    k.handle('lift-lockdown', (ctx: Ctx, a: QueuedAction) => {
      const p = ctx.world.get(a.actor, 'Position');
      if (!p) return;
      if (!((nearTerminal(ctx, a.actor) && clearance(ctx, a.actor) >= 3) || hackCheck(ctx, a.actor, 5))) {
        ctx.log('Lifting a lockdown requires a terminal and clearance 3 (or a strong hack).', 'warn');
        return;
      }
      if (!beginDecon(ctx, p.district, (a.data as { zone?: string }).zone).length) ctx.log('No sealed Units here.', 'warn');
    });
    k.handle('warhead-arm', (ctx: Ctx, a: QueuedAction) => {
      const p = ctx.world.get(a.actor, 'Position');
      if (!p) return;
      const map = ctx.world.res('maps')[p.district];
      const remote = (a.data as { remote?: boolean }).remote === true && ctx.world.get(a.actor, 'Abilities')?.list.includes('overwatch');
      if (!remote && !warheadFeatureNear(ctx.world, map, a.actor)) { ctx.log('You must be at the warhead console.', 'warn'); return; }
      if (!remote && clearance(ctx, a.actor) < 4 && !hackCheck(ctx, a.actor, 6)) { ctx.log('Arming requires clearance 4 (or a very good hack).', 'warn'); return; }
      const target = (a.data as { district?: string }).district ?? p.district;
      const err = armWarhead(ctx, target, (a.data as { countdown?: number }).countdown);
      if (err) ctx.log(err, 'warn');
    });
    k.handle('warhead-disarm', (ctx: Ctx, a: QueuedAction) => {
      const p = ctx.world.get(a.actor, 'Position');
      if (!p) return;
      const map = ctx.world.res('maps')[p.district];
      if (!warheadFeatureNear(ctx.world, map, a.actor)) { ctx.log('You must be at the warhead console.', 'warn'); return; }
      if (clearance(ctx, a.actor) < 4 && !hackCheck(ctx, a.actor, 5)) { ctx.log('Disarming requires clearance 4 (or a hack).', 'warn'); return; }
      const err = disarmWarhead(ctx, p.district);
      if (err) ctx.log(err, 'warn');
    });
    k.on('dreamwalk', (ctx, e) => startDreamwalk(ctx, e.entity as EntityId));
    k.addSystem({ name: 'atlas.arrivals', stage: 'post', run: arrivals });
  });
}

export * from './atlas.ts';
export * from './mapgen.ts';
export * from './facility.ts';
export * from './movement.ts';
export * from './travel.ts';
