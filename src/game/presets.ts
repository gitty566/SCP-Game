/** Quick-start presets: curated entry points into very different games. */
export interface Preset {
  id: string;
  title: string;
  blurb: string;
  era: string;
  species: string;
  overlays: string[];
  occupation: string;
  scp001?: string[];
  location?: string;
}

export const PRESETS: Preset[] = [
  { id: 'class-d', title: 'Class-D, Site-19', blurb: 'Expendable test subject. Survive the month, or survive the breach and walk out.', era: 'V', species: 'human', overlays: [], occupation: 'class-d' },
  { id: 'researcher', title: 'Junior Researcher', blurb: 'Level 1 staff at Site-19. Study anomalies, earn merit, climb toward Overwatch.', era: 'V', species: 'human', overlays: [], occupation: 'junior-researcher' },
  { id: 'nine-tailed-fox', title: 'MTF Epsilon-11 Operator', blurb: 'Nine-Tailed Fox breach response. Recontain what gets out.', era: 'V', species: 'human', overlays: [], occupation: 'mtf-operator' },
  { id: 'antimemetics', title: 'Antimemetics Division Agent', blurb: 'Site-41. Mnestics, bone camouflage, and an enemy you keep forgetting.', era: 'V', species: 'human', overlays: [], occupation: 'antimemetics-agent' },
  { id: 'bender', title: 'Reality-Bending Fugitive', blurb: 'Type Green on the run in Portland. MTF Π-29 carries Scranton anchors.', era: 'V', species: 'human', overlays: ['green'], occupation: 'anomalous-fugitive' },
  { id: 'serpents-hand', title: "Serpent's Hand Agent", blurb: 'Start in the Wanderers\' Library. Free anomalies; break the Veil.', era: 'V', species: 'yokai', overlays: [], occupation: 'serpents-hand-agent' },
  { id: 'goc', title: 'GOC Strike Operative', blurb: 'PHYSICS division. Identify, then destroy.', era: 'V', species: 'human', overlays: [], occupation: 'goc-operative' },
  { id: 'tuatha-student', title: 'Tuatha Thaumatologist', blurb: 'Type Blue student at Deer College, Three Portlands.', era: 'V', species: 'tuatha', overlays: ['blue'], occupation: 'deer-college-student' },
  { id: 'aic', title: '.aic Digital Conscript', blurb: 'An AIAD-built digital mind at Site-15. Networks only.', era: 'V', species: 'aic', overlays: [], occupation: 'aiad-technician' },
  { id: 'mcd', title: 'MC&D Broker', blurb: 'Three Portlands. Everything has a price, including Overseers.', era: 'V', species: 'human', overlays: [], occupation: 'mcd-broker' },
  { id: 'ethics', title: 'Ethics Committee Member', blurb: 'Level 5 conscience of the Foundation, with Omega-1 at your call.', era: 'V', species: 'human', overlays: [], occupation: 'ethics-committee-member' },
  { id: 'o5', title: 'O5 Overseer', blurb: 'Begin seated at Overwatch Command. Grand strategy from day one.', era: 'V', species: 'human', overlays: [], occupation: 'o5-overseer' },
  { id: 'sarkic', title: 'Sarkic Fleshcrafter', blurb: 'An Adytite initiate in an anomalous republic.', era: 'V', species: 'sarkic', overlays: [], occupation: 'sarkic-cultist' },
  { id: 'precursor', title: 'British Occult Service, 1890', blurb: 'Era III. HMFSCP and ASCI hold the line; the Foundation barely exists.', era: 'III', species: 'human', overlays: [], occupation: 'boc-agent' },
  { id: 'cold-war', title: 'GRU Division "P", 1962', blurb: 'Era IV. A paranormal Cold War.', era: 'IV', species: 'human', overlays: [], occupation: 'gru-p-officer' },
  { id: 'unveiled', title: 'Parawatch, 2037', blurb: 'Era VI. The Veil is failing. Help it fall.', era: 'VI', species: 'human', overlays: [], occupation: 'parawatch-investigator' },
  { id: 'scarlet', title: 'Scarlet King World', blurb: 'SCP-001: The Scarlet King. HK pressure builds twice as fast. You are Tactical Theology.', era: 'V', species: 'human', overlays: [], occupation: 'tactical-theologian', scp001: ['scarlet-king'] },
];

export function presetById(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}
