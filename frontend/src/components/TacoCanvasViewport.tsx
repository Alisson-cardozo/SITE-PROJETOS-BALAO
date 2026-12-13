import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  buildCellPatternSegments,
  clipSegmentToConvexQuad,
  type FreeModuleDef,
  type GomoGeometry,
  type TacoMethod,
  type TaqueamentoResult,
} from '../lib/gomoWizardEngine';

export interface TacoCanvasViewportHandle {
  reset: () => void;
  zoomBy: (factor: number) => void;
}

interface TacoCanvasViewportProps {
  geom: GomoGeometry;
  taq: TaqueamentoResult;
  bainhaTacoCm: number;
  tipBlankCm: number;
  smooth: boolean;
  method?: TacoMethod;
  freeModules?: FreeModuleDef[];
  onFreeModuleChange?: (id: string, patch: Partial<FreeModuleDef>) => void;
  onFreeModuleRemove?: (id: string) => void;
  onFreeModuleAdd?: () => void;
  editingModules?: boolean;
  readOnly?: boolean;
  moduleOverrides?: Record<number, number>;
  onModuleOverrideChange?: (modId: number, cols: number | null) => void;
  moduleCutsOverrides?: Record<number, number>;
  onModuleBoundaryChange?: (boundaryIdx: number, newY: number | null) => void;
}

interface ViewMetrics {
  w: number;
  h: number;
  scale: number;
  cx: number;
  cy: number;
}

type CameraBox = [number, number, number, number]; // [x, y, w, h] in cm (y goes negative upward)

/**
 * High-FPS HTML5 Canvas viewport for the Taqueamento step.
 * Renders thousands of taco + double-seam segments in ~1ms with silky-smooth
 * cursor-anchored mouse-wheel zoom and drag-pan.
 */
