import { jsPDF } from 'jspdf';
import { CM_POR_PIXEL, computeTacosPerFolha, type BandeiraColorSummaryEntry } from './bandeiraImage';
import { BG_LIGHT, BORDER_LIGHT, drawCaption, drawPdfWatermark, formatCm, hexToRgb, MARGIN_CM, ptToCm, TEXT_BODY, TEXT_DARK, TEXT_MUTED } from './pdfDrawHelpers';

export type BandeiraDivisionMode = 'inteira' | '2' | '4' | '6' | '8' | '8h' | 'custom';

export interface BandeiraPdfOptions {
  nome: string;
  larguraCm: number;
  alturaCm: number;
  /** Sempre em escala real (1 celula = 1cm). */
  gridWidth: number;
  gridHeight: number;
  /** Linha a linha, index = y * gridWidth + x. */
  colors: string[];
  /** Ja ordenada (define o numero de cada cor: indice + 1). */
  colorSummary: BandeiraColorSummaryEntry[];
  divisionMode: BandeiraDivisionMode;
  /** Linha fina em volta de CADA taco (bloco de 10x10cm reais) — mesma
   * granularidade da numeracao, senao os blocos da mesma cor ficam sem
   * separacao visivel entre si. */
  showFineGrid: boolean;
  fineGridColor: string;
  showCoarseGrid: boolean;
  coarseGridColor: string;
  /** Tamanho da folha/taco em cm reais (ex: 70 x 50). */
  coarseCols: number;
  coarseRows: number;
  /** Tamanho do taco (cm) usado pra calcular a coluna de tacos/folhas por
   * cor na tabela da capa (aba Contagem de folha). */
  tacoSizeCm: number;
  /** Desenha o numero de cada cor em cima dos tacos (aba Numerar). Quando
   * false, o desenho sai limpo, sem numeros na grade. */
  showNumbers: boolean;
  /** Data URL da logo (sistema ou cliente) para carimbar marca d'agua no PDF. */
  watermarkDataUrl?: string | null;
  /** Coordenada X (em celulas reais) do corte vertical quando ha 2 colunas. */
  splitX?: number | null;
  /** Coordenada Y (em celulas reais) do corte horizontal quando ha 2 linhas. */
  splitY?: number | null;
  /** Quantidade personalizada de colunas/linhas de paginas no modo 'custom'. */
  pageCols?: number;
  pageRows?: number;
  /** Separa visualmente cada placa (coarseCols x coarseRows) com espacamento
   * e contorno colorido para imprimir ou enviar com as placas delimitadas. */
  separatePlacas?: boolean;
  placaBorderColor?: string;
  placaGapColor?: string;
}

const INFO_WIDTH_CM = 19;
const CAPTION_H_CM = 1.3;
/** Tamanho "de papel" de cada TACO desenhado no PDF — isso e uma folha de
 * REFERENCIA pra contar/montar (estilo pintura numerada), nao um recorte
 * fisico em escala 1:1 (isso e a Fase 2, fora do escopo atual). Cada taco
 * (bloco de 10x10cm reais) vira um quadradinho de 0,6cm no papel. */
const DEFAULT_TACO_RENDER_CM = 0.6;
/** Nunca deixa uma pagina passar disso (bem abaixo do limite tecnico do
 * jsPDF, ~480cm) — bandeiras grandes desenham os tacos menores, mas sempre
 * cabem numa pagina so, sem tilar em "monte de partes". */
const MAX_PAGE_DIM_CM = 220;
/** Abaixo disso o numero fica ilegivel — pula a numeracao nesse caso. */
const MIN_TACO_CM_FOR_NUMBER = 0.24;

export interface PixelRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  label: string;
}

/** Retorna o passo de grade (em celulas reais de 1cm) onde o corte deve travar:
 * prioriza a linha da folha/taco (ex: 50 ou 70cm) se houver pelo menos 1 linha
 * interna valida; senao trava na borda de 1 taco (10cm). */
