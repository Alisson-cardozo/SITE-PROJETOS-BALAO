import type {
  GaiolaPratoFill,
  GaiolaPratoState,
  GaiolaPratoStroke,
  PipaArtworkOverlay,
  PipaConfig,
  PipaModelType,
  PipaTaqueadoConfig,
} from '../types';
import { createInitialGaiolaPratoState } from './gaiolaPratoEngine';

export interface PipaPresetSpec {
  id: string;
  modelType: PipaModelType;
  label: string;
  subtitle: string;
  apply: () => PipaConfig;
}

export interface PipaGeometryResult {
  heightCm: number;
  widthCm: number;
  bicoCm: number;
  caixaCm: number;
  rabetaCm: number;
  topYCm: number;
  bottomYCm: number;
  /** Y onde comeca o papel / arte / molde (topYCm na Pipa normal; 0 na Raia e Peixinho). */
  paperTopYCm: number;
  paperHeightCm: number;
  topHalfSpanCm: number;
  bottomHalfSpanCm: number;
  sideTopCm: number;
  sideMidCm: number;
  sideBotCm: number;
  areaCm2: number;
  /** Poligono completo da armacao/linhas da pipa (inclui o bico aberto). */
  frameOutlineCm: Array<[number, number]>;
  /** Poligono util onde pega papel, desenho, taqueado e molde de corte. */
  outlineCm: Array<[number, number]>;
  /** Poligono externo expandido pela bainhaCm em volta do papel (outlineCm). */
  outerCutCm: Array<[number, number]>;
  estiranteAlturaCm: number;
  rabiolaMetros: number;
  topBowCm: [[number, number], [number, number], [number, number]];
  bottomBowCm: [[number, number], [number, number], [number, number]] | null;
}

export interface PipaColorSummaryItem {
  color: string;
  count: number;
  pct: number;
  sheets50x50: number;
  sheets70x50: number;
}

export type PipaTaqueadoPresetId =
  | 'xadrez_classico'
  | 'xadrez_tricolor'
  | 'radial_bicolor'
  | 'losango_ouro'
  | 'escada_fogo'
  | 'chevron_duplo'
  | 'piramide_azul'
  | 'arco_iris'
  | 'listras_diag'
  | 'cruz_malta'
  | 'neon_cyber'
  | 'limpo';

export const PIPA_TAQUEADO_PRESET_ITEMS: Array<{
  id: PipaTaqueadoPresetId;
  label: string;
  palette: string[];
}> = [
  { id: 'xadrez_classico', label: 'Xadrez Clássico', palette: ['#ef4444', '#ffffff', '#111827'] },
  { id: 'xadrez_tricolor', label: 'Xadrez 3 Cores', palette: ['#2563eb', '#facc15', '#ffffff'] },
  { id: 'radial_bicolor', label: 'Radial Colorido', palette: ['#06b6d4', '#ef4444', '#111827'] },
  { id: 'losango_ouro', label: 'Losango Ouro', palette: ['#facc15', '#111827', '#2563eb'] },
  { id: 'escada_fogo', label: 'Escada Fogo', palette: ['#ef4444', '#f97316', '#facc15'] },
  { id: 'chevron_duplo', label: 'Chevron (Setas V)', palette: ['#22c55e', '#facc15', '#111827'] },
  { id: 'piramide_azul', label: 'Pirâmide Azul', palette: ['#0284c7', '#38bdf8', '#ffffff'] },
  { id: 'arco_iris', label: 'Arco-Íris Vertical', palette: ['#ef4444', '#facc15', '#22c55e', '#2563eb'] },
  { id: 'listras_diag', label: 'Listras Diagonais', palette: ['#9333ea', '#facc15', '#ffffff'] },
  { id: 'cruz_malta', label: 'Cruz Central', palette: ['#111827', '#ef4444', '#ffffff'] },
  { id: 'neon_cyber', label: 'Mosaico Neon', palette: ['#ec4899', '#06b6d4', '#111827'] },
  { id: 'limpo', label: 'Limpar (Branco)', palette: ['#ffffff'] },
];

export type PipaGeometricPresetId =
  | 'cruz_quadrante'
  | 'setas_v'
  | 'diamante_central'
  | 'faixas_horiz'
  | 'raios_topo'
  | 'estrela_x'
  | 'chevron_triplo'
  | 'diag_cruzado'
  | 'grade_3x3'
  | 'ampulheta';

export const PIPA_GEOMETRIC_PRESET_ITEMS: Array<{ id: PipaGeometricPresetId; label: string }> = [
  { id: 'cruz_quadrante', label: 'Cruz / 4 Partes' },
  { id: 'setas_v', label: 'Setas em V' },
  { id: 'diamante_central', label: 'Diamante Central' },
  { id: 'faixas_horiz', label: 'Faixas Horizontais' },
  { id: 'raios_topo', label: 'Raios do Topo' },
  { id: 'estrela_x', label: 'Estrela em X' },
  { id: 'chevron_triplo', label: 'Chevrão Triplo' },
  { id: 'diag_cruzado', label: 'Diagonais Cruzadas' },
  { id: 'grade_3x3', label: 'Grade 3×3' },
  { id: 'ampulheta', label: 'Ampulheta / Asas' },
];

export type PipaColoredGeoId =
  | 'geo_brasil'
  | 'geo_rubro_negro'
  | 'geo_diamante_ouro'
  | 'geo_setas_fogo'
  | 'geo_cruz_azul'
  | 'geo_v_neon'
  | 'geo_diagonal_x'
  | 'geo_asa_mariposa'
  | 'geo_sol_nascente'
  | 'geo_xadrez_geom';

export const PIPA_COLORED_GEO_ITEMS: Array<{ id: PipaColoredGeoId; label: string; palette: string[] }> = [
  { id: 'geo_brasil', label: 'Brasil Clássico', palette: ['#22c55e', '#facc15', '#2563eb'] },
  { id: 'geo_rubro_negro', label: 'Rubro-Negro', palette: ['#ef4444', '#111827', '#ffffff'] },
  { id: 'geo_diamante_ouro', label: 'Diamante Ouro', palette: ['#facc15', '#111827', '#ffffff'] },
  { id: 'geo_setas_fogo', label: 'Setas de Fogo', palette: ['#ef4444', '#f97316', '#facc15'] },
  { id: 'geo_cruz_azul', label: 'Cruz & Raios Azul', palette: ['#2563eb', '#38bdf8', '#ffffff'] },
  { id: 'geo_v_neon', label: 'V Duplo Neon', palette: ['#ec4899', '#06b6d4', '#111827'] },
  { id: 'geo_diagonal_x', label: 'Corte em X', palette: ['#9333ea', '#facc15', '#ffffff'] },
  { id: 'geo_asa_mariposa', label: 'Asas Bicolor', palette: ['#ef4444', '#2563eb', '#ffffff'] },
  { id: 'geo_sol_nascente', label: 'Raios Solares', palette: ['#f97316', '#facc15', '#ffffff'] },
  { id: 'geo_xadrez_geom', label: 'Grade Geométrica', palette: ['#111827', '#06b6d4', '#ffffff'] },
];

