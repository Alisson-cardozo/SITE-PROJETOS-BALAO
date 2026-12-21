import { jsPDF } from 'jspdf';
import type { MoldPoint } from '../types';
import { trackUsageDownload } from './pdfExport';

export interface BaseCatalogMold {
  key: string;
  name: string;
  category: string;
  perimeter: number[];
  heightAcum: number[];
  dist?: number[];
}

export interface GomoStation {
  index: number;
  dL: number;
  y: number;
  halfNetCm: number;
  halfWithSeamCm: number;
  radiusCm: number;
  zCm: number;
}

export interface GomoDimensions {
  comprimentoRealCm: number;
  gomos: number;
  bainhaLateralCm: number;
  larguraMaxGomoCm: number;
  alturaCheioCm: number;
  larguraCheioCm: number;
  diametroBocaCm: number;
  arameBocaCm: number;
  superficieM2: number;
  volumeM3: number;
  bellyY: number;
  bellyZ: number;
}

export interface GomoGeometry {
  stations: GomoStation[];
  dimensions: GomoDimensions;
  lengthCm: number;
  maxHalfWithSeamCm: number;
  bainhaLateralCm: number;
  gomos: number;
  halfWidthAt: (y: number) => number;
  netHalfWidthAt: (y: number) => number;
  radiusAtY: (y: number) => number;
  zAtY: (y: number) => number;
}

export interface ContourDiagnosticItem {
  y: number;
  z: number;
  message: string;
}

export interface ContourDiagnostic {
  ok: boolean;
  warnings: ContourDiagnosticItem[];
}

export type TacoMethod = 'progressive' | 'variable' | 'triangular' | 'free';

export type TacoPatternId =
  | 'diagonal'
  | 'x'
  | 'diamond'
  | 'chevron'
  | 'star'
  | 'prism'
  | 'cube3d'
  | 'wave_rhombus'
  | 'weave3d'
  | 'box3d'
  | 'steps3d'
  | 'cross_star'
  | 'circle'
  | 'half_circle'
  | 'crescent_moon'
  | 'dot_circle'
  | 'heart'
  | 'wave_curve'
  | 'custom';

export interface CustomPatternSegment {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  tone?: 'primary' | 'secondary';
  groupId?: string;
}

export interface PatternTransformOptions {
  rotation?: 0 | 90 | 180 | 270;
  mirrorX?: boolean;
  mirrorY?: boolean;
  customSegments?: CustomPatternSegment[];
}

export interface PatternSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  tone: 'primary' | 'secondary';
}

export const TACO_PATTERN_CATALOG: Array<{ id: TacoPatternId; label: string; desc: string }> = [
  { id: 'diagonal', label: 'Diagonal', desc: 'Corte diagonal simples' },
  { id: 'x', label: 'Cruzado (X)', desc: 'Duas diagonais formando X' },
  { id: 'diamond', label: 'Diamante', desc: 'Losangos encaixados' },
  { id: 'chevron', label: 'Chevron', desc: 'Zigue-zague alternado' },
  { id: 'star', label: 'Estrela', desc: 'Estrela de 8 pontas' },
  { id: 'prism', label: 'Prisma', desc: 'Triângulos em leque' },
  { id: 'cube3d', label: 'Cubo 3D', desc: 'Cubos isométricos 3D' },
  { id: 'wave_rhombus', label: 'Losango 3D', desc: 'Losangos inclinados em onda' },
  { id: 'weave3d', label: 'Blocos 3D', desc: 'Colunas e vigas entrelaçadas' },
  { id: 'box3d', label: 'Caixa 3D', desc: 'Caixas 3D alternadas' },
  { id: 'steps3d', label: 'Degraus 3D', desc: 'Degraus geométricos 3D' },
  { id: 'cross_star', label: 'Cruz Estrelada', desc: 'Mosaico cruz e estrela' },
  { id: 'circle', label: 'Círculo', desc: 'Círculo perfeito centralizado em curva' },
  { id: 'half_circle', label: 'Meio Círculo', desc: 'Arco semicircular em curva' },
  { id: 'crescent_moon', label: 'Lua', desc: 'Lua crescente em curva suave' },
  { id: 'dot_circle', label: 'Bolinha', desc: 'Bolinha circular centralizada' },
  { id: 'heart', label: 'Coração', desc: 'Coração em curva contínua' },
  { id: 'wave_curve', label: 'Onda Curva', desc: 'Onda sinuosa contínua entre tacos' },
  { id: 'custom', label: 'Criar meu desenho', desc: 'Desenhe retas e curvas livremente com alinhamento' },
];

const clamp01 = (val: number): number => Math.max(0, Math.min(1, val));

export function buildCircleSegments(
  cx: number,
  cy: number,
  radius: number,
  steps = 24,
  tone: 'primary' | 'secondary' = 'primary'
): CustomPatternSegment[] {
  const segs: CustomPatternSegment[] = [];
  const safeR = Math.max(0.02, radius);
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI * 2;
    const a1 = ((i + 1) / steps) * Math.PI * 2;
    segs.push({
      u0: clamp01(cx + safeR * Math.cos(a0)),
      v0: clamp01(cy + safeR * Math.sin(a0)),
      u1: clamp01(cx + safeR * Math.cos(a1)),
      v1: clamp01(cy + safeR * Math.sin(a1)),
      tone,
    });
  }
  return segs;
}

export function buildQuadraticArcSegments(
  u0: number,
  v0: number,
  ctrlU: number,
  ctrlV: number,
  u1: number,
  v1: number,
  steps = 16,
  tone: 'primary' | 'secondary' = 'primary'
): CustomPatternSegment[] {
  const segs: CustomPatternSegment[] = [];
  let prevU = u0;
  let prevV = v0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const nu = clamp01(mt * mt * u0 + 2 * mt * t * ctrlU + t * t * u1);
    const nv = clamp01(mt * mt * v0 + 2 * mt * t * ctrlV + t * t * v1);
    segs.push({ u0: prevU, v0: prevV, u1: nu, v1: nv, tone });
    prevU = nu;
    prevV = nv;
  }
  return segs;
}

export function buildHalfCircleSegments(
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  flipSide = false,
  closeBase = true,
  steps = 18,
  tone: 'primary' | 'secondary' = 'primary'
): CustomPatternSegment[] {
  const mx = (u0 + u1) / 2;
  const my = (v0 + v1) / 2;
  const dx = u1 - u0;
  const dy = v1 - v0;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-4) return [];
  const r = chord / 2;
  const baseAngle = Math.atan2(dy, dx);
  const sign = flipSide ? -1 : 1;

  const segs: CustomPatternSegment[] = [];
  let prevU = clamp01(u0);
  let prevV = clamp01(v0);
  for (let i = 1; i <= steps; i++) {
    const theta = baseAngle + Math.PI - sign * (i / steps) * Math.PI;
    const nu = clamp01(mx + r * Math.cos(theta));
    const nv = clamp01(my + r * Math.sin(theta));
    segs.push({ u0: prevU, v0: prevV, u1: nu, v1: nv, tone });
    prevU = nu;
    prevV = nv;
  }
  if (closeBase) {
    segs.push({ u0: clamp01(u1), v0: clamp01(v1), u1: clamp01(u0), v1: clamp01(v0), tone: 'secondary' });
  }
  return segs;
}

export function buildCrescentMoonSegments(
  toneOuter: 'primary' | 'secondary' = 'primary',
  toneInner: 'primary' | 'secondary' = 'secondary'
): CustomPatternSegment[] {
  const cx = 0.54;
  const cy = 0.5;
  const r = 0.37;
  const aStart = (55 * Math.PI) / 180;
  const aEnd = (305 * Math.PI) / 180;
  const steps = 18;
  const segs: CustomPatternSegment[] = [];

  let prevU = clamp01(cx + r * Math.cos(aStart));
  let prevV = clamp01(cy + r * Math.sin(aStart));
  const startU = prevU;
  const startV = prevV;

  for (let i = 1; i <= steps; i++) {
    const ang = aStart + (i / steps) * (aEnd - aStart);
    const nu = clamp01(cx + r * Math.cos(ang));
    const nv = clamp01(cy + r * Math.sin(ang));
    segs.push({ u0: prevU, v0: prevV, u1: nu, v1: nv, tone: toneOuter });
    prevU = nu;
    prevV = nv;
  }

  segs.push(...buildQuadraticArcSegments(prevU, prevV, 0.24, 0.5, startU, startV, 14, toneInner));
  return segs;
}

export function buildHeartSegments(tone: 'primary' | 'secondary' = 'primary'): CustomPatternSegment[] {
  const steps = 28;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const rawX = 16 * Math.pow(Math.sin(t), 3);
    const rawY = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    // Normaliza confortavelmente dentro de [0.12 .. 0.88]
    const u = clamp01(0.5 + (rawX / 16) * 0.36);
    const v = clamp01(0.53 + (rawY / 17) * 0.36);
    pts.push([u, v]);
  }
  const segs: CustomPatternSegment[] = [];
  for (let i = 0; i < steps; i++) {
    segs.push({
      u0: pts[i][0],
      v0: pts[i][1],
      u1: pts[i + 1][0],
      v1: pts[i + 1][1],
      tone,
    });
  }
  return segs;
}

export function buildWaveCurveSegments(): CustomPatternSegment[] {
  return [
    ...buildQuadraticArcSegments(0, 0.5, 0.25, 0.92, 0.5, 0.5, 10, 'primary'),
    ...buildQuadraticArcSegments(0.5, 0.5, 0.75, 0.08, 1, 0.5, 10, 'secondary'),
  ];
}

