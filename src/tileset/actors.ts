/**
 * Character sprites: a shared 16×16 humanoid built from a species body
 * (skin, hair, ears, tails, wings, holograms) and an outfit (uniforms,
 * armour, robes, helmets, masks). All 10 species × 32 outfits are
 * generated, plus the non-humanoid NPCs and corpses.
 */
import { Pix, sprite, darken, type Sprite } from './pix.ts';

const OUTLINE = '#0b0e10';

export interface SpeciesLook { skin: string; hair: string; kind: 'human' | 'rat' | 'hologram' | 'saint' }

export const SPECIES_LOOK: Record<string, SpeciesLook> = {
  human: { skin: '#d1a07c', hair: '#3b2a20', kind: 'human' },
  tuatha: { skin: '#ecdccb', hair: '#5fd3b0', kind: 'human' },
  fae: { skin: '#d9c6f5', hair: '#f2c4ff', kind: 'human' },
  daevite: { skin: '#b8684e', hair: '#1c1412', kind: 'human' },
  'rattus-abissos': { skin: '#8f847c', hair: '#6a605a', kind: 'rat' },
  mekhanite: { skin: '#c9967a', hair: '#2a2a2a', kind: 'human' },
  sarkic: { skin: '#d8a08a', hair: '#4a1f1f', kind: 'human' },
  aic: { skin: '#5ef0ff', hair: '#5ef0ff', kind: 'hologram' },
  saint: { skin: '#ffd76e', hair: '#ffd76e', kind: 'saint' },
  yokai: { skin: '#e8c8a8', hair: '#e07a2e', kind: 'human' },
};

export interface Outfit {
  label: string;
  torso: string;
  sleeves?: string;
  pants: string;
  shoes?: string;
  coat?: string;
  hood?: string;
  helmet?: string;
  visor?: string;
  cap?: string;
  full?: string;
  hideEyes?: boolean;
  extra?: (p: Pix) => void;
}

const gun = (p: Pix) => { p.line(3, 11, 6, 8, '#1a1d20').px(3, 12, '#1a1d20'); };
const rifle = (p: Pix) => { p.line(2, 12, 7, 7, '#15181b').px(7, 6, '#15181b').px(3, 12, '#3a3f45'); };
const badge = (c: string) => (p: Pix) => { p.px(9, 8, c); };

