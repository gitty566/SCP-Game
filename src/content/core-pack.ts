/**
 * Assembles the core content pack from /content and builds registries.
 * Content files hold bare arrays (or objects for singleton tables); mods ship
 * complete ContentPack envelopes.
 */
import type { ContentPack, DrugDef, RitualDef } from './types.ts';
import { ContentRegistry } from '../core/registry.ts';
import { CORE_SCHEMAS } from './schemas.ts';
import drugs from '../../content/drugs.json' with { type: 'json' };
import rituals from '../../content/rituals.json' with { type: 'json' };

export const CORE_PACK: ContentPack = {
  id: 'core',
  name: 'Omniversal Foundation core content',
  version: '0.1.0',
  drugs: drugs as DrugDef[],
  rituals: rituals as RitualDef[],
};

export function createRegistry(mods: ContentPack[] = []): ContentRegistry {
  const reg = new ContentRegistry(CORE_SCHEMAS);
  reg.load(CORE_PACK);
  for (const m of mods) reg.load(m);
  return reg;
}
