import { jsPDF } from 'jspdf';
import type { PipaConfig } from '../types';
import {
  computeOverlayBoxCm,
  computePipaGeometry,
  mapOverlayUvToCm,
  normToCmOnPipa,
  renderPipaToCanvas,
  summarizePipaColors,
  type PipaGeometryResult,
} from './artePipaEngine';

const MARGIN_CM = 1.5;
const CUT_RGB: [number, number, number] = [15, 23, 42];
const HEM_RGB: [number, number, number] = [37, 99, 235];
const ROD_BAMBU_RGB: [number, number, number] = [180, 83, 9];
const ROD_FIBRA_RGB: [number, number, number] = [2, 132, 199];
const RULER_RGB: [number, number, number] = [22, 101, 52];

function fmtCm(val: number): string {
  return `${val.toFixed(1).replace('.', ',')} cm`;
}

function fmtSeam(cm: number): string {
  if (cm <= 0) return '0 cm';
  if (cm < 1) return `${Math.round(cm * 10)} mm (${cm.toFixed(1).replace('.', ',')} cm)`;
  return `${cm.toFixed(1).replace('.', ',')} cm`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [30, 41, 59];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function setDash(doc: jsPDF, pattern: number[]) {
  (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern?.(pattern, 0);
}

function drawPolygonPdf(
  doc: jsPDF,
  pts: Array<[number, number]>,
  rgb: [number, number, number],
  lineWidth: number,
  dashed = false
) {
  if (pts.length < 3) return;
  doc.setDrawColor(...rgb);
  doc.setLineWidth(lineWidth);
  if (dashed) setDash(doc, [0.28, 0.18]);
  for (let i = 0; i < pts.length; i += 1) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    doc.line(x0, y0, x1, y1);
  }
  if (dashed) setDash(doc, []);
}

function drawBowPolylinePdf(
  doc: jsPDF,
  bow: [[number, number], [number, number], [number, number]],
  mapCm: (p: [number, number]) => [number, number],
  rgb: [number, number, number],
  lineWidth: number
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(lineWidth);
  const steps = 20;
  let prev = mapCm(bow[0]);
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * bow[0][0] + 2 * u * t * bow[1][0] + t * t * bow[2][0];
    const y = u * u * bow[0][1] + 2 * u * t * bow[1][1] + t * t * bow[2][1];
    const cur = mapCm([x, y]);
    doc.line(prev[0], prev[1], cur[0], cur[1]);
    prev = cur;
  }
}

/** Clip estrito usando o poligono de papel da pipa no jsPDF para que recortes e bainhas fiquem apenas dentro do papel. */
function clipPolygonPdf(doc: jsPDF, pts: Array<[number, number]>) {
  if (pts.length < 3) return;
  const anyDoc = doc as unknown as {
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
    close: () => void;
    clip: () => void;
    discardPath: () => void;
  };
  anyDoc.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) {
    anyDoc.lineTo(pts[i][0], pts[i][1]);
  }
  anyDoc.close();
  anyDoc.clip();
  anyDoc.discardPath();
}

