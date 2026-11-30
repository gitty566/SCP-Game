/**
 * Maps game things to sprite keys: tile glyphs (by district theme, wall
 * neighbours and floor variant), and entities (actors by species and outfit,
 * NPCs by blueprint or MTF, anomalies by SCP id or behaviour template, items
 * by id).
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { EntityId } from '../core/components.ts';
import { cyrb53 } from '../core/rng.ts';
import { TILE_NAMES, THEMED, THEMES, N, E, S, W, type Theme } from './terrain.ts';
import { SPECIES_LOOK, OUTFITS } from './actors.ts';
import { TEMPLATE_SPRITE } from './anomalies.ts';

export function themeOf(template: string): Theme {
  return (THEMES as readonly string[]).includes(template) ? (template as Theme) : 'facility';
}

const isWall = (rows: readonly string[], x: number, y: number) => y < 0 || y >= rows.length || x < 0 || x >= rows[0].length || rows[y][x] === '#';

export function wallMask(rows: readonly string[], x: number, y: number): number {
  return (isWall(rows, x, y - 1) ? N : 0) | (isWall(rows, x + 1, y) ? E : 0) | (isWall(rows, x, y + 1) ? S : 0) | (isWall(rows, x - 1, y) ? W : 0);
}

export function floorKey(template: string, x: number, y: number): string {
  return `tile:${themeOf(template)}:floor:${cyrb53(`${x},${y}`) % 7 === 0 ? 1 : 0}`;
}

/** Sprite key for the terrain at (x, y). */
export function terrainKey(rows: readonly string[], x: number, y: number, template: string): string {
  const ch = rows[y]?.[x] ?? ' ';
  const name = TILE_NAMES[ch] ?? 'void';
  const theme = themeOf(template);
  if (name === 'wall') return `tile:${theme}:wall:${wallMask(rows, x, y)}`;
  if (name === 'floor') return floorKey(template, x, y);
  return THEMED.has(name) ? `tile:${theme}:${name}` : `tile:${name}`;
}

// ---------------------------------------------------------------- outfits
export const OCCUPATION_OUTFIT: Record<string, string> = {
  'class-d': 'class-d', 'class-d-clone': 'class-d', 'junior-researcher': 'researcher', researcher: 'researcher', 'field-agent': 'agent',
  'amnestics-officer': 'researcher', 'mtf-operator': 'mtf', 'antimemetics-agent': 'agent', alchemist: 'researcher', 'aeed-liaison': 'staff',
  'tactical-theologian': 'theologian', pataphysicist: 'researcher', 'aiad-technician': 'researcher', 'hr-staffer': 'staff',
  'temporal-operative': 'agent', 'site-director': 'staff', 'ethics-committee-member': 'ethics', 'o5-overseer': 'overseer', civilian: 'civilian',
  'parawatch-investigator': 'civilian', 'deer-college-student': 'student', 'alexylva-student': 'student', 'mcd-broker': 'mcd',
  'anderson-operator': 'corporate', 'valravn-contractor': 'contractor', 'ambrose-chef': 'chef', 'goldbaker-adjuster': 'staff',
  'goc-operative': 'goc', 'uiu-agent': 'uiu', 'gru-p-officer': 'gru-p', 'oria-agent': 'agent', 'boc-agent': 'agent', 'ci-operative': 'ci',
  'serpents-hand-agent': 'serpents-hand', 'broken-god-acolyte': 'mekhanite-zealot', 'sarkic-cultist': 'sarkic-cult', 'scarlet-cultist': 'scarlet',
  'wondertainment-rep': 'merchant', 'awcy-artist': 'student', 'anomalous-fugitive': 'fugitive', 'extradimensional-wanderer': 'wanderer',
};