export function getPresetNormalizedSegments(
  pattern: TacoPatternId,
  rowIdx = 0,
  colIdx = 0
): CustomPatternSegment[] {
  const s = (
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    tone: 'primary' | 'secondary' = 'primary'
  ): CustomPatternSegment => ({ u0, v0, u1, v1, tone });

  switch (pattern) {
    case 'diagonal':
      return [s(0, 0, 1, 1, 'primary')];
    case 'x':
      return [s(0, 0, 1, 1, 'primary'), s(1, 0, 0, 1, 'secondary')];
    case 'diamond':
      return [
        s(0.5, 0, 1, 0.5, 'primary'),
        s(1, 0.5, 0.5, 1, 'secondary'),
        s(0.5, 1, 0, 0.5, 'primary'),
        s(0, 0.5, 0.5, 0, 'secondary'),
      ];
    case 'chevron':
      return (colIdx + rowIdx) % 2 === 0
        ? [s(0, 0, 1, 1, 'primary')]
        : [s(1, 0, 0, 1, 'secondary')];
    case 'star':
      return [
        s(0, 0, 1, 1, 'primary'),
        s(1, 0, 0, 1, 'secondary'),
        s(0.5, 0, 1, 0.5, 'secondary'),
        s(1, 0.5, 0.5, 1, 'primary'),
        s(0.5, 1, 0, 0.5, 'secondary'),
        s(0, 0.5, 0.5, 0, 'primary'),
      ];
    case 'prism':
      return [s(0, 0, 0.5, 1, 'primary'), s(1, 0, 0.5, 1, 'secondary')];
    case 'cube3d':
      return [
        s(0.5, 0, 0.5, 0.5, 'primary'),
        s(0, 0.75, 0.5, 0.5, 'primary'),
        s(1, 0.75, 0.5, 0.5, 'secondary'),
        s(0, 0.25, 0.5, 0, 'secondary'),
        s(1, 0.25, 0.5, 0, 'primary'),
        s(0, 0.75, 0.5, 1, 'secondary'),
        s(1, 0.75, 0.5, 1, 'primary'),
      ];
    case 'wave_rhombus':
      return rowIdx % 2 === 0
        ? [
            s(0, 0.25, 0.75, 0, 'primary'),
            s(0.75, 0, 1, 0.75, 'secondary'),
            s(1, 0.75, 0.25, 1, 'primary'),
            s(0.25, 1, 0, 0.25, 'secondary'),
          ]
        : [
            s(0, 0.75, 0.25, 0, 'secondary'),
            s(0.25, 0, 1, 0.25, 'primary'),
            s(1, 0.25, 0.75, 1, 'secondary'),
            s(0.75, 1, 0, 0.75, 'primary'),
          ];
    case 'weave3d':
      return [
        s(0, 0.25, 0.5, 0.5, 'primary'),
        s(0.5, 0.5, 1, 0.25, 'secondary'),
        s(0, 0.75, 0.5, 1, 'secondary'),
        s(0.5, 1, 1, 0.75, 'primary'),
        s(0.25, 0.375, 0.25, 0.875, 'primary'),
        s(0.75, 0.375, 0.75, 0.875, 'secondary'),
        s(0.5, 0, 0.5, 0.5, 'primary'),
      ];
    case 'box3d':
      return (rowIdx + colIdx) % 2 === 0
        ? [
            s(0, 1, 0.5, 0.5, 'primary'),
            s(1, 1, 0.5, 0.5, 'secondary'),
            s(0.5, 0.5, 0.5, 0, 'primary'),
          ]
        : [];
    case 'steps3d':
      return [
        s(0, 1, 0.25, 0.5, 'primary'),
        s(0.25, 0.5, 0.75, 0.5, 'primary'),
        s(0.75, 0.5, 1, 1, 'secondary'),
        s(0.25, 0.5, 0, 0, 'secondary'),
        s(0.75, 0.5, 1, 0, 'primary'),
      ];
    case 'cross_star':
      return [
        s(0.5, 0, 0.5, 1, 'primary'),
        s(0, 0.5, 1, 0.5, 'primary'),
        s(0, 0, 0.5, 0.5, 'secondary'),
        s(1, 0, 0.5, 0.5, 'secondary'),
        s(0, 1, 0.5, 0.5, 'secondary'),
        s(1, 1, 0.5, 0.5, 'secondary'),
        s(0.25, 0, 0.5, 0.25, 'primary'),
        s(0.75, 0, 0.5, 0.25, 'primary'),
        s(0.25, 1, 0.5, 0.75, 'primary'),
        s(0.75, 1, 0.5, 0.75, 'primary'),
      ];
    case 'circle':
      return buildCircleSegments(0.5, 0.5, 0.43, 24, 'primary');
    case 'half_circle':
      return buildHalfCircleSegments(0.08, 0.26, 0.92, 0.26, true, true, 18, 'primary');
    case 'crescent_moon':
      return buildCrescentMoonSegments('primary', 'secondary');
    case 'dot_circle':
      return buildCircleSegments(0.5, 0.5, 0.23, 20, 'secondary');
    case 'heart':
      return buildHeartSegments('primary');
    case 'wave_curve':
      return buildWaveCurveSegments();
    case 'custom':
    default:
      return [s(0, 0, 1, 1, 'primary')];
  }
}

function transformUv(
  u: number,
  v: number,
  rotation: 0 | 90 | 180 | 270,
  mirrorX: boolean,
  mirrorY: boolean
): [number, number] {
  const nu = mirrorX ? 1 - u : u;
  const nv = mirrorY ? 1 - v : v;
  if (rotation === 90) {
    return [nv, 1 - nu];
  }
  if (rotation === 180) {
    return [1 - nu, 1 - nv];
  }
  if (rotation === 270) {
    return [1 - nv, nu];
  }
  return [nu, nv];
}

export function buildCellPatternSegments(
  pattern: TacoPatternId,
  bl: [number, number],
  br: [number, number],
  tr: [number, number],
  tl: [number, number],
  rowIdx: number,
  colIdx: number,
  opts?: PatternTransformOptions
): PatternSegment[] {
  const rawSegs =
    pattern === 'custom'
      ? opts?.customSegments ?? []
      : getPresetNormalizedSegments(pattern, rowIdx, colIdx);

  const rotation = opts?.rotation ?? 0;
  const mirrorX = Boolean(opts?.mirrorX);
  const mirrorY = Boolean(opts?.mirrorY);

  const mapUv = (u: number, v: number): [number, number] => {
    const [tu, tv] = transformUv(u, v, rotation, mirrorX, mirrorY);
    const bx = bl[0] + (br[0] - bl[0]) * tu;
    const by = bl[1] + (br[1] - bl[1]) * tu;
    const tx = tl[0] + (tr[0] - tl[0]) * tu;
    const ty = tl[1] + (tr[1] - tl[1]) * tu;
    return [bx + (tx - bx) * tv, by + (ty - by) * tv];
  };

  return rawSegs.map((rs) => {
    const a = mapUv(rs.u0, rs.v0);
    const b = mapUv(rs.u1, rs.v1);
    return {
      x0: a[0],
      y0: a[1],
      x1: b[0],
      y1: b[1],
      tone: rs.tone ?? 'primary',
    };
  });
}

export function clipSegmentToConvexQuad(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  quad: [[number, number], [number, number], [number, number], [number, number]]
): [number, number, number, number] | null {
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  const sign = area2 >= 0 ? 1 : -1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;

  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const nx = -(b[1] - a[1]) * sign;
    const ny = (b[0] - a[0]) * sign;
    const denom = dx * nx + dy * ny;
    const dist = (x0 - a[0]) * nx + (y0 - a[1]) * ny;

    if (Math.abs(denom) < 1e-9) {
      if (dist < -1e-6) return null;
    } else {
      const t = -dist / denom;
      if (denom > 0) {
        if (t > t0) t0 = t;
      } else {
        if (t < t1) t1 = t;
      }
      if (t0 > t1 + 1e-6) return null;
    }
  }
  if (t0 >= t1) return null;
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

export interface FreeModuleDef {
  id: string;
  heightCm: number;
  tacoHeightCm: number;
  cols: number;
}

export interface TaqueamentoSettings {
  smooth: boolean;
  method: TacoMethod;
  tacoHeightCm: number;
  bainhaTacoCm: number;
  bellyColsOverride: number | null;
  mouthColsOverride: number | null;
  tipColsOverride: number | null;
  /** Quantidade fixa de fileiras (tacos subindo) ao longo do gomo; null = automático */
  rowsCountOverride?: number | null;
  useModules: boolean;
  moduleHeightCm: number;
  moduleOverrides: Record<number, number>;
  moduleCutsOverrides: Record<number, number>;
  regionMouth: number;
  regionMiddle: number;
  regionTip: number;
  triangleCross: boolean;
  trianglePattern: TacoPatternId;
  patternRotation?: 0 | 90 | 180 | 270;
  patternMirrorX?: boolean;
  patternMirrorY?: boolean;
  customPatternSegments?: CustomPatternSegment[];
  tipBlankCm: number;
  freeModules: FreeModuleDef[];
}

export interface TacoRow {
  id: number;
  a: number;
  b: number;
  cols: number;
  moduleId: number;
}

export interface TacoModuleSummary {
  id: number;
  a: number;
  b: number;
  cols: number;
  defaultCols: number;
  maxCols: number;
  rowCount: number;
  sampleWidthCm: number;
  sampleHeightCm: number;
}

export interface TaqueamentoResult {
  rows: TacoRow[];
  modules: TacoModuleSummary[];
  totalTacosPerGomo: number;
  totalTacosAllGomos: number;
  effectiveMouthCols: number;
  effectiveBellyCols: number;
  effectiveTipCols: number;
  triangular: boolean;
  triangleCross: boolean;
  trianglePattern: TacoPatternId;
  patternOptions?: PatternTransformOptions;
  tipBlankCm: number;
}

