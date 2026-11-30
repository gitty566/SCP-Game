import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createRegistry } from '../src/content/core-pack.ts';
import { ContentError } from '../src/core/registry.ts';
import { TILES } from '../src/core/grid.ts';
import { Game, runCommand, buildView, PRESETS } from '../src/game/index.ts';
import {
  buildAtlas, builtinSprites, THEMES, TILE_NAMES, terrainKey, SPECIES_LOOK, OUTFITS, OCCUPATION_OUTFIT, BLUEPRINT_OUTFIT, SQUAD_OUTFIT,
  TEMPLATE_SPRITE, ITEM_DRAW, entityKey, actorKey, TILE,
} from '../src/tileset/index.ts';
import { encodePng } from '../src/tileset/png.ts';
import type { ContentPack, SpriteDef } from '../src/content/types.ts';

const content = createRegistry();
const atlas = buildAtlas(content);
const has = (k: string) => k in atlas.manifest.sprites;

function grid(ch: string): string[] { return Array.from({ length: 16 }, () => ch.repeat(16)); }

describe('Tileset: terrain', () => {
  test('every map tile glyph has a tile name', () => {
    for (const ch of Object.keys(TILES)) assert.ok(TILE_NAMES[ch], `no tile name for '${ch}'`);
  });

  test('every glyph resolves to a sprite in every district theme', () => {
    for (const theme of THEMES) {
      for (const ch of Object.keys(TILES)) {
        const key = terrainKey(['...', `.${ch}.`, '...'], 1, 1, theme);
        assert.ok(has(key), `${theme} '${ch}' -> ${key} missing`);
      }
    }
  });

  test('all 16 wall masks exist in every theme and autotiling picks them', () => {
    for (const theme of THEMES) for (let m = 0; m < 16; m++) assert.ok(has(`tile:${theme}:wall:${m}`), `${theme} wall ${m}`);
    const rows = ['#.#', '###', '...'];
    // centre wall: wall to north? no ('.'), east and west yes, south no
    assert.equal(terrainKey(rows, 1, 1, 'facility'), 'tile:facility:wall:10');
    // map edges count as wall
    assert.equal(terrainKey(rows, 0, 0, 'town'), 'tile:town:wall:13');
  });

  test('unknown templates fall back to the facility theme', () => {
    assert.equal(terrainKey(['#'], 0, 0, 'no-such-theme'), 'tile:facility:wall:15');
  });

  test('both floor variants appear across a district', () => {
    const rows = [Array(40).fill('.').join('')];
    const keys = new Set(Array.from({ length: 40 }, (_, x) => terrainKey(rows, x, 0, 'realm')));
    assert.deepEqual([...keys].sort(), ['tile:realm:floor:0', 'tile:realm:floor:1']);
  });
});

describe('Tileset: actors', () => {
  test('every species has a look', () => {
    for (const sp of content.list('species')) assert.ok(SPECIES_LOOK[sp.id], `species ${sp.id}`);
  });

  test('every occupation, blueprint and squad maps to a drawn outfit', () => {
    for (const o of content.list('occupations')) assert.ok(OUTFITS[OCCUPATION_OUTFIT[o.id]], `occupation ${o.id}`);
    for (const b of content.list('blueprints')) {
      if (b.id === 'anomalous-creature') continue;
      assert.ok(OUTFITS[BLUEPRINT_OUTFIT[b.id]], `blueprint ${b.id}`);
    }
    for (const o of Object.values(SQUAD_OUTFIT)) assert.ok(OUTFITS[o], `squad outfit ${o}`);
  });

  test('every species × outfit combination is in the atlas', () => {
    for (const sp of Object.keys(SPECIES_LOOK)) for (const o of Object.keys(OUTFITS)) assert.ok(has(`actor:${sp}:${o}`), `${sp}:${o}`);
    assert.equal(actorKey('no-such-species', 'no-such-outfit'), 'actor:human:civilian');
    for (const k of ['npc:creature', 'npc:zombie', 'misc:corpse']) assert.ok(has(k), k);
  });
});

describe('Tileset: anomalies and items', () => {
  test('every SCP has a dedicated sprite or a template fallback', () => {
    for (const s of content.list('scps')) {
      if (has(`scp:${s.id}`)) continue;
      const t = TEMPLATE_SPRITE[s.behavior.template];
      assert.ok(t && has(t), `${s.id} (template ${s.behavior.template}) has no sprite`);
    }
  });

  test('every procedural vector template has a fallback sprite', () => {
    for (const v of content.procgen!.vectors) assert.ok(has(TEMPLATE_SPRITE[v.template] ?? ''), `vector ${v.id} (${v.template})`);
  });

  test('every item id has its own sprite', () => {
    for (const it of content.list('items')) {
      assert.ok(ITEM_DRAW[it.id], `no drawing for item ${it.id}`);
      assert.ok(has(`item:${it.id}`), `item:${it.id}`);
    }
    for (const k of ['item:pile', 'ui:player', 'ui:hostile', 'ui:target', 'ui:contained', 'ui:breach', 'ui:pip']) assert.ok(has(k), k);
  });
});

