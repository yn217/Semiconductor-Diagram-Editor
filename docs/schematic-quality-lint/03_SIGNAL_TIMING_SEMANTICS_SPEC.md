# Signal Timing Semantics Specification

## 1. Purpose

This document defines how different schematic element types contribute to stage count and latency. The goal is to prevent incorrect analysis caused by treating every box as either zero or one cycle.

## 2. Timing properties per element

Each element type SHOULD expose:

```text
sequentialKind
clockDomain
visibleFFStages
fixedLatencyCycles
minLatencyCycles
maxLatencyCycles
latencyKind
throughputInitiationInterval
mayStall
isElastic
isCDC
```

## 3. Recommended defaults

### Combinational logic

- visibleFFStages = 0
- fixedLatencyCycles = 0
- latencyKind = fixed

Examples: AND, OR, XOR, MUX, comparator, combinational cloud, adder when explicitly modeled as combinational.

### DFF / register

- visibleFFStages = 1
- fixedLatencyCycles = 1
- latencyKind = fixed

### Register chain N

- visibleFFStages = N
- fixedLatencyCycles = N

### Pipelined arithmetic IP

Must declare latency. Example multiply latency 3:

- visibleFFStages = configurable based on drawing detail
- fixedLatencyCycles = 3

### SRAM / ROM

No universal assumption. The symbol/instance must declare its read latency contract.

### FIFO

Default:

- structural buffering depth: known if configured
- transaction latency: variable
- latencyKind = variable

A fixed-latency FIFO-like delay line may override this.

### CDC synchronizer

For a 2FF synchronizer:

- visibleFFStages = 2
- nominal destination-domain structural stages = 2
- cross-domain transaction latency classification = CDC-specific, not ordinary fixed source-domain latency

Do not compare the source stage number directly with destination stage number.

### ICG
Clock infrastructure is not a data-pipeline latency element.

## 4. Clock enable

A register with clock enable is still one sequential stage. However, wall-clock latency depends on enable behavior.

Store both:

- `structuralLatencyCycles = 1`
- `transactionLatencyKind = variable_if_enable_can_hold`

For ordinary enabled pipeline registers whose enable is a synchronous global stall and whose data/control move together, a project MAY treat the pipeline as stage-consistent while marking actual elapsed cycles as stall-dependent.

## 5. Valid/ready channels

For elastic channels, track:

- stage/buffer depth,
- data/valid association,
- minimum latency,
- whether latency is variable,
- throughput/II if known.

Do not issue PIPE-001 based solely on numeric fixed-cycle comparison when either input is variable-latency unless a synchronization contract exists.

## 6. Multi-cycle operations

A multi-cycle operation SHALL declare one of:

```text
fixed N
range min..max
variable
unknown
```

A hidden fixed latency must still advance `fixedLatencyCycles` even if the box has no visible FF icons.

## 7. Combinational delay vs cycle latency

This linter is primarily cycle/stage based. Optional combinational delay may be stored separately:

```text
estimatedDelayPs
criticalPathClass
```

Do not combine ps delay and cycle latency into one field.

## 8. Source epoch / transaction identity

Stage alignment only matters when two signals are expected to describe the same logical transaction.

The model MAY use:

```json
{
  "alignmentGroup": "req0",
  "role": "payload"
}
```

Related roles:

- payload
- valid
- ready
- tag
- ID
- address
- mask
- control
- select
- metadata

## 9. Unknown semantics

If the tool cannot determine whether a block is combinational or sequential, it SHALL return `unknown`, not assume zero cycles.

Unknown timing inside a region declared `fixedLatencyRequired=true` SHALL be warning/error.
