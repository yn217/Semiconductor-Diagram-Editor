# Semiconductor Diagram CAD Reimplementation Specification v2

## Purpose
This specification defines the mandatory architecture, implementation order, test strategy, UI design rules, performance budgets, AI-development rules, and acceptance gates for a from-scratch reimplementation of the semiconductor specification-diagram CAD.

The primary goal is not merely to recreate the current feature set. It is to prevent the recurring failure mode where fixing one GUI/CAD issue introduces another issue elsewhere.

## Non-negotiable design goals
1. A local edit must not cause unrelated layout, module-frame, routing, or style changes.
2. CAD document state, transient UI state, and derived/cache state remain separate.
3. React must not own the live schematic scene.
4. Rendering must not own or mutate the CAD document.
5. Heavy routing/layout/DRC work must not block normal UI interaction.
6. All user and AI edits go through the same command/transaction layer.
7. Normal drag/resize never implicitly invokes auto-layout or module refit.
8. Geometry correctness is checked from model geometry, not primarily by image recognition.
9. Golden screenshots and design tokens are controlled specifications.
10. AI may implement within explicit scope, but may not silently redefine architecture or UI rules.

## Recommended stack
- TypeScript
- Vite
- React
- shadcn/ui
- design tokens + Tailwind/CSS variables
- Storybook
- PixiJS 8 / WebGL
- Pure TypeScript CAD Core
- Web Workers
- Vitest
- Playwright
- JSON Schema
- Domain command API + preview/apply/cancel

## Definition of done
The rebuild is complete only when mandatory acceptance items pass, performance budgets pass on reference stress documents, no forbidden dependency exists, visual baselines are approved, geometry DRC passes, drag/resize/routing invariants pass in browser E2E, save/reopen is deterministic, AI edits use the same command path as human edits, and the old application can remain read-only without being required by the new implementation.

## Guiding principle
The old project is a source of requirements, screenshots, examples, and failure cases — not architecture to copy.
