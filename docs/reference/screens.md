# Required screen states

Source: legacy repository at commit `340cdb4dd1a263caf3e4d0feb43d12cdf9c3ddbd`.

| State | Classification | Required behavior | New Golden status |
|---|---|---|---|
| Welcome / project open | behavior-reference-only | Open existing project and create a new project | Not created |
| Main CAD shell | behavior-reference-only | Ribbon, Library, Hierarchy, Canvas, Inspector, Problems, Status | Not created |
| Symbol catalog | behavior-reference-only | Search and inspect available symbols | Not created |
| Selected symbol | behavior-reference-only | Selection and property editing affordances | Not created |
| Selected module | behavior-reference-only | Module frame and hierarchy context | Not created |
| Hierarchy entered | behavior-reference-only | Current path remains visible | Not created |
| Focus/filter | known-bad-do-not-copy | Current, selected, and focus root must remain distinct | Not created |
| Connection mode | behavior-reference-only | Port-to-port connection preview and validation | Not created |
| Drag preview | known-bad-do-not-copy | Only target preview may move before commit | Not created |
| Problems visible | behavior-reference-only | Entity-scoped diagnostics | Not created |
| AI preview | behavior-reference-only | Preview/apply/cancel through commands | Deferred to Phase 13 |
| Dialog examples | behavior-reference-only | Keyboard/focus-safe dialogs | Not created |

Legacy symbol appearance references are committed as text SVG under `symbols/`. Full application Goldens are intentionally not imported as approved truth.

