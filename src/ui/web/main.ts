/**
 * Browser client. Paints the GameView as pixel-art tiles on a canvas (or as
 * ASCII), routes clicks, taps and keys into the shared command language, and
 * keeps a per-browser save in localStorage (plus export and import as text).
 */
import { Game, runCommand, buildView, describeEntity, PRESETS, COMMAND_NAMES, type GameView, type Preset } from '../../game/index.ts';
import { buildAtlas, entityKey, terrainKey, floorKey, GROUND_TILES, TILE, type AtlasManifest } from '../../tileset/index.ts';
import { TILES } from '../../core/grid.ts';
import { createRegistry } from '../../content/core-pack.ts';
import type { ContentPack } from '../../content/types.ts';
import type { ContentRegistry } from '../../core/registry.ts';
import { DEATH_PATH_TEXT, codexEntry, holdsOverwatch } from '../../registry/index.ts';
import { checkMundaneAccess, travelTicks, MUNDANE_LAYERS, wayDestination, checkKnock } from '../../atlas/index.ts';
import { listingFor, featuresNearActor, SETTINGS } from '../../sandbox/index.ts';
import { formatDuration } from '../../core/time.ts';

const SAVE_KEY = 'omniversal-foundation/save';
const MODS_KEY = 'omniversal-foundation/mods';
const MODE_KEY = 'omniversal-foundation/map-mode';
const ZOOM_KEY = 'omniversal-foundation/map-zoom';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

let game: Game | null = null;
let mods: ContentPack[] = [];
let tab = 'dossier';
let codexOpen: string | null = null;
let feed: Array<{ cls: string; text: string }> = [];
const history: string[] = [];
let histIdx = -1;
let commandsSinceSave = 0;
let viewport = { x0: 0, y0: 0, cols: 0, rows: 0 };
let mapMode: 'tiles' | 'ascii' = 'tiles';
/** Steps of tile zoom relative to the default size (about 24 CSS px). */
let zoom = 0;
let lastView: GameView | null = null;
let animFrame = 0;
const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function store(key: string, value: string | null): boolean {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); return true; } catch { return false; }
}
function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function registry(): ContentRegistry {
  return game?.content ?? createRegistry(mods);
}

// ------------------------------------------------------------------ title screen
function renderTitle(): void {
  const reg = registry();
  const presets = $('presets');
  presets.innerHTML = PRESETS.map((p, i) => `<button type="button" class="preset" data-preset="${i}"><span class="meta">${esc(reg.get('eras', p.era)?.name.split('—')[0].trim() ?? p.era)}${p.scp001?.length ? ' · SCP-001' : ''}</span><strong>${esc(p.title)}</strong><span>${esc(p.blurb)}</span></button>`).join('');
  presets.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => b.addEventListener('click', () => startPreset(PRESETS[Number(b.dataset.preset)])));
  const opt = (items: Array<{ id: string; name: string }>, none?: string) => (none ? `<option value="">${esc(none)}</option>` : '') + items.map((i) => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');
  $<HTMLSelectElement>('c-era').innerHTML = opt(reg.list('eras').map((e) => ({ id: e.id, name: e.name })));
  $<HTMLSelectElement>('c-era').value = 'V';
  $<HTMLSelectElement>('c-species').innerHTML = opt(reg.list('species').map((s) => ({ id: s.id, name: s.name })));
  $<HTMLSelectElement>('c-occupation').innerHTML = opt(reg.list('occupations').map((o) => ({ id: o.id, name: o.name })));
  $<HTMLSelectElement>('c-occupation').value = 'junior-researcher';
  $<HTMLSelectElement>('c-seed').innerHTML = opt(reg.list('scp001Seeds').map((s) => ({ id: s.id, name: `${s.title} — ${s.proposer}` })), 'None');
  $('c-overlays').innerHTML = reg.list('threatTypes').map((t) => `<button type="button" class="chip" aria-pressed="false" data-overlay="${t.id}" style="--chip:${t.color}" title="${esc(t.description)}">${esc(t.name.replace('Type ', ''))} · ${esc(t.designation)}</button>`).join('');
  $('c-overlays').querySelectorAll<HTMLButtonElement>('[data-overlay]').forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))));
  const saved = read(SAVE_KEY);
  $('title-actions').innerHTML = `${saved ? '<button class="primary" type="button" id="t-continue">Continue saved game</button>' : ''}<button type="button" id="t-import">Import a save</button><span class="muted">${mods.length ? `${mods.length} mod pack(s) loaded` : 'Core content: 35 SCPs · 75 Groups of Interest · 105 locations · 6 eras'}</span>`;
  $('t-continue')?.addEventListener('click', () => { const s = read(SAVE_KEY); if (s) loadGame(s); });
  $('t-import').addEventListener('click', () => openImport());
}

function startPreset(p: Preset): void {
  newGame({ era: p.era, scp001: p.scp001, character: { species: p.species, overlays: p.overlays, occupation: p.occupation } });
}

function newGame(opts: Parameters<typeof Game.create>[0]): void {
  try {
    game = Game.create({ ...opts, mods });
  } catch (e) {
    alertBox('Could not start', String((e as Error).message));
    return;
  }
  feed = game.newLog().map((e) => ({ cls: `e-${e.kind}`, text: e.text }));
  tab = 'dossier';
  showGame();
  autosave(true);
}

function loadGame(json: string): void {
  try {
    game = Game.load(json, mods);
  } catch (e) {
    alertBox('That save could not be loaded', String((e as Error).message));
    return;
  }
  feed = game.recentLog(30).map((e) => ({ cls: `e-${e.kind}`, text: e.text }));
  game.newLog();
  showGame();
}

function showGame(): void {
  $('title-screen').hidden = true;
  $('game-screen').hidden = false;
  window.scrollTo(0, 0);
  render();
  // On touch screens focusing the command line would raise the keyboard over the map.
  if (typeof matchMedia !== 'function' || matchMedia('(pointer: fine)').matches) $('cmd').focus({ preventScroll: true });
}

