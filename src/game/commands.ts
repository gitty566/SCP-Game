/**
 * The command language: one parser shared by the terminal client, the browser
 * client and the test-suite fuzzer. Each command either answers immediately
 * (no time passes) or queues engine actions and advances the clock.
 */
import type { EntityId } from '../core/components.ts';
import type { Action } from '../core/kernel.ts';
import type { Route } from '../content/types.ts';
import type { Game } from './game.ts';
import { DIR_NAMES, chebyshev, findPath, tileAt } from '../core/grid.ts';
import { TICKS_PER_HOUR, formatDuration } from '../core/time.ts';
import { findItem, joinFaction, defect, installAugment, canInstall, ABILITIES, isHostile, reputation, publicFactions } from '../actors/index.ts';
import { stepBlocked, checkMundaneAccess, travelTicks, wayGateNear, wayDestination, checkKnock, MUNDANE_LAYERS } from '../atlas/index.ts';
import { listingFor, featuresNearActor, refreshMissions, SETTINGS, type Setting, metric } from '../sandbox/index.ts';
import { codexEntry, scpDef, DEATH_PATH_TEXT, holdsOverwatch } from '../registry/index.ts';
import { kantReadingAt, akivaReading, getField, recall, knowsRitual } from '../parascience/index.ts';
import { carriedTagged } from '../parascience/items.ts';
import { describeEntity, perceives, hostilesInView, VIEW_RADIUS } from './view.ts';
import { PRESETS, presetById } from './presets.ts';

export interface CommandResult { lines: string[]; ticks: number }
interface Ctx { game: Game; args: string[]; raw: string }
interface Command { names: string[]; usage: string; help: string; group: string; run(c: Ctx): CommandResult | string[] | string }

const out = (lines: string[] | string, ticks = 0): CommandResult => ({ lines: Array.isArray(lines) ? lines : [lines], ticks });

function act(game: Game, a: Omit<Action, 'actor'>, ticks = 1): CommandResult {
  game.kernel.queue({ ...a, actor: game.player } as Action);
  const n = game.advance(ticks);
  return { lines: [], ticks: n };
}

function here(game: Game) {
  const w = game.world;
  const p = w.get(game.player, 'Position');
  return { w, p, map: p ? w.res('maps')[p.district] : undefined };
}

