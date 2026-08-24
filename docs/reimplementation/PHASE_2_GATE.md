# Phase 2 Gate — Schema and CAD Core

## Objective

Implement the persistent CAD schema and headless domain model without introducing UI, renderer, command/history, routing, layout, or DRC responsibilities.

## Delivered

- Draft 2020-12 JSON Schema for format version 1.
- Stable entity ID validation and caller-supplied deterministic ID construction.
- Persistent DTOs for document, module, module instance, symbol, port, net, junction, constraint, annotation, semantic attributes, and typed style overrides.
- Deterministic canonical JSON serialization.
- Deterministic, non-mutating migration from retained format version 0 to version 1.
- Runtime structural validation and future-version rejection.
- Core semantic reference validation, including global ID uniqueness, ownership, hierarchy, connectivity, style, annotation, and constraint references.
- Recursive module-instantiation detection.
- Instance-ID hierarchy path resolution that distinguishes multiple instances of the same module definition.
- Rebuildable connectivity index kept outside persistent state.
- Typed style resolution in built-in → document-global → symbol-type → instance-override order.

## Dependency decision

`ajv@8.20.0` is a test-only dependency. It compiles the checked-in Draft 2020-12 schema and validates a current fixture, preventing a syntactically present but unusable JSON Schema from passing the gate. It is not included in the production web dependency graph.

## Acceptance

- Architecture boundary scan: PASS, including source imports and package manifests.
- Core DOM library: absent.
- Vitest: 4 files, 17 tests PASS before the final JSON Schema compile assertion.
- TypeScript project references: PASS.
- Vite Phase 1 shell build: PASS; no CAD GUI or renderer was added.
- npm audit: 0 vulnerabilities.

The final consolidated test count is recorded in the completion report after this document is committed. Phase 3 must not begin until this gate is reviewed.
