/**
 * ツールバー。
 *
 * ショートカット表示は入力プロファイルから引く。プロファイルを差し替えれば
 * ここの表示も追随する——キー割当をハードコードしないための仕掛け (仕様書 §11)。
 */

import { useMemo } from 'react';

import type { DetailLevel, InputProfileJson } from '../core/model/types';
import { DETAIL_LEVELS } from '../core/layout/presentation';
import { buildProfile, type CommandName } from '../interaction/bindings';
import type { Tool } from '../interaction/useCanvasInteraction';
import { canRedo, canUndo, redoLabel, undoLabel, type History } from '../state/history';
import { SAMPLES } from '../core/io/sampleReader';

export function Toolbar({
  tool,
  setTool,
  fitAll,
  undo,
  redo,
  history,
  profile,
  detailLevel,
  setDetailLevel,
  editorMode,
  toggleEditorMode,
  canShowCss,
  showSidePanel,
  toggleSidePanel,
  sourceNavEnabled,
  toggleSourceNav,
  onExportSvg,
  onSaveCircuit,
  sampleId,
  onSampleChange,
  zoomPercent,
  onOpenProjectFolder,
  onSaveProjectFolder,
  isFolderBacked,
  workspaceName,
  hasPendingFolderChanges,
}: {
  tool: Tool;
  setTool: (t: Tool) => void;
  fitAll: () => void;
  undo: () => void;
  redo: () => void;
  history: History;
  profile: InputProfileJson | undefined;
  detailLevel: DetailLevel;
  setDetailLevel: (l: DetailLevel) => void;
  editorMode: 'none' | 'json' | 'css';
  toggleEditorMode: (mode: 'json' | 'css') => void;
  canShowCss: boolean;
  showSidePanel: boolean;
  toggleSidePanel: () => void;
  /** 図形 → JSON ナビゲーション (Alt+クリック) の有効/無効。 */
  sourceNavEnabled: boolean;
  toggleSourceNav: () => void;
  onExportSvg: () => void;
  onSaveCircuit: () => void;
  /** Sample Selector (指示A フェーズ7)。SAMPLES が1件だけなら表示しない。 */
  sampleId?: string;
  onSampleChange?: (id: string) => void;
  /** 現在の表示倍率 (%)。Canvas がまだ measure されていなければ undefined。 */
  zoomPercent?: number;
  /** Project Folder (File System Access API, Phase 11 §11.B) を開く。 */
  onOpenProjectFolder: () => void;
  /** 開いている Project Folder の style/layout 変更 (fileOverlay) を実ファイルへ保存する。 */
  onSaveProjectFolder: () => void;
  /** 現在のドキュメントが実ディレクトリに紐付いているか (memory/IndexedDB のみの状態と区別する)。 */
  isFolderBacked: boolean;
  workspaceName?: string;
  /** 未保存の style/layout 編集 (fileOverlay) があるか。 */
  hasPendingFolderChanges: boolean;
}) {
  const shortcuts = useMemo(() => {
    const p = buildProfile(profile);
    // コマンド → 割当キー の逆引き。同じコマンドに複数割当があれば先頭を使う
    const out = new Map<CommandName, string>();
    for (const [key, command] of p.keyboard) {
      if (!out.has(command)) out.set(command, prettyKey(key));
    }
    return out;
  }, [profile]);

  const hint = (c: CommandName) => {
    const k = shortcuts.get(c);
    return k ? ` (${k})` : '';
  };

  return (
    <div className="toolbar">
      <div className="toolbar__group">
        <button
          type="button"
          className={tool === 'select' ? 'is-active' : ''}
          onClick={() => setTool('select')}
          title={`選択${hint('tool.cancel')}`}
        >
          選択
        </button>
        <button
          type="button"
          className={tool === 'hand' ? 'is-active' : ''}
          onClick={() => setTool('hand')}
          title={`Hand${hint('tool.hand')}`}
        >
          Hand
        </button>
        <button
          type="button"
          className={tool === 'zoom-area' ? 'is-active' : ''}
          onClick={() => setTool('zoom-area')}
          title="Zoom Area"
        >
          Zoom Area
        </button>
      </div>

      <div className="toolbar__group">
        <button type="button" onClick={fitAll} title={`全体表示${hint('view.fitAll')}`}>
          Fit All
        </button>
        {zoomPercent !== undefined && (
          <span className="toolbar__hint" title="現在の表示倍率">
            {Math.round(zoomPercent)}%
          </span>
        )}
      </div>

      <div className="toolbar__group">
        <button type="button" onClick={undo} disabled={!canUndo(history)} title={undoLabel(history)}>
          元に戻す
        </button>
        <button type="button" onClick={redo} disabled={!canRedo(history)} title={redoLabel(history)}>
          やり直す
        </button>
      </div>

      <div className="toolbar__group">
        <label className="toolbar__label" title="図の粒度 (仕様書 §5.2)">
          粒度
          <select value={detailLevel} onChange={(e) => setDetailLevel(e.target.value as DetailLevel)}>
            {DETAIL_LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>

      {SAMPLES.length > 1 && onSampleChange && (
        <div className="toolbar__group">
          <label className="toolbar__label" title="読み込むサンプルを切り替える">
            Sample
            <select value={sampleId ?? SAMPLES[0]!.id} onChange={(e) => onSampleChange(e.target.value)}>
              {SAMPLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="toolbar__group" title="v2 project の style/layout 編集を実ファイルへ保存する (Phase 11)">
        <button type="button" onClick={onOpenProjectFolder} title="実ディレクトリを開いて、その配下の project.json を編集対象にする">
          フォルダを開く
        </button>
        {isFolderBacked && (
          <>
            <span className="toolbar__hint" title="Style/Layout の保存先">
              📁 {workspaceName}
            </span>
            <button
              type="button"
              onClick={onSaveProjectFolder}
              disabled={!hasPendingFolderChanges}
              title={hasPendingFolderChanges ? 'style/layout の変更を実ファイルへ保存する' : '未保存の変更は無い'}
            >
              保存{hasPendingFolderChanges ? ' *' : ''}
            </button>
          </>
        )}
      </div>

      <div className="toolbar__group">
        <button
          type="button"
          className={editorMode === 'json' ? 'is-active' : ''}
          onClick={() => toggleEditorMode('json')}
          title="JSON エディタ"
        >
          JSON
        </button>
        <button
          type="button"
          className={editorMode === 'css' ? 'is-active' : ''}
          onClick={() => toggleEditorMode('css')}
          disabled={!canShowCss}
          title={canShowCss ? 'CSS エディタ (diagram.css)' : 'このProject形式ではdiagram.cssを使用していません'}
        >
          CSS
        </button>
        <button type="button" onClick={onSaveCircuit} title="circuit.json を保存">
          保存
        </button>
        <button type="button" onClick={onExportSvg} title="SVG として書き出す">
          SVG 出力
        </button>
      </div>

      <div className="toolbar__group">
        <button
          type="button"
          className={showSidePanel ? 'is-active' : ''}
          onClick={toggleSidePanel}
          title="右パネル (階層/Problems) の表示切替"
        >
          右パネル
        </button>
        <span className="toolbar__hint" title="Tab で全パネルを一時的に隠して Canvas を最大化">
          Tab: 最大化
        </span>
        <button
          type="button"
          className={sourceNavEnabled ? 'is-active' : ''}
          onClick={toggleSourceNav}
          title="Alt+クリックで図形から該当 JSON へ移動する機能の有効/無効"
        >
          図形とJSONを連動 [{sourceNavEnabled ? 'ON' : 'OFF'}] Alt+クリック
        </button>
      </div>

      <span className="toolbar__profile">{buildProfile(profile).name}</span>
    </div>
  );
}

/** 正規形のキー表記を読みやすく戻す。 */
function prettyKey(normalized: string): string {
  return normalized
    .split('+')
    .map((p) => (p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('+');
}
