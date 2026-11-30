# Zero-code modding

A mod is a single JSON `ContentPack`. Each array entry is validated against its
kind's schema in `/schemas` before anything loads. An entry whose `id` already
exists replaces the earlier definition. New Isorropia rules take precedence over
the core rules for the same pair.

```json
{
  "id": "my-mod",
  "name": "Example mod",
  "scps": [
    {
      "id": "scp-9999-x", "designation": "SCP-9999-X", "name": "The Patient Lamp", "series": 10,
      "acs": { "clearance": 2, "containment": "euclid", "secondary": null, "disruption": "vlam", "risk": "warning" },
      "manifestation": "actor", "behavior": { "template": "generic-hostile" },
      "home": "site-19", "signature": { "general": 40 },
      "stats": { "hp": 60, "damage": 9 },
      "summary": "A desk lamp that follows whoever last switched it off."
    }
  ],
  "locations": [],
  "gois": [],
  "kclass": []
}
```

Where to use it:

* **Terminal:** `npm run play -- --mod my-mod.json`
* **Browser:** System tab → paste into Mods → Load mod. It applies to new games.
* **Validation only:** `npm run validate -- my-mod.json`

## Content kinds

`eras`, `species`, `threatTypes`, `occupations`, `departments`, `mtfs`,
`careers`, `gois`, `locations`, `ways`, `drugs`, `items`, `rituals`, `augments`,
`blueprints`, `scps`, `scp001Seeds` and `kclass` are id-keyed arrays.
`acs`, `procgen`, `economy` and `names` are singleton tables. `isorropia` is an
array of rules.

## Behaviour templates for SCPs

`unobserved-stalker`, `face-trigger`, `adaptive-predator`, `plague-doctor`,
`corroder`, `berserker`, `hostile-pursuer`, `generic-hostile`,
`polymorph-predator`, `reality-child`, `replicator`, `benevolent`,
`deity-humanoid`, `friendly-humanoid`, `reflector`, `punisher`, `rogue-ai`,
`antimeme-predator`, `antimeme-giant`, `pataphysical`, `generic-hazard`,
`blood-channeler` and `passive`. Item anomalies use `item-pickup` with
`params.item`. Location and global anomalies use `location`, `restoration`,
`thaumiel-harvest`, `afterlife-bridge`, `devourer`, `narrative-chaos`, `archon`
or `chronicle`.

## K-Class triggers

A trigger is a condition over world metrics and flags:
`{ "metric": "hkPressure", "op": ">=", "value": 100 }`, `{ "all": [...] }`,
`{ "any": [...] }` or `{ "flag": "veilBroken" }`. Effects include `set-metric`,
`add-metric`, `set-flag`, `veil`, `destroy-layer`, `kill-unprotected`,
`schedule`, `faction-strength` and `unlock-location`.
