import { api } from './api';
import {
  buildGomoGeometry,
  buildPlotterPdfBlob,
  buildPlotterTiledPdfBlob,
  coneHeightsToCuts,
  createDefaultTaqueamentoSettings,
  generateTaqueamento,
  planPlotterLayout,
  planPlotterTiledSheets,
  type BaseCatalogMold,
  type FreeModuleDef,
  type GomoGeometry,
  type PlotterLayout,
  type TaqueamentoResult,
} from './gomoWizardEngine';
import { detectRecommendedConeHeights } from './lequeEngine';
import { SECTION_COLORS } from './moldGeometry';
import type { MoldPlotterConfig, SolicitacaoPedido } from '../types';

/** Modelo base do catálogo (/data.json). */
export interface BaseModel {
  name?: string;
  perimeter: number[];
  heightAcum: number[];
  dist?: number[];
}

export interface ChatParte {
  tacosPorGomo: number;
  tacosSubindo: number;
  tamanhoTaco?: number;
}

export type SolicitacaoPrintFormat = 'plotter' | 'a4' | 'a3';

export interface SolicitacaoPrintOptions {
  formato?: SolicitacaoPrintFormat;
  rollWidthCm?: number;
  printMode?: 'economy' | 'whole';
  joinAllowanceCm?: number;
  incluirFatiados?: boolean;
}

export interface TaqueadoParams {
  base: BaseModel;
  modeloKey?: string;
  alturaCm: number;
  gomos: number;
  bainhaCm: number;
  nome: string;
  modelo: string;
  partes: ChatParte[];
  tipo: 'unico' | 'progressivo';
  tamanhoUnico: number;
}

const DEFAULT_BAINHA_TACO_CM = 0.5;
const DEFAULT_JOIN_ALLOWANCE_CM = 1;
const WATERMARK_URL = '/logo-watermark-v3.png';

/**
 * Monta a geometria, os módulos livres (de baixo para cima: boca -> bico)
 * e o planejamento padrão do sistema atual (`gomoWizardEngine`), respeitando
 * a largura da bobina e o modo escolhidos pelo cliente.
 */
export function buildWizardTaqueadoContext(
  p: TaqueadoParams,
  printOptions?: SolicitacaoPrintOptions
): {
  geom: GomoGeometry;
  taq: TaqueamentoResult;
  layout: PlotterLayout;
  tiledLayout: PlotterLayout;
  minRollWidthCm: number;
  rollWidthCm: number;
  printMode: 'economy' | 'whole';
  joinAllowanceCm: number;
  bainhaTacoCm: number;
  a4Sheets: number;
  a3Sheets: number;
} {
  if (!Array.isArray(p.base?.perimeter) || p.base.perimeter.length < 2) {
    throw new Error('Modelo sem curva válida para gerar o molde.');
  }

  const mold: BaseCatalogMold = {
    key: p.modeloKey || p.nome,
    name: p.base.name || p.nome,
    category: p.modelo || 'Modelado',
    perimeter: p.base.perimeter,
    heightAcum: p.base.heightAcum,
    dist: p.base.dist,
  };

  const geom = buildGomoGeometry(mold, p.alturaCm, p.gomos, p.bainhaCm);

  // Converte as partes do chat exatamente na ordem de baixo para cima (boca -> bico)
  const freeModules: FreeModuleDef[] = p.partes.map((parte, idx) => {
    const tacoH = Math.max(
      0.5,
      p.tipo === 'unico' ? (p.tamanhoUnico || 5) : (parte.tamanhoTaco ?? 5)
    );
    const subindo = Math.max(1, Math.round(parte.tacosSubindo) || 1);
    const cols = Math.max(1, Math.round(parte.tacosPorGomo) || 1);
    return {
      id: `chat_${idx}`,
      heightCm: subindo * tacoH,
      tacoHeightCm: tacoH,
      cols,
    };
  });

  const settings = createDefaultTaqueamentoSettings();
  settings.method = 'free';
  settings.bainhaTacoCm = DEFAULT_BAINHA_TACO_CM;
  settings.freeModules = freeModules;

  const taq = generateTaqueamento(geom, settings);
  const rec = detectRecommendedConeHeights(geom);
  const cuts = coneHeightsToCuts(rec.heights, geom.lengthCm);

  const minRollWidthCm = Math.ceil((geom.dimensions.larguraMaxGomoCm + 3.2) * 10) / 10;
  const requestedRoll = Number(printOptions?.rollWidthCm) || 90;
  const rollWidthCm = Math.max(minRollWidthCm, requestedRoll);
  const printMode: 'economy' | 'whole' = printOptions?.printMode === 'whole' ? 'whole' : 'economy';
  const joinAllowanceCm =
    typeof printOptions?.joinAllowanceCm === 'number' && Number.isFinite(printOptions.joinAllowanceCm)
      ? Math.max(0, Math.min(5, printOptions.joinAllowanceCm))
      : DEFAULT_JOIN_ALLOWANCE_CM;

  const layout = planPlotterLayout(geom, cuts, rollWidthCm, printMode, joinAllowanceCm);
  // Para A4/A3 fatiado, usa o mesmo modo escolhido (se 'whole', fatia o gomo inteiro; se 'economy', fatia por cone).
  const tiledLayout = planPlotterLayout(geom, cuts, rollWidthCm, printMode, joinAllowanceCm);
  const a4Sheets = planPlotterTiledSheets(geom, tiledLayout, 'a4').totalSheets;
  const a3Sheets = planPlotterTiledSheets(geom, tiledLayout, 'a3').totalSheets;

  return {
    geom,
    taq,
    layout,
    tiledLayout,
    minRollWidthCm,
    rollWidthCm,
    printMode,
    joinAllowanceCm,
    bainhaTacoCm: settings.bainhaTacoCm,
    a4Sheets,
    a3Sheets,
  };
}