export function buildStarterTaqueadoPreset(
  presetId: PipaTaqueadoPresetId,
  cols = 12,
  rows = 12
): PipaTaqueadoConfig {
  const safeCols = Math.max(4, Math.min(32, cols));
  const safeRows = Math.max(4, Math.min(40, rows));
  const cells = Array<string>(safeCols * safeRows).fill('#ffffff');

  for (let r = 0; r < safeRows; r += 1) {
    for (let c = 0; c < safeCols; c += 1) {
      const idx = r * safeCols + c;
      const distX = Math.abs(c + 0.5 - safeCols / 2) / (safeCols / 2);
      const distY = Math.abs(r + 0.5 - safeRows / 2) / (safeRows / 2);
      const mirC = Math.min(c, safeCols - 1 - c);

      if (presetId === 'xadrez_classico') {
        cells[idx] = (r + c) % 2 === 0 ? '#ef4444' : '#ffffff';
      } else if (presetId === 'xadrez_tricolor') {
        const pal = ['#2563eb', '#facc15', '#ffffff'];
        cells[idx] = pal[(r + c) % pal.length];
      } else if (presetId === 'radial_bicolor') {
        const pal = ['#06b6d4', '#ef4444', '#111827', '#ffffff'];
        cells[idx] = pal[(r + Math.floor(distX * 4)) % pal.length];
      } else if (presetId === 'losango_ouro') {
        const d = distX + distY;
        if (d < 0.45) cells[idx] = '#facc15';
        else if (d < 0.85) cells[idx] = '#111827';
        else if (d < 1.2) cells[idx] = '#2563eb';
        else cells[idx] = '#ffffff';
      } else if (presetId === 'escada_fogo') {
        const pal = ['#ef4444', '#f97316', '#facc15', '#111827'];
        cells[idx] = pal[(mirC + r) % pal.length];
      } else if (presetId === 'chevron_duplo') {
        const band = (r + mirC) % 4;
        cells[idx] = band === 0 ? '#22c55e' : band === 1 ? '#facc15' : band === 2 ? '#111827' : '#ffffff';
      } else if (presetId === 'piramide_azul') {
        const band = (safeRows - 1 - r + mirC) % 3;
        cells[idx] = band === 0 ? '#0284c7' : band === 1 ? '#38bdf8' : '#ffffff';
      } else if (presetId === 'arco_iris') {
        const pal = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#2563eb', '#9333ea'];
        cells[idx] = pal[mirC % pal.length];
      } else if (presetId === 'listras_diag') {
        const pal = ['#9333ea', '#facc15', '#ffffff'];
        cells[idx] = pal[(c + r) % pal.length];
      } else if (presetId === 'cruz_malta') {
        const isCenterCol = Math.abs(c + 0.5 - safeCols / 2) <= 1;
        const isCenterRow = Math.abs(r + 0.5 - safeRows / 2) <= 1;
        if (isCenterCol || isCenterRow) cells[idx] = '#111827';
        else cells[idx] = (r + c) % 2 === 0 ? '#ef4444' : '#ffffff';
      } else if (presetId === 'neon_cyber') {
        const d = (r * 2 + mirC) % 4;
        cells[idx] = d === 0 ? '#ec4899' : d === 1 ? '#06b6d4' : d === 2 ? '#111827' : '#facc15';
      }
    }
  }

  return {
    cols: safeCols,
    rows: safeRows,
    cells,
    mirrorSymmetry: true,
    showGrid: true,
    showNumbers: false,
    keepBicoSolid: false,
    bicoColor: '#ffffff',
  };
}