function showTitle(): void {
  $('game-screen').hidden = true;
  $('title-screen').hidden = false;
  $('modal').hidden = true;
  renderTitle();
}

// ------------------------------------------------------------------ commands
function exec(cmd: string): void {
  if (!game) return;
  const line = cmd.trim();
  if (!line) return;
  history.unshift(line);
  histIdx = -1;
  const [head] = line.split(/\s+/);
  feed.push({ cls: 'e-echo', text: `> ${line}` });
  if (head === 'save') { autosave(true); feed.push({ cls: 'e-system', text: read(SAVE_KEY) ? 'Saved in this browser.' : 'This browser blocked local storage. Use System → Export instead.' }); render(); return; }
  if (head === 'export') { tab = 'system'; render(); return; }
  if (head === 'quit' || head === 'title') { autosave(true); showTitle(); return; }
  let res: { lines: string[]; ticks: number };
  try {
    res = runCommand(game, line);
  } catch (e) {
    res = { lines: [`Engine error: ${(e as Error).message}`], ticks: 0 };
  }
  for (const e of game.newLog()) feed.push({ cls: `e-${e.kind}`, text: e.text });
  for (const l of res.lines) feed.push({ cls: 'e-out', text: l });
  if (feed.length > 400) feed = feed.slice(-300);
  commandsSinceSave++;
  autosave(res.ticks > 60);
  render();
}

function autosave(force = false): void {
  if (!game || (!force && commandsSinceSave < 8)) return;
  commandsSinceSave = 0;
  store(SAVE_KEY, game.save('autosave'));
}

// ------------------------------------------------------------------ rendering
function render(): void {
  if (!game) return;
  const v = buildView(game);
  lastView = v;
  renderHud(v);
  renderMap(v);
  renderLog();
  renderQuick(v);
  renderTabs(v);
  renderPanel(v);
  renderModal(v);
}

function renderHud(v: GameView): void {
  const veilColor = v.veil < 25 ? 'var(--danger)' : v.veil < 60 ? 'var(--accent)' : 'var(--good)';
  const loc = v.location.designation && v.location.designation !== v.location.name ? `${v.location.designation}<small>${esc(v.location.name)}</small>` : esc(v.location.name);
  $('hud').innerHTML = `<div class="where">${loc}</div>
    <span class="stat">${esc(v.date)}</span>
    <span class="stat">${esc(v.era.split('—')[0].trim())} · ${esc(v.era.split('—')[1]?.trim() ?? '')}</span>
    <span class="veil stat" title="Veil Integrity">VEIL <span class="veil-bar"><i style="width:${v.veil}%;background:${veilColor}"></i></span> ${v.veil}%</span>
    ${v.kclass.map((k) => `<span class="kclass">${esc(k)}</span>`).join('')}
    ${v.overwatch ? '<span class="badge">OVERWATCH</span>' : ''}
    ${v.transit ? `<span class="stat">→ ${esc(v.transit.to)} (${esc(v.transit.eta)})</span>` : ''}`;
}

function renderMap(v: GameView): void {
  const pre = $('map');
  const canvas = $<HTMLCanvasElement>('tiles');
  const toggle = $('map-mode');
  toggle.textContent = mapMode === 'tiles' ? 'ASCII' : 'Tiles';
  toggle.setAttribute('aria-label', mapMode === 'tiles' ? 'Show the map as ASCII text (V)' : 'Show the map as pixel tiles (V)');
  const tiles = mapMode === 'tiles' && !!v.map && !!v.player;
  canvas.hidden = !tiles;
  pre.hidden = tiles;
  $('zoom-in').hidden = $('zoom-out').hidden = !tiles;
  if (tiles) { renderTiles(v); return; }
  if (!v.map || !v.player) {
    pre.innerHTML = `<span style="color:var(--muted)">${v.transit ? `In transit to ${esc(v.transit.to)}…` : v.death ? 'Signal lost.' : 'No signal.'}</span>`;
    return;
  }
  const wrap = pre.parentElement!;
  const avail = Math.max(260, wrap.clientWidth - 12);
  const narrow = avail < 620;
  const rows = narrow ? Math.min(v.map.height, 23) : v.map.height;
  const byHeight = narrow ? 99 : (window.innerHeight * 0.56) / (rows * 1.05);
  let font = Math.min(18, avail / (v.map.width * 0.6), Math.max(11, byHeight));
  let cols = v.map.width;
  if (font < 12.5 && narrow) { font = 12.5; cols = Math.floor(avail / (font * 0.6)); }
  const x0 = Math.max(0, Math.min(v.map.width - cols, v.player.x - Math.floor(cols / 2)));
  const y0 = Math.max(0, Math.min(v.map.height - rows, v.player.y - Math.floor(rows / 2)));
  viewport = { x0, y0, cols, rows };
  pre.style.fontSize = `${font.toFixed(2)}px`;
  let html = '';
  for (let y = y0; y < y0 + rows; y++) {
    let run = '';
    let style = '';
    const flush = () => { if (run) html += `<span style="${style}">${esc(run)}</span>`; run = ''; };
    for (let x = x0; x < x0 + cols; x++) {
      const c = v.map.rows[y][x];
      const isPc = x === v.player.x && y === v.player.y;
      const st = `color:${c.fg}${c.dim ? ';opacity:.33' : ''}${c.bg ? `;background:${c.bg}` : ''}`;
      if (isPc) { flush(); html += `<span class="pc" style="${st}">@</span>`; continue; }
      if (st !== style) { flush(); style = st; }
      run += c.ch;
    }
    flush();
    html += '\n';
  }
  pre.innerHTML = html;
}

// ------------------------------------------------------------------ tiles
interface LoadedAtlas { manifest: AtlasManifest; image: HTMLCanvasElement }
const atlases = new WeakMap<ContentRegistry, LoadedAtlas>();