export interface ConePieceInfo {
  id: number;
  yStart: number;
  yEnd: number;
  zStart: number;
  zEnd: number;
  heightCm: number;
  rowCount: number;
  totalTacos: number;
}

export type PlotPrintMode = 'economy' | 'whole' | 'modules';

export interface PlacedPlotPiece {
  id: number;
  label: string;
  yStart: number;
  yEnd: number;
  joinBottomCm: number;
  joinTopCm: number;
  xCenterCm: number;
  yTopCm: number;
  widthCm: number;
  lengthCm: number;
  flipped: boolean;
}

export interface PlotterLayout {
  rollWidthCm: number;
  usableWidthCm: number;
  sideMarginCm: number;
  endMarginCm: number;
  gapCm: number;
  joinAllowanceCm: number;
  totalLengthCm: number;
  inRowLengthCm: number;
  savedMeters: number;
  mode: PlotPrintMode;
  placed: PlacedPlotPiece[];
}

function interpField(stations: GomoStation[], y: number, getter: (s: GomoStation) => number): number {
  if (stations.length === 0) return 0;
  if (y <= stations[0].y) return getter(stations[0]);
  const last = stations[stations.length - 1];
  if (y >= last.y) return getter(last);

  let lo = 0;
  let hi = stations.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (stations[mid].y <= y) lo = mid;
    else hi = mid;
  }
  const a = stations[lo];
  const b = stations[hi];
  const span = Math.max(1e-7, b.y - a.y);
  const t = (y - a.y) / span;
  return getter(a) + (getter(b) - getter(a)) * t;
}

export function buildGomoGeometry(
  mold: BaseCatalogMold,
  comprimentoRealCm: number,
  gomos: number,
  bainhaLateralCm: number
): GomoGeometry {
  const safeLength = Math.max(10, Number(comprimentoRealCm) || 1000);
  const safeGomos = Math.max(4, Math.round(Number(gomos) || 40));
  const safeSeam = Math.max(0, Number(bainhaLateralCm) || 0);

  const perimeter = mold.perimeter;
  const heightAcum = mold.heightAcum;
  const n = Math.min(perimeter.length, heightAcum.length);

  let dist: number[];
  if (mold.dist && mold.dist.length >= n) {
    dist = mold.dist.slice(0, n);
  } else {
    dist = [0];
    for (let i = 1; i < n; i++) {
      const dr = (perimeter[i] - perimeter[i - 1]) / (2 * Math.PI);
      const dz = heightAcum[i] - heightAcum[i - 1];
      dist.push(Math.hypot(dr, dz));
    }
  }

  const largoBase = Math.max(1e-3, dist.reduce((acc, v) => acc + Math.max(0, v), 0));
  const scale = safeLength / largoBase;

  const stations: GomoStation[] = [];
  let yAccum = 0;
  let maxHalfWithSeamCm = 0;
  let maxRadiusCm = 0;
  let bellyY = safeLength * 0.5;
  let bellyZ = 0;

  for (let i = 0; i < n; i++) {
    const dL = i === 0 ? 0 : Math.max(0, dist[i]) * scale;
    yAccum += dL;
    const perimScaled = Math.max(0, perimeter[i]) * scale;
    const halfNetCm = perimScaled / (2 * safeGomos);
    const halfWithSeamCm = halfNetCm + safeSeam / 2;
    const radiusCm = perimScaled / (2 * Math.PI);
    const zCm = heightAcum[i] * scale;

    if (halfWithSeamCm > maxHalfWithSeamCm) {
      maxHalfWithSeamCm = halfWithSeamCm;
    }
    if (radiusCm > maxRadiusCm) {
      maxRadiusCm = radiusCm;
      bellyY = yAccum;
      bellyZ = zCm;
    }

    stations.push({
      index: i + 1,
      dL,
      y: yAccum,
      halfNetCm,
      halfWithSeamCm,
      radiusCm,
      zCm,
    });
  }

  // Compute lateral surface area (m²) and inflated volume (m³)
  let surfaceCm2 = 0;
  let volumeCm3 = 0;
  for (let i = 1; i < stations.length; i++) {
    const r0 = stations[i - 1].radiusCm;
    const r1 = stations[i].radiusCm;
    const dz = Math.abs(stations[i].zCm - stations[i - 1].zCm);
    const ds = stations[i].dL;
    surfaceCm2 += Math.PI * (r0 + r1) * ds;
    volumeCm3 += (Math.PI / 3) * dz * (r0 * r0 + r0 * r1 + r1 * r1);
  }

  const mouthRadius = stations[0]?.radiusCm ?? 0;
  const diametroBocaCm = 2 * mouthRadius;
  const dimensions: GomoDimensions = {
    comprimentoRealCm: yAccum,
    gomos: safeGomos,
    bainhaLateralCm: safeSeam,
    larguraMaxGomoCm: 2 * maxHalfWithSeamCm,
    alturaCheioCm: stations[stations.length - 1]?.zCm ?? 0,
    larguraCheioCm: 2 * maxRadiusCm,
    diametroBocaCm,
    arameBocaCm: Math.PI * diametroBocaCm,
    superficieM2: surfaceCm2 / 10_000,
    volumeM3: volumeCm3 / 1_000_000,
    bellyY,
    bellyZ,
  };

  return {
    stations,
    dimensions,
    lengthCm: yAccum,
    maxHalfWithSeamCm,
    bainhaLateralCm: safeSeam,
    gomos: safeGomos,
    halfWidthAt: (y: number) => interpField(stations, y, (s) => s.halfWithSeamCm),
    netHalfWidthAt: (y: number) => interpField(stations, y, (s) => s.halfNetCm),
    radiusAtY: (y: number) => interpField(stations, y, (s) => s.radiusCm),
    zAtY: (y: number) => interpField(stations, y, (s) => s.zCm),
  };
}

export function gomoGeometryToMoldPoints(geom: GomoGeometry): MoldPoint[] {
  return geom.stations.map((s) => ({
    altura_cm: Number(s.dL.toFixed(2)),
    largura_meia_cm: Number(s.halfWithSeamCm.toFixed(2)),
  }));
}

export function diagnoseContour(geom: GomoGeometry): ContourDiagnostic {
  const warnings: ContourDiagnosticItem[] = [];
  const pts = geom.stations;
  if (pts.length < 4) return { ok: true, warnings };

  const maxR = Math.max(1e-3, geom.dimensions.larguraCheioCm / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const d1 = (curr.radiusCm - prev.radiusCm) / Math.max(1e-3, curr.y - prev.y);
    const d2 = (next.radiusCm - curr.radiusCm) / Math.max(1e-3, next.y - curr.y);
    const jump = Math.abs(d2 - d1);
    if (jump > 0.95 && curr.radiusCm > maxR * 0.08) {
      warnings.push({
        y: curr.y,
        z: curr.zCm,
        message: `Curvatura acentuada próxima a ${curr.y.toFixed(0)} cm.`,
      });
    }
  }
  return { ok: warnings.length === 0, warnings: warnings.slice(0, 5) };
}

export function createDefaultTaqueamentoSettings(): TaqueamentoSettings {
  return {
    smooth: false,
    method: 'progressive',
    tacoHeightCm: 5,
    bainhaTacoCm: 0.5,
    bellyColsOverride: null,
    mouthColsOverride: null,
    tipColsOverride: null,
    rowsCountOverride: null,
    useModules: true,
    moduleHeightCm: 50,
    moduleOverrides: {},
    moduleCutsOverrides: {},
    regionMouth: 2,
    regionMiddle: 6,
    regionTip: 1,
    triangleCross: true,
    trianglePattern: 'x',
    tipBlankCm: 0,
    freeModules: [{ id: 'm1', heightCm: 50, tacoHeightCm: 5, cols: 2 }],
  };
}

