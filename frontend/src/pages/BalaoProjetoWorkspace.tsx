import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  BoxSelect,
  Check,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  Droplet,
  Eraser,
  Eye,
  FileImage,
  FlipHorizontal,
  FlipVertical,
  FolderOpen,
  Grid3x3,
  Hand,
  Layers,
  LayoutGrid,
  Loader2,
  Mail,
  Maximize2,
  Minus,
  PaintBucket,
  Paintbrush,
  Palette,
  Redo2,
  Repeat,
  Ruler,
  Save,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildColorSummary,
  computeTacosPerFolha,
  decodeGridRuns,
  encodeGridRuns,
  reduceBandeiraPalette,
  replaceColorInGrid,
} from '../lib/bandeiraImage';
import {
  BALAO_COLOR_PALETTES,
  bresenhamLine,
  floodFillCells,
  rectangleCells,
  resolveAffectedPoints,
  type BalaoTool,
  type MirrorStampOptions,
} from '../lib/balaoProjetoPalettes';
import {
  buildThumbnailDataUrl,
  clearBalaoProjetoDraft,
  deleteBalaoProjeto,
  listBalaoProjetos,
  loadBalaoProjetoDraft,
  saveBalaoProjeto,
  saveBalaoProjetoDraft,
  type BalaoProjetoData,
  type BalaoProjetoMode,
} from '../lib/balaoProjetoStorage';
import { buildBalaoProjetoPdf } from '../lib/balaoProjetoPdf';
import { findClosestCatalogColor } from '../lib/bandeiraColors';
import { hexToRgb } from '../lib/colorMath';
import { readLanternaNativePixelGrid, readLanternaPixelGridFromFile } from '../lib/lanternaGrid';
import { renderFileToImageFile } from '../lib/pdfToImage';
import { downloadBlob, downloadCanvasAsPng, slugifyFilename } from '../lib/pdfExport';
import { numericFieldProps } from '../lib/numericInput';
import { ApiError, sendPlotterEmail } from '../lib/api';
import { useAuth } from '../lib/auth';
import { BalloonThumbSvg } from '../components/BalloonThumbSvg';
import { MoldCatalogPickerModal } from '../components/MoldCatalogPickerModal';
import {
  buildMoldCatalogIndex,
  loadMoldCatalogData,
  type MoldDataEntry,
  type MoldOption,
} from '../lib/moldCatalog';
import type { GomoWizardInitialConfig } from './GomoWizardWorkspace';
import './BalaoProjetoWorkspace.css';

const BalaoProjeto3DPreview = lazy(() =>
  import('../components/BalaoProjeto3DPreview').then((m) => ({ default: m.BalaoProjeto3DPreview }))
);

const MAX_BALAO_SIDE = 400;
const MAX_BALAO_CELLS = 60000;
const CELL_BASE_PX_DEFAULT = 14;
const MAX_CANVAS_DIMENSION_PX = 14000;
const ZOOM_MIN = 25;
const ZOOM_MAX = 600;
const ZOOM_STEP = 20;
const MAX_HISTORY_STEPS = 25;

const BALLOON_SIZE_PRESETS_CM = [200, 300, 400, 500, 600, 800, 1000, 1200, 1500];
const TACO_SIZE_PRESETS_CM = [3, 4, 5, 7, 10];
const GOMO_PRESETS = [12, 16, 20, 24, 25, 32, 40];

type InspectorTab = 'paleta' | 'grades' | 'contagem' | 'exportar';

interface SelectionRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface ClipboardData {
  width: number;
  height: number;
  cells: string[];
}

interface PendingPaste {
  x: number;
  y: number;
  width: number;
  height: number;
  cells: string[];
}

function computeCellBasePx(gridWidth: number, gridHeight: number): number {
  const maxDim = Math.max(gridWidth, gridHeight, 1);
  const maxCellPxAtMaxZoom = MAX_CANVAS_DIMENSION_PX / (maxDim * (ZOOM_MAX / 100));
  return Math.max(2, Math.min(CELL_BASE_PX_DEFAULT, maxCellPxAtMaxZoom));
}

