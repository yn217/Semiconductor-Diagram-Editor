# Reference and Migration Policy

## Old implementation status
The old application is a reference, not a base architecture.

Use it for:
- required behavior;
- accepted visual examples;
- JSON examples;
- symbols;
- shortcuts;
- failure reproduction;
- known edge cases.

Do not automatically reuse:
- state-management architecture;
- renderer ownership patterns;
- CSS cascade implementation;
- layout/routing coupling;
- component structure;
- implicit side effects.

## Feature parity matrix
Before implementation maintain a matrix:
- old feature;
- required in new v1?;
- changed behavior?;
- reference screenshot/test?;
- implementation phase?;
- acceptance test ID?.

Every required old behavior must be implemented, intentionally changed with reason, or explicitly deferred.

## Historical failure classes to preserve as regression cases
At minimum:
- module frame changes after normal symbol drag/resize;
- ancestor frame changes;
- unrelated reroute during drag;
- drag causing other elements to move;
- reroute before mouse-up;
- CSS editor stale state overriding Undo/Redo;
- stylesheet replacement leaving stale constraints;
- hierarchy focus hiding current context;
- parent navigation failing with multiple instances of same module;
- schema mismatch between external interface and Core;
- command declared in implementation but unreachable from production interface;
- UI element/port label overlap;
- MUX geometry/SEL alignment errors;
- clock pin connection inconsistency.

## Golden extraction from old app
Only approved states become new Goldens.
Categories:
- `approved-reference`;
- `behavior-reference-only`;
- `known-bad-do-not-copy`.

## Data migration
If legacy JSON import is required:
- implement dedicated adapter;
- convert legacy format into new Core schema;
- emit migration warnings;
- never let legacy schema structures leak into new runtime model.

## No dual-authority period
Do not maintain two independent editable document models. The new Core becomes the single authority as soon as a new document is opened in the new application.
