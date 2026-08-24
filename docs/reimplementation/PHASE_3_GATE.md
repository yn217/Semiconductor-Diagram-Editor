# Phase 3 Gate — Command, Transaction, Undo and Redo

## Objective

Make the Application Layer the sole runtime owner of the persistent document and require every edit to produce a validated Domain Command plan before an atomic transaction can be committed.

## Delivered

- `ApplicationSession` owns a deeply frozen committed document.
- Callers receive read-only frozen state and cannot mutate persistent entities directly.
- Commands plan against an isolated document clone.
- Candidate documents pass Schema and Core semantic validation before commit.
- Structured rejection covers invalid arguments, missing entities, semantic validation failure, no-op, unexpected command failure, and stale previews.
- Transactions retain deterministic before/after snapshots, changed entity IDs, affected net IDs, descriptions, and optional preview metadata.
- Undo and Redo restore the exact canonical semantic document.
- Dirty state compares the current canonical source with the initial clean baseline; undoing to the baseline clears Dirty.
- Successful commands clear Redo; rejected commands do not.
- Preview and Cancel do not change document, revision, history, or Dirty.
- Preview Apply creates exactly one transaction and stale Preview Apply is rejected.
- Batch execution is atomic; any rejected child command leaves the entire session unchanged.
- Initial concrete commands cover isolated symbol Move and Resize without changing module frames or unrelated symbols.

## Acceptance invariants

- Persistent document changes occur only through `ApplicationSession.execute`, `executeBatch`, or `applyPreview`.
- Rejected/canceled/stale/no-op operations preserve document, revision, Undo, Redo, and Dirty.
- Normal Move and Resize do not invoke fit, layout, routing, renderer, or GUI behavior.
- Move/Resize report only their symbol as changed and derive affected net IDs from symbol ports.
- Core remains Node-only and Application has no React, PixiJS, or DOM import.

## Deferred intentionally

- Pointer drag Preview lifecycle and renderer overlays: Phase 7.
- Affected-net rerouting: Phase 8.
- Save/Open clean-baseline workflow: Phase 12.
- AI-specific proposal envelopes and permissions: Phase 13.
- UI command bindings: after the Design System and renderer phases.

## Verification result

The Phase 3 scoped suite contains 13 Application integration tests. The consolidated Phase 0–3 suite contains 5 test files and 30 tests. Final clean-install Architecture, TypeScript, test, and build results are reported with the completion commit.

Phase 4 must not begin until the consolidated Gate passes and this phase is reviewed.