export function generateTaqueamento(
  geom: GomoGeometry,
  settings: TaqueamentoSettings
): TaqueamentoResult {
  const totalLen = geom.lengthCm;
  const tipBlankCm = Math.max(0, Math.min(totalLen * 0.5, Number(settings.tipBlankCm) || 0));
  const activeLen = Math.max(1, totalLen - tipBlankCm);
  const triangular = settings.method === 'triangular';

  if (settings.smooth) {
    return {
      rows: [],
      modules: [],
      totalTacosPerGomo: 0,
      totalTacosAllGomos: 0,
      effectiveMouthCols: 0,
      effectiveBellyCols: 0,
      effectiveTipCols: 0,
      triangular: false,
      triangleCross: false,
      trianglePattern: settings.trianglePattern || 'x',
      tipBlankCm,
    };
  }

  const rows: TacoRow[] = [];
  const modules: TacoModuleSummary[] = [];
  const tacoH = Math.max(0.5, Number(settings.tacoHeightCm) || 5);
  const bainhaTaco = Math.max(0, Number(settings.bainhaTacoCm) || 0);
  const maxNetWidth = Math.max(1, geom.dimensions.larguraMaxGomoCm - geom.bainhaLateralCm);
  const targetRows =
    settings.rowsCountOverride != null &&
    Number.isFinite(Number(settings.rowsCountOverride)) &&
    Number(settings.rowsCountOverride) >= 1
      ? Math.max(1, Math.min(2000, Math.round(Number(settings.rowsCountOverride))))
      : null;

  /**
   * Distributes an exact total number of vertical rows (`total`) across module spans
   * proportionally to each module's length, ensuring exact sum === total.
   */
  const distributeRowsAcrossSpans = (spans: number[], total: number): number[] => {
    const count = spans.length;
    if (count === 0) return [];
    const sumSpan = Math.max(1e-6, spans.reduce((acc, s) => acc + s, 0));
    const exact = spans.map((s) => (s / sumSpan) * total);
    const floors = exact.map((e) => Math.max(1, Math.floor(e)));
    let diff = total - floors.reduce((acc, v) => acc + v, 0);

    if (diff > 0) {
      const order = exact
        .map((e, i) => ({ i, rem: e - Math.floor(e) }))
        .sort((a, b) => b.rem - a.rem);
      for (let k = 0; k < diff; k++) {
        floors[order[k % count].i] += 1;
      }
    } else if (diff < 0) {
      const order = exact
        .map((e, i) => ({ i, rem: e - Math.floor(e) }))
        .sort((a, b) => a.rem - b.rem);
      let remaining = -diff;
      for (let pass = 0; pass < 4 && remaining > 0; pass++) {
        for (const item of order) {
          if (remaining <= 0) break;
          if (floors[item.i] > 1) {
            floors[item.i] -= 1;
            remaining -= 1;
          }
        }
      }
    }
    return floors;
  };

  const buildModuleCuts = (modH: number, minModH: number): number[] => {
    const cuts: number[] = [0];
    let y = modH;
    while (y < activeLen - 1e-3) {
      cuts.push(y);
      y += modH;
    }
    cuts.push(activeLen);
    const overrides = settings.moduleCutsOverrides || {};
    for (let i = 0; i < cuts.length - 2; i++) {
      const ov = overrides[i];
      if (ov != null && Number.isFinite(ov)) {
        const lo = cuts[i] + minModH;
        const hi = cuts[i + 2] - minModH;
        if (hi > lo) {
          cuts[i + 1] = Math.max(lo, Math.min(hi, ov));
        }
      }
    }
    return cuts;
  };

  if (settings.method === 'free') {
    let cursorY = 0;
    let rowId = 1;
    settings.freeModules.forEach((mod, modIdx) => {
      if (cursorY >= activeLen - 1e-4) return;
      const modH = Math.max(1, Math.min(activeLen - cursorY, Number(mod.heightCm) || 50));
      const rH = Math.max(0.5, Number(mod.tacoHeightCm) || 5);
      const cols = Math.max(1, Math.min(100, Math.round(Number(mod.cols) || 1)));
      const aMod = cursorY;
      const bMod = Math.min(activeLen, cursorY + modH);
      const count = Math.max(1, Math.round((bMod - aMod) / rH));
      const actualRH = (bMod - aMod) / count;

      for (let r = 0; r < count; r++) {
        rows.push({
          id: rowId++,
          a: aMod + r * actualRH,
          b: aMod + (r + 1) * actualRH,
          cols,
          moduleId: modIdx,
        });
      }

      const midY = (aMod + bMod) / 2;
      const midW = Math.max(0.5, geom.netHalfWidthAt(midY) * 2);
      modules.push({
        id: modIdx,
        a: aMod,
        b: bMod,
        cols,
        defaultCols: cols,
        maxCols: Math.max(20, Math.ceil(midW / 1.5)),
        rowCount: count,
        sampleWidthCm: midW / cols + bainhaTaco,
        sampleHeightCm: actualRH + bainhaTaco,
      });

      cursorY = bMod;
    });
  } else if (settings.method === 'variable' || settings.method === 'triangular') {
    const bellyY = Math.max(1, Math.min(activeLen, geom.dimensions.bellyY));
    const minTipCols = Math.max(1, Math.round(settings.regionTip || 1));
    const mouthCols = Math.max(1, Math.round(settings.regionMouth || 2));
    const midCols = Math.max(1, Math.round(settings.regionMiddle || 6));
    const mouthNetW = Math.max(0.5, geom.netHalfWidthAt(0) * 2);

    const calcRegionalCols = (yPos: number, netW: number): number => {
      if (yPos <= bellyY) {
        const denom = Math.max(0.1, maxNetWidth - mouthNetW);
        const t = Math.max(0, Math.min(1, (netW - mouthNetW) / denom));
        return Math.max(1, Math.round(mouthCols + (midCols - mouthCols) * Math.pow(t, 0.85)));
      }
      const t = Math.max(0, Math.min(1, netW / Math.max(0.1, maxNetWidth)));
      return Math.max(1, Math.round(minTipCols + (midCols - minTipCols) * Math.pow(t, 0.85)));
    };

    if (settings.useModules && (targetRows == null || targetRows >= Math.max(1, Math.ceil(activeLen / Math.max(10, Number(settings.moduleHeightCm) || 50))))) {
      const modH = Math.max(10, Number(settings.moduleHeightCm) || 50);
      const cuts = buildModuleCuts(modH, 4);
      const modSpans = Array.from({ length: cuts.length - 1 }, (_, i) => cuts[i + 1] - cuts[i]);
      const allocatedRows =
        targetRows != null && targetRows >= modSpans.length
          ? distributeRowsAcrossSpans(modSpans, targetRows)
          : null;
      let rowId = 1;

      for (let modIdx = 0; modIdx < cuts.length - 1; modIdx++) {
        const aMod = cuts[modIdx];
        const bMod = cuts[modIdx + 1];
        const midY = (aMod + bMod) / 2;
        const midNetW = Math.max(0.5, geom.netHalfWidthAt(midY) * 2);
        const defaultCols = modIdx === 0 ? mouthCols : calcRegionalCols(midY, midNetW);
        const override = settings.moduleOverrides[modIdx];
        const cols = override != null ? Math.max(1, Math.round(override)) : defaultCols;
        const maxCols = Math.max(cols + 4, Math.min(80, Math.ceil(midNetW / 1.2)));

        // Proportional taco height inside this module, or exact row allocation when rowsCountOverride is set
        const idealH = Math.max(1.8, Math.min(18, midNetW / cols));
        const rowCount = allocatedRows
          ? allocatedRows[modIdx]
          : Math.max(1, Math.round((bMod - aMod) / idealH));
        const actualRH = (bMod - aMod) / rowCount;

        for (let r = 0; r < rowCount; r++) {
          rows.push({
            id: rowId++,
            a: aMod + r * actualRH,
            b: aMod + (r + 1) * actualRH,
            cols,
            moduleId: modIdx,
          });
        }

        modules.push({
          id: modIdx,
          a: aMod,
          b: bMod,
          cols,
          defaultCols,
          maxCols,
          rowCount,
          sampleWidthCm: midNetW / cols + bainhaTaco,
          sampleHeightCm: actualRH + bainhaTaco,
        });
      }
    } else if (targetRows != null) {
      const actualRH = activeLen / targetRows;
      for (let r = 0; r < targetRows; r++) {
        const aRow = r * actualRH;
        const bRow = (r + 1) * actualRH;
        const midY = (aRow + bRow) / 2;
        const netW = Math.max(0.5, geom.netHalfWidthAt(midY) * 2);
        const targetCols = r === 0 ? mouthCols : calcRegionalCols(midY, netW);
        rows.push({
          id: r + 1,
          a: aRow,
          b: bRow,
          cols: targetCols,
          moduleId: 0,
        });
      }
    } else {
      let y = 0;
      let rowId = 1;
      while (y < activeLen - 1e-3) {
        const netW = Math.max(0.5, geom.netHalfWidthAt(y) * 2);
        const targetCols = rowId === 1 ? mouthCols : calcRegionalCols(y, netW);
        const idealH = Math.max(1.8, Math.min(18, netW / targetCols));
        const nextY = Math.min(activeLen, y + idealH);

        rows.push({
          id: rowId++,
          a: y,
          b: nextY,
          cols: targetCols,
          moduleId: 0,
        });
        y = nextY;
      }
    }
  } else {
    // Progressive mode (with optional modules + per-module slider overrides!)
    const modH = settings.useModules ? Math.max(tacoH, Number(settings.moduleHeightCm) || 50) : activeLen;
    const autoBellyCols = Math.max(1, Math.round(maxNetWidth / tacoH));
    const bellyCols =
      settings.bellyColsOverride && settings.bellyColsOverride >= 1
        ? Math.round(settings.bellyColsOverride)
        : autoBellyCols;
    const mouthNetW = Math.max(0.5, geom.netHalfWidthAt(0) * 2);
    const autoMouthCols = Math.max(1, Math.round(mouthNetW / tacoH));
    const mouthCols =
      settings.mouthColsOverride && settings.mouthColsOverride >= 1
        ? Math.round(settings.mouthColsOverride)
        : autoMouthCols;
    const tipCols =
      settings.tipColsOverride && settings.tipColsOverride >= 1
        ? Math.round(settings.tipColsOverride)
        : null;
    const bellyY = Math.max(1, Math.min(activeLen, geom.dimensions.bellyY));

    const effectiveTacoH = targetRows != null ? activeLen / targetRows : tacoH;
    const cuts =
      settings.useModules && (targetRows == null || targetRows >= Math.max(1, Math.ceil(activeLen / modH)))
        ? buildModuleCuts(modH, Math.max(2, effectiveTacoH))
        : [0, activeLen];
    const modSpans = Array.from({ length: cuts.length - 1 }, (_, i) => cuts[i + 1] - cuts[i]);
    const allocatedRows =
      targetRows != null && targetRows >= modSpans.length
        ? distributeRowsAcrossSpans(modSpans, targetRows)
        : null;
    let rowId = 1;

    for (let modIdx = 0; modIdx < cuts.length - 1; modIdx++) {
      const aMod = cuts[modIdx];
      const bMod = cuts[modIdx + 1];
      const isLastMod = modIdx === cuts.length - 2;
      const midY = (aMod + bMod) / 2;
      const midNetW = Math.max(0.4, geom.netHalfWidthAt(midY) * 2);
      const wRatio = Math.max(0, Math.min(1, midNetW / maxNetWidth));

      let defaultCols: number;
      if (modIdx === 0) {
        defaultCols = mouthCols;
      } else if (isLastMod && tipCols != null) {
        defaultCols = tipCols;
      } else if (midY <= bellyY) {
        const t = Math.max(0, Math.min(1, midY / bellyY));
        defaultCols = Math.max(1, Math.round(mouthCols + (bellyCols - mouthCols) * Math.pow(t, 0.85)));
      } else {
        const targetTip = tipCols ?? 1;
        const t = Math.max(0, Math.min(1, (midY - bellyY) / Math.max(1, activeLen - bellyY)));
        const byCurve = bellyCols + (targetTip - bellyCols) * Math.pow(t, 0.85);
        const byWidth = Math.max(targetTip, bellyCols * wRatio);
        defaultCols = Math.max(1, Math.round(tipCols != null ? byCurve : byWidth));
      }

      const override = settings.moduleOverrides[modIdx];
      const cols = override != null ? Math.max(1, Math.round(override)) : defaultCols;
      const maxCols = Math.max(cols + 4, Math.min(80, Math.ceil(midNetW / 1.2)));

      const rowCount = allocatedRows
        ? allocatedRows[modIdx]
        : Math.max(1, Math.round((bMod - aMod) / effectiveTacoH));
      const actualRH = (bMod - aMod) / rowCount;

      for (let r = 0; r < rowCount; r++) {
        rows.push({
          id: rowId++,
          a: aMod + r * actualRH,
          b: aMod + (r + 1) * actualRH,
          cols,
          moduleId: modIdx,
        });
      }

      modules.push({
        id: modIdx,
        a: aMod,
        b: bMod,
        cols,
        defaultCols,
        maxCols,
        rowCount,
        sampleWidthCm: midNetW / cols + bainhaTaco,
        sampleHeightCm: actualRH + bainhaTaco,
      });
    }
  }

  let totalTacosPerGomo = 0;
  let effectiveBellyCols = 0;
  for (const r of rows) {
    totalTacosPerGomo += r.cols;
    if (r.cols > effectiveBellyCols) effectiveBellyCols = r.cols;
  }

  return {
    rows,
    modules,
    totalTacosPerGomo,
    totalTacosAllGomos: totalTacosPerGomo * geom.gomos,
    effectiveMouthCols: rows[0]?.cols ?? 0,
    effectiveBellyCols,
    effectiveTipCols: rows[rows.length - 1]?.cols ?? 0,
    triangular,
    triangleCross: triangular && settings.triangleCross,
    trianglePattern: settings.trianglePattern || (settings.triangleCross ? 'x' : 'diagonal'),
    patternOptions: {
      rotation: settings.patternRotation ?? 0,
      mirrorX: Boolean(settings.patternMirrorX),
      mirrorY: Boolean(settings.patternMirrorY),
      customSegments: settings.customPatternSegments ?? [],
    },
    tipBlankCm,
  };
}