export function getBandeiraSplitStep(total: number, coarseStep: number, showCoarse: boolean): number {
  if (showCoarse && coarseStep >= CM_POR_PIXEL && coarseStep < total) {
    return coarseStep;
  }
  if (CM_POR_PIXEL < total) {
    return CM_POR_PIXEL;
  }
  return 1;
}

export function snapSplitCoord(target: number, total: number, step: number): number {
  if (total <= 1) return total;
  const safeStep = Math.max(1, step);
  const minVal = safeStep < total ? safeStep : 1;
  const maxVal = Math.floor((total - 1) / safeStep) * safeStep;
  if (maxVal < minVal) {
    return Math.max(1, Math.min(total - 1, Math.round(total / 2)));
  }
  const snapped = Math.round(target / safeStep) * safeStep;
  return Math.max(minVal, Math.min(maxVal, snapped));
}

export function resolveBandeiraPageGrid(
  mode: BandeiraDivisionMode,
  customCols = 2,
  customRows = 4
): { cols: number; rows: number } {
  switch (mode) {
    case 'inteira':
      return { cols: 1, rows: 1 };
    case '2':
      return { cols: 1, rows: 2 };
    case '4':
      return { cols: 2, rows: 2 };
    case '6':
      return { cols: 2, rows: 3 };
    case '8':
      return { cols: 2, rows: 4 };
    case '8h':
      return { cols: 4, rows: 2 };
    case 'custom':
      return {
        cols: Math.max(1, Math.min(8, Math.round(customCols || 1))),
        rows: Math.max(1, Math.min(8, Math.round(customRows || 1))),
      };
  }
}

function buildAlignedAxisSplits(
  total: number,
  parts: number,
  preferredStep: number,
  fallbackUnit: number,
  manualMid?: number | null
): number[] {
  if (parts <= 1 || total <= 1) {
    return [0, total];
  }
  const safeParts = Math.min(parts, total);
  if (safeParts === 2) {
    const mid = snapSplitCoord(manualMid ?? total / 2, total, preferredStep);
    return mid > 0 && mid < total ? [0, mid, total] : [0, total];
  }

  // Escolhe o maior passo que ainda comporta `safeParts` divisoes distintas
  let step = Math.max(1, preferredStep);
  if (Math.floor(total / step) < safeParts) {
    step = Math.max(1, fallbackUnit);
  }
  if (Math.floor(total / step) < safeParts) {
    step = 1;
  }

  const totalUnits = Math.max(safeParts, Math.floor(total / step));
  const cuts: number[] = [0];
  let prev = 0;
  for (let i = 1; i < safeParts; i += 1) {
    const remaining = safeParts - i;
    const minCut = prev + step;
    const maxCut = total - remaining * step;
    let target = Math.round((totalUnits * i) / safeParts) * step;
    if (target < minCut) target = minCut;
    if (target > maxCut) target = maxCut;
    if (target > prev && target < total) {
      cuts.push(target);
      prev = target;
    }
  }
  cuts.push(total);
  return cuts;
}

/** Divide a bandeira nas partes pedidas pelo usuario (1, 2, 4, 6, 8 ou grade
 * personalizada C×L), sempre alinhando os cortes na linha exata da placa/taco
 * para nunca cortar nenhum taco ao meio. */
