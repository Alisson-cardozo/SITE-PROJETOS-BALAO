import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SurfaceUrlOverlayBox } from './SurfaceUrlOverlayBox';
import {
  drawOverlayTransformGizmo,
  getSurfaceOverlayDrawBox,
  hitTestOverlayHandle,
  subscribeSurfaceOverlayUpdates,
  type OverlayHandleHit,
} from '../lib/surfaceUrlOverlay';
import type { GaiolaPratoFill, GaiolaPratoState, GaiolaPratoStroke, GaiolaPratoTool } from '../types';
import {
  COLOR_PALETTE_SWATCHES,
  COLORED_POLAR_MODELS,
  COLORED_SQUARE_MODELS,
  POLAR_PRESET_ITEMS,
  SQUARE_PRESET_ITEMS,
  buildColoredPolarModel,
  buildColoredSquareModel,
  buildPolarSnapPoints,
  buildPratoPresetStrokes,
  buildSidePresetStrokes,
  buildSideSnapPoints,
  canvasPxToPolar,
  canvasPxToSquare,
  clampPointToSurface,
  createDefaultBiscoitoConfig,
  getBiscoitoLateralBandBounds,
  getEffectiveInnerRatio,
  getEffectivePolarSides,
  getSquareSurfaceCanvasSize,
  isPointInsideSurface,
  isSquareSurface,
  polarToCanvasPx,
  remapBiscoitoBandStrokesAndFills,
  renderGaiolaPratoSurface,
  squareToCanvasPx,
  type ColoredPolarModelId,
  type ColoredSquareModelId,
  type PolarPresetId,
  type SquarePresetId,
} from '../lib/gaiolaPratoEngine';

export type SquareDrawSurface = 'prato' | 'gaiola_side' | 'cesto_cup';
type SurfacePanelTool = GaiolaPratoTool | 'move_image';

interface SquareSurfaceDrawPanelProps {
  surface: SquareDrawSurface;
  state: GaiolaPratoState;
  onChangeState: (next: GaiolaPratoState) => void;
  repeats: number;
  title: string;
  subtitle?: string;
}

const CANVAS_SIZE = 500;