export function createInitialConeHeights(lengthCm: number, count: number): number[] {
  const safeCount = Math.max(1, Math.min(20, Math.round(count) || 3));
  const each = lengthCm / safeCount;
  return Array.from({ length: safeCount }, () => each);
}

/**
 * Adjusts cone `changedIdx` to `newHeight` while redistributing the difference
 * proportionally among all other UNLOCKED cones so the total always equals `totalLength`.
 */
export function balanceConeHeights(
  totalLength: number,
  heights: number[],
  locks: boolean[],
  changedIdx: number,
  newHeight: number
): number[] {
  const n = heights.length;
  if (n <= 1) return [totalLength];

  const lockedSumOther = heights.reduce(
    (sum, h, i) => (i !== changedIdx && locks[i] ? sum + h : sum),
    0
  );
  const freeIndices = heights
    .map((_, i) => i)
    .filter((i) => i !== changedIdx && !locks[i]);

  if (freeIndices.length === 0) return heights.slice();

  const minEach = Math.min(10, totalLength / (n * 4));
  const maxAllowed = Math.max(minEach, totalLength - lockedSumOther - freeIndices.length * minEach);
  const clamped = Math.max(minEach, Math.min(maxAllowed, newHeight));

  const remaining = totalLength - lockedSumOther - clamped;
  const currentFreeSum = freeIndices.reduce((sum, i) => sum + heights[i], 0);

  const next = heights.slice();
  next[changedIdx] = clamped;

  if (currentFreeSum <= 1e-6) {
    const share = remaining / freeIndices.length;
    freeIndices.forEach((i) => {
      next[i] = share;
    });
  } else {
    freeIndices.forEach((i) => {
      next[i] = Math.max(minEach, (heights[i] / currentFreeSum) * remaining);
    });
    // Final normalization pass to guarantee exact sum
    const sumAfter = next.reduce((s, v) => s + v, 0);
    const diff = totalLength - sumAfter;
    next[freeIndices[freeIndices.length - 1]] += diff;
  }
  return next;
}

export function equalizeUnlockedCones(
  totalLength: number,
  heights: number[],
  locks: boolean[]
): number[] {
  const freeIndices = heights.map((_, i) => i).filter((i) => !locks[i]);
  if (freeIndices.length === 0) return heights.slice();
  const lockedSum = heights.reduce((sum, h, i) => (locks[i] ? sum + h : sum), 0);
  const share = Math.max(1, (totalLength - lockedSum) / freeIndices.length);
  const next = heights.slice();
  freeIndices.forEach((i) => {
    next[i] = share;
  });
  return next;
}

export function coneHeightsToCuts(heights: number[], totalLength: number): number[] {
  const cuts = [0];
  let acc = 0;
  for (let i = 0; i < heights.length - 1; i++) {
    acc += heights[i];
    cuts.push(Math.max(0, Math.min(totalLength, acc)));
  }
  cuts.push(totalLength);
  return cuts;
}

export function computeConePieces(
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  cuts: number[]
): ConePieceInfo[] {
  const pieces: ConePieceInfo[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const yStart = cuts[i];
    const yEnd = cuts[i + 1];
    let rowCount = 0;
    let totalTacos = 0;
    for (const r of taq.rows) {
      const mid = (r.a + r.b) / 2;
      if (mid >= yStart && mid < yEnd + (i === cuts.length - 2 ? 1e-4 : 0)) {
        rowCount++;
        totalTacos += r.cols;
      }
    }
    pieces.push({
      id: i + 1,
      yStart,
      yEnd,
      zStart: geom.zAtY(yStart),
      zEnd: geom.zAtY(yEnd),
      heightCm: yEnd - yStart,
      rowCount,
      totalTacos,
    });
  }
  return pieces;
}

/**
 * Packs cone/module pieces onto a plotter roll of width `rollWidthCm`,
 * placing pieces side-by-side when they fit ("Economizar Papel") to minimize roll length.
 */
