/** Inventory, equipment and item use. */
import type { World, ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx } from '../core/kernel.ts';
import type { EntityId, Inventory, ItemStack } from '../core/components.ts';
import type { ItemDef } from '../content/types.ts';
import { addStatus, clearStatus, hasTrait, heal } from '../parascience/biology.ts';
import { administer } from '../parascience/pharmacology.ts';
import type { Route } from '../content/types.ts';

export function ensureInventory(world: World, id: EntityId): Inventory {
  return world.get(id, 'Inventory') ?? world.add(id, 'Inventory', { items: [], equipped: {}, nextUid: 1 });
}

export function canHold(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, itemId: string): boolean {
  const def = content.get('items', itemId);
  if (!def) return false;
  const digital = hasTrait(world, id, 'digital');
  return digital ? !!def.digital || def.kind === 'evidence' : !def.digital;
}

export function addItem(world: World, content: ContentRegistry, id: EntityId, itemId: string, qty = 1, extra: Partial<ItemStack> = {}): ItemStack | null {
  const def = content.get('items', itemId);
  if (!def) return null;
  const inv = ensureInventory(world, id);
  const stackable = (def.kind === 'material' || def.kind === 'consumable') && extra.link === undefined;
  if (stackable) {
    const existing = inv.items.find((s) => s.id === itemId && s.link === undefined);
    if (existing) { existing.qty += qty; return existing; }
  }
  const stack: ItemStack = { uid: inv.nextUid++, id: itemId, qty, ...extra };
  if (def.charges !== undefined && stack.charges === undefined) stack.charges = def.charges;
  inv.items.push(stack);
  return stack;
}

export function findItem(world: ReadonlyWorld, id: EntityId, query: string, content?: ContentRegistry): ItemStack | undefined {
  const inv = world.get(id, 'Inventory');
  if (!inv) return undefined;
  const q = query.toLowerCase().trim();
  const byUid = Number(q);
  if (Number.isInteger(byUid) && byUid > 0) {
    const s = inv.items.find((x) => x.uid === byUid);
    if (s) return s;
  }
  return inv.items.find((s) => s.id === q)
    ?? inv.items.find((s) => s.id.includes(q))
    ?? (content ? inv.items.find((s) => content.get('items', s.id)?.name.toLowerCase().includes(q)) : undefined);
}

export function removeItem(world: World, id: EntityId, uid: number, qty = 1): ItemStack | null {
  const inv = world.get(id, 'Inventory');
  if (!inv) return null;
  const idx = inv.items.findIndex((s) => s.uid === uid);
  if (idx < 0) return null;
  const s = inv.items[idx];
  if (s.qty > qty) { s.qty -= qty; return { ...s, qty }; }
  inv.items.splice(idx, 1);
  for (const [slot, u] of Object.entries(inv.equipped)) if (u === uid) delete inv.equipped[slot];
  return s;
}

export function equippedItem(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, slot: string): { stack: ItemStack; def: ItemDef } | null {
  const inv = world.get(id, 'Inventory');
  const uid = inv?.equipped[slot];
  if (!inv || uid === undefined) return null;
  const stack = inv.items.find((s) => s.uid === uid);
  const def = stack ? content.get('items', stack.id) : undefined;
  return stack && def ? { stack, def } : null;
}

/** Recompute weapon and armour derived values after equipment changes. */
export function refreshEquipment(world: World, content: ContentRegistry, id: EntityId): void {
  const cb = world.get(id, 'Combatant');
  const h = world.get(id, 'Health');
  if (!cb) return;
  const weapon = equippedItem(world, content, id, 'hand');
  const str = world.get(id, 'Stats')?.str ?? 5;
  if (weapon && weapon.def.damage !== undefined) {
    cb.damage = weapon.def.damage;
    cb.damageType = weapon.def.damageType ?? 'melee';
    cb.range = weapon.def.tags?.includes('ranged') ? (weapon.def.tags.includes('short') ? 4 : 10) : 1;
  } else {
    cb.damage = 2 + Math.floor(str / 3);
    cb.damageType = 'melee';
    cb.range = 1;
  }
  let armor = cb.baseArmor;
  for (const slot of ['body', 'head']) {
    const a = equippedItem(world, content, id, slot);
    if (a?.def.armor) armor += a.def.armor;
  }
  if (h) h.armor = armor;
}

export function equip(world: World, content: ContentRegistry, id: EntityId, uid: number): string | null {
  const inv = world.get(id, 'Inventory');
  const stack = inv?.items.find((s) => s.uid === uid);
  if (!inv || !stack) return 'You do not have that.';
  const def = content.get('items', stack.id);
  if (!def?.slot) return `${def?.name ?? stack.id} cannot be equipped.`;
  if (def.slot === 'hand' && hasTrait(world, id, 'no-hands')) return 'You have no hands to hold it with.';
  if (!canHold(world, content, id, stack.id)) return 'That cannot interface with your body.';
  inv.equipped[def.slot] = uid;
  refreshEquipment(world, content, id);
  return null;
}

