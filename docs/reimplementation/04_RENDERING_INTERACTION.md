# Rendering and Interaction Specification

## Rendering goals
- fast pan/zoom;
- smooth drag;
- no unrelated entity movement;
- local incremental redraw;
- stable hit testing;
- deterministic visual layering;
- rendering independent of document ownership.

## Scene projection
CAD entities are projected into renderer objects. Renderer objects are disposable/reconstructable and keyed by stable entity IDs.

## Layer order
Recommended:
1. background
2. grid
3. module frames
4. nets
5. junctions
6. symbols
7. ports
8. labels
9. hover
10. selection
11. drag preview
12. guides/tool overlays

Layer order must be centrally defined.

## Drag lifecycle

```text
PointerDown
 -> determine hit target
 -> begin interaction
 -> pointer threshold exceeded
 -> drag preview starts
 -> only target preview position changes
 -> no document commit yet
 -> no auto-layout
 -> no module refit
 -> no global reroute
PointerUp
 -> validate destination
 -> commit exactly one transaction
 -> reroute only affected nets
 -> update derived indexes
```

Esc during drag:
- cancels preview;
- restores visual position;
- creates no document transaction;
- does not alter dirty state.

## Resize lifecycle
Same principles as drag:
- preview-only during move;
- no ancestor module resize;
- no automatic fit-to-content;
- one commit on pointer-up;
- only affected geometry/routes refreshed.

## Selection
Selection is transient.
Requirements:
- selection handles only for compatible entities;
- tool mode controls active handles;
- selection change does not trigger serialization;
- selection change does not add undo entries.

## Pan/zoom
- H may activate Hand Tool if retained;
- left drag in Hand Tool pans viewport;
- Esc returns to Select Tool;
- pan/zoom does not alter document/undo history;
- Ctrl+wheel dynamic zoom supported if retained;
- Fit All, Fit Selection, Fit Width are viewport operations only.

## Hit testing
Use explicit hit geometry/spatial indexing where useful. Avoid transparent-pixel dependence or full-scene linear scans for large documents.

## Rendering performance rules
- update only changed renderer objects;
- avoid recreating entire scene on selection change;
- avoid geometry regeneration on every pointer move when transform suffices;
- cull off-screen entities;
- cache stable vector geometry where beneficial;
- labels may use level-of-detail policies at extreme zoom.

## Export
SVG/PNG/PDF export is a separate projection from authoritative CAD document. Renderer implementation details must not leak into persisted format.
