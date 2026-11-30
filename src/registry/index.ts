/** Phase 6 entry point: SCP registry, behaviours, globals, procgen, Isorropia, governance, K-Class and death continuity. */
import type { World } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Kernel } from '../core/kernel.ts';
import { installSandbox, initSandboxWorld, setFlag, type WorldOptions } from '../sandbox/index.ts';
import { ensureRegistry, installAnomalies } from './anomalies.ts';
import { installBehaviors } from './behaviors.ts';
import { initGlobalAnomalies, installGlobals } from './globals.ts';
import { handleDiscover } from './procgen.ts';
import { handleCrossTest } from './isorropia.ts';
import { initCouncil, installGovernance } from './governance.ts';
import { initKClass, installKClass } from './kclass.ts';
import { installDeath } from './death.ts';
import { handleTalk } from './talk.ts';

/** Create every world resource (Phases 1–6). */
export function initWorld(world: World, content: ContentRegistry, opts: WorldOptions): void {
  initSandboxWorld(world, content, opts);
  ensureRegistry(world);
  initCouncil(world, content);
  initKClass(world);
  initGlobalAnomalies(world, content);
  for (const id of opts.scp001 ?? []) for (const f of content.get('scp001Seeds', id)?.flags ?? []) setFlag(world, f);
}

export function installRegistry(k: Kernel): void {
  installSandbox(k);
  installAnomalies(k);
  installBehaviors(k);
  installGlobals(k);
  installGovernance(k);
  installKClass(k);
  installDeath(k);
  k.install('registry', () => {
    k.handle('discover', handleDiscover);
    k.handle('cross-test', handleCrossTest);
    k.handle('talk', handleTalk);
  });
}

export * from './anomalies.ts';
export * from './behaviors.ts';
export * from './globals.ts';
export * from './procgen.ts';
export * from './isorropia.ts';
export * from './governance.ts';
export * from './kclass.ts';
export * from './death.ts';
export * from './talk.ts';
