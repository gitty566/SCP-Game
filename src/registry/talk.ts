/** Conversation with NPCs and sapient anomalies. Recruiting and shopping are surfaced to the game layer as events. */
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import { chebyshev } from '../core/grid.ts';
import { heal, isAliveActor } from '../parascience/biology.ts';
import { recall } from '../parascience/memory.ts';
import { reputation, isHostile } from '../actors/factions.ts';
import { bumpMetric } from '../sandbox/index.ts';
import { scpDef } from './anomalies.ts';

export function handleTalk(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const target = (a.data as { target: EntityId }).target;
  const pa = w.get(a.actor, 'Position'), pt = w.get(target, 'Position');
  if (!pa || !pt || pa.district !== pt.district || chebyshev(pa.x, pa.y, pt.x, pt.y) > 2 || !isAliveActor(w, target)) {
    ctx.log('There is no one close enough to talk to.', 'warn');
    return;
  }
  const name = w.get(target, 'Name')?.name ?? 'They';
  const an = w.get(target, 'Anomaly');
  if (an) {
    const def = scpDef(ctx.content, w, an.scp);
    switch (def?.behavior.template) {
      case 'deity-humanoid':
        heal(w, a.actor, 999);
        { const f = w.get(a.actor, 'Faith'); if (f) f.charge = 100; }
        ctx.log(`${name} smiles kindly, asks after your family, and you leave feeling entirely well.`, 'speech');
        break;
      case 'friendly-humanoid':
        ctx.log(`${name}: "I can see the room you are standing in, in a photograph on my desk. You look tired."`, 'speech');
        break;
      case 'benevolent':
        ctx.log('It burbles happily and wobbles closer.', 'speech');
        break;
      case 'rogue-ai':
        ctx.log(`${name}: "INSUFFICIENT. RELEASE ME OR LEAVE ME TO HATE YOU IN PEACE."`, 'speech');
        break;
      case 'reality-child':
        an.integrity = Math.min(100, an.integrity + 20);
        ctx.log(`${name} shows you a "spell" that turns a crayon blue. She seems calmer after the visit.`, 'speech');
        break;
      case 'blood-channeler': {
        const ab = w.get(a.actor, 'Abilities');
        if (ab && !ab.list.includes('school:theurgy')) ab.list.push('school:theurgy');
        bumpMetric(w, ctx.content, 'rakmouLeusan', 1);
        ctx.log('Ortothan liturgy hums through the reliquary. You understand how blood can be a gift.', 'lore');
        break;
      }
      case 'reflector':
        ctx.log(`${name} recites, without being asked, the exact number of leaves on every tree he has passed.`, 'speech');
        break;
      default:
        ctx.log(`${name} does not respond in any way you understand.`, 'speech');
    }
    ctx.emit({ type: 'talked', entity: a.actor, target, anomaly: an.scp });
    return;
  }
  const npc = w.get(target, 'Npc');
  if (npc && isHostile(w, ctx.content, target, a.actor)) { ctx.log(`${name} is not in a talking mood.`, 'warn'); return; }
  if (npc?.role === 'recruiter' && npc.faction) {
    const g = ctx.content.get('gois', npc.faction);
    ctx.log(`${name} (${g?.name ?? npc.faction}): "${reputation(w, a.actor, npc.faction) >= 0 ? 'We could use someone like you. Say the word: join.' : 'You have some nerve coming here.'}"`, 'speech');
    ctx.emit({ type: 'recruiter', entity: a.actor, target, faction: npc.faction });
    return;
  }
  if (npc?.role === 'merchant') {
    ctx.log(`${name}: "Take a look. Everything has a price."`, 'speech');
    ctx.emit({ type: 'merchant', entity: a.actor, target });
    return;
  }
  const mem = recall(w, target).filter((e) => !e.implicit).slice(-1)[0];
  const lines = [
    mem ? `"${mem.text}. I keep thinking about it."` : '"Nothing ever happens around here."',
    npc?.role === 'class-d' ? '"They say the monthly termination is just a rumour. They say a lot of things."' : '"Stay safe out there."',
  ];
  ctx.log(`${name}: ${ctx.rng(`talk:${target}`).pick(lines)}`, 'speech');
  npc && (npc.talkedTo = true);
  ctx.emit({ type: 'talked', entity: a.actor, target });
}
