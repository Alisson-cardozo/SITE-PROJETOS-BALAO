import type { BiscoitoCestoConfig, GaiolaPratoState, TaqueadoSurfaceGrid } from '../types';
import {
  createDefaultBiscoitoConfig,
  getEffectiveInnerRatio,
  getEffectivePolarSides,
  polarToCanvasPx,
} from './gaiolaPratoEngine';

export type TaqueadoSurface = 'prato' | 'gaiola_side' | 'gaiola_hat' | 'cesto_cup';

export function isPolarTaqueadoSurface(surface: TaqueadoSurface): boolean {
  return surface === 'prato' || surface === 'gaiola_hat';
}

export interface TaqueadoColorSummaryEntry {
  color: string;
  count: number;
  pct: number;
}

export function createDefaultTaqueadoGrid(
  repeats: number,
  tacosPorRep: number,
  tacosAltura: number,
  fillColor = '#1e293b'
): TaqueadoSurfaceGrid {
  const rep = Math.max(2, Math.min(24, Math.round(repeats || 4)));
  const colsPerRep = Math.max(2, Math.min(24, Math.round(tacosPorRep || 8)));
  const rows = Math.max(2, Math.min(32, Math.round(tacosAltura || 8)));
  const total = rep * colsPerRep * rows;
  return {
    repeats: rep,
    tacosPorRep: colsPerRep,
    tacosAltura: rows,
    cells: Array<string>(total).fill(fillColor),
    showGrid: true,
    showNumbers: false,
    mirrorRepeats: true,
    mirrorWithinRep: false,
    cutoutEmpty: false,
  };
}

export function getOrCreateTaqueadoGrid(state: GaiolaPratoState, surface: TaqueadoSurface): TaqueadoSurfaceGrid {
  if (state.tipo !== 'biscoito') {
    const tCfg = state.taqueadoConfig;
    const defaultReps = state.sides >= 24 ? 8 : Math.max(3, state.sides);
    const fillColor = state.baseColor || '#ffffff';
    if (surface === 'prato') {
      if (tCfg?.pratoTaqueado && tCfg.pratoTaqueado.cells.length > 0) return tCfg.pratoTaqueado;
      return createDefaultTaqueadoGrid(defaultReps, 6, 5, fillColor);
    }
    if (surface === 'gaiola_hat') {
      if (tCfg?.hatTaqueado && tCfg.hatTaqueado.cells.length > 0) return tCfg.hatTaqueado;
      return createDefaultTaqueadoGrid(defaultReps, 6, 5, fillColor);
    }
    if (tCfg?.sideTaqueado && tCfg.sideTaqueado.cells.length > 0) return tCfg.sideTaqueado;
    return createDefaultTaqueadoGrid(defaultReps, 6, Math.max(4, state.gaiolaDivisoes || 5), fillColor);
  }

  const cfg = state.biscoitoConfig ?? createDefaultBiscoitoConfig();
  if (surface === 'prato') {
    if (cfg.topTaqueado && cfg.topTaqueado.cells.length > 0) return cfg.topTaqueado;
    return createDefaultTaqueadoGrid(
      cfg.biscoitoRepeats || 8,
      6,
      5,
      cfg.biscoitoTopBaseColor || cfg.biscoitoBaseColor || '#1e293b'
    );
  }
  if (surface === 'gaiola_side') {
    if (cfg.sideTaqueado && cfg.sideTaqueado.cells.length > 0) return cfg.sideTaqueado;
    return createDefaultTaqueadoGrid(
      cfg.biscoitoRepeats || 8,
      6,
      Math.max(4, Math.min(16, Math.round((cfg.alturaBiscoitoCm || 15) / 3))),
      cfg.biscoitoBaseColor || '#1e293b'
    );
  }
  if (cfg.cestoTaqueado && cfg.cestoTaqueado.cells.length > 0) return cfg.cestoTaqueado;
  return createDefaultTaqueadoGrid(
    cfg.cestoRepeats || 8,
    6,
    8,
    cfg.cestoBaseColor || '#0f172a'
  );
}