export function computeBandeiraRegions(
  gridWidth: number,
  gridHeight: number,
  mode: BandeiraDivisionMode,
  coarseCols = 0,
  coarseRows = 0,
  showCoarseGrid = false,
  splitX?: number | null,
  splitY?: number | null,
  customPageCols = 2,
  customPageRows = 4
): PixelRegion[] {
  const { cols, rows } = resolveBandeiraPageGrid(mode, customPageCols, customPageRows);
  if (cols <= 1 && rows <= 1) {
    return [{ x0: 0, y0: 0, x1: gridWidth, y1: gridHeight, label: 'Bandeira inteira' }];
  }

  const stepX = getBandeiraSplitStep(gridWidth, coarseCols, showCoarseGrid);
  const stepY = getBandeiraSplitStep(gridHeight, coarseRows, showCoarseGrid);
  const xCuts = buildAlignedAxisSplits(gridWidth, cols, stepX, CM_POR_PIXEL, splitX);
  const yCuts = buildAlignedAxisSplits(gridHeight, rows, stepY, CM_POR_PIXEL, splitY);

  const actualCols = Math.max(1, xCuts.length - 1);
  const actualRows = Math.max(1, yCuts.length - 1);
  const totalPages = actualCols * actualRows;

  if (actualCols === 1 && actualRows === 2) {
    return [
      { x0: 0, y0: yCuts[0], x1: gridWidth, y1: yCuts[1], label: 'Parte 1 de 2 (topo)' },
      { x0: 0, y0: yCuts[1], x1: gridWidth, y1: yCuts[2], label: 'Parte 2 de 2 (base)' },
    ];
  }
  if (actualCols === 2 && actualRows === 2) {
    return [
      { x0: xCuts[0], y0: yCuts[0], x1: xCuts[1], y1: yCuts[1], label: 'Parte 1 de 4 (topo-esquerda)' },
      { x0: xCuts[1], y0: yCuts[0], x1: xCuts[2], y1: yCuts[1], label: 'Parte 2 de 4 (topo-direita)' },
      { x0: xCuts[0], y0: yCuts[1], x1: xCuts[1], y1: yCuts[2], label: 'Parte 3 de 4 (base-esquerda)' },
      { x0: xCuts[1], y0: yCuts[1], x1: xCuts[2], y1: yCuts[2], label: 'Parte 4 de 4 (base-direita)' },
    ];
  }

  const regions: PixelRegion[] = [];
  let pageIndex = 1;
  for (let r = 0; r < actualRows; r += 1) {
    for (let c = 0; c < actualCols; c += 1) {
      regions.push({
        x0: xCuts[c],
        y0: yCuts[r],
        x1: xCuts[c + 1],
        y1: yCuts[r + 1],
        label: `Página ${pageIndex} de ${totalPages} (L${r + 1}·C${c + 1})`,
      });
      pageIndex += 1;
    }
  }
  return regions;
}

/** Tamanho de taco (em cm de papel) que faz essa regiao caber em
 * MAX_PAGE_DIM_CM — nunca maior que DEFAULT_TACO_RENDER_CM. */
function computeTacoRenderCm(region: PixelRegion): number {
  const tacosWide = (region.x1 - region.x0) / CM_POR_PIXEL;
  const tacosTall = (region.y1 - region.y0) / CM_POR_PIXEL;
  const naturalW = tacosWide * DEFAULT_TACO_RENDER_CM;
  const naturalH = tacosTall * DEFAULT_TACO_RENDER_CM;
  const scale = Math.min(1, MAX_PAGE_DIM_CM / Math.max(naturalW, naturalH, 0.001));
  return DEFAULT_TACO_RENDER_CM * scale;
}

/** Desenha os pixels de uma regiao como blocos vetoriais — mescla celulas
 * iguais seguidas em CADA linha num unico retangulo (RLE horizontal), senao
 * uma bandeira de milhoes de celulas geraria milhoes de retangulos. */
function drawRegionPixels(doc: jsPDF, colors: string[], gridWidth: number, region: PixelRegion, cellCm: number, originXcm: number, originYcm: number): void {
  const { x0, y0, x1 } = region;
  for (let y = y0; y < region.y1; y += 1) {
    let runStart = x0;
    let runColor = colors[y * gridWidth + runStart];
    for (let x = x0 + 1; x <= x1; x += 1) {
      const current = x < x1 ? colors[y * gridWidth + x] : null;
      if (current !== runColor) {
        doc.setFillColor(...hexToRgb(runColor));
        doc.rect(originXcm + (runStart - x0) * cellCm, originYcm + (y - y0) * cellCm, (x - runStart) * cellCm, cellCm, 'F');
        runStart = x;
        runColor = current as string;
      }
    }
  }
}

