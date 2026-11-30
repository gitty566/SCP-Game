/** All JSON Schemas, imported as data so they ship inside the web bundle too. */
import type { JsonSchema } from '../core/schema.ts';
import common from '../../schemas/common.schema.json' with { type: 'json' };
import era from '../../schemas/era.schema.json' with { type: 'json' };
import blueprint from '../../schemas/entity-blueprint.schema.json' with { type: 'json' };
import scp from '../../schemas/scp-anomaly.schema.json' with { type: 'json' };
import goi from '../../schemas/goi-faction.schema.json' with { type: 'json' };
import site from '../../schemas/site-facility.schema.json' with { type: 'json' };
import kclass from '../../schemas/kclass-scenario.schema.json' with { type: 'json' };
import species from '../../schemas/species.schema.json' with { type: 'json' };
import threat from '../../schemas/threat-type.schema.json' with { type: 'json' };
import occupation from '../../schemas/occupation.schema.json' with { type: 'json' };
import department from '../../schemas/department.schema.json' with { type: 'json' };
import mtf from '../../schemas/mtf.schema.json' with { type: 'json' };
import career from '../../schemas/career.schema.json' with { type: 'json' };
import way from '../../schemas/way.schema.json' with { type: 'json' };
import drug from '../../schemas/drug.schema.json' with { type: 'json' };
import item from '../../schemas/item.schema.json' with { type: 'json' };
import ritual from '../../schemas/ritual.schema.json' with { type: 'json' };
import augment from '../../schemas/augment.schema.json' with { type: 'json' };
import scp001 from '../../schemas/scp001-seed.schema.json' with { type: 'json' };
import pack from '../../schemas/content-pack.schema.json' with { type: 'json' };
import names from '../../schemas/names.schema.json' with { type: 'json' };
import economy from '../../schemas/economy.schema.json' with { type: 'json' };
import acs from '../../schemas/acs.schema.json' with { type: 'json' };
import procgen from '../../schemas/procgen.schema.json' with { type: 'json' };
import isorropia from '../../schemas/isorropia-rule.schema.json' with { type: 'json' };
import spriteSchema from '../../schemas/sprite.schema.json' with { type: 'json' };

export const CORE_SCHEMAS: Record<string, JsonSchema> = {
  'common.schema.json': common,
  'era.schema.json': era,
  'entity-blueprint.schema.json': blueprint,
  'scp-anomaly.schema.json': scp,
  'goi-faction.schema.json': goi,
  'site-facility.schema.json': site,
  'kclass-scenario.schema.json': kclass,
  'species.schema.json': species,
  'threat-type.schema.json': threat,
  'occupation.schema.json': occupation,
  'department.schema.json': department,
  'mtf.schema.json': mtf,
  'career.schema.json': career,
  'way.schema.json': way,
  'drug.schema.json': drug,
  'item.schema.json': item,
  'ritual.schema.json': ritual,
  'augment.schema.json': augment,
  'scp001-seed.schema.json': scp001,
  'content-pack.schema.json': pack,
  'names.schema.json': names,
  'economy.schema.json': economy,
  'acs.schema.json': acs,
  'procgen.schema.json': procgen,
  'isorropia-rule.schema.json': isorropia,
  'sprite.schema.json': spriteSchema,
};
