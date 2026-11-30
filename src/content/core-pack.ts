/**
 * Assembles the core content pack from /content and builds registries.
 * Content files hold bare arrays (or objects for singleton tables); mods ship
 * complete ContentPack envelopes.
 */
import type {
  ContentPack, DrugDef, RitualDef, SpeciesDef, ThreatTypeDef, OccupationDef, DepartmentDef, MtfDef,
  CareerTrackDef, ItemDef, AugmentDef, EntityBlueprint, NameTables, LocationDef, WayDef,
} from './types.ts';
import { ContentRegistry } from '../core/registry.ts';
import { CORE_SCHEMAS } from './schemas.ts';
import drugs from '../../content/drugs.json' with { type: 'json' };
import rituals from '../../content/rituals.json' with { type: 'json' };
import species from '../../content/species.json' with { type: 'json' };
import threatTypes from '../../content/threat-types.json' with { type: 'json' };
import occupations from '../../content/occupations.json' with { type: 'json' };
import departments from '../../content/departments.json' with { type: 'json' };
import mtfs from '../../content/mtfs.json' with { type: 'json' };
import careers from '../../content/careers.json' with { type: 'json' };
import items from '../../content/items.json' with { type: 'json' };
import augments from '../../content/augments.json' with { type: 'json' };
import blueprints from '../../content/blueprints.json' with { type: 'json' };
import names from '../../content/names.json' with { type: 'json' };
import locations from '../../content/locations.json' with { type: 'json' };
import ways from '../../content/ways.json' with { type: 'json' };

export const CORE_PACK: ContentPack = {
  id: 'core',
  name: 'Omniversal Foundation core content',
  version: '0.1.0',
  drugs: drugs as DrugDef[],
  rituals: rituals as RitualDef[],
  species: species as SpeciesDef[],
  threatTypes: threatTypes as ThreatTypeDef[],
  occupations: occupations as OccupationDef[],
  departments: departments as DepartmentDef[],
  mtfs: mtfs as MtfDef[],
  careers: careers as CareerTrackDef[],
  items: items as ItemDef[],
  augments: augments as AugmentDef[],
  blueprints: blueprints as EntityBlueprint[],
  names: names as NameTables,
  locations: locations as LocationDef[],
  ways: ways as WayDef[],
};

export function createRegistry(mods: ContentPack[] = []): ContentRegistry {
  const reg = new ContentRegistry(CORE_SCHEMAS);
  reg.load(CORE_PACK);
  for (const m of mods) reg.load(m);
  return reg;
}