/** 1 numero por TACO (bloco de 10x10cm reais), alinhado com a grade GLOBAL
 * e recortado com seguranca nas bordas da regiao para nunca sair pela margem. */
function drawTacoNumbers(
  doc: jsPDF,
  colors: string[],
  gridWidth: number,
  region: PixelRegion,
  colorNumberMap: Map<string, number>,
  cellCm: number,
  originXcm: number,
  originYcm: number
): void {
  const tacoCm = cellCm * CM_POR_PIXEL;
  if (tacoCm < MIN_TACO_CM_FOR_NUMBER) {
    return;
  }
  doc.setFont('helvetica', 'bold');
  doc.setLineWidth(0.001);
  const startY = Math.floor(region.y0 / CM_POR_PIXEL) * CM_POR_PIXEL;
  const startX = Math.floor(region.x0 / CM_POR_PIXEL) * CM_POR_PIXEL;
  for (let y = startY; y < region.y1; y += CM_POR_PIXEL) {
    const by0 = Math.max(region.y0, y);
    const by1 = Math.min(region.y1, y + CM_POR_PIXEL);
    const effH = (by1 - by0) * cellCm;
    if (effH < MIN_TACO_CM_FOR_NUMBER * 0.45) continue;
    for (let x = startX; x < region.x1; x += CM_POR_PIXEL) {
      const bx0 = Math.max(region.x0, x);
      const bx1 = Math.min(region.x1, x + CM_POR_PIXEL);
      const effW = (bx1 - bx0) * cellCm;
      if (effW < MIN_TACO_CM_FOR_NUMBER * 0.45) continue;
      const sampleX = Math.min(region.x1 - 1, bx0);
      const sampleY = Math.min(region.y1 - 1, by0);
      const hex = colors[sampleY * gridWidth + sampleX];
      const number = colorNumberMap.get(hex) ?? colorNumberMap.get(hex.toLowerCase());
      if (number == null) {
        continue;
      }
      const [r, g, b] = hexToRgb(hex);
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luminance > 145) {
        doc.setTextColor(17, 24, 39);
      } else {
        doc.setTextColor(255, 255, 255);
      }
      const minSide = Math.min(effW, effH);
      doc.setFontSize(Math.max(4.5, Math.min(24, minSide * 28.35 * 0.44)));
      const cx = originXcm + ((bx0 + bx1) / 2 - region.x0) * cellCm;
      const cy = originYcm + ((by0 + by1) / 2 - region.y0) * cellCm;
      doc.text(String(number), cx, cy, { align: 'center', baseline: 'middle' });
    }
  }
}

/** Linha fina em volta de CADA taco (bloco de 10x10cm reais), alinhada com a
 * grade GLOBAL para bater exatamente com a grade azul e o corte entre paginas. */
function drawFineGridOverlay(doc: jsPDF, region: PixelRegion, colorHex: string, cellCm: number, originXcm: number, originYcm: number): void {
  const width = (region.x1 - region.x0) * cellCm;
  const height = (region.y1 - region.y0) * cellCm;
  const [fr, fg, fb] = hexToRgb(colorHex);
  const fineLum = 0.299 * fr + 0.587 * fg + 0.114 * fb;
  // Evita linha preta invisivel sobre tacos pretos
  if (fineLum < 45) {
    doc.setDrawColor(125, 138, 156);
  } else {
    doc.setDrawColor(fr, fg, fb);
  }
  doc.setLineWidth(0.01);
  const firstX = Math.ceil(region.x0 / CM_POR_PIXEL) * CM_POR_PIXEL;
  for (let x = firstX; x <= region.x1; x += CM_POR_PIXEL) {
    const rel = (x - region.x0) * cellCm;
    doc.line(originXcm + rel, originYcm, originXcm + rel, originYcm + height);
  }
  const firstY = Math.ceil(region.y0 / CM_POR_PIXEL) * CM_POR_PIXEL;
  for (let y = firstY; y <= region.y1; y += CM_POR_PIXEL) {
    const rel = (y - region.y0) * cellCm;
    doc.line(originXcm, originYcm + rel, originXcm + width, originYcm + rel);
  }
  doc.rect(originXcm, originYcm, width, height, 'S');
}

