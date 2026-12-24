import { jsPDF } from 'jspdf';
import type { BandeiraColorSummaryEntry } from './bandeiraImage';
import { BG_LIGHT, BORDER_LIGHT, drawCaption, drawPdfWatermark, formatCm, hexToRgb, MARGIN_CM, ptToCm, TEXT_BODY, TEXT_DARK, TEXT_MUTED } from './pdfDrawHelpers';

export type PainelDivisionMode = 'inteira' | '2' | '4' | '6' | '8' | '8h' | 'custom';
export type PainelDisplayMode = 'quadrado' | 'bolinha';

/** Preto e tratado como "modulo apagado/fundo" no Painel — nao entra na
 * tabela de cores/contagem (nao se compra modulo preto). */
const PAINEL_BLACK_HEX = '#000000';

export interface PainelPdfOptions {
  nome: string;
  larguraCm: number;
  alturaCm: number;
  malhaCm: number;
  gridWidth: number;
  gridHeight: number;
  /** Linha a linha, index = y * gridWidth + x. */
  colors: string[];
  /** Ja ordenada (define o numero de cada cor: indice + 1) — sem preto. */
  colorSummary: BandeiraColorSummaryEntry[];
  divisionMode: PainelDivisionMode;
  displayMode: PainelDisplayMode;
  showFineGrid: boolean;
  fineGridColor: string;
  /** Grade de divisoes (ex: 5x5 modulos) — so organizacao visual, sem
   * relacao com corte/contagem de material. */
  showDivisionGrid: boolean;
  divisionGridColor: string;
  divisionCols: number;
  divisionRows: number;
  /** Desenha o numero de cada cor em cima das celulas (aba Numerar). Quando
   * false, o desenho sai limpo, sem numeros. */
  showNumbers: boolean;
  /** Data URL da logo (sistema ou cliente) para carimbar marca d'agua no PDF. */
  watermarkDataUrl?: string | null;
  /** Coordenada X (em modulos) do corte vertical quando ha 2 colunas. */
  splitX?: number | null;
  /** Coordenada Y (em modulos) do corte horizontal quando ha 2 linhas. */
  splitY?: number | null;
  /** Quantidade personalizada de colunas/linhas de paginas no modo 'custom'. */
  pageCols?: number;
  pageRows?: number;
}

const INFO_WIDTH_CM = 19;
const CAPTION_H_CM = 1.3;
/** Tamanho "de papel" de cada malha desenhada no PDF — folha de referencia
 * pra contar/montar, nao um recorte fisico em escala 1:1. */
const DEFAULT_CELL_RENDER_CM = 0.6;
/** Nunca deixa uma pagina passar disso (bem abaixo do limite tecnico do
 * jsPDF, ~480cm) — paineis grandes desenham as malhas menores, mas sempre
 * cabem numa pagina so. */
const MAX_PAGE_DIM_CM = 220;
const MIN_CELL_CM_FOR_NUMBER = 0.32;
/** Fundo escuro atras das bolinhas — visual de painel de LED apagado. */
const BOLINHA_BG_RGB: [number, number, number] = [8, 16, 11];
const BOLINHA_RADIUS_RATIO = 0.32;

export interface PixelRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  label: string;
}

export function getPainelSplitStep(total: number, divisionStep: number, showDivision: boolean): number {
  if (showDivision && divisionStep >= 2 && divisionStep < total) {
    return divisionStep;
  }
  return 1;
}

