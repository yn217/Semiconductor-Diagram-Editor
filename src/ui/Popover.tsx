import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

type PopoverProps = {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
};

/** Body直下に描画する、親要素のoverflow/z-indexに影響されない共通Popover。 */
export function Popover({ open, anchorRef, onClose, children, className, ariaLabel }: PopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });

  const reposition = () => {
    const anchor = anchorRef.current;
    const popup = popoverRef.current;
    if (!anchor || !popup) return;

    const anchorRect = anchor.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    const margin = 12;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const belowTop = anchorRect.bottom + 4;
    const aboveTop = anchorRect.top - popupRect.height - 4;
    const top = belowTop + popupRect.height <= viewportHeight - margin || aboveTop < margin
      ? belowTop
      : aboveTop;
    const left = Math.min(
      Math.max(margin, anchorRect.left),
      Math.max(margin, viewportWidth - popupRect.width - margin),
    );
    const maxHeight = Math.max(120, viewportHeight - Math.max(margin, top) - margin);
    setStyle({ left, top: Math.max(margin, top), maxHeight, visibility: 'visible' });
  };

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    const onViewportChange = () => reposition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!popoverRef.current?.contains(target) && !anchorRef.current?.contains(target)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={popoverRef}
      className={className}
      role="dialog"
      aria-label={ariaLabel}
      style={style}
      onPointerDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}
