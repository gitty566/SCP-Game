/**
 * Para-economy & actuarial risk market. Covers vendors, daily MC&D auction
 * lots, Ambrose Restaurants meals, Goldbaker-Reinz insurance, paratech
 * crafting at stations, and the SCP-914 refinery.
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { EntityId, MapFeature } from '../core/components.ts';
import { chebyshev } from '../core/grid.ts';
import { Rng } from '../core/rng.ts';
import { absoluteDay } from '../core/time.ts';
import { addItem, removeItem, useItem } from '../actors/inventory.ts';
import { adjustReputation } from '../actors/factions.ts';
import { addStatus, heal } from '../parascience/biology.ts';

export type Setting = 'rough' | 'coarse' | '1:1' | 'fine' | 'very fine';
export const SETTINGS: Setting[] = ['rough', 'coarse', '1:1', 'fine', 'very fine'];

export function featuresNearActor(world: ReadonlyWorld, actor: EntityId, kinds: string[], radius = 1): MapFeature[] {
  const p = world.get(actor, 'Position');
  const map = p ? world.res('maps')[p.district] : undefined;
  if (!p || !map) return [];
  return map.features.filter((f) => kinds.includes(f.kind) && chebyshev(f.x, f.y, p.x, p.y) <= radius);
}

export function itemPrice(content: ContentRegistry, itemId: string, markup = 1): number {
  return Math.max(1, Math.round((content.get('items', itemId)?.value ?? 1) * markup));
}

export interface Listing { title: string; kind: string; entries: Array<{ id: string; name: string; price: number; note?: string }> }

/** Auction lots for a district and day, generated deterministically and cached until the day changes. */
export function auctionLots(ctx: Ctx, district: string): Array<{ item: string; price: number; sold: boolean }> {
  const w = ctx.world;
  const eco = w.res('economy');
  const day = absoluteDay(ctx.tick);
  if (eco.auctionDay !== day) { eco.auctionDay = day; eco.lots = {}; }
  if (!eco.lots[district]) {
    const rng = new Rng(`${w.seed}:auction:${district}:${day}`);
    const pool = ctx.content.list('items').filter((i) => (i.value >= 1500 || i.kind === 'anomalous') && !i.digital);
    const lots: Array<{ item: string; price: number; sold: boolean }> = [];
    for (let i = 0; i < 4 && pool.length; i++) {
      const it = rng.pick(pool);
      lots.push({ item: it.id, price: Math.round(it.value * rng.float(1.2, 1.8)), sold: false });
    }
    eco.lots[district] = lots;
  }
  return eco.lots[district];
}

export function listingFor(ctx: Ctx, actor: EntityId, feature: MapFeature): Listing | null {
  const eco = ctx.content.economy;
  const p = ctx.world.get(actor, 'Position');
  if (!eco || !p) return null;
  switch (feature.kind) {
    case 'shop': {
      const v = eco.vendors.find((x) => x.id === feature.ref);
      if (!v) return null;
      return { title: v.name, kind: 'vendor', entries: v.stock.map((id) => ({ id, name: ctx.content.get('items', id)?.name ?? id, price: itemPrice(ctx.content, id, v.markup) })) };
    }
    case 'auction':
      return { title: 'Marshall, Carter and Dark — private auction', kind: 'auction', entries: auctionLots(ctx, p.district).map((l, i) => ({ id: String(i), name: ctx.content.get('items', l.item)?.name ?? l.item, price: l.price, note: l.sold ? 'SOLD' : undefined })) };
    case 'restaurant':
      return { title: 'Ambrose Restaurant — tasting menu', kind: 'menu', entries: eco.menus.map((m) => ({ id: m.id, name: m.name, price: m.price, note: m.description })) };
    case 'insurer':
      return { title: 'Goldbaker-Reinz — policies', kind: 'insurance', entries: eco.insurance.map((i) => ({ id: i.id, name: i.name, price: i.premium, note: `pays $${i.payout} on ${i.covers.join('/')}` })) };
    case 'workshop':
    case 'altar':
    case 'clinic': {
      const station = feature.kind;
      return { title: `Crafting (${station})`, kind: 'recipes', entries: eco.recipes.filter((r) => r.station === station).map((r) => ({ id: r.id, name: r.name, price: 0, note: `${r.inputs.join(' + ')} → ${r.output} [${r.skill[0]} ${r.skill[1]}]` })) };
    }
    case 'refinery':
      return { title: 'SCP-914 — The Clockworks', kind: 'refinery', entries: SETTINGS.map((s) => ({ id: s, name: s, price: 0 })) };
    default:
      return null;
  }
}

