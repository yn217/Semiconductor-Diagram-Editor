export const designTokens = Object.freeze({
  spacing: { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48 },
  typography: { family: 'Inter, "Segoe UI", system-ui, sans-serif', size: { xs: 11, sm: 12, md: 14, lg: 16, xl: 20 }, lineHeight: { compact: 1.2, normal: 1.4, relaxed: 1.6 } },
  border: { hairline: 1, strong: 2, radius: { sm: 3, md: 6, lg: 10 } },
  controls: { compact: 24, standard: 30, large: 36, toolbarButton: 36 },
  layout: { ribbonHeight: 104, statusHeight: 24, leftPanel: 260, rightPanel: 300, panelMin: 200, panelMax: 480 },
  zIndex: { canvas: 0, panel: 10, ribbon: 20, popover: 40, dialog: 60, tooltip: 80 },
  color: { canvas: '#ffffff', workspace: '#eef1f5', surface: '#ffffff', surfaceMuted: '#f5f7fa', border: '#c7ced8', borderStrong: '#8b96a6', text: '#172033', textMuted: '#657084', accent: '#2367d1', accentHover: '#1857b8', selected: '#dce9ff', hover: '#edf4ff', disabled: '#a8b0bd', focus: '#2f7df4', danger: '#c73535', warning: '#9b6500', success: '#207245' },
} as const);
