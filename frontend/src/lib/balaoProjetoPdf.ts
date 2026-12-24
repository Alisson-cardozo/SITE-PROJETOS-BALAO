import { jsPDF } from 'jspdf';
import { computeTacosPerFolha, type BandeiraColorSummaryEntry } from './bandeiraImage';
import type { BalaoProjetoMode } from './balaoProjetoStorage';
import {
  BG_LIGHT,
  BORDER_LIGHT,
  drawCaption,
  formatCm,
  hexToRgb,
  MARGIN_CM,
  ptToCm,
  TEXT_BODY,
  TEXT_DARK,
  TEXT_MUTED,
} from './pdfDrawHelpers';

export interface BalaoProjetoPdfOptions {
  nome: string;
  mode: BalaoProjetoMode;
  tamanhoBalaoCm: number;
  gomos: number;
  tacosPorGomo: number;
  tacosSubindo: number;
  tacoSizeCm: number;
  corrido: boolean;
  gridWidth: number;
  gridHeight: number;
  colors: string[];
  colorSummary: BandeiraColorSummaryEntry[];
  showFineGrid: boolean;
  fineGridColor: string;
  showGomoLines: boolean;
  gomoLineColor: string;
  customGridEnabled: boolean;
  customGridCols: number;
  customGridRows: number;
  customGridColor: string;
  customGridThickness: number;
  showNumbers: boolean;
  includePlacasPages: boolean;
  spacedEnabled?: boolean;
  spacedCols?: number;
  spacedRows?: number;
  spacedBorderColor?: string;
  spacedGapColor?: string;
}

const INFO_WIDTH_CM = 19;
const CAPTION_H_CM = 1.3;
const DEFAULT_CELL_CM = 0.65;
const MAX_PAGE_DIM_CM = 220;
const MIN_CELL_CM_FOR_NUMBER = 0.22;

function computeCellRenderCm(cols: number, rows: number, targetCellCm = DEFAULT_CELL_CM): number {
  const naturalW = cols * targetCellCm;
  const naturalH = rows * targetCellCm;
  const scale = Math.min(1, MAX_PAGE_DIM_CM / Math.max(naturalW, naturalH, 0.001));
  return targetCellCm * scale;
}

function drawRegionCells(
  doc: jsPDF,
  colors: string[],
  gridWidth: number,
  x0: number,
  y0: number,
  cols: number,
  rows: number,
  cellCm: number,
  originX: number,
  originY: number
): void {
  for (let dy = 0; dy < rows; dy += 1) {
    const gy = y0 + dy;
    let runStart = 0;
    let runColor = colors[gy * gridWidth + x0];
    for (let dx = 1; dx <= cols; dx += 1) {
      const current = dx < cols ? colors[gy * gridWidth + (x0 + dx)] : null;
      if (current !== runColor) {
        doc.setFillColor(...hexToRgb(runColor));
        doc.rect(originX + runStart * cellCm, originY + dy * cellCm, (dx - runStart) * cellCm, cellCm, 'F');
        runStart = dx;
        runColor = current as string;
      }
    }
  }
}

function drawFineGrid(
  doc: jsPDF,
  cols: number,
  rows: number,
  colorHex: string,
  cellCm: number,
  originX: number,
  originY: number
): void {
  const w = cols * cellCm;
  const h = rows * cellCm;
  const [fr, fg, fb] = hexToRgb(colorHex);
  const fineLum = 0.299 * fr + 0.587 * fg + 0.114 * fb;
  if (fineLum < 45) {
    doc.setDrawColor(125, 138, 156);
  } else {
    doc.setDrawColor(fr, fg, fb);
  }
  doc.setLineWidth(0.01);
  for (let x = 0; x <= cols; x += 1) {
    const px = originX + x * cellCm;
    doc.line(px, originY, px, originY + h);
  }
  for (let y = 0; y <= rows; y += 1) {
    const py = originY + y * cellCm;
    doc.line(originX, py, originX + w, py);
  }
}

function drawGomoLines(
  doc: jsPDF,
  x0: number,
  cols: number,
  rows: number,
  tacosPorGomo: number,
  colorHex: string,
  cellCm: number,
  originX: number,
  originY: number
): void {
  if (tacosPorGomo <= 0) return;
  const h = rows * cellCm;
  doc.setDrawColor(...hexToRgb(colorHex));
  doc.setLineWidth(0.032);
  for (let dx = 0; dx <= cols; dx += 1) {
    const gx = x0 + dx;
    if (gx % tacosPorGomo === 0) {
      const px = originX + dx * cellCm;
      doc.line(px, originY, px, originY + h);
    }
  }
}