export function isTaqueadoActiveForSurface(
  cfgOrState: BiscoitoCestoConfig | GaiolaPratoState | undefined,
  surface: TaqueadoSurface
): boolean {
  if (!cfgOrState) return false;
  if ('tipo' in cfgOrState) {
    if (cfgOrState.tipo === 'biscoito') {
      return isTaqueadoActiveForSurface(cfgOrState.biscoitoConfig, surface);
    }
    const tCfg = cfgOrState.taqueadoConfig;
    if (!tCfg) return false;
    if (surface === 'prato') return tCfg.pratoArtMode === 'taqueado';
    if (surface === 'gaiola_side') return tCfg.sideArtMode === 'taqueado';
    if (surface === 'gaiola_hat') return tCfg.hatArtMode === 'taqueado';
    return false;
  }
  if (surface === 'prato') return cfgOrState.topArtMode === 'taqueado';
  if (surface === 'gaiola_side') return cfgOrState.sideArtMode === 'taqueado';
  if (surface === 'cesto_cup') return cfgOrState.cestoArtMode === 'taqueado';
  return false;
}

export function resizeTaqueadoGrid(
  prev: TaqueadoSurfaceGrid,
  nextRepeats: number,
  nextTacosPorRep: number,
  nextTacosAltura: number,
  fillColor: string
): TaqueadoSurfaceGrid {
  const rep = Math.max(2, Math.min(24, Math.round(nextRepeats)));
  const colsPerRep = Math.max(2, Math.min(24, Math.round(nextTacosPorRep)));
  const rows = Math.max(2, Math.min(32, Math.round(nextTacosAltura)));
  const oldW = Math.max(1, prev.repeats * prev.tacosPorRep);
  const nextW = rep * colsPerRep;
  const cells = Array<string>(nextW * rows).fill(fillColor);
  const mirror = prev.mirrorRepeats !== false;

  for (let y = 0; y < rows; y += 1) {
    if (y >= prev.tacosAltura) continue;
    for (let x = 0; x < nextW; x += 1) {
      if (mirror) {
        const srcCol = x % colsPerRep;
        if (srcCol < prev.tacosPorRep) {
          cells[y * nextW + x] = prev.cells[y * oldW + srcCol] ?? fillColor;
        }
      } else if (x < oldW) {
        cells[y * nextW + x] = prev.cells[y * oldW + x] ?? fillColor;
      }
    }
  }

  return {
    ...prev,
    repeats: rep,
    tacosPorRep: colsPerRep,
    tacosAltura: rows,
    cells,
  };
}

export function expandTaqueadoCoords(
  grid: TaqueadoSurfaceGrid,
  x: number,
  y: number
): Array<[number, number]> {
  const totalW = grid.repeats * grid.tacosPorRep;
  if (x < 0 || x >= totalW || y < 0 || y >= grid.tacosAltura) return [];

  const localX = ((x % grid.tacosPorRep) + grid.tacosPorRep) % grid.tacosPorRep;
  const repIdx = Math.floor(x / grid.tacosPorRep);
  const localXs = grid.mirrorWithinRep
    ? Array.from(new Set([localX, grid.tacosPorRep - 1 - localX]))
    : [localX];

  const out: Array<[number, number]> = [];
  if (grid.mirrorRepeats !== false) {
    for (let r = 0; r < grid.repeats; r += 1) {
      for (const lx of localXs) {
        out.push([r * grid.tacosPorRep + lx, y]);
      }
    }
  } else {
    for (const lx of localXs) {
      out.push([repIdx * grid.tacosPorRep + lx, y]);
    }
  }
  return out;
}

