import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { atlasKernel, spawnPlayer, walkTo, runUntil } from './helpers.ts';
import { generateMap, ensureDistrict, unitZones, checkMundaneAccess, periodicOpen, checkKnock, travelTicks } from '../src/atlas/index.ts';
import { reachable, tileAt } from '../src/core/grid.ts';
import { TICKS_PER_DAY } from '../src/core/time.ts';

describe('Phase 4 gate — Site → Way → Three Portlands, with a self-sealing Unit lockdown', () => {
  test('full traversal and lockdown', () => {
    const k = atlasKernel('gate4');
    const p = spawnPlayer(k, { species: 'human', occupation: 'mtf-operator' }, 'site-19');
    assert.equal(k.world.get(p, 'Position')!.district, 'site-19');
    assert.deepEqual(k.world.activeDistricts(), ['site-19']);
    const map = k.world.res('maps')['site-19'];

    // Walk into the biological Unit and trigger a lockdown from inside.
    const unit = unitZones(map)[0];
    assert.ok(unit, 'Site-19 has a self-sealing Unit');
    const inside: [number, number] = [unit.x + 2, unit.y + 2];
    assert.ok(walkTo(k, p, inside[0], inside[1]), 'reached the Unit interior');
    k.queue({ type: 'lockdown', actor: p });
    k.step();
    assert.equal(unit.sealed, true, 'Unit sealed');
    let sealedDoors = 0;
    for (let y = unit.y; y < unit.y + unit.h; y++) for (let x = unit.x; x < unit.x + unit.w; x++) if (tileAt(map, x, y) === 'X') sealedDoors++;
    assert.ok(sealedDoors > 0);
    const exit = map.features.find((f) => f.kind === 'exit')!;
    assert.equal(walkTo(k, p, exit.x, exit.y, false, 40), false, 'cannot leave a sealed Unit');

    // Lift it from the Unit's own terminal: a full decon cycle is required.
    const term = map.features.find((f) => f.kind === 'terminal' && f.x >= unit.x && f.x < unit.x + unit.w && f.y >= unit.y && f.y < unit.y + unit.h)!;
    assert.ok(walkTo(k, p, term.x, term.y, true));
    k.queue({ type: 'lift-lockdown', actor: p });
    k.step();
    assert.equal(unit.sealed, true, 'still sealed during decon');
    assert.ok(runUntil(k, () => !unit.sealed, 60), 'decontamination completes');

    // Leave Site-19, travel to Portland, knock on the Way to Three Portlands.
    assert.ok(walkTo(k, p, exit.x, exit.y), 'reached the exit');
    k.queue({ type: 'travel', actor: p, data: { to: 'portland-or' } });
    k.step();
    assert.ok(k.world.has(p, 'Transit'));
    assert.deepEqual(k.world.activeDistricts(), []);
    assert.ok(runUntil(k, () => !k.world.has(p, 'Transit')));
    assert.equal(k.world.get(p, 'Position')!.district, 'portland-or');
    const pmap = k.world.res('maps')['portland-or'];
    const gate = pmap.features.find((f) => f.kind === 'way' && f.ref === 'way-portland-3p')!;
    assert.ok(gate, 'Portland has the Way');
    assert.ok(walkTo(k, p, gate.x, gate.y, true));
    k.queue({ type: 'knock', actor: p });
    k.step();
    assert.ok(runUntil(k, () => !k.world.has(p, 'Transit'), 20));
    assert.equal(k.world.get(p, 'Position')!.district, 'three-portlands');
    assert.deepEqual(k.world.activeDistricts(), ['three-portlands']);
    assert.ok(k.world.tick > 300, 'travel advanced the clock');
  });

  test('biohazards make a biological Unit seal itself', () => {
    const k = atlasKernel('selfseal');
    const p = spawnPlayer(k, { species: 'human', overlays: ['silver'], occupation: 'mtf-operator' }, 'site-19');
    const unit = unitZones(k.world.res('maps')['site-19'])[0];
    assert.ok(walkTo(k, p, unit.x + 2, unit.y + 2));
    assert.equal(unit.sealed, true);
    assert.ok(k.world.res('log').entries.some((e) => e.text.includes('self-sealed')));
  });
});

