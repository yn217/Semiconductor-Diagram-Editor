# Research / Standards References

This specification intentionally combines schematic readability research with hardware pipeline/latency representations.

## Pipeline / latency representation

### CIRCT Pipeline Dialect
CIRCT explicitly models unscheduled pipelines, scheduled stages, stage-crossing values, register materialization, and multi-cycle operation latency. This is a useful reference for keeping stage structure separate from rendered appearance.

- https://circt.llvm.org/docs/Dialects/Pipeline/
- https://circt.llvm.org/docs/Dialects/Pipeline/RationalePipeline/
- https://circt.llvm.org/docs/Passes/

### CIRCT Seq Dialect
Provides explicit sequential operations such as registers, shift registers, FIFOs, memories, and read latency attributes.

- https://circt.llvm.org/docs/Dialects/Seq/
- https://circt.llvm.org/docs/Dialects/Seq/RationaleSeq/

### CIRCT ESI
`esi.stage` represents an elastic pipeline register and is explicitly described as useful for latency balancing. This is relevant for separating fixed pipeline depth from elastic transaction latency.

- https://circt.llvm.org/docs/Dialects/ESI/

### Leiserson & Saxe — Retiming Synchronous Circuitry
A classic graph formulation of synchronous circuits uses nonnegative register counts on graph edges. The proposed analyzer is not a retiming engine, but the graph/register-count model is a strong conceptual foundation.

- C. E. Leiserson, J. B. Saxe, "Retiming Synchronous Circuitry"
- PDF mirror used for review: https://www.cs.columbia.edu/~CS6861/handouts/leiserson-algorithmica-88.pdf

### Intel / Altera HLS pipeline integration
Intel HLS documentation describes balancing parallel path latency by inserting buffering when integrating fixed-latency RTL modules into a pipeline. This directly supports the need to reason about path latency, not only visible FF symbols.

- Search title: "Integration of an RTL Module into the HLS Pipeline"
- Intel/Altera HLS Compiler Pro Edition Reference Manual

### AMD Vivado Design Methodology — Balance Latency
AMD documentation discusses balancing latency by adding pipeline stages and the tradeoff of adding registers on wide datapaths versus control paths.

- Search title: "Balance Latency - UG949"
- https://docs.amd.com/

## Path balancing literature

Although some path-balancing literature targets Single Flux Quantum (SFQ) technology, its formal notion of equalizing logic/pipeline depth at multi-input gates is useful as an analogy for the diagram analyzer's stage-mismatch rule.

### PBMap
- G. Pasandi, M. Pedram, "PBMap: A Path Balancing Technology Mapping Algorithm for Single Flux Quantum Logic Circuits"
- arXiv:1812.10006
- https://arxiv.org/abs/1812.10006

### SFQmap
- G. Pasandi, M. Pedram, "SFQmap: A Technology Mapping Tool for Single Flux Quantum Logic Circuits"
- Describes path balancing where fanins with unequal logic levels require balancing DFFs.

Important limitation: SFQ's requirement is technology-specific. For ordinary CMOS RTL, unequal register stages are not universally illegal; the proposed linter reports an error only when signals are declared/derived to represent the same transaction at a same-cycle combinational join.

## Schematic / graphical standards

Potential normative/reference inputs for symbol and diagram rules:

- IEC 60617 — graphical symbols for diagrams
- ISO/IEC 81714 — design of graphical symbols and CAD-oriented symbol handling
- IEEE 91/91a — logic symbols (legacy/inactive reference)
- IEEE 991 — logic circuit diagrams (legacy/inactive reference)

The implementation should verify licensing and redistribution restrictions before embedding standard symbol geometry directly. Reference-driven rules may be implemented without redistributing copyrighted standard text/artwork.

## Graph drawing / schematic aesthetics

Useful metric families:

- edge crossing count,
- crossing density,
- bend count,
- orthogonal route detour,
- alignment,
- spacing regularity,
- node overlap,
- label collision,
- preferred signal-flow direction.

These should be used as independent metrics and calibrated against human review rather than hidden behind one score from day one.
