import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import {
  buildCellPatternSegments,
  type GomoGeometry,
  type TaqueamentoResult,
} from '../lib/gomoWizardEngine';
import {
  applyDeleteNodeWithMirror,
  buildMirroredNodePoint,
  drawCadCurvesInSectorCanvas,
  drawCadCurvesInUprightGoreCanvas,
  drawGoreSeamAllowancesCanvas,
  drawPolylineWithBilateralSeamCanvas,
  drawVectorPathsBilateralSeamInSectorCanvas,
  findAdjacentConeCrossingUs,
  findSectorAtWorldPoint,
  findSymmetricMirrorCurve,
  findSymmetricMirrorNode,
  findSymmetricMirrorSegment,
  mapCadHandleToSectorWorld,
  mapCadPointToSectorWorld,
  resolvePortugueseColorName,
  sampleCadCurveRunsInSectorWorld,
  snapCadPoint,
  unmapSectorWorldToCadPoint,
  type LequeCadConfig,
  type LequeCadCurve,
  type LequeCadPoint,
  type LequeCadTool,
} from '../lib/lequeCadEngine';
import {
  computeSectorBleed,
  drawWarpedArtworkInFanGore,
  drawWarpedArtworkInUprightGore,
  lequeHalfNetAt,
  type LequeArtworkConfig,
  type LequeLayout,
  type LequeReal1to1Plan,
  type LequeSheetPlan,
} from '../lib/lequeEngine';

export interface LequeCanvasHandle {
  fit: () => void;
  zoomBy: (factor: number) => void;
  setZoomPct: (pct: number) => void;
  finishDraft: (closed?: boolean) => void;
  cancelDraft: () => void;
  undoDraftPoint: () => boolean;
  startSharedBorderJump: () => void;
}

interface LequeCanvasViewportProps {
  variant: 'workspace' | 'print' | 'real1to1';
  projectName: string;
  geom: GomoGeometry;
  taq: TaqueamentoResult;
  smooth: boolean;
  layout: LequeLayout;
  sheetPlan?: LequeSheetPlan;
  real1to1Plan?: LequeReal1to1Plan;
  watermarkUrl?: string | null;
  artwork?: LequeArtworkConfig | null;
  onZoomPctChange?: (pct: number) => void;
  /** AutoCAD / Bainhas / Espelho config */
  cadConfig?: LequeCadConfig | null;
  cadTool?: LequeCadTool;
  selectedCurveId?: string | null;
  selectedNodeIdx?: number | null;
  onCadCurvesChange?: (nextCurves: LequeCadCurve[], pushHistory?: boolean) => void;
  onSelectCurve?: (curveId: string | null, nodeIdx: number | null) => void;
  onDraftCountChange?: (count: number) => void;
  onDraftTouchCurve?: (touched: boolean) => void;
  onPendingJumpChange?: (pending: boolean) => void;
}

