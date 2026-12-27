import { jsPDF } from 'jspdf';
import { trackUsageDownload } from './pdfExport';
import {
  buildCellPatternSegments,
  type GomoGeometry,
  type TaqueamentoResult,
} from './gomoWizardEngine';
import { coonsPoint, warpEdgesOf, type WarpGrid } from './warpGrid';
import {
  drawCadCurvesInSectorPdf,
  drawCadCurvesInUprightGorePdf,
  drawGoreSeamAllowancesPdf,
  drawVectorPathsBilateralSeamInSectorPdf,
  type LequeCadConfig,
} from './lequeCadEngine';
import {
  despeckleLabels,
  filterSpeckleLabels,
  removeAntiAliasHalos,
  traceColorLayerLoops,
  traceLabelBoundariesToVectorPaths,
  type NormalizedVectorPath,
} from './artworkVectorizer';

export type FanType = 'real' | 'reto';
export type FanPaperPreset = 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'custom';
export type FanPrintMode = 'sheet' | 'real1to1';

/** Normalized crop rectangle inside the source image (0..1). */
export interface NormCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ConeArtworkSlice {
  src: string;
  /** Optional region of the source image that maps onto this cone's sector bbox (used by 'Tudo em 1 imagem' + grade). */
  crop?: NormCrop;
  /** Optional FREE warp grid (like the 3D Lek grid) drawn over the source image for this cone. Top edge = upper arc, bottom = lower arc. */
  warp?: WarpGrid;
  scaleXPct: number;
  scaleYPct: number;
  offsetXPct: number;
  offsetYPct: number;
  goreSpan: number;
  repeatAround: boolean;
}

export interface LequeArtworkConfig {
  /** Data URL / Object URL of the uploaded artwork */
  src: string;
  /** Number of consecutive gomos that share this artwork (e.g. 4, 6, 8, or geom.gomos) */
  goreSpan: number;
  /** Horizontal width scale percentage (20..200, default 100) */
  scaleXPct: number;
  /** Vertical height scale percentage (20..200, default 100) */
  scaleYPct: number;
  /** Horizontal shift percentage (-50..+50, default 0) */
  offsetXPct: number;
  /** Vertical shift percentage (-50..+50, default 0) */
  offsetYPct: number;
  /** Repeat artwork across remaining gomos around the balloon */
  repeatAround: boolean;
  /** Repetition mode around the balloon: 'tile' (lado a lado), 'mirror' (espelho alternado), 'full' (corrido 1x) */
  repeatPattern?: 'tile' | 'mirror' | 'full';
  /** 'rect' = normal rectangular photo/art; 'ready_fan' = 1 ready leque image; 'ready_fan_cones' = separate image per cone */
  fitMode?: 'rect' | 'ready_fan' | 'ready_fan_cones';
  /** Reference 2D LequeLayout used by 'ready_fan' and 'ready_fan_cones' modes */
  readyFanLayout?: LequeLayout | null;
  /** Per-cone artwork slices keyed by coneIndex (0 = Boca .. N-1 = Bico) for 'ready_fan_cones' mode */
  coneArtworks?: Record<number, ConeArtworkSlice>;
  /** When true, render ONLY clean true-vector contour strokes (no color fill) */
  outlineOnly?: boolean;
  /** When true, hide the base raster/vector artwork so ONLY CAD contours & bilateral seam lines print on white paper */
  hideBaseArtwork?: boolean;
  /** Stroke thickness level (1..5) for outlineOnly mode */
  outlineWidth?: number;
  /** Optional fast-preview flag for interactive workspace/drag rendering (uses downscaled texture + lighter mesh). */
  fastPreview?: boolean;
  /** Traced smooth vector paths in normalized [0..1] x [0..1] image UV space */
  vectorPaths?: NormalizedVectorPath[];
}

export const FAN_PAPER_SIZES: Record<Exclude<FanPaperPreset, 'custom'>, { w: number; h: number; label: string }> = {
  A0: { w: 84.1, h: 118.9, label: 'A0 — 84,1 × 118,9 cm' },
  A1: { w: 59.4, h: 84.1, label: 'A1 — 59,4 × 84,1 cm' },
  A2: { w: 42.0, h: 59.4, label: 'A2 — 42,0 × 59,4 cm' },
  A3: { w: 29.7, h: 42.0, label: 'A3 — 29,7 × 42,0 cm' },
  A4: { w: 21.0, h: 29.7, label: 'A4 — 21,0 × 29,7 cm' },
};

export interface FanSector {
  id: string;
  /** Original cone index: 0 = Boca (bottom), totalCones-1 = Bico (top) */
  coneIndex: number;
  /** Visual row index: 0 = Bico (TOP), totalCones-1 = Boca (BOTTOM) */
  visualRow: number;
  partIndex: number;
  partsPerCone: number;
  label: string;
  yStart: number;
  yEnd: number;
  lengthCm: number;
  goresInSector: number;
  fanType: FanType;
  /** True when the cone is narrower at yStart (bottom) and wider at yEnd (top) -> apex at BOTTOM, opens UP */
  narrowAtStart: boolean;
  /** True when laid out straight/flat (middle belly in Leque Reto) */
  isStraightBlock: boolean;
  innerRadiusCm: number;
  deltaTheta: number;
  gorePitchCm: number;
  tacosCount: number;
  bbox: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
  mapPoint: (goreIdx: number, gy: number, localX: number) => [number, number];
}

export interface LequeLayout {
  fanType: FanType;
  partsPerCone: number;
  sectors: FanSector[];
  totalSectors: number;
  totalTacos: number;
  /** 2D (offsetX, offsetY) for each sector in the upright grid (rows = Bico..Boca, cols = Partes) */
  gridOffsets: Array<{ x: number; y: number }>;
  previewBox: {
    minX: number;
    minY: number;
    width: number;
    height: number;
  };
}

function halfNetAt(geom: GomoGeometry, y: number): number {
  return Math.max(0, geom.halfWidthAt(y) - geom.bainhaLateralCm / 2);
}

/** Public helper: half of the net gore width (without lateral hem) at height y. */
export function lequeHalfNetAt(geom: GomoGeometry, y: number): number {
  return halfNetAt(geom, y);
}

const fastPreviewTexCache = new WeakMap<HTMLImageElement, HTMLCanvasElement>();

/**
 * Returns a cached downscaled canvas (<= maxSide px) for fast interactive preview rendering,
 * avoiding thousands of clipped full-resolution drawImage() rasters per frame.
 */
function previewTextureFor(
  img: HTMLImageElement,
  maxSide = 640
): HTMLImageElement | HTMLCanvasElement {
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  if (Math.max(natW, natH) <= maxSide || typeof document === 'undefined') return img;
  const cached = fastPreviewTexCache.get(img);
  if (cached) return cached;
  const scale = maxSide / Math.max(natW, natH);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(natW * scale));
  c.height = Math.max(1, Math.round(natH * scale));
  const cctx = c.getContext('2d');
  if (!cctx) return img;
  cctx.drawImage(img, 0, 0, c.width, c.height);
  fastPreviewTexCache.set(img, c);
  return c;
}

/** Affine-warp one triangle of `img` (source px coords) onto destination triangle (with tiny anti-seam expansion). */
function drawImageTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLCanvasElement,
  sx0: number, sy0: number, sx1: number, sy1: number, sx2: number, sy2: number,
  dx0: number, dy0: number, dx1: number, dy1: number, dx2: number, dy2: number
): void {
  const det = sx0 * (sy1 - sy2) - sy0 * (sx1 - sx2) + (sx1 * sy2 - sx2 * sy1);
  const cx = (dx0 + dx1 + dx2) / 3;
  const cy = (dy0 + dy1 + dy2) / 3;
  const expand = (px: number, py: number): [number, number] => {
    const vx = px - cx;
    const vy = py - cy;
    const len = Math.hypot(vx, vy) || 1;
    return [px + (vx / len) * 0.75, py + (vy / len) * 0.75];
  };
  const [ex0, ey0] = expand(dx0, dy0);
  const [ex1, ey1] = expand(dx1, dy1);
  const [ex2, ey2] = expand(dx2, dy2);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ex0, ey0);
  ctx.lineTo(ex1, ey1);
  ctx.lineTo(ex2, ey2);
  ctx.closePath();
  ctx.clip();
  if (Math.abs(det) < 1e-4) {
    // Pinched corner (e.g. TL == TR at sharp Bico apex): still cover dst triangle cleanly with the sampled texel
    const texW = 'naturalWidth' in img ? img.naturalWidth || img.width : img.width;
    const texH = 'naturalHeight' in img ? img.naturalHeight || img.height : img.height;
    const minDx = Math.min(ex0, ex1, ex2);
    const maxDx = Math.max(ex0, ex1, ex2);
    const minDy = Math.min(ey0, ey1, ey2);
    const maxDy = Math.max(ey0, ey1, ey2);
    const sMx = Math.max(0, Math.min(texW - 1, Math.round((sx0 + sx1 + sx2) / 3)));
    const sMy = Math.max(0, Math.min(texH - 1, Math.round((sy0 + sy1 + sy2) / 3)));
    if (maxDx > minDx && maxDy > minDy) {
      ctx.drawImage(img, sMx, sMy, 1, 1, minDx, minDy, maxDx - minDx, maxDy - minDy);
    }
    ctx.restore();
    return;
  }
  const a = (dx0 * (sy1 - sy2) - sy0 * (dx1 - dx2) + (dx1 * sy2 - dx2 * sy1)) / det;
  const b = (dy0 * (sy1 - sy2) - sy0 * (dy1 - dy2) + (dy1 * sy2 - dy2 * sy1)) / det;
  const c = (sx0 * (dx1 - dx2) - dx0 * (sx1 - sx2) + (sx1 * dx2 - sx2 * dx1)) / det;
  const d = (sx0 * (dy1 - dy2) - dy0 * (sx1 - sx2) + (sx1 * dy2 - sx2 * dy1)) / det;
  const e = (sx0 * (sy1 * dx2 - sy2 * dx1) - sy0 * (sx1 * dx2 - sx2 * dx1) + dx0 * (sx1 * sy2 - sx2 * sy1)) / det;
  const f = (sx0 * (sy1 * dy2 - sy2 * dy1) - sy0 * (sx1 * dy2 - sx2 * dy1) + dy0 * (sx1 * sy2 - sx2 * sy1)) / det;
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

/** Visual orientation of a template cone sector (so u = left→right, v = top→bottom as seen on screen). */
export function coneOrientation(geom: GomoGeometry, sec: FanSector): { flipU: boolean; flipV: boolean } {
  const span = Math.max(1, sec.goresInSector);
  const ymid = (sec.yStart + sec.yEnd) / 2;
  const hw = halfNetAt(geom, ymid);
  const gMid = Math.floor(span / 2);
  const pTop = sec.mapPoint(gMid, sec.yEnd, 0);
  const pBot = sec.mapPoint(gMid, sec.yStart, 0);
  const flipV = !(pTop[1] < pBot[1]);
  const pL = sec.mapPoint(0, ymid, -hw);
  const pR = sec.mapPoint(span - 1, ymid, hw);
  const flipU = pL[0] > pR[0];
  return { flipU, flipV };
}

/** (gore, gy, lx) of a template cone → normalized (u, v) in that cone's visual frame. */
function coneUV(
  geom: GomoGeometry,
  sec: FanSector,
  orient: { flipU: boolean; flipV: boolean },
  g: number,
  gy: number,
  lx: number
): [number, number] {
  const span = Math.max(1, sec.goresInSector);
  const hw = halfNetAt(geom, gy);
  const t = hw > 1e-6 ? Math.max(0, Math.min(1, (lx / hw + 1) / 2)) : 0.5;
  let u = (g + t) / span;
  if (orient.flipU) u = 1 - u;
  const L = Math.max(1e-6, sec.yEnd - sec.yStart);
  const v = orient.flipV ? (gy - sec.yStart) / L : (sec.yEnd - gy) / L;
  return [u, Math.max(0, Math.min(1, v))];
}

/** Normalized (u, v) of a template cone → layout point (inverse of coneUV). */
export function coneUVToLayout(geom: GomoGeometry, sec: FanSector, u: number, v: number): [number, number] {
  const orient = coneOrientation(geom, sec);
  const span = Math.max(1, sec.goresInSector);
  const uu = Math.max(0, Math.min(1, orient.flipU ? 1 - u : u));
  let g = Math.floor(uu * span);
  if (g >= span) g = span - 1;
  const t = uu * span - g;
  const L = sec.yEnd - sec.yStart;
  const gy = orient.flipV ? sec.yStart + v * L : sec.yEnd - v * L;
  const hw = halfNetAt(geom, gy);
  return sec.mapPoint(g, gy, (2 * t - 1) * hw);
}

/** Returns a sampler (gore, gy, lx) → source-image px for a per-cone slice (free warp grid, crop or bbox fit). */
function makeConeSampler(
  geom: GomoGeometry,
  slice: ConeArtworkSlice,
  sec: FanSector,
  imgW: number,
  imgH: number
): (g: number, gy: number, lx: number) => [number, number] {
  if (slice.warp) {
    const edges = warpEdgesOf(slice.warp);
    const orient = coneOrientation(geom, sec);
    return (g, gy, lx) => {
      const [u, v] = coneUV(geom, sec, orient, g, gy, lx);
      const p = coonsPoint(u, v, edges);
      return [p.x * imgW, p.y * imgH];
    };
  }
  const mapSrc = makeConeSrcMapper(slice, sec, imgW, imgH);
  return (g, gy, lx) => {
    const [px, py] = sec.mapPoint(g, gy, lx);
    return mapSrc(px, py);
  };
}

/** Maps a point of a cone sector (layout coords) to source-image pixel coords for a per-cone slice. */
function makeConeSrcMapper(
  slice: ConeArtworkSlice,
  sec: FanSector,
  imgW: number,
  imgH: number
): (px: number, py: number) => [number, number] {
  const sx = Math.max(0.2, Math.min(2.5, (slice.scaleXPct || 100) / 100));
  const sy = Math.max(0.2, Math.min(2.5, (slice.scaleYPct || 100) / 100));
  const ox = (slice.offsetXPct || 0) / 100;
  const oy = (slice.offsetYPct || 0) / 100;
  const sb = sec.bbox;
  const boxW = Math.max(1e-3, sb.width * sx);
  const boxH = Math.max(1e-3, sb.height * sy);
  const minX = sb.minX + sb.width / 2 - boxW / 2 + ox * sb.width;
  const minY = sb.minY + sb.height / 2 - boxH / 2 + oy * sb.height;
  const crop = slice.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  return (px, py) => [
    (crop.x + ((px - minX) / boxW) * crop.w) * imgW,
    (crop.y + ((py - minY) / boxH) * crop.h) * imgH,
  ];
}

