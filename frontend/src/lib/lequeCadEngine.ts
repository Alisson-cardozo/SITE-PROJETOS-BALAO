import type { jsPDF } from 'jspdf';
import type { NormalizedVectorPath } from './artworkVectorizer';
import type { GomoGeometry } from './gomoWizardEngine';
import {
  computeSectorBleed,
  coneOrientation,
  lequeHalfNetAt,
  maxHalfNetOf,
  type FanSector,
  type LequeArtworkConfig,
  type LequeLayout,
  type LequeSectorBleed,
} from './lequeEngine';
import { coonsPoint, warpEdgesOf, type WarpEdges } from './warpGrid';

export type LequeSeamSide = 'both' | 'left' | 'right' | 'none';
export type LequeCadTool = 'pan' | 'spline' | 'polyline' | 'select' | 'delete-node' | 'erase';

export interface LequeCadPoint {
  /** Normalized across the visible gores of the sector (0 = left edge of gore 0, 1 = right edge of last gore). */
  u: number;
  /** Real height along the gomo in cm (0 = Boca .. geom.lengthCm = Bico). */
  yCm: number;
  /** Optional incoming cubic Bézier handle offset (in normalized u, yCm relative to this point). */
  inDu?: number;
  inDy?: number;
  /** Optional outgoing cubic Bézier handle offset (in normalized u, yCm relative to this point). */
  outDu?: number;
  outDy?: number;
  /** When true, no line/seam is drawn from the previous point to this point (shared border jump — avoids duplicate overlapping lines!). */
  breakBefore?: boolean;
}

export interface CadColorPreset {
  hex: string;
  name: string;
}

export const CAD_COLOR_PRESETS: CadColorPreset[] = [
  { hex: '#111827', name: 'Preto' },
  { hex: '#f8fafc', name: 'Branco' },
  { hex: '#2563eb', name: 'Azul Royal' },
  { hex: '#38bdf8', name: 'Azul Claro' },
  { hex: '#1e3a8a', name: 'Azul Marinho' },
  { hex: '#dc2626', name: 'Vermelho' },
  { hex: '#facc15', name: 'Amarelo' },
  { hex: '#16a34a', name: 'Verde Bandeira' },
  { hex: '#84cc16', name: 'Verde Limão' },
  { hex: '#f97316', name: 'Laranja' },
  { hex: '#ec4899', name: 'Pink' },
  { hex: '#9333ea', name: 'Roxo' },
  { hex: '#6b7280', name: 'Cinza' },
  { hex: '#92400e', name: 'Marrom' },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [128, 128, 128];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function isDarkHex(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum < 145;
}

export function resolvePortugueseColorName(hex: string | null | undefined): string {
  if (!hex) return '';
  const norm = hex.trim().toLowerCase();
  const exact = CAD_COLOR_PRESETS.find((c) => c.hex.toLowerCase() === norm);
  if (exact) return exact.name;
  const [r, g, b] = hexToRgb(norm);
  let best = CAD_COLOR_PRESETS[0];
  let bestDist = Infinity;
  for (const p of CAD_COLOR_PRESETS) {
    const [pr, pg, pb] = hexToRgb(p.hex);
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best.name;
}

export function computePolygonCentroid2D(pts: Array<[number, number]>): {
  cx: number;
  cy: number;
  width: number;
  height: number;
} {
  if (pts.length === 0) return { cx: 0, cy: 0, width: 0, height: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let area2 = 0;
  let cxSum = 0;
  let cySum = 0;
  let avgX = 0;
  let avgY = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % n];
    if (x0 < minX) minX = x0;
    if (x0 > maxX) maxX = x0;
    if (y0 < minY) minY = y0;
    if (y0 > maxY) maxY = y0;
    avgX += x0;
    avgY += y0;
    const cross = x0 * y1 - x1 * y0;
    area2 += cross;
    cxSum += (x0 + x1) * cross;
    cySum += (y0 + y1) * cross;
  }
  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  if (Math.abs(area2) > 1e-4) {
    const cx = cxSum / (3 * area2);
    const cy = cySum / (3 * area2);
    // Sanity check: keep centroid inside bounding box
    if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) {
      return { cx, cy, width, height };
    }
  }
  return { cx: avgX / n, cy: avgY / n, width, height };
}

export interface LequeCadCurve {
  id: string;
  /** Original cone index (0 = Boca .. totalCones-1 = Bico). */
  coneIndex: number;
  kind: 'bezier' | 'spline' | 'polyline';
  closed: boolean;
  /** When true, automatically mirrors across the fan center axis (u -> 1 - u): 1st gore <-> last gore. */
  mirror: boolean;
  color: string;
  /** Espessura da linha principal (1 .. 5, padrão 2) */
  strokeWidth?: number;
  /** Cor preenchida dentro deste contorno (null = sem preenchimento) */
  fillColor?: string | null;
  /** Nome da cor exibido dentro do contorno (automático ou personalizado) */
  colorName?: string;
  /** Exibir o nome da cor dentro deste contorno */
  showColorName?: boolean;
  /** Marcador interno para contornos gerados automaticamente da imagem */
  fromAuto?: boolean;
  points: LequeCadPoint[];
}

export type LequeConeSeamSide = 'both' | 'bottom' | 'top' | 'none';

export interface LequeCadConfig {
  /** Bainha lateral externa de fechamento do leque (PARA FORA do gomo da ponta) */
  goreSeamEnabled: boolean;
  goreSeamCm: number;
  goreSeamSide: LequeSeamSide;
  /** Bainha de união entre cones (PARA FORA nas divisões horizontais entre um cone e outro) */
  coneSeamEnabled: boolean;
  coneSeamCm: number;
  coneSeamSide: LequeConeSeamSide;
  /** Mostrar também guias internas entre os gomos do meio (opcional) */
  innerGoreSeamEnabled: boolean;
  /** Bainha bilateral do desenho (linha central na divisa + bainha para o lado A e/ou lado B) */
  artSeamEnabled: boolean;
  artSeamCm: number;
  artSeamSide: LequeSeamSide;
  /** Aplica bainha bilateral também nos contornos auto-vetorizados (se houver) */
  artSeamOnVectorPaths: boolean;
  /** Modo Espelho ativo (espelha do 1º gomo da ponta para o último gomo da outra ponta) */
  mirrorEnabled: boolean;
  /** Imã estilo AutoCAD nas divisões dos gomos, eixo central e nós */
  snapEnabled: boolean;
  /** Opacidade da imagem de fundo para facilitar o traçado por cima (0.15 .. 1) */
  artworkOpacity: number;
  /** Espessura padrão da linha (1 .. 5) */
  defaultStrokeWidth: number;
  /** Cor padrão de preenchimento para novas curvas (null = sem preenchimento) */
  defaultFillColor: string | null;
  /** Nome padrão da cor para novas curvas */
  defaultColorName: string;
  /** Mostrar preenchimento colorido dentro dos contornos (Desenho normal × Só risco) */
  showCurveFills: boolean;
  /** Mostrar nome da cor automaticamente dentro dos contornos */
  showColorNames: boolean;
  /** Opacidade do preenchimento colorido dentro dos contornos (0.2 .. 1) */
  fillOpacity: number;
  /** Curvas CAD criadas/editadas pelo usuário */
  curves: LequeCadCurve[];
}