function drawCustomPlacasGrid(
  doc: jsPDF,
  cols: number,
  rows: number,
  customCols: number,
  customRows: number,
  colorHex: string,
  thicknessPx: number,
  cellCm: number,
  originX: number,
  originY: number
): void {
  if (customCols <= 0 || customRows <= 0) return;
  const w = cols * cellCm;
  const h = rows * cellCm;
  doc.setDrawColor(...hexToRgb(colorHex));
  doc.setLineWidth(Math.max(0.025, Math.min(0.12, thicknessPx * 0.022)));
  for (let x = 0; x <= cols; x += customCols) {
    const px = originX + x * cellCm;
    doc.line(px, originY, px, originY + h);
  }
  if (cols % customCols !== 0) {
    doc.line(originX + w, originY, originX + w, originY + h);
  }
  for (let y = 0; y <= rows; y += customRows) {
    const py = originY + y * cellCm;
    doc.line(originX, py, originX + w, py);
  }
  if (rows % customRows !== 0) {
    doc.line(originX, originY + h, originX + w, originY + h);
  }
}

function drawCellNumbersRegion(
  doc: jsPDF,
  colors: string[],
  gridWidth: number,
  x0: number,
  y0: number,
  cols: number,
  rows: number,
  colorNumberMap: Map<string, number>,
  cellCm: number,
  originX: number,
  originY: number
): void {
  if (cellCm < MIN_CELL_CM_FOR_NUMBER) return;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(5, Math.min(20, cellCm * 28.35 * 0.42)));
  for (let dy = 0; dy < rows; dy += 1) {
    const gy = y0 + dy;
    for (let dx = 0; dx < cols; dx += 1) {
      const hex = colors[gy * gridWidth + (x0 + dx)];
      const number = colorNumberMap.get(hex) ?? colorNumberMap.get((hex || '').toLowerCase());
      if (number == null) continue;
      const [r, g, b] = hexToRgb(hex);
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luminance > 145) {
        doc.setTextColor(17, 24, 39);
      } else {
        doc.setTextColor(255, 255, 255);
      }
      doc.text(String(number), originX + dx * cellCm + cellCm / 2, originY + dy * cellCm + cellCm / 2, {
        align: 'center',
        baseline: 'middle',
      });
    }
  }
}