export function buildPipaGeometricPresetStrokes(
  presetId: PipaGeometricPresetId,
  color = '#111827',
  width = 3
): GaiolaPratoStroke[] {
  const mk = (id: string, points: Array<[number, number]>, mirrorH = true): GaiolaPratoStroke => ({
    id: `gp_${id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    tool: 'line',
    points,
    color,
    width,
    mirrorH,
  });

  if (presetId === 'cruz_quadrante') {
    return [mk('v', [[0.5, 0], [0.5, 1]], false), mk('h', [[0, 0.48], [1, 0.48]], false)];
  }
  if (presetId === 'setas_v') {
    return [
      mk('s1', [[0.5, 0.16], [0.05, 0.42]], true),
      mk('s2', [[0.5, 0.42], [0.08, 0.68]], true),
      mk('s3', [[0.5, 0.68], [0.24, 0.88]], true),
    ];
  }
  if (presetId === 'diamante_central') {
    return [
      mk('d1', [[0.5, 0.08], [0.16, 0.46]], true),
      mk('d2', [[0.16, 0.46], [0.5, 0.84]], true),
      mk('h', [[0, 0.46], [1, 0.46]], false),
    ];
  }
  if (presetId === 'faixas_horiz') {
    return [
      mk('f1', [[0, 0.25], [1, 0.25]], false),
      mk('f2', [[0, 0.50], [1, 0.50]], false),
      mk('f3', [[0, 0.75], [1, 0.75]], false),
    ];
  }
  if (presetId === 'raios_topo') {
    return [
      mk('r1', [[0.5, 0], [0.12, 0.55]], true),
      mk('r2', [[0.5, 0], [0.3, 0.88]], true),
      mk('r3', [[0.5, 0], [0.5, 1]], false),
    ];
  }
  if (presetId === 'estrela_x') {
    return [
      mk('x1', [[0.06, 0.04], [0.94, 0.82]], false),
      mk('x2', [[0.94, 0.04], [0.06, 0.82]], false),
      mk('vc', [[0.5, 0], [0.5, 1]], false),
    ];
  }
  if (presetId === 'chevron_triplo') {
    return [
      mk('c1', [[0, 0.22], [0.5, 0.06]], true),
      mk('c2', [[0, 0.48], [0.5, 0.30]], true),
      mk('c3', [[0.12, 0.74], [0.5, 0.56]], true),
    ];
  }
  if (presetId === 'diag_cruzado') {
    return [
      mk('dx1', [[0, 0.22], [1, 0.70]], false),
      mk('dx2', [[1, 0.22], [0, 0.70]], false),
      mk('h', [[0, 0.46], [1, 0.46]], false),
    ];
  }
  if (presetId === 'grade_3x3') {
    return [
      mk('v1', [[0.33, 0], [0.33, 1]], false),
      mk('v2', [[0.67, 0], [0.67, 1]], false),
      mk('h1', [[0, 0.33], [1, 0.33]], false),
      mk('h2', [[0, 0.67], [1, 0.67]], false),
    ];
  }
  return [
    mk('a1', [[0.05, 0.05], [0.5, 0.48]], true),
    mk('a2', [[0.5, 0.48], [0.18, 0.84]], true),
    mk('h', [[0, 0.48], [1, 0.48]], false),
  ];
}

export function buildColoredGeoPreset(
  presetId: PipaColoredGeoId
): { baseColor: string; strokes: GaiolaPratoStroke[]; fills: GaiolaPratoFill[] } {
  const mkFill = (id: string, point: [number, number], color: string, mirrorH = true): GaiolaPratoFill => ({
    id: `gf_${id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    point,
    color,
    mirrorH,
  });

  if (presetId === 'geo_brasil') {
    return {
      baseColor: '#22c55e',
      strokes: buildPipaGeometricPresetStrokes('diamante_central', '#0f172a', 3),
      fills: [
        mkFill('c1', [0.38, 0.32], '#facc15', true),
        mkFill('c2', [0.38, 0.60], '#2563eb', true),
      ],
    };
  }
  if (presetId === 'geo_rubro_negro') {
    return {
      baseColor: '#ffffff',
      strokes: buildPipaGeometricPresetStrokes('faixas_horiz', '#111827', 3),
      fills: [
        mkFill('rn1', [0.5, 0.12], '#ef4444', false),
        mkFill('rn2', [0.5, 0.38], '#111827', false),
        mkFill('rn3', [0.5, 0.62], '#ef4444', false),
        mkFill('rn4', [0.5, 0.85], '#111827', false),
      ],
    };
  }
  if (presetId === 'geo_diamante_ouro') {
    return {
      baseColor: '#111827',
      strokes: buildPipaGeometricPresetStrokes('diamante_central', '#facc15', 3),
      fills: [
        mkFill('do1', [0.38, 0.34], '#facc15', true),
        mkFill('do2', [0.38, 0.58], '#ffffff', true),
      ],
    };
  }
  if (presetId === 'geo_setas_fogo') {
    return {
      baseColor: '#111827',
      strokes: buildPipaGeometricPresetStrokes('setas_v', '#111827', 3),
      fills: [
        mkFill('sf1', [0.5, 0.12], '#facc15', false),
        mkFill('sf2', [0.5, 0.35], '#f97316', false),
        mkFill('sf3', [0.5, 0.60], '#ef4444', false),
      ],
    };
  }
  if (presetId === 'geo_cruz_azul') {
    return {
      baseColor: '#ffffff',
      strokes: buildPipaGeometricPresetStrokes('cruz_quadrante', '#0f172a', 3),
      fills: [
        mkFill('ca1', [0.3, 0.24], '#2563eb', false),
        mkFill('ca2', [0.7, 0.65], '#38bdf8', false),
      ],
    };
  }
  if (presetId === 'geo_v_neon') {
    return {
      baseColor: '#111827',
      strokes: buildPipaGeometricPresetStrokes('chevron_triplo', '#ffffff', 3),
      fills: [
        mkFill('vn1', [0.5, 0.04], '#ec4899', false),
        mkFill('vn2', [0.5, 0.26], '#06b6d4', false),
        mkFill('vn3', [0.5, 0.52], '#ec4899', false),
      ],
    };
  }
  if (presetId === 'geo_diagonal_x') {
    return {
      baseColor: '#ffffff',
      strokes: buildPipaGeometricPresetStrokes('estrela_x', '#111827', 3),
      fills: [
        mkFill('dx1', [0.28, 0.34], '#9333ea', true),
        mkFill('dx2', [0.5, 0.14], '#facc15', false),
      ],
    };
  }
  if (presetId === 'geo_asa_mariposa') {
    return {
      baseColor: '#ffffff',
      strokes: buildPipaGeometricPresetStrokes('ampulheta', '#0f172a', 3),
      fills: [
        mkFill('am1', [0.18, 0.36], '#ef4444', false),
        mkFill('am2', [0.82, 0.36], '#2563eb', false),
      ],
    };
  }
  if (presetId === 'geo_sol_nascente') {
    return {
      baseColor: '#ffffff',
      strokes: buildPipaGeometricPresetStrokes('raios_topo', '#111827', 3),
      fills: [
        mkFill('sn1', [0.42, 0.52], '#facc15', true),
        mkFill('sn2', [0.26, 0.38], '#f97316', true),
      ],
    };
  }
  return {
    baseColor: '#ffffff',
    strokes: buildPipaGeometricPresetStrokes('grade_3x3', '#0f172a', 2.5),
    fills: [
      mkFill('xg1', [0.5, 0.16], '#06b6d4', false),
      mkFill('xg2', [0.2, 0.5], '#111827', true),
      mkFill('xg3', [0.5, 0.82], '#06b6d4', false),
    ],
  };
}

export const PIPA_PRESETS: PipaPresetSpec[] = [
  {
    id: 'pipa-murcha-55',
    modelType: 'pipa',
    label: 'Pipa Murcha 55 cm',
    subtitle: 'Pipa normal (papel da 1ª vareta p/ baixo) · Bambu + Fibra 1.6 / 1.4 mm',
    apply: () => ({
      modelType: 'pipa',
      presetId: 'pipa-murcha-55',
      centralRod: { material: 'bambu', thicknessMm: 3.0, lengthCm: 55 },
      topRod: { material: 'fibra', thicknessMm: 1.6, lengthCm: 41 },
      topSpanCm: 38,
      topCurveCm: 0,
      bicoCm: 17,
      bottomRod: { material: 'fibra', thicknessMm: 1.4, lengthCm: 40 },
      bottomSpanCm: 34,
      bottomCurveCm: 0,
      caixaCm: 18,
      tailCurveCm: 0,
      artMode: 'taqueado',
      mirrorSymmetry: true,
      strokes: [],
      fills: [],
      taqueado: buildStarterTaqueadoPreset('xadrez_classico', 10, 10),
      baseColor: '#ffffff',
      strokeColor: '#ef4444',
      strokeWidth: 3,
      bainhaCm: 1.0,
      tacoSeamCm: 0.5,
      paperOnlyBelowTopRod: true,
      showRodsInPreview: true,
      showRabiolaPreview: true,
      paperSheetSize: '50x50',
    }),
  },
  {
    id: 'pipa-corte-60',
    modelType: 'pipa',
    label: 'Pipa Taqueada 60 cm',
    subtitle: 'Corte clássico · Central 60 cm · Caixa 18,4 cm',
    apply: () => ({
      modelType: 'pipa',
      presetId: 'pipa-corte-60',
      centralRod: { material: 'bambu', thicknessMm: 3.2, lengthCm: 60 },
      topRod: { material: 'fibra', thicknessMm: 1.8, lengthCm: 45 },
      topSpanCm: 44,
      topCurveCm: 0,
      bicoCm: 23.6,
      bottomRod: { material: 'fibra', thicknessMm: 1.6, lengthCm: 40.2 },
      bottomSpanCm: 38,
      bottomCurveCm: 0,
      caixaCm: 18.4,
      tailCurveCm: 0,
      artMode: 'taqueado',
      mirrorSymmetry: true,
      strokes: [],
      fills: [],
      taqueado: buildStarterTaqueadoPreset('radial_bicolor', 12, 12),
      baseColor: '#ffffff',
      strokeColor: '#06b6d4',
      strokeWidth: 3,
      bainhaCm: 1.0,
      tacoSeamCm: 0.5,
      paperOnlyBelowTopRod: true,
      showRodsInPreview: true,
      showRabiolaPreview: true,
      paperSheetSize: '70x50',
    }),
  },
  {
    id: 'pipa-gt-70',
    modelType: 'pipa',
    label: 'Pipa GT / Carioca 70 cm',
    subtitle: 'Porte médio/grande · Fibra 2.0 / 1.8 mm',
    apply: () => ({
      modelType: 'pipa',
      presetId: 'pipa-gt-70',
      centralRod: { material: 'bambu', thicknessMm: 3.5, lengthCm: 70 },
      topRod: { material: 'fibra', thicknessMm: 2.0, lengthCm: 53 },
      topSpanCm: 49,
      topCurveCm: 0,
      bicoCm: 20,
      bottomRod: { material: 'fibra', thicknessMm: 1.8, lengthCm: 51 },
      bottomSpanCm: 44,
      bottomCurveCm: 0,
      caixaCm: 25,
      tailCurveCm: 0,
      artMode: 'taqueado',
      mirrorSymmetry: true,
      strokes: [],
      fills: [],
      taqueado: buildStarterTaqueadoPreset('losango_ouro', 12, 14),
      baseColor: '#ffffff',
      strokeColor: '#facc15',
      strokeWidth: 3,
      bainhaCm: 1.0,
      tacoSeamCm: 0.5,
      paperOnlyBelowTopRod: true,
      showRodsInPreview: true,
      showRabiolaPreview: true,
      paperSheetSize: '70x50',
    }),
  },
  {
    id: 'pipa-tradicional-80',
    modelType: 'pipa',
    label: 'Pipa Tradicional 80 cm',
    subtitle: 'Varetas 50×50 cm · Caixa 21,6 cm · Ponta 26,3 cm',
    apply: () => {
      const geo = buildColoredGeoPreset('geo_rubro_negro');
      return {
        modelType: 'pipa',
        presetId: 'pipa-tradicional-80',
        centralRod: { material: 'bambu', thicknessMm: 4.0, lengthCm: 80 },
        topRod: { material: 'bambu', thicknessMm: 2.5, lengthCm: 50 },
        topSpanCm: 50,
        topCurveCm: 0,
        bicoCm: 32.1,
        bottomRod: { material: 'bambu', thicknessMm: 2.2, lengthCm: 50 },
        bottomSpanCm: 46,
        bottomCurveCm: 0,
        caixaCm: 21.6,
        tailCurveCm: 0,
        artMode: 'geometric',
        mirrorSymmetry: true,
        strokes: geo.strokes,
        fills: geo.fills,
        taqueado: buildStarterTaqueadoPreset('xadrez_classico', 12, 14),
        baseColor: geo.baseColor,
        strokeColor: '#111827',
        strokeWidth: 3,
        bainhaCm: 1.0,
        tacoSeamCm: 0.5,
        paperOnlyBelowTopRod: true,
        showRodsInPreview: true,
        showRabiolaPreview: true,
        paperSheetSize: '70x50',
      };
    },
  },
  {
    id: 'raia-pe-de-pato',
    modelType: 'raia',
    label: 'Raia Pé de Pato 47,5 cm',
    subtitle: 'Central Bambu 2.5mm · Enverga Fibra 56,5cm 2.0mm',
    apply: () => ({
      modelType: 'raia',
      presetId: 'raia-pe-de-pato',
      centralRod: { material: 'bambu', thicknessMm: 2.5, lengthCm: 47.5 },
      topRod: { material: 'fibra', thicknessMm: 2.0, lengthCm: 56.5 },
      topSpanCm: 50,
      topCurveCm: 6.0,
      bicoCm: 21,
      bottomRod: { material: 'fibra', thicknessMm: 1.6, lengthCm: 0 },
      bottomSpanCm: 0,
      bottomCurveCm: 0,
      caixaCm: 0,
      tailCurveCm: 0,
      artMode: 'geometric',
      mirrorSymmetry: true,
      strokes: buildPipaGeometricPresetStrokes('setas_v', '#facc15', 3),
      fills: [
        { id: 'rf1', point: [0.5, 0.25], color: '#111827', mirrorH: false },
        { id: 'rf2', point: [0.5, 0.6], color: '#ef4444', mirrorH: false },
      ],
      taqueado: buildStarterTaqueadoPreset('xadrez_classico', 12, 12),
      baseColor: '#111827',
      strokeColor: '#facc15',
      strokeWidth: 3,
      bainhaCm: 1.0,
      tacoSeamCm: 0.5,
      paperOnlyBelowTopRod: false,
      showRodsInPreview: true,
      showRabiolaPreview: true,
      paperSheetSize: '50x50',
    }),
  },
  {
    id: 'raia-classica-50',
    modelType: 'raia',
    label: 'Raia Clássica 50 cm',
    subtitle: 'Enverga Fibra 58 cm · Abertura 52 cm',
    apply: () => ({
      modelType: 'raia',
      presetId: 'raia-classica-50',
      centralRod: { material: 'bambu', thicknessMm: 3.0, lengthCm: 50 },
      topRod: { material: 'fibra', thicknessMm: 2.0, lengthCm: 58 },
      topSpanCm: 52,
      topCurveCm: 5.5,
      bicoCm: 20,
      bottomRod: { material: 'fibra', thicknessMm: 1.6, lengthCm: 0 },
      bottomSpanCm: 0,
      bottomCurveCm: 0,
      caixaCm: 0,
      tailCurveCm: 0,
      artMode: 'taqueado',
      mirrorSymmetry: true,
      strokes: [],
      fills: [],
      taqueado: buildStarterTaqueadoPreset('escada_fogo', 12, 12),
      baseColor: '#ffffff',
      strokeColor: '#ef4444',
      strokeWidth: 3,
      bainhaCm: 1.0,
      tacoSeamCm: 0.5,
      paperOnlyBelowTopRod: false,
      showRodsInPreview: true,
      showRabiolaPreview: true,
      paperSheetSize: '70x50',
    }),
  },
  {
    id: 'peixinho-diamante-51',
    modelType: 'peixinho',
    label: 'Peixinho Diamante 51 cm',
    subtitle: 'Borda Sup. 39,5cm · Inf. 40cm · Curva 2cm',
    apply: () => ({
      modelType: 'peixinho',
      presetId: 'peixinho-diamante-51',
      centralRod: { material: 'bambu', thicknessMm: 2.5, lengthCm: 51 },
      topRod: { material: 'fibra', thicknessMm: 1.8, lengthCm: 54 },
      topSpanCm: 50,
      topCurveCm: 2.5,
      bicoCm: 24,
      bottomRod: { material: 'fibra', thicknessMm: 1.4, lengthCm: 0 },
      bottomSpanCm: 0,
      bottomCurveCm: 0,
      caixaCm: 0,
      tailCurveCm: 2.0,
      artMode: 'taqueado',
      mirrorSymmetry: true,
      strokes: [],
      fills: [],
      taqueado: buildStarterTaqueadoPreset('losango_ouro', 12, 12),
      baseColor: '#ffffff',
      strokeColor: '#2563eb',
      strokeWidth: 3,
      bainhaCm: 1.0,
      tacoSeamCm: 0.5,
      paperOnlyBelowTopRod: false,
      showRodsInPreview: true,
      showRabiolaPreview: true,
      paperSheetSize: '50x50',
    }),
  },
  {
    id: 'peixinho-combate-35',
    modelType: 'peixinho',
    label: 'Peixinho 35×35 cm (Combate)',
    subtitle: 'Leve e veloz · Bambu 45cm + Fibra 54cm 1.8mm',
    apply: () => {
      const geo = buildColoredGeoPreset('geo_diamante_ouro');
      return {
        modelType: 'peixinho',
        presetId: 'peixinho-combate-35',
        centralRod: { material: 'bambu', thicknessMm: 2.5, lengthCm: 45 },
        topRod: { material: 'fibra', thicknessMm: 1.8, lengthCm: 54 },
        topSpanCm: 46,
        topCurveCm: 3.0,
        bicoCm: 16,
        bottomRod: { material: 'fibra', thicknessMm: 1.4, lengthCm: 0 },
        bottomSpanCm: 0,
        bottomCurveCm: 0,
        caixaCm: 0,
        tailCurveCm: 1.5,
        artMode: 'geometric',
        mirrorSymmetry: true,
        strokes: geo.strokes,
        fills: geo.fills,
        taqueado: buildStarterTaqueadoPreset('chevron_duplo', 10, 12),
        baseColor: geo.baseColor,
        strokeColor: '#0f172a',
        strokeWidth: 3,
        bainhaCm: 1.0,
        tacoSeamCm: 0.5,
        paperOnlyBelowTopRod: false,
        showRodsInPreview: true,
        showRabiolaPreview: true,
        paperSheetSize: '50x50',
      };
    },
  },
];

export function createInitialPipaConfig(modelType: PipaModelType = 'pipa'): PipaConfig {
  const found = PIPA_PRESETS.find((p) => p.modelType === modelType) ?? PIPA_PRESETS[0];
  return found.apply();
}

export function createInitialPipaProjectState(modelType: PipaModelType = 'pipa'): GaiolaPratoState {
  const cfg = createInitialPipaConfig(modelType);
  return {
    ...createInitialGaiolaPratoState('prato'),
    tipo: 'pipa',
    sides: modelType === 'pipa' ? 6 : 4,
    pipaConfig: cfg,
  };
}

/** Calcula poligono convexo expandido externamente por `offsetCm`. */
function offsetPolygonOutward(pts: Array<[number, number]>, offsetCm: number): Array<[number, number]> {
  if (offsetCm <= 0 || pts.length < 3) return pts;
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n;
  const cy = pts.reduce((s, p) => s + p[1], 0) / n;
  const out: Array<[number, number]> = [];

  for (let i = 0; i < n; i += 1) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const e1x = curr[0] - prev[0];
    const e1y = curr[1] - prev[1];
    const l1 = Math.max(1e-5, Math.hypot(e1x, e1y));
    let n1x = e1y / l1;
    let n1y = -e1x / l1;
    if (n1x * (prev[0] - cx) + n1y * (prev[1] - cy) < 0) {
      n1x = -n1x;
      n1y = -n1y;
    }

    const e2x = next[0] - curr[0];
    const e2y = next[1] - curr[1];
    const l2 = Math.max(1e-5, Math.hypot(e2x, e2y));
    let n2x = e2y / l2;
    let n2y = -e2x / l2;
    if (n2x * (curr[0] - cx) + n2y * (curr[1] - cy) < 0) {
      n2x = -n2x;
      n2y = -n2y;
    }

    const mx = n1x + n2x;
    const my = n1y + n2y;
    const mLen = Math.hypot(mx, my);
    if (mLen < 1e-4) {
      out.push([curr[0] + n1x * offsetCm, curr[1] + n1y * offsetCm]);
    } else {
      const cosHalf = (n1x * mx + n1y * my) / mLen;
      const scale = Math.min(offsetCm * 2.2, offsetCm / Math.max(0.35, cosHalf));
      out.push([curr[0] + (mx / mLen) * scale, curr[1] + (my / mLen) * scale]);
    }
  }
  return out;
}

