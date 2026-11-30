/**
 * Active abilities granted by GOC threat overlays, augments and departments.
 * Schools (school:*) are gates for rituals and are handled by thaumatology.
 * Ontokinesis is the 'reality-edit' action in the Hume solver.
 */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { Ctx, QueuedAction } from '../core/kernel.ts';
import type { EntityId } from '../core/components.ts';
import type { HazardDef } from '../content/types.ts';
import { TICKS_PER_DAY } from '../core/time.ts';
import { chebyshev, isPassable } from '../core/grid.ts';
import { addStatus, clearStatus, damage, hasTrait, heal, isAliveActor } from '../parascience/biology.ts';
import { recall, witness } from '../parascience/memory.ts';
import { exposeTo } from '../parascience/memetics.ts';
import { getField } from '../parascience/fields.ts';
import { stat } from './stats.ts';

export interface AbilityDef {
  id: string;
  name: string;
  description: string;
  passive?: boolean;
  cooldown: number;
  range: number;
  needsTarget?: boolean;
  /** Visible to witnesses (drives Veil heat). */
  overt: boolean;
}

export const ABILITIES: Record<string, AbilityDef> = {
  ontokinesis: { id: 'ontokinesis', name: 'Ontokinesis', description: 'Rewrite local reality (use the edit command).', passive: true, cooldown: 0, range: 0, overt: true },
  phase: { id: 'phase', name: 'Phase', description: 'Move through mundane walls (passive, incorporeal).', passive: true, cooldown: 0, range: 0, overt: true },
  disguise: { id: 'disguise', name: 'Disguise', description: 'Take on a mundane appearance for 4 hours.', cooldown: 60, range: 0, overt: false },
  'psi-push': { id: 'psi-push', name: 'Psionic push', description: 'Telekinetic blow contested by CRV.', cooldown: 5, range: 5, needsTarget: true, overt: true },
  'mind-read': { id: 'mind-read', name: 'Mind read', description: "Skim a target's accessible memories.", cooldown: 30, range: 6, needsTarget: true, overt: false },
  precog: { id: 'precog', name: 'Precognition', description: 'See blows before they land (dodge bonus for 2 hours).', cooldown: 360, range: 0, overt: false },
  'plot-armor': { id: 'plot-armor', name: 'Plot armour', description: 'The next lethal blow leaves you at 1 HP.', cooldown: TICKS_PER_DAY, range: 0, overt: false },
  retcon: { id: 'retcon', name: 'Retcon', description: 'Revise the last few pages: full heal, clear afflictions.', cooldown: TICKS_PER_DAY, range: 0, overt: true },
  infect: { id: 'infect', name: 'Infect', description: 'Pass your contagion to an adjacent actor.', cooldown: 30, range: 1, needsTarget: true, overt: true },
  'soul-lash': { id: 'soul-lash', name: 'Soul lash', description: 'Strike the spirit directly (ignores armour).', cooldown: 10, range: 4, needsTarget: true, overt: true },
  miracle: { id: 'miracle', name: 'Miracle', description: 'Heal everyone nearby, scaled by local Akiva.', cooldown: 240, range: 4, overt: true },
  'grant-theurgy': { id: 'grant-theurgy', name: 'Grant theurgy', description: 'Make a follower: they gain faith in you.', cooldown: 120, range: 1, needsTarget: true, overt: true },
  crawl: { id: 'crawl', name: 'Crawl', description: 'Slip out of sight for an hour.', cooldown: 30, range: 0, overt: false },
  'dreamwalk-travel': { id: 'dreamwalk-travel', name: 'Dreamwalk', description: 'Fall asleep and wake in Annwn.', cooldown: TICKS_PER_DAY, range: 0, overt: false },
  'hybrid-senses': { id: 'hybrid-senses', name: 'Hybrid senses', description: 'Sense the hidden and disguised nearby.', cooldown: 60, range: 8, overt: false },
  'mutant-trait': { id: 'mutant-trait', name: 'Mutant physiology', description: 'Passive divergence.', passive: true, cooldown: 0, range: 0, overt: false },
  'cyber-slots': { id: 'cyber-slots', name: 'Cybernetic slots', description: 'Passive hardware integration.', passive: true, cooldown: 0, range: 0, overt: false },
  'knock-sense': { id: 'knock-sense', name: 'Knock sense', description: 'Feel where Ways are and how they open (passive).', passive: true, cooldown: 0, range: 0, overt: false },
  overwatch: { id: 'overwatch', name: 'Overwatch', description: 'Grand-strategy command authority (passive).', passive: true, cooldown: 0, range: 0, overt: false },
  'ethics-review': { id: 'ethics-review', name: 'Ethics review', description: 'File ethics findings (passive authority).', passive: true, cooldown: 0, range: 0, overt: false },
  audit: { id: 'audit', name: 'RAISA audit', description: 'Audit records for inconsistencies (passive authority).', passive: true, cooldown: 0, range: 0, overt: false },
  engage: { id: 'engage', name: 'Engagement', description: 'AEED diplomacy with sapient anomalies (passive).', passive: true, cooldown: 0, range: 0, overt: false },
  'inspect-blueprint': { id: 'inspect-blueprint', name: 'Inspect blueprint', description: 'See the data beneath the story (passive).', passive: true, cooldown: 0, range: 0, overt: false },
  timejump: { id: 'timejump', name: 'Timejump', description: 'RCT-Δt era traversal (passive authority).', passive: true, cooldown: 0, range: 0, overt: false },
};

