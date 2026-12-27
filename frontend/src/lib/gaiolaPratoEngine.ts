import type {
  BiscoitoCestoConfig,
  BiscoitoLateralModelType,
  GaiolaPratoFill,
  GaiolaPratoState,
  GaiolaPratoStroke,
  GaiolaPratoTipo,
} from '../types';
import { getPresetNormalizedSegments, type TacoPatternId } from './gomoWizardEngine';
import { drawSurfaceUrlOverlay, getCachedSurfaceOverlayEntry } from './surfaceUrlOverlay';

export type EditorSurface = 'prato' | 'gaiola_side' | 'gaiola_hat' | 'cesto_cup';

export interface BiscoitoLateralBandBounds {
  bandBottomV: number;
  bandTopV: number;
  is3DCutout: boolean;
  meshHeightMultiplier: number;
  meshCenterOffsetMult: number;
  modelType: BiscoitoLateralModelType;
}

export function getBiscoitoLateralBandBounds(state?: GaiolaPratoState | null): BiscoitoLateralBandBounds {
  const cfg = state?.tipo === 'biscoito' ? state.biscoitoConfig : undefined;
  const modelType: BiscoitoLateralModelType = cfg?.biscoitoLateralModel ?? 'reto';
  if (!cfg || modelType === 'reto') {
    return {
      bandBottomV: 0,
      bandTopV: 1,
      is3DCutout: false,
      meshHeightMultiplier: 1,
      meshCenterOffsetMult: 0,
      modelType: 'reto',
    };
  }
  const topPad = Math.max(0.28, Math.min(1.4, cfg.biscoitoProtrudeRatio ?? (modelType === 'faixa_arte_3d' ? 0.78 : 0.65)));
  const bottomPad =
    modelType === 'medalhao_3d' || modelType === 'livre_recorte' || modelType === 'faixa_arte_3d' ? 0.22 : 0.12;
  const totalSpan = 1 + topPad + bottomPad;
  const bandBottomV = bottomPad / totalSpan;
  const bandTopV = (bottomPad + 1) / totalSpan;
  return {
    bandBottomV,
    bandTopV,
    is3DCutout: true,
    meshHeightMultiplier: totalSpan,
    meshCenterOffsetMult: (topPad - bottomPad) * 0.5,
    modelType,
  };
}

/** Gera os poligonos da silhueta 3D da lateral do biscoito em coordenadas normalizadas [0..1] x [0..1]. */
export function getBiscoito3DSilhouettePolygons(
  bounds: BiscoitoLateralBandBounds
): Array<Array<[number, number]>> {
  const { bandBottomV, bandTopV, modelType } = bounds;
  if (modelType === 'reto' || modelType === 'livre_recorte') return [];
  const baseRect: Array<[number, number]> = [
    [0, bandBottomV],
    [1, bandBottomV],
    [1, bandTopV],
    [0, bandTopV],
  ];
  if (modelType === 'faixa_arte_3d') {
    return [baseRect];
  }

  const topHead = 0.96;
  if (modelType === 'estrela_3d') {
    // Estrela 5 pontas centrada exatamente sobre a faixa retangular (conforme diagrama enviado)
    const cx = 0.5;
    const cy = bandBottomV + (topHead - bandBottomV) * 0.44;
    const outerR = Math.min(0.36, (topHead - bandBottomV) * 0.6);
    const innerR = outerR * 0.4;
    const starPts: Array<[number, number]> = [];
    for (let i = 0; i < 10; i += 1) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? outerR : innerR;
      starPts.push([
        Math.max(0.02, Math.min(0.98, cx + Math.cos(a) * r * 1.12)),
        Math.max(0.02, Math.min(0.98, cy + Math.sin(a) * r)),
      ]);
    }
    return [baseRect, starPts];
  }

  if (modelType === 'coroa_3d') {
    const midPeak = bandTopV + (topHead - bandTopV) * 0.56;
    const crownPoly: Array<[number, number]> = [
      [0.08, bandTopV],
      [0.2, midPeak],
      [0.34, bandTopV + 0.02],
      [0.5, topHead],
      [0.66, bandTopV + 0.02],
      [0.8, midPeak],
      [0.92, bandTopV],
    ];
    return [baseRect, crownPoly];
  }

  if (modelType === 'arcos_3d') {
    const archPts: Array<[number, number]> = [[0.1, bandTopV]];
    const steps = 16;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = 0.1 + t * 0.8;
      const y = bandTopV + Math.sin(t * Math.PI) * (topHead - bandTopV);
      archPts.push([x, y]);
    }
    archPts.push([0.9, bandTopV]);
    return [baseRect, archPts];
  }

  if (modelType === 'medalhao_3d') {
    const shieldPts: Array<[number, number]> = [];
    const steps = 20;
    const cy = (bandBottomV + topHead) * 0.5 - 0.04;
    const rx = 0.3;
    const ry = (topHead - 0.04) * 0.5;
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      shieldPts.push([
        Math.max(0.02, Math.min(0.98, 0.5 + Math.cos(a) * rx)),
        Math.max(0.02, Math.min(0.98, cy + Math.sin(a) * ry)),
      ]);
    }
    return [baseRect, shieldPts];
  }

  // chamas_3d
  const flamePoly: Array<[number, number]> = [
    [0.06, bandTopV],
    [0.2, bandTopV + (topHead - bandTopV) * 0.55],
    [0.32, bandTopV + (topHead - bandTopV) * 0.15],
    [0.5, topHead],
    [0.68, bandTopV + (topHead - bandTopV) * 0.15],
    [0.8, bandTopV + (topHead - bandTopV) * 0.55],
    [0.94, bandTopV],
  ];
  return [baseRect, flamePoly];
}

/** Re-escala tracos e baldes verticais entre duas janelas de faixa (ex.: Faixa Reta 0..1 <-> Arte Saindo 3D). */
export function remapBiscoitoBandStrokesAndFills(
  strokes: GaiolaPratoStroke[],
  fills: GaiolaPratoFill[],
  fromBounds: BiscoitoLateralBandBounds,
  toBounds: BiscoitoLateralBandBounds
): { strokes: GaiolaPratoStroke[]; fills: GaiolaPratoFill[] } {
  const fromSpan = Math.max(0.05, fromBounds.bandTopV - fromBounds.bandBottomV);
  const toSpan = Math.max(0.05, toBounds.bandTopV - toBounds.bandBottomV);
  if (
    Math.abs(fromBounds.bandBottomV - toBounds.bandBottomV) < 0.002 &&
    Math.abs(fromBounds.bandTopV - toBounds.bandTopV) < 0.002
  ) {
    return { strokes, fills };
  }
  const mapY = (v: number) => toBounds.bandBottomV + ((v - fromBounds.bandBottomV) / fromSpan) * toSpan;
  const scaleRatio = toSpan / fromSpan;
  return {
    strokes: strokes.map((s) => ({
      ...s,
      points: s.points.map(([u, v]) => [u, mapY(v)]),
      radius: s.radius != null ? s.radius * scaleRatio : s.radius,
    })),
    fills: fills.map((f) => ({
      ...f,
      point: [f.point[0], mapY(f.point[1])],
    })),
  };
}

export function getEffectiveInnerRatio(state: GaiolaPratoState): number {
  if (state.tipo === 'biscoito') {
    const boca = state.biscoitoConfig?.diametroBocaCm ?? 25.5;
    const disc = Math.max(1, state.biscoitoConfig?.diametroBiscoitoCm ?? 60);
    return Math.max(0.18, Math.min(0.85, boca / disc));
  }
  return Math.max(0.32, Math.min(0.92, 1 - state.pratoBordaRatio));
}

export function getEffectivePolarSides(state: GaiolaPratoState, surface: EditorSurface): number {
  if (state.tipo === 'biscoito' && surface === 'prato') {
    const cfg = state.biscoitoConfig;
    if (cfg?.biscoitoShape === 'polygon') {
      return Math.max(4, Math.min(24, Math.round(cfg.biscoitoSides ?? 8)));
    }
    return 32;
  }
  return state.sides;
}

export function getCestoPointTipRatio(cfg?: BiscoitoCestoConfig | null): number {
  if (!cfg || cfg.cestoShape !== 'pointed') return 0;
  const h = Math.max(10, cfg.cestoAlturaCm || 38);
  const p = Math.max(2, cfg.cestoPontaCm ?? 8);
  return Math.max(0.08, Math.min(0.45, p / h));
}

/** Recuo horizontal normalizado [0..0.46] de cada lado na base (v=0) do trapezio real do gomo do Cesto. */
export function getCestoTrapezoidBottomInset(cfg?: BiscoitoCestoConfig | null): number {
  const topD = Math.max(8, cfg?.cestoTopDiametroCm ?? 42);
  const botD = Math.max(5, Math.min(topD, cfg?.cestoBottomDiametroCm ?? 28));
  return Math.max(0, Math.min(0.46, (1 - botD / topD) * 0.5));
}

export function isSquareSurface(surface: EditorSurface): boolean {
  return surface === 'gaiola_side' || surface === 'cesto_cup';
}

/** Perimetro fisico real do Biscoito (circular ou poligonal N-lados circunscrito em diamCm). */
export function computeBiscoitoPerimeterCm(
  diamCm: number,
  shape?: BiscoitoCestoConfig['biscoitoShape'],
  sides?: number
): { perimeterCm: number; isPolygon: boolean; sides: number; faceWidthCm: number | null } {
  const d = Math.max(1, diamCm);
  if (shape === 'polygon') {
    const n = Math.max(4, Math.min(24, Math.round(sides ?? 8)));
    const faceW = d * Math.sin(Math.PI / n);
    return { perimeterCm: faceW * n, isPolygon: true, sides: n, faceWidthCm: faceW };
  }
  return { perimeterCm: Math.PI * d, isPolygon: false, sides: 32, faceWidthCm: null };
}

/** Geometria fisica real (planificacao exata) do Cesto de Golfier (geratriz inclinada + largura real de cada gomo/face). */
export function computeCestoGeometryCm(params: {
  topDiamCm: number;
  bottomDiamCm: number;
  alturaCm: number;
  shape?: BiscoitoCestoConfig['cestoShape'];
  sides?: number;
  repeats?: number;
}): {
  gomoCount: number;
  gomoTopW: number;
  gomoBotW: number;
  topPerimCm: number;
  botPerimCm: number;
  slantHeightCm: number;
  verticalHeightCm: number;
  isRound: boolean;
} {
  const topD = Math.max(8, params.topDiamCm);
  const botD = Math.max(5, Math.min(topD, params.bottomDiamCm));
  const h = Math.max(8, params.alturaCm);
  const shape = params.shape ?? 'round';

  if (shape === 'round') {
    const gomoCount = Math.max(2, Math.min(24, Math.round(params.repeats ?? 8)));
    const topPerimCm = Math.PI * topD;
    const botPerimCm = Math.PI * botD;
    const slantHeightCm = Math.hypot(h, (topD - botD) * 0.5);
    return {
      gomoCount,
      gomoTopW: topPerimCm / gomoCount,
      gomoBotW: botPerimCm / gomoCount,
      topPerimCm,
      botPerimCm,
      slantHeightCm,
      verticalHeightCm: h,
      isRound: true,
    };
  }

  const rawSides = shape === 'custom' ? (params.repeats ?? params.sides ?? 8) : (params.sides ?? params.repeats ?? 8);
  const gomoCount = Math.max(3, Math.min(24, Math.round(rawSides)));
  const gomoTopW = topD * Math.sin(Math.PI / gomoCount);
  const gomoBotW = botD * Math.sin(Math.PI / gomoCount);
  const deltaApothem = ((topD - botD) * 0.5) * Math.cos(Math.PI / gomoCount);
  const slantHeightCm = Math.hypot(h, deltaApothem);
  return {
    gomoCount,
    gomoTopW,
    gomoBotW,
    topPerimCm: gomoTopW * gomoCount,
    botPerimCm: gomoBotW * gomoCount,
    slantHeightCm,
    verticalHeightCm: h,
    isRound: false,
  };
}

/** Retorna a proporcao fisica real (Largura / Altura) de um modulo de superficie quadrada. */
export function getSquareSurfaceAspectRatio(state: GaiolaPratoState, surface: EditorSurface): number {
  if (surface === 'cesto_cup') {
    const cfg = state.biscoitoConfig;
    const geom = computeCestoGeometryCm({
      topDiamCm: cfg?.cestoTopDiametroCm ?? 42,
      bottomDiamCm: cfg?.cestoBottomDiametroCm ?? 28,
      alturaCm: cfg?.cestoAlturaCm ?? 38,
      shape: cfg?.cestoShape ?? 'round',
      sides: cfg?.cestoSides ?? 8,
      repeats: cfg?.cestoRepeats ?? 8,
    });
    const reps =
      cfg?.cestoShape === 'custom'
        ? geom.gomoCount
        : Math.max(1, Math.min(24, Math.round(cfg?.cestoRepeats ?? geom.gomoCount)));
    // O quadro 2D do cesto representa o trapezio real na largura do TOPO (v=1 -> 100%, v=0 -> botD/topD)
    const tileTopW = geom.topPerimCm / reps;
    return Math.max(0.25, Math.min(5.0, tileTopW / Math.max(4, geom.slantHeightCm)));
  }
  if (surface === 'gaiola_side' && state.tipo === 'biscoito') {
    const cfg = state.biscoitoConfig;
    const diam = Math.max(10, cfg?.diametroBiscoitoCm ?? 60);
    const { perimeterCm } = computeBiscoitoPerimeterCm(diam, cfg?.biscoitoShape, cfg?.biscoitoSides);
    const reps = Math.max(1, Math.min(24, Math.round(cfg?.biscoitoRepeats ?? 8)));
    const bounds = getBiscoitoLateralBandBounds(state);
    const h = Math.max(4, cfg?.alturaBiscoitoCm ?? 15) * bounds.meshHeightMultiplier;
    return Math.max(0.28, Math.min(6.0, perimeterCm / reps / h));
  }
  if (surface === 'gaiola_side') {
    const sides = state.sides >= 24 ? 8 : Math.max(3, state.sides);
    const faceW =
      state.sides >= 24
        ? (Math.PI * Math.max(10, state.gaiolaLarguraCm)) / sides
        : 2 * (Math.max(10, state.gaiolaLarguraCm) * 0.5) * Math.sin(Math.PI / sides);
    const h = Math.max(10, state.gaiolaAlturaCm);
    return Math.max(0.35, Math.min(3.5, faceW / h));
  }
  return 1;
}

export function getSquareSurfaceCanvasSize(
  state: GaiolaPratoState,
  surface: EditorSurface,
  baseWidthPx = 520
): { widthPx: number; heightPx: number } {
  if (!isSquareSurface(surface)) {
    return { widthPx: baseWidthPx, heightPx: baseWidthPx };
  }
  const aspect = getSquareSurfaceAspectRatio(state, surface);
  // Mantem proporcao exata independente da resolucao (2D 500px, tira 180px, PDF 600px, 3D 1400px)
  const heightPx = Math.max(32, Math.round(baseWidthPx / aspect));
  return { widthPx: baseWidthPx, heightPx };
}

export const SHAPE_OPTIONS: Array<{ sides: number; label: string; desc: string }> = [
  { sides: 4, label: 'Quadrado (4 lados)', desc: '4 faces / 4 partes iguais' },
  { sides: 5, label: 'Pentágono (5 lados)', desc: '5 faces / 5 partes iguais' },
  { sides: 6, label: 'Sextavado (6 lados)', desc: '6 faces / 6 partes iguais' },
  { sides: 8, label: 'Octógono (8 lados)', desc: '8 faces / 8 partes iguais' },
  { sides: 32, label: 'Redondo (Circular)', desc: 'Formato circular contínuo' },
];

export const COLOR_PALETTE_SWATCHES = [
  '#111827',
  '#ffffff',
  '#ef4444',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#06b6d4',
  '#2563eb',
  '#9333ea',
  '#ec4899',
  '#d4af37',
  '#94a3b8',
];

export function createDefaultBiscoitoConfig(): BiscoitoCestoConfig {
  return {
    diametroBocaCm: 25.5,
    diametroBiscoitoCm: 60,
    alturaBiscoitoCm: 15,
    biscoitoRepeats: 8,
    biscoitoBaseColor: '#1e293b',
    biscoitoTopBaseColor: '#1e293b',
    biscoitoVisible: true,
    biscoitoShape: 'round',
    biscoitoSides: 8,
    biscoitoLateralModel: 'reto',
    biscoitoProtrudeRatio: 0.65,
    cestoEnabled: true,
    cestoShape: 'round',
    cestoSides: 8,
    cestoPontaCm: 8,
    cestoTopDiametroCm: 42,
    cestoBottomDiametroCm: 28,
    cestoAlturaCm: 38,
    cestoGapCm: 22,
    cestoRepeats: 8,
    cestoBaseColor: '#0f172a',
    cestoStrokes: [],
    cestoFills: [],
  };
}

