/**
 * Game facade: owns the kernel and content registry and offers the API that
 * every client (terminal, browser, tests) drives. Lifecycle: create, load,
 * save, issue commands, read the view.
 */
import { World } from '../core/ecs.ts';
import { Kernel } from '../core/kernel.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { EntityId, LogEntry } from '../core/components.ts';
import type { ContentPack } from '../content/types.ts';
import { createRegistry } from '../content/core-pack.ts';
import { deserializeSave, serializeSave } from '../core/persistence.ts';
import { Rng } from '../core/rng.ts';
import { formatDate } from '../core/time.ts';
import { createCharacter, randomName } from '../actors/chargen.ts';
import { enterLocation, eraAllows } from '../atlas/atlas.ts';
import { refreshMissions } from '../sandbox/missions.ts';
import { registerTemporalDiscontinuity } from '../parascience/pataphysics.ts';
import { isAliveActor } from '../parascience/biology.ts';
import { initWorld, installRegistry, restoreProcedural, seatPlayer } from '../registry/index.ts';
import { hostilesInView } from './view.ts';

export const GAME_VERSION = '0.1.0';

export interface CharacterChoice { name?: string; species: string; overlays: string[]; occupation: string }

export interface NewGameOptions {
  seed?: string;
  era: string;
  mixed?: string[];
  humePreset?: 'classic' | 'modern' | 'legacy';
  scp001?: string[];
  character: CharacterChoice;
  mods?: ContentPack[];
}

export class Game {
  kernel: Kernel;
  readonly content: ContentRegistry;
  readonly mods: ContentPack[];
  private logCursor = 0;

  private constructor(kernel: Kernel, mods: ContentPack[]) {
    this.kernel = kernel;
    this.content = kernel.content;
    this.mods = mods;
  }

  get world(): World {
    return this.kernel.world;
  }

  get player(): EntityId {
    return this.world.res('config').playerId;
  }

  hasPlayer(): boolean {
    const p = this.player;
    return !!p && this.world.isAlive(p) && this.world.has(p, 'Player');
  }

  isDead(): boolean {
    return this.world.res('death').pending;
  }

  static create(opts: NewGameOptions): Game {
    const mods = opts.mods ?? [];
    const content = createRegistry(mods);
    const seed = opts.seed || `omniversal-${Date.now().toString(36)}`;
    const world = new World(seed);
    initWorld(world, content, { era: opts.era, mixed: opts.mixed, humePreset: opts.humePreset, scp001: opts.scp001 });
    const kernel = new Kernel(world, content);
    installRegistry(kernel);
    const game = new Game(kernel, mods);
    const ctx = kernel.ctx();
    const era = content.must('eras', opts.era);
    ctx.log(`${era.name}. ${era.description}`, 'system');
    for (const s of opts.scp001 ?? []) {
      const def = content.get('scp001Seeds', s);
      if (def) ctx.log(`SCP-001 world-seed: "${def.title}" (${def.proposer}). ${def.summary}`, 'lore');
    }
    game.spawnCharacter(opts.character);
    ctx.log('Type "help" for commands. Move with arrow keys, WASD, or n/s/e/w.', 'system');
    kernel.flushEvents();
    refreshMissions(kernel.ctx());
    return game;
  }

  /** Create (or re-create after a legacy death) the player character. */
  spawnCharacter(choice: CharacterChoice): EntityId {
    const w = this.world;
    const ctx = this.kernel.ctx();
    const rng = new Rng(`${w.seed}:pc:${w.tick}`);
    const name = choice.name?.trim() || randomName(this.content, rng);
    const { id, notes } = createCharacter(w, this.content, { name, species: choice.species, overlays: choice.overlays, occupation: choice.occupation, player: true }, rng);
    const occ = this.content.must('occupations', choice.occupation);
    let start = occ.startLocation;
    const loc = this.content.get('locations', start);
    if (!loc || !eraAllows(w, loc) || w.res('atlas')[start]?.destroyed) start = this.content.list('locations').find((l) => l.kind === 'region' && !w.res('atlas')[l.id]?.destroyed)?.id ?? 'portland-or';
    enterLocation(ctx, id, start);
    const sp = this.content.must('species', choice.species);
    const overlays = choice.overlays.map((o) => this.content.get('threatTypes', o)?.name ?? o);
    ctx.log(`You are ${name}: ${sp.name}${overlays.length ? ` (${overlays.join(', ')})` : ''}, ${occ.name}.`, 'info');
    for (const n of notes) ctx.log(n, 'system');
    if ((occ.tags ?? []).includes('o5')) {
      const free = w.res('council').seats.find((s) => s.holder === 'npc' && s.entity === undefined) ?? w.res('council').seats[12];
      seatPlayer(ctx, id, free.seat, 'appointment');
    }
    this.kernel.flushEvents();
    return id;
  }

  static load(json: string, mods: ContentPack[] = []): Game {
    const { world } = deserializeSave(json);
    const content = createRegistry(mods);
    restoreProcedural(world, content);
    const kernel = new Kernel(world, content);
    installRegistry(kernel);
    const game = new Game(kernel, mods);
    game.logCursor = world.res('log').seq;
    const ctx = kernel.ctx();
    if (game.hasPlayer()) registerTemporalDiscontinuity(ctx, game.player);
    ctx.log('Save restored.', 'system');
    kernel.flushEvents();
    return game;
  }

  save(label = 'quicksave'): string {
    return serializeSave(this.world, { label, packs: this.content.packs.map((p) => p.id), extra: { version: GAME_VERSION, date: formatDate(this.world.res('config').startYear, this.world.tick) } });
  }

  /** Advance time by n ticks, stopping early when something demands attention. */
  advance(n: number, opts: { interruptible?: boolean; until?: () => boolean } = {}): number {
    const w = this.world;
    const startHp = this.hasPlayer() ? (w.get(this.player, 'Health')?.hp ?? 0) : 0;
    const seen = new Set(this.visibleHostiles());
    let i = 0;
    for (; i < n; i++) {
      this.kernel.step();
      if (this.isDead() || !this.hasPlayer()) { i++; break; }
      if (opts.until?.()) { i++; break; }
      if (opts.interruptible) {
        const hp = w.get(this.player, 'Health')?.hp ?? 0;
        if (hp < startHp) { i++; break; }
        if (this.visibleHostiles().some((h) => !seen.has(h))) { i++; break; }
      }
    }
    return i;
  }

  visibleHostiles(): EntityId[] {
    if (!this.hasPlayer()) return [];
    return hostilesInView(this, 10);
  }

  newLog(): LogEntry[] {
    const entries = this.world.res('log').entries.filter((e) => e.seq > this.logCursor);
    this.logCursor = this.world.res('log').seq;
    return entries;
  }

  recentLog(n = 80): LogEntry[] {
    return this.world.res('log').entries.slice(-n);
  }

  alive(): boolean {
    return this.hasPlayer() && isAliveActor(this.world, this.player);
  }
}

