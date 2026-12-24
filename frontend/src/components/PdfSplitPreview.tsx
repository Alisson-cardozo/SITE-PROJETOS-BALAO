import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, Scissors, X, ZoomIn, ZoomOut } from 'lucide-react';
import { hexToRgb } from '../lib/colorMath';
import type { PixelRegion } from '../lib/bandeiraPdf';

export interface PdfSplitPreviewProps {
  title: string;
  colors: string[];
  gridWidth: number;
  gridHeight: number;
  regions: PixelRegion[];
  /** Number of grid cells per numbered unit block (e.g. 10 for real-scale Bandeira, 1 for work Bandeira / Painel). */
  tacoCells: number;
  /** Coarse sheet/division step in grid cells (0 if disabled). */
  coarseCols: number;
  coarseRows: number;
  showFineGrid: boolean;
  showCoarseGrid: boolean;
  coarseGridColor: string;
  separatePlacas?: boolean;
  placaBorderColor?: string;
  placaGapColor?: string;
  showNumbers: boolean;
  colorNumberMap: Map<string, number>;
  /** Real centimeters represented by 1 grid cell (1 for real-scale / 1cm, 10 for work Bandeira, malhaCm for Painel). */
  cmPerCell: number;
  /** Optional LED dot mode (Painel bolinha). */
  dotsMode?: boolean;
  /** Cut adjustment controls */
  divisionMode: 'inteira' | '2' | '4' | '6' | '8' | '8h' | 'custom';
  pageCols?: number;
  pageRows?: number;
  splitX: number | null;
  splitY: number | null;
  stepX: number;
  stepY: number;
  onShiftSplitX?: (delta: number) => void;
  onShiftSplitY?: (delta: number) => void;
  onResetSplit?: () => void;
}

