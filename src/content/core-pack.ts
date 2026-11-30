/**
 * Assembles the core content pack from /content and builds registries.
 * Content files hold bare arrays (or objects for singleton tables); mods ship
 * complete ContentPack envelopes.
 */
import type {
  ContentPack, DrugDef, RitualDef, SpeciesDef, ThreatTypeDef, OccupationDef, DepartmentDef, MtfDef,
  CareerTrackDef, ItemDef, AugmentDef, EntityBlueprint, NameTables, LocationDef, WayDef, EraDef, GoIDef, EconomyDef, SCPDef, SCP001SeedDef, KClassDef, ACSTaxonomy, ProcgenTables, IsorropiaRule,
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
import eras from '../../content/eras.json' with { type: 'json' };
import gois from '../../content/gois.json' with { type: 'json' };
import economy from '../../content/economy.json' with { type: 'json' };
import itemsAnomalous from '../../content/items-anomalous.json' with { type: 'json' };
import scps from '../../content/scps.json' with { type: 'json' };
import scp001 from '../../content/scp001.json' with { type: 'json' };
import kclass from '../../content/kclass.json' with { type: 'json' };
import acs from '../../content/acs.json' with { type: 'json' };
import procgen from '../../content/procgen.json' with { type: 'json' };
import isorropia from '../../content/isorropia.json' with { type: 'json' };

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
  items: [...(items as ItemDef[]), ...(itemsAnomalous as ItemDef[])],
  augments: augments as AugmentDef[],
  blueprints: blueprints as EntityBlueprint[],
  names: names as NameTables,
  locations: locations as LocationDef[],
  ways: ways as WayDef[],
  eras: eras as EraDef[],
  gois: gois as GoIDef[],
  economy: economy as EconomyDef,
  scps: scps as unknown as SCPDef[],
  scp001Seeds: scp001 as unknown as SCP001SeedDef[],
  kclass: kclass as unknown as KClassDef[],
  acs: acs as ACSTaxonomy,
  procgen: procgen as ProcgenTables,
  isorropia: isorropia as IsorropiaRule[],
};

export function createRegistry(mods: ContentPack[] = []): ContentRegistry {
  const reg = new ContentRegistry(CORE_SCHEMAS);
  reg.load(CORE_PACK);
  for (const m of mods) reg.load(m);
  return reg;
}