export function snapPainelSplitCoord(target: number, total: number, step: number): number {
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

export function resolvePainelPageGrid(
  mode: PainelDivisionMode,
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

function buildAlignedPainelSplits(
  total: number,
  parts: number,
  preferredStep: number,
  manualMid?: number | null
): number[] {
  if (parts <= 1 || total <= 1) {
    return [0, total];
  }
  const safeParts = Math.min(parts, total);
  if (safeParts === 2) {
    const mid = snapPainelSplitCoord(manualMid ?? total / 2, total, preferredStep);
    return mid > 0 && mid < total ? [0, mid, total] : [0, total];
  }

  let step = Math.max(1, preferredStep);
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

/** Divide o painel nas partes pedidas (1, 2, 4, 6, 8 ou grade personalizada
 * C×L), alinhando os cortes na grade de divisoes quando ativa. */
export function computePainelRegions(
  gridWidth: number,
  gridHeight: number,
  mode: PainelDivisionMode,
  divisionCols = 0,
  divisionRows = 0,
  showDivisionGrid = false,
  splitX?: number | null,
  splitY?: number | null,
  customPageCols = 2,
  customPageRows = 4
): PixelRegion[] {
  const { cols, rows } = resolvePainelPageGrid(mode, customPageCols, customPageRows);
  if (cols <= 1 && rows <= 1) {
    return [{ x0: 0, y0: 0, x1: gridWidth, y1: gridHeight, label: 'Painel inteiro' }];
  }

  const stepX = getPainelSplitStep(gridWidth, divisionCols, showDivisionGrid);
  const stepY = getPainelSplitStep(gridHeight, divisionRows, showDivisionGrid);
  const xCuts = buildAlignedPainelSplits(gridWidth, cols, stepX, splitX);
  const yCuts = buildAlignedPainelSplits(gridHeight, rows, stepY, splitY);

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

/** Tamanho de celula (em cm de papel) que faz essa regiao caber em
 * MAX_PAGE_DIM_CM — nunca maior que DEFAULT_CELL_RENDER_CM. */
function computeCellRenderCm(region: PixelRegion): number {
  const cellsWide = region.x1 - region.x0;
  const cellsTall = region.y1 - region.y0;
  const naturalW = cellsWide * DEFAULT_CELL_RENDER_CM;
  const naturalH = cellsTall * DEFAULT_CELL_RENDER_CM;
  const scale = Math.min(1, MAX_PAGE_DIM_CM / Math.max(naturalW, naturalH, 0.001));
  return DEFAULT_CELL_RENDER_CM * scale;
}

/** Modo quadrado: mescla celulas iguais seguidas em CADA linha num unico
 * retangulo (RLE horizontal), senao um painel de milhares de celulas geraria
 * milhares de retangulos. */
function drawRegionSquares(doc: jsPDF, colors: string[], gridWidth: number, region: PixelRegion, cellCm: number, originXcm: number, originYcm: number): void {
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

/** Modo bolinha: fundo escuro (1 retangulo so pra regiao inteira) + 1 circulo
 * colorido por celula — visual de painel de LED. */
function drawRegionDots(doc: jsPDF, colors: string[], gridWidth: number, region: PixelRegion, cellCm: number, originXcm: number, originYcm: number): void {
  const width = (region.x1 - region.x0) * cellCm;
  const height = (region.y1 - region.y0) * cellCm;
  doc.setFillColor(...BOLINHA_BG_RGB);
  doc.rect(originXcm, originYcm, width, height, 'F');

  const radius = Math.max(0.02, cellCm * BOLINHA_RADIUS_RATIO);
  for (let y = region.y0; y < region.y1; y += 1) {
    for (let x = region.x0; x < region.x1; x += 1) {
      const hex = colors[y * gridWidth + x];
      if (hex === PAINEL_BLACK_HEX) {
        continue;
      }
      const cx = originXcm + (x - region.x0) * cellCm + cellCm / 2;
      const cy = originYcm + (y - region.y0) * cellCm + cellCm / 2;
      doc.setFillColor(...hexToRgb(hex));
      doc.circle(cx, cy, radius, 'F');
    }
  }
}

/** 1 numero por celula de malha — pula a numeracao de celulas pretas (fundo
 * apagado, nao e um modulo real). */
function drawCellNumbers(doc: jsPDF, colors: string[], gridWidth: number, region: PixelRegion, colorNumberMap: Map<string, number>, cellCm: number, originXcm: number, originYcm: number): void {
  if (cellCm < MIN_CELL_CM_FOR_NUMBER) {
    return;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(5, Math.min(24, cellCm * 28.35 * 0.42)));
  for (let y = region.y0; y < region.y1; y += 1) {
    for (let x = region.x0; x < region.x1; x += 1) {
      const hex = colors[y * gridWidth + x];
      const number = colorNumberMap.get(hex);
      if (number == null) {
        continue;
      }
      const [r, g, b] = hexToRgb(hex);
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      doc.setTextColor(luminance > 140 ? 30 : 245, luminance > 140 ? 30 : 245, luminance > 140 ? 30 : 245);
      const cx = originXcm + (x - region.x0) * cellCm + cellCm / 2;
      const cy = originYcm + (y - region.y0) * cellCm + cellCm / 2;
      doc.text(String(number), cx, cy, { align: 'center', baseline: 'middle' });
    }
  }
}

function drawFineGridOverlay(doc: jsPDF, region: PixelRegion, colorHex: string, cellCm: number, originXcm: number, originYcm: number): void {
  const width = (region.x1 - region.x0) * cellCm;
  const height = (region.y1 - region.y0) * cellCm;
  doc.setDrawColor(...hexToRgb(colorHex));
  doc.setLineWidth(0.008);
  for (let x = region.x0; x <= region.x1; x += 1) {
    const rel = (x - region.x0) * cellCm;
    doc.line(originXcm + rel, originYcm, originXcm + rel, originYcm + height);
  }
  for (let y = region.y0; y <= region.y1; y += 1) {
    const rel = (y - region.y0) * cellCm;
    doc.line(originXcm, originYcm + rel, originXcm + width, originYcm + rel);
  }
}

/** Grade de divisoes (ex: 5x5 modulos), alinhada com a grade GLOBAL (nao
 * reinicia do zero em cada regiao/pagina) — so organizacao visual. */
function drawDivisionGridOverlay(doc: jsPDF, region: PixelRegion, divisionCols: number, divisionRows: number, colorHex: string, cellCm: number, originXcm: number, originYcm: number): void {
  const width = (region.x1 - region.x0) * cellCm;
  const height = (region.y1 - region.y0) * cellCm;
  doc.setDrawColor(...hexToRgb(colorHex));
  doc.setLineWidth(0.035);
  const firstX = Math.ceil(region.x0 / divisionCols) * divisionCols;
  for (let x = firstX; x <= region.x1; x += divisionCols) {
    const rel = (x - region.x0) * cellCm;
    doc.line(originXcm + rel, originYcm, originXcm + rel, originYcm + height);
  }
  const firstY = Math.ceil(region.y0 / divisionRows) * divisionRows;
  for (let y = firstY; y <= region.y1; y += divisionRows) {
    const rel = (y - region.y0) * cellCm;
    doc.line(originXcm, originYcm + rel, originXcm + width, originYcm + rel);
  }
}

function addPainelPage(doc: jsPDF, options: PainelPdfOptions, region: PixelRegion, colorNumberMap: Map<string, number>): void {
  const cellCm = computeCellRenderCm(region);
  const width = (region.x1 - region.x0) * cellCm;
  const height = (region.y1 - region.y0) * cellCm;
  const pageWidthCm = Math.max(width + MARGIN_CM * 2, MARGIN_CM * 2 + 3);
  const pageHeightCm = height + MARGIN_CM * 2 + CAPTION_H_CM;
  doc.addPage([pageWidthCm, pageHeightCm], pageWidthCm >= pageHeightCm ? 'l' : 'p');
  drawCaption(doc, pageWidthCm, options.nome, region.label);
  const originX = MARGIN_CM;
  const originY = MARGIN_CM + CAPTION_H_CM;
  if (options.displayMode === 'bolinha') {
    drawRegionDots(doc, options.colors, options.gridWidth, region, cellCm, originX, originY);
  } else {
    drawRegionSquares(doc, options.colors, options.gridWidth, region, cellCm, originX, originY);
  }
  if (options.showFineGrid) {
    drawFineGridOverlay(doc, region, options.fineGridColor, cellCm, originX, originY);
  }
  if (options.showDivisionGrid && options.divisionCols > 0 && options.divisionRows > 0) {
    drawDivisionGridOverlay(doc, region, options.divisionCols, options.divisionRows, options.divisionGridColor, cellCm, originX, originY);
  }
  if (options.showNumbers) {
    drawCellNumbers(doc, options.colors, options.gridWidth, region, colorNumberMap, cellCm, originX, originY);
  }
  drawPdfWatermark(doc, options.watermarkDataUrl, pageWidthCm / 2, MARGIN_CM + CAPTION_H_CM + height / 2, Math.min(width, height) * 0.35, 0.15);
}

/** Desenha o cabecalho + stats + tabela de cores (numerada, sem preto) na
 * pagina de capa. Devolve a altura usada — chamada 1x numa pagina "de sobra"
 * so pra medir, e 1x na pagina de verdade (ja no tamanho exato) pra desenhar. */
function renderInfoPage(doc: jsPDF, options: PainelPdfOptions, pageWidthCm: number): number {
  const { nome, larguraCm, alturaCm, colorSummary } = options;
  const contentX = MARGIN_CM;
  const contentW = pageWidthCm - MARGIN_CM * 2;
  let y = MARGIN_CM;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('PAINEL — MAPA DE MONTAGEM', contentX, y + ptToCm(9));
  doc.setFont('helvetica', 'normal');
  doc.text(new Date().toLocaleDateString('pt-BR'), contentX + contentW, y + ptToCm(9), { align: 'right' });
  y += ptToCm(9) + 0.25;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(...TEXT_DARK);
  doc.text(nome, contentX, y + ptToCm(19));
  y += ptToCm(19) + 0.5;

  const totalModulos = colorSummary.reduce((sum, entry) => sum + entry.count, 0);
  const statBoxH = 1.65;
  const statGap = 0.3;
  const statBoxW = (contentW - statGap) / 2;
  const stats: Array<[string, string]> = [
    ['TAMANHO REAL', `${formatCm(larguraCm)} x ${formatCm(alturaCm)}`],
    ['MALHA', `${options.malhaCm}cm`],
    ['CORES DISTINTAS', String(colorSummary.length)],
    ['TOTAL DE MODULOS (LANTERNAS)', totalModulos.toLocaleString('pt-BR')],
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
    doc.setFontSize(12);
    doc.setTextColor(...TEXT_DARK);
    doc.text(value, boxX + 0.3, boxY + 1.25);
  });
  y += statBoxH * 2 + statGap + 0.6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text('Tabela de cores (modulos)', contentX, y + ptToCm(9.5));
  y += ptToCm(9.5) + 0.3;

  const numColW = 0.9;
  const swatchColW = 1.1;
  const qtyColW = 4.5;
  const nameColW = contentW - numColW - swatchColW - qtyColW;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('#', contentX, y + ptToCm(7.5));
  doc.text('NOME', contentX + numColW + swatchColW, y + ptToCm(7.5));
  doc.text(`MODULOS (${options.malhaCm}cm)`, contentX + numColW + swatchColW + nameColW, y + ptToCm(7.5));
  y += ptToCm(7.5) + 0.12;
  doc.setDrawColor(...BORDER_LIGHT);
  doc.setLineWidth(0.015);
  doc.line(contentX, y, contentX + contentW, y);
  y += 0.4;

  colorSummary.forEach((entry, index) => {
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
    doc.setFont('helvetica', 'bold');
    doc.text(entry.count.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW, rowY);
    y += 0.55;
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.008);
    doc.line(contentX, y - 0.2, contentX + contentW, y - 0.2);
  });
  // Linha de SOMA TOTAL na tabela
  doc.setFillColor(...BG_LIGHT);
  doc.rect(contentX, y - 0.16, contentW, 0.62, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text('TOTAL GERAL (LANTERNAS / MODULOS)', contentX + numColW + swatchColW, y + 0.24);
  doc.text(totalModulos.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW, y + 0.24);
  y += 0.68;
  y += 0.2 + MARGIN_CM - 0.4;
  return y;
}

/**
 * Gera o PDF de referencia do painel (estilo pintura numerada, pra
 * contar/montar os modulos de malha). Sem conceito de "folha de material" —
 * a cor preta (modulo apagado/fundo) nao entra na tabela/contagem. Estrutura:
 * 1a pagina = capa (stats + tabela de cores numerada, sem preto), depois 1
 * pagina por parte (inteira, ou 2 = topo/base, ou 4 = grade 2x2), no modo
 * quadrado ou bolinha.
 */
export function buildPainelPdf(rawOptions: PainelPdfOptions): Blob {
  // preto e modulo apagado/fundo — nunca entra na tabela/contagem/numeracao,
  // mesmo que o chamador tenha esquecido de filtrar.
  const options: PainelPdfOptions = {
    ...rawOptions,
    colorSummary: rawOptions.colorSummary.filter((entry) => entry.hex.toLowerCase() !== PAINEL_BLACK_HEX),
  };
  const regions = computePainelRegions(
    options.gridWidth,
    options.gridHeight,
    options.divisionMode,
    options.divisionCols,
    options.divisionRows,
    options.showDivisionGrid,
    options.splitX,
    options.splitY,
    options.pageCols,
    options.pageRows
  );
  const colorNumberMap = new Map<string, number>();
  options.colorSummary.forEach((entry, index) => colorNumberMap.set(entry.hex, index + 1));

  const infoWidthCm = INFO_WIDTH_CM;
  const measureDoc = new jsPDF({ unit: 'cm', format: [infoWidthCm, 400], orientation: 'p' });
  const infoHeightCm = renderInfoPage(measureDoc, options, infoWidthCm);

  const doc = new jsPDF({
    unit: 'cm',
    format: [infoWidthCm, infoHeightCm],
    orientation: infoWidthCm >= infoHeightCm ? 'l' : 'p',
  });
  doc.setProperties({ title: options.nome || 'Painel' });
  renderInfoPage(doc, options, infoWidthCm);
  drawPdfWatermark(doc, options.watermarkDataUrl, infoWidthCm / 2, infoHeightCm / 2, Math.min(infoWidthCm, infoHeightCm) * 0.42, 0.11);

  for (const region of regions) {
    addPainelPage(doc, options, region, colorNumberMap);
  }

  return doc.output('blob');
}
