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

Phase 0 and Phase 1 only:

- specifications and frozen reference inventory;
- package boundaries;
- TypeScript/Vite/Vitest infrastructure;
- Node-only Core probe;
- dependency-boundary CI gate.

Not implemented: CAD schema/model, commands, PixiJS renderer, Storybook/design system implementation, routing, layout, DRC, persistence, AI protocol behavior.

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