/** Linhas da grade de folhas/tacos, alinhadas com a grade GLOBAL (nao
 * reinicia do zero em cada regiao/pagina). */
function drawCoarseGridOverlay(doc: jsPDF, region: PixelRegion, coarseCols: number, coarseRows: number, colorHex: string, cellCm: number, originXcm: number, originYcm: number): void {
  const width = (region.x1 - region.x0) * cellCm;
  const height = (region.y1 - region.y0) * cellCm;
  doc.setDrawColor(...hexToRgb(colorHex));
  doc.setLineWidth(0.035);
  const firstX = Math.ceil(region.x0 / coarseCols) * coarseCols;
  for (let x = firstX; x <= region.x1; x += coarseCols) {
    const rel = (x - region.x0) * cellCm;
    doc.line(originXcm + rel, originYcm, originXcm + rel, originYcm + height);
  }
  const firstY = Math.ceil(region.y0 / coarseRows) * coarseRows;
  for (let y = firstY; y <= region.y1; y += coarseRows) {
    const rel = (y - region.y0) * cellCm;
    doc.line(originXcm, originYcm + rel, originXcm + width, originYcm + rel);
  }
}

function addBandeiraPage(doc: jsPDF, options: BandeiraPdfOptions, region: PixelRegion, colorNumberMap: Map<string, number>): void {
  const spaced = Boolean(options.separatePlacas && options.coarseCols > 0 && options.coarseRows > 0);
  if (spaced) {
    const stepX = Math.max(CM_POR_PIXEL, options.coarseCols);
    const stepY = Math.max(CM_POR_PIXEL, options.coarseRows);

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

    const baseTacoCm = computeTacoRenderCm(region);
    const estGapTacos = 0.45;
    const totalTacosW = (region.x1 - region.x0) / CM_POR_PIXEL + Math.max(0, xRanges.length - 1) * estGapTacos;
    const totalTacosH = (region.y1 - region.y0) / CM_POR_PIXEL + Math.max(0, yRanges.length - 1) * estGapTacos;
    const scaleWithGaps = Math.min(1, MAX_PAGE_DIM_CM / Math.max(totalTacosW * baseTacoCm, totalTacosH * baseTacoCm, 0.001));
    const tacoCm = baseTacoCm * scaleWithGaps;
    const cellCm = tacoCm / CM_POR_PIXEL;
    const gapCm = Math.max(0.16, tacoCm * 0.45);
    const borderWidthCm = Math.max(0.04, Math.min(0.11, tacoCm * 0.09));

    const width = (region.x1 - region.x0) * cellCm + Math.max(0, xRanges.length - 1) * gapCm;
    const height = (region.y1 - region.y0) * cellCm + Math.max(0, yRanges.length - 1) * gapCm;
    const pageWidthCm = Math.max(width + MARGIN_CM * 2, MARGIN_CM * 2 + 10);
    const pageHeightCm = height + MARGIN_CM * 2 + CAPTION_H_CM;
    doc.addPage([pageWidthCm, pageHeightCm], pageWidthCm >= pageHeightCm ? 'l' : 'p');

    const placaColsTacos = Math.max(1, Math.round(stepX / CM_POR_PIXEL));
    const placaRowsTacos = Math.max(1, Math.round(stepY / CM_POR_PIXEL));
    drawCaption(
      doc,
      pageWidthCm,
      options.nome,
      `${region.label} · Placas separadas (${placaColsTacos}×${placaRowsTacos} tacos)`
    );

    const originX = MARGIN_CM;
    const originY = MARGIN_CM + CAPTION_H_CM;
    const gapRgb = hexToRgb(options.placaGapColor || '#ffffff');
    doc.setFillColor(...gapRgb);
    doc.rect(originX - 0.15, originY - 0.15, width + 0.3, height + 0.3, 'F');

    const borderRgb = hexToRgb(options.placaBorderColor || options.coarseGridColor || '#c026d3');
    let curY = originY;
    for (let yi = 0; yi < yRanges.length; yi += 1) {
      const [ry0, ry1] = yRanges[yi];
      const blockH = (ry1 - ry0) * cellCm;
      let curX = originX;
      for (let xi = 0; xi < xRanges.length; xi += 1) {
        const [rx0, rx1] = xRanges[xi];
        const blockW = (rx1 - rx0) * cellCm;
        const subRegion: PixelRegion = { x0: rx0, y0: ry0, x1: rx1, y1: ry1, label: '' };

        drawRegionPixels(doc, options.colors, options.gridWidth, subRegion, cellCm, curX, curY);
        if (options.showFineGrid) {
          drawFineGridOverlay(doc, subRegion, options.fineGridColor, cellCm, curX, curY);
        }
        if (options.showNumbers) {
          drawTacoNumbers(doc, options.colors, options.gridWidth, subRegion, colorNumberMap, cellCm, curX, curY);
        }
        doc.setDrawColor(...borderRgb);
        doc.setLineWidth(borderWidthCm);
        doc.rect(curX, curY, blockW, blockH, 'S');

        curX += blockW + gapCm;
      }
      curY += blockH + gapCm;
    }

    drawPdfWatermark(doc, options.watermarkDataUrl, pageWidthCm / 2, MARGIN_CM + CAPTION_H_CM + height / 2, Math.min(width, height) * 0.35, 0.14);
    return;
  }

  const cellCm = computeTacoRenderCm(region) / CM_POR_PIXEL;
  const width = (region.x1 - region.x0) * cellCm;
  const height = (region.y1 - region.y0) * cellCm;
  const pageWidthCm = Math.max(width + MARGIN_CM * 2, MARGIN_CM * 2 + 3);
  const pageHeightCm = height + MARGIN_CM * 2 + CAPTION_H_CM;
  doc.addPage([pageWidthCm, pageHeightCm], pageWidthCm >= pageHeightCm ? 'l' : 'p');
  drawCaption(doc, pageWidthCm, options.nome, region.label);
  const originX = MARGIN_CM;
  const originY = MARGIN_CM + CAPTION_H_CM;
  drawRegionPixels(doc, options.colors, options.gridWidth, region, cellCm, originX, originY);
  if (options.showFineGrid) {
    drawFineGridOverlay(doc, region, options.fineGridColor, cellCm, originX, originY);
  }
  if (options.showCoarseGrid && options.coarseCols > 0 && options.coarseRows > 0) {
    drawCoarseGridOverlay(doc, region, options.coarseCols, options.coarseRows, options.coarseGridColor, cellCm, originX, originY);
  }
  if (options.showNumbers) {
    drawTacoNumbers(doc, options.colors, options.gridWidth, region, colorNumberMap, cellCm, originX, originY);
  }
  drawPdfWatermark(doc, options.watermarkDataUrl, pageWidthCm / 2, MARGIN_CM + CAPTION_H_CM + height / 2, Math.min(width, height) * 0.35, 0.14);
}

