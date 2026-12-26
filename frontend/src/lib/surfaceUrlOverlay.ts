import { api } from './api';
import { vectorizeArtworkImage } from './lequeEngine';
import type { GaiolaPratoState, SurfaceUrlOverlayConfig } from '../types';

export type OverlaySurfaceKey = 'prato' | 'gaiola_side' | 'gaiola_hat' | 'cesto_cup';

interface RawUrlCacheEntry {
  status: 'loading' | 'ready' | 'error';
  dataUrl?: string;
  error?: string;
  promise?: Promise<string>;
}

export interface ProcessedSurfaceOverlayEntry {
  status: 'loading' | 'ready' | 'error';
  img?: HTMLImageElement;
  dataUrl?: string;
  aspectRatio: number;
  vectorPaths?: Array<{ points: Array<[number, number]>; closed: boolean }>;
  error?: string;
}

export interface OverlayDrawBox {
  cx: number;
  cy: number;
  drawW: number;
  drawH: number;
  rotationRad: number;
  usableW: number;
  usableH: number;
}

const rawCache = new Map<string, RawUrlCacheEntry>();
const processedCache = new Map<string, ProcessedSurfaceOverlayEntry>();
const processedPromises = new Map<string, Promise<ProcessedSurfaceOverlayEntry>>();
const listeners = new Set<() => void>();

let overlayRevision = 0;

function notifyOverlaySubscribers() {
  overlayRevision += 1;
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeSurfaceOverlayUpdates(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getSurfaceOverlayRevision(): number {
  return overlayRevision;
}

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem('plotter_token');
  } catch {
    return null;
  }
}

export function createDefaultSurfaceUrlOverlay(sourceUrl = ''): SurfaceUrlOverlayConfig {
  return {
    sourceUrl,
    styleMode: 'vector_color',
    colorCount: 6,
    showContours: true,
    outlineWidth: 2,
    removeWhiteBg: true,
    bgTolerance: 34,
    layerOrder: 'front',
    contourEnabled: false,
    contourColor: '#000000',
    contourWidth: 5,
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
    scale: 1,
    scaleX: 1,
    scaleY: 1,
    fitMode: 'free',
    offsetX: 0,
    offsetY: 0,
    rotationDeg: 0,
  };
}

function normalizeCrop(crop?: SurfaceUrlOverlayConfig['crop']) {
  const top = Math.max(0, Math.min(0.45, Number(crop?.top) || 0));
  const right = Math.max(0, Math.min(0.45, Number(crop?.right) || 0));
  const bottom = Math.max(0, Math.min(0.45, Number(crop?.bottom) || 0));
  const left = Math.max(0, Math.min(0.45, Number(crop?.left) || 0));
  return { top, right, bottom, left };
}

function makeProcessedKey(cfg: SurfaceUrlOverlayConfig): string {
  const crop = normalizeCrop(cfg.crop);
  return [
    cfg.sourceUrl.trim(),
    cfg.styleMode,
    cfg.colorCount,
    cfg.showContours ? '1' : '0',
    cfg.outlineWidth,
    cfg.removeWhiteBg ? '1' : '0',
    cfg.bgTolerance ?? 34,
    crop.top.toFixed(3),
    crop.right.toFixed(3),
    crop.bottom.toFixed(3),
    crop.left.toFixed(3),
    cfg.contourEnabled ? '1' : '0',
    cfg.contourColor ?? '#000000',
    cfg.contourWidth ?? 5,
  ].join('|');
}

function decodeHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao decodificar imagem da URL.'));
    img.src = src;
  });
}