export const BLUEPRINT_OUTFIT: Record<string, string> = {
  'foundation-guard': 'guard', 'foundation-researcher': 'researcher', 'foundation-staff': 'staff', 'class-d-subject': 'class-d',
  'mtf-operative': 'mtf', 'alpha-1-operative': 'alpha-1', 'omega-1-operative': 'omega-1', 'o5-overseer': 'overseer', 'ethics-officer': 'ethics',
  'goc-operative': 'goc', 'ci-raider': 'ci', 'serpents-hand-agent': 'serpents-hand', 'uiu-agent': 'uiu', civilian: 'civilian', merchant: 'merchant',
  'mcd-broker': 'mcd', 'ambrose-chef': 'chef', recruiter: 'recruiter', 'scarlet-cultist': 'scarlet', 'sarkic-cultist': 'sarkic-cult',
  'mekhanite-zealot': 'mekhanite-zealot', librarian: 'librarian', 'fae-courtier': 'fae-courtier', 'rattus-scout': 'civilian', 'gru-p-soldier': 'gru-p',
};

export const SQUAD_OUTFIT: Record<string, string> = { 'beta-7': 'hazmat', 'alpha-1': 'alpha-1', 'omega-1': 'omega-1' };

/** Category fallback for occupations added by mods. */
const CATEGORY_OUTFIT: Record<string, string> = {
  foundation: 'staff', 'class-d': 'class-d', civilian: 'civilian', enclave: 'student', corporate: 'corporate', government: 'agent', goi: 'contractor', anomalous: 'fugitive',
};

export function actorKey(species: string, outfit: string): string {
  return `actor:${SPECIES_LOOK[species] ? species : 'human'}:${OUTFITS[outfit] ? outfit : 'civilian'}`;
}

export function itemKey(itemId: string, has: (k: string) => boolean): string {
  return has(`item:${itemId}`) ? `item:${itemId}` : 'item:pile';
}

/** Sprite key for an entity; `has` reports which keys the atlas contains. */
export function entityKey(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, has: (k: string) => boolean): string {
  const pile = world.get(id, 'ItemPile');
  if (pile) return pile.items.length === 1 ? itemKey(pile.items[0].id, has) : 'item:pile';
  // Disguised things (polymorphs, the player's own glamour as seen by others) look like a civilian.
  if (world.has(id, 'Disguise') && !world.has(id, 'Player')) return actorKey('human', 'civilian');
  const an = world.get(id, 'Anomaly');
  const npc = world.get(id, 'Npc');
  if (world.get(id, 'Health')?.dead && !an) return 'misc:corpse';
  if (an) {
    if (has(`scp:${an.scp}`)) return `scp:${an.scp}`;
    const def = content.get('scps', an.scp) ?? (world.hasRes('registry') ? world.res('registry').procedural.find((p) => p.id === an.scp) : undefined);
    const t = TEMPLATE_SPRITE[def?.behavior.template ?? 'passive'];
    return t && has(t) ? t : 'scp:template:passive';
  }
  const custom = npc ? `npc:${npc.blueprint}` : undefined;
  if (custom && has(custom)) return custom;
  if (npc?.blueprint === 'anomalous-creature') return 'npc:creature';
  if (npc && npc.faction === 'anomaly' && world.get(id, 'Traits')?.list.includes('undead')) return 'npc:zombie';
  const species = world.get(id, 'Actor')?.species ?? 'human';
  let outfit = 'civilian';
  if (npc) outfit = (npc.squad && SQUAD_OUTFIT[npc.squad]) || BLUEPRINT_OUTFIT[npc.blueprint] || 'civilian';
  else {
    const occ = world.get(id, 'Career')?.occupation ?? '';
    const def = content.get('occupations', occ);
    outfit = OCCUPATION_OUTFIT[occ] ?? CATEGORY_OUTFIT[def?.category ?? ''] ?? 'civilian';
    if (world.get(id, 'Affiliation')?.department === 'o5-council' && world.hasRes('council') && world.res('council').playerSeat) outfit = 'overseer';
  }
  return actorKey(species, outfit);
}