export const SquareSurfaceDrawPanel: React.FC<SquareSurfaceDrawPanelProps> = ({
  surface,
  state,
  onChangeState,
  repeats,
  title,
  subtitle,
}) => {
  const [tool, setTool] = useState<SurfacePanelTool>('line');
  const [canvasEditMode, setCanvasEditMode] = useState<'transform' | 'crop'>('transform');
  const [mirrorH, setMirrorH] = useState<boolean>(false);
  const [mirrorV, setMirrorV] = useState<boolean>(false);
  const [radialSymmetry, setRadialSymmetry] = useState<boolean>(true);
  const [mirrorSector, setMirrorSector] = useState<boolean>(false);
  const [bucketRepeatSymmetry, setBucketRepeatSymmetry] = useState<boolean>(false);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [halfCircleFlip, setHalfCircleFlip] = useState<boolean>(false);
  const [lineStyle, setLineStyle] = useState<'solid' | 'dashed' | 'dotted'>('solid');

  const [pendingPts, setPendingPts] = useState<Array<[number, number]>>([]);
  const [hoverPt, setHoverPt] = useState<[number, number] | null>(null);
  const [freehandPts, setFreehandPts] = useState<Array<[number, number]>>([]);
  const [history, setHistory] = useState<GaiolaPratoState[]>([]);
  const [overlayTick, setOverlayTick] = useState(0);

  useEffect(() => subscribeSurfaceOverlayUpdates(() => setOverlayTick((v) => v + 1)), []);

  const drawingFreehandRef = useRef(false);
  const overlayDragRef = useRef<{
    hit: OverlayHandleHit;
    startPx: number;
    startPy: number;
    startScale: number;
    startScaleX: number;
    startScaleY: number;
    startOffsetX: number;
    startOffsetY: number;
    startRotDeg: number;
    rotRad: number;
    startCrop: { top: number; right: number; bottom: number; left: number };
    boxW: number;
    boxH: number;
    cx: number;
    cy: number;
    usableW: number;
    usableH: number;
  } | null>(null);
  const [activeOverlayHandle, setActiveOverlayHandle] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stripCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const isSq = isSquareSurface(surface);
  const { widthPx: canvasW, heightPx: canvasH } = useMemo(
    () => (isSq ? getSquareSurfaceCanvasSize(state, surface, CANVAS_SIZE) : { widthPx: CANVAS_SIZE, heightPx: CANVAS_SIZE }),
    [isSq, state, surface]
  );
  const hasActiveUrlImage = Boolean(state.surfaceOverlays?.[surface]?.sourceUrl?.trim());
  const polarSides = getEffectivePolarSides(state, surface);
  const effectiveSides = polarSides >= 24 ? 12 : Math.max(3, polarSides || 12);
  const cfg = state.biscoitoConfig ?? createDefaultBiscoitoConfig();
  const baseColor =
    surface === 'cesto_cup'
      ? cfg.cestoBaseColor
      : surface === 'gaiola_side'
        ? cfg.biscoitoBaseColor
        : cfg.biscoitoTopBaseColor || state.baseColor;

  const commitState = useCallback(
    (updater: (prev: GaiolaPratoState) => GaiolaPratoState) => {
      setHistory((h) => [...h.slice(-24), state]);
      onChangeState(updater(state));
    },
    [state, onChangeState]
  );

  const handleUndo = () => {
    setPendingPts([]);
    setFreehandPts([]);
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      onChangeState(prev);
      return h.slice(0, -1);
    });
  };

  useEffect(() => {
    setPendingPts([]);
    setFreehandPts([]);
  }, [surface, tool]);

  const innerRatio = getEffectiveInnerRatio(state);
  const snapPoints = useMemo(() => {
    if (!isSq) {
      return buildPolarSnapPoints(effectiveSides, innerRatio);
    }
    return buildSideSnapPoints(Math.max(4, Math.min(8, state.gaiolaDivisoes || 5)));
  }, [isSq, effectiveSides, innerRatio, state.gaiolaDivisoes]);

  const toCanvasPx = useCallback(
    (pt: [number, number]) =>
      isSq ? squareToCanvasPx(pt, canvasW, 0.03, canvasH) : polarToCanvasPx(pt, canvasW),
    [isSq, canvasW, canvasH]
  );

  const getCanvasPixelPoint = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const canvas = canvasRef.current;
      if (!canvas) return [canvasW * 0.5, canvasH * 0.5];
      const rect = canvas.getBoundingClientRect();
      return [
        ((clientX - rect.left) / Math.max(1, rect.width)) * canvasW,
        ((clientY - rect.top) / Math.max(1, rect.height)) * canvasH,
      ];
    },
    [canvasW, canvasH]
  );

  const getRawNormalizedPoint = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const canvas = canvasRef.current;
      if (!canvas) return isSq ? [0.5, 0.5] : [0, 0];
      const [px, py] = getCanvasPixelPoint(clientX, clientY);
      return isSq ? canvasPxToSquare(px, py, canvasW, 0.03, canvasH) : canvasPxToPolar(px, py, canvasW);
    },
    [isSq, getCanvasPixelPoint, canvasW, canvasH]
  );

  const resolveNormalizedPoint = useCallback(
    (clientX: number, clientY: number, forceSnap?: boolean): [number, number] => {
      const raw = getRawNormalizedPoint(clientX, clientY);
      const clamped = clampPointToSurface(raw, surface, polarSides);

      const useSnap = forceSnap ?? (snapEnabled && tool !== 'freehand' && tool !== 'bucket' && tool !== 'move_image');
      if (!useSnap) return clamped;

      let best: [number, number] | null = null;
      let bestDist = 0.085;
      for (const sp of snapPoints) {
        const d = Math.hypot(sp[0] - clamped[0], sp[1] - clamped[1]);
        if (d < bestDist) {
          bestDist = d;
          best = sp;
        }
      }
      return best ?? clamped;
    },
    [getRawNormalizedPoint, surface, polarSides, snapEnabled, tool, snapPoints]
  );

  // Redesenha canvas principal + snap + preview ao vivo + tira de repeticao
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderGaiolaPratoSurface(canvas, surface, state, canvasW, { heightPx: canvasH });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (isSq && surface === 'cesto_cup') {
      const topD = Math.max(8, cfg.cestoTopDiametroCm ?? 42);
      const botD = Math.max(5, Math.min(topD, cfg.cestoBottomDiametroCm ?? 28));
      const ratio = botD / topD;
      if (ratio < 0.995) {
        const inset = (1 - ratio) * 0.5;
        const [ox0, oy0] = squareToCanvasPx([0, 1], canvasW, 0.03, canvasH);
        const [ox1, oy1] = squareToCanvasPx([1, 0], canvasW, 0.03, canvasH);
        const [tlx, tly] = squareToCanvasPx([0, 1], canvasW, 0.03, canvasH);
        const [trx, try_] = squareToCanvasPx([1, 1], canvasW, 0.03, canvasH);
        const [brx, bry] = squareToCanvasPx([1 - inset, 0], canvasW, 0.03, canvasH);
        const [blx, bly] = squareToCanvasPx([inset, 0], canvasW, 0.03, canvasH);
        ctx.save();
        // Escurece suavemente os triângulos externos ao gomo real para deixar claro onde as faces se encostam no 3D
        ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
        ctx.beginPath();
        ctx.moveTo(ox0, oy0);
        ctx.lineTo(blx, bly);
        ctx.lineTo(ox0, oy1);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(ox1, oy0);
        ctx.lineTo(ox1, oy1);
        ctx.lineTo(brx, bry);
        ctx.closePath();
        ctx.fill();

        // Contorno laranja do trapézio exato do gomo (esquerda encosta na direita do próximo lado no 3D)
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.9)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(tlx, tly);
        ctx.lineTo(blx, bly);
        ctx.lineTo(brx, bry);
        ctx.lineTo(trx, try_);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (tool === 'move_image' && hasActiveUrlImage) {
      const pad = isSq ? 0.03 : 0.06;
      const box = getSurfaceOverlayDrawBox(surface, state, canvasW, canvasH, pad);
      if (box) {
        drawOverlayTransformGizmo(ctx, box, canvasEditMode, activeOverlayHandle);
      }
    }

    if (snapEnabled && tool !== 'bucket' && tool !== 'move_image') {
      ctx.save();
      for (const sp of snapPoints) {
        const [sx, sy] = toCanvasPx(sp);
        const isHovered = hoverPt && Math.hypot(sp[0] - hoverPt[0], sp[1] - hoverPt[1]) < 0.025;
        ctx.beginPath();
        ctx.arc(sx, sy, isHovered ? 6 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = isHovered ? '#38bdf8' : 'rgba(56, 189, 248, 0.55)';
        ctx.fill();
      }
      ctx.restore();
    }

    if (pendingPts.length > 0 && hoverPt && tool !== 'move_image') {
      ctx.save();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      const p0 = toCanvasPx(pendingPts[0]);
      const ph = toCanvasPx(hoverPt);
      if (tool === 'line' || tool === 'half_circle' || (tool === 'curve' && pendingPts.length === 1)) {
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(ph[0], ph[1]);
        ctx.stroke();
      } else if (tool === 'rect') {
        ctx.strokeRect(
          Math.min(p0[0], ph[0]),
          Math.min(p0[1], ph[1]),
          Math.abs(ph[0] - p0[0]),
          Math.abs(ph[1] - p0[1])
        );
      } else if (tool === 'circle') {
        if (isSq) {
          const rNorm = Math.hypot(hoverPt[0] - pendingPts[0][0], hoverPt[1] - pendingPts[0][1]);
          const rx = rNorm * (canvasW * 0.94);
          const ry = rNorm * (canvasH * 0.94);
          ctx.beginPath();
          ctx.ellipse(p0[0], p0[1], Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const rad = Math.hypot(ph[0] - p0[0], ph[1] - p0[1]);
          ctx.beginPath();
          ctx.arc(p0[0], p0[1], rad, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (tool === 'curve' && pendingPts.length === 2) {
        const p1 = toCanvasPx(pendingPts[1]);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.quadraticCurveTo(2 * ph[0] - 0.5 * (p0[0] + p1[0]), 2 * ph[1] - 0.5 * (p0[1] + p1[1]), p1[0], p1[1]);
        ctx.stroke();
      }
      for (const pp of pendingPts) {
        const [x, y] = toCanvasPx(pp);
        ctx.beginPath();
        ctx.arc(x, y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
      }
      ctx.restore();
    }

    if (freehandPts.length > 1) {
      ctx.save();
      ctx.strokeStyle = state.vectorOnly ? '#000000' : state.strokeColor;
      ctx.lineWidth = Math.max(2, state.strokeWidth * (Math.min(canvasW, canvasH) / 420));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (lineStyle === 'dashed') ctx.setLineDash([8, 6]);
      else if (lineStyle === 'dotted') ctx.setLineDash([1.5, 7]);
      ctx.beginPath();
      const f0 = toCanvasPx(freehandPts[0]);
      ctx.moveTo(f0[0], f0[1]);
      for (let i = 1; i < freehandPts.length; i += 1) {
        const fi = toCanvasPx(freehandPts[i]);
        ctx.lineTo(fi[0], fi[1]);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (isSq && stripCanvasRef.current) {
      const n = Math.max(1, Math.min(24, Math.round(repeats || 8)));
      const rawTileW = 180;
      const rawTileH = Math.max(76, Math.round((rawTileW * canvasH) / canvasW));
      const tileCanvas = document.createElement('canvas');
      const isCustomCesto = surface === 'cesto_cup' && cfg.cestoShape === 'custom';
      const is3DCutoutBiscoito =
        surface === 'gaiola_side' &&
        state.tipo === 'biscoito' &&
        Boolean(cfg.biscoitoLateralModel && cfg.biscoitoLateralModel !== 'reto');
      renderGaiolaPratoSurface(tileCanvas, surface, state, rawTileW, {
        heightPx: rawTileH,
        omitGridHelpers: true,
        omitOuterTileBorder: true,
        transparentOutside: isCustomCesto || is3DCutoutBiscoito,
      });
      const padX = Math.ceil(rawTileW * 0.03) + 1;
      const padY = Math.ceil(rawTileH * 0.03) + 1;
      const cropW = Math.max(8, rawTileW - padX * 2);
      const cropH = Math.max(8, rawTileH - padY * 2);
      const strip = stripCanvasRef.current;
      const tileW = Math.max(46, Math.round(620 / n));
      const tileH = Math.max(42, Math.min(96, Math.round((tileW * cropH) / cropW)));
      strip.width = n * tileW;
      strip.height = tileH;
      const sctx = strip.getContext('2d');
      if (sctx) {
        sctx.clearRect(0, 0, strip.width, strip.height);
        const cestoTopD = Math.max(8, cfg.cestoTopDiametroCm ?? 42);
        const cestoBotD = Math.max(5, Math.min(cestoTopD, cfg.cestoBottomDiametroCm ?? 28));
        const cestoInset = surface === 'cesto_cup' ? Math.max(0, (1 - cestoBotD / cestoTopD) * 0.5) : 0;
        for (let i = 0; i < n; i += 1) {
          const dx = i * tileW;
          if (cestoInset > 0.01) {
            sctx.save();
            sctx.beginPath();
            sctx.moveTo(dx, 0);
            sctx.lineTo(dx + tileW, 0);
            sctx.lineTo(dx + tileW * (1 - cestoInset), tileH);
            sctx.lineTo(dx + tileW * cestoInset, tileH);
            sctx.closePath();
            sctx.clip();
            sctx.drawImage(tileCanvas, padX, padY, cropW, cropH, dx, 0, tileW, tileH);
            sctx.restore();
          } else {
            sctx.drawImage(tileCanvas, padX, padY, cropW, cropH, dx, 0, tileW, tileH);
          }
        }
      }
    }
  }, [
    surface,
    isSq,
    state,
    repeats,
    snapEnabled,
    snapPoints,
    toCanvasPx,
    tool,
    hoverPt,
    pendingPts,
    freehandPts,
    lineStyle,
    overlayTick,
    canvasW,
    canvasH,
    hasActiveUrlImage,
    canvasEditMode,
    activeOverlayHandle,
  ]);

  const updateSurfaceStrokesAndFills = (
    prev: GaiolaPratoState,
    updater: (strokes: GaiolaPratoStroke[], fills: GaiolaPratoFill[]) => {
      strokes?: GaiolaPratoStroke[];
      fills?: GaiolaPratoFill[];
    },
    extraPatch?: Partial<GaiolaPratoState>
  ): GaiolaPratoState => {
    if (surface === 'prato') {
      const res = updater(prev.pratoStrokes, prev.pratoFills);
      return {
        ...prev,
        ...extraPatch,
        pratoStrokes: res.strokes ?? prev.pratoStrokes,
        pratoFills: res.fills ?? prev.pratoFills,
      };
    }
    if (surface === 'gaiola_side') {
      const res = updater(prev.sideStrokes, prev.sideFills);
      return {
        ...prev,
        ...extraPatch,
        sideStrokes: res.strokes ?? prev.sideStrokes,
        sideFills: res.fills ?? prev.sideFills,
      };
    }
    const prevCfg = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
    const mergedCfg = extraPatch?.biscoitoConfig ? { ...prevCfg, ...extraPatch.biscoitoConfig } : prevCfg;
    const res = updater(mergedCfg.cestoStrokes, mergedCfg.cestoFills);
    return {
      ...prev,
      ...extraPatch,
      biscoitoConfig: {
        ...mergedCfg,
        cestoStrokes: res.strokes ?? mergedCfg.cestoStrokes,
        cestoFills: res.fills ?? mergedCfg.cestoFills,
      },
    };
  };

  const addStroke = (stroke: GaiolaPratoStroke) => {
    commitState((prev) =>
      updateSurfaceStrokesAndFills(prev, (strokes) => ({
        strokes: [...strokes, stroke],
      }))
    );
  };

  const eraseNearestStroke = (pt: [number, number]) => {
    const pickList =
      surface === 'prato'
        ? state.pratoStrokes
        : surface === 'gaiola_side'
          ? state.sideStrokes
          : cfg.cestoStrokes;
    let bestId: string | null = null;
    let bestDist = 0.12;
    for (const s of pickList) {
      for (const p of s.points) {
        const d = Math.hypot(p[0] - pt[0], p[1] - pt[1]);
        if (d < bestDist) {
          bestDist = d;
          bestId = s.id;
        }
      }
      if (s.points.length >= 2) {
        const mx = (s.points[0][0] + s.points[1][0]) * 0.5;
        const my = (s.points[0][1] + s.points[1][1]) * 0.5;
        const dm = Math.hypot(mx - pt[0], my - pt[1]);
        if (dm < bestDist) {
          bestDist = dm;
          bestId = s.id;
        }
      }
    }
    if (!bestId) return;
    commitState((prev) =>
      updateSurfaceStrokesAndFills(prev, (strokes) => ({
        strokes: strokes.filter((x) => x.id !== bestId),
      }))
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;

    const currentOv = state.surfaceOverlays?.[surface];
    if (tool === 'move_image' && currentOv?.sourceUrl?.trim()) {
      const [px, py] = getCanvasPixelPoint(e.clientX, e.clientY);
      const pad = isSq ? 0.03 : 0.06;
      const box = getSurfaceOverlayDrawBox(surface, state, canvasW, canvasH, pad);
      if (box) {
        const hit = hitTestOverlayHandle(px, py, box, canvasEditMode) ?? 'move';
        setActiveOverlayHandle(hit);
        overlayDragRef.current = {
          hit,
          startPx: px,
          startPy: py,
          startScale: currentOv.scale || 1,
          startScaleX: currentOv.scaleX ?? 1,
          startScaleY: currentOv.scaleY ?? 1,
          startOffsetX: currentOv.offsetX || 0,
          startOffsetY: currentOv.offsetY || 0,
          startRotDeg: currentOv.rotationDeg || 0,
          rotRad: box.rotationRad,
          startCrop: {
            top: currentOv.crop?.top ?? 0,
            right: currentOv.crop?.right ?? 0,
            bottom: currentOv.crop?.bottom ?? 0,
            left: currentOv.crop?.left ?? 0,
          },
          boxW: box.drawW,
          boxH: box.drawH,
          cx: box.cx,
          cy: box.cy,
          usableW: box.usableW,
          usableH: box.usableH,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }
    }

    const raw = getRawNormalizedPoint(e.clientX, e.clientY);
    if ((tool === 'bucket' || tool === 'freehand' || tool === 'dot') && !isPointInsideSurface(raw, surface, polarSides)) {
      return;
    }
    const clamped = clampPointToSurface(raw, surface, polarSides);

    if (tool === 'freehand') {
      drawingFreehandRef.current = true;
      setFreehandPts([clamped]);
      return;
    }

    const pt = resolveNormalizedPoint(e.clientX, e.clientY);

    if (tool === 'erase') {
      eraseNearestStroke(clamped);
      return;
    }

    const symProps = isSq
      ? { radialSymmetry: false, mirrorSector: false, mirrorH, mirrorV }
      : { radialSymmetry, mirrorSector, mirrorH: false, mirrorV: false };

    if (tool === 'bucket') {
      const nextFill: GaiolaPratoFill = {
        id: `fill_${Date.now()}`,
        point: clamped,
        color: state.strokeColor,
        radialSymmetry: !isSq ? bucketRepeatSymmetry : false,
        mirrorSector: !isSq && bucketRepeatSymmetry ? mirrorSector : false,
        mirrorH: isSq && bucketRepeatSymmetry ? mirrorH : false,
        mirrorV: isSq && bucketRepeatSymmetry ? mirrorV : false,
      };
      commitState((prev) =>
        updateSurfaceStrokesAndFills(
          prev,
          (_s, fills) => ({ fills: [...fills, nextFill] }),
          prev.vectorOnly ? { vectorOnly: false } : undefined
        )
      );
      return;
    }

    if (tool === 'dot') {
      addStroke({
        id: `dot_${Date.now()}`,
        tool: 'dot',
        points: [pt],
        radius: 0.085,
        color: state.strokeColor,
        width: state.strokeWidth,
        lineStyle,
        ...symProps,
      });
      return;
    }

    if (pendingPts.length === 0) {
      setPendingPts([pt]);
      return;
    }

    if (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'half_circle') {
      const p0 = pendingPts[0];
      if (Math.hypot(pt[0] - p0[0], pt[1] - p0[1]) < 0.025) {
        setPendingPts([]);
        return;
      }
      addStroke({
        id: `${tool}_${Date.now()}`,
        tool,
        points: [p0, pt],
        color: state.strokeColor,
        width: state.strokeWidth,
        flip: halfCircleFlip,
        lineStyle,
        ...symProps,
      });
      setPendingPts([]);
      return;
    }

    if (pendingPts.length === 1) {
      setPendingPts([pendingPts[0], pt]);
      return;
    }

    addStroke({
      id: `curve_${Date.now()}`,
      tool: 'curve',
      points: [pendingPts[0], pendingPts[1], pt],
      color: state.strokeColor,
      width: state.strokeWidth,
      lineStyle,
      ...symProps,
    });
    setPendingPts([]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (overlayDragRef.current) {
      const drag = overlayDragRef.current;
      const currentOv = state.surfaceOverlays?.[surface];
      if (!currentOv) return;
      const [px, py] = getCanvasPixelPoint(e.clientX, e.clientY);
      const dx = px - drag.startPx;
      const dy = py - drag.startPy;

      if (drag.hit === 'move') {
        const nextOffX = Math.max(-1.4, Math.min(1.4, drag.startOffsetX + dx / (drag.usableW * 0.5)));
        const nextOffY = Math.max(-1.4, Math.min(1.4, drag.startOffsetY - dy / (drag.usableH * 0.5)));
        onChangeState({
          ...state,
          surfaceOverlays: {
            ...(state.surfaceOverlays ?? {}),
            [surface]: { ...currentOv, offsetX: nextOffX, offsetY: nextOffY },
          },
        });
      } else if (drag.hit === 'rotate') {
        const ang0 = Math.atan2(drag.startPy - drag.cy, drag.startPx - drag.cx);
        const ang1 = Math.atan2(py - drag.cy, px - drag.cx);
        const deg = Math.round(drag.startRotDeg + ((ang1 - ang0) * 180) / Math.PI);
        onChangeState({
          ...state,
          surfaceOverlays: {
            ...(state.surfaceOverlays ?? {}),
            [surface]: { ...currentOv, rotationDeg: ((deg + 540) % 360) - 180 },
          },
        });
      } else if (drag.hit === 'scale_n' || drag.hit === 'scale_s') {
        const cos = Math.cos(-drag.rotRad);
        const sin = Math.sin(-drag.rotRad);
        const localY = Math.abs((px - drag.cx) * sin + (py - drag.cy) * cos);
        const baseHalfH = Math.max(10, drag.boxH / 2);
        const nextScaleY = Math.max(0.15, Math.min(6.0, Number((drag.startScaleY * (localY / baseHalfH)).toFixed(3))));
        onChangeState({
          ...state,
          surfaceOverlays: {
            ...(state.surfaceOverlays ?? {}),
            [surface]: { ...currentOv, scaleY: nextScaleY },
          },
        });
      } else if (drag.hit === 'scale_e' || drag.hit === 'scale_w') {
        const cos = Math.cos(-drag.rotRad);
        const sin = Math.sin(-drag.rotRad);
        const localX = Math.abs((px - drag.cx) * cos - (py - drag.cy) * sin);
        const baseHalfW = Math.max(10, drag.boxW / 2);
        const nextScaleX = Math.max(0.15, Math.min(6.0, Number((drag.startScaleX * (localX / baseHalfW)).toFixed(3))));
        onChangeState({
          ...state,
          surfaceOverlays: {
            ...(state.surfaceOverlays ?? {}),
            [surface]: { ...currentOv, scaleX: nextScaleX },
          },
        });
      } else if (drag.hit.startsWith('scale_')) {
        const d0 = Math.max(12, Math.hypot(drag.startPx - drag.cx, drag.startPy - drag.cy));
        const d1 = Math.max(12, Math.hypot(px - drag.cx, py - drag.cy));
        const nextScale = Math.max(0.15, Math.min(6.0, Number((drag.startScale * (d1 / d0)).toFixed(3))));
        onChangeState({
          ...state,
          surfaceOverlays: {
            ...(state.surfaceOverlays ?? {}),
            [surface]: { ...currentOv, scale: nextScale },
          },
        });
      } else if (drag.hit.startsWith('crop_')) {
        const crop = { ...drag.startCrop };
        if (drag.hit === 'crop_top') crop.top = Math.max(0, Math.min(0.45 - crop.bottom, drag.startCrop.top + dy / Math.max(40, drag.boxH)));
        if (drag.hit === 'crop_bottom') crop.bottom = Math.max(0, Math.min(0.45 - crop.top, drag.startCrop.bottom - dy / Math.max(40, drag.boxH)));
        if (drag.hit === 'crop_left') crop.left = Math.max(0, Math.min(0.45 - crop.right, drag.startCrop.left + dx / Math.max(40, drag.boxW)));
        if (drag.hit === 'crop_right') crop.right = Math.max(0, Math.min(0.45 - crop.left, drag.startCrop.right - dx / Math.max(40, drag.boxW)));
        onChangeState({
          ...state,
          surfaceOverlays: {
            ...(state.surfaceOverlays ?? {}),
            [surface]: { ...currentOv, crop },
          },
        });
      }
      return;
    }

    const pt = resolveNormalizedPoint(e.clientX, e.clientY);
    setHoverPt(pt);

    if (drawingFreehandRef.current && tool === 'freehand') {
      const clamped = clampPointToSurface(getRawNormalizedPoint(e.clientX, e.clientY), surface, polarSides);
      setFreehandPts((prev) => {
        if (prev.length === 0) return [clamped];
        const last = prev[prev.length - 1];
        if (Math.hypot(clamped[0] - last[0], clamped[1] - last[1]) < 0.014) return prev;
        return [...prev, clamped];
      });
    }
  };

  const finishFreehand = () => {
    if (overlayDragRef.current) {
      overlayDragRef.current = null;
      setActiveOverlayHandle(null);
      return;
    }
    if (!drawingFreehandRef.current) return;
    drawingFreehandRef.current = false;
    if (freehandPts.length >= 2) {
      addStroke({
        id: `free_${Date.now()}`,
        tool: 'freehand',
        points: freehandPts,
        color: state.strokeColor,
        width: state.strokeWidth,
        lineStyle,
        radialSymmetry: !isSq ? radialSymmetry : false,
        mirrorSector: !isSq ? mirrorSector : false,
        mirrorH: isSq ? mirrorH : false,
        mirrorV: isSq ? mirrorV : false,
      });
    }
    setFreehandPts([]);
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const currentOv = state.surfaceOverlays?.[surface];
    if (tool !== 'move_image' || !currentOv?.sourceUrl?.trim()) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.07 : 0.93;
    const nextScale = Math.max(0.15, Math.min(6.0, Number(((currentOv.scale || 1) * factor).toFixed(3))));
    onChangeState({
      ...state,
      surfaceOverlays: {
        ...(state.surfaceOverlays ?? {}),
        [surface]: { ...currentOv, scale: nextScale },
      },
    });
  };

  const applySquarePreset = (preset: SquarePresetId) => {
    const rawStrokes = buildSidePresetStrokes(preset, state.strokeColor, state.strokeWidth).map((s) => ({
      ...s,
      mirrorH,
      mirrorV,
    }));
    commitState((prev) => {
      const toBounds =
        surface === 'gaiola_side' && prev.tipo === 'biscoito' ? getBiscoitoLateralBandBounds(prev) : null;
      const mapped =
        toBounds && toBounds.is3DCutout
          ? remapBiscoitoBandStrokesAndFills(
              rawStrokes,
              [],
              { bandBottomV: 0, bandTopV: 1, is3DCutout: false, meshHeightMultiplier: 1, meshCenterOffsetMult: 0, modelType: 'reto' },
              toBounds
            ).strokes
          : rawStrokes;
      return updateSurfaceStrokesAndFills(prev, (old) => ({
        strokes: [...old, ...mapped],
      }));
    });
  };

  const applyPolarPreset = (preset: PolarPresetId) => {
    const strokes = buildPratoPresetStrokes(
      preset,
      polarSides,
      innerRatio,
      state.strokeColor,
      state.strokeWidth
    );
    commitState((prev) =>
      updateSurfaceStrokesAndFills(prev, (old) => ({
        strokes: [...old, ...strokes],
      }))
    );
  };

  const applyColoredModel = (modelId: ColoredPolarModelId | ColoredSquareModelId) => {
    if (isSq) {
      const built = buildColoredSquareModel(modelId as ColoredSquareModelId, state.strokeWidth);
      commitState((prev) => {
        const prevCfg = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
        const cfgPatch =
          surface === 'cesto_cup'
            ? { ...prevCfg, cestoBaseColor: built.baseColor }
            : { ...prevCfg, biscoitoBaseColor: built.baseColor };
        const toBounds =
          surface === 'gaiola_side' && prev.tipo === 'biscoito' ? getBiscoitoLateralBandBounds(prev) : null;
        const mapped =
          toBounds && toBounds.is3DCutout
            ? remapBiscoitoBandStrokesAndFills(
                built.strokes,
                built.fills,
                { bandBottomV: 0, bandTopV: 1, is3DCutout: false, meshHeightMultiplier: 1, meshCenterOffsetMult: 0, modelType: 'reto' },
                toBounds
              )
            : { strokes: built.strokes, fills: built.fills };
        return updateSurfaceStrokesAndFills(
          prev,
          () => ({ strokes: mapped.strokes, fills: mapped.fills }),
          { vectorOnly: false, biscoitoConfig: cfgPatch }
        );
      });
      return;
    }
    const built = buildColoredPolarModel(modelId as ColoredPolarModelId, polarSides, innerRatio, state.strokeWidth);
    commitState((prev) => {
      const prevCfg = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
      return updateSurfaceStrokesAndFills(
        prev,
        () => ({ strokes: built.strokes, fills: built.fills }),
        { vectorOnly: false, biscoitoConfig: { ...prevCfg, biscoitoTopBaseColor: built.baseColor } }
      );
    });
  };

  const handleClearSurface = () => {
    setPendingPts([]);
    commitState((prev) =>
      updateSurfaceStrokesAndFills(prev, () => ({
        strokes: [],
        fills: [],
      }))
    );
  };

  const setBaseColor = (hex: string) => {
    commitState((prev) => {
      const prevCfg = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
      if (surface === 'cesto_cup') {
        return { ...prev, biscoitoConfig: { ...prevCfg, cestoBaseColor: hex } };
      }
      if (surface === 'gaiola_side') {
        return { ...prev, biscoitoConfig: { ...prevCfg, biscoitoBaseColor: hex } };
      }
      return { ...prev, biscoitoConfig: { ...prevCfg, biscoitoTopBaseColor: hex } };
    });
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', alignItems: 'start', width: '100%' }}>
      {/* Esquerda: Barra de ferramentas + Estilo do Traco + Canvas */}
      <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px', padding: '14px' }}>
        <div style={{ marginBottom: '10px' }}>
          <div style={{ fontSize: '0.98rem', fontWeight: 700, color: '#f8fafc' }}>{title}</div>
          {subtitle && <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: '2px' }}>{subtitle}</div>}
        </div>

        {/* Ferramentas */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
          {hasActiveUrlImage ? (
            <button
              type="button"
              data-testid={`tool-move-image-${surface}`}
              onClick={() => setTool('move_image')}
              style={{
                padding: '6px 10px',
                borderRadius: '7px',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                border: tool === 'move_image' ? '1px solid #a855f7' : '1px solid #475569',
                background: tool === 'move_image' ? 'rgba(168, 85, 247, 0.28)' : '#1e293b',
                color: '#f3e8ff',
              }}
            >
              Mover / Editar Imagem
            </button>
          ) : null}
          {(
            [
              ['line', 'Linha Reta'],
              ['rect', 'Quadrado'],
              ['curve', 'Curva / Arco'],
              ['circle', 'Círculo'],
              ['half_circle', 'Meio Círculo'],
              ['dot', 'Bolinha'],
              ['freehand', 'Rabisco Livre'],
              ['bucket', 'Colorir (Balde)'],
              ['erase', 'Apagar Traço'],
            ] as Array<[GaiolaPratoTool, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              style={{
                padding: '6px 10px',
                borderRadius: '7px',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: tool === id ? '1px solid #38bdf8' : '1px solid #334155',
                background: tool === id ? '#0284c7' : '#1e293b',
                color: '#f8fafc',
              }}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            style={{
              padding: '6px 10px',
              borderRadius: '7px',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: history.length ? 'pointer' : 'not-allowed',
              border: '1px solid #334155',
              background: '#1e293b',
              color: history.length ? '#f8fafc' : '#64748b',
            }}
          >
            Desfazer
          </button>
          <button
            type="button"
            onClick={handleClearSurface}
            style={{
              padding: '6px 10px',
              borderRadius: '7px',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: 'pointer',
              border: '1px solid #7f1d1d',
              background: '#450a0a',
              color: '#fecaca',
            }}
          >
            Limpar
          </button>
        </div>

        {/* Estilo do traço: Sólido vs Pontilhado */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginBottom: '10px', background: '#020617', padding: '6px 8px', borderRadius: '8px', border: '1px solid #1e293b' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94a3b8', marginRight: 2 }}>
            Estilo do traço:
          </span>
          {(
            [
              ['solid', 'Sólido (───)'],
              ['dashed', 'Pontilhado (- - -)'],
              ['dotted', 'Pontilhado (• • •)'],
            ] as const
          ).map(([stId, stLabel]) => (
            <button
              key={stId}
              type="button"
              data-testid={`biscoito-linestyle-${stId}`}
              onClick={() => setLineStyle(stId)}
              style={{
                padding: '4px 9px',
                borderRadius: '6px',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: lineStyle === stId ? '1px solid #38bdf8' : '1px solid #334155',
                background: lineStyle === stId ? '#0c4a6e' : '#0f172a',
                color: lineStyle === stId ? '#e0f2fe' : '#cbd5e1',
              }}
            >
              {stLabel}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', background: '#020617', padding: '10px', borderRadius: '10px', border: '1px solid #1e293b' }}>
          <canvas
            ref={canvasRef}
            width={canvasW}
            height={canvasH}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishFreehand}
            onWheel={handleCanvasWheel}
            onPointerLeave={() => {
              setHoverPt(null);
              finishFreehand();
            }}
            style={{
              width: canvasW >= canvasH ? '100%' : 'auto',
              maxWidth: canvasW > canvasH * 1.8 ? '100%' : '520px',
              maxHeight: '480px',
              minHeight: canvasW > canvasH * 2.2 ? '110px' : undefined,
              aspectRatio: `${canvasW} / ${canvasH}`,
              borderRadius: '8px',
              cursor:
                tool === 'move_image'
                  ? activeOverlayHandle === 'rotate'
                    ? 'grabbing'
                    : 'move'
                  : tool === 'bucket'
                    ? 'cell'
                    : tool === 'erase'
                      ? 'not-allowed'
                      : 'crosshair',
              touchAction: 'none',
            }}
          />
        </div>

        <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '8px', textAlign: 'center' }}>
          {surface === 'cesto_cup' && (
            <div style={{ color: '#fdba74', fontWeight: 600, marginBottom: '4px' }}>
              Dica do Cesto: encoste as laterais da arte nas linhas laranjas (ou passe levemente para fora) para os lados fecharem certinho no 3D sem abertura!
            </div>
          )}
          {tool === 'move_image' && 'Arraste a imagem para mover · Barras verdes nas bordas para esticar altura/largura · Cantos azuis para aumentar proporcional.'}
          {tool === 'line' && 'Clique no início e no fim da linha (encaixa sozinho nos pontinhos azuis).'}
          {tool === 'rect' && 'Clique em 1 canto e depois no canto oposto para fazer um quadrado/retângulo.'}
          {tool === 'curve' && 'Clique no início → fim → meio para curvar a linha.'}
          {tool === 'circle' && 'Clique no centro e depois clique na borda do círculo.'}
          {tool === 'half_circle' && 'Clique nas duas pontas para fazer meio círculo.'}
          {tool === 'dot' && 'Clique onde quiser colocar uma bolinha.'}
          {tool === 'freehand' && 'Segure e arraste para desenhar livremente.'}
          {tool === 'bucket' && 'Clique dentro de uma área fechada para pintar com a cor escolhida.'}
          {tool === 'erase' && 'Clique perto de um traço para apagar.'}
        </div>

        {isSq && (
          <div style={{ marginTop: '12px', background: '#020617', padding: '8px', borderRadius: '8px', border: '1px solid #1e293b' }}>
            <div style={{ fontSize: '0.74rem', color: '#cbd5e1', marginBottom: '6px' }}>
              {repeats === 1
                ? 'Prévia da Faixa Inteira (1 volta única, sem repetir)'
                : `Prévia da Tira Contínua (repetida ${repeats}× em volta)`}
            </div>
            <canvas
              ref={stripCanvasRef}
              style={{ width: '100%', height: '64px', objectFit: 'contain', borderRadius: '6px', display: 'block' }}
            />
          </div>
        )}
      </div>

      {/* Direita: Edicao de Imagem (URL) -> Cores/Traco -> Simetria -> Modelos Prontos */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <SurfaceUrlOverlayBox
          surface={surface}
          state={state}
          canvasEditMode={canvasEditMode}
          onChangeCanvasEditMode={setCanvasEditMode}
          isMoveToolActive={tool === 'move_image'}
          onActivateMoveTool={() => setTool('move_image')}
          biscoitoPopoutActive={
            state.tipo === 'biscoito' &&
            surface === 'gaiola_side' &&
            Boolean(cfg.biscoitoLateralModel && cfg.biscoitoLateralModel !== 'reto')
          }
          onToggleBiscoitoPopout={
            state.tipo === 'biscoito' && surface === 'gaiola_side'
              ? () => {
                  const isCurrently3D = Boolean(cfg.biscoitoLateralModel && cfg.biscoitoLateralModel !== 'reto');
                  const nextStateWithCfg: GaiolaPratoState = {
                    ...state,
                    biscoitoConfig: {
                      ...cfg,
                      biscoitoLateralModel: isCurrently3D ? 'reto' : 'faixa_arte_3d',
                    },
                  };
                  const fromBounds = getBiscoitoLateralBandBounds(state);
                  const toBounds = getBiscoitoLateralBandBounds(nextStateWithCfg);
                  const remapped = remapBiscoitoBandStrokesAndFills(
                    state.sideStrokes,
                    state.sideFills,
                    fromBounds,
                    toBounds
                  );
                  const curOv = state.surfaceOverlays?.[surface];
                  onChangeState({
                    ...nextStateWithCfg,
                    sideStrokes: remapped.strokes,
                    sideFills: remapped.fills,
                    surfaceOverlays:
                      !isCurrently3D && curOv
                        ? {
                            ...(state.surfaceOverlays ?? {}),
                            [surface]: {
                              ...curOv,
                              offsetY: Math.abs(curOv.offsetY) < 0.05 ? 0.16 : curOv.offsetY,
                            },
                          }
                        : state.surfaceOverlays,
                  });
                }
              : undefined
          }
          onChangeOverlay={(nextOv, ovOpts) =>
            commitState((prev) => {
              const cur = { ...(prev.surfaceOverlays ?? {}) };
              if (nextOv) cur[surface] = nextOv;
              else delete cur[surface];
              let nextState: GaiolaPratoState = {
                ...prev,
                surfaceOverlays: Object.keys(cur).length > 0 ? cur : undefined,
              };
              if (ovOpts?.disableBiscoitoPopout && prev.tipo === 'biscoito' && surface === 'gaiola_side') {
                const prevCfg = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
                if (prevCfg.biscoitoLateralModel && prevCfg.biscoitoLateralModel !== 'reto') {
                  const targetState: GaiolaPratoState = {
                    ...nextState,
                    biscoitoConfig: { ...prevCfg, biscoitoLateralModel: 'reto' },
                  };
                  const remapped = remapBiscoitoBandStrokesAndFills(
                    prev.sideStrokes,
                    prev.sideFills,
                    getBiscoitoLateralBandBounds(prev),
                    getBiscoitoLateralBandBounds(targetState)
                  );
                  nextState = {
                    ...targetState,
                    sideStrokes: remapped.strokes,
                    sideFills: remapped.fills,
                  };
                }
              }
              if (ovOpts?.enableBiscoitoPopout && prev.tipo === 'biscoito' && surface === 'gaiola_side') {
                const prevCfg = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
                if (!prevCfg.biscoitoLateralModel || prevCfg.biscoitoLateralModel === 'reto') {
                  const targetState: GaiolaPratoState = {
                    ...nextState,
                    biscoitoConfig: { ...prevCfg, biscoitoLateralModel: 'faixa_arte_3d' },
                  };
                  const remapped = remapBiscoitoBandStrokesAndFills(
                    prev.sideStrokes,
                    prev.sideFills,
                    getBiscoitoLateralBandBounds(prev),
                    getBiscoitoLateralBandBounds(targetState)
                  );
                  nextState = {
                    ...targetState,
                    sideStrokes: remapped.strokes,
                    sideFills: remapped.fills,
                  };
                }
              }
              return nextState;
            })
          }
        />

        <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f8fafc', marginBottom: '7px' }}>
            Cor do Traço / Balde e Fundo
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
            {COLOR_PALETTE_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Cor ${hex}`}
                onClick={() => onChangeState({ ...state, strokeColor: hex })}
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '6px',
                  background: hex,
                  border: state.strokeColor.toLowerCase() === hex.toLowerCase() ? '2px solid #38bdf8' : '1px solid #475569',
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' }}>
            <label style={{ fontSize: '0.76rem', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '6px' }}>
              Personalizada:
              <input
                type="color"
                value={state.strokeColor}
                onChange={(e) => onChangeState({ ...state, strokeColor: e.target.value })}
              />
            </label>
            <label style={{ fontSize: '0.76rem', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '6px' }}>
              Fundo da peça:
              <input type="color" value={baseColor} onChange={(e) => setBaseColor(e.target.value)} />
            </label>
          </div>
          <label style={{ fontSize: '0.76rem', color: '#cbd5e1', display: 'block' }}>
            Espessura do traço ({state.strokeWidth}px)
            <input
              type="range"
              min={1}
              max={10}
              step={0.5}
              value={state.strokeWidth}
              onChange={(e) => onChangeState({ ...state, strokeWidth: Number(e.target.value) })}
              style={{ width: '100%' }}
            />
          </label>
        </div>

        <details style={{ background: '#0f172a', border: '1px solid rgba(56, 189, 248, 0.25)', borderRadius: '12px', padding: '10px 12px' }}>
          <summary style={{ fontSize: '0.8rem', fontWeight: 700, color: '#38bdf8', cursor: 'pointer' }}>
            Modelos Prontos Coloridos &amp; Geométricos (1 clique)
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
              {(isSq ? COLORED_SQUARE_MODELS : COLORED_POLAR_MODELS).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '0.71rem', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  onClick={() => applyColoredModel(item.id)}
                >
                  <span style={{ display: 'inline-flex', gap: '2px' }}>
                    {item.palette.map((c, idx) => (
                      <span
                        key={idx}
                        style={{ width: '7px', height: '7px', borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.4)' }}
                      />
                    ))}
                  </span>
                  {item.label}
                </button>
              ))}
            </div>
            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#cbd5e1' }}>
              Só risco / Estilo Balão:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', maxHeight: '150px', overflowY: 'auto' }}>
              {isSq
                ? SQUARE_PRESET_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="btn-secondary"
                      style={{ fontSize: '0.71rem', padding: '4px 8px' }}
                      onClick={() => applySquarePreset(item.id)}
                    >
                      {item.label}
                    </button>
                  ))
                : POLAR_PRESET_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="btn-secondary"
                      style={{ fontSize: '0.71rem', padding: '4px 8px' }}
                      onClick={() => applyPolarPreset(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
            </div>
          </div>
        </details>

        <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input type="checkbox" checked={snapEnabled} onChange={(e) => setSnapEnabled(e.target.checked)} />
            Encaixe magnético nos pontos da grade
          </label>
          {isSq ? (
            <>
              <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" checked={mirrorH} onChange={(e) => setMirrorH(e.target.checked)} />
                Espelhar horizontal (Esq/Dir)
              </label>
              <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" checked={mirrorV} onChange={(e) => setMirrorV(e.target.checked)} />
                Espelhar vertical (Cima/Baixo)
              </label>
            </>
          ) : (
            <>
              <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" checked={radialSymmetry} onChange={(e) => setRadialSymmetry(e.target.checked)} />
                Repetir em volta ({effectiveSides} gomos)
              </label>
              <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" checked={mirrorSector} onChange={(e) => setMirrorSector(e.target.checked)} />
                Espelhar dentro do setor (efeito leque)
              </label>
            </>
          )}
          <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input type="checkbox" checked={bucketRepeatSymmetry} onChange={(e) => setBucketRepeatSymmetry(e.target.checked)} />
            Balde espelha junto (senão pinta só onde clicou)
          </label>
          {tool === 'half_circle' && (
            <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input type="checkbox" checked={halfCircleFlip} onChange={(e) => setHalfCircleFlip(e.target.checked)} />
              Inverter sentido do meio círculo
            </label>
          )}
          <label style={{ fontSize: '0.78rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={state.showStructuralGrid}
              onChange={(e) => onChangeState({ ...state, showStructuralGrid: e.target.checked })}
            />
            Mostrar grade estrutural
          </label>
          <label style={{ fontSize: '0.78rem', color: '#fde047', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px', borderTop: '1px solid #1e293b', paddingTop: '8px' }}>
            <input
              type="checkbox"
              checked={state.vectorOnly}
              onChange={(e) => onChangeState({ ...state, vectorOnly: e.target.checked })}
            />
            Vetorizar (Só o Rabisco em P&amp;B)
          </label>
        </div>
      </div>
    </div>
  );
};
