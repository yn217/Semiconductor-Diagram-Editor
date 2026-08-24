# Phase 0–1 Architecture Gate

## Task contract

### Objective

Freeze the approved requirements and legacy behavior references, then establish an isolated CAD v2 workspace whose package boundaries are executable acceptance criteria.

### Allowed files and packages

- `00_CODEX_READ_FIRST.md`
- `docs/reimplementation/**`
- `docs/reference/**`
- `cad-v2/**`
- `.github/workflows/cad-v2-architecture.yml`

### Forbidden files and packages

- Legacy `gui-mockup/**` runtime code
- Legacy root state, renderer, router, layout, and CSS implementation
- PixiJS renderer behavior
- CAD production GUI behavior
- Phase 2 schema or domain model implementation

### Acceptance tests

- All supplied specifications are present under `docs/reimplementation/`.
- Legacy references have a frozen source commit and explicit approval classification.
- CAD Core compiles without the DOM library and executes in a Node test environment.
- Source imports and package manifests obey the declared dependency graph.
- TypeScript project references, Vitest, and the minimal Vite shell build successfully.
- CI runs the same architecture gate from a clean install.

### Non-goals

- CAD schema and entities
- Command, transaction, undo, or redo behavior
- Storybook components and Golden screenshots
- PixiJS scene projection or CAD canvas
- Routing, layout, DRC, persistence, export, or AI protocol behavior

## Placement decision

CAD v2 is isolated under `cad-v2/` because this repository still contains the legacy Timing Chart Editor at its root. The nested workspace prevents the new implementation from importing or incrementally extending the legacy runtime while keeping specifications at the repository documentation root.

## Gate implementation

- Thirteen package boundaries are represented as independent TypeScript composite projects.
- `packages/core/tsconfig.json` contains only `ES2022`; it has no DOM library or ambient browser types.
- `scripts/check-boundaries.mjs` checks TypeScript imports and dependency manifest entries against an explicit allow-list.
- Core additionally rejects React, React DOM, PixiJS, Storybook, Radix/shadcn, and Node built-in imports.
- Vitest runs in `node` and verifies Core has no `window` or `document` runtime.
- The Vite application is only a Phase 1 build probe. It is not a CAD GUI implementation.

## Dependency decision

Phase 1 adds only TypeScript, Vite, Vitest, React, React DOM, and their build/type integrations. PixiJS, Storybook, shadcn/ui, Playwright, JSON Schema tooling, and Worker libraries are deferred until the phase that needs them. This avoids adopting runtime dependencies before their architectural boundary and acceptance contract exist.

## Verification result

As of 2026-08-24:

- Boundary scan: 15 source files and 14 package manifests passed.
- Unit tests: 2 files, 5 tests passed.
- TypeScript: all 13 package projects and the web shell passed.
- Vite: production build passed.
- Dependency audit: 0 vulnerabilities reported by npm.

Phase 2 must not begin until this gate is reviewed.
