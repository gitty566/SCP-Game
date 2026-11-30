# Project Omniversal Foundation

A data-driven, deterministic sandbox RPG and grand-strategy simulation set in the
SCP Foundation collaborative fiction universe. You can start as a Class-D, a
reality bender on the run, an MC&D broker, a .aic digital mind or a sitting
Overseer. From there you can contain anomalies, walk the Ways to Free Ports,
climb to the O5 Council, or end the world and keep playing in what is left.

Everything content-shaped is JSON validated against `/schemas`. That covers eras,
species, the 16 GOC threat types, occupations, departments, MTFs, Groups of
Interest, locations, Ways, drugs, items, SCPs, SCP-001 world-seeds and K-Class
scenarios. A mod can add or override any of it without touching engine code.

## Play

```bash
npm install
npm run play                       # terminal client: title screen, presets or a custom dossier
npm run play -- --preset bender    # jump straight into a preset (see src/game/presets.ts)
npm run build:web                  # browser client → open dist/index.html (single file, works offline)
npm run build:tileset              # export assets/tileset/{tileset.png, tileset.json, preview.html}
```

The browser client draws the map with a 16×16 pixel-art tileset: themed,
autotiled terrain for Foundation sites, towns, realms and regions; every species
in every outfit; dedicated sprites for the headline SCPs with fallbacks per
behaviour template; and an icon for every item. Press **V** (or the corner
button) to switch between tiles and ASCII, and **+ / −** to zoom. Mods can
replace or add sprites as pixel grids; see `docs/TILESET.md`.

There are two clients: a terminal one and a browser one. They share one command
language. Type `help` in either. A few examples:

