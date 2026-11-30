import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fullKernel, spawnPlayer, walkTo, runUntil } from './helpers.ts';
import { World } from '../src/core/ecs.ts';
import { Kernel } from '../src/core/kernel.ts';
import { createRegistry } from '../src/content/core-pack.ts';
import { serializeSave, deserializeSave } from '../src/core/persistence.ts';
import { SchemaSet } from '../src/core/schema.ts';
import { CORE_SCHEMAS } from '../src/content/schemas.ts';
import { Rng } from '../src/core/rng.ts';
import { TICKS_PER_DAY } from '../src/core/time.ts';
import { kill } from '../src/parascience/biology.ts';
import { addItem } from '../src/actors/index.ts';
import { enterLocation, ensureDistrict } from '../src/atlas/index.ts';
import { adjustVeil } from '../src/sandbox/index.ts';
import {
  breach, recontain, generateAnomaly, crossTest, findRule, codexEntry, continueAfterDeath, deathOptions, triggerScenario,
  performRecovery, restoreProcedural, installRegistry, scpDef, seatPlayer,
} from '../src/registry/index.ts';

function anomalyEntity(k: Kernel, scp: string): number {
  const id = k.world.res('registry').entities[scp];
  assert.ok(id !== undefined, `${scp} spawned`);
  return id;
}