async function stripNearWhiteBackground(dataUrl: string, tolerance = 34): Promise<string> {
  const img = await decodeHtmlImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width || 512;
  canvas.height = img.naturalHeight || img.height || 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const tol = Math.max(8, Math.min(95, tolerance));
  const softRange = 18;

  const total = w * h;
  const isNearBg = (idx: number): boolean => {
    const o = idx * 4;
    const a = data[o + 3];
    if (a < 16) return true;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const lumMin = Math.min(r, g, b);
    const sat = Math.max(r, g, b) - lumMin;
    return lumMin >= 255 - tol && sat <= tol * 0.9;
  };

  const bgVisited = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;
  const pushEdge = (x: number, y: number) => {
    const idx = y * w + x;
    if (!bgVisited[idx] && isNearBg(idx)) {
      bgVisited[idx] = 1;
      stack[top++] = idx;
    }
  };
  for (let x = 0; x < w; x += 1) {
    pushEdge(x, 0);
    pushEdge(x, h - 1);
  }
  for (let y = 0; y < h; y += 1) {
    pushEdge(0, y);
    pushEdge(w - 1, y);
  }
  while (top > 0) {
    const idx = stack[--top];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) {
      const n = idx - 1;
      if (!bgVisited[n] && isNearBg(n)) {
        bgVisited[n] = 1;
        stack[top++] = n;
      }
    }
    if (x + 1 < w) {
      const n = idx + 1;
      if (!bgVisited[n] && isNearBg(n)) {
        bgVisited[n] = 1;
        stack[top++] = n;
      }
    }
    if (y > 0) {
      const n = idx - w;
      if (!bgVisited[n] && isNearBg(n)) {
        bgVisited[n] = 1;
        stack[top++] = n;
      }
    }
    if (y + 1 < h) {
      const n = idx + w;
      if (!bgVisited[n] && isNearBg(n)) {
        bgVisited[n] = 1;
        stack[top++] = n;
      }
    }
  }

  for (let i = 0; i < total; i += 1) {
    const o = i * 4;
    if (bgVisited[i]) {
      data[o + 3] = 0;
    } else {
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const lumMin = Math.min(r, g, b);
      const sat = Math.max(r, g, b) - lumMin;
      if (lumMin >= 255 - softRange && sat <= 14) {
        data[o + 3] = Math.round(data[o + 3] * ((255 - lumMin) / softRange));
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

async function applyCropAndContour(
  dataUrl: string,
  cropRaw: SurfaceUrlOverlayConfig['crop'],
  contourEnabled: boolean,
  contourColor: string,
  contourWidth: number
): Promise<string> {
  const crop = normalizeCrop(cropRaw);
  const hasCrop = crop.top > 0.002 || crop.right > 0.002 || crop.bottom > 0.002 || crop.left > 0.002;
  const hasContour = Boolean(contourEnabled && contourWidth > 0.3);
  if (!hasCrop && !hasContour) return dataUrl;

  const img = await decodeHtmlImage(dataUrl);
  const iw = img.naturalWidth || img.width || 512;
  const ih = img.naturalHeight || img.height || 512;

  const sx = Math.round(iw * crop.left);
  const sy = Math.round(ih * crop.top);
  const sw = Math.max(16, Math.round(iw * (1 - crop.left - crop.right)));
  const sh = Math.max(16, Math.round(ih * (1 - crop.top - crop.bottom)));

  // Pad proporcional ao tamanho real da imagem para contorno uniforme em alta resolucao
  const strokePx = hasContour ? Math.max(2, Math.round((contourWidth * Math.max(sw, sh)) / 240)) : 0;
  const pad = hasContour ? strokePx + 4 : 0;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = sw + pad * 2;
  outCanvas.height = sh + pad * 2;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return dataUrl;

  if (hasContour) {
    // Gera silhueta solida na cor do contorno e aplica em volta
    const tintCanvas = document.createElement('canvas');
    tintCanvas.width = sw;
    tintCanvas.height = sh;
    const tCtx = tintCanvas.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      tCtx.globalCompositeOperation = 'source-in';
      tCtx.fillStyle = contourColor || '#000000';
      tCtx.fillRect(0, 0, sw, sh);

      const steps = 16;
      for (let i = 0; i < steps; i += 1) {
        const ang = (i / steps) * Math.PI * 2;
        outCtx.drawImage(
          tintCanvas,
          pad + Math.cos(ang) * strokePx,
          pad + Math.sin(ang) * strokePx
        );
      }
      if (strokePx >= 6) {
        const innerR = strokePx * 0.52;
        for (let i = 0; i < 8; i += 1) {
          const ang = (i / 8) * Math.PI * 2;
          outCtx.drawImage(
            tintCanvas,
            pad + Math.cos(ang) * innerR,
            pad + Math.sin(ang) * innerR
          );
        }
      }
    }
  }

  outCtx.drawImage(img, sx, sy, sw, sh, pad, pad, sw, sh);
  return outCanvas.toDataURL('image/png');
}

/**
 * Le uma imagem selecionada do celular ou computador e retorna um dataURL
 * redimensionado (max 1400 px) para manter a renderizacao e salvamento rapidos.
 */
export async function readImageFileAsDataUrl(file: File, maxDim = 1400): Promise<string> {
  if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name)) {
    throw new Error('Selecione um arquivo de imagem válido (PNG, JPG, WEBP ou GIF).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await decodeHtmlImage(objectUrl);
    const natW = Math.max(1, img.naturalWidth || 1);
    const natH = Math.max(1, img.naturalHeight || 1);
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Falha ao processar a imagem no navegador.');
    ctx.drawImage(img, 0, 0, w, h);
    const keepAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/svg+xml';
    return keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function fetchRawUrlDataUrl(sourceUrl: string, token?: string | null): Promise<string> {
  const cleanUrl = sourceUrl.trim();
  if (!cleanUrl) throw new Error('Informe a URL ou envie uma imagem do dispositivo.');
  if (cleanUrl.startsWith('data:image/')) {
    rawCache.set(cleanUrl, { status: 'ready', dataUrl: cleanUrl });
    return cleanUrl;
  }
  const existing = rawCache.get(cleanUrl);
  if (existing?.status === 'ready' && existing.dataUrl) return existing.dataUrl;
  if (existing?.promise) return existing.promise;

  const effectiveToken = token || getStoredAuthToken();
  if (!effectiveToken) {
    throw new Error('Faça login para buscar imagem externa.');
  }

  const promise = api
    .fetchImageUrl(cleanUrl, effectiveToken)
    .then((res) => {
      rawCache.set(cleanUrl, { status: 'ready', dataUrl: res.dataUrl });
      return res.dataUrl;
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar imagem pela URL.';
      rawCache.set(cleanUrl, { status: 'error', error: msg });
      throw new Error(msg);
    });

  rawCache.set(cleanUrl, { status: 'loading', promise });
  return promise;
}

export async function ensureSurfaceOverlayProcessed(
  cfg: SurfaceUrlOverlayConfig,
  token?: string | null
): Promise<ProcessedSurfaceOverlayEntry> {
  const cleanUrl = cfg.sourceUrl?.trim();
  if (!cleanUrl) {
    return { status: 'error', aspectRatio: 1, error: 'URL vazia.' };
  }

  const key = makeProcessedKey(cfg);
  const cached = processedCache.get(key);
  if (cached?.status === 'ready' && cached.img) return cached;

  const inflight = processedPromises.get(key);
  if (inflight) return inflight;

  const promise = (async (): Promise<ProcessedSurfaceOverlayEntry> => {
    try {
      const rawDataUrl = await fetchRawUrlDataUrl(cleanUrl, token);
      let finalDataUrl = rawDataUrl;
      let vectorPaths: Array<{ points: Array<[number, number]>; closed: boolean }> | undefined;

      if (cfg.styleMode !== 'original') {
        const res = await vectorizeArtworkImage(rawDataUrl, Math.max(2, Math.min(16, cfg.colorCount || 6)), {
          showContours: cfg.showContours,
          outlineOnly: cfg.styleMode === 'vector_linear',
          outlineWidth: Math.max(0.5, cfg.outlineWidth || 2),
        });
        if (res?.dataUrl) {
          finalDataUrl = res.dataUrl;
          vectorPaths = res.vectorPaths;
        }
      }

      if (cfg.removeWhiteBg) {
        finalDataUrl = await stripNearWhiteBackground(finalDataUrl, cfg.bgTolerance ?? 34);
      }

      finalDataUrl = await applyCropAndContour(
        finalDataUrl,
        cfg.crop,
        Boolean(cfg.contourEnabled),
        cfg.contourColor || '#000000',
        cfg.contourWidth ?? 5
      );

      const img = await decodeHtmlImage(finalDataUrl);
      const aspectRatio =
        img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;

      const readyEntry: ProcessedSurfaceOverlayEntry = {
        status: 'ready',
        img,
        dataUrl: finalDataUrl,
        aspectRatio,
        vectorPaths,
      };
      processedCache.set(key, readyEntry);
      processedPromises.delete(key);
      notifyOverlaySubscribers();
      return readyEntry;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar imagem da URL.';
      const errEntry: ProcessedSurfaceOverlayEntry = {
        status: 'error',
        aspectRatio: cfg.aspectRatio || 1,
        error: msg,
      };
      processedCache.set(key, errEntry);
      processedPromises.delete(key);
      notifyOverlaySubscribers();
      return errEntry;
    }
  })();

  processedCache.set(key, { status: 'loading', aspectRatio: cfg.aspectRatio || 1 });
  processedPromises.set(key, promise);
  return promise;
}

export function getCachedSurfaceOverlayEntry(
  cfg?: SurfaceUrlOverlayConfig | null,
  autoTriggerLoad = true,
  token?: string | null
): ProcessedSurfaceOverlayEntry | null {
  if (!cfg || !cfg.sourceUrl?.trim()) return null;
  const key = makeProcessedKey(cfg);
  const existing = processedCache.get(key);
  if (existing) return existing;
  if (autoTriggerLoad) {
    void ensureSurfaceOverlayProcessed(cfg, token);
  }
  return { status: 'loading', aspectRatio: cfg.aspectRatio || 1 };
}

export async function preloadStateSurfaceOverlays(
  state?: GaiolaPratoState | null,
  token?: string | null
): Promise<void> {
  if (!state?.surfaceOverlays) return;
  const entries = Object.values(state.surfaceOverlays).filter(
    (ov): ov is SurfaceUrlOverlayConfig => Boolean(ov && ov.sourceUrl?.trim())
  );
  if (entries.length === 0) return;
  await Promise.allSettled(entries.map((ov) => ensureSurfaceOverlayProcessed(ov, token)));
}

/** Calcula retangulo exato de desenho da imagem em pixels do canvas (compartilhado entre render e mouse). */
export function getSurfaceOverlayDrawBox(
  surface: OverlaySurfaceKey,
  state: GaiolaPratoState,
  widthPx: number,
  heightPx = widthPx,
  padRatio = 0.06
): OverlayDrawBox | null {
  const ov = state.surfaceOverlays?.[surface];
  if (!ov || !ov.sourceUrl?.trim()) return null;
  const entry = getCachedSurfaceOverlayEntry(ov, false);
  const aspect = entry?.aspectRatio || ov.aspectRatio || 1;
  const usableW = widthPx * (1 - padRatio * 2);
  const usableH = heightPx * (1 - padRatio * 2);
  const scale = Math.max(0.1, Math.min(6, ov.scale || 1));
  const scaleX = Math.max(0.15, Math.min(6, ov.scaleX ?? 1));
  const scaleY = Math.max(0.15, Math.min(6, ov.scaleY ?? 1));

  let drawW: number;
  let drawH: number;

  if (ov.fitMode === 'fill') {
    // Preenche 100% da largura e altura da superficie (ex: contorno inteiro do biscoito)
    drawW = usableW * scale * scaleX;
    drawH = usableH * scale * scaleY;
  } else {
    // Ajusta mantendo proporcao real da imagem dentro da superficie, com estique opcional em X/Y
    const minDim = Math.min(usableW, usableH);
    drawW = minDim * scale;
    drawH = drawW / Math.max(0.1, aspect);
    if (drawH > usableH * scale && aspect < 1) {
      drawH = usableH * scale;
      drawW = drawH * aspect;
    }
    if (surface === 'prato' || surface === 'gaiola_hat') {
      if (Math.max(drawW, drawH) < minDim * scale * 0.92) {
        const k = (minDim * scale) / Math.max(drawW, drawH);
        drawW *= k;
        drawH *= k;
      }
    }
    drawW *= scaleX;
    drawH *= scaleY;
  }

  const cx = widthPx * 0.5 + (ov.offsetX || 0) * (usableW * 0.5);
  const cy = heightPx * 0.5 - (ov.offsetY || 0) * (usableH * 0.5);
  const rotationRad = ((ov.rotationDeg || 0) * Math.PI) / 180;

  return { cx, cy, drawW, drawH, rotationRad, usableW, usableH };
}

/**
 * Desenha a imagem vetorizada por URL dentro da superficie (respeitando clipping/escala/rotacao).
 */
export function drawSurfaceUrlOverlay(
  ctx: CanvasRenderingContext2D,
  surface: OverlaySurfaceKey,
  state: GaiolaPratoState,
  widthPx: number,
  heightPx = widthPx,
  padRatio = 0.06
): boolean {
  const ov = state.surfaceOverlays?.[surface];
  if (!ov || !ov.sourceUrl?.trim()) return false;

  const entry = getCachedSurfaceOverlayEntry(ov, true);
  if (!entry || entry.status !== 'ready' || !entry.img) return false;

  const box = getSurfaceOverlayDrawBox(surface, state, widthPx, heightPx, padRatio);
  if (!box) return false;

  ctx.save();
  if (surface === 'gaiola_side' || surface === 'cesto_cup') {
    // Recorta estritamente dentro da area util da faixa para nao vazar na margem externa
    const padX = widthPx * padRatio;
    const padY = heightPx * padRatio;
    ctx.beginPath();
    ctx.rect(padX, padY, widthPx - padX * 2, heightPx - padY * 2);
    ctx.clip();
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(box.cx, box.cy);
  if (box.rotationRad) {
    ctx.rotate(box.rotationRad);
  }
  // Em modo fill sem rotacao, adiciona sangria de 2px (recortada pelo clip) para eliminar qualquer fenda subpixel na emenda 3D
  const bleed = ov.fitMode === 'fill' && !box.rotationRad ? 2 : 0;
  ctx.drawImage(
    entry.img,
    -(box.drawW + bleed) / 2,
    -(box.drawH + bleed) / 2,
    box.drawW + bleed,
    box.drawH + bleed
  );
  ctx.restore();
  return true;
}

/** Desenha o gizmo interativo de selecao/alcas de redimensionamento/rotacao quando ajustando com o mouse. */
export function drawOverlayTransformGizmo(
  ctx: CanvasRenderingContext2D,
  box: OverlayDrawBox,
  mode: 'transform' | 'crop',
  activeHandle?: string | null
) {
  ctx.save();
  ctx.translate(box.cx, box.cy);
  if (box.rotationRad) ctx.rotate(box.rotationRad);

  const hw = box.drawW / 2;
  const hh = box.drawH / 2;

  ctx.strokeStyle = mode === 'crop' ? '#f59e0b' : '#38bdf8';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(-hw, -hh, box.drawW, box.drawH);
  ctx.setLineDash([]);

  if (mode === 'crop') {
    const edges: Array<[string, number, number, number, number]> = [
      ['crop_top', -14, -hh - 3, 28, 6],
      ['crop_bottom', -14, hh - 3, 28, 6],
      ['crop_left', -hw - 3, -14, 6, 28],
      ['crop_right', hw - 3, -14, 6, 28],
    ];
    for (const [id, x, y, w, h] of edges) {
      ctx.fillStyle = activeHandle === id ? '#fbbf24' : '#f59e0b';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
  } else {
    // Haste e alca de rotacao no topo
    const rotY = -hh - 24;
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.lineTo(0, rotY);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, rotY, 7, 0, Math.PI * 2);
    ctx.fillStyle = activeHandle === 'rotate' ? '#fbbf24' : '#a855f7';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 4 cantos para aumentar/diminuir proporcionalmente
    const corners: Array<[string, number, number]> = [
      ['scale_nw', -hw, -hh],
      ['scale_ne', hw, -hh],
      ['scale_se', hw, hh],
      ['scale_sw', -hw, hh],
    ];
    for (const [id, cx, cy] of corners) {
      ctx.fillStyle = activeHandle === id ? '#fbbf24' : '#38bdf8';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.fillRect(cx - 5.5, cy - 5.5, 11, 11);
      ctx.strokeRect(cx - 5.5, cy - 5.5, 11, 11);
    }

    // 4 alcas laterais verdes para esticar altura ou largura de forma independente
    const sideHandles: Array<[string, number, number, number, number]> = [
      ['scale_n', -13, -hh - 3.5, 26, 7],
      ['scale_s', -13, hh - 3.5, 26, 7],
      ['scale_w', -hw - 3.5, -13, 7, 26],
      ['scale_e', hw - 3.5, -13, 7, 26],
    ];
    for (const [id, x, y, w, h] of sideHandles) {
      ctx.fillStyle = activeHandle === id ? '#fbbf24' : '#10b981';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
  }

  ctx.restore();
}

export type OverlayHandleHit =
  | 'move'
  | 'rotate'
  | 'scale_nw'
  | 'scale_ne'
  | 'scale_se'
  | 'scale_sw'
  | 'scale_n'
  | 'scale_s'
  | 'scale_e'
  | 'scale_w'
  | 'crop_top'
  | 'crop_right'
  | 'crop_bottom'
  | 'crop_left';

export function hitTestOverlayHandle(
  px: number,
  py: number,
  box: OverlayDrawBox,
  mode: 'transform' | 'crop'
): OverlayHandleHit | null {
  const dx = px - box.cx;
  const dy = py - box.cy;
  const cos = Math.cos(-box.rotationRad);
  const sin = Math.sin(-box.rotationRad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  const hw = box.drawW / 2;
  const hh = box.drawH / 2;

  if (mode === 'crop') {
    if (Math.abs(lx) <= 22 && Math.abs(ly + hh) <= 12) return 'crop_top';
    if (Math.abs(lx) <= 22 && Math.abs(ly - hh) <= 12) return 'crop_bottom';
    if (Math.abs(ly) <= 22 && Math.abs(lx + hw) <= 12) return 'crop_left';
    if (Math.abs(ly) <= 22 && Math.abs(lx - hw) <= 12) return 'crop_right';
    if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) return 'move';
    return null;
  }

  if (Math.hypot(lx, ly - (-hh - 24)) <= 13) return 'rotate';
  if (Math.hypot(lx + hw, ly + hh) <= 13) return 'scale_nw';
  if (Math.hypot(lx - hw, ly + hh) <= 13) return 'scale_ne';
  if (Math.hypot(lx - hw, ly - hh) <= 13) return 'scale_se';
  if (Math.hypot(lx + hw, ly - hh) <= 13) return 'scale_sw';
  if (Math.abs(lx) <= 18 && Math.abs(ly + hh) <= 11) return 'scale_n';
  if (Math.abs(lx) <= 18 && Math.abs(ly - hh) <= 11) return 'scale_s';
  if (Math.abs(ly) <= 18 && Math.abs(lx + hw) <= 11) return 'scale_w';
  if (Math.abs(ly) <= 18 && Math.abs(lx - hw) <= 11) return 'scale_e';
  if (Math.abs(lx) <= hw + 4 && Math.abs(ly) <= hh + 4) return 'move';
  return null;
}

/** Garante que nenhum dado pesado (base64/vectorPaths) seja gravado no banco para surfaceOverlays. */
export function sanitizeSurfaceOverlaysForSave(
  overlays?: Partial<Record<OverlaySurfaceKey, SurfaceUrlOverlayConfig>>
): Partial<Record<OverlaySurfaceKey, SurfaceUrlOverlayConfig>> | undefined {
  if (!overlays) return undefined;
  const out: Partial<Record<OverlaySurfaceKey, SurfaceUrlOverlayConfig>> = {};
  (Object.keys(overlays) as OverlaySurfaceKey[]).forEach((key) => {
    const ov = overlays[key];
    if (!ov || !ov.sourceUrl?.trim()) return;
    const crop = normalizeCrop(ov.crop);
    out[key] = {
      sourceUrl: ov.sourceUrl.trim(),
      styleMode: ov.styleMode || 'vector_color',
      colorCount: Math.max(2, Math.min(16, Number(ov.colorCount) || 6)),
      showContours: Boolean(ov.showContours),
      outlineWidth: Math.max(0.5, Math.min(6, Number(ov.outlineWidth) || 2)),
      removeWhiteBg: Boolean(ov.removeWhiteBg),
      bgTolerance: Math.max(5, Math.min(95, Number(ov.bgTolerance) || 34)),
      layerOrder: ov.layerOrder === 'back' ? 'back' : 'front',
      contourEnabled: Boolean(ov.contourEnabled),
      contourColor: ov.contourColor || '#000000',
      contourWidth: Math.max(1, Math.min(20, Number(ov.contourWidth) || 5)),
      crop,
      scale: Number(ov.scale) || 1,
      scaleX: ov.scaleX !== undefined ? Math.max(0.15, Math.min(6, Number(ov.scaleX) || 1)) : undefined,
      scaleY: ov.scaleY !== undefined ? Math.max(0.15, Math.min(6, Number(ov.scaleY) || 1)) : undefined,
      fitMode: ov.fitMode === 'fill' ? 'fill' : undefined,
      offsetX: Number(ov.offsetX) || 0,
      offsetY: Number(ov.offsetY) || 0,
      rotationDeg: Number(ov.rotationDeg) || 0,
      aspectRatio: ov.aspectRatio ? Math.round(ov.aspectRatio * 1000) / 1000 : undefined,
    };
  });
  return Object.keys(out).length > 0 ? out : undefined;
}
