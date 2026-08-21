# Semiconductor Schematic Quality Lint Specification

## 1. Scope

This specification defines static quality checks for semiconductor-oriented schematics and specification diagrams. It is not a replacement for RTL lint, CDC, STA, LVS, or physical DRC. Its purpose is to answer:

> Is the hardware diagram easy to follow, difficult to misread, structurally consistent, and explicit enough to review pipeline timing and hierarchy?

Target content includes modules, ports, nets, junctions, MUXes, registers, logic, memories, FIFOs, CDC structures, clock/reset blocks, and hierarchical module frames.

## 2. Quality dimensions

The linter SHALL report independent metrics instead of relying only on one opaque total score.

1. Symbol compliance
2. Port geometry
3. Signal-flow consistency
4. Placement / alignment
5. Routing readability
6. Label readability
7. Hierarchy clarity
8. Clock/reset clarity
9. Pipeline-stage clarity
10. Latency consistency
11. CDC / variable-latency annotation quality

## 3. Determinism

Given identical diagram JSON, rule configuration, and evaluator version, results MUST be deterministic.

Each finding MUST contain:

- rule ID,
- severity,
- involved element/net/path IDs,
- numeric actual value when applicable,
- expected/threshold value,
- human-readable explanation,
- suggested remediation,
- source geometry or timing evidence.

## 4. Symbol checks

### SYMBOL-001 Reference geometry
Standardizable symbols SHOULD be compared against normalized reference geometry.

Useful comparison dimensions:

- contour difference,
- aspect ratio,
- port side,
- normalized port coordinate,
- stroke width,
- label clearance,
- internal glyph position.

Reference geometry SHOULD be represented as SVG/path geometry rather than raster images when possible.

### SYMBOL-002 Aspect ratio
Default thresholds:

- <= 5% deviation: PASS
- >5% and <=10%: WARNING
- >10%: ERROR or project-specific warning

### SYMBOL-003 Port position
Normalized port positions SHALL be checked per symbol type.

Example MUX convention:

- data inputs: left,
- output: right,
- select: bottom,
- optional enable/control: configured control side.

### SYMBOL-004 Semantic discriminability
Different semantic classes SHOULD remain visually distinguishable. Examples include comparator vs. logic gate, combinational cloud vs. module, register vs. memory.

## 5. Flow checks

### FLOW-001 Preferred direction
The default main data-flow direction is left-to-right.

A document MAY override this to top-to-bottom.

### FLOW-002 Backward edge
A normal datapath net drawn opposite the configured flow direction SHOULD generate a warning.

Exempt semantics may include:

- feedback,
- ready/ack,
- credit return,
- interrupt/status return,
- explicit loop-carried path.

### FLOW-003 Stage monotonicity
Along a normal forward datapath, displayed stage numbers MUST NOT decrease unless the path crosses an explicitly marked hierarchy/analysis boundary or is a feedback path.

## 6. Routing checks

### ROUTE-001 Wire crossing
Count geometrical crossings excluding explicit junctions.

### ROUTE-002 Crossing density

`crossing_density = crossing_count / max(net_count, 1)`

Use as a comparison metric; do not use one universal hard threshold for every diagram size.

### ROUTE-003 Bend count
Report bends per net and total bends.

Default guidance:

- 0-2: normal,
- 3: review,
- >=4: warning unless justified by fanout/hierarchy.

### ROUTE-004 Detour ratio

`detour = actual_orthogonal_length / manhattan_shortest_length`

Suggested defaults:

- <=1.25 PASS
- <=1.50 ACCEPTABLE
- <=2.00 WARNING
- >2.00 ERROR/WARNING configurable

### ROUTE-005 Very-short segment
Short stubs caused by poor routing SHOULD be detected.

### ROUTE-006 Zero-length segment
Zero-length route segments are ERROR.

### ROUTE-007 Non-target symbol intersection
A net MUST NOT cross through unrelated symbols unless explicitly allowed by the drawing style.

### ROUTE-008 Net overlap
Unrelated nets SHOULD NOT share a long collinear segment without an intentional bus/bundle representation.

### ROUTE-009 Junction ambiguity
A branch/junction MUST be visually distinguishable from a crossing.

## 7. Placement checks

### PLACE-001 Component overlap
Unintentional symbol overlap is ERROR.

### PLACE-002 Minimum spacing
Project-configurable minimum spacing SHALL be enforced between unrelated components.

### PLACE-003 Alignment
Rows/columns of semantically related elements SHOULD have low alignment RMS error.

### PLACE-004 Equal spacing
For repeated pipeline stages, register arrays, or parallel datapaths, spacing consistency SHOULD be measured using variance or coefficient of variation.

### PLACE-005 Stage-column coherence
Elements assigned to the same pipeline stage SHOULD visually cluster in the same stage band/column unless intentionally expanded.

## 8. Labels

Detect:

- text-text overlap,
- text-wire overlap,
- text-symbol overlap,
- clipping,
- ambiguous duplicate labels,
- bit-width label placement errors,
- stage label collisions.

## 9. Hierarchy

Nested module contents MUST remain within module boundaries in expanded mode.

Hierarchy navigation and analysis MUST identify instances by instance path/ID, not by module definition name alone.

Recommended canonical path:

`/top/u_cpu/u_execute/u_alu`

## 10. Pipeline-quality integration

The diagram-quality linter SHALL consume results from the pipeline latency analyzer.

It MUST be able to flag:

- inconsistent visible FF stage counts on parallel branches,
- stage mismatch at reconvergent logic,
- latency mismatch between data and associated valid/control,
- inconsistent stage labeling,
- hidden fixed-latency blocks without annotations,
- path latency unknown where the drawing claims a fixed pipeline.

Detailed semantics are defined in `02_PIPELINE_STAGE_LATENCY_ANALYSIS_SPEC.md`.
