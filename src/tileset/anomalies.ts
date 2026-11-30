/**
 * Anomaly sprites. Each SCP that can appear on the map as a creature or
 * object has a dedicated sprite. Every behaviour template has a fallback, so
 * procedural and modded anomalies always render.
 *
 * SCP-173 is drawn as an original abstract concrete figure from the article
 * text (rebar, spray paint). It deliberately does not depict the copyrighted
 * sculpture that is not part of the CC BY-SA licence.
 */
import { Pix, sprite, darken, type Sprite } from './pix.ts';

const OUTLINE = '#0b0e10';

function finish(f: Pix, key: string, shadow = true): Pix {
  f.outline(OUTLINE);
  const out = new Pix(key);
  if (shadow) out.shadow();
  return out.over(f);
}

function scp173(): Pix {
  const f = new Pix('173');
  f.rect(6, 1, 4, 4, '#9a958c').rect(5, 5, 6, 7, '#8a857c').rect(6, 12, 2, 3, '#7a756c').rect(8, 12, 2, 3, '#7a756c');
  f.speckle(5, 1, 6, 14, ['#a8a399', '#6f6a62'], 0.3);
  f.px(7, 2, '#7a2a22').px(8, 3, '#8a3a2a').rect(6, 6, 2, 2, '#6a4a2a').px(9, 9, '#3a6a3a').px(6, 10, '#7a2a22');
  f.line(10, 7, 13, 5, '#5a4f45').line(5, 10, 3, 12, '#5a4f45');
  return finish(f, 'scp-173');
}

function scp096(frame: number): Pix {
  const f = new Pix('096');
  const pale = '#e6e1db';
  f.rect(7, 1, 3, 4, pale).rect(6, 5, 5, 6, pale).vline(6, 11, 14, pale).vline(10, 11, 14, pale);
  f.line(6, 6, 3, 13, pale).line(10, 6, 13, 13, pale);
  f.px(7, 2, '#1a1214').px(9, 2, '#1a1214');
  if (frame) f.rect(7, 3, 3, 2, '#2a0a0a'); else f.hline(7, 9, 4, '#5a4a48');
  f.speckle(6, 5, 5, 6, ['#cfc9c2'], 0.25);
  return finish(f, 'scp-096');
}

function scp682(): Pix {
  const f = new Pix('682');
  f.ellipse(8, 9, 7, 4.5, '#4a5a2a').ellipse(8, 9, 5.5, 3.2, '#5f6f36');
  f.rect(10, 6, 6, 4, '#4a5a2a').hline(11, 15, 9, '#d8d0b0').px(12, 10, '#d8d0b0').px(14, 10, '#d8d0b0');
  f.px(13, 7, '#ffcc33');
  for (let x = 2; x < 11; x += 2) f.px(x, 4 + (x % 4 === 0 ? 0 : 1), '#2f3a1a');
  f.vline(3, 12, 14, '#3a4620').vline(7, 12, 14, '#3a4620').vline(11, 12, 14, '#3a4620');
  f.line(1, 10, 0, 7, '#3a4620');
  f.speckle(2, 6, 12, 6, ['#6f7f40', '#3a4620'], 0.2);
  return finish(f, 'scp-682');
}

function scp049(): Pix {
  const f = new Pix('049');
  f.rect(4, 1, 8, 1, '#141416').rect(6, 0, 4, 1, '#141416');
  f.rect(6, 2, 4, 4, '#e8e2d0').line(10, 4, 13, 6, '#e8e2d0').px(12, 6, '#cfc8b4');
  f.px(7, 3, '#141416').px(9, 3, '#141416');
  f.rect(4, 6, 8, 8, '#1c1c20').vline(8, 6, 13, '#2a2a30');
  f.px(3, 10, '#1c1c20').px(12, 10, '#1c1c20').px(11, 11, '#5a4a3a');
  f.hline(5, 10, 14, '#141416');
  return finish(f, 'scp-049');
}

function scp106(frame: number): Pix {
  const f = new Pix('106');
  f.ellipse(8, 14.2, 6.5, 1.8, '#0e0a08');
  f.rect(6, 1, 4, 4, '#2e2219').rect(5, 5, 6, 6, '#241a13').vline(4, 6, 10, '#241a13').vline(11, 6, 10, '#241a13');
  f.rect(6, 11, 2, 3, '#1c140f').rect(8, 11, 2, 3, '#1c140f');
  f.hline(6, 9, 4, '#c9b88a').px(7, 2, '#0a0605').px(9, 2, '#0a0605');
  f.speckle(4, 1, 8, 13, ['#3a2a1f', '#120c09'], 0.3);
  f.px(5, 12 + frame, '#0e0a08').px(10, 13 - frame, '#0e0a08');
  return finish(f, 'scp-106', false);
}