/** Desenha o cabecalho + stats + tabela de cores (com o numero de cada cor,
 * igual a legenda da aba Numerar) na pagina de capa. Devolve a altura usada —
 * chamada 1x numa pagina "de sobra" so pra medir, e 1x na pagina de verdade
 * (ja no tamanho exato) pra desenhar de fato. */
function renderInfoPage(doc: jsPDF, options: BandeiraPdfOptions, pageWidthCm: number): number {
  const { nome, larguraCm, alturaCm, colorSummary } = options;
  const contentX = MARGIN_CM;
  const contentW = pageWidthCm - MARGIN_CM * 2;
  let y = MARGIN_CM;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('BANDEIRA — MAPA DE MONTAGEM', contentX, y + ptToCm(9));
  doc.setFont('helvetica', 'normal');
  doc.text(new Date().toLocaleDateString('pt-BR'), contentX + contentW, y + ptToCm(9), { align: 'right' });
  y += ptToCm(9) + 0.25;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(...TEXT_DARK);
  doc.text(nome, contentX, y + ptToCm(19));
  y += ptToCm(19) + 0.5;

  const tacoPadraoAreaCm2 = CM_POR_PIXEL * CM_POR_PIXEL;
  const tacosPerFolha = computeTacosPerFolha(options.tacoSizeCm);
  let totalPixels = 0;
  let totalTacos = 0;
  let totalFolhas = 0;
  const rowsWithCounts = colorSummary.map((entry) => {
    const tacos = Math.round(entry.count / tacoPadraoAreaCm2);
    const folhas = tacosPerFolha > 0 ? Math.ceil(tacos / tacosPerFolha) : 0;
    totalPixels += entry.count;
    totalTacos += tacos;
    totalFolhas += folhas;
    return { entry, tacos, folhas };
  });

  const statBoxH = 1.65;
  const statGap = 0.3;
  const statBoxW = (contentW - statGap) / 2;
  const tacosPorFolhaInfo = computeTacosPerFolha(options.tacoSizeCm);
  const stats: Array<[string, string]> = [
    ['TAMANHO REAL', `${formatCm(larguraCm)} x ${formatCm(alturaCm)}`],
    ['TAMANHO DO TACO SOLICITADO', `${options.tacoSizeCm}cm (${tacosPorFolhaInfo}/folha)`],
    ['CORES DISTINTAS', String(colorSummary.length)],
    ['TOTAL DE TACOS / FOLHAS', `${totalTacos.toLocaleString('pt-BR')} tacos · ${totalFolhas.toLocaleString('pt-BR')} fl`],
  ];
  stats.forEach(([label, value], index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const boxX = contentX + col * (statBoxW + statGap);
    const boxY = y + row * (statBoxH + statGap);
    doc.setFillColor(...BG_LIGHT);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.01);
    doc.roundedRect(boxX, boxY, statBoxW, statBoxH, 0.08, 0.08, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(label, boxX + 0.3, boxY + 0.55);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(...TEXT_DARK);
    doc.text(value, boxX + 0.3, boxY + 1.25);
  });
  y += statBoxH * 2 + statGap + 0.6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text('Tabela de cores', contentX, y + ptToCm(9.5));
  y += ptToCm(9.5) + 0.3;

  const numColW = 0.9;
  const swatchColW = 1.1;
  const pixelsColW = 2.7;
  const tacosColW = 2.1;
  const folhasColW = 2.1;
  const nameColW = contentW - numColW - swatchColW - pixelsColW - tacosColW - folhasColW;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('#', contentX, y + ptToCm(7.5));
  doc.text('NOME', contentX + numColW + swatchColW, y + ptToCm(7.5));
  doc.text('PIXELS', contentX + numColW + swatchColW + nameColW, y + ptToCm(7.5));
  doc.text(`TACOS (${CM_POR_PIXEL}cm)`, contentX + numColW + swatchColW + nameColW + pixelsColW, y + ptToCm(7.5));
  doc.text(`FOLHAS (${options.tacoSizeCm}cm)`, contentX + numColW + swatchColW + nameColW + pixelsColW + tacosColW, y + ptToCm(7.5));
  y += ptToCm(7.5) + 0.12;
  doc.setDrawColor(...BORDER_LIGHT);
  doc.setLineWidth(0.015);
  doc.line(contentX, y, contentX + contentW, y);
  y += 0.4;

  rowsWithCounts.forEach(({ entry, tacos, folhas }, index) => {
    const rowY = y;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...TEXT_DARK);
    doc.text(String(index + 1), contentX, rowY);
    doc.setFillColor(...hexToRgb(entry.hex));
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.01);
    doc.roundedRect(contentX + numColW, rowY - 0.32, 0.7, 0.42, 0.05, 0.05, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT_BODY);
    doc.text(entry.name, contentX + numColW + swatchColW, rowY);
    doc.text(entry.count.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW, rowY);
    doc.setFont('helvetica', 'bold');
    doc.text(tacos.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW + pixelsColW, rowY);
    doc.text(folhas.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW + pixelsColW + tacosColW, rowY);
    y += 0.55;
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.008);
    doc.line(contentX, y - 0.2, contentX + contentW, y - 0.2);
  });
  doc.setFillColor(...BG_LIGHT);
  doc.rect(contentX, y - 0.16, contentW, 0.62, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(...TEXT_DARK);
  doc.text('TOTAL GERAL', contentX + numColW + swatchColW, y + 0.24);
  doc.text(totalPixels.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW, y + 0.24);
  doc.text(totalTacos.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW + pixelsColW, y + 0.24);
  doc.text(totalFolhas.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW + pixelsColW + tacosColW, y + 0.24);
  y += 0.68;
  y += 0.2 + MARGIN_CM - 0.4;
  return y;
}