export function createDefaultLequeCadConfig(bainhaLateralCm = 1): LequeCadConfig {
  const defSeam = Math.max(0.5, Math.min(3, Number(bainhaLateralCm) || 1));
  return {
    goreSeamEnabled: true,
    goreSeamCm: defSeam,
    goreSeamSide: 'both',
    coneSeamEnabled: true,
    coneSeamCm: defSeam,
    coneSeamSide: 'both',
    innerGoreSeamEnabled: false,
    artSeamEnabled: true,
    artSeamCm: 0.5,
    artSeamSide: 'both',
    artSeamOnVectorPaths: true,
    mirrorEnabled: true,
    snapEnabled: true,
    artworkOpacity: 1,
    defaultStrokeWidth: 2,
    defaultFillColor: '#2563eb',
    defaultColorName: 'Azul Royal',
    showCurveFills: false,
    showColorNames: true,
    fillOpacity: 0.45,
    curves: [],
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Maps a normalized CAD point (u in [0..1] across all gores of `sector`, yCm in [yStart..yEnd])
 * to 2D sector-local world cm coordinates [x, y].
 */
export function mapCadPointToSectorWorld(
  sector: FanSector,
  geom: GomoGeometry,
  pt: LequeCadPoint
): [number, number] {
  const n = Math.max(1, sector.goresInSector);
  const uClamped = clamp(pt.u, -0.35, 1.35);
  const yClamped = clamp(pt.yCm, Math.max(0, sector.yStart - 6), Math.min(geom.lengthCm, sector.yEnd + 6));
  const goreFloat = uClamped * n;
  const gIdx = clamp(Math.floor(goreFloat), 0, n - 1);
  const localFrac = (goreFloat - gIdx) * 2 - 1; // -1 .. +1 (or slightly outside for bleed flaps)
  const hw = lequeHalfNetAt(geom, yClamped);
  return sector.mapPoint(gIdx, yClamped, localFrac * hw);
}

/**
 * Exact closed-form inverse of `mapCadPointToSectorWorld`:
 * converts sector-local 2D world cm coordinates (px, py) to (u, yCm).
 * When `bleed` is provided, allows nodes to extend cleanly into outward cone-union and lateral closing seams!
 */
export function unmapSectorWorldToCadPoint(
  sector: FanSector,
  geom: GomoGeometry,
  px: number,
  py: number,
  bleed?: LequeSectorBleed | null
): LequeCadPoint {
  const n = Math.max(1, sector.goresInSector);
  const L = Math.max(1e-3, geom.lengthCm);
  const botB = Math.max(0, bleed?.bottomCm ?? 0);
  const topB = Math.max(0, bleed?.topCm ?? 0);
  const leftB = Math.max(0, bleed?.leftCm ?? 0);
  const rightB = Math.max(0, bleed?.rightCm ?? 0);
  const yMin = Math.max(0, sector.yStart - botB);
  const yMax = Math.min(L, sector.yEnd + topB);

  if (sector.isStraightBlock) {
    const gy = clamp(sector.yStart - py, yMin, yMax);
    const relGore = px / Math.max(1e-4, sector.gorePitchCm) + (n - 1) / 2;
    const gIdx = clamp(Math.round(relGore), 0, n - 1);
    const localX = px - (gIdx - (n - 1) / 2) * sector.gorePitchCm;
    const hw = Math.max(1e-4, lequeHalfNetAt(geom, gy));
    const minFrac = gIdx === 0 ? -1 - leftB / hw : -1;
    const maxFrac = gIdx === n - 1 ? 1 + rightB / hw : 1;
    const localFrac = clamp(localX / hw, minFrac, maxFrac);
    const u = (gIdx + (localFrac + 1) / 2) / n;
    return { u, yCm: gy };
  }

  const R = Math.hypot(px, py);
  const distFromInner = R - sector.innerRadiusCm;
  const gy = clamp(
    sector.narrowAtStart ? sector.yStart + distFromInner : sector.yEnd - distFromInner,
    yMin,
    yMax
  );

  const theta = Math.atan2(py, px);
  const delta = Math.max(1e-5, sector.deltaTheta);
  const angleFromCenter = sector.narrowAtStart
    ? normalizeAngle(theta - -Math.PI / 2)
    : normalizeAngle(Math.PI / 2 - theta);

  const goreCenterFloat = angleFromCenter / delta + (n - 1) / 2;
  const gIdx = clamp(Math.round(goreCenterFloat), 0, n - 1);

  const thetaG = sector.narrowAtStart
    ? -Math.PI / 2 + (gIdx - (n - 1) / 2) * delta
    : Math.PI / 2 - (gIdx - (n - 1) / 2) * delta;
  const tx = sector.narrowAtStart ? -Math.sin(thetaG) : Math.sin(thetaG);
  const ty = sector.narrowAtStart ? Math.cos(thetaG) : -Math.cos(thetaG);
  const effLocalX = px * tx + py * ty;

  const hwReal = Math.max(1e-4, lequeHalfNetAt(geom, gy));
  const halfSpan = sector.fanType === 'reto' ? Math.max(1e-4, (R * delta) / 2) : hwReal;
  const minFrac = gIdx === 0 ? -1 - leftB / halfSpan : -1;
  const maxFrac = gIdx === n - 1 ? 1 + rightB / halfSpan : 1;
  const localFrac = clamp(effLocalX / halfSpan, minFrac, maxFrac);
  const u = (gIdx + (localFrac + 1) / 2) / n;
  return { u, yCm: gy };
}

/**
 * Finds all normalized `u` coordinates where curves on `adjSector` cross or meet the shared
 * cone union height `yJoin` (including mirrored twins) — used for live cross-cone mating guides & snap!
 */
export function findAdjacentConeCrossingUs(
  adjSector: FanSector,
  yJoin: number,
  curves: LequeCadCurve[],
  tolYCm = 3.5
): number[] {
  const rawUs: number[] = [];
  for (const c of curves) {
    if (c.coneIndex !== adjSector.coneIndex || c.points.length === 0) continue;
    const versions = c.mirror ? [false, true] : [false];
    for (const mir of versions) {
      const pts = mir ? c.points.map(mirrorCadPoint) : c.points;
      for (const p of pts) {
        if (Math.abs(p.yCm - yJoin) <= tolYCm) {
          rawUs.push(p.u);
        }
      }
      const segCount = c.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < segCount; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (i + 1 < pts.length && b.breakBefore) continue;
        const da = a.yCm - yJoin;
        const db = b.yCm - yJoin;
        if ((da <= 0 && db >= 0) || (da >= 0 && db <= 0)) {
          const denom = b.yCm - a.yCm;
          if (Math.abs(denom) > 1e-5) {
            const t = clamp((yJoin - a.yCm) / denom, 0, 1);
            rawUs.push(a.u + (b.u - a.u) * t);
          }
        }
      }
    }
  }
  rawUs.sort((a, b) => a - b);
  const dedup: number[] = [];
  for (const u of rawUs) {
    if (dedup.length === 0 || Math.abs(u - dedup[dedup.length - 1]) > 0.0012) {
      dedup.push(u);
    }
  }
  return dedup;
}

/** Finds the closest FanSector containing (or nearest to) world coordinates (wx, wy). */
export function findSectorAtWorldPoint(
  layout: LequeLayout,
  wx: number,
  wy: number
): { sector: FanSector; off: { x: number; y: number }; index: number } | null {
  let best: { sector: FanSector; off: { x: number; y: number }; index: number; dist: number } | null = null;
  for (let i = 0; i < layout.sectors.length; i++) {
    const sector = layout.sectors[i];
    const off = layout.gridOffsets[i] ?? { x: 0, y: 0 };
    const lx = wx - off.x;
    const ly = wy - off.y;
    const pad = Math.max(4, Math.min(sector.bbox.width, sector.bbox.height) * 0.12);
    const inBox =
      lx >= sector.bbox.minX - pad &&
      lx <= sector.bbox.maxX + pad &&
      ly >= sector.bbox.minY - pad &&
      ly <= sector.bbox.maxY + pad;
    if (!inBox) continue;
    const cx = (sector.bbox.minX + sector.bbox.maxX) / 2;
    const cy = (sector.bbox.minY + sector.bbox.maxY) / 2;
    const d = Math.hypot(lx - cx, ly - cy);
    if (!best || d < best.dist) {
      best = { sector, off, index: i, dist: d };
    }
  }
  return best ? { sector: best.sector, off: best.off, index: best.index } : null;
}

/** AutoCAD-style snap to existing curve nodes, ANY point on existing curve borders, gore joints, mirror axis, cone borders, bleed edges & adjacent-cone mating points! */
export function snapCadPoint(
  sector: FanSector,
  geom: GomoGeometry,
  rawPt: LequeCadPoint,
  curves: LequeCadCurve[],
  snapEnabled: boolean,
  snapWorldTolCm: number,
  bleed?: LequeSectorBleed | null,
  mateTargets?: Array<{ u: number; tag: string }>
): { pt: LequeCadPoint; snapTag: string | null; snappedToCurve: boolean } {
  if (!snapEnabled) return { pt: rawPt, snapTag: null, snappedToCurve: false };

  const [rx, ry] = mapCadPointToSectorWorld(sector, geom, rawPt);
  let bestPt = rawPt;
  let bestDist = snapWorldTolCm;
  let snapTag: string | null = null;
  let snappedToCurve = false;

  // 1. Snap to existing curve nodes in the same cone (including mirrored twins!)
  for (const c of curves) {
    if (c.coneIndex !== sector.coneIndex) continue;
    for (const p of c.points) {
      const candidates: Array<{ pt: LequeCadPoint; tag: string }> = [{ pt: p, tag: 'Nó' }];
      if (c.mirror) {
        candidates.push({ pt: { u: 1 - p.u, yCm: p.yCm }, tag: 'Nó espelho' });
      }
      for (const cand of candidates) {
        const [cx, cy] = mapCadPointToSectorWorld(sector, geom, cand.pt);
        const d = Math.hypot(rx - cx, ry - cy);
        if (d < bestDist) {
          bestDist = d;
          bestPt = { u: cand.pt.u, yCm: cand.pt.yCm };
          snapTag = cand.tag;
          snappedToCurve = true;
        }
      }
    }
  }
  if (snapTag) return { pt: bestPt, snapTag, snappedToCurve };

  // 1b. Snap to ANY point along an existing curve edge in the same cone (so touching a border anywhere snaps accurately!)
  let bestEdgeWorld: [number, number] | null = null;
  for (const c of curves) {
    if (c.coneIndex !== sector.coneIndex) continue;
    const versions = c.mirror ? [false, true] : [false];
    for (const mir of versions) {
      const { runs } = sampleCadCurveRunsInSectorWorld(sector, geom, c, mir);
      for (const run of runs) {
        const pts = run.pts;
        for (let i = 1; i < pts.length; i++) {
          const [ax, ay] = pts[i - 1];
          const [bx, by] = pts[i];
          const dx = bx - ax;
          const dy = by - ay;
          const lenSq = dx * dx + dy * dy;
          if (lenSq < 1e-6) continue;
          const t = clamp(((rx - ax) * dx + (ry - ay) * dy) / lenSq, 0, 1);
          const px = ax + t * dx;
          const py = ay + t * dy;
          const d = Math.hypot(rx - px, ry - py);
          if (d < bestDist) {
            bestDist = d;
            bestEdgeWorld = [px, py];
            snapTag = 'Borda curva';
            snappedToCurve = true;
          }
        }
      }
    }
  }
  if (bestEdgeWorld && snapTag) {
    return {
      pt: unmapSectorWorldToCadPoint(sector, geom, bestEdgeWorld[0], bestEdgeWorld[1], bleed),
      snapTag,
      snappedToCurve: true,
    };
  }

  // 2. Snap u to adjacent-cone mating curves FIRST, then gore dividing lines (0, 1/N, ..., 1) and center mirror axis (0.5)
  const n = Math.max(1, sector.goresInSector);
  let snappedU = rawPt.u;
  let snappedY = rawPt.yCm;
  let uTag: string | null = null;
  let yTag: string | null = null;

  const uMarks: Array<{ u: number; tag: string; priority: number }> = [];
  if (mateTargets && mateTargets.length > 0) {
    for (const mt of mateTargets) {
      uMarks.push({ u: mt.u, tag: mt.tag, priority: 0 });
    }
  }
  uMarks.push({ u: 0.5, tag: 'Eixo espelho', priority: 1 });
  for (let g = 0; g <= n; g++) {
    uMarks.push({ u: g / n, tag: g === 0 || g === n ? 'Borda gomo' : 'União gomo', priority: 1 });
  }
  let bestUDist = snapWorldTolCm;
  let bestUPrio = 99;
  for (const m of uMarks) {
    const [mx, my] = mapCadPointToSectorWorld(sector, geom, { u: m.u, yCm: rawPt.yCm });
    const d = Math.hypot(rx - mx, ry - my);
    if (d < snapWorldTolCm && (m.priority < bestUPrio || (m.priority === bestUPrio && d < bestUDist))) {
      bestUDist = d;
      bestUPrio = m.priority;
      snappedU = m.u;
      uTag = m.tag;
    }
  }

  // 3. Snap yCm to top/bottom cone edges AND outer dashed cone-union seam lines!
  const L = Math.max(1e-3, geom.lengthCm);
  const yEdges: Array<{ y: number; tag: string }> = [
    { y: sector.yStart, tag: 'Base cone' },
    { y: sector.yEnd, tag: 'Topo cone' },
  ];
  if (bleed && bleed.bottomCm > 0) {
    yEdges.push({ y: Math.max(0, sector.yStart - bleed.bottomCm), tag: 'Bainha união' });
  }
  if (bleed && bleed.topCm > 0) {
    yEdges.push({ y: Math.min(L, sector.yEnd + bleed.topCm), tag: 'Bainha união' });
  }
  let bestYDist = snapWorldTolCm;
  for (const edge of yEdges) {
    const dy = Math.abs(rawPt.yCm - edge.y);
    if (dy < bestYDist) {
      bestYDist = dy;
      snappedY = edge.y;
      yTag = edge.tag;
    }
  }

  return {
    pt: { u: snappedU, yCm: snappedY },
    snapTag: uTag && yTag ? `${uTag} + ${yTag}` : uTag || yTag,
    snappedToCurve: false,
  };
}

/**
 * Evaluates a smooth centripetal Catmull-Rom spline through 2D points,
 * producing clean AutoCAD-like smooth curves passing directly through every control node.
 */
export function evaluateCatmullRom2D(
  pts: Array<[number, number]>,
  closed: boolean,
  samplesPerSeg = 14
): Array<[number, number]> {
  const n = pts.length;
  if (n < 2) return pts.slice();
  if (n === 2) {
    if (!closed) return [pts[0], pts[1]];
    return [pts[0], pts[1], pts[0]];
  }

  const out: Array<[number, number]> = [];
  const segCount = closed ? n : n - 1;

  const getP = (idx: number): [number, number] => {
    if (closed) {
      const m = ((idx % n) + n) % n;
      return pts[m];
    }
    return pts[clamp(idx, 0, n - 1)];
  };

  for (let i = 0; i < segCount; i++) {
    const p0 = getP(i - 1);
    const p1 = getP(i);
    const p2 = getP(i + 1);
    const p3 = getP(i + 2);

    const steps = samplesPerSeg;
    const startS = i === 0 ? 0 : 1;
    for (let s = startS; s <= steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      // Standard uniform Catmull-Rom (passes exactly through p1 and p2)
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  return out;
}

/**
 * Computes a clean, miter-clamped parallel offset polyline in 2D (in the same units as `pts`, e.g. real cm).
 * Positive `dist` shifts to the left normal of the curve direction; negative `dist` shifts to the right normal.
 */
export function offsetPolyline2D(
  pts: Array<[number, number]>,
  dist: number,
  closed: boolean
): Array<[number, number]> {
  if (pts.length < 2 || Math.abs(dist) < 1e-5) return pts.slice();

  // Deduplicate near-identical consecutive points to avoid zero-length normals
  const clean: Array<[number, number]> = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(pts[i][0] - prev[0], pts[i][1] - prev[1]) > 1e-4) {
      clean.push(pts[i]);
    }
  }
  if (closed && clean.length > 2) {
    const first = clean[0];
    const last = clean[clean.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) {
      clean.pop();
    }
  }
  const n = clean.length;
  if (n < 2) return clean;

  const segNormal = (a: [number, number], b: [number, number]): [number, number] => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return [0, 0];
    return [-dy / len, dx / len];
  };

  const out: Array<[number, number]> = [];
  const miterLimit = 2.2;

  for (let i = 0; i < n; i++) {
    const p = clean[i];
    let n1: [number, number] | null = null;
    let n2: [number, number] | null = null;

    if (i > 0) n1 = segNormal(clean[i - 1], p);
    else if (closed) n1 = segNormal(clean[n - 1], p);

    if (i < n - 1) n2 = segNormal(p, clean[i + 1]);
    else if (closed) n2 = segNormal(p, clean[0]);

    if (n1 && n2) {
      let mx = n1[0] + n2[0];
      let my = n1[1] + n2[1];
      const mlen = Math.hypot(mx, my);
      if (mlen < 1e-4) {
        out.push([p[0] + n2[0] * dist, p[1] + n2[1] * dist]);
      } else {
        mx /= mlen;
        my /= mlen;
        const dot = mx * n2[0] + my * n2[1];
        const scale = Math.min(miterLimit, 1 / Math.max(0.25, Math.abs(dot)));
        out.push([p[0] + mx * dist * scale, p[1] + my * dist * scale]);
      }
    } else {
      const normal = n1 ?? n2 ?? [0, 0];
      out.push([p[0] + normal[0] * dist, p[1] + normal[1] * dist]);
    }
  }

  if (closed && out.length > 2) {
    out.push(out[0]);
  }
  return out;
}

/** Evaluates a single cubic Bézier segment C0 -> C1 -> C2 -> C3 into sampled 2D points. */
export function evaluateCubicBezierSegment2D(
  c0: [number, number],
  c1: [number, number],
  c2: [number, number],
  c3: [number, number],
  steps = 18
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    const x = mt2 * mt * c0[0] + 3 * mt2 * t * c1[0] + 3 * mt * t2 * c2[0] + t2 * t * c3[0];
    const y = mt2 * mt * c0[1] + 3 * mt2 * t * c1[1] + 3 * mt * t2 * c2[1] + t2 * t * c3[1];
    out.push([x, y]);
  }
  return out;
}

/** Mirrors a CAD point (both anchor, Bézier handles, and breakBefore jump flag) across u = 0.5. */
export function mirrorCadPoint(p: LequeCadPoint): LequeCadPoint {
  return {
    u: 1 - p.u,
    yCm: p.yCm,
    inDu: p.inDu ? -p.inDu : 0,
    inDy: p.inDy ?? 0,
    outDu: p.outDu ? -p.outDu : 0,
    outDy: p.outDy ?? 0,
    breakBefore: p.breakBefore,
  };
}

