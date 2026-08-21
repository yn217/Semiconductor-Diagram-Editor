/**
 * 読込順序の第1段「アプリ内蔵既定値」(仕様書 §3.1)。
 *
 * drawing-defaults.json が無くても、あるいは一部しか書かれていなくても
 * エディタが成立するだけの値をここで与える。値は仕様書 §6/§7 の既定に合わせてある。
 */

import type { DrawingJson } from '../model/types';

export const BUILTIN_DRAWING_DEFAULTS: DrawingJson = {
  format: 'semiconductor-drawing-settings',
  version: '1.0',

  canvas: { grid: 10, snap: true, placementGrid: 10, routingGrid: 5, background: '#FFFFFF' },
  view: { showGrid: true, snapToGrid: true, showGuides: true, snapToGuides: true, showRulers: false },
  guides: [],

  module: {
    // 仕様書 §5.1: 内側余白は Header 下から計測するため top が厚い
    contentPadding: {
      top: { mode: 'fixed', value: 48, unit: 'pt' },
      right: { mode: 'fixed', value: 40, unit: 'pt' },
      bottom: { mode: 'fixed', value: 40, unit: 'pt' },
      left: { mode: 'fixed', value: 40, unit: 'pt' },
    },
    labels: { showModuleName: true, showInstanceName: true },
    overflow: 'expand-container',
    headerHeight: 24,
    depthStyles: [
      { stroke: '#1f2937', strokeWidth: 2.0, fill: '#ffffff' },
      { stroke: '#334155', strokeWidth: 1.6, fill: '#fbfdff' },
      { stroke: '#475569', strokeWidth: 1.3, fill: '#f6f9fc' },
      { stroke: '#64748b', strokeWidth: 1.1, fill: '#f2f6fa' },
    ],
  },

  modulePorts: {
    // 仕様書 §4.4: 既定は枠内側へ密着する inset-tab
    presentation: 'inset-tab',
    attachment: { mode: 'flush', gap: 0, unit: 'pt' },
    marker: { width: 10, depth: 8, unit: 'pt' },
    labels: { show: true, position: 'inside', distance: 4, unit: 'pt' },
    pitch: { mode: 'auto', minimum: 18, unit: 'pt' },
  },

  symbols: {
    defaultSize: { mode: 'percent', scale: 100 },
    aspectRatio: { mode: 'preserve' },
    logicStandard: 'ieee-distinctive',
    // 仕様書 §6.2: MUX は縦長の細型台形
    mux: { width: 32, height: 128, unit: 'pt', aspectRatio: 0.25 },
    gate: { width: 56, height: 48, unit: 'pt' },
    ff: { width: 64, height: 72, unit: 'pt' },
    memory: { width: 96, height: 96, unit: 'pt' },
    portPitch: 20,
    stroke: '#1f2937',
    strokeWidth: 1.6,
    fontFamily: 'Arial, Helvetica, sans-serif',
    fills: {
      default: '#ffffff',
      sequential: '#dcf5dc',
      logic: '#ffe2b8',
      memory: '#dceeff',
      cdc: '#e8f4ff',
      mux: '#e8ddff',
      cloud: '#fff4a8',
      placeholder: '#ffe3e3',
    },
  },

  logicGates: {
    // 仕様書 §6.1: 小型化時はフォントを縮めるだけで、勝手に非表示にしない
    internalLabel: { show: true, fontSize: { mode: 'auto', minimum: 7, maximum: 12, unit: 'pt' } },
  },

  layout: {
    routing: { style: 'orthogonal', avoidSymbols: true, crossingMeansConnection: false },
    spacing: { node: 48, layer: 64, edge: 12 },
  },

  junctions: { show: true, shape: 'circle', diameter: 6, unit: 'pt' },

  signalVisibility: { data: 'full', clock: 'full', reset: 'full', enable: 'full' },

  renderPolicy: {
    mode: 'best-effort',
    continueOnError: true,
    skipInvalidEntities: true,
    skipInvalidConnections: true,
    skipInvalidConstraints: true,
    showErrorPlaceholders: true,
    preserveLastValidRender: true,
  },

  checks: {
    cdc: {
      enabled: true,
      reconvergence: { enabled: true, maximumDepth: 2 },
      combinationalLogicBetweenFlipFlops: {
        sourceToFirstStage: { severity: 'warning' },
        betweenSynchronizerStages: { severity: 'error' },
      },
    },
  },

  // 仕様書 §11: Verdi Schematic プロファイル
  inputProfile: {
    name: 'synopsys-verdi-schematic',
    keyboard: {
      'Shift+z': 'view.zoomIn',
      z: 'view.zoomOut',
      f: 'view.fitAll',
      F: 'view.fitAll',
      'Ctrl+f': 'view.fitSelection',
      h: 'tool.hand',
      H: 'tool.hand',
      Escape: 'tool.cancel',
    },
    mouse: {
      wheel: 'view.scrollVertical',
      'Shift+wheel': 'view.scrollHorizontal',
      'Ctrl+wheel': 'view.dynamicZoom',
      middleDrag: 'view.pan',
    },
  },

  layoutConstraints: [],
};
