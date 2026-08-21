# Test and Acceptance Plan

## 1. Unit tests: timing primitives

Required tests:

1. combinational block adds 0 cycles
2. DFF adds 1 FF depth and 1 fixed cycle
3. N-register chain adds N
4. fixed-latency macro adds configured cycles
5. unknown latency remains unknown
6. variable latency remains variable
7. memory read latency uses explicit contract
8. CDC terminates ordinary stage comparison

## 2. Join tests

### Balanced two-input join

```text
A -> FF -> AND
B -> FF -> AND
```

Expected: no PIPE-001.

### Unbalanced two-input join

```text
A -> FF -> FF -> AND
B -> FF -------> AND
```

Expected: PIPE-001 delta=1.

### Three-input join

Arrivals 2,2,3 cycles.
Expected: mismatch with input-level evidence.

## 3. Reconvergence tests

```text
A -> split -> path1(2 FF) -> join
         \-> path2(1 FF) -> join
```

Expected: PIPE-002.

Also test:

- equal paths,
- nested reconvergence,
- reconvergence across hierarchy,
- feedback exclusion.

## 4. Data/valid tests

1. data=3cy valid=3cy -> PASS
2. data=3cy valid=2cy -> PIPE-003
3. both stallable elastic channel -> no false fixed mismatch

## 5. Conditional/MUX latency

1. both MUX data inputs latency 2 -> fixed output relation
2. A=2, B=4 -> PIPE-006 when output contract is fixed
3. A=2, B=4 -> allowed when output latency declared conditional/variable

## 6. Module contracts

- derived 3cy vs declared 3cy -> PASS
- derived 4cy vs declared 3cy -> PIPE-007
- black-box module uses contract
- flattened module matches black-box result

## 7. Input-to-output latency

Check exact path:

`input -> FF -> comb -> macro(2cy) -> FF -> output`

Expected:

- visible FF depth = 2
- fixed latency = 4 cycles

## 8. Stage visualization E2E

1. Open pipeline example.
2. Enable stage bands.
3. Verify S0/S1/S2 labels.
4. Create one extra FF on upper path.
5. Commit mouse-up.
6. Analyzer recomputes.
7. Join warning appears.
8. Click finding.
9. Both compared paths highlight.
10. Undo.
11. Warning disappears and stage labels revert.

## 9. Unknown / variable latency E2E

An unannotated custom block in a fixed-latency region must display `?`/unknown, not S0 continuation.

A FIFO must display variable-latency status and must not produce a bogus exact input-output latency.

## 10. Geometry lint tests

- crossing vs junction distinction
- bend count
- zero-length segment
- short segment
- symbol intersection
- text overlap
- stage label collision
- stage column alignment

## 11. Determinism

Run identical document 100 times.

Expected:

- identical findings,
- identical derived stage/latency data,
- stable finding IDs.

## 12. Incremental recomputation

Move a visual-only label.
Expected: no timing graph recomputation required.

Add one register to one path.
Expected: recompute downstream timing cone only, if incremental engine is implemented.

## 13. Phase-1 acceptance criteria

Must support:

- explicit DFF/register stage counting,
- stage propagation through combinational logic,
- fixed-latency element contracts,
- mismatch detection at multi-input joins,
- reconvergent branch mismatch,
- input-to-output latency query,
- data/valid alignment group,
- hierarchy-aware instance IDs,
- CDC stop condition,
- unknown/variable latency representation,
- problems panel evidence,
- stage overlay,
- JSON and CLI result output,
- no automatic semantic FF insertion without explicit approval.
