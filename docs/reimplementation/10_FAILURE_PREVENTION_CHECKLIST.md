# Failure Prevention Checklist

Use this before every merge and before declaring a feature complete.

## Architecture
- [ ] Core imports no React/Pixi/DOM code.
- [ ] Renderer does not mutate persistent document directly.
- [ ] UI dispatches commands rather than mutating CAD entities.
- [ ] Worker result is applied only through application layer.
- [ ] New dependency has explicit reason and owner.

## Local edit isolation
- [ ] Moving one symbol does not move unrelated symbols.
- [ ] Moving/resizing a child does not resize module/ancestors.
- [ ] Normal edit does not trigger Auto Layout.
- [ ] Normal edit does not trigger Fit to Contents.
- [ ] Only affected nets reroute.
- [ ] Drag preview is not a persistent mutation.

## Undo/Redo
- [ ] One user action produces one intended transaction.
- [ ] Undo restores exact prior persistent state.
- [ ] Redo restores exact post-action state.
- [ ] Canceled action creates no transaction.
- [ ] Rejected action creates no transaction.

## UI
- [ ] Existing design tokens reused.
- [ ] No arbitrary new spacing/control sizes without approval.
- [ ] Storybook states added/updated.
- [ ] No unrelated Golden changes.
- [ ] Keyboard/focus behavior verified.

## Geometry
- [ ] No symbol-symbol overlap where forbidden.
- [ ] No wire-symbol overlap where forbidden.
- [ ] Port endpoints match connections.
- [ ] No zero-length route segments.
- [ ] Bend count within expected threshold.
- [ ] Labels do not collide in reference case.

## Hierarchy
- [ ] Instance ID/path preserved.
- [ ] Parent navigation does not rely on module name only.
- [ ] Current/selected/focus states remain distinct.
- [ ] Recursive hierarchy rejected.

## Persistence
- [ ] Save/reopen round-trip tested.
- [ ] Stable IDs preserved.
- [ ] Format version correct.
- [ ] Invalid load does not overwrite source.
- [ ] Best-effort errors identify entity/reason.

## Performance
- [ ] No new full-document work on pointer-move.
- [ ] No new global reroute on local move.
- [ ] No new global React rerender for selection-only change.
- [ ] Large fixture interaction benchmark unchanged or justified.
- [ ] Main-thread long task reviewed.

## AI implementation
- [ ] Task scope was explicit.
- [ ] Regression test added for bug fix.
- [ ] AI did not update Goldens to hide failure.
- [ ] AI did not weaken assertions.
- [ ] AI report distinguishes run/pass/fail/not-run.