export function knownAbility(id: string): boolean {
  return id.startsWith('school:') || id in ABILITIES;
}

export function hasAbility(world: ReadonlyWorld, id: EntityId, ability: string): boolean {
  return world.get(id, 'Abilities')?.list.includes(ability) ?? false;
}

export interface AbilityData { ability: string; target?: EntityId; as?: string }

export function handleAbility(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { ability, target, as } = a.data as unknown as AbilityData;
  const def = ABILITIES[ability];
  const pos = w.get(a.actor, 'Position');
  const ab = w.get(a.actor, 'Abilities');
  if (!def || !pos || !ab || !isAliveActor(w, a.actor)) return;
  if (!ab.list.includes(ability)) { ctx.log(`You do not have ${def.name}.`, 'warn'); return; }
  if (def.passive) { ctx.log(`${def.name} is passive: ${def.description}`, 'info'); return; }
  const ready = ab.cooldowns[ability] ?? 0;
  if (ready > ctx.tick) { ctx.log(`${def.name} is recovering (${ready - ctx.tick} min).`, 'warn'); return; }
  let tp = target !== undefined ? w.get(target, 'Position') : undefined;
  if (def.needsTarget) {
    if (target === undefined || !tp || tp.district !== pos.district || !isAliveActor(w, target)) { ctx.log(`${def.name} needs a living target here.`, 'warn'); return; }
    if (chebyshev(pos.x, pos.y, tp.x, tp.y) > def.range) { ctx.log(`${def.name}: out of range.`, 'warn'); return; }
  }
  ab.cooldowns[ability] = ctx.tick + def.cooldown;
  const wil = stat(w, a.actor, 'wil');
  switch (ability) {
    case 'disguise':
      w.add(a.actor, 'Disguise', { as: as ?? 'civilian', until: ctx.tick + 240 });
      ctx.log(`You wear the shape of a ${as ?? 'civilian'}.`, 'good');
      break;
    case 'psi-push': {
      const hz: HazardDef = { kind: 'cognitohazard', channel: 'conceptual', strength: 30 + wil * 4, effect: 'madness' };
      exposeTo(ctx, target!, hz, `psi:${a.actor}`);
      const dealt = damage(ctx, target!, 6 + wil, { type: 'memetic', source: a.actor, cause: 'psionic trauma' });
      const dx = Math.sign(tp!.x - pos.x), dy = Math.sign(tp!.y - pos.y);
      const map = w.res('maps')[pos.district];
      for (let i = 0; i < 2 && map; i++) {
        tp = w.get(target!, 'Position')!;
        if (isPassable(map, tp.x + dx, tp.y + dy)) w.move(target!, tp.x + dx, tp.y + dy);
      }
      ctx.log(`Psionic force slams the target (${dealt.toFixed(0)}).`, 'combat');
      break;
    }
    case 'mind-read': {
      const eps = recall(w, target!).slice(-3).map((e) => e.text);
      const aff = w.get(target!, 'Affiliation');
      const covert = aff?.memberships.filter((m) => m.covert).map((m) => m.faction) ?? [];
      ctx.log(`Their mind: ${eps.length ? eps.join(' / ') : 'static'}${covert.length ? ` — and a secret loyalty to ${covert.join(', ')}` : ''}.`, 'lore');
      ctx.emit({ type: 'mind-read', entity: a.actor, target: target! });
      break;
    }
    case 'precog':
      addStatus(w, a.actor, { id: 'precog', until: ctx.tick + 120, magnitude: 1 });
      ctx.log('The next few minutes unspool before you.', 'good');
      break;
    case 'plot-armor':
      addStatus(w, a.actor, { id: 'plot-armor', until: ctx.tick + TICKS_PER_DAY, magnitude: 1 });
      ctx.log('You feel narratively important.', 'good');
      break;
    case 'retcon': {
      const h = w.get(a.actor, 'Health')!;
      heal(w, a.actor, h.maxHp);
      for (const s of ['madness', 'compelled', 'infected', 'bound', 'sra-nausea']) clearStatus(w, a.actor, s);
      const n = w.get(a.actor, 'Narrative');
      if (n) n.weight = Math.max(0, n.weight - 1);
      ctx.log('That did not happen. (You are whole again.)', 'good');
      break;
    }
    case 'infect':
      addStatus(w, target!, { id: 'infected', until: ctx.tick + 1440, magnitude: 1, note: `vector ${a.actor}` });
      ctx.emit({ type: 'infection', entity: target!, source: a.actor });
      ctx.log('The contagion takes.', 'combat');
      break;
    case 'soul-lash': {
      const dealt = damage(ctx, target!, 8 + wil, { type: 'memetic', source: a.actor, cause: 'soul torn' });
      ctx.log(`Your spirit lashes out (${dealt.toFixed(0)}).`, 'combat');
      break;
    }
    case 'miracle': {
      const f = w.get(a.actor, 'Faith');
      const akiva = getField(w, pos.district).akiva;
      if (f) f.charge = Math.max(0, f.charge - 20);
      let n = 0;
      for (const id of w.entitiesIn(pos.district)) {
        const p = w.get(id, 'Position')!;
        if (chebyshev(p.x, p.y, pos.x, pos.y) <= def.range && w.has(id, 'Health')) { heal(w, id, 10 * akiva); n++; }
      }
      ctx.log(`A miracle: ${n} beings are mended.`, 'good');
      break;
    }
    case 'grant-theurgy': {
      const f = w.get(target!, 'Faith') ?? w.add(target!, 'Faith', { devotion: 0, deity: '', charge: 0 });
      f.devotion = Math.max(f.devotion, 40);
      f.deity = w.get(a.actor, 'Name')?.name ?? 'a living god';
      const tab = w.get(target!, 'Abilities');
      if (tab && !tab.list.includes('school:theurgy')) tab.list.push('school:theurgy');
      if (w.hasRes('metrics')) { const m = w.res('metrics'); m.deificFollowers = (m.deificFollowers ?? 0) + 1; }
      ctx.emit({ type: 'follower', entity: a.actor, follower: target! });
      ctx.log('They kneel. Faith flows toward you.', 'lore');
      break;
    }
    case 'crawl':
      addStatus(w, a.actor, { id: 'hidden', until: ctx.tick + 60, magnitude: 1 });
      ctx.log('You scuttle out of sight.', 'good');
      break;
    case 'dreamwalk-travel':
      ctx.emit({ type: 'dreamwalk', entity: a.actor });
      break;
    case 'hybrid-senses': {
      const found: string[] = [];
      for (const id of w.entitiesIn(pos.district)) {
        if (id === a.actor) continue;
        const p = w.get(id, 'Position')!;
        if (chebyshev(p.x, p.y, pos.x, pos.y) > def.range) continue;
        if (w.has(id, 'Disguise') || hasTrait(w, id, 'antimemetic') || w.get(id, 'Affiliation')?.memberships.some((m) => m.covert)) found.push(w.get(id, 'Name')?.name ?? `#${id}`);
      }
      ctx.log(found.length ? `Your senses prickle: ${found.join(', ')}.` : 'Nothing hidden nearby.', 'lore');
      break;
    }
  }
  if (def.overt) witness(ctx, pos.district, pos.x, pos.y, `Saw something impossible: ${def.name}`, ['anomalous', `ability:${ability}`], { radius: 8, exclude: [a.actor], anomalous: true, subject: `entity:${a.actor}` });
  ctx.emit({ type: 'ability-used', entity: a.actor, ability });
}
