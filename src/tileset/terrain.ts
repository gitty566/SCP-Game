/**
 * Terrain sprites: every tile glyph in src/core/grid.ts, in four district
 * themes. Walls are 16-way autotiles (one per neighbour mask), floors have two
 * variants, and live tiles animate.
 */
import { Pix, sprite, darken, lighten, mix, type Sprite } from './pix.ts';

export const THEMES = ['facility', 'town', 'realm', 'region'] as const;
export type Theme = (typeof THEMES)[number];

/** Wall-neighbour mask bits: a neighbour in that direction is also wall. */
export const N = 1, E = 2, S = 4, W = 8;

interface ThemePal {
  top: string; topLight: string; face: string; faceDark: string; edge: string; seam: string;
  floor: string; floorLine: string; floorSpeck: string[];
  door: string; doorDark: string; doorStyle: 'steel' | 'wood' | 'arch';
  growth: string; tuft: string; street: string; streetSpeck: string[];
  canopy: string; canopyDark: string; trunk: string; stars: boolean;
  wallStyle: 'panel' | 'brick' | 'rock' | 'block';
}

export const THEME_PAL: Record<Theme, ThemePal> = {
  facility: {
    top: '#59636d', topLight: '#727e8a', face: '#3d454d', faceDark: '#2b3137', edge: '#171b1f', seam: '#4b545d',
    floor: '#21272c', floorLine: '#191e22', floorSpeck: ['#272e34', '#1d2328'],
    door: '#6b7680', doorDark: '#454e57', doorStyle: 'steel',
    growth: '#2e4a2a', tuft: '#4a7a3a', street: '#2a2c30', streetSpeck: ['#323439', '#26282b'],
    canopy: '#2f5d34', canopyDark: '#1f3f24', trunk: '#5a3d26', stars: false, wallStyle: 'panel',
  },
  town: {
    top: '#8a5a44', topLight: '#a46d52', face: '#6a4232', faceDark: '#4c2f24', edge: '#24150f', seam: '#5a3a2c',
    floor: '#3d3a34', floorLine: '#312e29', floorSpeck: ['#46423b', '#36332e'],
    door: '#8a5a32', doorDark: '#5e3c20', doorStyle: 'wood',
    growth: '#2f5a2c', tuft: '#4f8f3f', street: '#2b2c2f', streetSpeck: ['#35373b', '#27282b', '#3b3d41'],
    canopy: '#33703a', canopyDark: '#214d27', trunk: '#5e4128', stars: false, wallStyle: 'brick',
  },
  realm: {
    top: '#4a3f57', topLight: '#62537a', face: '#2f2838', faceDark: '#221c29', edge: '#0f0b14', seam: '#3d3448',
    floor: '#1c1822', floorLine: '#16131b', floorSpeck: ['#272030', '#2e2538', '#191520'],
    door: '#3a2f47', doorDark: '#0f0b14', doorStyle: 'arch',
    growth: '#3a2849', tuft: '#9a6fd0', street: '#26222c', streetSpeck: ['#2f2a36', '#221e28'],
    canopy: '#2a4a42', canopyDark: '#172824', trunk: '#3a2a3f', stars: true, wallStyle: 'rock',
  },
  region: {
    top: '#6a6560', topLight: '#837d76', face: '#48443f', faceDark: '#36332f', edge: '#1b1917', seam: '#57534e',
    floor: '#2c3527', floorLine: '#262e22', floorSpeck: ['#36402f', '#3b4732', '#283023'],
    door: '#7a5232', doorDark: '#52361f', doorStyle: 'wood',
    growth: '#33612e', tuft: '#5a9a48', street: '#2c2d30', streetSpeck: ['#36383c', '#28292c', '#3c3e42'],
    canopy: '#2f6a36', canopyDark: '#1d4a23', trunk: '#5a3d26', stars: false, wallStyle: 'block',
  },
};

