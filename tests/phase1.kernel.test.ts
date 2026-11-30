import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { World, DeterminismError } from '../src/core/ecs.ts';
import { Kernel, type Action, type QueuedAction } from '../src/core/kernel.ts';
import { Rng, streamFor } from '../src/core/rng.ts';
import { ContentRegistry, ContentError } from '../src/core/registry.ts';
import { SchemaSet } from '../src/core/schema.ts';
import { emptyMap, isPassable, findPath, lineOfSight, setTile } from '../src/core/grid.ts';
import { serializeSave, deserializeSave, SaveError } from '../src/core/persistence.ts';
import { formatDate, timeOfDay, TICKS_PER_DAY } from '../src/core/time.ts';
import { CORE_SCHEMAS } from '../src/content/schemas.ts';
import type { DistrictMap } from '../src/core/components.ts';
import type { EraDef } from '../src/content/types.ts';

// ---------------------------------------------------------------- gate harness
const DISTRICTS = 20;
const INACTIVE = new Set(['d-15', 'd-16', 'd-17', 'd-18', 'd-19']);

function installGateSystems(k: Kernel): void {
  k.addPlanner({
    name: 'wander',
    plan(ctx, out) {
      const maps = ctx.world.res('maps');
      for (const id of ctx.activeEntities()) {
        const w = ctx.world.get(id, 'Wanderer');
        if (!w) continue;
        const r = ctx.rng(`wander:${id}`);
        if (!r.chance(w.chance)) continue;
        const pos = ctx.world.get(id, 'Position')!;
        const [dx, dy] = r.pick([[0, -1], [1, 0], [0, 1], [-1, 0]] as const);
        if (!isPassable(maps[pos.district], pos.x + dx, pos.y + dy)) continue;
        out.push({ type: 'move', actor: id, initiative: ctx.world.get(id, 'Initiative')?.value ?? 0, data: { dx, dy } });
      }
    },
  });
  k.handle('move', (ctx, a: QueuedAction) => {
    const pos = ctx.world.get(a.actor, 'Position')!;
    const { dx, dy } = a.data as { dx: number; dy: number };
    const map = ctx.world.res('maps')[pos.district];
    if (isPassable(map, pos.x + dx, pos.y + dy)) ctx.world.move(a.actor, pos.x + dx, pos.y + dy);
  });
  k.addMacro({
    name: 'drift',
    run(ctx, inactive) {
      const counters = ctx.world.res('counters');
      for (const d of inactive) {
        counters[`macro:${d}`] = (counters[`macro:${d}`] ?? 0) + 1;
        for (const id of ctx.world.entitiesIn(d)) {
          const r = ctx.rng(`drift:${id}`);
          if (r.chance(0.25) && ctx.world.has(id, 'Wanderer')) {
            const map = ctx.world.res('maps')[d];
            const x = r.int(1, map.width - 2), y = r.int(1, map.height - 2);
            ctx.world.move(id, x, y);
          }
        }
      }
    },
  });
}

function buildGateWorld(seed: string, entities = 10_000): Kernel {
  const world = new World(seed);
  const k = new Kernel(world, new ContentRegistry(CORE_SCHEMAS));
  k.macroInterval = 10;
  const maps: Record<string, DistrictMap> = {};
  for (let d = 0; d < DISTRICTS; d++) maps[`d-${d}`] = emptyMap(`d-${d}`, `District ${d}`, 64, 32);
  world.setRes('maps', maps);
  world.setRes('counters', {});
  world.setActiveDistricts(Object.keys(maps).filter((d) => !INACTIVE.has(d)));
  const r = new Rng(`${seed}:spawn`);
  for (let i = 0; i < entities; i++) {
    const id = world.create();
    const d = `d-${i % DISTRICTS}`;
    world.move(id, r.int(1, 62), r.int(1, 30), d);
    world.add(id, 'Initiative', { value: r.int(0, 20) });
    if (i % 2 === 0) world.add(id, 'Wanderer', { chance: 0.6 });
  }
  installGateSystems(k);
  return k;
}

function resume(json: string): Kernel {
  const { world } = deserializeSave(json);
  const k = new Kernel(world, new ContentRegistry(CORE_SCHEMAS));
  k.macroInterval = 10;
  installGateSystems(k);
  return k;
}

