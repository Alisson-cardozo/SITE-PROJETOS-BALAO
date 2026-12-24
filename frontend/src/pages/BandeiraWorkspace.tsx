import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, Droplet, FileImage, FolderOpen, Grid3x3, Hand, Hash, ImagePlus, Layers, Loader2, Maximize2, Palette, Pencil, Scissors, Send, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { downloadBlob, downloadCanvasAsPng, slugifyFilename } from '../lib/pdfExport';
import {
  buildColorSummary,
  CM_POR_PIXEL,
  computeGridSize,
  computeTacosPerFolha,
  expandedSizeExceedsLimit,
  expandGrid,
  FOLHA_NOMINAL_ALTURA_CM,
  FOLHA_NOMINAL_LARGURA_CM,
  FOLHA_USAVEL_ALTURA_CM,
  FOLHA_USAVEL_LARGURA_CM,
  gridSizeExceedsLimit,
  readBandeiraNativePixelGrid,
  readBandeiraPixelGrid,
  readImageNaturalSize,
  reduceBandeiraPalette,
  renderGridToAnnotatedCanvas,
  renderGridToCleanCanvas,
  replaceColorInGrid,
  snapNearBlackToBlack,
  suggestGridFromImage,
  type BandeiraColorSummaryEntry,
} from '../lib/bandeiraImage';
import { hexToRgb } from '../lib/colorMath';
import {
  buildBandeiraPdf,
  computeBandeiraRegions,
  getBandeiraSplitStep,
  resolveBandeiraPageGrid,
  snapSplitCoord,
  type BandeiraDivisionMode,
} from '../lib/bandeiraPdf';
import { SendBandeiraEmailModal } from '../components/SendBandeiraEmailModal';
import { PdfSplitPreview } from '../components/PdfSplitPreview';
import { ImageCropModal } from '../components/ImageCropModal';
import { numericFieldProps } from '../lib/numericInput';
import './EditorStudioPolish.css';

/** Tamanho base (px de tela, antes do zoom) de cada celula. Grades muito
 * grandes (depois de expandir pro tamanho real) usam um valor menor, senao o
 * canvas passaria do limite que os navegadores aceitam em zoom alto. */
const CELL_BASE_PX_DEFAULT = 10;
const MAX_CANVAS_DIMENSION_PX = 14000;
const ZOOM_MIN = 1;
const ZOOM_MAX = 400;
const ZOOM_STEP = 25;
/** Uma folha/taco fisico e 7 tacos de largura x 5 de altura (70x50cm, ja que
 * 1 taco = 10cm) — os numeros aqui sao em TACOS (celulas da grade de
 * trabalho), nao em cm; viram cm de verdade so depois de expandir pro
 * tamanho real (ao salvar). */
const DEFAULT_COARSE_COLS = 7;
const DEFAULT_COARSE_ROWS = 5;
const DEFAULT_FINE_GRID_COLOR = '#64748b';
/** Quantos passos o Desfazer guarda (reducao de cor, trocar cor, moldura,
 * pintura com o lapis). */
const MAX_UNDO_STEPS = 3;
const DEFAULT_COARSE_GRID_COLOR = '#2563eb';
const DEFAULT_PLACA_BORDER_COLOR = '#c026d3';
const DEFAULT_PLACA_GAP_COLOR = '#ffffff';

type Tool = 'mover' | 'lapis' | 'contagotas';
type SidebarTab = 'cores' | 'numerar' | 'grades' | 'contagem' | 'dividir';

function formatCm(value: number): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return n % 1 === 0 ? String(n) : n.toFixed(1).replace('.', ',');
}

/** Grades grandes (depois de expandir pro tamanho real) precisam de um
 * tamanho de celula menor, senao o canvas passaria do limite de dimensao que
 * os navegadores aceitam quando o usuario da zoom no maximo. */
function computeCellBasePx(gridWidth: number, gridHeight: number): number {
  const maxDim = Math.max(gridWidth, gridHeight, 1);
  const maxCellPxAtMaxZoom = MAX_CANVAS_DIMENSION_PX / (maxDim * (ZOOM_MAX / 100));
  return Math.max(1, Math.min(CELL_BASE_PX_DEFAULT, maxCellPxAtMaxZoom));
}

interface BandeiraWorkspaceProps {
  /** Imagem vinda de outra aba (ex: "Reduzir Imagem HD" → "Usar na aba
   * Bandeira") — entra direto no recorte, como se o cliente tivesse acabado
   * de escolher esse arquivo. So usada 1x, no primeiro mount. */
  initialFile?: File | null;
  onInitialFileConsumed?: () => void;
}