function renderCoverPage(doc: jsPDF, options: BalaoProjetoPdfOptions): void {
  const {
    nome,
    mode,
    tamanhoBalaoCm,
    gomos,
    tacosPorGomo,
    tacosSubindo,
    tacoSizeCm,
    corrido,
    gridWidth,
    gridHeight,
    colorSummary,
    customGridEnabled,
    customGridCols,
    customGridRows,
  } = options;

  const contentX = MARGIN_CM;
  const pageWidthCm = INFO_WIDTH_CM;
  const contentW = pageWidthCm - MARGIN_CM * 2;
  let y = MARGIN_CM;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('PROJETO DE BALÃO', contentX, y + ptToCm(9));
  doc.setFont('helvetica', 'normal');
  doc.text(new Date().toLocaleDateString('pt-BR'), contentX + contentW, y + ptToCm(9), { align: 'right' });
  y += ptToCm(9) + 0.25;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...TEXT_DARK);
  const titleLines = doc.splitTextToSize(nome || 'Projeto de Balão', contentW) as string[];
  doc.text(titleLines, contentX, y + ptToCm(18));
  y += Math.max(1, titleLines.length) * (ptToCm(18) * 1.15) + 0.35;

  const totalTacos = colorSummary.reduce((sum, entry) => sum + entry.count, 0);
  const realWcm = gridWidth * tacoSizeCm;
  const realHcm = gridHeight * tacoSizeCm;
  const modeLabel =
    mode === 'grade-livre'
      ? 'Grade Customizada Livre'
      : corrido
        ? `Corrido (${gomos} gomos × ${tacosPorGomo}/gomo)`
        : `Repetição por Gomo (${gomos} gomos × ${tacosPorGomo}/gomo)`;

  const tacosGomoLabel =
    mode === 'grade-livre'
      ? `${totalTacos.toLocaleString('pt-BR')} tacos na grade`
      : `${Math.round(totalTacos / Math.max(1, gomos)).toLocaleString('pt-BR')}/gomo · ${totalTacos.toLocaleString('pt-BR')} total`;
  const stats: Array<[string, string]> = [
    ['BALÃO / TAMANHO', mode === 'grade-livre' ? `${formatCm(realWcm)} × ${formatCm(realHcm)}` : `${(tamanhoBalaoCm / 100).toFixed(2).replace('.', ',')} m (${tamanhoBalaoCm} cm)`],
    ['GRADE E TACO', `${gridWidth} × ${gridHeight} · Taco ${formatCm(tacoSizeCm)}`],
    ['MODO DO PROJETO', modeLabel],
    ['TOTAL DE TACOS', tacosGomoLabel],
  ];

  const statBoxH = 1.6;
  const statGap = 0.28;
  const statBoxW = (contentW - statGap) / 2;
  stats.forEach(([label, value], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const boxX = contentX + col * (statBoxW + statGap);
    const boxY = y + row * (statBoxH + statGap);
    doc.setFillColor(...BG_LIGHT);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.01);
    doc.roundedRect(boxX, boxY, statBoxW, statBoxH, 0.08, 0.08, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(label, boxX + 0.28, boxY + 0.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...TEXT_DARK);
    doc.text(value, boxX + 0.28, boxY + 1.18, { maxWidth: statBoxW - 0.5 });
  });
  y += statBoxH * 2 + statGap + 0.45;

  if (customGridEnabled && customGridCols > 0 && customGridRows > 0) {
    const placasX = Math.ceil(gridWidth / customGridCols);
    const placasY = Math.ceil(gridHeight / customGridRows);
    doc.setFillColor(245, 243, 255);
    doc.setDrawColor(196, 181, 253);
    doc.roundedRect(contentX, y, contentW, 1.15, 0.08, 0.08, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(91, 33, 182);
    doc.text(
      `Placa Customizada: ${customGridCols} × ${customGridRows} tacos (${formatCm(customGridCols * tacoSizeCm)} × ${formatCm(customGridRows * tacoSizeCm)}) · ${placasX} × ${placasY} = ${placasX * placasY} placa(s)`,
      contentX + 0.3,
      y + 0.7
    );
    y += 1.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text(`Tabela de cores e contagem (${tacosSubindo} fileiras subindo)`, contentX, y + ptToCm(9.5));
  y += ptToCm(9.5) + 0.3;

  const tacosPerFolha = computeTacosPerFolha(tacoSizeCm);
  const numColW = 0.8;
  const swatchColW = 1.0;
  const qtdColW = 2.6;
  const folhasColW = 2.7;
  const nameColW = contentW - numColW - swatchColW - qtdColW - folhasColW;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text('N°', contentX, y + 0.25);
  doc.text('COR', contentX + numColW, y + 0.25);
  doc.text('NOME / HEX', contentX + numColW + swatchColW, y + 0.25);
  doc.text('TACOS', contentX + numColW + swatchColW + nameColW + qtdColW, y + 0.25, { align: 'right' });
  doc.text('FOLHAS (60×50)', contentX + contentW, y + 0.25, { align: 'right' });
  y += 0.4;
  doc.setDrawColor(...BORDER_LIGHT);
  doc.line(contentX, y, contentX + contentW, y);
  y += 0.12;

  const rowH = 0.56;
  colorSummary.forEach((entry, index) => {
    if (y + rowH > 27.8) {
      doc.addPage('a4', 'p');
      y = MARGIN_CM;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_DARK);
    doc.text(String(index + 1), contentX, y + 0.38);

    doc.setFillColor(...hexToRgb(entry.hex));
    doc.setDrawColor(160, 160, 160);
    doc.rect(contentX + numColW, y + 0.11, 0.55, 0.34, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT_BODY);
    doc.text(`${entry.name} (${entry.hex})`, contentX + numColW + swatchColW, y + 0.38);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...TEXT_DARK);
    doc.text(entry.count.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW + qtdColW, y + 0.38, { align: 'right' });

    const folhas = tacosPerFolha > 0 ? (entry.count / tacosPerFolha).toFixed(1).replace('.', ',') : '-';
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT_BODY);
    doc.text(`${folhas} fl`, contentX + contentW, y + 0.38, { align: 'right' });

    y += rowH;
    doc.setDrawColor(...BORDER_LIGHT);
    doc.line(contentX, y, contentX + contentW, y);
  });
  const totalFolhasAll = tacosPerFolha > 0 ? (totalTacos / tacosPerFolha).toFixed(1).replace('.', ',') : '-';
  doc.setFillColor(...BG_LIGHT);
  doc.rect(contentX, y, contentW, rowH + 0.08, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...TEXT_DARK);
  doc.text('TOTAL GERAL DE TACOS', contentX + numColW + swatchColW, y + 0.4);
  doc.text(totalTacos.toLocaleString('pt-BR'), contentX + numColW + swatchColW + nameColW + qtdColW, y + 0.4, { align: 'right' });
  doc.text(`${totalFolhasAll} fl`, contentX + contentW, y + 0.4, { align: 'right' });
  y += rowH + 0.1;
}

