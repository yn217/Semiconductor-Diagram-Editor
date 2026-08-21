/**
 * Problems パネル (仕様書 §8)。
 *
 * 各問題に対して実際に何をしたか (スキップ / Fallback / 強制描画 / Placeholder) を
 * 必ず併記する。「エラーが出た」だけでは、図のどこが信用できないか分からない。
 *
 * 行をクリックすると該当エンティティを選択し、図の該当箇所へ寄せる。
 */

import { useMemo, useState } from 'react';

import type { Issue, IssueAction, IssueCollector, IssueScope, Severity } from '../core/issues/issues';
import type { LintDiagnostic } from '../core/quality/schematicLint';

const ACTION_LABEL: Record<IssueAction, string> = {
  skip: 'スキップ',
  fallback: 'Fallback',
  'force-render': '強制描画',
  placeholder: 'Placeholder',
  none: '—',
};

const SEVERITY_LABEL: Record<Severity, string> = {
  error: 'Error',
  warning: 'Warning',
  info: 'Info',
};

const SCOPE_LABEL: Record<IssueScope, string> = {
  document: 'Document',
  module: 'Module',
  symbol: 'Symbol',
  net: 'Net',
  endpoint: 'Endpoint',
  junction: 'Junction',
  constraint: 'Constraint',
};

export interface ProblemsPanelProps {
  issues: IssueCollector;
  /** 行クリックで該当エンティティを選択する。 */
  onSelectEntity?: (entityId: string) => void;
  /** 行クリック時、対象 Module の階層をまず開く (指示A フェーズ8)。 */
  onDrillDown?: (moduleName: string) => void;
  selection?: ReadonlySet<string>;
  qualityDiagnostics?: readonly LintDiagnostic[];
}

type Filter = 'all' | Severity;

export function ProblemsPanel({ issues, onSelectEntity, onDrillDown, selection, qualityDiagnostics = [] }: ProblemsPanelProps) {
  const [filter, setFilter] = useState<Filter>('all');

  const all = useMemo(() => [...issues.all()].sort(bySeverity), [issues]);
  const counts = useMemo(
    () => ({
      error: all.filter((i) => i.severity === 'error').length,
      warning: all.filter((i) => i.severity === 'warning').length,
      info: all.filter((i) => i.severity === 'info').length,
    }),
    [all],
  );

  const shown = filter === 'all' ? all : all.filter((i) => i.severity === filter);

  return (
    <section className="panel">
      <h2 className="panel__title">
        Problems
        <span className="panel__count">{all.length}</span>

        <span className="problems__filters">
          {(['all', 'error', 'warning', 'info'] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              className={filter === f ? 'is-active' : ''}
              onClick={() => setFilter(f)}
              disabled={f !== 'all' && counts[f] === 0}
            >
              {f === 'all' ? `全 ${all.length}` : `${SEVERITY_LABEL[f]} ${counts[f]}`}
            </button>
          ))}
        </span>
      </h2>

      {all.length === 0 && <p className="app__note">問題は検出されなかった。</p>}
      {all.length > 0 && shown.length === 0 && (
        <p className="app__note">この種別の問題は無い。</p>
      )}

      {shown.length > 0 && (
        <table className="problems">
          <thead>
            <tr>
              <th>種別</th>
              <th>単位</th>
              <th>対象</th>
              <th>Module</th>
              <th>内容</th>
              <th>JSON Pointer</th>
              <th>処理</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((issue, i) => {
              const entity = issue.entityId ?? issue.moduleName;
              const selected = entity !== undefined && selection?.has(entity);
              const clickable = Boolean((entity && onSelectEntity) || (issue.moduleName && onDrillDown));
              const handleClick = clickable
                ? () => {
                    // 仕様書 §8: まず該当 Module 階層を開き、次に図形を選択する
                    if (issue.moduleName && onDrillDown) onDrillDown(issue.moduleName);
                    if (entity && onSelectEntity) onSelectEntity(entity);
                  }
                : undefined;
              return (
                <tr
                  key={`${issue.code}-${entity ?? ''}-${i}`}
                  className={`problems__row--${issue.severity}${selected ? ' is-selected' : ''}${
                    clickable ? ' is-clickable' : ''
                  }`}
                  onClick={handleClick}
                  title={entity ? `${entity} を選択` : undefined}
                >
                  <td>{SEVERITY_LABEL[issue.severity]}</td>
                  <td>{SCOPE_LABEL[issue.scope]}</td>
                  <td className="problems__entity">{entity ?? '—'}</td>
                  <td>{issue.moduleName ?? '—'}</td>
                  <td>{issue.message}</td>
                  <td className="problems__pointer">{issue.pointer ?? '—'}</td>
                  <td className={`problems__action problems__action--${issue.action}`}>
                    {ACTION_LABEL[issue.action]}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {qualityDiagnostics.length > 0 && (
        <section className="problems__quality" aria-label="Schematic quality diagnostics">
          <h3>図面品質Lint</h3>
          <ul>
            {qualityDiagnostics.map((diagnostic, index) => (
              <li key={`${diagnostic.ruleId}-${diagnostic.targetId ?? ''}-${index}`} className={`problems__quality--${diagnostic.severity.toLowerCase()}${diagnostic.targetId && onSelectEntity ? ' is-clickable' : ''}`} onClick={() => diagnostic.targetId && onSelectEntity?.(diagnostic.targetId)}>
                <code>{diagnostic.ruleId}</code> {diagnostic.message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

const RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

function bySeverity(a: Issue, b: Issue): number {
  return RANK[a.severity] - RANK[b.severity];
}