function scp999(frame: number): Pix {
  const f = new Pix('999');
  f.ellipse(8, 10 - frame * 0.5, 6.5, 4.5 + frame * 0.5, '#ff9a2e').ellipse(7, 8.5, 3, 1.6, '#ffc078');
  f.px(6, 9, '#2a1a0a').px(10, 9, '#2a1a0a').hline(7, 9, 11, '#2a1a0a').px(6, 10, '#2a1a0a').px(10, 10, '#2a1a0a');
  return finish(f, 'scp-999');
}

function scp871(): Pix {
  const f = new Pix('871');
  f.rect(3, 7, 10, 6, '#c98a5a').rect(3, 9, 10, 1, '#f0e0c8').rect(3, 11, 10, 1, '#7a3a2a');
  f.ellipse(8, 6.5, 5.5, 2.2, '#ffb3d9').hline(3, 12, 7, '#ffb3d9').px(4, 8, '#ffb3d9').px(9, 8, '#ffb3d9');
  f.disc(8, 4.5, 1.2, '#e02a3a').px(8, 3, '#3a7a2a');
  return finish(f, 'scp-871');
}

function scp343(): Pix {
  const f = new Pix('343');
  f.ring(8, 4, 5, '#fff3b080', 1);
  f.rect(6, 2, 4, 3, '#e8c8a8').hline(6, 9, 1, '#f0f0f0').rect(6, 5, 4, 2, '#f8f8f8').px(7, 3, '#3a3a3a').px(9, 3, '#3a3a3a');
  f.rect(5, 7, 6, 7, '#f4f2ec').vline(4, 7, 11, '#f4f2ec').vline(11, 7, 11, '#f4f2ec').hline(5, 10, 14, '#d8d4ca');
  f.px(4, 12, '#e8c8a8').px(11, 12, '#e8c8a8');
  return finish(f, 'scp-343');
}

function scp105(): Pix {
  const f = new Pix('105');
  f.rect(5, 2, 6, 4, '#e0b090').hline(5, 10, 1, '#6a3a1a').vline(5, 2, 8, '#6a3a1a').vline(10, 2, 8, '#6a3a1a');
  f.px(6, 4, '#1a1214').px(9, 4, '#1a1214');
  f.rect(6, 7, 4, 5, '#4a7a9a').vline(5, 7, 10, '#4a7a9a').vline(10, 7, 10, '#4a7a9a');
  f.rect(6, 12, 4, 2, '#2a3a4a').hline(6, 9, 14, '#1e1e22');
  f.rect(7, 8, 4, 3, '#1a1d20').px(9, 9, '#9fd3e0').px(7, 8, '#e0e0e0');
  return finish(f, 'scp-105');
}

function scp073(): Pix {
  const f = new Pix('073');
  f.rect(5, 2, 6, 4, '#c08a6a').hline(5, 10, 1, '#1c1412').px(6, 4, '#1a1214').px(9, 4, '#1a1214');
  f.px(7, 2, '#5a8a3a').px(8, 2, '#5a8a3a');
  f.rect(5, 6, 6, 6, '#6a6250').vline(4, 6, 11, '#b8c0c8').vline(11, 6, 11, '#b8c0c8').px(4, 12, '#8a929a').px(11, 12, '#8a929a');
  f.rect(6, 12, 4, 2, '#3a3a3a').hline(5, 10, 14, '#1e1e22');
  return finish(f, 'scp-073');
}

function scp076(): Pix {
  const f = new Pix('076');
  f.rect(5, 2, 6, 4, '#b07a52').hline(5, 10, 1, '#141010').vline(5, 2, 3, '#141010').vline(10, 2, 3, '#141010');
  f.px(6, 4, '#ff3a2a').px(9, 4, '#ff3a2a');
  f.rect(5, 6, 6, 5, '#b07a52').hline(5, 10, 9, '#3a2a1a').rect(6, 11, 4, 3, '#4a3a2a').hline(5, 10, 14, '#2a2020');
  f.vline(4, 6, 10, '#b07a52').vline(11, 6, 10, '#b07a52');
  f.line(3, 11, 1, 3, '#c8d0d8').line(12, 11, 14, 3, '#c8d0d8').px(1, 2, '#f0f4f8').px(14, 2, '#f0f4f8');
  return finish(f, 'scp-076');
}