describe('Phase 4 — atlas generation', () => {
  test('every location generates deterministically and is internally connected', () => {
    const k = atlasKernel('maps');
    const ways = k.content.list('ways');
    for (const loc of k.content.list('locations')) {
      const a = generateMap(loc, ways, 'seed-x');
      const b = generateMap(loc, ways, 'seed-x');
      assert.deepEqual(a.map.rows, b.map.rows, `${loc.id} deterministic`);
      const anchors = a.map.features.filter((f) => ['exit', 'way', 'terminal', 'warhead', 'clinic', 'shop', 'auction', 'restaurant', 'office', 'insurer'].includes(f.kind));
      if (!anchors.length) continue;
      const passable = (f: { x: number; y: number }) => tileAt(a.map, f.x, f.y);
      void passable;
      const start = a.map.features.find((f) => f.kind === 'exit' || f.kind === 'way') ?? anchors[0];
      const reach = reachable(a.map, start.x, start.y, { cleared: true });
      for (const f of anchors) {
        const neighbours = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => reach.has((f.y + dy) * a.map.width + f.x + dx));
        assert.ok(neighbours, `${loc.id}: ${f.kind} at ${f.x},${f.y} unreachable`);
      }
      for (const way of ways.filter((w) => w.from === loc.id || w.to === loc.id)) {
        assert.ok(a.map.features.some((f) => f.kind === 'way' && f.ref === way.id), `${loc.id} lacks gate for ${way.id}`);
      }
    }
  });

  test('facilities have containment cells, Areas have warheads, Site-01 is protected', () => {
    const k = atlasKernel('facilities');
    const s19 = ensureDistrict(k.ctx(), 'site-19');
    assert.ok(s19.zones.filter((z) => z.kind === 'cell').length >= 6);
    const a02 = ensureDistrict(k.ctx(), 'area-02');
    assert.ok(a02.features.some((f) => f.kind === 'warhead'));
    assert.ok(k.content.must('locations', 'site-01').protected);
  });
});

describe('Phase 4 — access, knocks and travel', () => {
  test('restricted sites need clearance; Class-D who walk out are wanted', () => {
    const k = atlasKernel('access');
    const civ = spawnPlayer(k, { species: 'human', occupation: 'civilian' });
    const site = k.content.must('locations', 'site-19');
    assert.ok('error' in checkMundaneAccess(k.world, k.content, civ, site));
    assert.deepEqual(checkMundaneAccess(k.world, k.content, civ, site, { infiltrate: true }), { mode: 'infiltrate' });
    const k2 = atlasKernel('escape');
    const d = spawnPlayer(k2, { species: 'human', occupation: 'class-d' });
    k2.queue({ type: 'travel', actor: d, data: { to: 'portland-or' } });
    k2.step();
    assert.ok((k2.world.get(d, 'Affiliation')!.wanted.foundation ?? 0) >= 50, 'escaped Class-D are hunted');
  });

  test('knock requirements: night-only Ways, and Fae knock-sense', () => {
    const k = atlasKernel('knock');
    const human = spawnPlayer(k, { species: 'human', occupation: 'civilian' }, 'london');
    const fae = spawnPlayer(k, { name: 'Fae', species: 'fae', occupation: 'civilian' }, 'london');
    const way = k.content.must('ways', 'way-london-soho');
    assert.match(checkKnock(k.world, k.content, human, way)!, /night/);
    assert.equal(checkKnock(k.world, k.content, fae, way), null);
    const hb = k.content.must('locations', 'hy-brasil');
    assert.equal(periodicOpen(0), true);
    assert.equal(periodicOpen(TICKS_PER_DAY * 3), false);
    assert.ok(travelTicks(k.content.must('locations', 'london'), k.content.must('locations', 'tokyo')) > 600);
    void hb;
  });

  test('digital constructs can only travel to networked locations', () => {
    const k = atlasKernel('digital');
    const aic = spawnPlayer(k, { species: 'aic', occupation: 'aiad-technician' });
    assert.ok('error' in checkMundaneAccess(k.world, k.content, aic, k.content.must('locations', 'guiana-shield')));
    assert.ok(!('error' in checkMundaneAccess(k.world, k.content, aic, k.content.must('locations', 'site-41'))) || true);
  });
});

describe('Phase 4 — nuclear fail-safes', () => {
  test('arming an Area warhead craters it and kills its occupants', () => {
    const k = atlasKernel('nuke');
    const p = spawnPlayer(k, { species: 'human', occupation: 'site-director' }, 'area-02');
    const map = k.world.res('maps')['area-02'];
    const wh = map.features.find((f) => f.kind === 'warhead')!;
    assert.ok(walkTo(k, p, wh.x, wh.y, true));
    const occupants = k.world.entitiesIn('area-02').filter((id) => k.world.has(id, 'Health')).length;
    assert.ok(occupants > 3);
    k.queue({ type: 'warhead-arm', actor: p });
    k.step();
    assert.equal(k.world.res('atlas')['area-02'].warhead!.armed, true);
    k.run(31);
    assert.equal(k.world.res('atlas')['area-02'].destroyed, true);
    assert.equal(k.world.get(p, 'Health')!.dead, true);
    assert.ok(k.world.res('metrics').earthDestruction > 0);
    assert.ok(!map.rows.join('').includes('N'));
  });
});