// ------------------------------------------------------------------ ground
function floor(t: Theme, variant: number): Pix {
  const p = THEME_PAL[t];
  const s = new Pix(`floor:${t}:${variant}`).fill(p.floor);
  switch (t) {
    case 'facility':
      s.hline(0, 15, 0, p.floorLine).hline(0, 15, 8, p.floorLine).vline(0, 0, 15, p.floorLine).vline(8, 0, 15, p.floorLine);
      s.speckle(1, 1, 15, 15, p.floorSpeck, 0.08);
      if (variant) s.line(10, 3, 13, 6, darken(p.floor, 0.25)).px(14, 6, darken(p.floor, 0.25));
      break;
    case 'town':
      s.hline(0, 15, 0, p.floorLine).hline(0, 15, 8, p.floorLine).vline(0, 1, 7, p.floorLine).vline(10, 1, 7, p.floorLine).vline(5, 9, 15, p.floorLine);
      s.speckle(1, 1, 15, 15, p.floorSpeck, 0.1);
      if (variant) s.rect(11, 10, 3, 2, darken(p.floor, 0.2));
      break;
    case 'realm':
      s.speckle(0, 0, 16, 16, p.floorSpeck, 0.22);
      s.px(3, 4, lighten(p.floor, 0.12)).px(11, 10, lighten(p.floor, 0.12));
      if (variant) s.px(7, 12, '#5a3f78').px(8, 12, '#3d2b54');
      break;
    case 'region':
      s.speckle(0, 0, 16, 16, p.floorSpeck, 0.25);
      if (variant) s.px(4, 9, '#5a8a48').px(4, 8, '#4a7a3a').px(11, 4, '#5a8a48');
      break;
  }
  return s;
}

function wall(t: Theme, mask: number): Pix {
  const p = THEME_PAL[t];
  if (mask === (N | E | S | W)) {
    // Solid mass between rooms: a dark fill so only exposed walls read as walls.
    const fill = mix(p.top, p.edge, 0.68);
    return new Pix(`wall:${t}:${mask}`).fill(fill).speckle(0, 0, 16, 16, [mix(fill, p.seam, 0.5), darken(fill, 0.2)], 0.08);
  }
  const s = new Pix(`wall:${t}:${mask}`).fill(p.top);
  // surface pattern
  switch (p.wallStyle) {
    case 'panel':
      s.vline(7, 0, 15, p.seam).hline(0, 15, 7, p.seam);
      for (const [x, y] of [[2, 2], [12, 2], [2, 12], [12, 12]]) s.px(x, y, p.topLight);
      break;
    case 'brick':
      for (let y = 0; y < 16; y += 4) {
        s.hline(0, 15, y + 3, p.seam);
        const off = (y / 4) % 2 ? 4 : 0;
        for (let x = off; x < 16; x += 8) s.vline(x, y, y + 2, p.seam);
      }
      s.speckle(0, 0, 16, 16, [p.topLight], 0.05);
      break;
    case 'rock':
      s.speckle(0, 0, 16, 16, [p.topLight, p.seam, darken(p.top, 0.15)], 0.3);
      s.line(3, 5, 6, 7, p.seam).line(10, 9, 13, 11, p.seam);
      break;
    case 'block':
      s.hline(0, 15, 7, p.seam).vline(5, 0, 6, p.seam).vline(11, 8, 15, p.seam);
      s.speckle(0, 0, 16, 16, [p.topLight, p.seam], 0.06);
      break;
  }
  if (!(mask & N)) s.hline(0, 15, 0, p.topLight);
  if (!(mask & S)) {
    s.hline(0, 15, 10, p.edge);
    s.rect(0, 11, 16, 4, p.face);
    if (p.wallStyle === 'panel') for (let x = 1; x < 16; x += 4) s.vline(x, 11, 14, p.faceDark);
    if (p.wallStyle === 'brick') { s.hline(0, 15, 13, p.faceDark); s.vline(4, 11, 12, p.faceDark).vline(12, 11, 12, p.faceDark).vline(8, 14, 14, p.faceDark); }
    if (p.wallStyle === 'rock') s.speckle(0, 11, 16, 4, [p.faceDark, p.top], 0.25);
    if (p.wallStyle === 'block') s.vline(6, 11, 14, p.faceDark);
    s.hline(0, 15, 15, p.faceDark);
  }
  if (!(mask & W)) s.vline(0, 0, 15, p.edge);
  if (!(mask & E)) s.vline(15, 0, 15, p.edge);
  return s;
}

