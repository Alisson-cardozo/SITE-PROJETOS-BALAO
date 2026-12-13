import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Eye, EyeOff, Maximize2, Minus, Plus, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { LequeCanvasViewport, type LequeCanvasHandle } from './LequeCanvasViewport';
import type { GomoGeometry, TaqueamentoResult } from '../lib/gomoWizardEngine';
import {
  coneUVToLayout,
  type FanSector,
  type FanType,
  type LequeArtworkConfig,
  type LequeLayout,
} from '../lib/lequeEngine';
import {
  cloneWarpGrid,
  coonsPoint,
  innerBetween,
  mapWarpGrid,
  moveWarpHandle,
  pointInPolygon,
  setWarpEdgeCount,
  warpEdgesOf,
  warpHandlesOf,
  warpPerimeter,
  type WarpEdge,
  type WarpGrid,
  type WarpHandle,
  type WarpPt,
} from '../lib/warpGrid';

const CONE_COLORS = ['#f59e0b', '#22d3ee', '#a78bfa', '#f472b6', '#4ade80', '#60a5fa', '#fb7185', '#facc15'];
const HANDLE_HIT_PX = 20;

type DragState =
  | { kind: 'handle'; coneIdx: number; h: WarpHandle }
  | { kind: 'move'; coneIdx: number; startPt: WarpPt; startGrid: WarpGrid };

/** Template sectors (partIndex 0) ordered Bico (TOP) -> Boca (BOTTOM). */
function orderedConeSectors(layout: LequeLayout): FanSector[] {
  return layout.sectors
    .filter((s) => s.partIndex === 0)
    .sort((a, b) => b.coneIndex - a.coneIndex);
}

/** Builds a default curved edge-based WarpGrid for one cone, fitted neatly inside the image. */
export function buildDefaultConeWarp(
  geom: GomoGeometry,
  layout: LequeLayout,
  coneIndex: number,
  imgW: number,
  imgH: number
): WarpGrid {
  const sIdx = layout.sectors.findIndex((s) => s.coneIndex === coneIndex && s.partIndex === 0);
  const sec = sIdx >= 0 ? layout.sectors[sIdx] : undefined;
  const pBox = layout.previewBox;
  if (!sec || pBox.width <= 0 || pBox.height <= 0 || imgW <= 0 || imgH <= 0) {
    return {
      corners: [
        { x: 0.15, y: 0.15 },
        { x: 0.85, y: 0.15 },
        { x: 0.85, y: 0.85 },
        { x: 0.15, y: 0.85 },
      ],
      topInner: [
        { x: 0.38, y: 0.15 },
        { x: 0.62, y: 0.15 },
      ],
      bottomInner: [
        { x: 0.38, y: 0.85 },
        { x: 0.62, y: 0.85 },
      ],
      leftInner: [{ x: 0.15, y: 0.5 }],
      rightInner: [{ x: 0.85, y: 0.5 }],
    };
  }

  const gOff = layout.gridOffsets[sIdx] ?? { x: 0, y: 0 };
  const s = Math.min((imgW * 0.9) / pBox.width, (imgH * 0.9) / pBox.height);
  const ox = (imgW - pBox.width * s) / 2;
  const oy = (imgH - pBox.height * s) / 2;

  const toNorm = (u: number, v: number): WarpPt => {
    const [px, py] = coneUVToLayout(geom, sec, u, v);
    return {
      x: Math.max(0.01, Math.min(0.99, (ox + (px + gOff.x - pBox.minX) * s) / imgW)),
      y: Math.max(0.01, Math.min(0.99, (oy + (py + gOff.y - pBox.minY) * s) / imgH)),
    };
  };

  const spreadIfPinched = (pts: WarpPt[], minWidth = 0.14): WarpPt[] => {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) >= minWidth) return pts;
    const cx = (first.x + last.x) / 2;
    const cy = (first.y + last.y) / 2;
    const a: WarpPt = { x: Math.max(0.02, cx - minWidth / 2), y: cy };
    const b: WarpPt = { x: Math.min(0.98, cx + minWidth / 2), y: cy };
    return [a, ...innerBetween(a, b, pts.length - 1), b];
  };

  const topRow = spreadIfPinched([0, 0.25, 0.5, 0.75, 1].map((u) => toNorm(u, 0)));
  const botRow = spreadIfPinched([0, 0.25, 0.5, 0.75, 1].map((u) => toNorm(u, 1)));

  return {
    corners: [topRow[0], topRow[topRow.length - 1], botRow[botRow.length - 1], botRow[0]],
    topInner: topRow.slice(1, -1),
    bottomInner: botRow.slice(1, -1),
    leftInner: [toNorm(0, 0.5)],
    rightInner: [toNorm(1, 0.5)],
  };
}