/**
 * Detects if the balloon silhouette is a Pião (has a neck local minimum above the main belly
 * followed by a secondary top-ball peak) and returns recommended cone heights.
 */
export function detectRecommendedConeHeights(
  geom: GomoGeometry
): { isPiao: boolean; heights: number[] } {
  const pts = geom.stations;
  const L = geom.lengthCm;
  if (pts.length < 10) {
    return { isPiao: false, heights: [L / 3, L / 3, L / 3] };
  }

  // Find global belly max
  let bellyIdx = 0;
  let maxR = 0;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].radiusCm > maxR) {
      maxR = pts[i].radiusCm;
      bellyIdx = i;
    }
  }

  // Search above belly for a neck (local min) followed by a top ball (local max)
  let bestNeckIdx = -1;
  let bestBallIdx = -1;
  let minNeckR = Infinity;
  let bestBallProminence = 0;

  for (let i = bellyIdx + 2; i < pts.length - 3; i++) {
    if (pts[i].radiusCm < minNeckR) {
      minNeckR = pts[i].radiusCm;
      // Check if radius rises significantly after i
      let peakIdx = -1;
      let peakR = minNeckR;
      for (let j = i + 1; j < pts.length - 1; j++) {
        if (pts[j].radiusCm > peakR) {
          peakR = pts[j].radiusCm;
          peakIdx = j;
        }
      }
      if (peakIdx > i && peakR > minNeckR * 1.12 && peakR - minNeckR > maxR * 0.04) {
        const prom = peakR - minNeckR;
        if (prom > bestBallProminence) {
          bestBallProminence = prom;
          bestNeckIdx = i;
          bestBallIdx = peakIdx;
        }
      }
    }
  }

  if (bestNeckIdx > bellyIdx && bestBallIdx > bestNeckIdx) {
    const yBelly = pts[bellyIdx].y;
    const yNeck = pts[bestNeckIdx].y;
    const yBall = pts[bestBallIdx].y;
    const yLower = Math.max(L * 0.08, yBelly * 0.45);
    const cuts = [0, yLower, yBelly, yNeck, yBall, L];
    const heights = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      heights.push(Math.max(1, cuts[i + 1] - cuts[i]));
    }
    const sum = heights.reduce((a, b) => a + b, 0);
    return {
      isPiao: true,
      heights: heights.map((h) => (h * L) / sum),
    };
  }

  return { isPiao: false, heights: [L / 3, L / 3, L / 3] };
}

/**
 * Computes exact conical (Leque Real) or seamless frustum (Leque Reto) fan sectors
 * ordered TOP = Bico, MIDDLE = Bojo, BOTTOM = Boca, with `partsPerCone` side-by-side!
 */
export function buildLequeLayout(
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  cuts: number[],
  fanType: FanType,
  partsPerCone: number,
  visibleGoresOverride?: number | null
): LequeLayout {
  const effectiveTotalGores =
    visibleGoresOverride != null && visibleGoresOverride >= 1
      ? Math.max(1, Math.min(geom.gomos, Math.round(visibleGoresOverride)))
      : geom.gomos;
  const safeParts = Math.max(1, Math.min(effectiveTotalGores, Math.round(partsPerCone) || 1));
  const totalCones = Math.max(1, cuts.length - 1);
  const sectors: FanSector[] = [];

  // Iterate visual rows from TOP (Bico = totalCones - 1) down to BOTTOM (Boca = 0)
  for (let visualRow = 0; visualRow < totalCones; visualRow++) {
    const cIdx = totalCones - 1 - visualRow;
    const yStart = cuts[cIdx];
    const yEnd = cuts[cIdx + 1];
    const lengthCm = Math.max(0.5, yEnd - yStart);

    // Sample profile along this cone
    const sampleCount = 24;
    const sampleYs: number[] = [];
    const sampleWs: number[] = [];
    let maxFullW = 0.5;
    for (let s = 0; s <= sampleCount; s++) {
      const gy = yStart + (lengthCm * s) / sampleCount;
      const fullW = halfNetAt(geom, gy) * 2;
      sampleYs.push(gy);
      sampleWs.push(fullW);
      if (fullW > maxFullW) maxFullW = fullW;
    }

    const wStart = sampleWs[0];
    const wEnd = sampleWs[sampleWs.length - 1];
    const wMin = Math.min(wStart, wEnd);
    // narrowAtStart = true -> narrow at bottom -> apex at BOTTOM, fan opens UPWARD
    // narrowAtStart = false -> narrow at top -> apex at TOP, fan opens DOWNWARD
    const narrowAtStart = wStart <= wEnd;

    // Exact conical frustum angle per gore: deltaTheta = |wEnd - wStart| / L
    // Only when wEnd ≈ wStart (exact cylinder) is it a straight horizontal band!
    const widthDiff = Math.abs(wEnd - wStart);
    const isStraightBlock = widthDiff / Math.max(1e-3, maxFullW) < 0.025;

    // Count tacos in 1 gore inside this cone
    let tacosPerGoreInCone = 0;
    for (const row of taq.rows) {
      if (row.b <= yStart + 1e-4 || row.a >= yEnd - 1e-4) continue;
      const overlap = Math.min(row.b, yEnd) - Math.max(row.a, yStart);
      if (overlap >= (row.b - row.a) * 0.45) {
        tacosPerGoreInCone += row.cols * (taq.triangular ? 2 : 1);
      }
    }

    // Divide visible gomos into `safeParts` balanced horizontal columns
    const baseGores = Math.floor(effectiveTotalGores / safeParts);
    const extraGores = effectiveTotalGores % safeParts;

    for (let pIdx = 0; pIdx < safeParts; pIdx++) {
      const goresInSector = baseGores + (pIdx < extraGores ? 1 : 0);
      if (goresInSector <= 0) continue;

      // EXACT true geometric cone angle per gore: deltaTheta = |w1 - w0| / L
      // (This ensures adjacent cones match width-to-width to the exact millimeter!)
      let deltaTheta = isStraightBlock ? 0 : widthDiff / Math.max(1, lengthCm);
      const maxTotalSweep = (340 * Math.PI) / 180;
      if (!isStraightBlock && goresInSector * deltaTheta > maxTotalSweep) {
        deltaTheta = maxTotalSweep / goresInSector;
      }

      // Inner radius:
      // - Leque Reto: exact frustum inner radius R_in = wMin / deltaTheta (0 at sharp tip)
      // - Leque Real: tightest non-overlapping R_in so R(y)*deltaTheta >= fullW(y) everywhere
      let innerRadiusCm = 0;
      if (!isStraightBlock) {
        if (fanType === 'reto') {
          innerRadiusCm = wMin < 0.25 ? 0 : wMin / Math.max(1e-5, deltaTheta);
        } else {
          for (let s = 0; s < sampleYs.length; s++) {
            const gy = sampleYs[s];
            const distFromInner = narrowAtStart ? gy - yStart : yEnd - gy;
            const requiredR = (sampleWs[s] * 1.002) / Math.max(1e-5, deltaTheta);
            const candidateInner = requiredR - distFromInner;
            if (candidateInner > innerRadiusCm) {
              innerRadiusCm = candidateInner;
            }
          }
          if (wMin < 0.25 && innerRadiusCm < lengthCm * 0.08) {
            innerRadiusCm = Math.max(0, innerRadiusCm);
          }
        }
      }

      const gorePitchCm = maxFullW;

      const mapPoint = (goreIdx: number, gy: number, localX: number): [number, number] => {
        if (isStraightBlock) {
          const cx = (goreIdx - (goresInSector - 1) / 2) * gorePitchCm;
          return [cx + localX, -(gy - yStart)];
        }
        const distFromInner = narrowAtStart ? gy - yStart : yEnd - gy;
        const R = innerRadiusCm + distFromInner;
        const hwReal = halfNetAt(geom, gy);
        const effLocalX =
          fanType === 'reto' && hwReal > 1e-4
            ? (localX / hwReal) * ((R * deltaTheta) / 2)
            : localX;
        if (narrowAtStart) {
          const theta = -Math.PI / 2 + (goreIdx - (goresInSector - 1) / 2) * deltaTheta;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          return [R * cosT + effLocalX * -sinT, R * sinT + effLocalX * cosT];
        } else {
          const theta = Math.PI / 2 - (goreIdx - (goresInSector - 1) / 2) * deltaTheta;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          return [R * cosT + effLocalX * sinT, R * sinT + effLocalX * -cosT];
        }
      };

      // Compute tight bounding box
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const bboxSamples = 8;
      for (let g = 0; g < goresInSector; g++) {
        for (let s = 0; s <= bboxSamples; s++) {
          const gy = yStart + (lengthCm * s) / bboxSamples;
          const hw = halfNetAt(geom, gy);
          for (const lx of [-hw, hw]) {
            const [px, py] = mapPoint(g, gy, lx);
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
          }
        }
      }

      const coneName =
        cIdx === 0
          ? 'Cone 1 · Boca'
          : cIdx === totalCones - 1
            ? `Cone ${cIdx + 1} · Bico`
            : `Cone ${cIdx + 1}`;
      const label = safeParts > 1 ? `${coneName} (${pIdx + 1}/${safeParts})` : coneName;

      sectors.push({
        id: `fan-${cIdx}-${pIdx}`,
        coneIndex: cIdx,
        visualRow,
        partIndex: pIdx,
        partsPerCone: safeParts,
        label,
        yStart,
        yEnd,
        lengthCm,
        goresInSector,
        fanType,
        narrowAtStart,
        isStraightBlock,
        innerRadiusCm,
        deltaTheta,
        gorePitchCm,
        tacosCount: tacosPerGoreInCone * goresInSector,
        bbox: {
          minX,
          minY,
          maxX,
          maxY,
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
        },
        mapPoint,
      });
    }
  }

  // Arrange sectors in an upright 2D grid:
  // Rows = visualRow (0 = Bico at TOP .. totalCones-1 = Boca at BOTTOM)
  // Columns = partIndex (0 .. safeParts-1 side-by-side horizontally!)
  const colWidths = Array.from({ length: safeParts }, () => 0);
  const rowHeights = Array.from({ length: totalCones }, () => 0);
  for (const s of sectors) {
    if (s.bbox.width > colWidths[s.partIndex]) colWidths[s.partIndex] = s.bbox.width;
    if (s.bbox.height > rowHeights[s.visualRow]) rowHeights[s.visualRow] = s.bbox.height;
  }

  const maxCellW = Math.max(10, ...colWidths);
  const gapX = Math.max(4, maxCellW * 0.05);
  const gapY = Math.max(6, maxCellW * 0.06);

  const colLefts: number[] = [];
  let cx = 0;
  for (let c = 0; c < safeParts; c++) {
    colLefts.push(cx);
    cx += colWidths[c] + gapX;
  }
  const totalGridW = Math.max(10, cx - gapX);

  const rowTops: number[] = [];
  let cy = 0;
  for (let r = 0; r < totalCones; r++) {
    rowTops.push(cy);
    cy += rowHeights[r] + gapY;
  }
  const totalGridH = Math.max(10, cy - gapY);

  const gridOffsets = sectors.map((s) => {
    const cellCenterX = colLefts[s.partIndex] + colWidths[s.partIndex] / 2;
    const cellCenterY = rowTops[s.visualRow] + rowHeights[s.visualRow] / 2;
    const secCenterX = (s.bbox.minX + s.bbox.maxX) / 2;
    const secCenterY = (s.bbox.minY + s.bbox.maxY) / 2;
    return {
      x: cellCenterX - secCenterX,
      y: cellCenterY - secCenterY,
    };
  });

  const totalTacos = sectors.reduce((acc, s) => acc + s.tacosCount, 0);

  return {
    fanType,
    partsPerCone: safeParts,
    sectors,
    totalSectors: sectors.length,
    totalTacos,
    gridOffsets,
    previewBox: {
      minX: -totalGridW * 0.04,
      minY: -totalGridH * 0.04,
      width: totalGridW * 1.08,
      height: totalGridH * 1.08,
    },
  };
}

const cachedLequeWatermarkMap = new Map<string, string | null>();

async function getLequeWatermarkDataUrl(sourceUrl: string | null = '/logo-watermark-v3.png'): Promise<string | null> {
  if (sourceUrl === null || !sourceUrl.trim()) {
    return null;
  }
  const src = sourceUrl.trim();
  if (cachedLequeWatermarkMap.has(src)) {
    return cachedLequeWatermarkMap.get(src) ?? null;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (!src.startsWith('data:')) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = src;
    });
    const size = 320;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cachedLequeWatermarkMap.set(src, null);
      return null;
    }
    ctx.clearRect(0, 0, size, size);
    ctx.globalAlpha = 0.12;
    ctx.filter = 'grayscale(100%)';
    const nw = Math.max(1, img.naturalWidth || size);
    const nh = Math.max(1, img.naturalHeight || size);
    const scale = Math.min(size / nw, size / nh);
    const dw = nw * scale;
    const dh = nh * scale;
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
    const dataUrl = canvas.toDataURL('image/png');
    cachedLequeWatermarkMap.set(src, dataUrl);
    return dataUrl;
  } catch {
    cachedLequeWatermarkMap.set(src, null);
    return null;
  }
}

export interface LequePrintPlacement {
  sector: FanSector;
  xCm: number;
  yCm: number;
  scale: number;
  drawWidthCm: number;
  drawHeightCm: number;
}

export interface LequeSheetPlan {
  paperWcm: number;
  paperHcm: number;
  marginCm: number;
  headerCm: number;
  effectiveScale: number;
  placements: LequePrintPlacement[];
}

/**
 * Packs all fan sectors cleanly onto the chosen paper sheet (A0..A4 or custom)
 * using the upright 2D grid (rows = Bico..Boca, cols = Partes por cone),
 * automatically maximizing sheet usage and respecting `scalePct` (10..100%).
 */