function street(t: Theme): Pix {
  const p = THEME_PAL[t];
  return new Pix(`street:${t}`).fill(p.street).speckle(0, 0, 16, 16, p.streetSpeck, 0.18);
}

function growth(t: Theme): Pix {
  const p = THEME_PAL[t];
  const s = new Pix(`growth:${t}`).fill(p.growth).speckle(0, 0, 16, 16, [darken(p.growth, 0.2), lighten(p.growth, 0.1)], 0.25);
  for (const [x, y] of [[2, 3], [9, 2], [5, 9], [12, 8], [3, 13], [10, 13]]) {
    s.px(x, y, p.tuft).px(x - 1, y + 1, p.tuft).px(x + 1, y + 1, p.tuft).px(x, y + 1, darken(p.tuft, 0.2));
  }
  if (t === 'realm') for (const [x, y] of [[13, 3], [6, 5]]) s.px(x, y, '#d9b8ff').px(x, y + 1, '#c9a0f0');
  return s;
}

function voidTile(t: Theme): Pix {
  const s = new Pix(`void:${t}`).fill('#030305');
  if (THEME_PAL[t].stars) s.speckle(0, 0, 16, 16, ['#5a4f78', '#8a7fb0', '#33304a'], 0.04);
  return s;
}

function water(frame: number): Pix {
  const s = new Pix(`water:${frame}`).fill('#1d4a82');
  s.speckle(0, 0, 16, 16, ['#22558f', '#1a4478'], 0.2);
  for (let y = 2; y < 16; y += 5) {
    const off = (y + frame * 3) % 8;
    s.hline(off, off + 3, y, '#3f7fc9').px(off + 4, y + 1, '#2e66a8');
    s.hline((off + 9) % 16, ((off + 9) % 16) + 2, y + 2, '#3a75ba');
  }
  return s;
}

function rubble(): Pix {
  const s = new Pix('rubble').fill('#2f2b27').speckle(0, 0, 16, 16, ['#3a3530', '#26231f'], 0.3);
  for (const [x, y, r] of [[4, 5, 2.2], [11, 4, 1.6], [7, 11, 2.6], [13, 12, 1.4], [2, 12, 1.2]] as const) {
    s.disc(x, y, r, '#6a645c').px(x - 1, y - 1, '#8a837a').px(x + 1, y + 1, '#4a453f');
  }
  return s;
}

function crater(frame: number): Pix {
  const s = new Pix('crater').fill('#2a1a14').speckle(0, 0, 16, 16, ['#3a241a', '#1e120d', '#4a2e1f'], 0.35);
  s.ellipse(8, 8, 5.5, 4.5, '#140b08').ellipse(8, 8, 3, 2.2, '#0a0605');
  const embers = frame ? [[3, 3], [12, 11], [9, 2]] : [[5, 12], [13, 4], [2, 9]];
  for (const [x, y] of embers) s.px(x, y, '#ff7a3a').px(x + 1, y, '#c2441f');
  return s;
}

function decon(frame: number): Pix {
  const s = new Pix('decon').fill('#18232b');
  for (let i = 1; i < 16; i += 3) { s.hline(0, 15, i, '#2a3c4a'); s.vline(i, 0, 15, '#2a3c4a'); }
  for (const [x, y] of [[1, 1], [14, 1], [1, 14], [14, 14]]) s.px(x, y, '#4fa3d1');
  if (frame) s.dither(2, 2, 12, 12, '#7fd0ff33', 0);
  return s;
}

