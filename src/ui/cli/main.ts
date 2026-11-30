#!/usr/bin/env node
/**
 * Terminal client.
 *
 *   npm run play                          interactive title screen
 *   npm run play -- --preset bender       jump straight into a preset
 *   npm run play -- --preset o5 --seed x --script "look; world; overwatch budget"
 *   npm run play -- --mod my-mod.json     load zero-code content packs
 */
import { createInterface } from 'node:readline/promises';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { stdin, stdout } from 'node:process';
import { Game, runCommand, buildView, PRESETS, presetById, COMMAND_NAMES, type GameView } from '../../game/index.ts';
import type { ContentPack } from '../../content/types.ts';
import type { LogEntry } from '../../core/components.ts';
import { createRegistry } from '../../content/core-pack.ts';

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const color = stdout.isTTY && !args.includes('--no-color');
const SAVE_DIR = 'saves';

const hex = (h: string): [number, number, number] => {
  const s = h.replace('#', '');
  const f = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
};
const fg = (h: string, t: string) => (color ? `\x1b[38;2;${hex(h).join(';')}m${t}\x1b[0m` : t);
const bgc = (h: string, t: string) => (color ? `\x1b[48;2;${hex(h).join(';')}m${t}\x1b[0m` : t);
const bold = (t: string) => (color ? `\x1b[1m${t}\x1b[0m` : t);
const KIND_COLOR: Record<string, string> = { info: '#d0d0d0', good: '#7bd88f', bad: '#ff6b6b', warn: '#ffd166', combat: '#ff9f6b', system: '#8ab4f8', lore: '#c9a0ff', speech: '#f0e6c8' };

function renderMap(v: GameView): string[] {
  if (!v.map || !v.player) return [v.transit ? `  … in transit to ${v.transit.to} (ETA ${v.transit.eta}) …` : ''];
  const cols = Math.max(40, (stdout.columns ?? 100) - 2);
  const rows = Math.max(12, (stdout.rows ?? 40) - 16);
  const W = Math.min(v.map.width, cols), H = Math.min(v.map.height, rows);
  const x0 = Math.max(0, Math.min(v.map.width - W, v.player.x - Math.floor(W / 2)));
  const y0 = Math.max(0, Math.min(v.map.height - H, v.player.y - Math.floor(H / 2)));
  const out: string[] = [];
  for (let y = y0; y < y0 + H; y++) {
    let line = '';
    for (let x = x0; x < x0 + W; x++) {
      const c = v.map.rows[y][x];
      let t = fg(c.dim ? dim(c.fg) : c.fg, c.ch);
      if (c.bg) t = bgc(c.bg, t);
      line += t;
    }
    out.push(line);
  }
  return out;
}

function dim(h: string): string {
  const [r, g, b] = hex(h);
  const f = (n: number) => Math.round(n * 0.38).toString(16).padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}

function statusLines(v: GameView): string[] {
  const p = v.player;
  const head = `${bold(v.location.designation && v.location.designation !== v.location.name ? `${v.location.designation} · ${v.location.name}` : v.location.name)}  ${v.date}  ${fg('#8ab4f8', v.era.split('—')[0].trim())}  Veil ${fg(v.veil < 30 ? '#ff6b6b' : '#7bd88f', `${v.veil}%`)}${v.kclass.length ? `  ${fg('#ff6b6b', `K: ${v.kclass.join(', ')}`)}` : ''}`;
  if (!p) return [head];
  const bar = (n: number, m: number, c: string) => fg(c, `${n}/${m}`);
  const wanted = Object.entries(p.wanted).filter(([, l]) => l >= 50).map(([f]) => f);
  const readings = [v.readings.kant !== undefined ? `Kant ${v.readings.kant} Hm` : '', v.readings.arad !== undefined ? `ARad ${v.readings.arad}` : '', v.readings.akiva !== undefined ? `Akiva ${v.readings.akiva} Ak` : ''].filter(Boolean).join(' · ');
  return [
    head,
    `${bold(p.name)} ${fg('#aaaaaa', p.title)} · HP ${bar(p.hp, p.maxHp, p.hp < p.maxHp * 0.3 ? '#ff6b6b' : '#7bd88f')} · EVE ${bar(p.eve, p.maxEve, '#3b7dff')}${p.maxBretons ? ` · Br ${bar(p.bretons, p.maxBretons, '#3ddc4a')}` : ''} · CRV ${p.crv}${p.mnestic ? ` · mnestic ${p.mnestic}` : ''} · L${p.clearance} · $${p.cash.toLocaleString()}${v.overwatch ? fg('#ffd700', ' · OVERWATCH') : ''}`,
    `${p.statuses.length ? `${fg('#ffd166', p.statuses.join(', '))}  ` : ''}${wanted.length ? fg('#ff6b6b', `WANTED: ${wanted.join(', ')}  `) : ''}${readings}`,
    v.nearby.length ? `Near: ${v.nearby.slice(0, 6).map((n) => `${fg(n.fg, n.ch)} ${n.hostile ? fg('#ff6b6b', n.name) : n.name}#${n.id}`).join('  ')}` : '',
  ].filter(Boolean);
}

