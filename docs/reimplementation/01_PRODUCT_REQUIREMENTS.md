# Product Requirements

## Product objective
Create a browser-based CAD application for semiconductor specification diagrams and architecture diagrams, optimized for block diagrams, datapaths, hierarchy, modules/instances, logic symbols, registers/pipeline visualization, memories, clock/reset structures, CDC structures, orthogonal connections, AI-assisted creation/review, robust JSON persistence, and fast manual editing.

This is for specification and design communication, not RTL synthesis.

## Primary workflows

### Create and edit
The user can place symbols/module instances, move/resize, connect ports, edit labels/properties, organize hierarchy, apply explicit alignment/distribution/layout, undo/redo every document-changing action, save and reopen without semantic changes.

### Inspect architecture and latency
Support left-to-right signal flow, FF/register stage count, latency from input to output, comparison of stage depth between parallel paths, and warnings for logically combined paths with mismatched pipeline depth where inferable.

### Hierarchy
Required:
- module definitions and instances are distinct;
- module name and instance name available;
- nested module navigation;
- current, selected, and focus-root states distinct;
- parent navigation uses instance path/ID, never module name alone;
- recursive hierarchy rejected;
- current context remains visible while focus filtering is active.

### Connection editing
Required:
- orthogonal wiring;
- endpoint-to-port consistency;
- junction support;
- minimum-bend preference;
- avoidance of configured obstacles;
- affected-net-only rerouting after edit;
- no global reroute during drag.

### Best-effort display
Malformed/partially invalid documents should display all valid portions possible. Errors must be localized, reported with entity IDs/reason, non-destructive, recoverable where possible.

## Symbol families
At minimum:
- Module / Subsystem / Boundary
- AND / OR / XOR / NAND / NOR / XNOR / NOT
- MUX
- Adder
- Comparator
- DFF / enabled/reset variants
- Register / pipeline register
- SRAM 1P / SRAM 2P / ROM / FIFO / Register File / CAM
- PLL / Divider / ICG
- Clock / Reset
- 2FF / 3FF synchronizers
- edge/pulse synchronizers
- Gray encode/decode
- asynchronous FIFO representation
- logic cloud / omitted combinational logic
- input/output ports
- text/callout/annotation

Symbol geometry must be parametric or stable vector geometry; raster assets must not carry core semantics.

## GUI shell
Expected major areas:
- Ribbon / structured toolbar
- Library/search panel
- Hierarchy panel
- central CAD canvas
- Inspector/property panel
- Status/Problems area
- optional JSON/style/AI panels

## Explicit vs implicit operations

Allowed implicit operations only for lightweight derived updates: redraw, bounding-box refresh, spatial-index refresh, local port-position recomputation, local selection handles.

Normal Move/Resize/Connect/Delete must not automatically:
- auto-layout unrelated symbols;
- refit parent module frames;
- resize ancestor modules;
- reroute unrelated nets;
- reorder children;
- normalize user-authored positions;
- rewrite unrelated style values.

Explicit commands only:
- Auto Layout
- Fit Module to Contents
- Align
- Distribute
- Match Size
- Route Selected Nets
- Route All Nets
- Normalize Style

## Non-functional requirements
- Correctness: local changes remain local unless explicit broader scope.
- Performance: pan/zoom/drag remain responsive on large documents.
- Recoverability: deterministic undo/redo; invalid operations do not corrupt document.
- Testability: CAD Core testable without browser.
- AI-operability: AI manipulates domain commands and structured data, not screenshots alone.
