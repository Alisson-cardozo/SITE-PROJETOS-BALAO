import { jsPDF } from 'jspdf';
import type { GaiolaPratoState } from '../types';
import {
  getOrCreateTaqueadoGrid,
  isTaqueadoActiveForSurface,
  renderTaqueadoSurfaceToCanvas,
  summarizeTaqueadoColors,
} from './biscoitoTaqueadoEngine';
import {
  getEffectiveInnerRatio,
  polygonVerticesNormalized,
  renderGaiolaPratoSurface,
  strokeToPolylines,
} from './gaiolaPratoEngine';

function renderSurfaceForPdf(
  canvas: HTMLCanvasElement,
  surface: 'prato' | 'gaiola_side' | 'gaiola_hat',
  state: GaiolaPratoState,
  sizePx: number,
  options: { omitGridHelpers?: boolean; transparentOutside?: boolean; showNumbers?: boolean } = {}
) {
  if (isTaqueadoActiveForSurface(state, surface)) {
    const grid = getOrCreateTaqueadoGrid(state, surface);
    const patchedState: GaiolaPratoState =
      options.showNumbers && state.taqueadoConfig
        ? {
            ...state,
            taqueadoConfig: {
              ...state.taqueadoConfig,
              ...(surface === 'prato' ? { pratoTaqueado: { ...grid, showNumbers: true } } : {}),
              ...(surface === 'gaiola_side' ? { sideTaqueado: { ...grid, showNumbers: true } } : {}),
              ...(surface === 'gaiola_hat' ? { hatTaqueado: { ...grid, showNumbers: true } } : {}),
            },
          }
        : state;
    const isPolar = surface === 'prato' || surface === 'gaiola_hat';
    renderTaqueadoSurfaceToCanvas(canvas, surface, patchedState, sizePx, isPolar ? sizePx : Math.round(sizePx * 0.55), {
      omitGridHelpers: options.omitGridHelpers ?? false,
      transparentOutside: options.transparentOutside ?? Boolean(grid.cutoutEmpty),
    });
    return;
  }
  renderGaiolaPratoSurface(canvas, surface, state, sizePx, options);
}

function hexToRgbPdf(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return [30, 41, 59];
  return [
    parseInt(cleaned.slice(0, 2), 16) || 0,
    parseInt(cleaned.slice(2, 4), 16) || 0,
    parseInt(cleaned.slice(4, 6), 16) || 0,
  ];
}

const MARGIN_CM = 1.6;
const CUT_COLOR: [number, number, number] = [19, 40, 63];
const HEM_COLOR: [number, number, number] = [120, 130, 145];
const RULER_UTIL_RGB: [number, number, number] = [61, 122, 77];
const RULER_CUT_RGB: [number, number, number] = [30, 64, 175];

function fmtCm(val: number): string {
  return `${val.toFixed(1).replace('.', ',')} cm`;
}

