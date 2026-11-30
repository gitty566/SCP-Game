/** Mundane travel, Ways & Knocks, dream travel and transit. */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import type { WayDef } from '../content/types.ts';
import { chebyshev } from '../core/grid.ts';
import { absoluteDay, formatDuration, timeOfDay } from '../core/time.ts';
import { isAliveActor, hasStatus } from '../parascience/biology.ts';
import { allFactions, adjustWanted } from '../actors/factions.ts';
import { hasAbility } from '../actors/abilities.ts';
import { checkMundaneAccess, enterLocation, travelTicks } from './atlas.ts';

export function wayGateNear(world: ReadonlyWorld, actor: EntityId): { way: string; x: number; y: number } | null {
  const pos = world.get(actor, 'Position');
  if (!pos) return null;
  const map = world.res('maps')[pos.district];
  const f = map?.features.find((ft) => ft.kind === 'way' && chebyshev(ft.x, ft.y, pos.x, pos.y) <= 1);
  return f && f.ref ? { way: f.ref, x: f.x, y: f.y } : null;
}

export function wayDestination(way: WayDef, from: string): string | null {
  if (way.from === from) return way.to;
  if (way.to === from && way.bidirectional) return way.from;
  return null;
}

/** Knock requirements. Fae, Yōkai and other knock-sensitive beings ignore skill and time-of-day gates. */
export function checkKnock(world: ReadonlyWorld, content: ContentRegistry, actor: EntityId, way: WayDef): string | null {
  const req = way.knock.requires;
  if (!req) return null;
  const sense = hasAbility(world, actor, 'knock-sense');
  if (req.eve !== undefined && (world.get(actor, 'Thauma')?.eve ?? 0) < req.eve) return `The Way needs ${req.eve} EVE.`;
  if (req.item && !world.get(actor, 'Inventory')?.items.some((s) => s.id === req.item)) return `You need ${content.get('items', req.item)?.name ?? req.item}.`;
  if (req.skill && !sense && (world.get(actor, 'Skills')?.[req.skill[0]] ?? 0) < req.skill[1]) return `This knock needs ${req.skill[0]} ${req.skill[1]}.`;
  if (req.timeOfDay && !sense && timeOfDay(world.tick) !== req.timeOfDay) return `This Way only opens at ${req.timeOfDay === 'night' ? 'night' : 'day'}.`;
  if (req.species && !req.species.includes(world.get(actor, 'Actor')?.species ?? '')) return 'The Way does not recognise your kind.';
  if (req.overlays && !req.overlays.some((o) => world.get(actor, 'Actor')?.overlays.includes(o))) return 'You lack the nature this Way demands.';
  if (req.faction && !req.faction.some((f) => allFactions(world, actor).includes(f))) return `Only ${req.faction.join('/')} may pass.`;
  if (req.dayInterval && absoluteDay(world.tick) % req.dayInterval !== 0) return `This Way opens one day in ${req.dayInterval}.`;
  return null;
}

function beginTransit(ctx: Ctx, actor: EntityId, from: string, to: string, via: string, ticks: number): void {
  const w = ctx.world;
  w.remove(actor, 'Position');
  w.add(actor, 'Transit', { from, to, via, arrivesAt: ctx.tick + Math.max(1, ticks) });
  if (w.has(actor, 'Player')) w.setActiveDistricts([]);
  ctx.emit({ type: 'departed', entity: actor, from, to, via });
}

export interface TravelData { to: string; infiltrate?: boolean }