function drawPipaVectorOverlay(
  doc: jsPDF,
  cfg: PipaConfig,
  geom: PipaGeometryResult,
  mapCm: (p: [number, number]) => [number, number],
  options: { drawArtworkRaster?: string; drawBainha?: boolean } = {}
) {
  const tacoSeamCm = Math.max(0, cfg.tacoSeamCm ?? 0.5);

  // Referencia leve da armacao completa (incluindo o bico aberto na Pipa normal)
  drawPolygonPdf(doc, geom.frameOutlineCm.map(mapCm), [148, 163, 184], 0.02, false);

  // 1. Imagem exata do papel + cortes/taquinhos + bainha de um taco para o outro dentro do poligono do papel
  doc.saveGraphicsState();
  clipPolygonPdf(doc, geom.outlineCm.map(mapCm));

  if (options.drawArtworkRaster) {
    const topLeft = mapCm([-geom.widthCm * 0.5, geom.paperTopYCm]);
    doc.addImage(options.drawArtworkRaster, 'PNG', topLeft[0], topLeft[1], geom.widthCm, geom.paperHeightCm);
  }

  if (cfg.artMode === 'taqueado') {
    const { cols, rows } = cfg.taqueado;
    const colW = geom.widthCm / Math.max(1, cols);
    const rowH = geom.paperHeightCm / Math.max(1, rows);
    const xStart = -geom.widthCm * 0.5;
    const yStart = geom.paperTopYCm;

    // Linhas de corte dos tacos
    doc.setDrawColor(...CUT_RGB);
    doc.setLineWidth(0.022);
    for (let c = 1; c < cols; c += 1) {
      const lx = xStart + c * colW;
      const p0 = mapCm([lx, yStart]);
      const p1 = mapCm([lx, geom.heightCm]);
      doc.line(p0[0], p0[1], p1[0], p1[1]);
    }
    for (let r = 1; r < rows; r += 1) {
      const ly = yStart + r * rowH;
      const p0 = mapCm([xStart, ly]);
      const p1 = mapCm([-xStart, ly]);
      doc.line(p0[0], p0[1], p1[0], p1[1]);
    }

    // Bainha de um taco para o outro (sobreposicao tracejada azul)
    if (tacoSeamCm > 0) {
      doc.setDrawColor(...HEM_RGB);
      doc.setLineWidth(0.016);
      setDash(doc, [0.22, 0.16]);
      for (let c = 1; c < cols; c += 1) {
        const lx = xStart + c * colW + tacoSeamCm;
        const p0 = mapCm([lx, yStart]);
        const p1 = mapCm([lx, geom.heightCm]);
        doc.line(p0[0], p0[1], p1[0], p1[1]);
      }
      for (let r = 1; r < rows; r += 1) {
        const ly = yStart + r * rowH + tacoSeamCm;
        const p0 = mapCm([xStart, ly]);
        const p1 = mapCm([-xStart, ly]);
        doc.line(p0[0], p0[1], p1[0], p1[1]);
      }
      setDash(doc, []);
    }
  } else {
    // Modo Cortes Geometricos: desenha linhas de corte + bainha paralela de sobreposicao entre pecas
    if (
      cfg.artworkOverlay?.styleMode === 'vector_linear' &&
      cfg.artworkOverlay.vectorPaths &&
      cfg.artworkOverlay.vectorPaths.length > 0
    ) {
      const box = computeOverlayBoxCm(geom, cfg.artworkOverlay);
      doc.setDrawColor(...CUT_RGB);
      doc.setLineWidth(Math.max(0.02, (cfg.artworkOverlay.outlineWidth || 2) * 0.012));
      for (const path of cfg.artworkOverlay.vectorPaths) {
        if (path.points.length < 2) continue;
        for (let i = 1; i < path.points.length; i += 1) {
          const a = mapCm(mapOverlayUvToCm(path.points[i - 1][0], path.points[i - 1][1], box));
          const b = mapCm(mapOverlayUvToCm(path.points[i][0], path.points[i][1], box));
          doc.line(a[0], a[1], b[0], b[1]);
        }
        if (path.closed && path.points.length >= 3) {
          const last = path.points[path.points.length - 1];
          const first = path.points[0];
          const a = mapCm(mapOverlayUvToCm(last[0], last[1], box));
          const b = mapCm(mapOverlayUvToCm(first[0], first[1], box));
          doc.line(a[0], a[1], b[0], b[1]);
        }
      }
    }

    for (const s of cfg.strokes) {
      const passes = s.mirrorH ? [s.points, s.points.map(([u, v]) => [1 - u, v] as [number, number])] : [s.points];
      for (const pts of passes) {
        if (pts.length < 2) continue;
        for (let i = 1; i < pts.length; i += 1) {
          const cmA = normToCmOnPipa(pts[i - 1], geom);
          const cmB = normToCmOnPipa(pts[i], geom);
          const pA = mapCm(cmA);
          const pB = mapCm(cmB);
          doc.setDrawColor(...CUT_RGB);
          doc.setLineWidth(0.025);
          doc.line(pA[0], pA[1], pB[0], pB[1]);

          if (tacoSeamCm > 0 && s.tool === 'line') {
            const dx = cmB[0] - cmA[0];
            const dy = cmB[1] - cmA[1];
            const len = Math.hypot(dx, dy);
            if (len > 0.2) {
              const nx = (-dy / len) * tacoSeamCm;
              const ny = (dx / len) * tacoSeamCm;
              const oA = mapCm([cmA[0] + nx, cmA[1] + ny]);
              const oB = mapCm([cmB[0] + nx, cmB[1] + ny]);
              doc.setDrawColor(...HEM_RGB);
              doc.setLineWidth(0.016);
              setDash(doc, [0.22, 0.16]);
              doc.line(oA[0], oA[1], oB[0], oB[1]);
              setDash(doc, []);
            }
          }
        }
      }
    }
  }

  doc.restoreGraphicsState();

  // 2. Linhas das varetas da armacao
  const cTop = mapCm([0, 0]);
  const cBot = mapCm([0, geom.heightCm]);
  doc.setDrawColor(...(cfg.centralRod.material === 'bambu' ? ROD_BAMBU_RGB : ROD_FIBRA_RGB));
  doc.setLineWidth(0.032);
  doc.line(cTop[0], cTop[1], cBot[0], cBot[1]);

  drawBowPolylinePdf(doc, geom.topBowCm, mapCm, cfg.topRod.material === 'bambu' ? ROD_BAMBU_RGB : ROD_FIBRA_RGB, 0.03);
  if (geom.bottomBowCm) {
    drawBowPolylinePdf(doc, geom.bottomBowCm, mapCm, cfg.bottomRod.material === 'bambu' ? ROD_BAMBU_RGB : ROD_FIBRA_RGB, 0.028);
  }

  // 3. Contorno util do papel (tracejado azul se tiver bainha externa) e Corte Total c/ Bainha externa
  drawPolygonPdf(
    doc,
    geom.outlineCm.map(mapCm),
    HEM_RGB,
    0.035,
    Boolean(options.drawBainha && cfg.bainhaCm > 0)
  );

  if (options.drawBainha && cfg.bainhaCm > 0) {
    drawPolygonPdf(doc, geom.outerCutCm.map(mapCm), CUT_RGB, 0.065, false);
  }
}

/**
 * Gera PDF completo do PROJETO DA PIPA (Folha A4 ou A3).
 */