describe('Phase 6 gate — O5 coup, then an XK/ZK scenario with continuation and SCP-2000 recovery', () => {
  test('Ethics Committee coup via Omega-1, XK Scorched Earth, Corbenic survival, SCP-2000 recovery', () => {
    const k = fullKernel('gate6');
    const p = spawnPlayer(k, { species: 'human', occupation: 'ethics-committee-member' }, 'site-19');
    const council = k.world.res('council');
    council.seats[2].violations = 2;
    const map = k.world.res('maps')['site-19'];
    const term = map.features.find((f) => f.kind === 'terminal' && f.ref === 'admin')!;
    assert.ok(walkTo(k, p, term.x, term.y, true));
    k.queue({ type: 'investigate', actor: p, data: { seat: 3 } });
    k.step();
    assert.equal(council.seats[2].evidence, 1);
    k.queue({ type: 'ascend', actor: p, data: { path: 'ethics', seat: 3 } });
    k.step();
    assert.equal(council.playerSeat, null, 'insufficient evidence blocks the coup');
    k.run(TICKS_PER_DAY);
    k.queue({ type: 'investigate', actor: p, data: { seat: 3 } });
    k.step();
    assert.equal(council.seats[2].evidence, 2);
    k.queue({ type: 'ascend', actor: p, data: { path: 'ethics', seat: 3 } });
    k.step();
    assert.equal(council.playerSeat, 3, 'player seated as O5-3');
    assert.equal(council.seats[2].holder, 'player');
    assert.equal(k.world.get(p, 'Affiliation')!.clearance, 5);

    // Overwatch is live: fund front companies.
    k.queue({ type: 'overwatch', actor: p, data: { command: 'fund', amount: 200000 } });
    k.step();
    assert.ok(k.world.res('economy').frontCompanyIncome > 0);

    // SCP-2317's last chain breaks: XK-Class Scorched Earth.
    k.world.res('metrics').devourerChains = 0;
    k.run(60);
    const kc = k.world.res('kclass');
    assert.ok(kc.active.includes('xk-scorched'), `active: ${kc.active}`);
    assert.equal(k.world.res('atlas')['site-19'].destroyed, true);
    assert.equal(k.world.res('atlas')['yellowstone']?.destroyed ?? false, false, 'SCP-2000 is hardened');
    assert.equal(k.world.get(p, 'Health')!.dead, true, 'player on Earth is killed');
    const death = k.world.res('death');
    assert.equal(death.pending, true);
    assert.ok(death.options.includes('corbenic'));
    assert.ok(death.options.includes('scp-2000-clone'));

    // Continue into post-apocalyptic survival in Corbenic.
    assert.equal(continueAfterDeath(k.ctx(), p, 'corbenic'), null);
    k.flushEvents();
    assert.equal(k.world.get(p, 'Position')!.district, 'corbenic');
    assert.equal(k.world.get(p, 'Health')!.dead, false);
    k.run(120);
    assert.ok(kc.active.includes('xk-scorched'), 'the scenario persists; the sandbox continues');

    // Reach Yellowstone and activate SCP-2000.
    enterLocation(k.ctx(), p, 'yellowstone');
    k.queue({ type: 'activate-2000', actor: p });
    k.step();
    assert.ok(!kc.active.includes('xk-scorched'), 'recovered');
    assert.equal(kc.recoveries, 1);
    assert.equal(k.world.res('atlas')['site-19'].destroyed, false, 'Earth restored');
    assert.equal(k.world.res('metrics').humanity, 100);
  });

  test('ZK reality failure is irreversible; only those outside the baseline survive', () => {
    const k = fullKernel('zk');
    const earth = spawnPlayer(k, { name: 'Earthbound', species: 'human', occupation: 'civilian' }, 'portland-or');
    const k2 = fullKernel('zk2');
    const traveller = spawnPlayer(k2, { name: 'Librarian', species: 'yokai', occupation: 'serpents-hand-agent' }, 'wanderers-library');
    for (const kk of [k, k2]) kk.world.res('metrics').narrativeInstability = 100;
    k.run(60); k2.run(60);
    assert.ok(k.world.res('kclass').active.includes('zk'));
    assert.equal(k.world.get(earth, 'Health')!.dead, true);
    assert.equal(k2.world.get(traveller, 'Health')!.dead, false, 'escaped through the Ways');
    assert.deepEqual(performRecovery(k2.ctx(), traveller, 'scp-2000'), [], 'ZK cannot be recovered');
  });

  test('violent usurpation: kill an Overseer, clear Alpha-1, seize the seat', () => {
    const k = fullKernel('usurp');
    const p = spawnPlayer(k, { species: 'human', overlays: ['green'], occupation: 'ci-operative' }, 'site-01');
    const council = k.world.res('council');
    const o5 = council.seats[0].entity!;
    assert.ok(o5 !== undefined, 'Overseers are present at Site-01');
    for (const id of k.world.entitiesIn('site-01')) if (k.world.get(id, 'Traits')?.list.includes('alpha-1')) kill(k.ctx(), id, 'test');
    kill(k.ctx(), o5, 'assassinated', p);
    k.flushEvents();
    assert.equal(council.seats[0].holder, 'vacant');
    k.queue({ type: 'ascend', actor: p, data: { path: 'usurp' } });
    k.step();
    assert.equal(council.playerSeat, 1);
    assert.equal(k.world.res('flags').usurper, true);
  });

  test('shadow takeover makes the player the Administrator', () => {
    const k = fullKernel('shadow');
    const p = spawnPlayer(k, { species: 'human', occupation: 'mcd-broker' }, 'three-portlands');
    for (let s = 1; s <= 7; s++) {
      addItem(k.world, k.content, p, 'o5-dossier');
      k.queue({ type: 'blackmail', actor: p, data: { seat: s } });
      k.step();
    }
    k.queue({ type: 'ascend', actor: p, data: { path: 'shadow' } });
    k.step();
    assert.equal(k.world.res('council').administrator.holder, 'player');
    k.queue({ type: 'overwatch', actor: p, data: { command: 'vote', seed: 'scarlet-king' } });
    k.step();
    assert.deepEqual(k.world.res('config').scp001, ['scarlet-king']);
  });
});