/** Resolve an entity by '#id', name/title fragment, or 'nearest'/'hostile'. Closest match wins. */
export function resolveTarget(game: Game, query: string | undefined, pred?: (id: EntityId) => boolean): EntityId | null {
  const { w, p } = here(game);
  if (!p) return null;
  const candidates = w.entitiesIn(p.district).filter((id) => id !== game.player && (w.has(id, 'Health') || w.has(id, 'ItemPile')) && perceives(game, id) && (!pred || pred(id)));
  const dist = (id: EntityId) => { const q = w.get(id, 'Position')!; return chebyshev(p.x, p.y, q.x, q.y); };
  candidates.sort((a, b) => dist(a) - dist(b) || a - b);
  if (!query || query === 'nearest' || query === 'it' || query === 'them') return candidates.find((id) => !w.get(id, 'Health')?.dead) ?? null;
  if (query === 'hostile' || query === 'enemy') return hostilesInView(game, VIEW_RADIUS).sort((a, b) => dist(a) - dist(b))[0] ?? null;
  const num = Number(query.replace(/^#/, ''));
  if (Number.isInteger(num) && candidates.includes(num)) return num;
  const q = query.toLowerCase();
  return candidates.find((id) => describeEntity(game, id).toLowerCase().includes(q)) ?? candidates.find((id) => (w.get(id, 'Anomaly')?.scp ?? '').includes(q)) ?? null;
}

export function resolveLocation(game: Game, query: string): string | null {
  const q = query.toLowerCase().trim();
  const all = game.content.list('locations');
  return all.find((l) => l.id === q)?.id
    ?? all.find((l) => l.designation?.toLowerCase() === q)?.id
    ?? all.find((l) => l.name.toLowerCase() === q)?.id
    ?? all.find((l) => l.name.toLowerCase().includes(q) || l.id.includes(q))?.id ?? null;
}

function resolveFaction(game: Game, query: string): string | null {
  const q = query.toLowerCase();
  const all = game.content.list('gois');
  return all.find((g) => g.id === q)?.id ?? all.find((g) => g.short?.toLowerCase() === q)?.id ?? all.find((g) => g.name.toLowerCase().includes(q) || g.id.includes(q))?.id ?? null;
}

function itemQuery(game: Game, q: string | undefined) {
  return q ? findItem(game.world, game.player, q, game.content) : undefined;
}

/** Auto-walk toward a tile, one tick per step, interrupted by danger. */
export function walk(game: Game, tx: number, ty: number, adjacent: boolean, maxSteps = 300): CommandResult {
  let ticks = 0;
  const startHp = game.world.get(game.player, 'Health')?.hp ?? 0;
  const seen = new Set(hostilesInView(game));
  for (let i = 0; i < maxSteps; i++) {
    const { w, p, map } = here(game);
    if (!p || !map || game.isDead()) break;
    const d = chebyshev(p.x, p.y, tx, ty);
    if (d === 0 || (adjacent && d <= 1)) return out(ticks ? [] : ['You are already there.'], ticks);
    const path = findPath(map, p.x, p.y, tx, ty, (x, y) => stepBlocked(w, game.content, game.player, x, y) === null, 6000);
    if (!path || !path.length) return out('No path.', ticks);
    const [nx, ny] = path[0];
    if (adjacent && nx === tx && ny === ty) return out([], ticks);
    game.kernel.queue({ type: 'move', actor: game.player, data: { dx: nx - p.x, dy: ny - p.y } });
    ticks += game.advance(1);
    if ((w.get(game.player, 'Health')?.hp ?? 0) < startHp) return out('You stop — you are hurt.', ticks);
    const now = hostilesInView(game);
    if (now.some((h) => !seen.has(h))) return out(`You stop: ${describeEntity(game, now.find((h) => !seen.has(h))!)} is here.`, ticks);
  }
  return out([], ticks);
}

function featureTarget(game: Game, kind: string): { x: number; y: number } | null {
  const { p, map } = here(game);
  if (!p || !map) return null;
  const aliases: Record<string, string[]> = { exit: ['exit'], way: ['way'], gate: ['way'], terminal: ['terminal'], shop: ['shop', 'auction', 'restaurant', 'insurer'], auction: ['auction'], restaurant: ['restaurant'], insurer: ['insurer'], clinic: ['clinic'], workshop: ['workshop'], refinery: ['refinery'], 914: ['refinery'], altar: ['altar'], warhead: ['warhead'], office: ['office'], overwatch: ['overwatch'], archive: ['archive'] };
  const kinds = aliases[kind] ?? [kind];
  const fs = map.features.filter((f) => kinds.includes(f.kind) || f.ref === kind || (f.label ?? '').toLowerCase().includes(kind));
  fs.sort((a, b) => chebyshev(a.x, a.y, p.x, p.y) - chebyshev(b.x, b.y, p.x, p.y));
  return fs[0] ?? null;
}

const fmtMoney = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

// ------------------------------------------------------------------ command table
export const COMMANDS: Command[] = [
  // ---- movement & time
  { names: ['move', 'go', 'm'], group: 'Movement', usage: 'move <n|s|e|w|ne|nw|se|sw>', help: 'Step one tile (bump into a hostile to attack).', run: ({ game, args }) => step(game, args[0]) },
  { names: ['goto', 'walk'], group: 'Movement', usage: 'goto <x> <y> | goto <exit|way|terminal|shop|refinery|…>', help: 'Walk to a tile or the nearest feature of a kind.', run: ({ game, args }) => {
    if (args.length >= 2 && !Number.isNaN(Number(args[0]))) return walk(game, Number(args[0]), Number(args[1]), false);
    const f = featureTarget(game, (args[0] ?? 'exit').toLowerCase());
    if (!f) return out(`No ${args[0]} here.`);
    const { map } = here(game);
    const passable = map && !['T', 'N', '$', '%', '&', '^', 'R', 'W', '0', '['].includes(tileAt(map, f.x, f.y));
    return walk(game, f.x, f.y, !passable);
  } },
  { names: ['wait', 'rest', '.', 'z'], group: 'Movement', usage: 'wait [minutes|until healed]', help: 'Let time pass (interrupted by danger).', run: ({ game, args }) => {
    const n = args[0] === 'healed' || args[0] === 'until' ? 8 * TICKS_PER_HOUR : Math.max(1, Math.min(7 * 24 * 60, Number(args[0] ?? 1) || 1));
    const healed = args[0] === 'healed' || args[0] === 'until';
    const t = game.advance(n, { interruptible: true, until: healed ? () => { const h = game.world.get(game.player, 'Health'); return !!h && h.hp >= h.maxHp; } : undefined });
    return out(t > 1 ? `${formatDuration(t)} pass.` : [], t);
  } },
  // ---- looking
  { names: ['look', 'l'], group: 'Information', usage: 'look [target]', help: 'Describe your surroundings or a target.', run: ({ game, args }) => look(game, args.join(' ')) },
  { names: ['scan'], group: 'Information', usage: 'scan', help: 'Read Kant / EVE / Akiva sensors you carry.', run: ({ game }) => scan(game) },
  { names: ['status', 'char', 'sheet', 'c'], group: 'Information', usage: 'status', help: 'Character sheet.', run: ({ game }) => sheet(game) },
  { names: ['inventory', 'inv', 'i'], group: 'Items', usage: 'inventory', help: 'List your items.', run: ({ game }) => inventoryLines(game) },
  { names: ['world', 'veil', 'news'], group: 'Information', usage: 'world', help: 'Era, Veil, K-Class state, world metrics and GoI activity.', run: ({ game }) => worldLines(game) },
  { names: ['factions', 'rep'], group: 'Factions', usage: 'factions', help: 'Your memberships, reputation and wanted levels.', run: ({ game }) => factionLines(game) },
  { names: ['codex', 'database', 'db'], group: 'Anomalies', usage: 'codex [scp-id]', help: 'SCP database, redacted by your clearance.', run: ({ game, args }) => codex(game, args[0]) },
  { names: ['blueprint', 'inspect'], group: 'Anomalies', usage: 'blueprint <target>', help: 'Pataphysical inspection of the data beneath an entity (Pataphysics staff, Type Ochre).', run: ({ game, args }) => blueprint(game, args.join(' ')) },
  { names: ['help', 'h', '?'], group: 'Information', usage: 'help [command]', help: 'This help.', run: ({ args }) => helpLines(args[0]) },
  // ---- items
  { names: ['take', 'get', 'pickup', 'g'], group: 'Items', usage: 'take', help: 'Pick up items here.', run: ({ game }) => act(game, { type: 'pickup' }) },
  { names: ['drop'], group: 'Items', usage: 'drop <item>', help: 'Drop an item.', run: ({ game, args }) => { const s = itemQuery(game, args.join(' ')); return s ? act(game, { type: 'drop', data: { uid: s.uid } }) : out('You do not have that.'); } },
  { names: ['equip', 'wield', 'wear'], group: 'Items', usage: 'equip <item>', help: 'Equip a weapon, armour or optics.', run: ({ game, args }) => { const s = itemQuery(game, args.join(' ')); return s ? act(game, { type: 'equip', data: { uid: s.uid } }) : out('You do not have that.'); } },
  { names: ['unequip', 'remove'], group: 'Items', usage: 'unequip <hand|body|eyes|head>', help: 'Unequip a slot.', run: ({ game, args }) => act(game, { type: 'unequip', data: { slot: args[0] ?? 'hand' } }) },
  { names: ['use', 'drink', 'inject', 'administer', 'apply'], group: 'Items', usage: 'use <item> [on <target>] [<mg>mg] [oral|iv|inhalant] [about <subject>]', help: 'Use a consumable, drug kit, chronicle or sensor; drugs can target others.', run: ({ game, args }) => useCmd(game, args) },
  // ---- combat & abilities
  { names: ['attack', 'a', 'fire', 'shoot', 'hit'], group: 'Combat', usage: 'attack [target]', help: 'Attack a target (default: nearest hostile).', run: ({ game, args }) => {
    const t = resolveTarget(game, args.join(' ') || 'hostile') ?? resolveTarget(game, args.join(' ') || undefined);
    return t === null ? out('No target.') : act(game, { type: 'attack', data: { target: t } });
  } },
  { names: ['ability', 'ab'], group: 'Abilities', usage: 'ability <id> [target] | abilities', help: 'Use an overlay/augment ability.', run: ({ game, args }) => {
    if (!args[0]) return abilityLines(game);
    const id = Object.keys(ABILITIES).find((k) => k.startsWith(args[0])) ?? args[0];
    const t = args[1] ? resolveTarget(game, args.slice(1).join(' ')) : (ABILITIES[id]?.needsTarget ? resolveTarget(game, undefined) : null);
    return act(game, { type: 'ability', data: { ability: id, target: t ?? undefined, as: args[1] } });
  } },
  { names: ['abilities'], group: 'Abilities', usage: 'abilities', help: 'List your abilities.', run: ({ game }) => abilityLines(game) },
  { names: ['edit', 'bend'], group: 'Abilities', usage: 'edit <mend|blink|harm|unmake|shape|conjure|rewrite> [target | x y | dir]', help: 'Ontokinesis (Type Green): Bretons against the limiting Hume.', run: ({ game, args }) => editCmd(game, args) },
  { names: ['cast'], group: 'Abilities', usage: 'cast <ritual> [target]', help: 'Perform a ritual you know (EVE, Akiva or blood).', run: ({ game, args }) => {
    const r = game.content.list('rituals').find((x) => x.id.startsWith(args[0] ?? '') || x.name.toLowerCase().includes((args[0] ?? '').toLowerCase()));
    if (!r) return ritualLines(game);
    const t = args[1] ? resolveTarget(game, args.slice(1).join(' ')) : (r.effect.kind === 'harm' || r.effect.kind === 'bind' || r.effect.kind === 'transfer' ? resolveTarget(game, 'hostile') : null);
    return act(game, { type: 'cast', data: { ritual: r.id, target: t ?? undefined } });
  } },
  { names: ['rituals'], group: 'Abilities', usage: 'rituals', help: 'List rituals and whether you know them.', run: ({ game }) => ritualLines(game) },
  { names: ['pray'], group: 'Abilities', usage: 'pray', help: 'Charge your faith from the local Akiva field.', run: ({ game }) => act(game, { type: 'pray' }, 10) },
  { names: ['bloodlet'], group: 'Abilities', usage: 'bloodlet <target> [amount]', help: 'Ortothan bloodletting: give your blood to sustain another.', run: ({ game, args }) => { const t = resolveTarget(game, args[0]); return t === null ? out('No one to give blood to.') : act(game, { type: 'bloodlet', data: { target: t, amount: Number(args[1] ?? 8) } }); } },
  { names: ['resonate'], group: 'Abilities', usage: 'resonate', help: 'Convert Everhart Resonator charge into EVE.', run: ({ game }) => act(game, { type: 'resonate' }) },
  { names: ['install', 'augment'], group: 'Abilities', usage: 'install <augment> | augments', help: 'Install an augment (cybernetic, thaumaturgy, sarkic, mnestic, psionic, ontokinetic…).', run: ({ game, args }) => {
    if (!args[0]) return augmentLines(game);
    const a = game.content.list('augments').find((x) => x.id.startsWith(args[0]) || x.name.toLowerCase().includes(args.join(' ').toLowerCase()));
    if (!a) return out('Unknown augment. Try "augments".');
    const err = installAugment(game.kernel.ctx(), game.player, a.id);
    game.kernel.flushEvents();
    return err ? out(err) : act(game, { type: 'wait' }, 60);
  } },
  { names: ['augments'], group: 'Abilities', usage: 'augments', help: 'List augment trees.', run: ({ game }) => augmentLines(game) },
  // ---- social
  { names: ['talk', 't', 'speak'], group: 'Social', usage: 'talk [target]', help: 'Talk to someone nearby.', run: ({ game, args }) => { const t = resolveTarget(game, args.join(' ') || undefined, (id) => !game.world.get(id, 'Health')?.dead); return t === null ? out('No one to talk to.') : act(game, { type: 'talk', data: { target: t } }); } },
  { names: ['join'], group: 'Factions', usage: 'join <faction> [covert]', help: 'Join a faction (at its office, or anywhere if trusted).', run: ({ game, args }) => {
    const covert = args.includes('covert');
    const f = resolveFaction(game, args.filter((a) => a !== 'covert').join(' '));
    if (!f) return out('Unknown faction.');
    const nearOffice = featuresNearActor(game.world, game.player, ['office'], 3).some((x) => x.ref === f);
    if (!nearOffice && reputation(game.world, game.player, f) < 30) return out('Find one of their offices or recruiters (or earn 30 reputation) first.');
    const err = joinFaction(game.kernel.ctx(), game.player, f, { covert });
    game.kernel.flushEvents();
    refreshMissions(game.kernel.ctx());
    return out(err ?? `You join ${game.content.get('gois', f)?.name}${covert ? ' — covertly' : ''}.`);
  } },
  { names: ['defect'], group: 'Factions', usage: 'defect <from> <to>', help: 'Betray one faction for another.', run: ({ game, args }) => {
    const from = resolveFaction(game, args[0] ?? ''), to = resolveFaction(game, args[1] ?? '');
    if (!from || !to) return out('defect <from> <to>');
    const err = defect(game.kernel.ctx(), game.player, from, to);
    game.kernel.flushEvents();
    return out(err ?? 'Done.');
  } },
  // ---- atlas
  { names: ['atlas', 'map', 'destinations'], group: 'Travel', usage: 'atlas [filter]', help: 'Destinations reachable by mundane travel, with times and access.', run: ({ game, args }) => atlasLines(game, args.join(' ')) },
  { names: ['travel', 'fly', 'drive'], group: 'Travel', usage: 'travel <location> [infiltrate]', help: 'Travel to a location (from a facility exit, or anywhere in a city).', run: ({ game, args }) => {
    const infiltrate = args.includes('infiltrate');
    const dest = resolveLocation(game, args.filter((a) => a !== 'infiltrate').join(' '));
    if (!dest) return out('Unknown destination. Try "atlas".');
    const r = act(game, { type: 'travel', data: { to: dest, infiltrate } });
    if (game.world.has(game.player, 'Transit')) r.ticks += game.advance(30 * 24 * 60, { until: () => !game.world.has(game.player, 'Transit') });
    return r;
  } },
  { names: ['knock', 'way'], group: 'Travel', usage: 'knock', help: 'Open the Way you are standing at.', run: ({ game }) => {
    const gate = wayGateNear(game.world, game.player);
    if (!gate) { const f = featureTarget(game, 'way'); return out(f ? `The nearest Way is at ${f.x},${f.y} ("goto way").` : 'There is no Way here.'); }
    const r = act(game, { type: 'knock' });
    if (game.world.has(game.player, 'Transit')) r.ticks += game.advance(10000, { until: () => !game.world.has(game.player, 'Transit') });
    return r;
  } },
  // ---- facility
  { names: ['lockdown', 'seal'], group: 'Facility', usage: 'lockdown', help: 'Seal self-sealing Units (terminal + clearance 2, or from inside).', run: ({ game }) => act(game, { type: 'lockdown' }) },
  { names: ['lift', 'unseal'], group: 'Facility', usage: 'lift', help: 'Lift a lockdown (decontamination cycle follows).', run: ({ game }) => act(game, { type: 'lift-lockdown' }) },
  { names: ['arm'], group: 'Facility', usage: 'arm', help: 'Arm an Area\'s nuclear fail-safe (at the console).', run: ({ game }) => act(game, { type: 'warhead-arm' }) },
  { names: ['disarm'], group: 'Facility', usage: 'disarm', help: 'Disarm the fail-safe.', run: ({ game }) => act(game, { type: 'warhead-disarm' }) },
  { names: ['contain', 'recontain'], group: 'Anomalies', usage: 'contain [target]', help: 'Attempt recontainment of an adjacent loose anomaly.', run: ({ game, args }) => { const t = resolveTarget(game, args.join(' ') || undefined, (id) => game.world.has(id, 'Anomaly')); return t === null ? out('No anomaly here.') : act(game, { type: 'contain', data: { target: t } }); } },
  { names: ['study', 'research'], group: 'Anomalies', usage: 'study <scp-id>', help: 'Research an SCP at a terminal (clearance-gated).', run: ({ game, args }) => act(game, { type: 'study', data: { scp: normScp(args[0]) } }, 30) },
  { names: ['discover', 'catalogue'], group: 'Anomalies', usage: 'discover', help: 'Catalogue a new (procedural) anomaly from a Site terminal.', run: ({ game }) => act(game, { type: 'discover' }, 60) },
  { names: ['test', 'isorropia'], group: 'Anomalies', usage: 'test <scp-a> <scp-b>', help: 'Project Isorropia cross-test (research terminal, clearance 3).', run: ({ game, args }) => act(game, { type: 'cross-test', data: { a: normScp(args[0]), b: normScp(args[1]) } }, 60) },
  { names: ['sabotage', 'release'], group: 'Anomalies', usage: 'sabotage [scp-id]', help: 'Trigger a containment breach from a terminal (hacking or clearance 4).', run: ({ game, args }) => act(game, { type: 'sabotage', data: { scp: args[0] ? normScp(args[0]) : undefined } }) },
  { names: ['record', 'film'], group: 'Veil', usage: 'record', help: 'Record a visible anomaly as evidence.', run: ({ game }) => act(game, { type: 'record' }) },
  { names: ['leak'], group: 'Veil', usage: 'leak', help: 'Leak evidence to the public (drains Veil Integrity).', run: ({ game }) => act(game, { type: 'leak' }, 10) },
  { names: ['harvest'], group: 'Anomalies', usage: 'harvest', help: 'Harvest Y-909 from SCP-3000 (Bay of Bengal, clearance 4).', run: ({ game }) => act(game, { type: 'harvest' }, 120) },
  { names: ['activate', 'activate2000', 'scp-2000'], group: 'Endgame', usage: 'activate', help: 'Activate SCP-2000 to reverse a recoverable K-Class scenario (Yellowstone).', run: ({ game }) => act(game, { type: 'activate-2000' }, 60) },
  // ---- economy
  { names: ['shop', 'menu', 'browse'], group: 'Economy', usage: 'shop', help: 'See what the shop, auction, restaurant, insurer, workshop or SCP-914 here offers.', run: ({ game }) => shopLines(game) },
  { names: ['buy', 'bid', 'order', 'eat', 'insure'], group: 'Economy', usage: 'buy <number|item>', help: 'Buy from the listing here.', run: ({ game, args }) => buyCmd(game, args.join(' ')) },
  { names: ['sell'], group: 'Economy', usage: 'sell <item>', help: 'Sell an item to a vendor or MC&D.', run: ({ game, args }) => { const s = itemQuery(game, args.join(' ')); return s ? act(game, { type: 'sell', data: { uid: s.uid } }) : out('You do not have that.'); } },
  { names: ['craft', 'make'], group: 'Economy', usage: 'craft <recipe>', help: 'Craft paratech at a workshop, altar or clinic.', run: ({ game, args }) => args[0] ? act(game, { type: 'craft', data: { recipe: resolveRecipe(game, args.join(' ')) } }, 30) : shopLines(game) },
  { names: ['refine', '914'], group: 'Economy', usage: 'refine <item> <rough|coarse|1:1|fine|very fine>', help: 'Feed an item to SCP-914.', run: ({ game, args }) => {
    const setting = SETTINGS.find((s) => args.join(' ').toLowerCase().endsWith(s)) as Setting | undefined;
    if (!setting) return out(`Settings: ${SETTINGS.join(', ')}.`);
    const name = args.join(' ').slice(0, -setting.length).trim();
    const s = itemQuery(game, name);
    return s ? act(game, { type: 'refine', data: { uid: s.uid, setting } }, 10) : out('You do not have that.');
  } },
  // ---- missions
  { names: ['missions', 'jobs', 'board'], group: 'Missions', usage: 'missions', help: 'Your factions\' mission boards.', run: ({ game }) => missionLines(game) },
  { names: ['accept'], group: 'Missions', usage: 'accept <id>', help: 'Accept a mission.', run: ({ game, args }) => act(game, { type: 'accept', data: { mission: Number(args[0]) } }) },
  // ---- governance
  { names: ['council', 'o5'], group: 'Overwatch', usage: 'council', help: 'The O5 Council and your path to it.', run: ({ game }) => councilLines(game) },
  { names: ['investigate'], group: 'Overwatch', usage: 'investigate <seat>', help: 'Dig for ethics violations by an Overseer (terminal, clearance 4).', run: ({ game, args }) => act(game, { type: 'investigate', data: { seat: Number(args[0]) } }, 60) },
  { names: ['blackmail'], group: 'Overwatch', usage: 'blackmail <seat>', help: 'Use a dossier to gain leverage over an Overseer.', run: ({ game, args }) => act(game, { type: 'blackmail', data: { seat: Number(args[0]) } }, 30) },
  { names: ['ascend'], group: 'Overwatch', usage: 'ascend <merit|ethics|usurp|shadow> [seat]', help: 'Claim an O5 seat (or the Administrator\'s chair).', run: ({ game, args }) => act(game, { type: 'ascend', data: { path: args[0], seat: Number(args[1]) || undefined } }) },
  { names: ['overwatch', 'ow'], group: 'Overwatch', usage: 'overwatch <budget|fund N|build <near> [name]|decommission <loc>|warhead <area>|disperse <E|A|G> [global|regional]|treaty <goi>|vote <seed>|archon <contain|release>|mobilize <mtf> <loc>>', help: 'Grand-strategy commands for Overseers.', run: ({ game, args }) => overwatchCmd(game, args) },
  // ---- eras & death
  { names: ['era', 'timeline'], group: 'Time', usage: 'era', help: 'Current era and GoI roster changes.', run: ({ game }) => eraLines(game) },
  { names: ['timejump', 'jump'], group: 'Time', usage: 'timejump <I|II|III|IV|V|VI>', help: 'RCT-Δt temporal displacement (requires a temporal sink).', run: ({ game, args }) => act(game, { type: 'timejump', data: { era: (args[0] ?? '').toUpperCase() } }) },
  { names: ['continue'], group: 'Death', usage: 'continue <path>', help: 'Choose how your story continues after death.', run: ({ game, args }) => {
    const path = args[0] as never;
    game.kernel.queue({ type: 'continue', actor: game.player, data: { path } });
    game.kernel.step();
    return out([], 1);
  } },
  { names: ['newlife', 'reincarnate'], group: 'Death', usage: 'newlife [preset]', help: 'After a legacy death: begin a new character in the same world.', run: ({ game, args }) => {
    if (game.hasPlayer()) return out('You are still somebody.');
    const p = presetById(args[0] ?? '') ?? PRESETS[0];
    game.spawnCharacter({ species: p.species, overlays: p.overlays, occupation: p.occupation });
    refreshMissions(game.kernel.ctx());
    return out(`A new life begins: ${p.title}.`);
  } },
];

const DIR_KEYS = new Map(Object.entries(DIR_NAMES));
const BY_NAME = new Map<string, Command>();
for (const c of COMMANDS) for (const n of c.names) BY_NAME.set(n, c);

function normScp(s: string | undefined): string {
  if (!s) return '';
  const t = s.toLowerCase().replace(/^scp-?/, '');
  return `scp-${t}`;
}

function resolveRecipe(game: Game, q: string): string {
  const r = game.content.economy?.recipes.find((x) => x.id === q || x.id.endsWith(q) || x.output === q || x.name.toLowerCase().includes(q.toLowerCase()));
  return r?.id ?? q;
}

function step(game: Game, dir: string | undefined): CommandResult {
  const d = DIR_KEYS.get((dir ?? '').toLowerCase());
  if (!d) return out('Which direction? n s e w ne nw se sw');
  const { w, p } = here(game);
  if (!p) return out('You are not anywhere.');
  const tx = p.x + d[0], ty = p.y + d[1];
  const blocker = w.at(p.district, tx, ty).find((id) => w.has(id, 'Blocker') && w.has(id, 'Health') && !w.get(id, 'Health')!.dead);
  if (blocker !== undefined && (isHostile(w, game.content, blocker, game.player) || (w.get(blocker, 'Anomaly')?.status ?? 'contained') !== 'contained')) {
    return act(game, { type: 'attack', data: { target: blocker } });
  }
  if (blocker !== undefined) return out(`${describeEntity(game, blocker)} is in the way. (talk ${blocker})`);
  return act(game, { type: 'move', data: { dx: d[0], dy: d[1] } });
}

function useCmd(game: Game, args: string[]): CommandResult {
  let mg: number | undefined;
  let route: Route | undefined;
  let subject: string | undefined;
  const words: string[] = [];
  let target: EntityId | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^\d+mg$/i.test(a)) mg = Number(a.slice(0, -2));
    else if (a === 'oral' || a === 'iv' || a === 'inhalant') route = a;
    else if (a === 'on' || a === 'to') { const t = resolveTarget(game, args.slice(i + 1).filter((x) => !/mg$|^(oral|iv|inhalant)$/.test(x)).join(' ')); target = t ?? undefined; break; }
    else if (a === 'about' || a === 'as') { subject = args.slice(i + 1).join(' '); break; }
    else words.push(a);
  }
  const s = itemQuery(game, words.join(' '));
  if (!s) return out('You do not have that.');
  return act(game, { type: 'use-item', data: { uid: s.uid, target, mg, route, subject } });
}