function generateId(): string {
  return `bp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface BalaoProjetoWorkspaceProps {
  onCreateMold?: (config: GomoWizardInitialConfig) => void;
}

export function BalaoProjetoWorkspace({ onCreateMold }: BalaoProjetoWorkspaceProps = {}) {
  const { token, user } = useAuth();

  // Tela atual: configuracao inicial, editor de pintura ou galeria salva local
  const [viewMode, setViewMode] = useState<'editor' | 'gallery'>('editor');
  const [savedProjects, setSavedProjects] = useState<BalaoProjetoData[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);

  // Parametros de configuracao (tela inicial e metadados ativos)
  const [mode, setMode] = useState<BalaoProjetoMode>('balao');
  const [nome, setNome] = useState('Meu Projeto de Balão');
  const [tamanhoBalaoCm, setTamanhoBalaoCm] = useState(300);
  const [tacoSizeCm, setTacoSizeCm] = useState(3);
  const [gomos, setGomos] = useState(25);
  const [tacosPorGomo, setTacosPorGomo] = useState(8);
  const [tacosSubindo, setTacosSubindo] = useState(100);
  const [subindoManual, setSubindoManual] = useState(false);
  const [corrido, setCorrido] = useState(false);

  // Modo grade livre (20 x 100 ou 200 x 100 etc.)
  const [livreCols, setLivreCols] = useState(200);
  const [livreRows, setLivreRows] = useState(100);

  // Grade customizada (Placas — ex.: 20 x 10 tacos)
  const [customGridEnabled, setCustomGridEnabled] = useState(true);
  const [customGridCols, setCustomGridCols] = useState(20);
  const [customGridRows, setCustomGridRows] = useState(10);
  const [customGridColor, setCustomGridColor] = useState('#9333ea');
  const [customGridThickness, setCustomGridThickness] = useState(3);

  // Fundo inicial
  const [backgroundColor, setBackgroundColor] = useState('#ffffff');
  const [ignoreBackgroundInCount, setIgnoreBackgroundInCount] = useState(false);

  // Estado ativo da grade em edicao
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [gridWidth, setGridWidth] = useState(0);
  const [gridHeight, setGridHeight] = useState(0);
  const [colors, setColors] = useState<string[] | null>(null);
  const [mirrorGomos, setMirrorGomos] = useState(true);

  // Ferramentas e estúdio
  const [tool, setTool] = useState<BalaoTool>('pincel');
  const [brushSize, setBrushSize] = useState(1);
  const [rectFilled, setRectFilled] = useState(true);
  const [mirrorH, setMirrorH] = useState(false);
  const [mirrorV, setMirrorV] = useState(false);
  const [activeColor, setActiveColor] = useState('#ef4444');
  const [recentColors, setRecentColors] = useState<string[]>([
    '#ef4444',
    '#f97316',
    '#facc15',
    '#22c55e',
    '#2563eb',
    '#9333ea',
    '#ffffff',
    '#000000',
  ]);
  const [activePaletteId, setActivePaletteId] = useState(BALAO_COLOR_PALETTES[1].id);
  const [replaceTarget, setReplaceTarget] = useState('#2563eb');
  const [targetColorCount, setTargetColorCount] = useState(8);
  const [borderThickness, setBorderThickness] = useState(1);

  // Exibicao de linhas e numeros
  const [zoom, setZoom] = useState(100);
  const [showFineGrid, setShowFineGrid] = useState(true);
  const [fineGridColor, setFineGridColor] = useState('#475569');
  const [showGomoLines, setShowGomoLines] = useState(true);
  const [gomoLineColor, setGomoLineColor] = useState('#0284c7');
  const [showNumbers, setShowNumbers] = useState(false);
  const [spacedEnabled, setSpacedEnabled] = useState(false);
  const [spacedCols, setSpacedCols] = useState(1);
  const [spacedRows, setSpacedRows] = useState(0);
  const [spacedBorderColor, setSpacedBorderColor] = useState('#ef4444');
  const [spacedGapColor, setSpacedGapColor] = useState('#ffffff');
  const [show3dPreview, setShow3dPreview] = useState(false);
  const [expanded3d, setExpanded3d] = useState(false);
  const [selected3dMoldKey, setSelected3dMoldKey] = useState('Piao3');
  const [live3dColors, setLive3dColors] = useState<string[] | null>(null);
  const last3dSyncRef = useRef(0);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('paleta');

  // Cursor / selecao / preview de forma
  const [cursorCell, setCursorCell] = useState<{ x: number; y: number } | null>(null);
  const [shapePreviewCells, setShapePreviewCells] = useState<Array<[number, number]>>([]);
  const [selection, setSelection] = useState<SelectionRect | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardData | null>(null);
  const [pendingPaste, setPendingPaste] = useState<PendingPaste | null>(null);

  // Historico (Undo / Redo)
  const historyRef = useRef<string[][]>([]);
  const redoRef = useRef<string[][]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  // Exportacao / Status
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [draftChecked, setDraftChecked] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [includePlacasPages, setIncludePlacasPages] = useState(true);
  const [clientPreviewOpen, setClientPreviewOpen] = useState(false);
  const clientPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailTargetType, setEmailTargetType] = useState<'cliente' | 'grafica'>('cliente');
  const [emailCleanGrafica, setEmailCleanGrafica] = useState(false);
  const [mailTo, setMailTo] = useState('');
  const [mailRecipientName, setMailRecipientName] = useState('');
  const [mailMessage, setMailMessage] = useState('');
  const [sendingMail, setSendingMail] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailSuccess, setMailSuccess] = useState<string | null>(null);

  // Criar Molde com este Projeto (antes de exportar)
  const [createMoldOpen, setCreateMoldOpen] = useState(false);
  const [createMoldPickerOpen, setCreateMoldPickerOpen] = useState(false);
  const [moldCatalogData, setMoldCatalogData] = useState<Record<string, MoldDataEntry> | null>(null);
  const [moldCatalogList, setMoldCatalogList] = useState<MoldOption[]>([]);
  const [moldCatalogByCategory, setMoldCatalogByCategory] = useState<Record<string, MoldOption[]>>({});
  const [loadingMoldCatalog, setLoadingMoldCatalog] = useState(false);
  const [moldCatalogError, setMoldCatalogError] = useState<string | null>(null);
  const [moldLengthCm, setMoldLengthCm] = useState(500);
  const [moldGomos, setMoldGomos] = useState(25);
  const [moldColsPerGomo, setMoldColsPerGomo] = useState(8);
  const [moldSeamCm, setMoldSeamCm] = useState(1);
  const [moldTacoSeamCm, setMoldTacoSeamCm] = useState(0.5);
  const [moldScaleFitMode, setMoldScaleFitMode] = useState<'fit-rows' | 'exact-taco'>('fit-rows');

  // Refs do canvas e gestos
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const workingColorsRef = useRef<string[] | null>(null);
  const paintingRef = useRef(false);
  const paintedInGestureRef = useRef(false);
  const lastDrawCellRef = useRef<{ x: number; y: number } | null>(null);
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const selectionStartRef = useRef<{ x: number; y: number } | null>(null);
  const pasteDragRef = useRef<{ startClientX: number; startClientY: number; startX: number; startY: number } | null>(null);
  const panRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    isRightButton?: boolean;
    rightMoved?: boolean;
    rightSampleCoords?: { x: number; y: number } | null;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  // Recalcula tacos subindo automaticamente ao mudar tamanho do balao ou taco (se nao editou manual)
  useEffect(() => {
    if (colors || subindoManual) return;
    const computed = Math.max(1, Math.round(Math.max(10, tamanhoBalaoCm) / Math.max(1, tacoSizeCm)));
    setTacosSubindo(computed);
  }, [tamanhoBalaoCm, tacoSizeCm, colors, subindoManual]);

  const plannedSize = useMemo(() => {
    if (mode === 'grade-livre') {
      return {
        width: Math.max(0, Math.floor(livreCols) || 0),
        height: Math.max(0, Math.floor(livreRows) || 0),
      };
    }
    return {
      width: Math.max(0, Math.floor(gomos) || 0) * Math.max(0, Math.floor(tacosPorGomo) || 0),
      height: Math.max(0, Math.floor(tacosSubindo) || 0),
    };
  }, [mode, livreCols, livreRows, gomos, tacosPorGomo, tacosSubindo]);

  const plannedExceedsLimit = useMemo(() => {
    if (plannedSize.width <= 0 || plannedSize.height <= 0) return false;
    return (
      plannedSize.width > MAX_BALAO_SIDE ||
      plannedSize.height > MAX_BALAO_SIDE ||
      plannedSize.width * plannedSize.height > MAX_BALAO_CELLS
    );
  }, [plannedSize]);

  const cellBasePx = useMemo(() => computeCellBasePx(gridWidth, gridHeight), [gridWidth, gridHeight]);

  const fitZoomToStage = useCallback((w: number, h: number) => {
    const stage = stageRef.current;
    const availW = Math.max(280, (stage?.clientWidth ?? 820) - 44);
    const availH = Math.max(300, Math.min(window.innerHeight * 0.64, 620) - 44);
    const base = computeCellBasePx(w, h);
    const fitW = (availW / (w * base)) * 100;
    const fitH = (availH / (h * base)) * 100;
    const rawFit = Math.min(fitW, fitH, ZOOM_MAX);
    const snapped = Math.max(ZOOM_MIN, Math.round(rawFit / 5) * 5);
    setZoom(snapped);
  }, []);

  // Carrega rascunho automatico ao montar
  useEffect(() => {
    let active = true;
    loadBalaoProjetoDraft(user?.id)
      .then((draft) => {
        if (!active || !draft) return;
        const decoded = decodeGridRuns(draft.colorsRuns);
        if (decoded.length === draft.gridWidth * draft.gridHeight && decoded.length > 0) {
          setCurrentProjectId(draft.id || null);
          setNome(draft.nome || 'Meu Projeto de Balão');
          setMode(draft.mode);
          setTamanhoBalaoCm(draft.tamanhoBalaoCm);
          setGomos(draft.gomos);
          setTacosPorGomo(draft.tacosPorGomo);
          setTacosSubindo(draft.tacosSubindo);
          setTacoSizeCm(draft.tacoSizeCm);
          setCorrido(draft.corrido);
          setMirrorGomos(draft.mirrorGomos);
          setBackgroundColor(draft.backgroundColor || '#ffffff');
          setIgnoreBackgroundInCount(!!draft.ignoreBackgroundInCount);
          setGridWidth(draft.gridWidth);
          setGridHeight(draft.gridHeight);
          setColors(decoded);
          setCustomGridEnabled(draft.customGridEnabled);
          setCustomGridCols(draft.customGridCols);
          setCustomGridRows(draft.customGridRows);
          setCustomGridColor(draft.customGridColor || '#9333ea');
          setCustomGridThickness(draft.customGridThickness || 3);
          setShowFineGrid(draft.showFineGrid);
          setFineGridColor(draft.fineGridColor || '#475569');
          setShowGomoLines(draft.showGomoLines);
          setGomoLineColor(draft.gomoLineColor || '#0284c7');
          setShowNumbers(draft.showNumbers);
          if (draft.spacedEnabled != null) setSpacedEnabled(draft.spacedEnabled);
          if (draft.spacedCols != null) setSpacedCols(draft.spacedCols);
          if (draft.spacedRows != null) setSpacedRows(draft.spacedRows);
          if (draft.spacedBorderColor) setSpacedBorderColor(draft.spacedBorderColor);
          if (draft.spacedGapColor) setSpacedGapColor(draft.spacedGapColor);
          requestAnimationFrame(() => fitZoomToStage(draft.gridWidth, draft.gridHeight));
        }
      })
      .finally(() => {
        if (active) setDraftChecked(true);
      });
    return () => {
      active = false;
    };
  }, [user?.id, fitZoomToStage]);

  // Auto-save do rascunho com debounce
  useEffect(() => {
    if (!draftChecked) return;
    if (!colors || gridWidth === 0 || gridHeight === 0) return;
    const timer = window.setTimeout(() => {
      const payload: BalaoProjetoData = {
        id: currentProjectId || 'draft',
        nome: nome || 'Projeto de Balão',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        mode,
        tamanhoBalaoCm,
        gomos,
        tacosPorGomo,
        tacosSubindo,
        tacoSizeCm,
        corrido,
        mirrorGomos,
        backgroundColor,
        ignoreBackgroundInCount,
        gridWidth,
        gridHeight,
        colorsRuns: encodeGridRuns(colors),
        customGridEnabled,
        customGridCols,
        customGridRows,
        customGridColor,
        customGridThickness,
        showFineGrid,
        fineGridColor,
        showGomoLines,
        gomoLineColor,
        showNumbers,
        spacedEnabled,
        spacedCols,
        spacedRows,
        spacedBorderColor,
        spacedGapColor,
      };
      void saveBalaoProjetoDraft(payload, user?.id);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    draftChecked,
    colors,
    gridWidth,
    gridHeight,
    currentProjectId,
    nome,
    mode,
    tamanhoBalaoCm,
    gomos,
    tacosPorGomo,
    tacosSubindo,
    tacoSizeCm,
    corrido,
    mirrorGomos,
    backgroundColor,
    ignoreBackgroundInCount,
    customGridEnabled,
    customGridCols,
    customGridRows,
    customGridColor,
    customGridThickness,
    showFineGrid,
    fineGridColor,
    showGomoLines,
    gomoLineColor,
    showNumbers,
    spacedEnabled,
    spacedCols,
    spacedRows,
    spacedBorderColor,
    spacedGapColor,
    user?.id,
  ]);

  useEffect(() => {
    workingColorsRef.current = colors ? colors.slice() : null;
  }, [colors]);

  const fullColorSummary = useMemo(() => (colors ? buildColorSummary(colors) : []), [colors]);
  const countableColorSummary = useMemo(() => {
    if (!ignoreBackgroundInCount) return fullColorSummary;
    const bgLower = backgroundColor.toLowerCase();
    return fullColorSummary.filter((c) => c.hex.toLowerCase() !== bgLower);
  }, [fullColorSummary, ignoreBackgroundInCount, backgroundColor]);

  const colorNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    countableColorSummary.forEach((entry, idx) => {
      map.set(entry.hex, idx + 1);
      map.set(entry.hex.toLowerCase(), idx + 1);
    });
    return map;
  }, [countableColorSummary]);

  const pushHistory = useCallback((snapshot: string[]) => {
    historyRef.current = [...historyRef.current.slice(-(MAX_HISTORY_STEPS - 1)), snapshot.slice()];
    redoRef.current = [];
    setUndoCount(historyRef.current.length);
    setRedoCount(0);
  }, []);

  const handleUndo = useCallback(() => {
    if (!colors || historyRef.current.length === 0) return;
    const previous = historyRef.current[historyRef.current.length - 1];
    historyRef.current = historyRef.current.slice(0, -1);
    redoRef.current = [...redoRef.current.slice(-(MAX_HISTORY_STEPS - 1)), colors.slice()];
    setUndoCount(historyRef.current.length);
    setRedoCount(redoRef.current.length);
    setColors(previous);
  }, [colors]);

  const handleRedo = useCallback(() => {
    if (!colors || redoRef.current.length === 0) return;
    const next = redoRef.current[redoRef.current.length - 1];
    redoRef.current = redoRef.current.slice(0, -1);
    historyRef.current = [...historyRef.current.slice(-(MAX_HISTORY_STEPS - 1)), colors.slice()];
    setUndoCount(historyRef.current.length);
    setRedoCount(redoRef.current.length);
    setColors(next);
  }, [colors]);

  const selectColorWithRecent = useCallback((hex: string) => {
    const clean = hex.toLowerCase();
    setActiveColor(clean);
    setRecentColors((prev) => [clean, ...prev.filter((c) => c.toLowerCase() !== clean)].slice(0, 12));
  }, []);

  const stampOptions = useMemo<MirrorStampOptions>(
    () => ({
      gridWidth,
      gridHeight,
      tacosPorGomo,
      mirrorGomos,
      mirrorH,
      mirrorV,
      mode,
    }),
    [gridWidth, gridHeight, tacosPorGomo, mirrorGomos, mirrorH, mirrorV, mode]
  );

  // Atalhos de teclado do estúdio
  useEffect(() => {
    if (!colors) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (pendingPaste) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleConfirmPaste();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setPendingPaste(null);
          return;
        }
        const arrows: Record<string, [number, number]> = {
          ArrowUp: [0, -1],
          ArrowDown: [0, 1],
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
        };
        if (arrows[e.key]) {
          e.preventDefault();
          const [dx, dy] = arrows[e.key];
          setPendingPaste((p) => (p ? { ...p, x: p.x + dx, y: p.y + dy } : p));
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'b') setTool('pincel');
      else if (key === 'e') setTool('borracha');
      else if (key === 'g') setTool('balde');
      else if (key === 'l') setTool('linha');
      else if (key === 'r') setTool('retangulo');
      else if (key === 'i') setTool('contagotas');
      else if (key === 'm') setTool('selecao');
      else if (key === 'h') setTool('mover');
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const spacedStepCols = spacedEnabled ? Math.max(1, spacedCols || 1) : Math.max(1, gridWidth || 1);
  const spacedStepRows = spacedEnabled && spacedRows > 0 ? spacedRows : Math.max(1, gridHeight || 1);
  const getSpacedGapPx = (cellPx: number) => (spacedEnabled ? Math.max(5, Math.round(cellPx * 0.55)) : 0);
  const getSpacedPadPx = (cellPx: number) => (spacedEnabled ? Math.max(4, Math.round(cellPx * 0.35)) : 0);

  // Desenho completo do canvas quando estado/zoom/grades/preview muda
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !colors || gridWidth === 0 || gridHeight === 0) return;

    const cellPx = cellBasePx * (zoom / 100);
    const gapPx = getSpacedGapPx(cellPx);
    const padPx = getSpacedPadPx(cellPx);
    const numBlockX = spacedEnabled ? Math.ceil(gridWidth / spacedStepCols) : 1;
    const numBlockY = spacedEnabled ? Math.ceil(gridHeight / spacedStepRows) : 1;

    const cellOrigin = (cx: number, cy: number): [number, number] => {
      if (!spacedEnabled) return [cx * cellPx, cy * cellPx];
      const bx = Math.floor(cx / spacedStepCols);
      const by = Math.floor(cy / spacedStepRows);
      return [padPx + cx * cellPx + bx * gapPx, padPx + cy * cellPx + by * gapPx];
    };

    const widthPx = spacedEnabled
      ? Math.max(1, Math.round(padPx * 2 + gridWidth * cellPx + Math.max(0, numBlockX - 1) * gapPx))
      : Math.max(1, Math.round(gridWidth * cellPx));
    const heightPx = spacedEnabled
      ? Math.max(1, Math.round(padPx * 2 + gridHeight * cellPx + Math.max(0, numBlockY - 1) * gapPx))
      : Math.max(1, Math.round(gridHeight * cellPx));
    canvas.width = widthPx;
    canvas.height = heightPx;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (spacedEnabled) {
      ctx.fillStyle = spacedGapColor || '#ffffff';
      ctx.fillRect(0, 0, widthPx, heightPx);
    }

    // 1. Celulas (RLE continuo no modo normal; por bloco no modo dividido e espacado)
    if (!spacedEnabled) {
      for (let y = 0; y < gridHeight; y += 1) {
        let runStart = 0;
        let runColor = colors[y * gridWidth];
        for (let x = 1; x <= gridWidth; x += 1) {
          const curr = x < gridWidth ? colors[y * gridWidth + x] : null;
          if (curr !== runColor) {
            ctx.fillStyle = runColor;
            ctx.fillRect(runStart * cellPx, y * cellPx, (x - runStart) * cellPx + 0.35, cellPx + 0.35);
            runStart = x;
            runColor = curr as string;
          }
        }
      }
    } else {
      for (let y = 0; y < gridHeight; y += 1) {
        const [, py] = cellOrigin(0, y);
        for (let x = 0; x < gridWidth; x += 1) {
          const [px] = cellOrigin(x, y);
          ctx.fillStyle = colors[y * gridWidth + x];
          ctx.fillRect(px, py, cellPx + 0.35, cellPx + 0.35);
        }
      }
    }

    // 2. Preview de linha / retangulo enquanto arrasta
    if (shapePreviewCells.length > 0) {
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = activeColor;
      for (const [px, py] of shapePreviewCells) {
        if (px >= 0 && py >= 0 && px < gridWidth && py < gridHeight) {
          const [ox, oy] = cellOrigin(px, py);
          ctx.fillRect(ox, oy, cellPx + 0.35, cellPx + 0.35);
        }
      }
      ctx.restore();
    }

    // 3. Colagem flutuante
    if (pendingPaste) {
      ctx.save();
      for (let dy = 0; dy < pendingPaste.height; dy += 1) {
        for (let dx = 0; dx < pendingPaste.width; dx += 1) {
          const tx = pendingPaste.x + dx;
          const ty = pendingPaste.y + dy;
          if (tx < 0 || ty < 0 || tx >= gridWidth || ty >= gridHeight) continue;
          const [ox, oy] = cellOrigin(tx, ty);
          ctx.fillStyle = pendingPaste.cells[dy * pendingPaste.width + dx];
          ctx.fillRect(ox, oy, cellPx + 0.35, cellPx + 0.35);
        }
      }
      const [p0x, p0y] = cellOrigin(Math.max(0, pendingPaste.x), Math.max(0, pendingPaste.y));
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(
        p0x + 1,
        p0y + 1,
        pendingPaste.width * cellPx - 2,
        pendingPaste.height * cellPx - 2
      );
      ctx.restore();
    }

    // 4. Grade fina (cada taco)
    if (showFineGrid && cellPx >= 3) {
      const { r, g, b } = hexToRgb(fineGridColor);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.42)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (!spacedEnabled) {
        for (let x = 0; x <= gridWidth; x += 1) {
          const px = Math.round(x * cellPx) + 0.5;
          ctx.moveTo(px, 0);
          ctx.lineTo(px, heightPx);
        }
        for (let y = 0; y <= gridHeight; y += 1) {
          const py = Math.round(y * cellPx) + 0.5;
          ctx.moveTo(0, py);
          ctx.lineTo(widthPx, py);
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

    // 5. Linhas de Gomo (modo balao, apenas quando nao espacado)
    if (!spacedEnabled && showGomoLines && mode === 'balao' && tacosPorGomo > 0) {
      ctx.strokeStyle = gomoLineColor;
      ctx.lineWidth = Math.max(1.5, Math.min(3, cellPx * 0.14));
      ctx.beginPath();
      for (let x = 0; x <= gridWidth; x += tacosPorGomo) {
        const px = Math.round(x * cellPx) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, heightPx);
      }
      ctx.stroke();
    }

    // 6. Grade Customizada / Placas (ex.: 20 x 10 roxo) OU Bordas do modo Dividido e Espacado
    if (spacedEnabled) {
      ctx.strokeStyle = spacedBorderColor || '#ef4444';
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
    } else if (customGridEnabled && customGridCols > 0 && customGridRows > 0) {
      ctx.strokeStyle = customGridColor;
      ctx.lineWidth = Math.max(1.5, customGridThickness);
      ctx.beginPath();
      for (let x = 0; x <= gridWidth; x += customGridCols) {
        const px = Math.min(widthPx - 0.5, Math.max(0.5, Math.round(x * cellPx)));
        ctx.moveTo(px, 0);
        ctx.lineTo(px, heightPx);
      }
      if (gridWidth % customGridCols !== 0) {
        ctx.moveTo(widthPx - 1, 0);
        ctx.lineTo(widthPx - 1, heightPx);
      }
      for (let y = 0; y <= gridHeight; y += customGridRows) {
        const py = Math.min(heightPx - 0.5, Math.max(0.5, Math.round(y * cellPx)));
        ctx.moveTo(0, py);
        ctx.lineTo(widthPx, py);
      }
      if (gridHeight % customGridRows !== 0) {
        ctx.moveTo(0, heightPx - 1);
        ctx.lineTo(widthPx, heightPx - 1);
      }
      ctx.stroke();
    }

    // 7. Guias sutis de simetria
    if (!spacedEnabled && (mirrorH || mirrorV)) {
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      if (mirrorH) {
        if (mode === 'balao' && mirrorGomos && tacosPorGomo > 0) {
          for (let g = 0; g < gomos; g += 1) {
            const mx = (g * tacosPorGomo + tacosPorGomo / 2) * cellPx;
            ctx.beginPath();
            ctx.moveTo(mx, 0);
            ctx.lineTo(mx, heightPx);
            ctx.stroke();
          }
        } else {
          const mx = (gridWidth / 2) * cellPx;
          ctx.beginPath();
          ctx.moveTo(mx, 0);
          ctx.lineTo(mx, heightPx);
          ctx.stroke();
        }
      }
      if (mirrorV) {
        const my = (gridHeight / 2) * cellPx;
        ctx.beginPath();
        ctx.moveTo(0, my);
        ctx.lineTo(widthPx, my);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. Numeracao das cores
    if (showNumbers && cellPx >= 11) {
      ctx.font = `700 ${Math.max(8, Math.floor(cellPx * 0.44))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = 0; y < gridHeight; y += 1) {
        for (let x = 0; x < gridWidth; x += 1) {
          const hex = colors[y * gridWidth + x];
          const num = colorNumberMap.get(hex) ?? colorNumberMap.get((hex || '').toLowerCase());
          if (num == null) continue;
          const { r, g, b } = hexToRgb(hex);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          ctx.fillStyle = lum > 145 ? '#0f172a' : '#ffffff';
          const [ox, oy] = cellOrigin(x, y);
          ctx.fillText(String(num), ox + cellPx / 2, oy + cellPx / 2);
        }
      }
    }

    // 9. Retangulo de selecao
    if (selection) {
      ctx.save();
      const [s0x, s0y] = cellOrigin(selection.x0, selection.y0);
      const [s1x, s1y] = cellOrigin(selection.x1, selection.y1);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(
        s0x + 1,
        s0y + 1,
        s1x + cellPx - s0x - 2,
        s1y + cellPx - s0y - 2
      );
      ctx.restore();
    }
  }, [
    colors,
    gridWidth,
    gridHeight,
    cellBasePx,
    zoom,
    shapePreviewCells,
    activeColor,
    pendingPaste,
    showFineGrid,
    fineGridColor,
    showGomoLines,
    mode,
    tacosPorGomo,
    gomos,
    gomoLineColor,
    customGridEnabled,
    customGridCols,
    customGridRows,
    customGridColor,
    customGridThickness,
    mirrorH,
    mirrorV,
    mirrorGomos,
    showNumbers,
    colorNumberMap,
    selection,
    spacedEnabled,
    spacedStepCols,
    spacedStepRows,
    spacedBorderColor,
    spacedGapColor,
  ]);

  const hasActiveGrid = Boolean(colors);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Zoom com o scroll do mouse em cima da prancha (nao-passivo para impedir rolagem da pagina)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !hasActiveGrid || viewMode !== 'editor') return;

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();

      const oldZoom = zoomRef.current;
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      let nextZoom = Math.round(oldZoom * factor);
      if (nextZoom === oldZoom) {
        nextZoom = oldZoom + (event.deltaY < 0 ? 5 : -5);
      }
      nextZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, nextZoom));
      if (nextZoom === oldZoom) return;

      const stageRect = stage.getBoundingClientRect();
      const pointerXInStage = event.clientX - stageRect.left;
      const pointerYInStage = event.clientY - stageRect.top;
      const ratio = nextZoom / oldZoom;
      const targetScrollLeft = (stage.scrollLeft + pointerXInStage) * ratio - pointerXInStage;
      const targetScrollTop = (stage.scrollTop + pointerYInStage) * ratio - pointerYInStage;

      setZoom(nextZoom);
      requestAnimationFrame(() => {
        stage.scrollLeft = Math.max(0, targetScrollLeft);
        stage.scrollTop = Math.max(0, targetScrollTop);
      });
    };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [hasActiveGrid, viewMode]);

  // Renderiza a previa limpa para o cliente sempre que o modal estiver aberto
  useEffect(() => {
    if (!clientPreviewOpen || !colors || gridWidth === 0 || gridHeight === 0) return;
    const canvas = clientPreviewCanvasRef.current;
    if (!canvas) return;

    const stepCols = spacedEnabled ? Math.max(1, spacedCols || 1) : gridWidth;
    const stepRows = spacedEnabled && spacedRows > 0 ? spacedRows : gridHeight;
    const numBX = spacedEnabled ? Math.ceil(gridWidth / stepCols) : 1;
    const numBY = spacedEnabled ? Math.ceil(gridHeight / stepRows) : 1;
    const cellPx = Math.max(8, Math.min(20, Math.floor(900 / Math.max(gridWidth, gridHeight))));
    const gapPx = spacedEnabled ? Math.max(6, Math.round(cellPx * 0.55)) : 0;
    const padPx = spacedEnabled ? Math.max(8, Math.round(cellPx * 0.45)) : 0;

    const wPx = padPx * 2 + gridWidth * cellPx + Math.max(0, numBX - 1) * gapPx;
    const hPx = padPx * 2 + gridHeight * cellPx + Math.max(0, numBY - 1) * gapPx;
    canvas.width = wPx;
    canvas.height = hPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = spacedEnabled ? (spacedGapColor || '#ffffff') : '#ffffff';
    ctx.fillRect(0, 0, wPx, hPx);

    const originAt = (cx: number, cy: number): [number, number] => {
      if (!spacedEnabled) return [cx * cellPx, cy * cellPx];
      return [
        padPx + cx * cellPx + Math.floor(cx / stepCols) * gapPx,
        padPx + cy * cellPx + Math.floor(cy / stepRows) * gapPx,
      ];
    };

    for (let y = 0; y < gridHeight; y += 1) {
      for (let x = 0; x < gridWidth; x += 1) {
        const [ox, oy] = originAt(x, y);
        ctx.fillStyle = colors[y * gridWidth + x];
        ctx.fillRect(ox, oy, cellPx + 0.35, cellPx + 0.35);
      }
    }

    if (showFineGrid && cellPx >= 4) {
      const { r, g, b } = hexToRgb(fineGridColor);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.42)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let by = 0; by < numBY; by += 1) {
        const y0 = by * stepRows;
        const bRows = Math.min(stepRows, gridHeight - y0);
        const [, bTop] = originAt(0, y0);
        for (let bx = 0; bx < numBX; bx += 1) {
          const x0 = bx * stepCols;
          const bCols = Math.min(stepCols, gridWidth - x0);
          const [bLeft] = originAt(x0, y0);
          for (let lx = 0; lx <= bCols; lx += 1) {
            const px = Math.round(bLeft + lx * cellPx) + 0.5;
            ctx.moveTo(px, bTop);
            ctx.lineTo(px, bTop + bRows * cellPx);
          }
          for (let ly = 0; ly <= bRows; ly += 1) {
            const py = Math.round(bTop + ly * cellPx) + 0.5;
            ctx.moveTo(bLeft, py);
            ctx.lineTo(bLeft + bCols * cellPx, py);
          }
        }
      }
      ctx.stroke();
    }

    if (spacedEnabled) {
      ctx.strokeStyle = spacedBorderColor || '#ef4444';
      ctx.lineWidth = Math.max(2, Math.round(cellPx * 0.14));
      for (let by = 0; by < numBY; by += 1) {
        const y0 = by * stepRows;
        const bRows = Math.min(stepRows, gridHeight - y0);
        const [, bTop] = originAt(0, y0);
        for (let bx = 0; bx < numBX; bx += 1) {
          const x0 = bx * stepCols;
          const bCols = Math.min(stepCols, gridWidth - x0);
          const [bLeft] = originAt(x0, y0);
          ctx.strokeRect(bLeft, bTop, bCols * cellPx, bRows * cellPx);
        }
      }
    } else if (customGridEnabled && customGridCols > 0 && customGridRows > 0) {
      ctx.strokeStyle = customGridColor;
      ctx.lineWidth = Math.max(2, customGridThickness);
      ctx.beginPath();
      for (let x = 0; x <= gridWidth; x += customGridCols) {
        const px = Math.min(wPx - 0.5, Math.max(0.5, Math.round(x * cellPx)));
        ctx.moveTo(px, 0);
        ctx.lineTo(px, hPx);
      }
      for (let y = 0; y <= gridHeight; y += customGridRows) {
        const py = Math.min(hPx - 0.5, Math.max(0.5, Math.round(y * cellPx)));
        ctx.moveTo(0, py);
        ctx.lineTo(wPx, py);
      }
      ctx.stroke();
    }

    if (showNumbers && cellPx >= 9) {
      ctx.font = `700 ${Math.max(7, Math.floor(cellPx * 0.46))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = 0; y < gridHeight; y += 1) {
        for (let x = 0; x < gridWidth; x += 1) {
          const hex = colors[y * gridWidth + x];
          const num = colorNumberMap.get(hex) ?? colorNumberMap.get((hex || '').toLowerCase());
          if (num == null) continue;
          const { r, g, b } = hexToRgb(hex);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          ctx.fillStyle = lum > 145 ? '#0f172a' : '#ffffff';
          const [ox, oy] = originAt(x, y);
          ctx.fillText(String(num), ox + cellPx / 2, oy + cellPx / 2);
        }
      }
    }
  }, [
    clientPreviewOpen,
    colors,
    gridWidth,
    gridHeight,
    spacedEnabled,
    spacedCols,
    spacedRows,
    spacedBorderColor,
    spacedGapColor,
    customGridEnabled,
    customGridCols,
    customGridRows,
    customGridColor,
    customGridThickness,
    showFineGrid,
    fineGridColor,
    showNumbers,
    colorNumberMap,
  ]);

  function getCellCoords(event: { clientX: number; clientY: number }): { x: number; y: number } | null {
    const canvas = canvasRef.current;
    if (!canvas || gridWidth <= 0 || gridHeight <= 0) return null;
    const rect = canvas.getBoundingClientRect();
    const cellPx = cellBasePx * (zoom / 100);
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    if (!spacedEnabled) {
      const x = Math.floor(mx / cellPx);
      const y = Math.floor(my / cellPx);
      if (x < 0 || y < 0 || x >= gridWidth || y >= gridHeight) return null;
      return { x, y };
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
    if (x < 0 || y < 0 || x >= gridWidth || y >= gridHeight) return null;
    return { x, y };
  }

  function paintPointsDirect(points: Array<[number, number]>, color: string) {
    const working = workingColorsRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!working) return;
    const cellPx = cellBasePx * (zoom / 100);
    const gap = getSpacedGapPx(cellPx);
    const pad = getSpacedPadPx(cellPx);
    const { r, g, b } = hexToRgb(fineGridColor);
    const fineStroke = `rgba(${r}, ${g}, ${b}, 0.42)`;

    for (const [px, py] of points) {
      const idx = py * gridWidth + px;
      if (idx < 0 || idx >= working.length || working[idx] === color) continue;
      working[idx] = color;
      paintedInGestureRef.current = true;
      if (ctx) {
        const ox = spacedEnabled ? pad + px * cellPx + Math.floor(px / spacedStepCols) * gap : px * cellPx;
        const oy = spacedEnabled ? pad + py * cellPx + Math.floor(py / spacedStepRows) * gap : py * cellPx;
        ctx.fillStyle = color;
        ctx.fillRect(ox, oy, cellPx + 0.4, cellPx + 0.4);
        if (showFineGrid && cellPx >= 3) {
          ctx.strokeStyle = fineStroke;
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(ox) + 0.5, Math.round(oy) + 0.5, cellPx, cellPx);
        }
      }
    }
  }

  function sampleAt(x: number, y: number) {
    const source = workingColorsRef.current ?? colors;
    if (!source) return;
    const picked = source[y * gridWidth + x];
    if (picked) {
      selectColorWithRecent(picked);
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!colors) return;

    if (pendingPaste) {
      pasteDragRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startX: pendingPaste.x,
        startY: pendingPaste.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'mover' || e.button === 1 || e.button === 2) {
      const stage = stageRef.current;
      if (!stage) return;
      const rightCoords = e.button === 2 ? getCellCoords(e) : null;
      panRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: stage.scrollLeft,
        scrollTop: stage.scrollTop,
        isRightButton: e.button === 2,
        rightMoved: false,
        rightSampleCoords: rightCoords,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const coords = getCellCoords(e);
    if (!coords) return;

    if (tool === 'contagotas') {
      sampleAt(coords.x, coords.y);
      return;
    }

    if (tool === 'selecao') {
      selectionStartRef.current = coords;
      setSelection({ x0: coords.x, y0: coords.y, x1: coords.x, y1: coords.y });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'balde') {
      const indices = floodFillCells(colors, gridWidth, gridHeight, coords.x, coords.y, activeColor, stampOptions);
      if (indices.length > 0) {
        pushHistory(colors);
        const next = colors.slice();
        for (const idx of indices) {
          next[idx] = activeColor;
        }
        setColors(next);
      }
      return;
    }

    if (tool === 'linha' || tool === 'retangulo') {
      shapeStartRef.current = coords;
      setShapePreviewCells(resolveAffectedPoints(coords.x, coords.y, brushSize, stampOptions));
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Pincel ou Borracha
    const drawColor = tool === 'borracha' ? backgroundColor : activeColor;
    paintingRef.current = true;
    paintedInGestureRef.current = false;
    lastDrawCellRef.current = coords;
    workingColorsRef.current = colors.slice();
    e.currentTarget.setPointerCapture(e.pointerId);
    const affected = resolveAffectedPoints(coords.x, coords.y, brushSize, stampOptions);
    paintPointsDirect(affected, drawColor);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const coords = getCellCoords(e);
    setCursorCell(coords);

    if (pendingPaste && pasteDragRef.current) {
      const cellPx = cellBasePx * (zoom / 100);
      const dx = Math.round((e.clientX - pasteDragRef.current.startClientX) / cellPx);
      const dy = Math.round((e.clientY - pasteDragRef.current.startClientY) / cellPx);
      setPendingPaste((p) =>
        p ? { ...p, x: pasteDragRef.current!.startX + dx, y: pasteDragRef.current!.startY + dy } : p
      );
      return;
    }

    const pan = panRef.current;
    if (pan.active && pan.pointerId === e.pointerId) {
      const stage = stageRef.current;
      const dx = e.clientX - pan.startX;
      const dy = e.clientY - pan.startY;
      if (pan.isRightButton && !pan.rightMoved && Math.hypot(dx, dy) >= 3) {
        pan.rightMoved = true;
      }
      if (stage && (!pan.isRightButton || pan.rightMoved)) {
        stage.scrollLeft = pan.scrollLeft - dx;
        stage.scrollTop = pan.scrollTop - dy;
      }
      return;
    }

    if (!coords) return;

    if (tool === 'selecao' && selectionStartRef.current) {
      const s = selectionStartRef.current;
      setSelection({
        x0: Math.min(s.x, coords.x),
        y0: Math.min(s.y, coords.y),
        x1: Math.max(s.x, coords.x),
        y1: Math.max(s.y, coords.y),
      });
      return;
    }

    if ((tool === 'linha' || tool === 'retangulo') && shapeStartRef.current) {
      const s = shapeStartRef.current;
      const basePts =
        tool === 'linha'
          ? bresenhamLine(s.x, s.y, coords.x, coords.y)
          : rectangleCells(s.x, s.y, coords.x, coords.y, rectFilled);
      const expanded: Array<[number, number]> = [];
      const seen = new Set<number>();
      for (const [bx, by] of basePts) {
        const affected = resolveAffectedPoints(bx, by, tool === 'linha' ? brushSize : 1, stampOptions);
        for (const [ax, ay] of affected) {
          const key = ay * gridWidth + ax;
          if (!seen.has(key)) {
            seen.add(key);
            expanded.push([ax, ay]);
          }
        }
      }
      setShapePreviewCells(expanded);
      return;
    }

    if (paintingRef.current && (tool === 'pincel' || tool === 'borracha')) {
      const drawColor = tool === 'borracha' ? backgroundColor : activeColor;
      const prev = lastDrawCellRef.current ?? coords;
      const line = bresenhamLine(prev.x, prev.y, coords.x, coords.y);
      lastDrawCellRef.current = coords;
      for (const [lx, ly] of line) {
        const affected = resolveAffectedPoints(lx, ly, brushSize, stampOptions);
        paintPointsDirect(affected, drawColor);
      }
      if (show3dPreview && workingColorsRef.current) {
        const now = performance.now();
        if (now - last3dSyncRef.current > 180) {
          last3dSyncRef.current = now;
          setLive3dColors(workingColorsRef.current.slice());
        }
      }
    }
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    pasteDragRef.current = null;

    if (panRef.current.active && panRef.current.pointerId === e.pointerId) {
      const { isRightButton, rightMoved, rightSampleCoords } = panRef.current;
      panRef.current.active = false;
      panRef.current.pointerId = null;
      if (isRightButton && !rightMoved && rightSampleCoords) {
        sampleAt(rightSampleCoords.x, rightSampleCoords.y);
      }
    }

    if (selectionStartRef.current) {
      selectionStartRef.current = null;
    }

    if (shapeStartRef.current && colors) {
      if (shapePreviewCells.length > 0) {
        pushHistory(colors);
        const next = colors.slice();
        for (const [px, py] of shapePreviewCells) {
          if (px >= 0 && py >= 0 && px < gridWidth && py < gridHeight) {
            next[py * gridWidth + px] = activeColor;
          }
        }
        setColors(next);
      }
      shapeStartRef.current = null;
      setShapePreviewCells([]);
    }

    if (paintingRef.current) {
      paintingRef.current = false;
      lastDrawCellRef.current = null;
      if (paintedInGestureRef.current && colors && workingColorsRef.current) {
        pushHistory(colors);
        setColors(workingColorsRef.current.slice());
      }
      setLive3dColors(null);
      paintedInGestureRef.current = false;
    }
  }

  function handleCreateBlankProject() {
    if (plannedSize.width <= 0 || plannedSize.height <= 0 || plannedExceedsLimit) return;
    setError(null);
    const total = plannedSize.width * plannedSize.height;
    const nextColors = new Array<string>(total).fill(backgroundColor);
    setGridWidth(plannedSize.width);
    setGridHeight(plannedSize.height);
    setColors(nextColors);
    setMirrorGomos(mode === 'balao' ? !corrido : false);
    setCurrentProjectId(null);
    setSelection(null);
    setPendingPaste(null);
    historyRef.current = [];
    redoRef.current = [];
    setUndoCount(0);
    setRedoCount(0);
    setSaveMessage(null);
    requestAnimationFrame(() => fitZoomToStage(plannedSize.width, plannedSize.height));
  }

  async function handleImportImageOrJson(file: File, keepFixedGrid: boolean) {
    if (importing) return;
    setImporting(true);
    setError(null);
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(await file.text()) as Partial<BalaoProjetoData> & { colors?: string[] };
        const decoded = Array.isArray(parsed.colorsRuns)
          ? decodeGridRuns(parsed.colorsRuns)
          : Array.isArray(parsed.colors)
            ? parsed.colors
            : null;
        if (!parsed.gridWidth || !parsed.gridHeight || !decoded) {
          throw new Error('Arquivo JSON inválido.');
        }
        const w = Number(parsed.gridWidth);
        const h = Number(parsed.gridHeight);
        setMode(parsed.mode ?? 'balao');
        if (parsed.nome) setNome(parsed.nome);
        if (parsed.tamanhoBalaoCm) setTamanhoBalaoCm(parsed.tamanhoBalaoCm);
        if (parsed.gomos) setGomos(parsed.gomos);
        if (parsed.tacosPorGomo) setTacosPorGomo(parsed.tacosPorGomo);
        if (parsed.tacosSubindo) setTacosSubindo(parsed.tacosSubindo);
        if (parsed.tacoSizeCm) setTacoSizeCm(parsed.tacoSizeCm);
        if (parsed.corrido != null) setCorrido(parsed.corrido);
        if (parsed.mirrorGomos != null) setMirrorGomos(parsed.mirrorGomos);
        if (parsed.customGridEnabled != null) setCustomGridEnabled(parsed.customGridEnabled);
        if (parsed.customGridCols) setCustomGridCols(parsed.customGridCols);
        if (parsed.customGridRows) setCustomGridRows(parsed.customGridRows);
        if (parsed.customGridColor) setCustomGridColor(parsed.customGridColor);
        setGridWidth(w);
        setGridHeight(h);
        setColors(decoded);
        setCurrentProjectId(null);
        historyRef.current = [];
        redoRef.current = [];
        setUndoCount(0);
        setRedoCount(0);
        requestAnimationFrame(() => fitZoomToStage(w, h));
        return;
      }

      const imageFile = await renderFileToImageFile(file);
      let fitW = plannedSize.width;
      let fitH = plannedSize.height;
      if (keepFixedGrid) {
        if (plannedSize.width <= 0 || plannedSize.height <= 0 || plannedExceedsLimit) {
          throw new Error('Ajuste as dimensões da grade antes de converter.');
        }
        const raw = await readLanternaPixelGridFromFile(imageFile, plannedSize.width, plannedSize.height);
        setGridWidth(plannedSize.width);
        setGridHeight(plannedSize.height);
        setColors(raw);
        setMirrorGomos(mode === 'balao' ? !corrido : false);
      } else {
        const native = await readLanternaNativePixelGrid(imageFile, MAX_BALAO_SIDE);
        fitW = native.widthPx;
        fitH = native.heightPx;
        setMode('grade-livre');
        setLivreCols(native.widthPx);
        setLivreRows(native.heightPx);
        setGridWidth(native.widthPx);
        setGridHeight(native.heightPx);
        setColors(native.colors);
        setMirrorGomos(false);
      }
      if (!nome.trim() || nome === 'Meu Projeto de Balão') {
        setNome(file.name.replace(/\.[^.]+$/, ''));
      }
      setCurrentProjectId(null);
      historyRef.current = [];
      redoRef.current = [];
      setUndoCount(0);
      setRedoCount(0);
      requestAnimationFrame(() => fitZoomToStage(fitW, fitH));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível importar o arquivo.');
    } finally {
      setImporting(false);
    }
  }

  function handleCopyFirstGomoToAll() {
    if (!colors || mode !== 'balao' || tacosPorGomo <= 0) return;
    pushHistory(colors);
    const next = colors.slice();
    for (let y = 0; y < gridHeight; y += 1) {
      for (let gx = 0; gx < gridWidth; gx += 1) {
        const srcX = gx % tacosPorGomo;
        next[y * gridWidth + gx] = colors[y * gridWidth + srcX];
      }
    }
    setColors(next);
  }

  function handleCopySelection() {
    if (!selection || !colors) return;
    const w = selection.x1 - selection.x0 + 1;
    const h = selection.y1 - selection.y0 + 1;
    const cells = new Array<string>(w * h);
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        cells[dy * w + dx] = colors[(selection.y0 + dy) * gridWidth + (selection.x0 + dx)];
      }
    }
    setClipboard({ width: w, height: h, cells });
  }

  function handleFlipClipboardH() {
    if (!clipboard) return;
    const flipped = new Array<string>(clipboard.width * clipboard.height);
    for (let y = 0; y < clipboard.height; y += 1) {
      for (let x = 0; x < clipboard.width; x += 1) {
        flipped[y * clipboard.width + (clipboard.width - 1 - x)] = clipboard.cells[y * clipboard.width + x];
      }
    }
    setClipboard({ ...clipboard, cells: flipped });
  }

  function handlePasteBeside() {
    if (!clipboard || !selection) return;
    setPendingPaste({
      x: Math.min(gridWidth - 1, selection.x1 + 1),
      y: selection.y0,
      width: clipboard.width,
      height: clipboard.height,
      cells: clipboard.cells,
    });
  }

  function handleConfirmPaste() {
    if (!pendingPaste || !colors) return;
    pushHistory(colors);
    const next = colors.slice();
    for (let dy = 0; dy < pendingPaste.height; dy += 1) {
      const ty = pendingPaste.y + dy;
      if (ty < 0 || ty >= gridHeight) continue;
      for (let dx = 0; dx < pendingPaste.width; dx += 1) {
        const tx = pendingPaste.x + dx;
        if (tx < 0 || tx >= gridWidth) continue;
        next[ty * gridWidth + tx] = pendingPaste.cells[dy * pendingPaste.width + dx];
      }
    }
    setColors(next);
    setPendingPaste(null);
  }

  function handleRepeatSelectionToEnd() {
    if (!clipboard || !selection || !colors) return;
    pushHistory(colors);
    const next = colors.slice();
    let tx = selection.x1 + 1;
    while (tx < gridWidth) {
      for (let dy = 0; dy < clipboard.height; dy += 1) {
        const y = selection.y0 + dy;
        if (y < 0 || y >= gridHeight) continue;
        for (let dx = 0; dx < clipboard.width; dx += 1) {
          const x = tx + dx;
          if (x < 0 || x >= gridWidth) continue;
          next[y * gridWidth + x] = clipboard.cells[dy * clipboard.width + dx];
        }
      }
      tx += clipboard.width;
    }
    setColors(next);
  }

  function handleCreateBorder() {
    if (!colors || borderThickness <= 0) return;
    pushHistory(colors);
    const next = colors.slice();
    const t = Math.min(borderThickness, Math.floor(Math.min(gridWidth, gridHeight) / 2));
    for (let y = 0; y < gridHeight; y += 1) {
      for (let x = 0; x < gridWidth; x += 1) {
        if (x < t || y < t || x >= gridWidth - t || y >= gridHeight - t) {
          next[y * gridWidth + x] = activeColor;
        }
      }
    }
    setColors(next);
  }

  function handleReduceColors() {
    if (!colors || targetColorCount < 2) return;
    pushHistory(colors);
    setColors(reduceBandeiraPalette(colors, targetColorCount));
  }

  function handleReplaceColor(fromHex: string, toHex: string) {
    if (!colors) return;
    pushHistory(colors);
    setColors(replaceColorInGrid(colors, fromHex, toHex));
  }

  async function handleSaveProject() {
    if (!colors || gridWidth === 0 || gridHeight === 0 || saving) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const id = currentProjectId && currentProjectId !== 'draft' ? currentProjectId : generateId();
      const thumb = buildThumbnailDataUrl(colors, gridWidth, gridHeight);
      const data: BalaoProjetoData = {
        id,
        nome: nome.trim() || 'Projeto de Balão',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        mode,
        tamanhoBalaoCm,
        gomos,
        tacosPorGomo,
        tacosSubindo,
        tacoSizeCm,
        corrido,
        mirrorGomos,
        backgroundColor,
        ignoreBackgroundInCount,
        gridWidth,
        gridHeight,
        colorsRuns: encodeGridRuns(colors),
        customGridEnabled,
        customGridCols,
        customGridRows,
        customGridColor,
        customGridThickness,
        showFineGrid,
        fineGridColor,
        showGomoLines,
        gomoLineColor,
        showNumbers,
        spacedEnabled,
        spacedCols,
        spacedRows,
        spacedBorderColor,
        spacedGapColor,
        thumbnailDataUrl: thumb,
      };
      await saveBalaoProjeto(data);
      setCurrentProjectId(id);
      setSaveMessage('Projeto salvo em "Meus Projetos Salvos"!');
      setTimeout(() => setSaveMessage(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar.');
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenGallery() {
    setViewMode('gallery');
    setLoadingGallery(true);
    const items = await listBalaoProjetos();
    setSavedProjects(items);
    setLoadingGallery(false);
  }

  function handleLoadSavedProject(project: BalaoProjetoData) {
    const decoded = decodeGridRuns(project.colorsRuns);
    if (decoded.length !== project.gridWidth * project.gridHeight) return;
    setCurrentProjectId(project.id);
    setNome(project.nome);
    setMode(project.mode);
    setTamanhoBalaoCm(project.tamanhoBalaoCm);
    setGomos(project.gomos);
    setTacosPorGomo(project.tacosPorGomo);
    setTacosSubindo(project.tacosSubindo);
    setTacoSizeCm(project.tacoSizeCm);
    setCorrido(project.corrido);
    setMirrorGomos(project.mirrorGomos);
    setBackgroundColor(project.backgroundColor || '#ffffff');
    setIgnoreBackgroundInCount(!!project.ignoreBackgroundInCount);
    setGridWidth(project.gridWidth);
    setGridHeight(project.gridHeight);
    setColors(decoded);
    setCustomGridEnabled(project.customGridEnabled);
    setCustomGridCols(project.customGridCols);
    setCustomGridRows(project.customGridRows);
    setCustomGridColor(project.customGridColor || '#9333ea');
    setCustomGridThickness(project.customGridThickness || 3);
    setShowFineGrid(project.showFineGrid);
    setFineGridColor(project.fineGridColor || '#475569');
    setShowGomoLines(project.showGomoLines);
    setGomoLineColor(project.gomoLineColor || '#0284c7');
    setShowNumbers(project.showNumbers);
    setSpacedEnabled(!!project.spacedEnabled);
    setSpacedCols(project.spacedCols ?? 1);
    setSpacedRows(project.spacedRows ?? 0);
    setSpacedBorderColor(project.spacedBorderColor || '#ef4444');
    setSpacedGapColor(project.spacedGapColor || '#ffffff');
    historyRef.current = [];
    redoRef.current = [];
    setUndoCount(0);
    setRedoCount(0);
    setViewMode('editor');
    requestAnimationFrame(() => fitZoomToStage(project.gridWidth, project.gridHeight));
  }

  async function handleDeleteSavedProject(id: string) {
    await deleteBalaoProjeto(id);
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
  }

  function buildPdfBlob(opts?: { cleanGrafica?: boolean }): Blob {
    if (!colors) throw new Error('Sem grade ativa.');
    const cleanGrafica = Boolean(opts?.cleanGrafica);
    return buildBalaoProjetoPdf({
      nome: nome.trim() || 'Projeto de Balão',
      mode,
      tamanhoBalaoCm,
      gomos,
      tacosPorGomo,
      tacosSubindo,
      tacoSizeCm,
      corrido,
      gridWidth,
      gridHeight,
      colors,
      colorSummary: countableColorSummary,
      showFineGrid: cleanGrafica ? false : showFineGrid,
      fineGridColor,
      showGomoLines: cleanGrafica ? false : showGomoLines,
      gomoLineColor,
      customGridEnabled: cleanGrafica ? false : customGridEnabled,
      customGridCols,
      customGridRows,
      customGridColor,
      customGridThickness,
      showNumbers: cleanGrafica ? false : showNumbers,
      includePlacasPages: cleanGrafica ? false : includePlacasPages,
      spacedEnabled: cleanGrafica ? false : spacedEnabled,
      spacedCols,
      spacedRows,
      spacedBorderColor,
      spacedGapColor,
    });
  }

  function openEmailModal(target: 'cliente' | 'grafica') {
    setEmailTargetType(target);
    setMailError(null);
    setMailSuccess(null);
    if (target === 'grafica') {
      setEmailCleanGrafica(false);
      setMailMessage(
        `Olá! Segue o Projeto de Balão em PDF para impressão/produção na gráfica.\n• Projeto: ${nome}\n• Medida real: ${(realWidthCm / 100).toFixed(2).replace('.', ',')} × ${(realHeightCm / 100).toFixed(2).replace('.', ',')} m (${realWidthCm} × ${realHeightCm} cm)\n• Grade: ${gridWidth}×${gridHeight} tacos · Taco ${tacoSizeCm} cm${mode === 'balao' ? ` · ${gomos} gomos` : ''}\n• Cores distintas: ${countableColorSummary.length}\n• Enviado por: ${user?.name || 'Alisson Projetos'}`
      );
    } else {
      setEmailCleanGrafica(false);
      setMailMessage(
        `Olá! Segue em anexo o seu Projeto de Balão em PDF completo com mapa de montagem e tabela numerada de cores.\n• Projeto: ${nome}\n• Grade: ${gridWidth}×${gridHeight} tacos (taco de ${tacoSizeCm} cm)${spacedEnabled ? ` · Dividido e espaçado (${spacedCols} col)` : ''}\n• Enviado por: ${user?.name || 'Alisson Projetos'}`
      );
    }
    setEmailModalOpen(true);
  }

  function handleDownloadPdf() {
    if (!colors || downloadingPdf) return;
    setDownloadingPdf(true);
    setTimeout(() => {
      try {
        const blob = buildPdfBlob();
        downloadBlob(blob, `${slugifyFilename(nome || 'projeto-balao')}.pdf`, 'balao');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao gerar PDF.');
      } finally {
        setDownloadingPdf(false);
      }
    }, 30);
  }

  function handleDownloadPng(withOverlays: boolean) {
    if (!colors) return;
    if (withOverlays) {
      const stepCols = spacedEnabled ? Math.max(1, spacedCols || 1) : gridWidth;
      const stepRows = spacedEnabled && spacedRows > 0 ? spacedRows : gridHeight;
      const numBX = spacedEnabled ? Math.ceil(gridWidth / stepCols) : 1;
      const numBY = spacedEnabled ? Math.ceil(gridHeight / stepRows) : 1;
      const maxCanvasDim = 12000;
      const effX = spacedEnabled ? gridWidth + Math.max(0, numBX - 1) * 0.6 + 1 : gridWidth;
      const effY = spacedEnabled ? gridHeight + Math.max(0, numBY - 1) * 0.6 + 1 : gridHeight;
      const cellPx = Math.max(4, Math.min(24, Math.floor(maxCanvasDim / Math.max(effX, effY, 1))));
      const gapPx = spacedEnabled ? Math.max(6, Math.round(cellPx * 0.55)) : 0;
      const padPx = spacedEnabled ? Math.max(6, Math.round(cellPx * 0.4)) : 0;
      const wPx = spacedEnabled
        ? Math.max(1, Math.round(padPx * 2 + gridWidth * cellPx + Math.max(0, numBX - 1) * gapPx))
        : Math.max(1, Math.round(gridWidth * cellPx));
      const hPx = spacedEnabled
        ? Math.max(1, Math.round(padPx * 2 + gridHeight * cellPx + Math.max(0, numBY - 1) * gapPx))
        : Math.max(1, Math.round(gridHeight * cellPx));
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = wPx;
      exportCanvas.height = hPx;
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) return;

      const originAt = (cx: number, cy: number): [number, number] => {
        if (!spacedEnabled) return [cx * cellPx, cy * cellPx];
        return [
          padPx + cx * cellPx + Math.floor(cx / stepCols) * gapPx,
          padPx + cy * cellPx + Math.floor(cy / stepRows) * gapPx,
        ];
      };

      if (spacedEnabled) {
        ctx.fillStyle = spacedGapColor || '#ffffff';
        ctx.fillRect(0, 0, wPx, hPx);
      }

      for (let y = 0; y < gridHeight; y += 1) {
        for (let x = 0; x < gridWidth; x += 1) {
          const [ox, oy] = originAt(x, y);
          ctx.fillStyle = colors[y * gridWidth + x];
          ctx.fillRect(ox, oy, cellPx + 0.4, cellPx + 0.4);
        }
      }

      if (showFineGrid && cellPx >= 3) {
        const { r, g, b } = hexToRgb(fineGridColor);
        const fineLum = 0.299 * r + 0.587 * g + 0.114 * b;
        ctx.strokeStyle = fineLum < 40 ? 'rgba(148, 163, 184, 0.48)' : `rgba(${r}, ${g}, ${b}, 0.48)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let by = 0; by < numBY; by += 1) {
          const y0 = by * stepRows;
          const bRows = Math.min(stepRows, gridHeight - y0);
          const [, bTop] = originAt(0, y0);
          for (let bx = 0; bx < numBX; bx += 1) {
            const x0 = bx * stepCols;
            const bCols = Math.min(stepCols, gridWidth - x0);
            const [bLeft] = originAt(x0, y0);
            for (let lx = 0; lx <= bCols; lx += 1) {
              const px = Math.round(bLeft + lx * cellPx) + 0.5;
              ctx.moveTo(px, bTop);
              ctx.lineTo(px, bTop + bRows * cellPx);
            }
            for (let ly = 0; ly <= bRows; ly += 1) {
              const py = Math.round(bTop + ly * cellPx) + 0.5;
              ctx.moveTo(bLeft, py);
              ctx.lineTo(bLeft + bCols * cellPx, py);
            }
          }
        }
        ctx.stroke();
      }

      if (spacedEnabled) {
        ctx.strokeStyle = spacedBorderColor || '#ef4444';
        ctx.lineWidth = Math.max(2, Math.round(cellPx * 0.12));
        for (let by = 0; by < numBY; by += 1) {
          const y0 = by * stepRows;
          const bRows = Math.min(stepRows, gridHeight - y0);
          const [, bTop] = originAt(0, y0);
          for (let bx = 0; bx < numBX; bx += 1) {
            const x0 = bx * stepCols;
            const bCols = Math.min(stepCols, gridWidth - x0);
            const [bLeft] = originAt(x0, y0);
            ctx.strokeRect(bLeft, bTop, bCols * cellPx, bRows * cellPx);
          }
        }
      } else if (customGridEnabled && customGridCols > 0 && customGridRows > 0) {
        ctx.strokeStyle = customGridColor;
        ctx.lineWidth = Math.max(2, customGridThickness);
        ctx.beginPath();
        for (let x = 0; x <= gridWidth; x += customGridCols) {
          const px = Math.min(wPx - 0.5, Math.max(0.5, Math.round(x * cellPx)));
          ctx.moveTo(px, 0);
          ctx.lineTo(px, hPx);
        }
        for (let y = 0; y <= gridHeight; y += customGridRows) {
          const py = Math.min(hPx - 0.5, Math.max(0.5, Math.round(y * cellPx)));
          ctx.moveTo(0, py);
          ctx.lineTo(wPx, py);
        }
        ctx.stroke();
      }

      if (showNumbers && cellPx >= 10) {
        ctx.font = `700 ${Math.max(8, Math.floor(cellPx * 0.46))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let y = 0; y < gridHeight; y += 1) {
          for (let x = 0; x < gridWidth; x += 1) {
            const hex = colors[y * gridWidth + x];
            const num = colorNumberMap.get(hex) ?? colorNumberMap.get((hex || '').toLowerCase());
            if (num == null) continue;
            const { r, g, b } = hexToRgb(hex);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            ctx.fillStyle = lum > 145 ? '#0f172a' : '#ffffff';
            const [ox, oy] = originAt(x, y);
            ctx.fillText(String(num), ox + cellPx / 2, oy + cellPx / 2);
          }
        }
      }

      downloadCanvasAsPng(exportCanvas, `${slugifyFilename(nome || 'projeto-balao')}-${spacedEnabled ? 'placas' : 'grade'}.png`, 'balao');
      return;
    }
    const clean = document.createElement('canvas');
    clean.width = gridWidth;
    clean.height = gridHeight;
    const ctx = clean.getContext('2d');
    if (!ctx) return;
    for (let y = 0; y < gridHeight; y += 1) {
      for (let x = 0; x < gridWidth; x += 1) {
        ctx.fillStyle = colors[y * gridWidth + x];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    downloadCanvasAsPng(clean, `${slugifyFilename(nome || 'projeto-balao')}-arte.png`, 'balao');
  }

  function handleExportJson() {
    if (!colors) return;
    const payload = {
      nome: nome.trim() || 'Projeto de Balão',
      mode,
      tamanhoBalaoCm,
      gomos,
      tacosPorGomo,
      tacosSubindo,
      tacoSizeCm,
      corrido,
      mirrorGomos,
      customGridEnabled,
      customGridCols,
      customGridRows,
      customGridColor,
      gridWidth,
      gridHeight,
      colorsRuns: encodeGridRuns(colors),
    };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    downloadBlob(blob, `${slugifyFilename(nome || 'projeto-balao')}.json`);
  }

  async function handleSendEmail() {
    if (!token || sendingMail) return;
    const targetEmail = mailTo.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setMailError('Informe um e-mail válido.');
      return;
    }
    setSendingMail(true);
    setMailError(null);
    setMailSuccess(null);
    try {
      const blob = buildPdfBlob({ cleanGrafica: emailTargetType === 'grafica' && emailCleanGrafica });
      const filename = `${slugifyFilename(nome || 'projeto-balao')}-${emailTargetType}.pdf`;
      const formData = new FormData();
      formData.append('recipient_email', targetEmail);
      formData.append('recipient_name', mailRecipientName.trim());
      formData.append('project_name', nome || 'Projeto de Balão');
      formData.append('roll_width_cm', String(gridWidth * tacoSizeCm));
      formData.append('total_length_cm', String(gridHeight * tacoSizeCm));
      formData.append('gomos', String(mode === 'balao' ? gomos : 1));
      formData.append('message', mailMessage.trim());
      formData.append('module', 'balao');
      formData.append('pdf', blob, filename);
      await sendPlotterEmail(formData, token);
      setMailSuccess(`PDF enviado com sucesso para ${targetEmail} (${emailTargetType === 'grafica' ? 'Gráfica' : 'Cliente'})!`);
    } catch (err) {
      setMailError(err instanceof ApiError ? err.message : 'Não foi possível enviar o e-mail.');
    } finally {
      setSendingMail(false);
    }
  }

  async function openCreateMoldModal() {
    const projectHeightCm = Math.max(10, gridHeight * Math.max(1, tacoSizeCm));
    const defaultLength = mode === 'balao' ? Math.max(50, tamanhoBalaoCm) : 500;
    const inferredGomos =
      mode === 'balao'
        ? Math.max(4, gomos)
        : customGridEnabled && customGridCols > 0 && gridWidth >= customGridCols && gridWidth % customGridCols === 0
          ? Math.max(4, Math.min(120, Math.round(gridWidth / customGridCols)))
          : 24;
    const inferredCols =
      mode === 'balao'
        ? Math.max(1, tacosPorGomo)
        : Math.max(1, Math.min(100, Math.round(gridWidth / Math.max(4, inferredGomos))));

    setMoldLengthCm(defaultLength);
    setMoldGomos(inferredGomos);
    setMoldColsPerGomo(inferredCols);
    setMoldSeamCm(1);
    setMoldTacoSeamCm(0.5);
    setMoldScaleFitMode(projectHeightCm < defaultLength * 0.92 ? 'exact-taco' : 'fit-rows');
    setCreateMoldOpen(true);

    if (!moldCatalogData) {
      setLoadingMoldCatalog(true);
      setMoldCatalogError(null);
      try {
        const data = await loadMoldCatalogData();
        setMoldCatalogData(data);
        const { list, byCategory } = buildMoldCatalogIndex(data);
        setMoldCatalogList(list);
        setMoldCatalogByCategory(byCategory);
        if (!selected3dMoldKey || !data[selected3dMoldKey]) {
          const fallback = data['Piao3'] ? 'Piao3' : (list[0]?.key ?? '');
          if (fallback) setSelected3dMoldKey(fallback);
        }
      } catch (err) {
        setMoldCatalogError(err instanceof Error ? err.message : 'Erro ao carregar modelos de molde.');
      } finally {
        setLoadingMoldCatalog(false);
      }
    }
  }

  function handleConfirmCreateMold() {
    if (!onCreateMold || !moldCatalogData) return;
    const entry = moldCatalogData[selected3dMoldKey];
    if (!entry) {
      setMoldCatalogError('Selecione um modelo de molde antes de continuar.');
      return;
    }
    const foundMeta = moldCatalogList.find((m) => m.key === selected3dMoldKey);
    const safeLengthCm = Math.max(50, Math.min(5000, Number(moldLengthCm) || 500));
    const safeGomos = Math.max(4, Math.min(120, Math.round(Number(moldGomos) || 24)));
    const safeCols = Math.max(1, Math.min(100, Math.round(Number(moldColsPerGomo) || 4)));
    const safeRows = Math.max(1, Math.min(2000, gridHeight || 100));
    const safeSeamCm = Math.max(0, Math.min(5, Number(moldSeamCm) || 0));
    const safeTacoSeamCm = Math.max(0, Math.min(3, Number(moldTacoSeamCm) || 0));
    const projectHeightCm = safeRows * Math.max(0.5, tacoSizeCm);

    const keepExactTaco = moldScaleFitMode === 'exact-taco' && projectHeightCm < safeLengthCm - 1;
    const activeLenCm = keepExactTaco ? projectHeightCm : safeLengthCm;
    const tipBlankCm = keepExactTaco ? Math.max(0, Math.min(safeLengthCm * 0.8, safeLengthCm - projectHeightCm)) : 0;
    const tacoHeightCm = keepExactTaco
      ? Math.max(0.5, tacoSizeCm)
      : Math.max(0.5, Number((safeLengthCm / safeRows).toFixed(4)));

    setCreateMoldOpen(false);
    onCreateMold({
      mold: {
        key: selected3dMoldKey,
        name: foundMeta?.name || entry.name || selected3dMoldKey,
        category: foundMeta?.category || 'Modelado',
        perimeter: entry.perimeter,
        heightAcum: entry.heightAcum,
        dist: entry.dist,
      },
      projectName: nome.trim() || foundMeta?.name || selected3dMoldKey,
      comprimentoRealCm: safeLengthCm,
      gomos: safeGomos,
      bainhaLateralCm: safeSeamCm,
      mode: 'gomo',
      initialSmooth: false,
      initialStep: 'tacos',
      initialTaqSettings: {
        method: 'free',
        smooth: false,
        tacoHeightCm,
        bainhaTacoCm: safeTacoSeamCm,
        rowsCountOverride: safeRows,
        tipBlankCm,
        freeModules: [
          {
            id: 'm1',
            heightCm: activeLenCm,
            tacoHeightCm,
            cols: safeCols,
          },
        ],
      },
    });
  }

  const realWidthCm = gridWidth * tacoSizeCm;
  const realHeightCm = gridHeight * tacoSizeCm;
  const plannedRealWidthCm = plannedSize.width * tacoSizeCm;
  const plannedRealHeightCm = plannedSize.height * tacoSizeCm;
  const totalTacosCount = useMemo(
    () => countableColorSummary.reduce((sum, entry) => sum + entry.count, 0),
    [countableColorSummary]
  );
  const tacosPerFolha = computeTacosPerFolha(tacoSizeCm);
  const currentPalette = BALAO_COLOR_PALETTES.find((p) => p.id === activePaletteId) ?? BALAO_COLOR_PALETTES[0];

  const cursorGomo = cursorCell && tacosPorGomo > 0 ? Math.floor(cursorCell.x / tacosPorGomo) + 1 : null;
  const cursorPlaca =
    cursorCell && customGridEnabled && customGridCols > 0 && customGridRows > 0
      ? `C${Math.floor(cursorCell.x / customGridCols) + 1}-L${Math.floor(cursorCell.y / customGridRows) + 1}`
      : null;

  return (
    <div className="bp-studio-page">
      {/* Cabecalho */}
      <div className="bp-topbar">
        <div className="bp-topbar-title">
          <h2>
            <Palette size={20} color="#38bdf8" />
            Projetos de Balão (Estúdio de Tacos)
          </h2>
          <p>
            Monte projetos do zero por tamanho do balão, gomos, tacos por gomo, modo corrido ou repetição e grade
            customizada por placas (ex.: taco 3 cm · placa 20×10).
          </p>
          {colors ? (
            <div className="bp-pills-row">
              {mode === 'balao' ? (
                <>
                  <span className="bp-pill accent">
                    Balão {(tamanhoBalaoCm / 100).toFixed(2).replace('.', ',')} m
                  </span>
                  <span className="bp-pill">
                    {gomos} gomos × {tacosPorGomo} tacos/gomo
                  </span>
                  <span className="bp-pill emerald">
                    {mirrorGomos ? 'Repetição por Gomo (Ao Vivo)' : corrido ? 'Corrido (Volta Toda)' : 'Edição Livre por Gomo'}
                  </span>
                </>
              ) : (
                <span className="bp-pill accent">Grade Customizada Livre</span>
              )}
              <span className="bp-pill amber">
                {gridWidth}×{gridHeight} tacos · Taco {tacoSizeCm} cm ({(realWidthCm / 100).toFixed(2).replace('.', ',')}×
                {(realHeightCm / 100).toFixed(2).replace('.', ',')} m)
              </span>
              {customGridEnabled ? (
                <span className="bp-pill purple">
                  Placa {customGridCols}×{customGridRows} ({customGridCols * tacoSizeCm}×{customGridRows * tacoSizeCm} cm)
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="bp-topbar-actions">
          <button
            type="button"
            className={viewMode === 'editor' ? 'mold-save-button' : 'mold-import-button'}
            onClick={() => setViewMode('editor')}
          >
            <Paintbrush size={15} />
            Estúdio
          </button>
          <button
            type="button"
            className={viewMode === 'gallery' ? 'mold-save-button' : 'mold-import-button'}
            onClick={() => void handleOpenGallery()}
          >
            <FolderOpen size={15} />
            Projetos Salvos
          </button>
          {colors && viewMode === 'editor' ? (
            <>
              <button type="button" className="mold-import-button" onClick={() => void handleSaveProject()} disabled={saving}>
                {saving ? <Loader2 size={15} className="mold-import-spinner" /> : <Save size={15} />}
                Salvar
              </button>
              {onCreateMold ? (
                <button type="button" className="mold-import-button" onClick={() => void openCreateMoldModal()}>
                  <Ruler size={15} />
                  Criar Molde
                </button>
              ) : null}
              <button type="button" className="mold-import-button" onClick={() => setClientPreviewOpen(true)}>
                <Eye size={15} />
                Ver p/ Cliente
              </button>
              <button type="button" className="mold-import-button" onClick={() => openEmailModal('cliente')}>
                <Mail size={15} />
                Enviar E-mail
              </button>
              <button type="button" className="mold-save-button" onClick={handleDownloadPdf} disabled={downloadingPdf}>
                {downloadingPdf ? <Loader2 size={15} className="mold-import-spinner" /> : <Download size={15} />}
                Baixar PDF
              </button>
            </>
          ) : null}
        </div>
      </div>

      {saveMessage ? (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            background: 'rgba(16, 185, 129, 0.14)',
            border: '1px solid rgba(16, 185, 129, 0.4)',
            color: '#6ee7b7',
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          {saveMessage}
        </div>
      ) : null}

      {error ? <p className="mold-import-error">{error}</p> : null}

      {viewMode === 'gallery' ? (
        <div className="bp-setup-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 style={{ margin: 0, color: '#f8fafc' }}>Meus Projetos de Balão Salvos</h3>
              <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: '0.82rem' }}>
                Clique em qualquer projeto salvo no seu aparelho para continuar pintando ou exportar.
              </p>
            </div>
            <button
              type="button"
              className="mold-import-button"
              onClick={() => {
                setViewMode('editor');
                setColors(null);
              }}
            >
              + Novo Projeto
            </button>
          </div>

          {loadingGallery ? (
            <p style={{ color: '#94a3b8' }}>
              <Loader2 size={15} className="mold-import-spinner" /> Carregando projetos...
            </p>
          ) : savedProjects.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: '#94a3b8' }}>
              Nenhum projeto salvo ainda. Crie um no Estúdio e clique em <strong>Salvar</strong>!
            </div>
          ) : (
            <div className="bp-gallery-grid">
              {savedProjects.map((proj) => (
                <div key={proj.id} className="bp-gallery-card">
                  <div className="bp-gallery-thumb">
                    {proj.thumbnailDataUrl ? (
                      <img src={proj.thumbnailDataUrl} alt={proj.nome} />
                    ) : (
                      <Grid3x3 size={34} color="#475569" />
                    )}
                  </div>
                  <div className="bp-gallery-body">
                    <h4>{proj.nome}</h4>
                    <div className="bp-gallery-meta">
                      {proj.mode === 'balao'
                        ? `${(proj.tamanhoBalaoCm / 100).toFixed(2).replace('.', ',')} m · ${proj.gomos} gomos × ${proj.tacosPorGomo}/gomo`
                        : 'Grade Customizada Livre'}
                      <br />
                      Grade: <strong>{proj.gridWidth}×{proj.gridHeight}</strong> · Taco <strong>{proj.tacoSizeCm} cm</strong>
                      {proj.customGridEnabled ? ` · Placa ${proj.customGridCols}×${proj.customGridRows}` : ''}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                      <button
                        type="button"
                        className="mold-save-button"
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={() => handleLoadSavedProject(proj)}
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        className="mold-import-button"
                        title="Excluir projeto"
                        onClick={() => void handleDeleteSavedProject(proj.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : !colors ? (
        /* TELA DE CONFIGURACAO INICIAL */
        <div className="bp-setup-grid">
          <div className="bp-setup-card">
            <div className="bp-mode-switch">
              <button
                type="button"
                className={`bp-mode-btn ${mode === 'balao' ? 'active' : ''}`}
                onClick={() => setMode('balao')}
              >
                <strong>
                  <Sparkles size={16} color="#38bdf8" />
                  Por Balão (Gomos + Tacos)
                </strong>
                <span>Escolha tamanho do balão, gomos, tacos por gomo e se o desenho é corrido ou repetido.</span>
              </button>

              <button
                type="button"
                className={`bp-mode-btn ${mode === 'grade-livre' ? 'active' : ''}`}
                onClick={() => setMode('grade-livre')}
              >
                <strong>
                  <Grid3x3 size={16} color="#c084fc" />
                  Grade Customizada Livre
                </strong>
                <span>Digite direto Largura × Altura em tacos (ex.: 200 × 100 ou 20 × 100) e monte do seu jeito.</span>
              </button>
            </div>

            <label className="auth-field" style={{ margin: 0 }}>
              <span>Nome do projeto</span>
              <input
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex: Pião 3m — Taco 3cm"
              />
            </label>

            {mode === 'balao' ? (
              <>
                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">1. Tamanho do balão e tamanho do taco</h4>
                  <div className="bp-preset-chips">
                    {BALLOON_SIZE_PRESETS_CM.map((cm) => (
                      <button
                        key={cm}
                        type="button"
                        className={`bp-chip-btn ${tamanhoBalaoCm === cm ? 'active' : ''}`}
                        onClick={() => {
                          setTamanhoBalaoCm(cm);
                          setSubindoManual(false);
                        }}
                      >
                        {cm / 100}m
                      </button>
                    ))}
                  </div>
                  <div className="bp-fields-grid">
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Tamanho do balão (cm)</span>
                      <input
                        type="number"
                        min={50}
                        max={5000}
                        {...numericFieldProps(tamanhoBalaoCm, (v) => {
                          setTamanhoBalaoCm(v);
                          setSubindoManual(false);
                        }, 50)}
                      />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Tamanho do taco (cm)</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        {...numericFieldProps(tacoSizeCm, (v) => {
                          setTacoSizeCm(v);
                          setSubindoManual(false);
                        }, 1)}
                      />
                    </label>
                  </div>
                  <div className="bp-preset-chips">
                    <span style={{ fontSize: '0.73rem', color: '#94a3b8', alignSelf: 'center', marginRight: 4 }}>
                      Taco rápido:
                    </span>
                    {TACO_SIZE_PRESETS_CM.map((cm) => (
                      <button
                        key={cm}
                        type="button"
                        className={`bp-chip-btn ${tacoSizeCm === cm ? 'active' : ''}`}
                        onClick={() => {
                          setTacoSizeCm(cm);
                          setSubindoManual(false);
                        }}
                      >
                        {cm} cm
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">2. Gomos, tacos por gomo e altura</h4>
                  <div className="bp-preset-chips">
                    <span style={{ fontSize: '0.73rem', color: '#94a3b8', alignSelf: 'center', marginRight: 4 }}>
                      Gomos:
                    </span>
                    {GOMO_PRESETS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        className={`bp-chip-btn ${gomos === g ? 'active' : ''}`}
                        onClick={() => setGomos(g)}
                      >
                        {g} gomos
                      </button>
                    ))}
                  </div>
                  <div className="bp-fields-grid">
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Quantidade de gomos</span>
                      <input type="number" min={2} max={120} {...numericFieldProps(gomos, setGomos, 2)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Tacos por gomo (largura)</span>
                      <input type="number" min={1} max={60} {...numericFieldProps(tacosPorGomo, setTacosPorGomo, 1)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Tacos subindo (fileiras)</span>
                      <input
                        type="number"
                        min={1}
                        max={MAX_BALAO_SIDE}
                        {...numericFieldProps(tacosSubindo, (v) => {
                          setSubindoManual(true);
                          setTacosSubindo(v);
                        }, 1)}
                      />
                    </label>
                  </div>
                </div>

                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">3. Tipo de pintura: Corrido ou Repetição</h4>
                  <div className="bp-mode-switch">
                    <button
                      type="button"
                      className={`bp-mode-btn ${!corrido ? 'active' : ''}`}
                      onClick={() => setCorrido(false)}
                    >
                      <strong>
                        <Repeat size={15} color="#34d399" />
                        Não Corrido (Repetição)
                      </strong>
                      <span>Pinte 1 gomo e o estúdio repete automaticamente em todos os {gomos} gomos ao vivo.</span>
                    </button>
                    <button
                      type="button"
                      className={`bp-mode-btn ${corrido ? 'active' : ''}`}
                      onClick={() => setCorrido(true)}
                    >
                      <strong>
                        <Layers size={15} color="#fbbf24" />
                        Corrido (Volta Completa)
                      </strong>
                      <span>Cada gomo pode ter um desenho diferente — arte contínua dando a volta no balão.</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="bp-subcard">
                <h4 className="bp-subcard-title">Dimensões da Grade Customizada</h4>
                <div className="bp-fields-grid">
                  <label className="auth-field" style={{ margin: 0 }}>
                    <span>Largura total (tacos / colunas)</span>
                    <input type="number" min={1} max={MAX_BALAO_SIDE} {...numericFieldProps(livreCols, setLivreCols, 1)} />
                  </label>
                  <label className="auth-field" style={{ margin: 0 }}>
                    <span>Altura total (tacos / linhas)</span>
                    <input type="number" min={1} max={MAX_BALAO_SIDE} {...numericFieldProps(livreRows, setLivreRows, 1)} />
                  </label>
                  <label className="auth-field" style={{ margin: 0 }}>
                    <span>Tamanho do taco (cm)</span>
                    <input type="number" min={1} max={50} {...numericFieldProps(tacoSizeCm, setTacoSizeCm, 1)} />
                  </label>
                </div>
                <div className="bp-preset-chips">
                  <span style={{ fontSize: '0.73rem', color: '#94a3b8', alignSelf: 'center' }}>Atalhos:</span>
                  <button
                    type="button"
                    className="bp-chip-btn"
                    onClick={() => {
                      setLivreCols(200);
                      setLivreRows(100);
                      setTacoSizeCm(3);
                      setCustomGridEnabled(true);
                      setCustomGridCols(20);
                      setCustomGridRows(10);
                    }}
                  >
                    200×100 (Taco 3cm · Placa 20×10)
                  </button>
                  <button
                    type="button"
                    className="bp-chip-btn"
                    onClick={() => {
                      setLivreCols(20);
                      setLivreRows(100);
                      setTacoSizeCm(3);
                      setCustomGridEnabled(true);
                      setCustomGridCols(20);
                      setCustomGridRows(10);
                    }}
                  >
                    20×100 (Taco 3cm · Placa 20×10)
                  </button>
                </div>
              </div>
            )}

            {/* Customizar Grade / Placas (ex: 20 x 10) */}
            <div className="bp-subcard">
              <div className="bp-subcard-title">
                <span>Customizar Grade por Placas (ex.: 20 × 10)</span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={customGridEnabled}
                    onChange={(e) => setCustomGridEnabled(e.target.checked)}
                  />
                  Ativar placas
                </label>
              </div>
              {customGridEnabled ? (
                <div className="bp-fields-grid">
                  <label className="auth-field" style={{ margin: 0 }}>
                    <span>Colunas por placa</span>
                    <input type="number" min={1} max={200} {...numericFieldProps(customGridCols, setCustomGridCols, 1)} />
                  </label>
                  <label className="auth-field" style={{ margin: 0 }}>
                    <span>Linhas por placa</span>
                    <input type="number" min={1} max={200} {...numericFieldProps(customGridRows, setCustomGridRows, 1)} />
                  </label>
                  <label className="auth-field" style={{ margin: 0 }}>
                    <span>Cor da borda da placa</span>
                    <input type="color" value={customGridColor} onChange={(e) => setCustomGridColor(e.target.value)} />
                  </label>
                </div>
              ) : null}
            </div>

            {/* Cor de fundo inicial */}
            <div className="bp-subcard">
              <h4 className="bp-subcard-title">Cor base da prancha</h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                {['#ffffff', '#000000', '#0ea5e9', '#dc2626', '#facc15'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setBackgroundColor(c)}
                    title={c}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 7,
                      background: c,
                      border: backgroundColor === c ? '2px solid #38bdf8' : '1px solid #475569',
                      cursor: 'pointer',
                    }}
                  />
                ))}
                <input
                  type="color"
                  value={backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                  style={{ width: 34, height: 28, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
                <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                  {findClosestCatalogColor(backgroundColor).name} ({backgroundColor})
                </span>
              </div>
            </div>
          </div>

          {/* Card lateral de resumo + Iniciar + Importar */}
          <div className="bp-setup-card">
            <div className="bp-summary-box">
              <h3 style={{ margin: 0, fontSize: '1rem', color: '#f8fafc' }}>Resumo da Prancha</h3>
              <div className="bp-summary-stats">
                <div className="bp-stat-tile">
                  <span>Grade Total (Col × Lin)</span>
                  <strong>{plannedSize.width} × {plannedSize.height}</strong>
                </div>
                <div className="bp-stat-tile">
                  <span>Total de Tacos</span>
                  <strong>{(plannedSize.width * plannedSize.height).toLocaleString('pt-BR')}</strong>
                </div>
                <div className="bp-stat-tile">
                  <span>Medida Real ({tacoSizeCm} cm/taco)</span>
                  <strong>
                    {(plannedRealWidthCm / 100).toFixed(2).replace('.', ',')} × {(plannedRealHeightCm / 100).toFixed(2).replace('.', ',')} m
                  </strong>
                </div>
                <div className="bp-stat-tile">
                  <span>{customGridEnabled ? `Placas ${customGridCols}×${customGridRows}` : 'Divisão de placas'}</span>
                  <strong>
                    {customGridEnabled && customGridCols > 0 && customGridRows > 0
                      ? `${Math.ceil(plannedSize.width / customGridCols) * Math.ceil(plannedSize.height / customGridRows)} placas (${customGridCols * tacoSizeCm}×${customGridRows * tacoSizeCm} cm)`
                      : 'Desativada'}
                  </strong>
                </div>
              </div>

              {plannedExceedsLimit ? (
                <p className="mold-import-error" style={{ margin: 0 }}>
                  Limite máximo: {MAX_BALAO_SIDE} tacos de lado ou {MAX_BALAO_CELLS.toLocaleString('pt-BR')} tacos no total.
                </p>
              ) : null}

              <button
                type="button"
                className="mold-save-button"
                style={{ width: '100%', justifyContent: 'center', padding: '12px 16px', fontSize: '0.95rem' }}
                disabled={plannedSize.width <= 0 || plannedSize.height <= 0 || plannedExceedsLimit}
                onClick={handleCreateBlankProject}
              >
                <Paintbrush size={17} />
                Abrir Estúdio e Pintar Projeto
              </button>
            </div>

            <div className="bp-subcard">
              <h4 className="bp-subcard-title">Já tem uma referência ou projeto?</h4>
              <label className="bandeira-upload-option" style={{ cursor: 'pointer' }}>
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  disabled={importing || plannedExceedsLimit}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleImportImageOrJson(f, true);
                  }}
                  className="bandeira-file-input-hidden"
                />
                <span className="bandeira-upload-option-icon">
                  <FileImage size={18} />
                </span>
                <span className="bandeira-upload-option-text">
                  <strong>Converter imagem para esta grade</strong>
                  <small>Ajusta foto/PDF para {plannedSize.width}×{plannedSize.height} tacos e abre no pincel</small>
                </span>
              </label>

              <label className="bandeira-upload-option" style={{ cursor: 'pointer' }}>
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf,.json"
                  disabled={importing}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleImportImageOrJson(f, false);
                  }}
                  className="bandeira-file-input-hidden"
                />
                <span className="bandeira-upload-option-icon">
                  <FolderOpen size={18} />
                </span>
                <span className="bandeira-upload-option-text">
                  <strong>Importar JSON / Imagem nativa</strong>
                  <small>Abre projeto editável (.json) ou imagem em 1:1</small>
                </span>
              </label>
              {importing ? (
                <p style={{ margin: 0, fontSize: '0.8rem', color: '#38bdf8' }}>
                  <Loader2 size={14} className="mold-import-spinner" /> Processando arquivo...
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        /* ESTUDIO DE PINTURA */
        <div className="bp-workspace-shell">
          {/* Trilho Esquerdo de Ferramentas */}
          <div className="bp-tool-rail">
            <button type="button" className={`bp-tool-btn ${tool === 'pincel' ? 'active' : ''}`} onClick={() => setTool('pincel')} title="Pincel (B)">
              <Paintbrush size={17} />
              Pincel
            </button>
            <button type="button" className={`bp-tool-btn ${tool === 'borracha' ? 'active' : ''}`} onClick={() => setTool('borracha')} title="Borracha — volta para cor base (E)">
              <Eraser size={17} />
              Apagar
            </button>
            <button type="button" className={`bp-tool-btn ${tool === 'balde' ? 'active' : ''}`} onClick={() => setTool('balde')} title="Balde de tinta / Preencher área (G)">
              <PaintBucket size={17} />
              Balde
            </button>
            <button type="button" className={`bp-tool-btn ${tool === 'linha' ? 'active' : ''}`} onClick={() => setTool('linha')} title="Linha reta (L)">
              <Minus size={17} />
              Linha
            </button>
            <button type="button" className={`bp-tool-btn ${tool === 'retangulo' ? 'active' : ''}`} onClick={() => setTool('retangulo')} title="Retângulo (R)">
              <Square size={17} />
              Caixa
            </button>
            <button type="button" className={`bp-tool-btn ${tool === 'contagotas' ? 'active' : ''}`} onClick={() => setTool('contagotas')} title="Conta-gotas (I) ou botão direito">
              <Droplet size={17} />
              Pegar
            </button>
            <button type="button" className={`bp-tool-btn ${tool === 'selecao' ? 'active' : ''}`} onClick={() => setTool('selecao')} title="Selecionar área para copiar/repetir (M)">
              <BoxSelect size={17} />
              Seleção
            </button>
            <button type="button" className={`bp-tool-btn ${tool === 'mover' ? 'active' : ''}`} onClick={() => setTool('mover')} title="Mover tela (H)">
              <Hand size={17} />
              Mover
            </button>

            <div className="bp-rail-divider" />

            <span style={{ fontSize: '0.64rem', color: '#94a3b8', fontWeight: 700 }}>PINCEL</span>
            <div className="bp-brush-sizes">
              {[1, 2, 3, 5].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={`bp-brush-size-btn ${brushSize === sz ? 'active' : ''}`}
                  onClick={() => setBrushSize(sz)}
                  title={`Tamanho ${sz}×${sz} tacos`}
                >
                  {sz}×
                </button>
              ))}
            </div>

            {tool === 'retangulo' ? (
              <button
                type="button"
                className={`bp-tool-btn ${rectFilled ? 'active' : ''}`}
                onClick={() => setRectFilled((v) => !v)}
                title="Alternar retângulo preenchido ou só borda"
              >
                <Square size={15} />
                {rectFilled ? 'Cheio' : 'Borda'}
              </button>
            ) : null}

            <div className="bp-rail-divider" />

            <button type="button" className="bp-tool-btn" onClick={handleUndo} disabled={undoCount === 0} title="Desfazer (Ctrl+Z)">
              <Undo2 size={16} />
              Voltar
            </button>
            <button type="button" className="bp-tool-btn" onClick={handleRedo} disabled={redoCount === 0} title="Refazer (Ctrl+Y)">
              <Redo2 size={16} />
              Refazer
            </button>
          </div>

          {/* Palco Central */}
          <div className="bp-canvas-column">
            <div className="bp-canvas-top-controls">
              <div className="bp-control-cluster">
                {mode === 'balao' ? (
                  <button
                    type="button"
                    className={`bp-mini-toggle ${mirrorGomos ? 'active' : ''}`}
                    onClick={() => setMirrorGomos((v) => !v)}
                    title="Quando ligado, o que você pinta em 1 gomo repete em todos os gomos ao vivo"
                  >
                    <Repeat size={14} />
                    Repetir nos {gomos} gomos {mirrorGomos ? '(Ligado)' : '(Desligado)'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`bp-mini-toggle ${mirrorH ? 'active' : ''}`}
                  onClick={() => setMirrorH((v) => !v)}
                  title="Simetria Horizontal (espelho esquerda/direita)"
                >
                  <FlipHorizontal size={14} />
                  Espelho H
                </button>
                <button
                  type="button"
                  className={`bp-mini-toggle ${mirrorV ? 'active' : ''}`}
                  onClick={() => setMirrorV((v) => !v)}
                  title="Simetria Vertical (espelho cima/baixo)"
                >
                  <FlipVertical size={14} />
                  Espelho V
                </button>
                <button
                  type="button"
                  className={`bp-mini-toggle purple ${customGridEnabled ? 'active' : ''}`}
                  onClick={() => setCustomGridEnabled((v) => !v)}
                  title="Mostrar/ocultar divisão por placa customizada"
                >
                  <Grid3x3 size={14} />
                  Placa {customGridCols}×{customGridRows}
                </button>
                <button
                  type="button"
                  className={`bp-mini-toggle ${spacedEnabled ? 'active' : ''}`}
                  onClick={() => {
                    setSpacedEnabled((prev) => {
                      const next = !prev;
                      if (next && !showNumbers) setShowNumbers(true);
                      return next;
                    });
                  }}
                  title="Separa e espaça cada tira/bloco com borda e espaço branco para enviar ao cliente"
                >
                  <Layers size={14} />
                  Dividido e Espaçado {spacedEnabled ? `(${spacedCols} col)` : ''}
                </button>
                <button
                  type="button"
                  className={`bp-mini-toggle ${showNumbers ? 'active' : ''}`}
                  onClick={() => setShowNumbers((v) => !v)}
                  title="Mostrar número da cor em cada taco"
                >
                  123 Números
                </button>
                <button
                  type="button"
                  className={`bp-mini-toggle ${show3dPreview ? 'active' : ''}`}
                  onClick={() => {
                    setShow3dPreview((v) => !v);
                    setExpanded3d(false);
                  }}
                  title="Ativar ou ocultar a visualização 3D no modelo de balão em tempo real"
                >
                  <Box size={14} />
                  Prévia 3D {show3dPreview ? '(Ativa)' : ''}
                </button>
              </div>

              <div className="bp-control-cluster">
                <button type="button" className="bp-mini-toggle" onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP))} title="Menos zoom">
                  <ZoomOut size={14} />
                </button>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, minWidth: 44, textAlign: 'center' }}>{zoom}%</span>
                <button type="button" className="bp-mini-toggle" onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP))} title="Mais zoom">
                  <ZoomIn size={14} />
                </button>
                <button type="button" className="bp-mini-toggle" onClick={() => fitZoomToStage(gridWidth, gridHeight)} title="Ajustar prancha na tela">
                  <Maximize2 size={14} />
                  Ajustar
                </button>
              </div>
            </div>

            {pendingPaste ? (
              <div className="bp-canvas-top-controls" style={{ borderColor: '#38bdf8' }}>
                <span style={{ fontSize: '0.8rem', color: '#7dd3fc' }}>
                  Colagem flutuante — arraste no canvas ou use as setas do teclado para posicionar:
                </span>
                <div className="bp-control-cluster">
                  <button type="button" className="mold-save-button" onClick={handleConfirmPaste}>
                    <Check size={14} />
                    Confirmar (Enter)
                  </button>
                  <button type="button" className="mold-import-button" onClick={() => setPendingPaste(null)}>
                    <X size={14} />
                    Cancelar (Esc)
                  </button>
                </div>
              </div>
            ) : selection ? (
              <div className="bp-canvas-top-controls">
                <span style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>
                  Área selecionada: <strong>{selection.x1 - selection.x0 + 1} × {selection.y1 - selection.y0 + 1}</strong> tacos
                </span>
                <div className="bp-control-cluster">
                  <button type="button" className="bp-mini-toggle" onClick={handleCopySelection}>
                    <Copy size={13} /> Copiar
                  </button>
                  <button type="button" className="bp-mini-toggle" onClick={handleFlipClipboardH} disabled={!clipboard}>
                    <FlipHorizontal size={13} /> Inverter Cópia
                  </button>
                  <button type="button" className="bp-mini-toggle" onClick={handlePasteBeside} disabled={!clipboard}>
                    <ClipboardPaste size={13} /> Colar do lado
                  </button>
                  <button type="button" className="bp-mini-toggle" onClick={handleRepeatSelectionToEnd} disabled={!clipboard}>
                    <CopyPlus size={13} /> Repetir até o fim
                  </button>
                  <button type="button" className="bp-mini-toggle" onClick={() => setSelection(null)}>
                    <X size={13} /> Limpar seleção
                  </button>
                </div>
              </div>
            ) : null}

            <div className={`bp-stage-and-3d ${show3dPreview ? 'with-3d' : ''}`}>
              <div
                className="bp-stage"
                ref={stageRef}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  if (e.target === stageRef.current && (e.button === 2 || e.button === 1 || tool === 'mover')) {
                    const stage = stageRef.current;
                    if (!stage) return;
                    panRef.current = {
                      active: true,
                      pointerId: e.pointerId,
                      startX: e.clientX,
                      startY: e.clientY,
                      scrollLeft: stage.scrollLeft,
                      scrollTop: stage.scrollTop,
                      isRightButton: e.button === 2,
                      rightMoved: false,
                      rightSampleCoords: null,
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }
                }}
                onPointerMove={(e) => {
                  const pan = panRef.current;
                  if (e.target === stageRef.current && pan.active && pan.pointerId === e.pointerId) {
                    const stage = stageRef.current;
                    if (stage) {
                      stage.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
                      stage.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
                    }
                  }
                }}
                onPointerUp={(e) => {
                  if (panRef.current.active && panRef.current.pointerId === e.pointerId) {
                    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    panRef.current.active = false;
                    panRef.current.pointerId = null;
                  }
                }}
              >
                <canvas
                  ref={canvasRef}
                  className={`bp-canvas-el tool-${tool}`}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={() => setCursorCell(null)}
                  onContextMenu={(e) => e.preventDefault()}
                />
              </div>

              {show3dPreview && colors ? (
                <Suspense
                  fallback={
                    <div className="bp-3d-dock" style={{ justifyContent: 'center', alignItems: 'center', color: '#94a3b8' }}>
                      <Loader2 size={18} className="mold-import-spinner" /> Carregando 3D...
                    </div>
                  }
                >
                  <BalaoProjeto3DPreview
                    colors={live3dColors ?? colors}
                    gridWidth={gridWidth}
                    gridHeight={gridHeight}
                    gomos={gomos}
                    tacosPorGomo={tacosPorGomo}
                    tacoSizeCm={tacoSizeCm}
                    tamanhoBalaoCm={tamanhoBalaoCm}
                    backgroundColor={backgroundColor}
                    mode={mode}
                    selectedMoldKey={selected3dMoldKey}
                    onChangeMoldKey={setSelected3dMoldKey}
                    expanded={expanded3d}
                    onToggleExpand={() => setExpanded3d((v) => !v)}
                    onClose={() => {
                      setShow3dPreview(false);
                      setExpanded3d(false);
                    }}
                  />
                </Suspense>
              ) : null}
            </div>

            <div className="bp-statusbar">
              <div>
                {cursorCell ? (
                  <>
                    Taco: <strong>Col {cursorCell.x + 1}</strong> × <strong>Lin {cursorCell.y + 1}</strong>
                    {mode === 'balao' && cursorGomo ? (
                      <>
                        {' '}· Gomo <strong>{cursorGomo}/{gomos}</strong>
                      </>
                    ) : null}
                    {cursorPlaca ? (
                      <>
                        {' '}· Placa <strong>{cursorPlaca}</strong>
                      </>
                    ) : null}
                  </>
                ) : (
                  'Scroll: Zoom · Botão direito (arrastar): Mover prancha · Clique direito: Copiar cor'
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button
                  type="button"
                  className="bp-mini-toggle"
                  onClick={() => {
                    void clearBalaoProjetoDraft(user?.id);
                    setColors(null);
                    setGridWidth(0);
                    setGridHeight(0);
                  }}
                >
                  Trocar / Nova Grade
                </button>
              </div>
            </div>
          </div>

          {/* Painel Direito: Paleta Pinterest + Grades + Contagem + Exportar */}
          <div className="bp-inspector">
            <div className="bp-inspector-tabs">
              <button type="button" className={`bp-inspector-tab ${inspectorTab === 'paleta' ? 'active' : ''}`} onClick={() => setInspectorTab('paleta')}>
                Paleta
              </button>
              <button type="button" className={`bp-inspector-tab ${inspectorTab === 'grades' ? 'active' : ''}`} onClick={() => setInspectorTab('grades')}>
                Grades
              </button>
              <button type="button" className={`bp-inspector-tab ${inspectorTab === 'contagem' ? 'active' : ''}`} onClick={() => setInspectorTab('contagem')}>
                Contagem
              </button>
              <button type="button" className={`bp-inspector-tab ${inspectorTab === 'exportar' ? 'active' : ''}`} onClick={() => setInspectorTab('exportar')}>
                Exportar
              </button>
            </div>

            {inspectorTab === 'paleta' ? (
              <>
                <div className="bp-active-color-hero">
                  <div className="bp-active-swatch-big" style={{ background: activeColor }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Cor selecionada no pincel</div>
                    <strong style={{ fontSize: '0.88rem', color: '#f8fafc', display: 'block' }}>
                      {findClosestCatalogColor(activeColor).name}
                    </strong>
                    <code style={{ fontSize: '0.73rem', color: '#7dd3fc' }}>{activeColor}</code>
                  </div>
                  <input
                    type="color"
                    value={activeColor}
                    onChange={(e) => selectColorWithRecent(e.target.value)}
                    title="Escolher qualquer cor personalizada"
                    style={{ width: 34, height: 34, border: 'none', background: 'transparent', cursor: 'pointer' }}
                  />
                </div>

                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#cbd5e1', marginBottom: 6 }}>
                    Cores recentes
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {recentColors.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => selectColorWithRecent(hex)}
                        className={`bp-swatch-tile ${activeColor.toLowerCase() === hex.toLowerCase() ? 'selected' : ''}`}
                        style={{ width: 26, height: 26, background: hex }}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#cbd5e1', marginBottom: 6 }}>
                    Paletas de Papel de Seda
                  </div>
                  <div className="bp-palette-tabs" style={{ marginBottom: 8 }}>
                    {BALAO_COLOR_PALETTES.map((pal) => (
                      <button
                        key={pal.id}
                        type="button"
                        className={`bp-chip-btn ${activePaletteId === pal.id ? 'active' : ''}`}
                        onClick={() => setActivePaletteId(pal.id)}
                      >
                        {pal.label}
                      </button>
                    ))}
                  </div>
                  <div className="bp-swatch-grid">
                    {currentPalette.colors.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`bp-swatch-tile ${activeColor.toLowerCase() === hex.toLowerCase() ? 'selected' : ''}`}
                        style={{ background: hex }}
                        title={`${findClosestCatalogColor(hex).name} (${hex})`}
                        onClick={() => selectColorWithRecent(hex)}
                      />
                    ))}
                  </div>
                </div>

                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">Ações rápidas de cor</h4>
                  <div className="bandeira-border-row">
                    <input type="number" min={1} max={30} {...numericFieldProps(borderThickness, setBorderThickness, 1)} />
                    <span>tacos de moldura</span>
                  </div>
                  <button type="button" className="mold-import-button" onClick={handleCreateBorder}>
                    Criar moldura com a cor ativa
                  </button>

                  <div className="bandeira-replace-row" style={{ marginTop: 4 }}>
                    <span className="bandeira-swatch" style={{ background: activeColor }} />
                    <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>trocar por</span>
                    <input type="color" value={replaceTarget} onChange={(e) => setReplaceTarget(e.target.value)} />
                    <button
                      type="button"
                      className="mold-import-button"
                      onClick={() => handleReplaceColor(activeColor, replaceTarget)}
                    >
                      Trocar todas
                    </button>
                  </div>

                  <div className="bandeira-reduce-row" style={{ marginTop: 4 }}>
                    <input type="number" min={2} max={32} {...numericFieldProps(targetColorCount, setTargetColorCount, 2)} />
                    <button type="button" className="mold-import-button" onClick={handleReduceColors}>
                      Reduzir para {targetColorCount} cores
                    </button>
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#cbd5e1', marginBottom: 6 }}>
                    Cores usadas na prancha ({countableColorSummary.length})
                  </div>
                  <div className="bandeira-color-list" style={{ maxHeight: 200, overflowY: 'auto' }}>
                    {countableColorSummary.map((entry) => (
                      <button
                        key={entry.hex}
                        type="button"
                        className={`bandeira-color-row ${activeColor.toLowerCase() === entry.hex.toLowerCase() ? 'selected' : ''}`}
                        onClick={() => selectColorWithRecent(entry.hex)}
                      >
                        <span className="bandeira-swatch" style={{ background: entry.hex }} />
                        <span className="bandeira-color-name">{entry.name}</span>
                        <span className="bandeira-color-count">{entry.count.toLocaleString('pt-BR')}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : null}

            {inspectorTab === 'grades' ? (
              <>
                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">Tamanho do Taco (Medida Real)</h4>
                  <label className="auth-field" style={{ margin: 0 }}>
                    <span>Tamanho de cada taco (cm)</span>
                    <input type="number" min={1} max={50} {...numericFieldProps(tacoSizeCm, setTacoSizeCm, 1)} />
                  </label>
                  <p className="bandeira-hint" style={{ margin: 0 }}>
                    Com taco de <strong>{tacoSizeCm} cm</strong>, a grade <strong>{gridWidth}×{gridHeight}</strong> mede{' '}
                    <strong>{realWidthCm} × {realHeightCm} cm</strong> (
                    <strong>{(realWidthCm / 100).toFixed(2).replace('.', ',')} × {(realHeightCm / 100).toFixed(2).replace('.', ',')} m</strong>).
                  </p>
                </div>

                {mode === 'balao' ? (
                  <div className="bp-subcard">
                    <h4 className="bp-subcard-title">Gomos e Repetição</h4>
                    <label className="bandeira-toolbar-check">
                      <input type="checkbox" checked={mirrorGomos} onChange={(e) => setMirrorGomos(e.target.checked)} />
                      Repetir desenho em todos os {gomos} gomos ao vivo
                    </label>
                    <button type="button" className="mold-import-button" onClick={handleCopyFirstGomoToAll}>
                      <CopyPlus size={14} />
                      Copiar 1º Gomo para todos os {gomos} gomos
                    </button>
                    <label className="bandeira-toolbar-check">
                      <input type="checkbox" checked={showGomoLines} onChange={(e) => setShowGomoLines(e.target.checked)} />
                      Mostrar linha separando gomos ({tacosPorGomo} em {tacosPorGomo})
                    </label>
                    <label className="auth-field bandeira-grid-color-field" style={{ margin: 0 }}>
                      <span>Cor da linha de gomo</span>
                      <input type="color" value={gomoLineColor} onChange={(e) => setGomoLineColor(e.target.value)} />
                    </label>
                  </div>
                ) : null}

                <div className="bp-subcard">
                  <div className="bp-subcard-title">
                    <span>Customizar Grade / Placas</span>
                    <input
                      type="checkbox"
                      checked={customGridEnabled}
                      onChange={(e) => setCustomGridEnabled(e.target.checked)}
                    />
                  </div>
                  <div className="bp-fields-grid">
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Colunas (largura)</span>
                      <input type="number" min={1} max={200} {...numericFieldProps(customGridCols, setCustomGridCols, 1)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Linhas (altura)</span>
                      <input type="number" min={1} max={200} {...numericFieldProps(customGridRows, setCustomGridRows, 1)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Cor da placa</span>
                      <input type="color" value={customGridColor} onChange={(e) => setCustomGridColor(e.target.value)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Espessura (px)</span>
                      <input type="number" min={1} max={6} {...numericFieldProps(customGridThickness, setCustomGridThickness, 1)} />
                    </label>
                  </div>
                  {customGridEnabled ? (
                    <>
                      <p className="bandeira-hint" style={{ margin: 0 }}>
                        Cada placa = <strong>{customGridCols}×{customGridRows} tacos</strong> (
                        <strong>{customGridCols * tacoSizeCm} × {customGridRows * tacoSizeCm} cm</strong>). Total:{' '}
                        <strong>
                          {Math.ceil(gridWidth / Math.max(1, customGridCols)) *
                            Math.ceil(gridHeight / Math.max(1, customGridRows))}{' '}
                          placas
                        </strong>.
                      </p>
                      <label
                        className="bandeira-toolbar-check"
                        style={{
                          margin: '4px 0 0',
                          background: spacedEnabled && spacedCols === customGridCols && spacedRows === customGridRows ? 'rgba(192, 38, 211, 0.16)' : 'rgba(15, 23, 42, 0.55)',
                          border: spacedEnabled && spacedCols === customGridCols && spacedRows === customGridRows ? '1px solid rgba(217, 70, 239, 0.55)' : '1px solid #263349',
                          borderRadius: 8,
                          padding: '7px 9px',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={spacedEnabled && spacedCols === customGridCols && spacedRows === customGridRows}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSpacedCols(Math.max(1, customGridCols));
                              setSpacedRows(Math.max(1, customGridRows));
                              setSpacedBorderColor(customGridColor || '#c026d3');
                              setSpacedEnabled(true);
                              setShowNumbers(true);
                            } else {
                              setSpacedEnabled(false);
                            }
                          }}
                        />
                        <span>
                          <strong>Separar placas</strong> (espaço branco + contorno colorido)
                        </span>
                      </label>
                    </>
                  ) : null}
                </div>

                <div className="bp-subcard">
                  <div className="bp-subcard-title">
                    <span>Dividido e Espaçado (p/ Cliente)</span>
                    <input
                      type="checkbox"
                      checked={spacedEnabled}
                      onChange={(e) => setSpacedEnabled(e.target.checked)}
                    />
                  </div>
                  <p className="bandeira-hint" style={{ margin: 0 }}>
                    Separa a grade em tiras ou blocos espaçados com borda colorida e numeração — ideal para enviar
                    pronto para montagem (ex.: 1 em 1, 2 tacos/gomo, 3 ou 4).
                  </p>
                  <div className="bp-preset-chips">
                    {[1, 2, 3, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`bp-chip-btn ${spacedCols === n ? 'active' : ''}`}
                        onClick={() => {
                          setSpacedCols(n);
                          setSpacedEnabled(true);
                          setShowNumbers(true);
                        }}
                      >
                        {n} {n === 1 ? 'taco (tira)' : 'colunas'}
                      </button>
                    ))}
                    {mode === 'balao' ? (
                      <button
                        type="button"
                        className={`bp-chip-btn ${spacedCols === tacosPorGomo ? 'active' : ''}`}
                        onClick={() => {
                          setSpacedCols(Math.max(1, tacosPorGomo));
                          setSpacedEnabled(true);
                          setShowNumbers(true);
                        }}
                      >
                        Por Gomo ({tacosPorGomo})
                      </button>
                    ) : null}
                    {customGridEnabled ? (
                      <button
                        type="button"
                        className={`bp-chip-btn ${spacedCols === customGridCols && spacedRows === customGridRows ? 'active' : ''}`}
                        onClick={() => {
                          setSpacedCols(Math.max(1, customGridCols));
                          setSpacedRows(Math.max(0, customGridRows));
                          setSpacedEnabled(true);
                          setShowNumbers(true);
                        }}
                      >
                        Placas ({customGridCols}×{customGridRows})
                      </button>
                    ) : null}
                  </div>
                  <div className="bp-fields-grid">
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Colunas por tira/bloco</span>
                      <input type="number" min={1} max={200} {...numericFieldProps(spacedCols, setSpacedCols, 1)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Linhas (0 = tira inteira)</span>
                      <input type="number" min={0} max={200} {...numericFieldProps(spacedRows, setSpacedRows, 0)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Cor da borda</span>
                      <input type="color" value={spacedBorderColor} onChange={(e) => setSpacedBorderColor(e.target.value)} />
                    </label>
                    <label className="auth-field" style={{ margin: 0 }}>
                      <span>Cor do espaçamento</span>
                      <input type="color" value={spacedGapColor} onChange={(e) => setSpacedGapColor(e.target.value)} />
                    </label>
                  </div>
                </div>

                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">Grade fina (cada taco)</h4>
                  <label className="bandeira-toolbar-check">
                    <input type="checkbox" checked={showFineGrid} onChange={(e) => setShowFineGrid(e.target.checked)} />
                    Mostrar linhas de cada taco
                  </label>
                  <label className="auth-field bandeira-grid-color-field" style={{ margin: 0 }}>
                    <span>Cor da grade fina</span>
                    <input type="color" value={fineGridColor} onChange={(e) => setFineGridColor(e.target.value)} />
                  </label>
                </div>
              </>
            ) : null}

            {inspectorTab === 'contagem' ? (
              <>
                <label className="bandeira-toolbar-check">
                  <input type="checkbox" checked={showNumbers} onChange={(e) => setShowNumbers(e.target.checked)} />
                  Mostrar números das cores na prancha
                </label>
                <label className="bandeira-toolbar-check">
                  <input
                    type="checkbox"
                    checked={ignoreBackgroundInCount}
                    onChange={(e) => setIgnoreBackgroundInCount(e.target.checked)}
                  />
                  Ignorar cor de fundo ({findClosestCatalogColor(backgroundColor).name}) na contagem
                </label>

                <div className="bp-summary-stats">
                  <div className="bp-stat-tile">
                    <span>Total de Tacos</span>
                    <strong>{totalTacosCount.toLocaleString('pt-BR')}</strong>
                  </div>
                  <div className="bp-stat-tile">
                    <span>Taco Físico</span>
                    <strong>{tacoSizeCm} × {tacoSizeCm} cm</strong>
                  </div>
                  <div className="bp-stat-tile">
                    <span>Tacos / Folha 60×50</span>
                    <strong>{tacosPerFolha}</strong>
                  </div>
                  <div className="bp-stat-tile">
                    <span>Medida Real</span>
                    <strong>{(realWidthCm / 100).toFixed(2).replace('.', ',')}×{(realHeightCm / 100).toFixed(2).replace('.', ',')} m</strong>
                  </div>
                </div>

                <div className="bandeira-color-list" style={{ maxHeight: 320, overflowY: 'auto' }}>
                  {countableColorSummary.map((entry, idx) => {
                    const folhas = tacosPerFolha > 0 ? (entry.count / tacosPerFolha).toFixed(1).replace('.', ',') : '-';
                    return (
                      <div key={entry.hex} className="bandeira-color-row bandeira-number-row">
                        <span className="bandeira-number-badge">{idx + 1}</span>
                        <span className="bandeira-swatch" style={{ background: entry.hex }} />
                        <span className="bandeira-color-name">{entry.name}</span>
                        <span className="bandeira-color-count">
                          {entry.count.toLocaleString('pt-BR')} ({folhas} fl)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}

            {inspectorTab === 'exportar' ? (
              <>
                {onCreateMold ? (
                  <div
                    className="bp-subcard"
                    style={{
                      borderColor: 'rgba(56, 189, 248, 0.42)',
                      background: 'linear-gradient(145deg, rgba(14, 165, 233, 0.12), rgba(15, 23, 42, 0.88))',
                    }}
                  >
                    <h4 className="bp-subcard-title" style={{ color: '#bae6fd' }}>
                      0. Criar Molde deste Projeto
                    </h4>
                    <p style={{ margin: 0, fontSize: '0.76rem', color: '#cbd5e1', lineHeight: 1.4 }}>
                      Antes de exportar, escolha o modelo do balão (ex.: <strong>{selected3dMoldKey}</strong>) e gere o
                      molde oficial já com a quantidade de tacos ({gridHeight} subindo) e a escala do projeto.
                    </p>
                    <button
                      type="button"
                      className="mold-save-button"
                      style={{ background: 'linear-gradient(135deg, #0284c7, #2563eb)' }}
                      onClick={() => void openCreateMoldModal()}
                    >
                      <Ruler size={15} />
                      Escolher Modelo e Criar Molde
                    </button>
                  </div>
                ) : null}

                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Nome do projeto</span>
                  <input type="text" value={nome} onChange={(e) => setNome(e.target.value)} />
                </label>

                <button type="button" className="mold-save-button" onClick={() => void handleSaveProject()} disabled={saving}>
                  {saving ? <Loader2 size={15} className="mold-import-spinner" /> : <Save size={15} />}
                  {saving ? 'Salvando...' : currentProjectId ? 'Atualizar em Projetos Salvos' : 'Salvar nos Projetos Salvos'}
                </button>

                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">1. Dividir e Ver para o Cliente</h4>
                  <label className="bandeira-toolbar-check">
                    <input
                      type="checkbox"
                      checked={spacedEnabled}
                      onChange={(e) => setSpacedEnabled(e.target.checked)}
                    />
                    Dividido e Espaçado (tiras/blocos separados)
                  </label>
                  <div className="bp-preset-chips">
                    {[1, 2, 3, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`bp-chip-btn ${spacedEnabled && spacedCols === n ? 'active' : ''}`}
                        onClick={() => {
                          setSpacedCols(n);
                          setSpacedEnabled(true);
                          setShowNumbers(true);
                        }}
                      >
                        {n} {n === 1 ? 'taco' : 'cols'}
                      </button>
                    ))}
                    {mode === 'balao' ? (
                      <button
                        type="button"
                        className={`bp-chip-btn ${spacedEnabled && spacedCols === tacosPorGomo ? 'active' : ''}`}
                        onClick={() => {
                          setSpacedCols(Math.max(1, tacosPorGomo));
                          setSpacedEnabled(true);
                          setShowNumbers(true);
                        }}
                      >
                        Gomo ({tacosPorGomo})
                      </button>
                    ) : null}
                    {customGridEnabled ? (
                      <button
                        type="button"
                        className={`bp-chip-btn ${spacedEnabled && spacedCols === customGridCols && spacedRows === customGridRows ? 'active' : ''}`}
                        onClick={() => {
                          setSpacedCols(Math.max(1, customGridCols));
                          setSpacedRows(Math.max(0, customGridRows));
                          setSpacedEnabled(true);
                          setShowNumbers(true);
                        }}
                      >
                        Placa ({customGridCols}×{customGridRows})
                      </button>
                    ) : null}
                  </div>
                  <label className="bandeira-toolbar-check">
                    <input type="checkbox" checked={showNumbers} onChange={(e) => setShowNumbers(e.target.checked)} />
                    Mostrar números das cores (1, 2, 3...)
                  </label>
                  {customGridEnabled && !spacedEnabled ? (
                    <label className="bandeira-toolbar-check">
                      <input
                        type="checkbox"
                        checked={includePlacasPages}
                        onChange={(e) => setIncludePlacasPages(e.target.checked)}
                      />
                      Incluir páginas ampliadas placa por placa ({customGridCols}×{customGridRows})
                    </label>
                  ) : null}
                  <button type="button" className="mold-import-button" onClick={() => setClientPreviewOpen(true)}>
                    <Eye size={15} />
                    Ver Prévia para o Cliente
                  </button>
                </div>

                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">2. Baixar Arquivos</h4>
                  <button type="button" className="mold-save-button" onClick={handleDownloadPdf} disabled={downloadingPdf}>
                    {downloadingPdf ? <Loader2 size={15} className="mold-import-spinner" /> : <Download size={15} />}
                    {downloadingPdf ? 'Gerando PDF...' : 'Baixar PDF Completo'}
                  </button>
                  <button type="button" className="mold-secondary-button" onClick={() => handleDownloadPng(true)}>
                    <FileImage size={15} />
                    Baixar PNG (Visual / Dividido)
                  </button>
                  <button type="button" className="mold-secondary-button" onClick={() => handleDownloadPng(false)}>
                    <FileImage size={15} />
                    Baixar Arte Limpa (PNG 1:1 Gráfica)
                  </button>
                  <button type="button" className="mold-secondary-button" onClick={handleExportJson}>
                    <Download size={15} />
                    Baixar Arquivo Editável (.json)
                  </button>
                </div>

                <div className="bp-subcard">
                  <h4 className="bp-subcard-title">3. Enviar por E-mail</h4>
                  <button type="button" className="mold-save-button" onClick={() => openEmailModal('cliente')}>
                    <Mail size={15} />
                    Enviar para o Cliente (E-mail)
                  </button>
                  <button type="button" className="mold-secondary-button" onClick={() => openEmailModal('grafica')}>
                    <Mail size={15} />
                    Enviar para a Gráfica (E-mail)
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {clientPreviewOpen && colors ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 110,
            background: 'rgba(2, 6, 23, 0.86)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
          }}
          onClick={() => setClientPreviewOpen(false)}
        >
          <div
            style={{
              width: 'min(1040px, 100%)',
              maxHeight: '90vh',
              background: '#0f172a',
              border: '1px solid #334155',
              borderRadius: 16,
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Eye size={18} color="#38bdf8" />
                  Prévia de Entrega para o Cliente — {nome}
                </h3>
                <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: '0.8rem' }}>
                  Confira exatamente como o cliente vai ver e montar: {gridWidth}×{gridHeight} tacos · Taco {tacoSizeCm} cm
                  ({(realWidthCm / 100).toFixed(2).replace('.', ',')} × {(realHeightCm / 100).toFixed(2).replace('.', ',')} m)
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  className={`bp-mini-toggle ${spacedEnabled ? 'active' : ''}`}
                  onClick={() => setSpacedEnabled((v) => !v)}
                >
                  <Layers size={13} />
                  Dividido e Espaçado {spacedEnabled ? `(${spacedCols} col)` : ''}
                </button>
                <button
                  type="button"
                  className={`bp-mini-toggle ${showNumbers ? 'active' : ''}`}
                  onClick={() => setShowNumbers((v) => !v)}
                >
                  123 Números
                </button>
                <button type="button" className="mold-import-button" onClick={() => setClientPreviewOpen(false)}>
                  <X size={15} />
                  Fechar
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1.5fr) minmax(240px, 0.75fr)',
                gap: 14,
                minHeight: 0,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  background: '#ffffff',
                  borderRadius: 12,
                  padding: 14,
                  overflow: 'auto',
                  maxHeight: '60vh',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <canvas
                  ref={clientPreviewCanvasRef}
                  style={{ maxWidth: '100%', height: 'auto', display: 'block', imageRendering: 'pixelated' }}
                />
              </div>

              <div
                style={{
                  background: '#0b1220',
                  border: '1px solid #1e293b',
                  borderRadius: 12,
                  padding: 12,
                  overflowY: 'auto',
                  maxHeight: '60vh',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <strong style={{ color: '#f8fafc', fontSize: '0.88rem' }}>
                  Legenda Numerada ({totalTacosCount.toLocaleString('pt-BR')} tacos)
                </strong>
                <div className="bandeira-color-list">
                  {countableColorSummary.map((entry, idx) => {
                    const folhas = tacosPerFolha > 0 ? (entry.count / tacosPerFolha).toFixed(1).replace('.', ',') : '-';
                    return (
                      <div key={entry.hex} className="bandeira-color-row bandeira-number-row">
                        <span className="bandeira-number-badge">{idx + 1}</span>
                        <span className="bandeira-swatch" style={{ background: entry.hex }} />
                        <span className="bandeira-color-name">{entry.name}</span>
                        <span className="bandeira-color-count">
                          {entry.count.toLocaleString('pt-BR')} ({folhas} fl)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="mold-secondary-button" onClick={() => handleDownloadPng(true)}>
                <FileImage size={15} />
                Baixar PNG
              </button>
              <button type="button" className="mold-save-button" onClick={handleDownloadPdf} disabled={downloadingPdf}>
                <Download size={15} />
                Baixar PDF
              </button>
              <button
                type="button"
                className="mold-import-button"
                onClick={() => {
                  setClientPreviewOpen(false);
                  openEmailModal('cliente');
                }}
              >
                <Mail size={15} />
                Enviar p/ Cliente
              </button>
              <button
                type="button"
                className="mold-import-button"
                onClick={() => {
                  setClientPreviewOpen(false);
                  openEmailModal('grafica');
                }}
              >
                <Mail size={15} />
                Enviar p/ Gráfica
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {emailModalOpen ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 115,
            background: 'rgba(2, 6, 23, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => !sendingMail && setEmailModalOpen(false)}
        >
          <div
            style={{
              width: 'min(520px, 100%)',
              background: '#0f172a',
              border: '1px solid #334155',
              borderRadius: 14,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.02rem' }}>Enviar Projeto por E-mail</h3>
              <button type="button" className="mold-import-button" disabled={sendingMail} onClick={() => setEmailModalOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <div className="bp-mode-switch">
              <button
                type="button"
                className={`bp-mode-btn ${emailTargetType === 'cliente' ? 'active' : ''}`}
                onClick={() => openEmailModal('cliente')}
                style={{ padding: '9px 12px' }}
              >
                <strong>Para o Cliente</strong>
                <span>Mapa de montagem, divisão espaçada e tabela numerada.</span>
              </button>
              <button
                type="button"
                className={`bp-mode-btn ${emailTargetType === 'grafica' ? 'active' : ''}`}
                onClick={() => openEmailModal('grafica')}
                style={{ padding: '9px 12px' }}
              >
                <strong>Para a Gráfica</strong>
                <span>Especificações técnicas de medida real (cm/m), taco e produção.</span>
              </button>
            </div>

            {emailTargetType === 'cliente' ? (
              <div className="bp-subcard" style={{ padding: '9px 12px' }}>
                <label className="bandeira-toolbar-check">
                  <input
                    type="checkbox"
                    checked={spacedEnabled}
                    onChange={(e) => setSpacedEnabled(e.target.checked)}
                  />
                  Enviar Dividido e Espaçado ({spacedCols} col) com borda destacada
                </label>
                <label className="bandeira-toolbar-check">
                  <input type="checkbox" checked={showNumbers} onChange={(e) => setShowNumbers(e.target.checked)} />
                  Incluir números das cores nos tacos (1, 2, 3...)
                </label>
              </div>
            ) : (
              <div className="bp-subcard" style={{ padding: '9px 12px' }}>
                <label className="bandeira-toolbar-check">
                  <input
                    type="checkbox"
                    checked={emailCleanGrafica}
                    onChange={(e) => setEmailCleanGrafica(e.target.checked)}
                  />
                  Enviar PDF limpo (sem grades/números, só as cores para impressão)
                </label>
              </div>
            )}

            <label className="auth-field" style={{ margin: 0 }}>
              <span>{emailTargetType === 'grafica' ? 'E-mail da Gráfica' : 'E-mail do Cliente'}</span>
              <input
                type="email"
                value={mailTo}
                onChange={(e) => setMailTo(e.target.value)}
                placeholder={emailTargetType === 'grafica' ? 'contato@grafica.com' : 'cliente@email.com'}
              />
            </label>
            <label className="auth-field" style={{ margin: 0 }}>
              <span>Nome do destinatário (opcional)</span>
              <input
                type="text"
                value={mailRecipientName}
                onChange={(e) => setMailRecipientName(e.target.value)}
                placeholder={emailTargetType === 'grafica' ? 'Ex: Gráfica Central' : 'Ex: João'}
              />
            </label>
            <label className="auth-field" style={{ margin: 0 }}>
              <span>Mensagem</span>
              <textarea
                rows={4}
                value={mailMessage}
                onChange={(e) => setMailMessage(e.target.value)}
                style={{
                  width: '100%',
                  background: '#0b1220',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  color: '#e2e8f0',
                  padding: '8px 10px',
                }}
              />
            </label>
            {mailError ? <p className="mold-import-error" style={{ margin: 0 }}>{mailError}</p> : null}
            {mailSuccess ? <p style={{ margin: 0, color: '#86efac', fontSize: '0.84rem' }}>{mailSuccess}</p> : null}
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="mold-import-button"
                disabled={sendingMail}
                onClick={() => {
                  setEmailModalOpen(false);
                  setClientPreviewOpen(true);
                }}
              >
                <Eye size={14} />
                Ver Prévia Antes
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="mold-import-button" disabled={sendingMail} onClick={() => setEmailModalOpen(false)}>
                  Fechar
                </button>
                <button type="button" className="mold-save-button" disabled={sendingMail} onClick={() => void handleSendEmail()}>
                  {sendingMail ? <Loader2 size={14} className="mold-import-spinner" /> : <Mail size={14} />}
                  {emailTargetType === 'grafica' ? 'Enviar p/ Gráfica' : 'Enviar p/ Cliente'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {createMoldOpen && colors ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            background: 'rgba(2, 6, 23, 0.86)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 18,
          }}
          onClick={() => setCreateMoldOpen(false)}
        >
          <div
            style={{
              width: 'min(620px, 100%)',
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: 16,
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Ruler size={18} color="#38bdf8" />
                  Criar Molde na Escala do Projeto
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                  Escolha o modelo e confirme a escala. O molde será criado com seus tacos e medidas prontos para o plotter.
                </p>
              </div>
              <button type="button" className="mold-import-button" onClick={() => setCreateMoldOpen(false)}>
                <X size={14} />
                Fechar
              </button>
            </div>

            {loadingMoldCatalog ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 14, color: '#94a3b8' }}>
                <Loader2 size={16} className="mold-import-spinner" />
                Carregando catálogo oficial de moldes...
              </div>
            ) : null}

            {moldCatalogError ? <p className="mold-import-error">{moldCatalogError}</p> : null}

            {/* Card do modelo escolhido */}
            <div className="bp-subcard" style={{ gap: 10 }}>
              <h4 className="bp-subcard-title">1. Modelo do Molde</h4>
              <button
                type="button"
                className="bp-3d-model-trigger"
                onClick={() => setCreateMoldPickerOpen(true)}
                disabled={loadingMoldCatalog || !moldCatalogData}
              >
                <div className="bp-3d-model-mini-thumb">
                  {moldCatalogData?.[selected3dMoldKey] ? (
                    <BalloonThumbSvg
                      id={`bp-cm-${selected3dMoldKey}`}
                      perimeter={moldCatalogData[selected3dMoldKey].perimeter}
                      heightAcum={moldCatalogData[selected3dMoldKey].heightAcum}
                    />
                  ) : (
                    <Box size={20} color="#64748b" />
                  )}
                </div>
                <div className="bp-3d-model-trigger-info">
                  <span>Modelo selecionado</span>
                  <strong>
                    {moldCatalogList.find((m) => m.key === selected3dMoldKey)?.name || selected3dMoldKey}
                  </strong>
                  <small>
                    {moldCatalogList.find((m) => m.key === selected3dMoldKey)?.category || 'Catálogo Oficial'}
                  </small>
                </div>
                <span className="bp-3d-model-trigger-btn">
                  <LayoutGrid size={14} />
                  Escolher Modelo ({moldCatalogList.length})
                </span>
              </button>
            </div>

            {/* Escala e quantidade de tacos */}
            <div className="bp-subcard" style={{ gap: 10 }}>
              <h4 className="bp-subcard-title">2. Escala, Gomos e Quantidade de Tacos</h4>
              <div className="bp-preset-chips">
                {BALLOON_SIZE_PRESETS_CM.map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    className={`bp-chip-btn ${moldLengthCm === cm ? 'active' : ''}`}
                    onClick={() => setMoldLengthCm(cm)}
                  >
                    {cm / 100}m
                  </button>
                ))}
              </div>
              <div className="bp-fields-grid">
                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Comprimento do gomo (cm)</span>
                  <input
                    type="number"
                    min={50}
                    max={5000}
                    {...numericFieldProps(moldLengthCm, (v) => setMoldLengthCm(v), 50)}
                  />
                </label>
                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Quantidade de gomos</span>
                  <input
                    type="number"
                    min={4}
                    max={120}
                    {...numericFieldProps(moldGomos, setMoldGomos, 4)}
                  />
                </label>
                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Tacos na largura (por gomo)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    {...numericFieldProps(moldColsPerGomo, setMoldColsPerGomo, 1)}
                  />
                </label>
                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Tacos subindo (do projeto)</span>
                  <input type="text" value={`${gridHeight} fileiras (taco ${tacoSizeCm} cm)`} readOnly />
                </label>
                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Bainha lateral gomo (cm)</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.1}
                    {...numericFieldProps(moldSeamCm, (v) => setMoldSeamCm(v), 0)}
                  />
                </label>
                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Bainha do taco (cm)</span>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    step={0.1}
                    {...numericFieldProps(moldTacoSeamCm, (v) => setMoldTacoSeamCm(v), 0)}
                  />
                </label>
              </div>

              <div className="bp-preset-chips">
                <button
                  type="button"
                  className={`bp-chip-btn ${moldScaleFitMode === 'fit-rows' ? 'active' : ''}`}
                  onClick={() => setMoldScaleFitMode('fit-rows')}
                >
                  Cobrir 100% ({gridHeight} tacos em {(moldLengthCm / 100).toFixed(2).replace('.', ',')}m)
                </button>
                <button
                  type="button"
                  className={`bp-chip-btn ${moldScaleFitMode === 'exact-taco' ? 'active' : ''}`}
                  onClick={() => setMoldScaleFitMode('exact-taco')}
                >
                  Taco fixo {tacoSizeCm} cm ({((gridHeight * tacoSizeCm) / 100).toFixed(2).replace('.', ',')}m + folga)
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="mold-import-button" onClick={() => setCreateMoldOpen(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className="mold-save-button"
                disabled={loadingMoldCatalog || !moldCatalogData?.[selected3dMoldKey]}
                onClick={handleConfirmCreateMold}
              >
                <Ruler size={15} />
                Utilizar e Criar Molde
              </button>
            </div>
          </div>

          <MoldCatalogPickerModal
            open={createMoldPickerOpen}
            title="Escolha o Modelo para Criar o Molde"
            subtitle={`Selecione entre ${moldCatalogList.length} modelos oficiais para gerar o molde na escala do projeto.`}
            modelsData={moldCatalogData}
            modelsList={moldCatalogList}
            modelsByCategory={moldCatalogByCategory}
            selectedMoldKey={selected3dMoldKey}
            onSelect={setSelected3dMoldKey}
            onClose={() => setCreateMoldPickerOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
