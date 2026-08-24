# Data Model and State Specification

## State separation

State is divided into exactly three conceptual classes.

### Persistent document state
Saved to project files:
- format version;
- top module;
- module definitions;
- instances;
- symbols;
- ports;
- nets;
- junctions;
- annotations;
- explicit constraints;
- semantic attributes;
- style overrides where allowed.

### Transient UI state
Not part of document semantics:
- current selection;
- hover;
- current tool;
- drag state;
- viewport;
- zoom;
- open panels;
- current inspector tab;
- current hierarchy focus;
- temporary preview.

### Derived/cache state
Rebuildable:
- bounding boxes;
- port world positions;
- visible entity set;
- spatial index;
- connectivity index;
- route cache;
- DRC cache;
- layout measurements.

Derived state must never be the only source of persisted meaning.

## Stable identity
All addressable entities have stable IDs independent of display name. Names may change without changing identity. Hierarchy navigation stores instance paths/IDs, not module names only.

## Suggested document shape

```json
{
  "formatVersion": 1,
  "topModuleId": "mod_top",
  "modules": {},
  "styles": {},
  "metadata": {}
}
```

A module contains stable ID, name, ports, child symbol instances, child module instances, nets, annotations, explicit constraints.

## Versioning and migration
- `formatVersion` mandatory;
- every incompatible schema change increments version;
- migrations are one-way deterministic functions;
- opening older document creates in-memory migrated model;
- saving writes current version;
- failed migration never overwrites source automatically;
- migration tests include retained historical fixtures.

## Style model
Do not implement a general CSS cascade engine for schematic entities.
Use typed style schema with resolution order:
1. built-in defaults;
2. global document style;
3. symbol-type style;
4. instance override.

No arbitrary selectors required for v1.

## Undo/redo model
All persistent edits use commands and transactions.
Transaction contains command ID, description, changed entity IDs, invertible before/after information, optional affected-net IDs, optional preview metadata.

Undo/redo restores semantic document state deterministically.

## Dirty state
Dirty becomes true only after committed persistent transaction.
Must not mark dirty:
- pan;
- zoom;
- hover;
- selection;
- panel open/close;
- hierarchy navigation;
- canceled drag;
- canceled AI preview.

## Rejected commands
On validation rejection:
- persistent document unchanged;
- undo stack unchanged;
- redo stack unchanged;
- dirty state unchanged;
- renderer returns to last committed state;
- structured reason returned.
