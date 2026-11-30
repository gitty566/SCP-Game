/** Tile movement with clearance-gated containment doors, containment confinement, decontamination and item piles. */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { isPassable, tileAt, inBounds } from '../core/grid.ts';
import { addStatus, clearStatus, hasStatus, hasTrait, isAliveActor } from '../parascience/biology.ts';
import { addItem, removeItem } from '../actors/inventory.ts';
import { itemTags } from '../parascience/items.ts';
import { checkSelfSeal } from './facility.ts';

export const DECON_STEP_TICKS = 5;

export function canPassSecured(world: ReadonlyWorld, content: ContentRegistry, id: EntityId): boolean {
  if ((world.get(id, 'Affiliation')?.clearance ?? 0) >= 3) return true;
  if (hasTrait(world, id, 'incorporeal')) return true;
  const an = world.get(id, 'Anomaly');
  if (an && an.status !== 'contained') return true;
  const npc = world.get(id, 'Npc');
  if (npc && npc.faction === 'foundation' && (npc.role === 'guard' || npc.role === 'operative' || npc.role === 'overseer')) return true;
  if (npc && (npc.ai === 'squad' || npc.role === 'operative')) return true;
  const inv = world.get(id, 'Inventory');
  return !!inv?.items.some((s) => { const t = itemTags(content, s.id); return t.includes('clearance-3') || t.includes('clearance-4'); });
}

/** Why a step is impossible, or null if allowed. */
export function stepBlocked(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, nx: number, ny: number): string | null {
  const pos = world.get(id, 'Position');
  if (!pos) return 'You are not anywhere.';
  const map = world.res('maps')[pos.district];
  if (!map || !inBounds(map, nx, ny)) return 'The way is blocked.';
  if (hasStatus(world, id, 'bound')) return 'You are bound in place.';
  if (hasStatus(world, id, 'decontaminating')) return 'Decontamination in progress.';
  const an = world.get(id, 'Anomaly');
  if (an?.status === 'contained' || an?.status === 'dormant') {
    const c = an.cell;
    if (!c || nx < c.x || ny < c.y || nx >= c.x + c.w || ny >= c.y + c.h) return 'Contained.';
  }
  const cleared = canPassSecured(world, content, id);
  const opts = { incorporeal: hasTrait(world, id, 'incorporeal'), cleared, ignoreSeals: hasTrait(world, id, 'corroder') };
  if (!isPassable(map, nx, ny, opts)) {
    const t = tileAt(map, nx, ny);
    if (t === 'c') return 'Containment door: clearance 3 or a Level 3 keycard required.';
    if (t === 'X') return 'Sealed blast door. The Unit is locked down.';
    return 'The way is blocked.';
  }
  for (const other of world.at(pos.district, nx, ny)) {
    if (other !== id && world.has(other, 'Blocker') && isAliveActor(world, other)) return 'Someone is in the way.';
  }
  return null;
}

export function handleMove(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { dx, dy } = a.data as { dx: number; dy: number };
  const pos = w.get(a.actor, 'Position');
  if (!pos || !isAliveActor(w, a.actor) && w.has(a.actor, 'Health')) return;
  const nx = pos.x + Math.sign(dx), ny = pos.y + Math.sign(dy);
  const blocked = stepBlocked(w, ctx.content, a.actor, nx, ny);
  if (blocked) {
    if (w.has(a.actor, 'Player')) ctx.log(blocked, 'warn');
    ctx.emit({ type: 'move-blocked', entity: a.actor, reason: blocked });
    return;
  }
  const map = w.res('maps')[pos.district];
  const wasDecon = tileAt(map, pos.x, pos.y) === 'D';
  w.move(a.actor, nx, ny);
  if (tileAt(map, nx, ny) === 'D' && !wasDecon && !hasTrait(w, a.actor, 'incorporeal')) {
    addStatus(w, a.actor, { id: 'decontaminating', until: ctx.tick + DECON_STEP_TICKS, magnitude: 1 });
    if (ctx.rng(`decon:${a.actor}`).chance(0.5)) clearStatus(w, a.actor, 'infected');
    if (w.has(a.actor, 'Player')) ctx.log('Decontamination cycle: hold still.', 'info');
  }
  checkSelfSeal(ctx, a.actor, pos.district, nx, ny);
}

// ------------------------------------------------------------------ item piles
export function pileAt(world: ReadonlyWorld, district: string, x: number, y: number): EntityId | undefined {
  return world.at(district, x, y).find((e) => world.has(e, 'ItemPile'));
}

export function dropItem(ctx: Ctx, actor: EntityId, uid: number, qty?: number): string | null {
  const w = ctx.world;
  const pos = w.get(actor, 'Position');
  if (!pos) return 'You are nowhere.';
  const stack = w.get(actor, 'Inventory')?.items.find((s) => s.uid === uid);
  if (!stack) return 'You do not have that.';
  const removed = removeItem(w, actor, uid, qty ?? stack.qty);
  if (!removed) return 'You do not have that.';
  let pile = pileAt(w, pos.district, pos.x, pos.y);
  if (pile === undefined) {
    pile = w.create();
    w.add(pile, 'ItemPile', { items: [] });
    w.add(pile, 'Glyph', { char: '!', color: '#e0e070', z: 1 });
    w.add(pile, 'Name', { name: 'items' });
    w.move(pile, pos.x, pos.y, pos.district);
  }
  w.get(pile, 'ItemPile')!.items.push({ ...removed });
  return null;
}

export function pickUp(ctx: Ctx, actor: EntityId): string[] {
  const w = ctx.world;
  const pos = w.get(actor, 'Position');
  if (!pos) return [];
  const pile = pileAt(w, pos.district, pos.x, pos.y);
  if (pile === undefined) return [];
  const got: string[] = [];
  const items = w.get(pile, 'ItemPile')!.items;
  const keep: typeof items = [];
  for (const s of items) {
    const def = ctx.content.get('items', s.id);
    const digital = hasTrait(w, actor, 'digital');
    if (!def || (digital && !def.digital) || (!digital && def.digital)) { keep.push(s); continue; }
    addItem(w, ctx.content, actor, s.id, s.qty, { charges: s.charges, link: s.link, note: s.note });
    got.push(`${def.name}${s.qty > 1 ? ` ×${s.qty}` : ''}`);
  }
  const notes = items.filter((s) => !keep.includes(s)).map((s) => s.note).filter((n): n is string => !!n);
  if (keep.length) w.get(pile, 'ItemPile')!.items = keep;
  else w.destroy(pile);
  if (got.length) ctx.emit({ type: 'picked-up', entity: actor, location: pos.district, notes });
  return got;
}
