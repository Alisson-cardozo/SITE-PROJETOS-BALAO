import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';

export type ViewBoxTuple = [number, number, number, number];

export interface PanZoomSvgHandle {
  reset: () => void;
  zoomBy: (factor: number) => void;
}

interface PanZoomSvgProps {
  baseBox: ViewBoxTuple;
  children: ReactNode;
}

/**
 * Interactive CAD-style SVG viewport with mouse-wheel zoom anchored at the cursor,
 * click-and-drag pan, and reset/zoom imperative controls.
 */
export const PanZoomSvg = forwardRef<PanZoomSvgHandle, PanZoomSvgProps>(function PanZoomSvg(
  { baseBox, children },
  ref
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<ViewBoxTuple>(baseBox);
  const boxRef = useRef<ViewBoxTuple>(box);
  boxRef.current = box;

  const baseKey = `${baseBox[0].toFixed(2)}|${baseBox[1].toFixed(2)}|${baseBox[2].toFixed(2)}|${baseBox[3].toFixed(2)}`;
  const baseBoxRef = useRef<ViewBoxTuple>(baseBox);
  baseBoxRef.current = baseBox;

  // Reset camera whenever the underlying geometry bounds change meaningfully
  useEffect(() => {
    setBox(baseBoxRef.current);
  }, [baseKey]);

  // Helper: compute exact screen-to-world scale under preserveAspectRatio="xMidYMid meet"
  const getScreenMetrics = useCallback((vb: ViewBoxTuple) => {
    const el = hostRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const [vx, vy, vw, vh] = vb;
    const scale = Math.min(rect.width / vw, rect.height / vh);
    const renderedW = vw * scale;
    const renderedH = vh * scale;
    const offsetX = (rect.width - renderedW) / 2;
    const offsetY = (rect.height - renderedH) / 2;
    return { rect, scale, offsetX, offsetY, vx, vy, vw, vh };
  }, []);

  const zoomAt = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const current = boxRef.current;
      const metrics = getScreenMetrics(current);
      if (!metrics) return;

      const [, , baseW, baseH] = baseBoxRef.current;
      const { rect, scale, offsetX, offsetY, vx, vy, vw, vh } = metrics;

      // Clamp zoom between 40x zoom-in and 3x zoom-out relative to baseBox
      const minW = baseW / 40;
      const maxW = baseW * 3;
      const clampedFactor = Math.max(minW / vw, Math.min(maxW / vw, factor));

      const worldX = vx + (clientX - rect.left - offsetX) / scale;
      const worldY = vy + (clientY - rect.top - offsetY) / scale;

      const nextW = vw * clampedFactor;
      const nextH = vh * clampedFactor;
      const nextX = worldX - (worldX - vx) * clampedFactor;
      const nextY = worldY - (worldY - vy) * clampedFactor;

      // Keep aspect ratio strictly proportional to baseBox
      const finalH = (nextW * baseH) / baseW;
      const nextBox: ViewBoxTuple = [nextX, nextY + (nextH - finalH) / 2, nextW, finalH];
      setBox(nextBox);
    },
    [getScreenMetrics]
  );

  useImperativeHandle(
    ref,
    () => ({
      reset: () => setBox(baseBoxRef.current),
      zoomBy: (factor: number) => {
        const el = hostRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
      },
    }),
    [zoomAt]
  );

  // Non-passive wheel listener so wheel zooms smoothly without scrolling the page
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = Math.max(-180, Math.min(180, e.deltaY));
      const factor = Math.exp(delta * 0.0018);
      zoomAt(e.clientX, e.clientY, factor);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Pointer drag pan
  const dragRef = useRef<{ active: boolean; id: number; lastX: number; lastY: number }>({
    active: false,
    id: -1,
    lastX: 0,
    lastY: 0,
  });
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, id: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.id !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    const metrics = getScreenMetrics(boxRef.current);
    if (!metrics) return;
    const [vx, vy, vw, vh] = boxRef.current;
    setBox([vx - dx / metrics.scale, vy - dy / metrics.scale, vw, vh]);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.id !== e.pointerId) return;
    dragRef.current.active = false;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <div
      ref={hostRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        cursor: dragging ? 'grabbing' : 'grab',
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      <svg
        viewBox={`${box[0]} ${box[1]} ${box[2]} ${box[3]}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        {children}
      </svg>
    </div>
  );
});