export function createInitialGaiolaPratoState(tipo: GaiolaPratoTipo = 'prato'): GaiolaPratoState {
  return {
    version: 1,
    tipo,
    sides: tipo === 'biscoito' ? 32 : 6,
    baseColor: '#ffffff',
    strokeColor: tipo === 'biscoito' ? '#ffffff' : '#111827',
    strokeWidth: 3,
    vectorOnly: false,
    showStructuralGrid: true,
    bainhaCm: 1.0,
    pratoDiametroCm: 60,
    pratoBordaRatio: 0.22,
    pratoAlturaCm: 3.5,
    gaiolaLarguraCm: 50,
    gaiolaAlturaCm: 40,
    gaiolaDivisoes: 5,
    chapeuAlturaCm: 22,
    pratoStrokes: [],
    pratoFills: [],
    sideStrokes: [],
    sideFills: [],
    hatStrokes: [],
    hatFills: [],
    biscoitoConfig: tipo === 'biscoito' ? createDefaultBiscoitoConfig() : undefined,
  };
}

export function polygonVerticesNormalized(sides: number, radius: number): Array<[number, number]> {
  const n = Math.max(3, Math.round(sides));
  const verts: Array<[number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    // theta = 0 no topo/frente para alinhar 1:1 com CylinderGeometry / ConeGeometry do Three.js
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    verts.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  return verts;
}

function rotatePoint(pt: [number, number], rad: number): [number, number] {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [pt[0] * c - pt[1] * s, pt[0] * s + pt[1] * c];
}

function mirrorPointAlongSector(pt: [number, number], sides: number): [number, number] {
  // Espelha sobre o eixo do primeiro setor (angulo = -pi/2 + pi/sides)
  const sectorAxis = -Math.PI / 2 + Math.PI / Math.max(3, sides);
  const dx = pt[0];
  const dy = pt[1];
  const ax = Math.cos(sectorAxis);
  const ay = Math.sin(sectorAxis);
  const dot = dx * ax + dy * ay;
  return [2 * dot * ax - dx, 2 * dot * ay - dy];
}

export function expandPolarPointsList(
  points: Array<[number, number]>,
  sides: number,
  radialSymmetry?: boolean,
  mirrorSector?: boolean
): Array<Array<[number, number]>> {
  const n = radialSymmetry ? (sides >= 24 ? 12 : Math.max(3, Math.round(sides))) : 1;
  const batches: Array<Array<[number, number]>> = [];
  for (let i = 0; i < n; i += 1) {
    const angle = (i / n) * Math.PI * 2;
    batches.push(points.map((p) => rotatePoint(p, angle)));
    if (mirrorSector) {
      const mirrored = points.map((p) => mirrorPointAlongSector(p, n));
      batches.push(mirrored.map((p) => rotatePoint(p, angle)));
    }
  }
  return batches;
}

export function expandSquareStrokePoints(
  points: Array<[number, number]>,
  mirrorH?: boolean,
  mirrorV?: boolean
): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [points];
  if (mirrorH) out.push(points.map(([u, v]) => [1 - u, v]));
  if (mirrorV) out.push(points.map(([u, v]) => [u, 1 - v]));
  if (mirrorH && mirrorV) out.push(points.map(([u, v]) => [1 - u, 1 - v]));
  return out;
}

/** Pontos de encaixe (snap) em coordenada polar [-1..1] para Prato e Chapéu. */
export function buildPolarSnapPoints(sides: number, innerRatio: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [[0, 0]];
  const stepCount = sides >= 24 ? 12 : Math.max(3, Math.round(sides));
  const rings = Array.from(new Set([0.28, Math.max(0.35, Math.min(0.92, innerRatio)), 0.89, 1.0]));

  for (const r of rings) {
    const verts = polygonVerticesNormalized(stepCount, r);
    for (let i = 0; i < verts.length; i += 1) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      pts.push(a);
      // Ponto medio da aresta (fundamental para desenhos geometricos simetricos no setor!)
      pts.push([(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]);
      // Quartis na aresta externa e interna para desenhos detalhados
      pts.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      pts.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
  }
  return pts;
}

/** Pontos de encaixe (snap) para o quadrado [0..1]x[0..1] do Lado da Gaiola. */
export function buildSideSnapPoints(divisions: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const uSteps = [0, 0.25, 0.5, 0.75, 1];
  const div = Math.max(1, Math.min(12, Math.round(divisions)));
  const vSet = new Set<number>([0, 0.25, 0.5, 0.75, 1]);
  for (let r = 0; r <= div; r += 1) {
    vSet.add(Number((r / div).toFixed(4)));
  }
  for (const u of uSteps) {
    for (const v of vSet) {
      pts.push([u, v]);
    }
  }
  return pts;
}

/** Converte um arco quadratico de 3 pontos (A -> B via C) em polilinha suave. */
export function sampleQuadraticCurve(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  steps = 20
): Array<[number, number]> {
  const ctrl: [number, number] = [2 * c[0] - 0.5 * (a[0] + b[0]), 2 * c[1] - 0.5 * (a[1] + b[1])];
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const omt = 1 - t;
    out.push([
      omt * omt * a[0] + 2 * omt * t * ctrl[0] + t * t * b[0],
      omt * omt * a[1] + 2 * omt * t * ctrl[1] + t * t * b[1],
    ]);
  }
  return out;
}

export function sampleCirclePoints(center: [number, number], radius: number, steps = 36): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const ang = (i / steps) * Math.PI * 2;
    out.push([center[0] + Math.cos(ang) * radius, center[1] + Math.sin(ang) * radius]);
  }
  return out;
}

export function sampleHalfCirclePoints(
  a: [number, number],
  b: [number, number],
  flip = false,
  steps = 24
): Array<[number, number]> {
  const mx = (a[0] + b[0]) * 0.5;
  const my = (a[1] + b[1]) * 0.5;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const r = Math.hypot(dx, dy) * 0.5;
  const baseAng = Math.atan2(dy, dx);
  const dir = flip ? -1 : 1;
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const ang = baseAng + Math.PI - dir * t * Math.PI;
    out.push([mx + Math.cos(ang) * r, my + Math.sin(ang) * r]);
  }
  return out;
}

/** Testa se um ponto normalizado esta dentro do limite da superficie (poligono/circulo ou [0..1]). */
export function isPointInsideSurface(
  pt: [number, number],
  surface: EditorSurface,
  sides: number
): boolean {
  if (isSquareSurface(surface)) {
    return pt[0] >= 0 && pt[0] <= 1 && pt[1] >= 0 && pt[1] <= 1;
  }
  if (sides >= 24) {
    return Math.hypot(pt[0], pt[1]) <= 1.001;
  }
  const verts = polygonVerticesNormalized(sides, 1.002);
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const [xi, yi] = verts[i];
    const [xj, yj] = verts[j];
    const intersect =
      yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function clampPointToSurface(
  pt: [number, number],
  surface: EditorSurface,
  sides: number
): [number, number] {
  if (isSquareSurface(surface)) {
    return [Math.max(0, Math.min(1, pt[0])), Math.max(0, Math.min(1, pt[1]))];
  }
  if (isPointInsideSurface(pt, surface, sides)) {
    return pt;
  }
  // Projeta radialmente de volta para dentro da borda do poligono/circulo
  const ang = Math.atan2(pt[1], pt[0]);
  if (sides >= 24) {
    return [Math.cos(ang) * 0.995, Math.sin(ang) * 0.995];
  }
  const verts = polygonVerticesNormalized(sides, 0.995);
  for (let i = 0; i < verts.length; i += 1) {
    const [x3, y3] = verts[i];
    const [x4, y4] = verts[(i + 1) % verts.length];
    const x1 = 0;
    const y1 = 0;
    const [x2, y2] = pt;
    const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(denom) < 1e-9) continue;
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
    const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
    if (t > 0 && u >= -1e-4 && u <= 1 + 1e-4) {
      const clampedT = Math.min(0.995, t);
      return [clampedT * x2, clampedT * y2];
    }
  }
  const r = Math.hypot(pt[0], pt[1]) || 1;
  return [(pt[0] / r) * 0.85, (pt[1] / r) * 0.85];
}

export function strokeToPolylines(
  stroke: GaiolaPratoStroke,
  surface: EditorSurface,
  sides: number
): Array<Array<[number, number]>> {
  let basePts: Array<[number, number]> = [];
  if (stroke.tool === 'line' && stroke.points.length >= 2) {
    basePts = [stroke.points[0], stroke.points[1]];
  } else if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    const [x0, y0] = stroke.points[0];
    const [x1, y1] = stroke.points[1];
    basePts = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ];
  } else if (stroke.tool === 'curve' && stroke.points.length >= 3) {
    basePts = sampleQuadraticCurve(stroke.points[0], stroke.points[1], stroke.points[2]);
  } else if (stroke.tool === 'circle' && stroke.points.length >= 2) {
    const c = stroke.points[0];
    const r = stroke.radius ?? Math.hypot(stroke.points[1][0] - c[0], stroke.points[1][1] - c[1]);
    basePts = sampleCirclePoints(c, Math.max(0.02, r));
  } else if (stroke.tool === 'half_circle' && stroke.points.length >= 2) {
    basePts = sampleHalfCirclePoints(stroke.points[0], stroke.points[1], stroke.flip);
  } else if (stroke.tool === 'dot' && stroke.points.length >= 1) {
    basePts = sampleCirclePoints(stroke.points[0], stroke.radius ?? 0.09, 20);
  } else if (stroke.tool === 'freehand' && stroke.points.length >= 2) {
    basePts = stroke.points;
  }
  if (basePts.length < 2) return [];

  if (isSquareSurface(surface)) {
    return expandSquareStrokePoints(basePts, stroke.mirrorH, stroke.mirrorV);
  }
  return expandPolarPointsList(basePts, sides, stroke.radialSymmetry, stroke.mirrorSector);
}

export type PolarPresetId =
  | 'hex_estrela'
  | 'hex_anéis'
  | 'leque_raios'
  | 'flor'
  | 'estrela_dupla'
  | 'mandala_losango'
  | 'catavento'
  | 'cubo_radial'
  | 'sol_raios'
  | 'cruz_malta'
  | 'coracao_radial'
  | 'meia_lua_radial'
  | 'onda_borda'
  | 'biscoito_borda'
  | 'estrela_aguda_pontilhada';

export const POLAR_PRESET_ITEMS: Array<{ id: PolarPresetId; label: string }> = [
  { id: 'hex_estrela', label: 'Estrela Pontas' },
  { id: 'estrela_dupla', label: 'Estrela Dupla' },
  { id: 'estrela_aguda_pontilhada', label: 'Estrela Pontilhada' },
  { id: 'mandala_losango', label: 'Losangos em Volta' },
  { id: 'catavento', label: 'Catavento / Hélices' },
  { id: 'cubo_radial', label: 'Cubo 3D Radial' },
  { id: 'sol_raios', label: 'Sol / Raios 2×' },
  { id: 'cruz_malta', label: 'Cruz & Diamante' },
  { id: 'hex_anéis', label: 'Anéis e Raios' },
  { id: 'leque_raios', label: 'Leque Radial' },
  { id: 'flor', label: 'Flor / Arcos' },
  { id: 'onda_borda', label: 'Ondas na Borda' },
  { id: 'biscoito_borda', label: 'Borda Zigue-zague' },
  { id: 'coracao_radial', label: 'Corações em Volta' },
  { id: 'meia_lua_radial', label: 'Meias-Luas' },
];

export type SquarePresetId =
  | 'x_duplo'
  | 'w_zig'
  | 'losango'
  | 'tacos_zig'
  | 'pontas_agudas'
  | 'pontilhado_zig'
  | 'pontas_pontilhadas'
  | 'circulo_centro'
  | 'balao_cube3d'
  | 'balao_weave3d'
  | 'balao_steps3d'
  | 'balao_wave_rhombus'
  | 'balao_cross_star'
  | 'balao_star'
  | 'balao_prism'
  | 'balao_diagonal'
  | 'balao_chevron'
  | 'balao_wave_curve'
  | 'balao_crescent_moon'
  | 'balao_heart'
  | 'balao_half_circle';

export const SQUARE_PRESET_ITEMS: Array<{ id: SquarePresetId; label: string }> = [
  { id: 'pontas_agudas', label: 'Pontas Agudas' },
  { id: 'pontilhado_zig', label: 'Pontilhado Zig-Zag' },
  { id: 'pontas_pontilhadas', label: 'Pontas + Pontilhado' },
  { id: 'w_zig', label: 'W / Ponta' },
  { id: 'x_duplo', label: 'X + Losango' },
  { id: 'losango', label: 'Losango Duplo' },
  { id: 'tacos_zig', label: 'Zigue-zague' },
  { id: 'circulo_centro', label: 'Círculo Centro' },
  { id: 'balao_cube3d', label: 'Cubo 3D' },
  { id: 'balao_weave3d', label: 'Trançado 3D' },
  { id: 'balao_steps3d', label: 'Escada 3D' },
  { id: 'balao_wave_rhombus', label: 'Onda Losango' },
  { id: 'balao_cross_star', label: 'Estrela Cruz' },
  { id: 'balao_star', label: 'Estrela Cheia' },
  { id: 'balao_prism', label: 'Pirâmide' },
  { id: 'balao_chevron', label: 'Chevron 2×2' },
  { id: 'balao_diagonal', label: 'Diagonal' },
  { id: 'balao_wave_curve', label: 'Onda Curva' },
  { id: 'balao_half_circle', label: 'Meio Círculo' },
  { id: 'balao_crescent_moon', label: 'Lua Crescente' },
  { id: 'balao_heart', label: 'Coração' },
];

function segmentsToStrokes(
  segs: Array<{ u0: number; v0: number; u1: number; v1: number }>,
  mapPoint: (u: number, v: number) => [number, number],
  prefix: string,
  color: string,
  width: number,
  extra?: Partial<GaiolaPratoStroke>
): GaiolaPratoStroke[] {
  // Encadeia segmentos contíguos em polilinhas únicas para manter traços limpos
  const chains: Array<Array<[number, number]>> = [];
  for (const s of segs) {
    const a = mapPoint(s.u0, s.v0);
    const b = mapPoint(s.u1, s.v1);
    const lastChain = chains[chains.length - 1];
    const lastPt = lastChain?.[lastChain.length - 1];
    if (lastChain && lastPt && Math.hypot(lastPt[0] - a[0], lastPt[1] - a[1]) < 1e-4) {
      lastChain.push(b);
    } else {
      chains.push([a, b]);
    }
  }
  const stamp = Date.now();
  return chains.map((pts, idx) => ({
    id: `${prefix}_${idx}_${stamp}`,
    tool: pts.length > 2 ? 'freehand' : 'line',
    points: pts,
    color,
    width,
    ...extra,
  }));
}

