import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BALAO_COLOR_PALETTES,
  bresenhamLine,
  rectangleCells,
} from '../lib/balaoProjetoPalettes';
import {
  createDefaultTaqueadoGrid,
  floodFillTaqueadoGrid,
  getOrCreateTaqueadoGrid,
  hitTestTaqueadoSurface,
  isPolarTaqueadoSurface,
  paintTaqueadoPoints,
  renderTaqueadoSurfaceToCanvas,
  resizeTaqueadoGrid,
  summarizeTaqueadoColors,
  type TaqueadoSurface,
} from '../lib/biscoitoTaqueadoEngine';
import { createDefaultBiscoitoConfig, polarToCanvasPx } from '../lib/gaiolaPratoEngine';
import { numericFieldProps } from '../lib/numericInput';
import type { GaiolaPratoState, TaqueadoSurfaceGrid } from '../types';

type TaqueadoTool = 'pincel' | 'linha' | 'retangulo' | 'balde' | 'contagotas' | 'borracha';

interface TaqueadoSurfacePanelProps {
  surface: TaqueadoSurface;
  state: GaiolaPratoState;
  onChangeState: (next: GaiolaPratoState) => void;
  title: string;
  subtitle?: string;
  tacoCm?: number;
  onChangeTacoCm?: (val: number) => void;
  bainhaCm?: number;
  onChangeBainhaCm?: (val: number) => void;
  tacoSeamCm?: number;
  onChangeTacoSeamCm?: (val: number) => void;
  onSyncDimensionsToTaco?: (perimCm: number, heightCm: number) => void;
  onDownloadMoldeTaqueado?: () => void;
}

