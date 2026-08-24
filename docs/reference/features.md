# Required feature inventory

## Required for CAD v2 v1

- Versioned project document with stable IDs
- Module definitions separate from module instances
- Symbols, ports, nets, junctions, annotations, constraints
- Explicit hierarchy path navigation
- Selection, pan, zoom and hit testing as transient UI state
- Command/transaction path for every persistent change
- Deterministic undo/redo and dirty-state policy
- Isolated move/resize preview and one-transaction commit
- Orthogonal affected-net-only routing
- Explicit align/distribute/match/fit/auto-layout/route-all
- Headless geometry and semantic DRC
- Best-effort load with localized errors
- Deterministic save/reopen and independent export projection
- Design tokens, Storybook states and human-approved Goldens
- Performance fixtures from 100 through 10,000+ symbols
- AI/MCP access through the same domain command protocol

## Explicitly deferred

- PixiJS scene implementation: Phase 5
- Drag/resize implementation: Phase 7
- Router: Phase 8
- AI commands: Phase 13
- FF-stage and CDC-specific checks: Phase 14