export function planLequePrintSheet(
  layout: LequeLayout,
  paperWcm: number,
  paperHcm: number,
  scalePct: number,
  gapCm = 0.8
): LequeSheetPlan {
  const safeW = Math.max(10, paperWcm || 59.4);
  const safeH = Math.max(10, paperHcm || 84.1);
  const marginCm = Math.min(1.5, Math.min(safeW, safeH) * 0.035);
  const headerCm = Math.min(2.4, safeH * 0.045);
  const availW = Math.max(4, safeW - 2 * marginCm);
  const availH = Math.max(4, safeH - marginCm - headerCm - marginCm);

  if (layout.sectors.length === 0) {
    return { paperWcm: safeW, paperHcm: safeH, marginCm, headerCm, effectiveScale: 1, placements: [] };
  }

  // Group sectors by visualRow (0 = Bico .. totalCones-1 = Boca)
  const maxRow = Math.max(...layout.sectors.map((s) => s.visualRow));
  const rows: FanSector[][] = Array.from({ length: maxRow + 1 }, () => []);
  for (const s of layout.sectors) {
    rows[s.visualRow].push(s);
  }
  for (const row of rows) {
    row.sort((a, b) => a.partIndex - b.partIndex);
  }

  // Compute natural grid dimensions in cm (with label clearance below each row)
  const labelReserveCm = 0.7;
  const maxRowRawW = Math.max(
    1e-3,
    ...rows.map((r) => r.reduce((sum, s) => sum + s.bbox.width, 0))
  );
  const maxColsInRow = Math.max(1, ...rows.map((r) => r.length));
  const totalRawH = rows.reduce((sum, r) => sum + Math.max(0, ...r.map((s) => s.bbox.height)), 0);

  const availWNet = Math.max(2, availW - Math.max(0, maxColsInRow - 1) * gapCm);
  const availHNet = Math.max(2, availH - Math.max(0, rows.length - 1) * (gapCm + labelReserveCm) - labelReserveCm);

  const autoScale = Math.min(availWNet / maxRowRawW, availHNet / Math.max(1e-3, totalRawH));
  const userFactor = Math.max(0.1, Math.min(1, (scalePct || 100) / 100));
  const effectiveScale = autoScale * userFactor;

  const placements: LequePrintPlacement[] = [];
  let cursorY = marginCm + headerCm;

  for (const row of rows) {
    if (row.length === 0) continue;
    const rowDrawH = Math.max(...row.map((s) => s.bbox.height * effectiveScale));
    const rowTotalDrawW =
      row.reduce((sum, s) => sum + s.bbox.width * effectiveScale, 0) +
      Math.max(0, row.length - 1) * gapCm;
    let cursorX = marginCm + Math.max(0, (availW - rowTotalDrawW) / 2);

    for (const sector of row) {
      const drawW = sector.bbox.width * effectiveScale;
      const drawH = sector.bbox.height * effectiveScale;
      placements.push({
        sector,
        xCm: cursorX,
        yCm: cursorY + (rowDrawH - drawH) / 2,
        scale: effectiveScale,
        drawWidthCm: drawW,
        drawHeightCm: drawH,
      });
      cursorX += drawW + gapCm;
    }

    cursorY += rowDrawH + gapCm + labelReserveCm;
  }

  return {
    paperWcm: safeW,
    paperHcm: safeH,
    marginCm,
    headerCm,
    effectiveScale,
    placements,
  };
}

// ============================================================================
// ESCALA REAL 1:1 — ALL INDIVIDUAL GOMOS SEPARATED CLEANLY ON PLOTTER ROLL
// ============================================================================

export interface Real1to1GorePlacement {
  goreIndex: number; // 1..N
  label: string; // "Gomo 01"
  xCenterCm: number;
  yTopCm: number;
  widthCm: number;
  lengthCm: number;
}

export interface LequeReal1to1Plan {
  rollWidthCm: number;
  usableWidthCm: number;
  sideMarginCm: number;
  headerMarginCm: number;
  bottomMarginCm: number;
  gapCm: number;
  totalLengthCm: number;
  goresPerRow: number;
  placements: Real1to1GorePlacement[];
}

  /**
   * Draws a single vertical gore's warped slice of `img` onto a 2D canvas context
   * inside the net gore body `[xLeft(y), xRight(y)]` from bico (top) to boca (bottom).
   * Used both for live 1:1 preview and for high-res 1:1 PDF rasterization.
   */
