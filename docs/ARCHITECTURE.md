# Project Omniversal Foundation — Architecture (Step 0)

This is the maintained architecture artifact for the build: the SPDD prompt reduced to
an engineering spec. Update it alongside the code. Do not regenerate subsystems wholesale.

## Repository tree

```
SCP-Game/
├── content/                  # ALL game content: zero-code JSON modules (CC BY-SA 3.0, see CONTENT-LICENSE.md)
│   ├── eras.json             # 6 chronological / multiversal eras
│   ├── species.json          # 10 playable lineages
│   ├── threat-types.json     # 16 GOC Humanoid Threat Entity overlays
│   ├── occupations.json      # starting contracts (Class-D → O5 staff, GoI agents, civilians)
│   ├── departments.json      # Foundation administrative bodies + internal departments
│   ├── mtfs.json             # Mobile Task Forces (scripted + editable doctrine slots)
│   ├── careers.json          # rank ladders / clearance progression
│   ├── gois.json             # 55+ Groups of Interest with per-era status
│   ├── locations.json        # Sites, Areas, Nexuses, Free Ports, Realms, Regions
│   ├── ways.json             # Ways + Knock requirements
│   ├── drugs.json            # amnestics A–I, mnestics W–Z
│   ├── items.json, rituals.json, augments.json, blueprints.json
│   ├── acs.json              # Anomaly Classification System taxonomy
│   ├── scps.json             # flagship + classic SCP registry
│   ├── scp001.json           # SCP-001 world-seeds
│   ├── kclass.json           # K-Class scenario state machine
│   ├── procgen.json, isorropia.json, economy.json, names.json
├── schemas/                  # JSON Schemas (one per content kind) — enforced at load time
├── src/
│   ├── core/                 # PHASE 1 — kernel
│   │   ├── rng.ts            # sfc32 PRNG, per-(tick,label) streams, cyrb hashes
│   │   ├── hash.ts           # canonical stringify + incremental state hasher
│   │   ├── ecs.ts            # World: entities, component stores, resources, spatial index, freeze guard
│   │   ├── components.ts     # typed ComponentMap / ResourceMap
│   │   ├── kernel.ts         # deterministic tick scheduler: plan → sort → mutate → post → macro → events
│   │   ├── grid.ts           # district tile maps, passability, LOS, A* pathing
│   │   ├── persistence.ts    # versioned save/load
│   │   ├── schema.ts         # JSON-Schema subset validator
│   │   ├── registry.ts       # ContentRegistry: pack loading, validation, overrides (mod API)
│   │   └── time.ts           # minute-tick calendar
│   ├── content/              # content type interfaces + core pack assembly
│   ├── parascience/          # PHASE 2 — Hume/SRA, thaumatology, Akiva, memetics, pharmacology, pataphysics
│   ├── actors/               # PHASE 3 — chargen, stats, progression, augments, factions, combat
│   ├── atlas/                # PHASE 4 — atlas, mapgen, facilities (lockdown/decon/warheads), Ways, travel
│   ├── sandbox/              # PHASE 5 — eras, Veil, GoI AI, diplomacy, economy, missions, NPC AI, dispatch
│   ├── registry/             # PHASE 6 — anomalies, behaviours, procgen, Isorropia, O5 governance, K-Class, death
│   ├── game/                 # Game facade: new game, command parser, view model, presets
│   └── ui/
│       ├── cli/              # terminal client
│       └── web/              # browser client (bundled to a single HTML file)
├── tests/                    # phase-gated test suites (node:test)
├── scripts/                  # content validation, web build
└── docs/                     # this file, PHASES.md, CANON-NOTES.md, MODDING.md
```

## REASONS Canvas

**R — Requirements.** Open-world SCP sandbox RPG with grand-strategy endgame. Any species ×
any set of GOC threat overlays × any occupation, in any of six eras. Parascience is simulated
numerically, not as generic mana. No forced game over: K-Class scenarios transform the world,
and death has several continuity paths. Everything content-shaped is data.

**E — Entities (Domain model).** Everything is an `EntityId` with plain-JSON components.
Actors (player, NPCs, actor-SCPs), items on the ground, and district map holders are all
entities. World-scale state (Veil, era, metrics, diplomacy, council, K-Class) lives in typed
*resources*. Content definitions (`src/content/types.ts`) are immutable templates. Entities
copy what they need at spawn time.

**A — Approach.**
* ECS/ECM. Systems hold no state of their own. Messages (`GameEvent`) are delivered in a
  deterministic flush order.
* Deterministic kernel. Each tick runs the stages below. Randomness comes only from
  `ctx.rng(label)`, which derives a stream from `(worldSeed, tick, label)`. Call order between
  systems therefore cannot change outcomes.
  1. **Plan.** The world is frozen and planners propose actions. Planners are pure and could be
     moved off the main thread.
  2. **Sort.** Actions are ordered by initiative, then priority (both descending), then actor id,
     then sequence number.
  3. **Mutate.** Actions are resolved one at a time on a single thread.
  4. **Post.** Post systems run (field solvers, metabolism, drift).
  5. **Macro.** Macro systems run for inactive districts.
  6. **Events.** The event flush runs.
* Districts. Each location is a District. The district the player occupies is *active*
  (tile-level simulation). The rest run abstract macro-ticks.
* Content. All content is validated against `/schemas` at load. Packs merge by id, so a mod
  can override any definition.

**S — System structure.** The dependency direction is strict:
`core ← parascience ← actors ← atlas ← sandbox ← registry ← game ← ui`.
A lower layer never imports a higher one. Higher layers register systems with the kernel
through `install*()` functions.

**O — Operations (Task decomposition).** See `PHASES.md`. There are six phases. Each phase
ships a test suite that acts as its Definition of Done.

**N — Norms.**
* TypeScript runs natively on Node ≥ 22.18 through type stripping. Code must use erasable
  syntax only: no enums, namespaces or parameter properties.
* Components must be JSON-serialisable: no class instances, Maps, functions or non-finite
  numbers.
* All iteration over entities goes through `world.query()` or `world.entitiesIn()`, which
  return ascending id order.
* `Position` changes go through `world.move()`. Position objects are frozen, so a direct
  mutation throws.
* No `// TODO` stubs in completed phase modules.

**S — Safeguards.**
* Mutating the world during the plan stage throws `DeterminismError`.
* Replay-hash tests cover every phase.
* Save files are versioned and validated on load.
* Content packs failing schema validation are rejected with path-qualified errors.
* Where canon is silent or deliberately contradictory (O5 dossiers, some MTF doctrines,
  Knock procedures), the engine exposes a world-seed parameter instead of inventing lore.
  The gaps are listed in `CANON-NOTES.md`.

## Units & calibration

* 1 tick = 1 in-game minute. `TICKS_PER_HOUR = 60`, `TICKS_PER_DAY = 1440`.
* The Hume baseline is a world-seed preset: `classic` = 20 Hm, `modern` = 2 Hm,
  `legacy` = 100 Hm. Location fields store *multipliers* of the baseline.
* Limiting Hume: `h_l = 4·h_e − h_i`.
* An ontokinetic edit of magnitude *m* requires
  `bretons ≥ m · 10 · (h_l + h_i(target)) / baseline`.
