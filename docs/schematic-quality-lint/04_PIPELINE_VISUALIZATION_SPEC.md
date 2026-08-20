# Pipeline Visualization Specification

## 1. Objective

The diagram should let an engineer understand pipeline depth visually before opening a detailed report.

The visualization MUST make FF/register stages obvious without overwhelming the original schematic.

## 2. Stage display modes

Provide at least four modes.

### Off
No pipeline overlay.

### Compact
Show stage badges only.

Example:

`S0  S1  S2  S3`

### Stage Bands
Draw vertical stage regions for left-to-right flow.

```text
|  S0  |  S1  |  S2  |  S3  |
```

For top-to-bottom flow, use horizontal bands.

### Path Analysis
Highlight selected source-to-target paths and annotate cumulative latency.

## 3. FF stage notation

Each FF/register symbol SHOULD optionally show a compact stage marker.

Examples:

```text
FF
S2
```

or

```text
DFF [2]
```

The implementation SHOULD prefer unobtrusive badges rather than embedding large text inside standard logic symbols.

## 4. Parallel row comparison

When upper and lower datapaths run left-to-right, stage bands SHALL span the whole selected analysis region so vertical comparison is immediate.

Example:

```text
       S0        S1        S2        S3
Upper  Logic ->  FF ->     FF ->     AND
Lower  Logic ->  FF ----------------> AND
                               ^ mismatch
```

If the lower signal arrives one stage early, the shorter branch SHOULD be highlighted and annotated `+1 stage required` as a diagnostic suggestion.

## 5. Net latency labels

Optional net annotation:

- `S2`
- `L=3cy`
- `FF=2`

The user can independently toggle:

- Stage index
- FF depth
- Fixed latency

Do not force all three labels simultaneously.

## 6. Join markers

At a multi-input join, show one of:

- aligned check mark,
- mismatch warning marker,
- unknown-latency marker,
- variable-latency marker.

Clicking the marker opens the path comparison report.

## 7. Latency explorer

Interaction:

1. Select `Latency Analysis`.
2. Click source port/net.
3. Click destination port/net.
4. Tool highlights all feasible paths.
5. Report fixed/range/variable latency.

For conditional paths, show per-condition or per-MUX-input latency.

## 8. Module summary badge

Collapsed module instances MAY display a latency summary when a contract is available.

Example:

```text
u_decode
latency: 3cy
```

For multiple I/O relations, do not show one misleading number; show `latency map` or a selected interface path summary.

## 9. Pipeline table

Provide a table view for selected region:

```text
Signal        Origin   Stage   FF depth   Latency    Status
req_data      in_req   S3      3          3cy        OK
req_valid     in_req   S2      2          2cy        MISMATCH
req_id        in_req   S3      3          3cy        OK
```

## 10. Visualization must not imply false certainty

Use distinct display states:

- known fixed stage,
- variable,
- unknown,
- CDC boundary.

Never draw a precise `S4` after an unknown-latency macro unless the analysis uses an explicitly declared contract.