// ------------------------------------------------------------------ objects (drawn over the theme floor)
function door(t: Theme): Pix {
  const p = THEME_PAL[t];
  const s = new Pix(`door:${t}`);
  if (p.doorStyle === 'arch') {
    s.rect(2, 1, 12, 15, '#2a2236').ellipse(8, 6, 5, 5, '#2a2236');
    s.rect(4, 4, 8, 12, p.doorDark).ellipse(8, 6, 3.6, 3.6, p.doorDark);
    s.frame(2, 6, 12, 10, darken('#2a2236', 0.3)).px(8, 1, '#9a6fd0');
    return s;
  }
  s.rect(1, 0, 14, 16, p.doorDark);
  s.rect(2, 1, 12, 15, p.door);
  if (p.doorStyle === 'steel') {
    s.rect(4, 3, 8, 2, '#9fd3e0').rect(4, 3, 8, 1, '#cfeff5');
    s.hline(2, 13, 7, p.doorDark).hline(2, 13, 12, p.doorDark);
    s.rect(11, 9, 2, 1, '#e8a33d');
  } else {
    for (let x = 4; x < 14; x += 3) s.vline(x, 1, 15, darken(p.door, 0.2));
    s.hline(2, 13, 4, darken(p.door, 0.25)).hline(2, 13, 12, darken(p.door, 0.25));
    s.px(11, 9, '#d8b25a').px(11, 10, '#a8822a');
  }
  return s;
}

function hazard(s: Pix, x: number, y: number, w: number, h: number, shift = 0): void {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) s.px(i, j, ((i + j + shift) >> 1) % 2 ? '#e8b33d' : '#1a1a1a');
}

function sealOpen(): Pix {
  const s = new Pix('seal-open');
  s.rect(0, 0, 3, 16, '#4b545d').rect(13, 0, 3, 16, '#4b545d');
  hazard(s, 0, 0, 2, 16);
  hazard(s, 14, 0, 2, 16, 1);
  s.vline(2, 0, 15, '#2b3137').vline(13, 0, 15, '#2b3137');
  s.hline(3, 12, 0, '#2b3137').hline(3, 12, 15, '#2b3137');
  s.px(1, 1, '#6fcf8f').px(14, 1, '#6fcf8f');
  return s;
}

function sealClosed(frame: number): Pix {
  const s = new Pix('seal-closed').fill('#5d6872');
  s.frame(0, 0, 16, 16, '#2b3137').vline(7, 1, 14, '#3d454d').vline(8, 1, 14, '#717c87');
  hazard(s, 1, 6, 14, 4);
  s.rect(6, 1, 4, 2, frame ? '#ff6258' : '#7a2420');
  s.px(3, 12, '#2b3137').px(12, 12, '#2b3137').px(3, 3, '#2b3137').px(12, 3, '#2b3137');
  return s;
}

function containmentDoor(frame: number): Pix {
  const s = new Pix('containment-door');
  s.rect(0, 0, 16, 16, '#2b3137').rect(1, 1, 14, 15, '#4f5a63');
  s.vline(7, 1, 15, '#3a434b').vline(8, 1, 15, '#69757f');
  s.rect(1, 3, 14, 2, '#d9a441').hline(1, 14, 4, '#a87a24');
  s.rect(11, 8, 3, 4, '#1a1d20').px(12, 9, frame ? '#ff6258' : '#6fcf8f').px(12, 10, '#e0e0e0');
  s.px(3, 13, '#2b3137').px(5, 13, '#2b3137');
  return s;
}

function exitTile(): Pix {
  const s = new Pix('exit');
  for (let i = 0; i < 5; i++) s.rect(2 + i, 6 + i * 2, 12 - i * 2, 2, i % 2 ? '#3a4249' : '#4b545d');
  s.rect(2, 6, 12, 1, '#727e8a');
  s.rect(3, 1, 10, 4, '#1f6b3a').frame(3, 1, 10, 4, '#0f3a20');
  s.hline(5, 9, 3, '#e8ffe8').px(9, 2, '#e8ffe8').px(9, 4, '#e8ffe8').px(10, 3, '#e8ffe8');
  return s;
}

function wayGate(frame: number): Pix {
  const s = new Pix(`way:${frame}`);
  s.disc(8, 8, 7, '#1a0d2a').disc(8, 8, 5.5, '#2a1640').disc(8, 8, 3, '#3d1f5c');
  s.ring(8, 8, 7.5, '#c77dff', 1.2).ring(8, 8, 5, '#7a4ab0');
  const pts = [[8, 1], [14, 8], [8, 15], [2, 8], [3, 3], [13, 13], [13, 3], [3, 13]];
  for (let i = 0; i < pts.length; i++) if ((i + frame) % 3 === 0) s.px(pts[i][0], pts[i][1], '#f0d9ff');
  s.px(7 + (frame % 2), 7, '#e6c8ff').px(8, 9 - (frame % 2), '#b98ae8');
  return s;
}