function scp079(frame: number): Pix {
  const f = new Pix('079');
  f.rect(2, 2, 12, 9, '#cfc4a8').rect(3, 3, 10, 7, '#1a0a0a');
  f.hline(5, 10, 5, frame ? '#ff3a2a' : '#c02020').hline(6, 9, 7, '#ff6a5a');
  if (frame) f.px(4, 4, '#ff9a8a');
  f.rect(1, 11, 14, 3, '#b8ad92').speckle(2, 12, 12, 1, ['#8a8270'], 0.6);
  return finish(f, 'scp-079');
}

function scp239(): Pix {
  const f = new Pix('239');
  f.rect(5, 0, 6, 2, '#5a2a8a').rect(6, -1, 4, 1, '#5a2a8a').hline(3, 12, 2, '#5a2a8a').px(9, -1, '#5a2a8a');
  f.rect(6, 3, 4, 3, '#f0c8a8').px(7, 4, '#1a1214').px(9, 4, '#1a1214').vline(5, 3, 6, '#e8c04a').vline(10, 3, 6, '#e8c04a');
  f.rect(6, 6, 4, 5, '#7a3aa0').rect(5, 11, 6, 2, '#7a3aa0').hline(6, 9, 13, '#2a1a2a');
  f.px(11, 8, '#3ddc4a').px(12, 7, '#a0ffb0');
  return finish(f, 'scp-239');
}

function scp953(): Pix {
  const f = new Pix('953');
  f.ellipse(7, 10, 4.5, 2.8, '#e07a2e').disc(10.5, 7, 2.6, '#e07a2e');
  f.px(9, 4, '#e07a2e').px(12, 4, '#e07a2e').px(9, 5, '#f8d0b0').px(12, 5, '#f8d0b0');
  f.px(11, 7, '#ffe14a').px(13, 8, '#2a1a0a');
  for (let i = 0; i < 4; i++) f.line(3, 10, 0 + i, 4 + i * 2, i % 2 ? '#f0a060' : '#e07a2e');
  f.px(0, 4, '#ffffff').px(1, 6, '#ffffff');
  f.vline(5, 12, 13, '#b05a1e').vline(9, 12, 13, '#b05a1e');
  return finish(f, 'scp-953');
}

function scp1000(): Pix {
  const f = new Pix('1000');
  f.rect(5, 1, 6, 5, '#5a3a24').rect(4, 6, 8, 7, '#5a3a24').vline(3, 6, 12, '#4a2e1c').vline(12, 6, 12, '#4a2e1c');
  f.rect(6, 13, 2, 2, '#4a2e1c').rect(8, 13, 2, 2, '#4a2e1c');
  f.rect(6, 3, 4, 2, '#8a6a4a').px(6, 3, '#1a1010').px(9, 3, '#1a1010');
  f.speckle(3, 1, 10, 13, ['#6a4a30', '#3e2616'], 0.35);
  return finish(f, 'scp-1000');
}

function scp1609(): Pix {
  const f = new Pix('1609');
  const wood = '#9a6a3a', dark = '#6a4422';
  f.vline(4, 2, 13, wood).vline(10, 2, 7, wood).hline(4, 10, 3, dark).hline(4, 10, 5, dark);
  f.rect(4, 7, 8, 2, wood).hline(4, 11, 7, '#b8844a');
  f.vline(11, 9, 13, wood).vline(6, 9, 11, dark);
  f.line(12, 4, 13, 2, wood).line(13, 6, 15, 5, dark).px(14, 9, wood).px(1, 6, dark).line(1, 10, 2, 9, wood).px(7, 13, dark);
  return finish(f, 'scp-1609');
}

function scp2256(frame: number): Pix {
  const f = new Pix('2256');
  const c = frame ? '#d8d0ff70' : '#c8c0f058';
  f.rect(6, 0, 4, 3, c).rect(5, 3, 6, 5, c).vline(6, 8, 15, c).vline(9, 8, 15, c).line(5, 4, 2, 10, c).line(10, 4, 13, 10, c);
  f.px(7, 1, '#ffffffa0').px(8, 1, '#ffffffa0');
  return f;
}

function scp3125(frame: number): Pix {
  const f = new Pix('3125');
  const pts: Array<[number, number]> = [[8, 1], [14, 6], [12, 14], [4, 14], [2, 6]];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if ((i + j + frame) % 2 === 0) f.line(pts[i][0], pts[i][1], pts[j][0], pts[j][1], i % 2 ? '#ff00ff' : '#5ef0ff');
  f.speckle(2, 2, 12, 12, ['#ff00ff80', '#ffffff80'], 0.08);
  f.disc(8, 8, 1.4, '#ffffff');
  return f;
}

