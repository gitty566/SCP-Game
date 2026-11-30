/**
 * The O5 Council, the Administrator and Overwatch grand strategy.
 *
 * Four ascension pathways:
 *  1. merit   — Site Director with ≥ 4000 merit petitions for a vacant seat.
 *  2. ethics  — an Ethics Committee member proves violations; Omega-1 removes
 *               the Overseer and the Committee installs the petitioner.
 *  3. usurp   — kill an Overseer at Site-01 and hold the room against Alpha-1.
 *  4. shadow  — leverage over seven seats makes you the Administrator.
 * Dossiers are deliberately contradictory (canon) and generated procedurally.
 */
import type { World } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { Ctx, Kernel, QueuedAction } from '../core/kernel.ts';
import type { CouncilState, EntityId, LocationState } from '../core/components.ts';
import type { LocationDef } from '../content/types.ts';
import { Rng } from '../core/rng.ts';
import { chebyshev } from '../core/grid.ts';
import { TICKS_PER_DAY } from '../core/time.ts';
import { isAliveActor, kill } from '../parascience/biology.ts';
import { spawnNpc } from '../actors/chargen.ts';
import { adjustReputation, ensureAffiliation, isMember, reputation } from '../actors/factions.ts';
import { removeItem } from '../actors/inventory.ts';
import { itemTags } from '../parascience/items.ts';
import { locationState, nearestFree } from '../atlas/atlas.ts';
import { armWarhead } from '../atlas/facility.ts';
import { adjustVeil, requestDispatch, shiftRelation, setFlag } from '../sandbox/index.ts';
import { ensureRegistry } from './anomalies.ts';

export const SEATS = 13;
const DOSSIERS = [
  'Three incompatible biographies on file; RAISA marks all three authentic.',
  'Former field agent according to one source; never existed according to another.',
  'Appears in photographs from 1931 and 2019 at the same apparent age.',
  'Dossier redacted by the dossier\'s own subject.',
  'Rumoured to be a stand-in for a stand-in.',
  'Biography consistent and unremarkable, which RAISA finds alarming.',
  'Communicates only through Site-01 intermediaries; voiceprint varies.',
  'Listed as deceased in two branch archives.',
];

export function initCouncil(world: World, content: ContentRegistry): void {
  const rng = new Rng(`${world.seed}:council`);
  const titles = content.names?.overseerTitles ?? [];
  const seats = Array.from({ length: SEATS }, (_, i) => {
    const r = rng.next();
    return {
      seat: i + 1,
      name: `O5-${i + 1}${titles[i] ? ` "${titles[i]}"` : ''}`,
      holder: 'npc' as const,
      loyalty: rng.int(50, 95),
      leverage: 0,
      violations: r < 0.5 ? 0 : r < 0.8 ? 1 : rng.int(2, 4),
      evidence: 0,
      dossier: rng.pick(DOSSIERS),
    };
  });
  world.setRes('council', { seats, administrator: { holder: 'unknown', name: 'The Administrator' }, playerSeat: null, pathway: null, votes: [] });
}

export function council(world: World): CouncilState {
  return world.res('council');
}

export function holdsOverwatch(world: World, id: EntityId): boolean {
  if (!world.hasRes('council')) return false;
  const c = world.res('council');
  return (c.playerSeat !== null && c.seats[c.playerSeat - 1]?.entity === id) || (c.administrator.holder === 'player' && world.res('config').playerId === id);
}