describe('Phase 1 gate — 10,000 entities tick deterministically', () => {
  test('two independent runs and a save/load resume produce identical replay hashes', () => {
    const TICKS = 60;
    const a = buildGateWorld('gate-seed');
    const b = buildGateWorld('gate-seed');
    assert.equal(a.world.count(), 10_000);
    assert.equal(a.world.hash(), b.world.hash(), 'initial states match');

    const hashesA: string[] = [];
    const hashesB: string[] = [];
    let save = '';
    for (let t = 0; t < TICKS; t++) {
      a.step();
      b.step();
      if (t % 15 === 14) { hashesA.push(a.world.hash()); hashesB.push(b.world.hash()); }
      if (a.world.tick === 30) save = serializeSave(a.world, { label: 'mid', packs: [] });
    }
    assert.deepEqual(hashesA, hashesB, 'replay hashes identical at every checkpoint');

    const c = resume(save);
    assert.equal(c.world.tick, 30);
    while (c.world.tick < TICKS) c.step();
    assert.equal(c.world.hash(), a.world.hash(), 'resumed run converges with uninterrupted run');

    // Something actually happened: movers moved, idles did not, macro ran.
    const counters = a.world.res('counters');
    assert.equal(counters['macro:d-15'], TICKS / 10);
    assert.equal(counters['macro:d-0'], undefined, 'active districts receive no macro ticks');
    const different = buildGateWorld('other-seed');
    different.run(5);
    assert.notEqual(different.world.hash(), a.world.hash());
  });

  test('moving entities move and idle entities stay put', () => {
    const k = buildGateWorld('motion', 200);
    const before = new Map(k.world.query('Position').map((id) => [id, { ...k.world.get(id, 'Position')! }]));
    k.run(20);
    let moved = 0, idleMoved = 0;
    for (const id of k.world.query('Position')) {
      const p = k.world.get(id, 'Position')!;
      const q = before.get(id)!;
      const changed = p.x !== q.x || p.y !== q.y;
      if (k.world.has(id, 'Wanderer') && changed) moved++;
      if (!k.world.has(id, 'Wanderer') && changed) idleMoved++;
    }
    assert.ok(moved > 50, `expected many movers, got ${moved}`);
    assert.equal(idleMoved, 0);
  });
});

describe('Phase 1 — RNG streams', () => {
  test('identical seeds produce identical streams; labels are isolated', () => {
    const a = streamFor('s', 5, 'x'), b = streamFor('s', 5, 'x'), c = streamFor('s', 5, 'y'), d = streamFor('s', 6, 'x');
    const seq = (r: Rng) => Array.from({ length: 8 }, () => r.nextU32());
    const sa = seq(a);
    assert.deepEqual(sa, seq(b));
    assert.notDeepEqual(sa, seq(c));
    assert.notDeepEqual(sa, seq(d));
  });
  test('distribution helpers stay in range', () => {
    const r = new Rng('range');
    for (let i = 0; i < 1000; i++) {
      const n = r.int(3, 7);
      assert.ok(n >= 3 && n <= 7 && Number.isInteger(n));
      const f = r.next();
      assert.ok(f >= 0 && f < 1);
    }
    assert.equal(r.weighted(['a', 'b'], (x) => (x === 'a' ? 0 : 1)), 'b');
  });
});