export function handleTravel(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { to, infiltrate } = a.data as unknown as TravelData;
  const pos = w.get(a.actor, 'Position');
  const say = (t: string, k: 'warn' | 'info' = 'warn') => { if (w.has(a.actor, 'Player')) ctx.log(t, k); };
  if (!pos || !isAliveActor(w, a.actor)) return;
  if (hasStatus(w, a.actor, 'decontaminating') || hasStatus(w, a.actor, 'bound')) { say('You cannot leave right now.'); return; }
  const from = ctx.content.get('locations', pos.district);
  const dest = ctx.content.get('locations', to);
  if (!from || !dest) { say(`Unknown destination '${to}'.`); return; }
  if (dest.id === from.id) { say('You are already here.'); return; }
  const map = w.res('maps')[pos.district];
  if (from.template === 'facility' && map && !map.features.some((f) => f.kind === 'exit' && chebyshev(f.x, f.y, pos.x, pos.y) <= 1)) {
    say('You must reach the facility exit (>) first.');
    return;
  }
  if (!['baseline', 'nexus', 'freeport'].includes(from.layer) || from.access === 'way-only' && !map?.features.some((f) => f.kind === 'exit')) {
    say(`There is no road out of ${from.name}. Use a Way.`);
    return;
  }
  const access = checkMundaneAccess(w, ctx.content, a.actor, dest, { infiltrate });
  if ('error' in access) { say(access.error); return; }
  // Class-D walking out of a Foundation facility have escaped.
  const career = w.get(a.actor, 'Career');
  if (from.control === 'foundation' && career && ctx.content.get('occupations', career.occupation)?.category === 'class-d') {
    adjustWanted(w, a.actor, 'foundation', 60);
    say('You walk out past the last checkpoint. The Foundation will notice.');
  }
  const ticks = travelTicks(from, dest);
  beginTransit(ctx, a.actor, from.id, dest.id, access.mode === 'infiltrate' ? 'infiltrate' : 'mundane', ticks);
  say(`You set out for ${dest.name} (≈ ${formatDuration(ticks)}).`, 'info');
}

export function handleKnock(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const pos = w.get(a.actor, 'Position');
  const say = (t: string, k: 'warn' | 'info' | 'lore' = 'warn') => { if (w.has(a.actor, 'Player')) ctx.log(t, k); };
  if (!pos || !isAliveActor(w, a.actor)) return;
  const gate = wayGateNear(w, a.actor);
  if (!gate) { say('There is no Way here to knock on.'); return; }
  const way = ctx.content.get('ways', gate.way);
  if (!way) { say('The Way has closed.'); return; }
  const dest = wayDestination(way, pos.district);
  if (!dest) { say('This Way only runs the other direction.'); return; }
  const err = checkKnock(w, ctx.content, a.actor, way);
  if (err) { say(`${way.knock.description} — ${err}`); return; }
  const eve = way.knock.requires?.eve;
  const t = w.get(a.actor, 'Thauma');
  if (eve && t) t.eve = Math.round((t.eve - eve) * 100) / 100;
  say(`${way.knock.description} The Way opens.`, 'lore');
  beginTransit(ctx, a.actor, pos.district, dest, way.id, way.travelTicks);
}

export function arrivals(ctx: Ctx): void {
  const w = ctx.world;
  for (const id of w.query('Transit')) {
    const t = w.get(id, 'Transit')!;
    if (t.arrivesAt > ctx.tick) continue;
    w.remove(id, 'Transit');
    const via = t.via;
    enterLocation(ctx, id, t.to, via !== 'mundane' && via !== 'infiltrate' && via !== 'dream' ? { way: via } : {});
    if (via === 'infiltrate') {
      const dest = ctx.content.get('locations', t.to);
      const stealth = w.get(id, 'Skills')?.stealth ?? 0;
      const ok = ctx.rng(`infiltrate:${id}`).chance(0.3 + stealth * 0.08 + (w.has(id, 'Disguise') ? 0.3 : 0));
      if (!ok && dest && dest.control !== 'none') {
        adjustWanted(w, id, dest.control, 60);
        if (w.has(id, 'Player')) ctx.log(`Infiltration detected! ${dest.name} security is coming for you.`, 'bad');
        ctx.emit({ type: 'intruder', entity: id, location: t.to });
      } else if (w.has(id, 'Player')) {
        ctx.log('You slip inside unnoticed.', 'good');
      }
    }
    ctx.emit({ type: 'arrived', entity: id, location: t.to, via });
  }
}

export function startDreamwalk(ctx: Ctx, actor: EntityId, to = 'annwn'): void {
  const pos = ctx.world.get(actor, 'Position');
  if (!pos) return;
  ctx.log('You lie down, and dream the trigger.', 'lore');
  beginTransit(ctx, actor, pos.district, to, 'dream', 60);
}