export function drawWarpedArtworkInUprightGore(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  geom: GomoGeometry,
  artwork: LequeArtworkConfig,
  goreZeroIdx: number,
  xLeftFn: (gy: number) => number,
  xRightFn: (gy: number) => number,
  yMapFn: (gy: number) => number,
  strips = 64,
  coneImgMap?: Record<number, HTMLImageElement>
): void {
  const isPerCone = artwork.fitMode === 'ready_fan_cones';
  const span = Math.max(1, Math.round(artwork.goreSpan || 1));
  if (!isPerCone && !artwork.repeatAround && goreZeroIdx >= span) return;
  const blockIdx = Math.floor(goreZeroIdx / span);
  const mirrorBlock = artwork.repeatPattern === 'mirror' && blockIdx % 2 === 1;
  const rawLocalG = goreZeroIdx % span;
  const localG = mirrorBlock ? span - 1 - rawLocalG : rawLocalG;

  if (!isPerCone && !img) return;
  const imgW = Math.max(1, img?.naturalWidth || img?.width || 1);
  const imgH = Math.max(1, img?.naturalHeight || img?.height || 1);
  const scaleX = Math.max(0.2, Math.min(2.5, (artwork.scaleXPct || 100) / 100));
  const scaleY = Math.max(0.2, Math.min(2.5, (artwork.scaleYPct || 100) / 100));
  const offX = (artwork.offsetXPct || 0) / 100;
  const offY = (artwork.offsetYPct || 0) / 100;

  const u0 = localG / span;
  const u1 = (localG + 1) / span;
  const srcU0 = 0.5 + (u0 - 0.5) / scaleX - offX;
  const srcU1 = 0.5 + (u1 - 0.5) / scaleX - offX;
  const xL = (gy: number) => (mirrorBlock ? xRightFn(gy) : xLeftFn(gy));
  const xR = (gy: number) => (mirrorBlock ? xLeftFn(gy) : xRightFn(gy));

  ctx.save();
  // Clip cleanly to the exact net gore silhouette
  ctx.beginPath();
  for (let s = 0; s <= strips; s++) {
    const gy = (geom.lengthCm * s) / strips;
    const x = xLeftFn(gy);
    const y = yMapFn(gy);
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let s = strips; s >= 0; s--) {
    const gy = (geom.lengthCm * s) / strips;
    ctx.lineTo(xRightFn(gy), yMapFn(gy));
  }
  ctx.closePath();
  ctx.clip();

  // READY-FAN PER-CONE MODE ('cones separados'): unwrap each cone's own aligned image onto this 1:1 upright gore!
  if (isPerCone && artwork.readyFanLayout && artwork.readyFanLayout.sectors.length > 0 && artwork.coneArtworks && coneImgMap) {
    const rfLayout = artwork.readyFanLayout;
    for (let s = 0; s < strips; s++) {
      const gy0 = (geom.lengthCm * s) / strips;
      const gy1 = (geom.lengthCm * (s + 1)) / strips;
      const gyMid = (gy0 + gy1) * 0.5;
      const sec =
        rfLayout.sectors.find((item) => item.partIndex === 0 && gyMid >= item.yStart - 1e-3 && gyMid <= item.yEnd + 1e-3) ??
        rfLayout.sectors.find((item) => gyMid >= item.yStart - 1e-3 && gyMid <= item.yEnd + 1e-3);
      if (!sec) continue;
      const slice = artwork.coneArtworks[sec.coneIndex];
      const cImg = coneImgMap[sec.coneIndex];
      if (!slice || !cImg) continue;
      const cSpan = Math.max(1, Math.round(slice.goreSpan || 1));
      if (!slice.repeatAround && goreZeroIdx >= cSpan) continue;
      const gInSec = Math.min(sec.goresInSector - 1, (goreZeroIdx % cSpan) % Math.max(1, sec.goresInSector));

      const cW = Math.max(1, cImg.naturalWidth || cImg.width || 1);
      const cH = Math.max(1, cImg.naturalHeight || cImg.height || 1);
      const sample = makeConeSampler(geom, slice, sec, cW, cH);

      const hw0 = halfNetAt(geom, gy0);
      const hw1 = halfNetAt(geom, gy1);
      const toSrc = (gy: number, lx: number): [number, number] => sample(gInSec, gy, lx);
      const [sBLx, sBLy] = toSrc(gy0, -hw0);
      const [sBRx, sBRy] = toSrc(gy0, hw0);
      const [sTLx, sTLy] = toSrc(gy1, -hw1);
      const [sTRx, sTRy] = toSrc(gy1, hw1);

      const dBLx = xL(gy0);
      const dBRx = xR(gy0);
      const dBy = yMapFn(gy0);
      const dTLx = xL(gy1);
      const dTRx = xR(gy1);
      const dTy = yMapFn(gy1);

      drawImageTriangle(ctx, cImg, sTLx, sTLy, sTRx, sTRy, sBRx, sBRy, dTLx, dTy, dTRx, dTy, dBRx, dBy);
      drawImageTriangle(ctx, cImg, sTLx, sTLy, sBRx, sBRy, sBLx, sBLy, dTLx, dTy, dBRx, dBy, dBLx, dBy);
    }
    ctx.restore();
    return;
  }

  // READY-FAN MODE ('leque pronto'): continuous zero-gap projection across full balloon height (matches cones seamlessly!)
  if (img && artwork.fitMode === 'ready_fan') {
    const L = Math.max(1e-3, geom.lengthCm);
    const maxHw = maxHalfNetOf(geom);
    const drawTri = (
      sx0: number, sy0: number, sx1: number, sy1: number, sx2: number, sy2: number,
      dx0: number, dy0: number, dx1: number, dy1: number, dx2: number, dy2: number
    ) => {
      const det = sx0 * (sy1 - sy2) - sy0 * (sx1 - sx2) + (sx1 * sy2 - sx2 * sy1);
      if (Math.abs(det) < 1e-4) return;
      const cx = (dx0 + dx1 + dx2) / 3;
      const cy = (dy0 + dy1 + dy2) / 3;
      const expand = (px: number, py: number): [number, number] => {
        const vx = px - cx;
        const vy = py - cy;
        const len = Math.hypot(vx, vy) || 1;
        return [px + (vx / len) * 0.75, py + (vy / len) * 0.75];
      };
      const [ex0, ey0] = expand(dx0, dy0);
      const [ex1, ey1] = expand(dx1, dy1);
      const [ex2, ey2] = expand(dx2, dy2);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ex0, ey0);
      ctx.lineTo(ex1, ey1);
      ctx.lineTo(ex2, ey2);
      ctx.closePath();
      ctx.clip();
      const a = (dx0 * (sy1 - sy2) - sy0 * (dx1 - dx2) + (dx1 * sy2 - dx2 * sy1)) / det;
      const b = (dy0 * (sy1 - sy2) - sy0 * (dy1 - dy2) + (dy1 * sy2 - dy2 * sy1)) / det;
      const c = (sx0 * (dx1 - dx2) - dx0 * (sx1 - sx2) + (sx1 * dx2 - sx2 * dx1)) / det;
      const d = (sx0 * (dy1 - dy2) - dy0 * (sx1 - sx2) + (sx1 * dy2 - sx2 * dy1)) / det;
      const e = (sx0 * (sy1 * dx2 - sy2 * dx1) - sy0 * (sx1 * dx2 - sx2 * dx1) + dx0 * (sx1 * sy2 - sx2 * sy1)) / det;
      const f = (sx0 * (sy1 * dy2 - sy2 * dy1) - sy0 * (sx1 * dy2 - sx2 * dy1) + dy0 * (sx1 * sy2 - sx2 * sy1)) / det;
      ctx.transform(a, b, c, d, e, f);
      ctx.drawImage(img, 0, 0);
      ctx.restore();
    };

    for (let s = 0; s < strips; s++) {
      const gy0 = (L * s) / strips;
      const gy1 = (L * (s + 1)) / strips;
      const vBot = 1 - gy0 / L;
      const vTop = 1 - gy1 / L;
      const svB = (0.5 + (vBot - 0.5) / scaleY - offY) * imgH;
      const svT = (0.5 + (vTop - 0.5) / scaleY - offY) * imgH;
      if (svB <= 0 || svT >= imgH) continue;

      const wr0 = halfNetAt(geom, gy0) / maxHw;
      const wr1 = halfNetAt(geom, gy1) / maxHw;
      const uL0 = 0.5 + ((mirrorBlock ? (localG + 1) / span : localG / span) - 0.5) * wr0;
      const uR0 = 0.5 + ((mirrorBlock ? localG / span : (localG + 1) / span) - 0.5) * wr0;
      const uL1 = 0.5 + ((mirrorBlock ? (localG + 1) / span : localG / span) - 0.5) * wr1;
      const uR1 = 0.5 + ((mirrorBlock ? localG / span : (localG + 1) / span) - 0.5) * wr1;

      const sBLx = (0.5 + (uL0 - 0.5) / scaleX - offX) * imgW;
      const sBRx = (0.5 + (uR0 - 0.5) / scaleX - offX) * imgW;
      const sTLx = (0.5 + (uL1 - 0.5) / scaleX - offX) * imgW;
      const sTRx = (0.5 + (uR1 - 0.5) / scaleX - offX) * imgW;

      const dBLx = xL(gy0);
      const dBRx = xR(gy0);
      const dBy = yMapFn(gy0);
      const dTLx = xL(gy1);
      const dTRx = xR(gy1);
      const dTy = yMapFn(gy1);

      drawTri(sTLx, svT, sTRx, svT, sBRx, svB, dTLx, dTy, dTRx, dTy, dBRx, dBy);
      drawTri(sTLx, svT, sBRx, svB, sBLx, svB, dTLx, dTy, dBRx, dBy, dBLx, dBy);
    }
    ctx.restore();
    return;
  }

  // TRUE VECTOR STROKE MODE: map traced Bézier/Chaikin paths directly into the gore!
  if (artwork.outlineOnly && artwork.vectorPaths && artwork.vectorPaths.length > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(0.85, (artwork.outlineWidth ?? 2) * 0.65);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const L = geom.lengthCm;

    for (const path of artwork.vectorPaths) {
      if (path.points.length < 2) continue;
      // Quick horizontal bounding-box reject against this gore
      let minLx = Infinity;
      let maxLx = -Infinity;
      for (const [u] of path.points) {
        const lx = (0.5 + (u + offX - 0.5) * scaleX) * span - localG;
        if (lx < minLx) minLx = lx;
        if (lx > maxLx) maxLx = lx;
      }
      if (maxLx < -0.05 || minLx > 1.05) continue;

      ctx.beginPath();
      for (let i = 0; i < path.points.length; i++) {
        const [u, v] = path.points[i];
        const lx = (0.5 + (u + offX - 0.5) * scaleX) * span - localG;
        const vGore = 0.5 + (v + offY - 0.5) * scaleY;
        const gy = Math.max(0, Math.min(L, (1 - vGore) * L));
        const xLeft = xL(gy);
        const xRight = xR(gy);
        const px = xLeft + lx * (xRight - xLeft);
        const py = yMapFn(gy);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      if (path.closed) ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  for (let s = 0; s < strips; s++) {
    // v = 0 at bico (gy = lengthCm, top), v = 1 at boca (gy = 0, bottom)
    const v0 = s / strips;
    const v1 = (s + 1) / strips;
    const gyTop = geom.lengthCm * (1 - v0);
    const gyBot = geom.lengthCm * (1 - v1);
    const gyMid = (gyTop + gyBot) * 0.5;

    const srcV0 = 0.5 + (v0 - 0.5) / scaleY - offY;
    const srcV1 = 0.5 + (v1 - 0.5) / scaleY - offY;
    if (srcV1 <= 0 || srcV0 >= 1 || srcU1 <= 0 || srcU0 >= 1) continue;

    // Clamp source rect to image bounds and adjust destination proportionally
    const cU0 = Math.max(0, Math.min(1, srcU0));
    const cU1 = Math.max(0, Math.min(1, srcU1));
    const cV0 = Math.max(0, Math.min(1, srcV0));
    const cV1 = Math.max(0, Math.min(1, srcV1));
    if (cU1 - cU0 <= 1e-5 || cV1 - cV0 <= 1e-5) continue;

    const dXL = xLeftFn(gyMid);
    const dXR = xRightFn(gyMid);
    const dW = dXR - dXL;
    if (dW <= 0.25) continue;

    const dYT = yMapFn(gyTop);
    const dYB = yMapFn(gyBot);
    const dH = dYB - dYT;
    if (Math.abs(dH) <= 0.1) continue;

    const fracU0 = (cU0 - srcU0) / Math.max(1e-6, srcU1 - srcU0);
    const fracU1 = (cU1 - srcU0) / Math.max(1e-6, srcU1 - srcU0);
    const fracV0 = (cV0 - srcV0) / Math.max(1e-6, srcV1 - srcV0);
    const fracV1 = (cV1 - srcV0) / Math.max(1e-6, srcV1 - srcV0);

    const dstX = dXL + fracU0 * dW;
    const dstW = (fracU1 - fracU0) * dW;
    const dstY = dYT + fracV0 * dH;
    const dstH = (fracV1 - fracV0) * dH;

    if (!img) continue;
    if (mirrorBlock) {
      ctx.save();
      ctx.translate(dstX + dstW, dstY);
      ctx.scale(-1, 1);
      ctx.drawImage(
        img,
        cU0 * imgW,
        cV0 * imgH,
        (cU1 - cU0) * imgW,
        (cV1 - cV0) * imgH,
        -0.4,
        -0.4,
        dstW + 0.8,
        dstH + 0.8
      );
      ctx.restore();
    } else {
      ctx.drawImage(
        img,
        cU0 * imgW,
        cV0 * imgH,
        (cU1 - cU0) * imgW,
        (cV1 - cV0) * imgH,
        dstX - 0.4,
        dstY - 0.4,
        dstW + 0.8,
        dstH + 0.8
      );
    }
  }
  ctx.restore();
}

export interface LequeSectorBleed {
  leftCm: number;
  rightCm: number;
  bottomCm: number;
  topCm: number;
}

export function maxHalfNetOf(geom: GomoGeometry): number {
  const L = Math.max(1e-3, geom.lengthCm);
  let mx = 1e-3;
  const samples = 40;
  for (let i = 0; i <= samples; i++) {
    const hw = halfNetAt(geom, (L * i) / samples);
    if (hw > mx) mx = hw;
  }
  return mx;
}

export function computeSectorBleed(
  sector: FanSector,
  totalCones: number,
  cad?: {
    goreSeamEnabled: boolean;
    goreSeamCm: number;
    goreSeamSide: 'both' | 'left' | 'right' | 'none';
    coneSeamEnabled: boolean;
    coneSeamCm: number;
    coneSeamSide: 'both' | 'top' | 'bottom' | 'none';
  } | null
): LequeSectorBleed {
  if (!cad) return { leftCm: 0, rightCm: 0, bottomCm: 0, topCm: 0 };
  const gSeam = cad.goreSeamEnabled && cad.goreSeamCm > 0 ? cad.goreSeamCm : 0;
  const cSeam = cad.coneSeamEnabled && cad.coneSeamCm > 0 && totalCones > 1 ? cad.coneSeamCm : 0;
  return {
    leftCm: gSeam > 0 && (cad.goreSeamSide === 'both' || cad.goreSeamSide === 'left') ? gSeam : 0,
    rightCm: gSeam > 0 && (cad.goreSeamSide === 'both' || cad.goreSeamSide === 'right') ? gSeam : 0,
    bottomCm:
      cSeam > 0 && sector.coneIndex > 0 && (cad.coneSeamSide === 'both' || cad.coneSeamSide === 'bottom')
        ? cSeam
        : 0,
    topCm:
      cSeam > 0 && sector.coneIndex < totalCones - 1 && (cad.coneSeamSide === 'both' || cad.coneSeamSide === 'top')
        ? cSeam
        : 0,
  };
}

/**
 * Draws a warped artwork slice inside a curved/fan `FanSector` gore `g` using affine strip mapping.
 */
export function drawWarpedArtworkInFanGore(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  geom: GomoGeometry,
  sector: FanSector,
  goreInSectorIdx: number,
  artwork: LequeArtworkConfig,
  toScreen: (px: number, py: number) => [number, number],
  strips = 22,
  coneImgMap?: Record<number, HTMLImageElement>,
  bleed?: LequeSectorBleed | null
): void {
  const isPerCone = artwork.fitMode === 'ready_fan_cones';
  const span = Math.max(1, Math.round(artwork.goreSpan || 1));
  const globalG = sector.partIndex * sector.goresInSector + goreInSectorIdx;
  if (!isPerCone && !artwork.repeatAround && globalG >= span) return;
  const blockIdx = Math.floor(globalG / span);
  const mirrorBlock = artwork.repeatPattern === 'mirror' && blockIdx % 2 === 1;
  const rawLocalG = globalG % span;
  const localG = mirrorBlock ? span - 1 - rawLocalG : rawLocalG;

  if (!isPerCone && !img) return;
  const imgW = Math.max(1, img?.naturalWidth || img?.width || 1);
  const imgH = Math.max(1, img?.naturalHeight || img?.height || 1);
  const scaleX = Math.max(0.2, Math.min(2.5, (artwork.scaleXPct || 100) / 100));
  const scaleY = Math.max(0.2, Math.min(2.5, (artwork.scaleYPct || 100) / 100));
  const offX = (artwork.offsetXPct || 0) / 100;
  const offY = (artwork.offsetYPct || 0) / 100;

  const gLeftCm = goreInSectorIdx === 0 ? (bleed?.leftCm ?? 0) : 0;
  const gRightCm = goreInSectorIdx === sector.goresInSector - 1 ? (bleed?.rightCm ?? 0) : 0;
  const gBotCm = bleed?.bottomCm ?? 0;
  const gTopCm = bleed?.topCm ?? 0;
  const L = Math.max(1e-3, geom.lengthCm);
  const yDraw0 = Math.max(0, sector.yStart - gBotCm);
  const yDraw1 = Math.min(L, sector.yEnd + gTopCm);

  // Clip to gore silhouette INCLUDING outward closing seams (left/right) and outward cone union flaps (top/bottom)!
  const clipSteps = Math.max(strips, 48);
  ctx.save();
  ctx.beginPath();
  for (let s = 0; s <= clipSteps; s++) {
    const gy = yDraw0 + ((yDraw1 - yDraw0) * s) / clipSteps;
    const [x, y] = toScreen(...sector.mapPoint(goreInSectorIdx, gy, -halfNetAt(geom, gy) - gLeftCm));
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let s = clipSteps; s >= 0; s--) {
    const gy = yDraw0 + ((yDraw1 - yDraw0) * s) / clipSteps;
    const [x, y] = toScreen(...sector.mapPoint(goreInSectorIdx, gy, halfNetAt(geom, gy) + gRightCm));
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.clip();

  // READY-FAN PER-CONE MODE ('cones separados'): project each cone's own uploaded image onto its exact sector + bleed!
  if (isPerCone && artwork.coneArtworks && coneImgMap) {
    const slice = artwork.coneArtworks[sector.coneIndex];
    const cImg = coneImgMap[sector.coneIndex];
    if (!slice || !cImg) {
      ctx.restore();
      return;
    }
    const cSpan = Math.max(1, Math.round(slice.goreSpan || 1));
    if (!slice.repeatAround && globalG >= cSpan) {
      ctx.restore();
      return;
    }
    const tex = strips <= 24 || artwork.fastPreview ? previewTextureFor(cImg, 640) : cImg;
    const cW = Math.max(1, 'naturalWidth' in tex ? tex.naturalWidth || tex.width : tex.width || 1);
    const cH = Math.max(1, 'naturalHeight' in tex ? tex.naturalHeight || tex.height : tex.height || 1);
    const srcSec =
      artwork.readyFanLayout?.sectors.find((s) => s.coneIndex === sector.coneIndex && s.partIndex === 0) ?? sector;
    const gInSrc = Math.min(srcSec.goresInSector - 1, (globalG % cSpan) % Math.max(1, srcSec.goresInSector));
    const sample = makeConeSampler(geom, slice, srcSec, cW, cH);
    const nStrips = artwork.fastPreview ? Math.min(strips, 12) : strips <= 24 ? Math.max(strips, 22) : Math.max(strips, 44);
    const nCols = slice.warp && !artwork.fastPreview ? 2 : 1;
    const colsP1 = nCols + 1;
    const sxBuf = new Float64Array((nStrips + 1) * colsP1);
    const syBuf = new Float64Array((nStrips + 1) * colsP1);
    const dxBuf = new Float64Array((nStrips + 1) * colsP1);
    const dyBuf = new Float64Array((nStrips + 1) * colsP1);
    for (let s = 0; s <= nStrips; s++) {
      const gy = yDraw0 + ((yDraw1 - yDraw0) * s) / nStrips;
      const hw = halfNetAt(geom, gy);
      const lxMin = -hw - gLeftCm;
      const lxMax = hw + gRightCm;
      for (let col = 0; col < colsP1; col++) {
        const lx = lxMin + ((lxMax - lxMin) * col) / nCols;
        const idx = s * colsP1 + col;
        const [sx, sy] = sample(gInSrc, gy, lx);
        const [dx, dy] = toScreen(...sector.mapPoint(goreInSectorIdx, gy, lx));
        sxBuf[idx] = sx;
        syBuf[idx] = sy;
        dxBuf[idx] = dx;
        dyBuf[idx] = dy;
      }
    }
    for (let s = 0; s < nStrips; s++) {
      const r0 = s * colsP1;
      const r1 = (s + 1) * colsP1;
      for (let col = 0; col < nCols; col++) {
        const iA = r0 + col;
        const iB = r0 + col + 1;
        const iC = r1 + col + 1;
        const iD = r1 + col;
        drawImageTriangle(
          ctx,
          tex,
          sxBuf[iA], syBuf[iA], sxBuf[iB], syBuf[iB], sxBuf[iC], syBuf[iC],
          dxBuf[iA], dyBuf[iA], dxBuf[iB], dyBuf[iB], dxBuf[iC], dyBuf[iC]
        );
        drawImageTriangle(
          ctx,
          tex,
          sxBuf[iA], syBuf[iA], sxBuf[iC], syBuf[iC], sxBuf[iD], syBuf[iD],
          dxBuf[iA], dyBuf[iA], dxBuf[iC], dyBuf[iC], dxBuf[iD], dyBuf[iD]
        );
      }
    }
    ctx.restore();
    return;
  }

  const isReadyFan = artwork.fitMode === 'ready_fan';
  const maxHw = isReadyFan ? maxHalfNetOf(geom) : 1;

  // TRUE VECTOR STROKE MODE: map traced smooth paths directly into curved fan gore + outward seam flaps!
  if (artwork.outlineOnly && artwork.vectorPaths && artwork.vectorPaths.length > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(0.75, (artwork.outlineWidth ?? 2) * 0.55);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const path of artwork.vectorPaths) {
      if (path.points.length < 2) continue;
      let minGy = Infinity;
      let maxGy = -Infinity;
      for (const [, v] of path.points) {
        const gy = (1 - (0.5 + (v + offY - 0.5) * scaleY)) * L;
        if (gy < minGy) minGy = gy;
        if (gy > maxGy) maxGy = gy;
      }
      if (maxGy < yDraw0 - 1.5 || minGy > yDraw1 + 1.5) continue;

      ctx.beginPath();
      for (let i = 0; i < path.points.length; i++) {
        const [u, v] = path.points[i];
        const gy = (1 - (0.5 + (v + offY - 0.5) * scaleY)) * L;
        const gyClamped = Math.max(0, Math.min(L, gy));
        const hw = halfNetAt(geom, gyClamped);
        const uNorm = 0.5 + (u + offX - 0.5) * scaleX;
        const uFlat = isReadyFan ? 0.5 + (uNorm - 0.5) / Math.max(0.05, hw / maxHw) : uNorm;
        const lx = uFlat * span - localG;
        const effLx = mirrorBlock ? 1 - lx : lx;
        const [px, py] = toScreen(...sector.mapPoint(goreInSectorIdx, gy, (effLx * 2 - 1) * hw));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      if (path.closed) ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const drawTexturedTri = (
    sx0: number, sy0: number, sx1: number, sy1: number, sx2: number, sy2: number,
    dx0: number, dy0: number, dx1: number, dy1: number, dx2: number, dy2: number
  ) => {
    const det = sx0 * (sy1 - sy2) - sy0 * (sx1 - sx2) + (sx1 * sy2 - sx2 * sy1);
    if (Math.abs(det) < 1e-4) return;
    // Expand clip triangle slightly outward from centroid to eliminate diagonal anti-alias seams
    const cx = (dx0 + dx1 + dx2) / 3;
    const cy = (dy0 + dy1 + dy2) / 3;
    const expand = (px: number, py: number): [number, number] => {
      const vx = px - cx;
      const vy = py - cy;
      const len = Math.hypot(vx, vy) || 1;
      return [px + (vx / len) * 0.75, py + (vy / len) * 0.75];
    };
    const [ex0, ey0] = expand(dx0, dy0);
    const [ex1, ey1] = expand(dx1, dy1);
    const [ex2, ey2] = expand(dx2, dy2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ex0, ey0);
    ctx.lineTo(ex1, ey1);
    ctx.lineTo(ex2, ey2);
    ctx.closePath();
    ctx.clip();
    const a = (dx0 * (sy1 - sy2) - sy0 * (dx1 - dx2) + (dx1 * sy2 - dx2 * sy1)) / det;
    const b = (dy0 * (sy1 - sy2) - sy0 * (dy1 - dy2) + (dy1 * sy2 - dy2 * sy1)) / det;
    const c = (sx0 * (dx1 - dx2) - dx0 * (sx1 - sx2) + (sx1 * dx2 - sx2 * dx1)) / det;
    const d = (sx0 * (dy1 - dy2) - dy0 * (sx1 - sx2) + (sx1 * dy2 - sx2 * dy1)) / det;
    const e = (sx0 * (sy1 * dx2 - sy2 * dx1) - sy0 * (sx1 * dx2 - sx2 * dx1) + dx0 * (sx1 * sy2 - sx2 * sy1)) / det;
    const f = (sx0 * (sy1 * dy2 - sy2 * dy1) - sy0 * (sx1 * dy2 - sx2 * dy1) + dy0 * (sx1 * sy2 - sx2 * sy1)) / det;
    ctx.transform(a, b, c, d, e, f);
    if (img) ctx.drawImage(img, 0, 0);
    ctx.restore();
  };

  /**
   * Computes exact image source pixel (su, sv) for ANY (globalGore, localFrac, gy) —
   * 100% continuous across ALL cone joins (ZERO gap loss!) in both `rect` and `ready_fan` modes!
   */
  const sampleSrcPx = (gIdxGlobal: number, localFrac: number, gy: number): [number, number] => {
    const bIdx = Math.floor(gIdxGlobal / span);
    const rG = ((gIdxGlobal % span) + span) % span;
    const mir = artwork.repeatPattern === 'mirror' && (((bIdx % 2) + 2) % 2 === 1);
    const effG = mir ? span - 1 - rG : rG;
    const effF = mir ? -localFrac : localFrac;
    const uFlat = (effG + (effF + 1) / 2) / span;
    const uNorm = isReadyFan
      ? 0.5 + (uFlat - 0.5) * (halfNetAt(geom, Math.max(0, Math.min(L, gy))) / maxHw)
      : uFlat;
    const vNorm = 1 - gy / L;
    const su = (0.5 + (uNorm - 0.5) / scaleX - offX) * imgW;
    const sv = (0.5 + (vNorm - 0.5) / scaleY - offY) * imgH;
    return [su, sv];
  };

  const drawQuadBand = (
    gy0: number,
    gy1: number,
    lx0L: number,
    lx0R: number,
    lx1L: number,
    lx1R: number,
    sBL: [number, number],
    sBR: [number, number],
    sTL: [number, number],
    sTR: [number, number]
  ) => {
    const minSu = Math.min(sBL[0], sBR[0], sTL[0], sTR[0]);
    const maxSu = Math.max(sBL[0], sBR[0], sTL[0], sTR[0]);
    const minSv = Math.min(sBL[1], sBR[1], sTL[1], sTR[1]);
    const maxSv = Math.max(sBL[1], sBR[1], sTL[1], sTR[1]);
    if (maxSu <= 0 || minSu >= imgW || maxSv <= 0 || minSv >= imgH) return;

    const [pBLx, pBLy] = toScreen(...sector.mapPoint(goreInSectorIdx, gy0, lx0L));
    const [pBRx, pBRy] = toScreen(...sector.mapPoint(goreInSectorIdx, gy0, lx0R));
    const [pTLx, pTLy] = toScreen(...sector.mapPoint(goreInSectorIdx, gy1, lx1L));
    const [pTRx, pTRy] = toScreen(...sector.mapPoint(goreInSectorIdx, gy1, lx1R));

    drawTexturedTri(sTL[0], sTL[1], sTR[0], sTR[1], sBR[0], sBR[1], pTLx, pTLy, pTRx, pTRy, pBRx, pBRy);
    drawTexturedTri(sTL[0], sTL[1], sBR[0], sBR[1], sBL[0], sBL[1], pTLx, pTLy, pBRx, pBRy, pBLx, pBLy);
  };

  const wrapClosedBalloon = artwork.repeatAround || span >= geom.gomos;
  const totalStrips = Math.max(strips, gBotCm > 0 || gTopCm > 0 ? strips + 4 : strips);

  for (let s = 0; s < totalStrips; s++) {
    const gy0 = yDraw0 + ((yDraw1 - yDraw0) * s) / totalStrips;
    const gy1 = yDraw0 + ((yDraw1 - yDraw0) * (s + 1)) / totalStrips;
    const hw0 = halfNetAt(geom, gy0);
    const hw1 = halfNetAt(geom, gy1);

    // 1. Main gore body ([-hw, +hw]) extending seamlessly through top/bottom cone union flaps!
    const sBL = sampleSrcPx(globalG, -1, gy0);
    const sBR = sampleSrcPx(globalG, 1, gy0);
    const sTL = sampleSrcPx(globalG, -1, gy1);
    const sTR = sampleSrcPx(globalG, 1, gy1);
    drawQuadBand(gy0, gy1, -hw0, hw0, -hw1, hw1, sBL, sBR, sTL, sTR);

    // 2. Left outward closing seam flap (bainha de fechamento esquerda — continuação do gomo vizinho!)
    if (gLeftCm > 0) {
      const f0 = gLeftCm / Math.max(0.25, hw0);
      const f1 = gLeftCm / Math.max(0.25, hw1);
      if (wrapClosedBalloon) {
        const lBL = sampleSrcPx(globalG - 1, 1 - f0, gy0);
        const lBR = sampleSrcPx(globalG - 1, 1, gy0);
        const lTL = sampleSrcPx(globalG - 1, 1 - f1, gy1);
        const lTR = sampleSrcPx(globalG - 1, 1, gy1);
        drawQuadBand(gy0, gy1, -hw0 - gLeftCm, -hw0, -hw1 - gLeftCm, -hw1, lBL, lBR, lTL, lTR);
      } else {
        const rawLBL = sampleSrcPx(globalG, -1 - f0, gy0);
        const rawLTL = sampleSrcPx(globalG, -1 - f1, gy1);
        const clampEdgeL = (outer: [number, number], inner: [number, number]): [number, number] => {
          if (outer[0] < 0 && inner[0] >= 0 && inner[0] <= imgW) {
            return [Math.min(imgW - 0.5, inner[0] + 1.5), outer[1]];
          }
          return outer;
        };
        const lBL = clampEdgeL(rawLBL, sBL);
        const lTL = clampEdgeL(rawLTL, sTL);
        drawQuadBand(gy0, gy1, -hw0 - gLeftCm, -hw0, -hw1 - gLeftCm, -hw1, lBL, sBL, lTL, sTL);
      }
    }

    // 3. Right outward closing seam flap (bainha de fechamento direita — continuação do gomo vizinho!)
    if (gRightCm > 0) {
      const f0 = gRightCm / Math.max(0.25, hw0);
      const f1 = gRightCm / Math.max(0.25, hw1);
      if (wrapClosedBalloon) {
        const rBL = sampleSrcPx(globalG + 1, -1, gy0);
        const rBR = sampleSrcPx(globalG + 1, -1 + f0, gy0);
        const rTL = sampleSrcPx(globalG + 1, -1, gy1);
        const rTR = sampleSrcPx(globalG + 1, -1 + f1, gy1);
        drawQuadBand(gy0, gy1, hw0, hw0 + gRightCm, hw1, hw1 + gRightCm, rBL, rBR, rTL, rTR);
      } else {
        const rawRBR = sampleSrcPx(globalG, 1 + f0, gy0);
        const rawRTR = sampleSrcPx(globalG, 1 + f1, gy1);
        const clampEdgeR = (outer: [number, number], inner: [number, number]): [number, number] => {
          if (outer[0] > imgW && inner[0] >= 0 && inner[0] <= imgW) {
            return [Math.max(0.5, inner[0] - 1.5), outer[1]];
          }
          return outer;
        };
        const rBR = clampEdgeR(rawRBR, sBR);
        const rTR = clampEdgeR(rawRTR, sTR);
        drawQuadBand(gy0, gy1, hw0, hw0 + gRightCm, hw1, hw1 + gRightCm, sBR, rBR, sTR, rTR);
      }
    }
  }
  ctx.restore();
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (!src.startsWith('data:') && !src.startsWith('blob:')) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = src;
    });
  } catch {
    return null;
  }
}

export interface VectorizedArtworkResult {
  dataUrl: string;
  palette: string[]; // original quantized hex colors (sorted by frequency)
  vectorPaths: NormalizedVectorPath[];
}

function rgbToHexStr(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0, 0, 0];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export type SubtoneCleanupLevel = 'original' | 'leve' | 'medio' | 'forte';

/**
 * Merges perceptually very close palette clusters (subtone cleanup, e.g. JPEG shadows & compression noise)
 * into clean flat silk colors, preserving dominant hues.
 */
function mergeCloseSubtones(
  labels: Int16Array,
  centroids: Array<[number, number, number]>,
  freq: Uint32Array,
  thresholdDist: number
): { labels: Int16Array; centroids: Array<[number, number, number]>; freq: Uint32Array } {
  if (thresholdDist <= 0 || centroids.length <= 2) {
    return { labels, centroids, freq };
  }
  const n = centroids.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => freq[b] - freq[a]);
  const mergedTo = new Int16Array(n).fill(-1);
  const kept: Array<[number, number, number]> = [];
  const keptFreq: number[] = [];

  // Weighted perceptual RGB distance (closer to human sensitivity for silk colors)
  const colorDist = (a: [number, number, number], b: [number, number, number]) => {
    const rMean = (a[0] + b[0]) * 0.5;
    const dr = a[0] - b[0];
    const dg = a[1] - b[1];
    const db = a[2] - b[2];
    const wr = 2 + rMean / 256;
    const wg = 4;
    const wb = 2 + (255 - rMean) / 256;
    return Math.sqrt((wr * dr * dr + wg * dg * dg + wb * db * db) / 9);
  };

  for (const idx of order) {
    if (freq[idx] === 0) continue;
    const col = centroids[idx];
    let target = -1;
    let bestD = Infinity;
    for (let k = 0; k < kept.length; k++) {
      const d = colorDist(col, kept[k]);
      if (d <= thresholdDist && d < bestD) {
        bestD = d;
        target = k;
      }
    }
    if (target >= 0) {
      mergedTo[idx] = target;
      keptFreq[target] += freq[idx];
    } else {
      mergedTo[idx] = kept.length;
      kept.push(col);
      keptFreq.push(freq[idx]);
    }
  }

  const outLabels = new Int16Array(labels.length);
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    outLabels[i] = l >= 0 ? mergedTo[l] : -1;
  }
  return {
    labels: outLabels,
    centroids: kept,
    freq: Uint32Array.from(keptFreq),
  };
}

