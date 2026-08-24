# Shortcut inventory

Legacy input profile `synopsys-verdi-schematic` at commit `340cdb4`:

| Input | Command |
|---|---|
| Shift+Z | Zoom in |
| Z | Zoom out |
| F / Shift+F | Fit all |
| Ctrl+F | Fit selection |
| H / Shift+H | Hand tool |
| Escape | Cancel current tool/preview |
| Mouse wheel | Vertical scroll |
| Shift+wheel | Horizontal scroll |
| Ctrl+wheel | Dynamic zoom |
| Middle drag | Pan |

Rules to preserve:

- Shortcut bindings are configurable data, not hard-coded tool logic.
- Text entry must not lose unmodified character keys.
- Undo/Redo and later commands must route through Application commands.

