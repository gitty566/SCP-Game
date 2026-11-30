/** Phase 3 entry point: actor actions and systems. */
import type { Kernel, Ctx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { installParascience } from '../parascience/index.ts';
import { handleAttack } from './combat.ts';
import { handleAbility } from './abilities.ts';
import { equip, unequip, useItem } from './inventory.ts';
import { awardMerit } from './progression.ts';
import { damage, hasStatus } from '../parascience/biology.ts';
import type { Route } from '../content/types.ts';

export function installActors(k: Kernel): void {
  installParascience(k);
  k.install('actors', () => {
    k.handle('attack', handleAttack);
    k.handle('ability', handleAbility);
    k.handle('use-item', (ctx: Ctx, a: QueuedAction) => {
      const d = a.data as { uid: number; target?: EntityId; mg?: number; route?: Route; subject?: string };
      const r = useItem(ctx, a.actor, d.uid, d);
      if (ctx.world.has(a.actor, 'Player')) ctx.log(r.message, r.ok ? 'info' : 'warn');
    });
    k.handle('equip', (ctx: Ctx, a: QueuedAction) => {
      const err = equip(ctx.world, ctx.content, a.actor, (a.data as { uid: number }).uid);
      if (err && ctx.world.has(a.actor, 'Player')) ctx.log(err, 'warn');
    });
    k.handle('unequip', (ctx: Ctx, a: QueuedAction) => unequip(ctx.world, ctx.content, a.actor, (a.data as { slot: string }).slot));
    k.handle('wait', () => { /* deliberate no-op: time passes */ });

    k.on('merit', (ctx, e) => awardMerit(ctx, e.entity as EntityId, e.amount as number, String(e.reason ?? '')));

    // Veil heat: being witnessed doing anomalous things makes you visible to hunters.
    k.on('witnessed', (ctx, e) => {
      const subject = String(e.subject ?? '');
      if (!e.anomalous || !subject.startsWith('entity:')) return;
      const id = Number(subject.slice(7));
      const v = ctx.world.get(id, 'VeilProfile');
      if (v) v.heat = Math.min(100, v.heat + (e.witnesses as EntityId[]).length * 4);
    });

    k.addSystem({
      name: 'actors.upkeep',
      stage: 'post',
      every: 10,
      run(ctx) {
        const w = ctx.world;
        for (const id of w.query('VeilProfile')) {
          const v = w.get(id, 'VeilProfile')!;
          const floor = v.signature * 0.1;
          if (v.heat > floor) v.heat = Math.max(floor, Math.round((v.heat - 0.5) * 100) / 100);
        }
        for (const id of w.query('Disguise')) if (w.get(id, 'Disguise')!.until <= ctx.tick) w.remove(id, 'Disguise');
        for (const id of w.query('Status', 'Health')) {
          if (hasStatus(w, id, 'infected') && ctx.tick % 30 === 0) damage(ctx, id, 1, { type: 'anomalous', cause: 'anomalous infection', piercing: true });
        }
      },
    });
  });
}

export * from './stats.ts';
export * from './inventory.ts';
export * from './factions.ts';
export * from './chargen.ts';
export * from './progression.ts';
export * from './combat.ts';
export * from './abilities.ts';
export * from './validate.ts';