describe('Phase 1 — World storage and spatial index', () => {
  test('query returns ascending ids and respects all component filters', () => {
    const w = new World('q');
    const ids = [w.create(), w.create(), w.create(), w.create()];
    w.add(ids[3], 'Name', { name: 'd' });
    w.add(ids[1], 'Name', { name: 'b' });
    w.add(ids[1], 'Initiative', { value: 1 });
    w.add(ids[0], 'Name', { name: 'a' });
    assert.deepEqual(w.query('Name'), [ids[0], ids[1], ids[3]]);
    assert.deepEqual(w.query('Name', 'Initiative'), [ids[1]]);
    w.destroy(ids[1]);
    assert.deepEqual(w.query('Name'), [ids[0], ids[3]]);
    assert.equal(w.create(), 5, 'ids are never reused');
  });

  test('Position objects are frozen and the spatial index follows moves', () => {
    const w = new World('p');
    const e = w.create();
    w.move(e, 2, 3, 'alpha');
    const pos = w.get(e, 'Position')!;
    assert.throws(() => { (pos as { x: number }).x = 9; }, TypeError);
    assert.deepEqual(w.at('alpha', 2, 3), [e]);
    w.move(e, 4, 4);
    assert.deepEqual(w.at('alpha', 2, 3), []);
    assert.deepEqual(w.at('alpha', 4, 4), [e]);
    w.move(e, 1, 1, 'beta');
    assert.deepEqual(w.entitiesIn('alpha'), []);
    assert.deepEqual(w.entitiesIn('beta'), [e]);
    w.destroy(e);
    assert.deepEqual(w.entitiesIn('beta'), []);
  });

  test('structural mutation during the plan stage throws DeterminismError', () => {
    const w = new World('guard');
    const k = new Kernel(w, new ContentRegistry());
    k.addPlanner({ name: 'naughty', plan(ctx) { (ctx.world as World).create(); } });
    assert.throws(() => k.step(), DeterminismError);
    assert.equal(w.isFrozen(), false, 'world thawed after the failed plan');
  });
});

describe('Phase 1 — kernel scheduling', () => {
  test('actions resolve by initiative desc, priority desc, actor asc, seq asc', () => {
    const w = new World('order');
    const k = new Kernel(w, new ContentRegistry());
    const ids = [w.create(), w.create(), w.create()];
    const order: string[] = [];
    k.handle('mark', (_c, a) => { order.push(String(a.data.tag)); });
    const acts: Action[] = [
      { type: 'mark', actor: ids[0], initiative: 1, data: { tag: 'low-init' } },
      { type: 'mark', actor: ids[2], initiative: 5, priority: 0, data: { tag: 'hi-init-a2' } },
      { type: 'mark', actor: ids[1], initiative: 5, priority: 0, data: { tag: 'hi-init-a1' } },
      { type: 'mark', actor: ids[0], initiative: 5, priority: 9, data: { tag: 'hi-init-prio' } },
      { type: 'mark', actor: ids[1], initiative: 5, priority: 0, data: { tag: 'hi-init-a1-second' } },
    ];
    for (const a of acts) k.queue(a);
    const report = k.step();
    assert.deepEqual(order, ['hi-init-prio', 'hi-init-a1', 'hi-init-a1-second', 'hi-init-a2', 'low-init']);
    assert.equal(report.resolved, 5);
  });

  test('actions from destroyed actors are skipped; unknown types are counted', () => {
    const w = new World('skip');
    const k = new Kernel(w, new ContentRegistry());
    const a = w.create(), b = w.create();
    const seen: number[] = [];
    k.handle('kill', (ctx, act) => { ctx.world.destroy(act.data.target as number); });
    k.handle('poke', (_c, act) => { seen.push(act.actor); });
    k.queue({ type: 'kill', actor: a, initiative: 10, data: { target: b } });
    k.queue({ type: 'poke', actor: b });
    k.queue({ type: 'mystery', actor: a });
    const r = k.step();
    assert.deepEqual(seen, []);
    assert.equal(r.unhandled, 1);
  });

  test('events flush in emission order, including cascades', () => {
    const w = new World('events');
    const k = new Kernel(w, new ContentRegistry());
    const log: string[] = [];
    k.on('a', (ctx) => { log.push('a'); ctx.emit({ type: 'c' }); });
    k.on('b', () => log.push('b'));
    k.on('c', () => log.push('c'));
    k.on('*', (_c, e) => log.push(`*${e.type}`));
    k.handle('go', (ctx) => { ctx.emit({ type: 'a' }); ctx.emit({ type: 'b' }); });
    k.queue({ type: 'go', actor: 0 });
    k.step();
    assert.deepEqual(log, ['a', '*a', 'b', '*b', 'c', '*c']);
  });

  test('post systems honour cadence and log is bounded', () => {
    const w = new World('cadence');
    const k = new Kernel(w, new ContentRegistry());
    let runs = 0;
    k.addSystem({ name: 'every3', stage: 'post', every: 3, run(ctx) { runs++; ctx.log(`run ${runs}`); } });
    k.run(9);
    assert.equal(runs, 3);
    for (let i = 0; i < 1000; i++) k.ctx().log('spam');
    assert.ok(w.res('log').entries.length <= 400);
  });
});

