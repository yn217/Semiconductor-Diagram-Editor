# Ordered Implementation Plan

## Phase 0 — Freeze old implementation as reference

Deliverables:
- screenshots of required states;
- exported sample documents;
- list of required symbols;
- list of known failures;
- interaction recordings/test descriptions;
- old project marked read-only for the new implementation team.

Do not copy old architecture by default.

Gate: Reference package complete.

## Phase 1 — Repository and architecture skeleton

Implement:
- monorepo/package structure;
- dependency-boundary rules;
- TypeScript/Vite;
- test infrastructure;
- CI basics.

Gate: Core package runs under Node with no DOM.

## Phase 2 — Schema and CAD Core

Implement stable IDs, document, module definition/instance, port, symbol, net, junction, validation, serialization, migrations.

Gate: Headless round-trip tests pass.

## Phase 3 — Command/Transaction/Undo

Implement command interface, transaction log, undo/redo, rejected-command invariants, dirty-state policy.

Gate: All edits in test harness occur through commands.

## Phase 4 — Design system before full screen

Implement design tokens, shadcn/ui baseline, Storybook, approved component states.

Gate: Core shell components approved before app composition.

## Phase 5 — Minimal renderer

Render grid, module frame, symbol, port, net, label. No editing beyond viewport.

Gate: 1k+ entities display responsively.

## Phase 6 — Viewport, hit testing, selection

Implement pan, zoom, fit, selection, hover, spatial indexing.

Gate: Selection/pan/zoom do not dirty document.

## Phase 7 — Move/resize

Implement exact drag lifecycle.

Gate: All drag/resize isolation E2E tests pass. Do not proceed if unrelated entities move.

## Phase 8 — Connection and routing

Implement port connect, orthogonal router, junctions, affected-net reroute, routing worker.

Gate: Geometry route diagnostics meet baseline.

## Phase 9 — Hierarchy

Implement module navigation, path IDs, current/selected/focus separation, breadcrumb/tree.

Gate: duplicate-instance and deep-navigation E2E pass.

## Phase 10 — Explicit layout and constraints

Implement alignment, distribution, match size, fit module, auto-layout.

Gate: Normal move/resize still proves no implicit layout.

## Phase 11 — DRC

Implement incremental and full DRC framework.

Gate: reference violations detected deterministically headless.

## Phase 12 — Export/import and project workflow

Implement save, reopen, JSON, SVG/PNG/PDF as required, best-effort error reporting.

Gate: round-trip acceptance.

## Phase 13 — AI domain protocol

Only after manual workflows are stable.

Implement read context, command proposal, preview, apply, cancel, validation results, undo.

Gate: AI cannot bypass commands or validation.

## Phase 14 — Extended semiconductor checks

Add FF stage analysis, CDC-specific checks, async representations, architecture review tools.

## Stop-the-line rule

If a phase reveals a violation of a previous phase invariant, stop new feature work and fix the invariant first.

Do not stack workarounds on top of a broken architectural boundary.
