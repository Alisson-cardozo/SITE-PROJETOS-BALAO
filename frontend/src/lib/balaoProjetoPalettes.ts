export interface BalaoColorPalettePreset {
  id: string;
  label: string;
  colors: string[];
}

export const BALAO_COLOR_PALETTES: BalaoColorPalettePreset[] = [
  {
    id: 'classico',
    label: 'Baloeiro Clássico',
    colors: [
      '#ffffff', '#f8fafc', '#cbd5e1', '#64748b', '#1e293b', '#000000',
      '#ef4444', '#b91c1c', '#f97316', '#facc15', '#22c55e', '#15803d',
      '#06b6d4', '#2563eb', '#1e3a8a', '#9333ea', '#ec4899', '#92400e',
    ],
  },
  {
    id: 'fogo',
    label: 'Fogo & Quentes',
    colors: [
      '#450a0a', '#7f1d1d', '#991b1b', '#dc2626', '#ef4444', '#ff0000',
      '#ea580c', '#f97316', '#fb923c', '#fdba74', '#f59e0b', '#fbbf24',
      '#facc15', '#fde047', '#fef08a', '#fffbeb', '#111827', '#000000',
    ],
  },
  {
    id: 'oceano',
    label: 'Oceano & Frios',
    colors: [
      '#020617', '#0f172a', '#1e1b4b', '#1e3a8a', '#1d4ed8', '#2563eb',
      '#3b82f6', '#0ea5e9', '#38bdf8', '#7dd3fc', '#06b6d4', '#14b8a6',
      '#10b981', '#34d399', '#6366f1', '#8b5cf6', '#c4b5fd', '#ffffff',
    ],
  },
  {
    id: 'neon',
    label: 'Neon & Vibrantes',
    colors: [
      '#000000', '#ffffff', '#ff0055', '#ff007f', '#ff1493', '#ff00ff',
      '#a855f7', '#7c3aed', '#00f5d4', '#00bbf9', '#00ffff', '#39ff14',
      '#66ff00', '#ffff00', '#fff700', '#ff5f1f', '#ff6b00', '#ffbe0b',
    ],
  },
  {
    id: 'pastel',
    label: 'Pastel & Suaves',
    colors: [
      '#ffffff', '#fdf2f8', '#fbcfe8', '#f9a8d4', '#fae8ff', '#e9d5ff',
      '#ddd6fe', '#dbeafe', '#bfdbfe', '#cffafe', '#a7f3d0', '#bbf7d0',
      '#fef9c3', '#fde68a', '#fed7aa', '#fecaca', '#cbd5e1', '#475569',
    ],
  },
];

export type BalaoTool =
  | 'pincel'
  | 'borracha'
  | 'balde'
  | 'linha'
  | 'retangulo'
  | 'contagotas'
  | 'selecao'
  | 'mover';

export function bresenhamLine(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  for (;;) {
    points.push([cx, cy]);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return points;
}

export function rectangleCells(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean
): Array<[number, number]> {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const pts: Array<[number, number]> = [];
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (filled || x === minX || x === maxX || y === minY || y === maxY) {
        pts.push([x, y]);
      }
    }
  }
  return pts;
}

export function expandBrushOffsets(brushSize: number): Array<[number, number]> {
  const size = Math.max(1, Math.min(9, Math.floor(brushSize)));
  const start = -Math.floor((size - 1) / 2);
  const offsets: Array<[number, number]> = [];
  for (let dy = 0; dy < size; dy += 1) {
    for (let dx = 0; dx < size; dx += 1) {
      offsets.push([start + dx, start + dy]);
    }
  }
  return offsets;
}

export interface MirrorStampOptions {
  gridWidth: number;
  gridHeight: number;
  tacosPorGomo: number;
  mirrorGomos: boolean;
  mirrorH: boolean;
  mirrorV: boolean;
  mode: 'balao' | 'grade-livre';
}

/**
 * Dado um ponto (x, y) pintado pelo pincel, retorna TODAS as coordenadas
 * afetadas considerando tamanho do pincel, espelhamento horizontal/vertical
 * e repeticao ao vivo por gomo (modo nao corrido).
 */
