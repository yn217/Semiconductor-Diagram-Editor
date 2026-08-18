/**
 * GUIレイアウトのユーザー設定 (指示A フェーズ3)。
 *
 * Viewport/選択/開いているPanelなど Document 外の状態は、指示Bで
 * `workspace-state.json` ではなく Local Storage を正とする方針だったため、
 * ここでは Zustand + localStorage 直接読み書きで完結させる
 * (`src/core/io/persist.ts` の IndexedDB autosave とは別経路)。
 */

import { create } from 'zustand';

const STORAGE_KEY = 'semiconductor-diagram-editor:ui-prefs';

export type LayoutSplit = 'left-right' | 'top-bottom';
export type EditorMode = 'none' | 'json' | 'css';

export interface UiPrefs {
  editorMode: EditorMode;
  showSidePanel: boolean;
  jsonPanelWidth: number;
  sidePanelWidth: number;
  layoutSplit: LayoutSplit;
}

export const DEFAULT_UI_PREFS: UiPrefs = {
  editorMode: 'none',
  showSidePanel: true,
  jsonPanelWidth: 420,
  sidePanelWidth: 380,
  layoutSplit: 'left-right',
};

const MIN_PANEL_WIDTH = 220;
const MAX_PANEL_WIDTH = 800;

function loadPrefs(): UiPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_UI_PREFS;
    const parsed = JSON.parse(raw) as Partial<UiPrefs>;
    return { ...DEFAULT_UI_PREFS, ...parsed };
  } catch {
    // localStorage が使えない (プライベートモード等) 場合は既定値で続行する。
    // 保存できないことでアプリが止まる方が損失が大きい (persist.ts と同じ方針)
    return DEFAULT_UI_PREFS;
  }
}

function savePrefs(prefs: UiPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // 保存失敗は無視する
  }
}

function clampWidth(w: number): number {
  return Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, Math.round(w)));
}

export interface UiPrefsState extends UiPrefs {
  setEditorMode: (mode: EditorMode) => void;
  toggleEditorMode: (mode: EditorMode) => void;
  setShowSidePanel: (v: boolean) => void;
  toggleShowSidePanel: () => void;
  setJsonPanelWidth: (w: number) => void;
  setSidePanelWidth: (w: number) => void;
  resetJsonPanelWidth: () => void;
  resetSidePanelWidth: () => void;
  setLayoutSplit: (s: LayoutSplit) => void;
}

export const useUiPrefs = create<UiPrefsState>((set, get) => {
  const persist = (partial: Partial<UiPrefs>) => {
    set(partial);
    const { editorMode, showSidePanel, jsonPanelWidth, sidePanelWidth, layoutSplit } = get();
    savePrefs({ editorMode, showSidePanel, jsonPanelWidth, sidePanelWidth, layoutSplit });
  };

  return {
    ...loadPrefs(),
    setEditorMode: (mode) => persist({ editorMode: mode }),
    toggleEditorMode: (mode) => persist({ editorMode: get().editorMode === mode ? 'none' : mode }),
    setShowSidePanel: (v) => persist({ showSidePanel: v }),
    toggleShowSidePanel: () => persist({ showSidePanel: !get().showSidePanel }),
    setJsonPanelWidth: (w) => persist({ jsonPanelWidth: clampWidth(w) }),
    setSidePanelWidth: (w) => persist({ sidePanelWidth: clampWidth(w) }),
    resetJsonPanelWidth: () => persist({ jsonPanelWidth: DEFAULT_UI_PREFS.jsonPanelWidth }),
    resetSidePanelWidth: () => persist({ sidePanelWidth: DEFAULT_UI_PREFS.sidePanelWidth }),
    setLayoutSplit: (s) => persist({ layoutSplit: s }),
  };
});