function polygonAreaCm2(poly: Array<[number, number]>): number {
  return Math.abs(
    poly.reduce((sum, p, i) => {
      const next = poly[(i + 1) % poly.length];
      return sum + (p[0] * next[1] - next[0] * p[1]);
    }, 0) / 2
  );
}

export function computePipaGeometry(cfg: PipaConfig): PipaGeometryResult {
  const heightCm = Math.max(15, cfg.centralRod.lengthCm || 55);
  const topHalfSpanCm = Math.max(5, (cfg.topSpanCm || 38) / 2);
  const bicoCm = Math.max(4, Math.min(heightCm - 6, cfg.bicoCm || 18));

  if (cfg.modelType === 'raia' || cfg.modelType === 'peixinho') {
    const rabetaCm = Math.max(4, heightCm - bicoCm);
    const widthCm = topHalfSpanCm * 2;
    const frameOutlineCm: Array<[number, number]> = [
      [0, 0],
      [topHalfSpanCm, bicoCm],
      [0, heightCm],
      [-topHalfSpanCm, bicoCm],
    ];
    const belowOnly = Boolean(cfg.paperOnlyBelowTopRod);
    const outlineCm: Array<[number, number]> = belowOnly
      ? [
          [-topHalfSpanCm, bicoCm],
          [topHalfSpanCm, bicoCm],
          [0, heightCm],
        ]
      : frameOutlineCm;
    const paperTopYCm = belowOnly ? bicoCm : 0;
    const paperHeightCm = Math.max(5, heightCm - paperTopYCm);
    const outerCutCm = offsetPolygonOutward(outlineCm, Math.max(0, cfg.bainhaCm || 0));
    const sideTopCm = Math.hypot(topHalfSpanCm, bicoCm);
    const sideBotCm = Math.hypot(topHalfSpanCm, rabetaCm);
    const curve = Math.max(0, cfg.topCurveCm || 0);

    return {
      heightCm,
      widthCm,
      bicoCm,
      caixaCm: 0,
      rabetaCm,
      topYCm: bicoCm,
      bottomYCm: bicoCm,
      paperTopYCm,
      paperHeightCm,
      topHalfSpanCm,
      bottomHalfSpanCm: 0,
      sideTopCm,
      sideMidCm: 0,
      sideBotCm,
      areaCm2: polygonAreaCm2(outlineCm),
      frameOutlineCm,
      outlineCm,
      outerCutCm,
      estiranteAlturaCm: Math.round(heightCm * 0.14 * 10) / 10,
      rabiolaMetros: Number((heightCm * 0.055).toFixed(1)),
      topBowCm: [
        [-topHalfSpanCm, bicoCm],
        [0, Math.max(-2, bicoCm - curve * 2)],
        [topHalfSpanCm, bicoCm],
      ],
      bottomBowCm: null,
    };
  }

  // PIPA (3 varetas: central + superior + inferior)
  const safeBico = Math.max(4, Math.min(heightCm - 10, bicoCm));
  const caixaCm = Math.max(4, Math.min(heightCm - safeBico - 4, cfg.caixaCm || 18));
  const topYCm = safeBico;
  const bottomYCm = safeBico + caixaCm;
  const rabetaCm = Math.max(3, heightCm - bottomYCm);
  const bottomHalfSpanCm = Math.max(4, (cfg.bottomSpanCm || 34) / 2);
  const widthCm = Math.max(topHalfSpanCm, bottomHalfSpanCm) * 2;

  const frameOutlineCm: Array<[number, number]> = [
    [0, 0],
    [topHalfSpanCm, topYCm],
    [bottomHalfSpanCm, bottomYCm],
    [0, heightCm],
    [-bottomHalfSpanCm, bottomYCm],
    [-topHalfSpanCm, topYCm],
  ];

  // Pipa normal: papel e arte comecam exatamente da 1a vareta horizontal para baixo (bico superior e apenas linha)
  const belowOnly = cfg.paperOnlyBelowTopRod !== false;
  const outlineCm: Array<[number, number]> = belowOnly
    ? [
        [-topHalfSpanCm, topYCm],
        [topHalfSpanCm, topYCm],
        [bottomHalfSpanCm, bottomYCm],
        [0, heightCm],
        [-bottomHalfSpanCm, bottomYCm],
      ]
    : frameOutlineCm;

  const paperTopYCm = belowOnly ? topYCm : 0;
  const paperHeightCm = Math.max(5, heightCm - paperTopYCm);
  const outerCutCm = offsetPolygonOutward(outlineCm, Math.max(0, cfg.bainhaCm || 0));
  const sideTopCm = Math.hypot(topHalfSpanCm, safeBico);
  const sideMidCm = Math.hypot(topHalfSpanCm - bottomHalfSpanCm, caixaCm);
  const sideBotCm = Math.hypot(bottomHalfSpanCm, rabetaCm);

  const tCurve = Math.max(0, cfg.topCurveCm || 0);
  const bCurve = Math.max(0, cfg.bottomCurveCm || 0);
  return {
    heightCm,
    widthCm,
    bicoCm: safeBico,
    caixaCm,
    rabetaCm,
    topYCm,
    bottomYCm,
    paperTopYCm,
    paperHeightCm,
    topHalfSpanCm,
    bottomHalfSpanCm,
    sideTopCm,
    sideMidCm,
    sideBotCm,
    areaCm2: polygonAreaCm2(outlineCm),
    frameOutlineCm,
    outlineCm,
    outerCutCm,
    estiranteAlturaCm: Math.round(heightCm * 0.13 * 10) / 10,
    rabiolaMetros: Number((heightCm * 0.045).toFixed(1)),
    topBowCm: [
      [-topHalfSpanCm, topYCm],
      [0, Math.max(-2, topYCm - tCurve * 2)],
      [topHalfSpanCm, topYCm],
    ],
    bottomBowCm: [
      [-bottomHalfSpanCm, bottomYCm],
      [0, Math.max(topYCm, bottomYCm - bCurve * 2)],
      [bottomHalfSpanCm, bottomYCm],
    ],
  };
}

