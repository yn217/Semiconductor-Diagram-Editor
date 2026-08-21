/**
 * Status バー (仕様書 §8)。`Rendered 84/87 symbols` に相当する件数を出す。
 */

import type { IssueCollector } from '../core/issues/issues';
import type { LoadedProject } from '../core/document/load';
import { useDocumentStore } from '../state/documentStore';

export function StatusBar({
  loaded,
  issues,
  selection,
  refined,
  stale,
  interactionNotice,
}: {
  loaded: LoadedProject;
  /** 配置まで含めた Issue。省略時は読み込み時のものを使う。 */
  issues?: IssueCollector;
  selection?: ReadonlySet<string>;
  /** ELK による配置が反映済みか。 */
  refined?: boolean;
  /** 直前の正常な図を表示しているか (§8)。 */
  stale?: boolean;
  /** Drag中のDrop先・拒否理由など、Document履歴に入らない一時通知。 */
  interactionNotice?: string;
}) {
  const all = issues ?? loaded.issues;
  const errors = all.bySeverity('error').length;
  const warnings = all.bySeverity('warning').length;
  const lastAction = useDocumentStore((s) => s.lastAction);
  const isV2 = useDocumentStore((s) => s.isV2);
  const workspaceState = useDocumentStore((s) => s.workspace);
  const fileOverlay = useDocumentStore((s) => s.fileOverlay);
  const pendingCount = Object.keys(fileOverlay).length;

  return (
    <footer className="status">
      <span className="status__item" title="現在のドキュメントの永続化状態 (Phase 11)">
        {workspaceState
          ? `📁 ${workspaceState.name} (${isV2 ? 'v2' : 'v1'})${pendingCount > 0 ? ` — 未保存 ${pendingCount}件` : ''}`
          : `${isV2 ? 'v2' : 'v1'} (folder 未接続, autosave のみ)`}
      </span>
      <span className="status__item">top: {loaded.model.topModule || '(未指定)'}</span>
      <span className="status__item">modules {loaded.model.modules.size}</span>
      {selection && selection.size > 0 && (
        <span className="status__item">選択 {selection.size}</span>
      )}
      {lastAction && <span className="status__item">{lastAction}</span>}
      {interactionNotice && <span className="status__item">{interactionNotice}</span>}
      {all.summary().map((s) => (
        <span key={s} className="status__item">
          {s}
        </span>
      ))}
      <span className="status__item" data-testid="layout-engine">
        {refined ? 'layout: ELK' : 'layout: 素朴配置'}
      </span>
      <span className="status__spacer" />
      {(loaded.usedFallback || stale) && (
        <span className="status__item status__item--warn">last-valid を表示中</span>
      )}
      <span className={errors > 0 ? 'status__item status__item--error' : 'status__item'}>
        {errors} errors
      </span>
      <span className={warnings > 0 ? 'status__item status__item--warn' : 'status__item'}>
        {warnings} warnings
      </span>
    </footer>
  );
}