| Doing | Commands |
|---|---|
| Moving | arrows / WASD / numpad, `goto exit`, `goto way`, `goto 12 7`, `wait 30`, `wait healed` |
| Looking | `look`, `look scp-173`, `scan` (Kant / EVE / Akiva sensors), `status`, `world`, `codex scp-3000` |
| Travel | `atlas`, `travel portland`, `travel site-19 infiltrate`, `knock` (at a Way) |
| Anomalies | `contain`, `study scp-173`, `discover`, `test scp-239 scp-3125`, `sabotage`, `record`, `leak` |
| Parascience | `edit mend`, `edit unmake w`, `cast mending-sigil`, `pray`, `bloodlet nearest`, `resonate` |
| Pharmacology | `use amnestic-a-kit on nearest`, `use amnestic-b-kit 75mg iv`, `use mnestic-z-kit` (don't) |
| Facilities | `lockdown`, `lift`, `arm`, `disarm` |
| Economy | `shop`, `buy 2`, `sell pistol`, `craft craft-scramble`, `refine keycard-l2 fine` |
| Careers | `missions`, `accept 3`, `join awcy covert`, `defect foundation chaos-insurgency`, `install eve-attunement` |
| Overwatch | `council`, `investigate 3`, `blackmail 7`, `ascend ethics 3`, `overwatch disperse E global`, `overwatch vote scarlet-king` |
| Time and death | `era`, `timejump III`, `continue corbenic`, `newlife researcher` |

## What is simulated

* **Kernel.** A deterministic ECS. Each tick runs plan (read-only), sort,
  mutate, post, macro and an event flush. Random numbers are seeded per tick and
  label. Saves are checksummed. The district you are in simulates every tile;
  every other district runs on macro-ticks.
* **Parascience.** Hume contests use `h_l = 4·h_e − h_i` against willpower in
  Bretons. Kant Counters show the Impact Paradox, and Scranton Reality Anchors
  are modelled. Thaumatology covers EVE, ARad, Everhart resonators and the Laws
  of Similarity and Contagion. Tactical theology covers Akiva fields,
  pistiphages, despair zones and Ortothan bloodletting. Memetics covers CRV,
  SCRAMBLE goggles and antimemes. There are amnestics A–I and mnestics W–Z,
  acting on an episodic memory graph, with neurotoxicity and fatal Class-Z
  seizures. Narrative weight and SWANN author events are in too.
* **Characters.** There are 10 species, 16 stackable GOC overlays and 41
  occupations. Every combination produces a valid character. Augment trees can
  grant overlays mid-campaign. Covert double agents can be exposed, wanted
  levels draw hunter squads, and merit drives promotion and clearance.
* **Atlas.** There are 105 locations: Sites, Areas, Nexuses, all 18 indexed Free
  Ports, realms and mundane regions. They are generated lazily and
  deterministically. Facilities have containment cells, self-sealing Units with
  decontamination and nuclear fail-safes. There are 41 Ways with Knock
  requirements.
* **Sandbox.** Six eras, with timeline mixing and precursor consolidation.
  75 Groups of Interest run their own operations, and their diplomacy drifts.
  A Veil Integrity engine tracks exposure. MTF and GOC dispatch is chosen by
  threat signature. The para-economy includes MC&D auctions, Goldbaker-Reinz
  insurance, Ambrose meals, crafting and SCP-914. Faction mission boards
  provide work.
* **Endgames.** The ACS taxonomy is implemented, with 35 scripted or templated
  SCPs and a schema-valid procedural anomaly generator. Project Isorropia
  cross-testing works. The O5 Council has four ascension paths: merit, an
  Ethics Committee coup via Omega-1, violent usurpation against Alpha-1, and a
  shadow takeover. Once seated you get Overwatch grand strategy. There are 15
  K-Class scenarios. Recovery can come through SCP-2000, a temporal reset or a
  global amnestic dispersal. On death you can continue as a Type Grey, an
  Omega-0 saint, an SCP-2000 clone, or in Corbenic or Eitoth, or start a legacy
  character.

## Build phases and verification

The project was built in six test-gated phases (`docs/PHASES.md`). Each phase's
suite is its definition of done:

```bash
npm run check          # typecheck + content validation + all 131 tests
npm run test:phase1    # … through test:phase6
```

| Phase | Gate |
|---|---|
| 1 Core kernel | 10,000 entities tick deterministically; independent runs and save/load resume give identical hashes |
| 2 Parascience | Hume contests exact; Class-Z mnestic produces a fatal seizure within hours |
| 3 Entities | Every species × threat type × occupation yields a valid, playable actor (7,140 combinations) |
| 4 Atlas | Site-19 → Portland → Way → Three Portlands, with a self-sealing Unit lockdown |
| 5 Sandbox | Switching eras activates, transforms or retires GoIs (precursors → Foundation; Vanguard in Era VI) |
| 6 Endgames | Ethics Committee coup seats the player; XK Scorched Earth → Corbenic survival → SCP-2000 recovery |
| Game | All 17 presets survive random play; identical command scripts replay to identical hashes |
| Tileset | Every tile glyph × theme, species × outfit, SCP, item and live entity resolves to a sprite; the atlas and PNG are deterministic |

## Layout

```
content/   JSON content modules (the game's data)
schemas/   JSON Schemas for every content kind
src/core   kernel, ECS, RNG, hashing, grid, persistence, schema validator, content registry
src/parascience  src/actors  src/atlas  src/sandbox  src/registry   (phases 2–6)
src/game   game facade, command language, view model, presets
src/tileset  pixel-art sprites drawn in code, atlas packer, PNG encoder, sprite resolver
src/ui     terminal and browser clients
assets/tileset  exported atlas PNG, manifest and preview sheet (npm run build:tileset)
tests/     phase-gated suites
docs/      ARCHITECTURE.md (REASONS canvas), PHASES.md, CANON-NOTES.md, MODDING.md, TILESET.md
```

## Canon and licensing

Content is derived from the SCP Wiki and is licensed CC BY-SA 3.0. See
`CONTENT-LICENSE.md`. Where canon is silent or deliberately contradictory, the
entry carries `"canonGap": true` and is a configurable world-seed parameter
rather than invented lore. See `docs/CANON-NOTES.md`.