/** Seat the player (or confirm an O5 start). */
export function seatPlayer(ctx: Ctx, pid: EntityId, seatNo: number, pathway: string): void {
  const w = ctx.world;
  const c = council(w);
  const seat = c.seats[seatNo - 1];
  if (seat.entity !== undefined && seat.entity !== pid && w.isAlive(seat.entity) && isAliveActor(w, seat.entity)) {
    const n = w.get(seat.entity, 'Npc');
    if (n) n.role = 'staff';
  }
  seat.holder = 'player';
  seat.entity = pid;
  seat.loyalty = 100;
  c.playerSeat = seatNo;
  c.pathway = pathway;
  const aff = ensureAffiliation(w, pid);
  aff.clearance = Math.max(aff.clearance, 5);
  aff.department = 'o5-council';
  if (!aff.memberships.some((m) => m.faction === 'foundation')) aff.memberships.push({ faction: 'foundation', rank: 5, covert: false, since: ctx.tick });
  const ab = w.get(pid, 'Abilities');
  if (ab && !ab.list.includes('overwatch')) ab.list.push('overwatch');
  const career = w.get(pid, 'Career');
  if (career) career.title = `O5-${seatNo}`;
  const name = w.get(pid, 'Name');
  if (name) name.title = `O5-${seatNo}`;
  const wallet = w.get(pid, 'Wallet');
  if (wallet) wallet.budget += 1_000_000;
  ctx.emit({ type: 'ascended', entity: pid, seat: seatNo, pathway });
  ctx.log(`You are O5-${seatNo}. Overwatch Command is yours (${pathway}). The world will never know your name.`, 'good');
}

function spawnOverseers(ctx: Ctx): void {
  const w = ctx.world;
  const map = w.res('maps')['site-01'];
  if (!map || !w.hasRes('council')) return;
  const table = map.features.find((f) => f.kind === 'overwatch') ?? map.features[0];
  const rng = new Rng(`${w.seed}:overseers`);
  for (const seat of council(w).seats.slice(0, 5)) {
    if (seat.holder !== 'npc' || seat.entity !== undefined) continue;
    const spot = nearestFree(w, map, table.x, table.y + 1) ?? [table.x, table.y + 1];
    seat.entity = spawnNpc(w, ctx.content, 'o5-overseer', 'site-01', spot[0], spot[1], rng, { name: seat.name });
  }
}

function vacancy(c: CouncilState): number | null {
  const s = c.seats.find((x) => x.holder === 'vacant');
  return s ? s.seat : null;
}

export interface AscendData { path: 'merit' | 'ethics' | 'usurp' | 'shadow'; seat?: number }