function spend(ctx: Ctx, actor: EntityId, price: number): boolean {
  const wallet = ctx.world.get(actor, 'Wallet');
  if (!wallet || wallet.cash < price) { ctx.log(`You cannot afford that ($${price}).`, 'warn'); return false; }
  wallet.cash -= price;
  return true;
}

export interface BuyData { kind: 'vendor' | 'auction' | 'menu' | 'insurance'; id: string }

export function handleBuy(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { kind, id } = a.data as unknown as BuyData;
  const eco = ctx.content.economy;
  if (!eco) return;
  const p = w.get(a.actor, 'Position');
  if (!p) return;
  if (kind === 'vendor') {
    const f = featuresNearActor(w, a.actor, ['shop'], 2)[0];
    const v = f ? eco.vendors.find((x) => x.id === f.ref) : undefined;
    if (!v || !v.stock.includes(id)) { ctx.log('That is not for sale here.', 'warn'); return; }
    const price = itemPrice(ctx.content, id, v.markup);
    if (!spend(ctx, a.actor, price)) return;
    addItem(w, ctx.content, a.actor, id);
    adjustReputation(w, a.actor, v.faction, 1);
    ctx.log(`Bought ${ctx.content.get('items', id)?.name ?? id} for $${price}.`, 'good');
  } else if (kind === 'auction') {
    if (!featuresNearActor(w, a.actor, ['auction'], 2).length) { ctx.log('No auction here.', 'warn'); return; }
    const lots = auctionLots(ctx, p.district);
    const lot = lots[Number(id)];
    if (!lot || lot.sold) { ctx.log('That lot is gone.', 'warn'); return; }
    if (!spend(ctx, a.actor, lot.price)) return;
    lot.sold = true;
    addItem(w, ctx.content, a.actor, lot.item);
    adjustReputation(w, a.actor, 'mcd', 3);
    ctx.emit({ type: 'auction-won', entity: a.actor, item: lot.item, price: lot.price });
    ctx.log(`Hammer falls: ${ctx.content.get('items', lot.item)?.name} is yours for $${lot.price}.`, 'good');
  } else if (kind === 'menu') {
    if (!featuresNearActor(w, a.actor, ['restaurant'], 2).length) { ctx.log('No restaurant here.', 'warn'); return; }
    const dish = eco.menus.find((m) => m.id === id);
    if (!dish || !spend(ctx, a.actor, dish.price)) return;
    const e = dish.effect;
    if (e.kind === 'heal') heal(w, a.actor, e.amount);
    else if (e.kind === 'buff') addStatus(w, a.actor, { id: 'empowered', until: ctx.tick + (e.duration ?? 240), magnitude: e.amount });
    else if (e.kind === 'crv') addStatus(w, a.actor, { id: 'clarity', until: ctx.tick + (e.duration ?? 240), magnitude: e.amount });
    else if (e.kind === 'eve') { const t = w.get(a.actor, 'Thauma'); if (t) t.eve = Math.min(t.maxEve, t.eve + e.amount); }
    else if (e.kind === 'longevity') { const ac = w.get(a.actor, 'Actor'); if (ac) ac.lifespanYears += e.amount; }
    else if (e.kind === 'cure') { const s = w.get(a.actor, 'Status'); if (s) s.effects = s.effects.filter((x) => !['madness', 'infected', 'compelled', 'sra-nausea'].includes(x.id)); }
    adjustReputation(w, a.actor, 'ambrose-restaurants', 2);
    ctx.log(`${dish.name}: ${dish.description}`, 'good');
  } else if (kind === 'insurance') {
    if (!featuresNearActor(w, a.actor, ['insurer'], 2).length) { ctx.log('No Goldbaker-Reinz office here.', 'warn'); return; }
    const pol = eco.insurance.find((i) => i.id === id);
    if (!pol) return;
    const ecoState = w.res('economy');
    if (ecoState.policies.some((x) => x.id === id && x.holder === a.actor)) { ctx.log('You already hold that policy.', 'warn'); return; }
    if (!spend(ctx, a.actor, pol.premium)) return;
    ecoState.policies.push({ id, holder: a.actor, since: ctx.tick });
    adjustReputation(w, a.actor, 'goldbaker-reinz', 3);
    ctx.log(`Signed: ${pol.name}. The ink is slightly warm.`, 'good');
  }
}