export function buildPipaProjetoSheetPdf(
  cfg: PipaConfig,
  nome: string,
  pageSize: 'a4' | 'a3' = 'a4'
): Blob {
  const safeName = (nome || 'Projeto de Pipa').trim();
  const geom = computePipaGeometry(cfg);
  const pageW = pageSize === 'a3' ? 29.7 : 21.0;
  const pageH = pageSize === 'a3' ? 42.0 : 29.7;
  const usableW = pageW - MARGIN_CM * 2;
  const scaleFactor = pageSize === 'a3' ? 1.25 : 1.0;
  const tacoSeamCm = Math.max(0, cfg.tacoSeamCm ?? 0.5);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'cm', format: [pageW, pageH], compress: true });
  doc.setProperties({ title: `Projeto de Pipa (${pageSize.toUpperCase()}) — ${safeName}` });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 2.3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11 * scaleFactor);
  doc.setTextColor(255, 255, 255);
  const modelLabel = cfg.modelType === 'raia' ? 'RAIA' : cfg.modelType === 'peixinho' ? 'PEIXINHO' : 'PIPA';
  doc.text(`PIPA E ART · PROJETO ${modelLabel} (${pageSize.toUpperCase()}) — ${safeName}`, MARGIN_CM, 1.05);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2 * scaleFactor);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Central ${fmtCm(geom.heightCm)} (${cfg.centralRod.material.toUpperCase()} ${cfg.centralRod.thicknessMm}mm) · Envergadura ${fmtCm(geom.widthCm)} · Bainha ext. ${fmtCm(cfg.bainhaCm)} · Entre tacos ${fmtSeam(tacoSeamCm)}`,
    MARGIN_CM,
    1.8
  );

  let curY = 2.9;
  const previewW = usableW * 0.48;
  const previewH = previewW * 1.18;
  const artCanvas = document.createElement('canvas');
  renderPipaToCanvas(artCanvas, cfg, 900, 1060, {
    showRods: true,
    showBainha: true,
    showRabiola: cfg.showRabiolaPreview,
    transparentOutside: false,
    showNumbers: cfg.artMode === 'taqueado',
  });
  doc.addImage(artCanvas.toDataURL('image/png'), 'PNG', MARGIN_CM, curY, previewW, previewH);

  const specX = MARGIN_CM + previewW + 0.65;
  const specW = usableW - previewW - 0.65;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2 * scaleFactor);
  doc.setTextColor(15, 23, 42);
  doc.text('Ficha Técnica da Armação', specX, curY + 0.45);

  const rodRows: Array<[string, string]> = [
    ['Modelo', `${modelLabel} (${cfg.artMode === 'taqueado' ? 'Taqueado' : 'Geométrico'})`],
    ['Central', `${fmtCm(cfg.centralRod.lengthCm)} · ${cfg.centralRod.material} ${cfg.centralRod.thicknessMm}mm`],
    ['Vareta Sup.', `${fmtCm(cfg.topRod.lengthCm)} · Aberta ${fmtCm(cfg.topSpanCm)} (${cfg.topRod.material} ${cfg.topRod.thicknessMm}mm)`],
    ['Curva Sup.', `${fmtCm(cfg.topCurveCm)} de enverga`],
  ];
  if (cfg.modelType === 'pipa') {
    rodRows.push(
      ['Vareta Inf.', `${fmtCm(cfg.bottomRod.lengthCm)} · Aberta ${fmtCm(cfg.bottomSpanCm)} (${cfg.bottomRod.material} ${cfg.bottomRod.thicknessMm}mm)`],
      ['Bico / Caixa / Baixo', `${fmtCm(geom.bicoCm)} / ${fmtCm(geom.caixaCm)} / ${fmtCm(geom.rabetaCm)}`]
    );
  } else {
    rodRows.push(['Bico / Inferior', `${fmtCm(geom.bicoCm)} / ${fmtCm(geom.rabetaCm)}`]);
  }
  rodRows.push(
    ['Laterais (Cima / Baixo)', `${fmtCm(geom.sideTopCm)} / ${fmtCm(geom.sideBotCm)}`],
    ['Bainha Ext. / Tacos', `${fmtCm(cfg.bainhaCm)} / ${fmtSeam(tacoSeamCm)}`],
    ['Estirante (3 pontas)', `Altura sug. ~${fmtCm(geom.estiranteAlturaCm)}`],
    ['Rabiola Sugerida', `~${geom.rabiolaMetros.toFixed(1).replace('.', ',')} m leve`]
  );

  let sy = curY + 0.9;
  rodRows.forEach(([k, v], idx) => {
    doc.setFillColor(idx % 2 === 0 ? 248 : 255, 250, 252);
    doc.rect(specX, sy - 0.34, specW, 0.56, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4 * scaleFactor);
    doc.setTextColor(71, 85, 105);
    doc.text(k, specX + 0.12, sy);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(v, specX + specW - 0.12, sy, { align: 'right' });
    sy += 0.58;
  });

  curY = Math.max(curY + previewH, sy) + 0.65;

  const summary = summarizePipaColors(cfg);
  if (summary.items.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text(
      cfg.artMode === 'taqueado'
        ? `Tabela de Taquinhos por Cor — TOTAL: ${summary.totalCount.toLocaleString('pt-BR')} tacos`
        : `Distribuição de Cores na Pipa (Área útil: ${Math.round(geom.areaCm2).toLocaleString('pt-BR')} cm²)`,
      MARGIN_CM,
      curY
    );
    curY += 0.45;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4 * scaleFactor);
    doc.setTextColor(100, 116, 139);
    doc.text('#', MARGIN_CM, curY);
    doc.text('COR', MARGIN_CM + 0.9, curY);
    doc.text(cfg.artMode === 'taqueado' ? 'TACOS' : 'ÁREA EST.', MARGIN_CM + 6.5, curY);
    doc.text('%', MARGIN_CM + 9.2, curY);
    doc.text('SEDA 50×50', MARGIN_CM + 11.4, curY);
    doc.text('SEDA 70×50', MARGIN_CM + 14.3, curY);
    curY += 0.15;
    doc.setDrawColor(203, 213, 225);
    doc.line(MARGIN_CM, curY, pageW - MARGIN_CM, curY);
    curY += 0.35;

    summary.items.forEach((entry, idx) => {
      if (curY > pageH - 2.0) {
        doc.addPage([pageW, pageH], 'portrait');
        curY = MARGIN_CM + 0.5;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8 * scaleFactor);
      doc.setTextColor(15, 23, 42);
      doc.text(String(idx + 1), MARGIN_CM, curY);
      doc.setFillColor(...hexToRgb(entry.color));
      doc.setDrawColor(100, 116, 139);
      doc.rect(MARGIN_CM + 0.9, curY - 0.28, 0.55, 0.34, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.text(entry.color.toUpperCase(), MARGIN_CM + 1.65, curY);
      doc.setFont('helvetica', 'bold');
      doc.text(
        cfg.artMode === 'taqueado' ? entry.count.toLocaleString('pt-BR') : `${entry.count} cm²`,
        MARGIN_CM + 6.5,
        curY
      );
      doc.setFont('helvetica', 'normal');
      doc.text(`${entry.pct}%`, MARGIN_CM + 9.2, curY);
      doc.text(`${entry.sheets50x50} fl`, MARGIN_CM + 11.4, curY);
      doc.text(`${entry.sheets70x50} fl`, MARGIN_CM + 14.3, curY);
      curY += 0.5;
    });

    doc.setFillColor(241, 245, 249);
    doc.rect(MARGIN_CM, curY - 0.14, usableW, 0.56, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4 * scaleFactor);
    doc.setTextColor(15, 23, 42);
    doc.text('TOTAL GERAL', MARGIN_CM + 0.9, curY + 0.22);
    doc.text(
      cfg.artMode === 'taqueado'
        ? `${summary.totalCount.toLocaleString('pt-BR')} tacos`
        : `${Math.round(geom.areaCm2).toLocaleString('pt-BR')} cm²`,
      MARGIN_CM + 6.5,
      curY + 0.22
    );
    const total50 = summary.items.reduce((s, e) => s + e.sheets50x50, 0);
    const total70 = summary.items.reduce((s, e) => s + e.sheets70x50, 0);
    doc.text(`${total50} fl`, MARGIN_CM + 11.4, curY + 0.22);
    doc.text(`${total70} fl`, MARGIN_CM + 14.3, curY + 0.22);
  }

  return doc.output('blob');
}

interface Tiled1to1Box {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

function renderTiled1to1Document(
  title: string,
  subtitle: string,
  pageSize: 'a4' | 'a3',
  box: Tiled1to1Box,
  overviewPolyCm: Array<[number, number]>,
  drawPageContent: (doc: jsPDF, mapCm: (p: [number, number]) => [number, number]) => void,
  sheetTagBuilder: (sheetIdx: number, totalSheets: number, row: number, rows: number, col: number, cols: number) => string
): Blob {
  const paperW = pageSize === 'a3' ? 29.7 : 21.0;
  const paperH = pageSize === 'a3' ? 42.0 : 29.7;
  const tileMargin = 1.0;
  const overlapCm = 1.2;
  const capH = 1.2;
  const stepW = paperW - tileMargin * 2 - overlapCm;
  const stepH = paperH - tileMargin * 2 - capH - overlapCm;

  const cols = Math.max(1, Math.ceil(box.width / stepW));
  const rows = Math.max(1, Math.ceil(box.height / stepH));
  const totalSheets = cols * rows;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'cm', format: [paperW, paperH], compress: true });
  doc.setProperties({ title });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(title, MARGIN_CM, MARGIN_CM + 0.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(71, 85, 105);
  doc.text(`${subtitle} · ${cols} × ${rows} = ${totalSheets} folha(s) ${pageSize.toUpperCase()} em 100%.`, MARGIN_CM, MARGIN_CM + 1.15);

  const mapScale = Math.min((paperW - MARGIN_CM * 2) / box.width, (paperH - MARGIN_CM * 2 - 4) / box.height);
  const mapX0 = (paperW - box.width * mapScale) * 0.5;
  const mapY0 = MARGIN_CM + 2.2;
  const mapSmall = ([xCm, yCm]: [number, number]): [number, number] => [
    mapX0 + (xCm - box.minX) * mapScale,
    mapY0 + (yCm - box.minY) * mapScale,
  ];
  drawPolygonPdf(doc, overviewPolyCm.map(mapSmall), CUT_RGB, 0.03);
  let num = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      num += 1;
      const gx = mapX0 + c * stepW * mapScale;
      const gy = mapY0 + r * stepH * mapScale;
      const gw = Math.min(stepW, box.width - c * stepW) * mapScale;
      const gh = Math.min(stepH, box.height - r * stepH) * mapScale;
      doc.setDrawColor(59, 130, 246);
      doc.setLineWidth(0.02);
      doc.rect(gx, gy, gw, gh, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(37, 99, 235);
      doc.text(String(num), gx + gw * 0.5, gy + gh * 0.5 + 0.12, { align: 'center' });
    }
  }

  let sheetIdx = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      sheetIdx += 1;
      doc.addPage([paperW, paperH], 'portrait');
      doc.setFillColor(248, 250, 252);
      doc.rect(0, 0, paperW, capH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text(sheetTagBuilder(sheetIdx, totalSheets, r, rows, c, cols), tileMargin, 0.75);

      const sliceX = box.minX + c * stepW;
      const sliceY = box.minY + r * stepH;
      const clipW = paperW - tileMargin * 2;
      const clipH = paperH - tileMargin * 2 - capH;
      const pageOriginX = tileMargin;
      const pageOriginY = tileMargin + capH;

      const mapCm = ([xCm, yCm]: [number, number]): [number, number] => [
        pageOriginX + (xCm - sliceX),
        pageOriginY + (yCm - sliceY),
      ];

      doc.saveGraphicsState();
      doc.rect(pageOriginX, pageOriginY, clipW, clipH, null);
      doc.clip();
      doc.discardPath();

      drawPageContent(doc, mapCm);

      doc.restoreGraphicsState();

      doc.setDrawColor(37, 99, 235);
      doc.setLineWidth(0.03);
      setDash(doc, [0.3, 0.2]);
      if (c < cols - 1) doc.line(pageOriginX + stepW, pageOriginY, pageOriginX + stepW, pageOriginY + clipH);
      if (r < rows - 1) doc.line(pageOriginX, pageOriginY + stepH, pageOriginX + clipW, pageOriginY + stepH);
      setDash(doc, []);
    }
  }

  return doc.output('blob');
}

function drawCalibrationBar10Cm(doc: jsPDF, x: number, y: number) {
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.03);
  doc.line(x, y, x + 10, y);
  for (let cm = 0; cm <= 10; cm += 1) {
    const tickH = cm % 5 === 0 ? 0.35 : 0.2;
    doc.line(x + cm, y - tickH * 0.5, x + cm, y + tickH * 0.5);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text('Aferição 1:1 (0 a 10 cm exatos)', x + 10.3, y + 0.08);
}

function drawPegTarget(
  doc: jsPDF,
  cx: number,
  cy: number,
  label: string,
  rgb: [number, number, number],
  align: 'left' | 'right' | 'center' = 'center',
  dyOffset = -0.38
) {
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.025);
  doc.circle(cx, cy, 0.28, 'S');
  doc.setFillColor(...rgb);
  doc.circle(cx, cy, 0.07, 'F');
  doc.line(cx - 0.42, cy, cx + 0.42, cy);
  doc.line(cx, cy - 0.42, cx, cy + 0.42);
  if (label) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...rgb);
    doc.text(label, cx + (align === 'left' ? 0.38 : align === 'right' ? -0.38 : 0), cy + dyOffset, {
      align: align === 'center' ? 'center' : align === 'left' ? 'left' : 'right',
    });
  }
}

function drawFormaChannelRod(
  doc: jsPDF,
  p0: [number, number],
  p1: [number, number],
  thicknessMm: number,
  rgb: [number, number, number]
) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const len = Math.max(0.001, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  // Canaleta dupla com a espessura real da vareta (minimo visivel 0.12 cm para impressao nitida)
  const halfSlot = Math.max(0.08, (thicknessMm / 10) * 0.5);

  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.024);
  doc.line(p0[0] + nx * halfSlot, p0[1] + ny * halfSlot, p1[0] + nx * halfSlot, p1[1] + ny * halfSlot);
  doc.line(p0[0] - nx * halfSlot, p0[1] - ny * halfSlot, p1[0] - nx * halfSlot, p1[1] - ny * halfSlot);

  doc.setLineWidth(0.015);
  setDash(doc, [0.18, 0.12]);
  doc.line(p0[0], p0[1], p1[0], p1[1]);
  setDash(doc, []);
}

function drawPipaFormaVector(
  doc: jsPDF,
  cfg: PipaConfig,
  geom: PipaGeometryResult,
  mapCm: (p: [number, number]) => [number, number]
) {
  const halfW = geom.widthCm * 0.5;

  // 1. Grade de esquadro 5 cm x 5 cm em cinza bem suave
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.012);
  for (let gx = -Math.ceil(halfW / 5) * 5; gx <= Math.ceil(halfW / 5) * 5; gx += 5) {
    const a = mapCm([gx, -1.0]);
    const b = mapCm([gx, geom.heightCm + 1.0]);
    doc.line(a[0], a[1], b[0], b[1]);
  }
  for (let gy = 0; gy <= Math.ceil(geom.heightCm / 5) * 5; gy += 5) {
    const a = mapCm([-halfW - 1.2, gy]);
    const b = mapCm([halfW + 1.2, gy]);
    doc.line(a[0], a[1], b[0], b[1]);
  }

  // 2. Referencia da bainha do papel (para saber onde o papel apoia na forma)
  if ((cfg.bainhaCm || 0) > 0) {
    drawPolygonPdf(doc, geom.outerCutCm.map(mapCm), [186, 230, 253], 0.018, true);
  }

  // 3. Contorno completo da linha de armacao da pipa (bico + caixa + baixo)
  drawPolygonPdf(doc, geom.frameOutlineCm.map(mapCm), CUT_RGB, 0.032, false);

  // 4. Canaleta da Vareta Central
  const centralRgb = cfg.centralRod.material === 'fibra' ? ROD_FIBRA_RGB : ROD_BAMBU_RGB;
  drawFormaChannelRod(doc, mapCm([0, 0]), mapCm([0, geom.heightCm]), cfg.centralRod.thicknessMm, centralRgb);

  // 5. Eixo e Canaleta da Vareta Horizontal Superior (+ arco da enverga)
  const topRgb = cfg.topRod.material === 'fibra' ? ROD_FIBRA_RGB : ROD_BAMBU_RGB;
  const topL = mapCm([-geom.topHalfSpanCm, geom.topYCm]);
  const topR = mapCm([geom.topHalfSpanCm, geom.topYCm]);
  drawFormaChannelRod(doc, topL, topR, cfg.topRod.thicknessMm, topRgb);

  if (cfg.topCurveCm > 0.1) {
    drawBowPolylinePdf(doc, geom.topBowCm, mapCm, topRgb, 0.045);
    const arcCenter = mapCm([0, geom.topBowCm[1][1] * 0.5 + geom.topYCm * 0.5]);
    const flatMid = mapCm([0, geom.topYCm]);
    doc.setDrawColor(...HEM_RGB);
    doc.setLineWidth(0.02);
    doc.line(flatMid[0], flatMid[1], arcCenter[0], arcCenter[1]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...HEM_RGB);
    doc.text(`Enverga Sup: ${fmtCm(cfg.topCurveCm)}`, arcCenter[0] + 0.25, arcCenter[1] - 0.12);

    // Pregos guia a 25% e 75% do arco para segurar envergada na forma
    [0.25, 0.75].forEach((t) => {
      const u = 1 - t;
      const bx = u * u * geom.topBowCm[0][0] + 2 * u * t * geom.topBowCm[1][0] + t * t * geom.topBowCm[2][0];
      const by = u * u * geom.topBowCm[0][1] + 2 * u * t * geom.topBowCm[1][1] + t * t * geom.topBowCm[2][1];
      const bp = mapCm([bx, by]);
      drawPegTarget(doc, bp[0], bp[1], '', topRgb);
    });
  }

  // 6. Eixo e Canaleta da Vareta Inferior (Pipa 3 varetas)
  if (cfg.modelType === 'pipa') {
    const botRgb = cfg.bottomRod.material === 'fibra' ? ROD_FIBRA_RGB : ROD_BAMBU_RGB;
    const botL = mapCm([-geom.bottomHalfSpanCm, geom.bottomYCm]);
    const botR = mapCm([geom.bottomHalfSpanCm, geom.bottomYCm]);
    drawFormaChannelRod(doc, botL, botR, cfg.bottomRod.thicknessMm, botRgb);
    if (cfg.bottomCurveCm > 0.1 && geom.bottomBowCm) {
      drawBowPolylinePdf(doc, geom.bottomBowCm, mapCm, botRgb, 0.045);
      const bowMid = mapCm([0, geom.bottomBowCm[1][1] * 0.5 + geom.bottomYCm * 0.5]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...HEM_RGB);
      doc.text(`Curva Inf: ${fmtCm(cfg.bottomCurveCm)}`, bowMid[0] + 0.25, bowMid[1] - 0.1);
    }
  }

  // 7. Alvos de Preguinhos / Batentes na Madeira/MDF
  const topPt = mapCm([0, 0]);
  const botPt = mapCm([0, geom.heightCm]);
  const crossTop = mapCm([0, geom.topYCm]);
  drawPegTarget(doc, topPt[0], topPt[1], `TOPO 0 cm`, CUT_RGB, 'center', -0.45);
  drawPegTarget(doc, botPt[0], botPt[1], `BASE ${fmtCm(geom.heightCm)}`, CUT_RGB, 'center', 0.65);
  drawPegTarget(doc, crossTop[0], crossTop[1], `Amarração Sup (${fmtCm(geom.topYCm)})`, centralRgb, 'left', -0.25);
  drawPegTarget(doc, topL[0], topL[1], `-${fmtCm(geom.topHalfSpanCm)}`, topRgb, 'right', -0.3);
  drawPegTarget(doc, topR[0], topR[1], `+${fmtCm(geom.topHalfSpanCm)}`, topRgb, 'left', -0.3);

  if (cfg.modelType === 'pipa') {
    const crossBot = mapCm([0, geom.bottomYCm]);
    const botL = mapCm([-geom.bottomHalfSpanCm, geom.bottomYCm]);
    const botR = mapCm([geom.bottomHalfSpanCm, geom.bottomYCm]);
    drawPegTarget(doc, crossBot[0], crossBot[1], `Amarração Inf (${fmtCm(geom.bottomYCm)})`, centralRgb, 'left', -0.25);
    drawPegTarget(doc, botL[0], botL[1], `-${fmtCm(geom.bottomHalfSpanCm)}`, CUT_RGB, 'right', -0.3);
    drawPegTarget(doc, botR[0], botR[1], `+${fmtCm(geom.bottomHalfSpanCm)}`, CUT_RGB, 'left', -0.3);
  }

  // 8. Cotas dos espacamentos exatos (Bico / Caixa / Baixo / Larguras / Central)
  doc.setDrawColor(...RULER_RGB);
  doc.setLineWidth(0.024);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...RULER_RGB);

  // Cadeia vertical esquerda: Bico, Caixa, Baixo
  const dimLeftX = -halfW - 1.5;
  const drawVertDim = (y0: number, y1: number, text: string) => {
    const p0 = mapCm([dimLeftX, y0]);
    const p1 = mapCm([dimLeftX, y1]);
    doc.line(p0[0], p0[1], p1[0], p1[1]);
    doc.line(p0[0] - 0.2, p0[1], p0[0] + 0.2, p0[1]);
    doc.line(p1[0] - 0.2, p1[1], p1[0] + 0.2, p1[1]);
    doc.text(text, p0[0] - 0.25, (p0[1] + p1[1]) * 0.5 + 0.08, { align: 'right' });
  };
  drawVertDim(0, geom.topYCm, `Bico: ${fmtCm(geom.bicoCm)}`);
  if (cfg.modelType === 'pipa') {
    drawVertDim(geom.topYCm, geom.bottomYCm, `Caixa: ${fmtCm(geom.caixaCm)}`);
    drawVertDim(geom.bottomYCm, geom.heightCm, `Baixo: ${fmtCm(geom.rabetaCm)}`);
  } else {
    drawVertDim(geom.topYCm, geom.heightCm, `Inferior: ${fmtCm(geom.rabetaCm)}`);
  }

  // Cota vertical direita: Central Total
  const dimRightX = halfW + 1.5;
  const rTop = mapCm([dimRightX, 0]);
  const rBot = mapCm([dimRightX, geom.heightCm]);
  doc.line(rTop[0], rTop[1], rBot[0], rBot[1]);
  doc.line(rTop[0] - 0.2, rTop[1], rTop[0] + 0.2, rTop[1]);
  doc.line(rBot[0] - 0.2, rBot[1], rBot[0] + 0.2, rBot[1]);
  doc.text(`Central: ${fmtCm(geom.heightCm)}`, rTop[0] + 0.25, (rTop[1] + rBot[1]) * 0.5 - 0.15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text(`${cfg.centralRod.material.toUpperCase()} ${cfg.centralRod.thicknessMm}mm`, rTop[0] + 0.25, (rTop[1] + rBot[1]) * 0.5 + 0.22);

  // Cota horizontal superior: Enverga Superior
  const hTopA = mapCm([-geom.topHalfSpanCm, -1.0]);
  const hTopB = mapCm([geom.topHalfSpanCm, -1.0]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.line(hTopA[0], hTopA[1], hTopB[0], hTopB[1]);
  doc.line(hTopA[0], hTopA[1] - 0.2, hTopA[0], hTopA[1] + 0.2);
  doc.line(hTopB[0], hTopB[1] - 0.2, hTopB[0], hTopB[1] + 0.2);
  doc.text(
    `Enverga Sup. Aberta: ${fmtCm(cfg.topSpanCm)} (Vareta ${fmtCm(cfg.topRod.lengthCm)} · ${cfg.topRod.thicknessMm}mm)`,
    (hTopA[0] + hTopB[0]) * 0.5,
    hTopA[1] - 0.24,
    { align: 'center' }
  );

  // Cota horizontal inferior: Enverga Inferior (Pipa)
  if (cfg.modelType === 'pipa') {
    const hBotA = mapCm([-geom.bottomHalfSpanCm, geom.heightCm + 1.05]);
    const hBotB = mapCm([geom.bottomHalfSpanCm, geom.heightCm + 1.05]);
    doc.line(hBotA[0], hBotA[1], hBotB[0], hBotB[1]);
    doc.line(hBotA[0], hBotA[1] - 0.2, hBotA[0], hBotA[1] + 0.2);
    doc.line(hBotB[0], hBotB[1] - 0.2, hBotB[0], hBotB[1] + 0.2);
    doc.text(
      `Enverga Inf. Aberta: ${fmtCm(cfg.bottomSpanCm)} (Vareta ${fmtCm(cfg.bottomRod.lengthCm)} · ${cfg.bottomRod.thicknessMm}mm)`,
      (hBotA[0] + hBotB[0]) * 0.5,
      hBotA[1] + 0.42,
      { align: 'center' }
    );
  }
}

/**
 * Gera o MOLDE DE PAPEL EM ESCALA REAL 1:1 COM BAINHA EXTERNA E BAINHA ENTRE TACOS.
 */
export function buildPipaMolde1to1Pdf(
  cfg: PipaConfig,
  nome: string,
  mode: 'whole' | 'a4' | 'a3' = 'whole'
): Blob {
  const safeName = (nome || 'Molde Pipa').trim();
  const geom = computePipaGeometry(cfg);
  const bainha = Math.max(0, cfg.bainhaCm || 0);
  const tacoSeamCm = Math.max(0, cfg.tacoSeamCm ?? 0.5);

  const tightCanvas = document.createElement('canvas');
  const pxScale = 24;
  renderPipaToCanvas(
    tightCanvas,
    cfg,
    Math.max(300, Math.round(geom.widthCm * pxScale)),
    Math.max(300, Math.round(geom.paperHeightCm * pxScale)),
    {
      showRods: false,
      showBainha: false,
      showRabiola: false,
      showDimensions: false,
      transparentOutside: true,
      exactPaperBox: true,
      showNumbers: cfg.artMode === 'taqueado',
      skipLinearOverlay:
        cfg.artworkOverlay?.styleMode === 'vector_linear' &&
        Boolean(cfg.artworkOverlay.vectorPaths?.length),
    }
  );
  const artDataUrl = tightCanvas.toDataURL('image/png');

  if (mode === 'whole') {
    const pw = Math.max(24, geom.widthCm + bainha * 2 + MARGIN_CM * 2 + 7.5);
    const ph = Math.max(30, geom.heightCm + bainha * 2 + MARGIN_CM * 2 + 7.5);
    const doc = new jsPDF({
      orientation: pw > ph ? 'l' : 'p',
      unit: 'cm',
      format: [pw, ph],
      compress: true,
    });
    doc.setProperties({ title: `${safeName} — Molde 1:1` });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${safeName} — Molde 1:1 (${fmtCm(geom.heightCm)} × ${fmtCm(geom.widthCm)} · Bainha ext. ${fmtCm(bainha)} · Entre tacos ${fmtSeam(tacoSeamCm)})`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Linha preta grossa: corte externo c/ bainha | Linha azul tracejada: dobra útil e bainha de colagem entre tacos. Imprimir em 100%.',
      MARGIN_CM,
      MARGIN_CM + 0.9
    );

    const cx = pw * 0.5;
    const originY = MARGIN_CM + 2.0 + bainha;
    const mapCm = ([xCm, yCm]: [number, number]): [number, number] => [cx + xCm, originY + yCm];

    drawPipaVectorOverlay(doc, cfg, geom, mapCm, { drawArtworkRaster: artDataUrl, drawBainha: true });

    const rx = cx + geom.widthCm * 0.5 + bainha + 1.0;
    doc.setDrawColor(...RULER_RGB);
    doc.setLineWidth(0.025);
    doc.line(rx, originY + geom.paperTopYCm, rx, originY + geom.heightCm);
    doc.line(rx - 0.25, originY + geom.paperTopYCm, rx + 0.25, originY + geom.paperTopYCm);
    doc.line(rx - 0.25, originY + geom.heightCm, rx + 0.25, originY + geom.heightCm);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...RULER_RGB);
    doc.text(`Papel útil: ${fmtCm(geom.paperHeightCm)}`, rx + 0.35, originY + geom.paperTopYCm + geom.paperHeightCm * 0.5);

    const by = originY + geom.heightCm + bainha + 1.3;
    doc.line(cx - geom.widthCm * 0.5, by, cx + geom.widthCm * 0.5, by);
    doc.line(cx - geom.widthCm * 0.5, by - 0.25, cx - geom.widthCm * 0.5, by + 0.25);
    doc.line(cx + geom.widthCm * 0.5, by - 0.25, cx + geom.widthCm * 0.5, by + 0.25);
    doc.text(`Envergadura útil: ${fmtCm(geom.widthCm)} (+ bainha ${fmtCm(bainha * 2)})`, cx, by - 0.2, { align: 'center' });

    return doc.output('blob');
  }

  return renderTiled1to1Document(
    `Mapa de Montagem 1:1 — ${safeName}`,
    `Bainha ext.: ${fmtCm(bainha)} · Entre tacos: ${fmtSeam(tacoSeamCm)}`,
    mode,
    {
      minX: -geom.widthCm * 0.5 - bainha - 0.5,
      minY: geom.paperTopYCm - bainha - 0.5,
      width: geom.widthCm + bainha * 2 + 1.0,
      height: geom.paperHeightCm + bainha * 2 + 1.0,
    },
    geom.outlineCm,
    (doc, mapCm) => drawPipaVectorOverlay(doc, cfg, geom, mapCm, { drawArtworkRaster: artDataUrl, drawBainha: true }),
    (idx, total, r, rows, c, cols) =>
      `${safeName} — Molde Folha ${idx}/${total} (Lin ${r + 1}/${rows}, Col ${c + 1}/${cols}) · Bainha ${fmtCm(bainha)} / Taco ${fmtSeam(tacoSeamCm)}`
  );
}