describe('Phase 1 — persistence', () => {
  test('tampered saves are rejected', () => {
    const k = buildGateWorld('tamper', 50);
    k.run(3);
    const json = serializeSave(k.world, { label: 't', packs: [] });
    const obj = JSON.parse(json);
    obj.world.components.Initiative[0][1].value = 999;
    assert.throws(() => deserializeSave(JSON.stringify(obj)), SaveError);
    assert.throws(() => deserializeSave('{nope'), SaveError);
  });
});

describe('Phase 1 — grid', () => {
  test('pathing, LOS and passability', () => {
    const map = emptyMap('g', 'g', 12, 8);
    for (let y = 1; y < 6; y++) setTile(map, 5, y, '#');
    const path = findPath(map, 1, 1, 9, 1, (x, y) => isPassable(map, x, y));
    assert.ok(path && path.length > 8, 'path goes around the wall');
    assert.equal(lineOfSight(map, 1, 3, 9, 3), false);
    assert.equal(lineOfSight(map, 1, 6, 9, 6), true);
    setTile(map, 5, 6, 'X');
    assert.equal(isPassable(map, 5, 6), false);
    assert.equal(isPassable(map, 5, 6, { ignoreSeals: true }), true);
    assert.equal(isPassable(map, 5, 3, { incorporeal: true }), true);
  });
});

describe('Phase 1 — schema validator and content registry', () => {
  test('validator handles refs, oneOf, additionalProperties and patterns', () => {
    const s = new SchemaSet(CORE_SCHEMAS);
    const good = { id: 'iii', name: 'Era', ordinal: 3, years: [1800, 1945], defaultStartYear: 1900, techTier: 2, veilState: 'forming', startingVeil: 90, description: 'x' };
    assert.deepEqual(s.validate('era.schema.json', { ...good, id: 'III' }), []);
    const bad = s.validate('era.schema.json', { ...good, id: 'III', veilState: 'torn', extra: 1, years: [1] });
    assert.ok(bad.some((e) => e.path === 'veilState'));
    assert.ok(bad.some((e) => e.path === 'extra'));
    assert.ok(bad.some((e) => e.path === 'years'));
    const cond = { trigger: { all: [{ metric: 'veil', op: '<=', value: 0 }, { flag: 'x' }] } };
    const ks = { id: 'k', code: 'K', name: 'n', description: 'd', effects: [], continuation: { modes: [], description: '' }, recoverable: true, canonBasis: 'primary', precedence: 1, ...cond };
    assert.deepEqual(s.validate('kclass-scenario.schema.json', ks), []);
    assert.ok(s.validate('kclass-scenario.schema.json', { ...ks, trigger: { metric: 'v', op: '~', value: 1 } }).length > 0);
  });

  test('registry rejects invalid packs and lets later packs override by id', () => {
    const reg = new ContentRegistry(CORE_SCHEMAS);
    const era: EraDef = { id: 'V', name: 'Contemporary', ordinal: 5, years: [2000, 2035], defaultStartYear: 2026, techTier: 4, veilState: 'intact', startingVeil: 85, description: 'now' };
    const r1 = reg.load({ id: 'core', eras: [era] });
    assert.equal(r1.added, 1);
    const r2 = reg.load({ id: 'mod', eras: [{ ...era, name: 'Modded' }] });
    assert.equal(r2.overridden, 1);
    assert.equal(reg.must('eras', 'V').name, 'Modded');
    assert.throws(() => reg.load({ id: 'broken', eras: [{ ...era, techTier: 99 }] }), ContentError);
    const lenient = reg.load({ id: 'lenient', eras: [{ ...era, techTier: 99 }] }, { strict: false });
    assert.ok(lenient.errors.length > 0);
  });
});

describe('Phase 1 — calendar', () => {
  test('dates advance from 08:00 on 1 January', () => {
    assert.equal(formatDate(2026, 0), '1 Jan 2026, 08:00');
    assert.equal(formatDate(2026, TICKS_PER_DAY), '2 Jan 2026, 08:00');
    assert.equal(timeOfDay(0), 'day');
    assert.equal(timeOfDay(13 * 60), 'night');
    assert.equal(formatDate(-499, 0), '1 Jan 500 BCE, 08:00');
  });
});
