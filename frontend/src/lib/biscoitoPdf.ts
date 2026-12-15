import { jsPDF } from 'jspdf';
import type { GaiolaPratoState } from '../types';
import { renderGaiolaPratoSurface, strokeToPolylines } from './gaiolaPratoEngine';
import { drawPdfWatermark } from './pdfDrawHelpers';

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
  const pCm = Math.max(1, options.perimetroBiscoitoCm);
  const tacoCm = Math.max(1, options.tacoCm || 5);
  const bainhaCm = Math.max(0, options.bainhaCm ?? 1);
  const bordaCm = (dExtCm - dBocaCm) / 2;
  const designState = options.designState ?? null;
  const biscoitoRepeats = Math.max(2, designState?.biscoitoConfig?.biscoitoRepeats ?? 8);

  const mCm = 2.2;
  const rExtCm = dExtCm / 2;
  const rBocaCm = dBocaCm / 2;
  const rCutExtCm = rExtCm + bainhaCm;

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

  const hasTopDraw = Boolean(
    designState &&
      (designState.pratoStrokes.length > 0 ||
        designState.pratoFills.length > 0 ||
        (designState.biscoitoConfig?.biscoitoTopBaseColor &&
          designState.biscoitoConfig.biscoitoTopBaseColor !== '#1e293b'))
  );
  if (designState && hasTopDraw) {
    if (!designState.vectorOnly) {
      const topImg = document.createElement('canvas');
      renderGaiolaPratoSurface(topImg, 'prato', designState, 900, { transparentOutside: true, omitGridHelpers: true });
      const drawR = rExtCm / 0.94;
      doc.addImage(topImg.toDataURL('image/png'), 'PNG', c1x - drawR, c1y - drawR, drawR * 2, drawR * 2);
    }
    for (const stroke of designState.pratoStrokes) {
      doc.setDrawColor(designState.vectorOnly ? '#000000' : stroke.color || '#111827');
      doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
      for (const poly of strokeToPolylines(stroke, 'prato', designState.sides)) {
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

  // Contorno Molde Util (tracejado se houver bainha) + Corte Externo c/ Bainha
  if (bainhaCm > 0) {
    setDash(doc, [0.25, 0.18]);
    doc.setLineWidth(0.045);
    doc.setDrawColor(...HEM_COLOR);
    doc.circle(c1x, c1y, rExtCm, 'S');
    doc.circle(c1x, c1y, rBocaCm, 'S');
    setDash(doc, []);

    doc.setLineWidth(0.07);
    doc.setDrawColor(...CUT_COLOR);
    doc.circle(c1x, c1y, rCutExtCm, 'S');
    if (rBocaCm > bainhaCm + 0.5) {
      doc.circle(c1x, c1y, rBocaCm - bainhaCm, 'S');
    }
  } else {
    doc.setLineWidth(0.07);
    doc.setDrawColor(...CUT_COLOR);
    doc.circle(c1x, c1y, rExtCm, 'S');
    doc.circle(c1x, c1y, rBocaCm, 'S');
  }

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

  if (designState && hasTopDraw && !designState.vectorOnly) {
    const fundoImg = document.createElement('canvas');
    renderGaiolaPratoSurface(fundoImg, 'prato', designState, 900, { transparentOutside: true, omitGridHelpers: true });
    const drawR = rExtCm / 0.94;
    doc.addImage(fundoImg.toDataURL('image/png'), 'PNG', c2x - drawR, c2y - drawR, drawR * 2, drawR * 2);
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
    setDash(doc, [0.25, 0.18]);
    doc.setLineWidth(0.045);
    doc.setDrawColor(...HEM_COLOR);
    doc.circle(c2x, c2y, rExtCm, 'S');
    setDash(doc, []);

    doc.setLineWidth(0.07);
    doc.setDrawColor(...CUT_COLOR);
    doc.circle(c2x, c2y, rCutExtCm, 'S');
  } else {
    doc.setLineWidth(0.07);
    doc.setDrawColor(34, 197, 94);
    doc.circle(c2x, c2y, rExtCm, 'S');
  }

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
  const p3W = Math.max(30, pCm + bainhaCm * 2 + mCm * 2 + 4);
  const p3H = Math.max(18, hCm + bainhaCm * 2 + mCm * 2 + 5.5);
  doc.addPage([p3W, p3H], p3W > p3H ? 'l' : 'p');

  const r3x = mCm + bainhaCm;
  const r3y = mCm + bainhaCm + 0.8;
  const tileW = pCm / biscoitoRepeats;

  const hasSideDraw = Boolean(
    designState &&
      (designState.sideStrokes.length > 0 ||
        designState.sideFills.length > 0 ||
        (designState.biscoitoConfig && designState.biscoitoConfig.biscoitoBaseColor !== '#1e293b'))
  );

  if (designState && hasSideDraw) {
    const tileImg = !designState.vectorOnly ? document.createElement('canvas') : null;
    if (tileImg) {
      renderGaiolaPratoSurface(tileImg, 'gaiola_side', designState, 600, { omitGridHelpers: true });
    }
    for (let s = 0; s < biscoitoRepeats; s += 1) {
      const tx = r3x + s * tileW;
      if (tileImg) {
        doc.addImage(tileImg.toDataURL('image/png'), 'PNG', tx, r3y, tileW, hCm);
      }
      for (const stroke of designState.sideStrokes) {
        doc.setDrawColor(designState.vectorOnly ? '#000000' : stroke.color || '#111827');
        doc.setLineWidth(Math.max(0.025, stroke.width * 0.015));
        for (const poly of strokeToPolylines(stroke, 'gaiola_side', designState.sides)) {
          for (let i = 1; i < poly.length; i += 1) {
            doc.line(
              tx + poly[i - 1][0] * tileW,
              r3y + (1 - poly[i - 1][1]) * hCm,
              tx + poly[i][0] * tileW,
              r3y + (1 - poly[i][1]) * hCm
            );
          }
        }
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
    const cH = Math.max(8, options.cestoAlturaCm ?? 38);
    const cRep = Math.max(2, options.cestoRepeats ?? 8);
    const topPerim = Math.PI * cTopD;
    const botPerim = Math.PI * cBotD;
    const gomoTopW = topPerim / cRep;
    const gomoBotW = botPerim / cRep;
    const cestoTotalStripW = topPerim;

    const mapTrapPt = (gx: number, gy: number, u: number, v: number): [number, number] => {
      // v = 0 na base (fundo), v = 1 no topo (boca superior)
      const wAtV = gomoBotW + (gomoTopW - gomoBotW) * v;
      const centerX = gx + gomoTopW * 0.5;
      return [centerX + (u - 0.5) * wAtV, gy + (1 - v) * cH];
    };

    // Página 4: Molde Unitário (1 parte da Lateral do Biscoito + 1 gomo do Cesto c/ Bainha)
    const unitMaxH = Math.max(hCm, cH);
    const p4W = Math.max(24, tileW + gomoTopW + bainhaCm * 4 + mCm * 2 + 8);
    const p4H = Math.max(29.7, unitMaxH + bainhaCm * 2 + mCm * 2 + 7);
    doc.addPage([p4W, p4H], p4W > p4H ? 'l' : 'p');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `MOLDES UNITÁRIOS (1 REPETIÇÃO) — LATERAL DO BISCOITO (${fmtCm(tileW)}) & GOMO DO CESTO (${fmtCm(gomoTopW)}→${fmtCm(gomoBotW)}) | BAINHA ${fmtCm(bainhaCm)}`,
      mCm,
      1.3
    );

    // 4A. Unidade Lateral do Biscoito
    const u1x = mCm + bainhaCm;
    const u1y = 2.8 + bainhaCm;
    if (designState && hasSideDraw) {
      if (!designState.vectorOnly) {
        const uImg = document.createElement('canvas');
        renderGaiolaPratoSurface(uImg, 'gaiola_side', designState, 600, { omitGridHelpers: true });
        doc.addImage(uImg.toDataURL('image/png'), 'PNG', u1x, u1y, tileW, hCm);
      }
      for (const stroke of designState.sideStrokes) {
        doc.setDrawColor(designState.vectorOnly ? '#000000' : stroke.color || '#111827');
        doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
        for (const poly of strokeToPolylines(stroke, 'gaiola_side', designState.sides)) {
          for (let i = 1; i < poly.length; i += 1) {
            doc.line(
              u1x + poly[i - 1][0] * tileW,
              u1y + (1 - poly[i - 1][1]) * hCm,
              u1x + poly[i][0] * tileW,
              u1y + (1 - poly[i][1]) * hCm
            );
          }
        }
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

    // 4B. Unidade Gomo do Cesto de Golfier (Trapezio c/ Bainha)
    const u2x = u1x + tileW + bainhaCm * 2 + 5.0;
    const u2y = 2.8 + bainhaCm;
    const tl = mapTrapPt(u2x, u2y, 0, 1);
    const tr = mapTrapPt(u2x, u2y, 1, 1);
    const br = mapTrapPt(u2x, u2y, 1, 0);
    const bl = mapTrapPt(u2x, u2y, 0, 0);

    const cestoStrokes = designState?.biscoitoConfig?.cestoStrokes ?? [];
    for (const stroke of cestoStrokes) {
      doc.setDrawColor(designState?.vectorOnly ? '#000000' : stroke.color || '#111827');
      doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
      for (const poly of strokeToPolylines(stroke, 'cesto_cup', designState?.sides ?? 8)) {
        for (let i = 1; i < poly.length; i += 1) {
          const pA = mapTrapPt(u2x, u2y, poly[i - 1][0], poly[i - 1][1]);
          const pB = mapTrapPt(u2x, u2y, poly[i][0], poly[i][1]);
          doc.line(pA[0], pA[1], pB[0], pB[1]);
        }
      }
    }

    if (bainhaCm > 0) {
      setDash(doc, [0.25, 0.18]);
      doc.setDrawColor(...HEM_COLOR);
      doc.setLineWidth(0.04);
      doc.line(tl[0], tl[1], tr[0], tr[1]);
      doc.line(tr[0], tr[1], br[0], br[1]);
      doc.line(br[0], br[1], bl[0], bl[1]);
      doc.line(bl[0], bl[1], tl[0], tl[1]);
      setDash(doc, []);

      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      const cutPoly: Array<[number, number]> = [
        [tl[0] - bainhaCm, tl[1] - bainhaCm],
        [tr[0] + bainhaCm, tr[1] - bainhaCm],
        [br[0] + bainhaCm, br[1] + bainhaCm],
        [bl[0] - bainhaCm, bl[1] + bainhaCm],
      ];
      for (let i = 0; i < 4; i += 1) {
        const a = cutPoly[i];
        const b = cutPoly[(i + 1) % 4];
        doc.line(a[0], a[1], b[0], b[1]);
      }
    } else {
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.07);
      doc.line(tl[0], tl[1], tr[0], tr[1]);
      doc.line(tr[0], tr[1], br[0], br[1]);
      doc.line(br[0], br[1], bl[0], bl[1]);
      doc.line(bl[0], bl[1], tl[0], tl[1]);
    }
    drawRulerH(doc, tl[0], tr[0], u2y + cH + bainhaCm + 1.1, `${fmtCm(gomoTopW)} topo / ${fmtCm(gomoBotW)} base`, RULER_UTIL_RGB);
    if (bainhaCm > 0) {
      drawRulerH(doc, tl[0] - bainhaCm, tr[0] + bainhaCm, u2y + cH + bainhaCm + 2.3, `Alt: ${fmtCm(cH)} + Bainha ${fmtCm(bainhaCm)}`, RULER_CUT_RGB);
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
      `PLOTTER 1:1 — PARTE 4: CESTO DE GOLFIER COPO (${cRep} gomos + Fundo Ø ${cBotD.toFixed(1)}cm) | BAINHA: ${bainhaCm} CM`,
      mCm,
      1.2
    );

    const cxStrip = mCm + bainhaCm;
    const cyStrip = mCm + bainhaCm + 0.8;

    for (let s = 0; s < cRep; s += 1) {
      const gx = cxStrip + s * gomoTopW;
      const gtl = mapTrapPt(gx, cyStrip, 0, 1);
      const gtr = mapTrapPt(gx, cyStrip, 1, 1);
      const gbr = mapTrapPt(gx, cyStrip, 1, 0);
      const gbl = mapTrapPt(gx, cyStrip, 0, 0);

      for (const stroke of cestoStrokes) {
        doc.setDrawColor(designState?.vectorOnly ? '#000000' : stroke.color || '#111827');
        doc.setLineWidth(Math.max(0.025, stroke.width * 0.015));
        for (const poly of strokeToPolylines(stroke, 'cesto_cup', designState?.sides ?? 8)) {
          for (let i = 1; i < poly.length; i += 1) {
            const pA = mapTrapPt(gx, cyStrip, poly[i - 1][0], poly[i - 1][1]);
            const pB = mapTrapPt(gx, cyStrip, poly[i][0], poly[i][1]);
            doc.line(pA[0], pA[1], pB[0], pB[1]);
          }
        }
      }

      doc.setDrawColor(...HEM_COLOR);
      doc.setLineWidth(0.035);
      setDash(doc, [0.22, 0.16]);
      doc.line(gtl[0], gtl[1], gtr[0], gtr[1]);
      doc.line(gtr[0], gtr[1], gbr[0], gbr[1]);
      doc.line(gbr[0], gbr[1], gbl[0], gbl[1]);
      doc.line(gbl[0], gbl[1], gtl[0], gtl[1]);
      setDash(doc, []);

      if (bainhaCm > 0) {
        doc.setDrawColor(...CUT_COLOR);
        doc.setLineWidth(0.06);
        doc.line(gtl[0], gtl[1] - bainhaCm, gtr[0], gtr[1] - bainhaCm);
        doc.line(gbl[0], gbl[1] + bainhaCm, gbr[0], gbr[1] + bainhaCm);
        if (s === 0) doc.line(gtl[0] - bainhaCm, gtl[1] - bainhaCm, gbl[0] - bainhaCm, gbl[1] + bainhaCm);
        if (s === cRep - 1) doc.line(gtr[0] + bainhaCm, gtr[1] - bainhaCm, gbr[0] + bainhaCm, gbr[1] + bainhaCm);
      }
    }

    drawRulerH(doc, cxStrip, cxStrip + cestoTotalStripW, cyStrip + cH + bainhaCm + 1.1, `${fmtCm(topPerim)} boca / ${fmtCm(botPerim)} base`, RULER_UTIL_RGB);

    // Fundo Redondo do Cesto ao lado
    const fundCx = cxStrip + cestoTotalStripW + bainhaCm * 2 + 3.5 + cBotR + bainhaCm;
    const fundCy = cyStrip + cBotR;
    if (bainhaCm > 0) {
      setDash(doc, [0.25, 0.18]);
      doc.setDrawColor(...HEM_COLOR);
      doc.setLineWidth(0.04);
      doc.circle(fundCx, fundCy, cBotR, 'S');
      setDash(doc, []);
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.065);
      doc.circle(fundCx, fundCy, cBotR + bainhaCm, 'S');
    } else {
      doc.setDrawColor(...CUT_COLOR);
      doc.setLineWidth(0.065);
      doc.circle(fundCx, fundCy, cBotR, 'S');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`Fundo do Cesto Ø ${fmtCm(cBotD)} (+ Bainha ${fmtCm(bainhaCm)})`, fundCx, fundCy + cBotR + bainhaCm + 1.1, { align: 'center' });
  }

  return doc.output('blob');
}
