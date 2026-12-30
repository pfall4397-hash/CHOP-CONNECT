import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

interface SwipeableNotificationRowProps {
  children: React.ReactNode;
  onDelete: () => void;
  disabled?: boolean;
  className?: string;
}

const SWIPE_DELETE_THRESHOLD = 90;

/**
 * Allows deleting a notification by swiping right (pointer/touch drag >= 90px)
 * while preserving vertical scrolling (touch-action: pan-y) and accessible buttons.
 */
export function SwipeableNotificationRow({
  children,
  onDelete,
  disabled = false,
  className = '',
}: SwipeableNotificationRowProps) {
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const isHorizontalRef = useRef<boolean | null>(null);
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const reset = () => {
    startXRef.current = null;
    startYRef.current = null;
    isHorizontalRef.current = null;
    setDragging(false);
    setOffsetX(0);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    // Ignore drags starting directly on interactive controls (buttons/links)
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea') && e.pointerType === 'mouse') {
      return;
    }
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    isHorizontalRef.current = null;
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || startXRef.current === null || startYRef.current === null) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (isHorizontalRef.current === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      isHorizontalRef.current = Math.abs(dx) > Math.abs(dy) && dx > 0;
    }

    if (!isHorizontalRef.current) return;
    const clamped = Math.max(0, Math.min(180, dx));
    setOffsetX(clamped);
  };

  const handlePointerEnd = () => {
    if (disabled || startXRef.current === null) return;
    const shouldDelete = offsetX >= SWIPE_DELETE_THRESHOLD;
    reset();
    if (shouldDelete) {
      onDelete();
    }
  };

  const progress = Math.min(1, offsetX / SWIPE_DELETE_THRESHOLD);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {/* Delete backdrop revealed on swipe right */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 flex items-center justify-start px-5 transition-colors ${
          progress >= 1 ? 'bg-rose-600' : 'bg-rose-500/90'
        }`}
        style={{ opacity: offsetX > 2 ? 1 : 0 }}
      >
        <div
          className="inline-flex items-center gap-2 text-white text-xs font-bold"
          style={{ transform: `scale(${0.85 + progress * 0.15})` }}
        >
          <Trash2 className="w-4 h-4" />
          <span>{progress >= 1 ? 'Relâcher pour supprimer' : 'Glisser pour supprimer'}</span>
        </div>
      </div>

      {/* Foreground swipeable row */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={reset}
        onPointerLeave={() => {
          if (dragging) handlePointerEnd();
        }}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: dragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative bg-white dark:bg-slate-900 touch-pan-y select-none"
      >
        {children}
      </div>
    </div>
  );
}
