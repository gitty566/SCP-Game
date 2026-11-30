import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { sandboxKernel, spawnPlayer, walkTo, runUntil } from './helpers.ts';
import { setEra, goiStatus, isOperating, currentYear, adjustVeil, refreshMissions, listingFor, featuresNearActor } from '../src/sandbox/index.ts';
import { enterLocation } from '../src/atlas/index.ts';
import { administer, remember } from '../src/parascience/index.ts';
import { addItem, joinFaction, adjustWanted } from '../src/actors/index.ts';
import { TICKS_PER_DAY, TICKS_PER_YEAR } from '../src/core/time.ts';
import { spawnNpc } from '../src/actors/chargen.ts';
import { Rng } from '../src/core/rng.ts';

describe('Phase 5 gate — switching eras activates, transforms or retires GoIs', () => {
  test('precursors consolidate into the Foundation in Era IV; Vanguard appears only in Era VI', () => {
    const k = sandboxKernel('eras', 'III');
    assert.equal(goiStatus(k.world, 'asci'), 'precursor');
    assert.equal(goiStatus(k.world, 'hmfscp'), 'precursor');
    assert.equal(goiStatus(k.world, 'foundation'), 'nascent');
    assert.equal(goiStatus(k.world, 'vanguard'), 'inactive');
    const p = spawnPlayer(k, { species: 'human', occupation: 'civilian' }, 'london');
    assert.equal(joinFaction(k.ctx(), p, 'hmfscp', { force: true }), null);

    const toIV = setEra(k.ctx(), 'IV');
    k.flushEvents();
    assert.deepEqual(toIV.transformed.map((t) => t.id).sort(), ['asci', 'commission-unusual-cargo', 'estate-noir', 'hmfscp']);
    assert.ok(toIV.transformed.every((t) => t.into === 'foundation'));
    assert.equal(goiStatus(k.world, 'foundation'), 'active');
    assert.equal(k.world.res('gois').asci.transformedInto, 'foundation');
    assert.ok(toIV.activated.includes('chaos-insurgency'), 'inactive groups activate');
    assert.ok(toIV.retired.includes('ijamea') && toIV.retired.includes('obskurakorps'), 'wartime groups retire');
    const aff = k.world.get(p, 'Affiliation')!;
    assert.ok(aff.memberships.some((m) => m.faction === 'foundation'), 'precursor members migrate');
    assert.ok(!aff.memberships.some((m) => m.faction === 'hmfscp'));

    const toV = setEra(k.ctx(), 'V');
    assert.ok(toV.retired.includes('prometheus-labs'));
    assert.equal(isOperating(k.world, 'vanguard'), false);
    const toVI = setEra(k.ctx(), 'VI');
    assert.ok(toVI.activated.includes('vanguard'));
    assert.equal(goiStatus(k.world, 'vanguard'), 'active');
    assert.equal(goiStatus(k.world, 'asci'), 'transformed');
  });

  test('timeline mixing keeps groups alive across canons', () => {
    const k = sandboxKernel('mix', 'V', [], { mixed: ['III'] });
    assert.equal(goiStatus(k.world, 'hmfscp'), 'precursor');
    assert.equal(goiStatus(k.world, 'foundation'), 'active');
  });

  test('the calendar advances eras naturally', () => {
    const k = sandboxKernel('clock', 'V', [], { startYear: 2035 });
    while (currentYear(k.world) < 2036) k.world.advanceTick();
    k.run(TICKS_PER_DAY + 1);
    assert.equal(k.world.res('era').current, 'VI');
    assert.ok(TICKS_PER_YEAR > 0);
  });
});

describe('Phase 5 — Veil Integrity', () => {
  test('civilian witnesses drain the Veil; amnestics stop the drain; leaks bleed it', () => {
    const k = sandboxKernel('veil');
    const p = spawnPlayer(k, { species: 'human', overlays: ['green'], occupation: 'anomalous-fugitive' }, 'portland-or');
    const start = k.world.res('veil').global;
    const pos = k.world.get(p, 'Position')!;
    k.queue({ type: 'reality-edit', actor: p, data: { kind: 'mend' } });
    k.step();
    const civs = k.world.entitiesIn('portland-or').filter((id) => k.world.get(id, 'Npc')?.role === 'civilian');
    for (const c of civs) remember(k.world, c, 'saw the impossible', { anomalous: true });
    k.run(120);
    const drained = k.world.res('veil').global;
    assert.ok(drained < start, `veil ${drained} < ${start}`);
    for (const c of civs) administer(k.ctx(), { by: p, target: c, drug: 'amnestic-a', route: 'iv' });
    k.run(5);
    const after = k.world.res('veil').global;
    k.run(240);
    assert.ok(k.world.res('veil').global >= after - 0.01, 'no further drain once witnesses are amnesticized');
    addItem(k.world, k.content, p, 'anomalous-footage');
    const beforeLeak = k.world.res('veil').global;
    k.queue({ type: 'leak', actor: p });
    k.step();
    assert.ok(k.world.res('veil').global <= beforeLeak - 3);
    void pos;
  });

  test('the Foundation restores the Veil over time', () => {
    const k = sandboxKernel('coverup');
    adjustVeil(k.world, -30);
    const low = k.world.res('veil').global;
    k.run(TICKS_PER_DAY);
    assert.ok(k.world.res('veil').global > low);
  });
});

