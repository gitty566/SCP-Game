import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parascienceKernel, spawnActor } from './helpers.ts';
import {
  limitingHume, resolveEdit, kantReading, kantReadingAt, exteriorHume, ensureField, remember, recall,
  administer, witness, resolveExposure, castChance, linkBonus, akivaReading, narrativeSave, HUME_PRESETS,
} from '../src/parascience/index.ts';
import { Rng } from '../src/core/rng.ts';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '../src/core/time.ts';
import type { ContentPack, HazardDef } from '../src/content/types.ts';

const TEST_ITEMS: ContentPack = {
  id: 'phase2-test-items',
  items: [
    { id: 'scramble-goggles', name: 'SCRAMBLE goggles', kind: 'tool', slot: 'eyes', description: 'Visual cognitohazard scrambler.', value: 1, tags: ['scramble'] },
    { id: 'hair-sample', name: 'hair sample', kind: 'material', description: 'Contagion link.', value: 0, tags: ['contagion'] },
    { id: 'effigy', name: 'effigy', kind: 'material', description: 'Similarity link.', value: 0, tags: ['effigy'] },
    { id: 'everhart-resonator', name: 'Everhart Resonator', kind: 'device', description: 'Electricity to EVE.', value: 1, charges: 10, tags: ['everhart'] },
  ],
};

describe('Phase 2 gate — Hume contests (h_l = 4·h_e − h_i)', () => {
  test('limiting Hume equation is exact', () => {
    assert.equal(limitingHume(20, 2), 78);
    assert.equal(limitingHume(1, 1), 3);
    assert.equal(limitingHume(100, 0), 400);
    assert.equal(limitingHume(2, 9), -1);
    for (let he = 0; he <= 100; he += 7) for (let hi = 0; hi <= 120; hi += 13) assert.equal(limitingHume(he, hi), 4 * he - hi);
  });

  test('ambient pressure contests: benders succeed, baseline humans fail, SRAs suppress', () => {
    const base = HUME_PRESETS.classic;
    const bender = resolveEdit({ bretons: 100, he: 20, hi: 2, magnitude: 1, baseline: base });
    assert.equal(bender.hl, 78);
    assert.equal(bender.required, 39);
    assert.equal(bender.success, true);
    const human = resolveEdit({ bretons: 5, he: 20, hi: 20, magnitude: 1, baseline: base });
    assert.equal(human.hl, 60);
    assert.equal(human.success, false);
    const anchored = resolveEdit({ bretons: 100, he: 80, hi: 2, magnitude: 1, baseline: base });
    assert.equal(anchored.hl, 318);
    assert.equal(anchored.success, false);
    assert.ok(anchored.backlash > 0);
    const heavyTarget = resolveEdit({ bretons: 100, he: 20, hi: 2, targetHi: 150, magnitude: 1, baseline: base });
    assert.equal(heavyTarget.success, false, 'metaphysically massive targets resist');
    const collapsed = resolveEdit({ bretons: 3, he: 2, hi: 9, targetHi: 1, magnitude: 1, baseline: base });
    assert.equal(collapsed.hl, -1);
    assert.equal(collapsed.success, true, 'when h_l ≤ 0 only the target resists');
    for (const preset of Object.values(HUME_PRESETS)) {
      const r = resolveEdit({ bretons: 60, he: preset, hi: preset * 0.1, magnitude: 1, baseline: preset });
      assert.equal(r.required, 39, `calibration-invariant at baseline ${preset}`);
    }
  });

  test('Kant Counter Impact Paradox spikes near active benders and reads negative in fractures', () => {
    const calm = kantReading(20, [{ hi: 2, bretons: 100, distance: 5, active: false }]);
    const storm = kantReading(20, [{ hi: 2, bretons: 100, distance: 1, active: true }]);
    assert.ok(storm >= 500, `storm reading ${storm}`);
    assert.ok(storm > calm * 5);
    assert.ok(kantReading(20, [], 35) < 0, 'fracture drives the reading negative');
  });

  test('ontokinesis through the kernel: SRA chamber locks and harms a trapped Type Green', () => {
    const k = parascienceKernel('hume');
    const bender = spawnActor(k, 5, 5, { hi: 2, bretons: 100 });
    const watcher = spawnActor(k, 8, 5);
    k.queue({ type: 'reality-edit', actor: bender, data: { kind: 'unmake', x: 0, y: 5 } });
    k.step();
    assert.equal(k.world.res('maps').lab.rows[5][0], ',', 'wall unmade');
    assert.ok(k.world.res('fields').lab.fracture > 0, 'edits fracture local reality');
    assert.ok(recall(k.world, watcher, (e) => e.anomalous).length > 0, 'witness remembers');
    assert.ok(kantReadingAt(k.world, 'lab', 5, 5) > 20);

    const anchor = k.world.create();
    k.world.move(anchor, 5, 6, 'lab');
    k.world.add(anchor, 'RealityAnchor', { mode: 'chamber', strength: 3, radius: 6, active: true });
    assert.ok(exteriorHume(k.world, 'lab', 5, 5) > 60);
    k.step();
    assert.ok(k.world.get(bender, 'Hume')!.lockedUntil > k.world.tick, 'SRA locks ontokinesis');
    const hpBefore = k.world.get(bender, 'Health')!.hp;
    k.queue({ type: 'reality-edit', actor: bender, data: { kind: 'mend' } });
    k.run(40);
    assert.ok(k.world.get(bender, 'Health')!.hp < hpBefore, 'chamber-grade lock is lethal over time');
  });
});

