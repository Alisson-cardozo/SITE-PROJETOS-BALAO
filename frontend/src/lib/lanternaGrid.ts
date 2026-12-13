/**
 * Grade de lanternagem de bojo: cada CELULA da grade e 1 lanterna de verdade
 * (nao tem conversao de cm/taco/folha, ao contrario de bandeiraImage.ts) —
 * largura = gomos x lanternas por gomo (o balao INTEIRO, gomo a gomo, lado a
 * lado), altura = lanternas subindo.
 */

/** Teto de seguranca (mesma ordem de grandeza do limite de bandeira/painel)
 * pra nao travar o navegador com uma grade gigante. */
export const MAX_LANTERNA_SIDE = 320;
export const MAX_LANTERNA_CELLS = 45000;

export interface LanternaGridSize {
  widthPx: number;
  heightPx: number;
}

export function computeLanternaGridSize(gomos: number, lanternasPorGomo: number, lanternasSubindo: number): LanternaGridSize {
  const widthPx = Math.max(0, Math.floor(gomos) || 0) * Math.max(0, Math.floor(lanternasPorGomo) || 0);
  const heightPx = Math.max(0, Math.floor(lanternasSubindo) || 0);
  return { widthPx, heightPx };
}

export function lanternaGridSizeExceedsLimit(size: LanternaGridSize): boolean {
  if (size.widthPx <= 0 || size.heightPx <= 0) {
    return false;
  }
  return size.widthPx > MAX_LANTERNA_SIDE || size.heightPx > MAX_LANTERNA_SIDE || size.widthPx * size.heightPx > MAX_LANTERNA_CELLS;
}

/** Resolucao maxima de TRABALHO da imagem de origem antes de amostrar pra
 * grade (mesma ideia de bandeiraImage.ts — nao decodifica foto gigante pixel
 * a pixel em JS). */
const MAX_SOURCE_DIMENSION = 2000;

/**
 * Le um projeto pronto (PNG/JPG) em resolucao nativa SEM borrar nem misturar
 * cores (imageSmoothingEnabled = false, 1 pixel = 1 lanterna) — igual ao
 * "Importar projeto pronto" da Bandeira. Pixels transparentes viram #000000
 * ("sem lanterna").
 */
export async function readLanternaNativePixelGrid(
  file: File,
  maxSide: number = MAX_LANTERNA_SIDE
): Promise<{ widthPx: number; heightPx: number; colors: string[] }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const nextImage = new Image();
      nextImage.onload = () => resolve(nextImage);
      nextImage.onerror = () => reject(new Error('Nao foi possivel ler a imagem.'));
      nextImage.src = objectUrl;
    });

    let w = Math.max(1, img.naturalWidth || img.width || 64);
    let h = Math.max(1, img.naturalHeight || img.height || 16);

    if (w > maxSide || h > maxSide || w * h > MAX_LANTERNA_CELLS) {
      const sideScale = maxSide / Math.max(w, h);
      const areaScale = Math.sqrt(MAX_LANTERNA_CELLS / (w * h));
      const scale = Math.min(1, sideScale, areaScale);
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Nao foi possivel criar o canvas de leitura.');

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, w, h);

    const data = ctx.getImageData(0, 0, w, h).data;
    const colors = new Array<string>(w * h);
    for (let i = 0; i < w * h; i += 1) {
      const offset = i * 4;
      const a = data[offset + 3];
      if (a < 128) {
        colors[i] = '#000000';
      } else {
        const r = data[offset];
        const g = data[offset + 1];
        const b = data[offset + 2];
        colors[i] = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
      }
    }

    return { widthPx: w, heightPx: h, colors };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Le um arquivo de imagem (PNG/JPG/etc — PDF ja deve ter sido convertido antes
 * via pdfToImage.ts) e amostra pra grade final (gomos x lanternas por gomo de
 * largura, lanternas subindo de altura) de forma NITIDA (sem borrar):
 * - Usa imageSmoothingEnabled = false na leitura
 * - Amostra o miolo central (25%..75%) de cada celula escolhendo a cor
 *   dominante real (em vez de fazer media de area que mistura linhas de grade
 *   e bordas vizinhas e deixa tudo borrado).
 * - Pixel transparente (alpha < 128) vira #000000 ("sem lanterna").
 */