function logLines(entries: LogEntry[]): string[] {
  return entries.map((e) => fg(KIND_COLOR[e.kind] ?? '#d0d0d0', `· ${e.text}`));
}

function loadMods(): ContentPack[] {
  const mods: ContentPack[] = [];
  args.forEach((a, i) => { if (a === '--mod' && args[i + 1]) mods.push(JSON.parse(readFileSync(args[i + 1], 'utf8')) as ContentPack); });
  return mods;
}

async function titleScreen(rl: ReturnType<typeof createInterface>, mods: ContentPack[]): Promise<Game> {
  stdout.write(`\n${bold('PROJECT OMNIVERSAL FOUNDATION')} — an SCP Foundation sandbox RPG\n${fg('#aaaaaa', 'Secure. Contain. Protect. (Or don\'t.)')}\n\n`);
  PRESETS.forEach((p, i) => stdout.write(`  ${String(i + 1).padStart(2)}. ${bold(p.title)} — ${p.blurb}\n`));
  stdout.write(`   c. Custom character\n   l. Load a save\n\n`);
  for (;;) {
    const ans = (await rl.question('Choose: ')).trim().toLowerCase();
    if (ans === 'l') {
      const slot = (await rl.question('Slot name [quicksave]: ')).trim() || 'quicksave';
      const path = `${SAVE_DIR}/${slot}.json`;
      if (!existsSync(path)) { stdout.write('No such save.\n'); continue; }
      return Game.load(readFileSync(path, 'utf8'), mods);
    }
    if (ans === 'c') return customCharacter(rl, mods);
    const p = PRESETS[Number(ans) - 1] ?? presetById(ans);
    if (!p) continue;
    const name = (await rl.question('Name (blank for random): ')).trim();
    return Game.create({ era: p.era, scp001: p.scp001, character: { name, species: p.species, overlays: p.overlays, occupation: p.occupation }, mods });
  }
}

async function pick(rl: ReturnType<typeof createInterface>, label: string, options: { id: string; name: string }[], allowNone = false, multi = false): Promise<string[]> {
  stdout.write(`\n${bold(label)}\n`);
  options.forEach((o, i) => stdout.write(`  ${String(i + 1).padStart(2)}. ${o.name} ${fg('#777777', `(${o.id})`)}\n`));
  for (;;) {
    const ans = (await rl.question(multi ? 'Numbers separated by spaces (blank for none): ' : allowNone ? 'Number (blank for none): ' : 'Number: ')).trim();
    if (!ans && (allowNone || multi)) return [];
    const picks = ans.split(/[\s,]+/).map((n) => options[Number(n) - 1]?.id).filter(Boolean) as string[];
    if (picks.length && (multi || picks.length === 1)) return picks;
  }
}

