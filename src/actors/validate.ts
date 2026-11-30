/** Structural validation of an actor: the Phase 3 gate's definition of "valid and playable". */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { ComponentName, EntityId } from '../core/components.ts';
import { knownAbility } from './abilities.ts';
import { canHold } from './inventory.ts';

export const REQUIRED_COMPONENTS: ComponentName[] = [
  'Name', 'Actor', 'Stats', 'Skills', 'Health', 'Hume', 'Cognition', 'Memory', 'Thauma', 'Traits', 'Abilities',
  'Inventory', 'Wallet', 'Affiliation', 'Career', 'VeilProfile', 'Combatant', 'Glyph', 'Status',
];

function finiteDeep(v: unknown, path: string, out: string[]): void {
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(`${path} is not finite`); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => finiteDeep(x, `${path}[${i}]`, out)); return; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) finiteDeep(x, `${path}.${k}`, out);
}

export function validateActor(world: ReadonlyWorld, content: ContentRegistry, id: EntityId): string[] {
  const p: string[] = [];
  for (const c of REQUIRED_COMPONENTS) if (!world.has(id, c)) p.push(`missing ${c}`);
  if (p.length) return p;
  for (const c of REQUIRED_COMPONENTS) finiteDeep(world.get(id, c), c, p);
  const actor = world.get(id, 'Actor')!;
  if (!content.has('species', actor.species)) p.push(`unknown species ${actor.species}`);
  for (const o of actor.overlays) if (!content.has('threatTypes', o)) p.push(`unknown overlay ${o}`);
  if (new Set(actor.overlays).size !== actor.overlays.length) p.push('duplicate overlays');
  const h = world.get(id, 'Health')!;
  if (h.dead || h.hp <= 0 || h.maxHp <= 0 || h.hp > h.maxHp) p.push(`bad health ${h.hp}/${h.maxHp}`);
  const s = world.get(id, 'Stats')!;
  for (const [k, v] of Object.entries(s)) if (v < 1) p.push(`stat ${k} < 1`);
  const hu = world.get(id, 'Hume')!;
  if (hu.hi < 0 || hu.bretons < 0 || hu.bretons > hu.maxBretons) p.push('bad Hume profile');
  const t = world.get(id, 'Thauma')!;
  if (t.eve < 0 || t.eve > t.maxEve) p.push('bad EVE');
  const aff = world.get(id, 'Affiliation')!;
  if (aff.clearance < 0 || aff.clearance > 6) p.push('clearance out of range');
  for (const m of aff.memberships) if (content.list('gois').length && !content.has('gois', m.faction)) p.push(`unknown faction ${m.faction}`);
  const career = world.get(id, 'Career')!;
  const track = content.get('careers', career.track);
  if (!track) p.push(`unknown career track ${career.track}`);
  else if (career.rankIndex < 0 || career.rankIndex >= track.ranks.length) p.push('rank index out of range');
  const inv = world.get(id, 'Inventory')!;
  const uids = new Set<number>();
  for (const st of inv.items) {
    if (!content.has('items', st.id)) p.push(`unknown item ${st.id}`);
    else if (!canHold(world, content, id, st.id)) p.push(`cannot hold ${st.id}`);
    if (uids.has(st.uid)) p.push(`duplicate uid ${st.uid}`);
    uids.add(st.uid);
    if (st.qty < 1) p.push(`empty stack ${st.id}`);
  }
  for (const [slot, uid] of Object.entries(inv.equipped)) {
    const st = inv.items.find((x) => x.uid === uid);
    if (!st) p.push(`equipped ${slot} points at missing uid ${uid}`);
    else if (content.get('items', st.id)?.slot !== slot) p.push(`${st.id} equipped in wrong slot ${slot}`);
  }
  for (const a of world.get(id, 'Abilities')!.list) if (!knownAbility(a)) p.push(`unknown ability ${a}`);
  const digital = world.get(id, 'Traits')!.list.includes('digital');
  if (digital && !world.has(id, 'Digital')) p.push('digital trait without Digital component');
  return p;
}
