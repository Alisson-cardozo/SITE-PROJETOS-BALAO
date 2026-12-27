import { jsPDF } from 'jspdf';
import type { GaiolaPratoState, GaiolaPratoStroke } from '../types';
import {
  getOrCreateTaqueadoGrid,
  isTaqueadoActiveForSurface,
  renderTaqueadoSurfaceToCanvas,
  summarizeTaqueadoColors,
} from './biscoitoTaqueadoEngine';
import {
  computeBiscoitoPerimeterCm,
  computeCestoGeometryCm,
  getBiscoitoLateralBandBounds,
  getCestoPointTipRatio,
  getEffectivePolarSides,
  getSquareSurfaceCanvasSize,
  polygonVerticesNormalized,
  renderGaiolaPratoSurface,
  strokeToPolylines,
} from './gaiolaPratoEngine';
import { drawPdfWatermark, hexToRgb } from './pdfDrawHelpers';

/** Renderiza uma superficie quadrada (lateral do biscoito ou cesto) na proporcao real e recorta exatamente a margem externa (3%) para encaixe continuo sem fenda. */
function renderCroppedSquareTileCanvas(
  surface: 'gaiola_side' | 'cesto_cup',
  designState: GaiolaPratoState,
  widthPx: number,
  options?: { omitGridHelpers?: boolean; transparentOutside?: boolean }
): HTMLCanvasElement {
  const { widthPx: sqW, heightPx: sqH } = getSquareSurfaceCanvasSize(designState, surface, widthPx);
  const rawCanvas = document.createElement('canvas');
  renderGaiolaPratoSurface(rawCanvas, surface, designState, sqW, {
    heightPx: sqH,
    omitGridHelpers: options?.omitGridHelpers ?? true,
    omitOuterTileBorder: true,
    transparentOutside: options?.transparentOutside,
  });
  const padX = Math.ceil(sqW * 0.03) + 1;
  const padY = Math.ceil(sqH * 0.03) + 1;
  const cropW = Math.max(8, sqW - padX * 2);
  const cropH = Math.max(8, sqH - padY * 2);
  const out = document.createElement('canvas');
  out.width = cropW;
  out.height = cropH;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(rawCanvas, padX, padY, cropW, cropH, 0, 0, cropW, cropH);
  }
  return out;
}

/**
 * Calcula poligono expandido para fora por uma distancia perpendicular uniforme (bainha real).
 * Funciona para poligonos em sentido horario ou anti-horario (trapezio ou gomo com ponta aguda).
 */
function offsetPolygonOutward(pts: Array<[number, number]>, offset: number): Array<[number, number]> {
  const n = pts.length;
  if (n < 3 || offset <= 0) return pts;
  // Area com sinal no sistema de coordenadas do PDF (Y para baixo): area > 0 => horario em tela
  let area2 = 0;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  const sign = area2 >= 0 ? 1 : -1;
  const edgeNormal = (a: [number, number], b: [number, number]): [number, number] => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    // Para poligono horario (Y p/ baixo), normal externa e (dy/len, -dx/len)
    return [(sign * dy) / len, (-sign * dx) / len];
  };

  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const n1 = edgeNormal(prev, curr);
    const n2 = edgeNormal(curr, next);
    const bx = n1[0] + n2[0];
    const by = n1[1] + n2[1];
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-4) {
      out.push([curr[0] + n1[0] * offset, curr[1] + n1[1] * offset]);
      continue;
    }
    const ux = bx / bLen;
    const uy = by / bLen;
    const dot = Math.max(0.35, ux * n1[0] + uy * n1[1]);
    const dist = Math.min(offset * 2.2, offset / dot);
    out.push([curr[0] + ux * dist, curr[1] + uy * dist]);
  }
  return out;
}

/**
 * Renderiza o modulo do Cesto ja deformado (warp trapezoidal) e recortado estritamente
 * dentro da silhueta do gomo (trapezio ou ponta aguda), alinhado 1:1 com mapTrapPt e sem vazar fora.
 */
function renderWarpedCestoGomoDataUrl(params: {
  designState: GaiolaPratoState;
  gomoTopW: number;
  gomoBotW: number;
  gomoH: number;
  cestoShape: 'round' | 'polygon' | 'pointed' | 'custom';
  cTipRatio: number;
}): string {
  const { designState, gomoTopW, gomoBotW, gomoH, cestoShape, cTipRatio } = params;
  const srcCanvas = renderCroppedSquareTileCanvas('cesto_cup', designState, 720, {
    omitGridHelpers: true,
    transparentOutside: cestoShape === 'custom',
  });
  const maxDim = 960;
  const scale = Math.min(maxDim / Math.max(1, gomoTopW), maxDim / Math.max(1, gomoH));
  const outW = Math.max(64, Math.round(gomoTopW * scale));
  const outH = Math.max(64, Math.round(gomoH * scale));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return srcCanvas.toDataURL('image/png');

  const mapPx = (u: number, v: number): [number, number] => {
    const wFrac = (gomoBotW + (gomoTopW - gomoBotW) * v) / Math.max(0.01, gomoTopW);
    return [(0.5 + (u - 0.5) * wFrac) * outW, (1 - v) * outH];
  };

  ctx.save();
  ctx.beginPath();
  const tl = mapPx(0, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
  const tPeak = mapPx(0.5, 1);
  const tr = mapPx(1, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
  const br = mapPx(1, 0);
  const bl = mapPx(0, 0);
  ctx.moveTo(tl[0], tl[1]);
  if (cestoShape === 'pointed') ctx.lineTo(tPeak[0], tPeak[1]);
  ctx.lineTo(tr[0], tr[1]);
  ctx.lineTo(br[0], br[1]);
  ctx.lineTo(bl[0], bl[1]);
  ctx.closePath();
  ctx.clip();

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  for (let y = 0; y < outH; y += 1) {
    const v = 1 - (y + 0.5) / outH;
    const wAtV = Math.max(1, ((gomoBotW + (gomoTopW - gomoBotW) * v) / Math.max(0.01, gomoTopW)) * outW);
    const dstX = (outW - wAtV) * 0.5;
    const sy = Math.max(0, Math.min(srcH - 1, ((y + 0.5) / outH) * srcH - 0.5));
    const sh = Math.max(1, Math.min(srcH - sy, srcH / outH + 0.5));
    ctx.drawImage(srcCanvas, 0, sy, srcW, sh, dstX, y, wAtV, 1.35);
  }
  ctx.restore();
  return outCanvas.toDataURL('image/png');
}

/** Contorno exato (circular ou poligonal N-lados alinhado ao editor polar) para Tampo e Fundo do Biscoito. */
function drawBiscoitoCapOutlinePdf(params: {
  doc: jsPDF;
  cx: number;
  cy: number;
  rExtCm: number;
  rBocaCm?: number;
  bainhaCm: number;
  isPolygon: boolean;
  sides: number;
  noBainhaColor?: [number, number, number];
}) {
  const { doc, cx, cy, rExtCm, rBocaCm, bainhaCm, isPolygon, sides, noBainhaColor = CUT_COLOR } = params;
  const n = Math.max(4, Math.min(24, Math.round(sides)));
  const drawShape = (radius: number) => {
    if (!isPolygon) {
      doc.circle(cx, cy, radius, 'S');
      return;
    }
    const pts = polygonVerticesNormalized(n, radius).map(([x, y]): [number, number] => [cx + x, cy + y]);
    strokeLoopPdf(doc, pts);
  };

  const miterScale = isPolygon ? 1 / Math.max(0.4, Math.cos(Math.PI / n)) : 1;
  const rCutExt = rExtCm + bainhaCm * miterScale;
  const rCutBoca = rBocaCm !== undefined ? rBocaCm - bainhaCm * miterScale : undefined;

  if (bainhaCm > 0) {
    setDash(doc, [0.25, 0.18]);
    doc.setLineWidth(0.045);
    doc.setDrawColor(...HEM_COLOR);
    drawShape(rExtCm);
    if (rBocaCm !== undefined) drawShape(rBocaCm);
    setDash(doc, []);

    doc.setLineWidth(0.07);
    doc.setDrawColor(...CUT_COLOR);
    drawShape(rCutExt);
    if (rCutBoca !== undefined && rCutBoca > 0.5) {
      drawShape(rCutBoca);
    }
  } else {
    doc.setLineWidth(0.07);
    doc.setDrawColor(...noBainhaColor);
    drawShape(rExtCm);
    if (rBocaCm !== undefined) drawShape(rBocaCm);
  }
}

export interface BiscoitoPdfOptions {
  nome: string;
  diametroBiscoitoCm: number;
  diametroBocaCm: number;
  alturaBiscoitoCm: number;
  perimetroBiscoitoCm: number;
  larguraBordaCm: number;
  areaTotalCm2: number;
  tacoCm?: number;
  bainhaCm?: number;
  tacoSeamCm?: number;
  watermarkDataUrl?: string | null;
  designState?: GaiolaPratoState | null;
  cestoEnabled?: boolean;
  cestoTopDiametroCm?: number;
  cestoBottomDiametroCm?: number;
  cestoAlturaCm?: number;
  cestoRepeats?: number;
}

const CUT_COLOR: [number, number, number] = [19, 40, 63];
const HEM_COLOR: [number, number, number] = [120, 130, 145];
const RULER_UTIL_RGB: [number, number, number] = [61, 122, 77];
const RULER_CUT_RGB: [number, number, number] = [30, 64, 175];

function fmtCm(val: number): string {
  return `${val.toFixed(1).replace('.', ',')} cm`;
}

function setDash(doc: jsPDF, pattern: number[]) {
  (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.(pattern, 0);
}

function applyStrokeStylePdf(doc: jsPDF, lineStyle?: GaiolaPratoStroke['lineStyle']) {
  if (lineStyle === 'dashed') setDash(doc, [0.28, 0.18]);
  else if (lineStyle === 'dotted') setDash(doc, [0.06, 0.16]);
  else setDash(doc, []);
}

function buildPolygonLoopPdf(cx: number, cy: number, sides: number, radius: number): Array<[number, number]> {
  const n = Math.max(3, Math.round(sides));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    // Rotacao +0.5/n deixa o quadrado (4 lados) plano na horizontal/vertical
    const ang = ((i + 0.5) / n) * Math.PI * 2 - Math.PI / 2;
    pts.push([cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius]);
  }
  return pts;
}

function strokeLoopPdf(doc: jsPDF, pts: Array<[number, number]>) {
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    doc.line(a[0], a[1], b[0], b[1]);
  }
}

function drawBottomPiecePdf(params: {
  doc: jsPDF;
  cx: number;
  cy: number;
  isRound: boolean;
  sides: number;
  sideWidthCm: number;
  roundRadiusCm: number;
  tacoCm: number;
  bainhaCm: number;
  labelPrefix?: string;
}) {
  const { doc, cx, cy, isRound, sides, sideWidthCm, roundRadiusCm, tacoCm, bainhaCm, labelPrefix = 'Fundo do Cesto' } = params;
  const n = Math.max(3, Math.round(sides));

  if (isRound) {
    doc.setLineWidth(0.02);
    doc.setDrawColor(6, 182, 212);
    for (let x = cx - roundRadiusCm; x <= cx + roundRadiusCm; x += tacoCm) doc.line(x, cy - roundRadiusCm, x, cy + roundRadiusCm);
    for (let y = cy - roundRadiusCm; y <= cy + roundRadiusCm; y += tacoCm) doc.line(cx - roundRadiusCm, y, cx + roundRadiusCm, y);
    if (bainhaCm > 0) {
      setDash(doc, [0.24, 0.18]);
      doc.setDrawColor(...HEM_COLOR);
      doc.setLineWidth(0.045);
      doc.circle(cx, cy, roundRadiusCm, 'S');
      setDash(doc, []);
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      doc.circle(cx, cy, roundRadiusCm + bainhaCm, 'S');
    } else {
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      doc.circle(cx, cy, roundRadiusCm, 'S');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`${labelPrefix} Redondo Ø ${fmtCm(roundRadiusCm * 2)} (+ Bainha ${fmtCm(bainhaCm)})`, cx, cy + roundRadiusCm + bainhaCm + 1.1, { align: 'center' });
    return;
  }

  // Poligono regular cujo lado = sideWidthCm (para 4 lados: quadrado perfeito de lado sideWidthCm!)
  const circumR = Math.max(2, sideWidthCm / (2 * Math.sin(Math.PI / n)));
  const apothem = circumR * Math.cos(Math.PI / n);
  const cutCircumR = circumR + (bainhaCm > 0 ? bainhaCm / Math.cos(Math.PI / n) : 0);
  const outerExtentY = n === 4 ? apothem : circumR;

  // Grade quadriculada de tacos dentro da largura util
  doc.setLineWidth(0.02);
  doc.setDrawColor(6, 182, 212);
  const gridHalf = n === 4 ? apothem : apothem;
  for (let x = cx - gridHalf; x <= cx + gridHalf + 0.01; x += tacoCm) {
    doc.line(x, cy - gridHalf, x, cy + gridHalf);
  }
  for (let y = cy - gridHalf; y <= cy + gridHalf + 0.01; y += tacoCm) {
    doc.line(cx - gridHalf, y, cx + gridHalf, y);
  }

  const innerPts = buildPolygonLoopPdf(cx, cy, n, circumR);
  if (bainhaCm > 0) {
    setDash(doc, [0.24, 0.18]);
    doc.setDrawColor(...HEM_COLOR);
    doc.setLineWidth(0.045);
    strokeLoopPdf(doc, innerPts);
    setDash(doc, []);

    const outerPts = buildPolygonLoopPdf(cx, cy, n, cutCircumR);
    doc.setDrawColor(...CUT_COLOR);
    doc.setLineWidth(0.07);
    strokeLoopPdf(doc, outerPts);
  } else {
    doc.setDrawColor(...CUT_COLOR);
    doc.setLineWidth(0.07);
    strokeLoopPdf(doc, innerPts);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  const desc = n === 4
    ? `${labelPrefix} Quadrado (${fmtCm(sideWidthCm)} × ${fmtCm(sideWidthCm)}) + Bainha ${fmtCm(bainhaCm)}`
    : `${labelPrefix} ${n} Lados (lado ${fmtCm(sideWidthCm)}) + Bainha ${fmtCm(bainhaCm)}`;
  doc.text(desc, cx, cy + outerExtentY + bainhaCm + 1.1, { align: 'center' });
}

function drawRulerH(
  doc: jsPDF,
  x0: number,
  x1: number,
  y: number,
  label: string,
  rgb: [number, number, number],
  refTopY?: number
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.025);
  if (refTopY != null) {
    doc.line(x0, refTopY, x0, y + 0.25);
    doc.line(x1, refTopY, x1, y + 0.25);
  }
  doc.line(x0, y, x1, y);
  doc.line(x0, y - 0.25, x0, y + 0.25);
  doc.line(x1, y - 0.25, x1, y + 0.25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...rgb);
  doc.text(label, (x0 + x1) * 0.5, y - 0.16, { align: 'center' });
}

function drawRulerV(
  doc: jsPDF,
  x: number,
  y0: number,
  y1: number,
  label: string,
  rgb: [number, number, number]
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.025);
  doc.line(x, y0, x, y1);
  doc.line(x - 0.25, y0, x + 0.25, y0);
  doc.line(x - 0.25, y1, x + 0.25, y1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...rgb);
  doc.text(label, x + 0.3, (y0 + y1) * 0.5 + 0.1);
}