describe('Phase 2 gate — fatal Class-Z mnestic seizure', () => {
  test('Class Z grants total retention then kills within hours', () => {
    const k = parascienceKernel('classz');
    const subject = spawnActor(k, 3, 3);
    administer(k.ctx(), { by: subject, target: subject, drug: 'mnestic-z', route: 'iv' });
    k.step();
    k.step();
    const c = k.world.get(subject, 'Cognition')!;
    assert.equal(c.mnestic, 4);
    const at = k.world.get(subject, 'Pharma')!.seizureAt!;
    assert.ok(at >= k.world.tick + 100 && at <= k.world.tick + 720, `seizure scheduled within hours (${at})`);
    let ticks = 0;
    while (!k.world.get(subject, 'Health')!.dead && ticks < TICKS_PER_DAY) { k.step(); ticks++; }
    const h = k.world.get(subject, 'Health')!;
    assert.equal(h.dead, true);
    assert.match(h.cause!, /Class-Z/);
    assert.ok(ticks <= 12 * TICKS_PER_HOUR, `died after ${ticks} minutes`);
  });

  test('it is deterministic for a given seed', () => {
    const times = ['a', 'a', 'b'].map((seed) => {
      const k = parascienceKernel(seed);
      const s = spawnActor(k, 3, 3);
      administer(k.ctx(), { by: s, target: s, drug: 'mnestic-z', route: 'iv' });
      k.run(3);
      return k.world.get(s, 'Pharma')!.seizureAt;
    });
    assert.equal(times[0], times[1]);
  });
});