/**
 * Vectorizes / posterizes an artwork image into crisp flat colors
 * (ideal for papel de seda / silkscreen / plotter cutting), supporting both explicit `colorCount`
 * and 4-level `subtoneCleanup` ('original' | 'leve' | 'medio' | 'forte') presets.
 */
export async function vectorizeArtworkImage(
  src: string,
  colorCount: number,
  options: {
    showContours?: boolean;
    outlineOnly?: boolean;
    outlineWidth?: number; // 1..5
    smoothness?: number; // 0..4 spline curve smoothness
    filterSpeckle?: number; // 4..120 min speckle area px (VTracer filter_speckle)
    colorOverrides?: Record<number, string>; // palette index -> hex or 'transparent'
    subtoneCleanup?: SubtoneCleanupLevel;
    highRes?: boolean;
    extractVectorPaths?: boolean;
  } = {}
): Promise<VectorizedArtworkResult | null> {
  const img = await loadImageElement(src);
  if (!img) return null;

  const subtone = options.subtoneCleanup;
  const subtonePreset =
    subtone === 'original'
      ? { maxColors: 28, mergeDist: 10, speckle: 8, smooth: 0.7 }
      : subtone === 'leve'
        ? { maxColors: 22, mergeDist: 19, speckle: 16, smooth: 1.1 }
        : subtone === 'medio'
          ? { maxColors: 18, mergeDist: 29, speckle: 26, smooth: 1.5 }
          : subtone === 'forte'
            ? { maxColors: 12, mergeDist: 44, speckle: 44, smooth: 2.0 }
            : null;

  const k = subtonePreset
    ? subtonePreset.maxColors
    : Math.max(2, Math.min(28, Math.round(colorCount) || 6));
  const workMax = options.highRes || subtone ? 920 : 560;
  const outMax = 2048;
  const nw = Math.max(1, img.naturalWidth || img.width || 1);
  const nh = Math.max(1, img.naturalHeight || img.height || 1);
  const workScale = Math.min(1, workMax / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * workScale));
  const h = Math.max(1, Math.round(nh * workScale));
  const outScale = outMax / Math.max(nw, nh);
  const outW = Math.max(w, Math.round(nw * outScale));
  const outH = Math.max(h, Math.round(nh * outScale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const smoothness = Math.max(0, Math.min(4, options.smoothness ?? subtonePreset?.smooth ?? 1.5));
  const filterSpeckle = Math.max(4, Math.min(120, Math.round(options.filterSpeckle ?? subtonePreset?.speckle ?? 28)));
  // NO Gaussian blur before quantization (prevents dark-green/gray anti-alias shadow halos!)
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const totalPx = w * h;

  // Sample up to 6000 opaque pixels for fast k-means++ initialization & clustering
  const sampleStep = Math.max(1, Math.floor(totalPx / 6000));
  const samples: Array<[number, number, number]> = [];
  for (let i = 0; i < totalPx; i += sampleStep) {
    const off = i * 4;
    if (data[off + 3] < 128) continue;
    samples.push([data[off], data[off + 1], data[off + 2]]);
  }
  if (samples.length === 0) {
    return { dataUrl: src, palette: [], vectorPaths: [] };
  }

  // Deterministic farthest-point seeding (gives stable, vibrant distinct colors)
  const centroids: Array<[number, number, number]> = [samples[0].slice() as [number, number, number]];
  while (centroids.length < k && centroids.length < samples.length) {
    let bestIdx = 0;
    let bestDist = -1;
    for (let s = 0; s < samples.length; s++) {
      const [r, g, b] = samples[s];
      let minD = Infinity;
      for (const [cr, cg, cb] of centroids) {
        const d = (r - cr) * (r - cr) + (g - cg) * (g - cg) + (b - cb) * (b - cb);
        if (d < minD) minD = d;
      }
      if (minD > bestDist) {
        bestDist = minD;
        bestIdx = s;
      }
    }
    centroids.push(samples[bestIdx].slice() as [number, number, number]);
  }

  // Run 8 k-means refinement iterations
  const cLen = centroids.length;
  for (let iter = 0; iter < 8; iter++) {
    const sumR = new Float64Array(cLen);
    const sumG = new Float64Array(cLen);
    const sumB = new Float64Array(cLen);
    const cnt = new Uint32Array(cLen);
    for (let s = 0; s < samples.length; s++) {
      const [r, g, b] = samples[s];
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < cLen; c++) {
        const [cr, cg, cb] = centroids[c];
        const d = (r - cr) * (r - cr) + (g - cg) * (g - cg) + (b - cb) * (b - cb);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sumR[bestC] += r;
      sumG[bestC] += g;
      sumB[bestC] += b;
      cnt[bestC] += 1;
    }
    for (let c = 0; c < cLen; c++) {
      if (cnt[c] > 0) {
        centroids[c] = [sumR[c] / cnt[c], sumG[c] / cnt[c], sumB[c] / cnt[c]];
      }
    }
  }

  // Assign every pixel to its nearest centroid & count frequencies
  const labels = new Int16Array(totalPx);
  const freq = new Uint32Array(cLen);
  for (let i = 0; i < totalPx; i++) {
    const off = i * 4;
    if (data[off + 3] < 128) {
      labels[i] = -1;
      continue;
    }
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    let bestC = 0;
    let bestD = Infinity;
    for (let c = 0; c < cLen; c++) {
      const [cr, cg, cb] = centroids[c];
      const d = (r - cr) * (r - cr) + (g - cg) * (g - cg) + (b - cb) * (b - cb);
      if (d < bestD) {
        bestD = d;
        bestC = c;
      }
    }
    labels[i] = bestC;
    freq[bestC] += 1;
  }

  // Optional subtone cleanup merging (groups JPEG/scan noise subtones into clean flat silk shades)
  const merged = subtonePreset
    ? mergeCloseSubtones(labels, centroids, freq, subtonePreset.mergeDist)
    : { labels, centroids, freq };
  const activeLabels = merged.labels;
  const activeCentroids = merged.centroids;
  const activeFreq = merged.freq;
  const activeCLen = activeCentroids.length;

  // Sort palette by descending frequency so Color 1 is always the dominant color
  const order = Array.from({ length: activeCLen }, (_, i) => i).sort((a, b) => activeFreq[b] - activeFreq[a]);
  const remap = new Int16Array(activeCLen);
  order.forEach((oldIdx, newIdx) => {
    remap[oldIdx] = newIdx;
  });

  const palette = order.map((oldIdx) => {
    const [r, g, b] = activeCentroids[oldIdx];
    return rgbToHexStr(r, g, b);
  });

  const overrides = options.colorOverrides ?? {};
  const finalRgb: Array<[number, number, number] | null> = palette.map((hex, idx) => {
    const ov = overrides[idx];
    if (ov === 'transparent') return null;
    return hexToRgbTuple(ov || hex);
  });

  const showContours = Boolean(options.showContours);
  const outlineOnly = Boolean(options.outlineOnly);
  const outlineWidth = Math.max(1, Math.min(5, options.outlineWidth ?? 2));
  const rawRemapped = new Int16Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    rawRemapped[i] = activeLabels[i] >= 0 ? remap[activeLabels[i]] : -1;
  }

  // VTracer-style cleanup pipeline:
  // 1) Snap anti-alias shadow/halo fringes along sharp color transitions
  // 2) Connected-component speckle removal (`filter_speckle`)
  // 3) 1-pass despeckle for crisp clean curves
  const sortedCentroids: Array<[number, number, number]> = order.map((oldIdx) => activeCentroids[oldIdx]);
  const haloFree = removeAntiAliasHalos(rawRemapped, sortedCentroids, w, h);
  const speckleFree = filterSpeckleLabels(haloFree, w, h, filterSpeckle);
  const cleanLabels = despeckleLabels(speckleFree, w, h, 1);

  const visibleClass = finalRgb.map((c) => c !== null);
  const vectorPaths =
    outlineOnly || showContours || options.extractVectorPaths
      ? traceLabelBoundariesToVectorPaths(cleanLabels, visibleClass, w, h, smoothness)
      : [];

  const smoothCanvas = document.createElement('canvas');
  smoothCanvas.width = outW;
  smoothCanvas.height = outH;
  const smoothCtx = smoothCanvas.getContext('2d');

  if (!smoothCtx) {
    return { dataUrl: src, palette, vectorPaths };
  }

  // Fast, razor-sharp true-vector render when `outlineOnly` is active
  if (outlineOnly) {
    smoothCtx.fillStyle = '#ffffff';
    smoothCtx.fillRect(0, 0, outW, outH);
    smoothCtx.strokeStyle = '#0f172a';
    smoothCtx.lineWidth = Math.max(1.5, outlineWidth * 1.4);
    smoothCtx.lineCap = 'round';
    smoothCtx.lineJoin = 'round';
    for (const path of vectorPaths) {
      if (path.points.length < 2) continue;
      smoothCtx.beginPath();
      for (let i = 0; i < path.points.length; i++) {
        const [u, v] = path.points[i];
        if (i === 0) smoothCtx.moveTo(u * outW, v * outH);
        else smoothCtx.lineTo(u * outW, v * outH);
      }
      if (path.closed) smoothCtx.closePath();
      smoothCtx.stroke();
    }
    return {
      dataUrl: smoothCanvas.toDataURL('image/png'),
      palette,
      vectorPaths,
    };
  }

  // TRUE VECTOR POLYGON FILL (VTracer Stacked style — ZERO blur halos, ZERO background gaps/slivers!)
  smoothCtx.clearRect(0, 0, outW, outH);

  // 1) Solid opaque backing of visible regions so NO dark-canvas gap can ever peek between curved polygons
  const backCanvas = document.createElement('canvas');
  backCanvas.width = w;
  backCanvas.height = h;
  const backCtx = backCanvas.getContext('2d');
  if (backCtx) {
    const backImg = backCtx.createImageData(w, h);
    const bData = backImg.data;
    for (let i = 0; i < totalPx; i++) {
      const lbl = cleanLabels[i];
      if (lbl < 0) continue;
      const col = finalRgb[lbl];
      if (!col) continue;
      const off = i * 4;
      bData[off] = col[0];
      bData[off + 1] = col[1];
      bData[off + 2] = col[2];
      bData[off + 3] = 255;
    }
    backCtx.putImageData(backImg, 0, 0);
    smoothCtx.imageSmoothingEnabled = false;
    smoothCtx.drawImage(backCanvas, 0, 0, outW, outH);
  }

  // 2) Paint true vector spline polygons from largest (index 0) to smallest (index cLen - 1)
  smoothCtx.lineJoin = 'round';
  smoothCtx.lineCap = 'round';

  for (let c = 0; c < activeCLen; c++) {
    const col = finalRgb[c];
    if (!col) continue;
    const loops = traceColorLayerLoops(cleanLabels, c, w, h, smoothness);
    if (loops.length === 0) continue;

    const cssColor = `rgb(${col[0]}, ${col[1]}, ${col[2]})`;
    smoothCtx.beginPath();
    for (const loop of loops) {
      if (loop.length < 3) continue;
      smoothCtx.moveTo(loop[0][0] * outW, loop[0][1] * outH);
      for (let i = 1; i < loop.length; i++) {
        smoothCtx.lineTo(loop[i][0] * outW, loop[i][1] * outH);
      }
      smoothCtx.closePath();
    }
    smoothCtx.fillStyle = cssColor;
    smoothCtx.fill('evenodd');
    // Same-color seam seal ensures curved boundaries overlap cleanly with zero slivers
    smoothCtx.strokeStyle = cssColor;
    smoothCtx.lineWidth = 2.6;
    smoothCtx.stroke();
  }

  // If showContours is enabled in color mode, stroke the clean true-vector paths on top!
  if (showContours && vectorPaths.length > 0) {
    smoothCtx.strokeStyle = '#0f0f0f';
    smoothCtx.lineWidth = Math.max(1.8, outlineWidth * 1.3);
    smoothCtx.lineCap = 'round';
    smoothCtx.lineJoin = 'round';
    for (const path of vectorPaths) {
      if (path.points.length < 2) continue;
      smoothCtx.beginPath();
      for (let i = 0; i < path.points.length; i++) {
        const [u, v] = path.points[i];
        if (i === 0) smoothCtx.moveTo(u * outW, v * outH);
        else smoothCtx.lineTo(u * outW, v * outH);
      }
      if (path.closed) smoothCtx.closePath();
      smoothCtx.stroke();
    }
  }

  return {
    dataUrl: smoothCanvas.toDataURL('image/png'),
    palette,
    vectorPaths,
  };
}