function terminal(frame: number): Pix {
  const s = new Pix('terminal');
  s.rect(1, 10, 14, 5, '#3a4249').hline(1, 14, 10, '#4f5a63').hline(1, 14, 14, '#2b3137');
  s.rect(3, 11, 10, 2, '#262b30').speckle(3, 11, 10, 2, ['#4b545d'], 0.4);
  s.rect(2, 1, 12, 9, '#1a1d20').rect(3, 2, 10, 7, '#0f2a1c');
  s.hline(4, 9, 3, '#7bd88f').hline(4, 11, 5, '#4f9f63').hline(4, 7, 7, '#7bd88f');
  if (frame) s.rect(8, 7, 2, 1, '#c8ffd6');
  return s;
}

function warhead(frame: number): Pix {
  const s = new Pix('warhead');
  s.rect(3, 13, 10, 3, '#3a3f45').hline(3, 12, 13, '#55606a');
  s.rect(5, 4, 6, 9, '#d8dde2').vline(5, 4, 12, '#aab3bb').vline(10, 4, 12, '#eef2f5');
  s.rect(6, 1, 4, 3, '#c9cfd5').px(7, 0, '#c9cfd5').px(8, 0, '#c9cfd5');
  s.hline(5, 10, 5, '#c23a32');
  s.disc(8, 9, 2.2, '#f0c419').px(8, 9, '#1a1a1a').px(7, 8, '#1a1a1a').px(9, 8, '#1a1a1a').px(8, 10, '#1a1a1a');
  s.px(8, 0, frame ? '#ff6258' : '#7a2420');
  return s;
}

function counter(): Pix {
  const s = new Pix('counter');
  s.rect(0, 5, 16, 8, '#8a6a3a').hline(0, 15, 5, '#b08a4a').hline(0, 15, 12, '#5e4626');
  s.rect(10, 2, 5, 4, '#3a4249').rect(11, 3, 3, 1, '#7bd88f');
  s.disc(4, 8, 1.4, '#f0c94a').px(4, 8, '#b8901a');
  s.rect(6, 7, 3, 2, '#e8e2d0');
  return s;
}

function table(): Pix {
  const s = new Pix('table');
  s.rect(1, 4, 14, 9, '#7a5232').frame(1, 4, 14, 9, '#5a3a20').hline(2, 13, 5, '#956a42');
  s.disc(5, 8, 2, '#e8e2d0').disc(5, 8, 1, '#c9542e');
  s.rect(10, 6, 2, 3, '#cfe3ef').px(10, 6, '#ffffff');
  s.px(3, 13, '#3a2614').px(12, 13, '#3a2614');
  return s;
}

function desk(): Pix {
  const s = new Pix('desk');
  s.rect(0, 6, 16, 8, '#6a5a4a').hline(0, 15, 6, '#857262').hline(0, 15, 13, '#4a3e33');
  s.rect(2, 7, 4, 5, '#ece6d6').hline(3, 4, 8, '#9a9488').hline(3, 4, 10, '#9a9488');
  s.rect(9, 2, 5, 4, '#1a1d20').rect(10, 3, 3, 2, '#3a6a8a').rect(11, 6, 1, 1, '#1a1d20');
  s.px(14, 9, '#e8a33d').px(13, 10, '#5a4a3a');
  return s;
}

function altar(frame: number): Pix {
  const s = new Pix('altar');
  s.rect(2, 7, 12, 7, '#8a8290').hline(2, 13, 7, '#a69eac').hline(2, 13, 13, '#5f5866');
  s.rect(2, 9, 12, 2, '#8a2430');
  for (const x of [4, 11]) {
    s.vline(x, 4, 6, '#efe6d0');
    s.px(x, 3, frame ? '#ffd166' : '#ff9f3a').px(x, 2, frame ? '#ff9f3a' : '#ffd166');
  }
  s.px(8, 8, '#e0b0ff');
  return s;
}

