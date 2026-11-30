# Tileset

The game ships a complete 16×16 pixel-art tileset: 536 sprites, 560 frames
and 23 animations. It is drawn in code, not stored as image files. Every sprite
is a short function over a tiny raster API (`src/tileset/pix.ts`), and the same
input always produces the same pixels. The browser client builds the atlas at
startup in about 50 ms, so it always matches the content and the loaded mods.

```bash
npm run build:tileset   # writes assets/tileset/tileset.png, tileset.json, preview.html
```

`preview.html` is a labelled contact sheet of every sprite, grouped by category.
`tileset.json` maps each sprite key to its frame cells in `tileset.png`, along
with its category and label. Use these two files to take the art into another
engine.

| Category | Sprites | What |
|---|---|---|
| terrain | 112 | 4 district themes × (16 wall autotiles, 2 floors, door, growth, street, tree, void) + 21 shared object tiles |
| actors | 322 | 10 species × 32 outfits, plus anomalous creature and zombie |
| anomalies | 27 | 20 dedicated SCP sprites + 7 behaviour-template fallbacks |
| items | 68 | one icon per item id, plus a mixed pile |
| ui | 6 | player, hostile, target, contained, breach and pip markers |
| misc | 1 | corpse |

## Sprite keys

| Key | Meaning |
|---|---|
| `tile:<theme>:wall:<mask>` | wall autotile; `<theme>` is `facility`, `town`, `realm` or `region` |
| `tile:<theme>:floor:<0\|1>` | floor; variant 1 is a scuffed or cracked tile chosen by a position hash (about 1 cell in 7) |
| `tile:<theme>:{door,growth,street,tree,void}` | the other themed tiles |
| `tile:<name>` | shared tiles: `seal-open`, `seal-closed`, `containment-door`, `decon`, `exit`, `way`, `terminal`, `warhead`, `water`, `rubble`, `crater`, `counter`, `table`, `desk`, `altar`, `refinery`, `spring`, `workbench`, `shelves`, `server` |
| `actor:<species>:<outfit>` | player characters and NPCs |
| `npc:<blueprint>` | optional per-blueprint override (none built in; add one with a mod) |
| `npc:creature`, `npc:zombie`, `misc:corpse` | generic creatures, the risen dead, bodies |
| `scp:<scp-id>` | a dedicated anomaly sprite |
| `scp:template:<kind>` | fallbacks: `hostile`, `hazard`, `reality`, `replicator`, `antimeme`, `pataphysical`, `passive` |
| `item:<item-id>`, `item:pile` | ground items |
| `ui:<marker>` | overlay markers drawn on top of a cell |

Each district's `template` in `content/locations.json` picks its theme. Any
other template falls back to `facility`.

### Wall autotiling

A wall cell's mask records which of its four neighbours are also walls. Cells
off the edge of the map count as walls.

| Bit | Value | Neighbour |
|---|---|---|
| N | 1 | above |
| E | 2 | right |
| S | 4 | below |
| W | 8 | left |

A wall with an open side gets a lit cap edge. A wall with open space below it
shows its vertical face, giving the usual top-down three-quarter look.
Mask 15 (surrounded by walls) is drawn as dark solid rock, so only exposed walls
read as walls. Object tiles such as desks, terminals and shelves are drawn over
the theme's floor.

### How entities pick a sprite

`entityKey()` in `src/tileset/resolve.ts` checks these in order:

1. Item piles: a single item uses `item:<id>`; anything else is `item:pile`.
2. Disguised entities other than the player: a civilian.
3. Anomalies: `scp:<id>`, then the fallback for the SCP's behaviour template.
   This also covers procedurally generated anomalies.
4. The dead: `misc:corpse`.
5. `npc:<blueprint>` if the atlas has it, then creatures and undead.
6. Everyone else: species plus outfit. The outfit comes from the MTF squad, the
   NPC blueprint or the player's occupation. Mod occupations use their category.
   A seated Overseer wears the O5 outfit.

## Modding sprites

A content pack can carry `sprites`. Each sprite is a pixel grid: `.` is
transparent, and every other character must be in `palette`. An `id` equal to a
built-in key replaces that sprite. A new `scp:<id>` or `npc:<blueprint>` key
gives your anomaly or NPC its own art. `docs/MODDING.md` has a full example.

```json
{ "id": "tile:facility:door", "palette": { "a": "#6b7680", "b": "#2b3137" }, "frames": [["…16 rows of 16 characters…"]] }
```

Content validation checks the grid size (1 to 8 frames of 16 rows × 16
characters) and the palette colours. `npm run validate` also reports characters
that are missing from the palette.

## Clients

* **Browser:** draws tiles by default. **V** or the corner button switches to
  ASCII, and **+ / −** zooms. Pixels scale by whole device pixels, so the art
  stays crisp. Animated sprites advance twice a second and stay still under
  `prefers-reduced-motion`. Cells out of sight are shown dimmed. Hover a cell
  to see what is on it; click or tap it to move, look or path there.
* **Terminal:** stays ASCII.

## Originality

All of this art is original and drawn for this project. SCP-173 is shown as an
abstract, rough concrete figure with rebar and paint. It does not reproduce
*Untitled 2004* by Izumi Kato, the sculpture photographed in the original
article, which is not CC-licensed. Other sprites follow descriptions in the
articles rather than any particular fan art.