export function resolveAffectedPoints(
  cx: number,
  cy: number,
  brushSize: number,
  opts: MirrorStampOptions
): Array<[number, number]> {
  const offsets = expandBrushOffsets(brushSize);
  const seen = new Set<number>();
  const out: Array<[number, number]> = [];
  const { gridWidth, gridHeight, tacosPorGomo, mirrorGomos, mirrorH, mirrorV, mode } = opts;

  const pushPoint = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= gridWidth || py >= gridHeight) return;
    const key = py * gridWidth + px;
    if (seen.has(key)) return;
    seen.add(key);
    out.push([px, py]);
  };

  const useGomoMirror = mode === 'balao' && mirrorGomos && tacosPorGomo > 0;
  const gomoSpan = Math.max(1, tacosPorGomo);

  for (const [ox, oy] of offsets) {
    const bx = cx + ox;
    const by = cy + oy;
    if (bx < 0 || by < 0 || bx >= gridWidth || by >= gridHeight) continue;

    // Coordenadas X base (original + espelho horizontal)
    const xVariants: number[] = [bx];
    if (mirrorH) {
      if (useGomoMirror) {
        const gomoIdx = Math.floor(bx / gomoSpan);
        const relX = bx % gomoSpan;
        xVariants.push(gomoIdx * gomoSpan + (gomoSpan - 1 - relX));
      } else {
        xVariants.push(gridWidth - 1 - bx);
      }
    }

    // Coordenadas Y base (original + espelho vertical)
    const yVariants: number[] = mirrorV ? [by, gridHeight - 1 - by] : [by];

    for (const vx of xVariants) {
      for (const vy of yVariants) {
        if (useGomoMirror) {
          const relX = ((vx % gomoSpan) + gomoSpan) % gomoSpan;
          for (let gx = relX; gx < gridWidth; gx += gomoSpan) {
            pushPoint(gx, vy);
          }
        } else {
          pushPoint(vx, vy);
        }
      }
    }
  }

  return out;
}

export function floodFillCells(
  colors: string[],
  gridWidth: number,
  gridHeight: number,
  startX: number,
  startY: number,
  fillColor: string,
  opts: MirrorStampOptions
): number[] {
  if (startX < 0 || startY < 0 || startX >= gridWidth || startY >= gridHeight) return [];
  const targetColor = colors[startY * gridWidth + startX];
  if (targetColor === fillColor) return [];

  const useGomoMirror = opts.mode === 'balao' && opts.mirrorGomos && opts.tacosPorGomo > 0;
  const gomoSpan = Math.max(1, opts.tacosPorGomo);
  const visited = new Uint8Array(gridWidth * gridHeight);
  const queue: number[] = [startY * gridWidth + startX];
  visited[startY * gridWidth + startX] = 1;
  const filledIndices = new Set<number>();

  // Em modo "repeticao por gomo", restringimos o balde ao gomo clicado e replicamos
  // o resultado nos demais gomos para nunca vazar sem querer pro lado.
  const startGomo = Math.floor(startX / gomoSpan);
  const minBoundX = useGomoMirror ? startGomo * gomoSpan : 0;
  const maxBoundX = useGomoMirror ? Math.min(gridWidth - 1, (startGomo + 1) * gomoSpan - 1) : gridWidth - 1;

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const x = idx % gridWidth;
    const y = Math.floor(idx / gridWidth);

    const expanded = resolveAffectedPoints(x, y, 1, opts);
    for (const [ex, ey] of expanded) {
      filledIndices.add(ey * gridWidth + ex);
    }

    const neighbors: Array<[number, number]> = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < minBoundX || nx > maxBoundX || ny < 0 || ny >= gridHeight) continue;
      const nIdx = ny * gridWidth + nx;
      if (visited[nIdx]) continue;
      if (colors[nIdx] !== targetColor) continue;
      visited[nIdx] = 1;
      queue.push(nIdx);
    }
  }

  return Array.from(filledIndices);
}