function addOverviewPage(doc: jsPDF, options: BalaoProjetoPdfOptions, colorNumberMap: Map<string, number>): void {
  if (options.spacedEnabled) {
    const stepCols = Math.max(1, options.spacedCols || 1);
    const stepRows = options.spacedRows && options.spacedRows > 0 ? options.spacedRows : options.gridHeight;
    const numBlocksX = Math.ceil(options.gridWidth / stepCols);
    const numBlocksY = Math.ceil(options.gridHeight / stepRows);

    const estCellCm = computeCellRenderCm(options.gridWidth + Math.max(0, numBlocksX - 1), options.gridHeight + Math.max(0, numBlocksY - 1), 0.72);
    const cellCm = estCellCm;
    const gapCm = Math.max(0.18, cellCm * 0.55);
    const width = options.gridWidth * cellCm + Math.max(0, numBlocksX - 1) * gapCm;
    const height = options.gridHeight * cellCm + Math.max(0, numBlocksY - 1) * gapCm;
    const pageWidthCm = Math.max(width + MARGIN_CM * 2, MARGIN_CM * 2 + 12);
    const pageHeightCm = height + MARGIN_CM * 2 + CAPTION_H_CM;
    doc.addPage([pageWidthCm, pageHeightCm], pageWidthCm >= pageHeightCm ? 'l' : 'p');

    const subtitle = `Dividido e Espaçado (${stepCols} col${options.spacedRows && options.spacedRows > 0 ? ` × ${stepRows} lin` : ' · tiras'}) · Taco ${formatCm(options.tacoSizeCm)}`;
    drawCaption(doc, pageWidthCm, options.nome || 'Projeto de Balão', subtitle);

    const originX = MARGIN_CM;
    const originY = MARGIN_CM + CAPTION_H_CM;
    const gapRgb = hexToRgb(options.spacedGapColor || '#ffffff');
    doc.setFillColor(...gapRgb);
    doc.rect(originX - 0.15, originY - 0.15, width + 0.3, height + 0.3, 'F');

    for (let by = 0; by < numBlocksY; by += 1) {
      const y0 = by * stepRows;
      const rows = Math.min(stepRows, options.gridHeight - y0);
      const blockY = originY + y0 * cellCm + by * gapCm;
      for (let bx = 0; bx < numBlocksX; bx += 1) {
        const x0 = bx * stepCols;
        const cols = Math.min(stepCols, options.gridWidth - x0);
        const blockX = originX + x0 * cellCm + bx * gapCm;

        drawRegionCells(doc, options.colors, options.gridWidth, x0, y0, cols, rows, cellCm, blockX, blockY);
        if (options.showFineGrid) {
          drawFineGrid(doc, cols, rows, options.fineGridColor, cellCm, blockX, blockY);
        }
        if (options.showNumbers) {
          drawCellNumbersRegion(doc, options.colors, options.gridWidth, x0, y0, cols, rows, colorNumberMap, cellCm, blockX, blockY);
        }
        doc.setDrawColor(...hexToRgb(options.spacedBorderColor || '#ef4444'));
        doc.setLineWidth(Math.max(0.045, cellCm * 0.09));
        doc.rect(blockX, blockY, cols * cellCm, rows * cellCm, 'S');
      }
    }
    return;
  }

  const cellCm = computeCellRenderCm(options.gridWidth, options.gridHeight, DEFAULT_CELL_CM);
  const width = options.gridWidth * cellCm;
  const height = options.gridHeight * cellCm;
  const pageWidthCm = Math.max(width + MARGIN_CM * 2, MARGIN_CM * 2 + 12);
  const pageHeightCm = height + MARGIN_CM * 2 + CAPTION_H_CM;
  doc.addPage([pageWidthCm, pageHeightCm], pageWidthCm >= pageHeightCm ? 'l' : 'p');

  const subtitle = `${options.gridWidth} × ${options.gridHeight} tacos · Taco ${formatCm(options.tacoSizeCm)}${
    options.customGridEnabled ? ` · Placa ${options.customGridCols}×${options.customGridRows}` : ''
  }`;
  drawCaption(doc, pageWidthCm, options.nome || 'Projeto de Balão', subtitle);

  const originX = MARGIN_CM;
  const originY = MARGIN_CM + CAPTION_H_CM;

  drawRegionCells(doc, options.colors, options.gridWidth, 0, 0, options.gridWidth, options.gridHeight, cellCm, originX, originY);
  if (options.showFineGrid) {
    drawFineGrid(doc, options.gridWidth, options.gridHeight, options.fineGridColor, cellCm, originX, originY);
  }
  if (options.showGomoLines && options.mode === 'balao') {
    drawGomoLines(doc, 0, options.gridWidth, options.gridHeight, options.tacosPorGomo, options.gomoLineColor, cellCm, originX, originY);
  }
  if (options.customGridEnabled) {
    drawCustomPlacasGrid(
      doc,
      options.gridWidth,
      options.gridHeight,
      options.customGridCols,
      options.customGridRows,
      options.customGridColor,
      options.customGridThickness,
      cellCm,
      originX,
      originY
    );
  }
  if (options.showNumbers) {
    drawCellNumbersRegion(
      doc,
      options.colors,
      options.gridWidth,
      0,
      0,
      options.gridWidth,
      options.gridHeight,
      colorNumberMap,
      cellCm,
      originX,
      originY
    );
  }
}