export function planPlotterLayout(
  geom: GomoGeometry,
  cuts: number[],
  rollWidthCm: number,
  mode: PlotPrintMode,
  joinAllowanceCm = 1
): PlotterLayout {
  const safeRoll = Math.max(10, Number(rollWidthCm) || 90);
  const safeJoin = Math.max(0, Math.min(5, Number(joinAllowanceCm) || 0));
  const sideMarginCm = 1.5;
  const endMarginCm = 4.5; // clean top header margin so title never overlaps the mold
  const bottomMarginCm = 1.5;
  const gapCm = mode === 'modules' ? 1.5 : 2.5;
  const usableWidthCm = Math.max(10, safeRoll - 2 * sideMarginCm);

  if (mode === 'whole') {
    const w = geom.maxHalfWithSeamCm * 2;
    const length = geom.lengthCm;
    const totalLengthCm = endMarginCm + length + bottomMarginCm;
    return {
      rollWidthCm: safeRoll,
      usableWidthCm,
      sideMarginCm,
      endMarginCm,
      gapCm,
      joinAllowanceCm: 0,
      totalLengthCm,
      inRowLengthCm: totalLengthCm,
      savedMeters: 0,
      mode,
      placed: [
        {
          id: 1,
          label: '01',
          yStart: 0,
          yEnd: length,
          joinBottomCm: 0,
          joinTopCm: 0,
          xCenterCm: sideMarginCm + usableWidthCm / 2,
          yTopCm: endMarginCm,
          widthCm: w,
          lengthCm: length,
          flipped: false,
        },
      ],
    };
  }

  // Compute EXACT bounding box of each piece (checking all stations + fine samples so belly peak is never missed!)
  const rawPieces = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const yStart = cuts[i];
    const yEnd = cuts[i + 1];
    const joinBottomCm = i > 0 ? safeJoin / 2 : 0;
    const joinTopCm = i < cuts.length - 2 ? safeJoin / 2 : 0;
    const extStart = Math.max(0, yStart - joinBottomCm);
    const extEnd = Math.min(geom.lengthCm, yEnd + joinTopCm);
    const samples = 48;
    let maxHalf = Math.max(geom.halfWidthAt(extStart), geom.halfWidthAt(extEnd));
    for (const st of geom.stations) {
      if (st.y >= extStart && st.y <= extEnd) {
        maxHalf = Math.max(maxHalf, st.halfWithSeamCm);
      }
    }
    for (let s = 1; s < samples; s++) {
      const y = extStart + ((extEnd - extStart) * s) / samples;
      maxHalf = Math.max(maxHalf, geom.halfWidthAt(y));
    }
    rawPieces.push({
      id: i + 1,
      label: String(i + 1).padStart(2, '0'),
      yStart,
      yEnd,
      joinBottomCm,
      joinTopCm,
      widthCm: Math.max(1, maxHalf * 2),
      lengthCm: Math.max(1, extEnd - extStart),
    });
  }

  const inRowLengthCm =
    rawPieces.reduce((sum, p) => sum + p.lengthCm, 0) +
    Math.max(0, rawPieces.length - 1) * gapCm +
    endMarginCm +
    bottomMarginCm;

  // Sort tallest first for tighter 2D shelf/column packing
  const sorted = rawPieces.slice().sort((a, b) => b.lengthCm - a.lengthCm || b.widthCm - a.widthCm);

  // Column-strip packing: try to place each piece in the column with lowest Y that fits horizontally
  interface PlacedBox {
    x: number;
    y: number;
    w: number;
    h: number;
  }
  const boxes: PlacedBox[] = [];
  const placed: PlacedPlotPiece[] = [];

  for (let idx = 0; idx < sorted.length; idx++) {
    const p = sorted[idx];
    // Candidate X positions: left edge + right edge of every existing box
    const candidateXs = [sideMarginCm];
    for (const b of boxes) {
      candidateXs.push(b.x + b.w + gapCm);
    }

    let bestX = sideMarginCm;
    let bestY = Infinity;

    for (const cx of candidateXs) {
      if (cx + p.widthCm > safeRoll - sideMarginCm + 0.05 && boxes.length > 0) {
        continue;
      }
      // Find lowest y where [cx, cx + p.widthCm] does not overlap any existing box
      let y = endMarginCm;
      for (const b of boxes) {
        const overlapX = cx < b.x + b.w + gapCm - 1e-4 && cx + p.widthCm + gapCm - 1e-4 > b.x;
        if (overlapX) {
          y = Math.max(y, b.y + b.h + gapCm);
        }
      }
      if (y < bestY || (Math.abs(y - bestY) < 1e-3 && cx < bestX)) {
        bestY = y;
        bestX = cx;
      }
    }

    if (!Number.isFinite(bestY)) {
      bestX = sideMarginCm;
      bestY = boxes.reduce((m, b) => Math.max(m, b.y + b.h + gapCm), endMarginCm);
    }

    boxes.push({ x: bestX, y: bestY, w: p.widthCm, h: p.lengthCm });
    placed.push({
      id: p.id,
      label: p.label,
      yStart: p.yStart,
      yEnd: p.yEnd,
      joinBottomCm: p.joinBottomCm,
      joinTopCm: p.joinTopCm,
      xCenterCm: bestX + p.widthCm / 2,
      yTopCm: bestY,
      widthCm: p.widthCm,
      lengthCm: p.lengthCm,
      flipped: false,
    });
  }

  const maxBottom = boxes.reduce((m, b) => Math.max(m, b.y + b.h), endMarginCm);
  const totalLengthCm = maxBottom + bottomMarginCm;
  const savedMeters = Math.max(0, (inRowLengthCm - totalLengthCm) / 100);

  return {
    rollWidthCm: safeRoll,
    usableWidthCm,
    sideMarginCm,
    endMarginCm,
    gapCm,
    joinAllowanceCm: safeJoin,
    totalLengthCm,
    inRowLengthCm,
    savedMeters,
    mode,
    placed,
  };
}

const cachedWatermarkMap = new Map<string, string | null>();

async function getWatermarkLogoDataUrl(sourceUrl: string | null = '/logo-watermark-v3.png'): Promise<string | null> {
  if (sourceUrl === null || !sourceUrl.trim()) {
    return null;
  }
  const src = sourceUrl.trim();
  if (cachedWatermarkMap.has(src)) {
    return cachedWatermarkMap.get(src) ?? null;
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
    const size = 384;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cachedWatermarkMap.set(src, null);
      return null;
    }
    ctx.clearRect(0, 0, size, size);
    ctx.globalAlpha = 0.13;
    ctx.filter = 'grayscale(100%)';
    const nw = Math.max(1, img.naturalWidth || size);
    const nh = Math.max(1, img.naturalHeight || size);
    const scale = Math.min(size / nw, size / nh);
    const dw = nw * scale;
    const dh = nh * scale;
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
    const dataUrl = canvas.toDataURL('image/png');
    cachedWatermarkMap.set(src, dataUrl);
    return dataUrl;
  } catch {
    cachedWatermarkMap.set(src, null);
    return null;
  }
}

/**
 * Shared vector renderer for one piece (cone/module) of `PlotterLayout`.
 * Used by both 1:1 plotter roll export and A4/A3 tiled sheet export.
 */
function renderPlotPieceVectors(
  doc: jsPDF,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  piece: PlacedPlotPiece,
  mapX: (offsetFromCenterCm: number) => number,
  mapY: (gomoY: number) => number,
  bainhaTacoCm: number,
  watermarkImg: string | null,
  watermarkCenterYmm: number
): void {
  const extStart = Math.max(0, piece.yStart - piece.joinBottomCm);
  const extEnd = Math.min(geom.lengthCm, piece.yEnd + piece.joinTopCm);

  // Alisson Projetos official emblem watermark behind taco grid inside each piece
  const midHalfW = geom.halfWidthAt((piece.yStart + piece.yEnd) / 2);
  const wmCm = Math.min(midHalfW * 1.68, piece.lengthCm * 0.72);
  if (watermarkImg && wmCm >= 4 && midHalfW >= 2.5 && piece.lengthCm >= 10) {
    const wmMm = wmCm * 10;
    const cxMm = mapX(0);
    doc.addImage(watermarkImg, 'PNG', cxMm - wmMm / 2, watermarkCenterYmm - wmMm / 2, wmMm, wmMm);
  }

  // Draw outer contour of piece (fine crisp dark engineering line)
  const steps = Math.max(80, Math.min(240, Math.round(piece.lengthCm / 2)));
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.24);
  for (const side of [-1, 1]) {
    for (let s = 0; s < steps; s++) {
      const y0 = extStart + ((extEnd - extStart) * s) / steps;
      const y1 = extStart + ((extEnd - extStart) * (s + 1)) / steps;
      const x0 = mapX(side * geom.halfWidthAt(y0));
      const x1 = mapX(side * geom.halfWidthAt(y1));
      doc.line(x0, mapY(y0), x1, mapY(y1));
    }
  }

  // Top & bottom caps
  const hwStart = geom.halfWidthAt(extStart);
  const hwEnd = geom.halfWidthAt(extEnd);
  doc.line(mapX(-hwStart), mapY(extStart), mapX(hwStart), mapY(extStart));
  doc.line(mapX(-hwEnd), mapY(extEnd), mapX(hwEnd), mapY(extEnd));

  // Join seam lines (bainha de união) at cut boundaries
  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.15);
  if (piece.joinBottomCm > 0.01) {
    const hw = geom.halfWidthAt(piece.yStart);
    doc.line(mapX(-hw), mapY(piece.yStart), mapX(hw), mapY(piece.yStart));
  }
  if (piece.joinTopCm > 0.01) {
    const hw = geom.halfWidthAt(piece.yEnd);
    doc.line(mapX(-hw), mapY(piece.yEnd), mapX(hw), mapY(piece.yEnd));
  }

  // Draw taco grid lines inside net taco body [xLeft, xRight] with exact lateral seam width
  const xLeftMm = (y: number) => {
    const hw = geom.halfWidthAt(y);
    return mapX(Math.min(hw, -hw + geom.bainhaLateralCm));
  };
  const xRightMm = (y: number) => mapX(geom.halfWidthAt(y));

  // Left lateral seam line (inner side of bainha lateral — exact bainhaLateralCm from outer left edge)
  if (geom.bainhaLateralCm > 0) {
    doc.setDrawColor(25, 25, 25);
    doc.setLineWidth(0.14);
    for (let s = 0; s < steps; s++) {
      const y0 = extStart + ((extEnd - extStart) * s) / steps;
      const y1 = extStart + ((extEnd - extStart) * (s + 1)) / steps;
      doc.line(xLeftMm(y0), mapY(y0), xLeftMm(y1), mapY(y1));
    }
  }

  const halfSeamCm = Math.max(0, bainhaTacoCm) / 2;

  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.14);
  for (let rIdx = 0; rIdx < taq.rows.length; rIdx++) {
    const row = taq.rows[rIdx];
    if (row.b <= piece.yStart + 1e-4 || row.a >= piece.yEnd - 1e-4) continue;
    const ra = Math.max(piece.yStart, row.a);
    const rb = Math.min(piece.yEnd, row.b);
    const xLA = xLeftMm(ra);
    const xRA = xRightMm(ra);
    const xLB = xLeftMm(rb);
    const xRB = xRightMm(rb);
    const spanA = Math.max(0, xRA - xLA);
    const spanB = Math.max(0, xRB - xLB);
    const pyA = mapY(ra);
    const pyB = mapY(rb);

    // Horizontal seam at row.a (between previous row and current row)
    if (rIdx > 0 && row.a > piece.yStart + 1e-4 && row.a < piece.yEnd - 1e-4) {
      if (halfSeamCm > 0.02 && rb - ra > bainhaTacoCm * 1.15) {
        const yLo = row.a - halfSeamCm;
        const yHi = row.a + halfSeamCm;
        doc.line(xLeftMm(yLo), mapY(yLo), xRightMm(yLo), mapY(yLo));
        doc.line(xLeftMm(yHi), mapY(yHi), xRightMm(yHi), mapY(yHi));
      } else {
        doc.line(xLA, pyA, xRA, pyA);
      }
    }

    // Vertical taco columns (equal visible taco width, smooth taper near narrow tip)
    const seamMm = Math.max(0, bainhaTacoCm) * 10;
    const doubleV = seamMm > 0.4 && row.cols > 1;
    const effSeamAmm = doubleV ? Math.min(seamMm, (spanA * 0.72) / (row.cols - 1)) : 0;
    const effSeamBmm = doubleV ? Math.min(seamMm, (spanB * 0.72) / (row.cols - 1)) : 0;
    if (doubleV) {
      const wTacoA = (spanA - (row.cols - 1) * effSeamAmm) / row.cols;
      const wTacoB = (spanB - (row.cols - 1) * effSeamBmm) / row.cols;
      for (let c = 1; c < row.cols; c++) {
        const xAL = xLA + c * wTacoA + (c - 1) * effSeamAmm;
        const xBL = xLB + c * wTacoB + (c - 1) * effSeamBmm;
        doc.line(xAL, pyA, xBL, pyB);
        doc.line(xAL + effSeamAmm, pyA, xBL + effSeamBmm, pyB);
      }
    } else {
      for (let c = 1; c < row.cols; c++) {
        const frac = c / row.cols;
        doc.line(xLA + frac * spanA, pyA, xLB + frac * spanB, pyB);
      }
    }

    // Geometric pattern lines (with exact 2-line clipped seams!)
    if (taq.triangular) {
      const halfSeamMm = seamMm / 2;
      const cellCols = Math.max(1, row.cols);
      const wA = doubleV ? (spanA - (cellCols - 1) * effSeamAmm) / cellCols : spanA / cellCols;
      const wB = doubleV ? (spanB - (cellCols - 1) * effSeamBmm) / cellCols : spanB / cellCols;
      const gapAmm = doubleV ? effSeamAmm : 0;
      const gapBmm = doubleV ? effSeamBmm : 0;

      for (let c = 0; c < cellCols; c++) {
        const cLA = xLA + c * (wA + gapAmm);
        const cRA = cLA + wA;
        const cLB = xLB + c * (wB + gapBmm);
        const cRB = cLB + wB;
        const bl: [number, number] = [cLA, pyA];
        const br: [number, number] = [cRA, pyA];
        const tr: [number, number] = [cRB, pyB];
        const tl: [number, number] = [cLB, pyB];
        const quad: [[number, number], [number, number], [number, number], [number, number]] = [bl, br, tr, tl];
        const segs = buildCellPatternSegments(
          taq.trianglePattern,
          bl,
          br,
          tr,
          tl,
          rIdx,
          c,
          taq.patternOptions
        );

        for (const s of segs) {
          const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
          if (len < 1e-3) continue;
          if (halfSeamMm > 0.2 && len > 1e-3) {
            const nx = -(s.y1 - s.y0) / len;
            const ny = (s.x1 - s.x0) / len;
            const p1 = clipSegmentToConvexQuad(
              s.x0 + nx * halfSeamMm,
              s.y0 + ny * halfSeamMm,
              s.x1 + nx * halfSeamMm,
              s.y1 + ny * halfSeamMm,
              quad
            );
            const p2 = clipSegmentToConvexQuad(
              s.x0 - nx * halfSeamMm,
              s.y0 - ny * halfSeamMm,
              s.x1 - nx * halfSeamMm,
              s.y1 - ny * halfSeamMm,
              quad
            );
            if (p1) doc.line(p1[0], p1[1], p1[2], p1[3]);
            if (p2) doc.line(p2[0], p2[1], p2[2], p2[3]);
          } else {
            doc.line(s.x0, s.y0, s.x1, s.y1);
          }
        }
      }
    }
  }

  // Compact piece number in bottom-right corner (keeps center watermark clean)
  const hwBot = geom.halfWidthAt(extStart);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(55, 65, 81);
  doc.text(piece.label, mapX(hwBot) - 3, mapY(extStart) - 2, {
    align: 'right',
  });
}

