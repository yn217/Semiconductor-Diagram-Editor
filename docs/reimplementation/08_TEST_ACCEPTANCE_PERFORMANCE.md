# Test, Acceptance, and Performance Specification

## Testing layers

### Unit
Geometry, commands, schema, hierarchy, validation, connectivity, DRC, routing scoring, migrations.

### Integration
Command -> document -> scene projection, worker request/response, save/reopen, preview/apply/cancel, router integration, hierarchy navigation.

### E2E
Real browser input: pointer down/move/up, keyboard shortcuts, drag, resize, pan, zoom, connect, undo/redo, hierarchy navigation, dialogs, Inspector edits.

### Visual
Storybook component Goldens and full application state Goldens.

### Performance
Reference documents and repeatable interaction benchmarks.

## Mandatory regression scenarios

### Drag isolation
During drag:
- only target entity preview moves;
- other symbol model positions unchanged;
- module frames unchanged;
- unrelated nets unchanged;
- no committed transaction until pointer-up.

### Drag cancel
Esc:
- returns to original visual/model position;
- dirty unchanged;
- undo unchanged.

### Drop transaction
Pointer-up:
- exactly one move transaction;
- only affected nets rerouted;
- Undo restores exact previous document;
- Redo restores exact new document.

### Resize isolation
Normal resize does not refit module or ancestors.

### Hierarchy
- current context remains visible;
- focus root separate from selected/current;
- parent navigation returns through exact instance path;
- duplicate instances of same module do not confuse parent navigation.

### Persistence
Save -> close -> reopen:
- stable IDs preserved;
- geometry preserved;
- connectivity preserved;
- styles preserved;
- hierarchy preserved.

### Rejected operation
Invalid operation changes nothing in document, undo stack, dirty state.

### Style
Typed style override resolution is deterministic. No stale editor-local state may overwrite Undo/Redo results.

## Performance reference documents

- small: 100 symbols
- medium: 1,000 symbols
- large: 5,000 symbols
- stress: 10,000+ symbols

Fixtures must include nets, labels, and hierarchy.

## Initial performance budgets

Measure on an agreed reference machine/browser and tighten after baseline measurement.

- pan/zoom/drag visual feedback: target 60 fps; no multi-second stalls;
- drag pointer processing: no full-document layout/reroute;
- selection of one entity in large: target < 50 ms application work;
- local move commit in large: target < 100 ms excluding async reroute;
- local reroute: target < 200 ms typical;
- initial large document usable interaction: target < 2 s after load on reference machine;
- full DRC may run asynchronously and must not freeze pointer interaction.

Any main-thread task exceeding 50 ms should be reviewed for worker/incremental processing.

## Acceptance gates by phase

A phase is complete only when:
- scoped unit/integration tests pass;
- browser E2E passes where applicable;
- visual Goldens pass;
- architecture dependency checks pass;
- typecheck passes;
- affected performance checks pass;
- no skipped critical tests;
- diff/format checks clean.

## Release acceptance

Release candidate must pass full unit/integration, E2E, visual regression, schema migration fixtures, performance reference suite, geometry DRC, save/reopen round-trip, and architecture boundary checks.

## Human acceptance required

Human review required for Golden creation/update, new interaction paradigms, major Ribbon/Inspector/Hierarchy redesign, core symbol semantics changes, and default routing visual style changes.
