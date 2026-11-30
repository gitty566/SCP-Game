/** Phase 5 entry point: era engine, Veil, GoI AI, dispatch, NPC AI, economy and missions. */
import type { World } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Kernel } from '../core/kernel.ts';
import { HUME_PRESETS } from '../parascience/fields.ts';
import { installAtlas } from '../atlas/index.ts';
import { initEra, installEra } from './era.ts';
import { installVeil } from './veil.ts';
import { initDiplomacy, installGoIAI } from './goi-ai.ts';
import { installDispatch } from './dispatch.ts';
import { installNpcAI } from './npc-ai.ts';
import { installEconomy } from './economy.ts';
import { installMissions } from './missions.ts';

export interface WorldOptions {
  era: string;
  mixed?: string[];
  humePreset?: 'classic' | 'modern' | 'legacy';
  scp001?: string[];
  startYear?: number;
  macroInterval?: number;
  canon?: Record<string, string | number | boolean>;
}

/** Create every world resource needed by Phases 1–5. */
export function initSandboxWorld(world: World, content: ContentRegistry, opts: WorldOptions): void {
  const era = content.must('eras', opts.era);
  const preset = opts.humePreset ?? era.humePreset ?? 'classic';
  world.setRes('config', {
    humePreset: preset, humeBaseline: HUME_PRESETS[preset], scp001: opts.scp001 ?? [], playerId: 0,
    startYear: opts.startYear ?? era.defaultStartYear, canon: opts.canon ?? {}, macroInterval: opts.macroInterval ?? 60,
  });
  world.setRes('log', { seq: 0, entries: [] });
  world.setRes('maps', {});
  world.setRes('fields', {});
  world.setRes('atlas', {});
  world.setRes('metrics', { veil: era.startingVeil, earthDestruction: 0, infrastructure: 100, rakmouLeusan: 50 });
  world.setRes('flags', {});
  world.setRes('noosphere', {});
  world.setRes('veil', { global: era.startingVeil, regional: {}, leaks: 0, coverups: 0 });
  world.setRes('economy', { auctionDay: -1, lots: {}, policies: [], frontCompanyIncome: 0, treasury: 0 });
  world.setRes('missions', { nextId: 1, list: [] });
  world.setRes('dispatch', { nextId: 1, orders: [] });
  world.setRes('counters', {});
  initEra(world, content, era.id, opts.mixed ?? []);
  initDiplomacy(world, content);
}

export function installSandbox(k: Kernel): void {
  installAtlas(k);
  installEra(k);
  installVeil(k);
  installGoIAI(k);
  installDispatch(k);
  installNpcAI(k);
  installEconomy(k);
  installMissions(k);
  k.install('sandbox', () => {
    if (k.world.hasRes('config')) k.macroInterval = k.world.res('config').macroInterval;
    // Mission assets: picking up a pile tagged for a retrieve mission.
    k.on('mission-retrieve-placed', (ctx, e) => {
      const loc = String(e.location);
      const maps = ctx.world.res('maps');
      if (!maps[loc]) return;
      const map = maps[loc];
      const r = ctx.rng(`retrieve:${e.mission}`);
      for (let t = 0; t < 200; t++) {
        const x = r.int(1, map.width - 2), y = r.int(1, map.height - 2);
        if (map.rows[y][x] !== '.' && map.rows[y][x] !== ':') continue;
        const pile = ctx.world.create();
        ctx.world.add(pile, 'ItemPile', { items: [{ uid: 1, id: 'anomalous-footage', qty: 1, note: `asset:${loc}` }] });
        ctx.world.add(pile, 'Glyph', { char: '!', color: '#ffd24a', z: 1 });
        ctx.world.add(pile, 'Name', { name: 'mission asset' });
        ctx.world.move(pile, x, y, loc);
        break;
      }
    });
    k.on('district-generated', (ctx, e) => {
      const loc = String(e.location);
      for (const m of ctx.world.res('missions').list) if (m.status === 'active' && m.kind === 'retrieve' && m.location === loc) ctx.emit({ type: 'mission-retrieve-placed', mission: m.id, location: loc });
    });
  });
}

export * from './era.ts';
export * from './veil.ts';
export * from './goi-ai.ts';
export * from './dispatch.ts';
export * from './npc-ai.ts';
export * from './economy.ts';
export * from './missions.ts';
export * from './metrics.ts';
