/**
 * 新規プロジェクト作成ダイアログ (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §11.3)。
 *
 * プロジェクト名とトップモジュール名をユーザーに入力させるモーダルダイアログ。
 * 入力値の検証はスキーマ定義に従う。
 */

import { useCallback, useState } from 'react';
import { isValidIdentifier } from '../core/io/createProject';

interface CreateProjectDialogProps {
  onConfirm: (projectName: string, topModuleName: string) => void;
  onCancel: () => void;
  isLoading?: boolean;
}

export function CreateProjectDialog({ onConfirm, onCancel, isLoading = false }: CreateProjectDialogProps) {
  const [projectName, setProjectName] = useState('');
  const [topModuleName, setTopModuleName] = useState('top');
  const [error, setError] = useState<string | undefined>(undefined);

  const handleConfirm = useCallback(() => {
    setError(undefined);

    if (!projectName.trim()) {
      setError('プロジェクト名は空にできません');
      return;
    }

    if (!topModuleName.trim()) {
      setError('トップモジュール名は空にできません');
      return;
    }

    if (!isValidIdentifier(topModuleName)) {
      setError(
        `トップモジュール名 "${topModuleName}" は不正です。` +
          '英字、アンダースコア、ドルマークで始まり、その後に英数字、アンダースコア、ドルマークが続く形式にしてください。',
      );
      return;
    }

    onConfirm(projectName, topModuleName);
  }, [projectName, topModuleName, onConfirm]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !isLoading) {
        handleConfirm();
      } else if (e.key === 'Escape') {
        onCancel();
      }
    },
    [handleConfirm, onCancel, isLoading],
  );

  return (
    <div className="create-project-dialog-overlay">
      <div className="create-project-dialog" role="dialog" aria-labelledby="dialog-title">
        <h2 id="dialog-title">新規プロジェクトを作成</h2>

        <div className="create-project-dialog__field">
          <label htmlFor="project-name">プロジェクト名</label>
          <input
            id="project-name"
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.currentTarget.value)}
            onKeyDown={handleKeyDown}
            placeholder="例: My Circuit"
            disabled={isLoading}
            autoFocus
          />
        </div>

        <div className="create-project-dialog__field">
          <label htmlFor="top-module-name">トップモジュール名</label>
          <input
            id="top-module-name"
            type="text"
            value={topModuleName}
            onChange={(e) => setTopModuleName(e.currentTarget.value)}
            onKeyDown={handleKeyDown}
            placeholder="例: top"
            disabled={isLoading}
          />
          <small className="create-project-dialog__hint">英字、アンダースコア、ドルマークで始まる英数字の識別子</small>
        </div>

        {error && <p className="create-project-dialog__error">{error}</p>}

        <div className="create-project-dialog__actions">
          <button type="button" onClick={onCancel} disabled={isLoading}>
            キャンセル
          </button>
          <button type="button" onClick={handleConfirm} disabled={isLoading} className="create-project-dialog__confirm">
            {isLoading ? '作成中…' : '作成'}
          </button>
        </div>
      </div>
    </div>
  );
}
