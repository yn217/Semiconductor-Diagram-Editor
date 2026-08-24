# Routing, Layout, and DRC Specification

## Separation of concerns
Routing, layout, and DRC are separate services.
- Router computes routes.
- Layout computes suggested/explicit positions.
- DRC reports violations.
- None silently mutates authoritative document.

Application layer decides whether results are previewed/applied.

## Orthogonal router
Minimum requirements:
- horizontal/vertical segments;
- zero-length removal;
- duplicate-point removal;
- bend minimization objective;
- obstacle avoidance;
- port approach direction;
- junction support;
- multi-target nets;
- deterministic result for identical inputs.

## Routing scope
After normal edit:
- reroute only affected nets;
- do not reroute all document nets;
- do not move unrelated symbols.

Explicit `Route All` may operate globally.

## Routing cost model
At minimum score:
- obstacle collision: forbidden/highest penalty;
- symbol overlap: forbidden;
- port-body overlap: forbidden except own endpoint;
- bend count;
- path length;
- very short segments;
- wire crossings;
- label collisions where available.

Cost terms configurable/testable.

## Layout
Explicit commands:
- Align Left/Center/Right
- Align Top/Middle/Bottom
- Distribute Horizontal
- Distribute Vertical
- Match Width
- Match Height
- Match Size
- Fit Module to Contents
- Auto Layout

Normal move/resize must not invoke them.

## Module frame policy
A module frame is persistent geometry unless explicit fit/layout command changes it.
Moving/resizing a child must not alter current module frame, parent frame, or ancestor frames.
`Fit Module to Contents` is an explicit transaction.

## Geometry DRC
Required rule IDs:
- `SYMBOL_SYMBOL_OVERLAP`
- `WIRE_SYMBOL_OVERLAP`
- `WIRE_PORT_BODY_OVERLAP`
- `WIRE_LABEL_OVERLAP`
- `WIRE_CROSSING`
- `PORT_ENDPOINT_MISMATCH`
- `UNCONNECTED_REQUIRED_PORT`
- `ZERO_LENGTH_SEGMENT`
- `VERY_SHORT_SEGMENT`
- `EXCESSIVE_BENDS`
- `OUTSIDE_MODULE`
- `MODULE_CONTENT_OVERFLOW`
- `LABEL_OVERLAP`
- `DUPLICATE_ENTITY_ID`

Curved symbols may use conservative rectangular/segmented approximations where exact curves are unnecessary.

## Semantic DRC
Framework must allow:
- `FF_STAGE_MISMATCH`
- `CDC_LOGIC_BETWEEN_SYNC_FF`
- `CDC_RECONVERGENCE_RISK`
- `CLOCK_DOMAIN_MISMATCH`
- `RESET_DOMAIN_MISMATCH`
- width/direction mismatch.

Results report rule ID, severity, involved entity IDs, message, optional suggested fix, optional location/bounds.

## DRC execution
Two levels:
- fast incremental checks after local edits;
- full DRC on explicit request/CI.

Full DRC must be runnable headlessly.
