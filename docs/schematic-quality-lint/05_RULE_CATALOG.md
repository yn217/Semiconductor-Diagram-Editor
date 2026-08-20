# Rule Catalog

## Severity conventions

- ERROR: likely semantic/timing misunderstanding or structurally invalid representation.
- WARNING: readability or likely pipeline inconsistency requiring review.
- INFO: recommendation / metric / non-blocking improvement.

## Pipeline rules

| ID | Default | Description |
|---|---|---|
| PIPE-001 | ERROR | Multi-input logic join has unequal fixed arrival stages within one alignment group |
| PIPE-002 | ERROR | Reconvergent branches from common origin are stage-imbalanced |
| PIPE-003 | ERROR | Data and valid are misaligned |
| PIPE-004 | ERROR | Data and tag/ID/metadata are misaligned |
| PIPE-005 | WARNING | MUX/control signal timing does not satisfy declared alignment contract |
| PIPE-006 | WARNING | Different selectable paths produce inconsistent output latency |
| PIPE-007 | ERROR | Internal derived module latency violates declared latency contract |
| PIPE-008 | INFO | Ordinary stage comparison stopped at CDC boundary |
| PIPE-009 | WARNING | Unknown latency exists inside fixed-latency-required region |
| PIPE-010 | WARNING | Stage labels are discontinuous or non-monotonic on normal forward flow |
| PIPE-011 | WARNING | Visible FF depth and declared pipeline stage count disagree |
| PIPE-012 | WARNING | Parallel visual pipeline rows are not stage balanced |
| PIPE-013 | ERROR | Derived latency range exceeds interface contract |
| PIPE-014 | ERROR | Directed combinational cycle has no sequential boundary |
| PIPE-015 | INFO | Path contains hidden macro latency not visible as FF symbols |
| PIPE-016 | WARNING | Input-to-output fixed latency differs from documented value |

## Routing / layout rules

| ID | Default | Description |
|---|---|---|
| ROUTE-001 | WARNING | Excessive wire crossing |
| ROUTE-002 | INFO | Crossing density metric |
| ROUTE-003 | WARNING | Excessive bend count |
| ROUTE-004 | WARNING | Excessive route detour |
| ROUTE-005 | WARNING | Very short route segment |
| ROUTE-006 | ERROR | Zero-length route segment |
| ROUTE-007 | ERROR | Net crosses unrelated symbol interior |
| ROUTE-008 | WARNING | Unrelated net segments overlap |
| ROUTE-009 | WARNING | Junction/crossing is visually ambiguous |
| PLACE-001 | ERROR | Unintended component overlap |
| PLACE-002 | WARNING | Component spacing below threshold |
| PLACE-003 | INFO | Alignment error exceeds preferred tolerance |
| PLACE-004 | INFO | Repeated elements have irregular spacing |
| PLACE-005 | WARNING | Elements assigned to same stage are visually scattered |

## Label / symbol rules

| ID | Default | Description |
|---|---|---|
| SYMBOL-001 | WARNING | Standard symbol shape deviates from reference |
| SYMBOL-002 | WARNING | Aspect ratio outside preferred range |
| SYMBOL-003 | ERROR | Semantic port is on invalid side/position |
| SYMBOL-004 | WARNING | Symbol class is visually insufficiently discriminable |
| LABEL-001 | WARNING | Text overlaps text |
| LABEL-002 | WARNING | Text overlaps symbol |
| LABEL-003 | WARNING | Text is crossed by wire |
| LABEL-004 | ERROR | Important label is clipped |
| LABEL-005 | WARNING | Stage/latency label collides with diagram content |

## Clock/CDC rules

| ID | Default | Description |
|---|---|---|
| CLK-001 | ERROR | Clock net connected to incompatible semantic port |
| CDC-001 | ERROR | CDC boundary has no domain semantics |
| CDC-002 | WARNING | Synchronizer stage count is not visually/structurally identifiable |
| CDC-003 | ERROR | Combinational logic between declared synchronizer FF stages |
| CDC-004 | INFO | Static stage analysis intentionally terminates at CDC boundary |