describe('Phase 6 — anomalies, breaches and recontainment', () => {
  test('SCPs spawn into cells; breaches dispatch MTFs; recontainment returns them', () => {
    const k = fullKernel('breach');
    const p = spawnPlayer(k, { species: 'human', occupation: 'mtf-operator' }, 'site-19');
    const s682 = anomalyEntity(k, 'scp-682');
    const an = k.world.get(s682, 'Anomaly')!;
    assert.equal(an.status, 'contained');
    assert.ok(an.cell);
    const units: string[] = [];
    k.on('dispatch', (_c, e) => units.push(String(e.unit)));
    breach(k.ctx(), s682, 'test');
    k.flushEvents();
    assert.equal(an.status, 'breached');
    assert.ok(units.length > 0, 'an MTF was dispatched');
    assert.ok(k.world.get(s682, 'Npc')?.hostileTo?.includes('all'));
    k.run(40);
    assert.ok(k.world.entitiesIn('site-19').some((id) => !!k.world.get(id, 'Npc')?.squad), 'the squad arrived');
    recontain(k.ctx(), s682, p);
    assert.equal(an.status, 'contained');
    const pos = k.world.get(s682, 'Position')!;
    assert.ok(pos.x >= an.cell!.x && pos.x < an.cell!.x + an.cell!.w);
  });

  test('SCP-173 kills when no one is watching', () => {
    const k = fullKernel('173');
    spawnPlayer(k, { species: 'human', occupation: 'junior-researcher' }, 'site-19');
    const s173 = anomalyEntity(k, 'scp-173');
    const map = k.world.res('maps')['site-19'];
    const cell = k.world.get(s173, 'Anomaly')!.cell!;
    const victim = k.world.query('Npc').find((id) => k.world.get(id, 'Npc')!.role === 'class-d')!;
    k.world.get(victim, 'Traits')!.list.push('blind');
    k.world.move(victim, cell.x + 1, cell.y + 3 < cell.y + cell.h ? cell.y + 2 : cell.y + 1);
    breach(k.ctx(), s173, 'test');
    k.flushEvents();
    for (const id of k.world.query('Npc')) if (id !== victim && k.world.get(id, 'Position')?.district === 'site-19' && !k.world.get(id, 'Traits')!.list.includes('blind')) k.world.get(id, 'Traits')!.list.push('blind');
    const pl = k.world.res('config').playerId;
    k.world.get(pl, 'Traits')!.list.push('blind');
    assert.ok(runUntil(k, () => k.world.get(victim, 'Health')!.dead, 30), 'neck snapped');
    void map;
  });

  test('procedural anomalies validate against the SCPAnomaly schema and persist through saves', () => {
    const k = fullKernel('procgen');
    const schemas = new SchemaSet(CORE_SCHEMAS);
    for (let i = 0; i < 50; i++) {
      const def = generateAnomaly(k.world, k.content, new Rng(`p${i}`), 'site-19');
      assert.deepEqual(schemas.validate('scp-anomaly.schema.json', def), [], def.id);
    }
    const p = spawnPlayer(k, { species: 'human', occupation: 'researcher' }, 'site-19');
    const map = k.world.res('maps')['site-19'];
    const term = map.features.find((f) => f.kind === 'terminal' && f.ref === 'research')!;
    k.world.get(p, 'Affiliation')!.clearance = 3;
    assert.ok(walkTo(k, p, term.x, term.y, true));
    k.queue({ type: 'discover', actor: p });
    k.step();
    const proc = k.world.res('registry').procedural;
    assert.equal(proc.length, 1);
    const json = serializeSave(k.world, { label: 't', packs: ['core'] });
    const restored = new Kernel(deserializeSave(json).world, createRegistry());
    restoreProcedural(restored.world, restored.content);
    assert.ok(scpDef(restored.content, restored.world, proc[0].id));
  });

  test('Project Isorropia: rules, overrides and mod precedence', () => {
    const k = fullKernel('isorropia', 'V', [{ id: 'test-mod', isorropia: [{ a: 'hume', b: 'antimemetic', result: 'hiemal', chance: 1, note: 'forced' }] }]);
    assert.equal(findRule(k.content, 'antimemetic', 'hume').chance, 1);
    const r = crossTest(k.ctx(), 'scp-239', 'scp-3125');
    assert.equal(r.result, 'hiemal');
    assert.equal(k.world.res('registry').overrides['scp-239'], 'hiemal');
    assert.equal(findRule(k.content, 'nonsense', 'other').result, 'inert');
  });

  test('the codex redacts by clearance', () => {
    const k = fullKernel('codex');
    const civ = spawnPlayer(k, { species: 'human', occupation: 'civilian' });
    const entry = codexEntry(k.world, k.content, civ, 'scp-3000')!;
    assert.ok(entry.locked);
    assert.match(entry.body, /DATA EXPUNGED/);
    k.world.get(civ, 'Affiliation')!.clearance = 5;
    assert.equal(codexEntry(k.world, k.content, civ, 'scp-3000')!.locked, false);
    assert.equal(codexEntry(k.world, k.content, civ, 'scp-6820')!.locked, true, 'Level 6 stays sealed');
  });
});