export const OUTFITS: Record<string, Outfit> = {
  'class-d': { label: 'Class-D jumpsuit', torso: '#e8742a', pants: '#d8662a', shoes: '#2a2a2a', extra: (p) => { p.px(6, 8, '#1a1a1a').px(7, 8, '#1a1a1a'); } },
  researcher: { label: 'Lab coat', torso: '#5a7fa0', coat: '#ecebe6', pants: '#3a3f4a', extra: badge('#4f8fd0') },
  staff: { label: 'Staff suit', torso: '#5a6270', pants: '#3a3f4a', extra: (p) => { p.vline(8, 7, 9, '#8a2430'); p.px(10, 8, '#d0d0d0'); } },
  guard: { label: 'Security uniform', torso: '#3f5a7a', pants: '#2c3444', cap: '#22293a', extra: (p) => { p.hline(5, 10, 11, '#1a1d20'); gun(p); } },
  mtf: { label: 'MTF tactical', torso: '#2a2e33', pants: '#24282c', helmet: '#1a1d20', visor: '#4fd0e0', extra: (p) => { p.rect(6, 8, 4, 2, '#3a4046'); rifle(p); } },
  'alpha-1': { label: 'Alpha-1 tactical', torso: '#1c1d20', pants: '#18191b', helmet: '#121315', visor: '#ff4040', extra: (p) => { p.vline(4, 8, 9, '#c23a32'); rifle(p); } },
  'omega-1': { label: 'Omega-1 armour', torso: '#d8dde2', pants: '#aab3bb', helmet: '#e8ecef', visor: '#1a1d20', extra: (p) => { p.px(8, 8, '#1a1d20'); rifle(p); } },
  hazmat: { label: 'Hazmat suit', torso: '#e8c43a', pants: '#d8b42a', full: '#e8c43a', visor: '#2a3a44', extra: (p) => { p.rect(7, 5, 2, 2, '#3a3f45'); } },
  goc: { label: 'GOC strike armour', torso: '#4a5a32', pants: '#3d4a2a', helmet: '#3a4628', visor: '#8fbf5a', extra: rifle },
  ci: { label: 'Insurgent fatigues', torso: '#3d5a2a', pants: '#34472a', hood: '#15181b', extra: (p) => { p.px(11, 8, '#3fbf3f'); rifle(p); } },
  'serpents-hand': { label: "Serpent's Hand cloak", torso: '#2a4a36', coat: '#2a4a36', pants: '#22382a', hood: '#24402e', extra: (p) => { p.px(7, 9, '#4fd18b').px(8, 8, '#4fd18b'); } },
  uiu: { label: 'UIU jacket', torso: '#25324a', pants: '#2a2f3a', extra: (p) => { p.hline(6, 9, 9, '#e8c43a'); } },
  civilian: { label: 'Casual', torso: '#5a8ac0', pants: '#4a5a7a' },
  merchant: { label: 'Apron', torso: '#7a5a3a', coat: '#c9b48a', pants: '#4a3a2a' },
  mcd: { label: 'MC&D suit', torso: '#1c1c22', pants: '#18181c', extra: (p) => { p.vline(8, 7, 10, '#d8b25a'); p.px(7, 7, '#eeeeee'); } },
  chef: { label: 'Chef whites', torso: '#f0eee8', pants: '#2a2a2e', cap: '#ffffff', extra: (p) => { p.rect(6, -0, 4, 1, '#ffffff'); p.px(7, 9, '#c9a24a'); } },
  recruiter: { label: 'Recruiter suit', torso: '#4a4f58', pants: '#2e3238', extra: (p) => { p.rect(11, 9, 2, 3, '#d8c8a0'); p.px(11, 9, '#8a6a3a'); } },
  scarlet: { label: 'Scarlet robe', torso: '#8a1c1c', coat: '#8a1c1c', pants: '#6a1414', hood: '#7a1616', extra: (p) => { p.hline(5, 10, 11, '#d8b25a'); } },
  'sarkic-cult': { label: 'Sarkic vestments', torso: '#7a3a3a', coat: '#6a3030', pants: '#5a2828', extra: (p) => { p.px(6, 9, '#c24a5a').px(9, 10, '#c24a5a').px(7, 11, '#c24a5a'); } },
  'mekhanite-zealot': { label: 'Mekhanite brass', torso: '#a8823a', pants: '#6a5a3a', helmet: '#8a6a2a', visor: '#e8c86a', extra: (p) => { p.disc(8, 9, 1.4, '#e8c86a').px(8, 9, '#6a5a3a'); } },
  librarian: { label: 'Librarian robe', torso: '#4a3a6a', coat: '#4a3a6a', pants: '#3a2c54', extra: (p) => { p.rect(11, 9, 2, 3, '#8a2430'); p.px(11, 9, '#d8b25a'); } },
  'fae-courtier': { label: 'Court gown', torso: '#7a4ab0', coat: '#6a3aa0', pants: '#5a2e8a', extra: (p) => { p.px(6, 8, '#e0e0f0').px(9, 8, '#e0e0f0'); } },
  'gru-p': { label: 'GRU-P uniform', torso: '#5a6250', pants: '#4a5242', cap: '#4a5242', extra: (p) => { p.px(8, 0, '#c23a32'); rifle(p); } },
  overseer: { label: 'Overseer', torso: '#141418', coat: '#141418', pants: '#101012', hideEyes: true, extra: (p) => { p.px(8, 7, '#d8b25a').px(7, 7, '#d8b25a'); } },
  ethics: { label: 'Ethics Committee', torso: '#6a707a', pants: '#3a3f4a', extra: (p) => { p.hline(6, 9, 7, '#3f8f5a'); p.vline(9, 8, 10, '#3f8f5a'); } },
  agent: { label: 'Field agent suit', torso: '#1e2228', pants: '#1a1d22', hideEyes: true, extra: (p) => { p.vline(8, 7, 9, '#e8e8e8'); gun(p); } },
  student: { label: 'Hoodie', torso: '#7a3a8a', pants: '#4a5a7a', extra: (p) => { p.px(7, 9, '#c9a0f0').px(8, 9, '#c9a0f0'); } },
  theologian: { label: 'Cassock', torso: '#1c1c22', coat: '#1c1c22', pants: '#151518', extra: (p) => { p.rect(7, 7, 2, 1, '#f0f0f0'); } },
  contractor: { label: 'Contractor kit', torso: '#8a7a5a', pants: '#5a5242', cap: '#5a5242', extra: (p) => { p.rect(6, 8, 4, 2, '#6a5e44'); rifle(p); } },
  corporate: { label: 'Corporate suit', torso: '#4f565f', pants: '#353a40', extra: (p) => { p.vline(7, 8, 10, '#4fd0e0'); } },
  fugitive: { label: 'Ragged hoodie', torso: '#55585c', pants: '#3a3d42', hood: '#4a4d52', extra: (p) => { p.px(6, 10, '#3a3d42').px(9, 9, '#3a3d42'); } },
  wanderer: { label: 'Travel cloak', torso: '#6a5038', coat: '#6a5038', pants: '#4a3828', extra: (p) => { p.vline(12, 3, 14, '#8a6a42').px(12, 2, '#c9a24a'); } },
};

