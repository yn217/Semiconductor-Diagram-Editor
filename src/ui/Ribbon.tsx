/**
 * PowerPoint風リボンUI。Toolbar.tsx の後継。
 *
 * タブ形式で複数のリボングループを切り替える。
 * 今回は「ホーム」タブのみが実装済みで、他のタブは空/プレースホルダ。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { InputProfileJson } from '../core/model/types';
import { buildProfile, type CommandName } from '../interaction/bindings';
import type { Tool } from '../interaction/useCanvasInteraction';
import { canRedo, canUndo, redoLabel, undoLabel, type History } from '../state/history';
import { alignMoves, distributeMoves, matchSizeOps } from './Inspector';
import type { LayoutNode } from '../core/layout/types';
import { isResizableSymbolType } from '../core/symbols/capability';
import {
  alignConstraint,
  distributeConstraint,
  sizeConstraint,
  upsertConstraint,
} from '../interaction/symbolEdits';
import type { InsertSymbolSpec } from '../interaction/symbolInsert';
import { INSERT_PALETTE } from './insertPalette';
import { SymbolPreview } from './SymbolPreview';
import { allDefs } from '../core/symbols/registry';
import { Popover } from './Popover';
import { parseSymbolDefinition, parseSymbolLibrary, SYMBOL_LIBRARY_STORAGE_KEY } from '../core/symbolLibrary/storage';

export function Ribbon({
  tool,
  setTool,
  zoomIn,
  zoomOut,
  fitAll,
  undo,
  redo,
  history,
  profile,
  editorMode,
  toggleEditorMode,
  canShowCss,
  showSidePanel,
  toggleSidePanel,
  sourceNavEnabled,
  toggleSourceNav,
  onExportSvg,
  onSaveCircuit,
  zoomPercent,
  onOpenProjectFolder,
  onSaveProjectFolder,
  isFolderBacked,
  workspaceName,
  hasPendingFolderChanges,
  // Align/distribute support
  selection,
  flat,
  edit,
  updateLayoutAt,
  isV2,
  onAutoLayout,
  onReroute,
  onInsertSymbol,
  onInsertAnnotation,
  onInsertAsset,
  onInsertSharedBus,
  onInsertStageSpan,
  onInsertShape,
  onInsertStack,
  onInsertStructuredBlock,
  onApplyStyle,
  selectedStyle,
  viewPrefs,
  onToggleView,
  guides,
  onAddHorizontalGuide,
  onAddVerticalGuide,
  onDeleteGuide,
  onDeleteAllGuides,
  onCopy = () => undefined,
  onCut = () => undefined,
  onPaste = () => undefined,
  onGroup = () => undefined,
  onUngroup = () => undefined,
  onRepeatArray = () => undefined,
  onCreatePortArray = () => undefined,
}: {
  tool: Tool;
  setTool: (t: Tool) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitAll: () => void;
  undo: () => void;
  redo: () => void;
  history: History;
  profile: InputProfileJson | undefined;
  editorMode: 'none' | 'json' | 'css';
  toggleEditorMode: (mode: 'json' | 'css') => void;
  canShowCss: boolean;
  showSidePanel: boolean;
  toggleSidePanel: () => void;
  sourceNavEnabled: boolean;
  toggleSourceNav: () => void;
  onExportSvg: () => void;
  onSaveCircuit: () => void;
  zoomPercent?: number;
  onOpenProjectFolder: () => void;
  /** 開いている Project Folder の style/layout 変更 (fileOverlay) を実ファイルへ保存する。 */
  onSaveProjectFolder: () => void;
  /** 現在のドキュメントが実ディレクトリに紐付いているか。 */
  isFolderBacked: boolean;
  workspaceName?: string;
  /** 未保存の style/layout 編集 (fileOverlay) があるか。 */
  hasPendingFolderChanges: boolean;
  // Align/distribute support
  selection: ReadonlySet<string>;
  flat: readonly LayoutNode[];
  edit: (label: string, mutate: (current: any) => any, mergeKey?: string) => void;
  updateLayoutAt: (label: string, ops: any[]) => void;
  isV2: boolean;
  /** R6/R8: 明示的な Reroute 操作 (docs/10_ACCEPTANCE_TESTS.md §F)。 */
  onReroute?: () => void;
  /** R6/R8: 明示的な Auto Layout 操作 (docs/10_ACCEPTANCE_TESTS.md §H)。 */
  onAutoLayout?: () => void;
  /** Insert Ribbon: 現在のModuleへ新規Symbolを追加する。 */
  onInsertSymbol?: (spec: InsertSymbolSpec) => void;
  /** Presentation-only free text annotation. */
  onInsertAnnotation?: () => void;
  onInsertAsset?: () => void;
  onInsertSharedBus?: () => void;
  onInsertStageSpan?: () => void;
  onInsertShape?: () => void;
  onInsertStack?: () => void;
  onInsertStructuredBlock?: () => void;
  /** 選択中ObjectのAppearanceだけを変更する。Geometryは変更しない。 */
  onApplyStyle?: (property: 'fill' | 'stroke' | 'stroke-width' | 'stroke-dasharray' | 'font-family' | 'font-size' | 'font-weight' | 'font-style' | 'color', value: string) => void;
  selectedStyle?: { fill?: string; stroke?: string; strokeWidth?: number; strokeDasharray?: string };
  viewPrefs: { showGrid: boolean; snapToGrid: boolean; showGuides: boolean; snapToGuides: boolean; showRulers: boolean };
  onToggleView: (key: 'showGrid' | 'snapToGrid' | 'showGuides' | 'snapToGuides' | 'showRulers') => void;
  guides: readonly { id: string; orientation: 'horizontal' | 'vertical'; position: number }[];
  onAddHorizontalGuide: () => void;
  onAddVerticalGuide: () => void;
  onDeleteGuide: (id: string) => void;
  onDeleteAllGuides: () => void;
  onCopy?: () => void;
  onCut?: () => void;
  onPaste?: () => void;
  onGroup?: () => void;
  onUngroup?: () => void;
  onRepeatArray?: () => void;
  onCreatePortArray?: () => void;
}) {
  const [activeTab, setActiveTab] = useState('ホーム');

  const shortcuts = useMemo(() => {
    const p = buildProfile(profile);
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

  // Align/distribute の有効/無効ロジック
  const selectedNodes = useMemo(
    () => flat.filter((n) => selection.has(n.id)),
    [flat, selection],
  );
  const selectionCount = selectedNodes.length;
  const canAlign = selectionCount >= 2;
  const canDistribute = selectionCount >= 3;
  // 固定サイズ Symbol (標準回路記号) が1つでも混ざっていたら「サイズを揃える」は
  // 無効化する。Canvas の resize handle と同じ判定 (Codexレビュー P0-4)。
  const canMatchSize = selectionCount >= 2 && selectedNodes.every((n) => isResizableSymbolType(n.symbol.type, n.symbol.variant));
  const selectedIds = useMemo(() => selectedNodes.map((n) => n.id), [selectedNodes]);

  const applyAlign = (alignment: string) => {
    if (isV2) {
      void updateLayoutAt(
        '整列',
        alignMoves(selectedNodes, alignment).map((m) => ({ op: 'move' as const, ...m })),
      );
      return;
    }
    edit('整列', (current) => upsertConstraint(current, alignConstraint(selectedIds, alignment)), undefined);
  };

  const applyDistribute = (axis: 'horizontal' | 'vertical') => {
    if (isV2) {
      void updateLayoutAt(
        '均等配置',
        distributeMoves(selectedNodes, axis).map((m) => ({ op: 'move' as const, ...m })),
      );
      return;
    }
    edit('均等配置', (current) => upsertConstraint(current, distributeConstraint(selectedIds, axis)), undefined);
  };

  const applyMatchSize = (mode: 'width' | 'height' | 'both') => {
    if (isV2) {
      const label = mode === 'width' ? '幅を揃える' : mode === 'height' ? '高さを揃える' : 'サイズを揃える';
      void updateLayoutAt(label, matchSizeOps(selectedNodes, mode).map((op) => ({ op: 'resize' as const, ...op })));
      return;
    }
    // v1: sizeConstraint を基準 Entity (selectedNodes[0]) に対して各 Entity へ適用する
    const ref = selectedNodes[0];
    if (!ref) return;
    const label = mode === 'width' ? '幅を揃える' : mode === 'height' ? '高さを揃える' : 'サイズを揃える';
    edit(
      label,
      (current) => {
        let result = current;
        for (const node of selectedNodes) {
          if (mode === 'width') {
            result = upsertConstraint(result, sizeConstraint(node.id, ref.rect.w, node.rect.h, 'ignore'));
          } else if (mode === 'height') {
            result = upsertConstraint(result, sizeConstraint(node.id, node.rect.w, ref.rect.h, 'ignore'));
          } else {
            result = upsertConstraint(result, sizeConstraint(node.id, ref.rect.w, ref.rect.h, 'ignore'));
          }
        }
        return result;
      },
      undefined,
    );
  };

  return (
    <div className="ribbon-wrapper">
      {/* Ribbon tabs */}
      <div className="ribbon-tabs">
        {/*
         * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §10.3: 実装が無いタブは disabled 表示では
         * なく、タブ自体を非表示にする ("配置" の主要機能は実際にはホームの
         * 整列・均等配置グループへ既に実装済みなので、空の重複タブとしては出さない)。
         * 表示/スタイル/AI は Style structured editor・AI draft-preview-commit UI が
         * 無いためまだ隠す。
         */}
        {['ホーム', '挿入', '表示', 'シンボル', '検証', ...(selectionCount === 1 ? [selectedNodes[0]?.kind === 'module-expanded' || selectedNodes[0]?.kind === 'module-collapsed' ? 'Moduleの書式' : selectedNodes[0]?.symbol.type === 'logic' || selectedNodes[0]?.symbol.type === 'mux' ? '図形の書式' : '線の書式'] : [])].map((tab) => (
          <button
            key={tab}
            className={`ribbon-tab ${activeTab === tab ? 'ribbon-tab--active' : ''}`}
            onClick={() => setActiveTab(tab)}
            type="button"
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Ribbon content area */}
      <div className="ribbon-content">
        {activeTab === 'ホーム' ? (
          <div className="ribbon ribbon--home ribbon--compact-mode">
            {/* ツール / 編集 */}
            <div className="ribbon-group">
              <div className="ribbon-group__rows">
                <div className="ribbon-row">
                  <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onCopy} disabled={selection.size === 0} title="選択Symbolをコピー">コピー</button>
                  <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onCut} disabled={selection.size === 0} title="選択Symbolを切り取り">切り取り</button>
                  <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onPaste} title="Symbolを貼り付け">貼り付け</button>
                  <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onGroup} disabled={selection.size < 1} title="選択オブジェクトをPresentation Group化">グループ化</button>
                  <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onUngroup} disabled={selection.size < 1} title="選択中メンバーのPresentation Groupを解除">グループ解除</button>
                  <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onRepeatArray} disabled={selection.size !== 1} title="選択したSymbolを行列状に複製">配列生成</button>
                  <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onCreatePortArray} title="Moduleに名前付きPort配列を追加">Port配列</button>
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--icon ${tool === 'select' ? 'ribbon-btn--active' : ''}`}
                    onClick={() => setTool('select')}
                    title={`選択${hint('tool.cancel')}`}
                  >
                    <span className="ribbon-btn__icon">📍</span>
                    <span className="ribbon-btn__label">選択</span>
                  </button>
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--icon ${tool === 'hand' ? 'ribbon-btn--active' : ''}`}
                    onClick={() => setTool('hand')}
                    title={`Hand${hint('tool.hand')}`}
                  >
                    <span className="ribbon-btn__icon">✋</span>
                    <span className="ribbon-btn__label">Hand</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    onClick={zoomIn}
                    title={`拡大${hint('view.zoomIn')}`}
                    aria-label="Zoom In"
                  >
                    <span className="ribbon-btn__icon">＋</span>
                    <span className="ribbon-btn__label">拡大</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    onClick={zoomOut}
                    title={`縮小${hint('view.zoomOut')}`}
                    aria-label="Zoom Out"
                  >
                    <span className="ribbon-btn__icon">－</span>
                    <span className="ribbon-btn__label">縮小</span>
                  </button>
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--icon ${tool === 'range-select' ? 'ribbon-btn--active' : ''}`}
                    onClick={() => setTool('range-select')}
                    title="範囲選択"
                    aria-label="範囲選択"
                  >
                    <span className="ribbon-btn__icon">▧</span>
                    <span className="ribbon-btn__label">範囲選択</span>
                  </button>
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--icon ${tool === 'connect' ? 'ribbon-btn--active' : ''}`}
                    onClick={() => setTool('connect')}
                    title="PortからPortへ接続"
                    aria-label="接続"
                  >
                    <span className="ribbon-btn__icon">⌁</span>
                    <span className="ribbon-btn__label">接続</span>
                  </button>
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--icon ${tool === 'zoom-area' ? 'ribbon-btn--active' : ''}`}
                    onClick={() => setTool('zoom-area')}
                    title="Zoom Area"
                  >
                    <span className="ribbon-btn__icon">🔍</span>
                    <span className="ribbon-btn__label">Zoom Area</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    onClick={fitAll}
                    title={`全体表示${hint('view.fitAll')}`}
                  >
                    <span className="ribbon-btn__icon">⛶</span>
                    <span className="ribbon-btn__label">Fit All</span>
                  </button>
                </div>
                <div className="ribbon-row ribbon-row--compact">
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    onClick={undo}
                    disabled={!canUndo(history)}
                    title={undoLabel(history)}
                  >
                    <span className="ribbon-btn__icon">↶</span>
                    <span className="ribbon-btn__label">元に戻す</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    onClick={redo}
                    disabled={!canRedo(history)}
                    title={redoLabel(history)}
                  >
                    <span className="ribbon-btn__icon">↷</span>
                    <span className="ribbon-btn__label">やり直す</span>
                  </button>
                </div>
              </div>
              <div className="ribbon-group__label">ツール / 編集</div>
            </div>

            {/* 整列・均等配置 — THE IMPORTANT GROUP */}
            <div className="ribbon-group ribbon-group--arrange">
              <div className="ribbon-group__rows">
                <div className="ribbon-row ribbon-row--tiny">
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyAlign('left')}
                    disabled={!canAlign}
                    title="左揃え"
                  >
                    <span className="ribbon-btn__icon">╟</span>
                    <span className="ribbon-btn__label">左揃え</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyAlign('horizontal-center')}
                    disabled={!canAlign}
                    title="中央揃え（横）"
                  >
                    <span className="ribbon-btn__icon">╫</span>
                    <span className="ribbon-btn__label">中央揃え（横）</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyAlign('right')}
                    disabled={!canAlign}
                    title="右揃え"
                  >
                    <span className="ribbon-btn__icon">╢</span>
                    <span className="ribbon-btn__label">右揃え</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyAlign('top')}
                    disabled={!canAlign}
                    title="上揃え"
                  >
                    <span className="ribbon-btn__icon">╤</span>
                    <span className="ribbon-btn__label">上揃え</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyAlign('vertical-center')}
                    disabled={!canAlign}
                    title="中央揃え（縦）"
                  >
                    <span className="ribbon-btn__icon">╪</span>
                    <span className="ribbon-btn__label">中央揃え（縦）</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyAlign('bottom')}
                    disabled={!canAlign}
                    title="下揃え"
                  >
                    <span className="ribbon-btn__icon">╧</span>
                    <span className="ribbon-btn__label">下揃え</span>
                  </button>
                </div>
                <div className="ribbon-row ribbon-row--tiny">
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyDistribute('horizontal')}
                    disabled={!canDistribute}
                    title="水平方向に等間隔"
                  >
                    <span className="ribbon-btn__icon">⇆</span>
                    <span className="ribbon-btn__label">水平に等間隔</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyDistribute('vertical')}
                    disabled={!canDistribute}
                    title="垂直方向に等間隔"
                  >
                    <span className="ribbon-btn__icon">⇅</span>
                    <span className="ribbon-btn__label">垂直に等間隔</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyMatchSize('width')}
                    disabled={!canMatchSize}
                    title="幅を揃える"
                  >
                    <span className="ribbon-btn__icon">↔</span>
                    <span className="ribbon-btn__label">幅を揃える</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyMatchSize('height')}
                    disabled={!canMatchSize}
                    title="高さを揃える"
                  >
                    <span className="ribbon-btn__icon">↕</span>
                    <span className="ribbon-btn__label">高さを揃える</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny"
                    onClick={() => applyMatchSize('both')}
                    disabled={!canMatchSize}
                    title="サイズを揃える"
                  >
                    <span className="ribbon-btn__icon">□↔□</span>
                    <span className="ribbon-btn__label">サイズを揃える</span>
                  </button>
                  {/* GAP_CLOSURE §10.3: 実装の無いボタンは隠す。「その他」は未実装のため削除。 */}
                </div>
              </div>
              <div className="ribbon-group__label">整列・均等配置</div>
            </div>

            {/* 配線 / 表示補助 */}
            <div className="ribbon-group">
              <div className="ribbon-group__rows">
                <div className="ribbon-row">
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    disabled={!onReroute}
                    onClick={onReroute}
                    title="配線経路だけを引き直す。Symbol位置・Module枠は変更しない"
                  >
                    <span className="ribbon-btn__icon">⛓</span>
                    <span className="ribbon-btn__label">再配線</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    disabled={!onAutoLayout}
                    onClick={onAutoLayout}
                    title="ELKで自動レイアウトを実行する（ドラッグ後には自動実行されません）"
                  >
                    <span className="ribbon-btn__icon">⌘</span>
                    <span className="ribbon-btn__label">自動レイアウト</span>
                  </button>
                </div>
                {/* GAP_CLOSURE §10.3: グリッド/スナップは未実装のため隠す (disabled 表示にしない) */}
              </div>
              <div className="ribbon-group__label">配線 / 表示補助</div>
            </div>

            {/* ファイル */}
            <div className="ribbon-group ribbon-group--file">
              <div className="ribbon-group__rows">
                <div className="ribbon-row">
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    onClick={onOpenProjectFolder}
                    title="フォルダを開く"
                  >
                    <span className="ribbon-btn__icon">📁</span>
                    <span className="ribbon-btn__label">開く</span>
                  </button>
                  {isFolderBacked && (
                    <button
                      type="button"
                      className="ribbon-btn ribbon-btn--icon"
                      onClick={onSaveProjectFolder}
                      disabled={!hasPendingFolderChanges}
                      title={
                        hasPendingFolderChanges
                          ? `style/layout の変更を ${workspaceName ?? ''} へ保存する`
                          : '未保存の変更は無い'
                      }
                    >
                      <span className="ribbon-btn__icon">💾</span>
                      <span className="ribbon-btn__label">
                        フォルダ保存{hasPendingFolderChanges ? ' *' : ''}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--icon ${editorMode === 'json' ? 'ribbon-btn--active' : ''}`}
                    onClick={() => toggleEditorMode('json')}
                    title="JSON エディタ"
                  >
                    <span className="ribbon-btn__icon">{'{}'}</span>
                    <span className="ribbon-btn__label">JSON編集</span>
                  </button>
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--icon ${editorMode === 'css' ? 'ribbon-btn--active' : ''}`}
                    onClick={() => toggleEditorMode('css')}
                    disabled={!canShowCss}
                    title={canShowCss ? 'CSS エディタ (diagram.css)' : 'このProject形式ではdiagram.cssを使用していません'}
                  >
                    <span className="ribbon-btn__icon">#</span>
                    <span className="ribbon-btn__label">CSS編集</span>
                  </button>
                  {/* GAP_CLOSURE §10.3: CSS設計は Style タブの構造化 editor へ統合予定で、
                      別ボタンとしては未実装のため隠す */}
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    onClick={onExportSvg}
                    title="SVG として書き出す"
                  >
                    <span className="ribbon-btn__icon">⇩</span>
                    <span className="ribbon-btn__label">SVG出力</span>
                  </button>
                </div>
                <div className="ribbon-row ribbon-row--compact">
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    onClick={onSaveCircuit}
                    title="circuit.json を保存"
                  >
                    <span className="ribbon-btn__icon">💾</span>
                    <span className="ribbon-btn__label">保存</span>
                  </button>
                  {/* GAP_CLOSURE §10.3: File System Access API / download fallback を
                      実装するまで隠す */}
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    onClick={onExportSvg}
                    title="SVG として書き出す"
                  >
                    <span className="ribbon-btn__icon">⤴</span>
                    <span className="ribbon-btn__label">エクスポート</span>
                  </button>
                  {/* GAP_CLOSURE §10.3: 印刷用 CSS と preview を実装するまで隠す */}
                </div>
              </div>
              <div className="ribbon-group__label">ファイル</div>
            </div>

            {/* Additional controls on the right */}
            <div className="ribbon-group ribbon-group--utility">
              <div className="ribbon-group__rows">
                <div className="ribbon-row">
                  {zoomPercent !== undefined && (
                    <span className="ribbon-info" title="現在の表示倍率">
                      {Math.round(zoomPercent)}%
                    </span>
                  )}
                </div>
                <div className="ribbon-row ribbon-row--compact">
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--small ${showSidePanel ? 'ribbon-btn--active' : ''}`}
                    onClick={toggleSidePanel}
                    title="右パネル (階層/Problems) の表示切替"
                  >
                    <span className="ribbon-btn__label">右パネル</span>
                  </button>
                  <button
                    type="button"
                    className={`ribbon-btn ribbon-btn--small ${sourceNavEnabled ? 'ribbon-btn--active' : ''}`}
                    onClick={toggleSourceNav}
                    title="Alt+クリックで図形から該当 JSON へ移動する機能の有効/無効"
                  >
                    <span className="ribbon-btn__label">図形↔JSON</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === '表示' ? (
          <DisplayRibbon
            viewPrefs={viewPrefs}
            onToggleView={onToggleView}
            guides={guides}
            onAddHorizontalGuide={onAddHorizontalGuide}
            onAddVerticalGuide={onAddVerticalGuide}
            onDeleteGuide={onDeleteGuide}
            onDeleteAllGuides={onDeleteAllGuides}
          />
        ) : activeTab === '挿入' ? (
          <InsertRibbon onInsertSymbol={onInsertSymbol} onInsertAnnotation={onInsertAnnotation} onInsertAsset={onInsertAsset} onInsertSharedBus={onInsertSharedBus} onInsertStageSpan={onInsertStageSpan} onInsertShape={onInsertShape} onInsertStack={onInsertStack} onInsertStructuredBlock={onInsertStructuredBlock} />
        ) : activeTab === 'シンボル' ? (
          <SymbolRibbon onInsertSymbol={onInsertSymbol} />
        ) : activeTab === '図形の書式' || activeTab === '線の書式' || activeTab === 'Moduleの書式' ? (
          <ContextFormatRibbon context={activeTab} onApplyStyle={onApplyStyle} selectedStyle={selectedStyle} />
        ) : activeTab === '検証' ? (
          <VerifyRibbon />
        ) : (
          /* Placeholder for other tabs */
          <div className="ribbon ribbon--placeholder">
            <div style={{ padding: '16px', color: 'var(--muted)', textAlign: 'center' }}>
              このタブは未実装です
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SymbolRibbon({ onInsertSymbol }: { onInsertSymbol?: (spec: InsertSymbolSpec) => void }) {
  let customName = 'My Symbols';
  const [customVariant, setCustomVariant] = useState('base');
  const [customId, setCustomId] = useState('');
  const [, refreshCustomDefinition] = useState(0);
  useEffect(() => { const refresh = () => { setCustomVariant('base'); setCustomId(''); refreshCustomDefinition((value) => value + 1); }; window.addEventListener('symbol-definition-saved', refresh); return () => window.removeEventListener('symbol-definition-saved', refresh); }, []);
  let library: { id: string; name: string; variants?: { id: string; name: string }[] }[] = [];
  try { const rawLibrary = localStorage.getItem(SYMBOL_LIBRARY_STORAGE_KEY); library = rawLibrary ? parseSymbolLibrary(rawLibrary) : []; if (library.length === 0) { const raw = localStorage.getItem('semiconductor-symbol-editor-definition'); if (raw) library = [parseSymbolDefinition(raw)]; } } catch { /* ignore */ }
  const selectedDefinition = library.find((definition) => definition.id === (customId || library[0]?.id)) ?? library[0];
  customName = selectedDefinition?.name ?? customName;
  const customSpec: InsertSymbolSpec = { type: 'custom', variant: selectedDefinition?.id, shortName: `${customName}_${customVariant}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'custom', properties: customVariant === 'base' ? {} : { variantId: customVariant } };
  return <div className="ribbon ribbon--compact-mode ribbon--symbol-context">
    <div className="ribbon-group"><div className="ribbon-row"><a className="ribbon-btn ribbon-btn--small" href="#/symbol-editor" title="Symbol Definitionを編集">✎ Symbol Definition</a></div><div className="ribbon-group__label">シンボル</div></div>
    <div className="ribbon-group"><div className="ribbon-row"><span className="ribbon-format-field">Library: User ▾</span><select className="ribbon-format-field" aria-label="Custom Symbol" value={selectedDefinition?.id ?? ''} onChange={(event) => { setCustomId(event.target.value); setCustomVariant('base'); }}><option value="">No Symbol</option>{library.map((definition) => <option key={definition.id} value={definition.id}>{definition.name}</option>)}</select><select className="ribbon-format-field" aria-label="Custom Symbol Variant" value={customVariant} onChange={(event) => setCustomVariant(event.target.value)}><option value="base">Base</option>{selectedDefinition?.variants?.map((variant) => <option key={variant.id} value={variant.id}>{variant.name}</option>)}</select><button type="button" className="ribbon-btn ribbon-btn--small" title="保存済みCustom Symbol" disabled={!customSpec.variant || !onInsertSymbol} onClick={() => onInsertSymbol?.(customSpec)}>{customName}</button><span className="ribbon-format-field">Revision: fixed</span></div><div className="ribbon-group__label">ライブラリ</div></div>
  </div>;
}

function ContextFormatRibbon({ context, onApplyStyle, selectedStyle }: { context: string; onApplyStyle?: (property: 'fill' | 'stroke' | 'stroke-width' | 'stroke-dasharray' | 'font-family' | 'font-size' | 'font-weight' | 'font-style' | 'color', value: string) => void; selectedStyle?: { fill?: string; stroke?: string; strokeWidth?: number; strokeDasharray?: string } }) {
  const fill = /^#[0-9a-f]{6}$/i.test(selectedStyle?.fill ?? '') ? selectedStyle!.fill! : '#ffffff';
  const stroke = /^#[0-9a-f]{6}$/i.test(selectedStyle?.stroke ?? '') ? selectedStyle!.stroke! : '#1f2937';
  return <div className="ribbon ribbon--compact-mode ribbon--format-context">
    <div className="ribbon-group"><div className="ribbon-row"><label className="ribbon-format-field">Font <select aria-label="Font family" disabled={!onApplyStyle} onChange={(event) => onApplyStyle?.('font-family', event.target.value)}><option>Arial</option><option>Consolas</option><option>Times New Roman</option></select></label><label className="ribbon-format-field">Size <input aria-label="Font size" type="number" min="1" max="96" defaultValue="12" disabled={!onApplyStyle} onBlur={(event) => onApplyStyle?.('font-size', event.target.value)} /></label><button type="button" className="ribbon-btn ribbon-btn--tiny" disabled={!onApplyStyle} onClick={() => onApplyStyle?.('font-weight', '700')}>B</button><button type="button" className="ribbon-btn ribbon-btn--tiny" disabled={!onApplyStyle} onClick={() => onApplyStyle?.('font-style', 'italic')}>I</button><label className="ribbon-format-field">Text <input aria-label="Text color" type="color" defaultValue="#1f2937" disabled={!onApplyStyle} onChange={(event) => onApplyStyle?.('color', event.target.value)} /></label></div><div className="ribbon-row"><label className="ribbon-format-field">Fill <input aria-label="Fill color" type="color" value={fill} disabled={!onApplyStyle} onChange={(event) => onApplyStyle?.('fill', event.target.value)} /></label><label className="ribbon-format-field">Outline <input aria-label="Outline color" type="color" value={stroke} disabled={!onApplyStyle} onChange={(event) => onApplyStyle?.('stroke', event.target.value)} /></label><label className="ribbon-format-field">Line Width <input aria-label="Line width" type="number" min="0" step="0.5" value={selectedStyle?.strokeWidth ?? 1} disabled={!onApplyStyle} onChange={(event) => onApplyStyle?.('stroke-width', event.target.value)} /></label><select aria-label="Line dash" className="ribbon-format-field" value={selectedStyle?.strokeDasharray ?? 'solid'} disabled={!onApplyStyle} onChange={(event) => onApplyStyle?.('stroke-dasharray', event.target.value === 'solid' ? 'none' : event.target.value)}><option value="solid">Solid</option><option value="6 4">Dash</option><option value="2 3">Dot</option></select></div><div className="ribbon-group__label">文字・外観</div></div>
    <div className="ribbon-group"><div className="ribbon-row"><span className="ribbon-format-field">X / Y / W / H はInspectorで編集</span><span className="ribbon-lock-indicator">🔒 Layer Lock適用</span></div><div className="ribbon-group__label">{context}</div></div>
  </div>;
}

function DisplayRibbon({
  viewPrefs,
  onToggleView,
  guides,
  onAddHorizontalGuide,
  onAddVerticalGuide,
  onDeleteGuide,
  onDeleteAllGuides,
}: {
  viewPrefs: { showGrid: boolean; snapToGrid: boolean; showGuides: boolean; snapToGuides: boolean; showRulers: boolean };
  onToggleView: (key: 'showGrid' | 'snapToGrid' | 'showGuides' | 'snapToGuides' | 'showRulers') => void;
  guides: readonly { id: string; orientation: 'horizontal' | 'vertical'; position: number }[];
  onAddHorizontalGuide: () => void;
  onAddVerticalGuide: () => void;
  onDeleteGuide: (id: string) => void;
  onDeleteAllGuides: () => void;
}) {
  const toggle = (key: keyof typeof viewPrefs, label: string) => (
    <button type="button" className={`ribbon-btn ribbon-btn--small ${viewPrefs[key] ? 'ribbon-btn--active' : ''}`} onClick={() => onToggleView(key)}>
      <span className="ribbon-btn__label">{label}</span>
    </button>
  );
  return <div className="ribbon ribbon--home">
    <div className="ribbon-group"><div className="ribbon-group__rows"><div className="ribbon-row">
      {toggle('showGrid', 'グリッド表示')}
      {toggle('snapToGrid', 'グリッドSnap')}
      {toggle('showGuides', 'ガイド表示')}
      {toggle('snapToGuides', 'ガイドSnap')}
      {toggle('showRulers', 'ルーラー')}
    </div></div></div>
    <div className="ribbon-group"><div className="ribbon-group__rows"><div className="ribbon-row">
      <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onAddHorizontalGuide}><span className="ribbon-btn__label">＋水平ガイド</span></button>
      <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onAddVerticalGuide}><span className="ribbon-btn__label">＋垂直ガイド</span></button>
      <button type="button" className="ribbon-btn ribbon-btn--small" onClick={onDeleteAllGuides} disabled={guides.length === 0}><span className="ribbon-btn__label">ガイド全削除</span></button>
    </div><div className="ribbon-row ribbon-row--compact">
      {guides.map((guide) => <button key={guide.id} type="button" className="ribbon-btn ribbon-btn--tiny" onClick={() => onDeleteGuide(guide.id)} title="ガイドを削除">{guide.orientation === 'vertical' ? 'V' : 'H'} {Math.round(guide.position)}</button>)}
    </div></div></div>
  </div>;
}

/**
 * 「検証」タブ。
 *
 * Router v2 適用率と制約違反の統計情報を表示する（GAP_CLOSURE_IMPLEMENTATION_SPEC.md §10.2）。
 */
function VerifyRibbon() {
  const [coverage, setCoverage] = useState(
    typeof window !== 'undefined' ? window.__CAD_DEBUG__?.getRoutingCoverage?.() : null,
  );

  // Update coverage display when tab is activated
  const handleRefresh = () => {
    if (typeof window !== 'undefined' && window.__CAD_DEBUG__?.getRoutingCoverage) {
      setCoverage(window.__CAD_DEBUG__.getRoutingCoverage());
    }
  };

  const applicationRate = coverage
    ? typeof window !== 'undefined' && window.__CAD_DEBUG__?.getRoutingApplicationRate
      ? window.__CAD_DEBUG__.getRoutingApplicationRate(coverage)
      : 0
    : 0;

  const applicationRatePercent = Math.round(applicationRate * 100);

  return (
    <div className="ribbon ribbon--verify">
      <div className="ribbon-group">
        <div className="ribbon-group__rows">
          <div className="ribbon-row">
            <button
              type="button"
              className="ribbon-btn ribbon-btn--small"
              onClick={handleRefresh}
              title="Router 診断情報を更新する"
            >
              <span className="ribbon-btn__icon">🔄</span>
              <span className="ribbon-btn__label">更新</span>
            </button>
          </div>
        </div>
        <div className="ribbon-group__label">検証ツール</div>
      </div>

      <div className="ribbon-group ribbon-group--diagnostics">
        <div className="ribbon-group__rows">
          <div className="ribbon-row ribbon-row--diagnostics">
            <div className="ribbon-diagnostic-item">
              <span className="ribbon-diagnostic-label">Router v2 適用率</span>
              <span className="ribbon-diagnostic-value">{applicationRatePercent}%</span>
            </div>
            <div className="ribbon-diagnostic-item">
              <span className="ribbon-diagnostic-label">総枝数</span>
              <span className="ribbon-diagnostic-value">{coverage?.totalBranches ?? 0}</span>
            </div>
            <div className="ribbon-diagnostic-item">
              <span className="ribbon-diagnostic-label">v2 枝数</span>
              <span className="ribbon-diagnostic-value">{coverage?.v2Branches ?? 0}</span>
            </div>
            <div className="ribbon-diagnostic-item">
              <span className="ribbon-diagnostic-label">v1 枝数</span>
              <span className="ribbon-diagnostic-value">{coverage?.v1Branches ?? 0}</span>
            </div>
            <div className="ribbon-diagnostic-item">
              <span className="ribbon-diagnostic-label">混合枝数</span>
              <span className="ribbon-diagnostic-value">{coverage?.mixedBranches ?? 0}</span>
            </div>
            <div className="ribbon-diagnostic-item">
              <span className="ribbon-diagnostic-label">制約緩和枝数</span>
              <span className="ribbon-diagnostic-value">{coverage?.relaxedBranches?.length ?? 0}</span>
            </div>
          </div>
        </div>
        <div className="ribbon-group__label">Router 診断</div>
      </div>
    </div>
  );
}

/**
 * 「挿入」タブ。
 *
 * アイコンは`SymbolPreview`(instantiate()→SvgTree)を縮小表示するだけで、
 * 別途アイコンSVGを手描きしない — Canvasへ実際に置かれるSymbolと
 * Ribbon iconが同一のGeometry Engineを通るため、両者が食い違うことは
 * 構造上あり得ない。
 *
 * 常時表示の頻出Symbolに加え、「その他」ボタンから Catalog registry
 * (`allDefs()`) 全件を検索できる popover を開く (GAP_CLOSURE_IMPLEMENTATION_SPEC.md
 * §10.2 挿入: 「各groupの末尾に「その他」を置き、検索可能なpopoverを開く」)。
 * 1件だけの global popover にしてある — group ごとに同じ検索UIを複製する
 * 意味が薄く、「見つからなかった残りの Symbol を探す」という用途には
 * 横断検索の方が合う。
 */
function InsertRibbon({
  onInsertSymbol,
  onInsertAnnotation,
  onInsertAsset,
  onInsertSharedBus,
  onInsertStageSpan,
  onInsertShape,
  onInsertStack,
  onInsertStructuredBlock,
}: {
  onInsertSymbol?: (spec: InsertSymbolSpec) => void;
  onInsertAnnotation?: () => void;
  onInsertAsset?: () => void;
  onInsertSharedBus?: () => void;
  onInsertStageSpan?: () => void;
  onInsertShape?: () => void;
  onInsertStack?: () => void;
  onInsertStructuredBlock?: () => void;
}) {
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherQuery, setOtherQuery] = useState('');
  const otherButtonRef = useRef<HTMLButtonElement>(null);

  const otherResults = useMemo(() => {
    if (!otherOpen) return [];
    const q = otherQuery.trim().toLowerCase();
    return allDefs()
      .filter((d) => d.variant !== 'default')
      .filter((d) => q === '' || `${d.type}/${d.variant} ${d.title}`.toLowerCase().includes(q))
      .slice(0, 60);
  }, [otherOpen, otherQuery]);

  return (
    <div className="ribbon ribbon--insert">
      {INSERT_PALETTE.map((group) => (
        <div className="ribbon-group" key={group.title}>
          <div className="ribbon-group__rows">
            <div className="ribbon-row ribbon-row--insert">
              {group.items.map((item) => (
                <button
                  key={item.shortName}
                  type="button"
                  className="ribbon-btn ribbon-btn--insert"
                  disabled={!onInsertSymbol}
                  onClick={() => onInsertSymbol?.(item)}
                  title={`${item.label} を挿入`}
                >
                  <SymbolPreview type={item.type} variant={item.variant} props={item.properties} scale={0.5} />
                  <span className="ribbon-btn__label">{item.label}</span>
                </button>
              ))}
              {group.title === '注釈' && <button type="button" className="ribbon-btn ribbon-btn--insert" disabled={!onInsertAnnotation} onClick={onInsertAnnotation} title="自由テキストを挿入"><span className="ribbon-btn__icon">T</span><span className="ribbon-btn__label">自由テキスト</span></button>}
              {group.title === '注釈' && <button type="button" className="ribbon-btn ribbon-btn--insert" disabled={!onInsertAsset} onClick={onInsertAsset} title="SVG/画像を挿入"><span className="ribbon-btn__icon">▧</span><span className="ribbon-btn__label">画像/SVG</span></button>}
              {group.title === '注釈' && <button type="button" className="ribbon-btn ribbon-btn--insert" disabled={!onInsertSharedBus} onClick={onInsertSharedBus} title="共有Busを挿入"><span className="ribbon-btn__icon">━</span><span className="ribbon-btn__label">Shared Bus</span></button>}
              {group.title === '注釈' && <button type="button" className="ribbon-btn ribbon-btn--insert" disabled={!onInsertStageSpan} onClick={onInsertStageSpan} title="Stage spanを挿入"><span className="ribbon-btn__icon">↔</span><span className="ribbon-btn__label">Stage Span</span></button>}
              {group.title === '注釈' && <button type="button" className="ribbon-btn ribbon-btn--insert" disabled={!onInsertShape} onClick={onInsertShape} title="Shapeを挿入"><span className="ribbon-btn__icon">▭</span><span className="ribbon-btn__label">Shape</span></button>}
              {group.title === '注釈' && <button type="button" className="ribbon-btn ribbon-btn--insert" disabled={!onInsertStack} onClick={onInsertStack} title="Stacked Cardを挿入"><span className="ribbon-btn__icon">▤</span><span className="ribbon-btn__label">Stack</span></button>}
              {group.title === '注釈' && <button type="button" className="ribbon-btn ribbon-btn--insert" disabled={!onInsertStructuredBlock} onClick={onInsertStructuredBlock} title="Structured Blockを挿入"><span className="ribbon-btn__icon">▤</span><span className="ribbon-btn__label">Table Block</span></button>}
            </div>
          </div>
          <div className="ribbon-group__label">{group.title}</div>
        </div>
      ))}

      <div className="ribbon-group ribbon-group--insert-other">
        <div className="ribbon-group__rows">
          <div className="ribbon-row">
            <button
              ref={otherButtonRef}
              type="button"
              className="ribbon-btn ribbon-btn--tiny"
              onClick={() => setOtherOpen((v) => !v)}
              title="Catalog の全Symbolを検索して挿入する"
            >
              <span className="ribbon-btn__icon">⋯</span>
              <span className="ribbon-btn__label">その他</span>
            </button>
          </div>
        </div>
        <div className="ribbon-group__label">検索</div>

        <Popover
          open={otherOpen}
          anchorRef={otherButtonRef}
          onClose={() => setOtherOpen(false)}
          className="ribbon-insert-popover"
          ariaLabel="Symbolを検索して挿入"
        >
            <input
              type="search"
              autoFocus
              className="ribbon-insert-popover__search"
              placeholder="type/variant または表示名で検索"
              value={otherQuery}
              onChange={(e) => setOtherQuery(e.target.value)}
            />
            <div className="ribbon-insert-popover__results">
              {otherResults.length === 0 ? (
                <p className="ribbon-insert-popover__empty">該当する Symbol が無い</p>
              ) : (
                otherResults.map((d) => (
                  <button
                    key={`${d.type}/${d.variant}`}
                    type="button"
                    className="ribbon-btn ribbon-btn--insert"
                    disabled={!onInsertSymbol}
                    onClick={() => {
                      onInsertSymbol?.({
                        type: d.type,
                        variant: d.variant,
                        shortName: d.variant.replace(/[^a-z0-9]+/gi, '').slice(0, 8) || d.type,
                        properties: {},
                      });
                      setOtherOpen(false);
                    }}
                    title={`${d.title} (${d.type}/${d.variant}) を挿入`}
                  >
                    <SymbolPreview type={d.type} variant={d.variant} scale={0.5} />
                    <span className="ribbon-btn__label">{d.title}</span>
                  </button>
                ))
              )}
            </div>
        </Popover>
      </div>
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
