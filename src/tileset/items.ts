/** Item icons (one per item id) and UI marker sprites. */
import { Pix, sprite, darken, lighten, type Sprite } from './pix.ts';

const OUTLINE = '#0b0e10';
type Draw = (p: Pix) => void;

function icon(key: string, draw: Draw): Pix {
  const f = new Pix(key);
  draw(f);
  f.outline(OUTLINE);
  return new Pix(`${key}:out`).ellipse(8, 13.5, 4.5, 1.2, '#00000040').over(f);
}

// ---------------------------------------------------------------- shape helpers
const pistol = (c: string): Draw => (p) => { p.rect(4, 6, 8, 3, c).rect(4, 9, 3, 4, darken(c, 0.15)).px(11, 6, lighten(c, 0.3)).px(7, 9, darken(c, 0.4)); };
const longGun = (c: string, stock: string, len = 12): Draw => (p) => {
  p.rect(2, 7, len, 2, c).rect(2, 9, 4, 3, stock).rect(8, 9, 2, 2, darken(c, 0.2)).px(2 + len - 1, 6, c);
};
const blade: Draw = (p) => { p.line(4, 12, 11, 5, '#d8dde2').line(5, 12, 12, 5, '#a8b0b8').rect(3, 12, 2, 2, '#3a2a1a').px(12, 4, '#ffffff'); };
const baton: Draw = (p) => { p.line(4, 12, 12, 4, '#2a2e33').line(5, 12, 13, 4, '#3a4046').rect(3, 12, 2, 2, '#1a1d20'); };
const garment = (c: string, accent?: string, long = false): Draw => (p) => {
  p.rect(5, 3, 6, long ? 10 : 8, c).rect(2, 3, 3, 4, c).rect(11, 3, 3, 4, c).hline(6, 9, 3, darken(c, 0.3));
  p.vline(8, 4, long ? 12 : 10, darken(c, 0.15));
  if (accent) p.rect(6, 6, 4, 2, accent);
};
const device = (body: string, screen: string, accent: string): Draw => (p) => {
  p.rect(4, 3, 8, 10, body).rect(5, 4, 6, 4, screen).hline(5, 10, 9, darken(body, 0.25)).px(6, 11, accent).px(9, 11, accent);
};
const vial = (liquid: string, cap = '#c0c6cc'): Draw => (p) => {
  p.rect(6, 2, 4, 2, cap).rect(6, 4, 4, 9, '#d8e6f0a0').rect(6, 7, 4, 6, liquid).px(6, 4, '#ffffffc0');
};
const syringe = (liquid: string): Draw => (p) => {
  p.line(3, 12, 5, 10, '#c0c6cc').rect(5, 6, 6, 4, '#e8f0f4').rect(6, 7, 4, 2, liquid).line(11, 7, 13, 5, '#8a929a').px(4, 11, '#ffffff');
  p.px(10, 10, '#8a929a').px(11, 11, '#8a929a');
};
const kit = (liquid: string, label: string): Draw => (p) => {
  p.rect(2, 7, 12, 6, '#e8e4dc').hline(2, 13, 7, '#ffffff').rect(3, 9, 3, 3, label);
  syringe(liquid)(p);
};
const inhaler = (c: string, mark?: string): Draw => (p) => {
  p.rect(5, 5, 6, 8, c).rect(6, 2, 4, 3, lighten(c, 0.3)).px(6, 6, lighten(c, 0.5)).hline(5, 10, 10, darken(c, 0.3));
  if (mark) { p.px(7, 8, mark).px(9, 8, mark).hline(7, 9, 9, mark); }
};
const card = (stripe: string, level: number): Draw => (p) => {
  p.rect(2, 5, 12, 7, '#e8eaec').rect(2, 5, 12, 2, stripe).rect(3, 8, 3, 3, '#c0c6cc');
  for (let i = 0; i < level; i++) p.px(8 + i, 10, '#1a1d20');
};
const folder = (c: string, stamp: string): Draw => (p) => { p.rect(2, 4, 12, 9, c).rect(2, 3, 5, 1, c).hline(2, 13, 4, lighten(c, 0.15)).rect(8, 7, 4, 2, stamp); };
const crate = (c: string): Draw => (p) => { p.rect(3, 5, 10, 8, c).frame(3, 5, 10, 8, darken(c, 0.3)).line(3, 5, 12, 12, darken(c, 0.2)); };
const digital = (draw: Draw): Draw => (p) => { p.rect(3, 3, 10, 10, '#0a2a33').frame(3, 3, 10, 10, '#5ef0ff'); draw(p); };