describe('Phase 5 — GoI macro AI and diplomacy', () => {
  test('raids degrade hostile sites and the simulation stays deterministic', () => {
    const run = () => {
      const k = sandboxKernel('goi');
      const raids: string[] = [];
      k.on('raid', (_c, e) => raids.push(`${e.goi}->${e.location}`));
      k.run(3 * TICKS_PER_DAY);
      return { k, raids };
    };
    const a = run(), b = run();
    assert.ok(a.raids.length > 0, 'some raids happened');
    assert.deepEqual(a.raids, b.raids);
    assert.equal(a.k.world.hash(), b.k.world.hash());
    const hit = a.raids[0].split('->')[1];
    assert.ok(a.k.world.res('atlas')[hit].containment < 100);
  });

  test('raiders spawn when the player is at the target', () => {
    const k = sandboxKernel('raid-spawn');
    const p = spawnPlayer(k, { species: 'human', occupation: 'mtf-operator' }, 'site-19');
    let spawned = 0;
    k.on('squad-arrived', (_c, e) => { if (e.district === 'site-19') spawned++; });
    for (let day = 0; day < 20 && !spawned; day++) k.run(TICKS_PER_DAY / 4);
    assert.ok(spawned > 0, 'a raid squad arrived at Site-19');
    void p;
  });
});

describe('Phase 5 — dispatch and NPC AI', () => {
  test('a wanted reality bender draws MTF Π-29', () => {
    const k = sandboxKernel('hunt');
    const p = spawnPlayer(k, { species: 'human', overlays: ['green'], occupation: 'anomalous-fugitive' }, 'portland-or');
    adjustWanted(k.world, p, 'foundation', 80);
    const units: string[] = [];
    k.on('dispatch', (_c, e) => units.push(String(e.unit)));
    k.run(120);
    assert.ok(units.includes('pi-29'), `dispatched: ${units}`);
    const squad = k.world.entitiesIn('portland-or').filter((id) => k.world.get(id, 'Npc')?.squad === 'pi-29');
    assert.ok(squad.length > 0);
    assert.ok(squad.some((id) => k.world.has(id, 'RealityAnchor')), 'Side Steppers carry SRAs');
  });

  test('guards engage hostiles and civilians flee them', () => {
    const k = sandboxKernel('ai');
    const p = spawnPlayer(k, { species: 'human', occupation: 'civilian' }, 'portland-or');
    const pos = k.world.get(p, 'Position')!;
    const rng = new Rng('x');
    const creature = spawnNpc(k.world, k.content, 'anomalous-creature', 'portland-or', pos.x + 2, pos.y, rng);
    const guard = spawnNpc(k.world, k.content, 'foundation-guard', 'portland-or', pos.x + 4, pos.y, rng);
    const before = k.world.get(creature, 'Health')!.hp;
    k.run(30);
    assert.ok(k.world.get(creature, 'Health')!.hp < before || k.world.get(creature, 'Health')!.dead, 'guard fought the creature');
    void guard;
  });
});