/** Carimbos prontos em coordenadas normalizadas para agilizar criacao. */
export function buildPratoPresetStrokes(
  preset: PolarPresetId,
  sides: number,
  innerRatio: number,
  color: string,
  width: number
): GaiolaPratoStroke[] {
  const n = sides >= 24 ? 12 : Math.max(3, Math.round(sides));
  const vertsOuter = polygonVerticesNormalized(n, 0.98);
  const vertsInner = polygonVerticesNormalized(n, innerRatio);
  const vertsMidRing = polygonVerticesNormalized(n, (innerRatio + 0.98) * 0.5);
  const nextIdx = 1 % n;
  const midOuter: [number, number] = [
    (vertsOuter[0][0] + vertsOuter[nextIdx][0]) * 0.5,
    (vertsOuter[0][1] + vertsOuter[nextIdx][1]) * 0.5,
  ];
  const midInner: [number, number] = [
    (vertsInner[0][0] + vertsInner[nextIdx][0]) * 0.5,
    (vertsInner[0][1] + vertsInner[nextIdx][1]) * 0.5,
  ];
  const midRingEdge: [number, number] = [
    (vertsMidRing[0][0] + vertsMidRing[nextIdx][0]) * 0.5,
    (vertsMidRing[0][1] + vertsMidRing[nextIdx][1]) * 0.5,
  ];

  const make = (id: string, tool: GaiolaPratoStroke['tool'], points: Array<[number, number]>, extra?: Partial<GaiolaPratoStroke>): GaiolaPratoStroke => ({
    id: `${preset}_${id}_${Date.now()}`,
    tool,
    points,
    color,
    width,
    radialSymmetry: true,
    ...extra,
  });

  if (preset === 'hex_estrela') {
    return [
      make('s1', 'line', [vertsInner[0], [0, 0]]),
      make('s2', 'line', [vertsInner[0], midOuter]),
      make('s3', 'line', [midOuter, vertsInner[nextIdx]]),
      make('s4', 'line', [[vertsInner[0][0] * 0.5, vertsInner[0][1] * 0.5], midInner]),
      make('s5', 'line', [midInner, [vertsInner[nextIdx][0] * 0.5, vertsInner[nextIdx][1] * 0.5]]),
    ];
  }
  if (preset === 'hex_anéis') {
    const vertsMid = polygonVerticesNormalized(n, innerRatio * 0.55);
    return [
      make('a1', 'line', [vertsMid[0], vertsMid[nextIdx]]),
      make('a2', 'line', [vertsMid[0], vertsInner[0]]),
      make('a3', 'line', [vertsInner[0], vertsOuter[0]]),
      make('a4', 'line', [midInner, midOuter]),
    ];
  }
  if (preset === 'flor') {
    return [
      make('f1', 'curve', [vertsInner[0], vertsInner[nextIdx], [0, 0]]),
      make('f2', 'curve', [vertsOuter[0], vertsOuter[nextIdx], midInner]),
      make('f3', 'dot', [midOuter], { radius: 0.055 }),
    ];
  }
  if (preset === 'estrela_dupla') {
    const tipMid = polygonVerticesNormalized(n, Math.min(0.95, innerRatio * 0.65));
    return [
      make('ed1', 'line', [vertsInner[0], midOuter]),
      make('ed2', 'line', [midOuter, vertsInner[nextIdx]]),
      make('ed3', 'line', [midInner, vertsOuter[0]]),
      make('ed4', 'line', [midInner, vertsOuter[nextIdx]]),
      make('ed5', 'line', [tipMid[0], midInner]),
      make('ed6', 'line', [midInner, tipMid[nextIdx]]),
    ];
  }
  if (preset === 'mandala_losango') {
    return [
      make('ml1', 'line', [midInner, vertsMidRing[0]]),
      make('ml2', 'line', [vertsMidRing[0], midOuter]),
      make('ml3', 'line', [midOuter, vertsMidRing[nextIdx]]),
      make('ml4', 'line', [vertsMidRing[nextIdx], midInner]),
      make('ml5', 'line', [vertsInner[0], vertsOuter[0]]),
    ];
  }
  if (preset === 'catavento') {
    return [
      make('cv1', 'line', [vertsInner[0], vertsOuter[nextIdx]]),
      make('cv2', 'line', [midInner, midOuter]),
      make('cv3', 'line', [vertsInner[0], midOuter]),
      make('cv4', 'line', [vertsInner[0], [0, 0]]),
    ];
  }
  if (preset === 'cubo_radial') {
    return [
      make('cr1', 'line', [midInner, midRingEdge]),
      make('cr2', 'line', [vertsMidRing[0], midRingEdge]),
      make('cr3', 'line', [midRingEdge, vertsMidRing[nextIdx]]),
      make('cr4', 'line', [vertsInner[0], midOuter]),
      make('cr5', 'line', [midOuter, vertsInner[nextIdx]]),
      make('cr6', 'line', [vertsInner[0], vertsOuter[0]]),
    ];
  }
  if (preset === 'sol_raios') {
    const q1: [number, number] = [vertsOuter[0][0] * 0.75 + vertsOuter[nextIdx][0] * 0.25, vertsOuter[0][1] * 0.75 + vertsOuter[nextIdx][1] * 0.25];
    const q3: [number, number] = [vertsOuter[0][0] * 0.25 + vertsOuter[nextIdx][0] * 0.75, vertsOuter[0][1] * 0.25 + vertsOuter[nextIdx][1] * 0.75];
    return [
      make('sr1', 'line', [vertsInner[0], vertsOuter[0]]),
      make('sr2', 'line', [vertsInner[0], q1]),
      make('sr3', 'line', [q1, midInner]),
      make('sr4', 'line', [midInner, midOuter]),
      make('sr5', 'line', [midInner, q3]),
      make('sr6', 'line', [q3, vertsInner[nextIdx]]),
      make('sr7', 'line', [vertsMidRing[0], vertsMidRing[nextIdx]]),
    ];
  }
  if (preset === 'cruz_malta') {
    return [
      make('cm1', 'line', [midInner, vertsOuter[0]]),
      make('cm2', 'line', [midInner, vertsOuter[nextIdx]]),
      make('cm3', 'line', [vertsInner[0], midRingEdge]),
      make('cm4', 'line', [midRingEdge, vertsInner[nextIdx]]),
      make('cm5', 'line', [vertsOuter[0], vertsOuter[nextIdx]]),
    ];
  }
  if (preset === 'onda_borda') {
    return [
      make('ob1', 'curve', [vertsMidRing[0], vertsMidRing[nextIdx], midOuter]),
      make('ob2', 'curve', [vertsInner[0], vertsInner[nextIdx], midRingEdge]),
      make('ob3', 'line', [vertsInner[0], vertsOuter[0]]),
    ];
  }
  if (preset === 'biscoito_borda') {
    const q1Out: [number, number] = [vertsOuter[0][0] * 0.75 + vertsOuter[nextIdx][0] * 0.25, vertsOuter[0][1] * 0.75 + vertsOuter[nextIdx][1] * 0.25];
    const q3Out: [number, number] = [vertsOuter[0][0] * 0.25 + vertsOuter[nextIdx][0] * 0.75, vertsOuter[0][1] * 0.25 + vertsOuter[nextIdx][1] * 0.75];
    return [
      make('bb1', 'line', [vertsMidRing[0], q1Out]),
      make('bb2', 'line', [q1Out, midRingEdge]),
      make('bb3', 'line', [midRingEdge, q3Out]),
      make('bb4', 'line', [q3Out, vertsMidRing[nextIdx]]),
      make('bb5', 'line', [vertsMidRing[0], vertsMidRing[nextIdx]]),
    ];
  }
  if (preset === 'coracao_radial' || preset === 'meia_lua_radial') {
    const pat: TacoPatternId = preset === 'coracao_radial' ? 'heart' : 'crescent_moon';
    const segs = getPresetNormalizedSegments(pat, 0, 0);
    return segmentsToStrokes(
      segs,
      (u, v) => {
        const r = Math.max(0.2, innerRatio) + (0.95 - Math.max(0.2, innerRatio)) * v;
        const ang = -Math.PI / 2 + u * ((Math.PI * 2) / n);
        return [Math.cos(ang) * r, Math.sin(ang) * r];
      },
      preset,
      color,
      width,
      { radialSymmetry: true }
    );
  }
  if (preset === 'estrela_aguda_pontilhada') {
    return [
      make('ep1', 'line', [vertsInner[0], midOuter], { lineStyle: 'dashed' }),
      make('ep2', 'line', [midOuter, vertsInner[nextIdx]], { lineStyle: 'dashed' }),
      make('ep3', 'line', [vertsInner[0], midRingEdge]),
      make('ep4', 'line', [midRingEdge, vertsInner[nextIdx]]),
      make('ep5', 'dot', [midOuter], { radius: 0.045 }),
    ];
  }
  // leque_raios
  return [
    make('l1', 'line', [[0, 0], vertsOuter[0]]),
    make('l2', 'line', [[0, 0], midOuter]),
    make('l3', 'line', [vertsInner[0], midOuter]),
    make('l4', 'line', [midOuter, vertsInner[nextIdx]]),
  ];
}

const BALAO_SQUARE_PATTERN_MAP: Partial<Record<SquarePresetId, TacoPatternId>> = {
  balao_cube3d: 'cube3d',
  balao_weave3d: 'weave3d',
  balao_steps3d: 'steps3d',
  balao_wave_rhombus: 'wave_rhombus',
  balao_cross_star: 'cross_star',
  balao_star: 'star',
  balao_prism: 'prism',
  balao_diagonal: 'diagonal',
  balao_wave_curve: 'wave_curve',
  balao_crescent_moon: 'crescent_moon',
  balao_heart: 'heart',
  balao_half_circle: 'half_circle',
};

export function buildSidePresetStrokes(
  preset: SquarePresetId,
  color: string,
  width: number
): GaiolaPratoStroke[] {
  const make = (id: string, tool: GaiolaPratoStroke['tool'], points: Array<[number, number]>, extra?: Partial<GaiolaPratoStroke>): GaiolaPratoStroke => ({
    id: `${preset}_${id}_${Date.now()}`,
    tool,
    points,
    color,
    width,
    ...extra,
  });

  if (preset === 'pontas_agudas') {
    return [
      make('pa1', 'line', [[0, 0.72], [0.5, 1]]),
      make('pa2', 'line', [[0.5, 1], [1, 0.72]]),
      make('pa3', 'line', [[0, 0.45], [0.5, 0.72]]),
      make('pa4', 'line', [[0.5, 0.72], [1, 0.45]]),
      make('pa5', 'line', [[0.5, 0], [0.5, 1]]),
      make('pa6', 'line', [[0, 0.2], [0.5, 0.45]]),
      make('pa7', 'line', [[0.5, 0.45], [1, 0.2]]),
    ];
  }
  if (preset === 'pontilhado_zig') {
    return [
      make('pz1', 'line', [[0, 0], [0.5, 0.25]], { lineStyle: 'dashed' }),
      make('pz2', 'line', [[0.5, 0.25], [1, 0]], { lineStyle: 'dashed' }),
      make('pz3', 'line', [[0, 0.35], [0.5, 0.6]], { lineStyle: 'dashed' }),
      make('pz4', 'line', [[0.5, 0.6], [1, 0.35]], { lineStyle: 'dashed' }),
      make('pz5', 'line', [[0, 0.7], [0.5, 0.95]], { lineStyle: 'dashed' }),
      make('pz6', 'line', [[0.5, 0.95], [1, 0.7]], { lineStyle: 'dashed' }),
      make('pz7', 'line', [[0.5, 0], [0.5, 1]], { lineStyle: 'dotted' }),
    ];
  }
  if (preset === 'pontas_pontilhadas') {
    return [
      make('pp1', 'line', [[0, 0.75], [0.5, 1]]),
      make('pp2', 'line', [[0.5, 1], [1, 0.75]]),
      make('pp3', 'line', [[0.25, 0.5], [0.5, 0.86]], { lineStyle: 'dashed' }),
      make('pp4', 'line', [[0.5, 0.86], [0.75, 0.5]], { lineStyle: 'dashed' }),
      make('pp5', 'line', [[0.25, 0.5], [0.5, 0.14]], { lineStyle: 'dashed' }),
      make('pp6', 'line', [[0.5, 0.14], [0.75, 0.5]], { lineStyle: 'dashed' }),
      make('pp7', 'dot', [[0.5, 0.5]], { radius: 0.06 }),
    ];
  }
  if (preset === 'x_duplo') {
    return [
      make('x1', 'line', [[0, 0], [1, 1]]),
      make('x2', 'line', [[1, 0], [0, 1]]),
      make('x3', 'line', [[0.5, 0], [1, 0.5]]),
      make('x4', 'line', [[1, 0.5], [0.5, 1]]),
      make('x5', 'line', [[0.5, 1], [0, 0.5]]),
      make('x6', 'line', [[0, 0.5], [0.5, 0]]),
    ];
  }
  if (preset === 'losango') {
    return [
      make('d1', 'line', [[0.5, 0], [1, 0.5]]),
      make('d2', 'line', [[1, 0.5], [0.5, 1]]),
      make('d3', 'line', [[0.5, 1], [0, 0.5]]),
      make('d4', 'line', [[0, 0.5], [0.5, 0]]),
      make('d5', 'line', [[0.5, 0.25], [0.75, 0.5]]),
      make('d6', 'line', [[0.75, 0.5], [0.5, 0.75]]),
      make('d7', 'line', [[0.5, 0.75], [0.25, 0.5]]),
      make('d8', 'line', [[0.25, 0.5], [0.5, 0.25]]),
    ];
  }
  if (preset === 'tacos_zig') {
    return [
      make('z1', 'line', [[0, 0], [0.5, 0.25]]),
      make('z2', 'line', [[0.5, 0.25], [1, 0]]),
      make('z3', 'line', [[0, 0.5], [0.5, 0.75]]),
      make('z4', 'line', [[0.5, 0.75], [1, 0.5]]),
      make('z5', 'line', [[0.5, 0], [0.5, 1]]),
    ];
  }
  if (preset === 'w_zig') {
    return [
      make('w1', 'line', [[0, 1], [0.25, 0.25]]),
      make('w2', 'line', [[0.25, 0.25], [0.5, 0.75]]),
      make('w3', 'line', [[0.5, 0.75], [0.75, 0.25]]),
      make('w4', 'line', [[0.75, 0.25], [1, 1]]),
      make('w5', 'line', [[0, 0.75], [0.25, 0]]),
      make('w6', 'line', [[0.25, 0], [0.5, 0.5]]),
      make('w7', 'line', [[0.5, 0.5], [0.75, 0]]),
      make('w8', 'line', [[0.75, 0], [1, 0.75]]),
    ];
  }
  if (preset === 'balao_chevron') {
    const out: GaiolaPratoStroke[] = [];
    for (let r = 0; r < 2; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        const segs = getPresetNormalizedSegments('chevron', r, c);
        out.push(
          ...segmentsToStrokes(
            segs,
            (u, v) => [(c + u) * 0.5, (r + v) * 0.5],
            `${preset}_${r}_${c}`,
            color,
            width
          )
        );
      }
    }
    return out;
  }
  const balaoPat = BALAO_SQUARE_PATTERN_MAP[preset];
  if (balaoPat) {
    const segs = getPresetNormalizedSegments(balaoPat, 0, 0);
    return segmentsToStrokes(segs, (u, v) => [u, v], preset, color, width);
  }
  // circulo_centro
  return [
    make('c1', 'circle', [[0.5, 0.5], [0.85, 0.5]], { radius: 0.35 }),
    make('c2', 'circle', [[0.5, 0.5], [0.68, 0.5]], { radius: 0.18 }),
    make('c3', 'line', [[0, 0], [1, 1]]),
    make('c4', 'line', [[1, 0], [0, 1]]),
  ];
}

export interface ColoredModelItem<T extends string = string> {
  id: T;
  label: string;
  palette: [string, string, string];
}

export type ColoredPolarModelId =
  | 'brasil_estrela'
  | 'fogo_mandala'
  | 'ouro_real'
  | 'royal_ciano'
  | 'arco_iris'
  | 'roxo_neon'
  | 'catavento_pop'
  | 'coracoes_festa'
  | 'pin_moinho_polar'
  | 'pin_estrela_rubi_polar'
  | 'pin_escamas_fogo_polar'
  | 'pin_azul_royal_polar'
  | 'pin_cubos_tricolor_polar'
  | 'pin_vitral_polar'
  | 'pin_ondas_rubro_polar'
  | 'pin_caleidoscopio_polar';

export const COLORED_POLAR_MODELS: ColoredModelItem<ColoredPolarModelId>[] = [
  { id: 'brasil_estrela', label: 'Estrela Brasil', palette: ['#16a34a', '#facc15', '#1d4ed8'] },
  { id: 'fogo_mandala', label: 'Fogo Imperial', palette: ['#ef4444', '#f97316', '#facc15'] },
  { id: 'ouro_real', label: 'Preto & Ouro', palette: ['#111827', '#facc15', '#f8fafc'] },
  { id: 'royal_ciano', label: 'Royal & Ciano', palette: ['#1d4ed8', '#06b6d4', '#f8fafc'] },
  { id: 'arco_iris', label: 'Arco-Íris Festa', palette: ['#ef4444', '#facc15', '#22c55e'] },
  { id: 'roxo_neon', label: 'Roxo Neon & Pink', palette: ['#9333ea', '#ec4899', '#38bdf8'] },
  { id: 'catavento_pop', label: 'Catavento Tricolor', palette: ['#ef4444', '#facc15', '#2563eb'] },
  { id: 'coracoes_festa', label: 'Corações Rosa & Ouro', palette: ['#ec4899', '#facc15', '#1e1b4b'] },
  { id: 'pin_moinho_polar', label: 'Moinho Rubro-Ouro', palette: ['#ef4444', '#facc15', '#0f172a'] },
  { id: 'pin_estrela_rubi_polar', label: 'Estrela Rubi 3D', palette: ['#dc2626', '#7f1d1d', '#0f172a'] },
  { id: 'pin_escamas_fogo_polar', label: 'Escamas Fogo', palette: ['#b91c1c', '#f97316', '#facc15'] },
  { id: 'pin_azul_royal_polar', label: 'Trançado Azul Real', palette: ['#1e3a8a', '#3b82f6', '#e0e7ff'] },
  { id: 'pin_cubos_tricolor_polar', label: 'Cubos Preto & Ouro', palette: ['#0f172a', '#ef4444', '#facc15'] },
  { id: 'pin_vitral_polar', label: 'Vitral Arco-Íris', palette: ['#ef4444', '#84cc16', '#3b82f6'] },
  { id: 'pin_ondas_rubro_polar', label: 'Ondas Rubro-Negro', palette: ['#dc2626', '#ffffff', '#0f172a'] },
  { id: 'pin_caleidoscopio_polar', label: 'Caleidoscópio Pop', palette: ['#22c55e', '#ef4444', '#facc15'] },
];

export type ColoredSquareModelId =
  | 'cubo_ouro_azul'
  | 'w_ponta_fogo'
  | 'x_losango_brasil'
  | 'trancado_neon'
  | 'losango_tricolor'
  | 'escada_3d_gold'
  | 'estrela_cruz_pop'
  | 'coracao_pop'
  | 'pin_moinho_fogo'
  | 'pin_estrela_rubi'
  | 'pin_catavento_ouro'
  | 'pin_espiral_roxo'
  | 'pin_escamas_fogo'
  | 'pin_trancado_azul'
  | 'pin_tijolos_3d'
  | 'pin_cubos_tricolor'
  | 'pin_labirinto_y'
  | 'pin_vitral_cores'
  | 'pin_quadrados_verde'
  | 'pin_grade_tecida'
  | 'pin_caleidoscopio'
  | 'pin_ondas_rubro'
  | 'pin_bomba_pop';