export function handleSell(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const uid = (a.data as { uid: number }).uid;
  const near = featuresNearActor(w, a.actor, ['shop', 'auction'], 2);
  if (!near.length) { ctx.log('Nobody here buys that.', 'warn'); return; }
  const stack = w.get(a.actor, 'Inventory')?.items.find((s) => s.uid === uid);
  if (!stack) return;
  const def = ctx.content.get('items', stack.id);
  const factor = near[0].kind === 'auction' && (def?.kind === 'anomalous' || def?.kind === 'evidence') ? 0.8 : 0.5;
  const price = Math.round((def?.value ?? 1) * factor);
  removeItem(w, a.actor, uid, 1);
  w.get(a.actor, 'Wallet')!.cash += price;
  ctx.log(`Sold ${def?.name ?? stack.id} for $${price}.`, 'good');
}

export function handleCraft(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const rid = (a.data as { recipe: string }).recipe;
  const r = ctx.content.economy?.recipes.find((x) => x.id === rid || x.output === rid);
  if (!r) { ctx.log(`Unknown recipe '${rid}'.`, 'warn'); return; }
  if (!featuresNearActor(w, a.actor, [r.station], 1).length) { ctx.log(`${r.name} needs a ${r.station}.`, 'warn'); return; }
  if ((w.get(a.actor, 'Skills')?.[r.skill[0]] ?? 0) < r.skill[1]) { ctx.log(`${r.name} needs ${r.skill[0]} ${r.skill[1]}.`, 'warn'); return; }
  const inv = w.get(a.actor, 'Inventory');
  if (!inv) return;
  const need = new Map<string, number>();
  for (const i of r.inputs) need.set(i, (need.get(i) ?? 0) + 1);
  for (const [id, n] of need) {
    const have = inv.items.filter((s) => s.id === id).reduce((t, s) => t + s.qty, 0);
    if (have < n) { ctx.log(`Missing ${n - have}× ${ctx.content.get('items', id)?.name ?? id}.`, 'warn'); return; }
  }
  for (const [id, n] of need) {
    let left = n;
    for (const s of inv.items.filter((x) => x.id === id)) {
      const take = Math.min(left, s.qty);
      removeItem(w, a.actor, s.uid, take);
      left -= take;
      if (!left) break;
    }
  }
  addItem(w, ctx.content, a.actor, r.output);
  ctx.emit({ type: 'crafted', entity: a.actor, recipe: r.id });
  ctx.log(`Crafted ${ctx.content.get('items', r.output)?.name ?? r.output}.`, 'good');
}

/** SCP-914: explicit table first, then category rules. */
export function refineOutcome(content: ContentRegistry, itemId: string, setting: Setting, rng: Rng): { output: string | null; note: string } {
  const rule = content.economy?.refinery.find((r) => r.input === itemId && r.setting === setting);
  if (rule) return { output: rule.output, note: rule.note ?? '' };
  const def = content.get('items', itemId);
  const all = content.list('items').filter((i) => !i.digital);
  switch (setting) {
    case 'rough': return { output: 'scrap-metal', note: 'Reduced to components.' };
    case 'coarse': return { output: def?.kind === 'material' ? itemId : 'scrap-metal', note: 'Disassembled.' };
    case '1:1': {
      const same = all.filter((i) => i.kind === def?.kind && i.id !== itemId);
      return { output: same.length ? rng.pick(same).id : itemId, note: 'Something equivalent.' };
    }
    case 'fine': {
      const better = all.filter((i) => i.kind === def?.kind && i.value > (def?.value ?? 0));
      return { output: better.length ? better.sort((a, b) => a.value - b.value)[0].id : itemId, note: 'Refined.' };
    }
    case 'very fine': {
      if (rng.chance(0.4)) return { output: null, note: 'The output booth contains only a fine, warm dust.' };
      const rare = all.filter((i) => i.value > (def?.value ?? 0) * 3 || i.kind === 'anomalous');
      return { output: rare.length ? rng.pick(rare).id : itemId, note: 'The result is... improved.' };
    }
  }
}

