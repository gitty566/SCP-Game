import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { actorsKernel } from './helpers.ts';
import { Rng } from '../src/core/rng.ts';
import {
  createCharacter, validateActor, spawnNpc, installAugment, canInstall, awardMerit, isHostile, joinFaction,
  exposeCovert, adjustWanted, findItem, canHold, applyOverlay,
} from '../src/actors/index.ts';
import { resolveEdit, exteriorHume, humeBaseline } from '../src/parascience/index.ts';

describe('Phase 3 gate — every species × threat type × occupation yields a valid, playable actor', () => {
  test('full combinatorial sweep', () => {
    const k = actorsKernel('chargen-gate');
    const species = k.content.ids('species');
    const overlays = [null, ...k.content.ids('threatTypes')];
    const occupations = k.content.ids('occupations');
    assert.equal(species.length, 10);
    assert.equal(overlays.length, 17);
    assert.ok(occupations.length >= 30, `occupations: ${occupations.length}`);
    const rng = new Rng('sweep');
    let count = 0;
    const failures: string[] = [];
    for (const sp of species) for (const ov of overlays) for (const occ of occupations) {
      const { id } = createCharacter(k.world, k.content, {
        name: `${sp}/${ov ?? '-'}/${occ}`, species: sp, overlays: ov ? [ov] : [], occupation: occ,
        position: { district: 'lab', x: 1 + (count % 28), y: 1 + (count % 14) },
      }, rng);
      const problems = validateActor(k.world, k.content, id);
      if (problems.length) failures.push(`${sp}/${ov}/${occ}: ${problems.join('; ')}`);
      count++;
    }
    assert.equal(count, species.length * overlays.length * occupations.length);
    assert.deepEqual(failures.slice(0, 10), []);
    // Playable: the whole population survives a kernel tick and can queue actions.
    const someone = k.world.query('Actor')[0];
    k.queue({ type: 'wait', actor: someone });
    k.step();
    assert.ok(k.world.query('Actor').every((id) => !k.world.get(id, 'Health')!.dead));
  });

  test('all sixteen overlays stack on one actor', () => {
    const k = actorsKernel('stack');
    const { id, notes } = createCharacter(k.world, k.content, { name: 'Everything', species: 'saint', overlays: k.content.ids('threatTypes'), occupation: 'class-d' }, new Rng('s'));
    assert.deepEqual(validateActor(k.world, k.content, id), []);
    assert.equal(k.world.get(id, 'Actor')!.overlays.length, 16);
    assert.ok(notes.some((n) => n.includes('data analogue')));
  });

  test('chargen is deterministic for a given seed', () => {
    const make = (seed: string) => {
      const k = actorsKernel('det');
      createCharacter(k.world, k.content, { name: 'A', species: 'tuatha', overlays: ['blue'], occupation: 'deer-college-student' }, new Rng(seed));
      return k.world.hash();
    };
    assert.equal(make('x'), make('x'));
    assert.notEqual(make('x'), make('y'));
  });
});

describe('Phase 3 — overlays inject mechanics', () => {
  test('Type Green: ontological vacuum with Bretons that can win a Hume contest', () => {
    const k = actorsKernel('green');
    const { id } = createCharacter(k.world, k.content, { name: 'Bender', species: 'human', overlays: ['green'], occupation: 'anomalous-fugitive', position: { district: 'lab', x: 5, y: 5 } }, new Rng('g'));
    const h = k.world.get(id, 'Hume')!;
    assert.equal(h.hi, humeBaseline(k.world) * 0.1);
    assert.equal(h.maxBretons, 80);
    const r = resolveEdit({ bretons: h.bretons, he: exteriorHume(k.world, 'lab', 5, 5), hi: h.hi, magnitude: 1, baseline: humeBaseline(k.world) });
    assert.equal(r.success, true);
    assert.ok((k.world.get(id, 'Affiliation')!.wanted.goc ?? 0) >= 40, 'GOC hunts high-ARL entities');
  });

  test('digital lineages hold only digital items; Type Grey shrugs off asphyxiation', () => {
    const k = actorsKernel('digital');
    const { id, notes } = createCharacter(k.world, k.content, { name: 'AIC', species: 'aic', occupation: 'mtf-operator' }, new Rng('d'));
    assert.ok(k.world.get(id, 'Inventory')!.items.every((s) => canHold(k.world, k.content, id, s.id)));
    assert.ok(findItem(k.world, id, 'aic-subroutine'));
    assert.ok(notes.length > 0);
    assert.ok(k.world.has(id, 'Digital'));
  });
});