function pointInPolygon(x: number, y: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function normToCmOnPipa(normPt: [number, number], geom: PipaGeometryResult): [number, number] {
  return [(normPt[0] - 0.5) * geom.widthCm, geom.paperTopYCm + normPt[1] * geom.paperHeightCm];
}

export function cmToNormOnPipa(cmPt: [number, number], geom: PipaGeometryResult): [number, number] {
  return [
    cmPt[0] / Math.max(1e-4, geom.widthCm) + 0.5,
    (cmPt[1] - geom.paperTopYCm) / Math.max(1e-4, geom.paperHeightCm),
  ];
}

export function isPointInsidePipa(normPt: [number, number], geom: PipaGeometryResult): boolean {
  const [xCm, yCm] = normToCmOnPipa(normPt, geom);
  return pointInPolygon(xCm, yCm, geom.outlineCm);
}

/** Calcula estatisticas reais de tacos / cores & folhas de seda dentro do formato util do papel da pipa. */
export function summarizePipaColors(cfg: PipaConfig): { items: PipaColorSummaryItem[]; totalCount: number } {
  const geom = computePipaGeometry(cfg);
  const counts = new Map<string, number>();

  if (cfg.artMode === 'taqueado') {
    const { cols, rows, cells } = cfg.taqueado;
    let totalInside = 0;

    for (let r = 0; r < rows; r += 1) {
      const cyNorm = (r + 0.5) / rows;
      for (let c = 0; c < cols; c += 1) {
        const cxNorm = (c + 0.5) / cols;
        if (!isPointInsidePipa([cxNorm, cyNorm], geom)) continue;
        const color = cells[r * cols + c] || '#ffffff';
        counts.set(color, (counts.get(color) ?? 0) + 1);
        totalInside += 1;
      }
    }
    const items: PipaColorSummaryItem[] = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([color, count]) => {
        const pct = totalInside > 0 ? Math.round((count / totalInside) * 1000) / 10 : 0;
        const colorArea = (pct / 100) * geom.areaCm2 * 1.15;
        return {
          color,
          count,
          pct,
          sheets50x50: Math.max(1, Math.ceil(colorArea / 2500)),
          sheets70x50: Math.max(1, Math.ceil(colorArea / 3500)),
        };
      });
    return { items, totalCount: totalInside };
  }

  const sampleCanvas = document.createElement('canvas');
  renderPipaToCanvas(sampleCanvas, cfg, 160, 160, { showRods: false, omitGridHelpers: true, transparentOutside: true });
  const sctx = sampleCanvas.getContext('2d');
  if (!sctx) return { items: [], totalCount: 0 };
  const img = sctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
  let totalOpaque = 0;
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3] < 180) continue;
    const hex = `#${[img[i], img[i + 1], img[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
    totalOpaque += 1;
  }
  const topColors = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const items: PipaColorSummaryItem[] = topColors.map(([color, count]) => {
    const pct = totalOpaque > 0 ? Math.round((count / totalOpaque) * 1000) / 10 : 0;
    const colorArea = (pct / 100) * geom.areaCm2 * 1.15;
    return {
      color,
      count: Math.round((pct / 100) * geom.areaCm2),
      pct,
      sheets50x50: Math.max(1, Math.ceil(colorArea / 2500)),
      sheets70x50: Math.max(1, Math.ceil(colorArea / 3500)),
    };
  });
  return { items, totalCount: Math.round(geom.areaCm2) };
}

function drawGeometryPath(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, mapPt: (p: [number, number]) => [number, number]) {
  if (pts.length === 0) return;
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const [px, py] = mapPt(p);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

function drawStrokeVariant(
  ctx: CanvasRenderingContext2D,
  s: GaiolaPratoStroke,
  mapNorm: (p: [number, number]) => [number, number]
) {
  const mirrorPts = (pts: Array<[number, number]>): Array<[number, number]> => pts.map(([x, y]) => [1 - x, y]);
  const passes = s.mirrorH ? [s.points, mirrorPts(s.points)] : [s.points];

  ctx.save();
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = Math.max(1.5, s.width);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const pts of passes) {
    if (s.tool === 'dot' && pts[0]) {
      const [px, py] = mapNorm(pts[0]);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(4, s.width * 2.2), 0, Math.PI * 2);
      ctx.fill();
    } else if (s.tool === 'line' && pts.length >= 2) {
      const [x0, y0] = mapNorm(pts[0]);
      const [x1, y1] = mapNorm(pts[1]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    } else if (s.tool === 'rect' && pts.length >= 2) {
      const [x0, y0] = mapNorm(pts[0]);
      const [x1, y1] = mapNorm(pts[1]);
      ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    } else if (s.tool === 'circle' && pts.length >= 2) {
      const [x0, y0] = mapNorm(pts[0]);
      const [x1, y1] = mapNorm(pts[1]);
      ctx.beginPath();
      ctx.arc(x0, y0, Math.hypot(x1 - x0, y1 - y0), 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.tool === 'half_circle' && pts.length >= 2) {
      const [x0, y0] = mapNorm(pts[0]);
      const [x1, y1] = mapNorm(pts[1]);
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      const r = Math.hypot(x1 - x0, y1 - y0) * 0.5;
      const ang = Math.atan2(y1 - y0, x1 - x0);
      ctx.beginPath();
      ctx.arc(mx, my, r, ang, ang + Math.PI, Boolean(s.flip));
      ctx.stroke();
    } else if (s.tool === 'curve' && pts.length >= 3) {
      const [x0, y0] = mapNorm(pts[0]);
      const [x1, y1] = mapNorm(pts[1]);
      const [x2, y2] = mapNorm(pts[2]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(2 * x2 - 0.5 * (x0 + x1), 2 * y2 - 0.5 * (y0 + y1), x1, y1);
      ctx.stroke();
    } else if (s.tool === 'freehand' && pts.length >= 2) {
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const [px, py] = mapNorm(p);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
  }
  ctx.restore();
}

function floodFillCanvasRgba(img: ImageData, startX: number, startY: number, fillHex: string) {
  const { width, height, data } = img;
  if (startX < 0 || startX >= width || startY < 0 || startY >= height) return;
  const cleaned = fillHex.replace('#', '');
  const fr = parseInt(cleaned.slice(0, 2), 16) || 0;
  const fg = parseInt(cleaned.slice(2, 4), 16) || 0;
  const fb = parseInt(cleaned.slice(4, 6), 16) || 0;

  const off0 = (startY * width + startX) * 4;
  const tr = data[off0];
  const tg = data[off0 + 1];
  const tb = data[off0 + 2];
  const ta = data[off0 + 3];
  if (ta < 40) return;
  if (Math.abs(tr - fr) < 8 && Math.abs(tg - fg) < 8 && Math.abs(tb - fb) < 8) return;

  const stack = [startX, startY];
  const visited = new Uint8Array(width * height);
  while (stack.length > 0) {
    const cy = stack.pop()!;
    const cx = stack.pop()!;
    const pid = cy * width + cx;
    if (visited[pid]) continue;
    visited[pid] = 1;
    const o = pid * 4;
    if (data[o + 3] < 40) continue;
    if (Math.abs(data[o] - tr) > 36 || Math.abs(data[o + 1] - tg) > 36 || Math.abs(data[o + 2] - tb) > 36) continue;

    data[o] = fr;
    data[o + 1] = fg;
    data[o + 2] = fb;
    data[o + 3] = 255;

    if (cx > 0) stack.push(cx - 1, cy);
    if (cx + 1 < width) stack.push(cx + 1, cy);
    if (cy > 0) stack.push(cx, cy - 1);
    if (cy + 1 < height) stack.push(cx, cy + 1);
  }
}

export interface RenderPipaOptions {
  showRods?: boolean;
  showBainha?: boolean;
  showRabiola?: boolean;
  showDimensions?: boolean;
  omitGridHelpers?: boolean;
  transparentOutside?: boolean;
  showNumbers?: boolean;
  /** Renderiza estritamente a area do papel [widthCm x paperHeightCm] sem margens para PDF 1:1 exato. */
  exactPaperBox?: boolean;
  onImageReady?: () => void;
  /** No PDF 1:1 linear, evita duplicar o rastro rasterizado porque os vetores vao direto em CAD/PDF. */
  skipLinearOverlay?: boolean;
}

const pipaOverlayImgCache = new Map<string, HTMLImageElement>();

export function loadCachedPipaOverlayImage(
  src: string,
  onReady?: () => void
): HTMLImageElement | null {
  if (!src) return null;
  const cached = pipaOverlayImgCache.get(src);
  if (cached) {
    if (cached.complete && cached.naturalWidth > 0) return cached;
    if (onReady) {
      const prev = cached.onload;
      cached.onload = (ev) => {
        prev?.call(cached, ev);
        onReady();
      };
    }
    return null;
  }
  const img = new Image();
  if (!src.startsWith('data:') && !src.startsWith('blob:')) {
    img.crossOrigin = 'anonymous';
  }
  img.onload = () => onReady?.();
  img.src = src;
  pipaOverlayImgCache.set(src, img);
  if (img.complete && img.naturalWidth > 0) return img;
  return null;
}

export async function ensurePipaOverlayImageLoaded(src: string): Promise<HTMLImageElement | null> {
  if (!src) return null;
  const existing = loadCachedPipaOverlayImage(src);
  if (existing) return existing;
  return await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      pipaOverlayImgCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function computeOverlayBoxCm(
  geom: PipaGeometryResult,
  overlay: PipaArtworkOverlay
): { cxCm: number; cyCm: number; wCm: number; hCm: number; rad: number } {
  const ar = Math.max(0.1, overlay.aspectRatio || 1);
  const fitW = geom.widthCm;
  const fitH = geom.paperHeightCm;
  let baseW = fitW;
  let baseH = fitW / ar;
  if (baseH > fitH) {
    baseH = fitH;
    baseW = fitH * ar;
  }
  const s = Math.max(0.15, Math.min(3.5, overlay.scale || 1));
  return {
    cxCm: (overlay.offsetX || 0) * geom.widthCm,
    cyCm: geom.paperTopYCm + geom.paperHeightCm * (0.5 + (overlay.offsetY || 0)),
    wCm: baseW * s,
    hCm: baseH * s,
    rad: ((overlay.rotationDeg || 0) * Math.PI) / 180,
  };
}

export function mapOverlayUvToCm(
  u: number,
  v: number,
  box: { cxCm: number; cyCm: number; wCm: number; hCm: number; rad: number }
): [number, number] {
  const lx = (u - 0.5) * box.wCm;
  const ly = (v - 0.5) * box.hCm;
  const cos = Math.cos(box.rad);
  const sin = Math.sin(box.rad);
  return [box.cxCm + lx * cos - ly * sin, box.cyCm + lx * sin + ly * cos];
}

/** Converte a imagem posicionada/vetorizada para a grade de taquinhos do Taqueado Montado. */
export async function samplePipaOverlayToTaqueado(
  overlay: PipaArtworkOverlay,
  cfg: PipaConfig
): Promise<PipaTaqueadoConfig | null> {
  const img = await ensurePipaOverlayImageLoaded(overlay.displayDataUrl || overlay.originalDataUrl);
  if (!img) return null;
  const geom = computePipaGeometry(cfg);
  const cols = Math.max(4, cfg.taqueado.cols || 12);
  const rows = Math.max(4, cfg.taqueado.rows || 14);
  const wPx = 240;
  const hPx = Math.max(240, Math.round((geom.paperHeightCm / Math.max(1, geom.widthCm)) * wPx));
  const c = document.createElement('canvas');
  c.width = wPx;
  c.height = hPx;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = cfg.baseColor || '#ffffff';
  ctx.fillRect(0, 0, wPx, hPx);

  const scaleX = wPx / geom.widthCm;
  const scaleY = hPx / geom.paperHeightCm;
  const box = computeOverlayBoxCm(geom, overlay);
  ctx.save();
  ctx.translate(wPx * 0.5 + box.cxCm * scaleX, (box.cyCm - geom.paperTopYCm) * scaleY);
  ctx.rotate(box.rad);
  ctx.drawImage(img, (-box.wCm * scaleX) / 2, (-box.hCm * scaleY) / 2, box.wCm * scaleX, box.hCm * scaleY);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, wPx, hPx).data;
  const cells: string[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let col = 0; col < cols; col += 1) {
      const px = Math.min(wPx - 1, Math.max(0, Math.floor(((col + 0.5) / cols) * wPx)));
      const py = Math.min(hPx - 1, Math.max(0, Math.floor(((r + 0.5) / rows) * hPx)));
      const off = (py * wPx + px) * 4;
      const hex = `#${[imgData[off], imgData[off + 1], imgData[off + 2]]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')}`;
      cells.push(hex);
    }
  }
  return {
    ...cfg.taqueado,
    cols,
    rows,
    cells,
  };
}

