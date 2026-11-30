# Build phases and verification gates

Each phase is complete only when its suite passes:

```
npm run typecheck && npm run validate && npm run test:phaseN
```

Phases are additive. Later phases register new systems with the kernel but never change
earlier phases' contracts.

## Phase 1 — Core Kernel (`src/core`, `tests/phase1.*`)
| Deliverable | Acceptance criterion |
|---|---|
| `World` ECS storage, resources, spatial index | create/destroy/add/remove/query; query order is ascending id; Position objects frozen |
| Freeze guard | any structural mutation during plan stage throws `DeterminismError` |
| `Kernel` tick scheduler | actions resolved by initiative desc → priority desc → actor asc → seq asc |
| Per-(tick,label) RNG streams | identical seeds ⇒ identical streams; label isolation |
| District streamer | active districts get tile planners; inactive districts receive macro-ticks only |
| Save/load | snapshot round-trip yields identical `hash()`; resumed run converges with uninterrupted run |
| **Gate** | **10,000 idle + moving entities over 20 districts tick deterministically with identical replay hashes (two independent runs and a save/load-resume run)** |

## Phase 2 — Parascience & Biology (`src/parascience`, `tests/phase2.*`)
| Deliverable | Acceptance criterion |
|---|---|
| Hume solver + Kant Counter + SRA | `h_l = 4h_e − h_i` exact; SRA raises `h_e` and suppresses edits; Impact Paradox storm spikes; fractures read negative |
| Thaumatology | EVE costs, ARad emission, Everhart resonator conversion, Similarity/Contagion bonuses |
| Tactical theology | Akiva fields/counters, pistiphage drain, zero-Akiva despair, Ortothan bloodletting transfer |
| Memetics | CRV contests; SCRAMBLE blocks visual cognitohazards; antimemes invisible below mnestic threshold |
| Pharmacopoeia A–I, W–Z | Class B 75 mg ≈ 24 h; H blocks formation; I blocks then restores recall; C needs Site hardware; G flags ethics violation on non-anomalous targets; amnestic+mnestic ⇒ neurotoxicity |
| **Gate** | **Hume contest unit tests pass; Class-Z mnestic produces a fatal seizure within hours** |

## Phase 3 — Entities & Progression (`src/actors`, `tests/phase3.*`)
| Deliverable | Acceptance criterion |
|---|---|
| 10 species, 16 GOC overlays (stackable) | overlays inject components and abilities; signatures feed Veil heat |
| Occupations, departments, MTFs, careers, clearance 0–6 | merit promotion raises rank and clearance |
| Augmentation trees | prereqs/costs enforced; installing N augments of a tree grants its overlay |
| Factions | covert memberships, reputation, hostility resolution |
| **Gate** | **chargen outputs a valid, playable actor for every species × threat-type × occupation combination** |

## Phase 4 — Atlas & Facilities (`src/atlas`, `tests/phase4.*`)
| Deliverable | Acceptance criterion |
|---|---|
| Canonical + procedural locations; lazy deterministic mapgen | same seed ⇒ same map; every location generates a connected map |
| Sectors, self-sealing Units, decontamination | lockdown seals Unit doors; occupants cannot leave until lifted + decon cycle |
| Area nuclear fail-safes | arm → countdown → detonation craters the district and kills unshielded occupants |
| Ways & Knocks, mundane travel | knock requirements enforced; travel time advances the clock |
| **Gate** | **player travels Site-19 → Portland → (Way) → Three Portlands and triggers a self-sealing Unit lockdown** |

## Phase 5 — Era & GoI Sandbox (`src/sandbox`, `tests/phase5.*`)
| Deliverable | Acceptance criterion |
|---|---|
| Six-era state machine + timeline mixing | per-era GoI status; precursors consolidate; era-gated SCPs |
| Veil Integrity engine | witnesses/breaches/leaks drain; RAISA/amnestics restore |
| GoI macro AI, diplomacy graph, raids | deterministic ops; raids hit sites; relations drift |
| Para-economy | MC&D auctions, Goldbaker-Reinz insurance, Ambrose meals, crafting, SCP-914 refinery |
| **Gate** | **switching eras activates, transforms, or retires GoIs (precursors → Foundation in Era IV; Vanguard only in Era VI)** |

## Phase 6 — SCP Registry & Endgames (`src/registry`, `tests/phase6.*`)
| Deliverable | Acceptance criterion |
|---|---|
| ACS taxonomy + flagship registry + behaviours | every SCP validates; behaviours run deterministically |
| Procedural anomaly generator + Isorropia cross-testing | generator outputs schema-valid SCPs; cross-tests set Hiemal/Thaumiel |
| O5 governance (4 pathways) + Overwatch grand strategy | merit, ethics/Omega-1, usurpation, shadow takeover all reachable |
| 15 K-Class scenarios + death continuity | triggers fire on metrics; continuation modes apply; SCP-2000 recovery |
| **Gate** | **player executes an O5 coup, then an XK/ZK scenario fires and the run transitions into post-apocalyptic survival or SCP-2000 recovery** |

## Playable vertical slice (`src/game`, `src/ui`, `tests/game.*`)
A single command layer drives both the terminal client and the browser client. A smoke test
plays thousands of random commands across presets without exceptions and checks that
command replays reproduce the same world hash.