/**
 * Combines 2 separate fan images (upper fan + lower fan, each optionally rotated 180°)
 * into a single vertically stacked high-resolution PNG DataURL.
 */
export async function mergeTwoFanImages(
  upperSrc: string,
  lowerSrc: string,
  options: { rotateUpper180?: boolean; rotateLower180?: boolean } = {}
): Promise<string | null> {
  const [upperImg, lowerImg] = await Promise.all([loadImageElement(upperSrc), loadImageElement(lowerSrc)]);
  if (!upperImg || !lowerImg) return null;

  const uW = Math.max(1, upperImg.naturalWidth || upperImg.width || 1);
  const uH = Math.max(1, upperImg.naturalHeight || upperImg.height || 1);
  const lW = Math.max(1, lowerImg.naturalWidth || lowerImg.width || 1);
  const lH = Math.max(1, lowerImg.naturalHeight || lowerImg.height || 1);

  const targetW = Math.min(1600, Math.max(uW, lW));
  const scaledUH = Math.round((uH * targetW) / uW);
  const scaledLH = Math.round((lH * targetW) / lW);
  const totalH = scaledUH + scaledLH;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, totalH);

  const drawPart = (img: HTMLImageElement, y: number, h: number, rot180?: boolean) => {
    ctx.save();
    if (rot180) {
      ctx.translate(targetW / 2, y + h / 2);
      ctx.rotate(Math.PI);
      ctx.drawImage(img, -targetW / 2, -h / 2, targetW, h);
    } else {
      ctx.drawImage(img, 0, y, targetW, h);
    }
    ctx.restore();
  };

  drawPart(upperImg, 0, scaledUH, options.rotateUpper180);
  drawPart(lowerImg, scaledUH, scaledLH, options.rotateLower180);
  return canvas.toDataURL('image/png');
}

/**
 * Renders the complete `geom.gomos` wrap of a `LequeArtworkConfig` into a 2D equirectangular-style
 * texture canvas ready to wrap directly onto a Three.js `LatheGeometry` balloon in 3D!
 */