export const TaqueadoSurfacePanel: React.FC<TaqueadoSurfacePanelProps> = ({
  surface,
  state,
  onChangeState,
  title,
  subtitle,
  tacoCm = 5,
  onChangeTacoCm,
  bainhaCm = 1,
  onChangeBainhaCm,
  tacoSeamCm = 0.5,
  onChangeTacoSeamCm,
  onSyncDimensionsToTaco,
  onDownloadMoldeTaqueado,
}) => {
  const [tool, setTool] = useState<TaqueadoTool>('pincel');
  const [paletteId, setPaletteId] = useState<string>(BALAO_COLOR_PALETTES[0].id);
  const [activeColor, setActiveColor] = useState<string>('#facc15');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [history, setHistory] = useState<GaiolaPratoState[]>([]);
  const [lineStart, setLineStart] = useState<[number, number] | null>(null);
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);

  const paintingRef = useRef(false);
  const lastCellRef = useRef<[number, number] | null>(null);
  const strokeSnapRef = useRef<GaiolaPratoState | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isPolarSurface = isPolarTaqueadoSurface(surface);
  const cfg = state.biscoitoConfig ?? createDefaultBiscoitoConfig();
  const grid = useMemo(() => getOrCreateTaqueadoGrid(state, surface), [state, surface]);
  const totalCols = Math.max(1, grid.repeats * grid.tacosPorRep);
  const rows = Math.max(1, grid.tacosAltura);
  const baseFill =
    state.tipo !== 'biscoito'
      ? state.baseColor || '#ffffff'
      : surface === 'cesto_cup'
        ? cfg.cestoBaseColor
        : surface === 'gaiola_side'
          ? cfg.biscoitoBaseColor
          : cfg.biscoitoTopBaseColor || cfg.biscoitoBaseColor || '#1e293b';

  const commitGrid = useCallback(
    (nextGrid: TaqueadoSurfaceGrid, pushUndo = true) => {
      if (pushUndo) {
        setHistory((h) => [...h.slice(-24), state]);
      }
      if (state.tipo !== 'biscoito') {
        const prevTaq = state.taqueadoConfig ?? {};
        const nextTaq = { ...prevTaq };
        if (surface === 'prato') {
          nextTaq.pratoTaqueado = nextGrid;
          nextTaq.pratoArtMode = 'taqueado';
        } else if (surface === 'gaiola_hat') {
          nextTaq.hatTaqueado = nextGrid;
          nextTaq.hatArtMode = 'taqueado';
        } else {
          nextTaq.sideTaqueado = nextGrid;
          nextTaq.sideArtMode = 'taqueado';
        }
        onChangeState({ ...state, taqueadoConfig: nextTaq });
        return;
      }

      const nextCfg = { ...cfg };
      if (surface === 'prato') {
        nextCfg.topTaqueado = nextGrid;
        nextCfg.topArtMode = 'taqueado';
        nextCfg.biscoitoRepeats = nextGrid.repeats;
      } else if (surface === 'gaiola_side') {
        nextCfg.sideTaqueado = nextGrid;
        nextCfg.sideArtMode = 'taqueado';
        nextCfg.biscoitoRepeats = nextGrid.repeats;
      } else {
        nextCfg.cestoTaqueado = nextGrid;
        nextCfg.cestoArtMode = 'taqueado';
        nextCfg.cestoRepeats = nextGrid.repeats;
        if (nextCfg.cestoShape && nextCfg.cestoShape !== 'round') {
          nextCfg.cestoSides = nextGrid.repeats;
        }
      }
      onChangeState({ ...state, biscoitoConfig: nextCfg });
    },
    [state, cfg, surface, onChangeState]
  );

  const handleUndo = () => {
    setLineStart(null);
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      onChangeState(prev);
      return h.slice(0, -1);
    });
  };

  useEffect(() => {
    setLineStart(null);
  }, [surface, tool]);

  // Dimensao do canvas do editor
  const canvasDims = useMemo(() => {
    if (isPolarSurface) return { w: 500, h: 500 };
    const ratio = totalCols / Math.max(1, rows);
    const w = Math.max(480, Math.min(760, Math.round(totalCols * 22)));
    const h = Math.max(220, Math.min(460, Math.round(w / Math.max(0.6, ratio))));
    return { w, h };
  }, [isPolarSurface, totalCols, rows]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderTaqueadoSurfaceToCanvas(canvas, surface, state, canvasDims.w, canvasDims.h);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Destaca celula sob o cursor ou pre-visualizacao de Linha/Retangulo
    const previewPts: Array<[number, number]> = [];
    if (lineStart && hoverCell) {
      if (tool === 'linha') {
        previewPts.push(...bresenhamLine(lineStart[0], lineStart[1], hoverCell[0], hoverCell[1]));
      } else if (tool === 'retangulo') {
        previewPts.push(...rectangleCells(lineStart[0], lineStart[1], hoverCell[0], hoverCell[1], true));
      }
    } else if (hoverCell) {
      previewPts.push(hoverCell);
    }

    if (previewPts.length > 0 && !isPolarSurface) {
      const cellW = canvasDims.w / totalCols;
      const cellH = canvasDims.h / rows;
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (const [cx, cy] of previewPts) {
        if (cx >= 0 && cx < totalCols && cy >= 0 && cy < rows) {
          ctx.strokeRect(cx * cellW + 1, cy * cellH + 1, Math.max(2, cellW - 2), Math.max(2, cellH - 2));
        }
      }
      ctx.restore();
    } else if (hoverCell && isPolarSurface) {
      const [cPx, cPy] = polarToCanvasPx([0, 0], canvasDims.w);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.font = 'bold 11px Inter, sans-serif';
      ctx.fillText(`Rep.${Math.floor(hoverCell[0] / grid.tacosPorRep) + 1} · T${(hoverCell[0] % grid.tacosPorRep) + 1}×${hoverCell[1] + 1}`, cPx - 35, cPy + 4);
      ctx.restore();
    }
  }, [surface, isPolarSurface, state, canvasDims, grid, totalCols, rows, hoverCell, lineStart, tool]);

  const pointerToCell = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const px = ((clientX - rect.left) / rect.width) * canvasDims.w;
      const py = ((clientY - rect.top) / rect.height) * canvasDims.h;
      if (isPolarSurface) {
        const half = canvasDims.w * 0.5;
        const rScale = half * (1 - 0.06);
        return hitTestTaqueadoSurface(surface, [(px - half) / rScale, (py - half) / rScale], state, grid);
      }
      const u = px / canvasDims.w;
      const v = 1 - py / canvasDims.h;
      return hitTestTaqueadoSurface(surface, [u, v], state, grid);
    },
    [canvasDims, surface, isPolarSurface, state, grid]
  );

  const eraseColorValue = grid.cutoutEmpty ? '' : baseFill;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const cell = pointerToCell(e.clientX, e.clientY);
    if (!cell) return;

    if (tool === 'contagotas') {
      const picked = grid.cells[cell[1] * totalCols + cell[0]];
      if (picked) setActiveColor(picked);
      setTool('pincel');
      return;
    }

    if (tool === 'balde') {
      const next = floodFillTaqueadoGrid(grid, cell[0], cell[1], activeColor);
      if (next !== grid) commitGrid(next, true);
      return;
    }

    if (tool === 'linha' || tool === 'retangulo') {
      if (!lineStart) {
        setLineStart(cell);
        return;
      }
      const pts =
        tool === 'linha'
          ? bresenhamLine(lineStart[0], lineStart[1], cell[0], cell[1])
          : rectangleCells(lineStart[0], lineStart[1], cell[0], cell[1], true);
      const next = paintTaqueadoPoints(grid, pts, activeColor);
      commitGrid(next, true);
      setLineStart(null);
      return;
    }

    // Pincel / Borracha
    strokeSnapRef.current = state;
    paintingRef.current = true;
    lastCellRef.current = cell;
    const colorToPaint = tool === 'borracha' ? eraseColorValue : activeColor;
    const next = paintTaqueadoPoints(grid, [cell], colorToPaint);
    if (next !== grid) commitGrid(next, false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cell = pointerToCell(e.clientX, e.clientY);
    setHoverCell(cell);
    if (!paintingRef.current || !cell) return;

    const colorToPaint = tool === 'borracha' ? eraseColorValue : activeColor;
    const prev = lastCellRef.current ?? cell;
    const pts = bresenhamLine(prev[0], prev[1], cell[0], cell[1]);
    lastCellRef.current = cell;
    const next = paintTaqueadoPoints(grid, pts, colorToPaint);
    if (next !== grid) commitGrid(next, false);
  };

  const finishStroke = () => {
    if (paintingRef.current && strokeSnapRef.current) {
      if (strokeSnapRef.current !== state) {
        setHistory((h) => [...h.slice(-24), strokeSnapRef.current!]);
      }
    }
    paintingRef.current = false;
    lastCellRef.current = null;
    strokeSnapRef.current = null;
  };

  const currentPalette = BALAO_COLOR_PALETTES.find((p) => p.id === paletteId) ?? BALAO_COLOR_PALETTES[0];
  const colorSummary = useMemo(() => summarizeTaqueadoColors(grid), [grid]);

  const applyDimChange = (nextRep: number, nextPorRep: number, nextAlt: number) => {
    const resized = resizeTaqueadoGrid(grid, nextRep, nextPorRep, nextAlt, baseFill);
    commitGrid(resized, true);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '12px', alignItems: 'start', width: '100%' }}>
      {/* Esquerda: Dimensoes do Taqueado + Ferramentas + Grade */}
      <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px', padding: '14px' }}>
        <div style={{ marginBottom: '10px' }}>
          <div style={{ fontSize: '0.96rem', fontWeight: 700, color: '#f8fafc' }}>{title}</div>
          {subtitle && <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: '2px' }}>{subtitle}</div>}
        </div>

        {/* Configuracao da Grade em Tacos por Repeticao */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', marginBottom: '10px', background: '#020617', padding: '8px', borderRadius: '9px', border: '1px solid #1e293b' }}>
          <label className="auth-field" style={{ marginTop: 0 }}>
            <span style={{ fontSize: '0.7rem' }}>Repetições (N)</span>
            <input
              type="number"
              min={2}
              max={24}
              step={1}
              data-testid="taqueado-repeats-input"
              {...numericFieldProps(
                grid.repeats,
                (val) => {
                  const n = typeof val === 'function' ? val(grid.repeats) : val;
                  applyDimChange(Math.max(2, Math.min(24, Math.round(n || 4))), grid.tacosPorRep, grid.tacosAltura);
                },
                2
              )}
            />
          </label>
          <label className="auth-field" style={{ marginTop: 0 }}>
            <span style={{ fontSize: '0.7rem' }}>Tacos / Repet.</span>
            <input
              type="number"
              min={2}
              max={24}
              step={1}
              data-testid="taqueado-tacos-rep-input"
              {...numericFieldProps(
                grid.tacosPorRep,
                (val) => {
                  const n = typeof val === 'function' ? val(grid.tacosPorRep) : val;
                  applyDimChange(grid.repeats, Math.max(2, Math.min(24, Math.round(n || 4))), grid.tacosAltura);
                },
                2
              )}
            />
          </label>
          <label className="auth-field" style={{ marginTop: 0 }}>
            <span style={{ fontSize: '0.7rem' }}>{isPolarSurface ? 'Tacos Raio' : 'Tacos Altura'}</span>
            <input
              type="number"
              min={2}
              max={32}
              step={1}
              data-testid="taqueado-tacos-alt-input"
              {...numericFieldProps(
                grid.tacosAltura,
                (val) => {
                  const n = typeof val === 'function' ? val(grid.tacosAltura) : val;
                  applyDimChange(grid.repeats, grid.tacosPorRep, Math.max(2, Math.min(32, Math.round(n || 4))));
                },
                2
              )}
            />
          </label>
        </div>

        {/* Ferramentas do Taqueado */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '10px' }}>
          {(
            [
              ['pincel', 'Pincel (Taquinho)'],
              ['linha', 'Linha Reta'],
              ['retangulo', 'Retângulo'],
              ['balde', 'Balde (Preencher)'],
              ['contagotas', 'Conta-gotas'],
              ['borracha', grid.cutoutEmpty ? 'Borracha (Recortar)' : 'Borracha (Fundo)'],
            ] as Array<[TaqueadoTool, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`taqueado-tool-${id}`}
              onClick={() => setTool(id)}
              style={{
                padding: '5px 9px',
                borderRadius: '7px',
                fontSize: '0.76rem',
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
              padding: '5px 9px',
              borderRadius: '7px',
              fontSize: '0.76rem',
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
            onClick={() => commitGrid(createDefaultTaqueadoGrid(grid.repeats, grid.tacosPorRep, grid.tacosAltura, baseFill), true)}
            style={{
              padding: '5px 9px',
              borderRadius: '7px',
              fontSize: '0.76rem',
              fontWeight: 600,
              cursor: 'pointer',
              border: '1px solid #7f1d1d',
              background: '#450a0a',
              color: '#fecaca',
            }}
          >
            Limpar Grade
          </button>
        </div>

        {/* Zoom + Coordenada atual */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', fontSize: '0.72rem', color: '#94a3b8' }}>
          <span>
            Grade: <strong>{totalCols} × {rows}</strong> ({totalCols * rows} tacos · {grid.repeats} rep. × {grid.tacosPorRep} tacos)
          </span>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <button type="button" className="btn-secondary" style={{ padding: '2px 7px', fontSize: '0.72rem' }} onClick={() => setZoomPct((z) => Math.max(70, z - 15))}>
              -
            </button>
            <span>{zoomPct}%</span>
            <button type="button" className="btn-secondary" style={{ padding: '2px 7px', fontSize: '0.72rem' }} onClick={() => setZoomPct((z) => Math.min(200, z + 15))}>
              +
            </button>
          </div>
        </div>

        <div
          style={{
            background: '#020617',
            padding: '10px',
            borderRadius: '10px',
            border: '1px solid #1e293b',
            overflow: 'auto',
            maxHeight: '460px',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <canvas
            ref={canvasRef}
            width={canvasDims.w}
            height={canvasDims.h}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerLeave={() => {
              setHoverCell(null);
              finishStroke();
            }}
            style={{
              width: `${zoomPct}%`,
              maxWidth: zoomPct === 100 ? '100%' : 'none',
              aspectRatio: `${canvasDims.w} / ${canvasDims.h}`,
              borderRadius: '6px',
              cursor: tool === 'balde' ? 'cell' : 'crosshair',
              touchAction: 'none',
              imageRendering: isPolarSurface ? 'auto' : 'pixelated',
            }}
          />
        </div>
      </div>

      {/* Direita: Paletas + Opcoes de Espelho/Grade + Contagem de Tacos */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f8fafc', marginBottom: '6px' }}>
            Paleta de Cores (Estilo Projeto de Balão)
          </div>
          <select
            value={paletteId}
            onChange={(e) => setPaletteId(e.target.value)}
            style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', background: '#020617', color: '#f8fafc', border: '1px solid #334155', marginBottom: '8px', fontSize: '0.76rem' }}
          >
            {BALAO_COLOR_PALETTES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '8px' }}>
            {currentPalette.colors.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Taco cor ${hex}`}
                onClick={() => {
                  setActiveColor(hex);
                  if (tool === 'borracha' || tool === 'contagotas') setTool('pincel');
                }}
                style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '5px',
                  background: hex,
                  border: activeColor.toLowerCase() === hex.toLowerCase() ? '2px solid #38bdf8' : '1px solid #475569',
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>

          <label style={{ fontSize: '0.74rem', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '8px' }}>
            Cor personalizada:
            <input type="color" value={activeColor} onChange={(e) => setActiveColor(e.target.value)} />
            <code style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{activeColor}</code>
          </label>
        </div>

        <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f8fafc', marginBottom: '2px' }}>
            Comportamento das Repetições
          </div>
          <label style={{ fontSize: '0.76rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={grid.mirrorRepeats !== false}
              onChange={(e) => commitGrid({ ...grid, mirrorRepeats: e.target.checked }, false)}
            />
            Repetir pintura em todas as {grid.repeats} repetições
          </label>
          <label style={{ fontSize: '0.76rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={Boolean(grid.mirrorWithinRep)}
              onChange={(e) => commitGrid({ ...grid, mirrorWithinRep: e.target.checked }, false)}
            />
            Espelhar simétrico dentro da repetição
          </label>
          <label style={{ fontSize: '0.76rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={grid.showGrid !== false}
              onChange={(e) => commitGrid({ ...grid, showGrid: e.target.checked }, false)}
            />
            Mostrar grade de tacos
          </label>
          <label style={{ fontSize: '0.76rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={Boolean(grid.showNumbers)}
              onChange={(e) => commitGrid({ ...grid, showNumbers: e.target.checked }, false)}
            />
            Numerar tacos na grade (1..{grid.tacosPorRep})
          </label>
          <label style={{ fontSize: '0.76rem', color: '#fde047', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              checked={Boolean(grid.cutoutEmpty)}
              onChange={(e) => commitGrid({ ...grid, cutoutEmpty: e.target.checked }, false)}
            />
            Recortar tacos apagados no 3D (vazado)
          </label>
        </div>

        <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '12px', padding: '12px' }}>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#93c5fd', marginBottom: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <span>Contagem de Tacos por Cor</span>
            <span style={{ fontSize: '0.74rem', color: '#f8fafc', background: '#1e293b', padding: '2px 7px', borderRadius: '999px' }}>
              Total: {colorSummary.reduce((sum, e) => sum + e.count, 0).toLocaleString('pt-BR')} tacos
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
            {colorSummary.map((entry) => (
              <span
                key={entry.color}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '0.72rem',
                  background: '#020617',
                  border: '1px solid #1e293b',
                  padding: '3px 7px',
                  borderRadius: '6px',
                  color: '#e2e8f0',
                }}
              >
                <span style={{ width: 9, height: 9, borderRadius: 2, background: entry.color, border: '1px solid rgba(255,255,255,0.35)' }} />
                {entry.count} ({entry.pct}%)
              </span>
            ))}
          </div>
        </div>

        {(onDownloadMoldeTaqueado || onChangeTacoCm) && (
          <div style={{ background: '#0f172a', border: '1px solid rgba(34, 197, 94, 0.35)', borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#86efac' }}>
              Molde Taqueado Pronto 1:1 (c/ Bainha)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
              {onChangeTacoCm && (
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.68rem' }}>Taco (cm)</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    step={0.5}
                    data-testid="taqueado-taco-size-cm"
                    {...numericFieldProps(tacoCm, (a) => onChangeTacoCm(typeof a === 'function' ? a(tacoCm) : a), 1)}
                  />
                </label>
              )}
              {onChangeBainhaCm && (
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.68rem' }}>Bainha (cm)</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.2}
                    data-testid="taqueado-bainha-cm"
                    {...numericFieldProps(bainhaCm, (a) => onChangeBainhaCm(typeof a === 'function' ? a(bainhaCm) : a), 0)}
                  />
                </label>
              )}
              {onChangeTacoSeamCm && (
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.68rem' }}>Sobrep. Taco</span>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    step={0.1}
                    data-testid="taqueado-seam-cm"
                    {...numericFieldProps(tacoSeamCm, (a) => onChangeTacoSeamCm(typeof a === 'function' ? a(tacoSeamCm) : a), 0)}
                  />
                </label>
              )}
            </div>

            {onSyncDimensionsToTaco && !isPolarSurface && (
              <button
                type="button"
                className="btn-secondary"
                data-testid="taqueado-sync-exact-size"
                style={{ fontSize: '0.72rem', padding: '6px 8px' }}
                onClick={() => onSyncDimensionsToTaco(totalCols * Math.max(1, tacoCm), rows * Math.max(1, tacoCm))}
              >
                Ajustar medida da peça ao taco ({(totalCols * Math.max(1, tacoCm)).toFixed(0)} × {(rows * Math.max(1, tacoCm)).toFixed(0)} cm)
              </button>
            )}

            {onDownloadMoldeTaqueado && (
              <button
                type="button"
                data-testid="taqueado-direct-download-mold"
                className="mold-save-button"
                style={{ background: '#16a34a' }}
                onClick={onDownloadMoldeTaqueado}
              >
                Baixar Molde Taqueado Pronto 1:1 c/ Bainha
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
