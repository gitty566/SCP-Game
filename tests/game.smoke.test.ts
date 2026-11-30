import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Game, runCommand, buildView, PRESETS } from '../src/game/index.ts';
import { Rng } from '../src/core/rng.ts';

const FIXED = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw', 'n', 's', 'e', 'w', 'wait 5', 'look', 'scan', 'status', 'inv', 'world', 'factions', 'missions',
  'codex', 'codex scp-173', 'shop', 'take', 'attack', 'talk', 'help', 'goto exit', 'goto way', 'goto terminal', 'knock', 'edit mend', 'cast mending-sigil',
  'ability precog', 'ability disguise', 'pray', 'record', 'use medkit', 'study scp-173', 'council', 'era', 'lockdown', 'lift', 'contain', 'rituals',
  'abilities', 'augments', 'install eve-attunement', 'buy 1', 'sell ration', 'craft craft-effigy', 'refine ration fine', 'leak', 'scan', 'look hostile',
  'overwatch budget', 'investigate 3', 'blackmail 2', 'ascend merit', 'equip pistol', 'drop notebook', 'wait healed', 'join awcy', 'bloodlet nearest 2', 'resonate'];

function script(seed: string, n: number, game: Game): string[] {
  const rng = new Rng(seed);
  const locs = game.content.list('locations').filter((l) => l.kind === 'region').map((l) => l.id);
  const cmds: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = rng.next();
    if (r < 0.02) cmds.push(`travel ${rng.pick(locs)}`);
    else if (r < 0.04) cmds.push(`accept ${rng.int(1, 6)}`);
    else cmds.push(rng.pick(FIXED));
  }
  return cmds;
}

function play(preset: (typeof PRESETS)[number], seed: string, n: number): { game: Game; hash: string } {
  const game = Game.create({ seed, era: preset.era, scp001: preset.scp001, character: { name: 'Fuzz', species: preset.species, overlays: preset.overlays, occupation: preset.occupation } });
  for (const cmd of script(`${seed}:cmds`, n, game)) {
    if (game.isDead()) runCommand(game, `continue ${game.world.res('death').options[0]}`);
    else if (!game.hasPlayer()) runCommand(game, 'newlife researcher');
    else runCommand(game, cmd);
    buildView(game);
  }
  return { game, hash: game.world.hash() };
}

describe('Playable vertical slice', () => {
  for (const preset of PRESETS) {
    test(`preset "${preset.id}" survives 150 random commands`, () => {
      const { game } = play(preset, `fuzz-${preset.id}`, 150);
      const v = buildView(game);
      assert.ok(v.location.id || v.transit || v.death || !game.hasPlayer());
      const saved = game.save();
      const restored = Game.load(saved);
      assert.ok(buildView(restored).date);
    });
  }

  test('identical command scripts replay to identical world hashes', () => {
    const p = PRESETS.find((x) => x.id === 'nine-tailed-fox')!;
    const a = play(p, 'replay', 250);
    const b = play(p, 'replay', 250);
    assert.equal(a.hash, b.hash);
  });

  test('every command name parses', () => {
    const game = Game.create({ seed: 'parse', era: 'V', character: { name: 'P', species: 'human', overlays: [], occupation: 'researcher' } });
    for (const c of ['help', 'help travel', 'look', 'world', 'atlas', 'codex scp-500', 'council', 'missions', 'era', 'factions', 'status', 'inv']) {
      const r = runCommand(game, c);
      assert.ok(r.lines.length > 0, c);
    }
    assert.match(runCommand(game, 'frobnicate').lines[0], /Unknown command/);
  });
});
