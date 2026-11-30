# Canon notes and configurable gaps

The SCP universe deliberately holds many overlapping canons, and some topics
(O5 identities, the Administrator, many MTF doctrines) are contradictory on
purpose. The engine follows one rule: if the canonical indexes do not pin a
detail down, the content entry is marked `"canonGap": true` and kept minimal.
It is a world-seed parameter to fill in, not lore to invent. A mod can override
any of these entries by id (`docs/MODDING.md`).

## Modelling choices (engine interpretations)

| Topic | Choice | Where |
|---|---|---|
| Hume calibration | Presets: classic 20 Hm, modern 2 Hm, legacy 100 Hm. Location fields store multipliers. Canon sources disagree on the baseline. | `src/parascience/fields.ts` |
| Limiting Hume | `h_l = 4·h_e − h_i` (from the design spec). An edit costs `m · 10 · (max(0, h_l) + h_i(target)) / baseline` Bretons. Reality benders are ontological vacuums (low `h_i`), as the spec frames them. | `src/parascience/hume.ts` |
| Impact Paradox | Kant readings spike near benders that are exerting will, and fractures read negative. The storm formula is an engine choice. | `kantReading()` |
| Amnestic doses | Class B, H and I follow the spec's 75 mg ≈ 24 h. Other durations are engine choices. | `content/drugs.json` |
| Era boundaries | Six eras, I–VI. The spec names Era III as the precursor age and 2037 for the Vanguard; the other boundaries are engine choices. | `content/eras.json` |
| GoI era statuses | Per-era statuses are approximations; many groups have no canonical dating. | `content/gois.json` |
| ACS ratings for older SCPs | Series I articles predate the ACS. Their Disruption and Risk ratings were assigned by the engine. | `content/scps.json` |
| SCP locations | Site assignments (for example the SCPs at Site-17 and Site-19) follow common usage and are flagged configurable on the Site entry. | `content/locations.json` |
| K-Class triggers | Scenario names and meanings follow the wiki's K-Class list. The metric thresholds that trigger them are engine choices. AK/IK/NK and the Salted/Scorched XK split come from secondary community summaries, as the spec notes. | `content/kclass.json` |
| SCP-001 seeds | Proposers are as listed in the design spec. Mechanical modifiers are engine flavour, and summaries avoid spoilers. | `content/scp001.json` |
| O5 dossiers | Procedurally generated and contradictory by design. | `src/registry/governance.ts` |
| Death continuity | The availability rules for Omega-0, Corbenic, Eitoth and SCP-2000 cloning are engine choices. | `src/registry/death.ts` |

## Entries flagged `canonGap`

* **SCPs (6/35):** SCP-1899, SCP-2417, SCP-2932, SCP-3668, SCP-4494, SCP-6820.
  The design spec gives only one line for each, so each is a minimal entry
  built from that line.
* **MTFs (9/16):** Lambda-14, Alpha-20, ℵ-4, and the editable doctrine slots
  Alpha-4, Alpha-9, Eta-10, Nu-7, Tau-5 and Zeta-9. Epsilon-11 is also editable.
* **Departments (7/31):** the Administrator, Deletions, Fire Suppression,
  Mathematics, Other (joke), Purgatorial Spaces, and Specialist Divisions.
* **Groups of Interest (31/75):** mostly international-branch acronyms (JOICL,
  PAMWAC, TTT, PZGA), small online and criminal groups, and three precursors.
* **Locations (56/105):** coordinates for classified or unlocated facilities,
  most Free Ports, several realms, and the autonomous anomalous states.
* **Ways (34/41):** the knock procedures for most Free Ports and realms.
