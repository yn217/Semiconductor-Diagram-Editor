# Pipeline Stage and Latency Analysis Specification

## 1. Goal

The analyzer SHALL make pipeline structure explicit enough that an engineer can answer, mechanically:

1. How many FF/register stages does this signal pass through?
2. At what pipeline stage is this signal at each point in the diagram?
3. Do two or more inputs to a logic operation correspond to the same transaction/cycle?
4. Are upper and lower parallel datapaths stage-balanced before reconvergence?
5. What is the fixed latency from a selected input to a selected output?
6. Which element(s) cause a latency difference?
7. Is a latency value known, fixed, ranged, or variable?
8. Are data, valid, tag, address, mask, metadata, and control paths aligned?

## 2. Why FF count alone is insufficient

The analyzer MUST distinguish the following quantities.

### 2.1 Explicit FF depth
Number of visible or structurally declared FF/register boundaries traversed.

### 2.2 Logical stage index
Pipeline stage number relative to an analysis origin.

### 2.3 Fixed cycle latency
Total fixed latency in cycles, including:

- FF/register boundaries,
- fixed-latency macros,
- memories with declared read latency,
- fixed-latency arithmetic/IP.

### 2.4 Variable latency
A FIFO, ready/valid block, cache, arbitration path, or variable-latency IP may not have a single static cycle count.

Such a path MUST NOT be silently assigned an arbitrary stage count.

## 3. Timing graph

Build a directed timing/dataflow graph:

`G = (V, E)`

Vertices include:

- ports,
- combinational operations,
- sequential elements,
- module boundary proxies,
- memory/FIFO/IP timing nodes,
- explicit pipeline boundaries.

Edges represent value flow.

Each edge/path segment SHALL carry timing state.

Minimum timing state:

```text
clockDomain
ffDepth
fixedLatencyCycles
stageIndex
latencyKind = combinational | fixed | ranged | variable | unknown
transactionGroup
validityCondition
```

## 4. Stage propagation

### 4.1 Combinational element
A pure combinational element adds:

- FF depth: +0
- fixed latency: +0 cycles
- stage index: unchanged

### 4.2 One-cycle register/FF
A normal register adds:

- FF depth: +1
- fixed latency: +1 cycle
- stage index: +1

### 4.3 N-stage register chain
Adds N to FF depth, fixed latency, and stage index.

### 4.4 Fixed-latency macro
If an element declares `fixedLatencyCycles=N`, add N to fixed latency.

Whether it adds to **visible FF depth** depends on the element's representation. A macro may hide internal registers.

### 4.5 Memory read
Memory read latency MUST be explicitly declared or classified as unknown.

Examples:

- asynchronous read: 0 fixed cycles if modeled combinationally,
- registered read: 1 cycle,
- two-stage SRAM wrapper: 2 cycles.

### 4.6 FIFO / elastic channel
Default timing classification is VARIABLE unless a fixed-latency contract is explicitly supplied.

## 5. Analysis origins

A stage number is meaningless without an origin.

The analyzer SHALL support:

- document input port as stage 0,
- selected net/port as stage 0,
- selected register output as stage 0,
- module input as local stage 0,
- transaction-group origin as stage 0.

The UI MUST display the selected origin.

## 6. Join consistency

### 6.1 Definition
A **timing join** is a combinational operation whose output depends on two or more timing-sensitive inputs.

Examples:

- AND/OR/XOR,
- adder/subtractor,
- comparator,
- MUX data vs. required control/select alignment,
- concatenation used as one transaction,
- address + write data + byte enable,
- data + valid/tag/metadata bundle.

### 6.2 PIPE-001 Join stage mismatch
For inputs belonging to the same transaction/alignment group, fixed-latency arrivals MUST match unless an exception is declared.

For inputs `i`:

`mismatch = max(arrivalCycle_i) - min(arrivalCycle_i)`

Default:

- 0 cycles: PASS
- >=1 cycle: ERROR for strict same-cycle logic

### 6.3 Example

```text
Upper:  IN_A -> Logic -> FF -> FF ---------+
                                           +-> AND -> OUT
Lower:  IN_B -> Logic -> FF ---------------+
```

Upper arrival = 2 cycles.
Lower arrival = 1 cycle.

Result:

```text
ERROR PIPE-001
Join u_and0 has stage mismatch.
IN_A path arrival: stage 2
IN_B path arrival: stage 1
Difference: 1 cycle
Suggested action: inspect missing/extra pipeline register or declare intentional multicycle alignment behavior.
```

## 7. Reconvergence analysis

A branch that diverges and later reconverges SHALL be analyzed for latency equality.

Algorithm outline:

1. Identify split/fanout point.
2. Track descendant paths.
3. Detect common downstream join.
4. Compute fixed latency per branch.
5. Compare arrivals.
6. Report mismatch and the first divergent latency-causing element.

### PIPE-002 Reconvergent path imbalance
Parallel branches derived from the same transaction source SHOULD have equal arrival cycle at a strict reconvergence point.

This rule is particularly important for top/bottom parallel paths in datapath drawings.

## 8. Transaction / alignment groups

Absolute stage equality across unrelated primary inputs can be misleading. The model SHALL support **alignment groups**.

Examples:

- `{data, valid}`
- `{addr, wdata, wstrb, write_valid}`
- `{operand_a, operand_b}`
- `{payload, tag}`
- `{request, request_id}`