describe('Tileset: atlas', () => {
  test('every sprite frame is 16×16 with visible pixels', () => {
    for (const s of builtinSprites()) {
      assert.ok(s.frames.length >= 1 && s.frames.length <= 8, `${s.key} frame count`);
      for (const f of s.frames) {
        assert.equal(f.length, TILE * TILE * 4, `${s.key} size`);
        let opaque = 0;
        for (let i = 3; i < f.length; i += 4) if (f[i] > 0) opaque++;
        assert.ok(opaque > 0, `${s.key} is blank`);
      }
    }
  });

  test('keys are unique and the manifest is consistent', () => {
    const keys = builtinSprites().map((s) => s.key);
    assert.equal(new Set(keys).size, keys.length, 'duplicate sprite keys');
    const m = atlas.manifest;
    assert.equal(atlas.pixels.length, m.width * m.height * 4);
    for (const [key, e] of Object.entries(m.sprites)) {
      for (const [x, y] of e.frames) assert.ok(x % TILE === 0 && y % TILE === 0 && x < m.width && y < m.height, `${key} frame out of range`);
    }
  });

  test('the atlas is deterministic', () => {
    const again = buildAtlas(createRegistry());
    const digest = (p: Uint8ClampedArray) => createHash('sha256').update(p).digest('hex');
    assert.equal(digest(again.pixels), digest(atlas.pixels));
    assert.deepEqual(again.manifest, atlas.manifest);
  });

  test('PNG export round-trips the atlas pixels', () => {
    const { width, height } = atlas.manifest;
    const png = encodePng(width, height, atlas.pixels);
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
    const idat: Uint8Array[] = [];
    let off = 8, sawIhdr = false, sawEnd = false;
    while (off < png.length) {
      const len = dv.getUint32(off);
      const type = String.fromCharCode(...png.subarray(off + 4, off + 8));
      const data = png.subarray(off + 8, off + 8 + len);
      if (type === 'IHDR') {
        sawIhdr = true;
        assert.equal(dv.getUint32(off + 8), width);
        assert.equal(dv.getUint32(off + 12), height);
        assert.deepEqual([...data.subarray(8)], [8, 6, 0, 0, 0]);
      }
      if (type === 'IDAT') idat.push(data);
      if (type === 'IEND') sawEnd = true;
      off += 12 + len;
    }
    assert.ok(sawIhdr && sawEnd);
    const raw = inflateSync(Buffer.concat(idat));
    const stride = width * 4;
    assert.equal(raw.length, height * (stride + 1));
    for (let y = 0; y < height; y++) {
      assert.equal(raw[y * (stride + 1)], 0, 'filter type');
      assert.ok(Buffer.from(atlas.pixels.buffer, y * stride, stride).equals(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))), `row ${y}`);
    }
  });
});

describe('Tileset: mod sprites', () => {
  const red: SpriteDef = { id: 'scp:scp-173', label: 'Red 173', palette: { r: '#ff0000' }, frames: [grid('r')] };
  const custom: SpriteDef = { id: 'npc:foundation-guard', palette: { g: '#00ff00' }, frames: [grid('g'), grid('.').map((r, y) => (y === 0 ? 'g'.repeat(16) : r))] };
  const mod: ContentPack = { id: 'test-sprites', sprites: [red, custom] };

  test('a content-pack sprite overrides a built-in by key', () => {
    const a = buildAtlas(createRegistry([mod]));
    const e = a.manifest.sprites['scp:scp-173'];
    assert.equal(e.category, 'mods');
    assert.equal(e.label, 'Red 173');
    const [x, y] = e.frames[0];
    const i = (y * a.manifest.width + x) * 4;
    assert.deepEqual([...a.pixels.subarray(i, i + 4)], [255, 0, 0, 255]);
    assert.equal(a.manifest.sprites['npc:foundation-guard'].frames.length, 2);
    assert.equal(Object.keys(a.manifest.sprites).length, Object.keys(atlas.manifest.sprites).length + 1);
  });

  test('a blueprint sprite from a mod is used for matching NPCs', () => {
    const game = Game.create({ seed: 'mod-sprite', era: 'V', character: { name: 'T', species: 'human', overlays: [], occupation: 'junior-researcher' }, mods: [mod] });
    const a = buildAtlas(game.content);
    const hasMod = (k: string) => k in a.manifest.sprites;
    const guards = game.world.query('Npc').filter((id) => game.world.get(id, 'Npc')!.blueprint === 'foundation-guard' && !game.world.get(id, 'Health')?.dead);
    assert.ok(guards.length > 0, 'expected guards at the starting site');
    for (const id of guards) assert.equal(entityKey(game.world, game.content, id, hasMod), 'npc:foundation-guard');
  });

  test('malformed sprites are rejected', () => {
    assert.throws(() => createRegistry([{ id: 'bad', sprites: [{ id: 'x', palette: {}, frames: [['short']] }] }]), ContentError);
    assert.throws(() => createRegistry([{ id: 'bad', sprites: [{ id: 'x', palette: { a: 'red' }, frames: [grid('a')] }] }]), ContentError);
    const reg = createRegistry([{ id: 'bad', sprites: [{ id: 'x', palette: { a: '#fff' }, frames: [grid('b')] }] }]);
    assert.ok(reg.crossCheck().some((p) => p.includes("sprite x: frame 0 row 0 uses 'b'")));
  });
});

describe('Tileset: live resolution', () => {
  for (const preset of PRESETS) {
    test(`every drawn entity and tile resolves in preset "${preset.id}"`, () => {
      const game = Game.create({ seed: `tiles-${preset.id}`, era: preset.era, scp001: preset.scp001, character: { name: 'T', species: preset.species, overlays: preset.overlays, occupation: preset.occupation } });
      for (const cmd of ['wait 5', 'e', 'e', 's', 'wait 10', 'n', 'w']) runCommand(game, cmd);
      const v = buildView(game);
      assert.ok(v.map, 'map');
      const m = v.map!;
      assert.equal(m.terrain.length, m.height);
      for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) assert.ok(has(terrainKey(m.terrain, x, y, m.template)), `tile ${x},${y}`);
      assert.ok(m.entities.some((e) => e.player), 'player entity');
      for (const e of m.entities) {
        const key = entityKey(game.world, game.content, e.id, has);
        assert.ok(has(key), `entity ${e.id} -> ${key}`);
      }
    });
  }
});