/** Draws the sprite atlas (built-ins plus mod sprites) into an offscreen canvas once per content set. */
function atlasFor(content: ContentRegistry): LoadedAtlas {
  let a = atlases.get(content);
  if (!a) {
    const { manifest, pixels } = buildAtlas(content);
    const image = document.createElement('canvas');
    image.width = manifest.width;
    image.height = manifest.height;
    image.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), manifest.width, manifest.height), 0, 0);
    a = { manifest, image };
    atlases.set(content, a);
  }
  return a;
}

/**
 * Sprite pixels are scaled by a whole number of device pixels so the art
 * stays crisp: a CSS tile is 16·p/dpr. The default is the larger of "fit the
 * district" and about 24 CSS px (the camera follows the player); zoom steps
 * move from there, between about 16 and 64 CSS px.
 */
function tileScale(availW: number, availH: number, mapW: number, mapH: number): { p: number; size: number } {
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const pMin = Math.max(1, Math.round(dpr));
  const pMax = pMin * 4;
  const fitP = Math.floor((Math.min(availW / mapW, availH / mapH) * dpr) / TILE);
  const base = Math.max(fitP, Math.round((24 * dpr) / TILE));
  const p = Math.max(pMin, Math.min(pMax, base + zoom * Math.max(1, Math.round(dpr / 2))));
  return { p, size: (TILE * p) / dpr };
}

function setZoom(step: number): void {
  zoom = Math.max(-4, Math.min(6, zoom + step));
  store(ZOOM_KEY, String(zoom));
  if (game && lastView) renderMap(lastView);
}