/**
 * Gera o PDF de referencia da bandeira (estilo pintura numerada, pra
 * contar/montar os tacos) — NAO e um arquivo de corte em escala fisica 1:1
 * (isso ficou pra Fase 2). Estrutura: 1a pagina = capa (stats + tabela de
 * cores numerada), depois 1 pagina por parte (inteira, ou 2 = topo/base, ou
 * 4 = grade 2x2), cada uma com a grade de folhas/tacos e o numero de cada
 * cor desenhados em cima dos blocos.
 */
export function buildBandeiraPdf(options: BandeiraPdfOptions): Blob {
  const regions = computeBandeiraRegions(
    options.gridWidth,
    options.gridHeight,
    options.divisionMode,
    options.coarseCols,
    options.coarseRows,
    options.showCoarseGrid,
    options.splitX,
    options.splitY,
    options.pageCols,
    options.pageRows
  );
  const colorNumberMap = new Map<string, number>();
  options.colorSummary.forEach((entry, index) => {
    colorNumberMap.set(entry.hex, index + 1);
    colorNumberMap.set(entry.hex.toLowerCase(), index + 1);
  });

  const infoWidthCm = INFO_WIDTH_CM;
  const measureDoc = new jsPDF({ unit: 'cm', format: [infoWidthCm, 400], orientation: 'p' });
  const infoHeightCm = renderInfoPage(measureDoc, options, infoWidthCm);

  const doc = new jsPDF({
    unit: 'cm',
    format: [infoWidthCm, infoHeightCm],
    orientation: infoWidthCm >= infoHeightCm ? 'l' : 'p',
  });
  doc.setProperties({ title: options.nome || 'Bandeira' });
  renderInfoPage(doc, options, infoWidthCm);
  drawPdfWatermark(doc, options.watermarkDataUrl, infoWidthCm / 2, infoHeightCm / 2, Math.min(infoWidthCm, infoHeightCm) * 0.42, 0.11);

  for (const region of regions) {
    addBandeiraPage(doc, options, region, colorNumberMap);
  }

  return doc.output('blob');
}