describe('Phase 2 — amnestic pharmacopoeia', () => {
  function withEpisodes() {
    const k = parascienceKernel('amn');
    k.run(3 * TICKS_PER_DAY / 60);
    for (let i = 0; i < 3 * TICKS_PER_DAY - 50; i++) k.world.advanceTick();
    const s = spawnActor(k, 4, 4);
    const now = k.world.tick;
    remember(k.world, s, 'childhood', { tick: now - 2 * TICKS_PER_DAY, tags: ['old'] });
    remember(k.world, s, 'riding a bicycle', { tick: now - 2 * TICKS_PER_DAY, implicit: true });
    remember(k.world, s, 'saw SCP-173 move', { tick: now - 20 * TICKS_PER_HOUR, anomalous: true, subject: 'scp-173' });
    remember(k.world, s, 'lunch', { tick: now - 2 * TICKS_PER_HOUR });
    return { k, s };
  }

  test('Class B: 75 mg erases roughly 24 hours', () => {
    const { k, s } = withEpisodes();
    administer(k.ctx(), { by: s, target: s, drug: 'amnestic-b', mg: 75, route: 'iv' });
    k.run(2);
    const texts = recall(k.world, s).map((e) => e.text).sort();
    assert.deepEqual(texts, ['childhood', 'riding a bicycle']);
  });

  test('Class H blocks consolidation; Class I blocks then restores recall', () => {
    const { k, s } = withEpisodes();
    administer(k.ctx(), { by: s, target: s, drug: 'amnestic-h', mg: 75, route: 'iv' });
    k.run(2);
    assert.equal(remember(k.world, s, 'classified briefing'), null);
    const k2 = withEpisodes();
    administer(k2.k.ctx(), { by: k2.s, target: k2.s, drug: 'amnestic-i', mg: 75, route: 'iv' });
    k2.k.run(2);
    assert.deepEqual(recall(k2.k.world, k2.s).map((e) => e.text), ['riding a bicycle']);
    for (let i = 0; i < TICKS_PER_DAY; i++) k2.k.world.advanceTick();
    assert.equal(recall(k2.k.world, k2.s).length, 4, 'memories return');
  });

  test('Class C requires Site hardware', () => {
    const { k, s } = withEpisodes();
    administer(k.ctx(), { by: s, target: s, drug: 'amnestic-c', subject: 'scp-173', route: 'iv' });
    k.run(2);
    assert.equal(recall(k.world, s, (e) => e.subject === 'scp-173').length, 1, 'no hardware, no excision');
    k.world.res('maps').lab.features.push({ x: 5, y: 4, kind: 'clinic' });
    administer(k.ctx(), { by: s, target: s, drug: 'amnestic-c', subject: 'scp-173', route: 'iv' });
    k.run(2);
    assert.equal(recall(k.world, s, (e) => e.subject === 'scp-173').length, 0);
    assert.equal(recall(k.world, s).length, 3, 'only the targeted memory is excised');
  });

  test('Class G raises an ethics violation only on non-anomalous subjects', () => {
    const k = parascienceKernel('ethics');
    const civ = spawnActor(k, 2, 2);
    const anomalous = spawnActor(k, 3, 2, { traits: ['anomalous'] });
    const violations: unknown[] = [];
    k.on('ethics-violation', (_c, e) => violations.push(e.target));
    remember(k.world, civ, 'saw a thing', { anomalous: true });
    administer(k.ctx(), { by: civ, target: civ, drug: 'amnestic-g', route: 'iv' });
    administer(k.ctx(), { by: civ, target: anomalous, drug: 'amnestic-g', route: 'iv' });
    k.run(2);
    assert.deepEqual(violations, [civ]);
    assert.equal(recall(k.world, civ)[0].doubted, true);
  });

  test('Class F rebuilds identity; Class D keeps implicit skills; Class E induces complacency', () => {
    const { k, s } = withEpisodes();
    administer(k.ctx(), { by: s, target: s, drug: 'amnestic-f', subject: 'Jane Roe', route: 'iv' });
    k.run(2);
    const m = k.world.get(s, 'Memory')!;
    assert.equal(m.identity, 'Jane Roe');
    assert.equal(k.world.get(s, 'Name')!.name, 'Jane Roe');
    assert.deepEqual(m.episodes.map((e) => e.text), ['riding a bicycle']);
    const d = withEpisodes();
    administer(d.k.ctx(), { by: d.s, target: d.s, drug: 'amnestic-d', mg: 250, route: 'iv' });
    d.k.run(2);
    assert.ok(recall(d.k.world, d.s).some((e) => e.text === 'riding a bicycle'));
    assert.ok(!recall(d.k.world, d.s).some((e) => e.text === 'childhood'));
    const e = withEpisodes();
    administer(e.k.ctx(), { by: e.s, target: e.s, drug: 'amnestic-e', route: 'iv' });
    e.k.run(2);
    assert.ok(e.k.world.get(e.s, 'Cognition')!.complacentUntil > e.k.world.tick);
    assert.equal(recall(e.k.world, e.s, (x) => x.anomalous).length, 0);
  });

  test('mixing amnestics and mnestics causes neurotoxicity; mnestics resist amnestics', () => {
    const k = parascienceKernel('mix');
    const s = spawnActor(k, 3, 3);
    const toxic: unknown[] = [];
    k.on('neurotoxicity', (_c, e) => toxic.push(e.entity));
    administer(k.ctx(), { by: s, target: s, drug: 'amnestic-a', route: 'iv' });
    k.run(2);
    administer(k.ctx(), { by: s, target: s, drug: 'mnestic-w', route: 'iv' });
    k.run(2);
    assert.deepEqual(toxic, [s]);
    assert.ok(k.world.get(s, 'Pharma')!.toxicity > 0);
    assert.ok(k.world.get(s, 'Health')!.hp < 30);
    const routes = parascienceKernel('route');
    const r = spawnActor(routes, 3, 3);
    administer(routes.ctx(), { by: r, target: r, drug: 'mnestic-x', route: 'oral' });
    routes.run(10);
    assert.equal(routes.world.get(r, 'Cognition')!.mnestic, 0, 'oral onset is slow');
    routes.run(25);
    assert.equal(routes.world.get(r, 'Cognition')!.mnestic, 2);
  });
});

