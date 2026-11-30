/**
 * A tiny deterministic pixel-drawing toolkit for 16×16 sprites. All sprites
 * in the tileset are drawn with it, so the art is reproducible from source:
 * the same code always yields the same atlas.
 */
import { Rng } from '../core/rng.ts';

export const TILE = 16;
export type RGBA = [number, number, number, number];

const cache = new Map<string, RGBA>();

/** Parse '#rgb', '#rrggbb', '#rrggbbaa' or 'transparent'. */
export function rgba(c: string): RGBA {
  const hit = cache.get(c);
  if (hit) return hit;
  let out: RGBA;
  if (c === 'transparent') out = [0, 0, 0, 0];
  else {
    const s = c.replace('#', '');
    const f = s.length === 3 ? s.split('').map((x) => x + x).join('') : s;
    out = [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16), f.length >= 8 ? parseInt(f.slice(6, 8), 16) : 255];
  }
  cache.set(c, out);
  return out;
}

/** Mix a colour toward another (t = 0 → a, 1 → b). */
export function mix(a: string, b: string, t: number): string {
  const x = rgba(a), y = rgba(b);
  const h = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  return `#${h(x[0] + (y[0] - x[0]) * t)}${h(x[1] + (y[1] - x[1]) * t)}${h(x[2] + (y[2] - x[2]) * t)}`;
}
export const darken = (c: string, t = 0.3) => mix(c, '#000000', t);
export const lighten = (c: string, t = 0.3) => mix(c, '#ffffff', t);
export const alpha = (c: string, a: number) => `${mix(c, c, 0)}${Math.round(a * 255).toString(16).padStart(2, '0')}`;

export class Pix {
  readonly data: Uint8ClampedArray;
  readonly rng: Rng;

  constructor(seed = 'pix', data?: Uint8ClampedArray) {
    this.data = data ? new Uint8ClampedArray(data) : new Uint8ClampedArray(TILE * TILE * 4);
    this.rng = new Rng(`sprite:${seed}`);
  }

  clone(seed = 'clone'): Pix {
    return new Pix(seed, this.data);
  }

  get(x: number, y: number): RGBA {
    const i = (y * TILE + x) * 4;
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }

  opaque(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < TILE && y < TILE && this.data[(y * TILE + x) * 4 + 3] > 0;
  }

  /** Set a pixel, alpha-blending translucent colours over what is there. */
  px(x: number, y: number, c: string): this {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= TILE || y >= TILE) return this;
    const [r, g, b, a] = rgba(c);
    const i = (y * TILE + x) * 4;
    if (a >= 255 || this.data[i + 3] === 0) {
      this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = a;
      return this;
    }
    const t = a / 255;
    const da = this.data[i + 3] / 255;
    const oa = t + da * (1 - t);
    this.data[i] = (r * t + this.data[i] * da * (1 - t)) / oa;
    this.data[i + 1] = (g * t + this.data[i + 1] * da * (1 - t)) / oa;
    this.data[i + 2] = (b * t + this.data[i + 2] * da * (1 - t)) / oa;
    this.data[i + 3] = oa * 255;
    return this;
  }

  clear(x: number, y: number): this {
    if (x < 0 || y < 0 || x >= TILE || y >= TILE) return this;
    this.data.fill(0, (y * TILE + x) * 4, (y * TILE + x) * 4 + 4);
    return this;
  }

  fill(c: string): this { return this.rect(0, 0, TILE, TILE, c); }

  rect(x: number, y: number, w: number, h: number, c: string): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px(i, j, c);
    return this;
  }

  frame(x: number, y: number, w: number, h: number, c: string): this {
    this.hline(x, x + w - 1, y, c).hline(x, x + w - 1, y + h - 1, c);
    return this.vline(x, y, y + h - 1, c).vline(x + w - 1, y, y + h - 1, c);
  }

  hline(x0: number, x1: number, y: number, c: string): this {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.px(x, y, c);
    return this;
  }

  vline(x: number, y0: number, y1: number, c: string): this {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) this.px(x, y, c);
    return this;
  }

  line(x0: number, y0: number, x1: number, y1: number, c: string): this {
    let x = x0, y = y0;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.px(x, y, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
    return this;
  }

  /** Filled ellipse centred on (cx, cy); half-pixel centres allowed. */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: string): this {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      if (nx * nx + ny * ny <= 1) this.px(x, y, c);
    }
    return this;
  }

  disc(cx: number, cy: number, r: number, c: string): this { return this.ellipse(cx, cy, r, r, c); }

  ring(cx: number, cy: number, r: number, c: string, thickness = 1): this {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d <= r && d > r - thickness) this.px(x, y, c);
    }
    return this;
  }

  /** Scatter pixels of the given colours over a rectangle. */
  speckle(x: number, y: number, w: number, h: number, colors: string[], density: number): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (this.rng.chance(density)) this.px(i, j, this.rng.pick(colors));
    return this;
  }

  /** Checkerboard dither of a colour over a rectangle. */
  dither(x: number, y: number, w: number, h: number, c: string, parity = 0): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if ((i + j) % 2 === parity) this.px(i, j, c);
    return this;
  }

  /** Draw an ASCII pixel stamp: each char maps through `pal`; '.' and ' ' are skipped. */
  stamp(x: number, y: number, rows: string[], pal: Record<string, string>): this {
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.' && ch !== ' ' && pal[ch]) this.px(x + i, y + j, pal[ch]); }));
    return this;
  }

  /** 1-px outline around every opaque pixel (4-neighbour), used to lift entities off busy floors. */
  outline(c: string): this {
    const src = new Uint8ClampedArray(this.data);
    const isOpaque = (x: number, y: number) => x >= 0 && y >= 0 && x < TILE && y < TILE && src[(y * TILE + x) * 4 + 3] > 40;
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      if (isOpaque(x, y)) continue;
      if (isOpaque(x - 1, y) || isOpaque(x + 1, y) || isOpaque(x, y - 1) || isOpaque(x, y + 1)) this.px(x, y, c);
    }
    return this;
  }

  /** Recolour every opaque pixel by a function (used for holograms, ghosts, glows). */
  recolor(fn: (c: RGBA, x: number, y: number) => RGBA | null): this {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const i = (y * TILE + x) * 4;
      if (this.data[i + 3] === 0) continue;
      const out = fn([this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]], x, y);
      if (out === null) { this.data.fill(0, i, i + 4); continue; }
      this.data[i] = out[0]; this.data[i + 1] = out[1]; this.data[i + 2] = out[2]; this.data[i + 3] = out[3];
    }
    return this;
  }

  /** Composite another sprite over this one. */
  over(other: Pix, dx = 0, dy = 0): this {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const [r, g, b, a] = other.get(x, y);
      if (a === 0) continue;
      const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}${a.toString(16).padStart(2, '0')}`;
      this.px(x + dx, y + dy, hex);
    }
    return this;
  }

  /** Soft elliptical ground shadow under an entity. */
  shadow(cx = 8, cy = 14.5, rx = 5, ry = 1.6): this {
    return this.ellipse(cx, cy, rx, ry, '#00000055');
  }
}

/** A sprite: one or more 16×16 frames under a stable key. */
export interface Sprite { key: string; frames: Uint8ClampedArray[]; category: string; label?: string }

export function sprite(key: string, category: string, frames: Pix[] | Pix, label?: string): Sprite {
  const list = Array.isArray(frames) ? frames : [frames];
  return { key, category, label, frames: list.map((f) => f.data) };
}