export async function buildLeque3DTextureCanvas(
  geom: GomoGeometry,
  artwork: LequeArtworkConfig,
  baseColorHex = '#f8fafc',
  texW = 2048,
  texH = 1024
): Promise<HTMLCanvasElement | null> {
  const isPerCone = artwork.fitMode === 'ready_fan_cones';
  let mainImg: HTMLImageElement | null = null;
  let coneImgMap: Record<number, HTMLImageElement> | undefined;

  if (isPerCone && artwork.coneArtworks) {
    coneImgMap = {};
    const entries = Object.entries(artwork.coneArtworks);
    await Promise.all(
      entries.map(async ([k, sl]) => {
        if (!sl?.src) return;
        const loaded = await loadImageElement(sl.src);
        if (loaded && coneImgMap) coneImgMap[Number(k)] = loaded;
      })
    );
  } else if (artwork.src) {
    mainImg = await loadImageElement(artwork.src);
    if (!mainImg) return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = texW;
  canvas.height = texH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = artwork.outlineOnly ? '#ffffff' : baseColorHex;
  ctx.fillRect(0, 0, texW, texH);

  const gomoCount = Math.max(1, geom.gomos);
  const colW = texW / gomoCount;
  const yMapFn = (gy: number) => texH * (1 - gy / Math.max(1e-3, geom.lengthCm));

  for (let g = 0; g < gomoCount; g++) {
    const x0 = g * colW;
    const x1 = (g + 1) * colW;
    drawWarpedArtworkInUprightGore(
      ctx,
      mainImg,
      geom,
      artwork,
      g,
      () => x0,
      () => x1,
      yMapFn,
      28,
      coneImgMap
    );
  }

  return canvas;
}

/**
 * Packs `count` individual gomos (default all `geom.gomos`, or e.g. only the `K` artwork gomos)
 * at exact 1:1 real scale on a plotter roll, each gomo cleanly separated by `gapCm`.
 */
export function planLequeReal1to1Gores(
  geom: GomoGeometry,
  rollWidthCm: number,
  gapCm = 2.0,
  goreCountOverride?: number | null
): LequeReal1to1Plan {
  const sideMarginCm = 1.5;
  const headerMarginCm = 4.5;
  const bottomMarginCm = 2.0;
  const goreW = Math.max(1, geom.dimensions.larguraMaxGomoCm);
  const goreL = Math.max(10, geom.lengthCm);
  const safeRoll = Math.max(rollWidthCm || 90, goreW + sideMarginCm * 2 + 0.4);
  const usableWidthCm = Math.max(goreW, safeRoll - 2 * sideMarginCm);

  const totalGoresToPlot =
    goreCountOverride != null && goreCountOverride >= 1
      ? Math.min(geom.gomos, Math.round(goreCountOverride))
      : geom.gomos;

  const goresPerRow = Math.max(1, Math.floor((usableWidthCm + gapCm) / (goreW + gapCm)));
  const rowSpanW = goresPerRow * goreW + (goresPerRow - 1) * gapCm;
  const startX = sideMarginCm + (usableWidthCm - rowSpanW) / 2;

  const placements: Real1to1GorePlacement[] = [];
  for (let i = 0; i < totalGoresToPlot; i++) {
    const row = Math.floor(i / goresPerRow);
    const col = i % goresPerRow;
    const xCenterCm = startX + col * (goreW + gapCm) + goreW / 2;
    const yTopCm = headerMarginCm + row * (goreL + gapCm + 1.5);
    placements.push({
      goreIndex: i + 1,
      label: `Gomo ${String(i + 1).padStart(2, '0')}`,
      xCenterCm,
      yTopCm,
      widthCm: goreW,
      lengthCm: goreL,
    });
  }

  const totalRows = Math.ceil(totalGoresToPlot / goresPerRow);
  const totalLengthCm =
    headerMarginCm + totalRows * goreL + Math.max(0, totalRows - 1) * (gapCm + 1.5) + bottomMarginCm;

  return {
    rollWidthCm: safeRoll,
    usableWidthCm,
    sideMarginCm,
    headerMarginCm,
    bottomMarginCm,
    gapCm,
    totalLengthCm,
    goresPerRow,
    placements,
  };
}

/** Liang-Barsky segment clipping against axis-aligned box [minX..maxX] x [minY..maxY]. */
function clipSegmentToBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): [number, number, number, number] | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    !clip(-dx, x0 - minX) ||
    !clip(dx, maxX - x0) ||
    !clip(-dy, y0 - minY) ||
    !clip(dy, maxY - y0)
  ) {
    return null;
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

function drawPdfVectorArtworkInUprightGore(
  doc: jsPDF,
  geom: GomoGeometry,
  artwork: LequeArtworkConfig,
  goreZeroIdx: number,
  xLeftMmFn: (gy: number) => number,
  xRightMmFn: (gy: number) => number,
  yMapMmFn: (gy: number) => number
): void {
  const paths = artwork.vectorPaths;
  if (!paths || paths.length === 0) return;
  const span = Math.max(1, Math.round(artwork.goreSpan || 1));
  if (!artwork.repeatAround && goreZeroIdx >= span) return;
  const blockIdx = Math.floor(goreZeroIdx / span);
  const mirrorBlock = artwork.repeatPattern === 'mirror' && blockIdx % 2 === 1;
  const rawLocalG = goreZeroIdx % span;
  const localG = mirrorBlock ? span - 1 - rawLocalG : rawLocalG;
  const scaleX = Math.max(0.2, Math.min(2.5, (artwork.scaleXPct || 100) / 100));
  const scaleY = Math.max(0.2, Math.min(2.5, (artwork.scaleYPct || 100) / 100));
  const offX = (artwork.offsetXPct || 0) / 100;
  const offY = (artwork.offsetYPct || 0) / 100;
  const L = geom.lengthCm;

  doc.setDrawColor(12, 12, 12);
  doc.setLineWidth(Math.max(0.14, (artwork.outlineWidth ?? 2) * 0.12));

  for (const path of paths) {
    const n = path.points.length;
    if (n < 2) continue;
    const segCount = path.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const [u0, v0] = path.points[i];
      const [u1, v1] = path.points[(i + 1) % n];
      const baseLx0 = (0.5 + (u0 + offX - 0.5) * scaleX) * span - localG;
      const baseLx1 = (0.5 + (u1 + offX - 0.5) * scaleX) * span - localG;
      const lx0 = mirrorBlock ? 1 - baseLx0 : baseLx0;
      const lx1 = mirrorBlock ? 1 - baseLx1 : baseLx1;
      const gy0 = (1 - (0.5 + (v0 + offY - 0.5) * scaleY)) * L;
      const gy1 = (1 - (0.5 + (v1 + offY - 0.5) * scaleY)) * L;
      const clipped = clipSegmentToBox(lx0, gy0, lx1, gy1, 0, 0, 1, L);
      if (!clipped) continue;
      const [clx0, cgy0, clx1, cgy1] = clipped;
      const xL0 = xLeftMmFn(cgy0);
      const xR0 = xRightMmFn(cgy0);
      const xL1 = xLeftMmFn(cgy1);
      const xR1 = xRightMmFn(cgy1);
      doc.line(
        xL0 + clx0 * (xR0 - xL0),
        yMapMmFn(cgy0),
        xL1 + clx1 * (xR1 - xL1),
        yMapMmFn(cgy1)
      );
    }
  }
}

function drawPdfVectorArtworkInFanGore(
  doc: jsPDF,
  geom: GomoGeometry,
  sector: FanSector,
  goreInSectorIdx: number,
  artwork: LequeArtworkConfig,
  toMm: (px: number, py: number) => [number, number]
): void {
  const paths = artwork.vectorPaths;
  if (!paths || paths.length === 0) return;
  const span = Math.max(1, Math.round(artwork.goreSpan || 1));
  const globalG = sector.partIndex * sector.goresInSector + goreInSectorIdx;
  if (!artwork.repeatAround && globalG >= span) return;
  const blockIdx = Math.floor(globalG / span);
  const mirrorBlock = artwork.repeatPattern === 'mirror' && blockIdx % 2 === 1;
  const rawLocalG = globalG % span;
  const localG = mirrorBlock ? span - 1 - rawLocalG : rawLocalG;
  const scaleX = Math.max(0.2, Math.min(2.5, (artwork.scaleXPct || 100) / 100));
  const scaleY = Math.max(0.2, Math.min(2.5, (artwork.scaleYPct || 100) / 100));
  const offX = (artwork.offsetXPct || 0) / 100;
  const offY = (artwork.offsetYPct || 0) / 100;
  const L = Math.max(1e-3, geom.lengthCm);
  const isReadyFan = artwork.fitMode === 'ready_fan';
  const maxHw = isReadyFan ? maxHalfNetOf(geom) : 1;

  doc.setDrawColor(12, 12, 12);
  doc.setLineWidth(Math.max(0.1, (artwork.outlineWidth ?? 2) * 0.08));

  for (const path of paths) {
    const n = path.points.length;
    if (n < 2) continue;
    const segCount = path.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const [u0, v0] = path.points[i];
      const [u1, v1] = path.points[(i + 1) % n];
      const gy0 = (1 - (0.5 + (v0 + offY - 0.5) * scaleY)) * L;
      const gy1 = (1 - (0.5 + (v1 + offY - 0.5) * scaleY)) * L;
      const uNorm0 = 0.5 + (u0 + offX - 0.5) * scaleX;
      const uNorm1 = 0.5 + (u1 + offX - 0.5) * scaleX;
      const uFlat0 = isReadyFan ? 0.5 + (uNorm0 - 0.5) / Math.max(0.05, halfNetAt(geom, Math.max(0, Math.min(L, gy0))) / maxHw) : uNorm0;
      const uFlat1 = isReadyFan ? 0.5 + (uNorm1 - 0.5) / Math.max(0.05, halfNetAt(geom, Math.max(0, Math.min(L, gy1))) / maxHw) : uNorm1;
      const baseLx0 = uFlat0 * span - localG;
      const baseLx1 = uFlat1 * span - localG;
      const lx0 = mirrorBlock ? 1 - baseLx0 : baseLx0;
      const lx1 = mirrorBlock ? 1 - baseLx1 : baseLx1;
      const clipped = clipSegmentToBox(lx0, gy0, lx1, gy1, 0, sector.yStart, 1, sector.yEnd);
      if (!clipped) continue;
      const [clx0, cgy0, clx1, cgy1] = clipped;
      const hw0 = halfNetAt(geom, cgy0);
      const hw1 = halfNetAt(geom, cgy1);
      const [p0x, p0y] = toMm(...sector.mapPoint(goreInSectorIdx, cgy0, (clx0 * 2 - 1) * hw0));
      const [p1x, p1y] = toMm(...sector.mapPoint(goreInSectorIdx, cgy1, (clx1 * 2 - 1) * hw1));
      doc.line(p0x, p0y, p1x, p1y);
    }
  }
}