export function paintTaqueadoPoints(
  grid: TaqueadoSurfaceGrid,
  points: Array<[number, number]>,
  color: string
): TaqueadoSurfaceGrid {
  const totalW = grid.repeats * grid.tacosPorRep;
  const nextCells = [...grid.cells];
  let changed = false;

  for (const [px, py] of points) {
    for (const [tx, ty] of expandTaqueadoCoords(grid, px, py)) {
      const idx = ty * totalW + tx;
      if (nextCells[idx] !== color) {
        nextCells[idx] = color;
        changed = true;
      }
    }
  }

  return changed ? { ...grid, cells: nextCells } : grid;
}

export function floodFillTaqueadoGrid(
  grid: TaqueadoSurfaceGrid,
  startX: number,
  startY: number,
  fillColor: string
): TaqueadoSurfaceGrid {
  const totalW = grid.repeats * grid.tacosPorRep;
  const rows = grid.tacosAltura;
  if (startX < 0 || startX >= totalW || startY < 0 || startY >= rows) return grid;

  const targetColor = grid.cells[startY * totalW + startX];
  if (targetColor === fillColor) return grid;

  // Quando espelhar repeticoes estiver ativo, preenche dentro do modulo e replica em todas
  const boundX0 = grid.mirrorRepeats !== false ? Math.floor(startX / grid.tacosPorRep) * grid.tacosPorRep : 0;
  const boundX1 = grid.mirrorRepeats !== false ? boundX0 + grid.tacosPorRep - 1 : totalW - 1;

  const visited = new Uint8Array(totalW * rows);
  const stack: Array<[number, number]> = [[startX, startY]];
  const filledPoints: Array<[number, number]> = [];

  while (stack.length > 0) {
    const [cx, cy] = stack.pop()!;
    const idx = cy * totalW + cx;
    if (visited[idx] || grid.cells[idx] !== targetColor) continue;
    visited[idx] = 1;
    filledPoints.push([cx, cy]);

    if (cx > boundX0) stack.push([cx - 1, cy]);
    if (cx < boundX1) stack.push([cx + 1, cy]);
    if (cy > 0) stack.push([cx, cy - 1]);
    if (cy < rows - 1) stack.push([cx, cy + 1]);
  }

  return paintTaqueadoPoints(grid, filledPoints, fillColor);
}

export function summarizeTaqueadoColors(grid: TaqueadoSurfaceGrid): TaqueadoColorSummaryEntry[] {
  const counts = new Map<string, number>();
  let totalPainted = 0;
  for (const c of grid.cells) {
    if (!c) continue;
    totalPainted += 1;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const denom = Math.max(1, totalPainted);
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([color, count]) => ({
      color,
      count,
      pct: Math.round((count / denom) * 1000) / 10,
    }));
}

function polygonRadiusAtAngle(angleFromTopCw: number, sides: number): number {
  if (sides >= 24) return 1;
  const sec = (Math.PI * 2) / sides;
  const local = ((angleFromTopCw % sec) + sec) % sec;
  const half = sec * 0.5;
  return Math.cos(half) / Math.max(0.2, Math.cos(local - half));
}

