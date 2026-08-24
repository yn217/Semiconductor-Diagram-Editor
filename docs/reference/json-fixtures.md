# JSON fixture policy

Allowed legacy semantic examples are copied into `fixtures/` without bringing legacy runtime types into CAD v2.

Included:

- `mux-dff.project.json`: multi-file project entry
- `mux-dff.circuit.json`: MUX to DFF connectivity and stable entity IDs
- `drawing-defaults.reference.json`: legacy shortcut and drawing preferences

These files are input references, not the CAD v2 schema. Phase 2 must define a new versioned schema and a dedicated legacy adapter if migration is required.