function renderTiles(v: GameView): void {
  if (!game || !v.map || !v.player) return;
  const m = v.map;
  const canvas = $<HTMLCanvasElement>('tiles');
  const wrap = canvas.parentElement!;
  const availW = Math.max(240, wrap.clientWidth - 8);
  const narrow = availW < 620;
  const availH = Math.max(200, window.innerHeight * (narrow ? 0.5 : 0.56));
  const { p, size } = tileScale(availW, availH, m.width, m.height);
  const cols = Math.min(m.width, Math.max(9, Math.floor(availW / size)));
  const rows = Math.min(m.height, Math.max(9, Math.floor(availH / size)));
  const x0 = Math.max(0, Math.min(m.width - cols, v.player.x - Math.floor(cols / 2)));
  const y0 = Math.max(0, Math.min(m.height - rows, v.player.y - Math.floor(rows / 2)));
  viewport = { x0, y0, cols, rows };
  const px = TILE * p;
  if (canvas.width !== cols * px || canvas.height !== rows * px) { canvas.width = cols * px; canvas.height = rows * px; }
  canvas.style.width = `${cols * size}px`;
  canvas.style.height = `${rows * size}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const { manifest, image } = atlasFor(game.content);
  const has = (k: string) => k in manifest.sprites;
  const draw = (key: string, cx: number, cy: number) => {
    const e = manifest.sprites[key];
    if (!e) return;
    const [sx, sy] = e.frames[animFrame % e.frames.length];
    ctx.drawImage(image, sx, sy, TILE, TILE, (cx - x0) * px, (cy - y0) * px, px, px);
  };
  ctx.fillStyle = '#060a0c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = y0; y < y0 + rows; y++) {
    for (let x = x0; x < x0 + cols; x++) {
      const ch = m.terrain[y][x];
      if (!GROUND_TILES.has(ch)) draw(floorKey(m.template, x, y), x, y);
      draw(terrainKey(m.terrain, x, y, m.template), x, y);
    }
  }
  for (const e of m.entities) {
    if (e.x < x0 || e.y < y0 || e.x >= x0 + cols || e.y >= y0 + rows) continue;
    draw(entityKey(game.world, game.content, e.id, has), e.x, e.y);
    if (e.player) draw('ui:player', e.x, e.y);
    else if (e.hostile && !e.dead) draw('ui:hostile', e.x, e.y);
    if (e.anomaly && !e.player) draw(e.anomaly === 'contained' ? 'ui:contained' : 'ui:breach', e.x, e.y);
  }
  // Out-of-sight cells keep their remembered layout but sink into the dark.
  ctx.fillStyle = 'rgba(6, 10, 12, 0.58)';
  for (let y = y0; y < y0 + rows; y++) {
    let run = -1;
    for (let x = x0; x <= x0 + cols; x++) {
      const dim = x < x0 + cols && m.rows[y][x].dim;
      if (dim && run < 0) run = x;
      if (!dim && run >= 0) { ctx.fillRect((run - x0) * px, (y - y0) * px, (x - run) * px, px); run = -1; }
    }
  }
}

/** Map cell under a pointer event, for either renderer. */
function cellAt(e: MouseEvent): { x: number; y: number } | null {
  const el = mapMode === 'tiles' && !$('tiles').hidden ? $('tiles') : $('map');
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0;
  const cw = (r.width - padL * 2) / viewport.cols, chh = (r.height - padT * 2) / viewport.rows;
  if (!(cw > 0 && chh > 0)) return null;
  const x = viewport.x0 + Math.floor((e.clientX - r.left - padL) / cw);
  const y = viewport.y0 + Math.floor((e.clientY - r.top - padT) / chh);
  return x >= viewport.x0 && y >= viewport.y0 && x < viewport.x0 + viewport.cols && y < viewport.y0 + viewport.rows ? { x, y } : null;
}

function clickCell(e: MouseEvent): void {
  if (!game) return;
  const cell = cellAt(e);
  const p = game.world.get(game.player, 'Position');
  if (!cell || !p) return;
  const { x: tx, y: ty } = cell;
  const dx = tx - p.x, dy = ty - p.y;
  if (dx === 0 && dy === 0) { exec('wait 1'); return; }
  if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) { exec(`${dy < 0 ? 'n' : dy > 0 ? 's' : ''}${dx < 0 ? 'w' : dx > 0 ? 'e' : ''}`); return; }
  const v = buildView(game);
  const hit = v.nearby.find((n) => { const q = game!.world.get(n.id, 'Position'); return q && q.x === tx && q.y === ty; });
  exec(hit ? `look ${hit.id}` : `goto ${tx} ${ty}`);
}

/** Hover readout for the tile canvas, since sprites carry no letters. */
function hoverCell(e: MouseEvent): void {
  const canvas = $('tiles');
  const cell = game && lastView?.map ? cellAt(e) : null;
  if (!cell || !game || !lastView?.map) { canvas.title = ''; return; }
  const top = [...lastView.map.entities].reverse().find((en) => en.x === cell.x && en.y === cell.y);
  const tile = TILES[lastView.map.terrain[cell.y][cell.x]]?.name ?? 'unknown';
  canvas.title = top ? (top.player ? 'You' : describeEntity(game, top.id)) : lastView.map.rows[cell.y][cell.x].dim ? `${tile} (out of sight)` : tile;
}

function setMapMode(mode: 'tiles' | 'ascii'): void {
  mapMode = mode;
  store(MODE_KEY, mode);
  if (game && lastView) renderMap(lastView);
}

function tickAnimation(): void {
  if (reducedMotion || mapMode !== 'tiles' || !game || !lastView || document.hidden || $('game-screen').hidden) return;
  animFrame = (animFrame + 1) % 840;
  renderTiles(lastView);
}

function renderLog(): void {
  const log = $('log');
  log.innerHTML = feed.slice(-160).map((f) => `<div class="${f.cls}">${esc(f.text)}</div>`).join('');
  log.scrollTop = log.scrollHeight;
}

function renderQuick(v: GameView): void {
  if (!game || !v.player) { $('quick').innerHTML = ''; return; }
  const w = game.world;
  const pid = game.player;
  const acts: Array<[string, string]> = [['Look', 'look'], ['Wait 10m', 'wait 10']];
  const p = w.get(pid, 'Position');
  if (p && w.at(p.district, p.x, p.y).some((id) => w.has(id, 'ItemPile'))) acts.push(['Take', 'take']);
  if (v.nearby.some((n) => n.hostile && n.dist <= 10)) acts.push(['Attack', 'attack']);
  const adj = v.nearby.filter((n) => n.dist <= 2 && n.kind !== 'items');
  if (adj.some((n) => n.kind !== 'anomaly' && !n.hostile)) acts.push(['Talk', `talk ${adj.find((n) => n.kind !== 'anomaly' && !n.hostile)!.id}`]);
  if (adj.some((n) => n.kind === 'anomaly' && n.detail !== 'contained' && !n.detail.startsWith('contained'))) acts.push(['Contain', 'contain']);
  if (v.features.some((f) => f.startsWith('Way'))) acts.push(['Knock', 'knock']);
  if (v.features.some((f) => /exit|Road out/i.test(f))) acts.push(['Travel…', 'tab:atlas']);
  if (v.player.maxBretons > 0) acts.push(['Mend (Br)', 'edit mend']);
  if (v.player.hp < v.player.maxHp) acts.push(['Rest', 'wait healed']);
  $('quick').innerHTML = acts.map(([label, cmd]) => `<button type="button" class="small" data-cmd="${esc(cmd)}">${esc(label)}</button>`).join('');
}

const TABS: Array<[string, string]> = [['dossier', 'Dossier'], ['kit', 'Kit'], ['nearby', 'Nearby'], ['shop', 'Shop'], ['atlas', 'Atlas'], ['jobs', 'Jobs'], ['codex', 'Codex'], ['world', 'World'], ['council', 'Council'], ['system', 'System']];

function renderTabs(v: GameView): void {
  const nearShop = !!game && featuresNearActor(game.world, game.player, ['shop', 'auction', 'restaurant', 'insurer', 'workshop', 'altar', 'clinic', 'refinery'], 2).length > 0;
  if (tab === 'shop' && !nearShop) tab = 'nearby';
  $('tabs').innerHTML = TABS.filter(([id]) => id !== 'shop' || nearShop).map(([id, label]) => `<button type="button" role="tab" aria-selected="${id === tab}" data-tab="${id}">${label}${id === 'nearby' && v.nearby.some((n) => n.hostile) ? ' !' : ''}</button>`).join('');
}

function lines(cmd: string): string[] {
  return game ? runCommand(game, cmd).lines : [];
}

function pre(ls: string[]): string {
  return `<div class="codex-body">${esc(ls.join('\n'))}</div>`;
}

function btn(label: string, cmd: string, cls = 'small'): string {
  return `<button type="button" class="${cls}" data-cmd="${esc(cmd)}">${esc(label)}</button>`;
}

function renderPanel(v: GameView): void {
  if (!game) return;
  const g = game;
  const w = g.world;
  const pid = g.player;
  let html = '';
  switch (tab) {
    case 'dossier': {
      if (!v.player) { html = '<p class="muted">No active character.</p>'; break; }
      const p = v.player;
      const acs = g.content.acs?.clearance.find((c) => c.level === p.clearance);
      const bar = (cur: number, max: number, color: string) => `<div class="bar"><i style="width:${max ? Math.max(0, Math.min(100, (cur / max) * 100)) : 0}%;background:${color}"></i></div>`;
      const overlays = (w.get(pid, 'Actor')?.overlays ?? []).map((o) => g.content.get('threatTypes', o)!).map((t) => `<span class="chip" aria-pressed="true" style="--chip:${t.color}">${esc(t.name)} · ${esc(t.designation)}</span>`).join('');
      html = `<div class="sec"><h3>${esc(p.name)}</h3><div class="row"><span>${esc(p.title)} · ${esc(p.species)}</span><span class="badge">L${p.clearance}${acs ? ` · ${acs.abbr}` : ''}</span></div>${overlays ? `<div class="chips">${overlays}</div>` : ''}</div>
        <div class="sec"><div class="row"><span class="label">Health</span><span class="mono">${p.hp}/${p.maxHp}</span></div>${bar(p.hp, p.maxHp, 'var(--good)')}
        <div class="row"><span class="label">EVE</span><span class="mono">${p.eve}/${p.maxEve}</span></div>${bar(p.eve, p.maxEve, 'var(--info)')}
        ${p.maxBretons ? `<div class="row"><span class="label">Willpower</span><span class="mono">${p.bretons}/${p.maxBretons} Br</span></div>${bar(p.bretons, p.maxBretons, '#3ddc4a')}` : ''}
        <div class="row"><span class="label">CRV · mnestic · morale</span><span class="mono">${p.crv} · ${p.mnestic} · ${p.morale}</span></div>
        <div class="row"><span class="label">Cash · budget</span><span class="mono">${money(p.cash)} · ${money(p.budget)}</span></div>
        ${v.readings.kant !== undefined ? `<div class="row"><span class="label">Kant Counter</span><span class="mono">${v.readings.kant} Hm</span></div>` : ''}
        ${v.readings.arad !== undefined ? `<div class="row"><span class="label">Aspect Radiation</span><span class="mono">${v.readings.arad}</span></div>` : ''}
        ${v.readings.akiva !== undefined ? `<div class="row"><span class="label">Akiva</span><span class="mono">${v.readings.akiva} Ak</span></div>` : ''}
        ${p.statuses.length ? `<div class="chips">${p.statuses.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>` : ''}
        ${Object.entries(p.wanted).some(([, l]) => l >= 50) ? `<div class="row"><span class="label" style="color:var(--danger)">Wanted by</span><span>${esc(Object.entries(p.wanted).filter(([, l]) => l >= 50).map(([f]) => g.content.get('gois', f)?.short ?? f).join(', '))}</span></div>` : ''}</div>
        <div class="sec"><h3>Record</h3>${pre(lines('status').slice(3))}</div><div class="sec"><h3>Allegiances</h3>${pre(lines('factions'))}</div>`;
      break;
    }
    case 'kit': {
      const inv = w.get(pid, 'Inventory');
      const equipped = new Set(Object.values(inv?.equipped ?? {}));
      html = `<div class="sec"><h3>Kit</h3><div class="list">${(inv?.items ?? []).map((s) => {
        const d = g.content.get('items', s.id);
        const acts = [d?.slot && !equipped.has(s.uid) ? btn('Equip', `equip ${s.uid}`) : '', d?.kind === 'drug' || d?.kind === 'consumable' || d?.anomaly ? btn('Use', `use ${s.uid}`) : '', d?.kind === 'drug' ? btn('Use on nearest', `use ${s.uid} on nearest`) : '', btn('Drop', `drop ${s.uid}`)].join('');
        return `<div class="item"><div class="row"><span>${esc(d?.name ?? s.id)}${s.qty > 1 ? ` ×${s.qty}` : ''}${s.charges !== undefined ? ` <span class="muted">[${s.charges}]</span>` : ''}</span>${equipped.has(s.uid) ? '<span class="badge">equipped</span>' : ''}</div><div class="muted">${esc(d?.description ?? '')}</div><div class="acts">${acts}</div></div>`;
      }).join('') || '<p class="muted">Empty-handed.</p>'}</div></div>
      <div class="sec"><h3>Abilities</h3>${pre(lines('abilities'))}<div class="acts">${(w.get(pid, 'Abilities')?.list ?? []).filter((a) => !a.startsWith('school:') && a !== 'ontokinesis').map((a) => btn(a, `ability ${a}`)).join(' ')}</div></div>`;
      break;
    }
    case 'nearby': {
      html = `<div class="sec"><h3>Nearby</h3><div class="list">${v.nearby.slice(0, 20).map((n) => `<div class="item${n.hostile ? ' hostile' : ''}"><div class="row"><span><span class="mono" style="color:${n.fg}">${esc(n.ch)}</span> ${esc(n.name)}</span><span class="muted mono">${n.dist}m · #${n.id}</span></div>${n.detail ? `<div class="muted">${esc(n.detail)}</div>` : ''}<div class="acts">${btn('Look', `look ${n.id}`)}${n.kind !== 'items' ? btn('Talk', `talk ${n.id}`) : btn('Go', `goto ${n.id}`)}${n.kind !== 'items' ? btn('Attack', `attack ${n.id}`) : ''}${n.kind === 'anomaly' ? btn('Contain', `contain ${n.id}`) : ''}${n.kind === 'anomaly' ? btn('Record', 'record') : ''}</div></div>`).join('') || '<p class="muted">No one in sight.</p>'}</div></div>
        <div class="sec"><h3>Here</h3><div>${esc(v.features.join(' · ') || 'Nothing of note within reach.')}</div><div class="acts">${goTargets().map((f) => btn(`Go to ${f}`, `goto ${f}`)).join(' ')}</div>
        ${g.content.get('locations', w.get(pid, 'Position')?.district ?? '')?.template === 'facility' ? `<div class="acts">${btn('Lockdown', 'lockdown')} ${btn('Lift lockdown', 'lift')} ${btn('Catalogue anomaly', 'discover')}${goTargets().includes('warhead') ? btn('Arm warhead', 'arm') : ''}</div>` : ''}</div>`;
      break;
    }
    case 'shop': {
      const near = featuresNearActor(w, pid, ['shop', 'auction', 'restaurant', 'insurer', 'workshop', 'altar', 'clinic', 'refinery'], 2);
      for (const f of near) {
        const l = listingFor(g.kernel.ctx(), pid, f);
        if (!l) continue;
        html += `<div class="sec"><h3>${esc(l.title)}</h3><div class="list">`;
        if (l.kind === 'recipes') html += l.entries.map((e) => `<div class="item"><div class="row"><span>${esc(e.name)}</span>${btn('Craft', `craft ${e.id}`)}</div><div class="muted">${esc(e.note ?? '')}</div></div>`).join('');
        else if (l.kind === 'refinery') {
          const inv = w.get(pid, 'Inventory')?.items ?? [];
          html += `<div class="item"><label class="label" for="ref-item">Item</label><select id="ref-item">${inv.map((s) => `<option value="${s.uid}">${esc(g.content.get('items', s.id)?.name ?? s.id)}</option>`).join('')}</select><div class="acts">${SETTINGS.map((s) => `<button type="button" class="small" data-refine="${s}">${s}</button>`).join('')}</div></div>`;
        } else html += l.entries.map((e, i) => `<div class="item"><div class="row"><span>${esc(e.name)}</span><span class="mono">${money(e.price)}</span></div>${e.note ? `<div class="muted">${esc(e.note)}</div>` : ''}<div class="acts">${e.note === 'SOLD' ? '' : btn('Buy', `buy ${i + 1}`)}</div></div>`).join('');
        html += '</div></div>';
      }
      break;
    }
    case 'atlas': {
      const p = w.get(pid, 'Position');
      const from = p ? g.content.get('locations', p.district) : undefined;
      if (!from || !p) { html = '<p class="muted">In transit.</p>'; break; }
      const ways = g.content.list('ways').filter((wy) => wayDestination(wy, p.district));
      html = `<div class="sec"><h3>Ways from ${esc(from.name)}</h3><div class="list">${ways.map((wy) => {
        const dest = g.content.get('locations', wayDestination(wy, p.district)!)!;
        const err = checkKnock(w, g.content, pid, wy);
        return `<div class="item"><div class="row"><span>→ ${esc(dest.name)}</span>${err ? `<span class="muted">${esc(err)}</span>` : '<span class="badge">open</span>'}</div><div class="muted">${esc(wy.knock.description)}</div><div class="acts">${btn('Go to Way', 'goto way')}${btn('Knock', 'knock')}</div></div>`;
      }).join('') || '<p class="muted">No Ways here.</p>'}</div></div>`;
      if (MUNDANE_LAYERS.has(from.layer)) {
        const dests = g.content.list('locations').filter((l) => l.id !== from.id && MUNDANE_LAYERS.has(l.layer));
        html += `<div class="sec"><h3>Mundane travel</h3><p class="muted">${from.template === 'facility' ? 'Leave from the facility exit (>).' : 'Leave from anywhere in the city.'}</p><div class="list">${dests.map((l) => {
          const acc = checkMundaneAccess(w, g.content, pid, l);
          const dead = w.res('atlas')[l.id]?.destroyed;
          return `<div class="item"><div class="row"><span>${esc(l.designation && l.designation !== l.name ? `${l.designation} · ` : '')}${esc(l.name)}</span><span class="mono muted">${formatDuration(travelTicks(from, l))}</span></div><div class="acts">${dead ? '<span class="badge">destroyed</span>' : 'error' in acc ? `${l.access === 'restricted' ? btn('Infiltrate', `travel ${l.id} infiltrate`) : ''}<span class="muted">${esc(acc.error.split('.')[0])}</span>` : btn('Travel', `travel ${l.id}`)}</div></div>`;
        }).join('')}</div></div>`;
      }
      break;
    }
    case 'jobs': {
      const ms = (runCommand(g, 'missions'), w.res('missions').list.filter((m) => m.status === 'open' || m.status === 'active'));
      html = `<div class="sec"><h3>Mission boards</h3><div class="list">${ms.map((m) => `<div class="item"><div class="row"><span>${esc(m.title)}</span><span class="badge">${m.status}</span></div><div class="muted">${esc(g.content.get('gois', m.faction)?.name ?? m.faction)} · ${m.progress}/${m.need} · ${money(m.reward.cash)}, ${m.reward.merit} merit · due ${formatDuration(Math.max(0, m.deadline - w.tick))}</div><div class="acts">${m.status === 'open' ? btn('Accept', `accept ${m.id}`) : ''}${btn('Where?', `atlas ${g.content.get('locations', m.location)?.name ?? ''}`)}</div></div>`).join('') || '<p class="muted">No work on offer. Join a faction at one of its offices.</p>'}</div></div>`;
      break;
    }
    case 'codex': {
      if (codexOpen) {
        const e = codexEntry(w, g.content, pid, codexOpen);
        html = `<div class="sec"><button type="button" class="small" data-codex="">← All entries</button>${e ? `<h3>${esc(e.designation)}</h3><div class="row"><span>${esc(e.title)}</span></div><div class="mono muted">${esc(e.classes)}</div>${pre([e.body])}${e.locked ? '' : btn('Study at a terminal', `study ${e.id}`)}` : ''}</div>`;
      } else {
        const all = [...g.content.list('scps'), ...w.res('registry').procedural.filter((p) => !g.content.has('scps', p.id))];
        html = `<div class="sec"><h3>SCP Database</h3><p class="muted">Redacted to your clearance (L${v.player?.clearance ?? 0}).</p><div class="list">${all.map((d) => {
          const e = codexEntry(w, g.content, pid, d.id)!;
          return `<button type="button" class="item" data-codex="${esc(d.id)}" style="text-align:left"><span class="row"><span class="mono">${esc(d.designation)}</span><span>${esc(e.locked ? '[REDACTED]' : d.name)}</span></span></button>`;
        }).join('')}</div></div>`;
      }
      break;
    }
    case 'world':
      html = `<div class="sec"><h3>The world</h3>${pre(lines('world'))}</div><div class="sec"><h3>Era</h3>${pre(lines('era'))}<div class="acts">${['I', 'II', 'III', 'IV', 'V', 'VI'].map((e) => btn(`Timejump ${e}`, `timejump ${e}`)).join(' ')}</div></div>`;
      break;
    case 'council': {
      const seeds = g.content.list('scp001Seeds');
      html = `<div class="sec"><h3>Overwatch Command</h3>${pre(lines('council'))}<div class="acts">${['merit', 'shadow', 'usurp'].map((p) => btn(`Ascend: ${p}`, `ascend ${p}`)).join(' ')}</div></div>`;
      if (holdsOverwatch(w, pid)) {
        html += `<div class="sec"><h3>Grand strategy</h3><div class="acts">${btn('Budget', 'overwatch budget')}${btn('Fund fronts $250k', 'overwatch fund 250000')}${btn('Class-E global dispersal', 'overwatch disperse E global')}${btn('Class-A regional', 'overwatch disperse A regional')}${btn('GOC treaty', 'overwatch treaty goc')}${btn('Contain SCP-4494', 'overwatch archon contain')}${btn('Release SCP-4494', 'overwatch archon release')}</div>
          <label class="label" for="vote-seed">SCP-001 consensus vote</label><div class="row"><select id="vote-seed">${seeds.map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select><button type="button" class="small" id="vote-go">Call the vote</button></div></div>`;
      }
      break;
    }
    case 'system': {
      html = `<div class="sec"><h3>Save</h3><div class="acts">${btn('Save in this browser', 'save', 'primary')}<button type="button" class="small" id="sys-title">Back to title</button></div>
        <p class="muted">Saves live in this browser only. Export to keep a copy elsewhere, or to move a game between devices.</p>
        <label class="label" for="sys-export">Export</label><textarea id="sys-export" readonly></textarea><div class="acts"><button type="button" class="small" id="sys-export-go">Generate export</button><button type="button" class="small" id="sys-copy">Copy</button></div></div>
        <div class="sec"><h3>Mods (zero-code)</h3><p class="muted">Paste a ContentPack JSON (species, SCPs, GoIs, locations, K-Class scenarios…). It is validated against the schemas and applies to new games.</p><textarea id="sys-mod" placeholder='{"id":"my-mod","scps":[...]}'></textarea><div class="acts"><button type="button" class="small" id="sys-mod-go">Load mod</button><span class="muted" id="sys-mod-msg">${mods.length} loaded</span></div></div>
        <div class="sec"><h3>Commands</h3>${pre(lines('help'))}</div>`;
      break;
    }
  }
  $('panel').innerHTML = html;
  $('vote-go')?.addEventListener('click', () => exec(`overwatch vote ${$<HTMLSelectElement>('vote-seed').value}`));
  $('sys-title')?.addEventListener('click', () => { autosave(true); showTitle(); });
  $('sys-export-go')?.addEventListener('click', () => { $<HTMLTextAreaElement>('sys-export').value = game?.save('export') ?? ''; });
  $('sys-copy')?.addEventListener('click', () => {
    const ta = $<HTMLTextAreaElement>('sys-export');
    if (!ta.value) ta.value = game?.save('export') ?? '';
    navigator.clipboard?.writeText(ta.value).catch(() => { ta.select(); });
    ta.select();
  });
  $('sys-mod-go')?.addEventListener('click', () => {
    try {
      const pack = JSON.parse($<HTMLTextAreaElement>('sys-mod').value) as ContentPack;
      createRegistry([...mods, pack]);
      mods.push(pack);
      store(MODS_KEY, JSON.stringify(mods));
      $('sys-mod-msg').textContent = `Loaded "${pack.id}". It applies to new games.`;
    } catch (e) {
      $('sys-mod-msg').textContent = `Rejected: ${(e as Error).message.slice(0, 300)}`;
    }
  });
  $('panel').querySelectorAll<HTMLButtonElement>('[data-refine]').forEach((b) => b.addEventListener('click', () => {
    const uid = $<HTMLSelectElement>('ref-item').value;
    if (uid) exec(`refine ${uid} ${b.dataset.refine}`);
  }));
  $('panel').querySelectorAll<HTMLElement>('[data-codex]').forEach((b) => b.addEventListener('click', () => { codexOpen = b.dataset.codex || null; render(); }));
}

/** Feature kinds present in the current district, for the "Go to" shortcuts. */
function goTargets(): string[] {
  if (!game) return [];
  const p = game.world.get(game.player, 'Position');
  const map = p ? game.world.res('maps')[p.district] : undefined;
  if (!map) return [];
  const kinds = new Set<string>(map.features.map((f) => f.kind));
  const order: Array<[string, string]> = [['exit', 'exit'], ['way', 'way'], ['terminal', 'terminal'], ['shop', 'shop'], ['auction', 'auction'], ['restaurant', 'restaurant'], ['insurer', 'insurer'], ['clinic', 'clinic'], ['workshop', 'workshop'], ['refinery', 'refinery'], ['altar', 'altar'], ['office', 'office'], ['warhead', 'warhead'], ['overwatch', 'overwatch']];
  return order.filter(([k]) => kinds.has(k)).map(([, label]) => label);
}

function renderModal(v: GameView): void {
  if (!game) return;
  const box = $('modal-box');
  if (v.death) {
    box.innerHTML = `<h2>You have died</h2><p>${esc(v.death.cause)}.</p><p class="muted">Death is rarely the end here. Choose how your story continues:</p><div class="list">${v.death.options.map((o) => `<button type="button" class="item" data-cmd="continue ${o}" style="text-align:left"><strong>${esc(o)}</strong><span class="muted">${esc(DEATH_PATH_TEXT[o as keyof typeof DEATH_PATH_TEXT] ?? '')}</span></button>`).join('')}</div>`;
    $('modal').hidden = false;
  } else if (!game.hasPlayer()) {
    box.innerHTML = `<h2>A new life</h2><p class="muted">The world remembers what you did. Choose who comes next.</p><div class="list">${PRESETS.slice(0, 10).map((p) => `<button type="button" class="item" data-cmd="newlife ${p.id}" style="text-align:left"><strong>${esc(p.title)}</strong><span class="muted">${esc(p.blurb)}</span></button>`).join('')}</div>`;
    $('modal').hidden = false;
  } else if (box.dataset.kind !== 'info') {
    $('modal').hidden = true;
  }
}

function alertBox(title: string, body: string): void {
  const box = $('modal-box');
  box.dataset.kind = 'info';
  box.innerHTML = `<h2>${esc(title)}</h2><p class="codex-body">${esc(body)}</p><div><button type="button" class="primary" id="modal-close">Close</button></div>`;
  $('modal').hidden = false;
  $('modal-close').addEventListener('click', () => { box.dataset.kind = ''; $('modal').hidden = true; });
}

function openImport(): void {
  const box = $('modal-box');
  box.dataset.kind = 'info';
  box.innerHTML = `<h2>Import a save</h2><label class="label" for="imp-text">Paste exported save text</label><textarea id="imp-text"></textarea><label class="label" for="imp-file">or choose a file</label><input type="file" id="imp-file" accept=".json,application/json,text/plain"><div class="acts"><button type="button" class="primary" id="imp-go">Load</button><button type="button" id="imp-cancel">Cancel</button></div>`;
  $('modal').hidden = false;
  $('imp-cancel').addEventListener('click', () => { box.dataset.kind = ''; $('modal').hidden = true; });
  $('imp-file').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) f.text().then((t) => { $<HTMLTextAreaElement>('imp-text').value = t; }).catch(() => undefined);
  });
  $('imp-go').addEventListener('click', () => {
    const t = $<HTMLTextAreaElement>('imp-text').value.trim();
    if (!t) return;
    box.dataset.kind = '';
    $('modal').hidden = true;
    loadGame(t);
  });
}

// ------------------------------------------------------------------ input
const KEYMAP: Record<string, string> = {
  ArrowUp: 'n', ArrowDown: 's', ArrowLeft: 'w', ArrowRight: 'e', w: 'n', a: 'w', s: 's', d: 'e', k: 'n', j: 's', h: 'w', l: 'e',
  y: 'nw', u: 'ne', b: 'sw', n: 'se', q: 'nw', e: 'ne', z: 'sw', c: 'se', Home: 'nw', PageUp: 'ne', End: 'sw', PageDown: 'se',
  '8': 'n', '2': 's', '4': 'w', '6': 'e', '7': 'nw', '9': 'ne', '1': 'sw', '3': 'se', '5': 'wait 1', '.': 'wait 1', g: 'take', f: 'attack', t: 'talk', x: 'look',
};

function wire(): void {
  document.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd],[data-tab]');
    if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; codexOpen = null; render(); return; }
    const cmd = t.dataset.cmd!;
    if (cmd.startsWith('tab:')) { tab = cmd.slice(4); render(); return; }
    exec(cmd);
  });
  $('cmd-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>('cmd');
    const v = input.value;
    input.value = '';
    exec(v);
  });
  $('cmd').addEventListener('keydown', (e) => {
    const input = e.target as HTMLInputElement;
    if (e.key === 'ArrowUp') { histIdx = Math.min(history.length - 1, histIdx + 1); input.value = history[histIdx] ?? ''; e.preventDefault(); }
    else if (e.key === 'ArrowDown') { histIdx = Math.max(-1, histIdx - 1); input.value = histIdx >= 0 ? history[histIdx] : ''; e.preventDefault(); }
    else if (e.key === 'Tab') {
      const m = COMMAND_NAMES.find((c) => c.startsWith(input.value) && c !== input.value);
      if (m) { input.value = `${m} `; e.preventDefault(); }
    } else if (e.key === 'Escape') input.blur();
  });
  document.addEventListener('keydown', (e) => {
    if (!game || $('game-screen').hidden || !$('modal').hidden) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter' || e.key === '/') { $('cmd').focus(); e.preventDefault(); return; }
    if (e.key === 'i') { tab = 'kit'; render(); return; }
    if (e.key === 'v') { setMapMode(mapMode === 'tiles' ? 'ascii' : 'tiles'); return; }
    if (mapMode === 'tiles' && (e.key === '+' || e.key === '=')) { setZoom(1); return; }
    if (mapMode === 'tiles' && e.key === '-') { setZoom(-1); return; }
    const cmd = KEYMAP[e.key];
    if (cmd) { exec(cmd); e.preventDefault(); }
  });
  $('map').addEventListener('click', clickCell);
  $('tiles').addEventListener('click', clickCell);
  $('tiles').addEventListener('mousemove', hoverCell);
  $('map-mode').addEventListener('click', () => setMapMode(mapMode === 'tiles' ? 'ascii' : 'tiles'));
  $('zoom-in').addEventListener('click', () => setZoom(1));
  $('zoom-out').addEventListener('click', () => setZoom(-1));
  $('c-start').addEventListener('click', () => {
    const overlays = [...$('c-overlays').querySelectorAll<HTMLButtonElement>('[aria-pressed="true"]')].map((b) => b.dataset.overlay!);
    const seed = $<HTMLSelectElement>('c-seed').value;
    const hume = $<HTMLSelectElement>('c-hume').value as '' | 'classic' | 'modern' | 'legacy';
    newGame({
      era: $<HTMLSelectElement>('c-era').value,
      seed: $<HTMLInputElement>('c-world').value.trim() || undefined,
      humePreset: hume || undefined,
      scp001: seed ? [seed] : [],
      character: { name: $<HTMLInputElement>('c-name').value, species: $<HTMLSelectElement>('c-species').value, overlays, occupation: $<HTMLSelectElement>('c-occupation').value },
    });
  });
  window.addEventListener('resize', () => { if (game) render(); });
}

// ------------------------------------------------------------------ boot
interface HotData { save?: string | null }
interface Hot { snapshot?(fn: () => HotData): void; ready?(fn: (d: HotData) => void): void; data?: HotData }

function start(data: HotData = {}): void {
  try { mods = JSON.parse(read(MODS_KEY) ?? '[]') as ContentPack[]; createRegistry(mods); } catch { mods = []; }
  mapMode = read(MODE_KEY) === 'ascii' ? 'ascii' : 'tiles';
  zoom = Math.max(-4, Math.min(6, Number(read(ZOOM_KEY)) || 0));
  wire();
  if (!reducedMotion) setInterval(tickAnimation, 500);
  renderTitle();
  if (data.save) loadGame(data.save);
}

const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
hot?.snapshot?.(() => ({ save: game ? game.save('hot') : null }));
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
