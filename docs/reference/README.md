# CAD v2 Phase 0 — Read-only reference index

The legacy semiconductor diagram editor is a requirements and regression source only.
It is not a code base for CAD v2.

## Frozen source

- Repository: `yn217/Semiconductor-Diagram-Editor`
- Branch observed: `rebuild/cad-v2`
- Frozen commit: `340cdb4dd1a263caf3e4d0feb43d12cdf9c3ddbd`
- Policy: [Reference and migration policy](../reimplementation/12_REFERENCE_AND_MIGRATION_POLICY.md)

No legacy TypeScript, React state, SVG renderer, CSS cascade, router, layout engine, or workaround is copied into CAD v2.

## Reference package

- [Required screens](screens.md)
- [Required features](features.md)
- [JSON fixtures](json-fixtures.md)
- [Symbol inventory](symbols.md)
- [Shortcut inventory](shortcuts.md)
- [Known failures](known-bugs.md)
- [Regression cases](regression-cases.md)
- [Feature parity matrix](feature-parity.csv)
- `fixtures/`: allowed semantic JSON examples only
- `symbols/`: allowed vector appearance references only

## Approval classes

- `approved-reference`: may become a new Golden only after human review.
- `behavior-reference-only`: behavior to preserve; visual/architecture details are not authoritative.
- `known-bad-do-not-copy`: retained solely to prevent recurrence.

No full-screen screenshot is declared approved in Phase 0. Creating or updating a CAD v2 Golden requires the human approval process in the GUI specification.