/**
 * Generates a 1:1 scale vector PDF for plotter printing (auto-tiled vertically if > 500 cm
 * because PDF specification limits page height to 14400pt ≈ 508 cm).
 */
async function buildPlotterPdfDoc(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  layout: PlotterLayout,
  bainhaTacoCm = 0,
  watermarkUrl: string | null = '/logo-watermark-v3.png'
): Promise<{ doc: jsPDF; filename: string }> {
  const watermarkImg = await getWatermarkLogoDataUrl(watermarkUrl);
  const pageWmm = layout.rollWidthCm * 10;
  const maxPageHmm = 4800; // 480 cm per PDF page (safe inside PDF 508 cm spec limit)
  const totalHmm = layout.totalLengthCm * 10;
  const numPages = Math.max(1, Math.ceil(totalHmm / maxPageHmm));
  const sliceHmm = Math.min(totalHmm, maxPageHmm);

  const doc = new jsPDF({
    orientation: pageWmm > sliceHmm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageWmm, sliceHmm],
  });

  for (let page = 0; page < numPages; page++) {
    if (page > 0) {
      const remainingH = Math.min(maxPageHmm, totalHmm - page * maxPageHmm);
      doc.addPage([pageWmm, remainingH], pageWmm > remainingH ? 'landscape' : 'portrait');
    }

    const offsetYcm = (page * maxPageHmm) / 10;
    const pageEndYcm = offsetYcm + maxPageHmm / 10;

    // Header label + 10 cm (100 mm) calibration scale bar on page 1 (cleanly inside top header strip)
    if (page === 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(30, 30, 30);
      doc.text(
        `${projectName} — Escala 1:1 | Gomo ${geom.lengthCm.toFixed(1)} cm (${(geom.lengthCm / 100).toFixed(2)} m) · Larg. máx. ${geom.dimensions.larguraMaxGomoCm.toFixed(1)} cm | ${geom.gomos} gomos | Bobina ${layout.rollWidthCm.toFixed(1)} cm × ${layout.totalLengthCm.toFixed(1)} cm | Bainha lat. ${geom.bainhaLateralCm.toFixed(1)} cm · Tacos ${bainhaTacoCm.toFixed(1)} cm${numPages > 1 ? ` (Parte 1/${numPages})` : ''}`,
        layout.sideMarginCm * 10,
        16
      );

      // Exact 100 mm (10 cm) verification ruler so the print shop can confirm 1:1 scale
      const barX = layout.sideMarginCm * 10;
      const barY = 27;
      if (barX + 105 < pageWmm) {
        doc.setDrawColor(20, 20, 20);
        doc.setLineWidth(0.35);
        doc.line(barX, barY, barX + 100, barY);
        doc.line(barX, barY - 2.5, barX, barY + 2.5);
        doc.line(barX + 10, barY - 1.5, barX + 10, barY + 1.5); // 1 cm tick
        doc.line(barX + 50, barY - 2, barX + 50, barY + 2); // 5 cm tick
        doc.line(barX + 100, barY - 2.5, barX + 100, barY + 2.5); // 10 cm tick
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.text('Régua 1:1 — 10,0 cm exatos (1ª marca = 1,0 cm)', barX + 104, barY + 2);
      }
    }

    for (const piece of layout.placed) {
      if (piece.yTopCm + piece.lengthCm < offsetYcm || piece.yTopCm > pageEndYcm) continue;

      const extStart = Math.max(0, piece.yStart - piece.joinBottomCm);
      const extEnd = Math.min(geom.lengthCm, piece.yEnd + piece.joinTopCm);

      const mapX = (offsetCm: number) => (piece.xCenterCm + offsetCm) * 10;
      // Upright by default: bico (extEnd) at TOP, boca (extStart) at BOTTOM!
      const mapY = (gomoY: number) => {
        const localOffset = piece.flipped ? gomoY - extStart : extEnd - gomoY;
        return (piece.yTopCm + localOffset - offsetYcm) * 10;
      };
      const watermarkCenterYmm = (piece.yTopCm + piece.lengthCm / 2 - offsetYcm) * 10;

      renderPlotPieceVectors(
        doc,
        geom,
        taq,
        piece,
        mapX,
        mapY,
        bainhaTacoCm,
        watermarkImg,
        watermarkCenterYmm
      );
    }
  }

  const safeName = (projectName || 'molde').toLowerCase().replace(/[^a-z0-9-_]+/gi, '-');
  return { doc, filename: `${safeName}-plotter-1-1.pdf` };
}

interface TiledPaperSpec {
  wMm: number;
  hMm: number;
  label: string;
}

export interface PieceTilePlan {
  piece: PlacedPlotPiece;
  wMm: number;
  hMm: number;
  cols: number;
  rows: number;
  stepWmm: number;
  stepHmm: number;
  paper: TiledPaperSpec;
  activeGrid: boolean[][];
  activeCount: number;
}

const TILED_MARGIN_MM = 10;
const TILED_CAPTION_H_MM = 16;
const TILED_OVERLAP_MM = 18;
const TILED_PAD_MM = 8;

/**
 * Computes exact A4 or A3 sheet tiling plan (portrait or landscape, whichever uses fewer sheets)
 * without rendering the PDF, so the UI can show exact page counts before download/email.
 */