export function BandeiraWorkspace({ initialFile, onInitialFileConsumed }: BandeiraWorkspaceProps = {}) {
  const draftData = (() => {
    try {
      const saved = window.localStorage.getItem('sistema-novo:draft:bandeira');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  })();

  const [larguraCm, setLarguraCm] = useState(() => draftData?.larguraCm ?? '');
  const [alturaCm, setAlturaCm] = useState(() => draftData?.alturaCm ?? '');
  const [larguraPxText, setLarguraPxText] = useState(() =>
    draftData?.larguraCm ? String(Math.round(Number(draftData.larguraCm) / CM_POR_PIXEL)) : ''
  );
  const [alturaPxText, setAlturaPxText] = useState(() =>
    draftData?.alturaCm ? String(Math.round(Number(draftData.alturaCm) / CM_POR_PIXEL)) : ''
  );
  const [imageAspect, setImageAspect] = useState<number | null>(null);
  const [lockAspect, setLockAspect] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  /** Arquivo recem-escolhido, aguardando o recorte (ver ImageCropModal) antes
   * de virar `file` de verdade e liberar o painel "Criar projeto". */
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(() => initialFile ?? null);

  useEffect(() => {
    if (initialFile) onInitialFileConsumed?.();
    // so na 1a montagem — initialFile e "consumido" 1x so.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [gridWidth, setGridWidth] = useState(() => draftData?.gridWidth ?? 0);
  const [gridHeight, setGridHeight] = useState(() => draftData?.gridHeight ?? 0);
  const [colors, setColors] = useState<string[] | null>(() => draftData?.colors ?? null);
  /** Se a grade atual ja esta no tamanho real (1 celula = 1cm). Comeca falsa
   * (grade pequena de trabalho, "sem 1 0", rapida pra taquear/editar) — so
   * vira real quando o usuario liga a grade de folhas/tacos ou salva. */
  const [isRealScale, setIsRealScale] = useState(() => draftData?.isRealScale ?? false);

  const [targetColorCount, setTargetColorCount] = useState(() => draftData?.targetColorCount ?? 16);
  const [reducing, setReducing] = useState(false);

  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState('#ff0000');
  /** Cor nova escolhida pelo usuario, que nao precisa existir na imagem —
   * usada pra desenhar (Lapis) ou criar a moldura. */
  const [customColor, setCustomColor] = useState('#ff0000');
  const [borderThickness, setBorderThickness] = useState(2);
  const [tool, setTool] = useState<Tool>('mover');
  const [zoom, setZoom] = useState(100);
  const [showFineGrid, setShowFineGrid] = useState(false);
  const [fineGridColor, setFineGridColor] = useState(DEFAULT_FINE_GRID_COLOR);
  const [showCoarseGrid, setShowCoarseGrid] = useState(false);
  const [coarseCols, setCoarseCols] = useState(() => draftData?.coarseCols ?? DEFAULT_COARSE_COLS);
  const [coarseRows, setCoarseRows] = useState(() => draftData?.coarseRows ?? DEFAULT_COARSE_ROWS);
  const [coarseGridColor, setCoarseGridColor] = useState(DEFAULT_COARSE_GRID_COLOR);
  const [separatePlacas, setSeparatePlacas] = useState<boolean>(() => Boolean(draftData?.separatePlacas));
  const [placaBorderColor, setPlacaBorderColor] = useState<string>(() => draftData?.placaBorderColor ?? DEFAULT_PLACA_BORDER_COLOR);
  const [placaGapColor, setPlacaGapColor] = useState<string>(() => draftData?.placaGapColor ?? DEFAULT_PLACA_GAP_COLOR);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('cores');
  const [showNumbers, setShowNumbers] = useState(false);

  /** Tamanho do taco (cm) usado so pra calcular a contagem de tacos/folhas
   * por cor (aba Contagem de folha) — independente do fator fixo de
   * expansao da grade (CM_POR_PIXEL), que nunca muda. */
  const [tacoSizeCm, setTacoSizeCm] = useState(() => draftData?.tacoSizeCm ?? CM_POR_PIXEL);

  const [divisionMode, setDivisionMode] = useState<BandeiraDivisionMode>('inteira');
  const [customPageCols, setCustomPageCols] = useState<number>(2);
  const [customPageRows, setCustomPageRows] = useState<number>(4);
  /** Independentes do toggle de preview da aba Grades — o PDF e um guia de
   * montagem/contagem, entao as grades vem ligadas por padrao, nao dependem
   * do usuario ja ter ativado a preview em outra aba. */
  const [pdfShowFineGrid, setPdfShowFineGrid] = useState(true);
  const [pdfShowGrid, setPdfShowGrid] = useState(true);
  const [splitXReal, setSplitXReal] = useState<number | null>(null);
  const [splitYReal, setSplitYReal] = useState<number | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [showEmailModal, setShowEmailModal] = useState(false);

  const [nome, setNome] = useState(() => draftData?.nome ?? '');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rulerTopRef = useRef<HTMLCanvasElement>(null);
  const rulerLeftRef = useRef<HTMLCanvasElement>(null);
  const paintingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const panRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, pointerId: null, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });
  /** Copia mutavel dos pixels — o Lapis escreve direto aqui (e direto no
   * canvas) durante o arraste, sem copiar o array inteiro a cada movimento do
   * mouse. So sincroniza pro estado do React (1 copia so) quando solta o
   * botao — senao uma grade de milhoes de celulas travaria a cada pixel. */
  const workingColorsRef = useRef<string[] | null>(null);
  const paintedDuringGestureRef = useRef(false);
  /** Pilha de ate MAX_UNDO_STEPS grades anteriores (reducao de cor, trocar
   * cor, moldura, pintura com o lapis) — sempre no MESMO tamanho da grade
   * atual, por isso e limpa toda vez que a grade muda de dimensao (novo
   * taqueamento ou expansao pro tamanho real ao salvar). */
  const historyRef = useRef<string[][]>([]);
  const [undoCount, setUndoCount] = useState(0);

  /** Grade base (cores originais, sem reduzir) usada so pro preview em tempo
   * real do painel "Criar projeto" — numa resolucao pequena e fixa (bem menor
   * que a grade final), pra recalcular a reducao de cor a cada digito sem
   * travar. Refeita so quando o arquivo ou o tamanho mudam. */
  const [previewBase, setPreviewBase] = useState<{ widthPx: number; heightPx: number; colors: string[] } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const cellBasePx = useMemo(() => computeCellBasePx(gridWidth, gridHeight), [gridWidth, gridHeight]);

  /** Cor da grade fina com transparencia fixa (contorno sutil, nao pode
   * competir visualmente com a cor de cada pixel). */
  const fineGridStrokeStyle = useMemo(() => {
    const { r, g, b } = hexToRgb(fineGridColor);
    const fineLum = 0.299 * r + 0.587 * g + 0.114 * b;
    return fineLum < 40 ? 'rgba(148, 163, 184, 0.45)' : `rgba(${r}, ${g}, ${b}, 0.45)`;
  }, [fineGridColor]);

  /** Calcula um zoom que faz a grade inteira caber na area visivel do palco,
   * pra nao comecar com uma imagem minuscula perdida num fundo preto gigante. */
  const fitZoomToStage = useCallback((widthPx: number, heightPx: number) => {
    const stage = stageRef.current;
    const availableWidth = (stage?.clientWidth ?? 800) - 32;
    const availableHeight = Math.max(320, window.innerHeight * 0.6) - 32;
    const cellBase = computeCellBasePx(widthPx, heightPx);
    const fitByWidth = (availableWidth / (widthPx * cellBase)) * 100;
    const fitByHeight = (availableHeight / (heightPx * cellBase)) * 100;
    const fit = Math.min(fitByWidth, fitByHeight, ZOOM_MAX);
    // Arredonda pra baixo (nunca pra cima — senao o projeto volta a nao
    // caber inteiro na tela) em passos de 5 quando da, mas sem impedir zooms
    // bem pequenos em projetos gigantes (grade real 1:1 pode precisar de <1%).
    const snapped = fit >= 5 ? Math.floor(fit / 5) * 5 : fit;
    setZoom(Math.max(ZOOM_MIN, Math.round(snapped * 100) / 100));
  }, []);

  useEffect(() => {
    workingColorsRef.current = colors ? colors.slice() : null;
  }, [colors]);

  // Hook de Auto-salvamento do rascunho local da bandeira
  useEffect(() => {
    if (!colors || gridWidth === 0 || gridHeight === 0) return;
    try {
      const draft = {
        colors,
        gridWidth,
        gridHeight,
        larguraCm,
        alturaCm,
        nome,
        isRealScale,
        targetColorCount,
        tacoSizeCm,
        coarseCols,
        coarseRows,
        separatePlacas,
        placaBorderColor,
        placaGapColor,
      };
      window.localStorage.setItem('sistema-novo:draft:bandeira', JSON.stringify(draft));
    } catch {}
  }, [colors, gridWidth, gridHeight, larguraCm, alturaCm, nome, isRealScale, targetColorCount, tacoSizeCm, coarseCols, coarseRows, separatePlacas, placaBorderColor, placaGapColor]);

  // Restaurar zoom inicial na montagem caso o rascunho seja carregado
  useEffect(() => {
    if (draftData?.gridWidth && draftData?.gridHeight) {
      requestAnimationFrame(() => fitZoomToStage(draftData.gridWidth, draftData.gridHeight));
    }
  }, [fitZoomToStage]);

  const gridSize = useMemo(
    () => computeGridSize(Number(larguraCm) || 0, Number(alturaCm) || 0),
    [larguraCm, alturaCm]
  );
  const exceedsLimit = gridSizeExceedsLimit(gridSize);
  const exceedsExpandedLimit = expandedSizeExceedsLimit(Number(larguraCm) || 0, Number(alturaCm) || 0);

  // Recarrega a grade base do preview (resolucao pequena e fixa) quando o
  // arquivo ou o tamanho mudam — com um pequeno debounce pra nao reprocessar
  // a cada tecla digitada em largura/altura.
  useEffect(() => {
    if (!file || !showCreatePanel || !larguraCm || !alturaCm) {
      setPreviewBase(null);
      return;
    }
    let cancelled = false;
    const previewMaxSide = 80;
    const scale = Math.min(1, previewMaxSide / Math.max(gridSize.widthPx, gridSize.heightPx, 1));
    const previewWidthPx = Math.max(1, Math.round(gridSize.widthPx * scale));
    const previewHeightPx = Math.max(1, Math.round(gridSize.heightPx * scale));
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      readBandeiraPixelGrid(file, previewWidthPx, previewHeightPx)
        .then((grid) => {
          if (!cancelled) setPreviewBase(grid);
        })
        .catch(() => {
          if (!cancelled) setPreviewBase(null);
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      setPreviewLoading(false);
    };
  }, [file, showCreatePanel, larguraCm, alturaCm, gridSize.widthPx, gridSize.heightPx]);

  /** Aplica a mesma reducao de cor que "Taquear imagem" vai usar, mas em cima
   * da grade pequena do preview — reage na hora a quantidade de cores, sem
   * precisar clicar em nada. */
  const previewColors = useMemo(() => {
    if (!previewBase) {
      return null;
    }
    const distinctCount = buildColorSummary(previewBase.colors).length;
    return targetColorCount > 0 && targetColorCount < distinctCount
      ? reduceBandeiraPalette(previewBase.colors, targetColorCount)
      : previewBase.colors;
  }, [previewBase, targetColorCount]);

  // Desenha o preview num canvas pequeno, celula a celula (igual a grade
  // principal, so que numa caixa fixa de ate 220px).
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    if (!previewBase || !previewColors) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const boxSize = 220;
    const cellPx = Math.max(1, Math.min(boxSize / previewBase.widthPx, boxSize / previewBase.heightPx));
    const width = Math.max(1, Math.round(previewBase.widthPx * cellPx));
    const height = Math.max(1, Math.round(previewBase.heightPx * cellPx));
    canvas.width = width;
    canvas.height = height;
    for (let y = 0; y < previewBase.heightPx; y += 1) {
      for (let x = 0; x < previewBase.widthPx; x += 1) {
        ctx.fillStyle = previewColors[y * previewBase.widthPx + x];
        ctx.fillRect(x * cellPx, y * cellPx, cellPx + 0.5, cellPx + 0.5);
      }
    }
  }, [previewBase, previewColors]);

  const colorSummary: BandeiraColorSummaryEntry[] = useMemo(() => (colors ? buildColorSummary(colors) : []), [colors]);

  /** Numero de cada cor (1, 2, 3...) na ordem da tabela — pra desenhar em
   * cima da grade (estilo pintura numerada) e servir de legenda. */
  const colorNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    colorSummary.forEach((entry, index) => {
      map.set(entry.hex, index + 1);
      map.set(entry.hex.toLowerCase(), index + 1);
    });
    return map;
  }, [colorSummary]);

  /** Quantos tacos do tamanho escolhido cabem na area usavel de 1 folha
   * (60x50cm, dentro da folha nominal de 70x50cm). */
  const tacosPerFolha = computeTacosPerFolha(tacoSizeCm);

  /** Tacos/folhas de cada cor. A quantidade de tacos e SEMPRE no taco padrao
   * (10cm, a mesma unidade da grade de trabalho) — nao muda com o tamanho do
   * taco escolhido aqui. So a quantidade de FOLHAS muda, porque um taco
   * escolhido menor cabe mais vezes numa folha (mais tacos-padrao por
   * folha). `entry.count` esta na escala atual da grade (pequena/taco ou
   * real/cm), entao converte pra cm² real antes de dividir pela area do
   * taco padrao, sem precisar expandir a grade so pra essa conta. */
  const tacoCountByColor = useMemo(() => {
    const tacoPadraoAreaCm2 = CM_POR_PIXEL * CM_POR_PIXEL;
    return colorSummary.map((entry) => {
      const areaCm2 = isRealScale ? entry.count : entry.count * CM_POR_PIXEL * CM_POR_PIXEL;
      const tacos = Math.round(areaCm2 / tacoPadraoAreaCm2);
      const folhas = tacosPerFolha > 0 ? Math.ceil(tacos / tacosPerFolha) : 0;
      return { ...entry, tacos, folhas };
    });
  }, [colorSummary, isRealScale, tacosPerFolha]);

  /** Aplica o resultado da pixelizacao no estado + ajusta o zoom pra caber.
   * Sempre a grade pequena de trabalho ("sem 1 0") — a expansao pro tamanho
   * real (1 celula = 1cm) so acontece na hora de gerar o PDF/email. */
  function applyGridResult(grid: { widthPx: number; heightPx: number }, finalColors: string[]) {
    setGridWidth(grid.widthPx);
    setGridHeight(grid.heightPx);
    setColors(snapNearBlackToBlack(finalColors));
    setIsRealScale(false);
    setCoarseCols(DEFAULT_COARSE_COLS);
    setCoarseRows(DEFAULT_COARSE_ROWS);
    setSelectedColor(null);
    // grade nova (outro tamanho) — historico antigo nao serve mais.
    historyRef.current = [];
    setUndoCount(0);
    if (!nome && file) {
      setNome(file.name.replace(/\.[^.]+$/, ''));
    }
    // espera o palco renderizar (com o novo tamanho de grade) antes de medir
    requestAnimationFrame(() => fitZoomToStage(grid.widthPx, grid.heightPx));
  }

  /** Guarda a grade ATUAL (antes da mutacao que esta prestes a acontecer) na
   * pilha de desfazer — chamada no comeco de cada acao que muda os pixels
   * (reduzir cores, trocar cor, moldura, pintura com o lapis). */
  function pushHistory(snapshot: string[] | null) {
    if (!snapshot) {
      return;
    }
    historyRef.current = [...historyRef.current, snapshot].slice(-MAX_UNDO_STEPS);
    setUndoCount(historyRef.current.length);
  }

  function handleUndo() {
    const history = historyRef.current;
    const previous = history[history.length - 1];
    if (!previous) {
      return;
    }
    historyRef.current = history.slice(0, -1);
    setUndoCount(historyRef.current.length);
    setColors(previous);
    setSelectedColor(null);
  }

  /** 1a pixelizacao, no painel "Criar projeto": taqueia e reduz cor numa
   * grade pequena e rapida (o "menos 1 zero") — fica nesse tamanho durante
   * toda a edicao (leve e rapido). So expande pro tamanho real ao salvar. */
  async function handleCreateProject() {
    if (!file || !larguraCm || !alturaCm || exceedsLimit || exceedsExpandedLimit || loading) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const grid = await readBandeiraPixelGrid(file, gridSize.widthPx, gridSize.heightPx);
      const distinctCount = buildColorSummary(grid.colors).length;
      const finalColors =
        targetColorCount > 0 && targetColorCount < distinctCount
          ? reduceBandeiraPalette(grid.colors, targetColorCount)
          : grid.colors;
      applyGridResult(grid, finalColors);
      setShowCreatePanel(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nao foi possivel taquear a imagem.');
    } finally {
      setLoading(false);
    }
  }

  /** Importa um projeto pronto (imagem ou JSON) diretamente sem passar por
   * tamanho ou taqueamento de cores. Exibe direto as cores na tabela. */
  async function handleImportReadyProject(importedFile: File) {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      if (importedFile.name.endsWith('.json')) {
        const text = await importedFile.text();
        const project = JSON.parse(text);
        if (project.gridWidth && project.gridHeight && Array.isArray(project.colors)) {
          applyGridResult({ widthPx: project.gridWidth, heightPx: project.gridHeight }, project.colors);
          if (project.nome) setNome(project.nome);
          setShowCreatePanel(false);
          return;
        }
      }

      const grid = await readBandeiraNativePixelGrid(importedFile);
      applyGridResult(grid, grid.colors);
      setShowCreatePanel(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nao foi possivel importar o projeto pronto.');
    } finally {
      setLoading(false);
    }
  }

  function handleReduceColors() {
    if (!colors || reducing) {
      return;
    }
    pushHistory(colors);
    setReducing(true);
    // roda no proximo tick pra nao travar o clique (grades grandes podem
    // levar uns instantes no k-means)
    setTimeout(() => {
      setColors((current) => (current ? reduceBandeiraPalette(current, Math.max(2, targetColorCount)) : current));
      setReducing(false);
    }, 30);
  }

  function handleReplaceSelected() {
    if (!colors || !selectedColor) {
      return;
    }
    pushHistory(colors);
    setColors(replaceColorInGrid(colors, selectedColor, replaceTarget));
    setSelectedColor(replaceTarget);
  }

  /** Arma a cor customizada (escolhida no seletor, nao precisa existir na
   * imagem) como a cor ativa pro Lapis desenhar. */
  function handleUseCustomColor() {
    setSelectedColor(customColor);
    setReplaceTarget(customColor);
    setTool('lapis');
  }

  /** Pinta uma moldura (borda) ao redor de toda a grade com a cor
   * customizada — a cor nova entra na grade e aparece na tabela de cores
   * automaticamente, junto com as outras. */
  function handleCreateBorder() {
    if (!colors || gridWidth === 0 || gridHeight === 0) {
      return;
    }
    pushHistory(colors);
    const thickness = Math.max(1, Math.min(borderThickness, Math.floor(Math.min(gridWidth, gridHeight) / 2)));
    const next = colors.slice();
    for (let y = 0; y < gridHeight; y += 1) {
      for (let x = 0; x < gridWidth; x += 1) {
        if (x < thickness || x >= gridWidth - thickness || y < thickness || y >= gridHeight - thickness) {
          next[y * gridWidth + x] = customColor;
        }
      }
    }
    setColors(next);
    setSelectedColor(customColor);
    setReplaceTarget(customColor);
  }

  /** Pinta 1 celula direto no array de trabalho + direto no canvas (sem
   * copiar o array nem re-renderizar o React) — o que deixa o Lapis liso
   * mesmo numa grade de milhoes de celulas. O estado do React so e
   * atualizado 1 vez, quando o usuario solta o botao (ver stopPainting). */
  const spacedActive = separatePlacas && coarseCols > 0 && coarseRows > 0;
  const spacedStepCols = Math.max(1, coarseCols);
  const spacedStepRows = Math.max(1, coarseRows);
  const getSpacedGapPx = (cellPx: number) => (spacedActive ? Math.max(5, Math.round(cellPx * 0.55)) : 0);
  const getSpacedPadPx = (cellPx: number) => (spacedActive ? Math.max(4, Math.round(cellPx * 0.35)) : 0);

  function paintCellDirect(index: number, color: string) {
    const working = workingColorsRef.current;
    if (!working || working[index] === color) {
      return;
    }
    working[index] = color;
    paintedDuringGestureRef.current = true;

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) {
      return;
    }
    const cellPx = cellBasePx * (zoom / 100);
    const x = index % gridWidth;
    const y = Math.floor(index / gridWidth);
    const gap = getSpacedGapPx(cellPx);
    const pad = getSpacedPadPx(cellPx);
    const ox = spacedActive ? pad + x * cellPx + Math.floor(x / spacedStepCols) * gap : x * cellPx;
    const oy = spacedActive ? pad + y * cellPx + Math.floor(y / spacedStepRows) * gap : y * cellPx;
    ctx.fillStyle = color;
    ctx.fillRect(ox, oy, cellPx + 0.5, cellPx + 0.5);
    if (showFineGrid && cellPx >= 3) {
      ctx.strokeStyle = fineGridStrokeStyle;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(ox) + 0.5, Math.round(oy) + 0.5, cellPx, cellPx);
    }
  }

  function cellFromEvent(event: { clientX: number; clientY: number }): number | null {
    const canvas = canvasRef.current;
    if (!canvas || !colors) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    const cellPx = cellBasePx * (zoom / 100);
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    if (!spacedActive) {
      const x = Math.floor(mx / cellPx);
      const y = Math.floor(my / cellPx);
      if (x < 0 || y < 0 || x >= gridWidth || y >= gridHeight) {
        return null;
      }
      return y * gridWidth + x;
    }
    const gap = getSpacedGapPx(cellPx);
    const pad = getSpacedPadPx(cellPx);
    const adjX = mx - pad;
    const adjY = my - pad;
    if (adjX < 0 || adjY < 0) return null;
    const strideX = spacedStepCols * cellPx + gap;
    const strideY = spacedStepRows * cellPx + gap;
    const bx = Math.floor(adjX / strideX);
    const by = Math.floor(adjY / strideY);
    const localX = adjX - bx * strideX;
    const localY = adjY - by * strideY;
    if (localX >= spacedStepCols * cellPx || localY >= spacedStepRows * cellPx) return null;
    const x = bx * spacedStepCols + Math.floor(localX / cellPx);
    const y = by * spacedStepRows + Math.floor(localY / cellPx);
    if (x < 0 || y < 0 || x >= gridWidth || y >= gridHeight) {
      return null;
    }
    return y * gridWidth + x;
  }

  function sampleColorAt(index: number) {
    const source = workingColorsRef.current ?? colors;
    if (!source) {
      return;
    }
    setSelectedColor(source[index]);
    setReplaceTarget(source[index]);
  }

  function handleCanvasPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (tool === 'mover') {
      const stage = stageRef.current;
      if (!stage) {
        return;
      }
      panRef.current = {
        active: true,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        scrollLeft: stage.scrollLeft,
        scrollTop: stage.scrollTop,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    const index = cellFromEvent(event);
    if (index === null || !colors) {
      return;
    }

    if (tool === 'contagotas') {
      sampleColorAt(index);
      return;
    }

    if (tool === 'lapis') {
      // botao direito (ou sem cor ainda selecionada) copia a cor do pixel;
      // botao esquerdo com uma cor ja selecionada pinta.
      if (event.button === 2 || !selectedColor) {
        sampleColorAt(index);
        return;
      }
      paintingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      paintCellDirect(index, selectedColor);
    }
  }

  function handleCanvasPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const pan = panRef.current;
    if (tool === 'mover' && pan.active && pan.pointerId === event.pointerId) {
      const stage = stageRef.current;
      if (!stage) {
        return;
      }
      stage.scrollLeft = pan.scrollLeft - (event.clientX - pan.startX);
      stage.scrollTop = pan.scrollTop - (event.clientY - pan.startY);
      return;
    }

    if (tool !== 'lapis' || !paintingRef.current || !selectedColor) {
      return;
    }
    const index = cellFromEvent(event);
    if (index !== null) {
      paintCellDirect(index, selectedColor);
    }
  }

  function stopPainting() {
    paintingRef.current = false;
    panRef.current.active = false;
    // so agora (1 vez, ao soltar o botao) sincroniza o array pintado pro
    // estado do React — mantem a contagem/tabela de cores e o "Salvar" corretos.
    if (paintedDuringGestureRef.current && workingColorsRef.current) {
      paintedDuringGestureRef.current = false;
      pushHistory(colors);
      setColors(workingColorsRef.current.slice());
    }
  }

  // desenha a grade inteira no canvas (bem mais rapido que 1 <rect> React por
  // celula quando a grade tem dezenas de milhares de pixels)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !colors || gridWidth === 0 || gridHeight === 0) {
      return;
    }
    const cellPx = cellBasePx * (zoom / 100);
    const gapPx = getSpacedGapPx(cellPx);
    const padPx = getSpacedPadPx(cellPx);
    const numBlockX = spacedActive ? Math.ceil(gridWidth / spacedStepCols) : 1;
    const numBlockY = spacedActive ? Math.ceil(gridHeight / spacedStepRows) : 1;
    const width = spacedActive
      ? Math.max(1, Math.round(padPx * 2 + gridWidth * cellPx + Math.max(0, numBlockX - 1) * gapPx))
      : Math.max(1, Math.round(gridWidth * cellPx));
    const height = spacedActive
      ? Math.max(1, Math.round(padPx * 2 + gridHeight * cellPx + Math.max(0, numBlockY - 1) * gapPx))
      : Math.max(1, Math.round(gridHeight * cellPx));
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const cellOrigin = (cx: number, cy: number): [number, number] => {
      if (!spacedActive) return [cx * cellPx, cy * cellPx];
      return [
        padPx + cx * cellPx + Math.floor(cx / spacedStepCols) * gapPx,
        padPx + cy * cellPx + Math.floor(cy / spacedStepRows) * gapPx,
      ];
    };

    if (spacedActive) {
      ctx.fillStyle = placaGapColor || '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }

    for (let y = 0; y < gridHeight; y += 1) {
      for (let x = 0; x < gridWidth; x += 1) {
        const [ox, oy] = cellOrigin(x, y);
        ctx.fillStyle = colors[y * gridWidth + x];
        ctx.fillRect(ox, oy, cellPx + 0.5, cellPx + 0.5);
      }
    }

    if (showFineGrid && cellPx >= 3) {
      ctx.strokeStyle = fineGridStrokeStyle;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (!spacedActive) {
        for (let x = 0; x <= gridWidth; x += 1) {
          ctx.moveTo(Math.round(x * cellPx) + 0.5, 0);
          ctx.lineTo(Math.round(x * cellPx) + 0.5, height);
        }
        for (let y = 0; y <= gridHeight; y += 1) {
          ctx.moveTo(0, Math.round(y * cellPx) + 0.5);
          ctx.lineTo(width, Math.round(y * cellPx) + 0.5);
        }
      } else {
        for (let by = 0; by < numBlockY; by += 1) {
          const y0 = by * spacedStepRows;
          const bRows = Math.min(spacedStepRows, gridHeight - y0);
          const [, bTop] = cellOrigin(0, y0);
          const bH = bRows * cellPx;
          for (let bx = 0; bx < numBlockX; bx += 1) {
            const x0 = bx * spacedStepCols;
            const bCols = Math.min(spacedStepCols, gridWidth - x0);
            const [bLeft] = cellOrigin(x0, y0);
            const bW = bCols * cellPx;
            for (let lx = 0; lx <= bCols; lx += 1) {
              const px = Math.round(bLeft + lx * cellPx) + 0.5;
              ctx.moveTo(px, bTop);
              ctx.lineTo(px, bTop + bH);
            }
            for (let ly = 0; ly <= bRows; ly += 1) {
              const py = Math.round(bTop + ly * cellPx) + 0.5;
              ctx.moveTo(bLeft, py);
              ctx.lineTo(bLeft + bW, py);
            }
          }
        }
      }
      ctx.stroke();
    }

    if (spacedActive) {
      ctx.strokeStyle = placaBorderColor || coarseGridColor || DEFAULT_PLACA_BORDER_COLOR;
      ctx.lineWidth = Math.max(2, Math.round(cellPx * 0.12));
      for (let by = 0; by < numBlockY; by += 1) {
        const y0 = by * spacedStepRows;
        const bRows = Math.min(spacedStepRows, gridHeight - y0);
        const [, bTop] = cellOrigin(0, y0);
        for (let bx = 0; bx < numBlockX; bx += 1) {
          const x0 = bx * spacedStepCols;
          const bCols = Math.min(spacedStepCols, gridWidth - x0);
          const [bLeft] = cellOrigin(x0, y0);
          ctx.strokeRect(bLeft, bTop, bCols * cellPx, bRows * cellPx);
        }
      }
    } else if (showCoarseGrid && coarseCols > 0 && coarseRows > 0) {
      ctx.strokeStyle = coarseGridColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= gridWidth; x += coarseCols) {
        ctx.moveTo(Math.round(x * cellPx), 0);
        ctx.lineTo(Math.round(x * cellPx), height);
      }
      for (let y = 0; y <= gridHeight; y += coarseRows) {
        ctx.moveTo(0, Math.round(y * cellPx));
        ctx.lineTo(width, Math.round(y * cellPx));
      }
      ctx.stroke();
    }

    // numero de cada cor em cima da celula (estilo pintura numerada) — contraste
    // branco puro no preto/escuro e preto nas cores claras.
    if (showNumbers && cellPx >= 11) {
      ctx.font = `700 ${Math.max(8, Math.floor(cellPx * 0.45))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = 0; y < gridHeight; y += 1) {
        for (let x = 0; x < gridWidth; x += 1) {
          const hex = colors[y * gridWidth + x];
          const number = colorNumberMap.get(hex) ?? colorNumberMap.get(hex.toLowerCase());
          if (number == null) {
            continue;
          }
          const { r, g, b } = hexToRgb(hex);
          const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
          ctx.fillStyle = luminance > 145 ? '#111111' : '#ffffff';
          const [ox, oy] = cellOrigin(x, y);
          ctx.fillText(String(number), ox + cellPx / 2, oy + cellPx / 2);
        }
      }
    }

    // Linhas de corte de divisao do PDF na aba "5. Dividir / Baixar PDF"
    if (sidebarTab === 'dividir' && divisionMode !== 'inteira') {
      const scaleToReal = isRealScale ? 1 : CM_POR_PIXEL;
      const realW = gridWidth * scaleToReal;
      const realH = gridHeight * scaleToReal;
      const realCC = coarseCols * scaleToReal;
      const realCR = coarseRows * scaleToReal;
      const regs = computeBandeiraRegions(realW, realH, divisionMode, realCC, realCR, pdfShowGrid || separatePlacas, splitXReal, splitYReal, customPageCols, customPageRows);
      const cutYs = Array.from(new Set(regs.map((r) => r.y1).filter((v) => v > 0 && v < realH)));
      const cutXs = Array.from(new Set(regs.map((r) => r.x1).filter((v) => v > 0 && v < realW)));
      ctx.save();
      for (const cutYReal of cutYs) {
        const cutRow = cutYReal / scaleToReal;
        const py = spacedActive
          ? Math.round(padPx + cutRow * cellPx + Math.floor(cutRow / spacedStepRows) * gapPx - gapPx / 2) + 0.5
          : Math.round(cutRow * cellPx) + 0.5;
        ctx.setLineDash([8, 5]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(width, py);
        ctx.stroke();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(width, py);
        ctx.stroke();
      }
      for (const cutXReal of cutXs) {
        const cutCol = cutXReal / scaleToReal;
        const px = spacedActive
          ? Math.round(padPx + cutCol * cellPx + Math.floor(cutCol / spacedStepCols) * gapPx - gapPx / 2) + 0.5
          : Math.round(cutCol * cellPx) + 0.5;
        ctx.setLineDash([8, 5]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
        ctx.stroke();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [
    colors,
    gridWidth,
    gridHeight,
    zoom,
    cellBasePx,
    showFineGrid,
    fineGridStrokeStyle,
    showCoarseGrid,
    coarseCols,
    coarseRows,
    coarseGridColor,
    separatePlacas,
    spacedActive,
    spacedStepCols,
    spacedStepRows,
    placaBorderColor,
    placaGapColor,
    showNumbers,
    colorNumberMap,
    sidebarTab,
    divisionMode,
    customPageCols,
    customPageRows,
    isRealScale,
    pdfShowGrid,
    splitXReal,
    splitYReal,
  ]);

  /** Desenha a regua de cima (colunas) e da lateral (linhas) — numera as
   * celulas, acompanhando o scroll/zoom do palco (redesenha a cada scroll,
   * resize da janela ou mudanca de zoom/grade). */
  const RULER_SIZE = 22;
  /** Mesmo valor do `padding` de `.bandeira-canvas-stage` no CSS — o canvas
   * comeca depois desse respiro, entao a regua precisa somar isso pra alinhar
   * os tracinhos com as celulas de verdade. */
  const STAGE_PADDING_PX = 16;
  const drawRulers = useCallback(() => {
    const stage = stageRef.current;
    const topCanvas = rulerTopRef.current;
    const leftCanvas = rulerLeftRef.current;
    if (!stage || !topCanvas || !leftCanvas) {
      return;
    }
    const viewWidth = stage.clientWidth;
    const viewHeight = stage.clientHeight;
    topCanvas.width = viewWidth;
    topCanvas.height = RULER_SIZE;
    leftCanvas.width = RULER_SIZE;
    leftCanvas.height = viewHeight;
    const topCtx = topCanvas.getContext('2d');
    const leftCtx = leftCanvas.getContext('2d');
    if (!topCtx || !leftCtx) {
      return;
    }
    topCtx.clearRect(0, 0, viewWidth, RULER_SIZE);
    leftCtx.clearRect(0, 0, RULER_SIZE, viewHeight);
    if (gridWidth === 0 || gridHeight === 0) {
      return;
    }
    const cellPx = cellBasePx * (zoom / 100);
    const gapPx = getSpacedGapPx(cellPx);
    const padPx = getSpacedPadPx(cellPx);
    const scrollLeft = stage.scrollLeft;
    const scrollTop = stage.scrollTop;

    // passo adaptativo pro numero nao ficar espremido/sobreposto em zoom baixo
    const niceSteps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
    const minStep = Math.max(1, 42 / Math.max(cellPx, 0.01));
    const step = niceSteps.find((s) => s >= minStep) ?? niceSteps[niceSteps.length - 1];

    topCtx.font = '10px sans-serif';
    topCtx.textBaseline = 'top';
    for (let col = 0; col <= gridWidth; col += 1) {
      const colPx = spacedActive
        ? padPx + col * cellPx + Math.floor(Math.max(0, col - 1) / spacedStepCols) * gapPx
        : col * cellPx;
      const x = Math.round(colPx - scrollLeft + STAGE_PADDING_PX);
      if (x < -30 || x > viewWidth + 30) continue;
      const major = col % step === 0;
      topCtx.strokeStyle = major ? '#8fa3bd' : '#3a4d6b';
      topCtx.beginPath();
      topCtx.moveTo(x + 0.5, RULER_SIZE - (major ? 9 : 4));
      topCtx.lineTo(x + 0.5, RULER_SIZE);
      topCtx.stroke();
      if (major) {
        topCtx.fillStyle = '#b7c6db';
        topCtx.fillText(String(col), x + 2, 1);
      }
    }

    leftCtx.font = '10px sans-serif';
    leftCtx.textBaseline = 'top';
    for (let row = 0; row <= gridHeight; row += 1) {
      const rowPx = spacedActive
        ? padPx + row * cellPx + Math.floor(Math.max(0, row - 1) / spacedStepRows) * gapPx
        : row * cellPx;
      const y = Math.round(rowPx - scrollTop + STAGE_PADDING_PX);
      if (y < -30 || y > viewHeight + 30) continue;
      const major = row % step === 0;
      leftCtx.strokeStyle = major ? '#8fa3bd' : '#3a4d6b';
      leftCtx.beginPath();
      leftCtx.moveTo(RULER_SIZE - (major ? 9 : 4), y + 0.5);
      leftCtx.lineTo(RULER_SIZE, y + 0.5);
      leftCtx.stroke();
      if (major) {
        leftCtx.save();
        leftCtx.translate(2, y + 2);
        leftCtx.fillStyle = '#b7c6db';
        leftCtx.fillText(String(row), 0, 0);
        leftCtx.restore();
      }
    }
  }, [gridWidth, gridHeight, zoom, cellBasePx, spacedActive, spacedStepCols, spacedStepRows]);

  useEffect(() => {
    drawRulers();
  }, [drawRulers]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }
    const onScroll = () => drawRulers();
    stage.addEventListener('scroll', onScroll);
    window.addEventListener('resize', onScroll);
    return () => {
      stage.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [drawRulers]);

  const handleFileChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    setError(null);
    setShowCreatePanel(false);
    // o tamanho fica em branco de proposito — o usuario tem que digitar o
    // tamanho real da bandeira, nunca fica com um valor sugerido por engano.
    setLarguraCm('');
    setAlturaCm('');
    setFile(null);
    // antes de liberar o "Criar projeto", abre o recorte — so vira `file` de
    // verdade depois que o usuario confirma o recorte (ou escolhe usar a
    // imagem inteira). Imagem grande demais pra bandeira pode ser recortada
    // aqui antes de escolher tamanho/cores.
    setPendingCropFile(next);
  }, []);

  const applyChosenFile = useCallback((chosen: File | null) => {
    setFile(chosen);
    setPendingCropFile(null);
    if (!chosen) return;
    setShowCreatePanel(true);
    void readImageNaturalSize(chosen)
      .then((nat) => {
        const ratio = nat.widthPx / Math.max(1, nat.heightPx);
        setImageAspect(ratio);
        const suggested = suggestGridFromImage(nat.widthPx, nat.heightPx);
        const wPx = Math.max(10, Math.min(160, suggested.widthPx));
        const hPx = Math.max(10, Math.round(wPx / Math.max(0.05, ratio)));
        setLarguraPxText(String(wPx));
        setAlturaPxText(String(hPx));
        setLarguraCm(String(wPx * CM_POR_PIXEL));
        setAlturaCm(String(hPx * CM_POR_PIXEL));
      })
      .catch(() => {
        setImageAspect(null);
      });
  }, []);

  function handleCropConfirm(croppedFile: File) {
    applyChosenFile(croppedFile);
  }

  function handleCropUseWhole() {
    applyChosenFile(pendingCropFile);
  }

  function handleCropCancel() {
    setPendingCropFile(null);
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  /** Monta o PDF (capa com tabela de cores numerada + folha inteira/dividida)
   * sempre no tamanho real, mesmo que a edicao tenha ficado na grade pequena
   * de trabalho — usada tanto pelo "Baixar PDF" quanto pelo "Enviar por
   * email" (o email so anexa o mesmo arquivo). */
  function buildCurrentPdfBlob(): Blob {
    const real = isRealScale || !colors
      ? { widthPx: gridWidth, heightPx: gridHeight, colors: colors ?? [] }
      : expandGrid(colors, gridWidth, gridHeight, CM_POR_PIXEL);
    const realCoarseCols = isRealScale ? coarseCols : coarseCols * CM_POR_PIXEL;
    const realCoarseRows = isRealScale ? coarseRows : coarseRows * CM_POR_PIXEL;
    return buildBandeiraPdf({
      nome: nome.trim() || 'Bandeira',
      larguraCm: Number(larguraCm) || real.widthPx,
      alturaCm: Number(alturaCm) || real.heightPx,
      gridWidth: real.widthPx,
      gridHeight: real.heightPx,
      colors: real.colors,
      colorSummary: buildColorSummary(real.colors),
      divisionMode,
      showFineGrid: pdfShowFineGrid,
      fineGridColor,
      showCoarseGrid: pdfShowGrid || separatePlacas,
      coarseGridColor,
      coarseCols: realCoarseCols,
      coarseRows: realCoarseRows,
      tacoSizeCm,
      showNumbers,
      splitX: splitXReal,
      splitY: splitYReal,
      pageCols: customPageCols,
      pageRows: customPageRows,
      separatePlacas,
      placaBorderColor,
      placaGapColor,
    });
  }

  /** Roda num setTimeout pra dar tempo do spinner aparecer antes de travar a
   * thread com a expansao/desenho. */
  async function handleDownloadPdf() {
    if (!colors || gridWidth === 0 || gridHeight === 0 || downloadingPdf) {
      return;
    }
    setDownloadingPdf(true);
    setPdfError(null);
    setTimeout(() => {
      try {
        const blob = buildCurrentPdfBlob();
        downloadBlob(blob, `${slugifyFilename(nome || 'bandeira')}.pdf`, 'bandeira');
      } catch (err) {
        setPdfError(err instanceof Error ? err.message : 'Nao foi possivel gerar o PDF.');
      } finally {
        setDownloadingPdf(false);
      }
    }, 30);
  }

  function handleDownloadPng() {
    if (!colors || gridWidth === 0 || gridHeight === 0) return;
    const hasOverlay = showFineGrid || showCoarseGrid || showNumbers || separatePlacas;
    const canvas = hasOverlay
      ? renderGridToAnnotatedCanvas(colors, gridWidth, gridHeight, {
          showFineGrid: showFineGrid || separatePlacas,
          fineGridColor,
          showCoarseGrid,
          coarseCols,
          coarseRows,
          coarseGridColor,
          separatePlacas,
          placaBorderColor,
          placaGapColor,
          showNumbers,
          colorNumberMap,
        })
      : renderGridToCleanCanvas(colors, gridWidth, gridHeight);
    const filename = `${slugifyFilename(nome || 'bandeira')}${separatePlacas ? '-placas' : ''}.png`;
    downloadCanvasAsPng(canvas, filename, 'bandeira');
  }

  return (
    <div className="bandeira-workspace studio-editor-wrap is-bandeira">
      <div className="bandeira-main-panel">
        <div className="bandeira-panel-header studio-header-bar">
          <div>
            <h2>Bandeiras — Taqueamento de Imagem</h2>
            <p>Transforme qualquer foto ou desenho em bandeira pixelada pronta para cortar em tacos de papel de seda.</p>
          </div>
          {colors ? (
            <div className="studio-identity-badges">
              <span className="studio-pill bandeira">
                Bandeira · {gridWidth}×{gridHeight} tacos
              </span>
              <span className="studio-pill amber">
                {((gridWidth * CM_POR_PIXEL) / 100).toFixed(1).replace('.', ',')} m ×{' '}
                {((gridHeight * CM_POR_PIXEL) / 100).toFixed(1).replace('.', ',')} m
              </span>
              <span className="studio-pill">{colorSummary.length} cores</span>
            </div>
          ) : null}
        </div>

        {!colors ? (
          <div className="bandeira-upload-card">
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                gap: 8,
                marginBottom: 14,
              }}
            >
              <div style={{ padding: '10px 12px', borderRadius: 9, background: 'rgba(15, 23, 42, 0.72)', border: '1px solid #243247' }}>
                <strong style={{ display: 'block', fontSize: '0.79rem', color: '#38bdf8', marginBottom: 3 }}>1. Suba a imagem</strong>
                <span style={{ fontSize: '0.74rem', color: '#94a3b8', lineHeight: 1.35 }}>Envie uma arte nova para taquear ou importe um projeto já pronto.</span>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 9, background: 'rgba(15, 23, 42, 0.72)', border: '1px solid #243247' }}>
                <strong style={{ display: 'block', fontSize: '0.79rem', color: '#fbbf24', marginBottom: 3 }}>2. Tamanho e cores</strong>
                <span style={{ fontSize: '0.74rem', color: '#94a3b8', lineHeight: 1.35 }}>Escolha a largura/altura em tacos (cada taco = 10 cm) e a paleta de cores.</span>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 9, background: 'rgba(15, 23, 42, 0.72)', border: '1px solid #243247' }}>
                <strong style={{ display: 'block', fontSize: '0.79rem', color: '#34d399', marginBottom: 3 }}>3. Numere e baixe</strong>
                <span style={{ fontSize: '0.74rem', color: '#94a3b8', lineHeight: 1.35 }}>Retoque com o Lápis, veja a contagem de folhas (70×50 cm) e baixe o PDF.</span>
              </div>
            </div>

            <div className="bandeira-upload-options">
              <label className={`bandeira-upload-option bandeira-upload-option-primary${file ? ' has-file' : ''}`}>
                <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="bandeira-file-input-hidden" />
                <span className="bandeira-upload-option-icon">
                  {file ? <CheckCircle2 size={20} /> : <ImagePlus size={20} />}
                </span>
                <span className="bandeira-upload-option-text">
                  <strong>{file ? file.name : 'Escolher imagem'}</strong>
                  <small>{file ? 'Clique pra trocar a imagem' : 'Carregue uma foto ou desenho pra taquear'}</small>
                </span>
              </label>

              <label className="bandeira-upload-option" title="Pula tamanho e quantidade de cores — abre direto a tabela de cores pra editar">
                <input
                  type="file"
                  accept="image/*,.json"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (selected) void handleImportReadyProject(selected);
                  }}
                  className="bandeira-file-input-hidden"
                />
                <span className="bandeira-upload-option-icon">
                  <FolderOpen size={20} />
                </span>
                <span className="bandeira-upload-option-text">
                  <strong>Importe seu projeto pronto</strong>
                  <small>Veja a tabela de cores, numere as cores e organize por grades</small>
                </span>
              </label>
            </div>

            {error ? <p className="mold-import-error">{error}</p> : null}

            {file && !showCreatePanel ? (
              <button type="button" className="mold-save-button" onClick={() => setShowCreatePanel(true)}>
                <ImagePlus size={16} />
                Criar projeto
              </button>
            ) : null}

            {file && showCreatePanel ? (
              <div className="bandeira-create-panel">
                <div className="bandeira-size-fields">
                  <label className="auth-field">
                    <span>Largura (pixels / tacos)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Ex: 100"
                      value={larguraPxText}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9]/g, '');
                        setLarguraPxText(raw);
                        if (raw === '') {
                          setLarguraCm('');
                          return;
                        }
                        const n = Math.max(1, parseInt(raw, 10) || 1);
                        setLarguraCm(String(n * CM_POR_PIXEL));
                        if (lockAspect && imageAspect) {
                          const nextH = Math.max(1, Math.round(n / imageAspect));
                          setAlturaPxText(String(nextH));
                          setAlturaCm(String(nextH * CM_POR_PIXEL));
                        }
                      }}
                    />
                  </label>
                  <label className="auth-field">
                    <span>Altura (pixels / tacos)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Ex: 150"
                      value={alturaPxText}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9]/g, '');
                        setAlturaPxText(raw);
                        if (raw === '') {
                          setAlturaCm('');
                          return;
                        }
                        const n = Math.max(1, parseInt(raw, 10) || 1);
                        setAlturaCm(String(n * CM_POR_PIXEL));
                        if (lockAspect && imageAspect) {
                          const nextW = Math.max(1, Math.round(n * imageAspect));
                          setLarguraPxText(String(nextW));
                          setLarguraCm(String(nextW * CM_POR_PIXEL));
                        }
                      }}
                    />
                  </label>
                </div>
                {imageAspect && (
                  <label className="bandeira-ratio-toggle">
                    <input
                      type="checkbox"
                      checked={lockAspect}
                      onChange={(e) => setLockAspect(e.target.checked)}
                    />
                    Manter proporção original da imagem
                  </label>
                )}
                {larguraCm === '' || alturaCm === '' ? (
                  <p className="bandeira-size-hint">
                    Cada pixel da grade equivale a <strong>{CM_POR_PIXEL}cm</strong> reais (1 metro = 10 pixels).
                    Informe a largura e a altura em pixel pra continuar — ex: <strong>100 x 150</strong> pixels vira
                    uma bandeira de <strong>10 x 15 metros</strong>.
                  </p>
                ) : (
                  <p className="bandeira-size-hint">
                    Cada pixel da grade equivale a <strong>{CM_POR_PIXEL}cm</strong> reais (1 metro = 10 pixels). Para
                    criar uma bandeira de <strong>{formatCm(Number(larguraCm) / 100)} metros</strong> de largura
                    por <strong>{formatCm(Number(alturaCm) / 100)} metros</strong> de comprimento, coloque{' '}
                    <strong>
                      {Math.round(Number(larguraCm) / CM_POR_PIXEL)} x {Math.round(Number(alturaCm) / CM_POR_PIXEL)}
                    </strong>{' '}
                    — os valores ja preenchidos acima.
                  </p>
                )}
                <div className="bandeira-preview-box">
                  <canvas ref={previewCanvasRef} className="bandeira-preview-canvas" />
                  {previewLoading ? (
                    <div className="bandeira-preview-loading">
                      <Loader2 size={16} className="mold-import-spinner" />
                    </div>
                  ) : null}
                  {!previewBase && !previewLoading ? (
                    <p className="bandeira-preview-empty">Preencha largura e altura pra ver o preview</p>
                  ) : null}
                </div>

                <label className="auth-field">
                  <span>Quantidade de cores desejada</span>
                  <input type="number" min={2} {...numericFieldProps(targetColorCount, setTargetColorCount, 2)} />
                </label>
                <p className="bandeira-hint">O preview acima muda em tempo real conforme vc ajusta a quantidade de cores.</p>

                <button
                  type="button"
                  className="mold-save-button"
                  onClick={() => void handleCreateProject()}
                  disabled={!larguraCm || !alturaCm || loading}
                >
                  {loading ? <Loader2 size={16} className="mold-import-spinner" /> : <ImagePlus size={16} />}
                  {loading ? 'Taqueando...' : 'Taquear imagem'}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <div className="bandeira-toolbar">
              <div className="bandeira-toolbar-group bandeira-tools-group">
                <button
                  type="button"
                  className={tool === 'mover' ? 'active' : ''}
                  onClick={() => setTool('mover')}
                  title="Mover (arrastar pra navegar)"
                >
                  <Hand size={15} />
                  Mover
                </button>
                <button
                  type="button"
                  className={tool === 'lapis' ? 'active' : ''}
                  onClick={() => setTool('lapis')}
                  title="Lapis: clique esquerdo pinta com a cor selecionada, clique direito copia a cor do pixel"
                >
                  <Pencil size={15} />
                  Lapis
                </button>
                <button
                  type="button"
                  className={tool === 'contagotas' ? 'active' : ''}
                  onClick={() => setTool('contagotas')}
                  title="Conta-gotas: clique numa celula pra selecionar a cor dela"
                >
                  <Droplet size={15} />
                  Conta-gotas
                </button>
              </div>

              <div className="bandeira-toolbar-group">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={undoCount === 0}
                  title={undoCount > 0 ? `Desfazer (${undoCount} passo${undoCount > 1 ? 's' : ''} disponivel)` : 'Nada pra desfazer'}
                >
                  <Undo2 size={15} />
                  Desfazer{undoCount > 0 ? ` (${undoCount})` : ''}
                </button>
              </div>

              <div className="bandeira-toolbar-group">
                <button type="button" onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP))} title="Diminuir zoom">
                  <ZoomOut size={15} />
                </button>
                <span className="bandeira-zoom-label">{zoom}%</span>
                <button type="button" onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP))} title="Aumentar zoom">
                  <ZoomIn size={15} />
                </button>
                <button type="button" onClick={() => fitZoomToStage(gridWidth, gridHeight)} title="Ajustar pra caber na tela">
                  <Maximize2 size={15} />
                </button>
              </div>
            </div>

            <div className="studio-tool-tip">
              {tool === 'mover' ? (
                <>
                  <strong>Modo Mover:</strong> arraste a imagem para navegar pela grade ou use o scroll do mouse para dar zoom.
                </>
              ) : tool === 'lapis' ? (
                <>
                  <strong>Modo Lápis:</strong> clique ou arraste nos blocos para pintar com{' '}
                  <span
                    className="studio-tool-swatch"
                    style={{ background: selectedColor || customColor }}
                  />{' '}
                  (botão direito copia a cor de qualquer bloco).
                </>
              ) : (
                <>
                  <strong>Modo Conta-gotas:</strong> clique em qualquer cor do desenho para selecioná-la e trocar ou pintar com ela.
                </>
              )}
            </div>

            <div className="bandeira-canvas-area">
              <div className="bandeira-ruler-corner" />
              <canvas ref={rulerTopRef} className="bandeira-ruler bandeira-ruler-top" />
              <canvas ref={rulerLeftRef} className="bandeira-ruler bandeira-ruler-left" />
              <div
                className="bandeira-canvas-stage"
                ref={stageRef}
                onWheel={(e) => {
                  if (e.ctrlKey || tool === 'mover') {
                    e.preventDefault();
                    setZoom((z) =>
                      e.deltaY < 0
                        ? Math.min(ZOOM_MAX, z + ZOOM_STEP)
                        : Math.max(ZOOM_MIN, z - ZOOM_STEP)
                    );
                  }
                }}
              >
                <canvas
                  ref={canvasRef}
                  className={`bandeira-canvas tool-${tool}`}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={stopPainting}
                  onContextMenu={(event) => event.preventDefault()}
                />
              </div>
            </div>

            <div className="bandeira-actions-row">
              <button
                type="button"
                className="mold-import-button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem('sistema-novo:draft:bandeira');
                  } catch {}
                  setColors(null);
                  setGridWidth(0);
                  setGridHeight(0);
                  setFile(null);
                  setShowCreatePanel(false);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              >
                Trocar Imagem
              </button>
            </div>
          </>
        )}
      </div>

      {colors ? (
        <div className="bandeira-side-panel">
          <h3>Informacoes</h3>
          <div className="bandeira-info-grid">
            <div>
              <span>{isRealScale ? 'Grade real (1px = 1cm)' : 'Grade de trabalho'}</span>
              <strong>{gridWidth} x {gridHeight} px</strong>
            </div>
            <div>
              <span>Cores distintas</span>
              <strong>{colorSummary.length}</strong>
            </div>
          </div>

          <div className="studio-step-tabs" role="tablist" aria-label="Etapas da Bandeira">
            <button
              type="button"
              className={`studio-step-tab bandeira ${sidebarTab === 'cores' ? 'active' : ''}`}
              onClick={() => setSidebarTab('cores')}
            >
              <Palette size={15} />
              <span>1. Cores</span>
            </button>
            <button
              type="button"
              className={`studio-step-tab bandeira ${sidebarTab === 'numerar' ? 'active' : ''}`}
              onClick={() => setSidebarTab('numerar')}
            >
              <Hash size={15} />
              <span>2. Numerar</span>
            </button>
            <button
              type="button"
              className={`studio-step-tab bandeira ${sidebarTab === 'grades' ? 'active' : ''}`}
              onClick={() => setSidebarTab('grades')}
            >
              <Grid3x3 size={15} />
              <span>3. Grades</span>
            </button>
            <button
              type="button"
              className={`studio-step-tab bandeira ${sidebarTab === 'contagem' ? 'active' : ''}`}
              onClick={() => setSidebarTab('contagem')}
            >
              <Layers size={15} />
              <span>4. Folhas</span>
            </button>
            <button
              type="button"
              className={`studio-step-tab bandeira ${sidebarTab === 'dividir' ? 'active' : ''}`}
              onClick={() => setSidebarTab('dividir')}
              style={{ gridColumn: 'span 2' }}
            >
              <Scissors size={15} />
              <span>5. Dividir / Baixar PDF</span>
            </button>
          </div>

          {sidebarTab === 'cores' ? (
            <>
              <div className="bandeira-guide-box">
                <strong>Como usar Cores:</strong> reduza a paleta para facilitar a compra dos papéis, ou clique em
                qualquer cor da tabela abaixo para trocá-la ou pintar com o <strong>Lápis</strong>.
              </div>
              <h3>Reduzir cores</h3>
              <div className="bandeira-reduce-row">
                <input
                  type="number"
                  min={2}
                  max={colorSummary.length || 2}
                  {...numericFieldProps(targetColorCount, setTargetColorCount, 2)}
                />
                <button type="button" className="mold-import-button" onClick={handleReduceColors} disabled={reducing}>
                  {reducing ? <Loader2 size={15} className="mold-import-spinner" /> : null}
                  Reduzir para {targetColorCount} cores
                </button>
              </div>

              <h3>Cor personalizada</h3>
              <div className="bandeira-custom-color-row">
                <input type="color" value={customColor} onChange={(e) => setCustomColor(e.target.value)} />
                <button type="button" className="mold-import-button" onClick={handleUseCustomColor}>
                  Usar essa cor no Lapis
                </button>
              </div>
              <p className="bandeira-hint">Escolha qualquer cor nova (nao precisa existir na imagem) pra desenhar ou criar a moldura abaixo.</p>

              <div className="bandeira-border-row">
                <input type="number" min={1} {...numericFieldProps(borderThickness, setBorderThickness, 1)} />
                <span>px de espessura</span>
              </div>
              <button type="button" className="mold-import-button" onClick={handleCreateBorder}>
                Criar moldura com essa cor
              </button>

              {selectedColor ? (
                <>
                  <h3>Cor selecionada</h3>
                  <div className="bandeira-replace-row">
                    <span className="bandeira-swatch" style={{ background: selectedColor }} />
                    <code>{selectedColor}</code>
                  </div>

                  {colorSummary.some((entry) => entry.hex !== selectedColor) ? (
                    <>
                      <p className="bandeira-hint">Trocar por uma cor que ja existe no projeto:</p>
                      <div className="bandeira-existing-colors-list">
                        {colorSummary
                          .filter((entry) => entry.hex !== selectedColor)
                          .map((entry) => (
                            <button
                              type="button"
                              key={entry.hex}
                              className={`bandeira-existing-color-swatch ${replaceTarget === entry.hex ? 'active' : ''}`}
                              title={entry.name}
                              onClick={() => setReplaceTarget(entry.hex)}
                            >
                              <span className="bandeira-swatch" style={{ background: entry.hex }} />
                            </button>
                          ))}
                      </div>
                    </>
                  ) : null}

                  <p className="bandeira-hint">Ou escolha outra cor:</p>
                  <div className="bandeira-replace-row">
                    <input type="color" value={replaceTarget} onChange={(e) => setReplaceTarget(e.target.value)} />
                    <button type="button" className="mold-import-button" onClick={handleReplaceSelected}>
                      Trocar todas por essa cor
                    </button>
                  </div>
                  <p className="bandeira-hint">
                    Modo <strong>Lapis</strong>: clique esquerdo pinta com essa cor, clique direito num outro pixel
                    copia uma cor nova.
                  </p>
                </>
              ) : null}

              <h3>
                Tabela de cores <span className="bandeira-count-badge">{colorSummary.length}</span>
              </h3>
              <div className="bandeira-color-list">
                {colorSummary.map((entry) => (
                  <button
                    type="button"
                    key={entry.hex}
                    className={`bandeira-color-row ${selectedColor === entry.hex ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedColor(entry.hex);
                      setReplaceTarget(entry.hex);
                    }}
                  >
                    <span className="bandeira-swatch" style={{ background: entry.hex }} />
                    <span className="bandeira-color-name">{entry.name}</span>
                    <span className="bandeira-color-count">{entry.count.toLocaleString('pt-BR')}</span>
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {sidebarTab === 'numerar' ? (
            <>
              <div className="bandeira-guide-box">
                <strong>Pintura numerada:</strong> ative abaixo para exibir o número de cada cor sobre os blocos. Se o
                desenho estiver distante, clique em <strong>Aproximar</strong> para ler os números com clareza.
              </div>
              <h3>Numerar cores</h3>
              <label className="bandeira-toolbar-check">
                <input type="checkbox" checked={showNumbers} onChange={(e) => setShowNumbers(e.target.checked)} />
                Mostrar número de cada cor na grade
              </label>
              {showNumbers && zoom < 160 && (
                <button
                  type="button"
                  className="mold-import-button"
                  onClick={() => setZoom(200)}
                >
                  <ZoomIn size={14} />
                  Aproximar para ver números (200%)
                </button>
              )}
              <p className="bandeira-hint">
                Cada cor da tabela recebe um numero — aparece escrito em cima dos pixels dela na grade (so em zoom
                alto o bastante pra ficar legivel), estilo pintura numerada. Use como legenda pra separar/contar os
                papeis por cor.
              </p>

              <h3>
                Legenda <span className="bandeira-count-badge">{colorSummary.length}</span>
              </h3>
              <div className="bandeira-color-list">
                {colorSummary.map((entry, index) => (
                  <div key={entry.hex} className="bandeira-color-row bandeira-number-row">
                    <span className="bandeira-number-badge">{index + 1}</span>
                    <span className="bandeira-swatch" style={{ background: entry.hex }} />
                    <span className="bandeira-color-name">{entry.name}</span>
                    <span className="bandeira-color-count">{entry.count.toLocaleString('pt-BR')}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {sidebarTab === 'grades' ? (
            <>
              <div className="bandeira-guide-box">
                <strong>Grades de referência:</strong> a <em>Grade fina</em> marca cada taco individual; a{' '}
                <em>Grade de folhas</em> marca os blocos de papel (padrão 7×5 = 70×50 cm) para facilitar a montagem.
              </div>
              <h3>Grade fina</h3>
              <label className="bandeira-toolbar-check">
                <input type="checkbox" checked={showFineGrid} onChange={(e) => setShowFineGrid(e.target.checked)} />
                Mostrar 1 linha por pixel
              </label>
              <p className="bandeira-hint">Contorno fino em volta de cada pixel individual da grade.</p>
              <label className="auth-field bandeira-grid-color-field">
                <span>Cor da grade fina</span>
                <input type="color" value={fineGridColor} onChange={(e) => setFineGridColor(e.target.value)} />
              </label>

              <h3>Grade de folhas/tacos (Placas)</h3>
              <label className="bandeira-toolbar-check">
                <input type="checkbox" checked={showCoarseGrid} onChange={(e) => setShowCoarseGrid(e.target.checked)} />
                <Grid3x3 size={14} />
                Mostrar divisao em folhas/tacos
              </label>

              <label
                className="bandeira-toolbar-check"
                style={{
                  background: separatePlacas ? 'rgba(192, 38, 211, 0.16)' : 'rgba(15, 23, 42, 0.55)',
                  border: separatePlacas ? '1px solid rgba(217, 70, 239, 0.55)' : '1px solid #263349',
                  borderRadius: 8,
                  padding: '8px 10px',
                  marginTop: 6,
                }}
              >
                <input
                  type="checkbox"
                  checked={separatePlacas}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSeparatePlacas(checked);
                    if (checked) {
                      setShowFineGrid(true);
                      setPdfShowGrid(true);
                    }
                  }}
                />
                <span>
                  <strong>Separar placas</strong> (espaço branco + contorno colorido)
                </span>
              </label>

              {showCoarseGrid || separatePlacas ? (
                <>
                  <div className="bandeira-border-row" style={{ marginTop: 6 }}>
                    <input
                      type="number"
                      min={1}
                      {...numericFieldProps(coarseCols, setCoarseCols, 1)}
                      title={isRealScale ? 'Colunas (cm) por placa' : 'Colunas (tacos) por placa'}
                    />
                    <span>x</span>
                    <input
                      type="number"
                      min={1}
                      {...numericFieldProps(coarseRows, setCoarseRows, 1)}
                      title={isRealScale ? 'Linhas (cm) por placa' : 'Linhas (tacos) por placa'}
                    />
                  </div>
                  {!isRealScale && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      {[
                        { c: 7, r: 5, label: '7×5 (70×50)' },
                        { c: 10, r: 7, label: '10×7' },
                        { c: 10, r: 10, label: '10×10' },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          className="mold-secondary-button"
                          style={{
                            padding: '4px 9px',
                            fontSize: 11.5,
                            borderColor: coarseCols === p.c && coarseRows === p.r ? '#d946ef' : undefined,
                            color: coarseCols === p.c && coarseRows === p.r ? '#f5d0fe' : undefined,
                          }}
                          onClick={() => {
                            setCoarseCols(p.c);
                            setCoarseRows(p.r);
                          }}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : null}
              <p className="bandeira-hint">
                Cada placa tem <strong>{coarseCols} colunas</strong> por <strong>{coarseRows} linhas</strong>{' '}
                {isRealScale ? (
                  'de pixel (1px = 1cm) — mostra onde cada placa fisica comeca e termina.'
                ) : (
                  <>
                    de taco — equivale a <strong>{coarseCols * CM_POR_PIXEL} x {coarseRows * CM_POR_PIXEL} cm</strong>{' '}
                    por placa.
                  </>
                )}
              </p>
              {separatePlacas ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label className="auth-field bandeira-grid-color-field" style={{ margin: 0 }}>
                    <span>Contorno da placa</span>
                    <input type="color" value={placaBorderColor} onChange={(e) => setPlacaBorderColor(e.target.value)} />
                  </label>
                  <label className="auth-field bandeira-grid-color-field" style={{ margin: 0 }}>
                    <span>Cor do espaço</span>
                    <input type="color" value={placaGapColor} onChange={(e) => setPlacaGapColor(e.target.value)} />
                  </label>
                </div>
              ) : (
                <label className="auth-field bandeira-grid-color-field">
                  <span>Cor da grade de folhas/tacos</span>
                  <input type="color" value={coarseGridColor} onChange={(e) => setCoarseGridColor(e.target.value)} />
                </label>
              )}
            </>
          ) : null}

          {sidebarTab === 'contagem' ? (
            <>
              <div className="bandeira-guide-box">
                <strong>Lista de compras:</strong> informe o tamanho do taco que vai cortar (ex: 10 cm) para saber
                exatamente quantas folhas de papel comprar de cada cor.
              </div>
              <h3>Contagem de folha</h3>
              <p className="bandeira-hint">
                A quantidade de tacos de cada cor e sempre no taco padrao ({CM_POR_PIXEL}cm, o mesmo da grade de
                trabalho) e nao muda. O tamanho escolhido abaixo so afeta quantas folhas sao necessarias — um taco
                menor cabe mais vezes numa folha, entao precisa de menos folhas.
              </p>
              <label className="auth-field">
                <span>Tamanho do taco pra cortar (cm)</span>
                <input type="number" min={1} {...numericFieldProps(tacoSizeCm, setTacoSizeCm, 1)} />
              </label>
              <p className="bandeira-hint">
                Uma folha tem <strong>{FOLHA_NOMINAL_LARGURA_CM}x{FOLHA_NOMINAL_ALTURA_CM}cm</strong>, mas so a area
                util de <strong>{FOLHA_USAVEL_LARGURA_CM}x{FOLHA_USAVEL_ALTURA_CM}cm</strong> entra na contagem —
                entao cabem <strong>{tacosPerFolha} tacos</strong> de {tacoSizeCm}cm por folha.
              </p>

              <h3>
                Tacos e folhas por cor <span className="bandeira-count-badge">{tacoCountByColor.length}</span>
              </h3>
              <div className="bandeira-color-list">
                {tacoCountByColor.map((entry) => (
                  <div key={entry.hex} className="bandeira-color-row bandeira-number-row">
                    <span className="bandeira-swatch" style={{ background: entry.hex }} />
                    <span className="bandeira-color-name">{entry.name}</span>
                    <span className="bandeira-color-count">{entry.tacos.toLocaleString('pt-BR')} tacos ({CM_POR_PIXEL}cm)</span>
                    <span className="bandeira-color-count">{entry.folhas.toLocaleString('pt-BR')} folhas</span>
                  </div>
                ))}
              </div>
              <div
                className="bandeira-guide-box"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                  marginTop: 8,
                  fontWeight: 700,
                  color: '#f8fafc',
                }}
              >
                <span>Total geral da bandeira:</span>
                <span>
                  {tacoCountByColor.reduce((sum, entry) => sum + entry.tacos, 0).toLocaleString('pt-BR')} tacos ·{' '}
                  {tacoCountByColor.reduce((sum, entry) => sum + entry.folhas, 0).toLocaleString('pt-BR')} folhas
                </span>
              </div>
              <p className="bandeira-hint">Essa tabela sai junto com a tabela de cores no PDF (aba Dividir folha).</p>
            </>
          ) : null}

          {sidebarTab === 'dividir' ? (
            <>
              <div className="bandeira-guide-box">
                <strong>Exportar guia de montagem:</strong> escolha se deseja o PDF em folha inteira ou dividido em
                partes numeradas, e baixe ou envie direto por e-mail.
              </div>
              <h3>Dividir folha</h3>
              <p className="bandeira-hint">
                Gera um PDF de referencia pra contar/montar (estilo pintura numerada) — capa com a tabela de cores
                numerada, e depois o desenho da bandeira com a grade de folhas/tacos e o numero de cada cor em cima
                dos blocos, inteira ou dividida em partes.
              </p>
              <label className="auth-field">
                <span>Nome da bandeira</span>
                <input type="text" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Bandeira Santos" />
              </label>
              <h3>Configuração de página (Dividir folha)</h3>
              <div className="bandeira-division-options">
                <label className="bandeira-division-option">
                  <input type="radio" name="division-mode" checked={divisionMode === 'inteira'} onChange={() => setDivisionMode('inteira')} />
                  Inteira (1 página)
                </label>
                <label className="bandeira-division-option">
                  <input type="radio" name="division-mode" checked={divisionMode === '2'} onChange={() => setDivisionMode('2')} />
                  Dividir em 2 páginas (1×2)
                </label>
                <label className="bandeira-division-option">
                  <input type="radio" name="division-mode" checked={divisionMode === '4'} onChange={() => setDivisionMode('4')} />
                  Dividir em 4 páginas (2×2)
                </label>
                <label className="bandeira-division-option">
                  <input type="radio" name="division-mode" checked={divisionMode === '6'} onChange={() => setDivisionMode('6')} />
                  Dividir em 6 páginas (2×3)
                </label>
                <label className="bandeira-division-option">
                  <input type="radio" name="division-mode" checked={divisionMode === '8'} onChange={() => setDivisionMode('8')} />
                  Dividir em 8 páginas (2×4 vertical)
                </label>
                <label className="bandeira-division-option">
                  <input type="radio" name="division-mode" checked={divisionMode === '8h'} onChange={() => setDivisionMode('8h')} />
                  Dividir em 8 páginas (4×2 horizontal)
                </label>
                <label className="bandeira-division-option">
                  <input type="radio" name="division-mode" checked={divisionMode === 'custom'} onChange={() => setDivisionMode('custom')} />
                  Personalizado ({customPageCols}×{customPageRows} = {customPageCols * customPageRows} páginas)
                </label>
              </div>
              {divisionMode === 'custom' && (
                <div className="bandeira-border-row" style={{ marginTop: 4 }}>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    {...numericFieldProps(customPageCols, setCustomPageCols, 1)}
                    title="Colunas de páginas (1 a 8)"
                  />
                  <span>col ×</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    {...numericFieldProps(customPageRows, setCustomPageRows, 1)}
                    title="Linhas de páginas (1 a 8)"
                  />
                  <span>
                    lin = <strong>{Math.max(1, Math.min(8, customPageCols)) * Math.max(1, Math.min(8, customPageRows))} págs</strong>
                  </span>
                </div>
              )}
              <label className="bandeira-toolbar-check">
                <input type="checkbox" checked={showNumbers} onChange={(e) => setShowNumbers(e.target.checked)} />
                Mostrar número de cada cor nos tacos (branco no preto)
              </label>
              <label className="bandeira-toolbar-check">
                <input type="checkbox" checked={pdfShowFineGrid} onChange={(e) => setPdfShowFineGrid(e.target.checked)} />
                Mostrar contorno de cada taco no PDF
              </label>
              <label className="bandeira-toolbar-check">
                <input type="checkbox" checked={pdfShowGrid} onChange={(e) => setPdfShowGrid(e.target.checked)} />
                <Grid3x3 size={14} />
                Mostrar grade de placas no PDF ({coarseCols}×{coarseRows} tacos por placa)
              </label>
              <div
                style={{
                  background: separatePlacas ? 'rgba(192, 38, 211, 0.14)' : 'rgba(15, 23, 42, 0.55)',
                  border: separatePlacas ? '1px solid rgba(217, 70, 239, 0.55)' : '1px solid #263349',
                  borderRadius: 9,
                  padding: '9px 11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <label className="bandeira-toolbar-check" style={{ margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={separatePlacas}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSeparatePlacas(checked);
                      if (checked) {
                        setShowFineGrid(true);
                        setPdfShowGrid(true);
                      }
                    }}
                  />
                  <span>
                    <strong>Separar placas</strong> (espaçamento + contorno colorido no PDF, PNG e E-mail)
                  </span>
                </label>
                {separatePlacas && (
                  <>
                    <div className="bandeira-border-row" style={{ margin: 0 }}>
                      <input
                        type="number"
                        min={1}
                        {...numericFieldProps(coarseCols, setCoarseCols, 1)}
                        title="Colunas por placa"
                      />
                      <span>x</span>
                      <input
                        type="number"
                        min={1}
                        {...numericFieldProps(coarseRows, setCoarseRows, 1)}
                        title="Linhas por placa"
                      />
                      <span style={{ fontSize: 11.5, color: '#cbd5e1' }}>tacos/placa</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <label className="auth-field bandeira-grid-color-field" style={{ margin: 0 }}>
                        <span>Contorno</span>
                        <input type="color" value={placaBorderColor} onChange={(e) => setPlacaBorderColor(e.target.value)} />
                      </label>
                      <label className="auth-field bandeira-grid-color-field" style={{ margin: 0 }}>
                        <span>Espaço</span>
                        <input type="color" value={placaGapColor} onChange={(e) => setPlacaGapColor(e.target.value)} />
                      </label>
                    </div>
                  </>
                )}
              </div>

              {colors && gridWidth > 0 && gridHeight > 0 && (() => {
                const scaleToReal = isRealScale ? 1 : CM_POR_PIXEL;
                const realW = gridWidth * scaleToReal;
                const realH = gridHeight * scaleToReal;
                const realCC = coarseCols * scaleToReal;
                const realCR = coarseRows * scaleToReal;
                const stepXReal = getBandeiraSplitStep(realW, realCC, pdfShowGrid || separatePlacas);
                const stepYReal = getBandeiraSplitStep(realH, realCR, pdfShowGrid || separatePlacas);
                const pageGrid = resolveBandeiraPageGrid(divisionMode, customPageCols, customPageRows);
                const regsReal = computeBandeiraRegions(realW, realH, divisionMode, realCC, realCR, pdfShowGrid || separatePlacas, splitXReal, splitYReal, customPageCols, customPageRows);
                const workRegs = regsReal.map((r) => ({
                  ...r,
                  x0: Math.round(r.x0 / scaleToReal),
                  y0: Math.round(r.y0 / scaleToReal),
                  x1: Math.round(r.x1 / scaleToReal),
                  y1: Math.round(r.y1 / scaleToReal),
                }));
                const activeSplitXReal = pageGrid.cols === 2 ? regsReal[0]?.x1 ?? null : null;
                const activeSplitYReal = pageGrid.rows === 2 ? regsReal[0]?.y1 ?? null : null;
                return (
                  <PdfSplitPreview
                    title={nome.trim() || 'Bandeira'}
                    colors={colors}
                    gridWidth={gridWidth}
                    gridHeight={gridHeight}
                    regions={workRegs}
                    tacoCells={isRealScale ? CM_POR_PIXEL : 1}
                    coarseCols={coarseCols}
                    coarseRows={coarseRows}
                    showFineGrid={pdfShowFineGrid}
                    showCoarseGrid={pdfShowGrid}
                    coarseGridColor={coarseGridColor}
                    separatePlacas={separatePlacas}
                    placaBorderColor={placaBorderColor}
                    placaGapColor={placaGapColor}
                    showNumbers={showNumbers}
                    colorNumberMap={colorNumberMap}
                    cmPerCell={scaleToReal}
                    divisionMode={divisionMode}
                    pageCols={pageGrid.cols}
                    pageRows={pageGrid.rows}
                    splitX={activeSplitXReal}
                    splitY={activeSplitYReal}
                    stepX={stepXReal}
                    stepY={stepYReal}
                    onShiftSplitX={(delta) =>
                      setSplitXReal(snapSplitCoord((activeSplitXReal ?? realW / 2) + delta, realW, stepXReal))
                    }
                    onShiftSplitY={(delta) =>
                      setSplitYReal(snapSplitCoord((activeSplitYReal ?? realH / 2) + delta, realH, stepYReal))
                    }
                    onResetSplit={() => {
                      setSplitXReal(null);
                      setSplitYReal(null);
                    }}
                  />
                );
              })()}

              <h3>
                Tabela de cores <span className="bandeira-count-badge">{colorSummary.length}</span>
              </h3>
              <div className="bandeira-color-list">
                {colorSummary.map((entry, index) => (
                  <div key={entry.hex} className="bandeira-color-row bandeira-number-row">
                    <span className="bandeira-number-badge">{index + 1}</span>
                    <span className="bandeira-swatch" style={{ background: entry.hex }} />
                    <span className="bandeira-color-name">{entry.name}</span>
                    <span className="bandeira-color-count">{entry.count.toLocaleString('pt-BR')}</span>
                  </div>
                ))}
              </div>

              {pdfError ? <p className="mold-import-error">{pdfError}</p> : null}
              <button type="button" className="mold-save-button" onClick={() => void handleDownloadPdf()} disabled={downloadingPdf}>
                {downloadingPdf ? <Loader2 size={16} className="mold-import-spinner" /> : <Download size={16} />}
                {downloadingPdf ? 'Gerando PDF...' : 'Baixar PDF'}
              </button>
              <button type="button" className="mold-secondary-button" onClick={handleDownloadPng}>
                <FileImage size={16} />
                Baixar Imagem (PNG)
              </button>
              <button type="button" className="mold-secondary-button" onClick={() => setShowEmailModal(true)}>
                <Send size={16} />
                Enviar por email
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {showEmailModal ? (
        <SendBandeiraEmailModal
          nome={nome.trim() || 'Bandeira'}
          larguraCm={Number(larguraCm) || gridWidth}
          alturaCm={Number(alturaCm) || gridHeight}
          coresDistintas={colorSummary.length}
          buildPdfBlob={buildCurrentPdfBlob}
          onClose={() => setShowEmailModal(false)}
        />
      ) : null}

      {pendingCropFile ? (
        <ImageCropModal
          file={pendingCropFile}
          onConfirm={handleCropConfirm}
          onUseWhole={handleCropUseWhole}
          onCancel={handleCropCancel}
        />
      ) : null}

      {colors && (
        <nav className="bandeira-mobile-bottom-bar" aria-label="Navegação inferior móvel">
          <button
            type="button"
            className={`mobile-bar-btn ${tool === 'mover' ? 'active' : ''}`}
            onClick={() => setTool('mover')}
            title="Ferramenta Mover"
          >
            <Hand size={18} />
            <span>Mover</span>
          </button>
          <button
            type="button"
            className={`mobile-bar-btn ${tool === 'lapis' ? 'active' : ''}`}
            onClick={() => setTool('lapis')}
            title="Ferramenta Lápis"
          >
            <Pencil size={18} />
            <span>Lápis</span>
          </button>
          <button
            type="button"
            className={`mobile-bar-btn ${tool === 'contagotas' ? 'active' : ''}`}
            onClick={() => setTool('contagotas')}
            title="Conta-gotas"
          >
            <Droplet size={18} />
            <span>Gotas</span>
          </button>
          <button
            type="button"
            className={`mobile-bar-btn ${sidebarTab === 'cores' ? 'active' : ''}`}
            onClick={() => {
              setSidebarTab('cores');
              document.querySelector('.bandeira-side-panel')?.scrollIntoView({ behavior: 'smooth' });
            }}
            title="Aba de Cores"
          >
            <Palette size={18} />
            <span>Cores</span>
          </button>
          <button
            type="button"
            className={`mobile-bar-btn ${sidebarTab === 'numerar' ? 'active' : ''}`}
            onClick={() => {
              setSidebarTab('numerar');
              document.querySelector('.bandeira-side-panel')?.scrollIntoView({ behavior: 'smooth' });
            }}
            title="Aba Numerar"
          >
            <Hash size={18} />
            <span>Numerar</span>
          </button>
          <button
            type="button"
            className={`mobile-bar-btn ${sidebarTab === 'grades' ? 'active' : ''}`}
            onClick={() => {
              setSidebarTab('grades');
              document.querySelector('.bandeira-side-panel')?.scrollIntoView({ behavior: 'smooth' });
            }}
            title="Aba Grades"
          >
            <Grid3x3 size={18} />
            <span>Grades</span>
          </button>
          <button
            type="button"
            className={`mobile-bar-btn ${sidebarTab === 'dividir' || sidebarTab === 'contagem' ? 'active' : ''}`}
            onClick={() => {
              setSidebarTab('dividir');
              document.querySelector('.bandeira-side-panel')?.scrollIntoView({ behavior: 'smooth' });
            }}
            title="Aba Exportar"
          >
            <Layers size={18} />
            <span>Exportar</span>
          </button>
        </nav>
      )}
    </div>
  );
}