/** Draw a humanoid of a species in an outfit. */
export function humanoid(speciesId: string, outfitId: string): Pix {
  const sp = SPECIES_LOOK[speciesId] ?? SPECIES_LOOK.human;
  const o = OUTFITS[outfitId] ?? OUTFITS.civilian;
  const f = new Pix(`humanoid:${speciesId}:${outfitId}`);
  const skin = sp.skin;
  const skinShade = darken(skin, 0.18);
  const shoes = o.shoes ?? '#1e1e22';
  const sleeves = o.full ?? o.coat ?? o.sleeves ?? o.torso;

  // Behind the body: wings and tails.
  if (speciesId === 'fae') {
    f.line(4, 7, 1, 4, '#c9a0f0c0').line(4, 8, 1, 6, '#c9a0f080').line(4, 9, 2, 10, '#c9a0f080');
    f.line(11, 7, 14, 4, '#c9a0f0c0').line(11, 8, 14, 6, '#c9a0f080').line(11, 9, 13, 10, '#c9a0f080');
    f.px(1, 4, '#f0d9ff').px(14, 4, '#f0d9ff');
  }
  if (speciesId === 'yokai') f.line(11, 13, 14, 9, '#e07a2e').line(12, 13, 14, 10, '#e07a2e').px(14, 8, '#f8f0e8').px(15, 9, '#f8f0e8');
  if (speciesId === 'rattus-abissos') f.line(10, 13, 13, 14, '#d8a0a0').px(14, 13, '#d8a0a0');

  // Legs and shoes.
  const pants = o.full ?? o.pants;
  f.rect(6, 12, 2, 2, pants).rect(8, 12, 2, 2, darken(pants, 0.08));
  f.hline(5, 7, 14, shoes).hline(8, 10, 14, shoes);
  // Torso and arms.
  f.rect(5, 7, 6, 5, o.full ?? o.torso);
  f.vline(4, 7, 10, sleeves).vline(11, 7, 10, sleeves);
  f.px(4, 11, o.full ?? skin).px(11, 11, o.full ?? skin);
  if (o.coat) {
    f.rect(5, 7, 2, 5, o.coat).rect(9, 7, 2, 5, o.coat);
    f.rect(5, 12, 1, 2, o.coat).rect(10, 12, 1, 2, o.coat);
  }
  // Head.
  if (sp.kind === 'rat') {
    f.rect(6, 2, 4, 4, skin).hline(7, 8, 6, skin).px(8, 7, '#e8a0a0');
    f.disc(5.5, 1.8, 1.4, '#d8a0a0').disc(10.5, 1.8, 1.4, '#d8a0a0');
    f.px(6, 3, '#0b0e10').px(9, 3, '#0b0e10').px(7, 5, '#3a2a2a').px(8, 5, '#3a2a2a');
  } else {
    f.rect(5, 2, 6, 4, skin).hline(6, 9, 1, skin).hline(6, 9, 6, skin);
    f.px(5, 5, skinShade).px(10, 5, skinShade);
    f.hline(6, 9, 1, sp.hair).hline(5, 10, 2, sp.hair).px(5, 3, sp.hair).px(10, 3, sp.hair);
    if (!o.hideEyes) f.px(6, 4, '#1a1214').px(9, 4, '#1a1214');
    else f.hline(5, 10, 4, '#0b0b0d');
    if (speciesId === 'tuatha') f.px(4, 3, skin).px(11, 3, skin).px(4, 2, skin).px(11, 2, skin);
    if (speciesId === 'fae') f.px(4, 3, skin).px(11, 3, skin);
  }
  // Headgear.
  if (o.full) f.rect(5, 1, 6, 6, o.full).rect(6, 3, 4, 2, o.visor ?? '#2a3a44');
  if (o.helmet) {
    f.hline(6, 9, 0, o.helmet).rect(5, 1, 6, 3, o.helmet).px(5, 4, o.helmet).px(10, 4, o.helmet);
    if (o.visor) f.hline(6, 9, 3, o.visor).hline(6, 9, 4, darken(o.visor, 0.3));
  }
  if (o.cap) f.rect(5, 1, 6, 2, o.cap).hline(4, 7, 2, darken(o.cap, 0.2));
  if (o.hood) {
    f.rect(5, 1, 6, 2, o.hood).vline(4, 2, 6, o.hood).vline(11, 2, 6, o.hood).px(5, 3, o.hood).px(10, 3, o.hood);
    if (outfitId === 'ci') f.rect(5, 5, 6, 2, o.hood);
  }
  o.extra?.(f);
  // In front: species markings.
  if (speciesId === 'daevite') f.hline(5, 10, 2, '#e8c04a').px(8, 1, '#ff6a3a');
  if (speciesId === 'mekhanite') f.vline(11, 7, 11, '#c9a24a').px(11, 9, '#8a6a22').disc(7, 9.5, 1.2, '#c9a24a');
  if (speciesId === 'sarkic') f.px(6, 10, '#c23a4a').px(9, 8, '#c23a4a').px(5, 5, '#c23a4a').px(10, 9, '#b34a5a');
  if (speciesId === 'yokai') f.px(5, 0, '#e07a2e').px(5, 1, '#e07a2e').px(10, 0, '#e07a2e').px(10, 1, '#e07a2e').px(5, 1, '#f8d0b0');
  if (speciesId === 'fae' && !o.helmet && !o.full) f.px(8, 0, '#f0d9ff');

  if (sp.kind === 'hologram') {
    f.recolor(([r, g, b], _x, y) => {
      const l = (r + g + b) / 3;
      if (l < 45) return [8, 58, 70, 255];
      const k = y % 2 ? 0.78 : 1;
      return [Math.round((30 + l * 0.15) * k), Math.round((150 + l * 0.4) * k), Math.round((175 + l * 0.3) * k), y % 2 ? 190 : 235];
    });
    f.outline('#04323c');
  } else if (sp.kind === 'saint') {
    f.recolor(([r, g, b]) => {
      const l = (r + g + b) / 3;
      if (l < 45) return [90, 60, 10, 255];
      return [255, Math.round(165 + l * 0.33), Math.round(50 + l * 0.35), 225];
    });
    f.outline('#4a3208');
    f.hline(6, 9, 0, '#fff1b0').px(5, 1, '#fff1b0').px(10, 1, '#fff1b0');
  } else {
    f.outline(OUTLINE);
  }
  const out = new Pix(`actor:${speciesId}:${outfitId}`).shadow();
  return out.over(f);
}