function drawPreviewRegionCanvas(
  canvas: HTMLCanvasElement,
  region: PixelRegion,
  opts: {
    colors: string[];
    gridWidth: number;
    tacoCells: number;
    coarseCols: number;
    coarseRows: number;
    showFineGrid: boolean;
    showCoarseGrid: boolean;
    coarseGridColor: string;
    separatePlacas?: boolean;
    placaBorderColor?: string;
    placaGapColor?: string;
    showNumbers: boolean;
    colorNumberMap: Map<string, number>;
    dotsMode?: boolean;
    targetMaxPx: number;
    drawNumbersWhenFit: boolean;
  }
) {
  const rw = Math.max(1, region.x1 - region.x0);
  const rh = Math.max(1, region.y1 - region.y0);
  const spaced = Boolean(opts.separatePlacas && !opts.dotsMode && opts.coarseCols > 0 && opts.coarseRows > 0);

  if (spaced) {
    const stepX = Math.max(1, opts.coarseCols);
    const stepY = Math.max(1, opts.coarseRows);
    const xRanges: Array<[number, number]> = [];
    for (let x = Math.floor(region.x0 / stepX) * stepX; x < region.x1; x += stepX) {
      const rx0 = Math.max(region.x0, x);
      const rx1 = Math.min(region.x1, x + stepX);
      if (rx1 > rx0) xRanges.push([rx0, rx1]);
    }
    const yRanges: Array<[number, number]> = [];
    for (let y = Math.floor(region.y0 / stepY) * stepY; y < region.y1; y += stepY) {
      const ry0 = Math.max(region.y0, y);
      const ry1 = Math.min(region.y1, y + stepY);
      if (ry1 > ry0) yRanges.push([ry0, ry1]);
    }

    const tc = Math.max(1, opts.tacoCells);
    const cellPx = Math.min(22, Math.max(1, opts.targetMaxPx / Math.max(rw + xRanges.length * tc * 0.55, rh + yRanges.length * tc * 0.55)));
    const gapPx = Math.max(3, Math.round(tc * cellPx * 0.45));
    const padPx = Math.max(3, Math.round(tc * cellPx * 0.3));
    const w = Math.max(2, Math.round(padPx * 2 + rw * cellPx + Math.max(0, xRanges.length - 1) * gapPx));
    const h = Math.max(2, Math.round(padPx * 2 + rh * cellPx + Math.max(0, yRanges.length - 1) * gapPx));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = opts.placaGapColor || '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const normalizedMap = new Map<string, number>();
    opts.colorNumberMap.forEach((n, k) => normalizedMap.set(k.toLowerCase(), n));

    let curY = padPx;
    for (let yi = 0; yi < yRanges.length; yi += 1) {
      const [ry0, ry1] = yRanges[yi];
      const bh = (ry1 - ry0) * cellPx;
      let curX = padPx;
      for (let xi = 0; xi < xRanges.length; xi += 1) {
        const [rx0, rx1] = xRanges[xi];
        const bw = (rx1 - rx0) * cellPx;

        for (let y = ry0; y < ry1; y += 1) {
          for (let x = rx0; x < rx1; x += 1) {
            ctx.fillStyle = opts.colors[y * opts.gridWidth + x] ?? '#000000';
            ctx.fillRect(curX + (x - rx0) * cellPx, curY + (y - ry0) * cellPx, cellPx + 0.4, cellPx + 0.4);
          }
        }

        if (opts.showFineGrid && tc * cellPx >= 3) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          const fx0 = Math.ceil(rx0 / tc) * tc;
          for (let x = fx0; x <= rx1; x += tc) {
            const px = Math.round(curX + (x - rx0) * cellPx) + 0.5;
            ctx.moveTo(px, curY);
            ctx.lineTo(px, curY + bh);
          }
          const fy0 = Math.ceil(ry0 / tc) * tc;
          for (let y = fy0; y <= ry1; y += tc) {
            const py = Math.round(curY + (y - ry0) * cellPx) + 0.5;
            ctx.moveTo(curX, py);
            ctx.lineTo(curX + bw, py);
          }
          ctx.stroke();
        }

        if (opts.showNumbers && opts.drawNumbersWhenFit && tc * cellPx >= 10) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const sy0 = Math.floor(ry0 / tc) * tc;
          const sx0 = Math.floor(rx0 / tc) * tc;
          for (let y = sy0; y < ry1; y += tc) {
            const by0 = Math.max(ry0, y);
            const by1 = Math.min(ry1, y + tc);
            const effH = (by1 - by0) * cellPx;
            if (effH < 7) continue;
            for (let x = sx0; x < rx1; x += tc) {
              const bx0 = Math.max(rx0, x);
              const bx1 = Math.min(rx1, x + tc);
              const effW = (bx1 - bx0) * cellPx;
              if (effW < 7) continue;
              const hex = opts.colors[Math.min(ry1 - 1, by0) * opts.gridWidth + Math.min(rx1 - 1, bx0)];
              const num = opts.colorNumberMap.get(hex) ?? normalizedMap.get((hex || '').toLowerCase());
              if (num == null) continue;
              const { r, g, b } = hexToRgb(hex);
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              ctx.fillStyle = lum > 145 ? '#111827' : '#ffffff';
              ctx.font = `700 ${Math.max(7, Math.min(13, Math.floor(Math.min(effW, effH) * 0.48)))}px sans-serif`;
              ctx.fillText(String(num), curX + ((bx0 + bx1) / 2 - rx0) * cellPx, curY + ((by0 + by1) / 2 - ry0) * cellPx);
            }
          }
        }

        ctx.strokeStyle = opts.placaBorderColor || opts.coarseGridColor || '#c026d3';
        ctx.lineWidth = Math.max(1.4, Math.min(3, tc * cellPx * 0.11));
        ctx.strokeRect(curX, curY, bw, bh);

        curX += bw + gapPx;
      }
      curY += bh + gapPx;
    }
    return;
  }

  const cellPx = Math.min(22, Math.max(1, opts.targetMaxPx / Math.max(rw, rh)));
  const w = Math.max(2, Math.round(rw * cellPx));
  const h = Math.max(2, Math.round(rh * cellPx));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (opts.dotsMode) {
    ctx.fillStyle = '#08100b';
    ctx.fillRect(0, 0, w, h);
    const radius = Math.max(0.8, cellPx * 0.32);
    for (let y = region.y0; y < region.y1; y += 1) {
      for (let x = region.x0; x < region.x1; x += 1) {
        const hex = opts.colors[y * opts.gridWidth + x];
        if (!hex || hex.toLowerCase() === '#000000') continue;
        ctx.fillStyle = hex;
        ctx.beginPath();
        ctx.arc((x - region.x0 + 0.5) * cellPx, (y - region.y0 + 0.5) * cellPx, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    for (let y = region.y0; y < region.y1; y += 1) {
      let runStart = region.x0;
      let runColor = opts.colors[y * opts.gridWidth + runStart] ?? '#000000';
      for (let x = region.x0 + 1; x <= region.x1; x += 1) {
        const cur = x < region.x1 ? opts.colors[y * opts.gridWidth + x] : null;
        if (cur !== runColor) {
          ctx.fillStyle = runColor;
          ctx.fillRect((runStart - region.x0) * cellPx, (y - region.y0) * cellPx, (x - runStart) * cellPx + 0.4, cellPx + 0.4);
          runStart = x;
          runColor = cur ?? '';
        }
      }
    }
  }

  const tc = Math.max(1, opts.tacoCells);
  if (opts.showFineGrid && tc * cellPx >= 3) {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    const fx0 = Math.ceil(region.x0 / tc) * tc;
    for (let x = fx0; x <= region.x1; x += tc) {
      const px = Math.round((x - region.x0) * cellPx) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
    }
    const fy0 = Math.ceil(region.y0 / tc) * tc;
    for (let y = fy0; y <= region.y1; y += tc) {
      const py = Math.round((y - region.y0) * cellPx) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
    }
    ctx.stroke();
  }

  if (opts.showCoarseGrid && opts.coarseCols > 0 && opts.coarseRows > 0) {
    ctx.strokeStyle = opts.coarseGridColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const cx0 = Math.ceil(region.x0 / opts.coarseCols) * opts.coarseCols;
    for (let x = cx0; x <= region.x1; x += opts.coarseCols) {
      const px = (x - region.x0) * cellPx;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
    }
    const cy0 = Math.ceil(region.y0 / opts.coarseRows) * opts.coarseRows;
    for (let y = cy0; y <= region.y1; y += opts.coarseRows) {
      const py = (y - region.y0) * cellPx;
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
    }
    ctx.stroke();
  }

  if (opts.showNumbers && opts.drawNumbersWhenFit && tc * cellPx >= 11) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sy0 = Math.floor(region.y0 / tc) * tc;
    const sx0 = Math.floor(region.x0 / tc) * tc;
    for (let y = sy0; y < region.y1; y += tc) {
      const by0 = Math.max(region.y0, y);
      const by1 = Math.min(region.y1, y + tc);
      const effH = (by1 - by0) * cellPx;
      if (effH < 7) continue;
      for (let x = sx0; x < region.x1; x += tc) {
        const bx0 = Math.max(region.x0, x);
        const bx1 = Math.min(region.x1, x + tc);
        const effW = (bx1 - bx0) * cellPx;
        if (effW < 7) continue;
        const hex = opts.colors[Math.min(region.y1 - 1, by0) * opts.gridWidth + Math.min(region.x1 - 1, bx0)];
        const num = opts.colorNumberMap.get(hex) ?? opts.colorNumberMap.get((hex || '').toLowerCase());
        if (num == null) continue;
        const { r, g, b } = hexToRgb(hex);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        ctx.fillStyle = opts.dotsMode ? '#f8fafc' : lum > 145 ? '#111827' : '#ffffff';
        ctx.font = `700 ${Math.max(7, Math.min(13, Math.floor(Math.min(effW, effH) * 0.48)))}px sans-serif`;
        ctx.fillText(String(num), ((bx0 + bx1) / 2 - region.x0) * cellPx, ((by0 + by1) / 2 - region.y0) * cellPx);
      }
    }
  }
}

function PreviewSheetThumb({
  region,
  maxPx,
  drawNumbers,
  opts,
}: {
  region: PixelRegion;
  maxPx: number;
  drawNumbers: boolean;
  opts: {
    colors: string[];
    gridWidth: number;
    tacoCells: number;
    coarseCols: number;
    coarseRows: number;
    showFineGrid: boolean;
    showCoarseGrid: boolean;
    coarseGridColor: string;
    separatePlacas?: boolean;
    placaBorderColor?: string;
    placaGapColor?: string;
    showNumbers: boolean;
    colorNumberMap: Map<string, number>;
    dotsMode?: boolean;
  };
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || opts.colors.length === 0) return;
    drawPreviewRegionCanvas(el, region, {
      ...opts,
      targetMaxPx: maxPx,
      drawNumbersWhenFit: drawNumbers,
    });
  }, [region, maxPx, drawNumbers, opts]);

  return (
    <canvas
      ref={ref}
      style={{
        display: 'block',
        maxWidth: '100%',
        height: 'auto',
        background: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: 3,
      }}
    />
  );
}