const AMNESTIC_COLOURS: Record<string, string> = {
  a: '#e0443a', b: '#e8742a', c: '#e8c43a', d: '#8a5a2a', e: '#9fe0a0', f: '#3fb0a0', g: '#9a5ad0', h: '#e07ab0', i: '#9aa3ab',
};
const KEYCARD: Record<string, [string, number]> = { 'keycard-l1': ['#f0f0f0', 1], 'keycard-l2': ['#3ddc4a', 2], 'keycard-l3': ['#e8c43a', 3], 'keycard-l4': ['#e0443a', 4] };

export const ITEM_DRAW: Record<string, Draw> = {
  pistol: pistol('#3a3f45'),
  rifle: longGun('#2a2e33', '#4a3a2a'),
  shotgun: longGun('#3a3f45', '#6a4a2a', 11),
  'combat-knife': blade,
  baton,
  'eigenweapon-prototype': (p) => { longGun('#d8dde2', '#5a5f65')(p); p.rect(6, 6, 4, 1, '#ff5555').px(13, 6, '#ffaaaa'); },
  'thaumic-focus': (p) => { p.line(4, 12, 11, 5, '#6a4a2a').disc(12, 4, 2, '#7a5ad0').px(12, 3, '#e0d0ff'); },
  'orange-jumpsuit': garment('#e8742a', '#1a1a1a'),
  'lab-coat': garment('#ecebe6', '#5a7fa0', true),
  'kevlar-vest': garment('#3a4a3a', '#2a3a2a'),
  'mtf-armor': garment('#2a2e33', '#4fd0e0'),
  'hazmat-suit': garment('#e8c43a', '#2a3a44', true),
  'bone-camouflage-suit': (p) => { garment('#d8d0c0')(p); p.speckle(2, 3, 12, 10, ['#b8b0a0', '#efe8d8'], 0.3); },
  'ward-robe': (p) => { garment('#3a2a5a', undefined, true)(p); p.px(8, 6, '#e0b0ff').px(7, 7, '#e0b0ff').px(9, 7, '#e0b0ff'); },
  'kant-counter': (p) => { device('#4a5a6a', '#1a2a1a', '#e8a33d')(p); p.line(6, 7, 9, 5, '#7bd88f'); },
  'eve-scanner': (p) => { device('#3a4a6a', '#0a1a3a', '#4f8fd0')(p); p.ring(8, 6, 2, '#4fa3ff'); },
  'akiva-counter': (p) => { device('#5a4a6a', '#1a0a2a', '#e0b0ff')(p); p.vline(8, 4, 7, '#ffd166').hline(7, 9, 5, '#ffd166'); },
  'scramble-goggles': (p) => { p.disc(5, 8, 2.6, '#2a3a44').disc(11, 8, 2.6, '#2a3a44').disc(5, 8, 1.4, '#4fd0e0').disc(11, 8, 1.4, '#4fd0e0').hline(7, 9, 8, '#1a1d20').hline(1, 2, 8, '#1a1d20').hline(14, 15, 8, '#1a1d20'); },
  'sra-portable': (p) => { p.rect(4, 3, 8, 10, '#4a5560').frame(4, 3, 8, 10, '#2b3137').disc(8, 8, 2.2, '#3fa0ff').px(8, 8, '#d0f0ff').rect(5, 1, 2, 2, '#2b3137').rect(9, 1, 2, 2, '#2b3137'); },
  'sra-buoy': (p) => { p.ellipse(8, 11, 5, 2.5, '#e8a33d').rect(6, 3, 4, 8, '#d8dde2').disc(8, 3, 1.5, '#3fa0ff'); },
  'everhart-resonator': (p) => { p.rect(5, 3, 6, 10, '#b87333'); for (let y = 4; y < 13; y += 2) p.hline(5, 10, y, '#e09a5a'); p.px(3, 4, '#9fd3ff').px(12, 6, '#9fd3ff').px(13, 5, '#ffffff'); },
  'temporal-sink': (p) => { p.hline(4, 11, 2, '#c9a24a').hline(4, 11, 13, '#c9a24a').line(5, 3, 10, 12, '#d8e6f0').line(10, 3, 5, 12, '#d8e6f0').disc(8, 5, 1.4, '#ffe14a').px(8, 10, '#ffe14a').px(8, 11, '#ffe14a'); },
  'mobile-amnestic-clinic': (p) => { p.rect(2, 4, 12, 9, '#e8e8e8').rect(6, 2, 4, 2, '#3a3f45').rect(7, 6, 2, 5, '#e0443a').rect(5, 8, 6, 1, '#e0443a'); },
  'keycard-l1': card(...KEYCARD['keycard-l1']),
  'keycard-l2': card(...KEYCARD['keycard-l2']),
  'keycard-l3': card(...KEYCARD['keycard-l3']),
  'keycard-l4': card(...KEYCARD['keycard-l4']),
  lockpick: (p) => { p.line(3, 12, 12, 3, '#c0c6cc').line(5, 12, 13, 5, '#9aa3ab').rect(2, 11, 3, 3, '#3a2a1a'); },
  'hacking-deck': (p) => { p.rect(2, 4, 12, 6, '#2a2e33').rect(3, 5, 10, 4, '#0a2a1a').hline(4, 9, 6, '#7bd88f').rect(1, 10, 14, 3, '#3a3f45'); },
  camera: (p) => { p.rect(2, 5, 12, 8, '#2a2e33').disc(8, 9, 2.6, '#5a6a7a').disc(8, 9, 1.4, '#1a1d20').rect(3, 3, 4, 2, '#2a2e33').px(12, 6, '#e0443a'); },
  phone: (p) => { p.rect(5, 2, 6, 12, '#1a1d20').rect(6, 3, 4, 9, '#3a6a9a').px(8, 13, '#5a5f65').px(7, 5, '#9fd3ff'); },
  notebook: (p) => { p.rect(4, 2, 8, 12, '#4a6a3a').vline(5, 2, 13, '#2a3a1a').hline(7, 10, 5, '#e8e2d0').hline(7, 10, 7, '#e8e2d0'); },
  flashlight: (p) => { p.rect(3, 7, 8, 3, '#3a3f45').rect(11, 6, 2, 5, '#5a5f65').px(13, 7, '#fff3b0').px(13, 8, '#fff3b0').px(14, 8, '#fff8d0'); },
  medkit: (p) => { p.rect(2, 4, 12, 9, '#c23a32').rect(6, 2, 4, 2, '#3a3f45').rect(7, 6, 2, 5, '#ffffff').rect(5, 8, 6, 1, '#ffffff'); },
  ration: (p) => { p.rect(3, 5, 10, 7, '#a08a5a').hline(3, 12, 5, '#c0aa7a').rect(5, 7, 6, 2, '#6a5a3a'); },
  'mnestic-w-kit': inhaler('#7fc0ff'),
  'mnestic-x-kit': inhaler('#3f8fe0'),
  'mnestic-y-kit': inhaler('#2a4ab0'),
  'mnestic-z-kit': inhaler('#2a1a3a', '#e8e8e8'),
  'anomalous-footage': (p) => { p.rect(2, 5, 12, 7, '#1a1a1e').rect(4, 7, 3, 3, '#e8e2d0').rect(9, 7, 3, 3, '#e8e2d0').px(5, 8, '#1a1a1e').px(10, 8, '#1a1a1e').rect(6, 11, 4, 1, '#e0443a'); },
  'raisa-dossier': folder('#c9a24a', '#c23a32'),
  'o5-dossier': folder('#1a1a1e', '#d8b25a'),
  'hair-sample': (p) => { vial('#d8e6f0a0')(p); p.line(7, 8, 9, 11, '#3b2a20').px(8, 9, '#5a3a20'); },
  'blood-vial': vial('#a0101c'),
  effigy: (p) => { p.disc(8, 4, 2, '#c8a878').rect(6, 6, 4, 5, '#c8a878').line(6, 7, 4, 9, '#c8a878').line(9, 7, 11, 9, '#c8a878').vline(6, 11, 13, '#c8a878').vline(9, 11, 13, '#c8a878').px(7, 4, '#3a2a1a').px(9, 4, '#3a2a1a').line(6, 8, 9, 8, '#c23a32'); },
  chalk: (p) => { p.line(4, 11, 11, 4, '#f4f4f0').line(5, 11, 12, 4, '#dcdcd6').px(4, 12, '#c0c0ba'); },
  salt: (p) => { p.rect(5, 4, 6, 9, '#e8f0f4').rect(5, 2, 6, 2, '#5a7fa0').speckle(6, 6, 4, 6, ['#ffffff', '#cfd8dc'], 0.5); },
  'scrap-metal': (p) => { p.line(3, 11, 9, 6, '#8a929a').line(6, 12, 12, 9, '#6a7076').rect(5, 6, 3, 2, '#9aa3ab').px(11, 5, '#b87333'); },
  electronics: (p) => { p.rect(3, 4, 10, 8, '#1f5a3a').rect(6, 6, 4, 4, '#1a1d20'); for (let x = 4; x < 13; x += 2) p.px(x, 4, '#d8b25a').px(x, 11, '#d8b25a'); },
  'flesh-sample': (p) => { p.ellipse(8, 9, 4.5, 3.2, '#c0505a').ellipse(7, 8, 2, 1.2, '#e07a84').px(10, 10, '#7a2030'); },
  'aic-subroutine': digital((p) => { p.hline(5, 9, 6, '#5ef0ff').hline(5, 10, 8, '#3fbfd0').hline(5, 8, 10, '#5ef0ff'); }),
  'aic-firewall': digital((p) => { p.rect(6, 5, 4, 4, '#5ef0ff').px(7, 9, '#5ef0ff').px(8, 10, '#5ef0ff').px(8, 9, '#5ef0ff'); }),
  'aic-scanner': digital((p) => { p.ellipse(8, 8, 3.5, 2, '#5ef0ff').disc(8, 8, 1, '#0a2a33'); }),
  'scp-006-water': vial('#6fd3ff'),
  'scp-500-pill': (p) => { p.rect(5, 4, 6, 9, '#f0f0f0a0').rect(5, 2, 6, 2, '#e0e0e0').ellipse(8, 9, 2.4, 1.4, '#e02a3a').px(7, 8, '#ff9aa0'); },
  'scp-140-chronicle': (p) => { p.rect(3, 3, 10, 10, '#7a1c1c').vline(4, 3, 12, '#4a0e0e').rect(6, 6, 5, 2, '#d8b25a').px(11, 12, '#a0101c'); },
  'scp-871-slice': (p) => { p.line(3, 12, 12, 12, '#c98a5a').line(3, 12, 12, 5, '#ffb3d9').rect(9, 6, 4, 6, '#c98a5a').vline(12, 5, 12, '#ffb3d9').px(11, 9, '#f0e0c8').px(10, 9, '#f0e0c8'); },
  'y-909': vial('#c0e83a', '#3a3f45'),
};
for (const [cls, colour] of Object.entries(AMNESTIC_COLOURS)) ITEM_DRAW[`amnestic-${cls}-kit`] = kit(colour, colour);