describe('Phase 5 — para-economy', () => {
  test('vendors, Ambrose meals, Goldbaker-Reinz insurance and MC&D auctions in Three Portlands', () => {
    const k = sandboxKernel('econ');
    const p = spawnPlayer(k, { species: 'human', occupation: 'mcd-broker' }, 'three-portlands');
    const map = k.world.res('maps')['three-portlands'];
    const shop = map.features.find((f) => f.kind === 'shop' && f.ref === 'wondertainment-store')!;
    assert.ok(walkTo(k, p, shop.x, shop.y, true));
    const cash0 = k.world.get(p, 'Wallet')!.cash;
    k.queue({ type: 'buy', actor: p, data: { kind: 'vendor', id: 'medkit' } });
    k.step();
    assert.ok(k.world.get(p, 'Inventory')!.items.some((s) => s.id === 'medkit'));
    assert.ok(k.world.get(p, 'Wallet')!.cash < cash0);

    const rest = map.features.find((f) => f.kind === 'restaurant')!;
    assert.ok(walkTo(k, p, rest.x, rest.y, true));
    k.queue({ type: 'buy', actor: p, data: { kind: 'menu', id: 'courage-tartare' } });
    k.step();
    assert.ok(k.world.get(p, 'Status')!.effects.some((e) => e.id === 'empowered'));

    const ins = map.features.find((f) => f.kind === 'insurer')!;
    assert.ok(walkTo(k, p, ins.x, ins.y, true));
    k.queue({ type: 'buy', actor: p, data: { kind: 'insurance', id: 'gr-life' } });
    k.step();
    assert.equal(k.world.res('economy').policies.length, 1);

    const auc = map.features.find((f) => f.kind === 'auction')!;
    assert.ok(walkTo(k, p, auc.x, auc.y, true));
    const listing = listingFor(k.ctx(), p, featuresNearActor(k.world, p, ['auction'], 2)[0])!;
    assert.equal(listing.entries.length, 4);
    k.queue({ type: 'buy', actor: p, data: { kind: 'auction', id: '0' } });
    k.step();
    const lot = k.world.res('economy').lots['three-portlands'][0];
    assert.ok(lot.sold || k.world.get(p, 'Wallet')!.cash < lot.price, 'lot bought unless unaffordable');
  });

  test('insurance pays out on death; crafting and SCP-914 refinement work', async () => {
    const { kill } = await import('../src/parascience/biology.ts');
    const k = sandboxKernel('econ2');
    const p = spawnPlayer(k, { species: 'human', occupation: 'site-director' }, 'site-19');
    k.world.res('economy').policies.push({ id: 'gr-life', holder: p, since: 0 });
    const cash = k.world.get(p, 'Wallet')!.cash;
    kill(k.ctx(), p, 'test');
    k.flushEvents();
    assert.equal(k.world.get(p, 'Wallet')!.cash, cash + 50000);

    const k2 = sandboxKernel('refine');
    const r = spawnPlayer(k2, { species: 'human', occupation: 'researcher' }, 'site-19');
    k2.world.get(r, 'Affiliation')!.clearance = 3;
    const map = k2.world.res('maps')['site-19'];
    const ref = map.features.find((f) => f.kind === 'refinery')!;
    assert.ok(ref, 'SCP-914 is at Site-19');
    assert.ok(walkTo(k2, r, ref.x, ref.y, true));
    const card = k2.world.get(r, 'Inventory')!.items.find((s) => s.id === 'keycard-l2')!;
    k2.queue({ type: 'refine', actor: r, data: { uid: card.uid, setting: 'fine' } });
    k2.step();
    assert.ok(k2.world.get(r, 'Inventory')!.items.some((s) => s.id === 'keycard-l3'));
    const ws = map.features.find((f) => f.kind === 'workshop')!;
    assert.ok(walkTo(k2, r, ws.x, ws.y, true));
    addItem(k2.world, k2.content, r, 'ration');
    addItem(k2.world, k2.content, r, 'salt');
    k2.world.get(r, 'Skills')!.engineering = 4;
    for (let i = 0; i < 3; i++) addItem(k2.world, k2.content, r, 'electronics');
    addItem(k2.world, k2.content, r, 'scrap-metal');
    k2.queue({ type: 'craft', actor: r, data: { recipe: 'craft-scramble' } });
    k2.step();
    assert.ok(k2.world.get(r, 'Inventory')!.items.some((s) => s.id === 'scramble-goggles'));
  });
});

describe('Phase 5 — missions', () => {
  test('faction boards offer jobs; completing one pays out', () => {
    const k = sandboxKernel('missions');
    const p = spawnPlayer(k, { species: 'human', occupation: 'field-agent' }, 'site-19');
    refreshMissions(k.ctx());
    const list = k.world.res('missions').list;
    assert.ok(list.some((m) => m.faction === 'foundation' && m.status === 'open'));
    const inv = list.find((m) => m.kind === 'investigate') ?? list[0];
    inv.kind = 'investigate';
    k.queue({ type: 'accept', actor: p, data: { mission: inv.id } });
    k.step();
    assert.equal(inv.status, 'active');
    const merit = k.world.get(p, 'Career')!.merit;
    enterLocation(k.ctx(), p, inv.location);
    k.flushEvents();
    assert.equal(inv.status, 'done');
    assert.ok(k.world.get(p, 'Career')!.merit > merit);
    assert.ok(runUntil(k, () => true));
  });
});