async function buildLequePdfDoc(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  smooth: boolean,
  sheetPlan: LequeSheetPlan,
  watermarkUrl: string | null = '/logo-watermark-v3.png',
  artwork: LequeArtworkConfig | null = null,
  cad: LequeCadConfig | null = null
): Promise<{ doc: jsPDF; filename: string }> {
  const watermarkImg = await getLequeWatermarkDataUrl(watermarkUrl);
  const artworkImg = artwork?.src ? await loadImageElement(artwork.src) : null;
  const coneImgMap: Record<number, HTMLImageElement> = {};
  if (artwork?.fitMode === 'ready_fan_cones' && artwork.coneArtworks) {
    for (const [k, sl] of Object.entries(artwork.coneArtworks)) {
      if (sl?.src) {
        const el = await loadImageElement(sl.src);
        if (el) coneImgMap[Number(k)] = el;
      }
    }
  }
  const hasPerConeImgs = Object.keys(coneImgMap).length > 0;
  const pageWmm = sheetPlan.paperWcm * 10;
  const pageHmm = sheetPlan.paperHcm * 10;

  const doc = new jsPDF({
    orientation: pageWmm > pageHmm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageWmm, pageHmm],
  });

  if (watermarkImg) {
    const wmMm = Math.min(pageWmm, pageHmm) * 0.34;
    doc.addImage(watermarkImg, 'PNG', (pageWmm - wmMm) / 2, (pageHmm - wmMm) / 2, wmMm, wmMm);
  }

  // If artwork is loaded (and not hidden for "Apenas risco / bainhas"): true vector CAD lines when `outlineOnly`, else high-res color layer
  if (artwork && !artwork.hideBaseArtwork) {
    if (artwork.outlineOnly && artwork.vectorPaths && artwork.vectorPaths.length > 0) {
      for (const pl of sheetPlan.placements) {
        const { sector, xCm, yCm, scale } = pl;
        const toMm = (px: number, py: number): [number, number] => [
          (xCm + (px - sector.bbox.minX) * scale) * 10,
          (yCm + (py - sector.bbox.minY) * scale) * 10,
        ];
        for (let g = 0; g < sector.goresInSector; g++) {
          drawPdfVectorArtworkInFanGore(doc, geom, sector, g, artwork, toMm);
        }
      }
    } else if (artworkImg || hasPerConeImgs) {
      const pxPerCm = Math.max(12, Math.min(28, 2200 / Math.max(sheetPlan.paperWcm, sheetPlan.paperHcm)));
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.round(sheetPlan.paperWcm * pxPerCm));
      off.height = Math.max(1, Math.round(sheetPlan.paperHcm * pxPerCm));
      const octx = off.getContext('2d');
      if (octx) {
        const totalConesForPdf = sheetPlan.placements.reduce((m, p) => Math.max(m, p.sector.coneIndex + 1), 1);
        for (const pl of sheetPlan.placements) {
          const { sector, xCm, yCm, scale } = pl;
          const toPx = (px: number, py: number): [number, number] => [
            (xCm + (px - sector.bbox.minX) * scale) * pxPerCm,
            (yCm + (py - sector.bbox.minY) * scale) * pxPerCm,
          ];
          const bleed = computeSectorBleed(sector, totalConesForPdf, cad);
          for (let g = 0; g < sector.goresInSector; g++) {
            drawWarpedArtworkInFanGore(octx, artworkImg, geom, sector, g, artwork, toPx, 24, coneImgMap, bleed);
          }
        }
        doc.addImage(off.toDataURL('image/png'), 'PNG', 0, 0, pageWmm, pageHmm);
      }
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(30, 30, 30);
  doc.text(
    `${projectName} — Leque (${smooth ? 'Liso' : 'Taqueado'}) | ${geom.gomos} gomos | Folha ${sheetPlan.paperWcm.toFixed(1)} × ${sheetPlan.paperHcm.toFixed(1)} cm | Escala ${(sheetPlan.effectiveScale * 100).toFixed(1)}%`,
    sheetPlan.marginCm * 10,
    (sheetPlan.marginCm + 1.1) * 10
  );

  for (const pl of sheetPlan.placements) {
    const { sector, xCm, yCm, scale } = pl;
    const toMm = (px: number, py: number): [number, number] => [
      (xCm + (px - sector.bbox.minX) * scale) * 10,
      (yCm + (py - sector.bbox.minY) * scale) * 10,
    ];

    const steps = 14;
    for (let g = 0; g < sector.goresInSector; g++) {
      doc.setDrawColor(15, 15, 15);
      doc.setLineWidth(0.16);
      for (const side of [-1, 1]) {
        for (let s = 0; s < steps; s++) {
          const gy0 = sector.yStart + ((sector.yEnd - sector.yStart) * s) / steps;
          const gy1 = sector.yStart + ((sector.yEnd - sector.yStart) * (s + 1)) / steps;
          const [p0x, p0y] = toMm(...sector.mapPoint(g, gy0, side * halfNetAt(geom, gy0)));
          const [p1x, p1y] = toMm(...sector.mapPoint(g, gy1, side * halfNetAt(geom, gy1)));
          doc.line(p0x, p0y, p1x, p1y);
        }
      }
      const hwS = halfNetAt(geom, sector.yStart);
      const hwE = halfNetAt(geom, sector.yEnd);
      const [sLx, sLy] = toMm(...sector.mapPoint(g, sector.yStart, -hwS));
      const [sRx, sRy] = toMm(...sector.mapPoint(g, sector.yStart, hwS));
      const [eLx, eLy] = toMm(...sector.mapPoint(g, sector.yEnd, -hwE));
      const [eRx, eRy] = toMm(...sector.mapPoint(g, sector.yEnd, hwE));
      doc.line(sLx, sLy, sRx, sRy);
      doc.line(eLx, eLy, eRx, eRy);

      if (!smooth) {
        doc.setDrawColor(45, 55, 72);
        doc.setLineWidth(0.08);
        for (let rIdx = 0; rIdx < taq.rows.length; rIdx++) {
          const r = taq.rows[rIdx];
          if (r.b <= sector.yStart + 1e-4 || r.a >= sector.yEnd - 1e-4) continue;
          const ra = Math.max(sector.yStart, r.a);
          const rb = Math.min(sector.yEnd, r.b);
          const hwA = halfNetAt(geom, ra);
          const hwB = halfNetAt(geom, rb);

          if (rIdx > 0 && r.a > sector.yStart + 1e-3 && r.a < sector.yEnd - 1e-3) {
            const [ax0, ay0] = toMm(...sector.mapPoint(g, ra, -hwA));
            const [ax1, ay1] = toMm(...sector.mapPoint(g, ra, hwA));
            doc.line(ax0, ay0, ax1, ay1);
          }

          for (let c = 1; c < r.cols; c++) {
            const frac = -1 + (2 * c) / r.cols;
            const [vx0, vy0] = toMm(...sector.mapPoint(g, ra, frac * hwA));
            const [vx1, vy1] = toMm(...sector.mapPoint(g, rb, frac * hwB));
            doc.line(vx0, vy0, vx1, vy1);
          }

          if (taq.triangular) {
            for (let c = 0; c < r.cols; c++) {
              const f0 = -1 + (2 * c) / r.cols;
              const f1 = -1 + (2 * (c + 1)) / r.cols;
              const bl = toMm(...sector.mapPoint(g, ra, f0 * hwA));
              const br = toMm(...sector.mapPoint(g, ra, f1 * hwA));
              const tr = toMm(...sector.mapPoint(g, rb, f1 * hwB));
              const tl = toMm(...sector.mapPoint(g, rb, f0 * hwB));
              const segs = buildCellPatternSegments(taq.trianglePattern, bl, br, tr, tl, rIdx, c, taq.patternOptions);
              for (const seg of segs) {
                doc.line(seg.x0, seg.y0, seg.x1, seg.y1);
              }
            }
          }
        }
      }
    }

    if (cad) {
      const totalCones = sheetPlan.placements.reduce((m, p) => Math.max(m, p.sector.coneIndex + 1), 1);
      drawGoreSeamAllowancesPdf(doc, sector, geom, cad, toMm, totalCones);
      drawVectorPathsBilateralSeamInSectorPdf(doc, sector, geom, artwork, cad, toMm);
      drawCadCurvesInSectorPdf(doc, sector, geom, cad, toMm);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(70, 75, 85);
    doc.text(
      `${sector.label} · ${sector.goresInSector} gomos`,
      (xCm + pl.drawWidthCm / 2) * 10,
      (yCm + pl.drawHeightCm + 0.45) * 10,
      { align: 'center' }
    );
  }

  const safeName = (projectName || 'leque').toLowerCase().replace(/[^a-z0-9-_]+/gi, '-');
  return { doc, filename: `${safeName}-leque.pdf` };
}

async function buildLequeReal1to1PdfDoc(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  smooth: boolean,
  plan: LequeReal1to1Plan,
  watermarkUrl: string | null = '/logo-watermark-v3.png',
  artwork: LequeArtworkConfig | null = null,
  cad: LequeCadConfig | null = null
): Promise<{ doc: jsPDF; filename: string }> {
  const watermarkImg = await getLequeWatermarkDataUrl(watermarkUrl);
  const artworkImg = artwork?.src ? await loadImageElement(artwork.src) : null;
  const coneImgMap: Record<number, HTMLImageElement> = {};
  if (artwork?.fitMode === 'ready_fan_cones' && artwork.coneArtworks) {
    for (const [k, sl] of Object.entries(artwork.coneArtworks)) {
      if (sl?.src) {
        const el = await loadImageElement(sl.src);
        if (el) coneImgMap[Number(k)] = el;
      }
    }
  }
  const hasPerConeImgs = Object.keys(coneImgMap).length > 0;
  const pageWmm = plan.rollWidthCm * 10;
  const maxPageHmm = 4800;
  const totalHmm = plan.totalLengthCm * 10;
  const numPages = Math.max(1, Math.ceil(totalHmm / maxPageHmm));
  const sliceHmm = Math.min(totalHmm, maxPageHmm);

  const doc = new jsPDF({
    orientation: pageWmm > sliceHmm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageWmm, sliceHmm],
  });

  for (let page = 0; page < numPages; page++) {
    if (page > 0) {
      const rem = Math.min(maxPageHmm, totalHmm - page * maxPageHmm);
      doc.addPage([pageWmm, rem], pageWmm > rem ? 'landscape' : 'portrait');
    }
    const offsetYcm = (page * maxPageHmm) / 10;
    const pageEndYcm = offsetYcm + maxPageHmm / 10;

    if (page === 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(25, 25, 25);
      doc.text(
        `${projectName} — Escala Real 1:1 (${geom.gomos} gomos separados · ${smooth ? 'Liso' : 'Taqueado'}) | Bobina ${plan.rollWidthCm.toFixed(1)} cm × ${plan.totalLengthCm.toFixed(1)} cm`,
        plan.sideMarginCm * 10,
        20
      );
    }

    const steps = 50;
    for (const pl of plan.placements) {
      if (pl.yTopCm + pl.lengthCm < offsetYcm || pl.yTopCm > pageEndYcm) continue;

      // Upright: bico (geom.lengthCm) at TOP, boca (0) at BOTTOM
      const mapY = (gy: number) => (pl.yTopCm + (geom.lengthCm - gy) - offsetYcm) * 10;

      // Artwork inside this gore (skipped when hideBaseArtwork is true for "Apenas risco / bainhas")
      if (artwork && !artwork.hideBaseArtwork) {
        if (artwork.outlineOnly && artwork.vectorPaths && artwork.vectorPaths.length > 0) {
          const goreZeroIdx = pl.goreIndex - 1;
          drawPdfVectorArtworkInUprightGore(
            doc,
            geom,
            artwork,
            goreZeroIdx,
            (gy) => (pl.xCenterCm - geom.halfWidthAt(gy) + geom.bainhaLateralCm) * 10,
            (gy) => (pl.xCenterCm + geom.halfWidthAt(gy)) * 10,
            mapY
          );
        } else if (artworkImg || hasPerConeImgs) {
          const goreZeroIdx = pl.goreIndex - 1;
          const span = Math.max(1, Math.round(artwork.goreSpan || 1));
          if (artwork.fitMode === 'ready_fan_cones' || artwork.repeatAround || goreZeroIdx < span) {
            const pxPerCm = Math.max(6, Math.min(20, 1800 / Math.max(pl.lengthCm, pl.widthCm)));
            const cW = Math.max(16, Math.round(pl.widthCm * pxPerCm));
            const cH = Math.max(32, Math.round(pl.lengthCm * pxPerCm));
            const off = document.createElement('canvas');
            off.width = cW;
            off.height = cH;
            const octx = off.getContext('2d');
            if (octx) {
              const halfBoxCm = pl.widthCm / 2;
              drawWarpedArtworkInUprightGore(
                octx,
                artworkImg,
                geom,
                artwork,
                goreZeroIdx,
                (gy) => (halfBoxCm - geom.halfWidthAt(gy) + geom.bainhaLateralCm) * pxPerCm,
                (gy) => (halfBoxCm + geom.halfWidthAt(gy)) * pxPerCm,
                (gy) => (geom.lengthCm - gy) * pxPerCm,
                80,
                coneImgMap
              );
              doc.addImage(
                off.toDataURL('image/png'),
                'PNG',
                (pl.xCenterCm - halfBoxCm) * 10,
                (pl.yTopCm - offsetYcm) * 10,
                pl.widthCm * 10,
                pl.lengthCm * 10
              );
            }
          }
        }
      }

      // Watermark centered in gore
      const midHalfW = geom.halfWidthAt(geom.lengthCm / 2);
      const wmCm = Math.min(midHalfW * 1.5, pl.lengthCm * 0.45);
      if (watermarkImg && wmCm >= 4) {
        const wmMm = wmCm * 10;
        doc.addImage(
          watermarkImg,
          'PNG',
          pl.xCenterCm * 10 - wmMm / 2,
          (pl.yTopCm + pl.lengthCm / 2 - offsetYcm) * 10 - wmMm / 2,
          wmMm,
          wmMm
        );
      }

      // Outer contour
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.22);
      for (const side of [-1, 1]) {
        for (let s = 0; s < steps; s++) {
          const y0 = (geom.lengthCm * s) / steps;
          const y1 = (geom.lengthCm * (s + 1)) / steps;
          doc.line(
            (pl.xCenterCm + side * geom.halfWidthAt(y0)) * 10,
            mapY(y0),
            (pl.xCenterCm + side * geom.halfWidthAt(y1)) * 10,
            mapY(y1)
          );
        }
      }
      const hwBot = geom.halfWidthAt(0) * 10;
      const hwTop = geom.halfWidthAt(geom.lengthCm) * 10;
      doc.line(pl.xCenterCm * 10 - hwBot, mapY(0), pl.xCenterCm * 10 + hwBot, mapY(0));
      doc.line(pl.xCenterCm * 10 - hwTop, mapY(geom.lengthCm), pl.xCenterCm * 10 + hwTop, mapY(geom.lengthCm));

      // Lateral seam(s)
      const effectiveGoreSeamCm =
        cad && cad.goreSeamEnabled && cad.goreSeamCm > 0 && cad.goreSeamSide !== 'none'
          ? cad.goreSeamCm
          : geom.bainhaLateralCm;
      const drawLeftSeam =
        cad && cad.goreSeamEnabled
          ? cad.goreSeamSide === 'both' || cad.goreSeamSide === 'left'
          : geom.bainhaLateralCm > 0;
      const drawRightSeam =
        cad && cad.goreSeamEnabled && (cad.goreSeamSide === 'both' || cad.goreSeamSide === 'right');

      if (effectiveGoreSeamCm > 0 && drawLeftSeam) {
        doc.setDrawColor(2, 132, 199);
        doc.setLineWidth(0.12);
        for (let s = 0; s < steps; s++) {
          const y0 = (geom.lengthCm * s) / steps;
          const y1 = (geom.lengthCm * (s + 1)) / steps;
          const s0 = Math.min(effectiveGoreSeamCm, geom.halfWidthAt(y0) * 0.75);
          const s1 = Math.min(effectiveGoreSeamCm, geom.halfWidthAt(y1) * 0.75);
          doc.line(
            (pl.xCenterCm - geom.halfWidthAt(y0) + s0) * 10,
            mapY(y0),
            (pl.xCenterCm - geom.halfWidthAt(y1) + s1) * 10,
            mapY(y1)
          );
        }
      }
      if (effectiveGoreSeamCm > 0 && drawRightSeam) {
        doc.setDrawColor(217, 119, 6);
        doc.setLineWidth(0.12);
        for (let s = 0; s < steps; s++) {
          const y0 = (geom.lengthCm * s) / steps;
          const y1 = (geom.lengthCm * (s + 1)) / steps;
          const s0 = Math.min(effectiveGoreSeamCm, geom.halfWidthAt(y0) * 0.75);
          const s1 = Math.min(effectiveGoreSeamCm, geom.halfWidthAt(y1) * 0.75);
          doc.line(
            (pl.xCenterCm + geom.halfWidthAt(y0) - s0) * 10,
            mapY(y0),
            (pl.xCenterCm + geom.halfWidthAt(y1) - s1) * 10,
            mapY(y1)
          );
        }
      }

      // CAD curves + mirrored twins + bilateral drawing seams in TRUE 1:1 mm!
      if (cad && cad.curves.length > 0) {
        const blockSpan = artwork?.goreSpan || plan.placements.length || geom.gomos;
        drawCadCurvesInUprightGorePdf(
          doc,
          geom,
          cad,
          pl.goreIndex - 1,
          blockSpan,
          Boolean(artwork?.repeatAround),
          artwork?.repeatPattern ?? 'tile',
          pl.xCenterCm,
          pl.yTopCm,
          offsetYcm
        );
      }

      // Tacos inside gore
      if (!smooth) {
        doc.setDrawColor(35, 35, 35);
        doc.setLineWidth(0.12);
        const xL = (y: number) => (pl.xCenterCm - geom.halfWidthAt(y) + geom.bainhaLateralCm) * 10;
        const xR = (y: number) => (pl.xCenterCm + geom.halfWidthAt(y)) * 10;
        for (let rIdx = 0; rIdx < taq.rows.length; rIdx++) {
          const r = taq.rows[rIdx];
          const pyA = mapY(r.a);
          const pyB = mapY(r.b);
          const xLA = xL(r.a);
          const xRA = xR(r.a);
          const xLB = xL(r.b);
          const xRB = xR(r.b);
          if (rIdx > 0) {
            doc.line(xLA, pyA, xRA, pyA);
          }
          for (let c = 1; c < r.cols; c++) {
            const frac = c / r.cols;
            doc.line(xLA + frac * (xRA - xLA), pyA, xLB + frac * (xRB - xLB), pyB);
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
                doc.line(seg.x0, seg.y0, seg.x1, seg.y1);
              }
            }
          }
        }
      }

      // Gore number cleanly at bottom
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(pl.label, pl.xCenterCm * 10, mapY(0) + 5, { align: 'center' });
    }
  }

  const safeName = (projectName || 'leque').toLowerCase().replace(/[^a-z0-9-_]+/gi, '-');
  return { doc, filename: `${safeName}-gomos-1-1.pdf` };
}

export async function exportLequePdf(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  smooth: boolean,
  sheetPlan: LequeSheetPlan,
  watermarkUrl: string | null = '/logo-watermark-v3.png',
  artwork: LequeArtworkConfig | null = null,
  cad: LequeCadConfig | null = null
): Promise<void> {
  const { doc, filename } = await buildLequePdfDoc(projectName, geom, taq, smooth, sheetPlan, watermarkUrl, artwork, cad);
  doc.save(filename);
  trackUsageDownload('leque', filename);
}

export async function buildLequePdfBlob(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  smooth: boolean,
  sheetPlan: LequeSheetPlan,
  watermarkUrl: string | null = '/logo-watermark-v3.png',
  artwork: LequeArtworkConfig | null = null,
  cad: LequeCadConfig | null = null
): Promise<{ blob: Blob; filename: string }> {
  const { doc, filename } = await buildLequePdfDoc(projectName, geom, taq, smooth, sheetPlan, watermarkUrl, artwork, cad);
  return { blob: doc.output('blob'), filename };
}

export async function exportLequeReal1to1Pdf(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  smooth: boolean,
  plan: LequeReal1to1Plan,
  watermarkUrl: string | null = '/logo-watermark-v3.png',
  artwork: LequeArtworkConfig | null = null,
  cad: LequeCadConfig | null = null
): Promise<void> {
  const { doc, filename } = await buildLequeReal1to1PdfDoc(projectName, geom, taq, smooth, plan, watermarkUrl, artwork, cad);
  doc.save(filename);
  trackUsageDownload('leque', filename);
}

export async function buildLequeReal1to1PdfBlob(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  smooth: boolean,
  plan: LequeReal1to1Plan,
  watermarkUrl: string | null = '/logo-watermark-v3.png',
  artwork: LequeArtworkConfig | null = null,
  cad: LequeCadConfig | null = null
): Promise<{ blob: Blob; filename: string }> {
  const { doc, filename } = await buildLequeReal1to1PdfDoc(projectName, geom, taq, smooth, plan, watermarkUrl, artwork, cad);
  return { blob: doc.output('blob'), filename };
}
