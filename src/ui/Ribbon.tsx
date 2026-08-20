/**
 * PowerPoint風リボンUI。Toolbar.tsx の後継。
 *
 * タブ形式で複数のリボングループを切り替える。
 * 今回は「ホーム」タブのみが実装済みで、他のタブは空/プレースホルダ。
 */

import { useMemo, useState } from 'react';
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

export function Ribbon({
  tool,
  setTool,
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
}: {
  tool: Tool;
  setTool: (t: Tool) => void;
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
         * 表示/検証/スタイル/AI は Router diagnostics・Style structured editor・
         * AI draft-preview-commit UI が無いためまだ隠す。
         */}
        {['ホーム', '挿入'].map((tab) => (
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
          <div className="ribbon ribbon--home">
            {/* ツール / 編集 */}
            <div className="ribbon-group">
              <div className="ribbon-group__rows">
                <div className="ribbon-row">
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
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--tiny ribbon-btn--more"
                    disabled
                    title="将来の拡張用（現在は未実装）"
                  >
                    <span className="ribbon-btn__icon">⋯</span>
                    <span className="ribbon-btn__label">その他</span>
                  </button>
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
                <div className="ribbon-row ribbon-row--compact">
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    disabled
                    title="グリッド表示切替（現在は未実装）"
                  >
                    <span className="ribbon-btn__icon">▦</span>
                    <span className="ribbon-btn__label">グリッド</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    disabled
                    title="スナップ機能（現在は未実装）"
                  >
                    <span className="ribbon-btn__icon">◎</span>
                    <span className="ribbon-btn__label">スナップ</span>
                  </button>
                </div>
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
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--icon"
                    disabled
                    title="CSS設計（現在は未実装）"
                  >
                    <span className="ribbon-btn__icon">▣</span>
                    <span className="ribbon-btn__label">CSS設計</span>
                  </button>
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
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    disabled
                    title="名前を付けて保存（現在は未実装）"
                  >
                    <span className="ribbon-btn__icon">▣</span>
                    <span className="ribbon-btn__label">名前を付けて保存</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    onClick={onExportSvg}
                    title="SVG として書き出す"
                  >
                    <span className="ribbon-btn__icon">⤴</span>
                    <span className="ribbon-btn__label">エクスポート</span>
                  </button>
                  <button
                    type="button"
                    className="ribbon-btn ribbon-btn--small"
                    disabled
                    title="印刷（現在は未実装）"
                  >
                    <span className="ribbon-btn__icon">🖨</span>
                    <span className="ribbon-btn__label">印刷</span>
                  </button>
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
        ) : activeTab === '挿入' ? (
          <InsertRibbon onInsertSymbol={onInsertSymbol} />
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

/**
 * 「挿入」タブ。
 *
 * アイコンは`SymbolPreview`(instantiate()→SvgTree)を縮小表示するだけで、
 * 別途アイコンSVGを手描きしない — Canvasへ実際に置かれるSymbolと
 * Ribbon iconが同一のGeometry Engineを通るため、両者が食い違うことは
 * 構造上あり得ない。
 *
 * ドロップダウンの詳細variant一覧は未実装 (常時表示の頻出Symbolのみ)。
 */
function InsertRibbon({
  onInsertSymbol,
}: {
  onInsertSymbol?: (spec: InsertSymbolSpec) => void;
}) {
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
            </div>
          </div>
          <div className="ribbon-group__label">{group.title}</div>
        </div>
      ))}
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