export function renderPipaToCanvas(
  canvas: HTMLCanvasElement,
  cfg: PipaConfig,
  widthPx: number,
  heightPx: number,
  opts: RenderPipaOptions = {}
): { mapCm: (p: [number, number]) => [number, number]; mapNorm: (p: [number, number]) => [number, number]; geom: PipaGeometryResult } {
  if (canvas.width !== widthPx || canvas.height !== heightPx) {
    canvas.width = widthPx;
    canvas.height = heightPx;
  }
  const ctx = canvas.getContext('2d')!;
  const geom = computePipaGeometry(cfg);

  let scale: number;
  let centerX: number;
  let originY: number;

  if (opts.exactPaperBox) {
    scale = Math.min(widthPx / geom.widthCm, heightPx / geom.paperHeightCm);
    centerX = widthPx * 0.5;
    originY = -geom.paperTopYCm * scale;
  } else {
    const padCm = Math.max(3, (cfg.bainhaCm || 1) + (opts.showDimensions ? 6.5 : 2.5));
    const extraBottomCm = opts.showRabiola ? 16 : 0;
    const totalSpanW = geom.widthCm + padCm * 2;
    const totalSpanH = geom.heightCm + padCm * 2 + extraBottomCm;
    scale = Math.min(widthPx / totalSpanW, heightPx / totalSpanH);
    centerX = widthPx * 0.5;
    originY = (heightPx - (geom.heightCm + extraBottomCm) * scale) * 0.5;
  }

  const mapCm = ([xCm, yCm]: [number, number]): [number, number] => [
    centerX + xCm * scale,
    originY + yCm * scale,
  ];
  // Norm [0..1] x [0..1] mapeado exatamente para a regiao util do papel [paperTopYCm .. heightCm]
  const mapNorm = ([u, v]: [number, number]): [number, number] =>
    mapCm([(u - 0.5) * geom.widthCm, geom.paperTopYCm + v * geom.paperHeightCm]);

  ctx.clearRect(0, 0, widthPx, heightPx);
  if (!opts.transparentOutside) {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, widthPx, heightPx);
  }

  // 1. Linha da Armacao completa (incluindo bico superior aberto sem papel na Pipa normal)
  if (!opts.exactPaperBox) {
    ctx.save();
    drawGeometryPath(ctx, geom.frameOutlineCm, mapCm);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(1.5, widthPx / 320);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Bainha externa ao redor do papel (outlineCm)
  if (opts.showBainha && cfg.bainhaCm > 0) {
    ctx.save();
    drawGeometryPath(ctx, geom.outerCutCm, mapCm);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(1.4, widthPx / 340);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Papel e Desenho recortados estritamente dentro de outlineCm (da 1a vareta p/ baixo na Pipa normal)
  ctx.save();
  drawGeometryPath(ctx, geom.outlineCm, mapCm);
  ctx.clip();

  if (cfg.artMode === 'taqueado') {
    const { cols, rows, cells, showGrid, showNumbers } = cfg.taqueado;
    const x0 = centerX - geom.widthCm * 0.5 * scale;
    const y0 = originY + geom.paperTopYCm * scale;
    const wPx = geom.widthCm * scale;
    const hPx = geom.paperHeightCm * scale;
    const cellW = wPx / Math.max(1, cols);
    const cellH = hPx / Math.max(1, rows);

    const colorMap = new Map<string, number>();
    if (opts.showNumbers || showNumbers) {
      const sum = summarizePipaColors(cfg);
      sum.items.forEach((it, idx) => colorMap.set(it.color, idx + 1));
    }

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const colColor = cells[r * cols + c] || '#ffffff';
        ctx.fillStyle = colColor;
        const rx = x0 + c * cellW;
        const ry = y0 + r * cellH;
        ctx.fillRect(rx, ry, Math.ceil(cellW + 0.5), Math.ceil(cellH + 0.5));

        if ((opts.showNumbers || showNumbers) && cellW >= 14 && cellH >= 12) {
          const num = colorMap.get(colColor);
          if (num) {
            const hex = colColor.replace('#', '');
            const rgb = parseInt(hex.length === 6 ? hex : 'ffffff', 16) || 0;
            const lum = 0.299 * ((rgb >> 16) & 255) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255);
            ctx.fillStyle = lum > 140 ? '#0f172a' : '#f8fafc';
            ctx.font = `bold ${Math.max(8, Math.floor(Math.min(cellW, cellH) * 0.45))}px Inter, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(num), rx + cellW * 0.5, ry + cellH * 0.5);
          }
        }
      }
    }

    if (!opts.omitGridHelpers && showGrid) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = 1;
      for (let c = 0; c <= cols; c += 1) {
        const lx = x0 + c * cellW;
        ctx.beginPath();
        ctx.moveTo(lx, y0);
        ctx.lineTo(lx, y0 + hPx);
        ctx.stroke();
      }
      for (let r = 0; r <= rows; r += 1) {
        const ly = y0 + r * cellH;
        ctx.beginPath();
        ctx.moveTo(x0, ly);
        ctx.lineTo(x0 + wPx, ly);
        ctx.stroke();
      }
    }
  } else {
    ctx.fillStyle = cfg.baseColor || '#ffffff';
    ctx.fillRect(0, 0, widthPx, heightPx);

    const overlay = cfg.artworkOverlay;
    if (overlay && (overlay.displayDataUrl || overlay.originalDataUrl)) {
      const box = computeOverlayBoxCm(geom, overlay);
      ctx.save();
      ctx.globalAlpha = Math.max(0.1, Math.min(1, overlay.opacity ?? 1));
      if (overlay.styleMode === 'vector_linear' && overlay.vectorPaths && overlay.vectorPaths.length > 0) {
        if (!opts.skipLinearOverlay) {
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = Math.max(1.2, (overlay.outlineWidth || 2) * Math.max(0.85, scale / 14));
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (const path of overlay.vectorPaths) {
            if (path.points.length < 2) continue;
            ctx.beginPath();
            path.points.forEach(([u, v], idx) => {
              const [px, py] = mapCm(mapOverlayUvToCm(u, v, box));
              if (idx === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            if (path.closed) ctx.closePath();
            ctx.stroke();
          }
        }
      } else {
        const overlaySrc = overlay.displayDataUrl || overlay.originalDataUrl;
        const img = loadCachedPipaOverlayImage(overlaySrc, opts.onImageReady);
        if (img) {
          const [cxPx, cyPx] = mapCm([box.cxCm, box.cyCm]);
          ctx.translate(cxPx, cyPx);
          ctx.rotate(box.rad);
          ctx.drawImage(
            img,
            (-box.wCm * scale) * 0.5,
            (-box.hCm * scale) * 0.5,
            box.wCm * scale,
            box.hCm * scale
          );
        }
      }
      ctx.restore();
    }

    for (const stroke of cfg.strokes) {
      drawStrokeVariant(ctx, stroke, mapNorm);
    }

    if (cfg.fills.length > 0) {
      const img = ctx.getImageData(0, 0, widthPx, heightPx);
      for (const f of cfg.fills) {
        const [fx, fy] = mapNorm(f.point);
        floodFillCanvasRgba(img, Math.round(fx), Math.round(fy), f.color);
        if (f.mirrorH) {
          const [mx, my] = mapNorm([1 - f.point[0], f.point[1]]);
          floodFillCanvasRgba(img, Math.round(mx), Math.round(my), f.color);
        }
      }
      ctx.putImageData(img, 0, 0);
      for (const stroke of cfg.strokes) {
        drawStrokeVariant(ctx, stroke, mapNorm);
      }
    }
  }
  ctx.restore();

  // Contorno nitido da area do papel
  if (!opts.exactPaperBox) {
    ctx.save();
    drawGeometryPath(ctx, geom.outlineCm, mapCm);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(2, widthPx / 260);
    ctx.stroke();
    ctx.restore();
  }

  // 4. Varetas (Central inteira + Enverga superior + Inferior se Pipa)
  if (opts.showRods ?? cfg.showRodsInPreview) {
    ctx.save();
    const rodColor = (mat: 'bambu' | 'fibra') => (mat === 'bambu' ? '#d97706' : '#0284c7');
    const [cxTop, cyTop] = mapCm([0, 0]);
    const [cxBot, cyBot] = mapCm([0, geom.heightCm]);

    ctx.strokeStyle = rodColor(cfg.centralRod.material);
    ctx.lineWidth = Math.max(2.2, cfg.centralRod.thicknessMm * (scale / 12));
    ctx.beginPath();
    ctx.moveTo(cxTop, cyTop);
    ctx.lineTo(cxBot, cyBot);
    ctx.stroke();

    const [tl, tc, tr] = geom.topBowCm.map(mapCm);
    ctx.strokeStyle = rodColor(cfg.topRod.material);
    ctx.lineWidth = Math.max(2, cfg.topRod.thicknessMm * (scale / 12));
    ctx.beginPath();
    ctx.moveTo(tl[0], tl[1]);
    ctx.quadraticCurveTo(tc[0], tc[1], tr[0], tr[1]);
    ctx.stroke();

    if (geom.bottomBowCm) {
      const [bl, bc, br] = geom.bottomBowCm.map(mapCm);
      ctx.strokeStyle = rodColor(cfg.bottomRod.material);
      ctx.lineWidth = Math.max(1.8, cfg.bottomRod.thicknessMm * (scale / 12));
      ctx.beginPath();
      ctx.moveTo(bl[0], bl[1]);
      ctx.quadraticCurveTo(bc[0], bc[1], br[0], br[1]);
      ctx.stroke();
    }

    if (!opts.omitGridHelpers && cfg.mirrorSymmetry) {
      const crossTop = mapCm([0, geom.topYCm]);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(crossTop[0], crossTop[1], Math.max(3, widthPx / 150), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Rabiola ilustrativa
  if (opts.showRabiola) {
    ctx.save();
    const [tx, ty] = mapCm([0, geom.heightCm]);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    for (let i = 1; i <= 5; i += 1) {
      const ry = ty + i * 3 * scale;
      const rx = tx + Math.sin(i * 1.4) * 2.4 * scale;
      ctx.lineTo(rx, ry);
    }
    ctx.stroke();
    for (let i = 1; i <= 4; i += 1) {
      const ry = ty + i * 3 * scale;
      const rx = tx + Math.sin(i * 1.4) * 2.4 * scale;
      ctx.fillStyle = i % 2 === 0 ? '#ef4444' : '#facc15';
      ctx.fillRect(rx - 4, ry - 1.5, 8, 3);
    }
    ctx.restore();
  }

  // 6. Cotas tecnicas
  if (opts.showDimensions) {
    ctx.save();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `bold ${Math.max(10, Math.round(widthPx / 46))}px Inter, sans-serif`;
    ctx.textAlign = 'left';
    const [rx, ry] = mapCm([geom.widthCm * 0.5 + 1.5, geom.topYCm * 0.5]);
    ctx.fillText(`Bico: ${geom.bicoCm.toFixed(1)}cm`, rx - 4, ry);
    if (cfg.modelType === 'pipa') {
      const [mx, my] = mapCm([geom.widthCm * 0.5 + 1.5, (geom.topYCm + geom.bottomYCm) * 0.5]);
      ctx.fillText(`Caixa: ${geom.caixaCm.toFixed(1)}cm`, mx - 4, my);
    }
    const [bx, by] = mapCm([geom.widthCm * 0.5 + 1.5, (geom.bottomYCm + geom.heightCm) * 0.5]);
    ctx.fillText(`Baixo: ${geom.rabetaCm.toFixed(1)}cm`, bx - 4, by);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#7dd3fc';
    const [ux, uy] = mapCm([0, -1.2]);
    ctx.fillText(
      `Central: ${geom.heightCm.toFixed(1)}cm (${cfg.centralRod.material.toUpperCase()} ${cfg.centralRod.thicknessMm}mm) · Enverga: ${cfg.topRod.lengthCm.toFixed(1)}cm`,
      ux,
      Math.max(14, uy)
    );
    ctx.restore();
  }

  return { mapCm, mapNorm, geom };
}