describe('Phase 6 — K-Class scenarios and death continuity', () => {
  test('Lifted Veil triggers at 0% and a global Class-E dispersal recovers it', () => {
    const k = fullKernel('veil0');
    const p = spawnPlayer(k, { species: 'human', occupation: 'o5-overseer' }, 'site-01');
    seatPlayer(k.ctx(), p, 1, 'appointment');
    adjustVeil(k.world, -100);
    k.run(60);
    assert.ok(k.world.res('kclass').active.includes('lifted-veil'));
    k.queue({ type: 'overwatch', actor: p, data: { command: 'disperse', drug: 'E', scope: 'global' } });
    k.step();
    assert.ok(!k.world.res('kclass').active.includes('lifted-veil'));
    assert.ok(k.world.res('veil').global >= 25);
  });

  test('SCP-140 writing drives CK-Class restructuring; replicators drive NK', () => {
    const k = fullKernel('ck');
    const p = spawnPlayer(k, { species: 'human', occupation: 'researcher' }, 'site-19');
    for (let i = 0; i < 9; i++) {
      const st = addItem(k.world, k.content, p, 'scp-140-chronicle')!;
      k.queue({ type: 'use-item', actor: p, data: { uid: st.uid } });
      k.step();
    }
    k.run(60);
    assert.ok(k.world.res('kclass').active.includes('ck'));
    assert.equal(k.world.res('gois').daevites.status, 'active');
    k.world.res('metrics').replicatorMass = 2e6;
    k.run(60);
    assert.ok(k.world.res('kclass').active.includes('nk'));
  });

  test('Foundation staff dying on a networked Site may become an Omega-0 saint', () => {
    const k = fullKernel('saint');
    const p = spawnPlayer(k, { species: 'human', occupation: 'mtf-operator' }, 'site-19');
    const opts = deathOptions(k.ctx(), p, 'test');
    assert.ok(opts.includes('omega-0') && opts.includes('scp-2000-clone') && opts.includes('legacy'));
    kill(k.ctx(), p, 'test');
    k.flushEvents();
    assert.equal(continueAfterDeath(k.ctx(), p, 'omega-0'), null);
    assert.equal(k.world.get(p, 'Actor')!.species, 'saint');
    assert.ok(k.world.get(p, 'Traits')!.list.includes('digital'));
    assert.equal(k.world.get(p, 'Health')!.dead, false);
  });

  test('ΩK: when death ends, nobody dies', () => {
    const k = fullKernel('omega');
    const p = spawnPlayer(k, { species: 'human', occupation: 'civilian' });
    triggerScenario(k.ctx(), 'omega-k');
    kill(k.ctx(), p, 'test');
    k.flushEvents();
    assert.equal(k.world.get(p, 'Health')!.dead, false);
  });
});

describe('Phase 6 — whole-world determinism', () => {
  test('a full simulated day replays identically and survives save/load', () => {
    const run = (save?: string) => {
      let k: Kernel;
      if (save) {
        k = new Kernel(deserializeSave(save).world, createRegistry());
        restoreProcedural(k.world, k.content);
        installRegistry(k);
      } else {
        k = fullKernel('det6');
        spawnPlayer(k, { species: 'human', occupation: 'field-agent' }, 'site-19');
        ensureDistrict(k.ctx(), 'site-01');
      }
      return k;
    };
    const a = run(), b = run();
    let mid = '';
    for (let i = 0; i < TICKS_PER_DAY; i++) {
      a.step(); b.step();
      if (a.world.tick === 720) mid = serializeSave(a.world, { label: 'mid', packs: ['core'] });
    }
    assert.equal(a.world.hash(), b.world.hash());
    const c = run(mid);
    while (c.world.tick < a.world.tick) c.step();
    assert.equal(c.world.hash(), a.world.hash());
    void World;
  });
});