function drawPolygonOutlinePdf(
  doc: jsPDF,
  verts: Array<[number, number]>,
  rgb: [number, number, number] = CUT_COLOR,
  lineWidth = 0.045,
  dashed = false
) {
  if (verts.length < 3) return;
  doc.setDrawColor(...rgb);
  doc.setLineWidth(lineWidth);
  if (dashed) {
    (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.([0.25, 0.18], 0);
  }
  for (let i = 0; i < verts.length; i += 1) {
    const [x0, y0] = verts[i];
    const [x1, y1] = verts[(i + 1) % verts.length];
    doc.line(x0, y0, x1, y1);
  }
  if (dashed) {
    (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.([], 0);
  }
}

function drawCircleWithDash(
  doc: jsPDF,
  cx: number,
  cy: number,
  r: number,
  rgb: [number, number, number],
  lineWidth: number,
  dashed = false
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(lineWidth);
  if (dashed) {
    (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.([0.25, 0.18], 0);
  }
  doc.circle(cx, cy, r, 'S');
  if (dashed) {
    (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.([], 0);
  }
}

function drawRectWithDash(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  rgb: [number, number, number],
  lineWidth: number,
  dashed = false
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(lineWidth);
  if (dashed) {
    (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.([0.25, 0.18], 0);
  }
  doc.rect(x, y, w, h, 'S');
  if (dashed) {
    (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.([], 0);
  }
}

function drawRulerHorizontalCm(
  doc: jsPDF,
  x0: number,
  x1: number,
  y: number,
  label: string,
  rgb: [number, number, number],
  refYTop?: number
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.02);
  if (refYTop != null) {
    doc.line(x0, refYTop, x0, y + 0.25);
    doc.line(x1, refYTop, x1, y + 0.25);
  }
  doc.line(x0, y, x1, y);
  doc.line(x0, y - 0.25, x0, y + 0.25);
  doc.line(x1, y - 0.25, x1, y + 0.25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...rgb);
  doc.text(label, (x0 + x1) * 0.5, y - 0.16, { align: 'center' });
}

function drawRulerVerticalCm(
  doc: jsPDF,
  x: number,
  y0: number,
  y1: number,
  label: string,
  rgb: [number, number, number]
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.02);
  doc.line(x, y0, x, y1);
  doc.line(x - 0.25, y0, x + 0.25, y0);
  doc.line(x - 0.25, y1, x + 0.25, y1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...rgb);
  doc.text(label, x + 0.3, (y0 + y1) * 0.5 + 0.1);
}

export function buildGaiolaPratoPdf(state: GaiolaPratoState, nome: string): Blob {
  const safeName = (nome || (state.tipo === 'gaiola' ? 'Gaiola' : 'Prato')).trim();
  const nSides = state.sides >= 24 ? 32 : Math.max(3, state.sides);
  const effectiveSides = state.sides >= 24 ? 12 : nSides;
  const bainhaCm = Math.max(0, state.bainhaCm ?? 1.0);

  const doc = new jsPDF({ unit: 'cm', format: 'a4', orientation: 'portrait', compress: true });
  doc.setProperties({ title: `${safeName} (${state.tipo === 'gaiola' ? 'Gaiola' : 'Prato'})` });

  const pageW = 21.0;
  const contentW = pageW - MARGIN_CM * 2;
  let y = MARGIN_CM;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    state.tipo === 'gaiola' ? 'GAIOLA — MOLDE ESCALA REAL 1:1 C/ BAINHA' : 'PRATO — MOLDE ESCALA REAL 1:1 C/ BAINHA',
    MARGIN_CM,
    y + 0.32
  );
  doc.setFont('helvetica', 'normal');
  doc.text(new Date().toLocaleDateString('pt-BR'), pageW - MARGIN_CM, y + 0.32, { align: 'right' });
  y += 0.65;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(safeName, contentW) as string[];
  doc.text(titleLines, MARGIN_CM, y + 0.6);
  y += Math.max(1, titleLines.length) * 0.72 + 0.35;

  const formatLabel = state.sides >= 24 ? 'Redondo (Circular)' : `${state.sides} lados`;
  const cards: Array<[string, string]> =
    state.tipo === 'prato'
      ? [
          ['FORMATO', formatLabel],
          ['DIÂMETRO ÚTIL', fmtCm(state.pratoDiametroCm)],
          ['BORDA / ANEL', `${Math.round(state.pratoBordaRatio * 100)}% (${fmtCm((state.pratoDiametroCm / 2) * state.pratoBordaRatio)})`],
          ['BAINHA DE CORTE', `${fmtCm(bainhaCm)} (Corte total ${fmtCm(state.pratoDiametroCm + bainhaCm * 2)})`],
        ]
      : [
          ['FORMATO', `${formatLabel} (${effectiveSides} partes iguais)`],
          ['LARGURA DA GAIOLA', fmtCm(state.gaiolaLarguraCm)],
          ['LADO ÚTIL (L × A)', `${fmtCm(state.gaiolaLarguraCm * Math.sin(Math.PI / effectiveSides))} × ${fmtCm(state.gaiolaAlturaCm)}`],
          ['CHAPÉU & BAINHA', `Alt. ${fmtCm(state.chapeuAlturaCm)} · Bainha ${fmtCm(bainhaCm)}`],
        ];

  const gap = 0.3;
  const cardW = (contentW - gap) / 2;
  const cardH = 1.5;
  cards.forEach(([label, val], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bx = MARGIN_CM + col * (cardW + gap);
    const by = y + row * (cardH + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.03);
    doc.roundedRect(bx, by, cardW, cardH, 0.15, 0.15, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label, bx + 0.35, by + 0.5);
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(val, bx + 0.35, by + 1.12);
  });
  y += Math.ceil(cards.length / 2) * (cardH + gap) + 0.4;

  // Ficha visual na capa
  const previewCanvas = document.createElement('canvas');
  if (state.tipo === 'prato') {
    renderSurfaceForPdf(previewCanvas, 'prato', state, 720, { transparentOutside: true, omitGridHelpers: false });
    const imgSize = Math.min(contentW, 13.0);
    const ix = MARGIN_CM + (contentW - imgSize) / 2;
    doc.addImage(previewCanvas.toDataURL('image/png'), 'PNG', ix, y, imgSize, imgSize);
    y += imgSize + 0.45;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Pág. 2: Prato Completo 1:1 c/ Bainha (${fmtCm(bainhaCm)}) · Pág. 3: Molde do Leque/Setor (1/${effectiveSides}) c/ Bainha.`,
      MARGIN_CM,
      y
    );
  } else {
    const sideCanvas = document.createElement('canvas');
    const hatCanvas = document.createElement('canvas');
    renderSurfaceForPdf(sideCanvas, 'gaiola_side', state, 600);
    renderSurfaceForPdf(hatCanvas, 'gaiola_hat', state, 600);
    const boxSize = Math.min((contentW - 0.8) / 2, 8.6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(`Lado da Gaiola (1 de ${effectiveSides} partes)`, MARGIN_CM, y + 0.3);
    doc.text('Chapéu da 1ª Gaiola (Círculo)', MARGIN_CM + boxSize + 0.8, y + 0.3);
    y += 0.5;
    doc.addImage(sideCanvas.toDataURL('image/png'), 'PNG', MARGIN_CM, y, boxSize, boxSize);
    doc.addImage(hatCanvas.toDataURL('image/png'), 'PNG', MARGIN_CM + boxSize + 0.8, y, boxSize, boxSize);
    y += boxSize + 0.55;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Pág. 2: Lado unitário 1:1 c/ bainha (${fmtCm(bainhaCm)}) · Pág. 3: Faixa completa (${effectiveSides} lados) · Pág. 4: Chapéu 1:1 c/ bainha.`,
      MARGIN_CM,
      y,
      { maxWidth: contentW }
    );
  }

  // Paginas em escala real 1:1
  if (state.tipo === 'prato') {
    const dCm = Math.max(5, state.pratoDiametroCm);
    const rCm = dCm / 2;
    const innerRCm = rCm * getEffectiveInnerRatio(state);
    const outerCutR = state.sides >= 24 ? rCm + bainhaCm : rCm + bainhaCm / Math.cos(Math.PI / Math.max(3, state.sides));
    const pw = Math.max(22, outerCutR * 2 + MARGIN_CM * 2 + 4);
    const ph = Math.max(29.7, outerCutR * 2 + MARGIN_CM * 2 + 7);
    doc.addPage([pw, ph], pw > ph ? 'l' : 'p');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`${safeName} — Prato Completo 1:1 (${fmtCm(dCm)} · Bainha ${fmtCm(bainhaCm)})`, MARGIN_CM, MARGIN_CM + 0.4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Linha tracejada/interna: Molde útil | Linha externa azul-marinho: Corte total com bainha. Imprimir em 100%.', MARGIN_CM, MARGIN_CM + 0.9);

    const cx = pw / 2;
    const cy = MARGIN_CM + 1.8 + outerCutR;
    if (!state.vectorOnly) {
      const pratoImg = document.createElement('canvas');
      renderSurfaceForPdf(pratoImg, 'prato', state, 900, { transparentOutside: true, omitGridHelpers: true });
      const drawR = rCm / 0.94;
      doc.addImage(pratoImg.toDataURL('image/png'), 'PNG', cx - drawR, cy - drawR, drawR * 2, drawR * 2);
    }

    if (state.sides >= 24) {
      drawCircleWithDash(doc, cx, cy, rCm, HEM_COLOR, 0.03, true);
      drawCircleWithDash(doc, cx, cy, innerRCm, CUT_COLOR, 0.03, false);
      if (bainhaCm > 0) {
        drawCircleWithDash(doc, cx, cy, outerCutR, CUT_COLOR, 0.06, false);
      }
    } else {
      drawPolygonOutlinePdf(
        doc,
        polygonVerticesNormalized(state.sides, rCm).map(([px, py]) => [cx + px, cy + py]),
        HEM_COLOR,
        0.03,
        bainhaCm > 0
      );
      drawPolygonOutlinePdf(
        doc,
        polygonVerticesNormalized(state.sides, innerRCm).map(([px, py]) => [cx + px, cy + py]),
        CUT_COLOR,
        0.03
      );
      if (bainhaCm > 0) {
        drawPolygonOutlinePdf(
          doc,
          polygonVerticesNormalized(state.sides, outerCutR).map(([px, py]) => [cx + px, cy + py]),
          CUT_COLOR,
          0.06
        );
      }
    }

    for (const stroke of state.pratoStrokes) {
      doc.setDrawColor(state.vectorOnly ? '#000000' : stroke.color || '#111827');
      doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
      for (const poly of strokeToPolylines(stroke, 'prato', state.sides)) {
        for (let i = 1; i < poly.length; i += 1) {
          doc.line(
            cx + poly[i - 1][0] * rCm,
            cy + poly[i - 1][1] * rCm,
            cx + poly[i][0] * rCm,
            cy + poly[i][1] * rCm
          );
        }
      }
    }

    // Reguas de medida na base do Prato
    const baseRuleY = cy + outerCutR + 1.4;
    drawRulerHorizontalCm(doc, cx - rCm, cx + rCm, baseRuleY, `${fmtCm(dCm)} (Molde útil)`, RULER_UTIL_RGB, cy);
    if (bainhaCm > 0) {
      drawRulerHorizontalCm(
        doc,
        cx - outerCutR,
        cx + outerCutR,
        baseRuleY + 1.4,
        `${fmtCm(outerCutR * 2)} (Corte total c/ bainha)`,
        RULER_CUT_RGB,
        cy
      );
    }

    // Pág 3: Molde de 1 Setor / Leque do Prato (1/N) em Escala Real 1:1 com Bainha
    const halfAngle = Math.PI / effectiveSides;
    const secW = Math.sin(halfAngle) * rCm * 2;
    const secH = rCm;
    const p3w = Math.max(21, secW + bainhaCm * 2 + MARGIN_CM * 2 + 5);
    const p3h = Math.max(29.7, secH + bainhaCm * 2 + MARGIN_CM * 2 + 6);
    doc.addPage([p3w, p3h], p3w > p3h ? 'l' : 'p');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${safeName} — Leque do Prato (1/${effectiveSides}) 1:1 c/ Bainha (${fmtCm(bainhaCm)})`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    const scx = p3w / 2;
    const scy = MARGIN_CM + 2.0 + rCm + bainhaCm;
    const pLeftX = scx + Math.sin(-halfAngle) * rCm;
    const pLeftY = scy - Math.cos(-halfAngle) * rCm;
    const pRightX = scx + Math.sin(halfAngle) * rCm;
    const pRightY = scy - Math.cos(halfAngle) * rCm;

    // Contorno util do setor
    drawPolygonOutlinePdf(
      doc,
      [
        [scx, scy],
        [pLeftX, pLeftY],
        [pRightX, pRightY],
      ],
      HEM_COLOR,
      0.035,
      bainhaCm > 0
    );
    // Anel interno no setor
    const iLeftX = scx + Math.sin(-halfAngle) * innerRCm;
    const iLeftY = scy - Math.cos(-halfAngle) * innerRCm;
    const iRightX = scx + Math.sin(halfAngle) * innerRCm;
    const iRightY = scy - Math.cos(halfAngle) * innerRCm;
    doc.setDrawColor(...CUT_COLOR);
    doc.setLineWidth(0.03);
    doc.line(iLeftX, iLeftY, iRightX, iRightY);

    // Borda externa com bainha no setor (margem de colagem na esquerda e borda externa)
    if (bainhaCm > 0) {
      const cutLeftX = scx + Math.sin(-halfAngle) * (rCm + bainhaCm) - bainhaCm;
      const cutLeftY = scy - Math.cos(-halfAngle) * (rCm + bainhaCm);
      const cutRightX = scx + Math.sin(halfAngle) * (rCm + bainhaCm);
      const cutRightY = scy - Math.cos(halfAngle) * (rCm + bainhaCm);
      drawPolygonOutlinePdf(
        doc,
        [
          [scx - bainhaCm, scy + bainhaCm * 0.5],
          [cutLeftX, cutLeftY],
          [cutRightX, cutRightY],
          [scx, scy],
        ],
        CUT_COLOR,
        0.06
      );
    }

    drawRulerHorizontalCm(doc, pLeftX, pRightX, scy + 1.5, `${fmtCm(secW)} (Abertura útil)`, RULER_UTIL_RGB);
    if (bainhaCm > 0) {
      drawRulerHorizontalCm(
        doc,
        pLeftX - bainhaCm,
        pRightX,
        scy + 2.9,
        `${fmtCm(secW + bainhaCm)} (Corte c/ bainha)`,
        RULER_CUT_RGB
      );
    }
  } else {
    // GAIOLA: Pag 2 (1 Lado com Bainha), Pag 3 (Faixa Completa com Bainha), Pag 4 (Chapeu com Bainha)
    const dCm = Math.max(10, state.gaiolaLarguraCm);
    const faceW = dCm * Math.sin(Math.PI / effectiveSides);
    const faceH = Math.max(10, state.gaiolaAlturaCm);
    const p2w = Math.max(22, faceW + bainhaCm * 2 + MARGIN_CM * 2 + 5);
    const p2h = Math.max(29.7, faceH + bainhaCm * 2 + MARGIN_CM * 2 + 6);
    doc.addPage([p2w, p2h], p2w > p2h ? 'l' : 'p');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${safeName} — 1 Face da Gaiola 1:1 (${fmtCm(faceW)} × ${fmtCm(faceH)} · Cortar ${effectiveSides} partes · Bainha ${fmtCm(bainhaCm)})`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    const fx = (p2w - faceW) / 2;
    const fy = MARGIN_CM + 1.8 + bainhaCm;
    if (!state.vectorOnly) {
      const sideImg = document.createElement('canvas');
      if (isTaqueadoActiveForSurface(state, 'gaiola_side')) {
        renderTaqueadoSurfaceToCanvas(sideImg, 'gaiola_side', state, 640, 480, {
          omitGridHelpers: false,
          tileIndex: 0,
        });
      } else {
        renderGaiolaPratoSurface(sideImg, 'gaiola_side', state, 800, { omitGridHelpers: true });
      }
      doc.addImage(sideImg.toDataURL('image/png'), 'PNG', fx, fy, faceW, faceH);
    }
    drawRectWithDash(doc, fx, fy, faceW, faceH, HEM_COLOR, 0.035, bainhaCm > 0);
    if (bainhaCm > 0) {
      drawRectWithDash(doc, fx - bainhaCm, fy - bainhaCm, faceW + bainhaCm * 2, faceH + bainhaCm * 2, CUT_COLOR, 0.06, false);
    }
    for (const stroke of state.sideStrokes) {
      doc.setDrawColor(state.vectorOnly ? '#000000' : stroke.color || '#111827');
      doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
      for (const poly of strokeToPolylines(stroke, 'gaiola_side', effectiveSides)) {
        for (let i = 1; i < poly.length; i += 1) {
          doc.line(
            fx + poly[i - 1][0] * faceW,
            fy + (1 - poly[i - 1][1]) * faceH,
            fx + poly[i][0] * faceW,
            fy + (1 - poly[i][1]) * faceH
          );
        }
      }
    }
    drawRulerHorizontalCm(doc, fx, fx + faceW, fy + faceH + bainhaCm + 1.2, `${fmtCm(faceW)} (Face útil)`, RULER_UTIL_RGB, fy + faceH);
    if (bainhaCm > 0) {
      drawRulerHorizontalCm(
        doc,
        fx - bainhaCm,
        fx + faceW + bainhaCm,
        fy + faceH + bainhaCm + 2.6,
        `${fmtCm(faceW + bainhaCm * 2)} (Corte total c/ bainha)`,
        RULER_CUT_RGB,
        fy + faceH + bainhaCm
      );
    }
    drawRulerVerticalCm(doc, fx + faceW + bainhaCm + 0.9, fy, fy + faceH, `Alt. útil: ${fmtCm(faceH)}`, RULER_UTIL_RGB);

    // Pág 3: Faixa Contínua das N Faces Lado a Lado com Bainha
    const stripW = faceW * effectiveSides;
    const p3StripW = Math.max(24, Math.min(480, stripW + bainhaCm * 2 + MARGIN_CM * 2 + 6));
    const p3StripH = Math.max(24, faceH + bainhaCm * 2 + MARGIN_CM * 2 + 6);
    doc.addPage([p3StripW, p3StripH], p3StripW > p3StripH ? 'l' : 'p');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${safeName} — Faixa Completa (${effectiveSides} faces) 1:1 (${fmtCm(stripW)} × ${fmtCm(faceH)} · Bainha ${fmtCm(bainhaCm)})`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    const sx0 = MARGIN_CM + 1.2 + bainhaCm;
    const sy0 = MARGIN_CM + 1.8 + bainhaCm;
    const sideTileImg = !state.vectorOnly && !isTaqueadoActiveForSurface(state, 'gaiola_side') ? document.createElement('canvas') : null;
    if (sideTileImg) {
      renderGaiolaPratoSurface(sideTileImg, 'gaiola_side', state, 600, { omitGridHelpers: true });
    }
    const isSideTaq = isTaqueadoActiveForSurface(state, 'gaiola_side');
    const sideTaqGrid = isSideTaq ? getOrCreateTaqueadoGrid(state, 'gaiola_side') : null;
    for (let s = 0; s < effectiveSides; s += 1) {
      const curX = sx0 + s * faceW;
      if (isSideTaq && !state.vectorOnly && sideTaqGrid) {
        const taqTile = document.createElement('canvas');
        renderTaqueadoSurfaceToCanvas(taqTile, 'gaiola_side', state, 480, 360, {
          omitGridHelpers: false,
          tileIndex: s % sideTaqGrid.repeats,
        });
        doc.addImage(taqTile.toDataURL('image/png'), 'PNG', curX, sy0, faceW, faceH);
      } else if (sideTileImg) {
        doc.addImage(sideTileImg.toDataURL('image/png'), 'PNG', curX, sy0, faceW, faceH);
      }
      drawRectWithDash(doc, curX, sy0, faceW, faceH, HEM_COLOR, 0.03, true);
      for (const stroke of state.sideStrokes) {
        doc.setDrawColor(state.vectorOnly ? '#000000' : stroke.color || '#111827');
        doc.setLineWidth(Math.max(0.025, stroke.width * 0.014));
        for (const poly of strokeToPolylines(stroke, 'gaiola_side', effectiveSides)) {
          for (let i = 1; i < poly.length; i += 1) {
            doc.line(
              curX + poly[i - 1][0] * faceW,
              sy0 + (1 - poly[i - 1][1]) * faceH,
              curX + poly[i][0] * faceW,
              sy0 + (1 - poly[i][1]) * faceH
            );
          }
        }
      }
    }
    if (bainhaCm > 0) {
      drawRectWithDash(doc, sx0 - bainhaCm, sy0 - bainhaCm, stripW + bainhaCm * 2, faceH + bainhaCm * 2, CUT_COLOR, 0.06, false);
    }
    drawRulerHorizontalCm(doc, sx0, sx0 + stripW, sy0 + faceH + bainhaCm + 1.2, `${fmtCm(stripW)} (Perímetro útil)`, RULER_UTIL_RGB, sy0 + faceH);
    if (bainhaCm > 0) {
      drawRulerHorizontalCm(
        doc,
        sx0 - bainhaCm,
        sx0 + stripW + bainhaCm,
        sy0 + faceH + bainhaCm + 2.6,
        `${fmtCm(stripW + bainhaCm * 2)} (Corte total c/ bainha)`,
        RULER_CUT_RGB,
        sy0 + faceH + bainhaCm
      );
    }

    // Pág 4: Chapéu da 1ª Gaiola em Escala Real 1:1 com Bainha
    const hatR = (dCm / 2) * 1.15;
    const hatCutR = hatR + bainhaCm / Math.cos(Math.PI / Math.max(3, effectiveSides));
    const p4w = Math.max(22, hatCutR * 2 + MARGIN_CM * 2 + 4);
    const p4h = Math.max(29.7, hatCutR * 2 + MARGIN_CM * 2 + 7);
    doc.addPage([p4w, p4h], p4w > p4h ? 'l' : 'p');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${safeName} — Chapéu da 1ª Gaiola 1:1 (Raio ${fmtCm(hatR)} · Alt. cone ${fmtCm(state.chapeuAlturaCm)} · Bainha ${fmtCm(bainhaCm)})`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    const hcx = p4w / 2;
    const hcy = MARGIN_CM + 1.8 + hatCutR;
    if (!state.vectorOnly) {
      const hatImg = document.createElement('canvas');
      renderSurfaceForPdf(hatImg, 'gaiola_hat', state, 900, { transparentOutside: true, omitGridHelpers: true });
      const drawR = hatR / 0.94;
      doc.addImage(hatImg.toDataURL('image/png'), 'PNG', hcx - drawR, hcy - drawR, drawR * 2, drawR * 2);
    }
    drawPolygonOutlinePdf(
      doc,
      polygonVerticesNormalized(effectiveSides, hatR).map(([px, py]) => [hcx + px, hcy + py]),
      HEM_COLOR,
      0.035,
      bainhaCm > 0
    );
    if (bainhaCm > 0) {
      drawPolygonOutlinePdf(
        doc,
        polygonVerticesNormalized(effectiveSides, hatCutR).map(([px, py]) => [hcx + px, hcy + py]),
        CUT_COLOR,
        0.06
      );
    }
    for (const stroke of state.hatStrokes) {
      doc.setDrawColor(state.vectorOnly ? '#000000' : stroke.color || '#111827');
      doc.setLineWidth(Math.max(0.03, stroke.width * 0.015));
      for (const poly of strokeToPolylines(stroke, 'gaiola_hat', effectiveSides)) {
        for (let i = 1; i < poly.length; i += 1) {
          doc.line(
            hcx + poly[i - 1][0] * hatR,
            hcy + poly[i - 1][1] * hatR,
            hcx + poly[i][0] * hatR,
            hcy + poly[i][1] * hatR
          );
        }
      }
    }
    const hatRuleY = hcy + hatCutR + 1.4;
    drawRulerHorizontalCm(doc, hcx - hatR, hcx + hatR, hatRuleY, `${fmtCm(hatR * 2)} (Molde útil)`, RULER_UTIL_RGB, hcy);
    if (bainhaCm > 0) {
      drawRulerHorizontalCm(
        doc,
        hcx - hatCutR,
        hcx + hatCutR,
        hatRuleY + 1.4,
        `${fmtCm(hatCutR * 2)} (Corte total c/ bainha)`,
        RULER_CUT_RGB,
        hcy
      );
    }
  }

  return doc.output('blob');
}

/**
 * Gera PDF do PROJETO em folha normal A4 ou A3 para montagem sobre molde fisico,
 * com mapa numerado de tacos, zoom da repeticao 1 e tabela de cores com SOMA TOTAL.
 */
export function buildGaiolaPratoProjetoSheetPdf(
  state: GaiolaPratoState,
  nome: string,
  pageSize: 'a4' | 'a3' = 'a4'
): Blob {
  const safeName = (nome || (state.tipo === 'gaiola' ? 'Gaiola' : 'Prato')).trim();
  const pageW = pageSize === 'a3' ? 29.7 : 21.0;
  const pageH = pageSize === 'a3' ? 42.0 : 29.7;
  const margin = 1.4;
  const usableW = pageW - margin * 2;
  const scaleFactor = pageSize === 'a3' ? 1.25 : 1.0;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'cm', format: [pageW, pageH], compress: true });
  doc.setProperties({ title: `Projeto ${pageSize.toUpperCase()} — ${safeName}` });

  const effectiveSides = state.sides >= 24 ? 8 : Math.max(3, state.sides);

  const drawHeader = (subtitle: string) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 2.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11 * scaleFactor);
    doc.setTextColor(255, 255, 255);
    doc.text(`PROJETO (${pageSize.toUpperCase()}) — ${safeName}`, margin, 1.05);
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
    const total = summary.reduce((s, item) => s + item.count, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text(`${title}  ·  TOTAL: ${total.toLocaleString('pt-BR')} tacos`, x, y);
    let cy = y + 0.45;
    let cx = x;
    summary.forEach((item, idx) => {
      if (cx + 4.3 > pageW - margin) {
        cx = x;
        cy += 0.52;
      }
      doc.setFillColor(...hexToRgbPdf(item.color));
      doc.setDrawColor(100, 116, 139);
      doc.rect(cx, cy - 0.28, 0.34, 0.34, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4 * scaleFactor);
      doc.setTextColor(15, 23, 42);
      doc.text(`#${idx + 1}: ${item.count.toLocaleString('pt-BR')} (${item.pct}%)`, cx + 0.45, cy - 0.02);
      cx += 4.35;
    });
    return cy + 0.65;
  };

  let curY = 2.9;
  if (state.tipo === 'prato') {
    const isTaq = isTaqueadoActiveForSurface(state, 'prato');
    drawHeader(
      `Prato ${state.sides >= 24 ? 'Redondo' : `${state.sides} lados`} · Ø ${fmtCm(state.pratoDiametroCm)} · Modo: ${isTaq ? 'Taqueado (Tacos)' : 'Geométrico'}`
    );
    const imgSize = Math.min(usableW * 0.68, pageSize === 'a3' ? 17.5 : 11.5);
    const c = document.createElement('canvas');
    renderSurfaceForPdf(c, 'prato', state, 900, { omitGridHelpers: false, showNumbers: true });
    doc.addImage(c.toDataURL('image/png'), 'PNG', margin + (usableW - imgSize) / 2, curY, imgSize, imgSize);
    curY += imgSize + 0.7;

    if (isTaq) {
      const grid = getOrCreateTaqueadoGrid(state, 'prato');
      curY = drawColorTable(
        `Cores do Prato (${grid.repeats} rep. × ${grid.tacosPorRep} tacos × ${grid.tacosAltura} anéis)`,
        summarizeTaqueadoColors(grid),
        margin,
        curY
      );
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5 * scaleFactor);
      doc.setTextColor(51, 65, 85);
      doc.text(
        `Medidas: Ø Útil ${fmtCm(state.pratoDiametroCm)} · Espessura ${fmtCm(state.pratoAlturaCm)} · Borda ${Math.round(state.pratoBordaRatio * 100)}% · Bainha ${fmtCm(state.bainhaCm ?? 1)}.`,
        margin,
        curY
      );
    }
  } else {
    const isSideTaq = isTaqueadoActiveForSurface(state, 'gaiola_side');
    const isHatTaq = isTaqueadoActiveForSurface(state, 'gaiola_hat');
    const faceW = state.gaiolaLarguraCm * Math.sin(Math.PI / effectiveSides);
    drawHeader(
      `Gaiola ${effectiveSides} lados · Face ${fmtCm(faceW)} × ${fmtCm(state.gaiolaAlturaCm)} · Chapéu alt. ${fmtCm(state.chapeuAlturaCm)}`
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `1. Lateral da Gaiola — ${isSideTaq ? 'Taqueado Montado' : 'Geométrico'} (${effectiveSides} faces em volta)`,
      margin,
      curY
    );
    curY += 0.35;

    if (isSideTaq) {
      const sideGrid = getOrCreateTaqueadoGrid(state, 'gaiola_side');
      const fullCanvas = document.createElement('canvas');
      renderTaqueadoSurfaceToCanvas(
        fullCanvas,
        'gaiola_side',
        { ...state, taqueadoConfig: { ...state.taqueadoConfig, sideTaqueado: { ...sideGrid, showNumbers: true } } },
        1400,
        480
      );
      const stripH = pageSize === 'a3' ? 7.6 : 5.0;
      doc.addImage(fullCanvas.toDataURL('image/png'), 'PNG', margin, curY, usableW, stripH);
      curY += stripH + 0.5;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.4 * scaleFactor);
      doc.text(`Zoom da Face 1 (${sideGrid.tacosPorRep} tacos × ${sideGrid.tacosAltura} alt.):`, margin, curY);
      curY += 0.35;
      const zoomC = document.createElement('canvas');
      renderTaqueadoSurfaceToCanvas(
        zoomC,
        'gaiola_side',
        { ...state, taqueadoConfig: { ...state.taqueadoConfig, sideTaqueado: { ...sideGrid, showNumbers: true } } },
        640,
        480,
        { tileIndex: 0 }
      );
      const zW = Math.min(usableW * 0.48, 9.5 * scaleFactor);
      const zH = Math.min(6.4 * scaleFactor, zW * (sideGrid.tacosAltura / Math.max(1, sideGrid.tacosPorRep)));
      doc.addImage(zoomC.toDataURL('image/png'), 'PNG', margin, curY, zW, zH);
      curY += zH + 0.5;

      curY = drawColorTable(
        `Cores da Lateral (${sideGrid.repeats} rep. × ${sideGrid.tacosPorRep} × ${sideGrid.tacosAltura})`,
        summarizeTaqueadoColors(sideGrid),
        margin,
        curY
      );
    } else {
      const tileC = document.createElement('canvas');
      renderGaiolaPratoSurface(tileC, 'gaiola_side', state, 480);
      const url = tileC.toDataURL('image/png');
      const tileW = usableW / effectiveSides;
      const tileH = Math.min(4.8 * scaleFactor, tileW * 1.15);
      for (let i = 0; i < effectiveSides; i += 1) {
        doc.addImage(url, 'PNG', margin + i * tileW, curY, tileW, tileH);
      }
      curY += tileH + 0.7;
    }

    // Pagina 2: Chapeu da 1a Gaiola
    doc.addPage([pageW, pageH], 'portrait');
    curY = 2.9;
    drawHeader(`Chapéu da 1ª Gaiola — ${isHatTaq ? 'Taqueado Montado' : 'Desenho Geométrico'} · Alt. ${fmtCm(state.chapeuAlturaCm)}`);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text(`2. Chapéu da 1ª Gaiola (${effectiveSides} gomos no cone)`, margin, curY);
    curY += 0.4;

    const hatCanvas = document.createElement('canvas');
    renderSurfaceForPdf(hatCanvas, 'gaiola_hat', state, 900, { omitGridHelpers: false, showNumbers: true });
    const hatSize = Math.min(usableW * 0.65, pageSize === 'a3' ? 16.5 : 11.0);
    doc.addImage(hatCanvas.toDataURL('image/png'), 'PNG', margin + (usableW - hatSize) / 2, curY, hatSize, hatSize);
    curY += hatSize + 0.65;

    if (isHatTaq) {
      const hatGrid = getOrCreateTaqueadoGrid(state, 'gaiola_hat');
      curY = drawColorTable(
        `Cores do Chapéu (${hatGrid.repeats} gomos × ${hatGrid.tacosPorRep} × ${hatGrid.tacosAltura} anéis)`,
        summarizeTaqueadoColors(hatGrid),
        margin,
        curY
      );
    }
  }

  return doc.output('blob');
}