function addPlacasPages(doc: jsPDF, options: BalaoProjetoPdfOptions, colorNumberMap: Map<string, number>): void {
  const pCols = Math.max(1, options.customGridCols);
  const pRows = Math.max(1, options.customGridRows);
  const numCols = Math.ceil(options.gridWidth / pCols);
  const numRows = Math.ceil(options.gridHeight / pRows);

  for (let py = 0; py < numRows; py += 1) {
    for (let px = 0; px < numCols; px += 1) {
      const x0 = px * pCols;
      const y0 = py * pRows;
      const cols = Math.min(pCols, options.gridWidth - x0);
      const rows = Math.min(pRows, options.gridHeight - y0);

      // Escala bem legível (A4 paisagem/retrato confortável até 1.2cm/célula)
      const cellCm = Math.min(1.1, Math.max(0.42, Math.min(25 / cols, 17 / rows)));
      const width = cols * cellCm;
      const height = rows * cellCm;
      const pageWidthCm = Math.max(width + MARGIN_CM * 2, 16);
      const pageHeightCm = Math.max(height + MARGIN_CM * 2 + CAPTION_H_CM, 12);

      doc.addPage([pageWidthCm, pageHeightCm], pageWidthCm >= pageHeightCm ? 'l' : 'p');
      drawCaption(
        doc,
        pageWidthCm,
        `${options.nome || 'Projeto'} — Placa (Col ${px + 1}, Lin ${py + 1})`,
        `Tacos X: ${x0 + 1}–${x0 + cols} · Y: ${y0 + 1}–${y0 + rows} (${cols}×${rows} · ${formatCm(cols * options.tacoSizeCm)} × ${formatCm(rows * options.tacoSizeCm)})`
      );

      const originX = MARGIN_CM;
      const originY = MARGIN_CM + CAPTION_H_CM;
      drawRegionCells(doc, options.colors, options.gridWidth, x0, y0, cols, rows, cellCm, originX, originY);
      drawFineGrid(doc, cols, rows, options.fineGridColor, cellCm, originX, originY);
      if (options.showGomoLines && options.mode === 'balao') {
        drawGomoLines(doc, x0, cols, rows, options.tacosPorGomo, options.gomoLineColor, cellCm, originX, originY);
      }
      doc.setDrawColor(...hexToRgb(options.customGridColor));
      doc.setLineWidth(0.055);
      doc.rect(originX, originY, width, height, 'S');
      if (options.showNumbers) {
        drawCellNumbersRegion(doc, options.colors, options.gridWidth, x0, y0, cols, rows, colorNumberMap, cellCm, originX, originY);
      }
    }
  }
}

export function buildBalaoProjetoPdf(options: BalaoProjetoPdfOptions): Blob {
  const doc = new jsPDF({ unit: 'cm', format: 'a4', orientation: 'portrait', compress: true });
  const colorNumberMap = new Map<string, number>();
  options.colorSummary.forEach((entry, idx) => {
    colorNumberMap.set(entry.hex, idx + 1);
    colorNumberMap.set(entry.hex.toLowerCase(), idx + 1);
  });

  renderCoverPage(doc, options);
  addOverviewPage(doc, options, colorNumberMap);

  if (options.includePlacasPages && options.customGridEnabled) {
    const totalPlacas =
      Math.ceil(options.gridWidth / Math.max(1, options.customGridCols)) *
      Math.ceil(options.gridHeight / Math.max(1, options.customGridRows));
    // Evita travamento em projetos gigantes sem querer (até 80 placas individuais)
    if (totalPlacas <= 80) {
      addPlacasPages(doc, options, colorNumberMap);
    }
  }

  return doc.output('blob');
}
