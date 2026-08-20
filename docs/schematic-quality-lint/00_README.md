# Semiconductor Schematic Quality / Pipeline Analysis Specification Pack

Version: 0.1 Draft
Date: 2026-08-20

## Purpose

This package defines machine-checkable quality rules for semiconductor specification diagrams, RTL-oriented block diagrams, datapath diagrams, pipeline diagrams, and hierarchical schematics.

The core design goal is to detect not only whether a diagram is geometrically clean, but whether it communicates hardware timing structure correctly. In particular, the specifications add first-class support for:

- visible flip-flop/register stage count,
- fixed cycle latency,
- stage alignment across parallel datapaths,
- mismatch detection at multi-input logic joins,
- input-to-output latency exploration,
- branch/reconvergence analysis,
- data/control/valid alignment,
- hierarchy-aware latency summaries,
- CDC / memory / FIFO / variable-latency exceptions,
- visual stage overlays and per-net latency annotations.

## Files

- `01_SCHEMATIC_QUALITY_LINT_SPEC.md` — diagram-quality linting requirements.
- `02_PIPELINE_STAGE_LATENCY_ANALYSIS_SPEC.md` — pipeline stage / FF depth / latency analysis.
- `03_SIGNAL_TIMING_SEMANTICS_SPEC.md` — timing semantics and element latency model.
- `04_PIPELINE_VISUALIZATION_SPEC.md` — stage visualization, overlays, labels, and UX.
- `05_RULE_CATALOG.md` — proposed rule IDs and severities.
- `06_JSON_SCHEMA_EXTENSIONS.md` — JSON data-model extensions.
- `07_IMPLEMENTATION_ARCHITECTURE.md` — analysis architecture and algorithms.
- `08_TEST_ACCEPTANCE_PLAN.md` — unit, integration, E2E, and acceptance tests.
- `09_REFERENCE_RESEARCH.md` — research and standards used as design references.
- `rules.default.json` — initial machine-readable rule configuration.
- `example_pipeline.json` — small example showing balanced and mismatched paths.

## Recommended implementation order

1. Build the timing graph independent of rendering.
2. Model sequential boundaries and fixed-latency elements.
3. Compute stage index / FF depth / fixed latency per path.
4. Detect mismatch at reconvergence and logic joins.
5. Add input-to-output latency queries.
6. Add visualization overlays.
7. Integrate into Problems / lint UI.
8. Add hierarchy summaries and module latency contracts.
9. Add memory / FIFO / handshake / variable-latency semantics.
10. Calibrate diagram-quality scoring with human review data.

## Important terminology

`FF depth`, `stage index`, and `latency` are intentionally not treated as identical.

- **FF depth**: number of explicitly modeled FF/register boundaries traversed.
- **Stage index**: logical pipeline stage relative to an analysis origin.
- **Fixed latency**: cycle latency including registers and fixed-latency macros.
- **Arrival cycle**: latency of a signal relative to a selected transaction/event origin.

A 2-cycle SRAM read may add 2 cycles of latency even if two explicit FF symbols are not drawn. Conversely, a combinational block adds no stage unless explicitly assigned a fixed sequential latency.