function editCmd(game: Game, args: string[]): CommandResult {
  const kind = args[0];
  if (!kind) return out('edit <mend|blink|harm|unmake|shape|conjure|rewrite> …');
  const { p } = here(game);
  if (!p) return out('You are nowhere.');
  const data: Record<string, unknown> = { kind };
  const d = DIR_KEYS.get((args[1] ?? '').toLowerCase());
  if (d) { data.x = p.x + d[0] * (kind === 'blink' ? 5 : 1); data.y = p.y + d[1] * (kind === 'blink' ? 5 : 1); }
  else if (args.length >= 3 && !Number.isNaN(Number(args[1]))) { data.x = Number(args[1]); data.y = Number(args[2]); }
  else if (kind === 'harm') { const t = resolveTarget(game, args.slice(1).join(' ') || 'hostile'); if (t === null) return out('No target.'); data.target = t; }
  else if (kind === 'conjure') data.item = args[1] ?? 'ration';
  return act(game, { type: 'reality-edit', data });
}

function look(game: Game, q: string): string[] {
  const { w, p, map } = here(game);
  if (!p) return ['You see only the inside of transit.'];
  if (q) {
    const t = resolveTarget(game, q);
    if (t === null) return ['You do not see that here.'];
    const lines = [describeEntity(game, t)];
    const an = w.get(t, 'Anomaly');
    if (an) {
      const e = codexEntry(w, game.content, game.player, an.scp);
      if (e) lines.push(`${e.designation} — ${e.title} [${e.classes}]`, e.body);
    }
    const mem = recall(w, t).filter((e) => !e.implicit).slice(-1)[0];
    if (mem && w.has(t, 'Npc')) lines.push(`They look like someone who remembers: "${mem.text}".`);
    return lines;
  }
  const loc = game.content.get('locations', p.district)!;
  const lines = [`${loc.designation ? `${loc.designation} — ` : ''}${loc.name}${loc.cover ? ` (cover: ${loc.cover})` : ''}`, loc.description];
  const zone = map?.zones.find((z) => p.x >= z.x && p.y >= z.y && p.x < z.x + z.w && p.y < z.y + z.h && z.kind !== 'cell');
  if (zone?.label) lines.push(`You are in: ${zone.label}${zone.sealed ? ' [SEALED]' : ''}.`);
  const fs = featuresNearActor(w, game.player, ['exit', 'way', 'terminal', 'warhead', 'refinery', 'shop', 'restaurant', 'insurer', 'auction', 'workshop', 'office', 'clinic', 'altar', 'archive', 'overwatch'], 3);
  if (fs.length) lines.push(`Nearby: ${fs.map((f) => f.label ?? f.kind).join('; ')}.`);
  const who = w.entitiesIn(p.district).filter((id) => id !== game.player && perceives(game, id) && w.has(id, 'Glyph') && chebyshev(w.get(id, 'Position')!.x, w.get(id, 'Position')!.y, p.x, p.y) <= 10);
  if (who.length) lines.push(`You see: ${who.slice(0, 10).map((id) => `${describeEntity(game, id)} #${id}`).join('; ')}.`);
  return lines;
}

function scan(game: Game): string[] {
  const { w, p } = here(game);
  if (!p) return ['No signal.'];
  const lines: string[] = [];
  if (carriedTagged(w, game.content, game.player, 'kant')) lines.push(`Kant Counter: ${kantReadingAt(w, p.district, p.x, p.y).toFixed(1)} Hm (baseline ${w.res('config').humeBaseline} Hm, fracture ${getField(w, p.district).fracture.toFixed(1)}).`);
  if (carriedTagged(w, game.content, game.player, 'eve')) lines.push(`EVE scanner: Aspect Radiation ${getField(w, p.district).arad.toFixed(1)}.`);
  if (carriedTagged(w, game.content, game.player, 'akiva')) lines.push(`Akiva Counter: ${akivaReading(w, p.district)} Ak${akivaReading(w, p.district) < 10 ? ' — DESPAIR ZONE' : ''}.`);
  return lines.length ? lines : ['You carry no sensors (Kant Counter, EVE scanner, Akiva Counter).'];
}

function sheet(game: Game): string[] {
  const w = game.world;
  const id = game.player;
  if (!game.hasPlayer()) return ['You are no one, for now. (newlife)'];
  const n = w.get(id, 'Name')!, a = w.get(id, 'Actor')!, st = w.get(id, 'Stats')!, sk = w.get(id, 'Skills')!;
  const h = w.get(id, 'Health')!, c = w.get(id, 'Cognition')!, t = w.get(id, 'Thauma')!, hu = w.get(id, 'Hume')!, career = w.get(id, 'Career')!;
  const sp = game.content.get('species', a.species);
  const lines = [
    `${n.name} — ${career.title} (${game.content.get('occupations', career.occupation)?.name ?? career.occupation})`,
    `${sp?.name ?? a.species}${a.overlays.length ? ` · ${a.overlays.map((o) => `${game.content.get('threatTypes', o)?.name} (${game.content.get('threatTypes', o)?.designation})`).join(', ')}` : ''} · age ${a.age}`,
    `HP ${Math.round(h.hp)}/${h.maxHp}  armour ${h.armor}  EVE ${Math.round(t.eve)}/${t.maxEve}  Bretons ${Math.round(hu.bretons)}/${hu.maxBretons}  h_i ${hu.hi} Hm  CRV ${c.crv}  mnestic ${c.mnestic}`,
    `STR ${st.str} AGI ${st.agi} INT ${st.int} WIL ${st.wil} CHA ${st.cha}   merit ${career.merit}   clearance ${w.get(id, 'Affiliation')!.clearance}`,
    `Skills: ${Object.entries(sk).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`,
    `Traits: ${w.get(id, 'Traits')!.list.join(', ')}`,
  ];
  const aug = w.get(id, 'Augments')?.installed ?? [];
  if (aug.length) lines.push(`Augments: ${aug.map((x) => game.content.get('augments', x)?.name ?? x).join(', ')}`);
  const pharma = w.get(id, 'Pharma');
  if (pharma?.doses.length) lines.push(`Active compounds: ${pharma.doses.map((d) => game.content.get('drugs', d.drug)?.class ?? d.drug).join(', ')}${pharma.seizureAt ? ' — SEIZURE PENDING' : ''}`);
  const mem = recall(w, id).filter((e) => !e.implicit).slice(-3);
  if (mem.length) lines.push(`Recent memories: ${mem.map((e) => `${e.text}${e.doubted ? ' (doubted)' : ''}${e.origin === 'implanted' ? ' (implanted?)' : ''}`).join(' / ')}`);
  return lines;
}

function inventoryLines(game: Game): string[] {
  const inv = game.world.get(game.player, 'Inventory');
  if (!inv || !inv.items.length) return ['You carry nothing.'];
  const equipped = new Set(Object.values(inv.equipped));
  return [`Cash ${fmtMoney(game.world.get(game.player, 'Wallet')?.cash ?? 0)}`, ...inv.items.map((s) => {
    const d = game.content.get('items', s.id);
    return `  ${d?.name ?? s.id}${s.qty > 1 ? ` ×${s.qty}` : ''}${s.charges !== undefined ? ` [${s.charges}]` : ''}${equipped.has(s.uid) ? ' (equipped)' : ''}${s.note ? ` — ${s.note}` : ''}`;
  })];
}

function worldLines(game: Game): string[] {
  const w = game.world;
  const m = w.res('metrics');
  const era = game.content.get('eras', w.res('era').current);
  const kc = w.res('kclass');
  const lines = [
    `${era?.name}. Veil Integrity ${w.res('veil').global.toFixed(1)}% (${w.res('veil').leaks} leaks, ${w.res('veil').coverups} cover-ups).`,
    `K-Class: ${kc.active.length ? kc.active.map((id) => game.content.get('kclass', id)?.code).join(', ') : 'none active'}${kc.recoveries ? ` — ${kc.recoveries} recoveries` : ''}.`,
    `Humanity ${metric(w, 'humanity', 100)} · habitability ${metric(w, 'habitability', 100)} · Earth destroyed ${metric(w, 'earthDestruction')}% · SCP-2317 chains ${metric(w, 'devourerChains', 6)} · HK pressure ${metric(w, 'hkPressure').toFixed(1)} · narrative instability ${metric(w, 'narrativeInstability').toFixed(1)} · replicators ${Math.round(metric(w, 'replicatorMass'))}`,
  ];
  const seeds = w.res('config').scp001;
  if (seeds.length) lines.push(`SCP-001: ${seeds.map((s) => game.content.get('scp001Seeds', s)?.title ?? s).join(', ')}.`);
  const gois = w.res('gois');
  const active = Object.entries(gois).filter(([, s]) => s.status === 'active' || s.status === 'splintered').sort((a, b) => b[1].strength - a[1].strength).slice(0, 8);
  lines.push(`Strongest GoIs: ${active.map(([id, s]) => `${game.content.get('gois', id)?.short ?? game.content.get('gois', id)?.name} ${Math.round(s.strength)}${s.lastOp ? ` (${s.lastOp})` : ''}`).join(', ')}.`);
  return lines;
}

function factionLines(game: Game): string[] {
  const aff = game.world.get(game.player, 'Affiliation');
  if (!aff) return ['You belong to no one.'];
  const lines = [`Memberships: ${aff.memberships.map((m) => `${game.content.get('gois', m.faction)?.name ?? m.faction}${m.covert ? ' (covert)' : ''} rank ${m.rank}`).join('; ') || 'none'}`];
  const reps = Object.entries(aff.reputation).filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  lines.push(`Reputation: ${reps.slice(0, 12).map(([f, v]) => `${game.content.get('gois', f)?.short ?? f} ${v > 0 ? '+' : ''}${v}`).join(', ') || 'none'}`);
  const wanted = Object.entries(aff.wanted);
  if (wanted.length) lines.push(`WANTED by: ${wanted.map(([f, v]) => `${game.content.get('gois', f)?.name ?? f} (${v})`).join(', ')}`);
  return lines;
}

function codex(game: Game, id?: string): string[] {
  if (id) {
    const e = codexEntry(game.world, game.content, game.player, normScp(id)) ?? codexEntry(game.world, game.content, game.player, id);
    return e ? [`${e.designation} — ${e.title}`, `[${e.classes}]`, e.body] : ['No such entry.'];
  }
  const all = [...game.content.list('scps'), ...game.world.res('registry').procedural.filter((p) => !game.content.has('scps', p.id))];
  return ['SCP Database (codex <id> to read):', ...all.map((d) => {
    const e = codexEntry(game.world, game.content, game.player, d.id)!;
    return `  ${d.designation.padEnd(14)} ${e.locked ? '[REDACTED]' : d.name}`;
  })];
}

function blueprint(game: Game, q: string): string[] {
  const w = game.world;
  const ab = w.get(game.player, 'Abilities')?.list ?? [];
  if (!ab.includes('inspect-blueprint') && (w.get(game.player, 'Narrative')?.weight ?? 0) < 5) return ['You would have to be outside the story to see that.'];
  const t = q ? resolveTarget(game, q) : game.player;
  if (t === null) return ['Nothing there.'];
  const snap = w.snapshot();
  const comps: Record<string, unknown> = {};
  for (const [name, list] of Object.entries(snap.components)) { const hit = list.find(([eid]) => eid === t); if (hit) comps[name] = hit[1]; }
  return [`[ENTITY #${t}]`, ...JSON.stringify(comps, null, 1).split('\n').slice(0, 60)];
}

function abilityLines(game: Game): string[] {
  const ab = game.world.get(game.player, 'Abilities');
  if (!ab?.list.length) return ['You have no special abilities.'];
  return ab.list.map((a) => a.startsWith('school:') ? `  ${a} — ritual school (see "rituals")` : `  ${a} — ${ABILITIES[a]?.description ?? ''}${(ab.cooldowns[a] ?? 0) > game.world.tick ? ` [recovering ${ab.cooldowns[a] - game.world.tick} min]` : ''}`);
}

function ritualLines(game: Game): string[] {
  return ['Rituals (cast <id> [target]):', ...game.content.list('rituals').map((r) => `  ${knowsRitual(game.world, game.player, r) ? '*' : ' '} ${r.id.padEnd(20)} ${r.school.padEnd(11)} EVE ${r.eveCost}${r.akivaCost ? ` faith ${r.akivaCost}` : ''}${r.hpCost ? ` blood ${r.hpCost}` : ''} — ${r.description}`)];
}

function augmentLines(game: Game): string[] {
  const installed = new Set(game.world.get(game.player, 'Augments')?.installed ?? []);
  return ['Augments (install <id>):', ...game.content.list('augments').map((a) => {
    const err = installed.has(a.id) ? 'installed' : canInstall(game.world, game.content, game.player, a.id);
    const cost = [a.cost.cash ? fmtMoney(a.cost.cash) : '', a.cost.merit ? `${a.cost.merit} merit` : '', a.cost.eve ? `${a.cost.eve} EVE` : ''].filter(Boolean).join(', ');
    return `  ${err === null ? '+' : err === 'installed' ? '*' : '-'} ${a.id.padEnd(26)} [${a.tree}] ${cost} — ${a.description}${err && err !== 'installed' ? ` (${err})` : ''}`;
  })];
}

function atlasLines(game: Game, filter: string): string[] {
  const { w, p } = here(game);
  if (!p) return ['You are in transit.'];
  const from = game.content.get('locations', p.district)!;
  const f = filter.toLowerCase();
  const lines = [`From ${from.name}:`];
  if (MUNDANE_LAYERS.has(from.layer)) {
    for (const l of game.content.list('locations')) {
      if (l.id === from.id || !MUNDANE_LAYERS.has(l.layer) || (f && !l.name.toLowerCase().includes(f) && !l.kind.includes(f) && !l.id.includes(f))) continue;
      const acc = checkMundaneAccess(w, game.content, game.player, l);
      const destroyed = w.res('atlas')[l.id]?.destroyed;
      lines.push(`  ${l.id.padEnd(22)} ${(l.designation ?? '').padEnd(8)} ${l.name.slice(0, 32).padEnd(32)} ${formatDuration(travelTicks(from, l)).padStart(8)}  ${destroyed ? 'DESTROYED' : 'error' in acc ? 'no access' : acc.mode}`);
    }
  }
  const ways = game.content.list('ways').filter((wy) => wayDestination(wy, p.district));
  if (ways.length) {
    lines.push('Ways from here (goto way, then knock):');
    for (const wy of ways) {
      const dest = game.content.get('locations', wayDestination(wy, p.district)!);
      const err = checkKnock(w, game.content, game.player, wy);
      lines.push(`  → ${dest?.name}: ${wy.knock.description}${err ? ` [${err}]` : ' [open to you]'}`);
    }
  }
  return lines;
}

function shopLines(game: Game): string[] {
  const near = featuresNearActor(game.world, game.player, ['shop', 'auction', 'restaurant', 'insurer', 'workshop', 'altar', 'clinic', 'refinery'], 2);
  if (!near.length) return ['There is nothing to buy or make here.'];
  const lines: string[] = [];
  for (const f of near) {
    const l = listingFor(game.kernel.ctx(), game.player, f);
    if (!l) continue;
    lines.push(`${l.title}:`);
    l.entries.forEach((e, i) => lines.push(`  ${String(i + 1).padStart(2)}. ${e.name}${e.price ? ` — ${fmtMoney(e.price)}` : ''}${e.note ? ` (${e.note})` : ''}`));
  }
  return lines;
}

function buyCmd(game: Game, q: string): CommandResult {
  const near = featuresNearActor(game.world, game.player, ['shop', 'auction', 'restaurant', 'insurer'], 2);
  if (!near.length) return out('Nobody is selling anything here.');
  for (const f of near) {
    const l = listingFor(game.kernel.ctx(), game.player, f);
    if (!l) continue;
    const idx = Number(q) - 1;
    const entry = Number.isInteger(idx) && idx >= 0 ? l.entries[idx] : l.entries.find((e) => e.id === q || e.name.toLowerCase().includes(q.toLowerCase()));
    if (!entry) continue;
    const kind = l.kind === 'menu' ? 'menu' : l.kind === 'insurance' ? 'insurance' : l.kind === 'auction' ? 'auction' : 'vendor';
    return act(game, { type: 'buy', data: { kind, id: entry.id } });
  }
  return out('That is not on offer here. (shop)');
}

function missionLines(game: Game): string[] {
  refreshMissions(game.kernel.ctx());
  const list = game.world.res('missions').list.filter((m) => m.status === 'open' || m.status === 'active');
  if (!list.length) return ['No missions on offer. Join a faction to get work.'];
  return list.map((m) => `  #${m.id} [${m.status}] ${game.content.get('gois', m.faction)?.short ?? m.faction}: ${m.title} (${m.progress}/${m.need}) — ${fmtMoney(m.reward.cash)}, ${m.reward.merit} merit; due in ${formatDuration(Math.max(0, m.deadline - game.world.tick))}`);
}

function councilLines(game: Game): string[] {
  const c = game.world.res('council');
  const lines = [`The O5 Council${c.administrator.holder === 'player' ? ` — Administrator: ${c.administrator.name} (you)` : ''}${c.playerSeat ? ` — you hold O5-${c.playerSeat} (${c.pathway})` : ''}`];
  const clearance = game.world.get(game.player, 'Affiliation')?.clearance ?? 0;
  for (const s of c.seats) {
    const known = clearance >= 4 || s.holder === 'player';
    lines.push(`  O5-${String(s.seat).padEnd(2)} ${s.holder === 'player' ? 'YOU' : s.holder.toUpperCase().padEnd(7)} ${known ? `${s.name.slice(5)} · loyalty ${s.loyalty}${s.leverage ? ` · leverage ${s.leverage}` : ''}${s.evidence ? ` · evidence ${s.evidence}` : ''}` : '[REDACTED]'}${known ? ` — ${s.dossier}` : ''}`);
  }
  lines.push('Paths: ascend merit (Site Director, 4000 merit, vacancy) · ascend ethics <seat> (Ethics Committee, 2 evidence) · ascend usurp (kill an Overseer at Site-01, clear Alpha-1) · ascend shadow (leverage over 7 seats).');
  if (holdsOverwatch(game.world, game.player)) lines.push('Overwatch: overwatch budget | fund N | build <near> | decommission <loc> | warhead <area> | disperse E global | treaty goc | vote <seed> | archon contain|release | mobilize <mtf> <loc>');
  return lines;
}

function overwatchCmd(game: Game, args: string[]): CommandResult {
  const [cmd, a1, a2, ...rest] = args;
  const data: Record<string, unknown> = { command: cmd };
  switch (cmd) {
    case 'fund': data.amount = Number(a1 ?? 100000); break;
    case 'build': data.command = 'build-site'; data.location = resolveLocation(game, a1 ?? '') ?? a1; data.name = [a2, ...rest].filter(Boolean).join(' ') || undefined; break;
    case 'decommission': case 'warhead': data.location = resolveLocation(game, a1 ?? '') ?? a1; break;
    case 'disperse': data.drug = (a1 ?? 'E').toUpperCase(); data.scope = a2 ?? 'global'; break;
    case 'treaty': data.goi = resolveFaction(game, a1 ?? 'goc') ?? a1; break;
    case 'vote': data.seed = a1; break;
    case 'archon': data.contain = a1 === 'contain'; break;
    case 'mobilize': data.mtf = a1; data.location = resolveLocation(game, a2 ?? '') ?? a2; break;
    case 'budget': break;
    default: return out('overwatch <budget|fund|build|decommission|warhead|disperse|treaty|vote|archon|mobilize>');
  }
  return act(game, { type: 'overwatch', data });
}

function eraLines(game: Game): string[] {
  const w = game.world;
  const e = w.res('era');
  const def = game.content.get('eras', e.current)!;
  return [`${def.name} (${def.years[0]}–${def.years[1]}). Veil state: ${def.veilState}. Tech tier ${def.techTier}.`, def.description, `${e.mixed.length ? `Mixed timelines: ${e.mixed.join(', ')}. ` : ''}History: ${e.history.map((h) => h.era).join(' → ')}`];
}

function helpLines(cmd?: string): string[] {
  if (cmd) {
    const c = BY_NAME.get(cmd);
    return c ? [`${c.usage}`, `  ${c.help}`, `  aliases: ${c.names.join(', ')}`] : [`Unknown command '${cmd}'.`];
  }
  const groups = new Map<string, Command[]>();
  for (const c of COMMANDS) { const g = groups.get(c.group) ?? []; g.push(c); groups.set(c.group, g); }
  const lines = ['Commands (help <command> for details). Movement: arrows/WASD/n s e w ne nw se sw.'];
  for (const [g, cs] of groups) lines.push(`  ${g}: ${cs.map((c) => c.names[0]).join(', ')}`);
  return lines;
}

/** Parse and run one command line. */
export function runCommand(game: Game, line: string): CommandResult {
  const raw = line.trim();
  if (!raw) return out([]);
  const parts = raw.split(/\s+/);
  const head = parts[0].toLowerCase();
  const args = parts.slice(1);
  if (DIR_KEYS.has(head) && args.length === 0) return step(game, head);
  const cmd = BY_NAME.get(head);
  if (!cmd) return out(`Unknown command '${head}'. Type "help".`);
  const deathOk = ['continue', 'help', 'h', '?', 'status', 'world', 'look', 'l', 'newlife', 'codex', 'factions', 'era', 'inventory', 'inv', 'i'];
  if (game.isDead() && !deathOk.includes(head)) {
    const d = game.world.res('death');
    return out([`You are dead (${d.cause}). Choose: ${d.options.map((o) => `continue ${o} — ${DEATH_PATH_TEXT[o as keyof typeof DEATH_PATH_TEXT]}`).join(' | ')}`]);
  }
  if (!game.hasPlayer() && !['newlife', 'reincarnate', 'help', 'world', 'codex', 'era'].includes(head)) {
    return out(['There is no one to control. Begin again: newlife <preset> (' + PRESETS.map((p) => p.id).join(', ') + ').']);
  }
  const r = cmd.run({ game, args, raw });
  return typeof r === 'string' ? out(r) : Array.isArray(r) ? out(r) : r;
}

export const COMMAND_NAMES = [...BY_NAME.keys()].sort();
export { publicFactions };