export function PdfSplitPreview(props: PdfSplitPreviewProps) {
  const {
    title,
    colors,
    gridWidth,
    regions,
    tacoCells,
    coarseCols,
    coarseRows,
    showFineGrid,
    showCoarseGrid,
    coarseGridColor,
    separatePlacas,
    placaBorderColor,
    placaGapColor,
    showNumbers,
    colorNumberMap,
    cmPerCell,
    dotsMode,
    divisionMode,
    pageCols,
    pageRows,
    splitX,
    splitY,
    stepX,
    stepY,
    onShiftSplitX,
    onShiftSplitY,
    onResetSplit,
  } = props;

  const [modalOpen, setModalOpen] = useState(false);
  const [modalZoom, setModalZoom] = useState(1);

  const drawOpts = useMemo(
    () => ({
      colors,
      gridWidth,
      tacoCells,
      coarseCols,
      coarseRows,
      showFineGrid,
      showCoarseGrid,
      coarseGridColor,
      separatePlacas,
      placaBorderColor,
      placaGapColor,
      showNumbers,
      colorNumberMap,
      dotsMode,
    }),
    [colors, gridWidth, tacoCells, coarseCols, coarseRows, showFineGrid, showCoarseGrid, coarseGridColor, separatePlacas, placaBorderColor, placaGapColor, showNumbers, colorNumberMap, dotsMode]
  );

  const gridCols = Math.max(1, pageCols ?? (divisionMode === '4' || divisionMode === '6' || divisionMode === '8' ? 2 : divisionMode === '8h' ? 4 : 1));
  const gridRows = Math.max(1, pageRows ?? (divisionMode === '2' || divisionMode === '4' || divisionMode === '8h' ? 2 : divisionMode === '6' ? 3 : divisionMode === '8' ? 4 : 1));
  const canShiftY = gridRows === 2 && splitY != null && Boolean(onShiftSplitY);
  const canShiftX = gridCols === 2 && splitX != null && Boolean(onShiftSplitX);

  const fmtRegionDims = (r: PixelRegion) => {
    const wCm = Math.round((r.x1 - r.x0) * cmPerCell);
    const hCm = Math.round((r.y1 - r.y0) * cmPerCell);
    return `${wCm} × ${hCm} cm`;
  };

  return (
    <>
      <div
        style={{
          background: '#0b111e',
          border: '1px solid #243247',
          borderRadius: 10,
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '0.82rem', color: '#f8fafc', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Scissors size={14} color="#fbbf24" />
            Prévia de como vai baixar
          </strong>
          <span style={{ fontSize: '0.72rem', color: '#4ade80', fontWeight: 600 }}>
            Corte alinhado na grade
          </span>
        </div>

        {/* Ajuste fino do corte travado na grade */}
        {divisionMode !== 'inteira' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {(gridCols > 2 || gridRows > 2) && (
              <div style={{ fontSize: '0.73rem', color: '#93c5fd', background: 'rgba(37, 99, 235, 0.14)', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: 6, padding: '5px 8px' }}>
                Grade de páginas: <strong>{gridCols} col × {gridRows} lin = {regions.length} páginas</strong> (cortes distribuídos e travados na linha do taco).
              </div>
            )}
            {canShiftY && onShiftSplitY && splitY != null && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: '0.74rem' }}>
                <span style={{ color: '#cbd5e1' }}>Linha horizontal:</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="mold-secondary-button"
                    style={{ padding: '3px 7px' }}
                    onClick={() => onShiftSplitY(-stepY)}
                    title="Subir 1 linha da grade"
                  >
                    <Minus size={12} />
                  </button>
                  <strong style={{ minWidth: 56, textAlign: 'center', color: '#fbbf24' }}>
                    {Math.round(splitY * cmPerCell)} cm
                  </strong>
                  <button
                    type="button"
                    className="mold-secondary-button"
                    style={{ padding: '3px 7px' }}
                    onClick={() => onShiftSplitY(stepY)}
                    title="Descer 1 linha da grade"
                  >
                    <Plus size={12} />
                  </button>
                </div>
              </div>
            )}
            {canShiftX && onShiftSplitX && splitX != null && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: '0.74rem' }}>
                <span style={{ color: '#cbd5e1' }}>Linha vertical:</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="mold-secondary-button"
                    style={{ padding: '3px 7px' }}
                    onClick={() => onShiftSplitX(-stepX)}
                    title="Mover 1 coluna para esquerda"
                  >
                    <Minus size={12} />
                  </button>
                  <strong style={{ minWidth: 56, textAlign: 'center', color: '#fbbf24' }}>
                    {Math.round(splitX * cmPerCell)} cm
                  </strong>
                  <button
                    type="button"
                    className="mold-secondary-button"
                    style={{ padding: '3px 7px' }}
                    onClick={() => onShiftSplitX(stepX)}
                    title="Mover 1 coluna para direita"
                  >
                    <Plus size={12} />
                  </button>
                </div>
              </div>
            )}
            {(canShiftX || canShiftY) && onResetSplit && (
              <button
                type="button"
                className="mold-secondary-button"
                style={{ padding: '3px 8px', fontSize: '0.71rem', alignSelf: 'flex-end' }}
                onClick={onResetSplit}
              >
                Centralizar corte
              </button>
            )}
          </div>
        )}

        {/* Mini-prévia das folhas separadas */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: gridCols <= 4 ? `repeat(${gridCols}, minmax(0, 1fr))` : 'repeat(auto-fit, minmax(72px, 1fr))',
            gap: 6,
            background: '#070b14',
            padding: 8,
            borderRadius: 8,
            border: '1px solid #1e293b',
            maxHeight: 360,
            overflowY: 'auto',
          }}
        >
          {regions.map((region, idx) => (
            <div
              key={idx}
              style={{
                background: '#ffffff',
                borderRadius: 4,
                padding: 6,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.66rem',
                  color: '#334155',
                  fontWeight: 700,
                }}
              >
                <span>{region.label}</span>
                <span>{fmtRegionDims(region)}</span>
              </div>
              <PreviewSheetThumb region={region} maxPx={190} drawNumbers={false} opts={drawOpts} />
            </div>
          ))}
        </div>

        <button
          type="button"
          className="mold-secondary-button"
          style={{ justifyContent: 'center', borderColor: 'rgba(251, 191, 36, 0.45)', color: '#fde68a' }}
          onClick={() => {
            setModalZoom(1);
            setModalOpen(true);
          }}
        >
          <Maximize2 size={14} />
          Ampliar prévia das folhas ({regions.length} {regions.length === 1 ? 'folha' : 'folhas'})
        </button>
      </div>

      {/* Modal ampliado mostrando exatamente como cada folha vai sair no PDF (com números e grade) */}
      {modalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(2, 6, 23, 0.92)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 16px',
              background: '#0f172a',
              borderBottom: '1px solid #1e293b',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong style={{ color: '#f8fafc', fontSize: 15 }}>
                Prévia de Impressão — {title} ({regions.length} {regions.length === 1 ? 'página de desenho' : 'páginas divididas'})
              </strong>
              <div style={{ color: '#94a3b8', fontSize: 12 }}>
                Confira as divisões: todas as bordas de corte estão travadas na linha da grade (sem cortar tacos ao meio).
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="mold-secondary-button"
                onClick={() => setModalZoom((z) => Math.max(0.6, +(z - 0.25).toFixed(2)))}
                title="Diminuir zoom"
              >
                <ZoomOut size={14} />
              </button>
              <span style={{ color: '#cbd5e1', fontSize: 12.5, minWidth: 44, textAlign: 'center' }}>
                {Math.round(modalZoom * 100)}%
              </span>
              <button
                type="button"
                className="mold-secondary-button"
                onClick={() => setModalZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                title="Aumentar zoom"
              >
                <ZoomIn size={14} />
              </button>
              <button type="button" className="mold-secondary-button" onClick={() => setModalOpen(false)}>
                <X size={15} /> Fechar prévia
              </button>
            </div>
          </div>

          <div
            style={{
              flex: 1,
              overflow: 'auto',
              padding: 20,
              display: 'grid',
              gridTemplateColumns: gridCols > 1 ? `repeat(${Math.min(gridCols, 4)}, minmax(260px, 1fr))` : 'minmax(320px, 860px)',
              justifyContent: 'center',
              gap: 20,
              alignContent: 'start',
            }}
          >
            {regions.map((region, idx) => (
              <div
                key={idx}
                style={{
                  background: '#ffffff',
                  borderRadius: 6,
                  padding: 16,
                  boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  alignItems: 'center',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    display: 'flex',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid #e2e8f0',
                    paddingBottom: 6,
                    color: '#0f172a',
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  <span>{title}</span>
                  <span style={{ color: '#475569', fontWeight: 600 }}>
                    {region.label} · {fmtRegionDims(region)}
                  </span>
                </div>
                <PreviewSheetThumb
                  region={region}
                  maxPx={Math.round(720 * modalZoom)}
                  drawNumbers={true}
                  opts={drawOpts}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
