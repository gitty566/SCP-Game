/**
 * Validates the core content pack against /schemas, runs cross-reference
 * checks, and validates any mod files passed as arguments.
 *   node scripts/validate-content.ts [mod.json ...]
 */
import { readFileSync } from 'node:fs';
import { CORE_PACK, createRegistry } from '../src/content/core-pack.ts';
import { ContentError } from '../src/core/registry.ts';
import { CONTENT_KINDS } from '../src/core/registry.ts';
import type { ContentPack } from '../src/content/types.ts';

let failed = false;
try {
  const mods: ContentPack[] = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, 'utf8')) as ContentPack);
  const reg = createRegistry(mods);
  const counts = CONTENT_KINDS.map((k) => [k, reg.list(k).length] as const).filter(([, n]) => n > 0);
  console.log(`Loaded packs: ${reg.packs.map((p) => p.id).join(', ')}`);
  console.log(counts.map(([k, n]) => `  ${k}: ${n}`).join('\n'));
  const problems = reg.crossCheck();
  if (problems.length) {
    failed = true;
    console.error(`\n${problems.length} cross-reference problem(s):`);
    for (const p of problems) console.error(`  - ${p}`);
  } else {
    console.log('Cross-references OK.');
  }
  void CORE_PACK;
} catch (e) {
  failed = true;
  if (e instanceof ContentError) console.error(e.message);
  else throw e;
}
process.exit(failed ? 1 : 0);