export function handleAscend(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const { path, seat } = a.data as unknown as AscendData;
  const c = council(w);
  const pid = a.actor;
  if (c.playerSeat !== null && path !== 'shadow') { ctx.log('You already sit on the Council.', 'info'); return; }
  const aff = w.get(pid, 'Affiliation');
  const career = w.get(pid, 'Career');
  switch (path) {
    case 'merit': {
      if (career?.track !== 'foundation' || career.rankIndex < 4) { ctx.log('Merit ascension requires Site Director rank (Level 4) on the Foundation track.', 'warn'); return; }
      if (career.merit < 4000) { ctx.log(`Merit ascension requires 4000 merit (you have ${career.merit}).`, 'warn'); return; }
      const v = vacancy(c);
      if (v === null) { ctx.log('No seat is vacant. Overseers rarely retire, but they do die.', 'warn'); return; }
      const chance = Math.min(0.95, 0.25 + career.merit / 20000 + reputation(w, pid, 'foundation') / 200);
      const passed = ctx.rng(`merit-vote:${pid}`).chance(chance);
      c.votes.push({ motion: `appoint ${w.get(pid, 'Name')?.name} to O5-${v}`, tick: ctx.tick, passed });
      if (passed) seatPlayer(ctx, pid, v, 'merit promotion');
      else ctx.log(`The Council deliberates and declines (${Math.round(chance * 100)}% support). Try again after more service.`, 'bad');
      return;
    }
    case 'ethics': {
      if (aff?.department !== 'ethics-committee' && aff?.department !== 'raisa') { ctx.log('Only the Ethics Committee can take Primary Action against an Overseer.', 'warn'); return; }
      const target = c.seats.find((s) => s.seat === seat && s.holder === 'npc');
      if (!target) { ctx.log('Name a seat held by a sitting Overseer.', 'warn'); return; }
      if (target.evidence < 2) { ctx.log(`Evidence against O5-${target.seat} is insufficient (${target.evidence}/2). Investigate first.`, 'warn'); return; }
      if (target.entity !== undefined && isAliveActor(w, target.entity)) kill(ctx, target.entity, 'removed by MTF Omega-1 ("Law\'s Left Hand")');
      target.holder = 'vacant';
      target.entity = undefined;
      ctx.emit({ type: 'omega-1-action', seat: target.seat });
      ctx.log(`MTF Omega-1 removes O5-${target.seat}. The Ethics Committee installs its petitioner.`, 'warn');
      seatPlayer(ctx, pid, target.seat, 'Ethics Committee Primary Action');
      return;
    }
    case 'usurp': {
      const p = w.get(pid, 'Position');
      if (p?.district !== 'site-01') { ctx.log('You must stand in Overwatch Command at Site-01.', 'warn'); return; }
      const guards = w.entitiesIn('site-01').filter((id) => isAliveActor(w, id) && w.get(id, 'Traits')?.list.includes('alpha-1'));
      if (guards.length) { ctx.log(`MTF Alpha-1 still holds Site-01 (${guards.length} operatives).`, 'warn'); return; }
      const v = c.seats.find((s) => s.holder === 'vacant' && s.vacatedBy === pid)?.seat ?? vacancy(c);
      if (v === null) { ctx.log('Every seat is still filled. Make a vacancy.', 'warn'); return; }
      setFlag(w, 'usurper');
      adjustReputation(w, pid, 'foundation', -40);
      seatPlayer(ctx, pid, v, 'violent usurpation');
      requestDispatch(ctx, 'omega-1', 'site-01', 'remove a usurper', 'ethics-violation', pid, 240);
      ctx.log('The Ethics Committee does not recognise your seat. Law\'s Left Hand is coming.', 'bad');
      return;
    }
    case 'shadow': {
      const held = c.seats.filter((s) => s.leverage >= 1 || s.holder === 'puppet' || s.holder === 'player').length;
      if (held < 7) { ctx.log(`Shadow takeover requires leverage over 7 seats (${held}/7).`, 'warn'); return; }
      for (const s of c.seats) if (s.leverage >= 1 && s.holder === 'npc') s.holder = 'puppet';
      c.administrator = { holder: 'player', name: w.get(pid, 'Name')?.name ?? 'The Administrator' };
      c.pathway = 'shadow takeover';
      const af = ensureAffiliation(w, pid);
      af.clearance = 6;
      const ab = w.get(pid, 'Abilities');
      if (ab && !ab.list.includes('overwatch')) ab.list.push('overwatch');
      ctx.emit({ type: 'ascended', entity: pid, seat: 0, pathway: 'shadow' });
      ctx.log('Seven Overseers now vote the way you tell them to. You are the Administrator, and no one can prove it.', 'good');
      return;
    }
  }
}

function usedToday(ctx: Ctx, pid: EntityId, key: string): boolean {
  const ab = ctx.world.get(pid, 'Abilities');
  if (!ab) return false;
  if ((ab.cooldowns[key] ?? 0) > ctx.tick) return true;
  ab.cooldowns[key] = ctx.tick + TICKS_PER_DAY;
  return false;
}

export function handleInvestigate(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const seatNo = (a.data as { seat: number }).seat;
  const s = council(w).seats[seatNo - 1];
  const p = w.get(a.actor, 'Position');
  const map = p ? w.res('maps')[p.district] : undefined;
  if (!s || s.holder !== 'npc') { ctx.log('No sitting Overseer holds that seat.', 'warn'); return; }
  if ((w.get(a.actor, 'Affiliation')?.clearance ?? 0) < 4) { ctx.log('Investigating an Overseer requires Level 4 clearance.', 'warn'); return; }
  if (!p || !map?.features.some((f) => (f.kind === 'terminal' || f.kind === 'archive') && chebyshev(f.x, f.y, p.x, p.y) <= 1)) { ctx.log('You need a records terminal.', 'warn'); return; }
  if (usedToday(ctx, a.actor, `investigate:${seatNo}`)) { ctx.log('You have already pulled every thread you can today.', 'warn'); return; }
  if (s.violations > s.evidence) {
    s.evidence++;
    ctx.log(`RAISA records: evidence of an ethics violation by O5-${seatNo} (${s.evidence}/${s.violations} known).`, 'good');
  } else {
    ctx.log(`O5-${seatNo}'s records are clean, or very well cleaned.`, 'info');
  }
  ctx.emit({ type: 'investigated', entity: a.actor, seat: seatNo });
}