export const TacoCanvasViewport = forwardRef<TacoCanvasViewportHandle, TacoCanvasViewportProps>(
  function TacoCanvasViewport(
    {
      geom,
      taq,
      bainhaTacoCm,
      tipBlankCm,
      smooth,
      method = 'progressive',
      freeModules,
      onFreeModuleChange,
      onFreeModuleRemove,
      onFreeModuleAdd,
      editingModules = false,
      readOnly = false,
      moduleOverrides,
      onModuleOverrideChange,
      moduleCutsOverrides,
      onModuleBoundaryChange,
    },
    ref
  ) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [dragging, setDragging] = useState(false);
    const [selectedModId, setSelectedModId] = useState<number | null>(null);
    const [overlayMetrics, setOverlayMetrics] = useState<ViewMetrics | null>(null);
    const showOverlays =
      !smooth &&
      !readOnly &&
      (method === 'free' || editingModules || taq.modules.length > 0);

    const getBaseBox = useCallback((): CameraBox => {
      const padX = Math.max(18, geom.maxHalfWithSeamCm * 0.9);
      const padY = Math.max(24, geom.lengthCm * 0.05);
      const w = geom.maxHalfWithSeamCm * 2 + padX * 2;
      const h = geom.lengthCm + padY * 2;
      return [-w / 2, -geom.lengthCm - padY, w, h];
    }, [geom.maxHalfWithSeamCm, geom.lengthCm]);

    const boxRef = useRef<CameraBox>(getBaseBox());
    const rafRef = useRef<number>(0);

    // Keep latest props in refs for zero-overhead RAF drawing
    const propsRef = useRef({
      geom,
      taq,
      bainhaTacoCm,
      tipBlankCm,
      smooth,
      method,
      showOverlays,
      selectedModId,
    });
    propsRef.current = {
      geom,
      taq,
      bainhaTacoCm,
      tipBlankCm,
      smooth,
      method,
      showOverlays,
      selectedModId,
    };

    const getMetrics = useCallback(() => {
      const host = hostRef.current;
      if (!host) return null;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w <= 0 || h <= 0) return null;
      const [bx, by, bw, bh] = boxRef.current;
      const scale = Math.min(w / bw, h / bh);
      return {
        w,
        h,
        scale,
        cx: bx + bw / 2,
        cy: by + bh / 2,
      };
    }, []);

    const draw = useCallback(() => {
      const canvas = canvasRef.current;
      const m = getMetrics();
      if (!canvas || !m) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(m.w * dpr);
      const targetH = Math.round(m.h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const {
        geom: g,
        taq: t,
        bainhaTacoCm: seamTaco,
        tipBlankCm: blankCm,
        smooth: isSmooth,
        method: curMethod,
        showOverlays: hasOverlays,
        selectedModId: activeModId,
      } = propsRef.current;

      if (hasOverlays) {
        setOverlayMetrics((prev) =>
          prev &&
          prev.w === m.w &&
          prev.h === m.h &&
          Math.abs(prev.scale - m.scale) < 1e-4 &&
          Math.abs(prev.cx - m.cx) < 1e-4 &&
          Math.abs(prev.cy - m.cy) < 1e-4
            ? prev
            : m
        );
      }

      // Clear dark background
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#0d121a';
      ctx.fillRect(0, 0, targetW, targetH);

      // World transform (1 unit = 1 cm)
      const worldScale = m.scale * dpr;
      const tx = (m.w / 2 - m.cx * m.scale) * dpr;
      const ty = (m.h / 2 - m.cy * m.scale) * dpr;
      ctx.setTransform(worldScale, 0, 0, worldScale, tx, ty);

      // Visible world Y bounds for fast culling (note: gomo Y is negated in world coords)
      const visTopY = m.cy - m.h / 2 / m.scale; // most negative (toward tip)
      const visBotY = m.cy + m.h / 2 / m.scale; // least negative (toward mouth)

      const px = 1 / worldScale; // 1 device pixel in cm

      // Helper: net taco body runs from left inner lateral seam to right outer contour
      const xLeftAt = (y: number) => Math.min(g.halfWidthAt(y), -g.halfWidthAt(y) + g.bainhaLateralCm);
      const xRightAt = (y: number) => g.halfWidthAt(y);

      // 1. Subtle fill + purple outer gomo contour + left lateral seam line
      const pts = g.stations;
      if (pts.length >= 2) {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const x = -pts[i].halfWithSeamCm;
          const y = -pts[i].y;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = pts.length - 1; i >= 0; i--) {
          ctx.lineTo(pts[i].halfWithSeamCm, -pts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(199, 125, 255, 0.045)';
        ctx.fill();
        ctx.strokeStyle = '#c77dff';
        ctx.lineWidth = 1.6 * px;
        ctx.stroke();

        // Lateral seam inner line (left edge only, exact bainhaLateralCm width)
        if (g.bainhaLateralCm > 0) {
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const x = Math.min(pts[i].halfWithSeamCm, -pts[i].halfWithSeamCm + g.bainhaLateralCm);
            const y = -pts[i].y;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = 'rgba(199, 125, 255, 0.85)';
          ctx.lineWidth = 1.25 * px;
          ctx.stroke();
        }
      }

      // 1b. Highlight clicked/selected module band
      if (!isSmooth && activeModId != null) {
        const selMod = t.modules.find((mod) => mod.id === activeModId);
        if (selMod) {
          const steps = 16;
          ctx.beginPath();
          for (let s = 0; s <= steps; s++) {
            const yy = selMod.a + ((selMod.b - selMod.a) * s) / steps;
            const xx = xLeftAt(yy);
            if (s === 0) ctx.moveTo(xx, -yy);
            else ctx.lineTo(xx, -yy);
          }
          for (let s = steps; s >= 0; s--) {
            const yy = selMod.a + ((selMod.b - selMod.a) * s) / steps;
            ctx.lineTo(xRightAt(yy), -yy);
          }
          ctx.closePath();
          ctx.fillStyle = 'rgba(45, 212, 191, 0.14)';
          ctx.fill();
        }
      }

      // 2. Taco grid (2-line seams spaced by bainhaTacoCm, NO 3rd center line)
      if (!isSmooth && t.rows.length > 0) {
        const halfSeam = seamTaco / 2;
        const showDouble = halfSeam > 0.02 && halfSeam * m.scale >= 0.7;

        // Track module boundary Ys (rounded to 0.01 cm) so they render in green instead of lilac
        const modCutKeys = new Set<number>();
        if (t.modules.length > 1) {
          for (let i = 0; i < t.modules.length - 1; i++) {
            modCutKeys.add(Math.round(t.modules[i].b * 100));
          }
        }
        const isModCut = (y: number) => modCutKeys.has(Math.round(y * 100));

        // Horizontal row seams (2 parallel lines spaced by bainhaTacoCm, NO 3rd center line)
        ctx.beginPath();
        for (let i = 1; i < t.rows.length; i++) {
          const r = t.rows[i];
          const y = r.a;
          if (-y - halfSeam > visBotY || -y + halfSeam < visTopY) continue;
          if (isModCut(y)) continue;

          const prevH = r.a - t.rows[i - 1].a;
          const currH = r.b - r.a;
          const doubleH = showDouble && prevH > seamTaco * 1.15 && currH > seamTaco * 1.15;

          if (doubleH) {
            const yLo = y - halfSeam;
            const yHi = y + halfSeam;
            ctx.moveTo(xLeftAt(yLo), -yLo);
            ctx.lineTo(xRightAt(yLo), -yLo);
            ctx.moveTo(xLeftAt(yHi), -yHi);
            ctx.lineTo(xRightAt(yHi), -yHi);
          } else {
            ctx.moveTo(xLeftAt(y), -y);
            ctx.lineTo(xRightAt(y), -y);
          }
        }
        ctx.strokeStyle = 'rgba(157, 138, 184, 0.78)';
        ctx.lineWidth = 1.0 * px;
        ctx.stroke();

        // Vertical column seams: equal visible taco width across ALL columns,
        // smoothly tapering seam width near a narrow tip so lines NEVER break or jump!
        ctx.beginPath();
        for (let i = 0; i < t.rows.length; i++) {
          const r = t.rows[i];
          if (-r.b > visBotY || -r.a < visTopY || r.cols <= 1) continue;
          const xLA = xLeftAt(r.a);
          const xRA = xRightAt(r.a);
          const xLB = xLeftAt(r.b);
          const xRB = xRightAt(r.b);
          const spanA = Math.max(0, xRA - xLA);
          const spanB = Math.max(0, xRB - xLB);

          if (showDouble) {
            const effSeamA = Math.min(seamTaco, (spanA * 0.72) / (r.cols - 1));
            const effSeamB = Math.min(seamTaco, (spanB * 0.72) / (r.cols - 1));
            const wTacoA = (spanA - (r.cols - 1) * effSeamA) / r.cols;
            const wTacoB = (spanB - (r.cols - 1) * effSeamB) / r.cols;
            for (let c = 1; c < r.cols; c++) {
              const xAL = xLA + c * wTacoA + (c - 1) * effSeamA;
              const xAR = xAL + effSeamA;
              const xBL = xLB + c * wTacoB + (c - 1) * effSeamB;
              const xBR = xBL + effSeamB;
              ctx.moveTo(xAL, -r.a);
              ctx.lineTo(xBL, -r.b);
              ctx.moveTo(xAR, -r.a);
              ctx.lineTo(xBR, -r.b);
            }
          } else {
            for (let c = 1; c < r.cols; c++) {
              const frac = c / r.cols;
              ctx.moveTo(xLA + frac * spanA, -r.a);
              ctx.lineTo(xLB + frac * spanB, -r.b);
            }
          }
        }
        ctx.strokeStyle = 'rgba(174, 191, 207, 0.78)';
        ctx.lineWidth = 1.0 * px;
        ctx.stroke();

        // Geometric pattern lines (Diagonal, X, Losango, Zigue-zague, Estrela, Pirâmide)
        // with EXACT 2-line clipped parallel seams matching bainhaTacoCm!
        if (t.triangular) {
          const drawPatternPass = (toneFilter: 'primary' | 'secondary', color: string) => {
            ctx.beginPath();
            for (let i = 0; i < t.rows.length; i++) {
              const r = t.rows[i];
              if (-r.b > visBotY || -r.a < visTopY) continue;
              const yA = i > 0 && showDouble && r.b - r.a > seamTaco * 1.15 ? r.a + halfSeam : r.a;
              const yB =
                i < t.rows.length - 1 && showDouble && r.b - r.a > seamTaco * 1.15
                  ? r.b - halfSeam
                  : r.b;
              if (yB <= yA + 0.05) continue;

              const xLA = xLeftAt(yA);
              const xRA = xRightAt(yA);
              const xLB = xLeftAt(yB);
              const xRB = xRightAt(yB);
              const spanA = Math.max(0, xRA - xLA);
              const spanB = Math.max(0, xRB - xLB);
              const totalSeamsW = (r.cols - 1) * seamTaco;
              const doubleV =
                showDouble &&
                r.cols > 1 &&
                spanA > totalSeamsW + r.cols * 0.08 &&
                spanB > totalSeamsW + r.cols * 0.08;
              const wA = doubleV ? (spanA - totalSeamsW) / r.cols : spanA / r.cols;
              const wB = doubleV ? (spanB - totalSeamsW) / r.cols : spanB / r.cols;
              const gapW = doubleV ? seamTaco : 0;

              for (let c = 0; c < r.cols; c++) {
                const cLA = xLA + c * (wA + gapW);
                const cRA = cLA + wA;
                const cLB = xLB + c * (wB + gapW);
                const cRB = cLB + wB;
                const bl: [number, number] = [cLA, -yA];
                const br: [number, number] = [cRA, -yA];
                const tr: [number, number] = [cRB, -yB];
                const tl: [number, number] = [cLB, -yB];
                const quad: [[number, number], [number, number], [number, number], [number, number]] = [
                  bl,
                  br,
                  tr,
                  tl,
                ];

                const segs = buildCellPatternSegments(t.trianglePattern, bl, br, tr, tl, i, c, t.patternOptions);
                for (const s of segs) {
                  if (s.tone !== toneFilter) continue;
                  const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
                  if (len < 1e-4) continue;
                  if (showDouble && len > seamTaco * 2.1) {
                    const nx = -(s.y1 - s.y0) / len;
                    const ny = (s.x1 - s.x0) / len;
                    const p1 = clipSegmentToConvexQuad(
                      s.x0 + nx * halfSeam,
                      s.y0 + ny * halfSeam,
                      s.x1 + nx * halfSeam,
                      s.y1 + ny * halfSeam,
                      quad
                    );
                    const p2 = clipSegmentToConvexQuad(
                      s.x0 - nx * halfSeam,
                      s.y0 - ny * halfSeam,
                      s.x1 - nx * halfSeam,
                      s.y1 - ny * halfSeam,
                      quad
                    );
                    if (p1) {
                      ctx.moveTo(p1[0], p1[1]);
                      ctx.lineTo(p1[2], p1[3]);
                    }
                    if (p2) {
                      ctx.moveTo(p2[0], p2[1]);
                      ctx.lineTo(p2[2], p2[3]);
                    }
                  } else {
                    ctx.moveTo(s.x0, s.y0);
                    ctx.lineTo(s.x1, s.y1);
                  }
                }
              }
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = 0.95 * px;
            ctx.stroke();
          };

          drawPatternPass('primary', 'rgba(168, 85, 247, 0.85)');
          drawPatternPass('secondary', 'rgba(56, 189, 248, 0.8)');
        }

        // Green module dividers (also 2 parallel lines spaced by bainhaTacoCm when zoomed in!)
        // In Livre mode, also draw the green top boundary of the last module so it separates the smooth tip.
        const greenCutCount = curMethod === 'free' ? t.modules.length : Math.max(0, t.modules.length - 1);
        if (greenCutCount > 0) {
          ctx.beginPath();
          for (let i = 0; i < greenCutCount; i++) {
            const y = t.modules[i].b;
            if (-y - halfSeam > visBotY || -y + halfSeam < visTopY) continue;
            const isFreeTopCap = curMethod === 'free' && i === t.modules.length - 1;
            if (showDouble && !isFreeTopCap) {
              const yLo = y - halfSeam;
              const yHi = y + halfSeam;
              ctx.moveTo(xLeftAt(yLo), -yLo);
              ctx.lineTo(xRightAt(yLo), -yLo);
              ctx.moveTo(xLeftAt(yHi), -yHi);
              ctx.lineTo(xRightAt(yHi), -yHi);
            } else {
              ctx.moveTo(xLeftAt(y), -y);
              ctx.lineTo(xRightAt(y), -y);
            }
          }
          ctx.strokeStyle = '#52d273';
          ctx.lineWidth = 1.8 * px;
          ctx.stroke();
        }

        // Tip blank divider
        if (blankCm > 0) {
          const yBlank = g.lengthCm - blankCm;
          const hw = g.halfWidthAt(yBlank) + 6;
          ctx.save();
          ctx.setLineDash([6 * px, 4 * px]);
          ctx.beginPath();
          ctx.moveTo(-hw, -yBlank);
          ctx.lineTo(hw, -yBlank);
          ctx.strokeStyle = '#52d273';
          ctx.lineWidth = 2.0 * px;
          ctx.stroke();
          ctx.restore();
        }

        // Bottom taco counter in screen coordinates (always crisp readable size!)
        const toScreenX = (wx: number) => (m.w / 2 + (wx - m.cx) * m.scale) * dpr;
        const toScreenY = (wy: number) => (m.h / 2 + (wy - m.cy) * m.scale) * dpr;
        const fmtBr = (n: number, d = 1) =>
          n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

        ctx.setTransform(1, 0, 0, 1, 0, 0);

        const screenX = toScreenX(0);
        const screenMouthY = toScreenY(0);
        if (screenMouthY > -40 && screenMouthY < targetH + 40) {
          ctx.textAlign = 'center';
          ctx.font = `600 ${Math.round(11 * dpr)}px Inter, system-ui, sans-serif`;
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(`${t.rows.length} tacos altura`, screenX, screenMouthY + 16 * dpr);
          ctx.fillStyle = '#2dd4bf';
          ctx.fillText(
            `${t.totalTacosPerGomo.toLocaleString('pt-BR')} ${t.triangular ? 'células-base' : 'tacos total'}`,
            screenX,
            screenMouthY + 30 * dpr
          );
        }

        // Architectural side callouts (Right side: Bico, Batata, Boca + Bainhas)
        const drawRightCallout = (
          gomoY: number,
          title: string,
          detail: string,
          accent = '#94a3b8'
        ) => {
          const sy = toScreenY(-gomoY);
          if (sy < 18 * dpr || sy > targetH - 18 * dpr) return;
          const sxEdge = toScreenX(g.halfWidthAt(gomoY));
          const xLineEnd = sxEdge + 26 * dpr;
          if (xLineEnd > targetW - 80 * dpr) return;

          ctx.save();
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1 * dpr;
          ctx.setLineDash([3 * dpr, 3 * dpr]);
          ctx.beginPath();
          ctx.moveTo(sxEdge + 3 * dpr, sy);
          ctx.lineTo(xLineEnd, sy);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.textAlign = 'left';
          ctx.font = `700 ${Math.round(10.5 * dpr)}px Inter, system-ui, sans-serif`;
          ctx.fillStyle = accent;
          ctx.fillText(title, xLineEnd + 6 * dpr, sy - 2 * dpr);
          ctx.font = `500 ${Math.round(10 * dpr)}px Inter, system-ui, sans-serif`;
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(detail, xLineEnd + 6 * dpr, sy + 11 * dpr);
          ctx.restore();
        };

        // Bico (top)
        const tipLabel = blankCm > 0 ? `Bico · ${t.effectiveTipCols} taco(s) · liso ${fmtBr(blankCm, 0)} cm` : `Bico · ${t.effectiveTipCols} taco(s)`;
        drawRightCallout(
          g.lengthCm,
          tipLabel,
          `Comp. total: ${fmtBr(g.lengthCm, 1)} cm (${fmtBr(g.lengthCm / 100, 2)} m)`,
          '#2dd4bf'
        );

        // Batata (widest point)
        drawRightCallout(
          g.dimensions.bellyY,
          `Batata · ${t.effectiveBellyCols} tacos`,
          `Larg. máx: ${fmtBr(g.dimensions.larguraMaxGomoCm, 2)} cm · Bainha tacos: ${fmtBr(seamTaco, 1)} cm`,
          '#f59e0b'
        );

        // Boca (bottom)
        const mouthW = g.halfWidthAt(0) * 2;
        drawRightCallout(
          0,
          `Boca · ${t.effectiveMouthCols} taco(s)`,
          `Larg: ${fmtBr(mouthW, 2)} cm · Bainha lateral: ${fmtBr(g.bainhaLateralCm, 1)} cm`,
          '#c77dff'
        );
      }
    }, [getMetrics]);

    const scheduleDraw = useCallback(() => {
      if (rafRef.current) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = 0;
        draw();
      });
    }, [draw]);

    // Redraw whenever data changes
    useEffect(() => {
      scheduleDraw();
    }, [geom, taq, bainhaTacoCm, tipBlankCm, smooth, method, showOverlays, selectedModId, scheduleDraw]);

    // Reset camera when mold length changes significantly
    useEffect(() => {
      boxRef.current = getBaseBox();
      scheduleDraw();
    }, [getBaseBox, scheduleDraw]);

    // ResizeObserver
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const ro = new ResizeObserver(() => scheduleDraw());
      ro.observe(host);
      return () => {
        ro.disconnect();
        if (rafRef.current) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
      };
    }, [scheduleDraw]);

    const zoomAt = useCallback(
      (clientX: number, clientY: number, factor: number) => {
        const host = hostRef.current;
        const m = getMetrics();
        if (!host || !m) return;

        const rect = host.getBoundingClientRect();
        const [bx, by, bw, bh] = boxRef.current;
        const base = getBaseBox();

        // Clamp zoom between 50x zoom-in and 3x zoom-out
        const minW = base[2] / 50;
        const maxW = base[2] * 3;
        const clamped = Math.max(minW / bw, Math.min(maxW / bw, factor));

        const worldX = m.cx + (clientX - rect.left - m.w / 2) / m.scale;
        const worldY = m.cy + (clientY - rect.top - m.h / 2) / m.scale;

        boxRef.current = [
          worldX + (bx - worldX) * clamped,
          worldY + (by - worldY) * clamped,
          bw * clamped,
          bh * clamped,
        ];
        scheduleDraw();
      },
      [getMetrics, getBaseBox, scheduleDraw]
    );

    useImperativeHandle(
      ref,
      () => ({
        reset: () => {
          boxRef.current = getBaseBox();
          scheduleDraw();
        },
        zoomBy: (factor: number) => {
          const host = hostRef.current;
          if (!host) return;
          const rect = host.getBoundingClientRect();
          zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
        },
      }),
      [getBaseBox, scheduleDraw, zoomAt]
    );

    // Mouse wheel zoom (non-passive so page never scrolls)
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const delta = Math.max(-200, Math.min(200, e.deltaY));
        zoomAt(e.clientX, e.clientY, Math.exp(delta * 0.0018));
      };
      host.addEventListener('wheel', onWheel, { passive: false });
      return () => host.removeEventListener('wheel', onWheel);
    }, [zoomAt]);

    // Pointer drag pan + click-to-select module on the gomo
    const dragRef = useRef({ active: false, id: -1, lastX: 0, lastY: 0, startX: 0, startY: 0 });

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.button !== 1) return;
      if ((e.target as HTMLElement | null)?.closest('.taco-canvas-overlay')) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        active: true,
        id: e.pointerId,
        lastX: e.clientX,
        lastY: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
      };
      setDragging(true);
    };

    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current.active || dragRef.current.id !== e.pointerId) return;
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      const m = getMetrics();
      if (!m) return;
      const [bx, by, bw, bh] = boxRef.current;
      boxRef.current = [bx - dx / m.scale, by - dy / m.scale, bw, bh];
      scheduleDraw();
    };

    const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragRef.current.id !== e.pointerId) return;
      const moved = Math.hypot(
        e.clientX - dragRef.current.startX,
        e.clientY - dragRef.current.startY
      );
      dragRef.current.active = false;
      setDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      // If user clicked (didn't drag) on a module inside the gomo, select it to edit its tacos!
      if (moved < 5 && !smooth && method !== 'free' && taq.modules.length > 0) {
        const host = hostRef.current;
        const m = getMetrics();
        if (host && m) {
          const rect = host.getBoundingClientRect();
          const worldX = m.cx + (e.clientX - rect.left - m.w / 2) / m.scale;
          const worldY = m.cy + (e.clientY - rect.top - m.h / 2) / m.scale;
          const gomoY = -worldY;
          if (gomoY >= 0 && gomoY <= geom.lengthCm) {
            const hw = geom.halfWidthAt(gomoY);
            if (Math.abs(worldX) <= hw + 10 / Math.max(0.2, m.scale)) {
              const hit = taq.modules.find((mod) => gomoY >= mod.a && gomoY <= mod.b);
              if (hit) {
                setSelectedModId((prev) => (prev === hit.id ? null : hit.id));
                return;
              }
            }
          }
          setSelectedModId(null);
        }
      }
    };

    const isNarrowViewport = (overlayMetrics?.w ?? 900) < 680;

    const technicalHudContent = (
      <>
        <div style={{ color: '#f8fafc', fontWeight: 700 }}>
          Molde: {geom.lengthCm.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} cm (
          {(geom.lengthCm / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m) ·{' '}
          {geom.gomos} gomos
        </div>
        <div>
          Larg. máx:{' '}
          <strong style={{ color: '#38bdf8' }}>
            {geom.dimensions.larguraMaxGomoCm.toLocaleString('pt-BR', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            cm
          </strong>
        </div>
        <div>
          Bainha lateral (esq.):{' '}
          <strong style={{ color: '#c77dff' }}>
            {geom.bainhaLateralCm.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} cm
          </strong>{' '}
          · Bainha tacos:{' '}
          <strong style={{ color: '#e2e8f0' }}>
            {bainhaTacoCm.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} cm
          </strong>
        </div>
        {!smooth && (
          <div>
            Boca: <strong style={{ color: '#2dd4bf' }}>{taq.effectiveMouthCols}</strong> · Batata:{' '}
            <strong style={{ color: '#f59e0b' }}>{taq.effectiveBellyCols}</strong> · Bico:{' '}
            <strong style={{ color: '#2dd4bf' }}>{taq.effectiveTipCols}</strong>
          </div>
        )}
      </>
    );

    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          minHeight: 460,
        }}
      >
        {isNarrowViewport && (
          <div
            style={{
              flexShrink: 0,
              background: 'rgba(13, 18, 26, 0.96)',
              borderBottom: '1px solid #243247',
              padding: '7px 10px',
              fontSize: 11,
              color: '#cbd5e1',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              lineHeight: 1.35,
            }}
          >
            {technicalHudContent}
          </div>
        )}
        <div
          ref={hostRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{
            position: 'relative',
            flex: 1,
            width: '100%',
            minHeight: 420,
            overflow: 'hidden',
            cursor: dragging ? 'grabbing' : 'grab',
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            display: 'block',
          }}
        />

        {/* On-canvas floating module controls for Livre mode */}
        {!smooth && !readOnly && method === 'free' && overlayMetrics && freeModules && freeModules.length > 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              overflow: 'hidden',
            }}
          >
            {taq.modules.map((mod, idx) => {
              const def = freeModules[idx];
              if (!def) return null;
              const midY = (mod.a + mod.b) / 2;
              const sxLeft =
                overlayMetrics.w / 2 + (-geom.halfWidthAt(midY) - overlayMetrics.cx) * overlayMetrics.scale;
              const sxRight =
                overlayMetrics.w / 2 + (geom.halfWidthAt(midY) - overlayMetrics.cx) * overlayMetrics.scale;
              const syMid = overlayMetrics.h / 2 + (-midY - overlayMetrics.cy) * overlayMetrics.scale;
              const syTop = overlayMetrics.h / 2 + (-mod.b - overlayMetrics.cy) * overlayMetrics.scale;
              const sxLeftTop =
                overlayMetrics.w / 2 + (-geom.halfWidthAt(mod.b) - overlayMetrics.cx) * overlayMetrics.scale;
              const sxRightTop =
                overlayMetrics.w / 2 + (geom.halfWidthAt(mod.b) - overlayMetrics.cx) * overlayMetrics.scale;
              if (syMid < -80 || syMid > overlayMetrics.h + 80) return null;

              const isLast = idx === taq.modules.length - 1;
              const remainingAbove = Math.max(0, geom.lengthCm - mod.b);

              const startDragBoundary = (ev: React.PointerEvent<HTMLButtonElement>) => {
                ev.stopPropagation();
                const startClientY = ev.clientY;
                const startHeight = def.heightCm;
                const stepH = Math.max(1, def.tacoHeightCm);
                const scalePxPerCm = overlayMetrics.scale;

                const onMove = (moveEv: PointerEvent) => {
                  const dyPx = startClientY - moveEv.clientY; // dragging UP increases height
                  const deltaCm = dyPx / Math.max(0.05, scalePxPerCm);
                  const rawH = Math.max(stepH, startHeight + deltaCm);
                  const snapped = Math.max(stepH, Math.round(rawH / stepH) * stepH);
                  onFreeModuleChange?.(def.id, { heightCm: Number(snapped.toFixed(1)) });
                };
                const onUp = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              };

              return (
                <div key={def.id}>
                  {/* Left card: M{idx+1} · cols + slider + remove X */}
                  <div
                    className="taco-canvas-overlay"
                    style={{
                      position: 'absolute',
                      left: sxLeft - 14,
                      top: syMid,
                      transform: 'translate(-100%, -50%)',
                      pointerEvents: 'auto',
                      background: 'rgba(15, 22, 33, 0.94)',
                      border: '1px solid #2dd4bf88',
                      borderRadius: 8,
                      padding: '6px 9px',
                      minWidth: 138,
                      boxShadow: '0 4px 16px rgba(0,0,0,0.45)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 4,
                        fontSize: 11,
                        color: '#e2e8f0',
                        fontWeight: 600,
                      }}
                    >
                      <span>
                        M{idx + 1} · {def.cols} {def.cols === 1 ? 'taco' : 'tacos'}
                      </span>
                      {freeModules.length > 1 && onFreeModuleRemove && (
                        <button
                          type="button"
                          title="Apagar módulo"
                          onClick={() => onFreeModuleRemove(def.id)}
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 4,
                            border: '1px solid #ef444488',
                            background: 'rgba(239, 68, 68, 0.16)',
                            color: '#f87171',
                            fontSize: 11,
                            lineHeight: 1,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={Math.max(12, mod.maxCols)}
                      value={def.cols}
                      style={{ width: '100%', accentColor: '#2dd4bf', margin: 0 }}
                      onChange={(e) => onFreeModuleChange?.(def.id, { cols: Number(e.target.value) })}
                    />
                  </div>

                  {/* Right input: taco height in cm */}
                  <div
                    className="taco-canvas-overlay"
                    style={{
                      position: 'absolute',
                      left: sxRight + 14,
                      top: syMid,
                      transform: 'translate(0, -50%)',
                      pointerEvents: 'auto',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      background: 'rgba(15, 22, 33, 0.94)',
                      border: '1px solid #2dd4bf88',
                      borderRadius: 7,
                      padding: '4px 7px',
                      boxShadow: '0 4px 16px rgba(0,0,0,0.45)',
                    }}
                  >
                    <input
                      type="number"
                      min={1}
                      max={100}
                      step={0.5}
                      value={def.tacoHeightCm}
                      title="Altura do taco (cm)"
                      onChange={(e) =>
                        onFreeModuleChange?.(def.id, {
                          tacoHeightCm: Math.max(1, Number(e.target.value) || 5),
                        })
                      }
                      style={{
                        width: 48,
                        background: '#0d131d',
                        border: '1px solid #2a3950',
                        borderRadius: 4,
                        color: '#f8fafc',
                        fontSize: 12,
                        padding: '2px 5px',
                        textAlign: 'right',
                      }}
                    />
                    <span style={{ fontSize: 11, color: '#94a3b8' }}>cm</span>
                  </div>

                  {/* Top green divider handle: drag up/down to resize module height */}
                  <button
                    type="button"
                    className="taco-canvas-overlay"
                    title="Arraste para cima ou para baixo para ajustar a altura do módulo"
                    onPointerDown={startDragBoundary}
                    style={{
                      position: 'absolute',
                      left: sxRightTop + 14,
                      top: syTop,
                      transform: 'translate(0, -50%)',
                      pointerEvents: 'auto',
                      background: 'rgba(15, 22, 33, 0.94)',
                      border: '1px solid #52d27399',
                      borderRadius: 6,
                      color: '#e2e8f0',
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '3px 8px',
                      cursor: 'ns-resize',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    ↕ {Math.round(def.heightCm)} cm
                  </button>

                  {/* Green '+' button on the top-left of the last module to add next 50cm module */}
                  {isLast && remainingAbove >= 5 && onFreeModuleAdd && (
                    <button
                      type="button"
                      className="taco-canvas-overlay"
                      title="Adicionar próximo módulo de 50 cm"
                      onClick={onFreeModuleAdd}
                      style={{
                        position: 'absolute',
                        left: sxLeftTop - 14,
                        top: syTop,
                        transform: 'translate(-100%, -50%)',
                        pointerEvents: 'auto',
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        border: '1px solid #52d273',
                        background: 'rgba(22, 48, 34, 0.94)',
                        color: '#52d273',
                        fontSize: 18,
                        fontWeight: 700,
                        lineHeight: 1,
                        cursor: 'pointer',
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      +
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Compact always-visible technical HUD (desktop top-right only; on mobile it sits cleanly above the canvas) */}
        {!isNarrowViewport && (
          <div
            className="taco-canvas-overlay"
            style={{
              position: 'absolute',
              top: 10,
              right: 12,
              pointerEvents: 'none',
              background: 'rgba(13, 18, 26, 0.88)',
              border: '1px solid #243247',
              borderRadius: 8,
              padding: '7px 11px',
              fontSize: 11,
              color: '#cbd5e1',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              lineHeight: 1.35,
              boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
            }}
          >
            {technicalHudContent}
          </div>
        )}

        {/* On-canvas floating module controls for modular modes (Progressivo / Variável / Triangular) */}
        {!smooth && !readOnly && method !== 'free' && overlayMetrics && onModuleOverrideChange && taq.modules.length > 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              overflow: 'hidden',
            }}
          >
            {taq.modules.map((mod, idx) => {
              const midY = (mod.a + mod.b) / 2;
              const modHeightPx = (mod.b - mod.a) * overlayMetrics.scale;
              const isSelected = selectedModId === mod.id;
              const expanded = editingModules || isSelected;
              if (!expanded && modHeightPx < 18) return null;
              const sxLeft =
                overlayMetrics.w / 2 + (-geom.halfWidthAt(midY) - overlayMetrics.cx) * overlayMetrics.scale;
              const syMid = overlayMetrics.h / 2 + (-midY - overlayMetrics.cy) * overlayMetrics.scale;
              if (syMid < -40 || syMid > overlayMetrics.h + 40) return null;
              const isOverridden = moduleOverrides?.[mod.id] != null;
              const tag =
                idx === 0
                  ? 'Boca'
                  : idx === taq.modules.length - 1
                    ? 'Bico'
                    : midY >= geom.dimensions.bellyY - (mod.b - mod.a) * 0.6 &&
                        midY <= geom.dimensions.bellyY + (mod.b - mod.a) * 0.6
                      ? 'Batata'
                      : '';

              if (!expanded) {
                return (
                  <button
                    key={mod.id}
                    type="button"
                    className="taco-canvas-overlay"
                    title="Clique para aumentar ou diminuir os tacos deste módulo"
                    onClick={() => setSelectedModId(mod.id)}
                    style={{
                      position: 'absolute',
                      left: sxLeft - 12,
                      top: syMid,
                      transform: 'translate(-100%, -50%)',
                      pointerEvents: 'auto',
                      background: isOverridden ? 'rgba(245, 158, 11, 0.18)' : 'rgba(15, 22, 33, 0.9)',
                      border: `1px solid ${isOverridden ? '#f59e0b' : '#2dd4bf66'}`,
                      borderRadius: 6,
                      padding: '3px 8px',
                      fontSize: 11,
                      fontWeight: 600,
                      color: '#e2e8f0',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
                    }}
                  >
                    M{mod.id + 1}
                    {tag ? ` (${tag})` : ''} · <span style={{ color: '#2dd4bf' }}>{mod.cols}</span>
                  </button>
                );
              }

              return (
                <div
                  key={mod.id}
                  className="taco-canvas-overlay"
                  style={{
                    position: 'absolute',
                    left: sxLeft - 14,
                    top: syMid,
                    transform: 'translate(-100%, -50%)',
                    pointerEvents: 'auto',
                    background: 'rgba(15, 22, 33, 0.96)',
                    border: `1px solid ${isSelected ? '#2dd4bf' : isOverridden ? '#f59e0b' : '#2dd4bf88'}`,
                    borderRadius: 8,
                    padding: '6px 9px',
                    minWidth: 162,
                    boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      fontSize: 11,
                      color: '#e2e8f0',
                      fontWeight: 600,
                      marginBottom: 5,
                    }}
                  >
                    <span>
                      M{mod.id + 1}
                      {tag ? ` (${tag})` : ''} · {mod.cols} {mod.cols === 1 ? 'taco' : 'tacos'}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      {isOverridden && (
                        <button
                          type="button"
                          title="Restaurar padrão"
                          onClick={() => onModuleOverrideChange(mod.id, null)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#f59e0b',
                            fontSize: 12,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          ↺
                        </button>
                      )}
                      {isSelected && !editingModules && (
                        <button
                          type="button"
                          title="Fechar"
                          onClick={() => setSelectedModId(null)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#94a3b8',
                            fontSize: 12,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      title="Diminuir tacos"
                      onClick={() => onModuleOverrideChange(mod.id, Math.max(1, mod.cols - 1))}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 5,
                        border: '1px solid #334155',
                        background: '#1e293b',
                        color: '#f8fafc',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                        lineHeight: 1,
                      }}
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={1}
                      max={mod.maxCols}
                      value={mod.cols}
                      style={{ flex: 1, accentColor: '#2dd4bf', margin: 0, minWidth: 68 }}
                      onChange={(e) => onModuleOverrideChange(mod.id, Number(e.target.value))}
                    />
                    <button
                      type="button"
                      title="Aumentar tacos"
                      onClick={() => onModuleOverrideChange(mod.id, Math.min(mod.maxCols, mod.cols + 1))}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 5,
                        border: '1px solid #334155',
                        background: '#1e293b',
                        color: '#f8fafc',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                        lineHeight: 1,
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Draggable green divider handles on the right of each module boundary (move up/down between adjacent modules) */}
            {onModuleBoundaryChange &&
              taq.modules.length > 1 &&
              taq.modules.slice(0, -1).map((mod, idx) => {
                const nextMod = taq.modules[idx + 1];
                if (!nextMod) return null;
                const yCut = mod.b;
                const syTop = overlayMetrics.h / 2 + (-yCut - overlayMetrics.cy) * overlayMetrics.scale;
                if (syTop < 24 || syTop > overlayMetrics.h - 24) return null;
                const modHeightPx = (mod.b - mod.a) * overlayMetrics.scale;
                if (!editingModules && selectedModId !== mod.id && selectedModId !== nextMod.id && modHeightPx < 28) {
                  return null;
                }
                const sxRightTop =
                  overlayMetrics.w / 2 + (geom.halfWidthAt(yCut) - overlayMetrics.cx) * overlayMetrics.scale;
                const rowStep = Math.max(1, (mod.b - mod.a) / Math.max(1, mod.rowCount));
                const isCustomCut = moduleCutsOverrides?.[idx] != null;

                const startDragCut = (ev: React.PointerEvent<HTMLButtonElement>) => {
                  ev.stopPropagation();
                  const startClientY = ev.clientY;
                  const startY = yCut;
                  const scalePxPerCm = overlayMetrics.scale;
                  const lo = mod.a + Math.max(2, rowStep);
                  const hi = nextMod.b - Math.max(2, (nextMod.b - nextMod.a) / Math.max(1, nextMod.rowCount));

                  const onMove = (moveEv: PointerEvent) => {
                    const dyPx = startClientY - moveEv.clientY; // dragging UP increases yCut
                    const rawY = startY + dyPx / Math.max(0.05, scalePxPerCm);
                    const clamped = Math.max(lo, Math.min(hi, rawY));
                    onModuleBoundaryChange(idx, Number(clamped.toFixed(1)));
                  };
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                  };
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                };

                return (
                  <div
                    key={`cut-${idx}`}
                    className="taco-canvas-overlay"
                    style={{
                      position: 'absolute',
                      left: sxRightTop + 12,
                      top: syTop,
                      transform: 'translate(0, -50%)',
                      pointerEvents: 'auto',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      background: 'rgba(13, 22, 20, 0.94)',
                      border: `1px solid ${isCustomCut ? '#f59e0b' : '#52d273aa'}`,
                      borderRadius: 6,
                      padding: '2px 5px',
                      boxShadow: '0 2px 10px rgba(0,0,0,0.45)',
                    }}
                  >
                    <button
                      type="button"
                      title={`Diminuir Módulo ${idx + 1} (dar espaço ao Módulo ${idx + 2})`}
                      onClick={() => onModuleBoundaryChange(idx, Number((yCut - rowStep).toFixed(1)))}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 4,
                        border: '1px solid #2c4a3e',
                        background: '#132a23',
                        color: '#cbd5e1',
                        fontSize: 9,
                        lineHeight: 1,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      ▼
                    </button>
                    <button
                      type="button"
                      title={`Arraste para cima/baixo para dividir espaço entre Módulo ${idx + 1} e Módulo ${idx + 2}`}
                      onPointerDown={startDragCut}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#86efac',
                        fontSize: 10.5,
                        fontWeight: 600,
                        cursor: 'ns-resize',
                        padding: '0 3px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      ↕ M{idx + 1}: {mod.rowCount} fil. ({Math.round(mod.b - mod.a)} cm)
                    </button>
                    <button
                      type="button"
                      title={`Subir Módulo ${idx + 1} (pegar espaço do Módulo ${idx + 2})`}
                      onClick={() => onModuleBoundaryChange(idx, Number((yCut + rowStep).toFixed(1)))}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 4,
                        border: '1px solid #2c4a3e',
                        background: '#132a23',
                        color: '#cbd5e1',
                        fontSize: 9,
                        lineHeight: 1,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      ▲
                    </button>
                    {isCustomCut && (
                      <button
                        type="button"
                        title="Restaurar altura padrão desta divisória"
                        onClick={() => onModuleBoundaryChange(idx, null)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#f59e0b',
                          fontSize: 11,
                          cursor: 'pointer',
                          padding: '0 2px',
                        }}
                      >
                        ↺
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        )}
        </div>
      </div>
    );
  }
);
