/**
 * Exports the tileset:
 *   assets/tileset/tileset.png    the packed 16×16 atlas
 *   assets/tileset/tileset.json   manifest (sprite key → frame cells, category, label)
 *   assets/tileset/preview.html   labelled contact sheet grouped by category
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildAtlas } from '../src/tileset/atlas.ts';
import { encodePng } from '../src/tileset/png.ts';
import { createRegistry } from '../src/content/core-pack.ts';

const atlas = buildAtlas(createRegistry());
const png = encodePng(atlas.manifest.width, atlas.manifest.height, atlas.pixels);
mkdirSync('assets/tileset', { recursive: true });
writeFileSync('assets/tileset/tileset.png', png);
writeFileSync('assets/tileset/tileset.json', `${JSON.stringify(atlas.manifest, null, 1)}\n`);

const dataUri = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
const groups = new Map<string, string[]>();
for (const [key, s] of Object.entries(atlas.manifest.sprites)) {
  const g = groups.get(s.category) ?? [];
  g.push(key);
  groups.set(s.category, g);
}
const SCALE = 3;
const cell = (key: string) => {
  const s = atlas.manifest.sprites[key];
  const [x, y] = s.frames[0];
  return `<figure title="${key}"><div class="spr" style="background-position:-${x * SCALE}px -${y * SCALE}px"></div><figcaption>${key.replace(/^(tile|actor|scp|item|npc|misc|ui):/, '')}${s.frames.length > 1 ? ` <b>×${s.frames.length}</b>` : ''}</figcaption></figure>`;
};
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Omniversal Foundation Tileset</title>
<style>
body{background:#0b1114;color:#d5dfe1;font:13px/1.3 system-ui,sans-serif;margin:0;padding:16px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;text-transform:uppercase;letter-spacing:.1em;color:#e8a33d;margin:20px 0 8px}
p{color:#8b9ca2;margin:0 0 12px}
.grid{display:flex;flex-wrap:wrap;gap:6px}
figure{margin:0;width:${16 * SCALE + 30}px;display:grid;justify-items:center;gap:3px;background:#10191d;border:1px solid #22343b;padding:5px 2px}
.spr{width:${16 * SCALE}px;height:${16 * SCALE}px;background-image:url(${dataUri});background-size:${atlas.manifest.width * SCALE}px ${atlas.manifest.height * SCALE}px;image-rendering:pixelated;background-color:#21272c}
figcaption{font:10px/1.2 ui-monospace,monospace;text-align:center;overflow-wrap:anywhere;color:#8b9ca2}figcaption b{color:#e8a33d}
</style></head><body>
<h1>Omniversal Foundation tileset</h1>
<p>${Object.keys(atlas.manifest.sprites).length} sprites · ${atlas.manifest.width}×${atlas.manifest.height} atlas · 16×16 px · ×N = animation frames</p>
${[...groups.entries()].map(([g, keys]) => `<h2>${g} (${keys.length})</h2><div class="grid">${keys.map(cell).join('')}</div>`).join('\n')}
</body></html>`;
writeFileSync('assets/tileset/preview.html', html);
console.log(`${Object.keys(atlas.manifest.sprites).length} sprites, ${atlas.manifest.width}x${atlas.manifest.height}, png ${(png.length / 1024).toFixed(1)} KB`);