export function handleBlackmail(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const seatNo = (a.data as { seat: number }).seat;
  const s = council(w).seats[seatNo - 1];
  if (!s || (s.holder !== 'npc' && s.holder !== 'puppet')) { ctx.log('There is no one in that seat to blackmail.', 'warn'); return; }
  const inv = w.get(a.actor, 'Inventory');
  const leverageItem = inv?.items.find((x) => itemTags(ctx.content, x.id).includes('blackmail'));
  if (!leverageItem) { ctx.log('You need leverage: an O5 dossier or a RAISA dossier.', 'warn'); return; }
  const strong = itemTags(ctx.content, leverageItem.id).includes('o5');
  const diplomacy = w.get(a.actor, 'Skills')?.diplomacy ?? 0;
  removeItem(w, a.actor, leverageItem.uid, 1);
  if (strong || ctx.rng(`blackmail:${a.actor}:${seatNo}`).chance(0.4 + diplomacy * 0.08)) {
    s.leverage++;
    s.loyalty = Math.max(0, s.loyalty - 20);
    ctx.log(`O5-${seatNo} reads the file twice, then agrees to "consider your perspective".`, 'good');
    ctx.emit({ type: 'blackmail', entity: a.actor, seat: seatNo });
  } else {
    s.loyalty = Math.min(100, s.loyalty + 10);
    ctx.log(`O5-${seatNo} is unmoved, and now knows your name.`, 'bad');
  }
}

// ------------------------------------------------------------------ Overwatch grand strategy
export interface OverwatchData {
  command: 'fund' | 'build-site' | 'decommission' | 'warhead' | 'disperse' | 'treaty' | 'vote' | 'archon' | 'mobilize' | 'budget';
  amount?: number; location?: string; name?: string; drug?: 'A' | 'E' | 'G'; scope?: 'regional' | 'global'; goi?: string; seed?: string; contain?: boolean; mtf?: string;
}

function chargeBudget(ctx: Ctx, pid: EntityId, cost: number): boolean {
  const wallet = ctx.world.get(pid, 'Wallet');
  if (!wallet) return false;
  if (wallet.budget >= cost) { wallet.budget -= cost; return true; }
  if (wallet.budget + wallet.cash >= cost) { wallet.cash -= cost - wallet.budget; wallet.budget = 0; return true; }
  ctx.log(`Insufficient funds ($${cost.toLocaleString()} required).`, 'warn');
  return false;
}

