/**
 * CDC (Clock Domain Crossing) 検査結果パネル (仕様書 §9、指示Aフェーズ8)。
 *
 * `runCdcCheck` (src/core/checks/cdc.ts) の `CdcFinding[]` を Path 単位で表示する。
 * Detected/Potential の区別、Sign-off ではない旨は必ず表示する。
 */

import { useState } from 'react';
import type { CdcFinding } from '../core/checks/cdc';
import type { UserOverridesJson, WaiverJson } from '../core/model/types';

export interface CdcPanelProps {
  findings: readonly CdcFinding[];
  checked: number;
  waived: number;
  edit: (label: string, mutate: (current: UserOverridesJson) => UserOverridesJson, mergeKey?: string) => void;
}

export function CdcPanel({ findings, checked, waived, edit }: CdcPanelProps) {
  const [waiverTarget, setWaiverTarget] = useState<CdcFinding | undefined>(undefined);

  const detected = findings.filter((f) => f.confidence === 'detected' && !f.waivedBy).length;
  const potential = findings.filter((f) => f.confidence === 'potential' && !f.waivedBy).length;
  const skipped = findings.filter((f) => f.waivedBy).length;

  const addWaiver = (finding: CdcFinding, reason: string) => {
    if (!reason.trim()) return;
    const waiver: WaiverJson = {
      id: `waiver-${finding.code}-${finding.path.join('_')}`,
      path: finding.path,
      code: finding.code,
      reason: reason.trim(),
      scope: finding.moduleName,
      author: 'GUI',
    };
    edit('CDC Waiver 追加', (current) => {
      const circuit = current.circuit ?? {};
      const list = (circuit.waivers ?? []) as WaiverJson[];
      const idx = list.findIndex((w) => w.id === waiver.id);
      const nextList = idx >= 0 ? list.map((w, i) => (i === idx ? waiver : w)) : [...list, waiver];
      return { ...current, circuit: { ...circuit, waivers: nextList } };
    });
    setWaiverTarget(undefined);
  };

  return (
    <section className="panel">
      <h2 className="panel__title">
        CDC
        <span className="panel__count">{findings.length}</span>
      </h2>
      <p className="app__note cdc__disclaimer">
        図面ベースの検査であり Sign-off ではない。
        Detected は図から読み取れた経路、Potential は図の情報だけでは断定できない疑い。
      </p>
      <div className="cdc__summary">
        <span>Checked: {checked}</span>
        <span>Detected: {detected}</span>
        <span>Potential: {potential}</span>
        <span>Waived: {waived}</span>
        <span>Skipped: {skipped}</span>
      </div>

      {findings.length === 0 && <p className="app__note">検出された経路は無い。</p>}

      {findings.length > 0 && (
        <table className="problems cdc__table">
          <thead>
            <tr>
              <th>Confidence</th>
              <th>Module</th>
              <th>Path</th>
              <th>内容</th>
              <th>Waiver</th>
            </tr>
          </thead>
          <tbody>
            {findings.map((f, i) => (
              <tr key={`${f.code}-${f.path.join('>')}-${i}`} className={`problems__row--${f.severity}`}>
                <td>
                  <span className={`tag ${f.confidence === 'detected' ? 'tag--error' : 'tag--info'}`}>
                    {f.confidence === 'detected' ? 'Detected' : 'Potential'}
                  </span>
                </td>
                <td>{f.moduleName}</td>
                <td className="cdc__path">{f.path.join(' → ')}</td>
                <td>{f.message}</td>
                <td>
                  {f.waivedBy ? (
                    <span title={f.waivedBy.reason}>Waived</span>
                  ) : waiverTarget === f ? (
                    <WaiverForm onSubmit={(reason) => addWaiver(f, reason)} onCancel={() => setWaiverTarget(undefined)} />
                  ) : (
                    <button type="button" onClick={() => setWaiverTarget(f)}>
                      Waiver…
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function WaiverForm({ onSubmit, onCancel }: { onSubmit: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="cdc__waiver-form">
      <textarea
        placeholder="理由 (必須)"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={2}
      />
      <div>
        <button type="button" disabled={!reason.trim()} onClick={() => onSubmit(reason)}>
          保存
        </button>
        <button type="button" onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}