describe('Phase 2 — memetics', () => {
  test('SCRAMBLE blocks visual cognitohazards; antimemes need mnestics', () => {
    const k = parascienceKernel('meme', [TEST_ITEMS]);
    const a = spawnActor(k, 2, 2, { crv: 10 });
    const b = spawnActor(k, 3, 2, { crv: 10 });
    const inv = k.world.get(a, 'Inventory')!;
    inv.items.push({ uid: 1, id: 'scramble-goggles', qty: 1 });
    inv.equipped.eyes = 1;
    const face: HazardDef = { kind: 'cognitohazard', channel: 'visual', strength: 80, effect: 'kill', scrambleable: true };
    const rng = new Rng('x');
    assert.equal(resolveExposure(k.world, k.content, a, face, rng).blockedBy, 'SCRAMBLE');
    assert.equal(resolveExposure(k.world, k.content, b, face, rng).affected, true);
    const antimeme: HazardDef = { kind: 'antimeme', channel: 'conceptual', strength: 70, effect: 'forget' };
    assert.equal(resolveExposure(k.world, k.content, b, antimeme, rng).perceived, false);
    k.world.get(b, 'Cognition')!.mnestic = 3;
    assert.equal(resolveExposure(k.world, k.content, b, antimeme, rng).perceived, true);
    const seen = witness(k.ctx(), 'lab', 2, 2, 'the unseen', ['antimeme'], { antimeme: 70, anomalous: true });
    assert.deepEqual(seen, [b]);
  });
});

describe('Phase 2 — thaumatology & tactical theology', () => {
  test('Contagion/Similarity links raise success; casting emits ARad; Everhart converts charge to EVE', () => {
    const k = parascienceKernel('thaum', [TEST_ITEMS]);
    const caster = spawnActor(k, 2, 2, { eve: 50, abilities: ['school:thaumaturgy'] });
    const target = spawnActor(k, 6, 2);
    const ritual = k.content.must('rituals', 'sympathetic-strike');
    const before = castChance(k.world, k.content, caster, ritual, target);
    const inv = k.world.get(caster, 'Inventory')!;
    inv.items.push({ uid: 2, id: 'hair-sample', qty: 1, link: target }, { uid: 3, id: 'effigy', qty: 1, link: target });
    assert.deepEqual(linkBonus(k.world, k.content, caster, target), { similarity: 0.15, contagion: 0.25 });
    assert.ok(castChance(k.world, k.content, caster, ritual, target) > before + 0.39);
    k.queue({ type: 'cast', actor: caster, data: { ritual: 'sympathetic-strike', target } });
    k.step();
    assert.ok(k.world.res('fields').lab.arad > 5);
    assert.equal(k.world.get(caster, 'Thauma')!.eve, 35);
    inv.items.push({ uid: 4, id: 'everhart-resonator', qty: 1, charges: 10 });
    k.queue({ type: 'resonate', actor: caster });
    k.step();
    assert.equal(k.world.get(caster, 'Thauma')!.eve, 50);
  });

  test('pistiphages drain Akiva into a despair zone; bloodletting transfers', () => {
    const k = parascienceKernel('akiva');
    const eater = k.world.create();
    k.world.move(eater, 10, 10, 'lab');
    k.world.add(eater, 'Pistiphage', { rate: 20 });
    const victim = spawnActor(k, 2, 2);
    assert.equal(akivaReading(k.world, 'lab'), 100);
    k.run(60);
    assert.ok(akivaReading(k.world, 'lab') < 10);
    assert.ok(k.world.get(victim, 'Cognition')!.morale < 0, 'despair');
    const giver = spawnActor(k, 3, 2);
    k.world.get(victim, 'Health')!.hp = 10;
    k.queue({ type: 'bloodlet', actor: giver, data: { target: victim, amount: 8 } });
    k.step();
    assert.equal(k.world.get(giver, 'Health')!.hp, 22);
    assert.equal(k.world.get(victim, 'Health')!.hp, 22);
    assert.ok(k.world.res('metrics').rakmouLeusan > 50);
  });

  test('narrative weight can rescue failures in high-narrative fields', () => {
    const k = parascienceKernel('story');
    const hero = spawnActor(k, 2, 2);
    k.world.add(hero, 'Narrative', { weight: 8 });
    ensureField(k.world, 'lab').narrative = 3;
    let saves = 0;
    for (let i = 0; i < 50; i++) if (narrativeSave(k.ctx(), hero, `t${i}`)) saves++;
    assert.ok(saves > 10);
  });
});