export function handleRefine(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { uid, setting } = a.data as { uid: number; setting: Setting };
  if (!SETTINGS.includes(setting)) { ctx.log(`Settings: ${SETTINGS.join(', ')}.`, 'warn'); return; }
  if (!featuresNearActor(w, a.actor, ['refinery'], 1).length) { ctx.log('You need to be at SCP-914.', 'warn'); return; }
  const stack = w.get(a.actor, 'Inventory')?.items.find((s) => s.uid === uid);
  if (!stack) { ctx.log('You do not have that.', 'warn'); return; }
  removeItem(w, a.actor, uid, 1);
  const res = refineOutcome(ctx.content, stack.id, setting, ctx.rng(`914:${a.actor}:${uid}`));
  if (res.output) addItem(w, ctx.content, a.actor, res.output);
  ctx.emit({ type: 'refined', entity: a.actor, input: stack.id, setting, output: res.output });
  ctx.log(`SCP-914 (${setting}): ${ctx.content.get('items', stack.id)?.name} → ${res.output ? ctx.content.get('items', res.output)?.name : 'nothing'}. ${res.note}`, 'lore');
}

/** Goldbaker-Reinz payouts on death and injury. */
function onDeath(ctx: Ctx, entity: EntityId, cause: string): void {
  const w = ctx.world;
  if (!w.hasRes('economy') || !ctx.content.economy) return;
  const eco = w.res('economy');
  const anomalous = /anomal|SCP|seizure|ontolog|memetic|Hume|Scranton|eigen|nuclear/i.test(cause);
  for (const pol of eco.policies.filter((p) => p.holder === entity)) {
    const def = ctx.content.economy.insurance.find((i) => i.id === pol.id);
    if (!def) continue;
    if (def.covers.includes('death') && (!def.covers.includes('anomalous') || anomalous || def.id !== 'gr-anomalous')) {
      const wallet = w.get(entity, 'Wallet');
      if (wallet) wallet.cash += def.payout;
      ctx.emit({ type: 'insurance-payout', entity, policy: def.id, amount: def.payout });
      if (w.has(entity, 'Player')) ctx.log(`Goldbaker-Reinz honours ${def.name}: $${def.payout} to your estate.`, 'info');
      pol.lastPayoutDay = -1;
    }
  }
  eco.policies = eco.policies.filter((p) => !(p.holder === entity && p.lastPayoutDay === -1));
}

function onDamaged(ctx: Ctx, entity: EntityId): void {
  const w = ctx.world;
  if (!w.hasRes('economy') || !ctx.content.economy) return;
  const h = w.get(entity, 'Health');
  if (!h || h.dead || h.hp > h.maxHp * 0.25) return;
  const day = absoluteDay(ctx.tick);
  for (const pol of w.res('economy').policies.filter((p) => p.holder === entity)) {
    const def = ctx.content.economy.insurance.find((i) => i.id === pol.id);
    if (!def?.covers.includes('injury') || pol.lastPayoutDay === day) continue;
    pol.lastPayoutDay = day;
    const wallet = w.get(entity, 'Wallet');
    if (wallet) wallet.cash += def.payout;
    if (w.has(entity, 'Player')) ctx.log(`Goldbaker-Reinz injury rider pays $${def.payout}.`, 'info');
  }
}

export function installEconomy(k: Kernel): void {
  k.install('economy', () => {
    k.handle('buy', handleBuy);
    k.handle('sell', handleSell);
    k.handle('craft', handleCraft);
    k.handle('refine', handleRefine);
    k.on('death', (ctx, e) => onDeath(ctx, e.entity as EntityId, String(e.cause)));
    k.on('damaged', (ctx, e) => onDamaged(ctx, e.entity as EntityId));
  });
}

export { useItem };
