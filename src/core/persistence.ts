/**
 * Versioned save/load. The save embeds the canonical state hash, so loading
 * verifies integrity (and any drift in the restore path) before play resumes.
 */
import { World, type WorldSnapshot } from './ecs.ts';

export const SAVE_FORMAT = 'omniversal-foundation/save';
export const SAVE_VERSION = 1;

export interface SaveMeta {
  label: string;
  packs: string[];
  /** Free-form data for the game layer (e.g. UI preferences, preset id). */
  extra?: Record<string, unknown>;
}

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  tick: number;
  checksum: string;
  meta: SaveMeta;
  world: WorldSnapshot;
}

export class SaveError extends Error {
  override name = 'SaveError';
}

export function createSave(world: World, meta: SaveMeta): SaveFile {
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    tick: world.tick,
    checksum: world.hash(),
    meta,
    world: world.snapshot(),
  };
}

export function serializeSave(world: World, meta: SaveMeta): string {
  return JSON.stringify(createSave(world, meta));
}

export function restoreSave(save: SaveFile, opts: { verify?: boolean } = {}): World {
  if (!save || save.format !== SAVE_FORMAT) throw new SaveError('Not an Omniversal Foundation save file');
  if (save.version > SAVE_VERSION) throw new SaveError(`Save version ${save.version} is newer than this engine (${SAVE_VERSION})`);
  const world = World.fromSnapshot(save.world);
  if (opts.verify ?? true) {
    const h = world.hash();
    if (h !== save.checksum) throw new SaveError(`Save checksum mismatch (expected ${save.checksum}, restored ${h})`);
  }
  return world;
}

export function deserializeSave(json: string, opts: { verify?: boolean } = {}): { world: World; save: SaveFile } {
  let parsed: SaveFile;
  try {
    parsed = JSON.parse(json) as SaveFile;
  } catch (e) {
    throw new SaveError(`Save is not valid JSON: ${(e as Error).message}`);
  }
  return { world: restoreSave(parsed, opts), save: parsed };
}
