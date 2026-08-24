# Known failures — do not copy

Frozen legacy observations and specification history:

1. Normal symbol move/resize could refit module or ancestor frames.
2. Drag could move unrelated symbols or reroute before pointer-up.
3. Local edits could trigger global reroute/layout.
4. Renderer/layout/selection could compute geometry independently.
5. Hierarchy current/selected/focus state could be conflated.
6. Duplicate instances of one module could navigate to the wrong parent.
7. Editor-local style/layout state could overwrite Undo/Redo results.
8. Re-routing was not owned by the same history transaction.
9. Module resize Undo could restore incorrect position/size.
10. Module boundary-port routing could choose excessive-bend paths.
11. MUX SEL and clock pin geometry required local patches.
12. Schema-declared commands could be unreachable from production input.
13. Golden coverage was incomplete and visual approval ambiguous.
14. Browser-only logic leaked into domains described as Core.

Classification: `known-bad-do-not-copy`.