A group indicates signals that describe the same logical transaction/epoch and SHOULD arrive consistently at declared joins.

## 9. Data and control alignment

### PIPE-003 Data/valid mismatch
A data path and its valid indication MUST have compatible latency semantics.

### PIPE-004 Data/tag mismatch
Payload and tag/ID/metadata paths MUST remain aligned when declared as the same transaction group.

### PIPE-005 MUX select alignment
MUX select timing SHALL be checked relative to the data item it selects when a strict-cycle relationship is declared.

The analyzer MUST NOT assume every select signal has the same source stage as every data input. Instead, the design may declare:

- `alignWith = data_transaction`,
- `requiredAtStage = N`, or
- no static relation.

## 10. Input-to-output latency queries

The analyzer SHALL support queries such as:

```text
latency(input=A, output=Y)
```

Return:

- shortest fixed latency,
- longest fixed latency,
- all distinct fixed latencies if multiple conditional paths exist,
- unknown/variable markers,
- FF depth,
- path summary,
- clock domain(s),
- conditions/MUX branches.

### 10.1 Example output

```text
A -> Y
Fixed latency: 4 cycles
Visible FF depth: 3
Hidden macro latency: 1 cycle
Clock domain: core_clk
Path:
A -> u_decode -> r0 -> u_mul(latency=1) -> r1 -> r2 -> Y
```

## 11. Multiple conditional paths

For MUX/conditional data paths, report a latency set.

Example:

```text
Input A -> Output Y: 2 cycles
Input B -> Output Y: 4 cycles
```

If both may represent the same output transaction semantics, generate a warning unless variable/conditional latency is intentional and documented.

### PIPE-006 Output latency inconsistency
Different selectable input paths to one output SHOULD have a consistent latency when the interface contract expects fixed latency.

## 12. Module latency contracts

A module definition MAY declare a latency contract per input/output relation.

Example:

```json
{
  "from": "in_data",
  "to": "out_data",
  "latency": { "kind": "fixed", "cycles": 3 }
}
```

The analyzer SHALL compare internal derived latency with declared contracts when internal detail is available.

### PIPE-007 Contract mismatch
Derived and declared latency differ.

## 13. Hierarchical analysis

Two modes SHALL exist.

### 13.1 Black-box mode
Use module latency contracts without expanding internals.

### 13.2 Flattened timing mode
Traverse internal definitions and instance paths to compute path latency.

Results MUST retain instance path provenance.

## 14. Clock domains

Stage comparison is directly meaningful only inside compatible clock domains.

### PIPE-008 Cross-domain stage comparison
Do not report ordinary stage mismatch across CDC boundaries. Instead classify the path as CDC/async and defer to CDC semantics.

For rational synchronous clock relationships, future extensions MAY support time-based rather than cycle-index comparison.

## 15. Feedback paths

Feedback paths MUST be explicitly identified or inferred where safe.

A feedback edge may reduce visual X coordinate and may return to an earlier conceptual stage, so left-to-right stage monotonicity checks SHALL exclude it.

However, cycle register count MUST remain analyzable to avoid zero-delay combinational cycles.

## 16. Enables, stalls, bubbles, and handshakes

A clock-enabled register still represents a sequential boundary, but data may not advance every physical cycle.

Therefore static analysis SHALL distinguish:

- structural stage depth,
- nominal fixed latency,
- transaction latency under stalls.

Ready/valid or elastic pipelines MAY have variable wall-clock latency while retaining a structural stage depth.

## 17. Latency kind

Every path summary SHALL classify latency:

- `fixed`
- `range`
- `variable`
- `unknown`

Never convert `unknown` into 0.

## 18. Key rule set

- PIPE-001 Multi-input join stage mismatch
- PIPE-002 Reconvergent path imbalance
- PIPE-003 Data/valid mismatch
- PIPE-004 Data/metadata mismatch
- PIPE-005 Control/select stage mismatch
- PIPE-006 Conditional output latency inconsistency
- PIPE-007 Module latency contract mismatch
- PIPE-008 Invalid cross-domain comparison
- PIPE-009 Unknown latency in fixed-latency region
- PIPE-010 Stage label discontinuity
- PIPE-011 Visible FF depth differs from declared stage count
- PIPE-012 Unbalanced parallel pipeline rows
- PIPE-013 Latency range exceeds interface contract
- PIPE-014 Combinational cycle without sequential boundary

## 19. Diagnostics should explain the difference

Bad:

`Stage mismatch.`

Required:

```text
PIPE-002: Reconvergent pipeline mismatch
Join: /top/u_exec/u_cmp
Common origin: /top/in_valid
Upper path: 3 cycles, 3 visible FFs
Lower path: 2 cycles, 2 visible FFs
Delta: +1 cycle on upper path
First latency divergence:
  upper /top/u_exec/r_stage2 (+1)
No CDC or variable-latency exception applies.
```

## 20. Auto-fix policy

The analyzer MUST NOT automatically insert/delete functional FFs by default because this changes hardware behavior.

Allowed actions:

- propose a candidate register insertion location,
- highlight the shorter path,
- show required balancing delta,
- generate a preview-only patch when explicitly requested,
- add/document latency annotations.

Automatic semantic changes require explicit user confirmation and downstream RTL review.
