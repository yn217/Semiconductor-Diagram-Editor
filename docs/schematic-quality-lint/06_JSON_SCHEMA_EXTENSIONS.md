# JSON Schema Extensions for Pipeline / Latency Analysis

## 1. Document-level analysis defaults

```json
{
  "analysis": {
    "flowDirection": "left-to-right",
    "defaultClockDomain": "core_clk",
    "pipeline": {
      "enabled": true,
      "unknownLatencyPolicy": "warn",
      "strictJoinAlignment": true
    }
  }
}
```

## 2. Element timing model

```json
{
  "id": "u_mul",
  "type": "module_instance",
  "timing": {
    "latencyKind": "fixed",
    "fixedLatencyCycles": 3,
    "visibleFFStages": 0,
    "clockDomain": "core_clk",
    "throughputInitiationInterval": 1
  }
}
```

## 3. Register

```json
{
  "id": "r2",
  "type": "dff",
  "timing": {
    "latencyKind": "fixed",
    "fixedLatencyCycles": 1,
    "visibleFFStages": 1,
    "clockDomain": "core_clk"
  }
}
```

## 4. Memory

```json
{
  "id": "u_sram",
  "type": "sram1p",
  "timing": {
    "read": {
      "latencyKind": "fixed",
      "fixedLatencyCycles": 2
    },
    "clockDomain": "core_clk"
  }
}
```

## 5. Variable-latency FIFO

```json
{
  "id": "u_fifo",
  "type": "fifo",
  "timing": {
    "latencyKind": "variable",
    "minLatencyCycles": 1,
    "clockDomain": "core_clk",
    "isElastic": true,
    "mayStall": true
  }
}
```

## 6. Alignment groups

```json
{
  "signals": [
    { "name": "req_data", "alignmentGroup": "req", "role": "payload" },
    { "name": "req_valid", "alignmentGroup": "req", "role": "valid" },
    { "name": "req_id", "alignmentGroup": "req", "role": "tag" }
  ]
}
```

## 7. Join contract

```json
{
  "id": "u_add",
  "type": "adder",
  "timingContract": {
    "joinMode": "same-cycle",
    "inputs": ["a", "b"]
  }
}
```

## 8. Module latency contract

```json
{
  "definition": "decode_pipe",
  "latencyContracts": [
    {
      "from": "in_data",
      "to": "out_data",
      "latency": { "kind": "fixed", "cycles": 3 }
    },
    {
      "from": "in_valid",
      "to": "out_valid",
      "latency": { "kind": "fixed", "cycles": 3 }
    }
  ]
}
```

## 9. Intentional mismatch / multicycle exception

```json
{
  "analysisOverrides": [
    {
      "rule": "PIPE-001",
      "target": "/top/u_join",
      "mode": "suppress",
      "reason": "Inputs are explicitly sampled in separate control phases"
    }
  ]
}
```

Suppression reason SHOULD be mandatory.

## 10. Feedback annotation

```json
{
  "net": "retry_feedback",
  "semantic": "feedback",
  "analysis": {
    "excludeFromForwardFlow": true
  }
}
```

## 11. Derived analysis output

Derived values SHOULD NOT normally be persisted as authoritative source data. They may be cached with evaluator version.

Example:

```json
{
  "analysisResult": {
    "evaluatorVersion": "0.1.0",
    "port": "/top/u_alu/out",
    "origin": "/top/in_a",
    "stageIndex": 4,
    "visibleFFDepth": 3,
    "fixedLatencyCycles": 4,
    "latencyKind": "fixed"
  }
}
```
