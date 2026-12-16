import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import {
  dragFloatingBox,
  fitFloatingBox,
  type FloatAction,
  type FloatingBounds,
  type FloatingBox,
} from '../lib/floatingPlayer';

interface DragSession {
  pointerId: number;
  action: FloatAction;
  x: number;
  y: number;
  origin: FloatingBox;
  bounds: FloatingBounds;
  moved: boolean;
}

export function useFloatingPlayer(
  stage: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  onTap: (pointerType: string) => void
) {
  const [box, setBox] = useState<FloatingBox | null>(null);
  const drag = useRef<DragSession | null>(null);

  useLayoutEffect(() => {
    const player = stage.current;
    const area = player?.parentElement;
    if (!enabled || !area || !player) return;

    // The fixed parent excludes the header and mobile navigation.
    const fit = () => {
      drag.current = null;
      const bounds = area.getBoundingClientRect();
      const initial = { right: 0, bottom: 0, width: player.getBoundingClientRect().width };
      setBox(previous => fitFloatingBox(previous ?? initial, bounds));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    return () => {
      observer.disconnect();
      drag.current = null;
    };
  }, [enabled, stage]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    const area = stage.current?.parentElement;
    if (!area || !box || !event.isPrimary || event.button !== 0) return;
    const target = event.target as Element;
    if (target.closest('button, input, select, a, [role="menu"]')) return;
    const corner = target.closest<HTMLElement>('[data-resize-corner]')?.dataset.resizeCorner;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      action: (corner ?? 'move') as FloatAction,
      x: event.clientX,
      y: event.clientY,
      origin: box,
      bounds: area.getBoundingClientRect(),
      moved: false,
    };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < 4) return;
    current.moved = true;
    setBox(dragFloatingBox(current.origin, current.bounds, current.action, dx, dy));
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!current.moved && current.action === 'move') onTap(event.pointerType);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const area = stage.current?.parentElement;
    if (!area || !box || event.target !== event.currentTarget || event.altKey || event.metaKey || event.ctrlKey) return;
    const dx = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0;
    const dy = event.key === 'ArrowUp' ? -16 : event.key === 'ArrowDown' ? 16 : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = area.getBoundingClientRect();
    setBox(event.shiftKey
      ? fitFloatingBox({ ...box, width: box.width + dx - dy }, bounds)
      : dragFloatingBox(box, bounds, 'move', dx, dy));
  }

  return {
    style: enabled && box ? { right: box.right, bottom: box.bottom, width: box.width } : undefined,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp, onKeyDown,
      onLostPointerCapture: () => { drag.current = null; },
    },
  };
}