async function customCharacter(rl: ReturnType<typeof createInterface>, mods: ContentPack[]): Promise<Game> {
  const reg = createRegistry(mods);
  const [era] = await pick(rl, 'Era', reg.list('eras').map((e) => ({ id: e.id, name: e.name })));
  const [species] = await pick(rl, 'Species', reg.list('species').map((s) => ({ id: s.id, name: s.name })));
  const overlays = await pick(rl, 'GOC threat overlays (stackable)', reg.list('threatTypes').map((t) => ({ id: t.id, name: `${t.name} — ${t.designation}` })), true, true);
  const [occupation] = await pick(rl, 'Occupation', reg.list('occupations').map((o) => ({ id: o.id, name: o.name })));
  const seeds = await pick(rl, 'SCP-001 world-seed', reg.list('scp001Seeds').map((s) => ({ id: s.id, name: `${s.title} (${s.proposer})` })), true);
  const name = (await rl.question('\nName (blank for random): ')).trim();
  const seed = (await rl.question('World seed (blank for random): ')).trim();
  return Game.create({ era, seed: seed || undefined, scp001: seeds, character: { name, species, overlays, occupation }, mods });
}

function handleMeta(game: Game, line: string, mods: ContentPack[]): { game: Game; lines: string[] } | null {
  const [cmd, slot = 'quicksave'] = line.trim().split(/\s+/);
  if (cmd === 'save') {
    mkdirSync(SAVE_DIR, { recursive: true });
    writeFileSync(`${SAVE_DIR}/${slot}.json`, game.save(slot));
    return { game, lines: [`Saved to ${SAVE_DIR}/${slot}.json.`] };
  }
  if (cmd === 'load') {
    const path = `${SAVE_DIR}/${slot}.json`;
    if (!existsSync(path)) return { game, lines: ['No such save.'] };
    return { game: Game.load(readFileSync(path, 'utf8'), mods), lines: [`Loaded ${path}.`] };
  }
  return null;
}

function frame(game: Game, extra: string[], newLog: LogEntry[]): void {
  const v = buildView(game);
  const lines = [...renderMap(v), ...statusLines(v), ...logLines(newLog.slice(-10)), ...extra];
  if (v.death) lines.push(fg('#ff6b6b', `YOU ARE DEAD (${v.death.cause}). continue ${v.death.options.join(' | continue ')}`));
  if (stdout.isTTY && !args.includes('--script')) stdout.write('\x1b[2J\x1b[H');
  stdout.write(`${lines.join('\n')}\n`);
}

async function main(): Promise<void> {
  const mods = loadMods();
  const script = flag('script');
  const presetId = flag('preset');
  let game: Game;
  if (presetId || script) {
    const p = presetById(presetId ?? 'researcher') ?? PRESETS[1];
    game = Game.create({ seed: flag('seed'), era: flag('era') ?? p.era, scp001: p.scp001, character: { name: flag('name') ?? '', species: p.species, overlays: p.overlays, occupation: p.occupation }, mods });
  } else {
    const rl0 = createInterface({ input: stdin, output: stdout });
    game = await titleScreen(rl0, mods);
    rl0.close();
  }
  if (script) {
    frame(game, [], game.newLog());
    for (const cmd of script.split(';').map((s) => s.trim()).filter(Boolean)) {
      stdout.write(`\n${bold(`> ${cmd}`)}\n`);
      const meta = handleMeta(game, cmd, mods);
      if (meta) { game = meta.game; stdout.write(`${meta.lines.join('\n')}\n`); continue; }
      const r = runCommand(game, cmd);
      frame(game, r.lines, game.newLog());
    }
    return;
  }
  const rl = createInterface({ input: stdin, output: stdout, completer: (line: string): [string[], string] => [COMMAND_NAMES.filter((c) => c.startsWith(line)), line] });
  frame(game, [], game.newLog());
  for (;;) {
    let line: string;
    try { line = await rl.question(fg('#8ab4f8', '> ')); } catch { break; }
    if (line.trim() === 'quit' || line.trim() === 'exit') break;
    const meta = handleMeta(game, line, mods);
    if (meta) { game = meta.game; frame(game, meta.lines, game.newLog()); continue; }
    const r = runCommand(game, line);
    frame(game, r.lines, game.newLog());
  }
  rl.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
