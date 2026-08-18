/**
 * ペイン間のドラッグ可能な区切り線 (指示A フェーズ3)。
 *
 * Canvas のドラッグ実装と同じ `setPointerCapture` パターンを使う。
 * ダブルクリックで既定幅に戻す。
 */

import { useCallback, useRef } from 'react';

export interface SplitterProps {
  orientation: 'vertical' | 'horizontal';
  /** ドラッグ量 (px) を渡す。呼び出し側で符号や最終幅への変換を行う。 */
  onDrag: (deltaPx: number) => void;
  onDoubleClick?: () => void;
  'aria-label'?: string;
}

export function Splitter({ orientation, onDrag, onDoubleClick, ...rest }: SplitterProps) {
  const last = useRef<{ x: number; y: number } | undefined>(undefined);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    last.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    e.preventDefault();
  }, []);

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!last.current) return;
      const delta = orientation === 'vertical' ? e.clientX - last.current.x : e.clientY - last.current.y;
      last.current = { x: e.clientX, y: e.clientY };
      if (delta !== 0) onDrag(delta);
    },
    [orientation, onDrag],
  );

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    last.current = undefined;
    try {
      (e.currentTarget as Element).releasePointerCapture(e.pointerId);
    } catch {
      // capture していなければ例外になるが無視してよい
    }
  }, []);

  return (
    <div
      className={`splitter splitter--${orientation}`}
      role="separator"
      aria-orientation={orientation === 'vertical' ? 'vertical' : 'horizontal'}
      aria-label={rest['aria-label'] ?? 'パネルの境界'}
      tabIndex={-1}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={onDoubleClick}
    />
  );
}