/**
 * Gera Molde Taqueado PRONTO 1:1 com Bainha + divisões de tacos + SOMA TOTAL para Prato e Gaiola (incl. Chapéu).
 */
export function buildGaiolaPratoMoldeTaqueadoPdf(
  state: GaiolaPratoState,
  nome: string,
  options: { tacoCm?: number; bainhaCm?: number; tacoSeamCm?: number } = {}
): Blob {
  const safeName = (nome || (state.tipo === 'gaiola' ? 'Gaiola' : 'Prato')).trim();
  const bainhaCm = Math.max(0, options.bainhaCm ?? state.bainhaCm ?? 1.0);
  const tacoSeamCm = Math.max(0, options.tacoSeamCm ?? 0.5);
  const effectiveSides = state.sides >= 24 ? 8 : Math.max(3, state.sides);

  let doc: jsPDF | null = null;
  const ensurePage = (w: number, h: number): jsPDF => {
    const safeW = Math.max(22, Math.min(480, w));
    const safeH = Math.max(22, Math.min(480, h));
    const orient = safeW > safeH ? 'l' : 'p';
    if (!doc) doc = new jsPDF({ orientation: orient, unit: 'cm', format: [safeW, safeH], compress: true });
    else doc.addPage([safeW, safeH], orient);
    return doc;
  };

  if (state.tipo === 'prato') {
    const dCm = Math.max(10, state.pratoDiametroCm);
    const rCm = dCm / 2;
    const innerRCm = rCm * getEffectiveInnerRatio(state);
    const outerCutR = state.sides >= 24 ? rCm + bainhaCm : rCm + bainhaCm / Math.cos(Math.PI / Math.max(3, state.sides));
    const grid = getOrCreateTaqueadoGrid(state, 'prato');
    const totalCols = grid.repeats * grid.tacosPorRep;
    const totalTacos = totalCols * grid.tacosAltura;

    const pw = Math.max(24, outerCutR * 2 + MARGIN_CM * 2 + 4);
    const ph = Math.max(30, outerCutR * 2 + MARGIN_CM * 2 + 7);
    const pdf = ensurePage(pw, ph);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.setTextColor(15, 23, 42);
    pdf.text(
      `${safeName} — Molde Taqueado do Prato 1:1 (${fmtCm(dCm)} · ${totalTacos.toLocaleString('pt-BR')} tacos · Bainha ${fmtCm(bainhaCm)})`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `${grid.repeats} repetições × ${grid.tacosPorRep} tacos/setor × ${grid.tacosAltura} anéis · Imprimir em 100% (escala real).`,
      MARGIN_CM,
      MARGIN_CM + 0.9
    );

    const cx = pw / 2;
    const cy = MARGIN_CM + 1.8 + outerCutR;
    const pratoImg = document.createElement('canvas');
    renderSurfaceForPdf(pratoImg, 'prato', state, 960, { transparentOutside: true, omitGridHelpers: false, showNumbers: true });
    const drawR = rCm / 0.94;
    pdf.addImage(pratoImg.toDataURL('image/png'), 'PNG', cx - drawR, cy - drawR, drawR * 2, drawR * 2);

    // Linhas vetoriais dos aneis e cortes radiais + bainha externa
    for (let ring = 0; ring <= grid.tacosAltura; ring += 1) {
      const rr = innerRCm + (ring / grid.tacosAltura) * (rCm - innerRCm);
      if (state.sides >= 24) {
        drawCircleWithDash(pdf, cx, cy, rr, ring === grid.tacosAltura ? HEM_COLOR : CUT_COLOR, 0.02, ring === grid.tacosAltura && bainhaCm > 0);
      } else {
        drawPolygonOutlinePdf(
          pdf,
          polygonVerticesNormalized(state.sides, rr).map(([px, py]) => [cx + px, cy + py]),
          ring === grid.tacosAltura ? HEM_COLOR : CUT_COLOR,
          0.02,
          ring === grid.tacosAltura && bainhaCm > 0
        );
      }
    }
    if (bainhaCm > 0) {
      if (state.sides >= 24) drawCircleWithDash(pdf, cx, cy, outerCutR, CUT_COLOR, 0.06, false);
      else drawPolygonOutlinePdf(pdf, polygonVerticesNormalized(state.sides, outerCutR).map(([px, py]) => [cx + px, cy + py]), CUT_COLOR, 0.06);
    }

    drawRulerHorizontalCm(pdf, cx - rCm, cx + rCm, cy + outerCutR + 1.4, `${fmtCm(dCm)} (Molde útil)`, RULER_UTIL_RGB, cy);
    if (bainhaCm > 0) {
      drawRulerHorizontalCm(pdf, cx - outerCutR, cx + outerCutR, cy + outerCutR + 2.8, `${fmtCm(outerCutR * 2)} (Corte c/ bainha)`, RULER_CUT_RGB, cy);
    }
  } else {
    const dCm = Math.max(10, state.gaiolaLarguraCm);
    const faceW = dCm * Math.sin(Math.PI / effectiveSides);
    const faceH = Math.max(10, state.gaiolaAlturaCm);
    const sideGrid = getOrCreateTaqueadoGrid(state, 'gaiola_side');
    const hatGrid = getOrCreateTaqueadoGrid(state, 'gaiola_hat');

    // Pagina 1: 1 Face da Gaiola Taqueada 1:1 com grade de tacos + bainha
    const p1w = Math.max(24, faceW + bainhaCm * 2 + MARGIN_CM * 2 + 5);
    const p1h = Math.max(30, faceH + bainhaCm * 2 + MARGIN_CM * 2 + 6);
    const pdf1 = ensurePage(p1w, p1h);
    const faceTacos = sideGrid.tacosPorRep * sideGrid.tacosAltura;
    const totalSideTacos = faceTacos * effectiveSides;

    pdf1.setFont('helvetica', 'bold');
    pdf1.setFontSize(11);
    pdf1.setTextColor(15, 23, 42);
    pdf1.text(
      `${safeName} — 1 Face Taqueada 1:1 (${fmtCm(faceW)} × ${fmtCm(faceH)} · ${faceTacos} tacos/face · ${totalSideTacos} tacos total)`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    pdf1.setFont('helvetica', 'normal');
    pdf1.setFontSize(8.5);
    pdf1.setTextColor(100, 116, 139);
    pdf1.text(
      `Grade: ${sideGrid.tacosPorRep} col × ${sideGrid.tacosAltura} lin · Bainha ext. ${fmtCm(bainhaCm)} · Sobrep. taco ${fmtCm(tacoSeamCm)}. Cortar ${effectiveSides} faces.`,
      MARGIN_CM,
      MARGIN_CM + 0.9
    );

    const fx = (p1w - faceW) / 2;
    const fy = MARGIN_CM + 1.8 + bainhaCm;
    const faceC = document.createElement('canvas');
    renderTaqueadoSurfaceToCanvas(
      faceC,
      'gaiola_side',
      { ...state, taqueadoConfig: { ...state.taqueadoConfig, sideTaqueado: { ...sideGrid, showNumbers: true } } },
      720,
      Math.max(400, Math.round(720 * (faceH / Math.max(1, faceW)))),
      { tileIndex: 0 }
    );
    pdf1.addImage(faceC.toDataURL('image/png'), 'PNG', fx, fy, faceW, faceH);

    // Linhas vetoriais dos tacos + margem de sobreposicao de cada taco
    const cellWcm = faceW / sideGrid.tacosPorRep;
    const cellHcm = faceH / sideGrid.tacosAltura;
    for (let c = 1; c < sideGrid.tacosPorRep; c += 1) {
      const lx = fx + c * cellWcm;
      pdf1.setDrawColor(...CUT_COLOR);
      pdf1.setLineWidth(0.025);
      pdf1.line(lx, fy, lx, fy + faceH);
      if (tacoSeamCm > 0) {
        pdf1.setDrawColor(...HEM_COLOR);
        pdf1.setLineWidth(0.015);
        pdf1.line(lx + tacoSeamCm, fy, lx + tacoSeamCm, fy + faceH);
      }
    }
    for (let r = 1; r < sideGrid.tacosAltura; r += 1) {
      const ly = fy + r * cellHcm;
      pdf1.setDrawColor(...CUT_COLOR);
      pdf1.setLineWidth(0.025);
      pdf1.line(fx, ly, fx + faceW, ly);
      if (tacoSeamCm > 0) {
        pdf1.setDrawColor(...HEM_COLOR);
        pdf1.setLineWidth(0.015);
        pdf1.line(fx, ly + tacoSeamCm, fx + faceW, ly + tacoSeamCm);
      }
    }
    drawRectWithDash(pdf1, fx, fy, faceW, faceH, HEM_COLOR, 0.035, bainhaCm > 0);
    if (bainhaCm > 0) {
      drawRectWithDash(pdf1, fx - bainhaCm, fy - bainhaCm, faceW + bainhaCm * 2, faceH + bainhaCm * 2, CUT_COLOR, 0.06, false);
    }
    drawRulerHorizontalCm(pdf1, fx, fx + faceW, fy + faceH + bainhaCm + 1.2, `${fmtCm(faceW)} (Face útil)`, RULER_UTIL_RGB, fy + faceH);
    drawRulerVerticalCm(pdf1, fx + faceW + bainhaCm + 0.9, fy, fy + faceH, `Alt. útil: ${fmtCm(faceH)}`, RULER_UTIL_RGB);

    // Pagina 2: Chapeu da 1a Gaiola (Taqueado 1:1 c/ Bainha)
    const hatR = (dCm / 2) * 1.15;
    const hatCutR = hatR + bainhaCm / Math.cos(Math.PI / Math.max(3, effectiveSides));
    const hatTotalTacos = hatGrid.repeats * hatGrid.tacosPorRep * hatGrid.tacosAltura;
    const p2w = Math.max(24, hatCutR * 2 + MARGIN_CM * 2 + 4);
    const p2h = Math.max(30, hatCutR * 2 + MARGIN_CM * 2 + 7);
    const pdf2 = ensurePage(p2w, p2h);

    pdf2.setFont('helvetica', 'bold');
    pdf2.setFontSize(11);
    pdf2.setTextColor(15, 23, 42);
    pdf2.text(
      `${safeName} — Chapéu da 1ª Gaiola Taqueado 1:1 (${hatTotalTacos.toLocaleString('pt-BR')} tacos · Alt. cone ${fmtCm(state.chapeuAlturaCm)} · Bainha ${fmtCm(bainhaCm)})`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    const hcx = p2w / 2;
    const hcy = MARGIN_CM + 1.8 + hatCutR;
    const hatImg = document.createElement('canvas');
    renderSurfaceForPdf(hatImg, 'gaiola_hat', state, 960, { transparentOutside: true, omitGridHelpers: false, showNumbers: true });
    const drawHatR = hatR / 0.94;
    pdf2.addImage(hatImg.toDataURL('image/png'), 'PNG', hcx - drawHatR, hcy - drawHatR, drawHatR * 2, drawHatR * 2);

    for (let ring = 1; ring <= hatGrid.tacosAltura; ring += 1) {
      const rr = (ring / hatGrid.tacosAltura) * hatR;
      drawPolygonOutlinePdf(
        pdf2,
        polygonVerticesNormalized(effectiveSides, rr).map(([px, py]) => [hcx + px, hcy + py]),
        ring === hatGrid.tacosAltura ? HEM_COLOR : CUT_COLOR,
        0.022,
        ring === hatGrid.tacosAltura && bainhaCm > 0
      );
    }
    if (bainhaCm > 0) {
      drawPolygonOutlinePdf(
        pdf2,
        polygonVerticesNormalized(effectiveSides, hatCutR).map(([px, py]) => [hcx + px, hcy + py]),
        CUT_COLOR,
        0.06
      );
    }
    drawRulerHorizontalCm(pdf2, hcx - hatR, hcx + hatR, hcy + hatCutR + 1.4, `${fmtCm(hatR * 2)} (Molde útil)`, RULER_UTIL_RGB, hcy);
    if (bainhaCm > 0) {
      drawRulerHorizontalCm(pdf2, hcx - hatCutR, hcx + hatCutR, hcy + hatCutR + 2.8, `${fmtCm(hatCutR * 2)} (Corte c/ bainha)`, RULER_CUT_RGB, hcy);
    }
  }

  return doc!.output('blob');
}
