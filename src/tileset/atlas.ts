/**
 * Atlas builder: gathers every built-in sprite plus any pixel-grid sprites
 * from content packs (which override built-ins by key), and packs all frames
 * into one RGBA sheet with a JSON-serialisable manifest.
 */
import type { ContentRegistry } from '../core/registry.ts';
import type { SpriteDef } from '../content/types.ts';
import { Pix, TILE, sprite, type Sprite } from './pix.ts';
import { terrainSprites } from './terrain.ts';
import { actorSprites } from './actors.ts';
import { anomalySprites } from './anomalies.ts';
import { itemSprites } from './items.ts';

export const ATLAS_VERSION = 1;

export interface AtlasManifest {
  version: number;
  tileSize: number;
  columns: number;
  width: number;
  height: number;
  sprites: Record<string, { frames: Array<[number, number]>; category: string; label?: string }>;
}

export interface Atlas { manifest: AtlasManifest; pixels: Uint8ClampedArray }

let builtinCache: Sprite[] | null = null;

export function builtinSprites(): Sprite[] {
  if (!builtinCache) builtinCache = [...terrainSprites(), ...actorSprites(), ...anomalySprites(), ...itemSprites()];
  return builtinCache;
}

/** Convert a content-pack pixel-grid sprite into frames. */
export function spriteFromDef(def: SpriteDef): Sprite {
  const frames = def.frames.map((rows, i) => new Pix(`${def.id}:${i}`).stamp(0, 0, rows, def.palette));
  return sprite(def.id, def.category ?? 'mods', frames, def.label ?? def.id);
}

export function collectSprites(content?: ContentRegistry): Sprite[] {
  const byKey = new Map<string, Sprite>();
  for (const s of builtinSprites()) byKey.set(s.key, s);
  if (content) for (const def of content.list('sprites')) byKey.set(def.id, spriteFromDef(def));
  return [...byKey.values()];
}

export function buildAtlas(content?: ContentRegistry, columns = 32): Atlas {
  const sprites = collectSprites(content);
  const cells = sprites.reduce((n, s) => n + s.frames.length, 0);
  const rows = Math.ceil(cells / columns);
  const width = columns * TILE, height = rows * TILE;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const manifest: AtlasManifest = { version: ATLAS_VERSION, tileSize: TILE, columns, width, height, sprites: {} };
  let cell = 0;
  for (const s of sprites) {
    const frames: Array<[number, number]> = [];
    for (const frame of s.frames) {
      const cx = (cell % columns) * TILE, cy = Math.floor(cell / columns) * TILE;
      for (let y = 0; y < TILE; y++) {
        const src = y * TILE * 4;
        pixels.set(frame.subarray(src, src + TILE * 4), ((cy + y) * width + cx) * 4);
      }
      frames.push([cx, cy]);
      cell++;
    }
    manifest.sprites[s.key] = { frames, category: s.category, label: s.label };
  }
  return { manifest, pixels };
}
