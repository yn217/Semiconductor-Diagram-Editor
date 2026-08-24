# Semiconductor CAD v2 workspace

This directory is the from-scratch CAD v2 implementation boundary.

The legacy Timing Chart Editor remains outside this directory and is reference-only.
No legacy runtime module is imported by this workspace.

## Phase 1 commands

```bash
npm install
npm run check:boundaries
npm run test
npm run typecheck
npm run build
npm run check
```

## Current phase

Phase 0 through Phase 3 complete; Phase 4 implementation pending human visual approval:

- specifications and frozen reference inventory;
- package boundaries;
- TypeScript/Vite/Vitest infrastructure;
- Node-only Core probe;
- dependency-boundary CI gate;
- versioned JSON Schema and deterministic migration/serialization;
- stable-ID document/module/instance/symbol/port/net/junction model;
- headless hierarchy, connectivity, semantic validation, and typed style resolution.
- Application-owned immutable document state;
- Domain Command planning and structured rejection;
- atomic transactions and batches;
- Preview/Apply/Cancel and stale-preview protection;
- deterministic Undo/Redo and Dirty-state restoration.
- explicit design tokens and shadcn-style owned source components;
- Storybook component-state galleries and accessibility scans;
- proposed review screenshots that are not approved Goldens.

Not implemented: approved visual Golden, full application composition, pointer drag lifecycle, PixiJS renderer, routing, layout, DRC, project UI persistence, AI protocol behavior.

## Dependency direction

```text
apps/web -> ui/application/renderer-pixi
ui -> application
application -> core/connectivity/router/layout/drc/schema
core -> geometry/schema
connectivity -> core/geometry
renderer-pixi -> core/geometry
ai-protocol -> application/schema
exporters -> core/geometry
```