export const COLORED_SQUARE_MODELS: ColoredModelItem<ColoredSquareModelId>[] = [
  { id: 'cubo_ouro_azul', label: 'Cubo 3D Ouro & Azul', palette: ['#facc15', '#2563eb', '#06b6d4'] },
  { id: 'w_ponta_fogo', label: 'W / Ponta Fogo', palette: ['#ef4444', '#f97316', '#facc15'] },
  { id: 'x_losango_brasil', label: 'X + Losango Brasil', palette: ['#16a34a', '#facc15', '#1d4ed8'] },
  { id: 'trancado_neon', label: 'Trançado 3D Neon', palette: ['#9333ea', '#ec4899', '#38bdf8'] },
  { id: 'losango_tricolor', label: 'Losango Tricolor', palette: ['#ef4444', '#facc15', '#2563eb'] },
  { id: 'escada_3d_gold', label: 'Escada 3D Ouro', palette: ['#d4af37', '#2563eb', '#f8fafc'] },
  { id: 'estrela_cruz_pop', label: 'Estrela Cruz Pop', palette: ['#ec4899', '#facc15', '#06b6d4'] },
  { id: 'coracao_pop', label: 'Coração Pop', palette: ['#ec4899', '#facc15', '#1e1b4b'] },
  { id: 'pin_moinho_fogo', label: 'Moinho Rubro-Ouro', palette: ['#ef4444', '#facc15', '#0f172a'] },
  { id: 'pin_estrela_rubi', label: 'Estrela 4 Pontas Rubi', palette: ['#dc2626', '#7f1d1d', '#0f172a'] },
  { id: 'pin_catavento_ouro', label: 'Catavento Ouro & Preto', palette: ['#facc15', '#0f172a', '#eab308'] },
  { id: 'pin_espiral_roxo', label: 'Espiral Roxo & Ouro', palette: ['#7e22ce', '#facc15', '#0f172a'] },
  { id: 'pin_escamas_fogo', label: 'Escamas Chevron Fogo', palette: ['#b91c1c', '#f97316', '#f59e0b'] },
  { id: 'pin_trancado_azul', label: 'Trançado Azul Real', palette: ['#1e3a8a', '#2563eb', '#dbeafe'] },
  { id: 'pin_tijolos_3d', label: 'Tijolos 3D Pink & Laranja', palette: ['#f43f5e', '#f97316', '#0f172a'] },
  { id: 'pin_cubos_tricolor', label: 'Cubos 3D Preto & Ouro', palette: ['#0f172a', '#ef4444', '#facc15'] },
  { id: 'pin_labirinto_y', label: 'Labirinto Y Pop', palette: ['#ec4899', '#2563eb', '#facc15'] },
  { id: 'pin_vitral_cores', label: 'Vitral X Arco-Íris', palette: ['#ef4444', '#84cc16', '#2563eb'] },
  { id: 'pin_quadrados_verde', label: 'Quadrados Verde & Azul', palette: ['#15803d', '#84cc16', '#06b6d4'] },
  { id: 'pin_grade_tecida', label: 'Grade Tecida Arco-Íris', palette: ['#ef4444', '#22c55e', '#3b82f6'] },
  { id: 'pin_caleidoscopio', label: 'Caleidoscópio Festa', palette: ['#22c55e', '#ef4444', '#06b6d4'] },
  { id: 'pin_ondas_rubro', label: 'Ondas Rubro-Negro', palette: ['#dc2626', '#ffffff', '#0f172a'] },
  { id: 'pin_bomba_pop', label: 'Bomba Pavio Pop', palette: ['#1e293b', '#f97316', '#facc15'] },
];

export function buildColoredPolarModel(
  modelId: ColoredPolarModelId,
  sides: number,
  innerRatio: number,
  lineWidth = 3
): { baseColor: string; strokes: GaiolaPratoStroke[]; fills: GaiolaPratoFill[] } {
  const n = sides >= 24 ? 12 : Math.max(3, Math.round(sides));
  const stamp = Date.now();
  const sectorPt = (r: number, fracAngle: number, sectorIdx = 0): [number, number] => {
    const ang = -Math.PI / 2 + (sectorIdx + fracAngle) * ((Math.PI * 2) / n);
    return [Math.cos(ang) * r, Math.sin(ang) * r];
  };
  const vertsOuter = polygonVerticesNormalized(n, 0.98);
  const vertsInner = polygonVerticesNormalized(n, innerRatio);
  const nextIdx = 1 % n;
  const rMid = (innerRatio + 0.98) * 0.5;
  const makeFill = (
    id: string,
    point: [number, number],
    color: string,
    radialSymmetry = true
  ): GaiolaPratoFill => ({
    id: `cf_${modelId}_${id}_${stamp}`,
    point,
    color,
    radialSymmetry,
  });

  // Garante fechamento radial dos setores para isolar as celulas ao pintar
  const radialSep: GaiolaPratoStroke = {
    id: `csep_${modelId}_${stamp}`,
    tool: 'line',
    points: [vertsInner[0], vertsOuter[0]],
    color: '#0f172a',
    width: lineWidth,
    radialSymmetry: true,
  };
  const coreSep: GaiolaPratoStroke = {
    id: `ccore_${modelId}_${stamp}`,
    tool: 'line',
    points: [[0, 0], vertsInner[0]],
    color: '#0f172a',
    width: lineWidth,
    radialSymmetry: true,
  };

  if (modelId === 'brasil_estrela') {
    const strokes = [
      ...buildPratoPresetStrokes('hex_estrela', sides, innerRatio, '#0f172a', lineWidth),
      radialSep,
    ];
    return {
      baseColor: '#16a34a',
      strokes,
      fills: [
        makeFill('outL', sectorPt(rMid + (0.98 - innerRatio) * 0.25, 0.18), '#facc15'),
        makeFill('outR', sectorPt(rMid + (0.98 - innerRatio) * 0.25, 0.82), '#facc15'),
        makeFill('star', sectorPt(innerRatio + (0.98 - innerRatio) * 0.42, 0.5), '#1d4ed8'),
        makeFill('inner', sectorPt(innerRatio * 0.68, 0.5), '#facc15'),
      ],
    };
  }
  if (modelId === 'fogo_mandala') {
    const strokes = buildPratoPresetStrokes('mandala_losango', sides, innerRatio, '#0f172a', lineWidth);
    return {
      baseColor: '#1e293b',
      strokes,
      fills: [
        makeFill('dia', sectorPt(rMid, 0.5), '#facc15'),
        makeFill('topL', sectorPt(0.87, 0.2), '#ef4444'),
        makeFill('topR', sectorPt(0.87, 0.8), '#ef4444'),
        makeFill('botL', sectorPt(innerRatio + (0.98 - innerRatio) * 0.2, 0.2), '#f97316'),
        makeFill('botR', sectorPt(innerRatio + (0.98 - innerRatio) * 0.2, 0.8), '#f97316'),
        makeFill('core', sectorPt(innerRatio * 0.55, 0.5), '#facc15'),
      ],
    };
  }
  if (modelId === 'ouro_real') {
    const strokes = buildPratoPresetStrokes('cubo_radial', sides, innerRatio, '#d4af37', lineWidth);
    return {
      baseColor: '#111827',
      strokes: [...strokes, coreSep],
      fills: [
        makeFill('top', sectorPt(0.85, 0.22), '#d4af37'),
        makeFill('top2', sectorPt(0.85, 0.78), '#d4af37'),
        makeFill('mid', sectorPt(rMid, 0.5), '#f8fafc'),
        makeFill('core', sectorPt(innerRatio * 0.55, 0.5), '#facc15'),
      ],
    };
  }
  if (modelId === 'royal_ciano') {
    const strokes = buildPratoPresetStrokes('sol_raios', sides, innerRatio, '#0f172a', lineWidth);
    return {
      baseColor: '#1d4ed8',
      strokes: [...strokes, coreSep],
      fills: [
        makeFill('l1', sectorPt(0.86, 0.12), '#06b6d4'),
        makeFill('r1', sectorPt(0.86, 0.88), '#06b6d4'),
        makeFill('m1', sectorPt(rMid + 0.08, 0.5), '#f8fafc'),
        makeFill('in', sectorPt(innerRatio + 0.08, 0.5), '#38bdf8'),
        makeFill('core', sectorPt(innerRatio * 0.55, 0.5), '#facc15'),
      ],
    };
  }
  if (modelId === 'arco_iris') {
    const strokes = [
      ...buildPratoPresetStrokes('leque_raios', sides, innerRatio, '#0f172a', lineWidth),
      radialSep,
    ];
    const rainbow = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#9333ea'];
    const fills: GaiolaPratoFill[] = [];
    for (let i = 0; i < n; i += 1) {
      fills.push(makeFill(`rb_o_${i}`, sectorPt(0.86, 0.2, i), rainbow[i % rainbow.length], false));
      fills.push(makeFill(`rb_m_${i}`, sectorPt(rMid, 0.5, i), rainbow[(i + 2) % rainbow.length], false));
      fills.push(makeFill(`rb_i_${i}`, sectorPt(innerRatio * 0.55, 0.5, i), rainbow[(i + 4) % rainbow.length], false));
    }
    return { baseColor: '#ffffff', strokes, fills };
  }
  if (modelId === 'roxo_neon') {
    const strokes = [
      ...buildPratoPresetStrokes('estrela_dupla', sides, innerRatio, '#0f172a', lineWidth),
      radialSep,
      coreSep,
    ];
    return {
      baseColor: '#4c1d95',
      strokes,
      fills: [
        makeFill('o', sectorPt(0.86, 0.25), '#ec4899'),
        makeFill('o2', sectorPt(0.86, 0.75), '#ec4899'),
        makeFill('c', sectorPt(rMid, 0.5), '#38bdf8'),
        makeFill('core', sectorPt(innerRatio * 0.52, 0.5), '#facc15'),
      ],
    };
  }
  if (modelId === 'catavento_pop') {
    const strokes = [
      ...buildPratoPresetStrokes('catavento', sides, innerRatio, '#0f172a', lineWidth),
      radialSep,
    ];
    const trio = ['#ef4444', '#facc15', '#2563eb'];
    const fills: GaiolaPratoFill[] = [];
    for (let i = 0; i < n; i += 1) {
      fills.push(makeFill(`cv_a_${i}`, sectorPt(0.84, 0.22, i), trio[i % 3], false));
      fills.push(makeFill(`cv_b_${i}`, sectorPt(rMid, 0.78, i), trio[(i + 1) % 3], false));
      fills.push(makeFill(`cv_c_${i}`, sectorPt(innerRatio * 0.55, 0.5, i), trio[(i + 2) % 3], false));
    }
    return { baseColor: '#ffffff', strokes, fills };
  }
  if (modelId === 'coracoes_festa') {
    const strokes = [
      ...buildPratoPresetStrokes('coracao_radial', sides, innerRatio, '#f8fafc', lineWidth),
      radialSep,
    ];
    return {
      baseColor: '#1e1b4b',
      strokes: [
        ...strokes,
        {
          id: `c_ring_${stamp}`,
          tool: 'line',
          points: [vertsInner[0], vertsInner[nextIdx]],
          color: '#facc15',
          width: lineWidth,
          radialSymmetry: true,
        },
      ],
      fills: [
        makeFill('hrt', sectorPt(innerRatio + (0.95 - innerRatio) * 0.52, 0.5), '#ec4899'),
        makeFill('rim', sectorPt(innerRatio + (0.95 - innerRatio) * 0.14, 0.12), '#facc15'),
      ],
    };
  }

  // Novos modelos inspirados nas referencias Pinterest (Prato / Chapeu / Tampo Biscoito)
  const rA = innerRatio;
  const rB = innerRatio + (0.98 - innerRatio) * 0.34;
  const rC = innerRatio + (0.98 - innerRatio) * 0.67;
  const rOut = 0.98;
  const sPoly = (id: string, pts: Array<[number, number]>, color = '#0f172a', radialSymmetry = true): GaiolaPratoStroke => ({
    id: `pp_${modelId}_${id}_${stamp}`,
    tool: 'freehand',
    points: [...pts, pts[0]],
    color,
    width: lineWidth,
    radialSymmetry,
  });

  if (modelId === 'pin_moinho_polar') {
    const strokes = [
      ...buildPratoPresetStrokes('catavento', sides, innerRatio, '#0f172a', lineWidth),
      radialSep,
      coreSep,
    ];
    return {
      baseColor: '#ffffff',
      strokes,
      fills: [
        makeFill('oL', sectorPt(rOut - 0.1, 0.2), '#ef4444'),
        makeFill('oR', sectorPt(rMid, 0.78), '#facc15'),
        makeFill('iM', sectorPt(rMid - 0.05, 0.48), '#0f172a'),
        makeFill('core', sectorPt(innerRatio * 0.55, 0.5), '#facc15'),
      ],
    };
  }
  if (modelId === 'pin_estrela_rubi_polar') {
    const midInEdge: [number, number] =
      sides >= 24
        ? sectorPt(rA, 0.5)
        : [(vertsInner[0][0] + vertsInner[nextIdx][0]) * 0.5, (vertsInner[0][1] + vertsInner[nextIdx][1]) * 0.5];
    const midOutEdge: [number, number] =
      sides >= 24
        ? sectorPt(rOut, 0.5)
        : [(vertsOuter[0][0] + vertsOuter[nextIdx][0]) * 0.5, (vertsOuter[0][1] + vertsOuter[nextIdx][1]) * 0.5];
    const pMidRingL: [number, number] = [
      (vertsInner[0][0] + vertsOuter[0][0]) * 0.5,
      (vertsInner[0][1] + vertsOuter[0][1]) * 0.5,
    ];
    const pMidRingR: [number, number] = [
      (vertsInner[nextIdx][0] + vertsOuter[nextIdx][0]) * 0.5,
      (vertsInner[nextIdx][1] + vertsOuter[nextIdx][1]) * 0.5,
    ];
    const cen = (pts: Array<[number, number]>): [number, number] => [
      pts.reduce((s, p) => s + p[0], 0) / pts.length,
      pts.reduce((s, p) => s + p[1], 0) / pts.length,
    ];
    return {
      baseColor: '#0f172a',
      strokes: [
        radialSep,
        coreSep,
        sPoly('inE', [vertsInner[0], vertsInner[nextIdx]]),
        sPoly('l', [midInEdge, pMidRingL, midOutEdge]),
        sPoly('r', [midInEdge, midOutEdge, pMidRingR]),
      ],
      fills: [
        makeFill('sl', cen([midInEdge, pMidRingL, midOutEdge]), '#dc2626'),
        makeFill('sr', cen([midInEdge, midOutEdge, pMidRingR]), '#7f1d1d'),
        makeFill('wl', cen([vertsOuter[0], pMidRingL, midOutEdge]), '#ffffff'),
        makeFill('wr', cen([vertsOuter[nextIdx], pMidRingR, midOutEdge]), '#ffffff'),
        makeFill('core', sectorPt(rA * 0.55, 0.5), '#dc2626'),
      ],
    };
  }
  if (modelId === 'pin_escamas_fogo_polar') {
    const b1L = sectorPt(rB, 0);
    const b1R = sectorPt(rB, 1);
    const b1M = sectorPt(rMid, 0.5);
    const b2L = sectorPt(rC, 0);
    const b2R = sectorPt(rC, 1);
    const b2M = sectorPt(rOut - 0.04, 0.5);
    return {
      baseColor: '#e5e7eb',
      strokes: [
        radialSep,
        coreSep,
        { id: `ef1_${stamp}`, tool: 'line', points: [b1L, b1M], color: '#0f172a', width: lineWidth, radialSymmetry: true },
        { id: `ef2_${stamp}`, tool: 'line', points: [b1M, b1R], color: '#0f172a', width: lineWidth, radialSymmetry: true },
        { id: `ef3_${stamp}`, tool: 'line', points: [b2L, b2M], color: '#0f172a', width: lineWidth, radialSymmetry: true },
        { id: `ef4_${stamp}`, tool: 'line', points: [b2M, b2R], color: '#0f172a', width: lineWidth, radialSymmetry: true },
      ],
      fills: [
        makeFill('in', sectorPt(rA + (rB - rA) * 0.45, 0.5), '#f59e0b'),
        makeFill('mid', sectorPt((rB + rC) * 0.5, 0.5), '#f97316'),
        makeFill('out', sectorPt(rOut - 0.08, 0.15), '#b91c1c'),
        makeFill('out2', sectorPt(rOut - 0.08, 0.85), '#b91c1c'),
        makeFill('core', sectorPt(rA * 0.55, 0.5), '#dc2626'),
      ],
    };
  }
  if (modelId === 'pin_azul_royal_polar') {
    const strokes = buildPratoPresetStrokes('mandala_losango', sides, innerRatio, '#0f172a', lineWidth);
    return {
      baseColor: '#dbeafe',
      strokes: [...strokes, coreSep],
      fills: [
        makeFill('c', sectorPt(rMid, 0.5), '#1e3a8a'),
        makeFill('w1', sectorPt(rOut - 0.1, 0.2), '#2563eb'),
        makeFill('w2', sectorPt(rOut - 0.1, 0.8), '#2563eb'),
        makeFill('b1', sectorPt(rA + 0.07, 0.2), '#60a5fa'),
        makeFill('b2', sectorPt(rA + 0.07, 0.8), '#60a5fa'),
        makeFill('core', sectorPt(rA * 0.55, 0.5), '#1d4ed8'),
      ],
    };
  }
  if (modelId === 'pin_cubos_tricolor_polar') {
    const strokes = buildPratoPresetStrokes('cubo_radial', sides, innerRatio, '#0f172a', lineWidth);
    return {
      baseColor: '#0f172a',
      strokes: [...strokes, coreSep],
      fills: [
        makeFill('top', sectorPt(rMid + 0.08, 0.5), '#0f172a'),
        makeFill('l', sectorPt(rOut - 0.12, 0.2), '#ef4444'),
        makeFill('r', sectorPt(rOut - 0.12, 0.8), '#facc15'),
        makeFill('in', sectorPt(rA + 0.07, 0.5), '#facc15'),
        makeFill('core', sectorPt(rA * 0.55, 0.5), '#ef4444'),
      ],
    };
  }
  if (modelId === 'pin_vitral_polar') {
    const strokes = [
      ...buildPratoPresetStrokes('sol_raios', sides, innerRatio, '#0f172a', lineWidth),
      coreSep,
    ];
    const rainbow = ['#ef4444', '#2563eb', '#84cc16', '#facc15', '#a855f7', '#f97316'];
    const fills: GaiolaPratoFill[] = [];
    for (let i = 0; i < n; i += 1) {
      fills.push(makeFill(`pv_o_${i}`, sectorPt(rOut - 0.08, 0.12, i), rainbow[i % rainbow.length], false));
      fills.push(makeFill(`pv_o2_${i}`, sectorPt(rOut - 0.08, 0.88, i), rainbow[(i + 1) % rainbow.length], false));
      fills.push(makeFill(`pv_m_${i}`, sectorPt(rMid + 0.06, 0.5, i), rainbow[(i + 2) % rainbow.length], false));
      fills.push(makeFill(`pv_i_${i}`, sectorPt(rA + 0.08, 0.5, i), rainbow[(i + 3) % rainbow.length], false));
      fills.push(makeFill(`pv_c_${i}`, sectorPt(rA * 0.55, 0.5, i), rainbow[(i + 4) % rainbow.length], false));
    }
    return { baseColor: '#0f172a', strokes, fills };
  }
  if (modelId === 'pin_ondas_rubro_polar') {
    const strokes = [
      ...buildPratoPresetStrokes('onda_borda', sides, innerRatio, '#0f172a', lineWidth),
      coreSep,
    ];
    return {
      baseColor: '#ffffff',
      strokes,
      fills: [
        makeFill('o', sectorPt(rOut - 0.08, 0.5), '#dc2626'),
        makeFill('m', sectorPt(rMid + 0.04, 0.5), '#0f172a'),
        makeFill('i', sectorPt(rA + (rMid - rA) * 0.28, 0.5), '#dc2626'),
        makeFill('core', sectorPt(rA * 0.55, 0.5), '#0f172a'),
      ],
    };
  }
  // pin_caleidoscopio_polar
  const strokes = [
    ...buildPratoPresetStrokes('estrela_dupla', sides, innerRatio, '#0f172a', lineWidth),
    radialSep,
    coreSep,
  ];
  return {
    baseColor: '#2563eb',
    strokes,
    fills: [
      makeFill('oL', sectorPt(rOut - 0.1, 0.2), '#22c55e'),
      makeFill('oR', sectorPt(rOut - 0.1, 0.8), '#06b6d4'),
      makeFill('m', sectorPt(rMid, 0.5), '#ef4444'),
      makeFill('i', sectorPt(rA + 0.06, 0.5), '#facc15'),
      makeFill('core', sectorPt(rA * 0.55, 0.5), '#22c55e'),
    ],
  };
}