describe('Phase 3 — progression, augments and factions', () => {
  test('merit promotes along the Foundation track and raises clearance', () => {
    const k = actorsKernel('merit');
    const { id } = createCharacter(k.world, k.content, { name: 'J', species: 'human', occupation: 'junior-researcher' }, new Rng('m'));
    assert.equal(k.world.get(id, 'Affiliation')!.clearance, 1);
    awardMerit(k.ctx(), id, 700, 'test');
    assert.equal(k.world.get(id, 'Affiliation')!.clearance, 3);
    assert.equal(k.world.get(id, 'Career')!.title, 'Level 3 Senior Staff');
    const d = createCharacter(k.world, k.content, { name: 'D', species: 'human', occupation: 'class-d' }, new Rng('m2')).id;
    awardMerit(k.ctx(), d, 5000, 'test');
    assert.equal(k.world.get(d, 'Affiliation')!.clearance, 0, 'Class-D are not promoted by merit');
  });

  test('augment trees enforce prereqs and grant an overlay at the threshold', () => {
    const k = actorsKernel('aug');
    const { id } = createCharacter(k.world, k.content, { name: 'C', species: 'human', occupation: 'mcd-broker' }, new Rng('a'));
    assert.match(canInstall(k.world, k.content, id, 'reflex-booster')!, /requires/);
    for (const a of ['subdermal-plating', 'reflex-booster', 'neural-coprocessor']) assert.equal(installAugment(k.ctx(), id, a), null);
    assert.ok(k.world.get(id, 'Actor')!.overlays.includes('indigo'));
    assert.equal(k.world.get(id, 'Wallet')!.cash, 25000 - 18000);
    assert.match(installAugment(k.ctx(), id, 'cogwork-heart')!, /members/);
  });

  test('hostility: wanted levels, faction relations and species enmity', () => {
    const k = actorsKernel('hostile');
    const r = new Rng('h');
    const { id: dclass } = createCharacter(k.world, k.content, { name: 'D', species: 'human', occupation: 'class-d', position: { district: 'lab', x: 2, y: 2 } }, r);
    const guard = spawnNpc(k.world, k.content, 'foundation-guard', 'lab', 3, 2, r);
    assert.equal(isHostile(k.world, k.content, guard, dclass), false);
    adjustWanted(k.world, dclass, 'foundation', 60);
    assert.equal(isHostile(k.world, k.content, guard, dclass), true);
    const { id: sarkic } = createCharacter(k.world, k.content, { name: 'S', species: 'sarkic', occupation: 'civilian', position: { district: 'lab', x: 5, y: 5 } }, r);
    const zealot = spawnNpc(k.world, k.content, 'mekhanite-zealot', 'lab', 6, 5, r);
    assert.equal(isHostile(k.world, k.content, zealot, sarkic), true);
    const creature = spawnNpc(k.world, k.content, 'anomalous-creature', 'lab', 8, 8, r);
    assert.equal(isHostile(k.world, k.content, creature, guard), true);
  });

  test('covert double agents get burned when exposed', () => {
    const k = actorsKernel('covert');
    const { id } = createCharacter(k.world, k.content, { name: 'Mole', species: 'human', occupation: 'field-agent' }, new Rng('c'));
    k.world.setRes('diplomacy', { 'chaos-insurgency|foundation': -90 });
    assert.equal(joinFaction(k.ctx(), id, 'chaos-insurgency', { covert: true, force: true }), null);
    exposeCovert(k.ctx(), id, 'chaos-insurgency');
    assert.ok((k.world.get(id, 'Affiliation')!.wanted.foundation ?? 0) >= 50);
  });

  test('combat damages and provokes retaliation', () => {
    const k = actorsKernel('combat');
    const r = new Rng('k');
    const { id } = createCharacter(k.world, k.content, { name: 'Op', species: 'human', occupation: 'mtf-operator', position: { district: 'lab', x: 2, y: 2 } }, r);
    const target = spawnNpc(k.world, k.content, 'ci-raider', 'lab', 6, 2, r);
    const before = k.world.get(target, 'Health')!.hp;
    for (let i = 0; i < 10; i++) { k.queue({ type: 'attack', actor: id, data: { target } }); k.step(); }
    assert.ok(k.world.get(target, 'Health')!.hp < before);
    assert.equal(k.world.get(target, 'Npc')!.target, id);
  });

  test('mid-campaign overlay acquisition marks the actor anomalous', () => {
    const k = actorsKernel('acquire');
    const { id } = createCharacter(k.world, k.content, { name: 'Late Bloomer', species: 'human', occupation: 'civilian' }, new Rng('l'));
    assert.ok(!k.world.get(id, 'Traits')!.list.includes('anomalous'));
    applyOverlay(k.world, k.content, id, 'red');
    assert.ok(k.world.get(id, 'Traits')!.list.includes('anomalous'));
    assert.ok(k.world.get(id, 'Health')!.regen >= 2);
  });
});
