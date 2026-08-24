# AI Command Protocol

## Principle
AI, MCP, scripts, and human UI must share the same domain command path. AI does not get privileged direct document mutation.

## Read operations
Suggested:
- `get_document_summary`
- `get_current_module`
- `get_selection`
- `get_hierarchy`
- `get_entity`
- `get_connections`
- `get_drc`
- `get_render_metadata`
- `get_design_rules`

## Write proposal operations
Suggested commands:
- `add_symbol`
- `remove_entity`
- `move_symbol`
- `resize_symbol`
- `update_property`
- `add_module`
- `add_instance`
- `connect_ports`
- `disconnect`
- `add_junction`
- `add_constraint`
- `remove_constraint`
- `align`
- `distribute`
- `fit_module`
- `route_nets`
- `update_style_override`

## Preview lifecycle

```text
AI proposes command(s)
 -> schema validation
 -> domain validation
 -> compute preview
 -> return affected entities + warnings
 -> human/app chooses Apply or Cancel
 -> Apply creates transaction(s)
```

Preview must not set dirty or alter undo stack.

## Response format
Every write proposal should return:
- request ID;
- validity;
- errors;
- warnings;
- affected entity IDs;
- affected net IDs;
- preview bounds;
- estimated scope;
- whether explicit approval is required.

## Batch operations
A batch declares atomic or best-effort. Default document editing is atomic. Partial silent success is forbidden for atomic batches.

## Safety against over-broad AI edits
Command execution should support limits:
- current module only;
- selection only;
- listed entity IDs only;
- maximum entity count;
- maximum module depth;
- no global layout unless explicit.

## AI review
AI may request geometry DRC, semantic DRC, latency/stage analysis, route-quality report, hierarchy consistency report. Review results are advisory until converted into explicit commands.