/**
 * Gera o PDF em Escala 1:1 no mesmo padrão oficial do sistema atual (`GomoWizardWorkspace`).
 */
export async function buildTaqueadoBlob(
  p: TaqueadoParams,
  printOptions?: SolicitacaoPrintOptions
): Promise<Blob> {
  const { geom, taq, layout, bainhaTacoCm } = buildWizardTaqueadoContext(p, printOptions);
  const { blob } = await buildPlotterPdfBlob(
    p.nome,
    geom,
    taq,
    layout,
    bainhaTacoCm,
    WATERMARK_URL
  );
  return blob;
}

/**
 * Gera o PDF fatiado (A4 ou A3) em Escala 1:1 usando exatamente a mesma geometria
 * e o mesmo taqueamento de baixo para cima do sistema atual.
 */
export async function buildTaqueadoTiledBlob(
  p: TaqueadoParams,
  paper: 'a4' | 'a3',
  printOptions?: SolicitacaoPrintOptions
): Promise<Blob> {
  const { geom, taq, tiledLayout, bainhaTacoCm } = buildWizardTaqueadoContext(p, printOptions);
  return buildPlotterTiledPdfBlob(
    p.nome,
    geom,
    taq,
    tiledLayout,
    paper,
    bainhaTacoCm,
    WATERMARK_URL
  );
}

/** Dispara download direto no navegador para um Blob gerado. */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Gera os arquivos conforme as opções de bobina/impressão e converte para base64
 * quando necessário para envio por e-mail.
 */
export async function generateSolicitacaoPdfSet(
  p: TaqueadoParams,
  opts: Required<SolicitacaoPrintOptions>
): Promise<{
  primaryBlob: Blob;
  primaryFilename: string;
  plotterBlob: Blob;
  plotterFilename: string;
  a4Blob: Blob;
  a4Filename: string;
  a3Blob: Blob;
  a3Filename: string;
}> {
  const ctx = buildWizardTaqueadoContext(p, opts);
  const rollTag = Math.round(ctx.rollWidthCm);
  const baseSlug = p.nome.replace(/\s+/g, '-').toLowerCase();
  const plotterFilename = `molde-${baseSlug}-bobina-${rollTag}cm-1-1.pdf`;
  const a4Filename = `molde-${baseSlug}-a4.pdf`;
  const a3Filename = `molde-${baseSlug}-a3.pdf`;

  const [plotterBlob, a4Blob, a3Blob] = await Promise.all([
    buildTaqueadoBlob(p, opts),
    buildTaqueadoTiledBlob(p, 'a4', opts),
    buildTaqueadoTiledBlob(p, 'a3', opts),
  ]);

  const primaryBlob = opts.formato === 'a4' ? a4Blob : opts.formato === 'a3' ? a3Blob : plotterBlob;
  const primaryFilename =
    opts.formato === 'a4' ? a4Filename : opts.formato === 'a3' ? a3Filename : plotterFilename;

  return {
    primaryBlob,
    primaryFilename,
    plotterBlob,
    plotterFilename,
    a4Blob,
    a4Filename,
    a3Blob,
    a3Filename,
  };
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result as string);
    fr.onerror = () => rej(new Error('Falha ao ler o PDF.'));
    fr.readAsDataURL(b);
  });
}