function scp3812(frame: number): Pix {
  const f = new Pix('3812');
  f.rect(6, 1, 4, 4, '#121014').rect(5, 5, 6, 7, '#121014').rect(6, 12, 4, 3, '#121014');
  f.px(7, 3, '#cc8a2e').px(9, 3, '#cc8a2e');
  const glyphs = frame ? [[2, 3], [13, 5], [3, 11], [14, 12]] : [[1, 7], [13, 2], [2, 13], [12, 9]];
  for (const [x, y] of glyphs) f.px(x, y, '#ffb347').px(x + 1, y, '#cc8a2e');
  return finish(f, 'scp-3812', false);
}

function scp2417(frame: number): Pix {
  const f = new Pix('2417');
  f.rect(3, 8, 10, 6, '#6a6270').hline(3, 12, 8, '#8a8290').ellipse(8, 8.5, 4, 1.6, '#8a1020');
  f.px(7, 8, frame ? '#ff3a4a' : '#c01828').px(9, 8, '#c01828');
  f.line(5, 11, 11, 11, '#e0b0ff').px(8, 12, '#e0b0ff');
  return finish(f, 'scp-2417');
}

// ---------------------------------------------------------------- template fallbacks
function genericHostile(): Pix {
  const f = new Pix('t-hostile');
  f.ellipse(8, 9, 5.5, 4.5, '#3a1e2a').ellipse(8, 8, 4, 3, '#5a2a3e');
  for (const [x, y] of [[3, 4], [13, 4], [2, 9], [14, 9], [5, 2], [11, 2]]) f.line(8, 8, x, y, '#2a1420');
  f.px(6, 8, '#ff3a2a').px(10, 8, '#ff3a2a').hline(6, 10, 11, '#f0f0f0');
  return finish(f, 't-hostile');
}

function genericHazard(frame: number): Pix {
  const f = new Pix('t-hazard');
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + frame * 0.2;
    f.line(8, 8, 8 + Math.round(Math.cos(a) * 7), 8 + Math.round(Math.sin(a) * 7), '#e8a33d80');
  }
  f.ellipse(8, 8, 5, 3.2, '#f0ece0').disc(8, 8, 2.2, '#3a7ab0').disc(8, 8, 1, '#0a0a0a');
  return f;
}

function realityChild(): Pix {
  const f = new Pix('t-reality');
  const rainbow = ['#ff6258', '#e8a33d', '#ffe14a', '#3ddc4a', '#4fd0e0', '#7a5ad0'];
  f.rect(6, 2, 4, 4, '#f0d0b0').rect(5, 6, 6, 6, '#ffffff').hline(6, 9, 12, '#ffffff');
  for (let y = 6; y < 12; y++) f.hline(5, 10, y, rainbow[y - 6]);
  f.px(7, 3, '#1a1214').px(9, 3, '#1a1214');
  f.ring(8, 8, 7.5, '#ffffff60');
  return finish(f, 't-reality');
}

function replicator(): Pix {
  const f = new Pix('t-replicator');
  for (const [x, y] of [[2, 8], [7, 8], [12, 8], [4.5, 4], [9.5, 4], [7, 0]]) f.rect(x, y + 2, 3, 3, '#c0d84a').px(x, y + 2, '#e8f8a0');
  return finish(f, 't-replicator');
}

function antimemetic(frame: number): Pix {
  const f = new Pix('t-antimeme');
  f.rect(6, 1, 4, 4, '#5ef0ff40').rect(5, 5, 6, 8, '#5ef0ff30');
  for (let y = 1; y < 14; y += 2) f.hline(4 + ((y + frame) % 3), 11 - ((y + frame) % 2), y, '#5ef0ff70');
  return f;
}

function pataphysicalT(): Pix {
  const f = new Pix('t-pata');
  const ink = '#cc8a2e';
  f.stamp(4, 1, ['.AAA.', 'A.A.A', 'AAAAA', '.A.A.', 'AAAAA', 'A...A', 'A.A.A', '.A.A.', 'AA.AA', 'A...A', 'A...A', 'AA.AA'], { A: ink });
  return finish(f, 't-pata');
}