export function hitTestTaqueadoSurface(
  surface: TaqueadoSurface,
  normPt: [number, number],
  state: GaiolaPratoState,
  grid: TaqueadoSurfaceGrid
): [number, number] | null {
  const totalCols = Math.max(1, grid.repeats * grid.tacosPorRep);
  const rows = Math.max(1, grid.tacosAltura);

  if (surface === 'prato' || surface === 'gaiola_hat') {
    const innerR = surface === 'gaiola_hat' ? 0 : getEffectiveInnerRatio(state);
    const sides =
      surface === 'gaiola_hat'
        ? state.sides >= 24
          ? 8
          : Math.max(3, state.sides)
        : getEffectivePolarSides(state, 'prato');
    const angleCw = (Math.atan2(normPt[1], normPt[0]) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    const maxR = polygonRadiusAtAngle(angleCw, sides);
    const rNorm = Math.hypot(normPt[0], normPt[1]) / maxR;
    if (rNorm < innerR || rNorm > 1.01) return null;
    const col = Math.min(totalCols - 1, Math.max(0, Math.floor((angleCw / (Math.PI * 2)) * totalCols)));
    const rowFromInner = Math.min(rows - 1, Math.max(0, Math.floor(((rNorm - innerR) / Math.max(0.05, 1 - innerR)) * rows)));
    const row = rows - 1 - rowFromInner;
    return [col, row];
  }

  // Square [0..1] x [0..1]: u = 0..1 esquerda->direita, v = 0..1 baixo->cima (row 0 = topo)
  const [u, v] = normPt;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const col = Math.min(totalCols - 1, Math.max(0, Math.floor(u * totalCols)));
  const row = Math.min(rows - 1, Math.max(0, Math.floor((1 - v) * rows)));
  return [col, row];
}

export function renderTaqueadoSurfaceToCanvas(
  canvas: HTMLCanvasElement,
  surface: TaqueadoSurface,
  state: GaiolaPratoState,
  widthPx: number,
  heightPx: number,
  options?: {
    transparentOutside?: boolean;
    omitGridHelpers?: boolean;
    tileIndex?: number;
  }
) {
  if (canvas.width !== widthPx || canvas.height !== heightPx) {
    canvas.width = widthPx;
    canvas.height = heightPx;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const grid = getOrCreateTaqueadoGrid(state, surface);
  const totalCols = Math.max(1, grid.repeats * grid.tacosPorRep);
  const rows = Math.max(1, grid.tacosAltura);
  const showGrid = !options?.omitGridHelpers && grid.showGrid !== false;

  ctx.clearRect(0, 0, widthPx, heightPx);

  if (surface === 'prato' || surface === 'gaiola_hat') {
    const sizePx = Math.min(widthPx, heightPx);
    const polarSides =
      surface === 'gaiola_hat'
        ? state.sides >= 24
          ? 8
          : Math.max(3, state.sides)
        : getEffectivePolarSides(state, 'prato');
    const innerRatio = surface === 'gaiola_hat' ? 0 : getEffectiveInnerRatio(state);
    const [cx, cy] = polarToCanvasPx([0, 0], sizePx);
    const [rx] = polarToCanvasPx([1, 0], sizePx);
    const outerRadiusPx = Math.abs(rx - cx);

    if (!options?.transparentOutside) {
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, sizePx, sizePx);
    }

    for (let row = 0; row < rows; row += 1) {
      const tOut = 1 - row / rows;
      const tIn = 1 - (row + 1) / rows;
      const rOutFrac = innerRatio + tOut * (1 - innerRatio);
      const rInFrac = innerRatio + tIn * (1 - innerRatio);

      for (let col = 0; col < totalCols; col += 1) {
        const color = grid.cells[row * totalCols + col];
        if (!color && (options?.transparentOutside || grid.cutoutEmpty)) continue;
        const a0 = -Math.PI / 2 + (col / totalCols) * Math.PI * 2;
        const a1 = -Math.PI / 2 + ((col + 1) / totalCols) * Math.PI * 2;
        const s0 = polygonRadiusAtAngle((col / totalCols) * Math.PI * 2, polarSides);
        const s1 = polygonRadiusAtAngle(((col + 1) / totalCols) * Math.PI * 2, polarSides);

        ctx.beginPath();
        if (polarSides >= 24) {
          ctx.arc(cx, cy, outerRadiusPx * rOutFrac, a0, a1, false);
          ctx.arc(cx, cy, outerRadiusPx * rInFrac, a1, a0, true);
        } else {
          ctx.moveTo(cx + Math.cos(a0) * outerRadiusPx * rOutFrac * s0, cy + Math.sin(a0) * outerRadiusPx * rOutFrac * s0);
          ctx.lineTo(cx + Math.cos(a1) * outerRadiusPx * rOutFrac * s1, cy + Math.sin(a1) * outerRadiusPx * rOutFrac * s1);
          ctx.lineTo(cx + Math.cos(a1) * outerRadiusPx * rInFrac * s1, cy + Math.sin(a1) * outerRadiusPx * rInFrac * s1);
          ctx.lineTo(cx + Math.cos(a0) * outerRadiusPx * rInFrac * s0, cy + Math.sin(a0) * outerRadiusPx * rInFrac * s0);
        }
        ctx.closePath();

        if (color) {
          ctx.fillStyle = color;
          ctx.fill();
        } else if (!options?.transparentOutside) {
          const checker = (col + row) & 1;
          ctx.fillStyle = checker ? '#0f172a' : '#090f1d';
          ctx.fill();
        }

        if (showGrid) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = Math.max(0.75, sizePx / 650);
          ctx.stroke();
        }
      }
    }

    // Borda de cada repeticao (setor radial)
    if (showGrid) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = Math.max(1.4, sizePx / 320);
      for (let r = 0; r < grid.repeats; r += 1) {
        const ang = -Math.PI / 2 + (r / grid.repeats) * Math.PI * 2;
        const s = polygonRadiusAtAngle((r / grid.repeats) * Math.PI * 2, polarSides);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * outerRadiusPx * innerRatio * s, cy + Math.sin(ang) * outerRadiusPx * innerRatio * s);
        ctx.lineTo(cx + Math.cos(ang) * outerRadiusPx * s, cy + Math.sin(ang) * outerRadiusPx * s);
        ctx.stroke();
      }
      ctx.restore();
    }
    return;
  }

  // Superficie retangular (Lateral do Biscoito ou Cesto)
  const tileIdx = options?.tileIndex;
  const colStart = tileIdx !== undefined ? tileIdx * grid.tacosPorRep : 0;
  const colCount = tileIdx !== undefined ? grid.tacosPorRep : totalCols;
  const cellW = widthPx / Math.max(1, colCount);
  const cellH = heightPx / Math.max(1, rows);

  for (let row = 0; row < rows; row += 1) {
    for (let c = 0; c < colCount; c += 1) {
      const col = colStart + c;
      const color = grid.cells[row * totalCols + col];
      const x = c * cellW;
      const y = row * cellH;

      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, Math.ceil(cellW), Math.ceil(cellH));
      } else if (!options?.transparentOutside && !grid.cutoutEmpty) {
        const checker = (c + row) & 1;
        ctx.fillStyle = checker ? '#0f172a' : '#090f1d';
        ctx.fillRect(x, y, Math.ceil(cellW), Math.ceil(cellH));
      } else if (!options?.transparentOutside) {
        const checker = (c + row) & 1;
        ctx.fillStyle = checker ? '#0b1220' : '#070b14';
        ctx.fillRect(x, y, Math.ceil(cellW), Math.ceil(cellH));
      }
    }
  }

  if (showGrid) {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    for (let c = 0; c <= colCount; c += 1) {
      const x = Math.round(c * cellW) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, heightPx);
      ctx.stroke();
    }
    for (let r = 0; r <= rows; r += 1) {
      const y = Math.round(r * cellH) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(widthPx, y);
      ctx.stroke();
    }

    // Divisores mais fortes entre cada repeticao
    if (tileIdx === undefined) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 2;
      for (let rep = 1; rep < grid.repeats; rep += 1) {
        const x = Math.round(rep * grid.tacosPorRep * cellW);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, heightPx);
        ctx.stroke();
      }
    }

    if (grid.showNumbers && cellW >= 16 && cellH >= 14) {
      ctx.font = `bold ${Math.max(8, Math.min(11, Math.floor(Math.min(cellW, cellH) * 0.45)))}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < colCount; c += 1) {
          const color = grid.cells[r * totalCols + (colStart + c)] || '#0f172a';
          const hex = color.replace('#', '');
          const n = parseInt(hex.length === 6 ? hex : '0f172a', 16) || 0;
          const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
          ctx.fillStyle = lum > 140 ? '#0f172a' : '#e2e8f0';
          ctx.fillText(String((c % grid.tacosPorRep) + 1), c * cellW + cellW / 2, r * cellH + cellH / 2);
        }
      }
    }
    ctx.restore();
  }
}
