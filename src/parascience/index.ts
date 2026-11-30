/** Phase 2 entry point: registers every parascience & biology system with the kernel. */
import type { Kernel } from '../core/kernel.ts';
import { installBiology } from './biology.ts';
import { installHume } from './hume.ts';
import { installPharmacology } from './pharmacology.ts';
import { installThaumatology } from './thaumatology.ts';
import { installAkiva } from './akiva.ts';
import { installPataphysics } from './pataphysics.ts';
import { relaxFields } from './fields.ts';

export function installParascience(k: Kernel): void {
  installBiology(k);
  installHume(k);
  installPharmacology(k);
  installThaumatology(k);
  installAkiva(k);
  installPataphysics(k);
  k.install('fields', () => {
    k.addSystem({ name: 'fields.relax', stage: 'post', every: 10, run: (ctx) => relaxFields(ctx.world) });
  });
}

export * from './biology.ts';
export * from './fields.ts';
export * from './hume.ts';
export * from './memory.ts';
export * from './pharmacology.ts';
export * from './memetics.ts';
export * from './thaumatology.ts';
export * from './akiva.ts';
export * from './pataphysics.ts';
export * from './items.ts';