function refinery(frame: number): Pix {
  const s = new Pix('refinery');
  s.rect(0, 3, 16, 12, '#6e747b').frame(0, 3, 16, 12, '#3a3f45');
  s.rect(1, 6, 4, 8, '#2b3137').rect(11, 6, 4, 8, '#2b3137');
  s.hline(1, 4, 5, '#c0c0c0').hline(11, 14, 5, '#c0c0c0');
  s.disc(8, 8, 3.2, '#c9a24a').disc(8, 8, 1.6, '#8a6a22');
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + (frame ? Math.PI / 8 : 0);
    s.px(8 + Math.round(Math.cos(a) * 3.6), 8 + Math.round(Math.sin(a) * 3.6), '#e8c86a');
  }
  s.disc(8, 1.5, 1.6, '#d8dde2').line(8, 1, 8 + (frame ? 1 : -1), 0, '#c23a32');
  return s;
}

function spring(frame: number): Pix {
  const s = new Pix('spring');
  s.disc(8, 8.5, 7, '#7a7f86').disc(8, 8.5, 5.5, '#565b61').disc(8, 8.5, 4.6, '#3f8fd0').disc(8, 8.5, 3, '#5fb0e8');
  s.px(frame ? 6 : 9, frame ? 7 : 9, '#e8f8ff').px(frame ? 10 : 7, frame ? 10 : 7, '#bfe6ff');
  return s;
}

function workbench(): Pix {
  const s = new Pix('workbench');
  s.rect(0, 6, 16, 7, '#8a6a42').hline(0, 15, 6, '#a6845a').hline(0, 15, 12, '#5e4626');
  s.line(2, 8, 6, 8, '#9aa3ab').rect(6, 7, 2, 3, '#5a5f65');
  s.line(10, 7, 13, 10, '#c0c6cc').px(13, 11, '#c0c6cc').px(10, 6, '#c0c6cc');
  s.px(4, 11, '#e8a33d').px(5, 11, '#e8a33d');
  return s;
}

function tree(t: Theme): Pix {
  const p = THEME_PAL[t];
  const s = new Pix(`tree:${t}`).shadow(8, 14.5, 5, 1.6);
  s.rect(7, 10, 2, 5, p.trunk).px(7, 14, darken(p.trunk, 0.3));
  if (t === 'realm') {
    s.line(8, 10, 4, 4, p.trunk).line(8, 10, 12, 3, p.trunk).line(6, 7, 3, 7, p.trunk);
    s.disc(4, 4, 2.5, p.canopy).disc(12, 3, 2.5, p.canopy).disc(8, 6, 3, p.canopyDark);
    s.px(12, 2, '#9fe0c9').px(4, 3, '#9fe0c9');
  } else {
    s.disc(8, 6.5, 6, p.canopyDark).disc(7.5, 6, 5, p.canopy).disc(6, 4.5, 2.4, lighten(p.canopy, 0.15));
    s.speckle(2, 1, 12, 10, [p.canopyDark], 0.08);
  }
  return s;
}

function shelves(): Pix {
  const s = new Pix('shelves').fill('#3e2a18');
  s.frame(0, 0, 16, 16, '#2a1c10');
  const spines = ['#8a2430', '#2f5a8a', '#c9a24a', '#3f7a4a', '#6a3f8a', '#b8b0a0', '#a0522d'];
  for (const y of [1, 6, 11]) {
    s.hline(1, 14, y + 4, '#5e4128');
    let x = 1;
    while (x < 15) {
      const w = s.rng.int(1, 2);
      const h = s.rng.int(3, 4);
      s.rect(x, y + 4 - h, w, h, s.rng.pick(spines));
      x += w + (s.rng.chance(0.2) ? 1 : 0);
    }
  }
  return s;
}

function server(frame: number): Pix {
  const s = new Pix('server').fill('#15181b');
  s.frame(0, 0, 16, 16, '#2b3137');
  for (let y = 2; y < 15; y += 3) {
    s.hline(2, 13, y + 1, '#262b30').hline(2, 13, y, '#1d2226');
    const on = ['#4fd0a0', '#4fd0a0', '#e8a33d', '#2b3137'];
    for (let i = 0; i < 4; i++) s.px(10 + i, y, on[(i + y + frame) % 4]);
  }
  return s;
}