export function buildColoredSquareModel(
  modelId: ColoredSquareModelId,
  lineWidth = 3
): { baseColor: string; strokes: GaiolaPratoStroke[]; fills: GaiolaPratoFill[] } {
  const stamp = Date.now();
  const f = (id: string, point: [number, number], color: string): GaiolaPratoFill => ({
    id: `cs_${modelId}_${id}_${stamp}`,
    point,
    color,
  });

  if (modelId === 'cubo_ouro_azul') {
    return {
      baseColor: '#0f172a',
      strokes: buildSidePresetStrokes('balao_cube3d', '#0f172a', lineWidth),
      fills: [
        f('top', [0.5, 0.75], '#facc15'),
        f('left', [0.25, 0.38], '#2563eb'),
        f('right', [0.75, 0.38], '#06b6d4'),
        f('bl', [0.1, 0.06], '#1e293b'),
        f('br', [0.9, 0.06], '#1e293b'),
        f('tl', [0.1, 0.94], '#1e293b'),
        f('tr', [0.9, 0.94], '#1e293b'),
      ],
    };
  }
  if (modelId === 'w_ponta_fogo') {
    return {
      baseColor: '#0f172a',
      strokes: buildSidePresetStrokes('w_zig', '#0f172a', lineWidth),
      fills: [
        f('bandL', [0.25, 0.12], '#facc15'),
        f('bandM', [0.5, 0.62], '#facc15'),
        f('bandR', [0.75, 0.12], '#facc15'),
        f('p1', [0.25, 0.55], '#ef4444'),
        f('p2', [0.75, 0.55], '#ef4444'),
        f('t1', [0.5, 0.9], '#f97316'),
        f('t2', [0.06, 0.9], '#f97316'),
        f('t3', [0.94, 0.9], '#f97316'),
      ],
    };
  }
  if (modelId === 'x_losango_brasil') {
    return {
      baseColor: '#16a34a',
      strokes: buildSidePresetStrokes('x_duplo', '#0f172a', lineWidth),
      fills: [
        f('cT', [0.5, 0.3], '#facc15'),
        f('cB', [0.5, 0.7], '#facc15'),
        f('cL', [0.3, 0.5], '#1d4ed8'),
        f('cR', [0.7, 0.5], '#1d4ed8'),
        f('mT', [0.5, 0.1], '#22c55e'),
        f('mB', [0.5, 0.9], '#22c55e'),
        f('mL', [0.1, 0.5], '#22c55e'),
        f('mR', [0.9, 0.5], '#22c55e'),
      ],
    };
  }
  if (modelId === 'trancado_neon') {
    return {
      baseColor: '#1e1b4b',
      strokes: buildSidePresetStrokes('balao_weave3d', '#0f172a', lineWidth),
      fills: [
        f('w1', [0.12, 0.55], '#9333ea'),
        f('w2', [0.88, 0.55], '#9333ea'),
        f('w3', [0.38, 0.65], '#ec4899'),
        f('w4', [0.62, 0.65], '#ec4899'),
        f('b1', [0.25, 0.15], '#38bdf8'),
        f('b2', [0.75, 0.15], '#38bdf8'),
        f('top', [0.5, 0.85], '#facc15'),
      ],
    };
  }
  if (modelId === 'losango_tricolor') {
    return {
      baseColor: '#1e293b',
      strokes: buildSidePresetStrokes('losango', '#0f172a', lineWidth),
      fills: [
        f('ctr', [0.5, 0.5], '#facc15'),
        f('t', [0.5, 0.14], '#ef4444'),
        f('b', [0.5, 0.86], '#ef4444'),
        f('l', [0.14, 0.5], '#2563eb'),
        f('r', [0.86, 0.5], '#2563eb'),
      ],
    };
  }
  if (modelId === 'escada_3d_gold') {
    return {
      baseColor: '#0f172a',
      strokes: buildSidePresetStrokes('balao_steps3d', '#0f172a', lineWidth),
      fills: [
        f('s1', [0.5, 0.72], '#d4af37'),
        f('s2', [0.5, 0.25], '#2563eb'),
        f('sL', [0.12, 0.5], '#f8fafc'),
        f('sR', [0.88, 0.5], '#f8fafc'),
      ],
    };
  }
  if (modelId === 'estrela_cruz_pop') {
    return {
      baseColor: '#0f172a',
      strokes: buildSidePresetStrokes('balao_cross_star', '#0f172a', lineWidth),
      fills: [
        f('a1', [0.38, 0.06], '#facc15'),
        f('a2', [0.62, 0.06], '#facc15'),
        f('a3', [0.38, 0.94], '#facc15'),
        f('a4', [0.62, 0.94], '#facc15'),
        f('c1', [0.12, 0.05], '#2563eb'),
        f('c2', [0.88, 0.05], '#2563eb'),
        f('c3', [0.12, 0.95], '#2563eb'),
        f('c4', [0.88, 0.95], '#2563eb'),
        f('s1', [0.18, 0.32], '#06b6d4'),
        f('s2', [0.82, 0.32], '#06b6d4'),
        f('s3', [0.18, 0.68], '#06b6d4'),
        f('s4', [0.82, 0.68], '#06b6d4'),
        f('p1', [0.38, 0.25], '#ec4899'),
        f('p2', [0.62, 0.25], '#ec4899'),
        f('p3', [0.38, 0.75], '#ec4899'),
        f('p4', [0.62, 0.75], '#ec4899'),
      ],
    };
  }
  if (modelId === 'coracao_pop') {
    return {
      baseColor: '#1e1b4b',
      strokes: buildSidePresetStrokes('balao_heart', '#f8fafc', lineWidth),
      fills: [f('hrt', [0.5, 0.55], '#ec4899')],
    };
  }

  // Helpers para geometria limpa com centroides matematicamente garantidos dentro de cada celula
  const centroid = (pts: Array<[number, number]>): [number, number] => [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
  const poly = (id: string, pts: Array<[number, number]>, color = '#0f172a'): GaiolaPratoStroke => ({
    id: `sq_${modelId}_${id}_${stamp}`,
    tool: 'freehand',
    points: [...pts, pts[0]],
    color,
    width: lineWidth,
  });
  const seg = (id: string, a: [number, number], b: [number, number], color = '#0f172a'): GaiolaPratoStroke => ({
    id: `sg_${modelId}_${id}_${stamp}`,
    tool: 'line',
    points: [a, b],
    color,
    width: lineWidth,
  });

  if (modelId === 'pin_moinho_fogo') {
    const strokes: GaiolaPratoStroke[] = [
      seg('h', [0, 0.5], [1, 0.5]),
      seg('v', [0.5, 0], [0.5, 1]),
      poly('sqTR', [[0.5, 0.5], [0.75, 0.5], [0.75, 0.75], [0.5, 0.75]]),
      poly('sqBL', [[0.25, 0.25], [0.5, 0.25], [0.5, 0.5], [0.25, 0.5]]),
      poly('cTL', [[0, 0.75], [0.25, 0.75], [0.25, 1], [0, 1]]),
      poly('cBR', [[0.75, 0], [1, 0], [1, 0.25], [0.75, 0.25]]),
      seg('d1', [0, 1], [1, 0]),
      seg('d2', [0, 0], [0.25, 0.25]),
      seg('d3', [0.75, 0.75], [1, 1]),
      seg('d4', [0.25, 1], [0.5, 0.75]),
      seg('d5', [0.75, 0.5], [1, 0.25]),
      seg('d6', [0, 0.75], [0.25, 0.5]),
      seg('d7', [0.5, 0.25], [0.75, 0]),
    ];
    return {
      baseColor: '#ffffff',
      strokes,
      fills: [
        f('sqTR', [0.625, 0.625], '#0f172a'),
        f('sqBL', [0.375, 0.375], '#0f172a'),
        f('cTL', [0.125, 0.875], '#0f172a'),
        f('cBR', [0.875, 0.125], '#0f172a'),
        f('b1', centroid([[0.25, 1], [0.5, 1], [0.5, 0.75]]), '#facc15'),
        f('b2', centroid([[0.5, 0.75], [0.75, 0.75], [1, 1], [0.5, 1]]), '#ef4444'),
        f('b3', centroid([[0.75, 0.5], [1, 0.5], [1, 1], [0.75, 0.75]]), '#facc15'),
        f('b4', centroid([[0.75, 0.5], [1, 0.5], [1, 0.25]]), '#ef4444'),
        f('b5', centroid([[0, 0.75], [0.25, 0.75], [0.5, 0.5], [0.25, 0.5]]), '#ef4444'),
        f('b6', centroid([[0, 0], [0.25, 0.25], [0.25, 0.5], [0, 0.5]]), '#facc15'),
        f('b7', centroid([[0, 0], [0.5, 0], [0.5, 0.25], [0.25, 0.25]]), '#ef4444'),
        f('b8', centroid([[0.5, 0.5], [0.75, 0.5], [0.75, 0.25], [0.5, 0.25]]), '#facc15'),
        f('b9', centroid([[0.5, 0.25], [0.75, 0.25], [1, 0], [0.5, 0]]), '#ef4444'),
        f('b10', centroid([[0.5, 0.5], [0.5, 0.75], [0.25, 0.75]]), '#facc15'),
      ],
    };
  }

  if (modelId === 'pin_estrela_rubi') {
    const strokes: GaiolaPratoStroke[] = [
      seg('h', [0, 0.5], [1, 0.5]),
      seg('v', [0.5, 0], [0.5, 1]),
      poly('sqTL', [[0, 0.75], [0.25, 0.75], [0.25, 1], [0, 1]]),
      poly('sqTR', [[0.75, 0.75], [1, 0.75], [1, 1], [0.75, 1]]),
      poly('sqBL', [[0, 0], [0.25, 0], [0.25, 0.25], [0, 0.25]]),
      poly('sqBR', [[0.75, 0], [1, 0], [1, 0.25], [0.75, 0.25]]),
      poly('dia', [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]),
      seg('d1', [0, 0], [1, 1]),
      seg('d2', [1, 0], [0, 1]),
      poly('star', [[0.5, 1], [0.65, 0.65], [1, 0.5], [0.65, 0.35], [0.5, 0], [0.35, 0.35], [0, 0.5], [0.35, 0.65]]),
    ];
    return {
      baseColor: '#d1d5db',
      strokes,
      fills: [
        f('q1', [0.12, 0.88], '#ef4444'),
        f('q2', [0.88, 0.88], '#ef4444'),
        f('q3', [0.12, 0.12], '#ef4444'),
        f('q4', [0.88, 0.12], '#ef4444'),
        f('tL', centroid([[0.5, 0.5], [0.5, 1], [0.35, 0.65]]), '#7f1d1d'),
        f('tR', centroid([[0.5, 0.5], [0.5, 1], [0.65, 0.65]]), '#dc2626'),
        f('rT', centroid([[0.5, 0.5], [1, 0.5], [0.65, 0.65]]), '#7f1d1d'),
        f('rB', centroid([[0.5, 0.5], [1, 0.5], [0.65, 0.35]]), '#dc2626'),
        f('bL', centroid([[0.5, 0.5], [0.5, 0], [0.35, 0.35]]), '#dc2626'),
        f('bR', centroid([[0.5, 0.5], [0.5, 0], [0.65, 0.35]]), '#7f1d1d'),
        f('lT', centroid([[0.5, 0.5], [0, 0.5], [0.35, 0.65]]), '#dc2626'),
        f('lB', centroid([[0.5, 0.5], [0, 0.5], [0.35, 0.35]]), '#7f1d1d'),
        f('k1', [0.64, 0.82], '#0f172a'),
        f('k2', [0.36, 0.82], '#0f172a'),
        f('k3', [0.64, 0.18], '#0f172a'),
        f('k4', [0.36, 0.18], '#0f172a'),
        f('w1', [0.6, 0.6], '#0f172a'),
        f('w2', [0.4, 0.6], '#0f172a'),
        f('w3', [0.6, 0.4], '#0f172a'),
        f('w4', [0.4, 0.4], '#0f172a'),
        f('wd1', [0.5, 0.92], '#ffffff'),
        f('wd2', [0.5, 0.08], '#ffffff'),
      ],
    };
  }

  if (modelId === 'pin_catavento_ouro') {
    const strokes: GaiolaPratoStroke[] = [
      seg('h', [0, 0.5], [1, 0.5]),
      seg('v', [0.5, 0], [0.5, 1]),
      seg('d1', [0, 0], [1, 1]),
      seg('d2', [1, 0], [0, 1]),
      poly('s1', [[0.5, 1], [0.68, 0.68], [1, 0.5], [0.68, 0.32], [0.5, 0], [0.32, 0.32], [0, 0.5], [0.32, 0.68]]),
      poly('s2', [[0.5, 0.75], [0.6, 0.6], [0.75, 0.5], [0.6, 0.4], [0.5, 0.25], [0.4, 0.4], [0.25, 0.5], [0.4, 0.6]]),
    ];
    return {
      baseColor: '#0f172a',
      strokes,
      fills: [
        f('c1', [0.25, 0.88], '#facc15'),
        f('c2', [0.88, 0.75], '#facc15'),
        f('c3', [0.75, 0.12], '#facc15'),
        f('c4', [0.12, 0.25], '#facc15'),
        f('m1', centroid([[0.5, 1], [0.68, 0.68], [0.5, 0.75]]), '#facc15'),
        f('m2', centroid([[1, 0.5], [0.68, 0.32], [0.75, 0.5]]), '#facc15'),
        f('m3', centroid([[0.5, 0], [0.32, 0.32], [0.5, 0.25]]), '#facc15'),
        f('m4', centroid([[0, 0.5], [0.32, 0.68], [0.25, 0.5]]), '#facc15'),
        f('i1', centroid([[0.5, 0.5], [0.6, 0.6], [0.5, 0.75]]), '#facc15'),
        f('i2', centroid([[0.5, 0.5], [0.6, 0.4], [0.75, 0.5]]), '#facc15'),
        f('i3', centroid([[0.5, 0.5], [0.4, 0.4], [0.5, 0.25]]), '#facc15'),
        f('i4', centroid([[0.5, 0.5], [0.4, 0.6], [0.25, 0.5]]), '#facc15'),
      ],
    };
  }

  if (modelId === 'pin_espiral_roxo') {
    const strokes: GaiolaPratoStroke[] = [
      poly('outer', [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]], '#facc15'),
      poly('oct', [[0.3, 0.9], [0.7, 0.9], [0.9, 0.7], [0.9, 0.3], [0.7, 0.1], [0.3, 0.1], [0.1, 0.3], [0.1, 0.7]]),
      poly('ctr', [[0.5, 0.68], [0.68, 0.5], [0.5, 0.32], [0.32, 0.5]]),
      poly('qT', [[0.5, 0.68], [0.7, 0.68], [0.7, 0.9], [0.5, 0.9]]),
      poly('qB', [[0.3, 0.1], [0.5, 0.1], [0.5, 0.32], [0.3, 0.32]]),
      poly('qL', [[0.1, 0.5], [0.32, 0.5], [0.32, 0.7], [0.1, 0.7]]),
      poly('qR', [[0.68, 0.3], [0.9, 0.3], [0.9, 0.5], [0.68, 0.5]]),
      seg('b1', [0.3, 0.9], [0.5, 0.68]),
      seg('b2', [0.9, 0.7], [0.68, 0.5]),
      seg('b3', [0.7, 0.1], [0.5, 0.32]),
      seg('b4', [0.1, 0.3], [0.32, 0.5]),
    ];
    return {
      baseColor: '#0f172a',
      strokes,
      fills: [
        f('ctr', [0.5, 0.5], '#7e22ce'),
        f('qT', [0.6, 0.79], '#7e22ce'),
        f('qB', [0.4, 0.21], '#7e22ce'),
        f('qL', [0.21, 0.6], '#7e22ce'),
        f('qR', [0.79, 0.4], '#7e22ce'),
        f('g1', [0.35, 0.78], '#facc15'),
        f('g2', [0.78, 0.65], '#facc15'),
        f('g3', [0.65, 0.22], '#facc15'),
        f('g4', [0.22, 0.35], '#facc15'),
      ],
    };
  }

  if (modelId === 'pin_escamas_fogo') {
    const strokes: GaiolaPratoStroke[] = [seg('v', [0.5, 0], [0.5, 1])];
    const fills: GaiolaPratoFill[] = [];
    const cols = ['#b91c1c', '#dc2626', '#f97316', '#f59e0b', '#e5e7eb'];
    for (let cx = 0; cx < 2; cx += 1) {
      const x0 = cx * 0.5;
      const x1 = x0 + 0.5;
      const xm = x0 + 0.25;
      for (let b = 0; b < 4; b += 1) {
        const yBase = b * 0.22;
        strokes.push(seg(`l_${cx}_${b}`, [x0, yBase], [xm, yBase + 0.28]));
        strokes.push(seg(`r_${cx}_${b}`, [xm, yBase + 0.28], [x1, yBase]));
        fills.push(f(`f_${cx}_${b}`, [xm, Math.min(0.95, yBase + 0.14)], cols[b % cols.length]));
      }
    }
    return { baseColor: '#f59e0b', strokes, fills };
  }

  if (modelId === 'pin_trancado_azul') {
    const strokes: GaiolaPratoStroke[] = [
      poly('d1', [[0.5, 0.96], [0.96, 0.5], [0.5, 0.04], [0.04, 0.5]]),
      poly('d2', [[0.5, 0.8], [0.8, 0.5], [0.5, 0.2], [0.2, 0.5]]),
      poly('d3', [[0.5, 0.64], [0.64, 0.5], [0.5, 0.36], [0.36, 0.5]]),
      seg('s1', [0, 1], [1, 0]),
      seg('s2', [0, 0], [1, 1]),
    ];
    return {
      baseColor: '#e0e7ff',
      strokes,
      fills: [
        f('c1', [0.5, 0.56], '#1e3a8a'),
        f('c2', [0.5, 0.44], '#1e3a8a'),
        f('m1', [0.5, 0.72], '#2563eb'),
        f('m2', [0.5, 0.28], '#2563eb'),
        f('m3', [0.28, 0.5], '#60a5fa'),
        f('m4', [0.72, 0.5], '#60a5fa'),
        f('o1', [0.5, 0.88], '#1d4ed8'),
        f('o2', [0.5, 0.12], '#1d4ed8'),
        f('o3', [0.12, 0.5], '#93c5fd'),
        f('o4', [0.88, 0.5], '#93c5fd'),
      ],
    };
  }

  if (modelId === 'pin_tijolos_3d') {
    const strokes: GaiolaPratoStroke[] = [
      poly('b1', [[0.08, 0.88], [0.65, 0.65], [0.65, 0.5], [0.08, 0.72]]),
      poly('b1t', [[0.08, 0.88], [0.42, 1], [0.95, 0.78], [0.65, 0.65]]),
      poly('b2', [[0.35, 0.48], [0.92, 0.25], [0.92, 0.1], [0.35, 0.32]]),
      poly('b2t', [[0.05, 0.36], [0.35, 0.48], [0.92, 0.25], [0.62, 0.12]]),
      seg('d1', [0.65, 0.65], [0.95, 0.78]),
      seg('d2', [0.65, 0.5], [0.95, 0.62]),
      seg('d3', [0.95, 0.78], [0.95, 0.62]),
    ];
    return {
      baseColor: '#d1d5db',
      strokes,
      fills: [
        f('top1', [0.5, 0.82], '#f43f5e'),
        f('face1', [0.36, 0.68], '#0f172a'),
        f('top2', [0.48, 0.3], '#f97316'),
        f('face2', [0.64, 0.28], '#0f172a'),
        f('side', [0.8, 0.64], '#0f172a'),
      ],
    };
  }

  if (modelId === 'pin_cubos_tricolor') {
    // 2x2 cubos isometricos Preto (topo), Vermelho (esq), Amarelo (dir)
    const strokes: GaiolaPratoStroke[] = [];
    const fills: GaiolaPratoFill[] = [];
    const offsets: Array<[number, number]> = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]];
    offsets.forEach(([ox, oy], idx) => {
      const top: Array<[number, number]> = [[ox + 0.25, oy + 0.5], [ox + 0.5, oy + 0.38], [ox + 0.25, oy + 0.26], [ox, oy + 0.38]];
      const left: Array<[number, number]> = [[ox, oy + 0.38], [ox + 0.25, oy + 0.26], [ox + 0.25, oy], [ox, oy + 0.12]];
      const right: Array<[number, number]> = [[ox + 0.25, oy + 0.26], [ox + 0.5, oy + 0.38], [ox + 0.5, oy + 0.12], [ox + 0.25, oy]];
      strokes.push(poly(`t${idx}`, top), poly(`l${idx}`, left), poly(`r${idx}`, right));
      fills.push(f(`ft${idx}`, centroid(top), '#0f172a'));
      fills.push(f(`fl${idx}`, centroid(left), '#ef4444'));
      fills.push(f(`fr${idx}`, centroid(right), '#facc15'));
    });
    return { baseColor: '#0f172a', strokes, fills };
  }

  if (modelId === 'pin_labirinto_y') {
    const strokes: GaiolaPratoStroke[] = [
      seg('v', [0.5, 0], [0.5, 1]),
      seg('h', [0, 0.5], [1, 0.5]),
      poly('p1', [[0, 0.75], [0.25, 0.9], [0.5, 0.75], [0.5, 0.5], [0.25, 0.62], [0, 0.5]]),
      poly('p2', [[0.5, 0.75], [0.75, 0.9], [1, 0.75], [1, 0.5], [0.75, 0.35], [0.5, 0.5]]),
      poly('p3', [[0, 0.25], [0.25, 0.4], [0.5, 0.25], [0.5, 0], [0.25, 0.1], [0, 0.25]]),
      poly('p4', [[0.5, 0.25], [0.75, 0.4], [1, 0.25], [1, 0], [0.75, 0.1], [0.5, 0]]),
    ];
    return {
      baseColor: '#facc15',
      strokes,
      fills: [
        f('a', [0.25, 0.68], '#ec4899'),
        f('b', [0.75, 0.62], '#2563eb'),
        f('c', [0.25, 0.22], '#2563eb'),
        f('d', [0.75, 0.22], '#ec4899'),
        f('e', [0.15, 0.9], '#2563eb'),
        f('f', [0.85, 0.9], '#ec4899'),
      ],
    };
  }

  if (modelId === 'pin_vitral_cores') {
    // 2x2 quadrados com X em cada celula e cores vibrantes
    const strokes: GaiolaPratoStroke[] = [seg('h', [0, 0.5], [1, 0.5]), seg('v', [0.5, 0], [0.5, 1])];
    const fills: GaiolaPratoFill[] = [];
    const palette = ['#2563eb', '#84cc16', '#a855f7', '#ef4444', '#f97316', '#facc15'];
    let k = 0;
    for (const [ox, oy] of [[0, 0.5], [0.5, 0.5], [0, 0], [0.5, 0]] as Array<[number, number]>) {
      strokes.push(seg(`x1_${k}`, [ox, oy], [ox + 0.5, oy + 0.5]));
      strokes.push(seg(`x2_${k}`, [ox + 0.5, oy], [ox, oy + 0.5]));
      fills.push(f(`t_${k}`, [ox + 0.25, oy + 0.4], palette[k % palette.length]));
      fills.push(f(`b_${k}`, [ox + 0.25, oy + 0.1], palette[(k + 1) % palette.length]));
      fills.push(f(`l_${k}`, [ox + 0.1, oy + 0.25], palette[(k + 2) % palette.length]));
      fills.push(f(`r_${k}`, [ox + 0.4, oy + 0.25], palette[(k + 3) % palette.length]));
      k += 1;
    }
    return { baseColor: '#0f172a', strokes, fills };
  }

  if (modelId === 'pin_quadrados_verde') {
    const strokes: GaiolaPratoStroke[] = [
      poly('o', [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]]),
      poly('m', [[0.18, 0.18], [0.82, 0.18], [0.82, 0.82], [0.18, 0.82]]),
      poly('i', [[0.32, 0.32], [0.68, 0.32], [0.68, 0.68], [0.32, 0.68]]),
      seg('d1', [0, 0], [1, 1]),
      seg('d2', [1, 0], [0, 1]),
    ];
    return {
      baseColor: '#15803d',
      strokes,
      fills: [
        f('oT', [0.5, 0.88], '#84cc16'),
        f('oB', [0.5, 0.12], '#84cc16'),
        f('oL', [0.12, 0.5], '#06b6d4'),
        f('oR', [0.88, 0.5], '#06b6d4'),
        f('mT', [0.5, 0.75], '#1d4ed8'),
        f('mB', [0.5, 0.25], '#1d4ed8'),
        f('mL', [0.25, 0.5], '#84cc16'),
        f('mR', [0.75, 0.5], '#84cc16'),
        f('iT', [0.5, 0.6], '#06b6d4'),
        f('iB', [0.5, 0.4], '#06b6d4'),
        f('iL', [0.4, 0.5], '#1e1b4b'),
        f('iR', [0.6, 0.5], '#1e1b4b'),
      ],
    };
  }

  if (modelId === 'pin_grade_tecida') {
    const steps = [0.2, 0.4, 0.6, 0.8];
    const strokes: GaiolaPratoStroke[] = [
      ...steps.map((x, idx) => seg(`vx${idx}`, [x, 0], [x, 1])),
      ...steps.map((y, idx) => seg(`hy${idx}`, [0, y], [1, y])),
    ];
    const cols = ['#ef4444', '#f97316', '#facc15', '#16a34a', '#0ea5e9'];
    const fills: GaiolaPratoFill[] = [];
    for (let c = 0; c < 5; c += 1) {
      for (let r = 0; r < 5; r += 1) {
        const cx = c * 0.2 + 0.1;
        const cy = r * 0.2 + 0.1;
        if (c === r || (c + r) % 2 === 0) {
          fills.push(f(`g_${c}_${r}`, [cx, cy], cols[(c + r) % cols.length]));
        }
      }
    }
    return { baseColor: '#0f172a', strokes, fills };
  }

  if (modelId === 'pin_caleidoscopio') {
    const strokes: GaiolaPratoStroke[] = [
      seg('h', [0, 0.5], [1, 0.5]),
      seg('v', [0.5, 0], [0.5, 1]),
      seg('d1', [0, 0], [1, 1]),
      seg('d2', [1, 0], [0, 1]),
      poly('oct', [[0.5, 0.66], [0.66, 0.5], [0.5, 0.34], [0.34, 0.5]]),
      poly('ring', [[0.5, 0.88], [0.88, 0.5], [0.5, 0.12], [0.12, 0.5]]),
    ];
    return {
      baseColor: '#2563eb',
      strokes,
      fills: [
        f('c1', [0.45, 0.55], '#22c55e'),
        f('c2', [0.55, 0.55], '#22c55e'),
        f('c3', [0.45, 0.45], '#22c55e'),
        f('c4', [0.55, 0.45], '#22c55e'),
        f('rT', [0.44, 0.74], '#ef4444'),
        f('rT2', [0.56, 0.74], '#facc15'),
        f('rB', [0.44, 0.26], '#facc15'),
        f('rB2', [0.56, 0.26], '#ef4444'),
        f('rL', [0.26, 0.56], '#ef4444'),
        f('rL2', [0.26, 0.44], '#facc15'),
        f('rR', [0.74, 0.56], '#facc15'),
        f('rR2', [0.74, 0.44], '#ef4444'),
        f('top', [0.44, 0.94], '#06b6d4'),
        f('top2', [0.56, 0.94], '#06b6d4'),
        f('bot', [0.44, 0.06], '#06b6d4'),
        f('bot2', [0.56, 0.06], '#06b6d4'),
      ],
    };
  }

  if (modelId === 'pin_ondas_rubro') {
    const strokes: GaiolaPratoStroke[] = [
      { id: `c1_${stamp}`, tool: 'circle', points: [[0, 0.5], [0.38, 0.5]], radius: 0.38, color: '#0f172a', width: lineWidth },
      { id: `c2_${stamp}`, tool: 'circle', points: [[0, 0.5], [0.24, 0.5]], radius: 0.24, color: '#0f172a', width: lineWidth },
      { id: `c3_${stamp}`, tool: 'circle', points: [[1, 0.5], [0.62, 0.5]], radius: 0.38, color: '#0f172a', width: lineWidth },
      { id: `c4_${stamp}`, tool: 'circle', points: [[1, 0.5], [0.76, 0.5]], radius: 0.24, color: '#0f172a', width: lineWidth },
      seg('m1', [0.42, 0], [0.42, 1]),
      seg('m2', [0.58, 0], [0.58, 1]),
    ];
    return {
      baseColor: '#ffffff',
      strokes,
      fills: [
        f('l1', [0.12, 0.5], '#0f172a'),
        f('l2', [0.3, 0.5], '#dc2626'),
        f('r1', [0.88, 0.5], '#0f172a'),
        f('r2', [0.7, 0.5], '#dc2626'),
        f('m', [0.5, 0.5], '#0f172a'),
        f('tL', [0.15, 0.92], '#dc2626'),
        f('bL', [0.15, 0.08], '#dc2626'),
        f('tR', [0.85, 0.92], '#dc2626'),
        f('bR', [0.85, 0.08], '#dc2626'),
      ],
    };
  }

  // pin_bomba_pop: Bomba Pavio Pop estilizada vetorial + raios explosao
  const strokes: GaiolaPratoStroke[] = [
    { id: `b_body_${stamp}`, tool: 'circle', points: [[0.45, 0.4], [0.72, 0.4]], radius: 0.27, color: '#0f172a', width: lineWidth + 1 },
    poly('cap', [[0.4, 0.65], [0.5, 0.65], [0.52, 0.72], [0.38, 0.72]]),
    { id: `fuse_${stamp}`, tool: 'curve', points: [[0.45, 0.72], [0.68, 0.85], [0.55, 0.88]], color: '#78350f', width: lineWidth + 1 },
    poly('spark', [[0.68, 0.85], [0.75, 0.96], [0.8, 0.86], [0.92, 0.88], [0.82, 0.78], [0.88, 0.66], [0.75, 0.74], [0.64, 0.68]]),
    { id: `hl_${stamp}`, tool: 'dot', points: [[0.34, 0.48]], radius: 0.06, color: '#f8fafc', width: 2 },
    seg('bg1', [0, 0], [0.22, 0.22]),
    seg('bg2', [1, 0], [0.7, 0.25]),
    seg('bg3', [0, 1], [0.25, 0.65]),
  ];
  return {
    baseColor: '#f97316',
    strokes,
    fills: [
      f('bomb', [0.46, 0.36], '#1e293b'),
      f('cap', [0.45, 0.68], '#475569'),
      f('spk', [0.76, 0.82], '#facc15'),
      f('hl', [0.34, 0.48], '#f8fafc'),
      f('ray', [0.1, 0.4], '#ef4444'),
    ],
  };
}