/**
 * Baixa imediatamente o PDF no formato escolhido (Plotter na bobina configurada, A4 ou A3).
 */
export async function downloadSolicitacaoFormat(
  p: TaqueadoParams,
  format: SolicitacaoPrintFormat,
  opts: Required<SolicitacaoPrintOptions>
): Promise<void> {
  const ctx = buildWizardTaqueadoContext(p, opts);
  const rollTag = Math.round(ctx.rollWidthCm);
  const baseSlug = p.nome.replace(/\s+/g, '-').toLowerCase();
  if (format === 'plotter') {
    const blob = await buildTaqueadoBlob(p, opts);
    triggerBlobDownload(blob, `molde-${baseSlug}-bobina-${rollTag}cm-1-1.pdf`);
  } else if (format === 'a4') {
    const blob = await buildTaqueadoTiledBlob(p, 'a4', opts);
    triggerBlobDownload(blob, `molde-${baseSlug}-a4.pdf`);
  } else {
    const blob = await buildTaqueadoTiledBlob(p, 'a3', opts);
    triggerBlobDownload(blob, `molde-${baseSlug}-a3.pdf`);
  }
}

/**
 * Salva as medidas + configuração de bobina no pedido, gera os PDFs no novo motor padrão
 * e dispara a entrega para o e-mail do cliente.
 */