function pile(): Pix {
  const f = new Pix('pile');
  crate('#8a6a42')(f);
  f.rect(9, 3, 4, 3, '#c23a32').px(10, 4, '#ffffff').rect(3, 9, 5, 3, '#4a6a3a');
  f.outline(OUTLINE);
  return f;
}

// ---------------------------------------------------------------- UI markers
function corners(c: string, key: string): Pix {
  const s = new Pix(key);
  for (const [x, y, dx, dy] of [[0, 0, 1, 1], [15, 0, -1, 1], [0, 15, 1, -1], [15, 15, -1, -1]]) {
    s.px(x, y, c).px(x + dx, y, c).px(x + 2 * dx, y, c).px(x, y + dy, c).px(x, y + 2 * dy, c);
  }
  return s;
}

function uiSprites(): Sprite[] {
  const lock = new Pix('lock').rect(11, 10, 5, 5, '#d9a441').ring(13.5, 10, 2.2, '#d9a441').px(13, 12, '#1a1a1a');
  const alert = new Pix('alert').rect(12, 0, 4, 7, '#ff6258').vline(13, 1, 3, '#ffffff').px(13, 5, '#ffffff').vline(14, 1, 3, '#ffffff').px(14, 5, '#ffffff');
  const target = new Pix('target').ring(8, 8, 7.5, '#4fd0e0').hline(0, 3, 8, '#4fd0e0').hline(12, 15, 8, '#4fd0e0').vline(8, 0, 3, '#4fd0e0').vline(8, 12, 15, '#4fd0e0');
  const pip = new Pix('pip').rect(0, 0, 3, 3, '#ffffff');
  return [
    sprite('ui:player', 'ui', corners('#e8a33d', 'player'), 'Player marker'),
    sprite('ui:hostile', 'ui', corners('#ff6258', 'hostile'), 'Hostile marker'),
    sprite('ui:target', 'ui', target, 'Target reticle'),
    sprite('ui:contained', 'ui', lock, 'Contained'),
    sprite('ui:breach', 'ui', alert, 'Breached / loose'),
    sprite('ui:pip', 'ui', pip, 'Threat-type pip (tinted at draw time)'),
  ];
}

export function itemSprites(): Sprite[] {
  const out: Sprite[] = Object.entries(ITEM_DRAW).map(([id, draw]) => sprite(`item:${id}`, 'items', icon(id, draw), id));
  out.push(sprite('item:pile', 'items', pile(), 'Item pile'));
  return [...out, ...uiSprites()];
}