export function computeDefaultReadyFanWarps(
  geom: GomoGeometry,
  layout: LequeLayout,
  imgW: number,
  imgH: number
): Record<number, WarpGrid> {
  const out: Record<number, WarpGrid> = {};
  for (const sec of orderedConeSectors(layout)) {
    out[sec.coneIndex] = buildDefaultConeWarp(geom, layout, sec.coneIndex, imgW, imgH);
  }
  return out;
}

interface Props {
  src: string;
  processedSrc?: string;
  geom: GomoGeometry;
  taq: TaqueamentoResult;
  smooth: boolean;
  fanType: FanType;
  onFanTypeChange?: (ft: FanType) => void;
  layout: LequeLayout;
  goreSpan: number;
  repeatAround: boolean;
  warps: Record<number, WarpGrid>;
  onChange: (next: Record<number, WarpGrid>) => void;
  onClose: () => void;
}

export function ReadyFanAlignEditor({
  src,
  processedSrc,
  geom,
  taq,
  smooth,
  fanType,
  onFanTypeChange,
  layout,
  goreSpan,
  repeatAround,
  warps,
  onChange,
  onClose,
}: Props) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<LequeCanvasHandle | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 600, h: 700 });
  const sectors = useMemo(() => orderedConeSectors(layout), [layout]);
  const totalCones = sectors.length;
  const [activeCone, setActiveCone] = useState<number>(0);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showPreview, setShowPreview] = useState<boolean>(true);
  const [mobileTab, setMobileTab] = useState<'grade' | 'preview'>('grade');
  const dragRef = useRef<DragState | null>(null);

  const [localWarps, setLocalWarps] = useState<Record<number, WarpGrid>>(warps);
  const [previewWarps, setPreviewWarps] = useState<Record<number, WarpGrid>>(warps);
  const [isDragging, setIsDragging] = useState(false);
  const localWarpsRef = useRef(localWarps);
  localWarpsRef.current = localWarps;
  const lastCommittedRef = useRef<Record<number, WarpGrid>>(warps);
  const dragRectRef = useRef<DOMRect | null>(null);
  const moveRafRef = useRef<number>(0);
  const previewTimerRef = useRef<number>(0);
  const lastPreviewTsRef = useRef<number>(0);
  const pendingClientRef = useRef<{ x: number; y: number } | null>(null);

  // Sync external warps changes (e.g. parent reset) without echoing our own commits
  useEffect(() => {
    if (warps === lastCommittedRef.current) return;
    lastCommittedRef.current = warps;
    localWarpsRef.current = warps;
    setLocalWarps(warps);
    setPreviewWarps(warps);
  }, [warps]);

  useEffect(() => {
    return () => {
      if (moveRafRef.current) window.cancelAnimationFrame(moveRafRef.current);
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    };
  }, []);

  const commitExternal = useCallback(
    (next: Record<number, WarpGrid>) => {
      lastCommittedRef.current = next;
      localWarpsRef.current = next;
      setLocalWarps(next);
      setPreviewWarps(next);
      onChange(next);
    },
    [onChange]
  );

  // Zoom & Pan (origin 0,0)
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const panDragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  const spaceDownRef = useRef(false);

  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = true;
    };
    const ku = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const upd = () => setStageSize({ w: Math.max(200, el.clientWidth), h: Math.max(200, el.clientHeight) });
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showPreview, mobileTab]);

  useEffect(() => {
    setImgSize(null);
    const img = new Image();
    img.onload = () => setImgSize({ w: img.naturalWidth || img.width || 1, h: img.naturalHeight || img.height || 1 });
    img.src = src;
  }, [src]);

  useEffect(() => {
    if (!imgSize) return;
    const cur = localWarpsRef.current;
    const missing = sectors.some((s) => !cur[s.coneIndex]);
    if (!missing) return;
    const defs = computeDefaultReadyFanWarps(geom, layout, imgSize.w, imgSize.h);
    commitExternal({ ...defs, ...cur });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgSize, sectors]);

  // Compute exact fitted canvas dimensions inside stageSize (maximizes area cleanly on every monitor)
  const boxDims = useMemo(() => {
    const aspect = imgSize ? imgSize.w / Math.max(1, imgSize.h) : 0.75;
    const pad = 16;
    const availW = Math.max(120, stageSize.w - pad * 2);
    const availH = Math.max(120, stageSize.h - pad * 2);
    let w = availH * aspect;
    let h = availH;
    if (w > availW) {
      w = availW;
      h = availW / aspect;
    }
    return { w: Math.round(w), h: Math.round(h) };
  }, [imgSize, stageSize]);

  const clampPan = useCallback((p: { x: number; y: number }, z: number, rect: DOMRect) => ({
    x: Math.min(rect.width * 0.35, Math.max((1 - z) * rect.width - rect.width * 0.35, p.x)),
    y: Math.min(rect.height * 0.35, Math.max((1 - z) * rect.height - rect.height * 0.35, p.y)),
  }), []);

  const toNormFromRect = useCallback((clientX: number, clientY: number, rect: DOMRect): WarpPt => {
    const p = panRef.current;
    const z = zoomRef.current;
    return {
      x: Math.max(-0.04, Math.min(1.04, (clientX - rect.left - p.x) / (z * rect.width))),
      y: Math.max(-0.04, Math.min(1.04, (clientY - rect.top - p.y) / (z * rect.height))),
    };
  }, []);

  const toNorm = useCallback(
    (clientX: number, clientY: number): WarpPt => {
      const rect = dragRectRef.current ?? containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return toNormFromRect(clientX, clientY, rect);
    },
    [toNormFromRect]
  );

  const zoomAtPoint = useCallback(
    (nz: number, clientX?: number, clientY?: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const z = Math.max(1, Math.min(8, nz));
      const ax = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const ay = clientY !== undefined ? clientY - rect.top : rect.height / 2;
      setPan((prev) => clampPan({ x: ax - (z * (ax - prev.x)) / zoom, y: ay - (z * (ay - prev.y)) / zoom }, z, rect));
      setZoom(z);
    },
    [zoom, clampPan]
  );

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  /** Auto-zooms smoothly onto the active cone so small corners/arcs fill the screen! */
  const focusActiveCone = useCallback(() => {
    const el = containerRef.current;
    const g = localWarpsRef.current[activeCone];
    if (!el || !g) return;
    const rect = el.getBoundingClientRect();
    const pts = warpPerimeter(g);
    let minX = 1, minY = 1, maxX = 0, maxY = 0;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const bw = Math.max(0.12, maxX - minX);
    const bh = Math.max(0.12, maxY - minY);
    const z = Math.max(1, Math.min(5, 0.82 / Math.max(bw, bh)));
    const cx = ((minX + maxX) / 2) * rect.width;
    const cy = ((minY + maxY) / 2) * rect.height;
    setZoom(z);
    setPan(clampPan({ x: rect.width / 2 - cx * z, y: rect.height / 2 - cy * z }, z, rect));
  }, [activeCone, clampPan]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      zoomAtPoint(zoom * (e.deltaY < 0 ? 1.18 : 1 / 1.18), e.clientX, e.clientY);
    },
    [zoom, zoomAtPoint]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      dragRectRef.current = rect;
      const curPan = panRef.current;
      const curZoom = zoomRef.current;
      const curWarps = localWarpsRef.current;

      if (e.button === 1 || e.button === 2 || spaceDownRef.current) {
        panDragRef.current = { startX: e.clientX, startY: e.clientY, panX: curPan.x, panY: curPan.y };
        el.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      // 1) Hit-test handles (prioritize active cone)
      const ordered = [...sectors].sort((a, b) => (a.coneIndex === activeCone ? -1 : b.coneIndex === activeCone ? 1 : 0));
      let bestHandle: { coneIdx: number; h: WarpHandle; dist: number } | null = null;
      if (showGrid) {
        for (const sec of ordered) {
          const g = curWarps[sec.coneIndex];
          if (!g) continue;
          let localBest: { h: WarpHandle; dist: number } | null = null;
          for (const { h, p } of warpHandlesOf(g)) {
            const hx = curPan.x + curZoom * (p.x * rect.width);
            const hy = curPan.y + curZoom * (p.y * rect.height);
            const dist = Math.hypot(hx - sx, hy - sy);
            if (dist < HANDLE_HIT_PX && (!localBest || dist < localBest.dist)) {
              localBest = { h, dist };
            }
          }
          if (localBest && (!bestHandle || (sec.coneIndex === activeCone ? localBest.dist <= bestHandle.dist + 5 : localBest.dist < bestHandle.dist))) {
            bestHandle = { coneIdx: sec.coneIndex, h: localBest.h, dist: localBest.dist };
            if (sec.coneIndex === activeCone) break;
          }
        }
      }

      if (bestHandle) {
        dragRef.current = { kind: 'handle', coneIdx: bestHandle.coneIdx, h: bestHandle.h };
        setActiveCone(bestHandle.coneIdx);
        setIsDragging(true);
        el.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      // 2) Hit-test inside a cone polygon to move the entire cone grid freely
      const np = toNormFromRect(e.clientX, e.clientY, rect);
      if (showGrid) {
        for (const sec of ordered) {
          const g = curWarps[sec.coneIndex];
          if (!g) continue;
          if (pointInPolygon(np, warpPerimeter(g))) {
            dragRef.current = { kind: 'move', coneIdx: sec.coneIndex, startPt: np, startGrid: cloneWarpGrid(g) };
            setActiveCone(sec.coneIndex);
            setIsDragging(true);
            el.setPointerCapture(e.pointerId);
            e.preventDefault();
            return;
          }
        }
      }

      // 3) Background drag -> Pan
      panDragRef.current = { startX: e.clientX, startY: e.clientY, panX: curPan.x, panY: curPan.y };
      el.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    [sectors, activeCone, showGrid, toNormFromRect]
  );

  const flushPreviewThrottled = useCallback((next: Record<number, WarpGrid>) => {
    const now = performance.now();
    const elapsed = now - lastPreviewTsRef.current;
    if (elapsed >= 120) {
      if (previewTimerRef.current) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = 0;
      }
      lastPreviewTsRef.current = now;
      setPreviewWarps(next);
    } else if (!previewTimerRef.current) {
      previewTimerRef.current = window.setTimeout(() => {
        previewTimerRef.current = 0;
        lastPreviewTsRef.current = performance.now();
        setPreviewWarps(localWarpsRef.current);
      }, 120 - elapsed);
    }
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (panDragRef.current) {
        const rect = dragRectRef.current ?? containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const pd = panDragRef.current;
        setPan(clampPan({ x: pd.panX + (e.clientX - pd.startX), y: pd.panY + (e.clientY - pd.startY) }, zoomRef.current, rect));
        return;
      }
      if (!dragRef.current) return;
      pendingClientRef.current = { x: e.clientX, y: e.clientY };
      if (moveRafRef.current) return;
      moveRafRef.current = window.requestAnimationFrame(() => {
        moveRafRef.current = 0;
        const drag = dragRef.current;
        const pt = pendingClientRef.current;
        if (!drag || !pt) return;
        const np = toNorm(pt.x, pt.y);
        const curWarps = localWarpsRef.current;
        let next: Record<number, WarpGrid>;
        if (drag.kind === 'handle') {
          const cur = curWarps[drag.coneIdx];
          if (!cur) return;
          next = { ...curWarps, [drag.coneIdx]: moveWarpHandle(cur, drag.h, np) };
        } else {
          const dx = np.x - drag.startPt.x;
          const dy = np.y - drag.startPt.y;
          const shifted = mapWarpGrid(drag.startGrid, (p) => ({
            x: Math.max(-0.04, Math.min(1.04, p.x + dx)),
            y: Math.max(-0.04, Math.min(1.04, p.y + dy)),
          }));
          next = { ...curWarps, [drag.coneIdx]: shifted };
        }
        localWarpsRef.current = next;
        setLocalWarps(next);
        flushPreviewThrottled(next);
      });
    },
    [clampPan, toNorm, flushPreviewThrottled]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      try {
        containerRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
      if (moveRafRef.current) {
        window.cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = 0;
      }
      if (previewTimerRef.current) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = 0;
      }
      dragRectRef.current = null;
      panDragRef.current = null;
      if (dragRef.current) {
        dragRef.current = null;
        setIsDragging(false);
        commitExternal(localWarpsRef.current);
      }
    },
    [commitExternal]
  );

  const changeEdgeCount = (edge: WarpEdge, delta: number) => {
    const curWarps = localWarpsRef.current;
    const cur = curWarps[activeCone];
    if (!cur) return;
    const countOf = (g: WarpGrid): number =>
      edge === 'top' ? g.topInner.length + 1 : edge === 'bottom' ? g.bottomInner.length + 1 : g.leftInner.length + 1;
    const cnt = Math.max(1, Math.min(24, countOf(cur) + delta));
    commitExternal({ ...curWarps, [activeCone]: setWarpEdgeCount(cur, edge, cnt) });
  };

  /** Joins top corners + inner top points together at their midpoint (useful for sharp pointed Bico tips). */
  const pinchTopTip = () => {
    const curWarps = localWarpsRef.current;
    const cur = curWarps[activeCone];
    if (!cur) return;
    const mx = (cur.corners[0].x + cur.corners[1].x) / 2;
    const my = Math.min(cur.corners[0].y, cur.corners[1].y);
    const tip = { x: mx, y: my };
    const next = cloneWarpGrid(cur);
    next.corners[0] = tip;
    next.corners[1] = { ...tip };
    next.topInner = next.topInner.map(() => ({ ...tip }));
    commitExternal({ ...curWarps, [activeCone]: next });
  };

  const resetActiveCone = () => {
    if (!imgSize) return;
    commitExternal({
      ...localWarpsRef.current,
      [activeCone]: buildDefaultConeWarp(geom, layout, activeCone, imgSize.w, imgSize.h),
    });
  };

  const resetAllCones = () => {
    if (!imgSize) return;
    commitExternal(computeDefaultReadyFanWarps(geom, layout, imgSize.w, imgSize.h));
  };

  const liveArtwork = useMemo<LequeArtworkConfig | null>(() => {
    if (!showPreview && mobileTab !== 'preview') return null;
    if (Object.keys(previewWarps).length === 0) return null;
    const usedSrc = processedSrc || src;
    const slices: LequeArtworkConfig['coneArtworks'] = {};
    for (const [k, warp] of Object.entries(previewWarps)) {
      slices[Number(k)] = {
        src: usedSrc,
        warp,
        scaleXPct: 100,
        scaleYPct: 100,
        offsetXPct: 0,
        offsetYPct: 0,
        goreSpan,
        repeatAround,
      };
    }
    return {
      src: usedSrc,
      goreSpan,
      scaleXPct: 100,
      scaleYPct: 100,
      offsetXPct: 0,
      offsetYPct: 0,
      repeatAround,
      fitMode: 'ready_fan_cones',
      readyFanLayout: layout,
      coneArtworks: slices,
      fastPreview: isDragging,
    };
  }, [showPreview, mobileTab, previewWarps, processedSrc, src, goreSpan, repeatAround, layout, isDragging]);

  const coneLabel = (cIdx: number) =>
    cIdx === 0 ? 'Cone 1 · Boca' : cIdx === totalCones - 1 ? `Cone ${cIdx + 1} · Bico` : `Cone ${cIdx + 1}`;

  const activeGrid = localWarps[activeCone];
  const topN = (activeGrid?.topInner.length ?? 0) + 1;
  const botN = (activeGrid?.bottomInner.length ?? 0) + 1;
  const sideN = (activeGrid?.leftInner.length ?? 0) + 1;

  const isoLines = (g: WarpGrid, goreCount: number): string[] => {
    const e = warpEdgesOf(g);
    const out: string[] = [];
    for (const v of [0.25, 0.5, 0.75]) {
      const seg: string[] = [];
      for (let i = 0; i <= 20; i++) {
        const p = coonsPoint(i / 20, v, e);
        seg.push(`${p.x * 100},${p.y * 100}`);
      }
      out.push(seg.join(' '));
    }
    const cols = Math.max(2, Math.min(16, goreCount));
    for (let k = 1; k < cols; k++) {
      const u = k / cols;
      const seg: string[] = [];
      for (let j = 0; j <= 16; j++) {
        const p = coonsPoint(u, j / 16, e);
        seg.push(`${p.x * 100},${p.y * 100}`);
      }
      out.push(seg.join(' '));
    }
    return out;
  };

  const renderGrid = (sec: FanSector, g: WarpGrid, isActive: boolean) => {
    const color = CONE_COLORS[sec.coneIndex % CONE_COLORS.length];
    const z = Math.max(1, zoom);
    const perimStr = warpPerimeter(g).map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
    const rCorner = (isActive ? 1.15 : 0.65) / z;
    const rInner = (isActive ? 0.9 : 0.5) / z;
    const perimW = (isActive ? 0.36 : 0.22) / z;
    const isoW = 0.16 / z;
    const dot = 0.85 / z;
    return (
      <g key={sec.coneIndex} opacity={isActive ? 1 : 0.5}>
        {/* High-contrast dark halo under perimeter so lines are crystal clear over BOTH white & black parts */}
        <polygon points={perimStr} fill={isActive ? `${color}12` : 'transparent'} stroke="#000000" strokeOpacity={0.55} strokeWidth={perimW * 1.9} strokeLinejoin="round" />
        <polygon points={perimStr} fill="none" stroke={color} strokeWidth={perimW} strokeLinejoin="round" />
        {isActive &&
          isoLines(g, sec.goresInSector).map((pl, idx) => (
            <polyline key={idx} points={pl} fill="none" stroke={color} strokeWidth={isoW} strokeDasharray={`${dot} ${dot}`} opacity={0.75} />
          ))}
        {/* Hollow precision crosshair handles so the line underneath stays 100% visible */}
        {warpHandlesOf(g).map(({ h, p }, idx) => (
          <g key={idx}>
            <circle
              cx={p.x * 100}
              cy={p.y * 100}
              r={h.kind === 'corner' ? rCorner : rInner}
              fill="rgba(255,255,255,0.12)"
              stroke="#000000"
              strokeWidth={(isActive ? 0.45 : 0.28) / z}
            />
            <circle
              cx={p.x * 100}
              cy={p.y * 100}
              r={h.kind === 'corner' ? rCorner : rInner}
              fill="none"
              stroke={h.kind === 'corner' ? '#ffffff' : color}
              strokeWidth={(isActive ? 0.26 : 0.18) / z}
            />
            <circle
              cx={p.x * 100}
              cy={p.y * 100}
              r={0.18 / z}
              fill={color}
            />
          </g>
        ))}
      </g>
    );
  };

  const btn: React.CSSProperties = {
    background: '#262b33',
    border: '1px solid #3a404a',
    color: '#e5e7eb',
    borderRadius: 6,
    padding: '6px 9px',
    fontSize: 12.5,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
  };

  const CountCtl = ({ label, edge, value }: { label: string; edge: WarpEdge; value: number }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
      <span style={{ fontSize: 12.2, color: '#cbd5e1' }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <button type="button" style={{ ...btn, padding: '4px 7px' }} onClick={() => changeEdgeCount(edge, -1)}>
          <Minus size={12} />
        </button>
        <span style={{ fontSize: 12.2, minWidth: 42, textAlign: 'center', fontWeight: 600 }}>{value + 1} pts</span>
        <button type="button" style={{ ...btn, padding: '4px 7px' }} onClick={() => changeEdgeCount(edge, +1)}>
          <Plus size={12} />
        </button>
      </div>
    </div>
  );

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: '#0d1016',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Top bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: '#171b22', borderBottom: '1px solid #2b313c', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 14.5, color: '#f3f4f6' }}>Grade livre de encaixe (igual ao 3D)</strong>
        <div style={{ display: 'flex', gap: 4, marginLeft: 8 }}>
          <button
            type="button"
            style={{ ...btn, background: mobileTab === 'grade' ? '#0e7490' : '#262b33', padding: '4px 9px', fontSize: 12 }}
            onClick={() => setMobileTab('grade')}
          >
            Grade
          </button>
          <button
            type="button"
            style={{ ...btn, background: showPreview ? '#0e7490' : '#262b33', padding: '4px 9px', fontSize: 12 }}
            onClick={() => {
              if (window.innerWidth < 960) {
                setMobileTab((t) => (t === 'preview' ? 'grade' : 'preview'));
              } else {
                setShowPreview((v) => !v);
              }
            }}
          >
            Prévia no molde ao vivo
          </button>
        </div>
        <span style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          <button type="button" style={btn} onClick={() => zoomAtPoint(zoom / 1.25)} title="Diminuir zoom">
            <ZoomOut size={13} />
          </button>
          <span style={{ fontSize: 12, minWidth: 42, textAlign: 'center', color: '#cbd5e1' }}>{Math.round(zoom * 100)}%</span>
          <button type="button" style={btn} onClick={() => zoomAtPoint(zoom * 1.25)} title="Aumentar zoom">
            <ZoomIn size={13} />
          </button>
          <button type="button" style={btn} onClick={focusActiveCone} title="Dar zoom no cone selecionado">
            <Crosshair size={13} /> Focar cone
          </button>
          <button type="button" style={btn} onClick={resetZoom}>
            <Maximize2 size={13} /> Tudo
          </button>
        </div>
        <button
          type="button"
          style={{ ...btn, background: '#ff8a1f', color: '#17191b', fontWeight: 700, border: 0, padding: '7px 14px' }}
          onClick={() => {
            if (lastCommittedRef.current !== localWarpsRef.current) {
              commitExternal(localWarpsRef.current);
            }
            onClose();
          }}
        >
          Concluir encaixe
        </button>
      </div>

      {/* Fullscreen workspace: [Grade Canvas] + [Live Mold Preview] + [Controls] */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* 1. Image + Free Grid Canvas */}
        <div
          ref={stageRef}
          style={{
            flex: '1 1 460px',
            minWidth: 0,
            minHeight: 0,
            background: '#0a0d12',
            display: mobileTab === 'preview' && typeof window !== 'undefined' && window.innerWidth < 960 ? 'none' : 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <div
            ref={containerRef}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{
              position: 'relative',
              width: boxDims.w,
              height: boxDims.h,
              borderRadius: 6,
              touchAction: 'none',
              cursor: zoom > 1 ? 'grab' : 'crosshair',
              backgroundColor: '#e9e9ec',
              backgroundImage:
                'linear-gradient(45deg, #c9c9d0 25%, transparent 25%), linear-gradient(-45deg, #c9c9d0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #c9c9d0 75%), linear-gradient(-45deg, transparent 75%, #c9c9d0 75%)',
              backgroundSize: '16px 16px',
              backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
              overflow: 'hidden',
              userSelect: 'none',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: '0 0',
              }}
            >
              <img
                src={src}
                alt="Leque"
                draggable={false}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', pointerEvents: 'none' }}
              />
              {showGrid && (
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
                  {sectors.map((sec) => {
                    if (sec.coneIndex === activeCone) return null;
                    const g = localWarps[sec.coneIndex];
                    return g ? renderGrid(sec, g, false) : null;
                  })}
                  {activeGrid &&
                    (() => {
                      const sec = sectors.find((s) => s.coneIndex === activeCone);
                      return sec ? renderGrid(sec, activeGrid, true) : null;
                    })()}
                </svg>
              )}
            </div>
          </div>
        </div>

        {/* 2. Live Mold Result Preview */}
        {(showPreview || mobileTab === 'preview') && (
          <div
            style={{
              flex: '0 1 360px',
              minWidth: 280,
              borderLeft: '1px solid #2b313c',
              background: '#11161f',
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderBottom: '1px solid #252c37', gap: 6 }}>
              <strong style={{ fontSize: 12.5, color: '#e2e8f0' }}>Resultado ao vivo no molde</strong>
              <div style={{ display: 'flex', gap: 4 }}>
                {onFanTypeChange && (
                  <>
                    <button
                      type="button"
                      style={{ ...btn, padding: '3px 7px', fontSize: 11.5, background: fanType === 'real' ? '#0e7490' : '#262b33' }}
                      onClick={() => onFanTypeChange('real')}
                    >
                      Real
                    </button>
                    <button
                      type="button"
                      style={{ ...btn, padding: '3px 7px', fontSize: 11.5, background: fanType === 'reto' ? '#0e7490' : '#262b33' }}
                      onClick={() => onFanTypeChange('reto')}
                    >
                      Reto
                    </button>
                  </>
                )}
                <button type="button" style={{ ...btn, padding: '3px 7px', fontSize: 11.5 }} onClick={() => previewRef.current?.fit()}>
                  Ajustar
                </button>
              </div>
            </div>
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              <LequeCanvasViewport
                ref={previewRef}
                variant="workspace"
                projectName="Prévia"
                geom={geom}
                taq={taq}
                layout={layout}
                smooth={smooth}
                artwork={liveArtwork}
              />
            </div>
            <div style={{ padding: '6px 10px', fontSize: 11.5, color: '#94a3b8', borderTop: '1px solid #252c37' }}>
              Arraste os pontos na grade à esquerda e confira aqui se não ficou borda branca sobrando.
            </div>
          </div>
        )}

        {/* 3. Right Sidebar Controls */}
        <div
          style={{
            flex: '0 0 275px',
            padding: 12,
            overflowY: 'auto',
            background: '#171b22',
            borderLeft: '1px solid #2b313c',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            color: '#cbd5e1',
            fontSize: 12.5,
          }}
        >
          <p style={{ margin: 0, lineHeight: 1.4, fontSize: 11.8, color: '#9ca3af' }}>
            Use o <b>scroll do mouse</b> na imagem para dar zoom exatamente onde o ponteiro estiver. Puxe as{' '}
            <b>alças transparentes</b> direto em cima da linha preta do desenho. Botão direito ou fundo arrasta a tela.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <strong style={{ fontSize: 12.2, color: '#f3f4f6' }}>1. Cone para ajustar:</strong>
            {sectors.map((sec) => {
              const color = CONE_COLORS[sec.coneIndex % CONE_COLORS.length];
              const isA = sec.coneIndex === activeCone;
              return (
                <button
                  key={sec.coneIndex}
                  type="button"
                  onClick={() => setActiveCone(sec.coneIndex)}
                  style={{
                    ...btn,
                    width: '100%',
                    justifyContent: 'space-between',
                    borderColor: isA ? color : '#3a404a',
                    borderLeftWidth: 4,
                    borderLeftColor: color,
                    background: isA ? '#232934' : '#1b2028',
                    fontWeight: isA ? 700 : 500,
                  }}
                >
                  <span>{coneLabel(sec.coneIndex)}</span>
                  <small style={{ color: '#8b93a0', fontWeight: 400 }}>{sec.goresInSector} gomos</small>
                </button>
              );
            })}
          </div>

          {activeGrid && (
            <div
              style={{
                border: '1px solid #2d3440',
                borderRadius: 8,
                padding: 9,
                background: '#1c2129',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <strong style={{ fontSize: 12.2, color: CONE_COLORS[activeCone % CONE_COLORS.length] }}>
                2. Pontos · {coneLabel(activeCone)}
              </strong>
              <CountCtl label="Topo (arco sup.)" edge="top" value={topN} />
              <CountCtl label="Base (arco inf.)" edge="bottom" value={botN} />
              <CountCtl label="Lados" edge="sides" value={sideN} />
              <button type="button" style={{ ...btn, width: '100%', justifyContent: 'center', fontSize: 12 }} onClick={pinchTopTip}>
                Juntar ponta de cima (bico)
              </button>
              <button type="button" style={{ ...btn, width: '100%', justifyContent: 'center', fontSize: 12 }} onClick={resetActiveCone}>
                <RotateCcw size={12} /> Resetar {coneLabel(activeCone)}
              </button>
            </div>
          )}

          <button type="button" style={{ ...btn, width: '100%', justifyContent: 'center' }} onClick={() => setShowGrid((s) => !s)}>
            {showGrid ? <EyeOff size={13} /> : <Eye size={13} />}
            {showGrid ? 'Esconder grade (ver só a imagem)' : 'Mostrar grade'}
          </button>

          <button type="button" style={{ ...btn, width: '100%', justifyContent: 'center' }} onClick={resetAllCones}>
            <RotateCcw size={13} /> Resetar todas as grades
          </button>
        </div>
      </div>
    </div>
  );
}