export async function deliverSolicitacaoToEmail(
  pedido: SolicitacaoPedido,
  p: TaqueadoParams,
  opts: Required<SolicitacaoPrintOptions>
): Promise<SolicitacaoPedido> {
  const ctx = buildWizardTaqueadoContext(p, opts);
  const configToSave = {
    tipo: p.tipo,
    tamanho_unico: p.tamanhoUnico,
    partes: p.partes,
    print_settings: {
      formato: opts.formato,
      roll_width_cm: ctx.rollWidthCm,
      print_mode: ctx.printMode,
      join_allowance_cm: ctx.joinAllowanceCm,
      incluir_fatiados: opts.incluirFatiados,
    },
  };
  await api.solicitacaoSalvarTacos(pedido.id, pedido.public_token, configToSave);

  const files = await generateSolicitacaoPdfSet(p, opts);
  const primaryDataUrl = await blobToDataUrl(files.primaryBlob);

  let tiled: { a4?: { base64: string; filename: string }; a3?: { base64: string; filename: string } } | undefined;
  if (opts.incluirFatiados) {
    const extras: { a4?: { base64: string; filename: string }; a3?: { base64: string; filename: string } } = {};
    if (opts.formato !== 'a4') {
      extras.a4 = { base64: await blobToDataUrl(files.a4Blob), filename: files.a4Filename };
    }
    if (opts.formato !== 'a3') {
      extras.a3 = { base64: await blobToDataUrl(files.a3Blob), filename: files.a3Filename };
    }
    // Se escolheu A4 ou A3 como principal e pediu todos juntos, envia também o PDF Plotter da bobina!
    if (opts.formato !== 'plotter') {
      // Coloca o Plotter como anexo principal na prática ou usa a4/a3 slots: garantimos que o Plotter sempre vá junto!
      const plotterDataUrl = await blobToDataUrl(files.plotterBlob);
      const modoDesc = ctx.printMode === 'whole' ? 'Gomo inteiro completo' : `Economizar papel (${ctx.layout.placed.length} peças)`;
      const resumoEmail =
        `Tipo de taco: ${p.tipo === 'unico' ? `Tamanho único (${p.tamanhoUnico} cm)` : 'Progressivo'}\n` +
        `Impressão configurada: ${opts.formato.toUpperCase()} · Bobina ${ctx.rollWidthCm} cm (${modoDesc})\n\n` +
        `Medidas por parte:\n` +
        p.partes
          .map((parte, i) => {
            const t = p.tipo === 'unico' ? p.tamanhoUnico : parte.tamanhoTaco ?? 0;
            return `${i + 1}ª parte: ${parte.tacosPorGomo} por gomo · ${parte.tacosSubindo} subindo · taco ${t} cm (${Math.round(parte.tacosSubindo * t * 10) / 10} cm)`;
          })
          .join('\n');
      const res = await api.solicitacaoEntregar(
        pedido.id,
        pedido.public_token,
        plotterDataUrl,
        files.plotterFilename,
        resumoEmail,
        {
          a4: { base64: await blobToDataUrl(files.a4Blob), filename: files.a4Filename },
          a3: { base64: await blobToDataUrl(files.a3Blob), filename: files.a3Filename },
        }
      );
      return res.data;
    }
    tiled = extras;
  }

  const modoDesc = ctx.printMode === 'whole' ? 'Gomo inteiro completo' : `Economizar papel (${ctx.layout.placed.length} peças)`;
  const resumoEmail =
    `Tipo de taco: ${p.tipo === 'unico' ? `Tamanho único (${p.tamanhoUnico} cm)` : 'Progressivo'}\n` +
    `Impressão configurada: ${opts.formato === 'plotter' ? `Plotter Bobina ${ctx.rollWidthCm} cm (${modoDesc})` : opts.formato === 'a4' ? `Folha A4 (${ctx.a4Sheets} folhas)` : `Folha A3 (${ctx.a3Sheets} folhas)`}\n\n` +
    `Medidas por parte:\n` +
    p.partes
      .map((parte, i) => {
        const t = p.tipo === 'unico' ? p.tamanhoUnico : parte.tamanhoTaco ?? 0;
        return `${i + 1}ª parte: ${parte.tacosPorGomo} por gomo · ${parte.tacosSubindo} subindo · taco ${t} cm (${Math.round(parte.tacosSubindo * t * 10) / 10} cm)`;
      })
      .join('\n');

  const res = await api.solicitacaoEntregar(
    pedido.id,
    pedido.public_token,
    primaryDataUrl,
    files.primaryFilename,
    resumoEmail,
    tiled
  );
  return res.data;
}

const LEGACY_CORES = ['#f4e64a', '#77e6f2', '#f062b8', '#a78bfa', '#fb923c', '#34d399', '#60a5fa', '#f87171', '#facc15', '#4ade80'];
const LEGACY_DIV_CORES = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#ca8a04', '#db2777', '#4f46e5', '#059669', '#b91c1c', '#7c3aed'];

/** Compatibilidade legada mantida apenas para PlotterTacosPage. */
export function buildPlotterConfig(partes: ChatParte[], tipo: 'unico' | 'progressivo', tamanhoUnico: number): MoldPlotterConfig {
  const partitions = partes
    .map((p, i) => ({
      id: `p${i}`,
      tacosPorGomo: Math.max(1, Math.floor(p.tacosPorGomo) || 1),
      alturaTacoCm: Math.max(0.1, tipo === 'unico' ? tamanhoUnico : (p.tamanhoTaco ?? 1)),
      tacosSubindo: Math.max(1, Math.floor(p.tacosSubindo) || 1),
      peso: 1,
      cor: LEGACY_CORES[i % LEGACY_CORES.length],
      corDivisao: LEGACY_DIV_CORES[i % LEGACY_DIV_CORES.length],
    }))
    .reverse();

  return {
    section_colors: { boca: SECTION_COLORS.boca, bojo: SECTION_COLORS.bojo, bico: SECTION_COLORS.bico },
    section_ratios: { boca: 1, bojo: 0, bico: 0 },
    taco_configs: {
      boca: { partitions },
      bojo: { partitions: [] },
      bico: { partitions: [] },
    },
  };
}