/** Maps a CAD point + optional handle offset (du, dy) to sector-local 2D world cm coordinates. */
export function mapCadHandleToSectorWorld(
  sector: FanSector,
  geom: GomoGeometry,
  anchor: LequeCadPoint,
  du: number,
  dy: number
): [number, number] {
  const n = Math.max(1, sector.goresInSector);
  const rawU = anchor.u + du;
  const rawY = anchor.yCm + dy;
  // Extrapolate smoothly using local Jacobian when handle extends slightly past [0..1] or [yStart..yEnd]
  if (rawU >= 0 && rawU <= 1 && rawY >= sector.yStart && rawY <= sector.yEnd) {
    return mapCadPointToSectorWorld(sector, geom, { u: rawU, yCm: rawY });
  }
  const [ax, ay] = mapCadPointToSectorWorld(sector, geom, anchor);
  const epsU = 0.002 / n;
  const epsY = Math.min(0.5, Math.max(0.05, sector.lengthCm * 0.01));
  const uProbe = anchor.u + (anchor.u + epsU <= 1 ? epsU : -epsU);
  const uSign = uProbe >= anchor.u ? 1 : -1;
  const [ux, uy] = mapCadPointToSectorWorld(sector, geom, { u: uProbe, yCm: anchor.yCm });
  const yProbe = anchor.yCm + (anchor.yCm + epsY <= sector.yEnd ? epsY : -epsY);
  const ySign = yProbe >= anchor.yCm ? 1 : -1;
  const [yx, yy] = mapCadPointToSectorWorld(sector, geom, { u: anchor.u, yCm: yProbe });
  const dxdU = ((ux - ax) / epsU) * uSign;
  const dydU = ((uy - ay) / epsU) * uSign;
  const dxdY = ((yx - ax) / epsY) * ySign;
  const dydY = ((yy - ay) / epsY) * ySign;
  return [ax + dxdU * du + dxdY * dy, ay + dydU * du + dydY * dy];
}

/**
 * Samples a CAD curve into continuous non-overlapping runs (splitting at any `breakBefore` shared-border jump!)
 * plus the combined polygon points for color fill & label centroid placement.
 */
export function sampleCadCurveRunsInSectorWorld(
  sector: FanSector,
  geom: GomoGeometry,
  curve: LequeCadCurve,
  mirrored = false
): { runs: Array<{ pts: Array<[number, number]>; closed: boolean }>; allPts: Array<[number, number]> } {
  if (curve.points.length < 2) return { runs: [], allPts: [] };
  const pts = mirrored ? curve.points.map(mirrorCadPoint) : curve.points;
  const hasBreaks = pts.some((p, idx) => idx > 0 && Boolean(p.breakBefore));

  const sampleSubSegment = (a: LequeCadPoint, b: LequeCadPoint): Array<[number, number]> => {
    const c0 = mapCadPointToSectorWorld(sector, geom, a);
    const c3 = mapCadPointToSectorWorld(sector, geom, b);
    if (curve.kind === 'bezier') {
      const hasHandles =
        Math.abs(a.outDu ?? 0) > 1e-6 ||
        Math.abs(a.outDy ?? 0) > 1e-6 ||
        Math.abs(b.inDu ?? 0) > 1e-6 ||
        Math.abs(b.inDy ?? 0) > 1e-6;
      if (hasHandles) {
        const c1 = mapCadHandleToSectorWorld(sector, geom, a, a.outDu ?? 0, a.outDy ?? 0);
        const c2 = mapCadHandleToSectorWorld(sector, geom, b, b.inDu ?? 0, b.inDy ?? 0);
        return evaluateCubicBezierSegment2D(c0, c1, c2, c3, 18);
      }
    }
    return [c0, c3];
  };

  if (!hasBreaks) {
    const full = sampleCadCurveInSectorWorld(sector, geom, curve, mirrored);
    return {
      runs: full.length >= 2 ? [{ pts: full, closed: curve.closed }] : [],
      allPts: full,
    };
  }

  // Split into continuous drawn runs wherever `pts[i].breakBefore` is true (skipping shared borders!)
  const runs: Array<{ pts: Array<[number, number]>; closed: boolean }> = [];
  const allPts: Array<[number, number]> = [];
  let currentRun: Array<[number, number]> = [];

  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    if (cur.breakBefore) {
      if (currentRun.length >= 2) {
        runs.push({ pts: currentRun, closed: false });
      }
      currentRun = [];
      continue;
    }
    const seg = sampleSubSegment(prev, cur);
    for (let k = currentRun.length === 0 ? 0 : 1; k < seg.length; k++) {
      currentRun.push(seg[k]);
      allPts.push(seg[k]);
    }
  }

  // If closed, connect last point back to pts[0] seamlessly
  if (curve.closed && pts.length >= 3) {
    const seg = sampleSubSegment(pts[pts.length - 1], pts[0]);
    for (let k = currentRun.length === 0 ? 0 : 1; k < seg.length; k++) {
      currentRun.push(seg[k]);
      allPts.push(seg[k]);
    }
  }
  if (currentRun.length >= 2) {
    runs.push({ pts: currentRun, closed: false });
  }
  if (allPts.length < 3) {
    for (const p of pts) allPts.push(mapCadPointToSectorWorld(sector, geom, p));
  }
  return { runs, allPts };
}

/** Samples a CAD curve into sector-local 2D world cm points (optionally mirrored u -> 1 - u). */
export function sampleCadCurveInSectorWorld(
  sector: FanSector,
  geom: GomoGeometry,
  curve: LequeCadCurve,
  mirrored = false
): Array<[number, number]> {
  if (curve.points.length < 2) return [];
  const pts = mirrored ? curve.points.map(mirrorCadPoint) : curve.points;

  if (curve.kind === 'bezier') {
    const out: Array<[number, number]> = [];
    const segCount = curve.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const hasHandles =
        Math.abs(a.outDu ?? 0) > 1e-6 ||
        Math.abs(a.outDy ?? 0) > 1e-6 ||
        Math.abs(b.inDu ?? 0) > 1e-6 ||
        Math.abs(b.inDy ?? 0) > 1e-6;
      const c0 = mapCadPointToSectorWorld(sector, geom, a);
      const c3 = mapCadPointToSectorWorld(sector, geom, b);
      if (!hasHandles) {
        if (i === 0) out.push(c0);
        out.push(c3);
      } else {
        const c1 = mapCadHandleToSectorWorld(sector, geom, a, a.outDu ?? 0, a.outDy ?? 0);
        const c2 = mapCadHandleToSectorWorld(sector, geom, b, b.inDu ?? 0, b.inDy ?? 0);
        const seg = evaluateCubicBezierSegment2D(c0, c1, c2, c3, 18);
        for (let k = i === 0 ? 0 : 1; k < seg.length; k++) {
          out.push(seg[k]);
        }
      }
    }
    return out;
  }

  const rawPts = pts.map((p) => mapCadPointToSectorWorld(sector, geom, p));
  if (curve.kind === 'spline' && rawPts.length >= 3) {
    return evaluateCatmullRom2D(rawPts, curve.closed, 14);
  }
  if (curve.closed && rawPts.length >= 3) {
    return [...rawPts, rawPts[0]];
  }
  return rawPts;
}

interface OutwardSeamFlap {
  edgePts: Array<[number, number]>;
  outerPts: Array<[number, number]>;
  kind: 'lateral-left' | 'lateral-right' | 'cone-bottom' | 'cone-top';
}

/**
 * Builds all TRUE OUTWARD (PARA FORA) seam flaps in 2D world cm for a FanSector:
 * 1) Outer lateral closing seams (left edge of gore 0 and/or right edge of last gore)
 * 2) Cone-to-cone union seams (bottom arc yStart if coneIndex > 0, top arc yEnd if coneIndex < totalCones - 1)
 * Uses exact `sector.mapPoint` coordinates matching the artwork bleed clip polygon 1:1!
 */
function buildSectorOutwardSeamFlaps(
  sector: FanSector,
  geom: GomoGeometry,
  cad: LequeCadConfig,
  totalCones: number
): OutwardSeamFlap[] {
  const flaps: OutwardSeamFlap[] = [];
  const steps = 18;
  const lastG = Math.max(0, sector.goresInSector - 1);
  const L = Math.max(1e-3, geom.lengthCm);

  const cSeam = cad.coneSeamEnabled && cad.coneSeamCm > 0 && cad.coneSeamSide !== 'none' && totalCones > 1 ? cad.coneSeamCm : 0;
  const wantBottom = cSeam > 0 && (cad.coneSeamSide === 'both' || cad.coneSeamSide === 'bottom') && sector.coneIndex > 0;
  const wantTop = cSeam > 0 && (cad.coneSeamSide === 'both' || cad.coneSeamSide === 'top') && sector.coneIndex < totalCones - 1;
  const yFlapBot = wantBottom ? Math.max(0, sector.yStart - cSeam) : sector.yStart;
  const yFlapTop = wantTop ? Math.min(L, sector.yEnd + cSeam) : sector.yEnd;

  // 1. Bainha lateral externa de fechamento (PARA FORA do leque — alinhada 1:1 com a sangria do desenho!)
  if (cad.goreSeamEnabled && cad.goreSeamCm > 0 && cad.goreSeamSide !== 'none') {
    const seamCm = cad.goreSeamCm;
    const drawLeft = cad.goreSeamSide === 'both' || cad.goreSeamSide === 'left';
    const drawRight = cad.goreSeamSide === 'both' || cad.goreSeamSide === 'right';

    if (drawLeft) {
      const edgePts: Array<[number, number]> = [];
      const outerPts: Array<[number, number]> = [];
      for (let s = 0; s <= steps; s++) {
        const gy = yFlapBot + ((yFlapTop - yFlapBot) * s) / steps;
        const hw = lequeHalfNetAt(geom, gy);
        edgePts.push(sector.mapPoint(0, gy, -hw));
        outerPts.push(sector.mapPoint(0, gy, -hw - seamCm));
      }
      flaps.push({
        edgePts,
        outerPts,
        kind: 'lateral-left',
      });
    }

    if (drawRight) {
      const edgePts: Array<[number, number]> = [];
      const outerPts: Array<[number, number]> = [];
      for (let s = 0; s <= steps; s++) {
        const gy = yFlapBot + ((yFlapTop - yFlapBot) * s) / steps;
        const hw = lequeHalfNetAt(geom, gy);
        edgePts.push(sector.mapPoint(lastG, gy, hw));
        outerPts.push(sector.mapPoint(lastG, gy, hw + seamCm));
      }
      flaps.push({
        edgePts,
        outerPts,
        kind: 'lateral-right',
      });
    }
  }

  // 2. Bainha de união entre cones (PARA FORA nas divisões horizontais — alinhada 1:1 com a sangria do desenho!)
  if (cSeam > 0 && (wantBottom || wantTop)) {
    const buildArcPoints = (gy: number): Array<[number, number]> => {
      const pts: Array<[number, number]> = [];
      const hw = lequeHalfNetAt(geom, clamp(gy, 0, L));
      const subPerGore = 4;
      for (let g = 0; g < sector.goresInSector; g++) {
        const startK = g === 0 ? 0 : 1;
        for (let k = startK; k <= subPerGore; k++) {
          const frac = -1 + (2 * k) / subPerGore;
          pts.push(sector.mapPoint(g, gy, frac * hw));
        }
      }
      return pts;
    };

    if (wantBottom) {
      const edgePts = buildArcPoints(sector.yStart);
      const outerPts = buildArcPoints(yFlapBot);
      if (edgePts.length >= 2) {
        flaps.push({
          edgePts,
          outerPts,
          kind: 'cone-bottom',
        });
      }
    }

    if (wantTop) {
      const edgePts = buildArcPoints(sector.yEnd);
      const outerPts = buildArcPoints(yFlapTop);
      if (edgePts.length >= 2) {
        flaps.push({
          edgePts,
          outerPts,
          kind: 'cone-top',
        });
      }
    }
  }

  return flaps;
}

/**
 * Draws OUTWARD closing seams (bainha lateral externa PARA FORA) + OUTWARD cone-to-cone union flaps
 * (bainha de união de gomo/cone PARA FORA) + optional internal gore seam guides on Canvas2D.
 */
