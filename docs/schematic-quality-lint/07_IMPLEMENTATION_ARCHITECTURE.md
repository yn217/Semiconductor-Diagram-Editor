# Implementation Architecture

## 1. Separation of concerns

Do not derive pipeline timing from rendered pixel positions. Geometry is a visualization property; stage/latency is a semantic graph property.

Recommended layers:

```text
Diagram JSON
  -> Semantic Graph
  -> Timing Graph
  -> Stage/Latency Solver
  -> Rule Engine
  -> Findings/Metrics
  -> Renderer Overlay / Problems UI / CLI
```

## 2. Timing graph construction

Normalize all connections into directed edges from source port to destination port.

Each graph node SHALL have an instance-path-qualified ID.

Examples:

`/top/u_exec/r1.Q`

not merely:

`r1.Q`

## 3. Sequential boundary representation

Internally, it is useful to model register count or cycle weight on graph edges/nodes. The classic retiming formulation models a synchronous circuit as a graph with nonnegative register counts on edges. This is a useful conceptual basis even though this tool is not itself a retiming tool.

For the implementation, choose one canonical convention and keep it consistent:

- sequential node contributes latency when traversing output, OR
- edge leaving sequential node carries weight 1.

Do not mix conventions.

## 4. Static fixed-latency propagation

For a DAG region:

1. Topologically sort.
2. Initialize selected origin(s) to stage 0 / latency 0.
3. Propagate timing state.
4. At every join, compare incoming states before producing output state.
5. Add element latency.
6. Store predecessor evidence for diagnostics.

If incoming fixed arrivals differ at a strict join, emit PIPE-001.

For a valid aligned join after confirmation/exception handling, output arrival may use the common arrival value plus the node latency.

Do NOT silently use `max()` to hide a mismatch unless the semantic model explicitly describes buffering/stalling that makes this correct.

## 5. Reconvergence algorithm

A practical Phase-1 approach:

- During propagation, attach `originSet` and bounded predecessor summaries.
- At each multi-input node, intersect origin sets.
- For each common origin/alignment group, compare arrival cycles.
- Report path evidence for the earliest common relevant origin.

A later implementation may use dominator/post-dominator analysis to identify split/reconvergence pairs more explicitly.

## 6. Path latency query

For source S and target T:

- enumerate or symbolically summarize feasible paths,
- accumulate latency type,
- preserve MUX/condition labels,
- avoid exponential path explosion by merging equivalent `(node, latency, condition-class)` states,
- cap explicit path enumeration and return aggregate sets/ranges when necessary.

## 7. Variable/unknown latency lattice

Use a small timing lattice rather than forcing integers.

Suggested ordering/result types:

```text
Fixed(n)
Range(min,max)
Variable(min?)
Unknown
CDC(domainA,domainB)
```

Composition examples:

- Fixed(2) + Fixed(1) = Fixed(3)
- Fixed(2) + Range(1,3) = Range(3,5)
- Fixed(2) + Variable(1) = Variable(3)
- anything + Unknown = Unknown

Join compatibility MUST be semantics-aware.

## 8. Hierarchical summaries

For each module definition, compute or store a map:

`input_port -> output_port -> latency summary`

Cache by:

- module content hash,
- timing configuration hash,
- evaluator version.

Instance-specific overrides invalidate only affected summaries.

## 9. Rule engine

Rules SHOULD be pure functions over:

- semantic graph,
- timing results,
- geometry results,
- config.

A finding ID SHOULD remain stable across reruns when the same target and issue remain.

## 10. CLI

Recommended commands:

```text
schematic-lint check design.json
schematic-lint latency design.json --from top.in_a --to top.out_y
schematic-lint stages design.json --origin top.in_a
schematic-lint joins design.json
```

Machine-readable JSON output is mandatory for CI integration.

## 11. UI integration

Problems panel columns:

- Severity
- Rule
- Module/Path
- Element/Net
- Actual
- Expected
- Message

Click -> focus target and show evidence overlay.

## 12. Performance target

Phase 1 target for interactive use:

- recompute only affected subgraph after local edits,
- avoid full rerender for timing analysis,
- analysis should be fast enough to run after mouse-up / apply, not during every pointer move.

This matches the desired editor interaction where routing and expensive recomputation occur after the drag is committed.