export function planPlotterTiledSheets(
  geom: GomoGeometry,
  layout: PlotterLayout,
  paperSize: 'a4' | 'a3'
): { plans: PieceTilePlan[]; totalSheets: number; basePaper: TiledPaperSpec } {
  const basePaper: TiledPaperSpec =
    paperSize === 'a3' ? { wMm: 297, hMm: 420, label: 'A3' } : { wMm: 210, hMm: 297, label: 'A4' };

  const orderedPieces = layout.placed.slice().sort((a, b) => a.id - b.id);

  const plans: PieceTilePlan[] = orderedPieces.map((piece) => {
    const extStart = Math.max(0, piece.yStart - piece.joinBottomCm);
    const extEnd = Math.min(geom.lengthCm, piece.yEnd + piece.joinTopCm);
    const boxWmm = piece.widthCm * 10 + 2 * TILED_PAD_MM;
    const boxHmm = piece.lengthCm * 10 + 2 * TILED_PAD_MM;

    const variants: TiledPaperSpec[] = [
      basePaper,
      { wMm: basePaper.hMm, hMm: basePaper.wMm, label: `${basePaper.label} (deitada)` },
    ];

    const candidates = variants.map((pv) => {
      const usableWmm = pv.wMm - 2 * TILED_MARGIN_MM;
      const usableHmm = pv.hMm - TILED_CAPTION_H_MM - 2 * TILED_MARGIN_MM;
      const stepWmm = Math.max(40, usableWmm - TILED_OVERLAP_MM);
      const stepHmm = Math.max(40, usableHmm - TILED_OVERLAP_MM);
      const cols = Math.max(1, Math.ceil(Math.max(0, boxWmm - TILED_OVERLAP_MM) / stepWmm));
      const rows = Math.max(1, Math.ceil(Math.max(0, boxHmm - TILED_OVERLAP_MM) / stepHmm));

      const activeGrid: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
      let activeCount = 0;

      for (let r = 0; r < rows; r++) {
        const y0Mm = r * stepHmm;
        const y1Mm = y0Mm + stepHmm + TILED_OVERLAP_MM;
        const gomoTop = extEnd - (y0Mm - TILED_PAD_MM) / 10;
        const gomoBot = extEnd - (y1Mm - TILED_PAD_MM) / 10;
        const ya = Math.max(extStart, Math.min(extEnd, gomoBot));
        const yb = Math.max(extStart, Math.min(extEnd, gomoTop));
        let maxHalfInBand = Math.max(geom.halfWidthAt(ya), geom.halfWidthAt(yb), geom.halfWidthAt((ya + yb) / 2));
        for (const st of geom.stations) {
          if (st.y >= ya && st.y <= yb) maxHalfInBand = Math.max(maxHalfInBand, st.halfWithSeamCm);
        }
        const halfBandMm = maxHalfInBand * 10 + 2;
        const centerBoxXmm = boxWmm / 2;

        for (let c = 0; c < cols; c++) {
          const x0Mm = c * stepWmm;
          const x1Mm = x0Mm + stepWmm + TILED_OVERLAP_MM;
          const overlapsHoriz = x1Mm >= centerBoxXmm - halfBandMm && x0Mm <= centerBoxXmm + halfBandMm;
          if (overlapsHoriz) {
            activeGrid[r][c] = true;
            activeCount++;
          }
        }
      }

      if (activeCount === 0) {
        activeGrid[0][0] = true;
        activeCount = 1;
      }

      return {
        piece,
        wMm: boxWmm,
        hMm: boxHmm,
        cols,
        rows,
        stepWmm,
        stepHmm,
        paper: pv,
        activeGrid,
        activeCount,
      };
    });

    return candidates.reduce((best, cur) => (cur.activeCount < best.activeCount ? cur : best));
  });

  const totalSheets = plans.reduce((acc, pl) => acc + pl.activeCount, 0);
  return { plans, totalSheets, basePaper };
}

/**
 * Generates an A4 or A3 tiled 1:1 vector PDF (using the exact same GomoWizard geometry and
 * free-module taqueamento) for printing on regular home/office printers without a plotter.
 */
export async function buildPlotterTiledPdfBlob(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  layout: PlotterLayout,
  paperSize: 'a4' | 'a3',
  bainhaTacoCm = 0,
  watermarkUrl: string | null = '/logo-watermark-v3.png'
): Promise<Blob> {
  const watermarkImg = await getWatermarkLogoDataUrl(watermarkUrl);
  const { plans, totalSheets, basePaper } = planPlotterTiledSheets(geom, layout, paperSize);
  const marginMm = TILED_MARGIN_MM;
  const captionHmm = TILED_CAPTION_H_MM;
  const overlapMm = TILED_OVERLAP_MM;
  const padMm = TILED_PAD_MM;

  const firstPaper = plans[0]?.paper ?? basePaper;
  const doc = new jsPDF({
    orientation: firstPaper.wMm > firstPaper.hMm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [firstPaper.wMm, firstPaper.hMm],
  });
  doc.setProperties({ title: `${projectName} (${basePaper.label} 1:1)` });

  let sheetCursor = 0;
  let hasFirstPage = false;

  for (const plan of plans) {
    const { piece, wMm, hMm, cols, rows, stepWmm, stepHmm, paper, activeGrid, activeCount } = plan;
    const extEnd = Math.min(geom.lengthCm, piece.yEnd + piece.joinTopCm);
    const pieceTacos = taq.rows
      .filter((row) => {
        const mid = (row.a + row.b) / 2;
        return mid >= piece.yStart - 1e-4 && mid < piece.yEnd + 1e-4;
      })
      .reduce((s, row) => s + row.cols, 0);
    let pieceSheetIdx = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!activeGrid[r][c]) continue;
        sheetCursor++;
        pieceSheetIdx++;

        if (hasFirstPage) {
          doc.addPage([paper.wMm, paper.hMm], paper.wMm > paper.hMm ? 'landscape' : 'portrait');
        } else {
          hasFirstPage = true;
        }

        // Top header bar
        doc.setFillColor(249, 250, 251);
        doc.rect(0, 0, paper.wMm, captionHmm, 'F');
        doc.setDrawColor(229, 231, 235);
        doc.setLineWidth(0.2);
        doc.line(0, captionHmm, paper.wMm, captionHmm);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(17, 24, 39);
        doc.text(`${projectName} — Peça ${piece.label} (Escala 1:1)`, marginMm, 6.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Folha ${sheetCursor} de ${totalSheets} · Parte ${pieceSheetIdx}/${activeCount} da peça ${piece.label} (${pieceTacos.toLocaleString('pt-BR')} tacos) · ${taq.totalTacosPerGomo.toLocaleString('pt-BR')} tacos/gomo · ${taq.totalTacosAllGomos.toLocaleString('pt-BR')} total (${geom.gomos} gomos) · ${paper.label}`,
          marginMm,
          12
        );

        const pageX0 = marginMm;
        const pageY0 = captionHmm + 4;
        const sliceX = c * stepWmm;
        const sliceY = r * stepHmm;
        const tileW = Math.min(stepWmm + overlapMm, wMm - sliceX);
        const tileH = Math.min(stepHmm + overlapMm, hMm - sliceY);

        const boxOriginXmm = pageX0 - sliceX;
        const boxOriginYmm = pageY0 - sliceY;
        const mapX = (offsetCm: number) => boxOriginXmm + wMm / 2 + offsetCm * 10;
        // Always upright (bico up, boca down)
        const mapY = (gomoY: number) => boxOriginYmm + padMm + (extEnd - gomoY) * 10;
        const wmCyMm = boxOriginYmm + hMm / 2;

        doc.saveGraphicsState();
        doc.rect(pageX0, pageY0, tileW, tileH, null);
        doc.clip();
        doc.discardPath();

        renderPlotPieceVectors(doc, geom, taq, piece, mapX, mapY, bainhaTacoCm, watermarkImg, wmCyMm);

        doc.restoreGraphicsState();

        // Orientation arrow (up)
        const ax = pageX0 + 3.5;
        const ay = pageY0 + 8;
        doc.setDrawColor(37, 99, 235);
        doc.setLineWidth(0.35);
        doc.line(ax, ay + 4, ax, ay - 3);
        doc.line(ax, ay - 3, ax - 1.5, ay - 1);
        doc.line(ax, ay - 3, ax + 1.5, ay - 1);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6);
        doc.setTextColor(37, 99, 235);
        doc.text('BICO', ax - 2.6, ay + 7);

        // Right & bottom overlap dashed guides
        if (c < cols - 1 && activeGrid[r][c + 1]) {
          const guideX = pageX0 + stepWmm;
          doc.setDrawColor(37, 99, 235);
          doc.setLineWidth(0.3);
          doc.setLineDashPattern([3.5, 2], 0);
          doc.line(guideX, pageY0, guideX, pageY0 + tileH);
          doc.setLineDashPattern([], 0);
        }
        if (r < rows - 1 && activeGrid[r + 1][c]) {
          const guideY = pageY0 + stepHmm;
          doc.setDrawColor(37, 99, 235);
          doc.setLineWidth(0.3);
          doc.setLineDashPattern([3.5, 2], 0);
          doc.line(pageX0, guideY, pageX0 + tileW, guideY);
          doc.setLineDashPattern([], 0);
        }
      }
    }
  }

  return doc.output('blob');
}

/**
 * Generates and downloads a 1:1 scale vector PDF for plotter printing.
 */
export async function exportPlotterPdf(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  layout: PlotterLayout,
  bainhaTacoCm = 0,
  watermarkUrl: string | null = '/logo-watermark-v3.png'
): Promise<void> {
  const { doc, filename } = await buildPlotterPdfDoc(projectName, geom, taq, layout, bainhaTacoCm, watermarkUrl);
  doc.save(filename);
  trackUsageDownload('molde', filename);
}

/**
 * Generates the exact same 1:1 scale vector PDF as a Blob for email delivery.
 */
export async function buildPlotterPdfBlob(
  projectName: string,
  geom: GomoGeometry,
  taq: TaqueamentoResult,
  layout: PlotterLayout,
  bainhaTacoCm = 0,
  watermarkUrl: string | null = '/logo-watermark-v3.png'
): Promise<{ blob: Blob; filename: string }> {
  const { doc, filename } = await buildPlotterPdfDoc(projectName, geom, taq, layout, bainhaTacoCm, watermarkUrl);
  const blob = doc.output('blob');
  return { blob, filename };
}
