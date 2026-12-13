import { jsPDF } from 'jspdf';

/** Boilerplate 100% generico de desenho em PDF (jsPDF) — compartilhado entre
 * bandeiraPdf.ts e painelPdf.ts, sem nada especifico de bandeira ou painel. */

export function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!match) {
    return [200, 200, 200];
  }
  return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
}

export function ptToCm(pt: number): number {
  return (pt / 72) * 2.54;
}

export function formatCm(value: number): string {
  const n = Number(value);
  const text = Number.isFinite(n) ? n.toFixed(1).replace(/\.0$/, '').replace('.', ',') : '0';
  return `${text} cm`;
}

export const TEXT_DARK: [number, number, number] = [17, 24, 39];
export const TEXT_BODY: [number, number, number] = [55, 65, 81];
export const TEXT_MUTED: [number, number, number] = [107, 114, 128];
export const BORDER_LIGHT: [number, number, number] = [229, 231, 235];
export const BG_LIGHT: [number, number, number] = [249, 250, 251];

export const MARGIN_CM = 1.4;

/** Legenda no topo da pagina de desenho: titulo a esquerda, subtitulo a
 * direita, linha divisoria embaixo. */
export function drawCaption(doc: jsPDF, pageWidthCm: number, title: string, subtitle: string): void {
  const contentX = MARGIN_CM;
  const contentW = pageWidthCm - MARGIN_CM * 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...TEXT_DARK);
  doc.text(title, contentX, MARGIN_CM + 0.42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_BODY);
  doc.text(subtitle, contentX + contentW, MARGIN_CM + 0.42, { align: 'right' });
  doc.setDrawColor(...BORDER_LIGHT);
  doc.setLineWidth(0.01);
  doc.line(contentX, MARGIN_CM + 0.6, contentX + contentW, MARGIN_CM + 0.6);
}

/** Desenha marca d'agua (logo do sistema ou do cliente) de forma sutil em PDFs
 * com unidade em centimetros ou milimetros, preservando proporcao da imagem. */
export function drawPdfWatermark(
  doc: jsPDF,
  dataUrl: string | null | undefined,
  centerX: number,
  centerY: number,
  maxBoxSize: number,
  opacity = 0.14
): void {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
  try {
    const props = doc.getImageProperties(dataUrl);
    const iw = Math.max(1, props.width || 1);
    const ih = Math.max(1, props.height || 1);
    const scale = Math.min(maxBoxSize / iw, maxBoxSize / ih);
    const w = iw * scale;
    const h = ih * scale;
    doc.saveGraphicsState();
    const docWithGState = doc as unknown as {
      GState?: new (opts: { opacity: number }) => unknown;
      setGState?: (gs: unknown) => void;
    };
    const GStateCtor =
      docWithGState.GState ??
      (doc as unknown as { constructor?: { GState?: new (opts: { opacity: number }) => unknown } }).constructor?.GState;
    if (GStateCtor && typeof docWithGState.setGState === 'function') {
      docWithGState.setGState(new GStateCtor({ opacity }));
    }
    const format = dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
    doc.addImage(dataUrl, format, centerX - w / 2, centerY - h / 2, w, h);
    doc.restoreGraphicsState();
  } catch {
    // Nunca trava a geracao do PDF se uma logo tiver metadado inesperado
  }
}