function hexToRgbaTuple(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [17, 24, 39, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255, 255];
}

export function polarToCanvasPx(pt: [number, number], sizePx: number, padRatio = 0.06): [number, number] {
  const half = sizePx * 0.5;
  const rScale = half * (1 - padRatio);
  return [half + pt[0] * rScale, half + pt[1] * rScale];
}

export function canvasPxToPolar(px: number, py: number, sizePx: number, padRatio = 0.06): [number, number] {
  const half = sizePx * 0.5;
  const rScale = half * (1 - padRatio);
  return [(px - half) / rScale, (py - half) / rScale];
}

export function squareToCanvasPx(
  pt: [number, number],
  widthPx: number,
  padRatio = 0.03,
  heightPx = widthPx
): [number, number] {
  const padX = widthPx * padRatio;
  const padY = heightPx * padRatio;
  const spanX = widthPx - padX * 2;
  const spanY = heightPx - padY * 2;
  return [padX + pt[0] * spanX, padY + (1 - pt[1]) * spanY];
}

export function canvasPxToSquare(
  px: number,
  py: number,
  widthPx: number,
  padRatio = 0.03,
  heightPx = widthPx
): [number, number] {
  const padX = widthPx * padRatio;
  const padY = heightPx * padRatio;
  const spanX = widthPx - padX * 2;
  const spanY = heightPx - padY * 2;
  return [(px - padX) / spanX, 1 - (py - padY) / spanY];
}