export async function readLanternaPixelGridFromFile(file: File, targetWidthPx: number, targetHeightPx: number): Promise<string[]> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const nextImage = new Image();
      nextImage.onload = () => resolve(nextImage);
      nextImage.onerror = () => reject(new Error('Nao foi possivel ler a imagem.'));
      nextImage.src = objectUrl;
    });

    const naturalWidth = Math.max(1, image.naturalWidth);
    const naturalHeight = Math.max(1, image.naturalHeight);
    const capScale = Math.min(1, MAX_SOURCE_DIMENSION / Math.max(naturalWidth, naturalHeight));
    const sourceWidth = Math.max(targetWidthPx, Math.round(naturalWidth * capScale));
    const sourceHeight = Math.max(targetHeightPx, Math.round(naturalHeight * capScale));

    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = sourceWidth;
    sourceCanvas.height = sourceHeight;
    const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })!;
    sourceCtx.imageSmoothingEnabled = false;
    sourceCtx.drawImage(image, 0, 0, sourceWidth, sourceHeight);

    const sourceData = sourceCtx.getImageData(0, 0, sourceWidth, sourceHeight).data;

    const colors = new Array<string>(targetWidthPx * targetHeightPx);
    const cellW = sourceWidth / targetWidthPx;
    const cellH = sourceHeight / targetHeightPx;

    for (let ty = 0; ty < targetHeightPx; ty += 1) {
      const yStart = Math.floor((ty + 0.25) * cellH);
      const yEnd = Math.max(yStart + 1, Math.min(sourceHeight, Math.ceil((ty + 0.75) * cellH)));
      const yMid = Math.min(sourceHeight - 1, Math.floor((ty + 0.5) * cellH));

      for (let tx = 0; tx < targetWidthPx; tx += 1) {
        const xStart = Math.floor((tx + 0.25) * cellW);
        const xEnd = Math.max(xStart + 1, Math.min(sourceWidth, Math.ceil((tx + 0.75) * cellW)));
        const xMid = Math.min(sourceWidth - 1, Math.floor((tx + 0.5) * cellW));

        // 1:1 or tiny cells: pick exact center pixel with zero blur
        if (xEnd - xStart <= 2 && yEnd - yStart <= 2) {
          const offset = (yMid * sourceWidth + xMid) * 4;
          if (sourceData[offset + 3] < 128) {
            colors[ty * targetWidthPx + tx] = '#000000';
          } else {
            const r = sourceData[offset];
            const g = sourceData[offset + 1];
            const b = sourceData[offset + 2];
            colors[ty * targetWidthPx + tx] = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
          }
          continue;
        }

        // Larger cells: pick the most frequent crisp color bucket inside the center 50% core
        const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
        let opaqueCount = 0;
        let totalSamples = 0;

        for (let sy = yStart; sy < yEnd; sy += 1) {
          for (let sx = xStart; sx < xEnd; sx += 1) {
            totalSamples += 1;
            const offset = (sy * sourceWidth + sx) * 4;
            if (sourceData[offset + 3] < 128) {
              continue;
            }
            opaqueCount += 1;
            const r = sourceData[offset];
            const g = sourceData[offset + 1];
            const b = sourceData[offset + 2];
            // Quantize to 5-bit buckets (step 8) so slight JPG compression noise groups together cleanly
            const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
            const entry = buckets.get(key);
            if (entry) {
              entry.count += 1;
              entry.r += r;
              entry.g += g;
              entry.b += b;
            } else {
              buckets.set(key, { count: 1, r, g, b });
            }
          }
        }

        if (opaqueCount === 0 || opaqueCount < totalSamples * 0.25) {
          colors[ty * targetWidthPx + tx] = '#000000';
          continue;
        }

        let best: { count: number; r: number; g: number; b: number } | null = null;
        for (const entry of buckets.values()) {
          if (!best || entry.count > best.count) {
            best = entry;
          }
        }
        if (!best) {
          colors[ty * targetWidthPx + tx] = '#000000';
          continue;
        }
        const r = Math.round(best.r / best.count);
        const g = Math.round(best.g / best.count);
        const b = Math.round(best.b / best.count);
        colors[ty * targetWidthPx + tx] = `#${[r, g, b].map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')).join('')}`;
      }
    }

    return colors;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Upscale de trabalho pro PNG gerado a partir da grade — 1 lanterna = 1px
 * ficaria borrado/serrilhado demais como textura enrolada num balao 3D. */
const RENDER_TARGET_LONG_SIDE = 1024;

/**
 * Rasteriza a grade de lanternagem (colors/gridWidth/gridHeight, ja salva ou
 * ainda na tela) num PNG — usado pra "Usar Lanternagem de Bojo" no preview 3D
 * (3D e Fotos), pendurada como franja separada embaixo do bojo. Preto nunca e
 * desenhado (nem opaco nem transparente-alpha) — com `transparentBackground`
 * o pixel fica com alpha 0 de verdade (canvas comeca transparente por
 * padrao), pra a franja deixar ver o fundo escuro entre as lanternas em vez
 * de aparecer como um pano solido preto colado no balao.
 */
export async function renderLanternaGridToImageFile(
  colors: string[],
  gridWidth: number,
  gridHeight: number,
  options: { bolinha?: boolean; filename?: string; transparentBackground?: boolean } = {}
): Promise<File> {
  if (gridWidth <= 0 || gridHeight <= 0) {
    throw new Error('Grade de lanternagem vazia.');
  }
  const scale = Math.max(1, Math.min(10, Math.round(RENDER_TARGET_LONG_SIDE / Math.max(gridWidth, gridHeight))));
  const canvas = document.createElement('canvas');
  canvas.width = gridWidth * scale;
  canvas.height = gridHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Nao foi possivel preparar a imagem da lanternagem.');
  }
  if (!options.transparentBackground) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  for (let y = 0; y < gridHeight; y += 1) {
    for (let x = 0; x < gridWidth; x += 1) {
      const hex = colors[y * gridWidth + x];
      if (!hex || hex.toLowerCase() === '#000000') {
        continue;
      }
      ctx.fillStyle = hex;
      if (options.bolinha) {
        const cx = x * scale + scale / 2;
        const cy = y * scale + scale / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0.5, scale * 0.42), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('Nao foi possivel gerar a imagem da lanternagem.');
  }
  return new File([blob], options.filename || 'lanternagem-de-bojo.png', { type: 'image/png' });
}