export function unequip(world: World, content: ContentRegistry, id: EntityId, slot: string): void {
  const inv = world.get(id, 'Inventory');
  if (inv) delete inv.equipped[slot];
  refreshEquipment(world, content, id);
}

/** Auto-equip the first suitable item per slot. */
export function autoEquip(world: World, content: ContentRegistry, id: EntityId): void {
  const inv = world.get(id, 'Inventory');
  if (!inv) return;
  for (const s of inv.items) {
    const def = content.get('items', s.id);
    if (!def?.slot || inv.equipped[def.slot] !== undefined) continue;
    if (def.slot === 'hand' && (def.damage === undefined || hasTrait(world, id, 'no-hands'))) continue;
    if (!canHold(world, content, id, s.id)) continue;
    inv.equipped[def.slot] = s.uid;
  }
  refreshEquipment(world, content, id);
}

export interface UseResult { ok: boolean; message: string }

/** Use a consumable, drug kit or sensor. Drug kits schedule doses via the pharmacology engine. */
export function useItem(ctx: Ctx, user: EntityId, uid: number, opts: { target?: EntityId; mg?: number; route?: Route; subject?: string } = {}): UseResult {
  const w = ctx.world;
  const inv = w.get(user, 'Inventory');
  const stack = inv?.items.find((s) => s.uid === uid);
  if (!stack) return { ok: false, message: 'You do not have that.' };
  const def = ctx.content.get('items', stack.id);
  if (!def) return { ok: false, message: 'Unknown item.' };
  const target = opts.target ?? user;
  if (def.kind === 'drug' && def.drug) {
    if ((stack.charges ?? 1) <= 0) return { ok: false, message: `${def.name} is empty.` };
    const err = administer(ctx, { by: user, target, drug: def.drug, mg: opts.mg, route: opts.route ?? 'iv', subject: opts.subject });
    if (err) return { ok: false, message: err };
    stack.charges = (stack.charges ?? 1) - 1;
    if (stack.charges <= 0) removeItem(w, user, uid, stack.qty);
    return { ok: true, message: `Administered ${def.name}${target !== user ? ' to the target' : ''}.` };
  }
  if (def.kind === 'consumable' || def.effects?.length) {
    const parts: string[] = [];
    for (const e of def.effects ?? []) {
      switch (e.kind) {
        case 'heal': parts.push(`+${heal(w, target, e.amount).toFixed(0)} HP`); break;
        case 'eve': { const t = w.get(target, 'Thauma'); if (t) { t.eve = Math.min(t.maxEve, t.eve + e.amount); parts.push(`+${e.amount} EVE`); } break; }
        case 'crv': addStatus(w, target, { id: 'clarity', until: ctx.tick + (e.duration ?? 240), magnitude: e.amount }); parts.push('clarity'); break;
        case 'cure': {
          for (const s of ['madness', 'compelled', 'infected', 'sra-nausea', 'bound']) clearStatus(w, target, s);
          const p = w.get(target, 'Pharma'); if (p) { p.toxicity = 0; p.seizureAt = null; p.doses = []; }
          heal(w, target, e.amount);
          parts.push('every ailment lifts');
          break;
        }
        case 'longevity': { const a = w.get(target, 'Actor'); if (a) { a.lifespanYears += e.amount; parts.push(`+${e.amount} years of life`); } break; }
        case 'buff': addStatus(w, target, { id: 'empowered', until: ctx.tick + (e.duration ?? 240), magnitude: e.amount }); parts.push('empowered'); break;
        case 'akiva': { const f = w.get(target, 'Faith'); if (f) { f.charge += e.amount; parts.push(`+${e.amount} faith`); } break; }
        case 'bretons': { const h = w.get(target, 'Hume'); if (h) { h.bretons = Math.min(h.maxBretons, h.bretons + e.amount); parts.push(`+${e.amount} Br`); } break; }
        case 'merit': ctx.emit({ type: 'merit', entity: target, amount: e.amount, reason: def.name }); parts.push(`+${e.amount} merit`); break;
      }
    }
    removeItem(w, user, uid, 1);
    ctx.emit({ type: 'item-used', entity: user, item: def.id, target });
    return { ok: true, message: `${def.name}: ${parts.join(', ') || 'nothing happens'}.` };
  }
  ctx.emit({ type: 'item-used', entity: user, item: def.id, target });
  return { ok: true, message: `You use the ${def.name}.` };
}