export function handleOverwatch(ctx: Ctx, a: QueuedAction): void {
  const w = ctx.world;
  const pid = a.actor;
  const d = a.data as unknown as OverwatchData;
  if (!holdsOverwatch(w, pid)) { ctx.log('Overwatch commands require an O5 seat or the Administrator\'s chair.', 'warn'); return; }
  const c = council(w);
  const eco = w.res('economy');
  switch (d.command) {
    case 'budget':
      ctx.log(`Front companies: $${eco.frontCompanyIncome.toLocaleString()}/day. Treasury: $${eco.treasury.toLocaleString()}. Your budget: $${w.get(pid, 'Wallet')!.budget.toLocaleString()}.`, 'info');
      return;
    case 'fund': {
      const amt = Math.max(0, Math.floor(d.amount ?? 100000));
      if (!chargeBudget(ctx, pid, amt)) return;
      eco.frontCompanyIncome += Math.round(amt * 0.012);
      ctx.log(`Invested $${amt.toLocaleString()} in front companies. Daily income now $${eco.frontCompanyIncome.toLocaleString()}.`, 'good');
      return;
    }
    case 'build-site': {
      const near = d.location ? ctx.content.get('locations', d.location) : undefined;
      if (!near || near.layer !== 'baseline') { ctx.log('Choose a baseline location to build near.', 'warn'); return; }
      if (!chargeBudget(ctx, pid, 2_000_000)) return;
      const reg = ensureRegistry(w);
      const n = reg.sites.length + 1;
      const site: LocationDef = {
        id: `player-site-${n}`, name: d.name ?? `Site-${900 + n}`, designation: `Site-${900 + n}`, kind: 'site', layer: 'baseline', region: near.region,
        coords: [near.coords[0] + 0.3, near.coords[1] + 0.2], cover: 'Front-company industrial park', description: 'A Site commissioned by Overwatch Command.',
        template: 'facility', sectors: ['entrance', 'security', 'research', 'containment', 'containment', 'medical', 'storage', 'unit-bio', 'barracks'],
        control: 'foundation', access: 'restricted', clearanceToEnter: 1, population: 60, veilRule: 'covert', field: { network: true }, contains: [],
      };
      reg.sites.push(site);
      ctx.content.put('locations', site);
      ctx.emit({ type: 'site-built', location: site.id });
      ctx.log(`${site.name} is commissioned near ${near.name}.`, 'good');
      return;
    }
    case 'decommission': {
      if (!d.location || !ctx.content.has('locations', d.location)) { ctx.log('Unknown location.', 'warn'); return; }
      const st: LocationState = locationState(w, ctx.content, d.location);
      st.control = 'none';
      st.population = 0;
      ctx.log(`${ctx.content.get('locations', d.location)!.name} is decommissioned.`, 'info');
      return;
    }
    case 'warhead': {
      if (!d.location) { ctx.log('Name an Area.', 'warn'); return; }
      const err = armWarhead(ctx, d.location);
      if (err) ctx.log(err, 'warn');
      return;
    }
    case 'disperse': {
      const cls = d.drug ?? 'E';
      const scope = d.scope ?? 'global';
      const cost = scope === 'global' ? (cls === 'G' ? 2_000_000 : 750_000) : 60_000;
      if (!chargeBudget(ctx, pid, cost)) return;
      const gain = scope === 'global' ? (cls === 'G' ? 40 : cls === 'E' ? 25 : 15) : 8;
      const region = ctx.content.get('locations', w.get(pid, 'Position')?.district ?? '')?.region;
      adjustVeil(w, gain, scope === 'regional' ? region : undefined);
      ctx.emit({ type: 'amnestic-dispersal', drug: cls, scope, by: pid });
      if (cls === 'G') {
        const seat = c.playerSeat ? c.seats[c.playerSeat - 1] : undefined;
        if (seat) { seat.violations++; seat.evidence++; }
        ctx.emit({ type: 'ethics-violation', by: pid, target: 0, violation: 'global Class-G dispersal on non-anomalous populations' });
        ctx.log('A global Class-G dispersal. The Ethics Committee will remember, even if no one else does.', 'warn');
      }
      ctx.log(`Class-${cls} ${scope} dispersal complete. Veil Integrity ${w.res('veil').global.toFixed(1)}%.`, 'good');
      return;
    }
    case 'treaty': {
      const goi = d.goi ?? 'goc';
      if (!ctx.content.has('gois', goi)) { ctx.log('Unknown faction.', 'warn'); return; }
      const v = shiftRelation(w, ctx.content, 'foundation', goi, 30);
      if (goi === 'goc') adjustVeil(w, 3);
      ctx.log(`Treaty signed with ${ctx.content.get('gois', goi)!.name}. Relations now ${v}.`, 'good');
      return;
    }
    case 'vote': {
      const seed = d.seed ? ctx.content.get('scp001Seeds', d.seed) : undefined;
      if (!seed) { ctx.log(`Name an SCP-001 proposal: ${ctx.content.ids('scp001Seeds').join(', ')}.`, 'warn'); return; }
      const rng = ctx.rng(`vote:${seed.id}`);
      let yes = 0;
      for (const s of c.seats) {
        if (s.holder === 'player' || s.holder === 'puppet') yes++;
        else if (s.holder === 'npc' && rng.chance(0.35 + (100 - s.loyalty) / 200)) yes++;
      }
      if (c.administrator.holder === 'player') yes = Math.max(yes, 7);
      const passed = yes >= 7;
      c.votes.push({ motion: `SCP-001 consensus: ${seed.id}`, tick: ctx.tick, passed });
      if (passed) {
        w.res('config').scp001 = [seed.id];
        for (const f of seed.flags ?? []) setFlag(w, f);
        ctx.log(`Consensus reality vote passes ${yes}–${SEATS - yes}. SCP-001 is "${seed.title}".`, 'warn');
        ctx.emit({ type: 'scp001-changed', seed: seed.id });
      } else ctx.log(`The motion fails ${yes}–${SEATS - yes}.`, 'bad');
      return;
    }
    case 'archon': {
      setFlag(w, 'scp4494Contained', !!d.contain);
      ctx.log(d.contain ? 'SCP-4494 is contained. Within minutes, police forget how to police.' : 'SCP-4494 containment is released. The fallout begins to ease.', 'warn');
      return;
    }
    case 'mobilize': {
      if (!d.mtf || !ctx.content.has('mtfs', d.mtf) || !d.location) { ctx.log('mobilize <mtf> <location>', 'warn'); return; }
      requestDispatch(ctx, d.mtf, d.location, 'Overwatch directive', 'general', undefined, 30);
      return;
    }
  }
}