export function buildBiscoitoPdf(options: BiscoitoPdfOptions): Blob {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pw = 210;
  const ph = 297;
  const margin = 15;
  const tacoCm = Math.max(1, options.tacoCm || 5);
  const bainhaCm = Math.max(0, options.bainhaCm ?? 1);

  const tacosTampo = Math.ceil(options.diametroBiscoitoCm / tacoCm);
  const tacosFundo = Math.ceil(options.diametroBiscoitoCm / tacoCm);
  const tacosLateral = Math.ceil(options.perimetroBiscoitoCm / tacoCm);
  const tacosTotal = tacosTampo + tacosFundo + tacosLateral;

  // Capa / Relatorio Tecnico do Biscoito + Cesto de Golfier
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pw, ph, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(22);
  doc.setFont('helvetica', 'bold');
  doc.text(
    options.cestoEnabled ? 'MOLDE BISCOITO & CESTO DE GOLFIER' : 'MOLDE DO BISCOITO DE GOLFIER',
    pw / 2,
    25,
    { align: 'center' }
  );

  doc.setFontSize(14);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 184);
  doc.text(options.nome || 'Projeto Biscoito de Golfier', pw / 2, 33, { align: 'center' });

  doc.setDrawColor(59, 130, 246);
  doc.setLineWidth(1);
  doc.line(margin, 40, pw - margin, 40);

  doc.setFillColor(30, 41, 59);
  doc.roundedRect(margin, 46, pw - margin * 2, 68, 4, 4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Especificações Técnicas & Plotagem no Taco', margin + 10, 56);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(226, 232, 240);

  const rowY = 65;
  const stepY = 7;

  doc.text(`• Diâmetro do Biscoito: ${options.diametroBiscoitoCm.toFixed(1)} cm (Raio: ${(options.diametroBiscoitoCm / 2).toFixed(1)} cm)`, margin + 10, rowY);
  doc.text(`• Medida do Furo da Boca: ${options.diametroBocaCm.toFixed(1)} cm (Raio: ${(options.diametroBocaCm / 2).toFixed(1)} cm)`, margin + 10, rowY + stepY);
  doc.text(`• Altura da Parede Lateral: ${options.alturaBiscoitoCm.toFixed(1)} cm`, margin + 10, rowY + stepY * 2);
  doc.text(`• Perímetro da Faixa Lateral: ${options.perimetroBiscoitoCm.toFixed(1)} cm (Circunferência Exata)`, margin + 10, rowY + stepY * 3);
  doc.text(`• Largura da Borda de Fixação: ${options.larguraBordaCm.toFixed(1)} cm`, margin + 10, rowY + stepY * 4);
  doc.text(`• Tamanho do Taco Configurado: ${tacoCm} cm | Bainha de Junção/Corte: ${bainhaCm} cm`, margin + 10, rowY + stepY * 5);
  doc.text(`• Total de Tacos Calculados (Biscoito): ${tacosTotal} Tacos Quadriculados`, margin + 10, rowY + stepY * 6);

  doc.setFillColor(30, 41, 59);
  doc.roundedRect(margin, 120, pw - margin * 2, 152, 4, 4, 'F');

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('Detalhamento das Partes do Molde', margin + 10, 131);

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(59, 130, 246);
  doc.text('1. Tampo Superior (Círculo com Furo)', margin + 10, 141);
  doc.setFontSize(9.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(`Diâmetro ${options.diametroBiscoitoCm.toFixed(1)}cm com furo central de ${options.diametroBocaCm.toFixed(1)}cm. Tacos ${tacoCm}cm + bainha ${bainhaCm}cm.`, margin + 14, 147, { maxWidth: 160 });

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(34, 197, 94);
  doc.text('2. Fundo Inferior (Círculo Maciço)', margin + 10, 160);
  doc.setFontSize(9.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(`Círculo fechado sem furo Ø ${options.diametroBiscoitoCm.toFixed(1)}cm em tacos de ${tacoCm}cm com bainha de ${bainhaCm}cm.`, margin + 14, 166, { maxWidth: 160 });

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(234, 179, 8);
  doc.text('3. Faixa Lateral (Parede do Biscoito)', margin + 10, 179);
  doc.setFontSize(9.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(`Faixa de ${options.alturaBiscoitoCm.toFixed(1)}cm × ${options.perimetroBiscoitoCm.toFixed(1)}cm (ou ${options.designState?.biscoitoConfig?.biscoitoRepeats ?? 8} repetições) com bainha de ${bainhaCm}cm.`, margin + 14, 185, { maxWidth: 160 });

  if (options.cestoEnabled) {
    const cTop = Math.max(8, options.cestoTopDiametroCm ?? 42);
    const cBot = Math.max(5, options.cestoBottomDiametroCm ?? 28);
    const cH = Math.max(8, options.cestoAlturaCm ?? 38);
    const cRep = Math.max(2, options.cestoRepeats ?? 8);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(251, 146, 60);
    doc.text(`4. Cesto de Golfier — Copo Cônico (${cRep} gomos + Fundo)`, margin + 10, 198);
    doc.setFontSize(9.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Boca Ø ${cTop.toFixed(1)}cm (perím. ${(Math.PI * cTop).toFixed(1)}cm) → Base Ø ${cBot.toFixed(1)}cm (perím. ${(Math.PI * cBot).toFixed(1)}cm), alt. ${cH.toFixed(1)}cm c/ bainha de ${bainhaCm}cm.`,
      margin + 14,
      204,
      { maxWidth: 160 }
    );
  }

  const drawY = 224;
  doc.setDrawColor(59, 130, 246);
  doc.setLineWidth(0.8);
  doc.circle(margin + 30, drawY + 15, 14);
  doc.circle(margin + 30, drawY + 15, 14 * (options.diametroBocaCm / Math.max(1, options.diametroBiscoitoCm)));

  doc.setDrawColor(34, 197, 94);
  doc.circle(margin + 76, drawY + 15, 14);

  doc.setDrawColor(234, 179, 8);
  doc.rect(margin + 102, drawY + 7, 38, 16);

  if (options.cestoEnabled) {
    doc.setDrawColor(251, 146, 60);
    doc.line(margin + 148, drawY + 5, margin + 174, drawY + 5);
    doc.line(margin + 174, drawY + 5, margin + 168, drawY + 25);
    doc.line(margin + 168, drawY + 25, margin + 154, drawY + 25);
    doc.line(margin + 154, drawY + 25, margin + 148, drawY + 5);
  }

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text('Tampo', margin + 30, drawY + 35, { align: 'center' });
  doc.text('Fundo', margin + 76, drawY + 35, { align: 'center' });
  doc.text('Lateral', margin + 121, drawY + 35, { align: 'center' });
  if (options.cestoEnabled) {
    doc.text('Cesto Copo', margin + 161, drawY + 35, { align: 'center' });
  }

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('Módulo Biscoito & Cesto de Golfier — Escala Real', pw / 2, ph - 10, { align: 'center' });
  drawPdfWatermark(doc, options.watermarkDataUrl, pw / 2, ph * 0.56, 75, 0.14);

  return doc.output('blob');
}

export function buildBiscoitoPlotterPdf(options: BiscoitoPdfOptions): Blob {
  const dExtCm = Math.max(1, options.diametroBiscoitoCm);
  const dBocaCm = Math.max(0.5, options.diametroBocaCm);
  const hCm = Math.max(0.5, options.alturaBiscoitoCm);
  const designState = options.designState ?? null;
  const biscoitoGeom = computeBiscoitoPerimeterCm(
    dExtCm,
    designState?.biscoitoConfig?.biscoitoShape,
    designState?.biscoitoConfig?.biscoitoSides
  );
  const pCm = Math.max(1, biscoitoGeom.perimeterCm || options.perimetroBiscoitoCm);
  const tacoCm = Math.max(1, options.tacoCm || 5);
  const bainhaCm = Math.max(0, options.bainhaCm ?? 1);
  const bordaCm = (dExtCm - dBocaCm) / 2;
  const biscoitoRepeats = Math.max(1, designState?.biscoitoConfig?.biscoitoRepeats ?? 8);

  const mCm = 2.2;
  const rExtCm = dExtCm / 2;
  const rBocaCm = dBocaCm / 2;
  const miterExt = biscoitoGeom.isPolygon ? 1 / Math.max(0.4, Math.cos(Math.PI / biscoitoGeom.sides)) : 1;
  const rCutExtCm = rExtCm + bainhaCm * miterExt;

  // Página 1: Tampo Superior 1:1 com Quadriculado + Bainha + Desenho Geométrico
  const p1W = Math.max(30, rCutExtCm * 2 + mCm * 2 + 2);
  const p1H = Math.max(30, rCutExtCm * 2 + mCm * 2 + 5.5);

  const doc = new jsPDF({
    unit: 'cm',
    format: [p1W, p1H],
    orientation: p1W > p1H ? 'l' : 'p',
  });

  const c1x = p1W / 2;
  const c1y = mCm + rCutExtCm + 0.8;

  const isTopTaqueado = Boolean(designState && isTaqueadoActiveForSurface(designState.biscoitoConfig, 'prato'));
  const hasTopDraw = Boolean(
    designState &&
      (isTopTaqueado ||
        Boolean(designState.surfaceOverlays?.prato?.sourceUrl?.trim()) ||
        designState.pratoStrokes.length > 0 ||
        designState.pratoFills.length > 0 ||
        (designState.biscoitoConfig?.biscoitoTopBaseColor &&
          designState.biscoitoConfig.biscoitoTopBaseColor !== '#1e293b'))
  );
  if (designState && hasTopDraw) {
    if (isTopTaqueado) {
      const topImg = document.createElement('canvas');
      const grid = getOrCreateTaqueadoGrid(designState, 'prato');
      renderTaqueadoSurfaceToCanvas(topImg, 'prato', designState, 900, 900, {
        transparentOutside: true,
        omitGridHelpers: grid.showGrid === false,
      });
      const drawR = rExtCm / 0.94;
      doc.addImage(topImg.toDataURL('image/png'), 'PNG', c1x - drawR, c1y - drawR, drawR * 2, drawR * 2);
    } else {
      if (!designState.vectorOnly) {
        const topImg = document.createElement('canvas');
        renderGaiolaPratoSurface(topImg, 'prato', designState, 900, { transparentOutside: true, omitGridHelpers: true });
        const drawR = rExtCm / 0.94;
        doc.addImage(topImg.toDataURL('image/png'), 'PNG', c1x - drawR, c1y - drawR, drawR * 2, drawR * 2);
      }
      for (const stroke of designState.pratoStrokes) {
        doc.setDrawColor(designState.vectorOnly ? '#000000' : stroke.color || '#111827');
        doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
        applyStrokeStylePdf(doc, stroke.lineStyle);
        for (const poly of strokeToPolylines(stroke, 'prato', getEffectivePolarSides(designState, 'prato'))) {
          for (let i = 1; i < poly.length; i += 1) {
            doc.line(
              c1x + poly[i - 1][0] * rExtCm,
              c1y + poly[i - 1][1] * rExtCm,
              c1x + poly[i][0] * rExtCm,
              c1y + poly[i][1] * rExtCm
            );
          }
        }
      }
      setDash(doc, []);
    }
  }

  // GRADE QUADRICULADA X e Y + Bainha no Tampo
  doc.setLineWidth(0.022);
  doc.setDrawColor(6, 182, 212);
  const startX1 = c1x - rExtCm;
  const startY1 = c1y - rExtCm;
  for (let x = startX1; x <= c1x + rExtCm; x += tacoCm) {
    doc.line(x, c1y - rExtCm, x, c1y + rExtCm);
  }
  for (let y = startY1; y <= c1y + rExtCm; y += tacoCm) {
    doc.line(c1x - rExtCm, y, c1x + rExtCm, y);
  }
  if (bainhaCm > 0) {
    doc.setLineWidth(0.015);
    doc.setDrawColor(...HEM_COLOR);
    for (let x = startX1 + bainhaCm; x < c1x + rExtCm; x += tacoCm) {
      doc.line(x, c1y - rExtCm, x, c1y + rExtCm);
    }
    for (let y = startY1 + bainhaCm; y < c1y + rExtCm; y += tacoCm) {
      doc.line(c1x - rExtCm, y, c1x + rExtCm, y);
    }
  }

  // Contorno Molde Util (circular ou poligonal N-lados) + Corte Externo c/ Bainha
  drawBiscoitoCapOutlinePdf({
    doc,
    cx: c1x,
    cy: c1y,
    rExtCm,
    rBocaCm,
    bainhaCm,
    isPolygon: biscoitoGeom.isPolygon,
    sides: biscoitoGeom.sides,
  });

  drawRulerH(doc, c1x - rExtCm, c1x + rExtCm, c1y + rCutExtCm + 1.2, `${fmtCm(dExtCm)} (Molde útil)`, RULER_UTIL_RGB, c1y);
  if (bainhaCm > 0) {
    drawRulerH(
      doc,
      c1x - rCutExtCm,
      c1x + rCutExtCm,
      c1y + rCutExtCm + 2.5,
      `${fmtCm(rCutExtCm * 2)} (Corte total c/ bainha)`,
      RULER_CUT_RGB,
      c1y
    );
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `PLOTTER 1:1 — BISCOITO DE GOLFIER | PARTE 1: TAMPO SUPERIOR | TACO: ${tacoCm} CM | BAINHA: ${bainhaCm} CM`,
    p1W / 2,
    1.1,
    { align: 'center' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `Ø Total Útil: ${dExtCm.toFixed(1)}cm | Ø Furo Boca: ${dBocaCm.toFixed(1)}cm | Borda: ${bordaCm.toFixed(1)}cm | Projeto: ${options.nome || 'Sem nome'}`,
    p1W / 2,
    1.6,
    { align: 'center' }
  );
  drawPdfWatermark(doc, options.watermarkDataUrl, c1x, c1y, Math.min(dExtCm * 0.42, 18), 0.13);

  // Página 2: Fundo Inferior 1:1 com Quadriculado + Bainha
  doc.addPage([p1W, p1H], p1W > p1H ? 'l' : 'p');
  const c2x = p1W / 2;
  const c2y = mCm + rCutExtCm + 0.8;

  if (designState && hasTopDraw) {
    if (isTopTaqueado) {
      const fundoImg = document.createElement('canvas');
      const grid = getOrCreateTaqueadoGrid(designState, 'prato');
      renderTaqueadoSurfaceToCanvas(fundoImg, 'prato', designState, 900, 900, {
        transparentOutside: true,
        omitGridHelpers: grid.showGrid === false,
      });
      const drawR = rExtCm / 0.94;
      doc.addImage(fundoImg.toDataURL('image/png'), 'PNG', c2x - drawR, c2y - drawR, drawR * 2, drawR * 2);
    } else if (!designState.vectorOnly) {
      const fundoImg = document.createElement('canvas');
      renderGaiolaPratoSurface(fundoImg, 'prato', designState, 900, { transparentOutside: true, omitGridHelpers: true });
      const drawR = rExtCm / 0.94;
      doc.addImage(fundoImg.toDataURL('image/png'), 'PNG', c2x - drawR, c2y - drawR, drawR * 2, drawR * 2);
    }
  }

  doc.setLineWidth(0.022);
  doc.setDrawColor(34, 197, 94);
  const startX2 = c2x - rExtCm;
  const startY2 = c2y - rExtCm;
  for (let x = startX2; x <= c2x + rExtCm; x += tacoCm) {
    doc.line(x, c2y - rExtCm, x, c2y + rExtCm);
  }
  for (let y = startY2; y <= c2y + rExtCm; y += tacoCm) {
    doc.line(c2x - rExtCm, y, c2x + rExtCm, y);
  }
  if (bainhaCm > 0) {
    doc.setLineWidth(0.015);
    doc.setDrawColor(...HEM_COLOR);
    for (let x = startX2 + bainhaCm; x < c2x + rExtCm; x += tacoCm) {
      doc.line(x, c2y - rExtCm, x, c2y + rExtCm);
    }
    for (let y = startY2 + bainhaCm; y < c2y + rExtCm; y += tacoCm) {
      doc.line(c2x - rExtCm, y, c2x + rExtCm, y);
    }
  }
  drawBiscoitoCapOutlinePdf({
    doc,
    cx: c2x,
    cy: c2y,
    rExtCm,
    bainhaCm,
    isPolygon: biscoitoGeom.isPolygon,
    sides: biscoitoGeom.sides,
    noBainhaColor: [34, 197, 94],
  });

  drawRulerH(doc, c2x - rExtCm, c2x + rExtCm, c2y + rCutExtCm + 1.2, `${fmtCm(dExtCm)} (Molde útil)`, RULER_UTIL_RGB, c2y);
  if (bainhaCm > 0) {
    drawRulerH(
      doc,
      c2x - rCutExtCm,
      c2x + rCutExtCm,
      c2y + rCutExtCm + 2.5,
      `${fmtCm(rCutExtCm * 2)} (Corte total c/ bainha)`,
      RULER_CUT_RGB,
      c2y
    );
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `PLOTTER 1:1 — BISCOITO DE GOLFIER | PARTE 2: FUNDO INFERIOR (MACIÇO) | TACO: ${tacoCm} CM | BAINHA: ${bainhaCm} CM`,
    p1W / 2,
    1.1,
    { align: 'center' }
  );
  drawPdfWatermark(doc, options.watermarkDataUrl, c2x, c2y, Math.min(dExtCm * 0.42, 18), 0.13);

  // Página 3: Faixa Lateral (Parede do Biscoito) 1:1 com Quadriculado + Desenho Repetido + Bainha
  const bandBounds = getBiscoitoLateralBandBounds(designState);
  const topProtrudeCm = bandBounds.is3DCutout ? (1 - bandBounds.bandTopV) * hCm * bandBounds.meshHeightMultiplier : 0;
  const fullStripImgH = hCm * bandBounds.meshHeightMultiplier;

  const p3W = Math.max(30, pCm + bainhaCm * 2 + mCm * 2 + 4);
  const p3H = Math.max(18, fullStripImgH + bainhaCm * 2 + mCm * 2 + 5.5);
  doc.addPage([p3W, p3H], p3W > p3H ? 'l' : 'p');

  const r3x = mCm + bainhaCm;
  const r3y = mCm + bainhaCm + 0.8 + topProtrudeCm;
  const imgTopY = mCm + bainhaCm + 0.8;
  const tileW = pCm / biscoitoRepeats;

  const isSideTaqueado = Boolean(designState && isTaqueadoActiveForSurface(designState.biscoitoConfig, 'gaiola_side'));
  const hasSideDraw = Boolean(
    designState &&
      (isSideTaqueado ||
        bandBounds.is3DCutout ||
        Boolean(designState.surfaceOverlays?.gaiola_side?.sourceUrl?.trim()) ||
        designState.sideStrokes.length > 0 ||
        designState.sideFills.length > 0 ||
        (designState.biscoitoConfig && designState.biscoitoConfig.biscoitoBaseColor !== '#1e293b'))
  );

  if (designState && hasSideDraw) {
    if (isSideTaqueado) {
      const sideGrid = getOrCreateTaqueadoGrid(designState, 'gaiola_side');
      const totalCols = Math.max(1, sideGrid.repeats * sideGrid.tacosPorRep);
      const cellW = pCm / totalCols;
      const cellH = hCm / Math.max(1, sideGrid.tacosAltura);
      for (let r = 0; r < sideGrid.tacosAltura; r += 1) {
        for (let c = 0; c < totalCols; c += 1) {
          const hex = sideGrid.cells[r * totalCols + c];
          if (!hex && sideGrid.cutoutEmpty) continue;
          doc.setFillColor(...hexToRgb(hex || '#ffffff'));
          doc.rect(r3x + c * cellW, r3y + r * cellH, cellW, cellH, 'F');
          if (sideGrid.showGrid !== false) {
            doc.setDrawColor(148, 163, 184);
            doc.setLineWidth(0.012);
            doc.rect(r3x + c * cellW, r3y + r * cellH, cellW, cellH, 'S');
          }
        }
      }
    } else {
      const tileImg =
        !designState.vectorOnly || bandBounds.is3DCutout
          ? renderCroppedSquareTileCanvas('gaiola_side', designState, bandBounds.is3DCutout ? 768 : 600, {
              omitGridHelpers: true,
              transparentOutside: bandBounds.is3DCutout,
            })
          : null;
      for (let s = 0; s < biscoitoRepeats; s += 1) {
        const tx = r3x + s * tileW;
        if (tileImg) {
          doc.addImage(
            tileImg.toDataURL('image/png'),
            'PNG',
            tx,
            bandBounds.is3DCutout ? imgTopY : r3y,
            tileW,
            bandBounds.is3DCutout ? fullStripImgH : hCm
          );
        }
        for (const stroke of designState.sideStrokes) {
          doc.setDrawColor(designState.vectorOnly ? '#000000' : stroke.color || '#111827');
          doc.setLineWidth(Math.max(0.025, stroke.width * 0.015));
          applyStrokeStylePdf(doc, stroke.lineStyle);
          for (const poly of strokeToPolylines(stroke, 'gaiola_side', designState.sides)) {
            for (let i = 1; i < poly.length; i += 1) {
              const yA = bandBounds.is3DCutout ? imgTopY + (1 - poly[i - 1][1]) * fullStripImgH : r3y + (1 - poly[i - 1][1]) * hCm;
              const yB = bandBounds.is3DCutout ? imgTopY + (1 - poly[i][1]) * fullStripImgH : r3y + (1 - poly[i][1]) * hCm;
              doc.line(
                tx + poly[i - 1][0] * tileW,
                yA,
                tx + poly[i][0] * tileW,
                yB
              );
            }
          }
        }
        setDash(doc, []);
      }
    }
  }

  // Grade quadriculada X e Y + Bainha na Faixa Lateral
  doc.setLineWidth(0.022);
  doc.setDrawColor(234, 179, 8);
  for (let x = r3x; x <= r3x + pCm; x += tacoCm) {
    doc.line(x, r3y, x, r3y + hCm);
  }
  for (let y = r3y; y <= r3y + hCm; y += tacoCm) {
    doc.line(r3x, y, r3x + pCm, y);
  }
  if (bainhaCm > 0) {
    doc.setLineWidth(0.015);
    doc.setDrawColor(...HEM_COLOR);
    for (let x = r3x + bainhaCm; x < r3x + pCm; x += tacoCm) {
      doc.line(x, r3y, x, r3y + hCm);
    }
    for (let y = r3y + bainhaCm; y < r3y + hCm; y += tacoCm) {
      doc.line(r3x, y, r3x + pCm, y);
    }
    setDash(doc, [0.25, 0.18]);
    doc.setLineWidth(0.045);
    doc.setDrawColor(...HEM_COLOR);
    doc.rect(r3x, r3y, pCm, hCm, 'S');
    setDash(doc, []);

    doc.setLineWidth(0.07);
    doc.setDrawColor(...CUT_COLOR);
    doc.rect(r3x - bainhaCm, r3y - bainhaCm, pCm + bainhaCm * 2, hCm + bainhaCm * 2, 'S');
  } else {
    doc.setLineWidth(0.07);
    doc.setDrawColor(...CUT_COLOR);
    doc.rect(r3x, r3y, pCm, hCm, 'S');
  }

  // Vincos de dobra entre faces quando o Biscoito for Poligonal
  if (biscoitoGeom.isPolygon && biscoitoGeom.faceWidthCm) {
    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(0.04);
    setDash(doc, [0.22, 0.14]);
    for (let f = 1; f < biscoitoGeom.sides; f += 1) {
      const fx = r3x + f * biscoitoGeom.faceWidthCm;
      doc.line(fx, r3y, fx, r3y + hCm);
    }
    setDash(doc, []);
  }

  drawRulerH(doc, r3x, r3x + pCm, r3y + hCm + bainhaCm + 1.1, `${fmtCm(pCm)} (Perímetro útil)`, RULER_UTIL_RGB, r3y + hCm);
  if (bainhaCm > 0) {
    drawRulerH(
      doc,
      r3x - bainhaCm,
      r3x + pCm + bainhaCm,
      r3y + hCm + bainhaCm + 2.4,
      `${fmtCm(pCm + bainhaCm * 2)} (Corte total c/ bainha)`,
      RULER_CUT_RGB,
      r3y + hCm + bainhaCm
    );
  }
  drawRulerV(doc, r3x + pCm + bainhaCm + 0.7, r3y, r3y + hCm, `Alt: ${fmtCm(hCm)}`, RULER_UTIL_RGB);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `PLOTTER 1:1 — PARTE 3: LATERAL DO BISCOITO (${biscoitoRepeats} repetições) | TACO: ${tacoCm} CM | BAINHA: ${bainhaCm} CM`,
    p3W / 2,
    1.1,
    { align: 'center' }
  );
  drawPdfWatermark(doc, options.watermarkDataUrl, r3x + pCm / 2, r3y + hCm / 2, Math.min(pCm, hCm) * 0.65, 0.13);

  // Página 4 & 5: Cesto de Golfier Copo + Molde Unitário c/ Bainha (quando cestoEnabled)
  if (options.cestoEnabled) {
    const cTopD = Math.max(8, options.cestoTopDiametroCm ?? 42);
    const cBotD = Math.max(5, Math.min(cTopD, options.cestoBottomDiametroCm ?? 28));
    const cHVert = Math.max(8, options.cestoAlturaCm ?? 38);
    const cestoShape = designState?.biscoitoConfig?.cestoShape ?? 'round';
    const cGeom = computeCestoGeometryCm({
      topDiamCm: cTopD,
      bottomDiamCm: cBotD,
      alturaCm: cHVert,
      shape: cestoShape,
      sides: designState?.biscoitoConfig?.cestoSides ?? 8,
      repeats: options.cestoRepeats ?? designState?.biscoitoConfig?.cestoRepeats ?? 8,
    });
    const cRep = cGeom.gomoCount;
    const cH = cGeom.slantHeightCm; // Geratriz real inclinada do cone/tronco para encaixe 1:1
    const topPerim = cGeom.topPerimCm;
    const botPerim = cGeom.botPerimCm;
    const gomoTopW = cGeom.gomoTopW;
    const gomoBotW = cGeom.gomoBotW;
    const cestoTotalStripW = topPerim;

    const mapTrapPt = (gx: number, gy: number, u: number, v: number): [number, number] => {
      // v = 0 na base (fundo), v = 1 no topo (boca superior)
      const wAtV = gomoBotW + (gomoTopW - gomoBotW) * v;
      const centerX = gx + gomoTopW * 0.5;
      return [centerX + (u - 0.5) * wAtV, gy + (1 - v) * cH];
    };

    // Página 4: Molde Unitário (1 parte da Lateral do Biscoito + 1 gomo do Cesto c/ Bainha)
    const unitBiscoitoH = bandBounds.is3DCutout ? fullStripImgH : hCm;
    const unitMaxH = Math.max(unitBiscoitoH, cH);
    const p4W = Math.max(24, tileW + gomoTopW + bainhaCm * 4 + mCm * 2 + 8);
    const p4H = Math.max(29.7, unitMaxH + bainhaCm * 2 + mCm * 2 + 7);
    doc.addPage([p4W, p4H], p4W > p4H ? 'l' : 'p');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `MOLDES UNITÁRIOS (1 REPETIÇÃO) — LATERAL DO BISCOITO (${fmtCm(tileW)}) & GOMO DO CESTO (${fmtCm(gomoTopW)}→${fmtCm(gomoBotW)} · Geratriz ${fmtCm(cH)}) | BAINHA ${fmtCm(bainhaCm)}`,
      mCm,
      1.3
    );

    // 4A. Unidade Lateral do Biscoito (com suporte completo a Taqueado e recorte 3D!)
    const u1x = mCm + bainhaCm;
    const u1ImgTopY = 2.8 + bainhaCm;
    const u1y = u1ImgTopY + topProtrudeCm;
    if (designState && hasSideDraw) {
      if (isSideTaqueado) {
        const sideGrid = getOrCreateTaqueadoGrid(designState, 'gaiola_side');
        const cols = Math.max(1, sideGrid.tacosPorRep);
        const rows = Math.max(1, sideGrid.tacosAltura);
        const totalCols = Math.max(1, sideGrid.repeats * cols);
        const cellW = tileW / cols;
        const cellH = hCm / rows;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const hex = sideGrid.cells[r * totalCols + c];
            if (!hex && sideGrid.cutoutEmpty) continue;
            doc.setFillColor(...hexToRgb(hex || '#ffffff'));
            doc.rect(u1x + c * cellW, u1y + r * cellH, cellW, cellH, 'F');
            if (sideGrid.showGrid !== false) {
              doc.setDrawColor(148, 163, 184);
              doc.setLineWidth(0.012);
              doc.rect(u1x + c * cellW, u1y + r * cellH, cellW, cellH, 'S');
            }
          }
        }
      } else {
        if (!designState.vectorOnly || bandBounds.is3DCutout) {
          const uImg = renderCroppedSquareTileCanvas('gaiola_side', designState, bandBounds.is3DCutout ? 768 : 600, {
            omitGridHelpers: true,
            transparentOutside: bandBounds.is3DCutout,
          });
          doc.addImage(
            uImg.toDataURL('image/png'),
            'PNG',
            u1x,
            bandBounds.is3DCutout ? u1ImgTopY : u1y,
            tileW,
            bandBounds.is3DCutout ? fullStripImgH : hCm
          );
        }
        for (const stroke of designState.sideStrokes) {
          doc.setDrawColor(designState.vectorOnly ? '#000000' : stroke.color || '#111827');
          doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
          applyStrokeStylePdf(doc, stroke.lineStyle);
          for (const poly of strokeToPolylines(stroke, 'gaiola_side', designState.sides)) {
            for (let i = 1; i < poly.length; i += 1) {
              const yA = bandBounds.is3DCutout
                ? u1ImgTopY + (1 - poly[i - 1][1]) * fullStripImgH
                : u1y + (1 - poly[i - 1][1]) * hCm;
              const yB = bandBounds.is3DCutout
                ? u1ImgTopY + (1 - poly[i][1]) * fullStripImgH
                : u1y + (1 - poly[i][1]) * hCm;
              doc.line(u1x + poly[i - 1][0] * tileW, yA, u1x + poly[i][0] * tileW, yB);
            }
          }
        }
        setDash(doc, []);
      }
    }
    if (bainhaCm > 0) {
      setDash(doc, [0.25, 0.18]);
      doc.setDrawColor(...HEM_COLOR);
      doc.setLineWidth(0.04);
      doc.rect(u1x, u1y, tileW, hCm, 'S');
      setDash(doc, []);
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      doc.rect(u1x - bainhaCm, u1y - bainhaCm, tileW + bainhaCm * 2, hCm + bainhaCm * 2, 'S');
    } else {
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      doc.rect(u1x, u1y, tileW, hCm, 'S');
    }
    drawRulerH(doc, u1x, u1x + tileW, u1y + hCm + bainhaCm + 1.1, `${fmtCm(tileW)} (Útil)`, RULER_UTIL_RGB, u1y + hCm);
    if (bainhaCm > 0) {
      drawRulerH(doc, u1x - bainhaCm, u1x + tileW + bainhaCm, u1y + hCm + bainhaCm + 2.3, `${fmtCm(tileW + bainhaCm * 2)} (Corte c/ bainha)`, RULER_CUT_RGB);
    }

    // 4B. Unidade Gomo do Cesto de Golfier (Trapezio ou Pontas Agudas c/ Bainha real)
    const u2x = u1x + tileW + bainhaCm * 2 + 5.0;
    const u2y = 2.8 + bainhaCm;
    const cTipRatio = getCestoPointTipRatio(designState?.biscoitoConfig);
    const tl = mapTrapPt(u2x, u2y, 0, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
    const tPeak = mapTrapPt(u2x, u2y, 0.5, 1);
    const tr = mapTrapPt(u2x, u2y, 1, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
    const br = mapTrapPt(u2x, u2y, 1, 0);
    const bl = mapTrapPt(u2x, u2y, 0, 0);

    const isCestoTaqueado = Boolean(designState && isTaqueadoActiveForSurface(designState.biscoitoConfig, 'cesto_cup'));
    const cestoTaqueadoGrid = isCestoTaqueado && designState ? getOrCreateTaqueadoGrid(designState, 'cesto_cup') : null;
    const drawCestoTaqueadoTrapTile = (gx: number, gy: number, tileIdx: number) => {
      if (!cestoTaqueadoGrid) return;
      const totalCols = Math.max(1, cestoTaqueadoGrid.repeats * cestoTaqueadoGrid.tacosPorRep);
      const colOffset = (tileIdx % cestoTaqueadoGrid.repeats) * cestoTaqueadoGrid.tacosPorRep;
      const rows = Math.max(1, cestoTaqueadoGrid.tacosAltura);
      const cols = Math.max(1, cestoTaqueadoGrid.tacosPorRep);
      for (let r = 0; r < rows; r += 1) {
        const v1 = 1 - r / rows;
        const v0 = 1 - (r + 1) / rows;
        for (let c = 0; c < cols; c += 1) {
          const hex = cestoTaqueadoGrid.cells[r * totalCols + (colOffset + c)];
          if (!hex && cestoTaqueadoGrid.cutoutEmpty) continue;
          const u0 = c / cols;
          const u1 = (c + 1) / cols;
          const pTL = mapTrapPt(gx, gy, u0, v1);
          const pTR = mapTrapPt(gx, gy, u1, v1);
          const pBR = mapTrapPt(gx, gy, u1, v0);
          const pBL = mapTrapPt(gx, gy, u0, v0);
          doc.setFillColor(...hexToRgb(hex || '#ffffff'));
          doc.lines(
            [
              [pTR[0] - pTL[0], pTR[1] - pTL[1]],
              [pBR[0] - pTR[0], pBR[1] - pTR[1]],
              [pBL[0] - pBR[0], pBL[1] - pBR[1]],
              [pTL[0] - pBL[0], pTL[1] - pBL[1]],
            ],
            pTL[0],
            pTL[1],
            [1, 1],
            cestoTaqueadoGrid.showGrid !== false ? 'FD' : 'F',
            true
          );
        }
      }
    };

    const cestoStrokes = designState?.biscoitoConfig?.cestoStrokes ?? [];
    const cestoFills = designState?.biscoitoConfig?.cestoFills ?? [];
    const hasCestoOverlay = Boolean(designState?.surfaceOverlays?.cesto_cup?.sourceUrl?.trim());
    const hasCustomCestoColor = Boolean(
      designState?.biscoitoConfig?.cestoBaseColor &&
        designState.biscoitoConfig.cestoBaseColor !== '#0f172a' &&
        designState.biscoitoConfig.cestoBaseColor !== '#1e3a8a'
    );
    const hasCustomCestoImg = Boolean(
      !isCestoTaqueado &&
        designState &&
        !designState.vectorOnly &&
        (hasCestoOverlay || cestoFills.length > 0 || cestoStrokes.length > 0 || cestoShape === 'custom' || hasCustomCestoColor)
    );
    const cestoCutoutDataUrl = hasCustomCestoImg
      ? renderWarpedCestoGomoDataUrl({
          designState: designState!,
          gomoTopW,
          gomoBotW,
          gomoH: cH,
          cestoShape,
          cTipRatio,
        })
      : null;
    if (isCestoTaqueado) {
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.012);
      drawCestoTaqueadoTrapTile(u2x, u2y, 0);
    } else {
      if (cestoCutoutDataUrl) {
        doc.addImage(cestoCutoutDataUrl, 'PNG', u2x, u2y, gomoTopW, cH);
      }
      for (const stroke of cestoStrokes) {
        doc.setDrawColor(designState?.vectorOnly ? '#000000' : stroke.color || '#111827');
        doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
        applyStrokeStylePdf(doc, stroke.lineStyle);
        for (const poly of strokeToPolylines(stroke, 'cesto_cup', designState?.sides ?? 8)) {
          for (let i = 1; i < poly.length; i += 1) {
            const pA = mapTrapPt(u2x, u2y, poly[i - 1][0], poly[i - 1][1]);
            const pB = mapTrapPt(u2x, u2y, poly[i][0], poly[i][1]);
            doc.line(pA[0], pA[1], pB[0], pB[1]);
          }
        }
      }
      setDash(doc, []);
    }

    const gomoPolyPts: Array<[number, number]> =
      cestoShape === 'pointed' ? [tl, tPeak, tr, br, bl] : [tl, tr, br, bl];
    const drawLoopPts = (pts: Array<[number, number]>) => {
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        doc.line(a[0], a[1], b[0], b[1]);
      }
    };

    if (bainhaCm > 0) {
      setDash(doc, [0.25, 0.18]);
      doc.setDrawColor(...HEM_COLOR);
      doc.setLineWidth(0.04);
      drawLoopPts(gomoPolyPts);
      setDash(doc, []);

      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      drawLoopPts(offsetPolygonOutward(gomoPolyPts, bainhaCm));
    } else {
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      drawLoopPts(gomoPolyPts);
    }
    drawRulerH(doc, tl[0], tr[0], u2y + cH + bainhaCm + 1.1, `${fmtCm(gomoTopW)} topo / ${fmtCm(gomoBotW)} base`, RULER_UTIL_RGB);
    if (bainhaCm > 0) {
      drawRulerH(doc, tl[0] - bainhaCm, tr[0] + bainhaCm, u2y + cH + bainhaCm + 2.3, `Geratriz: ${fmtCm(cH)} (Alt. ${fmtCm(cHVert)}) + Bainha ${fmtCm(bainhaCm)}`, RULER_CUT_RGB);
    }

    // Página 5: Faixa Completa do Cesto (cRep gomos trapezoidais) + Fundo Redondo do Cesto 1:1
    const cBotR = cBotD / 2;
    const p5W = Math.max(30, Math.min(480, cestoTotalStripW + bainhaCm * 2 + cBotD + bainhaCm * 2 + mCm * 2 + 8));
    const p5H = Math.max(24, Math.max(cH, cBotD) + bainhaCm * 2 + mCm * 2 + 6);
    doc.addPage([p5W, p5H], p5W > p5H ? 'l' : 'p');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `PLOTTER 1:1 — PARTE 4: CESTO DE GOLFIER (${cestoShape === 'pointed' ? 'PONTAS AGUDAS · ' : cestoShape === 'polygon' ? 'POLIGONAL · ' : ''}${cRep} gomos + Fundo Ø ${cBotD.toFixed(1)}cm) | BAINHA: ${bainhaCm} CM`,
      mCm,
      1.2
    );

    const cxStrip = mCm + bainhaCm;
    const cyStrip = mCm + bainhaCm + 0.8;

    for (let s = 0; s < cRep; s += 1) {
      const gx = cxStrip + s * gomoTopW;
      const gtl = mapTrapPt(gx, cyStrip, 0, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
      const gtPeak = mapTrapPt(gx, cyStrip, 0.5, 1);
      const gtr = mapTrapPt(gx, cyStrip, 1, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
      const gbr = mapTrapPt(gx, cyStrip, 1, 0);
      const gbl = mapTrapPt(gx, cyStrip, 0, 0);

      if (isCestoTaqueado) {
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.012);
        drawCestoTaqueadoTrapTile(gx, cyStrip, s);
      } else {
        if (cestoCutoutDataUrl) {
          doc.addImage(cestoCutoutDataUrl, 'PNG', gx, cyStrip, gomoTopW, cH);
        }
        for (const stroke of cestoStrokes) {
          doc.setDrawColor(designState?.vectorOnly ? '#000000' : stroke.color || '#111827');
          doc.setLineWidth(Math.max(0.025, stroke.width * 0.015));
          applyStrokeStylePdf(doc, stroke.lineStyle);
          for (const poly of strokeToPolylines(stroke, 'cesto_cup', designState?.sides ?? 8)) {
            for (let i = 1; i < poly.length; i += 1) {
              const pA = mapTrapPt(gx, cyStrip, poly[i - 1][0], poly[i - 1][1]);
              const pB = mapTrapPt(gx, cyStrip, poly[i][0], poly[i][1]);
              doc.line(pA[0], pA[1], pB[0], pB[1]);
            }
          }
        }
        setDash(doc, []);
      }

      doc.setDrawColor(...HEM_COLOR);
      doc.setLineWidth(0.035);
      setDash(doc, [0.22, 0.16]);
      if (cestoShape === 'pointed') {
        doc.line(gtl[0], gtl[1], gtPeak[0], gtPeak[1]);
        doc.line(gtPeak[0], gtPeak[1], gtr[0], gtr[1]);
      } else {
        doc.line(gtl[0], gtl[1], gtr[0], gtr[1]);
      }
      doc.line(gtr[0], gtr[1], gbr[0], gbr[1]);
      doc.line(gbr[0], gbr[1], gbl[0], gbl[1]);
      doc.line(gbl[0], gbl[1], gtl[0], gtl[1]);
      setDash(doc, []);

      if (bainhaCm > 0) {
        doc.setDrawColor(...CUT_COLOR);
        doc.setLineWidth(0.06);
        if (cestoShape === 'pointed') {
          doc.line(gtl[0], gtl[1] - bainhaCm, gtPeak[0], gtPeak[1] - bainhaCm);
          doc.line(gtPeak[0], gtPeak[1] - bainhaCm, gtr[0], gtr[1] - bainhaCm);
        } else {
          doc.line(gtl[0], gtl[1] - bainhaCm, gtr[0], gtr[1] - bainhaCm);
        }
        doc.line(gbl[0], gbl[1] + bainhaCm, gbr[0], gbr[1] + bainhaCm);
        if (s === 0) doc.line(gtl[0] - bainhaCm, gtl[1] - bainhaCm, gbl[0] - bainhaCm, gbl[1] + bainhaCm);
        if (s === cRep - 1) doc.line(gtr[0] + bainhaCm, gtr[1] - bainhaCm, gbr[0] + bainhaCm, gbr[1] + bainhaCm);
      }
    }

    drawRulerH(doc, cxStrip, cxStrip + cestoTotalStripW, cyStrip + cH + bainhaCm + 1.1, `${fmtCm(topPerim)} boca / ${fmtCm(botPerim)} base`, RULER_UTIL_RGB);

    // Fundo do Cesto ao lado (Redondo ou Quadrado/Poligonal conforme formato do Cesto)
    const isCestoRound = cestoShape === 'round';
    const fundCx = cxStrip + cestoTotalStripW + bainhaCm * 2 + 3.5 + cBotR + bainhaCm;
    const fundCy = cyStrip + cBotR;
    drawBottomPiecePdf({
      doc,
      cx: fundCx,
      cy: fundCy,
      isRound: isCestoRound,
      sides: cRep,
      sideWidthCm: gomoBotW,
      roundRadiusCm: cBotR,
      tacoCm,
      bainhaCm,
      labelPrefix: 'Fundo do Cesto',
    });
  }

  return doc.output('blob');
}

/**
 * Gera PDF do PROJETO para impressao em folha padrao A4 ou A3 (guia visual com mapa de tacos,
 * repeticoes, medidas e tabela de cores para usar junto ao molde fisico).
 */
export function buildBiscoitoProjetoSheetPdf(
  options: BiscoitoPdfOptions & { pageSize?: 'a4' | 'a3' }
): Blob {
  const pageSize = options.pageSize ?? 'a4';
  const pageW = pageSize === 'a3' ? 29.7 : 21.0;
  const pageH = pageSize === 'a3' ? 42.0 : 29.7;
  const margin = 1.4;
  const usableW = pageW - margin * 2;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'cm',
    format: [pageW, pageH],
  });

  const designState = options.designState;
  const bCfg = designState?.biscoitoConfig;
  const showBiscoito = bCfg?.biscoitoVisible !== false;
  const cestoEnabled = Boolean(options.cestoEnabled && bCfg?.cestoEnabled !== false);
  const scaleFactor = pageSize === 'a3' ? 1.25 : 1.0;

  const drawSheetHeader = (subtitle: string) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 2.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11 * scaleFactor);
    doc.setTextColor(255, 255, 255);
    doc.text(`PROJETO (${pageSize.toUpperCase()}) — ${options.nome || 'Biscoito & Cesto de Golfier'}`, margin, 1.05);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2 * scaleFactor);
    doc.setTextColor(148, 163, 184);
    doc.text(subtitle, margin, 1.8);
  };

  const drawColorTable = (
    title: string,
    summary: Array<{ color: string; count: number; pct: number }>,
    x: number,
    y: number
  ): number => {
    if (summary.length === 0) return y;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8 * scaleFactor);
    doc.setTextColor(30, 41, 59);
    doc.text(title, x, y);
    let cy = y + 0.45;
    let cx = x;
    for (const item of summary) {
      if (cx + 4.0 > pageW - margin) {
        cx = x;
        cy += 0.52;
      }
      doc.setFillColor(...hexToRgb(item.color));
      doc.setDrawColor(100, 116, 139);
      doc.rect(cx, cy - 0.28, 0.34, 0.34, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4 * scaleFactor);
      doc.setTextColor(30, 41, 59);
      doc.text(`${item.count} tacos (${item.pct}%)`, cx + 0.45, cy - 0.02);
      cx += 4.1;
    }
    return cy + 0.55;
  };

  let curY = 2.9;
  if (showBiscoito) {
    drawSheetHeader(
      `Folha ${pageSize.toUpperCase()} para acompanhamento no molde · Ø Biscoito ${fmtCm(options.diametroBiscoitoCm)} · Ø Boca ${fmtCm(options.diametroBocaCm)} · Alt. ${fmtCm(options.alturaBiscoitoCm)}`
    );

    const isTopTaq = Boolean(designState && isTaqueadoActiveForSurface(bCfg, 'prato'));
    const isSideTaq = Boolean(designState && isTaqueadoActiveForSurface(bCfg, 'gaiola_side'));

    // Bloco 1: Tampo
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `1. Tampo Superior (${isTopTaq ? 'Taqueado em Tacos' : 'Desenho Geométrico'}) — ${bCfg?.biscoitoRepeats ?? 8} repetições`,
      margin,
      curY
    );
    curY += 0.3;

    const discBoxCm = Math.min(usableW * 0.46, pageSize === 'a3' ? 12.5 : 8.6);
    const topImg = document.createElement('canvas');
    if (designState && isTopTaq) {
      renderTaqueadoSurfaceToCanvas(topImg, 'prato', designState, 800, 800, { transparentOutside: false });
    } else if (designState) {
      renderGaiolaPratoSurface(topImg, 'prato', designState, 800, { omitGridHelpers: false });
    }
    doc.addImage(topImg.toDataURL('image/png'), 'PNG', margin, curY, discBoxCm, discBoxCm);

    // Especificacoes ao lado do tampo
    const specX = margin + discBoxCm + 0.7;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2 * scaleFactor);
    doc.setTextColor(30, 41, 59);
    doc.text('Medidas do Biscoito:', specX, curY + 0.6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8 * scaleFactor);
    const specs = [
      `• Diâmetro Externo: ${fmtCm(options.diametroBiscoitoCm)}`,
      `• Furo da Boca: ${fmtCm(options.diametroBocaCm)}`,
      `• Largura da Borda: ${fmtCm(options.larguraBordaCm)}`,
      `• Altura Lateral: ${fmtCm(options.alturaBiscoitoCm)}`,
      `• Perímetro Total: ${fmtCm(options.perimetroBiscoitoCm)}`,
      `• Repetições em volta: ${bCfg?.biscoitoRepeats ?? 8}×`,
      `• Bainha prevista: ${fmtCm(options.bainhaCm ?? 1)}`,
    ];
    specs.forEach((line, idx) => {
      doc.text(line, specX, curY + 1.2 + idx * 0.52);
    });
    curY += discBoxCm + 0.6;

    if (designState && isTopTaq) {
      const topGrid = getOrCreateTaqueadoGrid(designState, 'prato');
      curY = drawColorTable(
        `Cores do Tampo (${topGrid.repeats} rep. × ${topGrid.tacosPorRep} tacos × ${topGrid.tacosAltura} anéis):`,
        summarizeTaqueadoColors(topGrid),
        margin,
        curY
      );
    }

    // Bloco 2: Lateral do Biscoito
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `2. Faixa Lateral do Biscoito (${isSideTaq ? 'Taqueado' : 'Geométrico'} — ${bCfg?.biscoitoRepeats ?? 8} repetições em volta)`,
      margin,
      curY
    );
    curY += 0.35;

    const sideImg = document.createElement('canvas');
    const sideH = Math.min(pageH - curY - 4.2, pageSize === 'a3' ? 7.2 : 5.0);
    if (designState && isSideTaq) {
      const sideGrid = getOrCreateTaqueadoGrid(designState, 'gaiola_side');
      renderTaqueadoSurfaceToCanvas(sideImg, 'gaiola_side', { ...designState, biscoitoConfig: { ...designState.biscoitoConfig!, sideTaqueado: { ...sideGrid, showNumbers: true } } }, 1400, 480);
      doc.addImage(sideImg.toDataURL('image/png'), 'PNG', margin, curY, usableW, sideH);
      curY += sideH + 0.5;
      curY = drawColorTable(
        `Cores da Lateral (${sideGrid.repeats} rep. × ${sideGrid.tacosPorRep} tacos × ${sideGrid.tacosAltura} alt.):`,
        summarizeTaqueadoColors(sideGrid),
        margin,
        curY
      );
    } else if (designState) {
      const reps = Math.max(1, bCfg?.biscoitoRepeats ?? 8);
      const tileW = usableW / reps;
      const tileCanvas = renderCroppedSquareTileCanvas('gaiola_side', designState, 560, { omitGridHelpers: true });
      const realTileH = Math.min(sideH, Math.max(1.4, tileW * (tileCanvas.height / Math.max(1, tileCanvas.width))));
      const dataUrl = tileCanvas.toDataURL('image/png');
      for (let i = 0; i < reps; i += 1) {
        doc.addImage(dataUrl, 'PNG', margin + i * tileW, curY, tileW, realTileH);
      }
      curY += realTileH + 0.5;
    }
  }

  // Bloco Cesto (nova pagina se Biscoito ja usou a Pagina 1)
  if (cestoEnabled && designState) {
    if (showBiscoito) {
      doc.addPage([pageW, pageH], 'portrait');
      curY = 2.9;
    }
    const isCestoTaq = isTaqueadoActiveForSurface(bCfg, 'cesto_cup');
    const cestoShape = bCfg?.cestoShape ?? 'round';
    const cestoLabel = isCestoTaq
      ? 'Taqueado em Tacos'
      : cestoShape === 'custom'
        ? 'Formato do Desenho (Recorte)'
        : cestoShape === 'pointed'
          ? 'Pontas Agudas'
          : cestoShape === 'polygon'
            ? 'Poligonal'
            : 'Redondo';

    drawSheetHeader(
      `Projeto Cesto de Golfier (${cestoLabel}) · Boca Ø ${fmtCm(options.cestoTopDiametroCm ?? 42)} · Base Ø ${fmtCm(options.cestoBottomDiametroCm ?? 28)} · Alt. ${fmtCm(options.cestoAlturaCm ?? 38)}`
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text(`Cesto de Golfier — Mapa Completo (${bCfg?.cestoRepeats ?? 8} repetições)`, margin, curY);
    curY += 0.35;

    const cestoStripH = pageSize === 'a3' ? 8.2 : 5.6;
    if (isCestoTaq) {
      const cestoGrid = getOrCreateTaqueadoGrid(designState, 'cesto_cup');
      const fullCanvas = document.createElement('canvas');
      renderTaqueadoSurfaceToCanvas(
        fullCanvas,
        'cesto_cup',
        { ...designState, biscoitoConfig: { ...designState.biscoitoConfig!, cestoTaqueado: { ...cestoGrid, showNumbers: true } } },
        1400,
        520
      );
      doc.addImage(fullCanvas.toDataURL('image/png'), 'PNG', margin, curY, usableW, cestoStripH);
      curY += cestoStripH + 0.6;

      // Zoom da 1a repeticao numerada para facilitar a montagem
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6 * scaleFactor);
      doc.text(`Zoom da Repetição 1 (${cestoGrid.tacosPorRep} tacos × ${cestoGrid.tacosAltura} altura):`, margin, curY);
      curY += 0.35;
      const zoomCanvas = document.createElement('canvas');
      renderTaqueadoSurfaceToCanvas(
        zoomCanvas,
        'cesto_cup',
        { ...designState, biscoitoConfig: { ...designState.biscoitoConfig!, cestoTaqueado: { ...cestoGrid, showNumbers: true } } },
        720,
        520,
        { tileIndex: 0 }
      );
      const zoomBoxW = Math.min(usableW * 0.55, 11.5 * scaleFactor);
      const zoomBoxH = Math.min(7.5 * scaleFactor, zoomBoxW * (cestoGrid.tacosAltura / Math.max(1, cestoGrid.tacosPorRep)));
      doc.addImage(zoomCanvas.toDataURL('image/png'), 'PNG', margin, curY, zoomBoxW, zoomBoxH);
      curY += zoomBoxH + 0.6;

      curY = drawColorTable(
        `Cores do Cesto (${cestoGrid.repeats} rep. × ${cestoGrid.tacosPorRep} tacos × ${cestoGrid.tacosAltura} alt.):`,
        summarizeTaqueadoColors(cestoGrid),
        margin,
        curY
      );
    } else {
      const reps = Math.max(2, bCfg?.cestoRepeats ?? 8);
      const tileW = usableW / reps;
      const tileCanvas = renderCroppedSquareTileCanvas('cesto_cup', designState, 560, {
        omitGridHelpers: true,
        transparentOutside: cestoShape === 'custom',
      });
      const tileAspect = tileCanvas.width / Math.max(1, tileCanvas.height);
      const tileH = Math.min(cestoStripH, Math.max(1.8, tileW / Math.max(0.25, tileAspect)));
      const dataUrl = tileCanvas.toDataURL('image/png');
      for (let i = 0; i < reps; i += 1) {
        doc.addImage(dataUrl, 'PNG', margin + i * tileW, curY, tileW, tileH);
      }
      curY += tileH + 0.6;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5 * scaleFactor);
      doc.text(`Módulo Unitário (1/${reps} — Zoom):`, margin, curY);
      curY += 0.35;
      const unitMax = 7.2 * scaleFactor;
      const unitW = tileAspect >= 1 ? unitMax : unitMax * tileAspect;
      const unitH = tileAspect >= 1 ? unitMax / tileAspect : unitMax;
      doc.addImage(dataUrl, 'PNG', margin, curY, unitW, unitH);
    }
  }

  return doc.output('blob');
}

/**
 * Gera o Molde Taqueado PRONTO para cortar e colar em Escala Real 1:1,
 * já incluindo as medidas solicitadas do taco, bainha de colagem, bainha entre tacos e numeração.
 */
export function buildBiscoitoMoldeTaqueadoPdf(options: BiscoitoPdfOptions): Blob {
  const designState = options.designState ?? null;
  const bCfg = designState?.biscoitoConfig;
  const showBiscoito = bCfg?.biscoitoVisible !== false;
  const cestoEnabled = Boolean(options.cestoEnabled && bCfg?.cestoEnabled !== false);
  const tacoCm = Math.max(0.5, options.tacoCm || 5);
  const bainhaCm = Math.max(0, options.bainhaCm ?? 1);
  const tacoSeamCm = Math.max(0, options.tacoSeamCm ?? 0.5);
  const mCm = 2.2;

  const dExtCm = Math.max(1, options.diametroBiscoitoCm);
  const dBocaCm = Math.max(0.5, options.diametroBocaCm);
  const hCm = Math.max(0.5, options.alturaBiscoitoCm);
  const biscoitoGeom = computeBiscoitoPerimeterCm(dExtCm, bCfg?.biscoitoShape, bCfg?.biscoitoSides);
  const pCm = Math.max(1, biscoitoGeom.perimeterCm || options.perimetroBiscoitoCm);
  const biscoitoRepeats = Math.max(1, bCfg?.biscoitoRepeats ?? 8);

  let doc: jsPDF | null = null;
  const ensureDocPage = (w: number, h: number): jsPDF => {
    const safeW = Math.max(24, Math.min(480, w));
    const safeH = Math.max(24, Math.min(480, h));
    const orient = safeW > safeH ? 'l' : 'p';
    if (!doc) {
      doc = new jsPDF({ orientation: orient, unit: 'cm', format: [safeW, safeH] });
    } else {
      doc.addPage([safeW, safeH], orient);
    }
    return doc;
  };

  if (showBiscoito) {
    const rExtCm = dExtCm / 2;
    const rBocaCm = dBocaCm / 2;
    const miterExt = biscoitoGeom.isPolygon ? 1 / Math.max(0.4, Math.cos(Math.PI / biscoitoGeom.sides)) : 1;
    const rCutExtCm = rExtCm + bainhaCm * miterExt;
    const p1W = Math.max(30, rCutExtCm * 4 + mCm * 2 + 6);
    const p1H = Math.max(30, rCutExtCm * 2 + mCm * 2 + 6.5);
    const pdf = ensureDocPage(p1W, p1H);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(
      `MOLDE TAQUEADO 1:1 — ${options.nome || 'Biscoito'} | TAMPO & FUNDO | TACO: ${fmtCm(tacoCm)} | BAINHA: ${fmtCm(bainhaCm)} | SOBREPOSIÇÃO TACO: ${fmtCm(tacoSeamCm)}`,
      p1W / 2,
      1.15,
      { align: 'center' }
    );

    const c1x = mCm + rCutExtCm;
    const c1y = mCm + rCutExtCm + 1.0;
    const isTopTaq = Boolean(designState && isTaqueadoActiveForSurface(bCfg, 'prato'));
    let topTaqDataUrl: string | null = null;

    if (designState && isTopTaq) {
      const topImg = document.createElement('canvas');
      renderTaqueadoSurfaceToCanvas(topImg, 'prato', designState, 900, 900, { transparentOutside: true });
      topTaqDataUrl = topImg.toDataURL('image/png');
      const drawR = rExtCm / 0.94;
      pdf.addImage(topTaqDataUrl, 'PNG', c1x - drawR, c1y - drawR, drawR * 2, drawR * 2);
    }

    // Grade quadrada de taco no Tampo + Bainha de corte (circular ou poligonal N-lados)
    pdf.setLineWidth(0.02);
    pdf.setDrawColor(6, 182, 212);
    for (let x = c1x - rExtCm; x <= c1x + rExtCm; x += tacoCm) pdf.line(x, c1y - rExtCm, x, c1y + rExtCm);
    for (let y = c1y - rExtCm; y <= c1y + rExtCm; y += tacoCm) pdf.line(c1x - rExtCm, y, c1x + rExtCm, y);
    drawBiscoitoCapOutlinePdf({
      doc: pdf,
      cx: c1x,
      cy: c1y,
      rExtCm,
      rBocaCm,
      bainhaCm,
      isPolygon: biscoitoGeom.isPolygon,
      sides: biscoitoGeom.sides,
    });
    drawRulerH(pdf, c1x - rExtCm, c1x + rExtCm, c1y + rCutExtCm + 1.1, `Tampo Ø ${fmtCm(dExtCm)} (Boca ${fmtCm(dBocaCm)})`, RULER_UTIL_RGB, c1y);

    // Fundo ao lado na mesma pagina
    const c2x = c1x + rCutExtCm * 2 + 4.0;
    const c2y = c1y;
    if (topTaqDataUrl) {
      const drawR = rExtCm / 0.94;
      pdf.addImage(topTaqDataUrl, 'PNG', c2x - drawR, c2y - drawR, drawR * 2, drawR * 2);
    }
    pdf.setLineWidth(0.02);
    pdf.setDrawColor(34, 197, 94);
    for (let x = c2x - rExtCm; x <= c2x + rExtCm; x += tacoCm) pdf.line(x, c2y - rExtCm, x, c2y + rExtCm);
    for (let y = c2y - rExtCm; y <= c2y + rExtCm; y += tacoCm) pdf.line(c2x - rExtCm, y, c2x + rExtCm, y);
    drawBiscoitoCapOutlinePdf({
      doc: pdf,
      cx: c2x,
      cy: c2y,
      rExtCm,
      bainhaCm,
      isPolygon: biscoitoGeom.isPolygon,
      sides: biscoitoGeom.sides,
    });
    drawRulerH(pdf, c2x - rExtCm, c2x + rExtCm, c2y + rCutExtCm + 1.1, `Fundo Ø ${fmtCm(dExtCm)} + Bainha ${fmtCm(bainhaCm)}`, RULER_CUT_RGB, c2y);

    // Pagina 2: Lateral Unitaria (1 repeticao) + Faixa Completa Taqueada (1:1 c/ bainha e bainha de taco)
    const tileW = pCm / biscoitoRepeats;
    const sideGrid = designState && isTaqueadoActiveForSurface(bCfg, 'gaiola_side')
      ? getOrCreateTaqueadoGrid(designState, 'gaiola_side')
      : null;
    const sColsRep = sideGrid ? sideGrid.tacosPorRep : Math.max(1, Math.round(tileW / tacoCm));
    const sRows = sideGrid ? sideGrid.tacosAltura : Math.max(1, Math.round(hCm / tacoCm));
    const cellW = tileW / sColsRep;
    const cellH = hCm / sRows;

    const p2W = Math.max(30, tileW + pCm + bainhaCm * 4 + mCm * 2 + 6);
    const p2H = Math.max(24, hCm + bainhaCm * 2 + mCm * 2 + 6);
    const pdf2 = ensureDocPage(p2W, p2H);

    pdf2.setFont('helvetica', 'bold');
    pdf2.setFontSize(9.5);
    pdf2.setTextColor(15, 23, 42);
    pdf2.text(
      `MOLDE TAQUEADO 1:1 — LATERAL (${biscoitoRepeats} rep. × ${sColsRep}×${sRows} tacos) | TACO: ${fmtCm(cellW)}×${fmtCm(cellH)} | BAINHA: ${fmtCm(bainhaCm)}`,
      mCm,
      1.2
    );

    const drawSideBlock = (ox: number, oy: number, repsToDraw: number, label: string) => {
      const bw = tileW * repsToDraw;
      for (let rep = 0; rep < repsToDraw; rep += 1) {
        const rx = ox + rep * tileW;
        for (let r = 0; r < sRows; r += 1) {
          for (let c = 0; c < sColsRep; c += 1) {
            const cx = rx + c * cellW;
            const cy = oy + r * cellH;
            if (sideGrid) {
              const totalCols = sideGrid.repeats * sideGrid.tacosPorRep;
              const colIdx = (rep % sideGrid.repeats) * sideGrid.tacosPorRep + c;
              const hex = sideGrid.cells[r * totalCols + colIdx];
              if (hex) {
                pdf2.setFillColor(...hexToRgb(hex));
                pdf2.rect(cx, cy, cellW, cellH, 'F');
              }
            }
            pdf2.setDrawColor(148, 163, 184);
            pdf2.setLineWidth(0.015);
            pdf2.rect(cx, cy, cellW, cellH, 'S');
            if (tacoSeamCm > 0 && cellW > tacoSeamCm * 2 && cellH > tacoSeamCm * 2) {
              setDash(pdf2, [0.14, 0.14]);
              pdf2.setDrawColor(...HEM_COLOR);
              pdf2.rect(cx + tacoSeamCm * 0.5, cy + tacoSeamCm * 0.5, cellW - tacoSeamCm, cellH - tacoSeamCm, 'S');
              setDash(pdf2, []);
            }
            if (cellW >= 1.4 && cellH >= 1.1) {
              pdf2.setFont('helvetica', 'bold');
              pdf2.setFontSize(6.5);
              pdf2.setTextColor(30, 41, 59);
              pdf2.text(`${c + 1}.${r + 1}`, cx + cellW / 2, cy + cellH / 2 + 0.12, { align: 'center' });
            }
          }
        }
      }
      if (bainhaCm > 0) {
        setDash(pdf2, [0.24, 0.18]);
        pdf2.setDrawColor(...HEM_COLOR);
        pdf2.setLineWidth(0.045);
        pdf2.rect(ox, oy, bw, hCm, 'S');
        setDash(pdf2, []);
        pdf2.setDrawColor(...CUT_COLOR);
        pdf2.setLineWidth(0.07);
        pdf2.rect(ox - bainhaCm, oy - bainhaCm, bw + bainhaCm * 2, hCm + bainhaCm * 2, 'S');
      } else {
        pdf2.setDrawColor(...CUT_COLOR);
        pdf2.setLineWidth(0.07);
        pdf2.rect(ox, oy, bw, hCm, 'S');
      }
      drawRulerH(pdf2, ox, ox + bw, oy + hCm + bainhaCm + 1.1, label, RULER_UTIL_RGB, oy + hCm);
    };

    const uX = mCm + bainhaCm;
    const uY = mCm + bainhaCm + 0.9;
    drawSideBlock(uX, uY, 1, `Molde Unitário (${fmtCm(tileW)} × ${fmtCm(hCm)})`);
    drawSideBlock(uX + tileW + bainhaCm * 2 + 3.5, uY, biscoitoRepeats, `Faixa Completa (${fmtCm(pCm)} × ${fmtCm(hCm)})`);
  }

  if (cestoEnabled) {
    const cTopD = Math.max(8, options.cestoTopDiametroCm ?? bCfg?.cestoTopDiametroCm ?? 42);
    const cBotD = Math.max(5, Math.min(cTopD, options.cestoBottomDiametroCm ?? bCfg?.cestoBottomDiametroCm ?? 28));
    const cHVert = Math.max(8, options.cestoAlturaCm ?? bCfg?.cestoAlturaCm ?? 38);
    const cestoGrid = designState && isTaqueadoActiveForSurface(bCfg, 'cesto_cup')
      ? getOrCreateTaqueadoGrid(designState, 'cesto_cup')
      : null;
    const cestoShape = bCfg?.cestoShape ?? 'round';
    const cGeom = computeCestoGeometryCm({
      topDiamCm: cTopD,
      bottomDiamCm: cBotD,
      alturaCm: cHVert,
      shape: cestoShape,
      sides: cestoGrid && cestoShape !== 'round' ? cestoGrid.repeats : (bCfg?.cestoSides ?? 8),
      repeats: cestoGrid ? cestoGrid.repeats : (options.cestoRepeats ?? bCfg?.cestoRepeats ?? 8),
    });
    const cRep = cGeom.gomoCount;
    const cH = cGeom.slantHeightCm;
    const cTipRatio = getCestoPointTipRatio(bCfg);

    const topPerim = cGeom.topPerimCm;
    const botPerim = cGeom.botPerimCm;
    const gomoTopW = cGeom.gomoTopW;
    const gomoBotW = cGeom.gomoBotW;
    const colsPerRep = cestoGrid ? cestoGrid.tacosPorRep : Math.max(1, Math.round(gomoTopW / tacoCm));
    const rows = cestoGrid ? cestoGrid.tacosAltura : Math.max(1, Math.round(cH / tacoCm));

    const mapTrapPt = (gx: number, gy: number, u: number, v: number): [number, number] => {
      const wAtV = gomoBotW + (gomoTopW - gomoBotW) * v;
      const centerX = gx + gomoTopW * 0.5;
      return [centerX + (u - 0.5) * wAtV, gy + (1 - v) * cH];
    };

    const drawCestoGomo = (pdfTarget: jsPDF, gx: number, gy: number, tileIdx: number) => {
      for (let r = 0; r < rows; r += 1) {
        const v1 = 1 - r / rows;
        const v0 = 1 - (r + 1) / rows;
        for (let c = 0; c < colsPerRep; c += 1) {
          const u0 = c / colsPerRep;
          const u1 = (c + 1) / colsPerRep;
          const pTL = mapTrapPt(gx, gy, u0, v1);
          const pTR = mapTrapPt(gx, gy, u1, v1);
          const pBR = mapTrapPt(gx, gy, u1, v0);
          const pBL = mapTrapPt(gx, gy, u0, v0);

          let fillStyle: 'F' | 'FD' | 'S' = 'S';
          if (cestoGrid) {
            const totalCols = cestoGrid.repeats * cestoGrid.tacosPorRep;
            const colIdx = (tileIdx % cestoGrid.repeats) * cestoGrid.tacosPorRep + c;
            const hex = cestoGrid.cells[r * totalCols + colIdx];
            if (hex) {
              pdfTarget.setFillColor(...hexToRgb(hex));
              fillStyle = 'FD';
            } else if (cestoGrid.cutoutEmpty) {
              continue;
            }
          }
          pdfTarget.setDrawColor(148, 163, 184);
          pdfTarget.setLineWidth(0.014);
          pdfTarget.lines(
            [
              [pTR[0] - pTL[0], pTR[1] - pTL[1]],
              [pBR[0] - pTR[0], pBR[1] - pTR[1]],
              [pBL[0] - pBR[0], pBL[1] - pBR[1]],
              [pTL[0] - pBL[0], pTL[1] - pBL[1]],
            ],
            pTL[0],
            pTL[1],
            [1, 1],
            fillStyle,
            true
          );

          if (tacoSeamCm > 0 && cH / rows > tacoSeamCm * 2) {
            const insetFrac = Math.min(0.18, (tacoSeamCm * 0.5) / Math.max(1, gomoTopW / colsPerRep));
            const sTL = mapTrapPt(gx, gy, u0 + insetFrac, v1 - insetFrac * 0.6);
            const sTR = mapTrapPt(gx, gy, u1 - insetFrac, v1 - insetFrac * 0.6);
            const sBR = mapTrapPt(gx, gy, u1 - insetFrac, v0 + insetFrac * 0.6);
            const sBL = mapTrapPt(gx, gy, u0 + insetFrac, v0 + insetFrac * 0.6);
            setDash(pdfTarget, [0.12, 0.12]);
            pdfTarget.setDrawColor(...HEM_COLOR);
            pdfTarget.lines(
              [
                [sTR[0] - sTL[0], sTR[1] - sTL[1]],
                [sBR[0] - sTR[0], sBR[1] - sTR[1]],
                [sBL[0] - sBR[0], sBL[1] - sBR[1]],
                [sTL[0] - sBL[0], sTL[1] - sBL[1]],
              ],
              sTL[0],
              sTL[1],
              [1, 1],
              'S',
              true
            );
            setDash(pdfTarget, []);
          }

          const cellMid = mapTrapPt(gx, gy, (u0 + u1) * 0.5, (v0 + v1) * 0.5);
          if (gomoTopW / colsPerRep >= 1.3 && cH / rows >= 1.1) {
            pdfTarget.setFont('helvetica', 'bold');
            pdfTarget.setFontSize(6.5);
            pdfTarget.setTextColor(30, 41, 59);
            pdfTarget.text(`${c + 1}.${r + 1}`, cellMid[0], cellMid[1] + 0.12, { align: 'center' });
          }
        }
      }

      const tl = mapTrapPt(gx, gy, 0, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
      const tPeak = mapTrapPt(gx, gy, 0.5, 1);
      const tr = mapTrapPt(gx, gy, 1, cestoShape === 'pointed' ? 1 - cTipRatio : 1);
      const br = mapTrapPt(gx, gy, 1, 0);
      const bl = mapTrapPt(gx, gy, 0, 0);
      const outline = cestoShape === 'pointed' ? [tl, tPeak, tr, br, bl] : [tl, tr, br, bl];

      if (bainhaCm > 0) {
        setDash(pdfTarget, [0.24, 0.18]);
        pdfTarget.setDrawColor(...HEM_COLOR);
        pdfTarget.setLineWidth(0.04);
        for (let i = 0; i < outline.length; i += 1) {
          const a = outline[i];
          const b = outline[(i + 1) % outline.length];
          pdfTarget.line(a[0], a[1], b[0], b[1]);
        }
        setDash(pdfTarget, []);

        pdfTarget.setDrawColor(...CUT_COLOR);
        pdfTarget.setLineWidth(0.07);
        const cutOutline = offsetPolygonOutward(outline, bainhaCm);
        for (let i = 0; i < cutOutline.length; i += 1) {
          const a = cutOutline[i];
          const b = cutOutline[(i + 1) % cutOutline.length];
          pdfTarget.line(a[0], a[1], b[0], b[1]);
        }
      } else {
        pdfTarget.setDrawColor(...CUT_COLOR);
        pdfTarget.setLineWidth(0.07);
        for (let i = 0; i < outline.length; i += 1) {
          const a = outline[i];
          const b = outline[(i + 1) % outline.length];
          pdfTarget.line(a[0], a[1], b[0], b[1]);
        }
      }
    };

    // Pagina Cesto A: Gomo Unitario 1:1 + Fundo do Cesto
    const cBotR = cBotD / 2;
    const pC1W = Math.max(28, gomoTopW + cBotD + bainhaCm * 4 + mCm * 2 + 7);
    const pC1H = Math.max(28, Math.max(cH, cBotD) + bainhaCm * 2 + mCm * 2 + 6);
    const pdfC1 = ensureDocPage(pC1W, pC1H);

    pdfC1.setFont('helvetica', 'bold');
    pdfC1.setFontSize(9.5);
    pdfC1.setTextColor(15, 23, 42);
    pdfC1.text(
      `MOLDE TAQUEADO 1:1 — GOMO UNITÁRIO DO CESTO (${colsPerRep}×${rows} tacos) | TACO SOLICITADO: ${fmtCm(tacoCm)} | BAINHA: ${fmtCm(bainhaCm)}`,
      mCm,
      1.2
    );

    const cgX = mCm + bainhaCm;
    const cgY = mCm + bainhaCm + 0.9;
    drawCestoGomo(pdfC1, cgX, cgY, 0);
    drawRulerH(pdfC1, cgX, cgX + gomoTopW, cgY + cH + bainhaCm + 1.1, `Topo ${fmtCm(gomoTopW)} / Base ${fmtCm(gomoBotW)} · Alt ${fmtCm(cH)}`, RULER_UTIL_RGB);

    // Fundo do Cesto ao lado (Redondo ou Quadrado/Poligonal conforme formato)
    const fCx = cgX + gomoTopW + bainhaCm * 2 + 4.0 + cBotR + bainhaCm;
    const fCy = cgY + cBotR;
    drawBottomPiecePdf({
      doc: pdfC1,
      cx: fCx,
      cy: fCy,
      isRound: cestoShape === 'round',
      sides: cRep,
      sideWidthCm: gomoBotW,
      roundRadiusCm: cBotR,
      tacoCm,
      bainhaCm,
      labelPrefix: 'Fundo do Cesto',
    });

    // Pagina Cesto B: Faixa Completa dos cRep Gomos (1:1 c/ Bainha)
    const pC2W = Math.max(30, topPerim + bainhaCm * 2 + mCm * 2 + 4);
    const pC2H = Math.max(26, cH + bainhaCm * 2 + mCm * 2 + 6);
    const pdfC2 = ensureDocPage(pC2W, pC2H);

    pdfC2.setFont('helvetica', 'bold');
    pdfC2.setFontSize(9.5);
    pdfC2.setTextColor(15, 23, 42);
    pdfC2.text(
      `MOLDE TAQUEADO 1:1 — FAIXA COMPLETA DO CESTO (${cRep} gomos × ${colsPerRep}×${rows} tacos) | TACO: ${fmtCm(tacoCm)} | BAINHA: ${fmtCm(bainhaCm)}`,
      mCm,
      1.2
    );

    const sx = mCm + bainhaCm;
    const sy = mCm + bainhaCm + 0.9;
    for (let s = 0; s < cRep; s += 1) {
      drawCestoGomo(pdfC2, sx + s * gomoTopW, sy, s);
    }
    drawRulerH(pdfC2, sx, sx + topPerim, sy + cH + bainhaCm + 1.1, `Perímetro Boca ${fmtCm(topPerim)} / Base ${fmtCm(botPerim)}`, RULER_UTIL_RGB);
  }

  return (doc ?? ensureDocPage(21, 29.7)).output('blob');
}