function passiveObject(frame: number): Pix {
  const f = new Pix('t-passive');
  f.rect(4, 11, 8, 3, '#5a5f65').hline(4, 11, 11, '#7a8087');
  f.disc(8, 7, 3, frame ? '#b98ae8' : '#9a6fd0').px(7, 6, '#f0d9ff');
  return finish(f, 't-passive');
}

export const TEMPLATE_SPRITE: Record<string, string> = {
  'unobserved-stalker': 'scp:template:hostile', 'face-trigger': 'scp:template:hostile', 'adaptive-predator': 'scp:template:hostile',
  'plague-doctor': 'scp:template:hostile', corroder: 'scp:template:hostile', berserker: 'scp:template:hostile',
  'hostile-pursuer': 'scp:template:hostile', 'generic-hostile': 'scp:template:hostile', 'polymorph-predator': 'scp:template:hostile',
  'generic-hazard': 'scp:template:hazard', 'reality-child': 'scp:template:reality', replicator: 'scp:template:replicator',
  'antimeme-predator': 'scp:template:antimeme', 'antimeme-giant': 'scp:template:antimeme', pataphysical: 'scp:template:pataphysical',
  benevolent: 'scp:template:passive', 'deity-humanoid': 'scp:template:passive', 'friendly-humanoid': 'scp:template:passive',
  reflector: 'scp:template:passive', punisher: 'scp:template:passive', 'rogue-ai': 'scp:template:hazard', 'blood-channeler': 'scp:template:passive',
  passive: 'scp:template:passive', 'item-pickup': 'scp:template:passive', chronicle: 'scp:template:passive', location: 'scp:template:passive',
  restoration: 'scp:template:passive', 'thaumiel-harvest': 'scp:template:passive', 'afterlife-bridge': 'scp:template:passive',
  devourer: 'scp:template:hostile', 'narrative-chaos': 'scp:template:pataphysical', archon: 'scp:template:passive', refinery: 'scp:template:passive',
};

export function anomalySprites(): Sprite[] {
  const two = (fn: (f: number) => Pix) => [fn(0), fn(1)];
  return [
    sprite('scp:scp-173', 'anomalies', scp173(), 'SCP-173'),
    sprite('scp:scp-096', 'anomalies', two(scp096), 'SCP-096'),
    sprite('scp:scp-682', 'anomalies', scp682(), 'SCP-682'),
    sprite('scp:scp-049', 'anomalies', scp049(), 'SCP-049'),
    sprite('scp:scp-106', 'anomalies', two(scp106), 'SCP-106'),
    sprite('scp:scp-999', 'anomalies', two(scp999), 'SCP-999'),
    sprite('scp:scp-871', 'anomalies', scp871(), 'SCP-871'),
    sprite('scp:scp-343', 'anomalies', scp343(), 'SCP-343'),
    sprite('scp:scp-105', 'anomalies', scp105(), 'SCP-105'),
    sprite('scp:scp-073', 'anomalies', scp073(), 'SCP-073'),
    sprite('scp:scp-076', 'anomalies', scp076(), 'SCP-076-2'),
    sprite('scp:scp-079', 'anomalies', two(scp079), 'SCP-079'),
    sprite('scp:scp-239', 'anomalies', scp239(), 'SCP-239'),
    sprite('scp:scp-953', 'anomalies', scp953(), 'SCP-953'),
    sprite('scp:scp-1000', 'anomalies', scp1000(), 'SCP-1000'),
    sprite('scp:scp-1609', 'anomalies', scp1609(), 'SCP-1609'),
    sprite('scp:scp-2256', 'anomalies', two(scp2256), 'SCP-2256'),
    sprite('scp:scp-3125', 'anomalies', two(scp3125), 'SCP-3125'),
    sprite('scp:scp-3812', 'anomalies', two(scp3812), 'SCP-3812'),
    sprite('scp:scp-2417', 'anomalies', two(scp2417), 'SCP-2417'),
    sprite('scp:template:hostile', 'anomalies', genericHostile(), 'Template: hostile'),
    sprite('scp:template:hazard', 'anomalies', two(genericHazard), 'Template: hazard'),
    sprite('scp:template:reality', 'anomalies', realityChild(), 'Template: reality bender'),
    sprite('scp:template:replicator', 'anomalies', replicator(), 'Template: replicator'),
    sprite('scp:template:antimeme', 'anomalies', two(antimemetic), 'Template: antimeme'),
    sprite('scp:template:pataphysical', 'anomalies', pataphysicalT(), 'Template: pataphysical'),
    sprite('scp:template:passive', 'anomalies', two(passiveObject), 'Template: object'),
  ];
}