function creature(): Pix {
  const f = new Pix('creature');
  f.ellipse(8, 10, 6, 4.5, '#7a3a6a').ellipse(8, 9, 4.5, 3.4, '#9a4a8a');
  f.px(6, 8, '#ffe14a').px(9, 7, '#ffe14a').px(11, 9, '#ffe14a').px(6, 8, '#ffe14a');
  for (const x of [4, 7, 10, 12]) f.line(x, 13, x - 1, 15, '#5a2a4a');
  f.hline(6, 10, 11, '#2a0f20').px(7, 12, '#f0f0f0').px(9, 12, '#f0f0f0');
  f.outline(OUTLINE);
  return new Pix('creature-out').shadow().over(f);
}

function zombie(): Pix {
  const z = humanoid('human', 'civilian');
  z.recolor(([r, g, b, a]) => {
    const l = (r + g + b) / 3;
    return [Math.round(l * 0.75 + 20), Math.round(l * 0.85 + 25), Math.round(l * 0.75 + 20), a];
  });
  z.px(6, 4, '#c23a32').px(9, 4, '#c23a32').px(7, 9, '#5a1a1a').px(9, 11, '#5a1a1a');
  return z;
}

function corpse(): Pix {
  const s = new Pix('corpse');
  s.ellipse(8, 11, 6.5, 3.2, '#5a0f0fcc').ellipse(10, 12, 3, 1.6, '#3a0808cc');
  s.rect(3, 9, 9, 3, '#4a4f58').rect(11, 9, 3, 3, '#c9967a').px(12, 9, '#3b2a20').px(13, 9, '#3b2a20');
  s.rect(1, 9, 2, 1, '#1e1e22').rect(1, 11, 2, 1, '#1e1e22');
  s.outline('#0b0e10a0');
  return s;
}

export function actorSprites(): Sprite[] {
  const out: Sprite[] = [];
  for (const sp of Object.keys(SPECIES_LOOK)) {
    for (const [id, o] of Object.entries(OUTFITS)) out.push(sprite(`actor:${sp}:${id}`, 'actors', humanoid(sp, id), `${sp} · ${o.label}`));
  }
  out.push(sprite('npc:creature', 'actors', creature(), 'Anomalous creature'));
  out.push(sprite('npc:zombie', 'actors', zombie(), 'SCP-049-2 / Type Grey'));
  out.push(sprite('misc:corpse', 'misc', corpse(), 'Corpse'));
  return out;
}