/**
 * Gera o MOLDE DA FORMA DE PIPA (GABARITO DE ARMAÇÃO PARA MADEIRA/MDF/PAPELÃO) EM ESCALA REAL 1:1.
 * Inclui canaletas na espessura real de cada vareta, pontos de preguinhos/batentes e cotas exatas de Bico/Caixa/Baixo/Enverga.
 */
export function buildPipaForma1to1Pdf(
  cfg: PipaConfig,
  nome: string,
  mode: 'whole' | 'a4' | 'a3' = 'whole'
): Blob {
  const safeName = (nome || 'Forma Pipa').trim();
  const geom = computePipaGeometry(cfg);
  const modelLabel = cfg.modelType === 'raia' ? 'RAIA' : cfg.modelType === 'peixinho' ? 'PEIXINHO' : 'PIPA';

  if (mode === 'whole') {
    const pw = Math.max(26, geom.widthCm + MARGIN_CM * 2 + 10.5);
    const ph = Math.max(32, geom.heightCm + MARGIN_CM * 2 + 8.5);
    const doc = new jsPDF({
      orientation: pw > ph ? 'l' : 'p',
      unit: 'cm',
      format: [pw, ph],
      compress: true,
    });
    doc.setProperties({ title: `${safeName} — Molde da Forma de Pipa 1:1` });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.8);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `FORMA DE ${modelLabel} 1:1 (GABARITO P/ MADEIRA/MDF) — ${safeName}`,
      MARGIN_CM,
      MARGIN_CM + 0.4
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Bico ${fmtCm(geom.bicoCm)}${cfg.modelType === 'pipa' ? ` · Caixa ${fmtCm(geom.caixaCm)} · Baixo ${fmtCm(geom.rabetaCm)}` : ` · Inf. ${fmtCm(geom.rabetaCm)}`} | Alvos ⊕: posicionar preguinhos/batentes e canaletas das varetas em 100%.`,
      MARGIN_CM,
      MARGIN_CM + 0.92
    );

    const cx = pw * 0.5;
    const originY = MARGIN_CM + 2.8;
    const mapCm = ([xCm, yCm]: [number, number]): [number, number] => [cx + xCm, originY + yCm];

    drawPipaFormaVector(doc, cfg, geom, mapCm);
    drawCalibrationBar10Cm(doc, MARGIN_CM, ph - MARGIN_CM + 0.2);

    return doc.output('blob');
  }

  return renderTiled1to1Document(
    `Forma de ${modelLabel} 1:1 (Gabarito p/ MDF) — ${safeName}`,
    `Bico ${fmtCm(geom.bicoCm)}${cfg.modelType === 'pipa' ? ` / Caixa ${fmtCm(geom.caixaCm)} / Baixo ${fmtCm(geom.rabetaCm)}` : ` / Inf. ${fmtCm(geom.rabetaCm)}`} · Canaletas + Pregos ⊕`,
    mode,
    {
      minX: -geom.widthCm * 0.5 - 3.6,
      minY: -2.0,
      width: geom.widthCm + 7.2,
      height: geom.heightCm + 4.2,
    },
    geom.frameOutlineCm,
    (doc, mapCm) => drawPipaFormaVector(doc, cfg, geom, mapCm),
    (idx, total, r, rows, c, cols) =>
      `${safeName} — FORMA 1:1 Folha ${idx}/${total} (Lin ${r + 1}/${rows}, Col ${c + 1}/${cols}) · Bico ${fmtCm(geom.bicoCm)}`
  );
}