export function drawGoreSeamAllowancesCanvas(
  ctx: CanvasRenderingContext2D,
  sector: FanSector,
  geom: GomoGeometry,
  cad: LequeCadConfig,
  mapScreen: (px: number, py: number) => [number, number],
  isPrint: boolean,
  totalCones = 1
): void {
  const flaps = buildSectorOutwardSeamFlaps(sector, geom, cad, totalCones);

  for (const flap of flaps) {
    const isCone = flap.kind === 'cone-bottom' || flap.kind === 'cone-top';
    const strokeCol = isCone
      ? isPrint
        ? '#059669'
        : '#34d399'
      : flap.kind === 'lateral-left'
        ? isPrint
          ? '#0284c7'
          : '#38bdf8'
        : isPrint
          ? '#d97706'
          : '#fbbf24';
    const fillCol = isCone
      ? isPrint
        ? 'rgba(16, 185, 129, 0.06)'
        : 'rgba(52, 211, 153, 0.08)'
      : flap.kind === 'lateral-left'
        ? isPrint
          ? 'rgba(2, 132, 199, 0.06)'
          : 'rgba(56, 189, 248, 0.08)'
        : isPrint
          ? 'rgba(217, 119, 6, 0.06)'
          : 'rgba(251, 191, 36, 0.08)';

    // Subtle shaded flap tint over the bleeding artwork + high-contrast dashed outer cut line!
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < flap.edgePts.length; i++) {
      const [px, py] = mapScreen(flap.edgePts[i][0], flap.edgePts[i][1]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    for (let i = flap.outerPts.length - 1; i >= 0; i--) {
      const [px, py] = mapScreen(flap.outerPts[i][0], flap.outerPts[i][1]);
      ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fillCol;
    ctx.fill();

    // High-contrast dark halo behind dashed outer cut boundary so it stays visible over white OR colored artwork!
    const traceOuterFlap = () => {
      ctx.beginPath();
      const [s0x, s0y] = mapScreen(flap.edgePts[0][0], flap.edgePts[0][1]);
      ctx.moveTo(s0x, s0y);
      for (let i = 0; i < flap.outerPts.length; i++) {
        const [ox, oy] = mapScreen(flap.outerPts[i][0], flap.outerPts[i][1]);
        ctx.lineTo(ox, oy);
      }
      const lastE = flap.edgePts[flap.edgePts.length - 1];
      const [eLastX, eLastY] = mapScreen(lastE[0], lastE[1]);
      ctx.lineTo(eLastX, eLastY);
    };

    if (!isPrint) {
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.lineWidth = 3.2;
      traceOuterFlap();
      ctx.stroke();
    }
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = isPrint ? 1.05 : 1.55;
    traceOuterFlap();
    ctx.stroke();
    ctx.restore();
  }

  // Optional internal gore divider guides (inside the fan between middle gores)
  if (cad.innerGoreSeamEnabled && cad.goreSeamCm > 0 && sector.goresInSector > 1) {
    const steps = 14;
    const seamCm = cad.goreSeamCm;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = isPrint ? 0.75 : 0.9;
    for (let g = 0; g < sector.goresInSector; g++) {
      if (g > 0) {
        ctx.beginPath();
        ctx.strokeStyle = isPrint ? '#0284c7' : 'rgba(56, 189, 248, 0.75)';
        for (let s = 0; s <= steps; s++) {
          const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / steps;
          const hw = lequeHalfNetAt(geom, gy);
          const eff = Math.min(seamCm, hw * 0.75);
          const [px, py] = mapScreen(...sector.mapPoint(g, gy, -hw + eff));
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      if (g < sector.goresInSector - 1) {
        ctx.beginPath();
        ctx.strokeStyle = isPrint ? '#d97706' : 'rgba(251, 191, 36, 0.75)';
        for (let s = 0; s <= steps; s++) {
          const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / steps;
          const hw = lequeHalfNetAt(geom, gy);
          const eff = Math.min(seamCm, hw * 0.75);
          const [px, py] = mapScreen(...sector.mapPoint(g, gy, hw - eff));
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/**
 * Draws OUTWARD closing seams + OUTWARD cone-to-cone union flaps inside a jsPDF fan sheet.
 */
export function drawGoreSeamAllowancesPdf(
  doc: jsPDF,
  sector: FanSector,
  geom: GomoGeometry,
  cad: LequeCadConfig,
  toMm: (px: number, py: number) => [number, number],
  totalCones = 1
): void {
  const flaps = buildSectorOutwardSeamFlaps(sector, geom, cad, totalCones);
  const setDash = (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern;

  const drawDashedPoly = (pts: Array<[number, number]>, r: number, g: number, b: number) => {
    if (pts.length < 2) return;
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(0.14);
    if (typeof setDash === 'function') setDash.call(doc, [1.8, 1.2], 0);
    for (let i = 1; i < pts.length; i++) {
      doc.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    }
    if (typeof setDash === 'function') setDash.call(doc, [], 0);
  };

  for (const flap of flaps) {
    const isCone = flap.kind === 'cone-bottom' || flap.kind === 'cone-top';
    const [r, g, b] = isCone
      ? [5, 150, 105]
      : flap.kind === 'lateral-left'
        ? [2, 132, 199]
        : [217, 119, 6];
    const mmPath: Array<[number, number]> = [
      toMm(flap.edgePts[0][0], flap.edgePts[0][1]),
      ...flap.outerPts.map(([wx, wy]) => toMm(wx, wy)),
      toMm(flap.edgePts[flap.edgePts.length - 1][0], flap.edgePts[flap.edgePts.length - 1][1]),
    ];
    drawDashedPoly(mmPath, r, g, b);
  }

  if (cad.innerGoreSeamEnabled && cad.goreSeamCm > 0 && sector.goresInSector > 1) {
    const steps = 14;
    const seamCm = cad.goreSeamCm;
    for (let g = 0; g < sector.goresInSector; g++) {
      if (g > 0) {
        const pts: Array<[number, number]> = [];
        for (let s = 0; s <= steps; s++) {
          const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / steps;
          const hw = lequeHalfNetAt(geom, gy);
          pts.push(toMm(...sector.mapPoint(g, gy, -hw + Math.min(seamCm, hw * 0.75))));
        }
        drawDashedPoly(pts, 2, 132, 199);
      }
      if (g < sector.goresInSector - 1) {
        const pts: Array<[number, number]> = [];
        for (let s = 0; s <= steps; s++) {
          const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / steps;
          const hw = lequeHalfNetAt(geom, gy);
          pts.push(toMm(...sector.mapPoint(g, gy, hw - Math.min(seamCm, hw * 0.75))));
        }
        drawDashedPoly(pts, 217, 119, 6);
      }
    }
  }
}

/**
 * Draws a single 2D world-cm polyline WITH optional bilateral drawing seam allowance
 * (Center boundary line + Side A offset + Side B offset) onto Canvas2D.
 */
export function drawPolylineWithBilateralSeamCanvas(
  ctx: CanvasRenderingContext2D,
  worldPts: Array<[number, number]>,
  closed: boolean,
  cad: LequeCadConfig,
  mapScreen: (px: number, py: number) => [number, number],
  options: {
    isPrint: boolean;
    hasColoredBg?: boolean;
    selected?: boolean;
    mainColor?: string;
    isMirroredGhost?: boolean;
    strokeWidth?: number;
    fillColor?: string | null;
    colorName?: string;
    showColorName?: boolean;
  }
): void {
  if (worldPts.length < 2) return;

  const tracePath = (pts: Array<[number, number]>, closeIt = false) => {
    if (pts.length < 2) return;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const [sx, sy] = mapScreen(pts[i][0], pts[i][1]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    if (closeIt) ctx.closePath();
  };

  const strokePath = (pts: Array<[number, number]>) => {
    tracePath(pts, false);
    ctx.stroke();
  };

  // 0. Optional interior color fill (ONLY for closed contours so open lines never draw a diagonal fill!)
  if (closed && cad.showCurveFills && options.fillColor && worldPts.length >= 3) {
    ctx.save();
    ctx.globalAlpha = options.isPrint ? 0.92 : clamp(cad.fillOpacity ?? 0.85, 0.15, 1);
    ctx.fillStyle = options.fillColor;
    tracePath(worldPts, true);
    ctx.fill();
    ctx.restore();
  }

  const widthLevel = clamp(options.strokeWidth ?? cad.defaultStrokeWidth ?? 2, 0.5, 6);

  // Measure screen pixel scale at this polyline so bilateral seams remain visibly distinct even at zoomed-out A4 preview!
  const [sRef0x, sRef0y] = mapScreen(worldPts[0][0], worldPts[0][1]);
  const [sRef1x, sRef1y] = mapScreen(worldPts[0][0] + 1, worldPts[0][1]);
  const pxPerCm = Math.max(0.02, Math.hypot(sRef1x - sRef0x, sRef1y - sRef0y));
  const effSeamCm = options.isPrint ? Math.max(cad.artSeamCm, 1.5 / pxPerCm) : cad.artSeamCm;

  // 1. Bilateral drawing seam offsets (Side A = +artSeamCm, Side B = -artSeamCm) — ALWAYS crisp on top of ANY color!
  if (cad.artSeamEnabled && cad.artSeamCm > 0 && cad.artSeamSide !== 'none') {
    const drawA = cad.artSeamSide === 'both' || cad.artSeamSide === 'left';
    const drawB = cad.artSeamSide === 'both' || cad.artSeamSide === 'right';
    const seamLw = options.isPrint ? Math.max(0.85, widthLevel * 0.45) : Math.max(1.35, widthLevel * 0.72);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (drawA) {
      const offA = offsetPolyline2D(worldPts, effSeamCm, closed);
      if (!options.isPrint || options.hasColoredBg) {
        ctx.setLineDash([]);
        ctx.strokeStyle = options.isPrint ? 'rgba(255, 255, 255, 0.88)' : 'rgba(2, 6, 23, 0.88)';
        ctx.lineWidth = seamLw + (options.isPrint ? 1.6 : 2.2);
        strokePath(offA);
      }
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = options.isPrint ? '#0284c7' : '#38bdf8';
      ctx.lineWidth = seamLw;
      strokePath(offA);
    }
    if (drawB) {
      const offB = offsetPolyline2D(worldPts, -effSeamCm, closed);
      if (!options.isPrint || options.hasColoredBg) {
        ctx.setLineDash([]);
        ctx.strokeStyle = options.isPrint ? 'rgba(255, 255, 255, 0.88)' : 'rgba(2, 6, 23, 0.88)';
        ctx.lineWidth = seamLw + (options.isPrint ? 1.6 : 2.2);
        strokePath(offB);
      }
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = options.isPrint ? '#ea580c' : '#fb923c';
      ctx.lineWidth = seamLw;
      strokePath(offB);
    }
    ctx.restore();
  }

  // 2. Main center seam line (exact boundary between color A and color B) — crisp halo so it stands out over white OR black!
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const mainLw = options.isPrint
    ? Math.max(0.65, widthLevel * 0.42)
    : options.selected
      ? Math.max(2.1, widthLevel * 1.15 + 0.6)
      : Math.max(1.3, widthLevel * 0.95);
  if (!options.isPrint || options.hasColoredBg) {
    ctx.strokeStyle = options.isPrint
      ? 'rgba(255, 255, 255, 0.9)'
      : options.selected
        ? 'rgba(124, 245, 26, 0.4)'
        : 'rgba(2, 6, 23, 0.88)';
    ctx.lineWidth = options.isPrint ? mainLw + 1.8 : options.selected ? mainLw + 5 : mainLw + 2.2;
    strokePath(worldPts);
  }
  ctx.strokeStyle = options.isPrint
    ? '#000000'
    : options.selected
      ? '#7cf51a'
      : options.isMirroredGhost
        ? '#e0f2fe'
        : options.mainColor || '#ffffff';
  ctx.lineWidth = mainLw;
  strokePath(worldPts);
  ctx.restore();

  // 3. Color name label centered cleanly inside closed contours!
  const labelText = (options.colorName || (options.fillColor ? resolvePortugueseColorName(options.fillColor) : '')).trim();
  const shouldShowLabel =
    closed &&
    cad.showColorNames &&
    options.showColorName !== false &&
    Boolean(labelText) &&
    worldPts.length >= 3;
  if (shouldShowLabel) {
    const screenPts = worldPts.map(([wx, wy]) => mapScreen(wx, wy));
    const { cx, cy, width, height } = computePolygonCentroid2D(screenPts);
    const minSpan = Math.min(width, height);
    if (minSpan >= 14) {
      const fontSize = clamp(Math.round(minSpan * 0.22), 9, 18);
      ctx.save();
      ctx.font = `800 ${fontSize}px Segoe UI, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const displayLabel = labelText.toUpperCase();
      const fillActive = cad.showCurveFills && Boolean(options.fillColor);
      const darkBg = fillActive ? isDarkHex(options.fillColor!) : !options.isPrint;
      ctx.lineWidth = 3;
      ctx.strokeStyle = darkBg ? 'rgba(5, 8, 15, 0.85)' : 'rgba(255, 255, 255, 0.92)';
      ctx.strokeText(displayLabel, cx, cy);
      ctx.fillStyle = darkBg ? '#ffffff' : '#0f172a';
      ctx.fillText(displayLabel, cx, cy);
      ctx.restore();
    }
  }
}

/**
 * Draws all CAD curves belonging to `sector.coneIndex` (plus mirrored twins & bilateral drawing seams)
 * onto Canvas2D.
 */
export function drawCadCurvesInSectorCanvas(
  ctx: CanvasRenderingContext2D,
  sector: FanSector,
  geom: GomoGeometry,
  cad: LequeCadConfig,
  mapScreen: (px: number, py: number) => [number, number],
  options: {
    isPrint: boolean;
    hasColoredBg?: boolean;
    selectedCurveId?: string | null;
    selectedNodeIdx?: number | null;
    showHandles?: boolean;
    showAutoNodes?: boolean;
    deleteNodeMode?: boolean;
  }
): void {
  // Draw vertical mirror symmetry axis when mirror mode is active in workspace
  if (!options.isPrint && cad.mirrorEnabled && sector.goresInSector >= 2) {
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    const steps = 12;
    for (let s = 0; s <= steps; s++) {
      const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / steps;
      const [mx, my] = mapScreen(...mapCadPointToSectorWorld(sector, geom, { u: 0.5, yCm: gy }));
      if (s === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.stroke();
    ctx.restore();
  }

  const renderCurveVersion = (curve: LequeCadCurve, mirrored: boolean, isSel: boolean) => {
    const { runs, allPts } = sampleCadCurveRunsInSectorWorld(sector, geom, curve, mirrored);
    if (runs.length === 0) return;

    // 1. Optional solid fill ONLY when user explicitly enabled `showCurveFills` AND contour has >= 3 pts
    if (curve.closed && cad.showCurveFills && curve.fillColor && allPts.length >= 3) {
      ctx.save();
      ctx.globalAlpha = options.isPrint ? 0.9 : clamp(cad.fillOpacity ?? 0.45, 0.15, 1);
      ctx.fillStyle = curve.fillColor;
      ctx.beginPath();
      for (let k = 0; k < allPts.length; k++) {
        const [sx, sy] = mapScreen(allPts[k][0], allPts[k][1]);
        if (k === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. Each uninterrupted drawn run (skips shared `breakBefore` borders -> ZERO duplicate overlapping lines!)
    for (const run of runs) {
      drawPolylineWithBilateralSeamCanvas(ctx, run.pts, run.closed, cad, mapScreen, {
        isPrint: options.isPrint,
        hasColoredBg: options.hasColoredBg,
        selected: isSel,
        mainColor: curve.color,
        isMirroredGhost: mirrored,
        strokeWidth: curve.strokeWidth,
        fillColor: null,
        showColorName: false,
      });
    }

    // 3. Crisp color name centered cleanly inside the shape (works for closed OR 3+ pt shared-border contours!)
    const labelText = (curve.colorName || (curve.fillColor ? resolvePortugueseColorName(curve.fillColor) : '')).trim();
    if (
      cad.showColorNames &&
      curve.showColorName !== false &&
      Boolean(labelText) &&
      curve.points.length >= 3 &&
      allPts.length >= 3
    ) {
      const screenPts = allPts.map(([wx, wy]) => mapScreen(wx, wy));
      const { cx, cy, width, height } = computePolygonCentroid2D(screenPts);
      const minSpan = Math.min(width, height);
      if (minSpan >= 14) {
        const fontSize = clamp(Math.round(minSpan * 0.2), 9, 18);
        ctx.save();
        ctx.font = `800 ${fontSize}px Segoe UI, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const displayLabel = labelText.toUpperCase();
        const fillActive = curve.closed && cad.showCurveFills && Boolean(curve.fillColor);
        const darkBg = fillActive ? isDarkHex(curve.fillColor!) : !options.isPrint;
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = darkBg ? 'rgba(5, 8, 15, 0.92)' : 'rgba(255, 255, 255, 0.95)';
        ctx.strokeText(displayLabel, cx, cy);
        ctx.fillStyle = darkBg ? '#ffffff' : '#0f172a';
        ctx.fillText(displayLabel, cx, cy);
        ctx.restore();
      }
    }
  };

  for (const curve of cad.curves) {
    if (curve.coneIndex !== sector.coneIndex) continue;
    const isSel = options.selectedCurveId === curve.id;

    renderCurveVersion(curve, false, isSel);
    if (curve.mirror) {
      renderCurveVersion(curve, true, isSel);
    }

    // AutoCAD / Bézier control node handles when editing in workspace
    const shouldRenderCurveNodes =
      !options.isPrint &&
      options.showHandles &&
      (isSel || !curve.fromAuto || Boolean(options.showAutoNodes));

    if (shouldRenderCurveNodes) {
      // Draw Bézier tangent arms & handle diamonds for selected bezier curve
      if (isSel && curve.kind === 'bezier') {
        for (let idx = 0; idx < curve.points.length; idx++) {
          const p = curve.points[idx];
          const [ax, ay] = mapScreen(...mapCadPointToSectorWorld(sector, geom, p));
          for (const side of ['in', 'out'] as const) {
            const du = side === 'in' ? (p.inDu ?? 0) : (p.outDu ?? 0);
            const dy = side === 'in' ? (p.inDy ?? 0) : (p.outDy ?? 0);
            if (Math.abs(du) < 1e-6 && Math.abs(dy) < 1e-6) continue;
            const [hx, hy] = mapScreen(...mapCadHandleToSectorWorld(sector, geom, p, du, dy));
            ctx.save();
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            ctx.fillStyle = '#facc15';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.rect(hx - 4, hy - 4, 8, 8);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      const isSubtleAuto = Boolean(curve.fromAuto) && !isSel && !options.deleteNodeMode;
      for (let idx = 0; idx < curve.points.length; idx++) {
        const [wx, wy] = mapCadPointToSectorWorld(sector, geom, curve.points[idx]);
        const [hx, hy] = mapScreen(wx, wy);
        const isActiveNode = isSel && options.selectedNodeIdx === idx;
        ctx.save();
        ctx.beginPath();
        ctx.arc(
          hx,
          hy,
          options.deleteNodeMode ? (isSel ? 5.5 : 4.2) : isActiveNode ? 6.5 : isSel ? 5 : isSubtleAuto ? 2.8 : 3.5,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = options.deleteNodeMode
          ? '#ef4444'
          : isActiveNode
            ? '#facc15'
            : isSel
              ? '#7cf51a'
              : isSubtleAuto
                ? '#bae6fd'
                : '#ffffff';
        ctx.fill();
        ctx.strokeStyle = options.deleteNodeMode ? '#ffffff' : '#0f172a';
        ctx.lineWidth = isSubtleAuto ? 1.15 : 1.6;
        ctx.stroke();
        ctx.restore();
      }
      // Midpoint "+" handles on selected curve to insert new nodes smoothly (skipping breakBefore jumps)
      if (isSel && curve.points.length >= 2) {
        const segCount = curve.closed ? curve.points.length : curve.points.length - 1;
        for (let i = 0; i < segCount; i++) {
          const a = curve.points[i];
          const b = curve.points[(i + 1) % curve.points.length];
          if (i + 1 < curve.points.length && b.breakBefore) continue;
          const mid: LequeCadPoint = { u: (a.u + b.u) / 2, yCm: (a.yCm + b.yCm) / 2 };
          const [wx, wy] = mapCadPointToSectorWorld(sector, geom, mid);
          const [mx, my] = mapScreen(wx, wy);
          ctx.save();
          ctx.beginPath();
          ctx.arc(mx, my, 4, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.fill();
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }
}

/**
 * Draws all CAD curves + mirrored twins + bilateral drawing seams in a jsPDF fan sheet.
 */
export function drawCadCurvesInSectorPdf(
  doc: jsPDF,
  sector: FanSector,
  geom: GomoGeometry,
  cad: LequeCadConfig,
  toMm: (px: number, py: number) => [number, number]
): void {
  const drawPolyPdf = (
    pts: Array<[number, number]>,
    r: number,
    g: number,
    b: number,
    widthMm: number,
    dashed: boolean
  ) => {
    if (pts.length < 2) return;
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(widthMm);
    const setDash = (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern;
    if (typeof setDash === 'function') {
      setDash.call(doc, dashed ? [1.8, 1.2] : [], 0);
    }
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = toMm(pts[i - 1][0], pts[i - 1][1]);
      const [x1, y1] = toMm(pts[i][0], pts[i][1]);
      doc.line(x0, y0, x1, y1);
    }
    if (dashed && typeof setDash === 'function') {
      setDash.call(doc, [], 0);
    }
  };

  for (const curve of cad.curves) {
    if (curve.coneIndex !== sector.coneIndex) continue;
    const widthLevel = clamp(curve.strokeWidth ?? cad.defaultStrokeWidth ?? 2, 0.5, 6);
    const mainMm = Math.max(0.12, widthLevel * 0.13);
    const seamMm = Math.max(0.1, widthLevel * 0.08);
    const versions = curve.mirror ? [false, true] : [false];
    for (const mirrored of versions) {
      const { runs, allPts } = sampleCadCurveRunsInSectorWorld(sector, geom, curve, mirrored);
      if (runs.length === 0) continue;

      // Optional fill inside closed contour in PDF (only when showCurveFills is explicitly ON)
      if (curve.closed && cad.showCurveFills && curve.fillColor && allPts.length >= 3) {
        const [fr, fg, fb] = hexToRgb(curve.fillColor);
        const mmPts = allPts.map(([wx, wy]) => toMm(wx, wy));
        const deltas: Array<[number, number]> = [];
        for (let i = 1; i < mmPts.length; i++) {
          deltas.push([mmPts[i][0] - mmPts[i - 1][0], mmPts[i][1] - mmPts[i - 1][1]]);
        }
        if (deltas.length >= 2) {
          doc.setFillColor(fr, fg, fb);
          doc.lines(deltas, mmPts[0][0], mmPts[0][1], [1, 1], 'F', true);
        }
      }

      for (const run of runs) {
        if (cad.artSeamEnabled && cad.artSeamCm > 0 && cad.artSeamSide !== 'none') {
          if (cad.artSeamSide === 'both' || cad.artSeamSide === 'left') {
            drawPolyPdf(offsetPolyline2D(run.pts, cad.artSeamCm, run.closed), 2, 132, 199, seamMm, true);
          }
          if (cad.artSeamSide === 'both' || cad.artSeamSide === 'right') {
            drawPolyPdf(offsetPolyline2D(run.pts, -cad.artSeamCm, run.closed), 234, 88, 12, seamMm, true);
          }
        }
        drawPolyPdf(run.pts, 0, 0, 0, mainMm, false);
      }

      // Color name inside contour in PDF!
      const labelText = (curve.colorName || (curve.fillColor ? resolvePortugueseColorName(curve.fillColor) : '')).trim();
      if (cad.showColorNames && curve.showColorName !== false && labelText && curve.points.length >= 3 && allPts.length >= 3) {
        const mmPts = allPts.map(([wx, wy]) => toMm(wx, wy));
        const { cx, cy, width, height } = computePolygonCentroid2D(mmPts);
        const minSpanMm = Math.min(width, height);
        if (minSpanMm >= 3.5) {
          const fontPt = clamp(minSpanMm * 0.9, 5.5, 13);
          const fillActive = curve.closed && cad.showCurveFills && Boolean(curve.fillColor);
          const darkFill = fillActive && isDarkHex(curve.fillColor!);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(fontPt);
          doc.setTextColor(darkFill ? 255 : 15, darkFill ? 255 : 23, darkFill ? 255 : 42);
          doc.text(labelText.toUpperCase(), cx, cy, { align: 'center', baseline: 'middle' });
        }
      }
    }
  }
}

/**
 * Maps CAD curves (across all cones) into a single upright 1:1 gore `goreZeroIdx` (in cm space),
 * computing bilateral drawing seams in TRUE 1:1 real cm, and rendering onto Canvas2D or jsPDF!
 */
export function computeCadPolylinesInUprightGoreCm(
  geom: GomoGeometry,
  cad: LequeCadConfig,
  goreZeroIdx: number,
  visibleGoresPerBlock: number,
  repeatAround: boolean,
  repeatPattern: 'tile' | 'mirror' | 'full',
  xCenterCm: number,
  yTopCm: number
): Array<{
  pts: Array<[number, number]>;
  closed: boolean;
  color: string;
  strokeWidth?: number;
  fillColor?: string | null;
  colorName?: string;
  showColorName?: boolean;
}> {
  if (!cad.curves.length) return [];
  const span = Math.max(1, Math.round(visibleGoresPerBlock || geom.gomos));
  if (!repeatAround && goreZeroIdx >= span) return [];

  const blockIdx = Math.floor(goreZeroIdx / span);
  const localGore = goreZeroIdx % span;
  const blockMirrored = repeatAround && repeatPattern === 'mirror' && blockIdx % 2 === 1;
  const effGore = blockMirrored ? span - 1 - localGore : localGore;

  const uMin = effGore / span;
  const uMax = (effGore + 1) / span;
  const out: Array<{
    pts: Array<[number, number]>;
    closed: boolean;
    color: string;
    strokeWidth?: number;
    fillColor?: string | null;
    colorName?: string;
    showColorName?: boolean;
  }> = [];

  // Map a (u, yCm) into upright 1:1 gore world cm (x, y) even slightly outside [uMin, uMax]
  // so curves crossing the gore edge keep exact slope and get cleanly clipped by gore boundary!
  const toUprightCm = (u: number, yCm: number): [number, number] => {
    const hw = lequeHalfNetAt(geom, yCm);
    const localFracRaw = ((u - uMin) / (uMax - uMin)) * 2 - 1;
    const localFrac = blockMirrored ? -localFracRaw : localFracRaw;
    const netCenterX = xCenterCm + geom.bainhaLateralCm / 2;
    return [netCenterX + localFrac * hw, yTopCm + (geom.lengthCm - yCm)];
  };

  for (const curve of cad.curves) {
    if (curve.points.length < 2) continue;
    const versions = curve.mirror ? [false, true] : [false];
    for (const mirrored of versions) {
      const pts = mirrored ? curve.points.map(mirrorCadPoint) : curve.points;
      let sampled: Array<[number, number]>;
      if (curve.kind === 'bezier') {
        sampled = [];
        const segCount = curve.closed ? pts.length : pts.length - 1;
        for (let i = 0; i < segCount; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % pts.length];
          const c0 = toUprightCm(a.u, a.yCm);
          const c3 = toUprightCm(b.u, b.yCm);
          const hasH =
            Math.abs(a.outDu ?? 0) > 1e-6 ||
            Math.abs(a.outDy ?? 0) > 1e-6 ||
            Math.abs(b.inDu ?? 0) > 1e-6 ||
            Math.abs(b.inDy ?? 0) > 1e-6;
          if (!hasH) {
            if (i === 0) sampled.push(c0);
            sampled.push(c3);
          } else {
            const c1 = toUprightCm(a.u + (a.outDu ?? 0), a.yCm + (a.outDy ?? 0));
            const c2 = toUprightCm(b.u + (b.inDu ?? 0), b.yCm + (b.inDy ?? 0));
            const seg = evaluateCubicBezierSegment2D(c0, c1, c2, c3, 18);
            for (let k = i === 0 ? 0 : 1; k < seg.length; k++) sampled.push(seg[k]);
          }
        }
      } else {
        const mappedCtrl = pts.map((p) => toUprightCm(p.u, p.yCm));
        sampled =
          curve.kind === 'spline' && mappedCtrl.length >= 3
            ? evaluateCatmullRom2D(mappedCtrl, curve.closed, 14)
            : curve.closed && mappedCtrl.length >= 3
              ? [...mappedCtrl, mappedCtrl[0]]
              : mappedCtrl;
      }

      // Keep curves that touch or pass near this gore (allowing seam margin of 4 cm)
      const margin = Math.max(3, cad.artSeamCm + 1.5);
      const touchesGore = sampled.some(([px, py]) => {
        const gy = clamp(geom.lengthCm - (py - yTopCm), 0, geom.lengthCm);
        const hw = geom.halfWidthAt(gy);
        return px >= xCenterCm - hw - margin && px <= xCenterCm + hw + margin;
      });
      if (touchesGore) {
        out.push({
          pts: sampled,
          closed: curve.closed,
          color: curve.color,
          strokeWidth: curve.strokeWidth,
          fillColor: curve.fillColor,
          colorName: curve.colorName,
          showColorName: curve.showColorName,
        });
      }
    }
  }
  return out;
}

/** Renders CAD curves + bilateral drawing seam clipped cleanly inside an upright 1:1 gore on Canvas2D. */
export function drawCadCurvesInUprightGoreCanvas(
  ctx: CanvasRenderingContext2D,
  geom: GomoGeometry,
  cad: LequeCadConfig,
  goreZeroIdx: number,
  visibleGoresPerBlock: number,
  repeatAround: boolean,
  repeatPattern: 'tile' | 'mirror' | 'full',
  xCenterCm: number,
  yTopCm: number,
  sx: (wx: number) => number,
  sy: (wy: number) => number,
  hasColoredBg = false
): void {
  const polys = computeCadPolylinesInUprightGoreCm(
    geom,
    cad,
    goreZeroIdx,
    visibleGoresPerBlock,
    repeatAround,
    repeatPattern,
    xCenterCm,
    yTopCm
  );
  if (polys.length === 0) return;

  // Clip to gore outer contour (including seam allowance)
  const steps = 36;
  ctx.save();
  ctx.beginPath();
  for (let s = 0; s <= steps; s++) {
    const gy = (geom.lengthCm * s) / steps;
    const px = sx(xCenterCm - geom.halfWidthAt(gy));
    const py = sy(yTopCm + (geom.lengthCm - gy));
    if (s === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let s = steps; s >= 0; s--) {
    const gy = (geom.lengthCm * s) / steps;
    const px = sx(xCenterCm + geom.halfWidthAt(gy));
    const py = sy(yTopCm + (geom.lengthCm - gy));
    ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.clip();

  for (const poly of polys) {
    drawPolylineWithBilateralSeamCanvas(ctx, poly.pts, poly.closed, cad, (x, y) => [sx(x), sy(y)], {
      isPrint: true,
      hasColoredBg,
      mainColor: poly.color,
      strokeWidth: poly.strokeWidth,
      fillColor: poly.fillColor,
      colorName: poly.colorName,
      showColorName: poly.showColorName,
    });
  }
  ctx.restore();
}

/** Renders CAD curves + bilateral drawing seam clipped cleanly inside an upright 1:1 gore on jsPDF (mm). */
export function drawCadCurvesInUprightGorePdf(
  doc: jsPDF,
  geom: GomoGeometry,
  cad: LequeCadConfig,
  goreZeroIdx: number,
  visibleGoresPerBlock: number,
  repeatAround: boolean,
  repeatPattern: 'tile' | 'mirror' | 'full',
  xCenterCm: number,
  yTopCm: number,
  offsetYcm: number
): void {
  const polys = computeCadPolylinesInUprightGoreCm(
    geom,
    cad,
    goreZeroIdx,
    visibleGoresPerBlock,
    repeatAround,
    repeatPattern,
    xCenterCm,
    yTopCm
  );
  if (polys.length === 0) return;

  const isInsideGore = (xCm: number, yCm: number): boolean => {
    const gy = geom.lengthCm - (yCm - yTopCm);
    if (gy < -0.2 || gy > geom.lengthCm + 0.2) return false;
    const hw = geom.halfWidthAt(clamp(gy, 0, geom.lengthCm));
    return Math.abs(xCm - xCenterCm) <= hw + 0.05;
  };

  const drawPdfPoly = (
    pts: Array<[number, number]>,
    r: number,
    g: number,
    b: number,
    widthMm: number,
    dashed: boolean
  ) => {
    if (pts.length < 2) return;
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(widthMm);
    const setDash = (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern;
    if (typeof setDash === 'function') {
      setDash.call(doc, dashed ? [1.8, 1.2] : [], 0);
    }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const bPt = pts[i];
      if (!isInsideGore(a[0], a[1]) && !isInsideGore(bPt[0], bPt[1])) continue;
      doc.line(a[0] * 10, (a[1] - offsetYcm) * 10, bPt[0] * 10, (bPt[1] - offsetYcm) * 10);
    }
    if (dashed && typeof setDash === 'function') {
      setDash.call(doc, [], 0);
    }
  };

  for (const poly of polys) {
    const widthLevel = clamp(poly.strokeWidth ?? cad.defaultStrokeWidth ?? 2, 0.5, 6);
    const mainMm = Math.max(0.12, widthLevel * 0.13);
    const seamMm = Math.max(0.1, widthLevel * 0.08);
    if (cad.artSeamEnabled && cad.artSeamCm > 0 && cad.artSeamSide !== 'none') {
      if (cad.artSeamSide === 'both' || cad.artSeamSide === 'left') {
        drawPdfPoly(offsetPolyline2D(poly.pts, cad.artSeamCm, poly.closed), 2, 132, 199, seamMm, true);
      }
      if (cad.artSeamSide === 'both' || cad.artSeamSide === 'right') {
        drawPdfPoly(offsetPolyline2D(poly.pts, -cad.artSeamCm, poly.closed), 234, 88, 12, seamMm, true);
      }
    }
    drawPdfPoly(poly.pts, 0, 0, 0, mainMm, false);

    // Color name inside 1:1 separated gore contour!
    const labelText = (poly.colorName || (poly.fillColor ? resolvePortugueseColorName(poly.fillColor) : '')).trim();
    if (cad.showColorNames && poly.showColorName !== false && labelText && poly.pts.length >= 3) {
      const insidePts = poly.pts.filter(([px, py]) => isInsideGore(px, py));
      if (insidePts.length >= 3) {
        const { cx, cy, width, height } = computePolygonCentroid2D(insidePts);
        if (Math.min(width, height) >= 2) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(clamp(Math.min(width, height) * 1.4, 7, 14));
          doc.setTextColor(15, 23, 42);
          doc.text(labelText.toUpperCase(), cx * 10, (cy - offsetYcm) * 10, { align: 'center', baseline: 'middle' });
        }
      }
    }
  }
}

/**
 * Clips the Canvas2D context to the union of all net gore silhouettes inside `sector`,
 * guaranteeing bilateral drawing seams never bleed outside the outer fan borders.
 */
function clipCanvasToSectorGores(
  ctx: CanvasRenderingContext2D,
  sector: FanSector,
  geom: GomoGeometry,
  mapScreen: (px: number, py: number) => [number, number]
): void {
  const clipSteps = 28;
  ctx.beginPath();
  for (let g = 0; g < sector.goresInSector; g++) {
    for (let s = 0; s <= clipSteps; s++) {
      const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / clipSteps;
      const [x, y] = mapScreen(...sector.mapPoint(g, gy, -lequeHalfNetAt(geom, gy)));
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let s = clipSteps; s >= 0; s--) {
      const gy = sector.yStart + ((sector.yEnd - sector.yStart) * s) / clipSteps;
      const [x, y] = mapScreen(...sector.mapPoint(g, gy, lequeHalfNetAt(geom, gy)));
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.clip();
}

/**
 * Fast 2D Newton-Raphson inverter for a Grade Livre Coons WarpGrid patch:
 * maps a source-image UV point `(tx, ty)` back into exact cone `(coneU, coneV)` in `[0..1] x [0..1]`.
 */
function invertCoonsWarp(
  tx: number,
  ty: number,
  edges: WarpEdges,
  initU = 0.5,
  initV = 0.5
): [number, number] | null {
  let u = clamp(initU, 0, 1);
  let v = clamp(initV, 0, 1);
  const eps = 1e-4;
  for (let iter = 0; iter < 7; iter++) {
    const p = coonsPoint(u, v, edges);
    const ex = p.x - tx;
    const ey = p.y - ty;
    if (ex * ex + ey * ey < 1e-8) return [u, v];
    const pu = coonsPoint(Math.min(1, u + eps), v, edges);
    const pv = coonsPoint(u, Math.min(1, v + eps), edges);
    const duStep = Math.min(1, u + eps) - u || -eps;
    const dvStep = Math.min(1, v + eps) - v || -eps;
    const pU2 = duStep < 0 ? coonsPoint(u + duStep, v, edges) : pu;
    const pV2 = dvStep < 0 ? coonsPoint(u, v + dvStep, edges) : pv;
    const j11 = (pU2.x - p.x) / duStep;
    const j21 = (pU2.y - p.y) / duStep;
    const j12 = (pV2.x - p.x) / dvStep;
    const j22 = (pV2.y - p.y) / dvStep;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-9) break;
    const du = (j22 * ex - j12 * ey) / det;
    const dv = (-j21 * ex + j11 * ey) / det;
    u = clamp(u - clamp(du, -0.45, 0.45), -0.15, 1.15);
    v = clamp(v - clamp(dv, -0.45, 0.45), -0.15, 1.15);
  }
  const fin = coonsPoint(clamp(u, 0, 1), clamp(v, 0, 1), edges);
  if (Math.hypot(fin.x - tx, fin.y - ty) > 0.012) return null;
  return [u, v];
}

function warpEdgesBounds(edges: WarpEdges): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const arr of [edges.top, edges.bottom, edges.left, edges.right]) {
    for (const pt of arr) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  return { minX: minX - 0.04, maxX: maxX + 0.04, minY: minY - 0.04, maxY: maxY + 0.04 };
}

/**
 * Maps an artwork NormalizedVectorPath into continuous world-cm points inside `sector`
 * using the EXACT same projection as `drawWarpedArtworkInFanGore`
 * (supports `rect`, `ready_fan`, AND `ready_fan_cones` / Grade Livre WarpGrid!).
 */
function mapArtworkVectorPathToSectorRuns(
  sector: FanSector,
  geom: GomoGeometry,
  artwork: LequeArtworkConfig,
  vpath: NormalizedVectorPath
): Array<{ pts: Array<[number, number]>; closed: boolean }> {
  const n = vpath.points.length;
  if (n < 2) return [];

  // Grade Livre / Cones separados (`ready_fan_cones` with WarpGrid or per-cone slice)
  if (artwork.fitMode === 'ready_fan_cones' && artwork.coneArtworks) {
    const slice = artwork.coneArtworks[sector.coneIndex];
    if (!slice) return [];
    const totalPts = vpath.closed ? n + 1 : n;
    if (slice.warp) {
      const edges = warpEdgesOf(slice.warp);
      const wb = warpEdgesBounds(edges);
      const orient = coneOrientation(geom, sector);
      const runs: Array<{ pts: Array<[number, number]>; closed: boolean }> = [];
      let cur: Array<[number, number]> = [];
      let lastU = 0.5;
      let lastV = 0.5;
      for (let i = 0; i < totalPts; i++) {
        const [uRaw, vRaw] = vpath.points[i % n];
        if (uRaw < wb.minX || uRaw > wb.maxX || vRaw < wb.minY || vRaw > wb.maxY) {
          if (cur.length >= 2) runs.push({ pts: cur, closed: false });
          cur = [];
          continue;
        }
        const inv = invertCoonsWarp(uRaw, vRaw, edges, lastU, lastV);
        if (inv && inv[0] >= -0.04 && inv[0] <= 1.04 && inv[1] >= -0.04 && inv[1] <= 1.04) {
          lastU = inv[0];
          lastV = inv[1];
          const uCad = orient.flipU ? 1 - inv[0] : inv[0];
          const yCm = orient.flipV
            ? sector.yStart + inv[1] * (sector.yEnd - sector.yStart)
            : sector.yEnd - inv[1] * (sector.yEnd - sector.yStart);
          cur.push(mapCadPointToSectorWorld(sector, geom, { u: uCad, yCm }));
        } else if (cur.length > 0) {
          if (cur.length >= 2) runs.push({ pts: cur, closed: false });
          cur = [];
        }
      }
      if (cur.length >= 2) runs.push({ pts: cur, closed: vpath.closed && cur.length === totalPts });
      return runs;
    }
    return [];
  }

  const isReadyFan = artwork.fitMode === 'ready_fan';
  const maxHw = isReadyFan ? maxHalfNetOf(geom) : 1;
  const span = Math.max(1, Math.round(artwork.goreSpan || sector.goresInSector || 1));
  const scaleX = Math.max(0.2, Math.min(2.5, (artwork.scaleXPct || 100) / 100));
  const scaleY = Math.max(0.2, Math.min(2.5, (artwork.scaleYPct || 100) / 100));
  const offX = (artwork.offsetXPct || 0) / 100;
  const offY = (artwork.offsetYPct || 0) / 100;
  const L = Math.max(1e-3, geom.lengthCm);
  const gores = Math.max(1, sector.goresInSector);
  const startGlobalG = sector.partIndex * gores;
  const endGlobalG = startGlobalG + gores - 1;
  const firstBlock = Math.floor(startGlobalG / span);
  const lastBlock = artwork.repeatAround ? Math.floor(endGlobalG / span) : 0;

  const runs: Array<{ pts: Array<[number, number]>; closed: boolean }> = [];
  const totalPts = vpath.closed ? n + 1 : n;

  for (let blockIdx = firstBlock; blockIdx <= lastBlock; blockIdx++) {
    const mirrorBlock = artwork.repeatPattern === 'mirror' && blockIdx % 2 === 1;
    let cur: Array<[number, number]> = [];
    for (let i = 0; i < totalPts; i++) {
      const [uRaw, vRaw] = vpath.points[i % n];
      const gy = (1 - (0.5 + (vRaw + offY - 0.5) * scaleY)) * L;
      const yClamped = clamp(gy, 0, L);
      const hw = lequeHalfNetAt(geom, yClamped);
      const uNorm = 0.5 + (uRaw + offX - 0.5) * scaleX;
      const uInBlockRaw = isReadyFan ? 0.5 + (uNorm - 0.5) / Math.max(0.05, hw / maxHw) : uNorm;
      const uInBlock = mirrorBlock ? 1 - uInBlockRaw : uInBlockRaw;
      const globalGoreFloat = blockIdx * span + uInBlock * span;
      const localGoreFloat = globalGoreFloat - startGlobalG;

      const insideY = gy >= sector.yStart - 2.5 && gy <= sector.yEnd + 2.5;
      const insideX = localGoreFloat >= -0.15 && localGoreFloat <= gores + 0.15;
      if (insideY && insideX) {
        const gIdx = clamp(Math.floor(localGoreFloat), 0, gores - 1);
        const localFrac = (localGoreFloat - gIdx) * 2 - 1;
        cur.push(sector.mapPoint(gIdx, yClamped, localFrac * hw));
      } else if (cur.length > 0) {
        if (cur.length >= 2) runs.push({ pts: cur, closed: false });
        cur = [];
      }
    }
    if (cur.length >= 2) {
      const isClosedFull = vpath.closed && cur.length === totalPts;
      runs.push({ pts: cur, closed: isClosedFull });
    }
  }
  return runs;
}

/**
 * Draws bilateral drawing seam allowances (+artSeamCm and -artSeamCm) along auto-vectorized
 * artwork boundaries (e.g. blue touching black!) on Canvas2D, clipped strictly inside the fan gores.
 */
export function drawVectorPathsBilateralSeamInSectorCanvas(
  ctx: CanvasRenderingContext2D,
  sector: FanSector,
  geom: GomoGeometry,
  artwork: LequeArtworkConfig | null | undefined,
  cad: LequeCadConfig,
  mapScreen: (px: number, py: number) => [number, number],
  isPrint: boolean
): void {
  if (!cad.artSeamEnabled || !cad.artSeamOnVectorPaths || cad.artSeamCm <= 0 || cad.artSeamSide === 'none') return;
  // Already converted into editable AutoCAD curves (`fromAuto: true`) — avoid double drawing!
  if (cad.curves.some((c) => c.fromAuto)) return;
  const paths = artwork?.vectorPaths;
  if (!artwork || !paths || paths.length === 0) return;

  ctx.save();
  clipCanvasToSectorGores(ctx, sector, geom, mapScreen);
  for (const vp of paths) {
    const runs = mapArtworkVectorPathToSectorRuns(sector, geom, artwork, vp);
    for (const run of runs) {
      drawPolylineWithBilateralSeamCanvas(ctx, run.pts, run.closed, cad, mapScreen, {
        isPrint,
        mainColor: isPrint ? '#000000' : '#ffffff',
      });
    }
  }
  ctx.restore();
}

/**
 * Draws bilateral drawing seam allowances (+artSeamCm and -artSeamCm) along auto-vectorized
 * artwork boundaries inside a jsPDF fan sheet.
 */
export function drawVectorPathsBilateralSeamInSectorPdf(
  doc: jsPDF,
  sector: FanSector,
  geom: GomoGeometry,
  artwork: LequeArtworkConfig | null | undefined,
  cad: LequeCadConfig,
  toMm: (px: number, py: number) => [number, number]
): void {
  if (!cad.artSeamEnabled || !cad.artSeamOnVectorPaths || cad.artSeamCm <= 0 || cad.artSeamSide === 'none') return;
  // Already converted into editable AutoCAD curves (`fromAuto: true`) — avoid double drawing!
  if (cad.curves.some((c) => c.fromAuto)) return;
  const paths = artwork?.vectorPaths;
  if (!artwork || !paths || paths.length === 0) return;

  const setDash = (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern;
  const inSector = (wx: number, wy: number) =>
    wx >= sector.bbox.minX - 0.5 &&
    wx <= sector.bbox.maxX + 0.5 &&
    wy >= sector.bbox.minY - 0.5 &&
    wy <= sector.bbox.maxY + 0.5;

  const drawRun = (pts: Array<[number, number]>, r: number, g: number, b: number, wMm: number, dashed: boolean) => {
    if (pts.length < 2) return;
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(wMm);
    if (typeof setDash === 'function') setDash.call(doc, dashed ? [1.6, 1.2] : [], 0);
    for (let i = 1; i < pts.length; i++) {
      if (!inSector(pts[i - 1][0], pts[i - 1][1]) && !inSector(pts[i][0], pts[i][1])) continue;
      const [x0, y0] = toMm(pts[i - 1][0], pts[i - 1][1]);
      const [x1, y1] = toMm(pts[i][0], pts[i][1]);
      doc.line(x0, y0, x1, y1);
    }
    if (dashed && typeof setDash === 'function') setDash.call(doc, [], 0);
  };

  for (const vp of paths) {
    const runs = mapArtworkVectorPathToSectorRuns(sector, geom, artwork, vp);
    for (const run of runs) {
      if (cad.artSeamSide === 'both' || cad.artSeamSide === 'left') {
        drawRun(offsetPolyline2D(run.pts, cad.artSeamCm, run.closed), 2, 132, 199, 0.12, true);
      }
      if (cad.artSeamSide === 'both' || cad.artSeamSide === 'right') {
        drawRun(offsetPolyline2D(run.pts, -cad.artSeamCm, run.closed), 234, 88, 12, 0.12, true);
      }
      drawRun(run.pts, 0, 0, 0, 0.2, false);
    }
  }
}

/** Ramer-Douglas-Peucker simplification for turning dense vector contours into clean editable AutoCAD control nodes. */
function simplifyCadPoints(pts: LequeCadPoint[], epsU: number, epsY: number): LequeCadPoint[] {
  if (pts.length <= 3) return pts;
  let maxDist = 0;
  let index = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = (b.u - a.u) / Math.max(1e-5, epsU);
  const dy = (b.yCm - a.yCm) / Math.max(1e-5, epsY);
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < pts.length - 1; i++) {
    const px = (pts[i].u - a.u) / Math.max(1e-5, epsU);
    const py = (pts[i].yCm - a.yCm) / Math.max(1e-5, epsY);
    let dist: number;
    if (lenSq < 1e-8) {
      dist = Math.hypot(px, py);
    } else {
      const t = clamp((px * dx + py * dy) / lenSq, 0, 1);
      dist = Math.hypot(px - t * dx, py - t * dy);
    }
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > 1) {
    const left = simplifyCadPoints(pts.slice(0, index + 1), epsU, epsY);
    const right = simplifyCadPoints(pts.slice(index), epsU, epsY);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

/**
 * Converts auto-vectorized contours of an uploaded image DIRECTLY into exact editable AutoCAD curves
 * in normalized (u, yCm) cone coordinates — ZERO polar round-trip distortion, ZERO 42-pt truncation,
 * matching `drawWarpedArtworkInFanGore` pixel-for-pixel in BOTH `rect` and `ready_fan` modes!
 */
export function importVectorPathsAsCadCurves(
  layout: LequeLayout,
  geom: GomoGeometry,
  artwork: LequeArtworkConfig,
  onlyLeftHalfForMirror = false,
  cad?: LequeCadConfig | null
): LequeCadCurve[] {
  const paths = artwork.vectorPaths;
  if (!paths || paths.length === 0) return [];

  const isPerCone = artwork.fitMode === 'ready_fan_cones' && Boolean(artwork.coneArtworks);
  const isReadyFan = artwork.fitMode === 'ready_fan';
  const maxHw = isReadyFan ? maxHalfNetOf(geom) : 1;
  const span = Math.max(1, Math.round(artwork.goreSpan || 1));
  const scaleX = Math.max(0.2, Math.min(2.5, (artwork.scaleXPct || 100) / 100));
  const scaleY = Math.max(0.2, Math.min(2.5, (artwork.scaleYPct || 100) / 100));
  const offX = (artwork.offsetXPct || 0) / 100;
  const offY = (artwork.offsetYPct || 0) / 100;
  const L = Math.max(1e-3, geom.lengthCm);
  const totalCones = layout.sectors.reduce((m, s) => Math.max(m, s.coneIndex + 1), 1);

  const created: LequeCadCurve[] = [];
  let seq = 1;
  const maxCurvesPerSector = 240;
  const maxCurvesTotal = 960;

  for (const sector of layout.sectors) {
    if (sector.partIndex !== 0) continue;
    let sectorCount = 0;
    const gores = Math.max(1, sector.goresInSector);
    const bleed = computeSectorBleed(sector, totalCones, cad);
    const yBleedMin = Math.max(0, sector.yStart - bleed.bottomCm);
    const yBleedMax = Math.min(L, sector.yEnd + bleed.topCm);
    const startGlobalG = sector.partIndex * gores;
    const endGlobalG = startGlobalG + gores - 1;
    const firstBlock = Math.floor(startGlobalG / span);
    const lastBlock = artwork.repeatAround ? Math.floor(endGlobalG / span) : 0;

    // Fine simplification tolerance so curves stay 100% faithful to the drawing while remaining easy to edit
    const epsY = Math.max(0.22, (sector.yEnd - sector.yStart) * 0.0055);
    const epsU = 0.0032;

    const pushSegment = (ptsList: LequeCadPoint[], isFullClosed: boolean) => {
      if (ptsList.length < 2) return;
      const simp = simplifyCadPoints(ptsList, epsU, epsY);
      const closedFlag = isFullClosed && !onlyLeftHalfForMirror && simp.length >= 3;
      if (closedFlag && simp.length >= 3) {
        const f = simp[0];
        const l = simp[simp.length - 1];
        if (Math.hypot(f.u - l.u, (f.yCm - l.yCm) / Math.max(1, sector.yEnd - sector.yStart)) < 1e-3) {
          simp.pop();
        }
      }
      if (simp.length >= 2) {
        created.push({
          id: `cad-auto-${Date.now()}-${seq++}`,
          coneIndex: sector.coneIndex,
          kind: 'polyline',
          closed: closedFlag && simp.length >= 3,
          mirror: onlyLeftHalfForMirror,
          color: '#ffffff',
          fromAuto: true,
          points: simp,
        });
        sectorCount++;
      }
    };

    // Grade Livre / Cones separados (`ready_fan_cones` with WarpGrid) — exact Coons inverse!
    if (isPerCone && artwork.coneArtworks) {
      const slice = artwork.coneArtworks[sector.coneIndex];
      if (!slice) continue;
      if (slice.warp) {
        const edges = warpEdgesOf(slice.warp);
        const wb = warpEdgesBounds(edges);
        const orient = coneOrientation(geom, sector);
        const coneSpanY = Math.max(1e-3, sector.yEnd - sector.yStart);
        const vBleedBot = bleed.bottomCm / coneSpanY;
        const vBleedTop = bleed.topCm / coneSpanY;

        for (const vp of paths) {
          const n = vp.points.length;
          if (n < 3) continue;
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          for (let i = 0; i < n; i++) {
            const [uR, vR] = vp.points[i];
            if (uR < minX) minX = uR;
            if (uR > maxX) maxX = uR;
            if (vR < minY) minY = vR;
            if (vR > maxY) maxY = vR;
          }
          if (maxX < wb.minX || minX > wb.maxX || maxY < wb.minY || minY > wb.maxY) continue;

          const totalPts = vp.closed ? n + 1 : n;
          let cur: LequeCadPoint[] = [];
          let splitOccurred = false;
          let lastU = 0.5;
          let lastV = 0.5;

          for (let i = 0; i < totalPts; i++) {
            const [uRaw, vRaw] = vp.points[i % n];
            if (uRaw < wb.minX || uRaw > wb.maxX || vRaw < wb.minY || vRaw > wb.maxY) {
              if (cur.length >= 2) pushSegment(cur, false);
              cur = [];
              splitOccurred = true;
              continue;
            }
            const inv = invertCoonsWarp(uRaw, vRaw, edges, lastU, lastV);
            if (!inv) {
              if (cur.length >= 2) pushSegment(cur, false);
              cur = [];
              splitOccurred = true;
              continue;
            }
            const [coneU, coneV] = inv;
            const inConeU = coneU >= -0.04 && coneU <= 1.04;
            const inConeV = coneV >= -vBleedTop - 0.02 && coneV <= 1 + vBleedBot + 0.02;
            if (!inConeU || !inConeV) {
              if (cur.length >= 2) pushSegment(cur, false);
              cur = [];
              splitOccurred = true;
              continue;
            }
            lastU = clamp(coneU, 0, 1);
            lastV = clamp(coneV, 0, 1);
            const uCad = orient.flipU ? 1 - coneU : coneU;
            const yCm = orient.flipV
              ? sector.yStart + coneV * coneSpanY
              : sector.yEnd - coneV * coneSpanY;
            cur.push({
              u: clamp(uCad, -0.04, 1.04),
              yCm: clamp(yCm, yBleedMin, yBleedMax),
            });
          }

          if (cur.length >= 2) {
            pushSegment(cur, vp.closed && !splitOccurred);
          }
          if (sectorCount >= maxCurvesPerSector || created.length >= maxCurvesTotal) break;
        }
        if (created.length >= maxCurvesTotal) break;
        continue;
      }
      continue;
    }

    for (const vp of paths) {
      const n = vp.points.length;
      if (n < 3) continue;
      const totalPts = vp.closed ? n + 1 : n;

      // Quick vertical bounds reject against this sector (including top/bottom cone union bleed!)
      let minGy = Infinity;
      let maxGy = -Infinity;
      for (let i = 0; i < n; i++) {
        const gy = (1 - (0.5 + (vp.points[i][1] + offY - 0.5) * scaleY)) * L;
        if (gy < minGy) minGy = gy;
        if (gy > maxGy) maxGy = gy;
      }
      if (maxGy < yBleedMin - 1.5 || minGy > yBleedMax + 1.5) continue;

      for (let blockIdx = firstBlock; blockIdx <= lastBlock; blockIdx++) {
        const mirrorBlock = artwork.repeatPattern === 'mirror' && (((blockIdx % 2) + 2) % 2 === 1);
        let cur: LequeCadPoint[] = [];
        let splitOccurred = false;

        for (let i = 0; i < totalPts; i++) {
          const [uRaw, vRaw] = vp.points[i % n];
          const gy = (1 - (0.5 + (vRaw + offY - 0.5) * scaleY)) * L;
          const yClamped = clamp(gy, 0, L);
          const hw = lequeHalfNetAt(geom, yClamped);
          const uNorm = 0.5 + (uRaw + offX - 0.5) * scaleX;
          const uInBlockRaw = isReadyFan ? 0.5 + (uNorm - 0.5) / Math.max(0.05, hw / maxHw) : uNorm;
          const uInBlock = mirrorBlock ? 1 - uInBlockRaw : uInBlockRaw;
          const localGoreFloat = blockIdx * span + uInBlock * span - startGlobalG;
          const uCad = localGoreFloat / gores;

          const uLeftPad = bleed.leftCm / Math.max(0.25, 2 * hw * gores);
          const uRightPad = bleed.rightCm / Math.max(0.25, 2 * hw * gores);
          const inY = gy >= yBleedMin - 0.25 && gy <= yBleedMax + 0.25;
          const inU = uCad >= -uLeftPad - 0.01 && uCad <= (onlyLeftHalfForMirror ? 0.505 : 1 + uRightPad + 0.01);

          if (!inY || !inU) {
            if (cur.length >= 2) pushSegment(cur, false);
            cur = [];
            splitOccurred = true;
            continue;
          }

          cur.push({
            u: clamp(uCad, -uLeftPad, onlyLeftHalfForMirror ? 0.5 : 1 + uRightPad),
            yCm: clamp(gy, yBleedMin, yBleedMax),
          });
        }

        if (cur.length >= 2) {
          pushSegment(cur, vp.closed && !splitOccurred);
        }
        if (sectorCount >= maxCurvesPerSector || created.length >= maxCurvesTotal) break;
      }
      if (sectorCount >= maxCurvesPerSector || created.length >= maxCurvesTotal) break;
    }
    if (created.length >= maxCurvesTotal) break;
  }

  return created;
}

export interface MirrorNodeMatch {
  curveId: string;
  nodeIdx: number;
  /** True when the matched curve's vertex ordering runs opposite to the source curve (so in/out handles swap). */
  reversedOrder: boolean;
}

export interface MirrorSegmentMatch {
  curveId: string;
  insertAfterIdx: number;
}

function mirrorCadPointData(pt: LequeCadPoint, reversedOrder = false): LequeCadPoint {
  const out: LequeCadPoint = { u: 1 - pt.u, yCm: pt.yCm };
  if (reversedOrder) {
    if (pt.outDu || pt.outDy) {
      out.inDu = -(pt.outDu ?? 0);
      out.inDy = pt.outDy ?? 0;
    }
    if (pt.inDu || pt.inDy) {
      out.outDu = -(pt.inDu ?? 0);
      out.outDy = pt.inDy ?? 0;
    }
  } else {
    if (pt.inDu || pt.inDy) {
      out.inDu = -(pt.inDu ?? 0);
      out.inDy = pt.inDy ?? 0;
    }
    if (pt.outDu || pt.outDy) {
      out.outDu = -(pt.outDu ?? 0);
      out.outDy = pt.outDy ?? 0;
    }
  }
  return out;
}

/**
 * Finds the symmetric counterpart node across the fan centerline (u = 0.5) for a non-mirrored curve
 * (works BOTH for single closed/open contours crossing the centerline AND for paired left/right contours!).
 */
export function findSymmetricMirrorNode(
  sector: FanSector,
  geom: GomoGeometry,
  curves: LequeCadCurve[],
  sourceCurveId: string,
  sourceNodeIdx: number
): MirrorNodeMatch | null {
  const srcCurve = curves.find((c) => c.id === sourceCurveId);
  if (!srcCurve || srcCurve.mirror) return null;
  const srcPt = srcCurve.points[sourceNodeIdx];
  if (!srcPt) return null;

  const [sx, sy] = mapCadPointToSectorWorld(sector, geom, srcPt);
  const [tx, ty] = mapCadPointToSectorWorld(sector, geom, { u: 1 - srcPt.u, yCm: srcPt.yCm });
  // Node lies directly on the centerline -> it is its own mirror
  if (Math.hypot(sx - tx, sy - ty) < 1.0) return null;

  // Dynamic tolerance proportional to sector size (handles slight RDP asymmetry on auto-contours)
  const tolCm = Math.max(2.6, Math.min(20, Math.max(sector.bbox.width, sector.bbox.height) * 0.045));
  const bestMatch: { curve: LequeCadCurve; idx: number; score: number } = {
    curve: srcCurve,
    idx: -1,
    score: Infinity,
  };

  for (const c of curves) {
    if (c.coneIndex !== srcCurve.coneIndex || c.mirror) continue;
    for (let idx = 0; idx < c.points.length; idx++) {
      if (c.id === srcCurve.id && idx === sourceNodeIdx) continue;
      const cand = c.points[idx];
      const [cx, cy] = mapCadPointToSectorWorld(sector, geom, cand);
      const dist = Math.hypot(cx - tx, cy - ty);
      if (dist > tolCm) continue;
      // Prefer a mirror node on the same curve when a symmetric shape crosses u = 0.5
      const score = c.id === srcCurve.id ? dist * 0.85 : dist;
      if (score < bestMatch.score) {
        bestMatch.curve = c;
        bestMatch.idx = idx;
        bestMatch.score = score;
      }
    }
  }

  if (bestMatch.idx < 0) return null;

  // Determine if vertex ordering is reversed (e.g. a single closed loop runs clockwise on both sides, so left vs right are reversed)
  let reversedOrder = bestMatch.curve.id === srcCurve.id;
  const nSrc = srcCurve.points.length;
  const nDst = bestMatch.curve.points.length;
  const srcNextIdx = sourceNodeIdx + 1 < nSrc ? sourceNodeIdx + 1 : srcCurve.closed ? 0 : -1;
  const dstNextIdx = bestMatch.idx + 1 < nDst ? bestMatch.idx + 1 : bestMatch.curve.closed ? 0 : -1;
  const dstPrevIdx = bestMatch.idx - 1 >= 0 ? bestMatch.idx - 1 : bestMatch.curve.closed ? nDst - 1 : -1;
  if (srcNextIdx >= 0 && dstNextIdx >= 0 && dstPrevIdx >= 0) {
    const mNext = { u: 1 - srcCurve.points[srcNextIdx].u, yCm: srcCurve.points[srcNextIdx].yCm };
    const [mnx, mny] = mapCadPointToSectorWorld(sector, geom, mNext);
    const [dnx, dny] = mapCadPointToSectorWorld(sector, geom, bestMatch.curve.points[dstNextIdx]);
    const [dpx, dpy] = mapCadPointToSectorWorld(sector, geom, bestMatch.curve.points[dstPrevIdx]);
    reversedOrder = Math.hypot(dpx - mnx, dpy - mny) < Math.hypot(dnx - mnx, dny - mny);
  }

  return {
    curveId: bestMatch.curve.id,
    nodeIdx: bestMatch.idx,
    reversedOrder,
  };
}

/**
 * Finds the symmetric counterpart segment across u = 0.5 when inserting a midpoint node on a non-mirrored curve.
 */
export function findSymmetricMirrorSegment(
  sector: FanSector,
  geom: GomoGeometry,
  curves: LequeCadCurve[],
  sourceCurveId: string,
  insertAfterIdx: number,
  midPt: LequeCadPoint
): MirrorSegmentMatch | null {
  const srcCurve = curves.find((c) => c.id === sourceCurveId);
  if (!srcCurve || srcCurve.mirror) return null;
  const [mx, my] = mapCadPointToSectorWorld(sector, geom, midPt);
  const [tx, ty] = mapCadPointToSectorWorld(sector, geom, { u: 1 - midPt.u, yCm: midPt.yCm });
  if (Math.hypot(mx - tx, my - ty) < 1.0) return null;

  const tolCm = Math.max(2.6, Math.min(20, Math.max(sector.bbox.width, sector.bbox.height) * 0.045));
  let best: { curveId: string; insertAfterIdx: number; score: number } | null = null;

  for (const c of curves) {
    if (c.coneIndex !== srcCurve.coneIndex || c.mirror) continue;
    const n = c.points.length;
    const segCount = c.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      if (c.id === srcCurve.id && i === insertAfterIdx) continue;
      const a = c.points[i];
      const b = c.points[(i + 1) % n];
      if (b.breakBefore) continue;
      const [ax, ay] = mapCadPointToSectorWorld(sector, geom, a);
      const [bx, by] = mapCadPointToSectorWorld(sector, geom, b);
      const smx = (ax + bx) * 0.5;
      const smy = (ay + by) * 0.5;
      const dist = Math.hypot(smx - tx, smy - ty);
      if (dist > tolCm) continue;
      const score = c.id === srcCurve.id ? dist * 0.85 : dist;
      if (!best || score < best.score) {
        best = { curveId: c.id, insertAfterIdx: i, score };
      }
    }
  }

  return best ? { curveId: best.curveId, insertAfterIdx: best.insertAfterIdx } : null;
}

/**
 * Finds a separate symmetric twin curve across u = 0.5 in the same cone (for paired left/right contours).
 */
export function findSymmetricMirrorCurve(
  sector: FanSector,
  geom: GomoGeometry,
  curves: LequeCadCurve[],
  sourceCurveId: string
): LequeCadCurve | null {
  const srcCurve = curves.find((c) => c.id === sourceCurveId);
  if (!srcCurve || srcCurve.mirror || srcCurve.points.length === 0) return null;

  let sxSum = 0;
  let sySum = 0;
  let txSum = 0;
  let tySum = 0;
  for (const p of srcCurve.points) {
    const [wx, wy] = mapCadPointToSectorWorld(sector, geom, p);
    const [mx, my] = mapCadPointToSectorWorld(sector, geom, { u: 1 - p.u, yCm: p.yCm });
    sxSum += wx;
    sySum += wy;
    txSum += mx;
    tySum += my;
  }
  const n = srcCurve.points.length;
  const scx = sxSum / n;
  const scy = sySum / n;
  const tcx = txSum / n;
  const tcy = tySum / n;
  // Curve centroid sits on the centerline -> single self-symmetric curve, no separate twin
  if (Math.hypot(scx - tcx, scy - tcy) < 1.5) return null;

  const tolCm = Math.max(3.2, Math.min(24, Math.max(sector.bbox.width, sector.bbox.height) * 0.055));
  let best: { curve: LequeCadCurve; dist: number } | null = null;
  for (const c of curves) {
    if (c.id === srcCurve.id || c.coneIndex !== srcCurve.coneIndex || c.mirror || c.points.length === 0) continue;
    let cxSum = 0;
    let cySum = 0;
    for (const p of c.points) {
      const [wx, wy] = mapCadPointToSectorWorld(sector, geom, p);
      cxSum += wx;
      cySum += wy;
    }
    const dist = Math.hypot(cxSum / c.points.length - tcx, cySum / c.points.length - tcy);
    if (dist <= tolCm && (!best || dist < best.dist)) {
      best = { curve: c, dist };
    }
  }
  return best?.curve ?? null;
}

/**
 * Deletes a single node from `curveId` and (when `mirrorEnabled` is active on a non-mirrored curve)
 * also deletes its symmetric counterpart node on the opposite side of the centerline!
 */
export function applyDeleteNodeWithMirror(
  sector: FanSector | null | undefined,
  geom: GomoGeometry,
  curves: LequeCadCurve[],
  curveId: string,
  nodeIdx: number,
  mirrorEnabled: boolean
): LequeCadCurve[] {
  const srcCurve = curves.find((c) => c.id === curveId);
  if (!srcCurve) return curves;
  const pair =
    mirrorEnabled && sector && !srcCurve.mirror
      ? findSymmetricMirrorNode(sector, geom, curves, curveId, nodeIdx)
      : null;

  const out: LequeCadCurve[] = [];
  for (const c of curves) {
    if (c.id === curveId && pair && pair.curveId === curveId) {
      // Both nodes belong to the SAME symmetric curve crossing u = 0.5
      const nextPts = c.points.filter((_, idx) => idx !== nodeIdx && idx !== pair.nodeIdx);
      if (nextPts.length >= 2) {
        out.push({ ...c, fromAuto: false, points: nextPts });
      }
      continue;
    }
    if (c.id === curveId) {
      const nextPts = c.points.filter((_, idx) => idx !== nodeIdx);
      if (nextPts.length >= 2) {
        out.push({ ...c, fromAuto: false, points: nextPts });
      }
      continue;
    }
    if (pair && c.id === pair.curveId) {
      const nextPts = c.points.filter((_, idx) => idx !== pair.nodeIdx);
      if (nextPts.length >= 2) {
        out.push({ ...c, fromAuto: false, points: nextPts });
      }
      continue;
    }
    out.push(c);
  }
  return out;
}

/** Computes mirrored node coordinates (preserving/mirroring Bézier handles) for symmetric node dragging. */
export function buildMirroredNodePoint(pt: LequeCadPoint, reversedOrder: boolean): LequeCadPoint {
  return mirrorCadPointData(pt, reversedOrder);
}