function drawPolygonPath(ctx: CanvasRenderingContext2D, verts: Array<[number, number]>) {
  if (verts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(verts[0][0], verts[0][1]);
  for (let i = 1; i < verts.length; i += 1) {
    ctx.lineTo(verts[i][0], verts[i][1]);
  }
  ctx.closePath();
}

function drawStructuralLines(
  ctx: CanvasRenderingContext2D,
  surface: EditorSurface,
  state: GaiolaPratoState,
  widthPx: number,
  color: string,
  lineWidth: number,
  forWallMask: boolean,
  heightPx = widthPx,
  omitOuterTileBorder = false
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (surface === 'prato' || surface === 'gaiola_hat') {
    const outerRadius = 1.0;
    const n = getEffectivePolarSides(state, surface);
    if (n >= 24) {
      const [cx, cy] = polarToCanvasPx([0, 0], widthPx);
      const [rx] = polarToCanvasPx([outerRadius, 0], widthPx);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.abs(rx - cx), 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const outerVerts = polygonVerticesNormalized(n, outerRadius).map((p) => polarToCanvasPx(p, widthPx));
      drawPolygonPath(ctx, outerVerts);
      ctx.stroke();
    }

    if (surface === 'prato') {
      const innerRadius = getEffectiveInnerRatio(state);
      if (n >= 24) {
        const [cx, cy] = polarToCanvasPx([0, 0], widthPx);
        const [rx] = polarToCanvasPx([innerRadius, 0], widthPx);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.abs(rx - cx), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const innerVerts = polygonVerticesNormalized(n, innerRadius).map((p) => polarToCanvasPx(p, widthPx));
        drawPolygonPath(ctx, innerVerts);
        ctx.stroke();
      }
    }

    // Raios estruturais do poligono (no Prato ou no Chapeu) se ligados
    if (state.showStructuralGrid || forWallMask) {
      const rayCount = n >= 24 ? 12 : n;
      const verts = polygonVerticesNormalized(rayCount, outerRadius).map((p) => polarToCanvasPx(p, widthPx));
      const [cx, cy] = polarToCanvasPx([0, 0], widthPx);
      if (!forWallMask) {
        ctx.save();
        ctx.globalAlpha = surface === 'gaiola_hat' ? 0.55 : 0.25;
        ctx.lineWidth = Math.max(1, lineWidth * 0.65);
      }
      if (surface === 'gaiola_hat' || forWallMask === false) {
        for (const [vx, vy] of verts) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(vx, vy);
          ctx.stroke();
        }
      }
      if (!forWallMask) ctx.restore();
    }
  } else {
    // gaiola_side | cesto_cup
    const biscoitoBounds =
      surface === 'gaiola_side' && state.tipo === 'biscoito' ? getBiscoitoLateralBandBounds(state) : null;
    if (biscoitoBounds?.is3DCutout) {
      if (!omitOuterTileBorder || forWallMask) {
        const [bx0, by1] = squareToCanvasPx([0, biscoitoBounds.bandBottomV], widthPx, 0.03, heightPx);
        const [bx1, by0] = squareToCanvasPx([1, biscoitoBounds.bandTopV], widthPx, 0.03, heightPx);
        ctx.save();
        ctx.strokeStyle = forWallMask ? color : '#38bdf8';
        ctx.lineWidth = lineWidth;
        if (biscoitoBounds.modelType === 'livre_recorte' && !forWallMask) {
          ctx.setLineDash([5, 4]);
        }
        ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);
        ctx.restore();
      }

      if (!omitOuterTileBorder || forWallMask || state.vectorOnly) {
        const polys = getBiscoito3DSilhouettePolygons(biscoitoBounds);
        for (let pi = 1; pi < polys.length; pi += 1) {
          const poly = polys[pi];
          if (poly.length < 3) continue;
          ctx.beginPath();
          const first = squareToCanvasPx(poly[0], widthPx, 0.03, heightPx);
          ctx.moveTo(first[0], first[1]);
          for (let k = 1; k < poly.length; k += 1) {
            const pt = squareToCanvasPx(poly[k], widthPx, 0.03, heightPx);
            ctx.lineTo(pt[0], pt[1]);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    } else if (!omitOuterTileBorder || forWallMask) {
      const [x0, y1] = squareToCanvasPx([0, 0], widthPx, 0.03, heightPx);
      const [x1, y0] = squareToCanvasPx([1, 1], widthPx, 0.03, heightPx);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }

    if (surface === 'cesto_cup' && state.biscoitoConfig?.cestoShape === 'pointed' && state.showStructuralGrid && !forWallMask) {
      const tipRatio = getCestoPointTipRatio(state.biscoitoConfig);
      const valleyV = 1 - tipRatio;
      const bottomInset = getCestoTrapezoidBottomInset(state.biscoitoConfig);
      const valleyInset = bottomInset * tipRatio;
      const [vx0, vy] = squareToCanvasPx([valleyInset, valleyV], widthPx, 0.03, heightPx);
      const [pxMid, pyTop] = squareToCanvasPx([0.5, 1], widthPx, 0.03, heightPx);
      const [vx1] = squareToCanvasPx([1 - valleyInset, valleyV], widthPx, 0.03, heightPx);
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(1.8, lineWidth * 0.9);
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(vx0, vy);
      ctx.lineTo(pxMid, pyTop);
      ctx.lineTo(vx1, vy);
      ctx.stroke();
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(vx0, vy);
      ctx.lineTo(vx1, vy);
      ctx.stroke();
      ctx.restore();
    }

    if (state.showStructuralGrid && !(forWallMask && (surface === 'cesto_cup' || state.tipo === 'biscoito'))) {
      ctx.save();
      if (surface === 'cesto_cup' || state.tipo === 'biscoito') {
        ctx.globalAlpha = 0.22;
      }
      const [gx0] = squareToCanvasPx([0, 0], widthPx, 0.03, heightPx);
      const [gx1] = squareToCanvasPx([1, 1], widthPx, 0.03, heightPx);
      const divs = Math.max(1, Math.min(12, Math.round(state.gaiolaDivisoes)));
      for (let i = 1; i < divs; i += 1) {
        const [, py] = squareToCanvasPx([0, i / divs], widthPx, 0.03, heightPx);
        ctx.beginPath();
        ctx.moveTo(gx0, py);
        ctx.lineTo(gx1, py);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawStrokesLayer(
  ctx: CanvasRenderingContext2D,
  surface: EditorSurface,
  state: GaiolaPratoState,
  strokes: GaiolaPratoStroke[],
  widthPx: number,
  forceBlack: boolean,
  heightPx = widthPx
) {
  const scaleFactor = Math.min(widthPx, heightPx) / 420;
  const effectiveSides = getEffectivePolarSides(state, surface);
  for (const stroke of strokes) {
    const polylines = strokeToPolylines(stroke, surface, effectiveSides);
    if (polylines.length === 0) continue;
    ctx.save();
    ctx.strokeStyle = forceBlack ? '#000000' : stroke.color || '#111827';
    ctx.lineWidth = Math.max(1.5, stroke.width * scaleFactor);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (!forceBlack) {
      if (stroke.lineStyle === 'dashed') {
        ctx.setLineDash([Math.max(5, stroke.width * 2.3 * scaleFactor), Math.max(4, stroke.width * 1.7 * scaleFactor)]);
      } else if (stroke.lineStyle === 'dotted') {
        ctx.setLineDash([1.2 * scaleFactor, Math.max(4, stroke.width * 2.1 * scaleFactor)]);
      } else {
        ctx.setLineDash([]);
      }
    } else {
      ctx.setLineDash([]);
    }

    for (const poly of polylines) {
      if (poly.length < 2) continue;
      ctx.beginPath();
      const first =
        isSquareSurface(surface) ? squareToCanvasPx(poly[0], widthPx, 0.03, heightPx) : polarToCanvasPx(poly[0], widthPx);
      ctx.moveTo(first[0], first[1]);
      for (let i = 1; i < poly.length; i += 1) {
        const pt =
          isSquareSurface(surface) ? squareToCanvasPx(poly[i], widthPx, 0.03, heightPx) : polarToCanvasPx(poly[i], widthPx);
        ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Preenche regioes fechadas usando mascara de paredes (linhas + bordas). */
function applyFloodFills(
  ctx: CanvasRenderingContext2D,
  surface: EditorSurface,
  state: GaiolaPratoState,
  strokes: GaiolaPratoStroke[],
  fills: GaiolaPratoFill[],
  widthPx: number,
  heightPx = widthPx
) {
  if (fills.length === 0) return;

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = widthPx;
  maskCanvas.height = heightPx;
  const maskCtx = maskCanvas.getContext('2d');
  if (!maskCtx) return;

  maskCtx.clearRect(0, 0, widthPx, heightPx);
  // Parede estrutural ligeiramente mais espessa para fechar cantos de rabiscos/quadrados sem vazar cor
  const wallWidth = Math.max(3, (state.strokeWidth || 3) * (Math.min(widthPx, heightPx) / 420) + 1.5);
  drawStructuralLines(maskCtx, surface, state, widthPx, '#000000', wallWidth, true, heightPx);
  // Garante paredes solidas no mask com largura extra para evitar frestas de 1px em encontros de rabisco
  const thickenedStrokes = strokes.map((s) => ({ ...s, width: Math.max(2.5, (s.width || 3) + 1.4) }));
  drawStrokesLayer(maskCtx, surface, state, thickenedStrokes, widthPx, true, heightPx);

  const maskData = maskCtx.getImageData(0, 0, widthPx, heightPx).data;
  const total = widthPx * heightPx;
  const walls = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if (maskData[i * 4 + 3] > 20) walls[i] = 1;
  }

  const targetImg = ctx.getImageData(0, 0, widthPx, heightPx);
  const pixels = targetImg.data;
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);

  const effectiveSides = getEffectivePolarSides(state, surface);
  for (const fill of fills) {
    const rgba = hexToRgbaTuple(fill.color);
    const seedPoints =
      isSquareSurface(surface)
        ? expandSquareStrokePoints([fill.point], fill.mirrorH, fill.mirrorV).map((b) => b[0])
        : expandPolarPointsList([fill.point], effectiveSides, fill.radialSymmetry, fill.mirrorSector).map((b) => b[0]);

    for (const seedNorm of seedPoints) {
      if (!isPointInsideSurface(seedNorm, surface, effectiveSides)) continue;
      const [pxF, pyF] =
        isSquareSurface(surface)
          ? squareToCanvasPx(seedNorm, widthPx, 0.03, heightPx)
          : polarToCanvasPx(seedNorm, widthPx);
      const sx = Math.round(pxF);
      const sy = Math.round(pyF);
      if (sx < 0 || sy < 0 || sx >= widthPx || sy >= heightPx) continue;
      const startIdx = sy * widthPx + sx;
      if (walls[startIdx]) continue;

      visited.fill(0);
      let top = 0;
      stack[top++] = startIdx;
      visited[startIdx] = 1;

      while (top > 0) {
        const idx = stack[--top];
        const pOff = idx * 4;
        pixels[pOff] = rgba[0];
        pixels[pOff + 1] = rgba[1];
        pixels[pOff + 2] = rgba[2];
        pixels[pOff + 3] = 255;

        const x = idx % widthPx;
        const y = (idx - x) / widthPx;

        if (x > 0) {
          const n = idx - 1;
          if (!visited[n] && !walls[n]) {
            visited[n] = 1;
            stack[top++] = n;
          }
        }
        if (x + 1 < widthPx) {
          const n = idx + 1;
          if (!visited[n] && !walls[n]) {
            visited[n] = 1;
            stack[top++] = n;
          }
        }
        if (y > 0) {
          const n = idx - widthPx;
          if (!visited[n] && !walls[n]) {
            visited[n] = 1;
            stack[top++] = n;
          }
        }
        if (y + 1 < heightPx) {
          const n = idx + widthPx;
          if (!visited[n] && !walls[n]) {
            visited[n] = 1;
            stack[top++] = n;
          }
        }
      }
    }
  }

  ctx.putImageData(targetImg, 0, 0);
}

/** Calcula mascara de recorte externo (`1` = fora do desenho fechado / preenchido / silhueta 3D). */
function computeCustomExteriorMask(
  surface: EditorSurface,
  state: GaiolaPratoState,
  strokes: GaiolaPratoStroke[],
  fills: GaiolaPratoFill[],
  widthPx: number,
  heightPx = widthPx
): Uint8Array | null {
  const biscoitoBounds =
    surface === 'gaiola_side' && state.tipo === 'biscoito' ? getBiscoitoLateralBandBounds(state) : null;
  const isModelCutout = Boolean(biscoitoBounds?.is3DCutout && biscoitoBounds.modelType !== 'livre_recorte');
  const overlayEntry = getCachedSurfaceOverlayEntry(state.surfaceOverlays?.[surface], false);
  const hasReadyOverlay = Boolean(overlayEntry?.status === 'ready' && overlayEntry.img);

  if (strokes.length === 0 && fills.length === 0 && !isModelCutout && !hasReadyOverlay) return null;

  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = widthPx;
  wallCanvas.height = heightPx;
  const wallCtx = wallCanvas.getContext('2d');
  if (!wallCtx) return null;

  const thickenedStrokes = strokes.map((s) => ({ ...s, width: Math.max(2.5, (s.width || 3) + 1.5) }));
  drawStrokesLayer(wallCtx, surface, state, thickenedStrokes, widthPx, true, heightPx);
  if (isModelCutout && biscoitoBounds) {
    const polys = getBiscoito3DSilhouettePolygons(biscoitoBounds);
    wallCtx.save();
    wallCtx.fillStyle = '#000000';
    wallCtx.strokeStyle = '#000000';
    wallCtx.lineWidth = Math.max(2.5, (state.strokeWidth || 3) * (Math.min(widthPx, heightPx) / 420));
    for (const poly of polys) {
      if (poly.length < 3) continue;
      wallCtx.beginPath();
      const first = squareToCanvasPx(poly[0], widthPx, 0.03, heightPx);
      wallCtx.moveTo(first[0], first[1]);
      for (let i = 1; i < poly.length; i += 1) {
        const pt = squareToCanvasPx(poly[i], widthPx, 0.03, heightPx);
        wallCtx.lineTo(pt[0], pt[1]);
      }
      wallCtx.closePath();
      wallCtx.fill();
      wallCtx.stroke();
    }
    wallCtx.restore();
  }
  const wallData = wallCtx.getImageData(0, 0, widthPx, heightPx).data;

  let fillData: Uint8ClampedArray | null = null;
  if ((fills.length > 0 && !state.vectorOnly) || hasReadyOverlay) {
    const fillsCanvas = document.createElement('canvas');
    fillsCanvas.width = widthPx;
    fillsCanvas.height = heightPx;
    const fillsCtx = fillsCanvas.getContext('2d');
    if (fillsCtx) {
      if (fills.length > 0 && !state.vectorOnly) {
        applyFloodFills(fillsCtx, surface, state, strokes, fills, widthPx, heightPx);
      }
      if (hasReadyOverlay) {
        drawSurfaceUrlOverlay(fillsCtx, surface, state, widthPx, heightPx, 0.03);
      }
      fillData = fillsCtx.getImageData(0, 0, widthPx, heightPx).data;
    }
  }

  const total = widthPx * heightPx;
  const solid = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if (wallData[i * 4 + 3] > 20 || (fillData && fillData[i * 4 + 3] > 20)) {
      solid[i] = 1;
    }
  }

  const exterior = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;

  const seed = (x: number, y: number) => {
    const idx = y * widthPx + x;
    if (!solid[idx] && !exterior[idx]) {
      exterior[idx] = 1;
      stack[top++] = idx;
    }
  };

  for (let x = 0; x < widthPx; x += 1) {
    seed(x, 0);
    seed(x, heightPx - 1);
  }
  for (let y = 0; y < heightPx; y += 1) {
    seed(0, y);
    seed(widthPx - 1, y);
  }

  while (top > 0) {
    const idx = stack[--top];
    const x = idx % widthPx;
    const y = (idx - x) / widthPx;

    if (x > 0) {
      const n = idx - 1;
      if (!exterior[n] && !solid[n]) {
        exterior[n] = 1;
        stack[top++] = n;
      }
    }
    if (x + 1 < widthPx) {
      const n = idx + 1;
      if (!exterior[n] && !solid[n]) {
        exterior[n] = 1;
        stack[top++] = n;
      }
    }
    if (y > 0) {
      const n = idx - widthPx;
      if (!exterior[n] && !solid[n]) {
        exterior[n] = 1;
        stack[top++] = n;
      }
    }
    if (y + 1 < heightPx) {
      const n = idx + widthPx;
      if (!exterior[n] && !solid[n]) {
        exterior[n] = 1;
        stack[top++] = n;
      }
    }
  }

  return exterior;
}

/** Retorna a altura normalizada superior [0..1] da silhueta desenhada no Cesto para amarracao no 3D. */
export function getCestoCustomTopRatio(state: GaiolaPratoState, sizePx = 128): number {
  const cfg = state.biscoitoConfig;
  if (!cfg) return 1;
  const exterior = computeCustomExteriorMask('cesto_cup', state, cfg.cestoStrokes ?? [], cfg.cestoFills ?? [], sizePx, sizePx);
  if (!exterior) return 1;

  for (let y = 0; y < sizePx; y += 1) {
    for (let x = 0; x < sizePx; x += 1) {
      if (!exterior[y * sizePx + x]) {
        const vNorm = canvasPxToSquare(x, y, sizePx, 0.03, sizePx)[1];
        return Math.max(0.35, Math.min(1, vNorm));
      }
    }
  }
  return 1;
}

/**
 * Renderiza o desenho vetorial + preenchimento (ou modo "So o Rabisco" se `vectorOnly=true`)
 * em qualquer canvas HTML — usado no editor, na geracao de texturas 3D e na exportacao PNG/PDF.
 */
export function renderGaiolaPratoSurface(
  canvas: HTMLCanvasElement,
  surface: EditorSurface,
  state: GaiolaPratoState,
  sizePx = 512,
  options?: { transparentOutside?: boolean; omitGridHelpers?: boolean; omitOuterTileBorder?: boolean; heightPx?: number }
) {
  const wPx = sizePx;
  const hPx = options?.heightPx ?? sizePx;
  if (canvas.width !== wPx || canvas.height !== hPx) {
    canvas.width = wPx;
    canvas.height = hPx;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const strokes =
    surface === 'prato'
      ? state.pratoStrokes
      : surface === 'gaiola_side'
        ? state.sideStrokes
        : surface === 'cesto_cup'
          ? (state.biscoitoConfig?.cestoStrokes ?? [])
          : state.hatStrokes;
  const fills =
    surface === 'prato'
      ? state.pratoFills
      : surface === 'gaiola_side'
        ? state.sideFills
        : surface === 'cesto_cup'
          ? (state.biscoitoConfig?.cestoFills ?? [])
          : state.hatFills;
  const effectiveBaseColor =
    surface === 'cesto_cup'
      ? (state.biscoitoConfig?.cestoBaseColor ?? state.baseColor)
      : surface === 'gaiola_side' && state.tipo === 'biscoito'
        ? (state.biscoitoConfig?.biscoitoBaseColor ?? state.baseColor)
        : surface === 'prato' && state.tipo === 'biscoito'
          ? (state.biscoitoConfig?.biscoitoTopBaseColor ?? state.baseColor)
          : state.baseColor;
  const overlayLayer = state.surfaceOverlays?.[surface]?.layerOrder === 'back' ? 'back' : 'front';

  ctx.clearRect(0, 0, wPx, hPx);

  if (surface === 'prato' || surface === 'gaiola_hat') {
    const polarSides = getEffectivePolarSides(state, surface);
    // Area FORA do prato / chapeu fica sempre escura e bloqueada (nao se pinta fora!)
    if (!options?.transparentOutside) {
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, wPx, wPx);
    }
    ctx.save();
    if (polarSides >= 24) {
      const [cx, cy] = polarToCanvasPx([0, 0], wPx);
      const [rx] = polarToCanvasPx([1, 0], wPx);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.abs(rx - cx), 0, Math.PI * 2);
      ctx.clip();
    } else {
      const outerVerts = polygonVerticesNormalized(polarSides, 1.0).map((p) => polarToCanvasPx(p, wPx));
      drawPolygonPath(ctx, outerVerts);
      ctx.clip();
    }
    ctx.fillStyle = state.vectorOnly ? '#ffffff' : effectiveBaseColor || '#ffffff';
    ctx.fillRect(0, 0, wPx, wPx);
    if (!state.vectorOnly) {
      applyFloodFills(ctx, surface, state, strokes, fills, wPx, wPx);
    }
    if (overlayLayer === 'back') {
      drawSurfaceUrlOverlay(ctx, surface, state, wPx, wPx, 0.06);
    }
    drawStructuralLines(
      ctx,
      surface,
      options?.omitGridHelpers ? { ...state, showStructuralGrid: false } : state,
      wPx,
      state.vectorOnly ? '#000000' : '#1e293b',
      Math.max(2, (state.strokeWidth || 2.5) * (wPx / 420)),
      false,
      wPx,
      Boolean(options?.omitOuterTileBorder)
    );
    drawStrokesLayer(ctx, surface, state, strokes, wPx, state.vectorOnly, wPx);
    if (overlayLayer === 'front') {
      drawSurfaceUrlOverlay(ctx, surface, state, wPx, wPx, 0.06);
    }
    ctx.restore();

    // Contorno externo nitido por cima do clip para destacar exatamente o limite do prato/chapeu
    drawStructuralLines(
      ctx,
      surface,
      { ...state, showStructuralGrid: false },
      wPx,
      state.vectorOnly ? '#000000' : '#38bdf8',
      Math.max(2, (state.strokeWidth || 2.5) * (wPx / 420)),
      false,
      wPx,
      Boolean(options?.omitOuterTileBorder)
    );
    return;
  }

  const biscoitoBounds =
    surface === 'gaiola_side' && state.tipo === 'biscoito' ? getBiscoitoLateralBandBounds(state) : null;
  const isCustomCutoutCesto = surface === 'cesto_cup' && state.biscoitoConfig?.cestoShape === 'custom';
  const is3DCutoutBiscoito = Boolean(biscoitoBounds?.is3DCutout);
  const cutoutMask =
    isCustomCutoutCesto || is3DCutoutBiscoito
      ? computeCustomExteriorMask(surface, state, strokes, fills, wPx, hPx)
      : null;

  if (is3DCutoutBiscoito && biscoitoBounds && biscoitoBounds.modelType !== 'livre_recorte') {
    const polys = getBiscoito3DSilhouettePolygons(biscoitoBounds);
    ctx.save();
    ctx.fillStyle = state.vectorOnly ? '#ffffff' : effectiveBaseColor || '#ffffff';
    for (const poly of polys) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      const first = squareToCanvasPx(poly[0], wPx, 0.03, hPx);
      ctx.moveTo(first[0], first[1]);
      for (let i = 1; i < poly.length; i += 1) {
        const pt = squareToCanvasPx(poly[i], wPx, 0.03, hPx);
        ctx.lineTo(pt[0], pt[1]);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else if (!is3DCutoutBiscoito) {
    ctx.fillStyle = state.vectorOnly ? '#ffffff' : effectiveBaseColor || '#ffffff';
    ctx.fillRect(0, 0, wPx, hPx);
  }

  if (!state.vectorOnly) {
    applyFloodFills(ctx, surface, state, strokes, fills, wPx, hPx);
  }
  if (overlayLayer === 'back') {
    drawSurfaceUrlOverlay(ctx, surface, state, wPx, hPx, 0.03);
  }

  const suppressStructForTransparent =
    options?.transparentOutside &&
    (isCustomCutoutCesto || biscoitoBounds?.modelType === 'livre_recorte');
  if (!suppressStructForTransparent) {
    drawStructuralLines(
      ctx,
      surface,
      options?.omitGridHelpers ? { ...state, showStructuralGrid: false } : state,
      wPx,
      state.vectorOnly ? '#000000' : '#1e293b',
      Math.max(2, (state.strokeWidth || 2.5) * (Math.min(wPx, hPx) / 420)),
      false,
      hPx,
      Boolean(options?.omitOuterTileBorder)
    );
  }
  drawStrokesLayer(ctx, surface, state, strokes, wPx, state.vectorOnly, hPx);
  if (overlayLayer === 'front') {
    drawSurfaceUrlOverlay(ctx, surface, state, wPx, hPx, 0.03);
  }

  if (cutoutMask) {
    const img = ctx.getImageData(0, 0, wPx, hPx);
    const data = img.data;
    if (options?.transparentOutside) {
      for (let i = 0; i < cutoutMask.length; i += 1) {
        if (cutoutMask[i]) {
          data[i * 4 + 3] = 0;
        }
      }
    } else {
      // No editor 2D, mostra quadriculado escuro discreto indicando area recortada no 3D
      for (let y = 0; y < hPx; y += 1) {
        for (let x = 0; x < wPx; x += 1) {
          const idx = y * wPx + x;
          if (cutoutMask[idx]) {
            const checker = ((x >> 3) + (y >> 3)) & 1;
            const off = idx * 4;
            data[off] = checker ? 11 : 7;
            data[off + 1] = checker ? 18 : 11;
            data[off + 2] = checker ? 32 : 20;
            data[off + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
}

/** Gera SVG vetorial puro em escala real (cm / mm) para corte, riscagem ou leque do prato/gaiola. */
export function buildGaiolaPratoSvg(state: GaiolaPratoState, nome: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const lines: string[] = [];
  const lineStroke = (strokeColor: string) => (state.vectorOnly ? '#000000' : strokeColor || '#111827');

  if (state.tipo === 'prato') {
    const dCm = Math.max(5, state.pratoDiametroCm);
    const rCm = dCm / 2;
    const innerRCm = rCm * Math.max(0.32, Math.min(0.92, 1 - state.pratoBordaRatio));
    const pad = 4;
    const totalW = dCm + pad * 2 + rCm + 6;
    const totalH = dCm + pad * 2 + 12;
    const cx = pad + rCm;
    const cy = pad + rCm + 6;

    lines.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${totalW.toFixed(2)}cm" height="${totalH.toFixed(2)}cm" viewBox="0 0 ${totalW.toFixed(3)} ${totalH.toFixed(3)}">`);
    lines.push(`<rect x="0" y="0" width="${totalW.toFixed(3)}" height="${totalH.toFixed(3)}" fill="#ffffff"/>`);
    lines.push(`<text x="${pad}" y="5" font-family="Arial, sans-serif" font-size="2.2" font-weight="bold" fill="#0f172a">${esc(nome || 'Prato')} — Escala Real (${dCm.toFixed(1)} cm · ${state.sides >= 24 ? 'Redondo' : `${state.sides} lados`})</text>`);

    if (state.sides >= 24) {
      lines.push(`<circle cx="${cx}" cy="${cy}" r="${rCm}" fill="none" stroke="#000000" stroke-width="0.12"/>`);
      lines.push(`<circle cx="${cx}" cy="${cy}" r="${innerRCm}" fill="none" stroke="#000000" stroke-width="0.1"/>`);
    } else {
      const oPts = polygonVerticesNormalized(state.sides, rCm).map(([x, y]) => `${(cx + x).toFixed(3)},${(cy + y).toFixed(3)}`).join(' ');
      const iPts = polygonVerticesNormalized(state.sides, innerRCm).map(([x, y]) => `${(cx + x).toFixed(3)},${(cy + y).toFixed(3)}`).join(' ');
      lines.push(`<polygon points="${oPts}" fill="none" stroke="#000000" stroke-width="0.12"/>`);
      lines.push(`<polygon points="${iPts}" fill="none" stroke="#000000" stroke-width="0.1"/>`);
    }

    for (const stroke of state.pratoStrokes) {
      for (const poly of strokeToPolylines(stroke, 'prato', state.sides)) {
        const ptsAttr = poly.map(([x, y]) => `${(cx + x * rCm).toFixed(3)},${(cy + y * rCm).toFixed(3)}`).join(' ');
        lines.push(`<polyline points="${ptsAttr}" fill="none" stroke="${esc(lineStroke(stroke.color))}" stroke-width="${Math.max(0.06, stroke.width * 0.04).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
    }

    // Setor individual ("Leque do Prato" = 1/N para risco/corte)
    const secX = pad + dCm + 6;
    const secY = cy + rCm * 0.4;
    const n = state.sides >= 24 ? 12 : state.sides;
    const halfAngle = Math.PI / n;
    const p1x = secX + Math.sin(-halfAngle) * rCm;
    const p1y = secY - Math.cos(-halfAngle) * rCm;
    const p2x = secX + Math.sin(halfAngle) * rCm;
    const p2y = secY - Math.cos(halfAngle) * rCm;
    lines.push(`<polygon points="${secX},${secY} ${p1x.toFixed(3)},${p1y.toFixed(3)} ${p2x.toFixed(3)},${p2y.toFixed(3)}" fill="none" stroke="#2563eb" stroke-width="0.1" stroke-dasharray="0.4,0.3"/>`);
    lines.push(`<text x="${secX - 4}" y="${secY + 3.5}" font-family="Arial, sans-serif" font-size="1.5" fill="#1e293b">Leque do Prato (1/${n}) · Raio ${rCm.toFixed(1)} cm</text>`);
    lines.push('</svg>');
    return lines.join('\n');
  }

  // Gaiola: largura total -> largura da face = diametro * sin(pi / sides)
  const n = state.sides >= 24 ? 8 : Math.max(3, state.sides);
  const dCm = Math.max(10, state.gaiolaLarguraCm);
  const faceW = dCm * Math.sin(Math.PI / n);
  const faceH = Math.max(10, state.gaiolaAlturaCm);
  const hatR = (dCm / 2) * 1.15;
  const totalW = Math.max(faceW * n + 8, hatR * 2 + 10);
  const totalH = faceH + hatR * 2 + 18;
  const startX = 4;
  const sideY = 10;

  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${totalW.toFixed(2)}cm" height="${totalH.toFixed(2)}cm" viewBox="0 0 ${totalW.toFixed(3)} ${totalH.toFixed(3)}">`);
  lines.push(`<rect x="0" y="0" width="${totalW.toFixed(3)}" height="${totalH.toFixed(3)}" fill="#ffffff"/>`);
  lines.push(`<text x="4" y="5" font-family="Arial, sans-serif" font-size="2.2" font-weight="bold" fill="#0f172a">${esc(nome || 'Gaiola')} — ${n} Partes (${faceW.toFixed(1)} × ${faceH.toFixed(1)} cm cada) + Chapéu (Alt. ${state.chapeuAlturaCm.toFixed(1)} cm)</text>`);

  for (let s = 0; s < n; s += 1) {
    const fx = startX + s * faceW;
    lines.push(`<rect x="${fx.toFixed(3)}" y="${sideY}" width="${faceW.toFixed(3)}" height="${faceH.toFixed(3)}" fill="none" stroke="#000000" stroke-width="0.12"/>`);
    for (const stroke of state.sideStrokes) {
      for (const poly of strokeToPolylines(stroke, 'gaiola_side', n)) {
        const ptsAttr = poly.map(([u, v]) => `${(fx + u * faceW).toFixed(3)},${(sideY + (1 - v) * faceH).toFixed(3)}`).join(' ');
        lines.push(`<polyline points="${ptsAttr}" fill="none" stroke="${esc(lineStroke(stroke.color))}" stroke-width="${Math.max(0.06, stroke.width * 0.04).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
    }
  }

  // Chapeu da 1a Gaiola
  const hCx = startX + hatR;
  const hCy = sideY + faceH + 6 + hatR;
  const hatVerts = polygonVerticesNormalized(n, hatR).map(([x, y]) => `${(hCx + x).toFixed(3)},${(hCy + y).toFixed(3)}`).join(' ');
  lines.push(`<polygon points="${hatVerts}" fill="none" stroke="#000000" stroke-width="0.12"/>`);
  for (const stroke of state.hatStrokes) {
    for (const poly of strokeToPolylines(stroke, 'gaiola_hat', n)) {
      const ptsAttr = poly.map(([x, y]) => `${(hCx + x * hatR).toFixed(3)},${(hCy + y * hatR).toFixed(3)}`).join(' ');
      lines.push(`<polyline points="${ptsAttr}" fill="none" stroke="${esc(lineStroke(stroke.color))}" stroke-width="${Math.max(0.06, stroke.width * 0.04).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
  }
  lines.push('</svg>');
  return lines.join('\n');
}