function halfNetAt(geom: GomoGeometry, y: number): number {
  return Math.max(0, geom.halfWidthAt(y) - geom.bainhaLateralCm / 2);
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

export const LequeCanvasViewport = memo(
  forwardRef<LequeCanvasHandle, LequeCanvasViewportProps>(
    function LequeCanvasViewport(
      {
        variant,
        projectName,
        geom,
        taq,
        smooth,
        layout,
        sheetPlan,
        real1to1Plan,
        watermarkUrl = '/logo-watermark-v3.png',
        artwork = null,
        onZoomPctChange,
        cadConfig = null,
        cadTool = 'pan',
        selectedCurveId = null,
        selectedNodeIdx = null,
        onCadCurvesChange,
        onSelectCurve,
        onDraftCountChange,
        onDraftTouchCurve,
        onPendingJumpChange,
      },
      ref
    ) {
      const canvasRef = useRef<HTMLCanvasElement | null>(null);
      const viewRef = useRef({ zoom: 1, panX: 0, panY: 0, initialized: false });
      const baseZoomRef = useRef<number>(1);

      const onZoomPctChangeRef = useRef(onZoomPctChange);
      onZoomPctChangeRef.current = onZoomPctChange;
      const cadConfigRef = useRef(cadConfig);
      cadConfigRef.current = cadConfig;
      const cadToolRef = useRef<LequeCadTool>(cadTool);
      cadToolRef.current = cadTool;
      const selectedCurveIdRef = useRef(selectedCurveId);
      selectedCurveIdRef.current = selectedCurveId;
      const selectedNodeIdxRef = useRef(selectedNodeIdx);
      selectedNodeIdxRef.current = selectedNodeIdx;
      const onCadCurvesChangeRef = useRef(onCadCurvesChange);
      onCadCurvesChangeRef.current = onCadCurvesChange;
      const onSelectCurveRef = useRef(onSelectCurve);
      onSelectCurveRef.current = onSelectCurve;
      const onDraftCountChangeRef = useRef(onDraftCountChange);
      onDraftCountChangeRef.current = onDraftCountChange;
      const onDraftTouchCurveRef = useRef(onDraftTouchCurve);
      onDraftTouchCurveRef.current = onDraftTouchCurve;
      const onPendingJumpChangeRef = useRef(onPendingJumpChange);
      onPendingJumpChangeRef.current = onPendingJumpChange;
      const pendingJumpRef = useRef(false);

      const dragRef = useRef<{
        mode: 'none' | 'pan' | 'node' | 'handle-in' | 'handle-out' | 'draft-handle';
        x: number;
        y: number;
        px: number;
        py: number;
        curveId?: string;
        nodeIdx?: number;
        mirroredDrag?: boolean;
        mirrorCurveId?: string;
        mirrorNodeIdx?: number;
        mirrorReversed?: boolean;
        sectorIndex?: number;
        moved?: boolean;
        prevLockedOut?: boolean;
      }>({
        mode: 'none',
        x: 0,
        y: 0,
        px: 0,
        py: 0,
      });

      const spaceDownRef = useRef(false);

      // In-progress CAD draft curve while clicking points in 'spline' or 'polyline' tool
      const draftRef = useRef<{
        coneIndex: number;
        sectorIndex: number;
        points: LequeCadPoint[];
      } | null>(null);

      // Live hover point & snap badge
      const hoverRef = useRef<{
        mx: number;
        my: number;
        sectorIndex: number;
        pt: LequeCadPoint;
        snapTag: string | null;
      } | null>(null);

      const wmImgRef = useRef<HTMLImageElement | null>(null);
      const artworkImgRef = useRef<HTMLImageElement | null>(null);
      const artworkSrcLoadedRef = useRef<string | null>(null);
      const coneImgsRef = useRef<Record<number, HTMLImageElement>>({});
      const rafRef = useRef<number>(0);
      const drawRef = useRef<() => void>(() => {});
      const scheduleDrawRef = useRef<() => void>(() => {});

      // Preload per-cone artwork images when using 'ready_fan_cones' mode
      const coneArtworksKey = useMemo(() => {
        if (!artwork?.coneArtworks) return '';
        return Object.entries(artwork.coneArtworks)
          .map(([k, v]) => `${k}:${v?.src?.length ?? 0}:${v?.src?.slice(-24) ?? ''}`)
          .join('|');
      }, [artwork?.coneArtworks]);

      useEffect(() => {
        const slices = artwork?.coneArtworks;
        if (!slices || Object.keys(slices).length === 0) {
          coneImgsRef.current = {};
          scheduleDrawRef.current();
          return;
        }
        let cancelled = false;
        const nextMap: Record<number, HTMLImageElement> = {};
        const entries = Object.entries(slices).filter(([, v]) => Boolean(v?.src));
        if (entries.length === 0) {
          coneImgsRef.current = {};
          scheduleDrawRef.current();
          return;
        }
        // Seed immediately from already-loaded main artwork image when Grade Livre shares the same src (zero flash!)
        let seededAll = true;
        for (const [k, sl] of entries) {
          const idx = Number(k);
          if (
            artworkImgRef.current &&
            artworkSrcLoadedRef.current === sl.src &&
            artworkImgRef.current.complete &&
            artworkImgRef.current.naturalWidth > 0
          ) {
            nextMap[idx] = artworkImgRef.current;
          } else {
            seededAll = false;
          }
        }
        if (seededAll) {
          coneImgsRef.current = nextMap;
          scheduleDrawRef.current();
          return;
        }
        let loaded = 0;
        for (const [k, sl] of entries) {
          const idx = Number(k);
          if (nextMap[idx]) {
            loaded++;
            continue;
          }
          const img = new Image();
          if (!sl.src.startsWith('data:') && !sl.src.startsWith('blob:')) {
            img.crossOrigin = 'anonymous';
          }
          img.onload = () => {
            if (cancelled) return;
            nextMap[idx] = img;
            loaded++;
            if (loaded === entries.length) {
              coneImgsRef.current = nextMap;
              scheduleDrawRef.current();
            }
          };
          img.onerror = () => {
            if (cancelled) return;
            loaded++;
            if (loaded === entries.length) {
              coneImgsRef.current = nextMap;
              scheduleDrawRef.current();
            }
          };
          img.src = sl.src;
        }
        return () => {
          cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [coneArtworksKey]);

      // Preload artwork image whenever user uploads/changes it
      useEffect(() => {
        if (!artwork?.src) {
          artworkImgRef.current = null;
          artworkSrcLoadedRef.current = null;
          scheduleDrawRef.current();
          return;
        }
        if (
          artworkSrcLoadedRef.current === artwork.src &&
          artworkImgRef.current &&
          artworkImgRef.current.complete &&
          artworkImgRef.current.naturalWidth > 0
        ) {
          scheduleDrawRef.current();
          return;
        }
        let cancelled = false;
        const srcToLoad = artwork.src;
        const img = new Image();
        if (!srcToLoad.startsWith('data:') && !srcToLoad.startsWith('blob:')) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = () => {
          if (cancelled) return;
          artworkImgRef.current = img;
          artworkSrcLoadedRef.current = srcToLoad;
          scheduleDrawRef.current();
        };
        img.src = srcToLoad;
        return () => {
          cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [artwork?.src]);

      // Preload watermark (system logo or custom client logo) for print modes
      useEffect(() => {
        if (variant === 'workspace') return;
        if (!watermarkUrl || !watermarkUrl.trim()) {
          wmImgRef.current = null;
          scheduleDrawRef.current();
          return;
        }
        let cancelled = false;
        const src = watermarkUrl.trim();
        const img = new Image();
        if (!src.startsWith('data:')) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = () => {
          if (cancelled) return;
          wmImgRef.current = img;
          scheduleDrawRef.current();
        };
        img.src = src;
        return () => {
          cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [variant, watermarkUrl]);

      const getWorldBounds = () => {
        if (variant === 'real1to1' && real1to1Plan) {
          return {
            minX: -real1to1Plan.rollWidthCm * 0.06,
            minY: -Math.min(12, real1to1Plan.totalLengthCm * 0.03),
            width: real1to1Plan.rollWidthCm * 1.12,
            height: real1to1Plan.totalLengthCm + Math.min(24, real1to1Plan.totalLengthCm * 0.06),
          };
        }
        if (variant === 'print' && sheetPlan) {
          return {
            minX: -sheetPlan.paperWcm * 0.06,
            minY: -sheetPlan.paperHcm * 0.04,
            width: sheetPlan.paperWcm * 1.12,
            height: sheetPlan.paperHcm * 1.08,
          };
        }
        return layout.previewBox;
      };

      const fitView = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const cw = Math.max(200, rect.width);
        const ch = Math.max(200, rect.height);
        const wb = getWorldBounds();
        const pad = 28;
        const scale = Math.min(
          (cw - pad * 2) / Math.max(1, wb.width),
          (ch - pad * 2) / Math.max(1, wb.height)
        );
        const cx = wb.minX + wb.width / 2;
        const cy = wb.minY + wb.height / 2;
        baseZoomRef.current = Math.max(1e-4, scale);
        viewRef.current = {
          zoom: scale,
          panX: cw / 2 - cx * scale,
          panY: ch / 2 - cy * scale,
          initialized: true,
        };
        onZoomPctChangeRef.current?.(100);
      };

      const commitDraft = (closed = false) => {
        const d = draftRef.current;
        const cad = cadConfigRef.current;
        if (!d || !cad || d.points.length < 2) {
          draftRef.current = null;
          onDraftCountChangeRef.current?.(0);
          scheduleDraw();
          return;
        }
        const tool = cadToolRef.current;
        const fillHex = cad.defaultFillColor;
        const autoName = fillHex
          ? (cad.defaultColorName?.trim() || resolvePortugueseColorName(fillHex))
          : '';
        const newCurve: LequeCadCurve = {
          id: `cad-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          coneIndex: d.coneIndex,
          kind: tool === 'polyline' ? 'polyline' : 'bezier',
          closed: closed && d.points.length >= 3,
          mirror: cad.mirrorEnabled,
          color: '#ffffff',
          strokeWidth: cad.defaultStrokeWidth,
          fillColor: fillHex,
          colorName: autoName,
          showColorName: Boolean(fillHex),
          points: d.points.slice(),
        };
        const nextCurves = [...cad.curves, newCurve];
        draftRef.current = null;
        pendingJumpRef.current = false;
        onPendingJumpChangeRef.current?.(false);
        onDraftTouchCurveRef.current?.(false);
        onDraftCountChangeRef.current?.(0);
        onCadCurvesChangeRef.current?.(nextCurves, true);
        onSelectCurveRef.current?.(newCurve.id, null);
        scheduleDraw();
      };

      const cancelDraft = () => {
        draftRef.current = null;
        pendingJumpRef.current = false;
        onPendingJumpChangeRef.current?.(false);
        onDraftTouchCurveRef.current?.(false);
        onDraftCountChangeRef.current?.(0);
        scheduleDraw();
      };

      const startSharedBorderJump = () => {
        if (!draftRef.current || draftRef.current.points.length < 1) return;
        pendingJumpRef.current = !pendingJumpRef.current;
        onPendingJumpChangeRef.current?.(pendingJumpRef.current);
        scheduleDraw();
      };

      const undoDraftPoint = (): boolean => {
        const d = draftRef.current;
        if (!d || d.points.length === 0) return false;
        if (pendingJumpRef.current) {
          pendingJumpRef.current = false;
          onPendingJumpChangeRef.current?.(false);
          scheduleDraw();
          return true;
        }
        d.points.pop();
        onDraftTouchCurveRef.current?.(false);
        if (d.points.length === 0) {
          draftRef.current = null;
          onDraftCountChangeRef.current?.(0);
        } else {
          onDraftCountChangeRef.current?.(d.points.length);
        }
        scheduleDraw();
        return true;
      };

      const draw = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const cw = Math.max(200, Math.floor(rect.width));
        const ch = Math.max(200, Math.floor(rect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
          canvas.width = Math.floor(cw * dpr);
          canvas.height = Math.floor(ch * dpr);
        }

        if (!viewRef.current.initialized) {
          fitView();
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = variant === 'workspace' ? '#141923' : '#0b1120';
        ctx.fillRect(0, 0, cw, ch);

        const { zoom, panX, panY } = viewRef.current;
        const sx = (wx: number) => wx * zoom + panX;
        const sy = (wy: number) => wy * zoom + panY;
        const cad = cadConfigRef.current;
        const artOpacity = cad ? Math.max(0, Math.min(1, cad.artworkOpacity)) : 1;

        if (variant === 'real1to1' && real1to1Plan) {
          const x0 = sx(0);
          const y0 = sy(0);
          const pw = real1to1Plan.rollWidthCm * zoom;
          const ph = real1to1Plan.totalLengthCm * zoom;

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x0, y0, pw, ph);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x0, y0, pw, ph);

          ctx.save();
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 0.9;
          ctx.strokeRect(
            sx(real1to1Plan.sideMarginCm),
            sy(real1to1Plan.headerMarginCm),
            real1to1Plan.usableWidthCm * zoom,
            (real1to1Plan.totalLengthCm - real1to1Plan.headerMarginCm - real1to1Plan.bottomMarginCm) * zoom
          );
          ctx.restore();

          const headerFont = Math.max(9, Math.min(13, zoom * 1.4));
          ctx.fillStyle = '#334155';
          ctx.font = `700 ${headerFont}px Segoe UI, sans-serif`;
          ctx.fillText(
            `${projectName} · Escala Real 1:1 · ${real1to1Plan.placements.length} gomos separados (${smooth ? 'Liso' : 'Taqueado'}) · Bobina ${real1to1Plan.rollWidthCm.toFixed(1)} × ${real1to1Plan.totalLengthCm.toFixed(1)} cm`,
            sx(real1to1Plan.sideMarginCm),
            sy(2.6)
          );

          const steps = 36;
          for (const pl of real1to1Plan.placements) {
            const mapY = (gy: number) => sy(pl.yTopCm + (geom.lengthCm - gy));

            if (artwork && !artwork.hideBaseArtwork && artOpacity > 0.01 && (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)) {
              ctx.save();
              ctx.globalAlpha = artOpacity;
              drawWarpedArtworkInUprightGore(
                ctx,
                artworkImgRef.current,
                geom,
                artwork,
                pl.goreIndex - 1,
                (gy) => sx(pl.xCenterCm - geom.halfWidthAt(gy) + geom.bainhaLateralCm),
                (gy) => sx(pl.xCenterCm + geom.halfWidthAt(gy)),
                mapY,
                48,
                coneImgsRef.current
              );
              ctx.restore();
            }

            const midHalfW = geom.halfWidthAt(geom.lengthCm / 2);
            const wmPx = Math.min(midHalfW * 1.5, pl.lengthCm * 0.42) * zoom;
            if (wmImgRef.current && wmPx >= 14) {
              ctx.save();
              ctx.globalAlpha = 0.1;
              ctx.filter = 'grayscale(100%)';
              ctx.drawImage(
                wmImgRef.current,
                sx(pl.xCenterCm) - wmPx / 2,
                sy(pl.yTopCm + pl.lengthCm / 2) - wmPx / 2,
                wmPx,
                wmPx
              );
              ctx.restore();
            }

            if (!smooth) {
              const xL = (y: number) => sx(pl.xCenterCm - geom.halfWidthAt(y) + geom.bainhaLateralCm);
              const xR = (y: number) => sx(pl.xCenterCm + geom.halfWidthAt(y));
              ctx.beginPath();
              ctx.strokeStyle = '#1e293b';
              ctx.lineWidth = 0.7;
              for (let rIdx = 0; rIdx < taq.rows.length; rIdx++) {
                const r = taq.rows[rIdx];
                const pyA = mapY(r.a);
                const pyB = mapY(r.b);
                const xLA = xL(r.a);
                const xRA = xR(r.a);
                const xLB = xL(r.b);
                const xRB = xR(r.b);
                if (rIdx > 0) {
                  ctx.moveTo(xLA, pyA);
                  ctx.lineTo(xRA, pyA);
                }
                for (let c = 1; c < r.cols; c++) {
                  const frac = c / r.cols;
                  ctx.moveTo(xLA + frac * (xRA - xLA), pyA);
                  ctx.lineTo(xLB + frac * (xRB - xLB), pyB);
                }
                if (taq.triangular) {
                  for (let c = 0; c < r.cols; c++) {
                    const f0 = c / r.cols;
                    const f1 = (c + 1) / r.cols;
                    const bl: [number, number] = [xLA + f0 * (xRA - xLA), pyA];
                    const br: [number, number] = [xLA + f1 * (xRA - xLA), pyA];
                    const tr: [number, number] = [xLB + f1 * (xRB - xLB), pyB];
                    const tl: [number, number] = [xLB + f0 * (xRB - xLB), pyB];
                    for (const seg of buildCellPatternSegments(taq.trianglePattern, bl, br, tr, tl, rIdx, c, taq.patternOptions)) {
                      ctx.moveTo(seg.x0, seg.y0);
                      ctx.lineTo(seg.x1, seg.y1);
                    }
                  }
                }
              }
              ctx.stroke();
            }

            // Lateral seam(s)
            const effGoreSeam =
              cad && cad.goreSeamEnabled && cad.goreSeamCm > 0 && cad.goreSeamSide !== 'none'
                ? cad.goreSeamCm
                : geom.bainhaLateralCm;
            const drawLeftSeam =
              cad && cad.goreSeamEnabled
                ? cad.goreSeamSide === 'both' || cad.goreSeamSide === 'left'
                : geom.bainhaLateralCm > 0;
            const drawRightSeam =
              cad && cad.goreSeamEnabled && (cad.goreSeamSide === 'both' || cad.goreSeamSide === 'right');

            if (effGoreSeam > 0 && drawLeftSeam) {
              ctx.save();
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.strokeStyle = '#0284c7';
              ctx.lineWidth = 0.85;
              for (let s = 0; s <= steps; s++) {
                const gy = (geom.lengthCm * s) / steps;
                const seam = Math.min(effGoreSeam, geom.halfWidthAt(gy) * 0.75);
                const px = sx(pl.xCenterCm - geom.halfWidthAt(gy) + seam);
                const py = mapY(gy);
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.stroke();
              ctx.restore();
            }
            if (effGoreSeam > 0 && drawRightSeam) {
              ctx.save();
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.strokeStyle = '#d97706';
              ctx.lineWidth = 0.85;
              for (let s = 0; s <= steps; s++) {
                const gy = (geom.lengthCm * s) / steps;
                const seam = Math.min(effGoreSeam, geom.halfWidthAt(gy) * 0.75);
                const px = sx(pl.xCenterCm + geom.halfWidthAt(gy) - seam);
                const py = mapY(gy);
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.stroke();
              ctx.restore();
            }

            // Outer contour
            ctx.beginPath();
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 1.25;
            for (const side of [-1, 1]) {
              for (let s = 0; s <= steps; s++) {
                const gy = (geom.lengthCm * s) / steps;
                const px = sx(pl.xCenterCm + side * geom.halfWidthAt(gy));
                const py = mapY(gy);
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
            }
            const hwBot = geom.halfWidthAt(0);
            const hwTop = geom.halfWidthAt(geom.lengthCm);
            ctx.moveTo(sx(pl.xCenterCm - hwBot), mapY(0));
            ctx.lineTo(sx(pl.xCenterCm + hwBot), mapY(0));
            ctx.moveTo(sx(pl.xCenterCm - hwTop), mapY(geom.lengthCm));
            ctx.lineTo(sx(pl.xCenterCm + hwTop), mapY(geom.lengthCm));
            ctx.stroke();

            // CAD curves + mirrored twins + bilateral drawing seam ALWAYS on top of artwork & grid in 1:1 gore!
            if (cad && cad.curves.length > 0) {
              const blockSpan = layout.sectors[0]?.goresInSector || artwork?.goreSpan || real1to1Plan.placements.length || geom.gomos;
              const hasColoredBg = Boolean(
                artwork && !artwork.hideBaseArtwork && !artwork.outlineOnly && artOpacity > 0.01 &&
                (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)
              );
              drawCadCurvesInUprightGoreCanvas(
                ctx,
                geom,
                cad,
                pl.goreIndex - 1,
                blockSpan,
                Boolean(artwork?.repeatAround),
                artwork?.repeatPattern ?? 'tile',
                pl.xCenterCm,
                pl.yTopCm,
                sx,
                sy,
                hasColoredBg
              );
            }

            const lblSize = Math.max(8, Math.min(12, zoom * 1.1));
            ctx.fillStyle = '#0f172a';
            ctx.font = `700 ${lblSize}px Segoe UI, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(pl.label, sx(pl.xCenterCm), mapY(0) + lblSize + 2);
            ctx.textAlign = 'left';
          }
        } else if (variant === 'print' && sheetPlan) {
          const x0 = sx(0);
          const y0 = sy(0);
          const pw = sheetPlan.paperWcm * zoom;
          const ph = sheetPlan.paperHcm * zoom;

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x0, y0, pw, ph);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x0, y0, pw, ph);

          ctx.save();
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 0.9;
          ctx.strokeRect(
            sx(sheetPlan.marginCm),
            sy(sheetPlan.marginCm + sheetPlan.headerCm),
            (sheetPlan.paperWcm - 2 * sheetPlan.marginCm) * zoom,
            (sheetPlan.paperHcm - 2 * sheetPlan.marginCm - sheetPlan.headerCm) * zoom
          );
          ctx.restore();

          if (wmImgRef.current) {
            const wmW = Math.min(pw, ph) * 0.34;
            ctx.save();
            ctx.globalAlpha = 0.1;
            ctx.filter = 'grayscale(100%)';
            ctx.drawImage(wmImgRef.current, x0 + (pw - wmW) / 2, y0 + (ph - wmW) / 2, wmW, wmW);
            ctx.restore();
          }

          const headerFont = Math.max(9, Math.min(13, sheetPlan.headerCm * zoom * 0.42));
          ctx.fillStyle = '#334155';
          ctx.font = `700 ${headerFont}px Segoe UI, sans-serif`;
          ctx.fillText(
            `${projectName} · Leque (${smooth ? 'Liso' : 'Taqueado'}) · ${geom.gomos} gomos · Folha ${sheetPlan.paperWcm.toFixed(1)} × ${sheetPlan.paperHcm.toFixed(1)} cm · Escala ${(sheetPlan.effectiveScale * 100).toFixed(1)}%`,
            sx(sheetPlan.marginCm),
            sy(sheetPlan.marginCm + sheetPlan.headerCm * 0.62)
          );

          const totalCones = sheetPlan.placements.reduce((m, p) => Math.max(m, p.sector.coneIndex + 1), 1);
          // Pass 1: artwork + fan gores + outward seam flaps + labels
          for (const pl of sheetPlan.placements) {
            const { sector, xCm, yCm, scale } = pl;
            const mapScreen = (px: number, py: number): [number, number] => [
              sx(xCm + (px - sector.bbox.minX) * scale),
              sy(yCm + (py - sector.bbox.minY) * scale),
            ];
            if (artwork && !artwork.hideBaseArtwork && artOpacity > 0.01 && (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)) {
              const bleed = computeSectorBleed(sector, totalCones, cad);
              ctx.save();
              ctx.globalAlpha = artOpacity;
              for (let g = 0; g < sector.goresInSector; g++) {
                drawWarpedArtworkInFanGore(
                  ctx,
                  artworkImgRef.current,
                  geom,
                  sector,
                  g,
                  artwork,
                  mapScreen,
                  artwork.fastPreview ? 10 : 18,
                  coneImgsRef.current,
                  bleed
                );
              }
              ctx.restore();
            }
            drawFanSector(ctx, sector, geom, taq, smooth, mapScreen, true);
            if (cad) {
              drawGoreSeamAllowancesCanvas(ctx, sector, geom, cad, mapScreen, true, totalCones);
            }

            ctx.fillStyle = '#475569';
            ctx.font = `600 ${Math.max(8, Math.min(11, zoom * 0.55))}px Segoe UI, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(
              `${sector.label} · ${sector.goresInSector} gomos`,
              sx(xCm + pl.drawWidthCm / 2),
              sy(yCm + pl.drawHeightCm + 0.52)
            );
            ctx.textAlign = 'left';
          }
          // Pass 2 (TOP OVERLAY): bilateral drawing seams & CAD curves ALWAYS on top of all artwork & sectors!
          if (cad) {
            const hasColoredBg = Boolean(
              artwork && !artwork.hideBaseArtwork && !artwork.outlineOnly && artOpacity > 0.01 &&
              (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)
            );
            for (const pl of sheetPlan.placements) {
              const { sector, xCm, yCm, scale } = pl;
              const mapScreen = (px: number, py: number): [number, number] => [
                sx(xCm + (px - sector.bbox.minX) * scale),
                sy(yCm + (py - sector.bbox.minY) * scale),
              ];
              drawVectorPathsBilateralSeamInSectorCanvas(ctx, sector, geom, artwork, cad, mapScreen, true);
              drawCadCurvesInSectorCanvas(ctx, sector, geom, cad, mapScreen, { isPrint: true, hasColoredBg });
            }
          }
        } else {
          // Dark workspace mode — interactive AutoCAD fan editor!
          const showHandles =
            cadToolRef.current === 'select' ||
            cadToolRef.current === 'delete-node' ||
            cadToolRef.current === 'spline' ||
            cadToolRef.current === 'polyline';
          const showAutoNodes = cadToolRef.current === 'select' || cadToolRef.current === 'delete-node';
          const deleteNodeMode = cadToolRef.current === 'delete-node';
          const totalCones = layout.sectors.reduce((m, s) => Math.max(m, s.coneIndex + 1), 1);

          // Pass 1 (BASE LAYERS): artwork + fan geometry + outward gore/cone closing seams for all sectors
          for (let i = 0; i < layout.sectors.length; i++) {
            const sector = layout.sectors[i];
            const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
            const mapScreen = (px: number, py: number): [number, number] => [sx(px + off.x), sy(py + off.y)];
            if (artwork && artOpacity > 0.01 && (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)) {
              const bleed = computeSectorBleed(sector, totalCones, cad);
              ctx.save();
              ctx.globalAlpha = artOpacity;
              for (let g = 0; g < sector.goresInSector; g++) {
                drawWarpedArtworkInFanGore(
                  ctx,
                  artworkImgRef.current,
                  geom,
                  sector,
                  g,
                  artwork,
                  mapScreen,
                  artwork.fastPreview ? 10 : 18,
                  coneImgsRef.current,
                  bleed
                );
              }
              ctx.restore();
            }
            drawFanSector(ctx, sector, geom, taq, smooth, mapScreen, false);
            if (cad) {
              drawGoreSeamAllowancesCanvas(ctx, sector, geom, cad, mapScreen, false, totalCones);
            }
          }

          // Pass 2 (TOP OVERLAY): bilateral drawing seams, editable auto/manual contours & active draft ALWAYS above artwork!
          for (let i = 0; i < layout.sectors.length; i++) {
            const sector = layout.sectors[i];
            const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
            const mapScreen = (px: number, py: number): [number, number] => [sx(px + off.x), sy(py + off.y)];
            if (cad) {
              drawVectorPathsBilateralSeamInSectorCanvas(ctx, sector, geom, artwork, cad, mapScreen, false);
              drawCadCurvesInSectorCanvas(ctx, sector, geom, cad, mapScreen, {
                isPrint: false,
                selectedCurveId: selectedCurveIdRef.current,
                selectedNodeIdx: selectedNodeIdxRef.current,
                showHandles,
                showAutoNodes,
                deleteNodeMode,
              });
            }

            // Live draft curve preview while user is clicking / click-and-dragging Bézier points!
            const draft = draftRef.current;
            const hover = hoverRef.current;
            if (draft && cad && draft.sectorIndex === i && draft.points.length > 0) {
              // 1. Committed segments placed so far (respecting breakBefore shared-border jumps — ZERO duplicate lines!)
              if (draft.points.length >= 2) {
                const tempCurve: LequeCadCurve = {
                  id: '__draft__',
                  coneIndex: sector.coneIndex,
                  kind: cadToolRef.current === 'polyline' ? 'polyline' : 'bezier',
                  closed: false,
                  mirror: cad.mirrorEnabled,
                  color: '#7cf51a',
                  points: draft.points,
                };
                const { runs } = sampleCadCurveRunsInSectorWorld(sector, geom, tempCurve, false);
                for (const run of runs) {
                  drawPolylineWithBilateralSeamCanvas(ctx, run.pts, false, cad, mapScreen, {
                    isPrint: false,
                    selected: true,
                    mainColor: '#7cf51a',
                    strokeWidth: cad.defaultStrokeWidth,
                    fillColor: null,
                    showColorName: false,
                  });
                }
                if (cad.mirrorEnabled) {
                  const { runs: mRuns } = sampleCadCurveRunsInSectorWorld(sector, geom, tempCurve, true);
                  for (const mRun of mRuns) {
                    drawPolylineWithBilateralSeamCanvas(ctx, mRun.pts, false, cad, mapScreen, {
                      isPrint: false,
                      selected: false,
                      mainColor: '#38bdf8',
                      isMirroredGhost: true,
                      strokeWidth: cad.defaultStrokeWidth,
                      fillColor: null,
                      showColorName: false,
                    });
                  }
                }
              }

              // 2. Subtle dashed rubber-band guide from last anchor to cursor ONLY when NOT dragging a Bézier handle and NOT jumping across a shared border!
              if (dragRef.current.mode !== 'draft-handle' && !pendingJumpRef.current && hover && hover.sectorIndex === i) {
                const lastAnchor = draft.points[draft.points.length - 1];
                const [ax, ay] = mapScreen(...mapCadPointToSectorWorld(sector, geom, lastAnchor));
                const [bx, by] = mapScreen(...mapCadPointToSectorWorld(sector, geom, hover.pt));
                ctx.save();
                ctx.setLineDash([5, 5]);
                ctx.strokeStyle = 'rgba(190, 250, 134, 0.65)';
                ctx.lineWidth = 1.25;
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(bx, by);
                ctx.stroke();
                ctx.restore();
              }

              // 3. Draw Bézier tangent arm on last point while click-and-dragging to bend the curve!
              const lastPt = draft.points[draft.points.length - 1];
              if (lastPt && (Math.abs(lastPt.inDu ?? 0) > 1e-6 || Math.abs(lastPt.inDy ?? 0) > 1e-6)) {
                const [ax, ay] = mapScreen(...mapCadPointToSectorWorld(sector, geom, lastPt));
                const [hInX, hInY] = mapScreen(
                  ...mapCadHandleToSectorWorld(sector, geom, lastPt, lastPt.inDu ?? 0, lastPt.inDy ?? 0)
                );
                ctx.save();
                ctx.strokeStyle = '#facc15';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(hInX, hInY);
                ctx.stroke();
                ctx.fillStyle = '#facc15';
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.2;
                ctx.fillRect(hInX - 4, hInY - 4, 8, 8);
                ctx.strokeRect(hInX - 4, hInY - 4, 8, 8);
                ctx.restore();
              }

              // 4. Draw placed draft anchor nodes (yellow first node = click to close & fill!)
              for (let k = 0; k < draft.points.length; k++) {
                const [wx, wy] = mapCadPointToSectorWorld(sector, geom, draft.points[k]);
                const [hx, hy] = mapScreen(wx, wy);
                ctx.save();
                ctx.beginPath();
                ctx.arc(hx, hy, k === 0 ? 6.5 : 4.8, 0, Math.PI * 2);
                ctx.fillStyle = k === 0 ? '#facc15' : '#7cf51a';
                ctx.fill();
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.6;
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          // Highlight the symmetric counterpart node when Espelho is active so user sees both sides moving together!
          if (cad && cad.mirrorEnabled && (cadToolRef.current === 'select' || cadToolRef.current === 'delete-node')) {
            let mCurveId: string | undefined;
            let mNodeIdx: number | undefined;
            let mSectorIdx: number | undefined;
            if (
              (dragRef.current.mode === 'node' ||
                dragRef.current.mode === 'handle-in' ||
                dragRef.current.mode === 'handle-out') &&
              dragRef.current.mirrorCurveId &&
              dragRef.current.mirrorNodeIdx != null
            ) {
              mCurveId = dragRef.current.mirrorCurveId;
              mNodeIdx = dragRef.current.mirrorNodeIdx;
              mSectorIdx = dragRef.current.sectorIndex;
            } else if (selectedCurveIdRef.current && selectedNodeIdxRef.current !== null) {
              const selCurve = cad.curves.find((c) => c.id === selectedCurveIdRef.current);
              if (selCurve && !selCurve.mirror) {
                const sIdx = layout.sectors.findIndex(
                  (s) => s.coneIndex === selCurve.coneIndex && s.partIndex === 0
                );
                if (sIdx >= 0) {
                  const pair = findSymmetricMirrorNode(
                    layout.sectors[sIdx],
                    geom,
                    cad.curves,
                    selCurve.id,
                    selectedNodeIdxRef.current
                  );
                  if (pair) {
                    mCurveId = pair.curveId;
                    mNodeIdx = pair.nodeIdx;
                    mSectorIdx = sIdx;
                  }
                }
              }
            }
            if (mCurveId && mNodeIdx != null && mSectorIdx != null) {
              const mCurve = cad.curves.find((c) => c.id === mCurveId);
              const mPt = mCurve?.points[mNodeIdx];
              const mSec = layout.sectors[mSectorIdx];
              const mOff = layout.gridOffsets[mSectorIdx] ?? { x: 0, y: 0 };
              if (mPt && mSec) {
                const [mwx, mwy] = mapCadPointToSectorWorld(mSec, geom, mPt);
                const msx = sx(mwx + mOff.x);
                const msy = sy(mwy + mOff.y);
                ctx.save();
                ctx.beginPath();
                ctx.arc(msx, msy, 8.5, 0, Math.PI * 2);
                ctx.strokeStyle = '#38bdf8';
                ctx.lineWidth = 2.2;
                ctx.setLineDash([3, 2]);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(msx, msy, 4.2, 0, Math.PI * 2);
                ctx.fillStyle = '#38bdf8';
                ctx.fill();
                ctx.restore();
              }
            }
          }

          // Cross-cone mating guide ("CASAMENTO DE CONE"): whenever a node is selected/dragged or hovered
          // near a cone union border, show the EXACT matching position & target crosshair on the adjacent cone!
          if (cad && totalCones > 1) {
            const matingSources: Array<{
              sectorIndex: number;
              pt: LequeCadPoint;
              labelPrefix?: string;
            }> = [];

            // 1) Selected / dragged node on an existing curve
            if (selectedCurveIdRef.current && selectedNodeIdxRef.current !== null) {
              const selCurve = cad.curves.find((c) => c.id === selectedCurveIdRef.current);
              if (selCurve && selectedNodeIdxRef.current >= 0 && selectedNodeIdxRef.current < selCurve.points.length) {
                const pt = selCurve.points[selectedNodeIdxRef.current];
                const sIdx = layout.sectors.findIndex(
                  (s) => s.coneIndex === selCurve.coneIndex && s.partIndex === 0
                );
                if (sIdx >= 0) {
                  matingSources.push({ sectorIndex: sIdx, pt });
                  if (selCurve.mirror) {
                    matingSources.push({ sectorIndex: sIdx, pt: { u: 1 - pt.u, yCm: pt.yCm }, labelPrefix: 'Espelho · ' });
                  }
                }
              }
            } else if (hoverRef.current && (cadToolRef.current === 'spline' || cadToolRef.current === 'polyline')) {
              // 2) Active drawing cursor near a cone union edge
              matingSources.push({
                sectorIndex: hoverRef.current.sectorIndex,
                pt: hoverRef.current.pt,
              });
            }

            const nearTolCm = Math.max(6, (cad.coneSeamCm || 1) + 4.5);
            for (const src of matingSources) {
              const srcSec = layout.sectors[src.sectorIndex];
              if (!srcSec) continue;
              const srcOff = layout.gridOffsets[src.sectorIndex] ?? { x: 0, y: 0 };

              const targets: Array<{ adjCone: number; yJoin: number }> = [];
              if (srcSec.coneIndex > 0 && src.pt.yCm <= srcSec.yStart + nearTolCm) {
                targets.push({ adjCone: srcSec.coneIndex - 1, yJoin: srcSec.yStart });
              }
              if (srcSec.coneIndex < totalCones - 1 && src.pt.yCm >= srcSec.yEnd - nearTolCm) {
                targets.push({ adjCone: srcSec.coneIndex + 1, yJoin: srcSec.yEnd });
              }

              for (const tgt of targets) {
                const adjIdx = layout.sectors.findIndex(
                  (s) => s.coneIndex === tgt.adjCone && s.partIndex === srcSec.partIndex
                );
                if (adjIdx < 0) continue;
                const adjSec = layout.sectors[adjIdx];
                const adjOff = layout.gridOffsets[adjIdx] ?? { x: 0, y: 0 };

                const [srcWx, srcWy] = mapCadPointToSectorWorld(srcSec, geom, src.pt);
                const srcSx = sx(srcWx + srcOff.x);
                const srcSy = sy(srcWy + srcOff.y);

                const [mateJoinWx, mateJoinWy] = mapCadPointToSectorWorld(adjSec, geom, {
                  u: src.pt.u,
                  yCm: tgt.yJoin,
                });
                const mateSx = sx(mateJoinWx + adjOff.x);
                const mateSy = sy(mateJoinWy + adjOff.y);

                // Find nearest curve crossing on the adjacent cone to report real-cm alignment delta!
                const adjUs = findAdjacentConeCrossingUs(
                  adjSec,
                  tgt.yJoin,
                  cad.curves,
                  Math.max(3, (cad.coneSeamCm || 1) + 2)
                );
                let nearestU: number | null = null;
                let bestDU = Infinity;
                for (const au of adjUs) {
                  const du = Math.abs(au - src.pt.u);
                  if (du < bestDU) {
                    bestDU = du;
                    nearestU = au;
                  }
                }
                const fanSpanCm = Math.max(
                  1,
                  adjSec.goresInSector * 2 * lequeHalfNetAt(geom, tgt.yJoin)
                );
                const deltaCm = nearestU !== null ? bestDU * fanSpanCm : Infinity;
                const isExactMatch = deltaCm <= 0.35;
                const guideCol = isExactMatch ? '#4ade80' : '#22d3ee';

                ctx.save();
                // 1) Connecting laser guide across the dark gap between the two cones
                ctx.setLineDash([6, 4]);
                ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
                ctx.lineWidth = 4;
                ctx.beginPath();
                ctx.moveTo(srcSx, srcSy);
                ctx.lineTo(mateSx, mateSy);
                ctx.stroke();

                ctx.strokeStyle = guideCol;
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(srcSx, srcSy);
                ctx.lineTo(mateSx, mateSy);
                ctx.stroke();
                ctx.setLineDash([]);

                // 2) Also project the exact overlap depth tick into the adjacent cone if node is inside the flap!
                const adjBleed = computeSectorBleed(adjSec, totalCones, cad);
                const clampedDepthY = Math.max(
                  Math.max(0, adjSec.yStart - adjBleed.bottomCm),
                  Math.min(Math.min(geom.lengthCm, adjSec.yEnd + adjBleed.topCm), src.pt.yCm)
                );
                if (Math.abs(clampedDepthY - tgt.yJoin) > 0.08) {
                  const [ovWx, ovWy] = mapCadPointToSectorWorld(adjSec, geom, {
                    u: src.pt.u,
                    yCm: clampedDepthY,
                  });
                  const ovSx = sx(ovWx + adjOff.x);
                  const ovSy = sy(ovWy + adjOff.y);
                  ctx.strokeStyle = guideCol;
                  ctx.lineWidth = 2.2;
                  ctx.beginPath();
                  ctx.moveTo(mateSx, mateSy);
                  ctx.lineTo(ovSx, ovSy);
                  ctx.stroke();
                  ctx.beginPath();
                  ctx.arc(ovSx, ovSy, 4, 0, Math.PI * 2);
                  ctx.fillStyle = guideCol;
                  ctx.fill();
                  ctx.strokeStyle = '#0f172a';
                  ctx.lineWidth = 1.2;
                  ctx.stroke();
                }

                // 3) Glowing crosshair + double target ring right on the adjacent cone union edge!
                ctx.strokeStyle = 'rgba(2, 6, 23, 0.9)';
                ctx.lineWidth = 4.2;
                ctx.beginPath();
                ctx.arc(mateSx, mateSy, 10, 0, Math.PI * 2);
                ctx.stroke();

                ctx.strokeStyle = guideCol;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(mateSx, mateSy, 10, 0, Math.PI * 2);
                ctx.stroke();

                ctx.beginPath();
                ctx.moveTo(mateSx - 16, mateSy);
                ctx.lineTo(mateSx + 16, mateSy);
                ctx.moveTo(mateSx, mateSy - 16);
                ctx.lineTo(mateSx, mateSy + 16);
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(mateSx, mateSy, 4, 0, Math.PI * 2);
                ctx.fillStyle = isExactMatch ? '#4ade80' : '#facc15';
                ctx.fill();
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 1.4;
                ctx.stroke();

                // 4) Clear floating mating label on the adjacent cone (gore number + exact alignment check!)
                const goreNum = Math.max(
                  1,
                  Math.min(adjSec.goresInSector, Math.floor(src.pt.u * adjSec.goresInSector) + 1)
                );
                const pref = src.labelPrefix ?? '';
                const badgeText = isExactMatch
                  ? `✓ ${pref}CASA PERFEITO · ${adjSec.label} (Gomo ${goreNum})`
                  : deltaCm < 15
                    ? `◎ ${pref}CASAR AQUI · ${adjSec.label} · Gomo ${goreNum} (Δ ${deltaCm.toFixed(1)} cm)`
                    : `◎ ${pref}POSIÇÃO NO ${adjSec.label} · Gomo ${goreNum}`;
                ctx.font = '700 11px Segoe UI, sans-serif';
                const tw = ctx.measureText(badgeText).width;
                const boxX = mateSx + 14;
                const boxY = mateSy - 11;
                ctx.fillStyle = isExactMatch ? 'rgba(6, 78, 59, 0.95)' : 'rgba(15, 23, 42, 0.95)';
                ctx.fillRect(boxX, boxY, tw + 14, 22);
                ctx.strokeStyle = guideCol;
                ctx.lineWidth = 1.5;
                ctx.strokeRect(boxX, boxY, tw + 14, 22);
                ctx.fillStyle = isExactMatch ? '#bbf7d0' : '#e0f2fe';
                ctx.fillText(badgeText, boxX + 7, boxY + 15);
                ctx.restore();
              }
            }
          }

          // AutoCAD crosshair & snap badge when drawing/selecting
          const hover = hoverRef.current;
          const activeTool = cadToolRef.current;
          if (hover && (activeTool === 'spline' || activeTool === 'polyline')) {
            const sector = layout.sectors[hover.sectorIndex];
            const off = layout.gridOffsets[hover.sectorIndex] ?? { x: 0, y: 0 };
            if (sector) {
              const [wx, wy] = mapCadPointToSectorWorld(sector, geom, hover.pt);
              const px = sx(wx + off.x);
              const py = sy(wy + off.y);

              ctx.save();
              ctx.strokeStyle = hover.snapTag ? '#facc15' : 'rgba(124, 245, 26, 0.75)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(px - 14, py);
              ctx.lineTo(px + 14, py);
              ctx.moveTo(px, py - 14);
              ctx.lineTo(px, py + 14);
              ctx.stroke();

              if (pendingJumpRef.current) {
                ctx.font = '700 11px Segoe UI, sans-serif';
                const label = hover.snapTag
                  ? `SAIR AQUI (${hover.snapTag})`
                  : 'CLIQUE ONDE SAIR P/ CONTINUAR POR FORA';
                const tw = ctx.measureText(label).width;
                ctx.fillStyle = 'rgba(8, 47, 73, 0.95)';
                ctx.fillRect(px + 10, py - 24, tw + 14, 20);
                ctx.strokeStyle = '#38bdf8';
                ctx.lineWidth = 1.4;
                ctx.strokeRect(px + 10, py - 24, tw + 14, 20);
                ctx.fillStyle = '#bae6fd';
                ctx.fillText(label, px + 17, py - 10);
              } else if (hover.snapTag) {
                ctx.strokeStyle = '#facc15';
                ctx.lineWidth = 1.8;
                ctx.strokeRect(px - 5, py - 5, 10, 10);
                ctx.font = '700 11px Segoe UI, sans-serif';
                const label = `IMÃ: ${hover.snapTag}`;
                const tw = ctx.measureText(label).width;
                ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
                ctx.fillRect(px + 10, py - 22, tw + 12, 18);
                ctx.strokeStyle = '#facc15';
                ctx.lineWidth = 1;
                ctx.strokeRect(px + 10, py - 22, tw + 12, 18);
                ctx.fillStyle = '#fef08a';
                ctx.fillText(label, px + 16, py - 9);
              }
              ctx.restore();
            }
          }
        }
      };

      const scheduleDraw = () => {
        if (rafRef.current) return;
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = 0;
          drawRef.current();
        });
      };
      drawRef.current = draw;
      scheduleDrawRef.current = scheduleDraw;

      const applyZoomAroundCenter = (nextZoomRaw: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const mx = rect.width / 2;
        const my = rect.height / 2;
        const prev = viewRef.current;
        const base = Math.max(1e-4, baseZoomRef.current);
        const nextZoom = Math.max(base * 0.25, Math.min(base * 100, nextZoomRaw));
        const wx = (mx - prev.panX) / prev.zoom;
        const wy = (my - prev.panY) / prev.zoom;
        viewRef.current = {
          zoom: nextZoom,
          panX: mx - wx * nextZoom,
          panY: my - wy * nextZoom,
          initialized: true,
        };
        onZoomPctChangeRef.current?.(Math.round((nextZoom / base) * 100));
        scheduleDraw();
      };

      useImperativeHandle(ref, () => ({
        fit: () => {
          fitView();
          scheduleDraw();
        },
        zoomBy: (factor: number) => {
          applyZoomAroundCenter(viewRef.current.zoom * factor);
        },
        setZoomPct: (pct: number) => {
          const clamped = Math.max(25, Math.min(10000, pct));
          applyZoomAroundCenter(baseZoomRef.current * (clamped / 100));
        },
        finishDraft: (closed = false) => {
          commitDraft(closed);
        },
        cancelDraft: () => {
          cancelDraft();
        },
        undoDraftPoint: () => undoDraftPoint(),
        startSharedBorderJump: () => startSharedBorderJump(),
      }));

      useEffect(() => {
        fitView();
        scheduleDraw();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [layout, sheetPlan, real1to1Plan, variant]);

      useEffect(() => {
        scheduleDraw();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [smooth, taq, artwork, cadConfig, cadTool, selectedCurveId, selectedNodeIdx]);

      // Clear any active draft when leaving drawing tools
      useEffect(() => {
        if (cadTool !== 'spline' && cadTool !== 'polyline' && draftRef.current) {
          draftRef.current = null;
          onDraftCountChangeRef.current?.(0);
          scheduleDraw();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [cadTool]);

      // Keyboard shortcuts for AutoCAD workflow: Enter (finish), Esc (cancel), Space (pan), Delete (delete selected)
      useEffect(() => {
        if (variant !== 'workspace') return;
        const onKeyDown = (e: KeyboardEvent) => {
          const tag = (e.target as HTMLElement | null)?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
          if (e.code === 'Space') {
            spaceDownRef.current = true;
          } else if (e.key === 'Enter' && draftRef.current) {
            e.preventDefault();
            commitDraft(false);
          } else if (e.key === 'Escape' && draftRef.current) {
            e.preventDefault();
            cancelDraft();
          } else if (e.key.toLowerCase() === 'p' && draftRef.current) {
            e.preventDefault();
            startSharedBorderJump();
          } else if (
            draftRef.current &&
            (e.key === 'Backspace' ||
              e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey || !e.shiftKey))
          ) {
            // While drawing: Backspace, Z or Ctrl+Z steps back 1 point at a time (1, 2, ... 10+ points)!
            e.preventDefault();
            e.stopPropagation();
            undoDraftPoint();
          } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedCurveIdRef.current && cadConfigRef.current) {
            const cad = cadConfigRef.current;
            const selId = selectedCurveIdRef.current;
            const selNode = selectedNodeIdxRef.current;
            const curve = cad.curves.find((c) => c.id === selId);
            if (!curve) return;
            e.preventDefault();
            if (selNode !== null && curve.points.length > 2) {
              const sec = layout.sectors.find((s) => s.coneIndex === curve.coneIndex && s.partIndex === 0);
              const nextCurves = applyDeleteNodeWithMirror(sec, geom, cad.curves, selId, selNode, cad.mirrorEnabled);
              onCadCurvesChangeRef.current?.(nextCurves, true);
              onSelectCurveRef.current?.(nextCurves.some((c) => c.id === selId) ? selId : null, null);
            } else {
              const sec = layout.sectors.find((s) => s.coneIndex === curve.coneIndex && s.partIndex === 0);
              const twin =
                cad.mirrorEnabled && sec && !curve.mirror
                  ? findSymmetricMirrorCurve(sec, geom, cad.curves, selId)
                  : null;
              const nextCurves = cad.curves.filter((c) => c.id !== selId && c.id !== twin?.id);
              onCadCurvesChangeRef.current?.(nextCurves, true);
              onSelectCurveRef.current?.(null, null);
            }
          }
        };
        const onKeyUp = (e: KeyboardEvent) => {
          if (e.code === 'Space') spaceDownRef.current = false;
        };
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        return () => {
          window.removeEventListener('keydown', onKeyDown);
          window.removeEventListener('keyup', onKeyUp);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [variant]);

      useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const ro = new ResizeObserver(() => {
          scheduleDraw();
        });
        ro.observe(canvas);

        const screenToWorld = (mx: number, my: number): [number, number] => {
          const { zoom, panX, panY } = viewRef.current;
          return [(mx - panX) / zoom, (my - panY) / zoom];
        };

        const worldToScreen = (wx: number, wy: number): [number, number] => {
          const { zoom, panX, panY } = viewRef.current;
          return [wx * zoom + panX, wy * zoom + panY];
        };

        const totalConesInLayout = layout.sectors.reduce((m, s) => Math.max(m, s.coneIndex + 1), 1);

        const buildMateTargets = (
          sector: LequeLayout['sectors'][number],
          rawPt: LequeCadPoint,
          cad: LequeCadConfig
        ): Array<{ u: number; tag: string }> => {
          if (totalConesInLayout <= 1) return [];
          const nearTol = Math.max(4, (cad.coneSeamCm || 1) + 3);
          const out: Array<{ u: number; tag: string }> = [];
          const checks: Array<{ adjCone: number; yJoin: number }> = [];
          if (sector.coneIndex > 0 && rawPt.yCm <= sector.yStart + nearTol) {
            checks.push({ adjCone: sector.coneIndex - 1, yJoin: sector.yStart });
          }
          if (sector.coneIndex < totalConesInLayout - 1 && rawPt.yCm >= sector.yEnd - nearTol) {
            checks.push({ adjCone: sector.coneIndex + 1, yJoin: sector.yEnd });
          }
          for (const ch of checks) {
            const adj = layout.sectors.find(
              (s) => s.coneIndex === ch.adjCone && s.partIndex === sector.partIndex
            );
            if (!adj) continue;
            const us = findAdjacentConeCrossingUs(adj, ch.yJoin, cad.curves, Math.max(3, (cad.coneSeamCm || 1) + 2));
            for (const u of us) {
              out.push({ u, tag: `Casar c/ ${adj.label}` });
            }
          }
          return out;
        };

        /** Hit-test Bézier handles, existing nodes, midpoints, or curve segments in screen pixel space. */
        const hitTestCad = (mx: number, my: number) => {
          const cad = cadConfigRef.current;
          if (!cad) return null;

          // 0. Bézier handle diamonds on currently selected bezier curve
          if (selectedCurveIdRef.current) {
            const selCurve = cad.curves.find((c) => c.id === selectedCurveIdRef.current);
            if (selCurve && selCurve.kind === 'bezier') {
              for (let i = 0; i < layout.sectors.length; i++) {
                const sector = layout.sectors[i];
                if (sector.coneIndex !== selCurve.coneIndex) continue;
                const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
                for (let nIdx = 0; nIdx < selCurve.points.length; nIdx++) {
                  const pt = selCurve.points[nIdx];
                  for (const hSide of ['in', 'out'] as const) {
                    const du = hSide === 'in' ? (pt.inDu ?? 0) : (pt.outDu ?? 0);
                    const dy = hSide === 'in' ? (pt.inDy ?? 0) : (pt.outDy ?? 0);
                    if (Math.abs(du) < 1e-6 && Math.abs(dy) < 1e-6) continue;
                    const [wx, wy] = mapCadHandleToSectorWorld(sector, geom, pt, du, dy);
                    const [sx, sy] = worldToScreen(wx + off.x, wy + off.y);
                    if (Math.hypot(mx - sx, my - sy) <= 10) {
                      return {
                        kind: (hSide === 'in' ? 'handle-in' : 'handle-out') as 'handle-in' | 'handle-out',
                        curve: selCurve,
                        nodeIdx: nIdx,
                        sectorIndex: i,
                      };
                    }
                  }
                }
              }
            }
          }

          // 1. Control nodes (prioritize currently selected curve first, then all other curves including auto-contours & mirrored twins!)
          const orderedCurves = selectedCurveIdRef.current
            ? [
                ...cad.curves.filter((c) => c.id === selectedCurveIdRef.current),
                ...cad.curves.filter((c) => c.id !== selectedCurveIdRef.current),
              ]
            : cad.curves;
          for (let i = 0; i < layout.sectors.length; i++) {
            const sector = layout.sectors[i];
            const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
            for (const curve of orderedCurves) {
              if (curve.coneIndex !== sector.coneIndex) continue;
              for (let nIdx = 0; nIdx < curve.points.length; nIdx++) {
                const pt = curve.points[nIdx];
                const [wx, wy] = mapCadPointToSectorWorld(sector, geom, pt);
                const [sx, sy] = worldToScreen(wx + off.x, wy + off.y);
                if (Math.hypot(mx - sx, my - sy) <= 10) {
                  return { kind: 'node' as const, curve, nodeIdx: nIdx, mirrored: false, sectorIndex: i };
                }
                if (curve.mirror) {
                  const [mwx, mwy] = mapCadPointToSectorWorld(sector, geom, { u: 1 - pt.u, yCm: pt.yCm });
                  const [msx, msy] = worldToScreen(mwx + off.x, mwy + off.y);
                  if (Math.hypot(mx - msx, my - msy) <= 10) {
                    return { kind: 'node' as const, curve, nodeIdx: nIdx, mirrored: true, sectorIndex: i };
                  }
                }
              }
            }
          }

          // 2. Midpoint "+" insert handles on currently selected curve
          if (selectedCurveIdRef.current) {
            const selCurve = cad.curves.find((c) => c.id === selectedCurveIdRef.current);
            if (selCurve && selCurve.points.length >= 2) {
              for (let i = 0; i < layout.sectors.length; i++) {
                const sector = layout.sectors[i];
                if (sector.coneIndex !== selCurve.coneIndex) continue;
                const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
                const segCount = selCurve.closed ? selCurve.points.length : selCurve.points.length - 1;
                for (let s = 0; s < segCount; s++) {
                  const a = selCurve.points[s];
                  const b = selCurve.points[(s + 1) % selCurve.points.length];
                  const mid: LequeCadPoint = { u: (a.u + b.u) / 2, yCm: (a.yCm + b.yCm) / 2 };
                  const [wx, wy] = mapCadPointToSectorWorld(sector, geom, mid);
                  const [sx, sy] = worldToScreen(wx + off.x, wy + off.y);
                  if (Math.hypot(mx - sx, my - sy) <= 9) {
                    return { kind: 'midpoint' as const, curve: selCurve, insertAfterIdx: s, midPt: mid, sectorIndex: i };
                  }
                }
              }
            }
          }

          // 3. Curve body hit-test (including auto-contours & mirrored twins, skipping breakBefore jumps)
          let bestCurve: LequeCadCurve | null = null;
          let bestDistSq = 10 * 10;
          for (let i = 0; i < layout.sectors.length; i++) {
            const sector = layout.sectors[i];
            const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
            for (const curve of cad.curves) {
              if (curve.coneIndex !== sector.coneIndex) continue;
              const versions = curve.mirror ? [false, true] : [false];
              for (const mir of versions) {
                const { runs } = sampleCadCurveRunsInSectorWorld(sector, geom, curve, mir);
                for (const run of runs) {
                  const pts = run.pts;
                  for (let s = 1; s < pts.length; s++) {
                    const [ax, ay] = worldToScreen(pts[s - 1][0] + off.x, pts[s - 1][1] + off.y);
                    const [bx, by] = worldToScreen(pts[s][0] + off.x, pts[s][1] + off.y);
                    const dSq = pointToSegmentDistSq(mx, my, ax, ay, bx, by);
                    if (dSq < bestDistSq) {
                      bestDistSq = dSq;
                      bestCurve = curve;
                    }
                  }
                }
              }
            }
          }
          if (bestCurve) {
            return { kind: 'curve' as const, curve: bestCurve };
          }
          return null;
        };

        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          const rect = canvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
          const prev = viewRef.current;
          const base = Math.max(1e-4, baseZoomRef.current);
          const nextZoom = Math.max(base * 0.25, Math.min(base * 100, prev.zoom * factor));
          const wx = (mx - prev.panX) / prev.zoom;
          const wy = (my - prev.panY) / prev.zoom;
          viewRef.current = {
            zoom: nextZoom,
            panX: mx - wx * nextZoom,
            panY: my - wy * nextZoom,
            initialized: true,
          };
          onZoomPctChangeRef.current?.(Math.round((nextZoom / base) * 100));
          scheduleDraw();
        };

        const onContextMenu = (e: MouseEvent) => {
          if (variant !== 'workspace') return;
          const tool = cadToolRef.current;
          if (tool === 'pan') return;
          e.preventDefault();
          // Right-click while drawing removes last placed point (just like AutoCAD Undo step!)
          if ((tool === 'spline' || tool === 'polyline') && draftRef.current) {
            draftRef.current.points.pop();
            if (draftRef.current.points.length === 0) draftRef.current = null;
            onDraftCountChangeRef.current?.(draftRef.current?.points.length ?? 0);
            scheduleDraw();
            return;
          }
          // Right-click on a node in select mode removes that node
          if (tool === 'select' && cadConfigRef.current) {
            const rect = canvas.getBoundingClientRect();
            const hit = hitTestCad(e.clientX - rect.left, e.clientY - rect.top);
            if (hit && hit.kind === 'node' && hit.curve.points.length > 2) {
              const sec = layout.sectors[hit.sectorIndex];
              const nextCurves = applyDeleteNodeWithMirror(
                sec,
                geom,
                cadConfigRef.current.curves,
                hit.curve.id,
                hit.nodeIdx,
                cadConfigRef.current.mirrorEnabled
              );
              onCadCurvesChangeRef.current?.(nextCurves, true);
              onSelectCurveRef.current?.(nextCurves.some((c) => c.id === hit.curve.id) ? hit.curve.id : null, null);
            }
          }
        };

        const onDoubleClick = (e: MouseEvent) => {
          if (variant !== 'workspace') return;
          const tool = cadToolRef.current;
          if ((tool === 'spline' || tool === 'polyline') && draftRef.current) {
            e.preventDefault();
            // Double-click adds two pointerdowns first; deduplicate final double point if identical
            const pts = draftRef.current.points;
            if (pts.length >= 3) {
              const last = pts[pts.length - 1];
              const prev = pts[pts.length - 2];
              if (Math.abs(last.u - prev.u) < 0.002 && Math.abs(last.yCm - prev.yCm) < 0.3) {
                pts.pop();
              }
            }
            commitDraft(false);
          }
        };

        const onPointerDown = (e: PointerEvent) => {
          const rect = canvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          const tool = variant === 'workspace' ? cadToolRef.current : 'pan';
          const cad = cadConfigRef.current;

          // Pan anytime via middle mouse button, Space+click, or when tool === 'pan'
          if (e.button === 1 || spaceDownRef.current || tool === 'pan' || !cad) {
            dragRef.current = {
              mode: 'pan',
              x: e.clientX,
              y: e.clientY,
              px: viewRef.current.panX,
              py: viewRef.current.panY,
            };
            canvas.setPointerCapture(e.pointerId);
            return;
          }

          if (e.button !== 0) return;

          // DELETE-NODE tool: click ANY single node (point) to remove ONLY that node and connect its neighbors directly!
          if (tool === 'delete-node') {
            const hit = hitTestCad(mx, my);
            if (hit && hit.kind === 'node') {
              const sec = layout.sectors[hit.sectorIndex];
              const nextCurves = applyDeleteNodeWithMirror(
                sec,
                geom,
                cad.curves,
                hit.curve.id,
                hit.nodeIdx,
                cad.mirrorEnabled
              );
              onCadCurvesChangeRef.current?.(nextCurves, true);
              onSelectCurveRef.current?.(nextCurves.some((c) => c.id === hit.curve.id) ? hit.curve.id : null, null);
              return;
            }
            if (hit && hit.kind === 'curve') {
              onSelectCurveRef.current?.(hit.curve.id, null);
              return;
            }
            // Clicking empty space allows panning even in delete-node mode
            dragRef.current = {
              mode: 'pan',
              x: e.clientX,
              y: e.clientY,
              px: viewRef.current.panX,
              py: viewRef.current.panY,
            };
            canvas.setPointerCapture(e.pointerId);
            return;
          }

          // ERASE tool: click any curve (or its mirrored twin) to remove
          if (tool === 'erase') {
            const hit = hitTestCad(mx, my);
            if (hit) {
              const sec = layout.sectors.find(
                (s) => s.coneIndex === hit.curve.coneIndex && s.partIndex === 0
              );
              const twin =
                cad.mirrorEnabled && sec && !hit.curve.mirror
                  ? findSymmetricMirrorCurve(sec, geom, cad.curves, hit.curve.id)
                  : null;
              const nextCurves = cad.curves.filter((c) => c.id !== hit.curve.id && c.id !== twin?.id);
              onCadCurvesChangeRef.current?.(nextCurves, true);
              if (selectedCurveIdRef.current === hit.curve.id || selectedCurveIdRef.current === twin?.id) {
                onSelectCurveRef.current?.(null, null);
              }
            }
            return;
          }

          // SELECT / EDIT NODES tool
          if (tool === 'select') {
            const hit = hitTestCad(mx, my);
            if (hit && (hit.kind === 'handle-in' || hit.kind === 'handle-out')) {
              const sec = layout.sectors[hit.sectorIndex];
              const pair =
                cad.mirrorEnabled && sec && !hit.curve.mirror
                  ? findSymmetricMirrorNode(sec, geom, cad.curves, hit.curve.id, hit.nodeIdx)
                  : null;
              onSelectCurveRef.current?.(hit.curve.id, hit.nodeIdx);
              dragRef.current = {
                mode: hit.kind,
                x: e.clientX,
                y: e.clientY,
                px: 0,
                py: 0,
                curveId: hit.curve.id,
                nodeIdx: hit.nodeIdx,
                mirrorCurveId: pair?.curveId,
                mirrorNodeIdx: pair?.nodeIdx,
                mirrorReversed: pair?.reversedOrder,
                sectorIndex: hit.sectorIndex,
                moved: false,
              };
              canvas.setPointerCapture(e.pointerId);
              return;
            }
            if (hit && hit.kind === 'node') {
              const sec = layout.sectors[hit.sectorIndex];
              const pair =
                cad.mirrorEnabled && sec && !hit.curve.mirror
                  ? findSymmetricMirrorNode(sec, geom, cad.curves, hit.curve.id, hit.nodeIdx)
                  : null;
              onSelectCurveRef.current?.(hit.curve.id, hit.nodeIdx);
              dragRef.current = {
                mode: 'node',
                x: e.clientX,
                y: e.clientY,
                px: 0,
                py: 0,
                curveId: hit.curve.id,
                nodeIdx: hit.nodeIdx,
                mirroredDrag: hit.mirrored,
                mirrorCurveId: pair?.curveId,
                mirrorNodeIdx: pair?.nodeIdx,
                mirrorReversed: pair?.reversedOrder,
                sectorIndex: hit.sectorIndex,
                moved: false,
              };
              canvas.setPointerCapture(e.pointerId);
              return;
            }
            if (hit && hit.kind === 'midpoint') {
              const sec = layout.sectors[hit.sectorIndex];
              const segPair =
                cad.mirrorEnabled && sec && !hit.curve.mirror
                  ? findSymmetricMirrorSegment(sec, geom, cad.curves, hit.curve.id, hit.insertAfterIdx, hit.midPt)
                  : null;
              const mirrorMidPt: LequeCadPoint = { u: 1 - hit.midPt.u, yCm: hit.midPt.yCm };
              let insertedNodeIdx = hit.insertAfterIdx + 1;
              const nextCurves = cad.curves.map((c) => {
                if (c.id === hit.curve.id && segPair && segPair.curveId === hit.curve.id) {
                  const nextPts = c.points.slice();
                  const idxA = hit.insertAfterIdx + 1;
                  const idxB = segPair.insertAfterIdx + 1;
                  if (idxB > idxA) {
                    nextPts.splice(idxB, 0, mirrorMidPt);
                    nextPts.splice(idxA, 0, hit.midPt);
                    insertedNodeIdx = idxA;
                  } else {
                    nextPts.splice(idxA, 0, hit.midPt);
                    nextPts.splice(idxB, 0, mirrorMidPt);
                    insertedNodeIdx = idxA + 1;
                  }
                  return { ...c, fromAuto: false, points: nextPts };
                }
                if (c.id === hit.curve.id) {
                  const nextPts = c.points.slice();
                  nextPts.splice(hit.insertAfterIdx + 1, 0, hit.midPt);
                  return { ...c, fromAuto: false, points: nextPts };
                }
                if (segPair && c.id === segPair.curveId) {
                  const nextPts = c.points.slice();
                  nextPts.splice(segPair.insertAfterIdx + 1, 0, mirrorMidPt);
                  return { ...c, fromAuto: false, points: nextPts };
                }
                return c;
              });
              onCadCurvesChangeRef.current?.(nextCurves, true);
              onSelectCurveRef.current?.(hit.curve.id, insertedNodeIdx);
              return;
            }
            if (hit && hit.kind === 'curve') {
              onSelectCurveRef.current?.(hit.curve.id, null);
              return;
            }
            // Clicked empty space -> deselect and allow pan drag
            onSelectCurveRef.current?.(null, null);
            dragRef.current = {
              mode: 'pan',
              x: e.clientX,
              y: e.clientY,
              px: viewRef.current.panX,
              py: viewRef.current.panY,
            };
            canvas.setPointerCapture(e.pointerId);
            return;
          }

          // SPLINE / POLYLINE drawing tool (AutoCAD click-by-click!)
          if (tool === 'spline' || tool === 'polyline') {
            const [wx, wy] = screenToWorld(mx, my);
            const found = draftRef.current
              ? {
                  sector: layout.sectors[draftRef.current.sectorIndex],
                  off: layout.gridOffsets[draftRef.current.sectorIndex] ?? { x: 0, y: 0 },
                  index: draftRef.current.sectorIndex,
                }
              : findSectorAtWorldPoint(layout, wx, wy);
            if (!found || !found.sector) return;

            const secBleed = computeSectorBleed(found.sector, totalConesInLayout, cad);
            const rawPt = unmapSectorWorldToCadPoint(
              found.sector,
              geom,
              wx - found.off.x,
              wy - found.off.y,
              secBleed
            );
            const snapTolCm = Math.max(0.08, 12 / Math.max(0.05, viewRef.current.zoom));
            const mateTargets = buildMateTargets(found.sector, rawPt, cad);
            const { pt, snappedToCurve } = snapCadPoint(
              found.sector,
              geom,
              rawPt,
              cad.curves,
              cad.snapEnabled,
              snapTolCm,
              secBleed,
              mateTargets
            );

            if (!draftRef.current) {
              draftRef.current = {
                coneIndex: found.sector.coneIndex,
                sectorIndex: found.index,
                points: [{ u: pt.u, yCm: pt.yCm }],
              };
              pendingJumpRef.current = false;
              onPendingJumpChangeRef.current?.(false);
              onDraftTouchCurveRef.current?.(false);
              onDraftCountChangeRef.current?.(1);
              scheduleDraw();
              return;
            }

            // Clicking back on the yellow first point closes the contour cleanly!
            if (draftRef.current.points.length >= 3 && !pendingJumpRef.current) {
              const first = draftRef.current.points[0];
              const [fx, fy] = mapCadPointToSectorWorld(found.sector, geom, first);
              const [fsx, fsy] = worldToScreen(fx + found.off.x, fy + found.off.y);
              if (Math.hypot(mx - fsx, my - fsy) <= 12) {
                commitDraft(true);
                return;
              }
            }

            const isJumpExit = pendingJumpRef.current;
            draftRef.current.points.push({
              u: pt.u,
              yCm: pt.yCm,
              breakBefore: isJumpExit ? true : undefined,
            });
            pendingJumpRef.current = false;
            onPendingJumpChangeRef.current?.(false);
            onDraftTouchCurveRef.current?.(!isJumpExit && snappedToCurve);
            onDraftCountChangeRef.current?.(draftRef.current.points.length);

            // In Curva (Caneta / Bézier) mode: holding the button and dragging bends ONLY the segment
            // strictly between the previous point and this new anchored point (never on a jump exit!)
            if (tool === 'spline' && !isJumpExit && draftRef.current.points.length >= 2) {
              const prevPt = draftRef.current.points[draftRef.current.points.length - 2];
              const prevHasOut =
                Math.abs(prevPt?.outDu ?? 0) > 1e-6 || Math.abs(prevPt?.outDy ?? 0) > 1e-6;
              dragRef.current = {
                mode: 'draft-handle',
                x: e.clientX,
                y: e.clientY,
                px: 0,
                py: 0,
                sectorIndex: found.index,
                moved: false,
                prevLockedOut: prevHasOut,
              };
              canvas.setPointerCapture(e.pointerId);
            }
            scheduleDraw();
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          const rect = canvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;

          if (dragRef.current.mode === 'pan') {
            viewRef.current = {
              ...viewRef.current,
              panX: dragRef.current.px + (e.clientX - dragRef.current.x),
              panY: dragRef.current.py + (e.clientY - dragRef.current.y),
            };
            scheduleDraw();
            return;
          }

          // Click-and-hold Bézier curve sculpting strictly between previous anchor & current anchor!
          if (dragRef.current.mode === 'draft-handle' && draftRef.current && draftRef.current.points.length >= 2) {
            const dragPx = Math.hypot(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y);
            if (dragPx < 4) return;
            const sIdx = draftRef.current.sectorIndex;
            const sector = layout.sectors[sIdx];
            const off = layout.gridOffsets[sIdx] ?? { x: 0, y: 0 };
            if (!sector) return;
            const [wx, wy] = screenToWorld(mx, my);
            const dragPt = unmapSectorWorldToCadPoint(sector, geom, wx - off.x, wy - off.y);
            const curAnchor = draftRef.current.points[draftRef.current.points.length - 1];
            const prevAnchor = draftRef.current.points[draftRef.current.points.length - 2];

            // Pull the curve's incoming handle toward where the user pulls,
            // so the curve ALWAYS starts at prevAnchor and ALWAYS ends EXACTLY at curAnchor!
            const du = dragPt.u - curAnchor.u;
            const dy = dragPt.yCm - curAnchor.yCm;
            curAnchor.inDu = du;
            curAnchor.inDy = dy;
            if (!dragRef.current.prevLockedOut) {
              prevAnchor.outDu = (curAnchor.u - prevAnchor.u) * 0.35 + du * 0.45;
              prevAnchor.outDy = (curAnchor.yCm - prevAnchor.yCm) * 0.35 + dy * 0.45;
            }
            // Keep curAnchor.out = 0 so the NEXT segment starts clean from curAnchor without tangling!
            curAnchor.outDu = 0;
            curAnchor.outDy = 0;
            dragRef.current.moved = true;
            scheduleDraw();
            return;
          }

          if ((dragRef.current.mode === 'handle-in' || dragRef.current.mode === 'handle-out') && cadConfigRef.current) {
            const cad = cadConfigRef.current;
            const sIdx = dragRef.current.sectorIndex ?? 0;
            const sector = layout.sectors[sIdx];
            const off = layout.gridOffsets[sIdx] ?? { x: 0, y: 0 };
            if (!sector) return;
            const [wx, wy] = screenToWorld(mx, my);
            const dragPt = unmapSectorWorldToCadPoint(sector, geom, wx - off.x, wy - off.y);
            dragRef.current.moved = true;
            const isIn = dragRef.current.mode === 'handle-in';
            const mirrorCId = cad.mirrorEnabled ? dragRef.current.mirrorCurveId : undefined;
            const mirrorNIdx = cad.mirrorEnabled ? dragRef.current.mirrorNodeIdx : undefined;
            const mirrorRev = Boolean(dragRef.current.mirrorReversed);
            const srcCurve = cad.curves.find((c) => c.id === dragRef.current.curveId);
            const srcAnchor = srcCurve?.points[dragRef.current.nodeIdx ?? -1];
            const du = srcAnchor ? dragPt.u - srcAnchor.u : 0;
            const dy = srcAnchor ? dragPt.yCm - srcAnchor.yCm : 0;
            const nextCurves = cad.curves.map((c) => {
              const isSrc = c.id === dragRef.current.curveId;
              const isMir = Boolean(mirrorCId && c.id === mirrorCId);
              if (!isSrc && !isMir) return c;
              const nextPts = c.points.slice();
              if (isSrc) {
                const idx = dragRef.current.nodeIdx ?? -1;
                if (idx >= 0 && idx < nextPts.length) {
                  const a = nextPts[idx];
                  nextPts[idx] = isIn ? { ...a, inDu: du, inDy: dy } : { ...a, outDu: du, outDy: dy };
                }
              }
              if (isMir && mirrorNIdx != null && mirrorNIdx >= 0 && mirrorNIdx < nextPts.length) {
                const m = nextPts[mirrorNIdx];
                const mirrorIsIn = mirrorRev ? !isIn : isIn;
                nextPts[mirrorNIdx] = mirrorIsIn
                  ? { ...m, inDu: -du, inDy: dy }
                  : { ...m, outDu: -du, outDy: dy };
              }
              return { ...c, fromAuto: false, points: nextPts };
            });
            onCadCurvesChangeRef.current?.(nextCurves, false);
            return;
          }

          if (dragRef.current.mode === 'node' && cadConfigRef.current) {
            const cad = cadConfigRef.current;
            const sIdx = dragRef.current.sectorIndex ?? 0;
            const sector = layout.sectors[sIdx];
            const off = layout.gridOffsets[sIdx] ?? { x: 0, y: 0 };
            if (!sector) return;
            const [wx, wy] = screenToWorld(mx, my);
            const secBleed = computeSectorBleed(sector, totalConesInLayout, cad);
            const rawPt = unmapSectorWorldToCadPoint(sector, geom, wx - off.x, wy - off.y, secBleed);
            const snapTolCm = Math.max(0.06, 10 / Math.max(0.05, viewRef.current.zoom));
            const mirrorCId = cad.mirrorEnabled ? dragRef.current.mirrorCurveId : undefined;
            const mirrorNIdx = cad.mirrorEnabled ? dragRef.current.mirrorNodeIdx : undefined;
            const mirrorRev = Boolean(dragRef.current.mirrorReversed);
            const otherCurves = cad.curves.filter(
              (c) => c.id !== dragRef.current.curveId && c.id !== mirrorCId
            );
            const mateTargets = buildMateTargets(sector, rawPt, cad);
            const { pt: snapped } = snapCadPoint(
              sector,
              geom,
              rawPt,
              otherCurves,
              cad.snapEnabled,
              snapTolCm,
              secBleed,
              mateTargets
            );
            const finalPt: LequeCadPoint = dragRef.current.mirroredDrag
              ? { u: 1 - snapped.u, yCm: snapped.yCm }
              : snapped;

            dragRef.current.moved = true;
            const srcCurveForNode = cad.curves.find((c) => c.id === dragRef.current.curveId);
            const srcPrevPt =
              srcCurveForNode && dragRef.current.nodeIdx != null
                ? srcCurveForNode.points[dragRef.current.nodeIdx]
                : undefined;
            const updatedSrcPt: LequeCadPoint = srcPrevPt
              ? { ...srcPrevPt, u: finalPt.u, yCm: finalPt.yCm }
              : finalPt;
            const mirroredPt = mirrorCId ? buildMirroredNodePoint(updatedSrcPt, mirrorRev) : null;
            const nextCurves = cad.curves.map((c) => {
              const isSrc = c.id === dragRef.current.curveId;
              const isMir = Boolean(mirrorCId && c.id === mirrorCId);
              if (!isSrc && !isMir) return c;
              const nextPts = c.points.slice();
              if (isSrc && dragRef.current.nodeIdx != null && dragRef.current.nodeIdx < nextPts.length) {
                nextPts[dragRef.current.nodeIdx] = updatedSrcPt;
              }
              if (isMir && mirroredPt && mirrorNIdx != null && mirrorNIdx < nextPts.length) {
                const prevM = nextPts[mirrorNIdx];
                nextPts[mirrorNIdx] = {
                  ...prevM,
                  u: mirroredPt.u,
                  yCm: mirroredPt.yCm,
                  ...(mirroredPt.inDu !== undefined ? { inDu: mirroredPt.inDu, inDy: mirroredPt.inDy } : {}),
                  ...(mirroredPt.outDu !== undefined ? { outDu: mirroredPt.outDu, outDy: mirroredPt.outDy } : {}),
                };
              }
              return { ...c, fromAuto: false, points: nextPts };
            });
            onCadCurvesChangeRef.current?.(nextCurves, false);
            return;
          }

          // Live hover tracking for AutoCAD Spline/Polyline rubber-band & snap crosshair
          if (
            variant === 'workspace' &&
            cadConfigRef.current &&
            (cadToolRef.current === 'spline' || cadToolRef.current === 'polyline')
          ) {
            const [wx, wy] = screenToWorld(mx, my);
            const found = draftRef.current
              ? {
                  sector: layout.sectors[draftRef.current.sectorIndex],
                  off: layout.gridOffsets[draftRef.current.sectorIndex] ?? { x: 0, y: 0 },
                  index: draftRef.current.sectorIndex,
                }
              : findSectorAtWorldPoint(layout, wx, wy);
            if (found && found.sector) {
              const secBleed = computeSectorBleed(found.sector, totalConesInLayout, cadConfigRef.current);
              const rawPt = unmapSectorWorldToCadPoint(
                found.sector,
                geom,
                wx - found.off.x,
                wy - found.off.y,
                secBleed
              );
              const snapTolCm = Math.max(0.08, 12 / Math.max(0.05, viewRef.current.zoom));
              const mateTargets = buildMateTargets(found.sector, rawPt, cadConfigRef.current);
              const { pt, snapTag } = snapCadPoint(
                found.sector,
                geom,
                rawPt,
                cadConfigRef.current.curves,
                cadConfigRef.current.snapEnabled,
                snapTolCm,
                secBleed,
                mateTargets
              );
              hoverRef.current = { mx, my, sectorIndex: found.index, pt, snapTag };
            } else {
              hoverRef.current = null;
            }
            scheduleDraw();
          } else if (hoverRef.current) {
            hoverRef.current = null;
            scheduleDraw();
          }
        };

        const onPointerUp = (e: PointerEvent) => {
          if (
            (dragRef.current.mode === 'node' ||
              dragRef.current.mode === 'handle-in' ||
              dragRef.current.mode === 'handle-out') &&
            dragRef.current.moved &&
            cadConfigRef.current
          ) {
            onCadCurvesChangeRef.current?.(cadConfigRef.current.curves, true);
          }
          dragRef.current.mode = 'none';
          if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
          }
        };

        canvas.addEventListener('wheel', onWheel, { passive: false });
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
        canvas.addEventListener('contextmenu', onContextMenu);
        canvas.addEventListener('dblclick', onDoubleClick);

        return () => {
          ro.disconnect();
          canvas.removeEventListener('wheel', onWheel);
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerup', onPointerUp);
          canvas.removeEventListener('pointercancel', onPointerUp);
          canvas.removeEventListener('contextmenu', onContextMenu);
          canvas.removeEventListener('dblclick', onDoubleClick);
          if (rafRef.current) {
            window.cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
          }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [layout, sheetPlan, real1to1Plan, variant, smooth, taq, geom]);

      const cursorCss =
        variant !== 'workspace' || cadTool === 'pan'
          ? 'grab'
          : cadTool === 'spline' || cadTool === 'polyline'
            ? 'crosshair'
            : cadTool === 'erase' || cadTool === 'delete-node'
              ? 'pointer'
              : 'default';

      return (
        <canvas
          ref={canvasRef}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            cursor: cursorCss,
            touchAction: 'none',
          }}
        />
      );
    }
  )
);

function drawFanSector(
  ctx: CanvasRenderingContext2D,
  sector: LequeLayout['sectors'][number],
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  smooth: boolean,
  mapScreen: (px: number, py: number) => [number, number],
  isPrint: boolean
) {
  const steps = 10;

  if (!smooth) {
    ctx.beginPath();
    ctx.strokeStyle = isPrint ? '#334155' : '#9d8ab8';
    ctx.lineWidth = isPrint ? 0.65 : 0.75;
    for (let g = 0; g < sector.goresInSector; g++) {
      for (let rIdx = 1; rIdx < taq.rows.length; rIdx++) {
        const r = taq.rows[rIdx];
        if (r.a <= sector.yStart + 1e-3 || r.a >= sector.yEnd - 1e-3) continue;
        const hw = halfNetAt(geom, r.a);
        const [x0, y0] = mapScreen(...sector.mapPoint(g, r.a, -hw));
        const [x1, y1] = mapScreen(...sector.mapPoint(g, r.a, hw));
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = isPrint ? '#334155' : '#94a3b8';
    ctx.lineWidth = isPrint ? 0.65 : 0.7;
    for (let g = 0; g < sector.goresInSector; g++) {
      for (let rIdx = 0; rIdx < taq.rows.length; rIdx++) {
        const r = taq.rows[rIdx];
        if (r.b <= sector.yStart + 1e-4 || r.a >= sector.yEnd - 1e-4) continue;
        const ra = Math.max(sector.yStart, r.a);
        const rb = Math.min(sector.yEnd, r.b);
        const hwA = halfNetAt(geom, ra);
        const hwB = halfNetAt(geom, rb);
        for (let c = 1; c < r.cols; c++) {
          const frac = -1 + (2 * c) / r.cols;
          const [x0, y0] = mapScreen(...sector.mapPoint(g, ra, frac * hwA));
          const [x1, y1] = mapScreen(...sector.mapPoint(g, rb, frac * hwB));
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
      }
    }
    ctx.stroke();

    if (taq.triangular) {
      ctx.beginPath();
      ctx.strokeStyle = isPrint ? '#334155' : '#94a3b8';
      ctx.lineWidth = isPrint ? 0.6 : 0.65;
      for (let g = 0; g < sector.goresInSector; g++) {
        for (let rIdx = 0; rIdx < taq.rows.length; rIdx++) {
          const r = taq.rows[rIdx];
          if (r.b <= sector.yStart + 1e-4 || r.a >= sector.yEnd - 1e-4) continue;
          const ra = Math.max(sector.yStart, r.a);
          const rb = Math.min(sector.yEnd, r.b);
          const hwA = halfNetAt(geom, ra);
          const hwB = halfNetAt(geom, rb);
          for (let c = 0; c < r.cols; c++) {
            const f0 = -1 + (2 * c) / r.cols;
            const f1 = -1 + (2 * (c + 1)) / r.cols;
            const bl = mapScreen(...sector.mapPoint(g, ra, f0 * hwA));
            const br = mapScreen(...sector.mapPoint(g, ra, f1 * hwA));
            const tr = mapScreen(...sector.mapPoint(g, rb, f1 * hwB));
            const tl = mapScreen(...sector.mapPoint(g, rb, f0 * hwB));
            const segs = buildCellPatternSegments(taq.trianglePattern, bl, br, tr, tl, rIdx, c, taq.patternOptions);
            for (const seg of segs) {
              ctx.moveTo(seg.x0, seg.y0);
              ctx.lineTo(seg.x1, seg.y1);
            }
          }
        }
      }
      ctx.stroke();
    }

    if (!isPrint && taq.modules.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.15;
      for (let g = 0; g < sector.goresInSector; g++) {
        for (let m = 1; m < taq.modules.length; m++) {
          const my = taq.modules[m].a;
          if (my <= sector.yStart + 1e-3 || my >= sector.yEnd - 1e-3) continue;
          const hw = halfNetAt(geom, my);
          const [x0, y0] = mapScreen(...sector.mapPoint(g, my, -hw));
          const [x1, y1] = mapScreen(...sector.mapPoint(g, my, hw));
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
      }
      ctx.stroke();
    }
  }

  // Gore outer contours
  ctx.beginPath();
  ctx.strokeStyle = isPrint ? '#000000' : '#c084fc';
  ctx.lineWidth = isPrint ? 1.05 : 1.05;
  for (let g = 0; g < sector.goresInSector; g++) {
    for (const side of [-1, 1]) {
      for (let s = 0; s <= steps; s++) {
        const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / steps;
        const [px, py] = mapScreen(...sector.mapPoint(g, gy, side * halfNetAt(geom, gy)));
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    }
    const hwS = halfNetAt(geom, sector.yStart);
    const hwE = halfNetAt(geom, sector.yEnd);
    const [sLx, sLy] = mapScreen(...sector.mapPoint(g, sector.yStart, -hwS));
    const [sRx, sRy] = mapScreen(...sector.mapPoint(g, sector.yStart, hwS));
    const [eLx, eLy] = mapScreen(...sector.mapPoint(g, sector.yEnd, -hwE));
    const [eRx, eRy] = mapScreen(...sector.mapPoint(g, sector.yEnd, hwE));
    ctx.moveTo(sLx, sLy);
    ctx.lineTo(sRx, sRy);
    ctx.moveTo(eLx, eLy);
    ctx.lineTo(eRx, eRy);
  }
  ctx.stroke();
}