/** Ground tiles fill the cell; object tiles are drawn over the theme floor. */
export const GROUND_TILES = new Set(['#', '.', ':', '"', ' ', '~', ',', '*', 'D']);

export const TILE_NAMES: Record<string, string> = {
  '#': 'wall', '.': 'floor', '+': 'door', '=': 'seal-open', X: 'seal-closed', c: 'containment-door', D: 'decon',
  '>': 'exit', O: 'way', T: 'terminal', N: 'warhead', '~': 'water', '"': 'growth', ',': 'rubble', '*': 'crater',
  ':': 'street', $: 'counter', '%': 'table', '&': 'desk', '^': 'altar', R: 'refinery', '0': 'spring', W: 'workbench',
  Y: 'tree', '[': 'shelves', H: 'server', ' ': 'void',
};
export const THEMED = new Set(['wall', 'floor', 'door', 'growth', 'street', 'tree', 'void']);

export function terrainSprites(): Sprite[] {
  const out: Sprite[] = [];
  for (const t of THEMES) {
    for (let mask = 0; mask < 16; mask++) out.push(sprite(`tile:${t}:wall:${mask}`, 'terrain', wall(t, mask), `${t} wall (mask ${mask})`));
    out.push(sprite(`tile:${t}:floor:0`, 'terrain', floor(t, 0), `${t} floor`));
    out.push(sprite(`tile:${t}:floor:1`, 'terrain', floor(t, 1), `${t} floor (variant)`));
    out.push(sprite(`tile:${t}:door`, 'terrain', door(t), `${t} door`));
    out.push(sprite(`tile:${t}:growth`, 'terrain', growth(t), `${t} growth`));
    out.push(sprite(`tile:${t}:street`, 'terrain', street(t), `${t} street`));
    out.push(sprite(`tile:${t}:tree`, 'terrain', tree(t), `${t} tree`));
    out.push(sprite(`tile:${t}:void`, 'terrain', voidTile(t), `${t} void`));
  }
  out.push(sprite('tile:seal-open', 'terrain', sealOpen(), 'Seal door (open)'));
  out.push(sprite('tile:seal-closed', 'terrain', [sealClosed(0), sealClosed(1)], 'Sealed blast door'));
  out.push(sprite('tile:containment-door', 'terrain', [containmentDoor(0), containmentDoor(1)], 'Containment door'));
  out.push(sprite('tile:decon', 'terrain', [decon(0), decon(1)], 'Decontamination floor'));
  out.push(sprite('tile:exit', 'terrain', exitTile(), 'Exit'));
  out.push(sprite('tile:way', 'terrain', [wayGate(0), wayGate(1), wayGate(2)], 'Way gate'));
  out.push(sprite('tile:terminal', 'terrain', [terminal(0), terminal(1)], 'Terminal'));
  out.push(sprite('tile:warhead', 'terrain', [warhead(0), warhead(1)], 'Nuclear warhead'));
  out.push(sprite('tile:water', 'terrain', [water(0), water(1)], 'Water'));
  out.push(sprite('tile:rubble', 'terrain', rubble(), 'Rubble'));
  out.push(sprite('tile:crater', 'terrain', [crater(0), crater(1)], 'Crater'));
  out.push(sprite('tile:counter', 'terrain', counter(), 'Counter'));
  out.push(sprite('tile:table', 'terrain', table(), 'Table'));
  out.push(sprite('tile:desk', 'terrain', desk(), 'Desk'));
  out.push(sprite('tile:altar', 'terrain', [altar(0), altar(1)], 'Altar'));
  out.push(sprite('tile:refinery', 'terrain', [refinery(0), refinery(1)], 'SCP-914'));
  out.push(sprite('tile:spring', 'terrain', [spring(0), spring(1)], 'Spring'));
  out.push(sprite('tile:workbench', 'terrain', workbench(), 'Workbench'));
  out.push(sprite('tile:shelves', 'terrain', shelves(), 'Shelves'));
  out.push(sprite('tile:server', 'terrain', [server(0), server(1)], 'Server rack'));
  return out;
}
