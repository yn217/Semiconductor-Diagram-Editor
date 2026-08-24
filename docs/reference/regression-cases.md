# Mandatory regression cases

Each case becomes executable in the phase that owns it.

| ID | Invariant | Phase |
|---|---|---|
| REG-001 | Normal move leaves module, parent and ancestor frames unchanged | 7 |
| REG-002 | Normal resize leaves module, parent and ancestor frames unchanged | 7 |
| REG-003 | During drag only the target preview moves | 7 |
| REG-004 | No reroute before pointer-up; no global reroute on local move | 7/8 |
| REG-005 | Escape restores preview and leaves document/dirty/undo unchanged | 7 |
| REG-006 | One drag produces one transaction; one Undo restores exactly | 7 |
| REG-007 | Current hierarchy remains visible while focus is active | 9 |
| REG-008 | Duplicate instances navigate through exact instance path/ID | 9 |
| REG-009 | Undo/Redo cannot be overwritten by stale editor-local state | 3/4 |
| REG-010 | Every schema command is reachable from a production input path | 3/13 |
| REG-011 | Port labels avoid unnecessary frame/symbol overlap | 5/11 |
| REG-012 | MUX SEL visual/hit/routing geometry is consistent | 5/8 |
| REG-013 | Clock pin connection geometry matches the declared port | 5/8 |
| REG-014 | Rejected command leaves document/undo/redo/dirty unchanged | 3 |
| REG-015 | Save/reopen preserves IDs, geometry, connectivity and hierarchy | 12 |