function councilDaily(ctx: Ctx): void {
  const w = ctx.world;
  if (!w.hasRes('council')) return;
  const c = council(w);
  const rng = ctx.rng('council');
  for (const s of c.seats) {
    if (s.holder === 'npc' && rng.chance(0.001)) {
      s.holder = 'vacant';
      const npc = s.entity !== undefined && w.isAlive(s.entity) ? w.get(s.entity, 'Npc') : undefined;
      if (npc) npc.role = 'staff';
      s.entity = undefined;
      ctx.log(`Rumour from Site-01: O5-${s.seat} has retired. A seat is vacant.`, 'info');
    }
  }
  const pid = w.res('config').playerId;
  if (pid && holdsOverwatch(w, pid)) {
    const wallet = w.get(pid, 'Wallet');
    const eco = w.res('economy');
    if (wallet) { wallet.budget += eco.frontCompanyIncome + 25000; eco.treasury += eco.frontCompanyIncome; }
    const seat = c.playerSeat ? c.seats[c.playerSeat - 1] : undefined;
    if (seat && seat.evidence >= 3 && !isMember(w, pid, 'ethics-committee')) {
      requestDispatch(ctx, 'omega-1', w.get(pid, 'Position')?.district ?? 'site-01', 'Ethics Committee Primary Action against an Overseer', 'ethics-violation', pid, 60);
      seat.evidence = 0;
    }
  }
}

export function installGovernance(k: Kernel): void {
  k.install('governance', () => {
    k.handle('ascend', handleAscend);
    k.handle('investigate', handleInvestigate);
    k.handle('blackmail', handleBlackmail);
    k.handle('overwatch', handleOverwatch);
    k.addSystem({ name: 'council.daily', stage: 'post', every: TICKS_PER_DAY, run: councilDaily });
    k.on('district-generated', (ctx, e) => { if (e.location === 'site-01') spawnOverseers(ctx); });
    k.on('death', (ctx, e) => {
      const w = ctx.world;
      if (!w.hasRes('council')) return;
      const s = council(w).seats.find((x) => x.entity === e.entity && x.holder === 'npc');
      if (!s) return;
      s.holder = 'vacant';
      s.entity = undefined;
      s.vacatedBy = e.source as EntityId;
      ctx.emit({ type: 'o5-killed', seat: s.seat, by: e.source });
      ctx.log(`O5-${s.seat} is dead. The seat stands empty.`, 'bad');
      if (e.source && w.has(e.source as EntityId, 'Player')) {
        requestDispatch(ctx, 'alpha-1', 'site-01', 'an Overseer has been assassinated', 'o5-threat', e.source as EntityId, 5);
      }
    });
    k.on('ethics-violation', (ctx, e) => {
      const w = ctx.world;
      if (!w.hasRes('council')) return;
      const s = council(w).seats.find((x) => x.entity === e.target && (x.holder === 'npc' || x.holder === 'puppet'));
      if (s) s.leverage++;
    });
  });
}

