import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import {
  buildCellPatternSegments,
  type GomoGeometry,
  type TaqueamentoResult,
} from '../lib/gomoWizardEngine';
import {
  drawWarpedArtworkInFanGore,
  drawWarpedArtworkInUprightGore,
  type LequeArtworkConfig,
  type LequeLayout,
  type LequeReal1to1Plan,
  type LequeSheetPlan,
} from '../lib/lequeEngine';

export interface LequeCanvasHandle {
  fit: () => void;
  zoomBy: (factor: number) => void;
  setZoomPct: (pct: number) => void;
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
}

function halfNetAt(geom: GomoGeometry, y: number): number {
  return Math.max(0, geom.halfWidthAt(y) - geom.bainhaLateralCm / 2);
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
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const viewRef = useRef({ zoom: 1, panX: 0, panY: 0, initialized: false });
    const baseZoomRef = useRef<number>(1);
    const onZoomPctChangeRef = useRef(onZoomPctChange);
    onZoomPctChangeRef.current = onZoomPctChange;
    const dragRef = useRef<{ active: boolean; x: number; y: number; px: number; py: number }>({
      active: false,
      x: 0,
      y: 0,
      px: 0,
      py: 0,
    });
    const wmImgRef = useRef<HTMLImageElement | null>(null);
    const artworkImgRef = useRef<HTMLImageElement | null>(null);
    const coneImgsRef = useRef<Record<number, HTMLImageElement>>({});
    const rafRef = useRef<number>(0);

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
        draw();
        return;
      }
      let cancelled = false;
      const nextMap: Record<number, HTMLImageElement> = {};
      const entries = Object.entries(slices).filter(([, v]) => Boolean(v?.src));
      if (entries.length === 0) {
        coneImgsRef.current = {};
        draw();
        return;
      }
      let loaded = 0;
      for (const [k, sl] of entries) {
        const idx = Number(k);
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
            draw();
          }
        };
        img.onerror = () => {
          if (cancelled) return;
          loaded++;
          if (loaded === entries.length) {
            coneImgsRef.current = nextMap;
            draw();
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
        draw();
        return;
      }
      let cancelled = false;
      const img = new Image();
      if (!artwork.src.startsWith('data:') && !artwork.src.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (cancelled) return;
        artworkImgRef.current = img;
        draw();
      };
      img.src = artwork.src;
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
        draw();
        return;
      }
      const src = watermarkUrl.trim();
      const img = new Image();
      if (!src.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        wmImgRef.current = img;
        draw();
      };
      img.src = src;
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
      const pad = 24;
      const scale = Math.min((cw - pad * 2) / Math.max(1, wb.width), (ch - pad * 2) / Math.max(1, wb.height));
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

      if (variant === 'real1to1' && real1to1Plan) {
        // White plotter roll sheet with ALL N gomos separated cleanly at 1:1 real scale!
        const x0 = sx(0);
        const y0 = sy(0);
        const pw = real1to1Plan.rollWidthCm * zoom;
        const ph = real1to1Plan.totalLengthCm * zoom;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x0, y0, pw, ph);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x0, y0, pw, ph);

        // Dashed printable margin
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

        // Header cleanly above printable margin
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

          // Warped artwork slice inside this gore (exact 1:1!)
          if (artwork && (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)) {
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
          }

          // Watermark centered in gore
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

          // Taco lines inside gore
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

          // Lateral seam
          if (geom.bainhaLateralCm > 0) {
            ctx.beginPath();
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 0.75;
            for (let s = 0; s <= steps; s++) {
              const gy = (geom.lengthCm * s) / steps;
              const px = sx(pl.xCenterCm - geom.halfWidthAt(gy) + geom.bainhaLateralCm);
              const py = mapY(gy);
              if (s === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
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

          // Gore number cleanly underneath each separated gomo
          const lblSize = Math.max(8, Math.min(12, zoom * 1.1));
          ctx.fillStyle = '#0f172a';
          ctx.font = `700 ${lblSize}px Segoe UI, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(pl.label, sx(pl.xCenterCm), mapY(0) + lblSize + 2);
          ctx.textAlign = 'left';
        }
      } else if (variant === 'print' && sheetPlan) {
        // White paper sheet (A0..A4 / Custom)
        const x0 = sx(0);
        const y0 = sy(0);
        const pw = sheetPlan.paperWcm * zoom;
        const ph = sheetPlan.paperHcm * zoom;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x0, y0, pw, ph);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x0, y0, pw, ph);

        // Dashed printable margin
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

        // Watermark in center of sheet
        if (wmImgRef.current) {
          const wmW = Math.min(pw, ph) * 0.34;
          ctx.save();
          ctx.globalAlpha = 0.1;
          ctx.filter = 'grayscale(100%)';
          ctx.drawImage(wmImgRef.current, x0 + (pw - wmW) / 2, y0 + (ph - wmW) / 2, wmW, wmW);
          ctx.restore();
        }

        // Header text cleanly above printable area
        const headerFont = Math.max(9, Math.min(13, sheetPlan.headerCm * zoom * 0.42));
        ctx.fillStyle = '#334155';
        ctx.font = `700 ${headerFont}px Segoe UI, sans-serif`;
        ctx.fillText(
          `${projectName} · Leque (${smooth ? 'Liso' : 'Taqueado'}) · ${geom.gomos} gomos · Folha ${sheetPlan.paperWcm.toFixed(1)} × ${sheetPlan.paperHcm.toFixed(1)} cm · Escala ${(sheetPlan.effectiveScale * 100).toFixed(1)}%`,
          sx(sheetPlan.marginCm),
          sy(sheetPlan.marginCm + sheetPlan.headerCm * 0.62)
        );

        // Render each placed fan sector
        for (const pl of sheetPlan.placements) {
          const { sector, xCm, yCm, scale } = pl;
          const mapScreen = (px: number, py: number): [number, number] => [
            sx(xCm + (px - sector.bbox.minX) * scale),
            sy(yCm + (py - sector.bbox.minY) * scale),
          ];
          if (artwork && (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)) {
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
                coneImgsRef.current
              );
            }
          }
          drawFanSector(ctx, sector, geom, taq, smooth, mapScreen, true);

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
      } else {
        // Dark workspace mode — upright 2D grid (Bico TOP -> Bojo MIDDLE -> Boca BOTTOM, Partes side-by-side!)
        for (let i = 0; i < layout.sectors.length; i++) {
          const sector = layout.sectors[i];
          const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
          const mapScreen = (px: number, py: number): [number, number] => [sx(px + off.x), sy(py + off.y)];
          if (artwork && (artworkImgRef.current || Object.keys(coneImgsRef.current).length > 0)) {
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
                coneImgsRef.current
              );
            }
          }
          drawFanSector(ctx, sector, geom, taq, smooth, mapScreen, false);
        }
      }
    };

    const scheduleDraw = () => {
      if (rafRef.current) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = 0;
        draw();
      });
    };

    const applyZoomAroundCenter = (nextZoomRaw: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mx = rect.width / 2;
      const my = rect.height / 2;
      const prev = viewRef.current;
      const base = Math.max(1e-4, baseZoomRef.current);
      const nextZoom = Math.max(base * 0.25, Math.min(base * 12, nextZoomRaw));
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
        const clamped = Math.max(25, Math.min(1200, pct));
        applyZoomAroundCenter(baseZoomRef.current * (clamped / 100));
      },
    }));

    useEffect(() => {
      fitView();
      scheduleDraw();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [layout, sheetPlan, real1to1Plan, variant]);

    useEffect(() => {
      scheduleDraw();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [smooth, taq, artwork]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ro = new ResizeObserver(() => {
        scheduleDraw();
      });
      ro.observe(canvas);

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        const prev = viewRef.current;
        const base = Math.max(1e-4, baseZoomRef.current);
        const nextZoom = Math.max(base * 0.25, Math.min(base * 12, prev.zoom * factor));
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

      const onPointerDown = (e: PointerEvent) => {
        dragRef.current = {
          active: true,
          x: e.clientX,
          y: e.clientY,
          px: viewRef.current.panX,
          py: viewRef.current.panY,
        };
        canvas.setPointerCapture(e.pointerId);
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!dragRef.current.active) return;
        viewRef.current = {
          ...viewRef.current,
          panX: dragRef.current.px + (e.clientX - dragRef.current.x),
          panY: dragRef.current.py + (e.clientY - dragRef.current.y),
        };
        scheduleDraw();
      };

      const onPointerUp = (e: PointerEvent) => {
        dragRef.current.active = false;
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      };

      canvas.addEventListener('wheel', onWheel, { passive: false });
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerUp);

      return () => {
        ro.disconnect();
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        if (rafRef.current) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [layout, sheetPlan, real1to1Plan, variant, smooth, taq]);

    return (
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          cursor: 'grab',
          touchAction: 'none',
        }}
      />
    );
  })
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
    // Horizontal rows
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

    // Vertical columns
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
