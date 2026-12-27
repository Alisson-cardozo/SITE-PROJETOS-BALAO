import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Box,
  CheckCircle2,
  CreditCard,
  Download,
  Eraser,
  FlipHorizontal2,
  Hand,
  ImagePlus,
  Layers,
  Lock,
  Loader2,
  Magnet,
  Mail,
  Maximize2,
  MousePointer2,
  Palette,
  PenTool,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Scissors,
  Spline,
  Trash2,
  Undo2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PanZoomSvg, type PanZoomSvgHandle } from '../components/PanZoomSvg';
import { TacoCanvasViewport, type TacoCanvasViewportHandle } from '../components/TacoCanvasViewport';
import { LequeCanvasViewport, type LequeCanvasHandle } from '../components/LequeCanvasViewport';
import { LogoCreditsModal, type LogoCreditPackageItem } from '../components/LogoCreditsModal';
import { GeometricPatternEditor } from '../components/GeometricPatternEditor';
import { ReadyFanAlignEditor } from '../components/ReadyFanAlignEditor';
import { LequeConferirConesModal } from '../components/LequeConferirConesModal';
import { LequeVectorStudioModal, type FanArtViewMode } from '../components/LequeVectorStudioModal';
import { ServiceProvidersList } from '../components/ServiceProvidersList';
import { WizardCarlaAssistant } from '../components/WizardCarlaAssistant';
import type { ServiceProviderProfile } from '../types';
import type { WarpGrid } from '../lib/warpGrid';
import { api, ApiError, sendPlotterEmail } from '../lib/api';
import { trackUsageDownload } from '../lib/pdfExport';
import {
  clearLequeDraft,
  loadDraftConeImages,
  loadDraftImage,
  loadLequeDraftIdb,
  loadLequeDraftSync,
  makeLequeDraftKey,
  saveDraftConeImages,
  saveDraftImage,
  saveLequeDraftSync,
  type ConeArtworkSliceMeta,
  type LequeDraftSnapshot,
} from '../lib/lequeAutoSave';
import {
  applyDeleteNodeWithMirror,
  CAD_COLOR_PRESETS,
  createDefaultLequeCadConfig,
  findSymmetricMirrorCurve,
  importVectorPathsAsCadCurves,
  resolvePortugueseColorName,
  type LequeCadConfig,
  type LequeCadCurve,
  type LequeCadTool,
  type LequeConeSeamSide,
  type LequeSeamSide,
} from '../lib/lequeCadEngine';
import {
  buildLeque3DTextureCanvas,
  buildLequeLayout,
  buildLequePdfBlob,
  buildLequeReal1to1PdfBlob,
  detectRecommendedConeHeights,
  exportLequePdf,
  exportLequeReal1to1Pdf,
  FAN_PAPER_SIZES,
  planLequePrintSheet,
  planLequeReal1to1Gores,
  vectorizeArtworkImage,
  type ConeArtworkSlice,
  type FanPaperPreset,
  type FanPrintMode,
  type FanType,
  type LequeArtworkConfig,
  type SubtoneCleanupLevel,
} from '../lib/lequeEngine';
import type { NormalizedVectorPath } from '../lib/artworkVectorizer';
import { useAuth } from '../lib/auth';
import { DEFAULT_CREDIT_RULES, type CreditRules } from '../types';
import {
  balanceConeHeights,
  buildCellPatternSegments,
  buildGomoGeometry,
  buildPlotterPdfBlob,
  clipSegmentToConvexQuad,
  computeConePieces,
  coneHeightsToCuts,
  createDefaultTaqueamentoSettings,
  createInitialConeHeights,
  diagnoseContour,
  equalizeUnlockedCones,
  exportPlotterPdf,
  generateTaqueamento,
  getPresetNormalizedSegments,
  gomoGeometryToMoldPoints,
  planPlotterLayout,
  TACO_PATTERN_CATALOG,
  type BaseCatalogMold,
  type PlotPrintMode,
  type TacoMethod,
  type TaqueamentoSettings,
} from '../lib/gomoWizardEngine';
import './GomoWizardWorkspace.css';

type WizardStep = 'measures' | 'conference' | 'tacos' | 'cones' | 'fan' | 'preview3d' | 'print';

const GOMO_STEPS: Array<{ id: WizardStep; label: string; hint: string }> = [
  { id: 'measures', label: '1 - Medidas', hint: 'Defina o comprimento do gomo, a quantidade de gomos e a bainha lateral.' },
  { id: 'conference', label: '2 - Conferência', hint: 'Confira o gomo real e a silhueta do molde.' },
  { id: 'tacos', label: '3 - Taqueamento', hint: 'A prévia é atualizada automaticamente. Confira os tacos antes de avançar.' },
  { id: 'cones', label: '4 - Cones', hint: 'Ajuste os cortes; as marcações acompanham a silhueta.' },
  { id: 'preview3d', label: '5 - Conferência 3D', hint: 'Confira a distribuição dos tacos em todos os gomos.' },
  { id: 'print', label: '6 - Impressão', hint: 'Configure a bobina e salve o PDF para impressão em escala 1:1.' },
];

const LEQUE_STEPS: Array<{ id: WizardStep; label: string; hint: string }> = [
  { id: 'measures', label: '1 · Medidas', hint: 'Defina o comprimento do gomo, a quantidade de gomos e a bainha lateral.' },
  { id: 'tacos', label: '2 · Taqueamento', hint: 'A prévia é atualizada automaticamente. Confira os tacos ou use Leque riscado.' },
  { id: 'cones', label: '3 · Cones', hint: 'Ajuste a quantidade e altura de cada cone do leque.' },
  { id: 'fan', label: '4 · Leque', hint: 'O leque é montado automaticamente. Ajuste o tipo e as partes por cone.' },
  { id: 'print', label: '5 · Impressão', hint: 'Configure a folha e salve o PDF do leque para impressão.' },
];

const LEQUE_LISO_STEPS: Array<{ id: WizardStep; label: string; hint: string }> = [
  { id: 'measures', label: '1 · Medidas', hint: 'Defina o comprimento do gomo, a quantidade de gomos e a bainha lateral.' },
  { id: 'cones', label: '2 · Cones', hint: 'Escolha quantos cones tem o seu leque ou ajuste a divisão dos cortes.' },
  { id: 'fan', label: '3 · Arte & Leque', hint: 'Vetorize seu leque lado a lado, defina repetições no balão e encaixe no molde.' },
  { id: 'preview3d', label: '4 · Balão 3D', hint: 'Confira o leque riscado aplicado em volta de todo o balão 3D.' },
  { id: 'print', label: '5 · Impressão', hint: 'Configure a folha ou escala real 1:1 e baixe o PDF vetorial.' },
];

const METHOD_DESCRIPTIONS: Record<TacoMethod, string> = {
  progressive:
    'Começa com a quantidade de tacos definida na boca (ou automática). Aumenta progressivamente até a batata e reduz em direção ao bico. Com módulos, você pode ajustar a quantidade de tacos de cada módulo individualmente.',
  variable:
    'Defina quantos tacos deseja na boca, o máximo na batata e o mínimo no bico. O sistema ajusta a quantidade e a altura das fileiras conforme a largura do gomo.',
  triangular:
    'Usa a distribuição Variável para montar os tacos e preenche com formas geométricas (retas, círculos, meias-luas, corações ou desenho próprio em curva).',
  free: 'Monte o taqueamento do zero, módulo por módulo. Defina a altura do módulo, a altura dos tacos e a quantidade na largura.',
};

const STYLES_3D = [
  { id: 'petrol', label: 'Azul petróleo fosco', color: '#1b5f70', grid: '#5de2c8', cut: '#f59e0b' },
  { id: 'burgundy', label: 'Borgonha', color: '#7c2238', grid: '#f5b3c4', cut: '#fbbf24' },
  { id: 'ember', label: 'Laranja queimado', color: '#b94e1a', grid: '#fde68a', cut: '#38bdf8' },
  { id: 'graphite', label: 'Grafite', color: '#3b424d', grid: '#94a3b8', cut: '#f59e0b' },
  { id: 'clay', label: 'Argila', color: '#a8654c', grid: '#fed7aa', cut: '#38bdf8' },
  { id: 'pearl', label: 'Branco Seda (Liso)', color: '#e2e8f0', grid: '#38bdf8', cut: '#f97316' },
];

export interface GomoWizardInitialConfig {
  mold: BaseCatalogMold;
  projectName?: string;
  comprimentoRealCm?: number;
  gomos?: number;
  bainhaLateralCm?: number;
  mode?: 'gomo' | 'leque';
  initialSmooth?: boolean;
  initialStep?: WizardStep;
  initialTaqSettings?: Partial<TaqueamentoSettings>;
}

interface GomoWizardWorkspaceProps {
  initialConfig: GomoWizardInitialConfig;
  onExit: () => void;
  onSavedToGallery?: () => void;
}

function fmt(n: number, dec = 2): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

/**
 * Controlled numeric input that lets the user clear the field completely and type
 * freely (including ',' or '.') without jumping back to a clamped minimum mid-typing.
 */
function NumericInput({
  value,
  onChange,
  min = 0,
  max = 100000,
  integer = false,
  placeholder,
  disabled = false,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  const parseDraft = (raw: string): number | null => {
    const normalized = raw.trim().replace(',', '.');
    if (normalized === '' || normalized === '.' || normalized === '-') return null;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  };

  const commit = (raw: string) => {
    const parsed = parseDraft(raw);
    if (parsed == null) {
      setText(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, integer ? Math.round(parsed) : parsed));
    onChange(clamped);
    setText(String(clamped));
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        // Allow digits, dot, comma, or empty while typing
        if (/^[0-9.,]*$/.test(raw)) {
          setText(raw);
          const parsed = parseDraft(raw);
          if (parsed != null && parsed >= min && parsed <= max) {
            onChange(integer ? Math.round(parsed) : parsed);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commit(text);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit(text);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function GomoWizardWorkspace({
  initialConfig,
  onExit,
  onSavedToGallery,
}: GomoWizardWorkspaceProps) {
  const { token, user } = useAuth();
  const isLeque = initialConfig.mode === 'leque';
  const isLequeLiso = isLeque && Boolean(initialConfig.initialSmooth);
  const activeSteps = isLequeLiso ? LEQUE_LISO_STEPS : isLeque ? LEQUE_STEPS : GOMO_STEPS;
  const draftStorageKey = useMemo(
    () => makeLequeDraftKey(initialConfig.mold.key, isLeque ? 'leque' : 'gomo', isLequeLiso),
    [initialConfig.mold.key, isLeque, isLequeLiso]
  );
  const savedDraft = useMemo(() => loadLequeDraftSync(draftStorageKey), [draftStorageKey]);

  const [step, setStep] = useState<WizardStep>(() => {
    const restored = savedDraft?.step as WizardStep | undefined;
    if (restored && activeSteps.some((s) => s.id === restored)) return restored;
    return initialConfig.initialStep || 'measures';
  });

  // Step 1: Measures
  const [projectName, setProjectName] = useState(savedDraft?.projectName || initialConfig.projectName || initialConfig.mold.name);
  const [gomos, setGomos] = useState<number>(savedDraft?.gomos || initialConfig.gomos || 40);
  const [bainhaLateralCm, setBainhaLateralCm] = useState<number>(savedDraft?.bainhaLateralCm ?? initialConfig.bainhaLateralCm ?? 1);
  const [comprimentoRealCm, setComprimentoRealCm] = useState<number>(savedDraft?.comprimentoRealCm || initialConfig.comprimentoRealCm || 1000);

  // Step 2: Diagnostic
  const [showDiagWarnings, setShowDiagWarnings] = useState(true);

  // Step 3: Taqueamento (restaura do rascunho automaticamente para nao perder ajustes de molde/taco!)
  const [taqSettings, setTaqSettings] = useState<TaqueamentoSettings>(() => ({
    ...createDefaultTaqueamentoSettings(),
    smooth: Boolean(initialConfig.initialSmooth),
    bainhaTacoCm: initialConfig.mode === 'leque' ? 0 : 0.5,
    ...(initialConfig.initialTaqSettings || {}),
    ...(savedDraft?.taqSettings || {}),
  }));
  const [editingModules, setEditingModules] = useState(false);
  const [patternEditorOpen, setPatternEditorOpen] = useState(false);
  const panZoomRef = useRef<PanZoomSvgHandle | null>(null);
  const tacoCanvasRef = useRef<TacoCanvasViewportHandle | null>(null);
  const lequeCanvasRef = useRef<LequeCanvasHandle | null>(null);

  // Leque-specific settings (Step 4 Leque & Step 5 Impressão do Leque)
  const [fanType, setFanType] = useState<FanType>(savedDraft?.fanType ?? 'real');
  const [partsPerCone, setPartsPerCone] = useState<number>(savedDraft?.partsPerCone ?? 1);
  const [fanPrintMode, setFanPrintMode] = useState<FanPrintMode>(savedDraft?.fanPrintMode ?? 'sheet');
  const [fanPrintArtStyle, setFanPrintArtStyle] = useState<'color' | 'outline' | 'risk_seams'>(
    savedDraft?.fanPrintArtStyle ?? 'color'
  );
  const [fanPrintIncludeDrawingSeams, setFanPrintIncludeDrawingSeams] = useState<boolean>(
    savedDraft?.fanPrintIncludeDrawingSeams ?? true
  );
  const [fanPaper, setFanPaper] = useState<FanPaperPreset>(savedDraft?.fanPaper ?? 'A1');
  const [fanCustomW, setFanCustomW] = useState<number>(savedDraft?.fanCustomW ?? 60);
  const [fanCustomH, setFanCustomH] = useState<number>(savedDraft?.fanCustomH ?? 90);
  const [fanScalePct, setFanScalePct] = useState<number>(savedDraft?.fanScalePct ?? 100);
  const [fanGapCm, setFanGapCm] = useState<number>(savedDraft?.fanGapCm ?? 0.8);
  const [fanRealGapCm, setFanRealGapCm] = useState<number>(savedDraft?.fanRealGapCm ?? 2.0);
  const [printByModules, setPrintByModules] = useState<boolean>(savedDraft?.printByModules ?? false);
  const [rollWidthCm, setRollWidthCm] = useState<number>(savedDraft?.rollWidthCm ?? 90);
  const [joinAllowanceCm, setJoinAllowanceCm] = useState<number>(savedDraft?.joinAllowanceCm ?? 1);
  const [printMode, setPrintMode] = useState<PlotPrintMode>(savedDraft?.printMode ?? 'economy');
  const [fanArtworkSrc, setFanArtworkSrc] = useState<string | null>(null);
  const lastAutoImportSigRef = useRef<string>('');
  const [fanArtworkFitMode, setFanArtworkFitMode] = useState<'rect' | 'ready_fan' | 'ready_fan_cones'>(
    savedDraft?.fanArtworkFitMode ?? 'rect'
  );
  const [fanConeArtworks, setFanConeArtworks] = useState<Record<number, ConeArtworkSlice>>({});
  const [activeArtworkConeIdx, setActiveArtworkConeIdx] = useState<number>(0);
  const [artworkSessionAuthorized, setArtworkSessionAuthorized] = useState<boolean>(false);
  const [fanArtworkGores, setFanArtworkGores] = useState<number>(
    () => savedDraft?.fanArtworkGores ?? Math.min(6, initialConfig.gomos || 6)
  );
  const [fanArtworkScaleX, setFanArtworkScaleX] = useState<number>(savedDraft?.fanArtworkScaleX ?? 100);
  const [fanArtworkScaleY, setFanArtworkScaleY] = useState<number>(savedDraft?.fanArtworkScaleY ?? 100);
  const [fanArtworkOffsetX, setFanArtworkOffsetX] = useState<number>(savedDraft?.fanArtworkOffsetX ?? 0);
  const [fanArtworkOffsetY, setFanArtworkOffsetY] = useState<number>(savedDraft?.fanArtworkOffsetY ?? 0);
  const [fanArtworkRepeat, setFanArtworkRepeat] = useState<boolean>(savedDraft?.fanArtworkRepeat ?? false);
  const [fanShowOnlyArtworkGores, setFanShowOnlyArtworkGores] = useState<boolean>(
    savedDraft?.fanShowOnlyArtworkGores ?? true
  );
  const [lequeZoomPct, setLequeZoomPct] = useState<number>(100);
  const [fanRealOnlyArtworkGores, setFanRealOnlyArtworkGores] = useState<boolean>(true);
  const [fanArtworkVectorize, setFanArtworkVectorize] = useState<boolean>(savedDraft?.fanArtworkVectorize ?? false);
  const [fanArtworkOutlineOnly, setFanArtworkOutlineOnly] = useState<boolean>(savedDraft?.fanArtworkOutlineOnly ?? false);
  const [fanArtworkOutlineWidth, setFanArtworkOutlineWidth] = useState<number>(savedDraft?.fanArtworkOutlineWidth ?? 2);
  const [fanArtworkColorCount, setFanArtworkColorCount] = useState<number>(savedDraft?.fanArtworkColorCount ?? 6);
  const [fanArtworkContours, setFanArtworkContours] = useState<boolean>(savedDraft?.fanArtworkContours ?? false);
  const [fanArtworkSmooth, setFanArtworkSmooth] = useState<number>(savedDraft?.fanArtworkSmooth ?? 1.5);
  const [fanArtworkSpeckle, setFanArtworkSpeckle] = useState<number>(savedDraft?.fanArtworkSpeckle ?? 28);
  const [fanSubtoneCleanup, setFanSubtoneCleanup] = useState<SubtoneCleanupLevel>(
    savedDraft?.fanSubtoneCleanup ?? 'medio'
  );
  const [fanRepeatPattern, setFanRepeatPattern] = useState<'tile' | 'mirror' | 'full'>(() =>
    savedDraft?.fanRepeatPattern ?? (initialConfig.mode === 'leque' && initialConfig.initialSmooth ? 'mirror' : 'tile')
  );
  const [vectorStudioOpen, setVectorStudioOpen] = useState<boolean>(false);
  const [conferirConesOpen, setConferirConesOpen] = useState<boolean>(false);
  const [fanArtworkPalette, setFanArtworkPalette] = useState<string[]>([]);
  const [fanArtworkColorOverrides, setFanArtworkColorOverrides] = useState<Record<number, string>>(
    () => savedDraft?.fanArtworkColorOverrides ?? {}
  );
  const [fanArtworkProcessedSrc, setFanArtworkProcessedSrc] = useState<string | null>(null);
  const [fanArtworkVectorPaths, setFanArtworkVectorPaths] = useState<NormalizedVectorPath[]>([]);
  const [vectorizingArtwork, setVectorizingArtwork] = useState<boolean>(false);
  // 'Tudo em 1 imagem' + grade livre: per-cone free WarpGrid over the single ready leque image
  const [fanReadyWarps, setFanReadyWarps] = useState<Record<number, WarpGrid>>(
    () => savedDraft?.fanReadyWarps ?? {}
  );
  const [readyAlignOpen, setReadyAlignOpen] = useState<boolean>(false);
  // AutoCAD curve editor + bilateral drawing seam + gore union seams + mirror mode
  const [lequeCadConfig, setLequeCadConfig] = useState<LequeCadConfig>(() => {
    const def = createDefaultLequeCadConfig(initialConfig.bainhaLateralCm ?? 1);
    return savedDraft?.cadConfig ? { ...def, ...savedDraft.cadConfig } : def;
  });
  const [lequeCadTool, setLequeCadTool] = useState<LequeCadTool>('pan');
  const [selectedCadCurveId, setSelectedCadCurveId] = useState<string | null>(null);
  const [selectedCadNodeIdx, setSelectedCadNodeIdx] = useState<number | null>(null);
  const [cadDraftCount, setCadDraftCount] = useState<number>(0);
  const [cadDraftTouchedCurve, setCadDraftTouchedCurve] = useState<boolean>(false);
  const [cadPendingJump, setCadPendingJump] = useState<boolean>(false);
  const [lastAutoSavedTime, setLastAutoSavedTime] = useState<string | null>(() =>
    savedDraft?.savedAt
      ? new Date(savedDraft.savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : null
  );
  const [cadUndoStack, setCadUndoStack] = useState<LequeCadCurve[][]>([]);
  const [cadRedoStack, setCadRedoStack] = useState<LequeCadCurve[][]>([]);
  const draftImageHydratedRef = useRef<boolean>(false);
  const draftConeImagesHydratedRef = useRef<boolean>(false);
  const latestDraftSnapshotRef = useRef<LequeDraftSnapshot | null>(null);

  // Restore saved full draft (unlimited IndexedDB), reference image, AND per-cone images automatically after F5 / reopen
  // Funciona tanto para Gomo/Taqueamento quanto para Leque (nunca perde nada ao atualizar!).
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadLequeDraftIdb(draftStorageKey),
      isLeque ? loadDraftImage(draftStorageKey) : Promise.resolve(null),
      isLeque ? loadDraftConeImages(draftStorageKey) : Promise.resolve({}),
    ])
      .then(([idbDraft, img, coneImgs]) => {
        if (cancelled) return;
        const localSavedAt = savedDraft?.savedAt ?? 0;
        const useIdb = Boolean(idbDraft && idbDraft.savedAt >= localSavedAt);
        const authoritativeDraft = useIdb ? idbDraft : savedDraft;

        if (idbDraft && useIdb) {
          if (idbDraft.savedAt > localSavedAt) {
            if (idbDraft.projectName) setProjectName(idbDraft.projectName);
            if (idbDraft.gomos) setGomos(idbDraft.gomos);
            if (idbDraft.bainhaLateralCm != null) setBainhaLateralCm(idbDraft.bainhaLateralCm);
            if (idbDraft.comprimentoRealCm) setComprimentoRealCm(idbDraft.comprimentoRealCm);
            if (idbDraft.taqSettings) setTaqSettings((cur) => ({ ...cur, ...idbDraft.taqSettings }));
            if (idbDraft.printByModules != null) setPrintByModules(idbDraft.printByModules);
            if (idbDraft.rollWidthCm != null) setRollWidthCm(idbDraft.rollWidthCm);
            if (idbDraft.joinAllowanceCm != null) setJoinAllowanceCm(idbDraft.joinAllowanceCm);
            if (idbDraft.printMode) setPrintMode(idbDraft.printMode);
            if (idbDraft.fanPaper) setFanPaper(idbDraft.fanPaper);
            if (idbDraft.fanCustomW != null) setFanCustomW(idbDraft.fanCustomW);
            if (idbDraft.fanCustomH != null) setFanCustomH(idbDraft.fanCustomH);
            if (idbDraft.fanScalePct != null) setFanScalePct(idbDraft.fanScalePct);
            if (idbDraft.fanGapCm != null) setFanGapCm(idbDraft.fanGapCm);
            if (idbDraft.fanRealGapCm != null) setFanRealGapCm(idbDraft.fanRealGapCm);
            if (idbDraft.fanType) setFanType(idbDraft.fanType);
            if (idbDraft.partsPerCone) setPartsPerCone(idbDraft.partsPerCone);
            if (idbDraft.coneCount >= 1 && idbDraft.coneHeights?.length >= 1) {
              prevCutsLenForWarpRef.current = idbDraft.coneHeights.length + 1;
              setConeCount(idbDraft.coneCount);
              setConeHeights(idbDraft.coneHeights);
              setConeLocks(idbDraft.coneHeights.map(() => false));
            }
            if (idbDraft.fanArtworkFitMode) setFanArtworkFitMode(idbDraft.fanArtworkFitMode);
            if (idbDraft.fanArtworkGores) setFanArtworkGores(idbDraft.fanArtworkGores);
            if (idbDraft.fanArtworkScaleX != null) setFanArtworkScaleX(idbDraft.fanArtworkScaleX);
            if (idbDraft.fanArtworkScaleY != null) setFanArtworkScaleY(idbDraft.fanArtworkScaleY);
            if (idbDraft.fanArtworkOffsetX != null) setFanArtworkOffsetX(idbDraft.fanArtworkOffsetX);
            if (idbDraft.fanArtworkOffsetY != null) setFanArtworkOffsetY(idbDraft.fanArtworkOffsetY);
            setFanArtworkRepeat(Boolean(idbDraft.fanArtworkRepeat));
            if (idbDraft.fanRepeatPattern) setFanRepeatPattern(idbDraft.fanRepeatPattern);
            setFanShowOnlyArtworkGores(Boolean(idbDraft.fanShowOnlyArtworkGores));
            setFanArtworkVectorize(Boolean(idbDraft.fanArtworkVectorize));
            setFanArtworkOutlineOnly(Boolean(idbDraft.fanArtworkOutlineOnly));
            setFanArtworkContours(Boolean(idbDraft.fanArtworkContours));
            if (idbDraft.fanSubtoneCleanup) setFanSubtoneCleanup(idbDraft.fanSubtoneCleanup);
            if (idbDraft.fanArtworkColorCount != null) setFanArtworkColorCount(idbDraft.fanArtworkColorCount);
            if (idbDraft.fanArtworkSmooth != null) setFanArtworkSmooth(idbDraft.fanArtworkSmooth);
            if (idbDraft.fanArtworkSpeckle != null) setFanArtworkSpeckle(idbDraft.fanArtworkSpeckle);
            if (idbDraft.fanArtworkOutlineWidth != null) setFanArtworkOutlineWidth(idbDraft.fanArtworkOutlineWidth);
            if (idbDraft.fanArtworkColorOverrides) setFanArtworkColorOverrides(idbDraft.fanArtworkColorOverrides);
            if (idbDraft.fanPrintMode) setFanPrintMode(idbDraft.fanPrintMode);
            if (idbDraft.fanPrintArtStyle) setFanPrintArtStyle(idbDraft.fanPrintArtStyle);
            if (idbDraft.fanPrintIncludeDrawingSeams != null) {
              setFanPrintIncludeDrawingSeams(idbDraft.fanPrintIncludeDrawingSeams);
            }
            setLastAutoSavedTime(
              new Date(idbDraft.savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
            );
          }
          if (idbDraft.fanReadyWarps && Object.keys(idbDraft.fanReadyWarps).length > 0) {
            setFanReadyWarps((cur) =>
              Object.keys(cur).length === 0 || idbDraft.savedAt > localSavedAt ? idbDraft.fanReadyWarps! : cur
            );
          }
          if (idbDraft.cadConfig) {
            const def = createDefaultLequeCadConfig(idbDraft.bainhaLateralCm ?? bainhaLateralCm);
            setLequeCadConfig((cur) => {
              const idbCurves = idbDraft.cadConfig.curves ?? [];
              if (idbDraft.savedAt > localSavedAt || idbCurves.length > cur.curves.length) {
                return { ...def, ...idbDraft.cadConfig };
              }
              return cur;
            });
          }
        }

        if (img) {
          setFanArtworkSrc((cur) => cur ?? img);
        }

        if (coneImgs && Object.keys(coneImgs).length > 0) {
          const metaMap = authoritativeDraft?.fanConeArtworksMeta ?? {};
          setFanConeArtworks((cur) => {
            if (Object.keys(cur).length > 0) return cur;
            const restored: Record<number, ConeArtworkSlice> = {};
            for (const [k, srcVal] of Object.entries(coneImgs)) {
              const idx = Number(k);
              const meta = metaMap[idx];
              restored[idx] = {
                src: srcVal,
                scaleXPct: meta?.scaleXPct ?? 100,
                scaleYPct: meta?.scaleYPct ?? 100,
                offsetXPct: meta?.offsetXPct ?? 0,
                offsetYPct: meta?.offsetYPct ?? 0,
                goreSpan: meta?.goreSpan ?? Math.min(gomos, fanArtworkGores || 6),
                repeatAround: meta?.repeatAround ?? fanArtworkRepeat,
                crop: meta?.crop,
                warp: meta?.warp,
              };
            }
            return restored;
          });
        }
      })
      .finally(() => {
        if (!cancelled) {
          draftImageHydratedRef.current = true;
          draftConeImagesHydratedRef.current = true;
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStorageKey, isLeque]);

  // Persist reference artwork image in IndexedDB ONLY after initial hydration completes (never wipe on F5!)
  useEffect(() => {
    if (!draftImageHydratedRef.current) return;
    void saveDraftImage(draftStorageKey, fanArtworkSrc);
  }, [draftStorageKey, fanArtworkSrc]);

  // Persist per-cone artwork images in IndexedDB ONLY after initial hydration completes
  useEffect(() => {
    if (!draftConeImagesHydratedRef.current) return;
    const map: Record<number, string> = {};
    for (const [k, sl] of Object.entries(fanConeArtworks)) {
      if (sl?.src) map[Number(k)] = sl.src;
    }
    void saveDraftConeImages(draftStorageKey, Object.keys(map).length > 0 ? map : null);
  }, [draftStorageKey, fanConeArtworks]);

  const handleCadCurvesChange = (nextCurves: LequeCadCurve[], pushHistory = true) => {
    setLequeCadConfig((prev) => {
      if (pushHistory) {
        setCadUndoStack((st) => [...st.slice(-29), prev.curves]);
        setCadRedoStack([]);
      }
      return { ...prev, curves: nextCurves };
    });
  };

  const handleCadUndo = () => {
    setCadUndoStack((st) => {
      if (st.length === 0) return st;
      const prevCurves = st[st.length - 1];
      setLequeCadConfig((cur) => {
        setCadRedoStack((r) => [...r.slice(-29), cur.curves]);
        return { ...cur, curves: prevCurves };
      });
      return st.slice(0, -1);
    });
  };

  const handleCadRedo = () => {
    setCadRedoStack((st) => {
      if (st.length === 0) return st;
      const nextCurves = st[st.length - 1];
      setLequeCadConfig((cur) => {
        setCadUndoStack((u) => [...u.slice(-29), cur.curves]);
        return { ...cur, curves: nextCurves };
      });
      return st.slice(0, -1);
    });
  };

  const selectedCadCurve = useMemo(
    () => lequeCadConfig.curves.find((c) => c.id === selectedCadCurveId) ?? null,
    [lequeCadConfig.curves, selectedCadCurveId]
  );

  const updateSelectedCadCurveWithMirror = (
    updater: (c: LequeCadCurve) => LequeCadCurve,
    pushHistory: boolean
  ) => {
    if (!selectedCadCurve) return;
    const sec = lequeLayout.sectors.find(
      (s) => s.coneIndex === selectedCadCurve.coneIndex && s.partIndex === 0
    );
    const twin =
      lequeCadConfig.mirrorEnabled && sec && !selectedCadCurve.mirror
        ? findSymmetricMirrorCurve(sec, geom, lequeCadConfig.curves, selectedCadCurve.id)
        : null;
    handleCadCurvesChange(
      lequeCadConfig.curves.map((c) =>
        c.id === selectedCadCurve.id || (twin && c.id === twin.id) ? updater(c) : c
      ),
      pushHistory
    );
  };

  useEffect(() => {
    if (step !== 'fan' || !isLeque) return;
    const onUndoRedoKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleCadRedo();
        } else if (lequeCanvasRef.current?.undoDraftPoint()) {
          // Undid 1 vertex in the currently active draft curve!
        } else {
          handleCadUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleCadRedo();
      }
    };
    window.addEventListener('keydown', onUndoRedoKey);
    return () => window.removeEventListener('keydown', onUndoRedoKey);
  }, [step, isLeque]);

  const prevArtworkSrcForWarpRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevArtworkSrcForWarpRef.current && fanArtworkSrc && prevArtworkSrcForWarpRef.current !== fanArtworkSrc) {
      setFanReadyWarps({});
    }
    if (fanArtworkSrc) {
      prevArtworkSrcForWarpRef.current = fanArtworkSrc;
    }
  }, [fanArtworkSrc]);

  const fanArtViewMode: FanArtViewMode = fanArtworkOutlineOnly
    ? 'outline'
    : fanArtworkContours
    ? 'both'
    : 'color';

  const setFanArtViewMode = (mode: FanArtViewMode) => {
    setFanArtworkVectorize(true);
    setFanArtworkOutlineOnly(mode === 'outline');
    setFanArtworkContours(mode === 'both');
  };

  // Re-run client-side vectorization whenever user toggles it, OR automatically when Bainha do Desenho / Apenas traço print is active!
  const needsAutoArtworkContours =
    (lequeCadConfig.artSeamEnabled && lequeCadConfig.artSeamOnVectorPaths) ||
    fanPrintArtStyle === 'outline' ||
    fanPrintArtStyle === 'risk_seams';
  useEffect(() => {
    if (!fanArtworkSrc || (!fanArtworkVectorize && !fanArtworkOutlineOnly && !needsAutoArtworkContours)) {
      setFanArtworkProcessedSrc(null);
      setFanArtworkVectorPaths([]);
      setVectorizingArtwork(false);
      return;
    }
    let cancelled = false;
    setVectorizingArtwork(true);
    const timer = window.setTimeout(() => {
      vectorizeArtworkImage(fanArtworkSrc, fanArtworkColorCount, {
        showContours: fanArtworkContours,
        outlineOnly: fanArtworkOutlineOnly,
        outlineWidth: fanArtworkOutlineWidth,
        smoothness: fanArtworkSmooth,
        filterSpeckle: fanArtworkSpeckle,
        colorOverrides: fanArtworkColorOverrides,
        subtoneCleanup: fanSubtoneCleanup,
        highRes: isLequeLiso,
        extractVectorPaths: needsAutoArtworkContours,
      })
        .then((res) => {
          if (cancelled || !res) return;
          setFanArtworkProcessedSrc(res.dataUrl);
          setFanArtworkPalette(res.palette);
          setFanArtworkVectorPaths(res.vectorPaths);
        })
        .finally(() => {
          if (!cancelled) setVectorizingArtwork(false);
        });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    fanArtworkSrc,
    fanArtworkVectorize,
    fanArtworkOutlineOnly,
    fanArtworkOutlineWidth,
    fanArtworkColorCount,
    fanArtworkContours,
    fanArtworkSmooth,
    fanArtworkSpeckle,
    fanArtworkColorOverrides,
    fanSubtoneCleanup,
    isLequeLiso,
    needsAutoArtworkContours,
  ]);

  // Step 4: Cones (auto-detects Pião molds and initializes 5 smart cuts at neck & top ball!)
  const initialGeomForCones = useMemo(
    () =>
      buildGomoGeometry(
        initialConfig.mold,
        initialConfig.comprimentoRealCm || 1000,
        initialConfig.gomos || 40,
        initialConfig.bainhaLateralCm ?? 1
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialConfig.mold]
  );
  const initialPiaoRecommendation = useMemo(
    () => detectRecommendedConeHeights(initialGeomForCones),
    [initialGeomForCones]
  );
  const [coneCount, setConeCount] = useState<number>(() =>
    savedDraft?.coneCount && savedDraft.coneCount >= 1 ? savedDraft.coneCount : initialPiaoRecommendation.heights.length
  );
  const [coneHeights, setConeHeights] = useState<number[]>(() =>
    savedDraft?.coneHeights && savedDraft.coneHeights.length >= 1
      ? savedDraft.coneHeights
      : initialPiaoRecommendation.heights
  );
  const [coneLocks, setConeLocks] = useState<boolean[]>(() =>
    (savedDraft?.coneHeights && savedDraft.coneHeights.length >= 1
      ? savedDraft.coneHeights
      : initialPiaoRecommendation.heights
    ).map(() => false)
  );

  // Build latest draft snapshot (used by fast auto-save + synchronous beforeunload/pagehide flush!)
  const buildCurrentDraftSnapshot = (
    overrideWarps?: Record<number, WarpGrid>,
    now = Date.now()
  ): LequeDraftSnapshot => {
    const coneMeta: Record<number, ConeArtworkSliceMeta> = {};
    for (const [k, sl] of Object.entries(fanConeArtworks)) {
      if (!sl) continue;
      const { src: _omitSrc, ...rest } = sl;
      coneMeta[Number(k)] = { ...rest, hasImage: Boolean(sl.src) };
    }
    return {
      savedAt: now,
      step,
      projectName,
      comprimentoRealCm,
      gomos,
      bainhaLateralCm,
      fanType,
      partsPerCone,
      coneCount,
      coneHeights,
      fanArtworkFitMode,
      fanArtworkGores,
      fanArtworkScaleX,
      fanArtworkScaleY,
      fanArtworkOffsetX,
      fanArtworkOffsetY,
      fanArtworkRepeat,
      fanRepeatPattern,
      fanShowOnlyArtworkGores,
      fanArtworkVectorize,
      fanArtworkOutlineOnly,
      fanArtworkContours,
      fanSubtoneCleanup,
      fanArtworkColorCount,
      fanArtworkSmooth,
      fanArtworkSpeckle,
      fanArtworkOutlineWidth,
      fanArtworkColorOverrides,
      fanPrintMode,
      fanPrintArtStyle,
      fanPrintIncludeDrawingSeams,
      fanPaper,
      fanCustomW,
      fanCustomH,
      fanScalePct,
      fanGapCm,
      fanRealGapCm,
      taqSettings,
      printByModules,
      rollWidthCm,
      joinAllowanceCm,
      printMode,
      hasArtworkImage:
        Boolean(fanArtworkSrc) || (!draftImageHydratedRef.current && Boolean(savedDraft?.hasArtworkImage)),
      fanReadyWarps: overrideWarps ?? fanReadyWarps,
      fanConeArtworksMeta: Object.keys(coneMeta).length > 0 ? coneMeta : undefined,
      cadConfig: lequeCadConfig,
    };
  };

  latestDraftSnapshotRef.current = buildCurrentDraftSnapshot();

  // Auto-save complete editing state (Gomo/Taqueamento E Leque!) to localStorage + IndexedDB
  // Debounced 150ms + immediate flush on pagehide/beforeunload/visibilitychange so F5 NEVER loses a single edit!
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = Date.now();
      const snap = buildCurrentDraftSnapshot(undefined, now);
      latestDraftSnapshotRef.current = snap;
      saveLequeDraftSync(draftStorageKey, snap);
      setLastAutoSavedTime(
        new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      );
    }, 150);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draftStorageKey,
    step,
    projectName,
    comprimentoRealCm,
    gomos,
    bainhaLateralCm,
    taqSettings,
    printByModules,
    rollWidthCm,
    joinAllowanceCm,
    printMode,
    fanType,
    partsPerCone,
    coneCount,
    coneHeights,
    fanArtworkFitMode,
    fanArtworkGores,
    fanArtworkScaleX,
    fanArtworkScaleY,
    fanArtworkOffsetX,
    fanArtworkOffsetY,
    fanArtworkRepeat,
    fanRepeatPattern,
    fanShowOnlyArtworkGores,
    fanArtworkVectorize,
    fanArtworkOutlineOnly,
    fanArtworkContours,
    fanSubtoneCleanup,
    fanArtworkColorCount,
    fanArtworkSmooth,
    fanArtworkSpeckle,
    fanArtworkOutlineWidth,
    fanArtworkColorOverrides,
    fanPrintMode,
    fanPrintArtStyle,
    fanPrintIncludeDrawingSeams,
    fanPaper,
    fanCustomW,
    fanCustomH,
    fanScalePct,
    fanGapCm,
    fanRealGapCm,
    fanArtworkSrc,
    fanReadyWarps,
    fanConeArtworks,
    lequeCadConfig,
  ]);

  useEffect(() => {
    const flushNow = () => {
      const snap = latestDraftSnapshotRef.current;
      if (snap) {
        saveLequeDraftSync(draftStorageKey, { ...snap, savedAt: Date.now() });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [draftStorageKey]);

  // Step 5: 3D Preview
  const [style3dId, setStyle3dId] = useState('petrol');
  const [show3dTacoGrid, setShow3dTacoGrid] = useState(false);
  const [show3dGores, setShow3dGores] = useState(false);
  const [show3dCones, setShow3dCones] = useState(true);
  const [spin3d, setSpin3d] = useState(false);
  const [camera3dMode, setCamera3dMode] = useState<'perspective' | 'orthographic'>('perspective');
  const [zoom3dPct, setZoom3dPct] = useState(100);
  const [logo3dPos, setLogo3dPos] = useState<'right' | 'left' | 'bottom' | 'top' | 'none'>('right');
  const [logo3dSize, setLogo3dSize] = useState<number>(110);
  const host3dRef = useRef<HTMLDivElement | null>(null);
  const camera3dRef = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>(null);
  const controls3dRef = useRef<OrbitControls | null>(null);

  // Step 6: Print
  const [rollWidthError, setRollWidthError] = useState<string | null>(null);
  const [mailModalOpen, setMailModalOpen] = useState(false);
  const [mailGrafica, setMailGrafica] = useState('');
  const [mailRecipientName, setMailRecipientName] = useState('');
  const [mailMessage, setMailMessage] = useState('');
  const [sendingMail, setSendingMail] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailSuccess, setMailSuccess] = useState<string | null>(null);
  const [savingMold, setSavingMold] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [confirmMeasuresOpen, setConfirmMeasuresOpen] = useState(false);

  // Custom client logo watermark & credit system (Step 6 Print & Fan Artwork)
  const [watermarkMode, setWatermarkMode] = useState<'system' | 'custom' | 'none'>('system');
  const useCustomLogo = watermarkMode === 'custom';
  const setUseCustomLogo = (val: boolean) => setWatermarkMode(val ? 'custom' : 'system');
  const [logoCredits, setLogoCredits] = useState<number>(0);
  const [fanArtworkFreeRemaining, setFanArtworkFreeRemaining] = useState<number>(1);
  const [fanArtworkCreditError, setFanArtworkCreditError] = useState<string | null>(null);
  const [consumingArtworkCredit, setConsumingArtworkCredit] = useState(false);
  const [customLogoData, setCustomLogoData] = useState<string | null>(null);
  const [logoPackages, setLogoPackages] = useState<LogoCreditPackageItem[]>([]);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoActionError, setLogoActionError] = useState<string | null>(null);
  const [logoCreditsModalOpen, setLogoCreditsModalOpen] = useState(false);
  const [creditRules, setCreditRules] = useState<CreditRules>({ ...DEFAULT_CREDIT_RULES });
  const [iaCarlaActive, setIaCarlaActive] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [providersModalOpen, setProvidersModalOpen] = useState(false);
  const [printProviders, setPrintProviders] = useState<ServiceProviderProfile[]>([]);

  useEffect(() => {
    api.publicProviders()
      .then((res) => setPrintProviders(res.data))
      .catch(() => setPrintProviders([]));
  }, []);

  const isAdminUser = user?.role === 'admin';
  const carlaDisponivel = isAdminUser || user?.carla_ia_disponivel === true;
  const fanArtworkChargesCredit = !isAdminUser && Boolean(creditRules.fan_artwork);
  const logoFeatureKey = isLeque ? 'logo_molde_leque' : 'logo_molde_tacos';
  const logoChargesCredit = !isAdminUser && Boolean(creditRules[logoFeatureKey]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    Promise.all([
      api.getLogoCreditsMe(token).catch(() => null),
      api.getSystemSettings(token).catch(() => null),
    ]).then(([res, sysRes]) => {
      if (cancelled) return;
      if (res) {
        setLogoCredits(res.data.credits);
        setFanArtworkFreeRemaining(res.data.fan_artwork_free_remaining ?? 0);
        setCustomLogoData(res.data.custom_logo_data);
        setLogoPackages(res.data.packages);
      }
      if (sysRes?.data?.credit_rules) {
        setCreditRules({ ...DEFAULT_CREDIT_RULES, ...sysRes.data.credit_rules });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const activeWatermarkUrl: string | null =
    watermarkMode === 'none'
      ? null
      : watermarkMode === 'custom' && customLogoData
        ? customLogoData
        : '/logo-watermark-v3.png';

  const handleUploadCustomLogo = async (file: File) => {
    if (!token || uploadingLogo) return;
    setUploadingLogo(true);
    setLogoActionError(null);
    try {
      const objectUrl = URL.createObjectURL(file);
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          try {
            const maxDim = 512;
            const nw = Math.max(1, img.naturalWidth);
            const nh = Math.max(1, img.naturalHeight);
            const scale = Math.min(1, maxDim / Math.max(nw, nh));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(nw * scale));
            canvas.height = Math.max(1, Math.round(nh * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Nao foi possivel processar a imagem.');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/png'));
          } catch (e) {
            reject(e);
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Nao foi possivel ler a imagem da logo.'));
        };
        img.src = objectUrl;
      });

      const res = await api.saveUserCustomLogo(dataUrl, token);
      setCustomLogoData(res.data.custom_logo_data);
      setLogoCredits(res.data.credits);
      setUseCustomLogo(true);
    } catch (err) {
      setLogoActionError(err instanceof Error ? err.message : 'Nao foi possivel salvar sua logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveCustomLogo = async () => {
    if (!token || uploadingLogo) return;
    setUploadingLogo(true);
    setLogoActionError(null);
    try {
      const res = await api.saveUserCustomLogo(null, token);
      setCustomLogoData(res.data.custom_logo_data);
      setUseCustomLogo(false);
    } catch (err) {
      setLogoActionError(err instanceof Error ? err.message : 'Nao foi possivel remover a logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  /** Consumes 1 credit if printing with custom logo (when enabled in admin credit_rules); returns false & opens checkout modal if balance is 0. */
  const authorizeCustomLogoPrint = async (): Promise<boolean> => {
    if (!useCustomLogo) return true;
    setLogoActionError(null);
    if (!customLogoData) {
      setLogoActionError('Envie a imagem da sua logo primeiro para imprimir com marca d’água própria.');
      return false;
    }
    if (!token) {
      setLogoActionError('Faça login novamente para usar seus créditos.');
      return false;
    }
    if (!logoChargesCredit) {
      return true;
    }
    if (logoCredits <= 0) {
      setLogoCreditsModalOpen(true);
      return false;
    }
    try {
      const res = await api.consumeLogoCredit(token, logoFeatureKey);
      setLogoCredits(res.data.credits);
      window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: res.data.credits }));
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setLogoCreditsModalOpen(true);
        return false;
      }
      setLogoActionError(err instanceof ApiError ? err.message : 'Não foi possível validar o crédito da logo.');
      return false;
    }
  };

  const authorizeFanArtworkUpload = async (): Promise<boolean> => {
    if (!fanArtworkChargesCredit || artworkSessionAuthorized || isAdminUser) return true;
    if (!token) {
      setFanArtworkCreditError('Faça login novamente para colocar imagem nos gomos.');
      return false;
    }
    if (fanArtworkFreeRemaining <= 0 && logoCredits <= 0) {
      setFanArtworkCreditError(
        'Seu 1 crédito grátis já foi usado. Adquira créditos para colocar novas imagens nos gomos.'
      );
      setLogoCreditsModalOpen(true);
      return false;
    }
    setConsumingArtworkCredit(true);
    try {
      const res = await api.consumeFanArtworkCredit(token);
      setLogoCredits(res.data.credits);
      setFanArtworkFreeRemaining(res.data.fan_artwork_free_remaining);
      setArtworkSessionAuthorized(true);
      window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: res.data.credits }));
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setFanArtworkFreeRemaining(0);
        setFanArtworkCreditError(err.message);
        setLogoCreditsModalOpen(true);
      } else {
        setFanArtworkCreditError(
          err instanceof ApiError ? err.message : 'Não foi possível validar seu crédito para a imagem nos gomos.'
        );
      }
      return false;
    } finally {
      setConsumingArtworkCredit(false);
    }
  };

  /**
   * Authorizes uploading an artwork image onto the gomos:
   * - 1st use per user is free (1 crédito grátis).
   * - Subsequent uses require and consume 1 credit from `logoCredits`.
   */
  const handleSelectFanArtworkFile = async (file: File) => {
    if (consumingArtworkCredit) return;
    setFanArtworkCreditError(null);
    const ok = await authorizeFanArtworkUpload();
    if (!ok) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFanArtworkSrc(reader.result);
        setFanArtworkColorOverrides({});
        setFanArtworkScaleX(100);
        setFanArtworkScaleY(100);
        setFanArtworkOffsetX(0);
        setFanArtworkOffsetY(0);
        if (isLequeLiso) {
          setFanArtworkVectorize(true);
          if (fanRepeatPattern !== 'full') setFanArtworkRepeat(true);
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApplyMergedFanDataUrl = async (dataUrl: string) => {
    if (consumingArtworkCredit) return;
    setFanArtworkCreditError(null);
    const ok = await authorizeFanArtworkUpload();
    if (!ok) return;
    setFanArtworkSrc(dataUrl);
    setFanArtworkColorOverrides({});
    setFanArtworkScaleX(100);
    setFanArtworkScaleY(100);
    setFanArtworkOffsetX(0);
    setFanArtworkOffsetY(0);
    if (isLequeLiso) {
      setFanArtworkVectorize(true);
      if (fanRepeatPattern !== 'full') setFanArtworkRepeat(true);
    }
  };

  const handleSelectConeArtworkFile = async (coneIdx: number, file: File) => {
    if (consumingArtworkCredit) return;
    setFanArtworkCreditError(null);
    const ok = await authorizeFanArtworkUpload();
    if (!ok) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setFanConeArtworks((prev) => {
          const cur = prev[coneIdx];
          return {
            ...prev,
            [coneIdx]: {
              src: dataUrl,
              scaleXPct: cur?.scaleXPct ?? 100,
              scaleYPct: cur?.scaleYPct ?? 100,
              offsetXPct: cur?.offsetXPct ?? 0,
              offsetYPct: cur?.offsetYPct ?? 0,
              goreSpan: cur?.goreSpan ?? Math.min(geom.gomos, fanArtworkGores || 6),
              repeatAround: cur?.repeatAround ?? fanArtworkRepeat,
            },
          };
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadLequePdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const allowed = await authorizeCustomLogoPrint();
      if (!allowed) return;
      if (fanPrintMode === 'real1to1') {
        await exportLequeReal1to1Pdf(
          projectName,
          geom,
          taq,
          taqSettings.smooth,
          lequeReal1to1Plan,
          activeWatermarkUrl,
          printFanArtwork,
          printCadConfig
        );
      } else {
        await exportLequePdf(
          projectName,
          geom,
          taq,
          taqSettings.smooth,
          lequeSheetPlan,
          activeWatermarkUrl,
          printFanArtwork,
          printCadConfig
        );
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const renderWatermarkCard = () => (
    <div className="gomo-wiz-card" style={{ gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <span className="gomo-wiz-card-title" style={{ margin: 0 }}>Marca d&apos;água no molde</span>
        <span style={{ fontSize: '0.73rem', color: logoChargesCredit ? '#38bdf8' : '#4ade80', fontWeight: 700 }}>
          {isAdminUser
            ? 'Admin · Livre'
            : !logoChargesCredit
            ? 'Logo própria grátis'
            : `Saldo: ${logoCredits} ${logoCredits === 1 ? 'crédito' : 'créditos'}`}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
        <button
          type="button"
          className={`gomo-wiz-method-btn ${watermarkMode === 'system' ? 'active' : ''}`}
          style={{ fontSize: '0.72rem', padding: '6px 6px' }}
          onClick={() => {
            setWatermarkMode('system');
            setLogoActionError(null);
          }}
        >
          Logo do sistema (Grátis)
        </button>
        <button
          type="button"
          className={`gomo-wiz-method-btn ${watermarkMode === 'none' ? 'active' : ''}`}
          style={{ fontSize: '0.72rem', padding: '6px 6px' }}
          onClick={() => {
            setWatermarkMode('none');
            setLogoActionError(null);
          }}
        >
          Sem logo (Grátis)
        </button>
        <button
          type="button"
          className={`gomo-wiz-method-btn ${watermarkMode === 'custom' ? 'active' : ''}`}
          style={{ fontSize: '0.72rem', padding: '6px 6px' }}
          onClick={() => {
            setWatermarkMode('custom');
            setLogoActionError(null);
          }}
        >
          {logoChargesCredit ? 'Minha logo (1 crédito)' : 'Minha logo (Grátis)'}
        </button>
      </div>

      {useCustomLogo && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
          {customLogoData ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '6px 8px',
                borderRadius: 8,
                background: '#0b1220',
                border: '1px solid #243247',
              }}
            >
              <img
                src={customLogoData}
                alt="Minha logo"
                style={{ width: 40, height: 40, objectFit: 'contain', borderRadius: 4, background: '#fff' }}
              />
              <div style={{ flex: 1, fontSize: '0.74rem', color: '#cbd5e1' }}>
                <strong>Logo carregada</strong>
                <div style={{ color: '#94a3b8' }}>
                  {logoChargesCredit ? 'Consome 1 crédito ao baixar/enviar PDF' : 'Liberada grátis neste molde'}
                </div>
              </div>
              <button
                type="button"
                title="Remover minha logo"
                onClick={() => void handleRemoveCustomLogo()}
                disabled={uploadingLogo}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#f87171',
                  cursor: 'pointer',
                  padding: 4,
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ) : (
            <small style={{ color: '#94a3b8', fontSize: '0.73rem' }}>
              Envie sua logo (PNG com fundo transparente fica melhor).
            </small>
          )}

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <label
              className="gomo-wiz-btn"
              style={{ flex: 1, cursor: 'pointer', textAlign: 'center', margin: 0 }}
            >
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                disabled={uploadingLogo}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadCustomLogo(f);
                }}
              />
              {uploadingLogo ? <Loader2 size={14} className="spin" /> : <ImagePlus size={14} />}
              {customLogoData ? 'Trocar logo' : 'Enviar minha logo'}
            </label>
            {logoChargesCredit && (
              <button
                type="button"
                className="gomo-wiz-btn amber"
                style={{ flex: 1 }}
                onClick={() => setLogoCreditsModalOpen(true)}
              >
                <CreditCard size={14} />
                Comprar créditos
              </button>
            )}
          </div>
        </div>
      )}

      {logoActionError && (
        <small style={{ color: '#fca5a5', fontSize: '0.73rem', lineHeight: 1.35 }}>
          {logoActionError}
        </small>
      )}
    </div>
  );

  const handleDownloadPlotterPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const allowed = await authorizeCustomLogoPrint();
      if (!allowed) return;
      await exportPlotterPdf(
        projectName,
        geom,
        taq,
        plotLayout,
        taqSettings.bainhaTacoCm,
        activeWatermarkUrl
      );
    } finally {
      setExportingPdf(false);
    }
  };

  // Recompute geometry & dependent models
  const geom = useMemo(
    () => buildGomoGeometry(initialConfig.mold, comprimentoRealCm, gomos, bainhaLateralCm),
    [initialConfig.mold, comprimentoRealCm, gomos, bainhaLateralCm]
  );

  // Keep coneHeights scaled when total length changes
  useEffect(() => {
    setConeHeights((prev) => {
      const prevSum = prev.reduce((s, v) => s + v, 0);
      if (prevSum <= 0 || Math.abs(prevSum - geom.lengthCm) < 1e-3) return prev;
      const factor = geom.lengthCm / prevSum;
      return prev.map((v) => v * factor);
    });
  }, [geom.lengthCm]);

  const diagnostic = useMemo(() => diagnoseContour(geom), [geom]);

  const taq = useMemo(() => generateTaqueamento(geom, taqSettings), [geom, taqSettings]);

  const activeCuts = useMemo(() => {
    if (printByModules && taq.modules.length > 0) {
      const cuts = [0, ...taq.modules.map((m) => m.b)];
      cuts[cuts.length - 1] = geom.lengthCm;
      return cuts;
    }
    return coneHeightsToCuts(coneHeights, geom.lengthCm);
  }, [printByModules, taq.modules, coneHeights, geom.lengthCm]);

  const conePieces = useMemo(
    () => computeConePieces(geom, taq, activeCuts),
    [geom, taq, activeCuts]
  );

  const minRollWidthCm = useMemo(
    () => Math.ceil((geom.dimensions.larguraMaxGomoCm + 3.2) * 10) / 10,
    [geom.dimensions.larguraMaxGomoCm]
  );

  // Ensure roll width never stays narrower than the gomo if the mold is resized larger
  useEffect(() => {
    if (rollWidthCm < minRollWidthCm) {
      setRollWidthCm(minRollWidthCm);
    }
  }, [minRollWidthCm, rollWidthCm]);

  const effectivePrintMode: PlotPrintMode = printByModules ? 'modules' : printMode;

  const plotLayout = useMemo(
    () =>
      planPlotterLayout(
        geom,
        activeCuts,
        Math.max(rollWidthCm, minRollWidthCm),
        effectivePrintMode,
        joinAllowanceCm
      ),
    [geom, activeCuts, rollWidthCm, minRollWidthCm, effectivePrintMode, joinAllowanceCm]
  );

  const hasAnyConeArtwork = Object.keys(fanConeArtworks).length > 0;
  const activeConeSlice = fanConeArtworks[activeArtworkConeIdx] ?? null;

  const lequeLayout = useMemo(
    () =>
      buildLequeLayout(
        geom,
        taq,
        activeCuts,
        fanType,
        partsPerCone,
        fanArtworkFitMode === 'ready_fan_cones'
          ? activeConeSlice && (!activeConeSlice.repeatAround || fanShowOnlyArtworkGores)
            ? Math.max(1, Math.min(geom.gomos, Math.round(activeConeSlice.goreSpan) || 1))
            : fanShowOnlyArtworkGores && fanRepeatPattern !== 'full'
            ? Math.max(1, Math.min(geom.gomos, Math.round(fanArtworkGores) || 1))
            : null
          : fanRepeatPattern !== 'full' && (!fanArtworkRepeat || fanShowOnlyArtworkGores)
          ? Math.max(1, Math.min(geom.gomos, Math.round(fanArtworkGores) || 1))
          : null
      ),
    [
      geom,
      taq,
      activeCuts,
      fanType,
      partsPerCone,
      fanArtworkFitMode,
      activeConeSlice,
      fanArtworkSrc,
      fanArtworkRepeat,
      fanShowOnlyArtworkGores,
      fanArtworkGores,
    ]
  );

  const readyAlignSpan = Math.max(1, Math.min(geom.gomos, Math.round(fanArtworkGores) || 1));
  const readyAlignLayout = useMemo(
    () => buildLequeLayout(geom, taq, activeCuts, fanType, 1, readyAlignSpan),
    [geom, taq, activeCuts, fanType, readyAlignSpan]
  );
  const prevCutsLenForWarpRef = useRef<number>(activeCuts.length);
  useEffect(() => {
    if (prevCutsLenForWarpRef.current !== activeCuts.length) {
      prevCutsLenForWarpRef.current = activeCuts.length;
      setFanReadyWarps({});
    }
  }, [activeCuts.length]);
  const readyAlignActive =
    fanArtworkFitMode === 'ready_fan' && Boolean(fanArtworkSrc) && Object.keys(fanReadyWarps).length > 0;

  const fanArtwork = useMemo<LequeArtworkConfig | null>(() => {
    if (readyAlignActive && fanArtworkSrc) {
      const usedSrc =
        (fanArtworkVectorize || fanArtworkOutlineOnly) && fanArtworkProcessedSrc ? fanArtworkProcessedSrc : fanArtworkSrc;
      const slices: Record<number, ConeArtworkSlice> = {};
      for (const [k, warp] of Object.entries(fanReadyWarps)) {
        slices[Number(k)] = {
          src: usedSrc,
          warp,
          scaleXPct: 100,
          scaleYPct: 100,
          offsetXPct: 0,
          offsetYPct: 0,
          goreSpan: readyAlignSpan,
          repeatAround: fanArtworkRepeat,
        };
      }
      return {
        src: usedSrc,
        goreSpan: readyAlignSpan,
        scaleXPct: 100,
        scaleYPct: 100,
        offsetXPct: 0,
        offsetYPct: 0,
        repeatAround: fanArtworkRepeat,
        repeatPattern: fanRepeatPattern,
        fitMode: 'ready_fan_cones',
        readyFanLayout: readyAlignLayout,
        coneArtworks: slices,
        outlineOnly: fanArtworkOutlineOnly,
        outlineWidth: fanArtworkOutlineWidth,
        vectorPaths: fanArtworkVectorPaths,
      };
    }
    if (fanArtworkFitMode === 'ready_fan_cones') {
      if (!hasAnyConeArtwork) return null;
      return {
        src: '',
        goreSpan: activeConeSlice?.goreSpan ?? Math.max(1, Math.min(geom.gomos, Math.round(fanArtworkGores) || 1)),
        scaleXPct: 100,
        scaleYPct: 100,
        offsetXPct: 0,
        offsetYPct: 0,
        repeatAround: activeConeSlice?.repeatAround ?? true,
        repeatPattern: fanRepeatPattern,
        fitMode: 'ready_fan_cones',
        readyFanLayout: lequeLayout,
        coneArtworks: fanConeArtworks,
      };
    }
    if (!fanArtworkSrc) return null;
    return {
      src: (fanArtworkVectorize || fanArtworkOutlineOnly) && fanArtworkProcessedSrc ? fanArtworkProcessedSrc : fanArtworkSrc,
      goreSpan: Math.max(1, Math.min(geom.gomos, Math.round(fanArtworkGores) || 1)),
      scaleXPct: fanArtworkScaleX,
      scaleYPct: fanArtworkScaleY,
      offsetXPct: fanArtworkOffsetX,
      offsetYPct: fanArtworkOffsetY,
      repeatAround: fanArtworkRepeat,
      repeatPattern: fanRepeatPattern,
      fitMode: fanArtworkFitMode,
      readyFanLayout: fanArtworkFitMode === 'ready_fan' ? lequeLayout : null,
      outlineOnly: fanArtworkOutlineOnly,
      outlineWidth: fanArtworkOutlineWidth,
      vectorPaths: fanArtworkVectorPaths,
    };
  }, [
    fanArtworkSrc,
    fanArtworkFitMode,
    hasAnyConeArtwork,
    fanConeArtworks,
    activeConeSlice,
    lequeLayout,
    fanArtworkVectorize,
    fanArtworkOutlineOnly,
    fanArtworkOutlineWidth,
    fanArtworkProcessedSrc,
    fanArtworkVectorPaths,
    fanArtworkGores,
    fanArtworkScaleX,
    fanArtworkScaleY,
    fanArtworkOffsetX,
    fanArtworkOffsetY,
    fanArtworkRepeat,
    fanRepeatPattern,
    geom.gomos,
    readyAlignActive,
    fanReadyWarps,
    readyAlignLayout,
    readyAlignSpan,
  ]);

  // Derived artwork & CAD config for Step 6 Print Preview, PDF Download & Email attachment:
  // Supports 3 distinct print styles: Colorido | Apenas traço | Apenas risco (bainhas)
  const printFanArtwork = useMemo<LequeArtworkConfig | null>(() => {
    if (!fanArtwork) return null;
    if (fanPrintArtStyle === 'outline') {
      return { ...fanArtwork, outlineOnly: true, hideBaseArtwork: false };
    }
    if (fanPrintArtStyle === 'risk_seams') {
      return { ...fanArtwork, outlineOnly: false, hideBaseArtwork: true };
    }
    return { ...fanArtwork, outlineOnly: false, hideBaseArtwork: false };
  }, [fanArtwork, fanPrintArtStyle]);

  const printCadConfig = useMemo<LequeCadConfig>(() => {
    const safeSide = lequeCadConfig.artSeamSide === 'none' ? 'both' : lequeCadConfig.artSeamSide;
    if (fanPrintArtStyle === 'outline') {
      return {
        ...lequeCadConfig,
        artworkOpacity: 1,
        artSeamEnabled: false,
        artSeamOnVectorPaths: false,
        curves: [],
      };
    }
    if (fanPrintArtStyle === 'risk_seams') {
      return {
        ...lequeCadConfig,
        artworkOpacity: 0,
        artSeamEnabled: true,
        artSeamOnVectorPaths: true,
        artSeamSide: safeSide,
      };
    }
    return {
      ...lequeCadConfig,
      artworkOpacity: 1,
      artSeamEnabled: fanPrintIncludeDrawingSeams,
      artSeamOnVectorPaths: fanPrintIncludeDrawingSeams,
      artSeamSide: safeSide,
      curves: fanPrintIncludeDrawingSeams ? lequeCadConfig.curves : [],
    };
  }, [lequeCadConfig, fanPrintArtStyle, fanPrintIncludeDrawingSeams]);

  // Automatically convert detected artwork contours into editable AutoCAD curves (`fromAuto: true`)
  // and keep them 100% in sync whenever the image, scale, offset, cones, or vectorization settings change!
  useEffect(() => {
    if (!isLeque) return;
    if (!lequeCadConfig.artSeamEnabled || !lequeCadConfig.artSeamOnVectorPaths) return;
    if (!fanArtwork || !fanArtworkSrc || fanArtworkVectorPaths.length === 0) return;

    const sig = [
      fanArtworkSrc.length,
      fanArtworkSrc.slice(-24),
      fanArtworkVectorPaths.length,
      fanArtworkFitMode,
      fanArtworkGores,
      fanArtworkScaleX,
      fanArtworkScaleY,
      fanArtworkOffsetX,
      fanArtworkOffsetY,
      fanArtworkRepeat ? 1 : 0,
      fanRepeatPattern,
      coneCount,
      coneHeights.join(','),
      fanType,
      partsPerCone,
      fanShowOnlyArtworkGores ? 1 : 0,
      lequeCadConfig.coneSeamEnabled ? lequeCadConfig.coneSeamCm : 0,
      lequeCadConfig.coneSeamSide,
      lequeCadConfig.goreSeamEnabled ? lequeCadConfig.goreSeamCm : 0,
      lequeCadConfig.goreSeamSide,
      readyAlignActive ? JSON.stringify(fanReadyWarps) : '',
    ].join('|');

    if (lastAutoImportSigRef.current === sig) return;
    lastAutoImportSigRef.current = sig;

    const imported = importVectorPathsAsCadCurves(lequeLayout, geom, fanArtwork, false, lequeCadConfig);
    setLequeCadConfig((prev) => {
      const manualOnly = prev.curves.filter((c) => !c.fromAuto);
      return { ...prev, curves: [...manualOnly, ...imported] };
    });
  }, [
    isLeque,
    lequeCadConfig.artSeamEnabled,
    lequeCadConfig.artSeamOnVectorPaths,
    lequeCadConfig.coneSeamEnabled,
    lequeCadConfig.coneSeamCm,
    lequeCadConfig.coneSeamSide,
    lequeCadConfig.goreSeamEnabled,
    lequeCadConfig.goreSeamCm,
    lequeCadConfig.goreSeamSide,
    fanArtwork,
    fanArtworkSrc,
    fanArtworkVectorPaths,
    fanArtworkFitMode,
    fanArtworkGores,
    fanArtworkScaleX,
    fanArtworkScaleY,
    fanArtworkOffsetX,
    fanArtworkOffsetY,
    fanArtworkRepeat,
    fanRepeatPattern,
    lequeLayout,
    geom,
    coneCount,
    coneHeights,
    fanType,
    partsPerCone,
    fanShowOnlyArtworkGores,
    readyAlignActive,
    fanReadyWarps,
  ]);

  const balloonRepeatOptions = useMemo(() => {
    const g = Math.max(4, geom.gomos);
    const divs: number[] = [];
    for (let r = 2; r <= Math.min(20, g); r++) {
      if (g % r === 0) divs.push(r);
    }
    if (divs.length >= 2) return divs.slice(0, 8);
    return [2, 4, 6, 8, 10].filter((r) => r <= g);
  }, [geom.gomos]);

  const fanPaperDims = useMemo(() => {
    if (fanPaper === 'custom') {
      return { w: Math.max(10, fanCustomW || 60), h: Math.max(10, fanCustomH || 90) };
    }
    const preset = FAN_PAPER_SIZES[fanPaper];
    return { w: preset.w, h: preset.h };
  }, [fanPaper, fanCustomW, fanCustomH]);

  const lequeSheetPlan = useMemo(
    () => planLequePrintSheet(lequeLayout, fanPaperDims.w, fanPaperDims.h, fanScalePct, fanGapCm),
    [lequeLayout, fanPaperDims, fanScalePct, fanGapCm]
  );

  const lequeReal1to1Plan = useMemo(
    () =>
      planLequeReal1to1Gores(
        geom,
        Math.max(rollWidthCm, minRollWidthCm),
        fanRealGapCm,
        fanArtwork && fanRealOnlyArtworkGores ? fanArtwork.goreSpan : null
      ),
    [geom, rollWidthCm, minRollWidthCm, fanRealGapCm, fanArtwork, fanRealOnlyArtworkGores]
  );

  const handleConeCountChange = (nextCount: number) => {
    const safe = Math.max(1, Math.min(20, Math.round(nextCount) || 1));
    setConeCount(safe);
    setConeHeights(createInitialConeHeights(geom.lengthCm, safe));
    setConeLocks(Array.from({ length: safe }, () => false));
  };

  const handleSaveMoldToGallery = async () => {
    if (!token) return;
    setSavingMold(true);
    setSaveNotice(null);
    try {
      const pontos = gomoGeometryToMoldPoints(geom);
      await api.createMold(
        {
          nome: projectName.trim() || initialConfig.mold.name,
          modelo: initialConfig.mold.category || 'Modelado',
          quantidade_gomos: Math.max(4, Math.round(gomos) || 40),
          bainha_cm: Math.max(0, Number(bainhaLateralCm) || 0),
          pontos,
          wizard_config: {
            taqSettings,
            coneHeights,
            printByModules,
            rollWidthCm: Math.max(rollWidthCm, minRollWidthCm),
            joinAllowanceCm,
            printMode: effectivePrintMode,
            thumb: {
              perimeter: initialConfig.mold.perimeter,
              heightAcum: initialConfig.mold.heightAcum,
            },
            summary: {
              totalTacosPerGomo: taq.totalTacosPerGomo,
              totalTacosAllGomos: taq.totalTacosAllGomos,
              rowsCount: taq.rows.length,
              effectiveMouthCols: taq.effectiveMouthCols,
              effectiveBellyCols: taq.effectiveBellyCols,
              effectiveTipCols: taq.effectiveTipCols,
              larguraMaxGomoCm: Number(geom.dimensions.larguraMaxGomoCm.toFixed(2)),
              alturaCheioCm: Number(geom.dimensions.alturaCheioCm.toFixed(1)),
              diametroBocaCm: Number(geom.dimensions.diametroBocaCm.toFixed(1)),
              totalLengthCm: Number(plotLayout.totalLengthCm.toFixed(1)),
              piecesCount: plotLayout.placed.length,
            },
          },
        },
        token
      );
      setSaveNotice('Molde salvo na sua Galeria de Moldes!');
      onSavedToGallery?.();
    } catch (err) {
      setSaveNotice(err instanceof ApiError ? err.message : 'Erro ao salvar molde.');
    } finally {
      setSavingMold(false);
    }
  };

  const handleDownloadTableCsv = () => {
    let csv = '\ufeffPonto;Altura incremental (cm);Altura acumulada (cm);Largura/2 (cm)\n';
    geom.stations.forEach((s) => {
      csv += `${s.index};${s.dL.toFixed(2)};${s.y.toFixed(2)};${s.halfWithSeamCm.toFixed(2)}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const csvFilename = `${(projectName || 'molde').toLowerCase().replace(/\s+/g, '-')}-tabela.csv`;
    a.download = csvFilename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    trackUsageDownload('molde', csvFilename);
  };

  // =========================================================================
  // STEP 5: THREE.JS 3D CONFERÊNCIA RENDERER
  // =========================================================================
  useEffect(() => {
    if (step !== 'preview3d') return;
    const container = host3dRef.current;
    if (!container) return;

    const style = STYLES_3D.find((s) => s.id === style3dId) ?? STYLES_3D[0];
    const width = Math.max(200, container.clientWidth);
    const height = Math.max(260, container.clientHeight);
    const aspect = width / height;

    const scene = new THREE.Scene();
    const orthoHalfH = 0.66;
    const camera: THREE.PerspectiveCamera | THREE.OrthographicCamera =
      camera3dMode === 'orthographic'
        ? new THREE.OrthographicCamera(
            -orthoHalfH * aspect,
            orthoHalfH * aspect,
            orthoHalfH,
            -orthoHalfH,
            0.05,
            50
          )
        : new THREE.PerspectiveCamera(34, aspect, 0.05, 50);
    camera.position.set(0, 0.12, 1.9);
    camera3dRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting
    const hasArtTexture = Boolean(isLeque && fanArtwork);
    scene.add(new THREE.AmbientLight(0xffffff, hasArtTexture ? 0.92 : 0.72));
    const key = new THREE.DirectionalLight(0xffffff, hasArtTexture ? 0.85 : 1.15);
    key.position.set(2.5, 3, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(hasArtTexture ? 0xffffff : 0x7dd3fc, hasArtTexture ? 0.45 : 0.55);
    rim.position.set(-2.5, 1.5, -2.5);
    scene.add(rim);

    // Normalize 3D balloon to unit height (-0.5..+0.5)
    const maxZ = Math.max(1, geom.dimensions.alturaCheioCm);
    const lathePts = geom.stations.map(
      (s) => new THREE.Vector2(s.radiusCm / maxZ, s.zCm / maxZ - 0.5)
    );
    if (lathePts.length > 1) {
      lathePts[lathePts.length - 1].x = 0;
    }

    const gomoCount = Math.max(4, Math.min(120, geom.gomos));
    const latheSegs = Math.max(96, gomoCount * 2);
    const latheGeom = new THREE.LatheGeometry(lathePts, latheSegs);
    const mat = new THREE.MeshStandardMaterial({
      color: hasArtTexture ? '#ffffff' : style.color,
      roughness: hasArtTexture ? 0.65 : 0.55,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    scene.add(new THREE.Mesh(latheGeom, mat));

    let cancelled = false;
    let artworkTexture: THREE.CanvasTexture | null = null;
    if (isLeque && fanArtwork) {
      void buildLeque3DTextureCanvas(geom, fanArtwork, '#ffffff', 2048, 1024).then((texCanvas) => {
        if (cancelled || !texCanvas) return;
        const tex = new THREE.CanvasTexture(texCanvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        tex.needsUpdate = true;
        artworkTexture = tex;
        mat.map = tex;
        mat.color.set('#ffffff');
        mat.needsUpdate = true;
      });
    }

    // Helper: map (angle theta, gomo arc-length y) -> 3D point on inflated balloon surface
    const eps = 1.003;
    const to3D = (theta: number, yPos: number, rMult = eps): [number, number, number] => {
      const r = (geom.radiusAtY(yPos) / maxZ) * rMult;
      const z = geom.zAtY(yPos) / maxZ - 0.5;
      return [r * Math.cos(theta), z, r * Math.sin(theta)];
    };

    const gridPos: number[] = [];
    if (show3dTacoGrid || show3dGores) {
      // Meridian gomo seams
      for (let g = 0; g < gomoCount; g++) {
        const th = (g / gomoCount) * Math.PI * 2;
        const c = Math.cos(th);
        const s = Math.sin(th);
        for (let i = 0; i < lathePts.length - 1; i++) {
          gridPos.push(
            lathePts[i].x * eps * c,
            lathePts[i].y,
            lathePts[i].x * eps * s,
            lathePts[i + 1].x * eps * c,
            lathePts[i + 1].y,
            lathePts[i + 1].x * eps * s
          );
        }
      }
    }

    if (show3dTacoGrid && !taqSettings.smooth) {
      // Horizontal taco rows + vertical taco sub-columns inside EVERY gomo + geometric patterns!
      const ringSegs = Math.max(64, gomoCount * 2);
      const rowStep = Math.max(1, Math.ceil(taq.rows.length / 160));
      for (let rIdx = 0; rIdx < taq.rows.length; rIdx += rowStep) {
        const r = taq.rows[rIdx];
        const nextR = taq.rows[Math.min(taq.rows.length - 1, rIdx + rowStep - 1)];
        const ra = r.a;
        const rb = nextR.b;

        // Horizontal ring at rb
        const rNormB = (geom.radiusAtY(rb) / maxZ) * eps;
        const zNormB = geom.zAtY(rb) / maxZ - 0.5;
        for (let s = 0; s < ringSegs; s++) {
          const t0 = (s / ringSegs) * Math.PI * 2;
          const t1 = ((s + 1) / ringSegs) * Math.PI * 2;
          gridPos.push(
            rNormB * Math.cos(t0),
            zNormB,
            rNormB * Math.sin(t0),
            rNormB * Math.cos(t1),
            zNormB,
            rNormB * Math.sin(t1)
          );
        }

        // Vertical taco column dividers inside every gomo
        if (r.cols > 1) {
          const rNormA = (geom.radiusAtY(ra) / maxZ) * eps;
          const zNormA = geom.zAtY(ra) / maxZ - 0.5;
          for (let g = 0; g < gomoCount; g++) {
            for (let col = 1; col < r.cols; col++) {
              const th = ((g + col / r.cols) / gomoCount) * Math.PI * 2;
              const cosT = Math.cos(th);
              const sinT = Math.sin(th);
              gridPos.push(
                rNormA * cosT,
                zNormA,
                rNormA * sinT,
                rNormB * cosT,
                zNormB,
                rNormB * sinT
              );
            }
          }
        }

        // Geometric patterns (Diagonal, X, Losango, Zigue-zague, Estrela, Pirâmide) wrapped in 3D!
        if (taq.triangular) {
          for (let g = 0; g < gomoCount; g++) {
            for (let col = 0; col < r.cols; col++) {
              const th0 = ((g + col / r.cols) / gomoCount) * Math.PI * 2;
              const th1 = ((g + (col + 1) / r.cols) / gomoCount) * Math.PI * 2;
              const bl: [number, number] = [th0, ra];
              const br: [number, number] = [th1, ra];
              const tr: [number, number] = [th1, rb];
              const tl: [number, number] = [th0, rb];
              const segs = buildCellPatternSegments(
                taq.trianglePattern,
                bl,
                br,
                tr,
                tl,
                rIdx,
                col,
                taq.patternOptions
              );
              for (const seg of segs) {
                const p0 = to3D(seg.x0, seg.y0);
                const p1 = to3D(seg.x1, seg.y1);
                gridPos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
              }
            }
          }
        }
      }
    }

    const gridGeom = new THREE.BufferGeometry();
    gridGeom.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: hasArtTexture ? '#0ea5e9' : style.grid,
      transparent: true,
      opacity: hasArtTexture ? 0.42 : 0.55,
    });
    scene.add(new THREE.LineSegments(gridGeom, gridMat));

    // Cone / module cut rings (crisp smooth rings around the balloon)
    const cutPos: number[] = [];
    if (show3dCones) {
      const cutEps = 1.007;
      const cutRingSegs = Math.max(72, gomoCount * 2);
      for (let cIdx = 1; cIdx < activeCuts.length - 1; cIdx++) {
        const cy = activeCuts[cIdx];
        const rNorm = (geom.radiusAtY(cy) / maxZ) * cutEps;
        const zNorm = geom.zAtY(cy) / maxZ - 0.5;
        for (let s = 0; s < cutRingSegs; s++) {
          const t0 = (s / cutRingSegs) * Math.PI * 2;
          const t1 = ((s + 1) / cutRingSegs) * Math.PI * 2;
          cutPos.push(
            rNorm * Math.cos(t0),
            zNorm,
            rNorm * Math.sin(t0),
            rNorm * Math.cos(t1),
            zNorm,
            rNorm * Math.sin(t1)
          );
        }
      }
    }
    const cutGeom = new THREE.BufferGeometry();
    cutGeom.setAttribute('position', new THREE.Float32BufferAttribute(cutPos, 3));
    const cutMat = new THREE.LineBasicMaterial({ color: style.cut });
    scene.add(new THREE.LineSegments(cutGeom, cutMat));

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.8;
    controls.maxDistance = 6;
    controls.autoRotate = spin3d;
    controls.autoRotateSpeed = 1.35;
    controls3dRef.current = controls;

    let frameId = 0;
    const loop = () => {
      frameId = window.requestAnimationFrame(loop);
      controls.update();
      if (camera instanceof THREE.OrthographicCamera) {
        setZoom3dPct(Math.round(camera.zoom * 100));
      } else {
        const dist = camera.position.distanceTo(controls.target);
        setZoom3dPct(Math.round((2.25 / Math.max(0.4, dist)) * 100));
      }
      renderer.render(scene, camera);
    };
    loop();

    const ro = new ResizeObserver(() => {
      const w = Math.max(200, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      const a = w / h;
      if (camera instanceof THREE.OrthographicCamera) {
        camera.left = -orthoHalfH * a;
        camera.right = orthoHalfH * a;
        camera.top = orthoHalfH;
        camera.bottom = -orthoHalfH;
      } else {
        camera.aspect = a;
      }
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
      ro.disconnect();
      controls.dispose();
      latheGeom.dispose();
      mat.dispose();
      artworkTexture?.dispose();
      gridGeom.dispose();
      gridMat.dispose();
      cutGeom.dispose();
      cutMat.dispose();
      renderer.dispose();
    };
  }, [
    step,
    style3dId,
    show3dTacoGrid,
    show3dGores,
    show3dCones,
    spin3d,
    camera3dMode,
    isLeque,
    fanArtwork,
    taqSettings.smooth,
    geom,
    taq.rows,
    activeCuts,
  ]);

  const adjust3dZoom = (factor: number) => {
    const cam = camera3dRef.current;
    const ctrl = controls3dRef.current;
    if (!cam || !ctrl) return;
    if (cam instanceof THREE.OrthographicCamera) {
      cam.zoom = Math.max(0.4, Math.min(4.5, cam.zoom / factor));
      cam.updateProjectionMatrix();
      ctrl.update();
      return;
    }
    const dir = cam.position.clone().sub(ctrl.target);
    dir.multiplyScalar(factor);
    if (dir.length() >= 0.8 && dir.length() <= 6) {
      cam.position.copy(ctrl.target).add(dir);
      ctrl.update();
    }
  };

  const reset3dView = () => {
    const cam = camera3dRef.current;
    const ctrl = controls3dRef.current;
    if (!cam || !ctrl) return;
    cam.position.set(0, 0.15, 2.25);
    if (cam instanceof THREE.OrthographicCamera) {
      cam.zoom = 1;
      cam.updateProjectionMatrix();
    }
    ctrl.target.set(0, 0, 0);
    ctrl.update();
  };

  const currentStepMeta = activeSteps.find((s) => s.id === step) ?? activeSteps[0];
  const stepIndex = activeSteps.findIndex((s) => s.id === step);

  const goPrevStep = () => {
    if (stepIndex > 0) setStep(activeSteps[stepIndex - 1].id);
    else onExit();
  };

  // =========================================================================
  // SVG PATH HELPERS FOR STEPS 2, 3, 4, 6
  // =========================================================================
  const gomoSvgPath = useMemo(() => {
    const pts = geom.stations;
    if (pts.length < 2) return '';
    const left = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${(-p.halfWithSeamCm).toFixed(2)},${(-p.y).toFixed(2)}`).join(' ');
    const right = pts
      .slice()
      .reverse()
      .map((p) => `L${p.halfWithSeamCm.toFixed(2)},${(-p.y).toFixed(2)}`)
      .join(' ');
    return `${left} ${right} Z`;
  }, [geom.stations]);

  const silhouetteSvgPath = useMemo(() => {
    const pts = geom.stations;
    if (pts.length < 2) return '';
    const left = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${(-p.radiusCm).toFixed(2)},${(-p.zCm).toFixed(2)}`).join(' ');
    const right = pts
      .slice()
      .reverse()
      .map((p) => `L${p.radiusCm.toFixed(2)},${(-p.zCm).toFixed(2)}`)
      .join(' ');
    return `${left} ${right} Z`;
  }, [geom.stations]);

  return (
    <div className={`gomo-wiz ${isLeque ? 'gomo-wiz-leque' : ''}`}>
      {/* Top Step Navigation Bar */}
      <div className="gomo-wiz-steps" role="tablist">
        {activeSteps.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`gomo-wiz-step-btn ${step === s.id ? 'active' : ''}`}
            onClick={() => setStep(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Sub-bar hint */}
      <div className="gomo-wiz-subbar">
        <span>{currentStepMeta.hint}</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {saveNotice && <span style={{ color: '#4ade80', fontWeight: 600 }}>{saveNotice}</span>}
          <button
            type="button"
            className="gomo-wiz-btn"
            style={{ padding: '4px 10px', fontSize: '0.76rem' }}
            onClick={onExit}
          >
            ← Voltar ao catálogo
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="gomo-wiz-body">
        {/* LEFT SIDEBAR */}
        <aside className="gomo-wiz-sidebar">
          <div className="gomo-wiz-side-head">
            <button
              type="button"
              className="gomo-wiz-icon-btn"
              onClick={goPrevStep}
              title={stepIndex > 0 ? 'Etapa anterior' : 'Voltar ao catálogo'}
            >
              <ArrowLeft size={16} />
            </button>
            <h3>{currentStepMeta.label.replace(/^\d+\s*[-·]\s*/, '')}</h3>
            <span style={{ width: 34 }} />
          </div>

          {/* STEP 1 SIDEBAR: MEDIDAS */}
          {step === 'measures' && (
            <>
              <div className="gomo-wiz-desc">
                {geom.stations.length} pontos geométricos · Molde <strong>{initialConfig.mold.name}</strong>. Informe o comprimento real do gomo, gomos e bainha desejados.
              </div>

              <div className="gomo-wiz-field">
                <label>Nome do projeto</label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />
              </div>

              <div className="gomo-wiz-two">
                <div className="gomo-wiz-field">
                  <label>Gomos</label>
                  <NumericInput
                    min={4}
                    max={200}
                    integer
                    value={gomos}
                    onChange={setGomos}
                  />
                </div>
                <div className="gomo-wiz-field">
                  <label>Bainha lateral (cm)</label>
                  <NumericInput
                    min={0}
                    max={20}
                    value={bainhaLateralCm}
                    onChange={setBainhaLateralCm}
                  />
                </div>
              </div>

              <div className="gomo-wiz-field">
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Comprimento real desejado (cm)</span>
                  <strong style={{ color: '#38bdf8', fontSize: '0.78rem' }}>
                    = {fmt(comprimentoRealCm / 100, 2)} m
                  </strong>
                </label>
                <NumericInput
                  min={10}
                  max={20000}
                  value={comprimentoRealCm}
                  onChange={setComprimentoRealCm}
                />
                {comprimentoRealCm < 50 && (
                  <div
                    style={{
                      marginTop: 6,
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: 'rgba(245, 158, 11, 0.14)',
                      border: '1px solid rgba(245, 158, 11, 0.45)',
                      color: '#fcd34d',
                      fontSize: '0.74rem',
                      lineHeight: 1.4,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <span>
                      Atenção: esta medida é em <strong>centímetros (cm)</strong>. Com{' '}
                      <strong>{comprimentoRealCm} cm</strong> o balão terá apenas{' '}
                      <strong>{fmt(comprimentoRealCm / 100, 2)} m</strong> e a bainha lateral de{' '}
                      {fmt(bainhaLateralCm, 1)} cm ficará proporcionalmente larga no PDF.
                    </span>
                    <button
                      type="button"
                      className="gomo-wiz-btn amber"
                      style={{ padding: '5px 8px', fontSize: '0.74rem' }}
                      onClick={() => setComprimentoRealCm(Math.round(comprimentoRealCm * 100))}
                    >
                      Quis dizer {comprimentoRealCm} metros? Usar {Math.round(comprimentoRealCm * 100)} cm
                    </button>
                  </div>
                )}
              </div>

              <div className="gomo-wiz-card">
                <div className="gomo-wiz-card-title">Dimensões previstas</div>
                <div className="gomo-wiz-metric highlight">
                  <span>Largura máx. do gomo</span>
                  <strong>{fmt(geom.dimensions.larguraMaxGomoCm)} cm</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Altura cheio</span>
                  <strong>{fmt(geom.dimensions.alturaCheioCm)} cm</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Largura cheio</span>
                  <strong>{fmt(geom.dimensions.larguraCheioCm)} cm</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Diâmetro da boca</span>
                  <strong>{fmt(geom.dimensions.diametroBocaCm)} cm</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Compr. do arame da boca</span>
                  <strong>{fmt(geom.dimensions.arameBocaCm)} cm</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Superfície</span>
                  <strong>{fmt(geom.dimensions.superficieM2)} m²</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Volume</span>
                  <strong>{fmt(geom.dimensions.volumeM3)} m³</strong>
                </div>
                <small style={{ color: '#64748b', fontSize: '0.71rem', marginTop: 4 }}>
                  Gomo com bainha lateral. Medidas do molde montado sem bainha; superfície lateral sem fechamento da boca.
                </small>
              </div>

              <button
                type="button"
                className="gomo-wiz-btn primary"
                onClick={() => setConfirmMeasuresOpen(true)}
              >
                {isLeque ? 'Gerar leque →' : 'Gerar gomo →'}
              </button>

              <div className="gomo-wiz-two">
                <button type="button" className="gomo-wiz-btn" onClick={handleDownloadTableCsv}>
                  <Download size={14} />
                  CSV
                </button>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  disabled={savingMold}
                  onClick={() => void handleSaveMoldToGallery()}
                >
                  {savingMold ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                  Salvar molde
                </button>
              </div>
            </>
          )}

          {/* STEP 2 SIDEBAR: CONFERÊNCIA */}
          {step === 'conference' && (
            <>
              <div className="gomo-wiz-desc">
                Confira o contorno do gomo real e a silhueta inflada antes de continuar para o taqueamento.
              </div>

              <div className="gomo-wiz-card">
                <div className="gomo-wiz-card-title">Diagnóstico geométrico</div>
                <label className="gomo-wiz-check">
                  <input
                    type="checkbox"
                    checked={showDiagWarnings}
                    onChange={(e) => setShowDiagWarnings(e.target.checked)}
                  />
                  Mostrar avisos na visualização
                </label>

                {diagnostic.ok ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#4ade80', fontSize: '0.82rem', marginTop: 4 }}>
                    <CheckCircle2 size={15} />
                    Nenhuma irregularidade local sinalizada.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                    {diagnostic.warnings.map((w, idx) => (
                      <div key={idx} style={{ color: '#f87171', fontSize: '0.78rem' }}>
                        • {w.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="gomo-wiz-btn primary"
                onClick={() => setStep('tacos')}
              >
                Continuar →
              </button>
            </>
          )}

          {/* STEP 3 SIDEBAR: TAQUEAMENTO */}
          {step === 'tacos' && (
            <>
              <div className="gomo-wiz-card">
                <label className="gomo-wiz-check">
                  <input
                    type="checkbox"
                    checked={taqSettings.smooth}
                    onChange={(e) =>
                      setTaqSettings((prev) => ({ ...prev, smooth: e.target.checked }))
                    }
                  />
                  <strong>Molde liso</strong> (sem taqueamento)
                </label>
              </div>

              {!taqSettings.smooth && (
                <>
                  <div>
                    <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginBottom: 6, fontWeight: 600 }}>
                      Distribuição
                    </div>
                    <div className="gomo-wiz-methods">
                      {(
                        [
                          ['progressive', 'Progressivo'],
                          ['variable', 'Variável'],
                          ['triangular', 'Geométricos'],
                          ['free', 'Livre'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          className={`gomo-wiz-method-btn ${!iaCarlaActive && taqSettings.method === id ? 'active' : ''}`}
                          onClick={() => {
                            setIaCarlaActive(false);
                            setTaqSettings((prev) => ({ ...prev, method: id }));
                            if (id === 'free') setEditingModules(false);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`gomo-wiz-method-btn ${iaCarlaActive ? 'active' : ''}`}
                        style={{ gridColumn: '1 / -1' }}
                        onClick={() => {
                          setIaCarlaActive(true);
                          if (carlaDisponivel) {
                            setTaqSettings((prev) => ({ ...prev, method: 'free' }));
                            setEditingModules(false);
                          }
                        }}
                      >
                        🤖 Assistente IA (Carla)
                      </button>
                    </div>
                  </div>

                  <div className="gomo-wiz-desc">
                    {iaCarlaActive
                      ? 'Converse passo a passo com a Carla informando tacos por gomo, subindo e altura dos tacos — ela monta o molde na hora para você conferir em tempo real.'
                      : METHOD_DESCRIPTIONS[taqSettings.method]}
                  </div>

                  {iaCarlaActive && (
                    carlaDisponivel ? (
                      <WizardCarlaAssistant
                        moldName={projectName}
                        targetLengthCm={geom.lengthCm}
                        gomos={geom.gomos}
                        onApplyModules={(modules) =>
                          setTaqSettings((prev) => ({
                            ...prev,
                            method: 'free',
                            freeModules: modules,
                          }))
                        }
                      />
                    ) : (
                      <div className="gomo-wiz-card" style={{ borderColor: 'rgba(245, 158, 11, 0.4)', background: 'rgba(245, 158, 11, 0.08)', fontSize: '0.76rem', color: '#fde68a', lineHeight: 1.4 }}>
                        A <strong>Assistente IA Carla</strong> está disponível apenas quando habilitada no plano contratado. Você pode continuar normalmente usando os métodos Progressivo, Variável, Geométricos ou Livre!
                      </div>
                    )
                  )}

                  {!iaCarlaActive && (
                    <div className="gomo-wiz-field">
                      <label>Bainha dos tacos (cm)</label>
                      <NumericInput
                        min={0}
                        max={5}
                        value={taqSettings.bainhaTacoCm}
                        onChange={(n) => setTaqSettings((p) => ({ ...p, bainhaTacoCm: n }))}
                      />
                    </div>
                  )}

                  {!iaCarlaActive && taqSettings.method !== 'free' && (
                    <div className="gomo-wiz-field">
                      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span>Tacos subindo (fileiras)</span>
                        <span style={{ color: '#94a3b8', fontSize: '0.72rem' }}>
                          {taq.rows.length > 0
                            ? `~${fmt(Math.max(1, geom.lengthCm - taq.tipBlankCm) / taq.rows.length, 1)} cm/taco`
                            : 'Auto'}
                        </span>
                      </label>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                          type="number"
                          min={1}
                          max={2000}
                          placeholder={`Auto (${taq.rows.length})`}
                          value={taqSettings.rowsCountOverride ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              setTaqSettings((p) => ({ ...p, rowsCountOverride: null }));
                              return;
                            }
                            const parsed = Math.max(1, Math.min(2000, Math.round(Number(raw))));
                            if (Number.isFinite(parsed)) {
                              setTaqSettings((p) => ({ ...p, rowsCountOverride: parsed }));
                            }
                          }}
                          style={{ flex: 1 }}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <button
                            type="button"
                            title="Aumentar tacos subindo"
                            onClick={() =>
                              setTaqSettings((p) => ({
                                ...p,
                                rowsCountOverride: Math.min(2000, (p.rowsCountOverride ?? taq.rows.length) + 1),
                              }))
                            }
                            style={{
                              padding: '1px 7px',
                              fontSize: '0.62rem',
                              lineHeight: 1.2,
                              background: '#1e293b',
                              border: '1px solid #334155',
                              borderRadius: 4,
                              color: '#e2e8f0',
                              cursor: 'pointer',
                            }}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            title="Diminuir tacos subindo"
                            onClick={() =>
                              setTaqSettings((p) => ({
                                ...p,
                                rowsCountOverride: Math.max(1, (p.rowsCountOverride ?? taq.rows.length) - 1),
                              }))
                            }
                            style={{
                              padding: '1px 7px',
                              fontSize: '0.62rem',
                              lineHeight: 1.2,
                              background: '#1e293b',
                              border: '1px solid #334155',
                              borderRadius: 4,
                              color: '#e2e8f0',
                              cursor: 'pointer',
                            }}
                          >
                            ▼
                          </button>
                        </div>
                        {taqSettings.rowsCountOverride != null && (
                          <button
                            type="button"
                            title="Voltar para cálculo automático"
                            onClick={() => setTaqSettings((p) => ({ ...p, rowsCountOverride: null }))}
                            style={{
                              padding: '6px 8px',
                              fontSize: '0.72rem',
                              background: '#1e293b',
                              border: '1px solid #334155',
                              borderRadius: 6,
                              color: '#94a3b8',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            Auto
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {taqSettings.method === 'progressive' && (
                    <>
                      <div className="gomo-wiz-two">
                        <div className="gomo-wiz-field">
                          <label>Altura dos tacos (cm)</label>
                          <NumericInput
                            min={0.5}
                            max={100}
                            value={taqSettings.tacoHeightCm}
                            onChange={(n) =>
                              setTaqSettings((p) => ({ ...p, tacoHeightCm: n, rowsCountOverride: null }))
                            }
                          />
                        </div>
                        <div className="gomo-wiz-field">
                          <label>Módulos</label>
                          <select
                            value={taqSettings.useModules ? 'yes' : 'no'}
                            onChange={(e) =>
                              setTaqSettings((p) => ({
                                ...p,
                                useModules: e.target.value === 'yes',
                              }))
                            }
                          >
                            <option value="yes">Com módulos</option>
                            <option value="no">Sem módulos</option>
                          </select>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                        <div className="gomo-wiz-field">
                          <label>Tacos boca</label>
                          <input
                            type="number"
                            min={1}
                            max={40}
                            placeholder="Auto"
                            value={taqSettings.mouthColsOverride ?? ''}
                            onChange={(e) =>
                              setTaqSettings((p) => ({
                                ...p,
                                mouthColsOverride: e.target.value ? Number(e.target.value) : null,
                              }))
                            }
                          />
                        </div>
                        <div className="gomo-wiz-field">
                          <label>Tacos batata</label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            placeholder="Auto"
                            value={taqSettings.bellyColsOverride ?? ''}
                            onChange={(e) =>
                              setTaqSettings((p) => ({
                                ...p,
                                bellyColsOverride: e.target.value ? Number(e.target.value) : null,
                              }))
                            }
                          />
                        </div>
                        <div className="gomo-wiz-field">
                          <label>Tacos bico</label>
                          <input
                            type="number"
                            min={1}
                            max={40}
                            placeholder="Auto"
                            value={taqSettings.tipColsOverride ?? ''}
                            onChange={(e) =>
                              setTaqSettings((p) => ({
                                ...p,
                                tipColsOverride: e.target.value ? Number(e.target.value) : null,
                              }))
                            }
                          />
                        </div>
                      </div>

                      {taqSettings.useModules && (
                        <>
                          <div className="gomo-wiz-field">
                            <label>Altura do módulo (cm)</label>
                            <NumericInput
                              min={5}
                              max={500}
                              value={taqSettings.moduleHeightCm}
                              onChange={(n) => setTaqSettings((p) => ({ ...p, moduleHeightCm: n }))}
                            />
                          </div>
                          <button
                            type="button"
                            className={`gomo-wiz-btn ${editingModules ? 'amber' : ''}`}
                            onClick={() => setEditingModules((v) => !v)}
                          >
                            {editingModules ? 'Concluir edição dos módulos' : 'Editar módulos'}
                          </button>
                        </>
                      )}
                    </>
                  )}

                  {(taqSettings.method === 'variable' || taqSettings.method === 'triangular') && (
                    <>
                      <div className="gomo-wiz-two">
                        <div className="gomo-wiz-field">
                          <label>Módulos</label>
                          <select
                            value={taqSettings.useModules ? 'yes' : 'no'}
                            onChange={(e) =>
                              setTaqSettings((p) => ({
                                ...p,
                                useModules: e.target.value === 'yes',
                              }))
                            }
                          >
                            <option value="yes">Com módulos</option>
                            <option value="no">Sem módulos</option>
                          </select>
                        </div>
                        {taqSettings.useModules && (
                          <div className="gomo-wiz-field">
                            <label>Altura do módulo (cm)</label>
                            <NumericInput
                              min={5}
                              max={500}
                              value={taqSettings.moduleHeightCm}
                              onChange={(n) => setTaqSettings((p) => ({ ...p, moduleHeightCm: n }))}
                            />
                          </div>
                        )}
                      </div>

                      <div className="gomo-wiz-card">
                        <div className="gomo-wiz-field">
                          <label>Tacos na boca: {taqSettings.regionMouth}</label>
                          <input
                            type="range"
                            min={1}
                            max={40}
                            value={taqSettings.regionMouth}
                            onChange={(e) =>
                              setTaqSettings((p) => ({ ...p, regionMouth: Number(e.target.value) }))
                            }
                          />
                        </div>
                        <div className="gomo-wiz-field">
                          <label>Máximo no meio: {taqSettings.regionMiddle}</label>
                          <input
                            type="range"
                            min={1}
                            max={40}
                            value={taqSettings.regionMiddle}
                            onChange={(e) =>
                              setTaqSettings((p) => ({ ...p, regionMiddle: Number(e.target.value) }))
                            }
                          />
                        </div>
                        <div className="gomo-wiz-field">
                          <label>Mínimo no bico: {taqSettings.regionTip}</label>
                          <input
                            type="range"
                            min={1}
                            max={40}
                            value={taqSettings.regionTip}
                            onChange={(e) =>
                              setTaqSettings((p) => ({ ...p, regionTip: Number(e.target.value) }))
                            }
                          />
                        </div>
                        {taqSettings.method === 'triangular' && (
                          <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <label style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', margin: 0 }}>
                              Formas geométricas (retas, curvas e desenho livre)
                            </label>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 5 }}>
                              {TACO_PATTERN_CATALOG.filter((p) => p.id !== 'custom').map((pat) => (
                                <button
                                  key={pat.id}
                                  type="button"
                                  title={pat.desc}
                                  className={`gomo-wiz-method-btn ${taqSettings.trianglePattern === pat.id ? 'active' : ''}`}
                                  onClick={() =>
                                    setTaqSettings((p) => ({
                                      ...p,
                                      trianglePattern: pat.id,
                                      triangleCross: pat.id === 'x' || pat.id === 'star',
                                    }))
                                  }
                                >
                                  {pat.label}
                                </button>
                              ))}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                              <button
                                type="button"
                                className="gomo-wiz-btn"
                                style={{ padding: '6px 4px', fontSize: '0.72rem' }}
                                title="Girar desenho 90°"
                                onClick={() =>
                                  setTaqSettings((p) => ({
                                    ...p,
                                    patternRotation: (((p.patternRotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
                                  }))
                                }
                              >
                                ↻ Girar ({taqSettings.patternRotation ?? 0}°)
                              </button>
                              <button
                                type="button"
                                className={`gomo-wiz-btn ${taqSettings.patternMirrorX ? 'amber' : ''}`}
                                style={{ padding: '6px 4px', fontSize: '0.72rem' }}
                                title="Espelhar horizontal"
                                onClick={() =>
                                  setTaqSettings((p) => ({ ...p, patternMirrorX: !p.patternMirrorX }))
                                }
                              >
                                ↔ Inverter
                              </button>
                              <button
                                type="button"
                                className={`gomo-wiz-btn ${taqSettings.patternMirrorY ? 'amber' : ''}`}
                                style={{ padding: '6px 4px', fontSize: '0.72rem' }}
                                title="Espelhar vertical"
                                onClick={() =>
                                  setTaqSettings((p) => ({ ...p, patternMirrorY: !p.patternMirrorY }))
                                }
                              >
                                ↕ Inverter
                              </button>
                            </div>

                            <button
                              type="button"
                              className={`gomo-wiz-btn ${taqSettings.trianglePattern === 'custom' ? 'primary' : 'amber'}`}
                              onClick={() => {
                                setTaqSettings((p) => {
                                  const existing = p.customPatternSegments;
                                  const seeded =
                                    p.trianglePattern === 'custom' && existing && existing.length > 0
                                      ? existing
                                      : getPresetNormalizedSegments(p.trianglePattern, 0, 0);
                                  return {
                                    ...p,
                                    trianglePattern: 'custom',
                                    customPatternSegments: seeded,
                                  };
                                });
                                setPatternEditorOpen(true);
                              }}
                            >
                              {taqSettings.trianglePattern === 'custom'
                                ? `Editar desenho geométrico (${taqSettings.customPatternSegments?.length ?? 0} traços)`
                                : 'Criar / Editar desenho geométrico'}
                            </button>
                          </div>
                        )}
                      </div>

                      {taqSettings.useModules && (
                        <button
                          type="button"
                          className={`gomo-wiz-btn ${editingModules ? 'amber' : ''}`}
                          onClick={() => setEditingModules((v) => !v)}
                        >
                          {editingModules ? 'Concluir edição dos módulos' : 'Editar módulos'}
                        </button>
                      )}
                    </>
                  )}

                  {!iaCarlaActive && taqSettings.method === 'free' && (
                    <div className="gomo-wiz-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="gomo-wiz-card-title">Módulos livres</span>
                        <button
                          type="button"
                          className="gomo-wiz-btn"
                          style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                          onClick={() =>
                            setTaqSettings((p) => ({
                              ...p,
                              freeModules: [
                                ...p.freeModules,
                                {
                                  id: `m${Date.now()}`,
                                  heightCm: 50,
                                  tacoHeightCm: 5,
                                  cols: p.freeModules[p.freeModules.length - 1]?.cols ?? 2,
                                },
                              ],
                            }))
                          }
                        >
                          <Plus size={13} /> Módulo
                        </button>
                      </div>

                      {taqSettings.freeModules.map((mod, idx) => (
                        <div
                          key={mod.id}
                          style={{
                            borderTop: '1px solid #222d3f',
                            paddingTop: 8,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem' }}>
                            <strong>Módulo {idx + 1}</strong>
                            {taqSettings.freeModules.length > 1 && (
                              <button
                                type="button"
                                style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer' }}
                                onClick={() =>
                                  setTaqSettings((p) => ({
                                    ...p,
                                    freeModules: p.freeModules.filter((m) => m.id !== mod.id),
                                  }))
                                }
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                            <div className="gomo-wiz-field">
                              <label>Alt. mód</label>
                              <input
                                type="number"
                                min={5}
                                value={mod.heightCm}
                                onChange={(e) =>
                                  setTaqSettings((p) => ({
                                    ...p,
                                    freeModules: p.freeModules.map((m) =>
                                      m.id === mod.id ? { ...m, heightCm: Number(e.target.value) || 50 } : m
                                    ),
                                  }))
                                }
                              />
                            </div>
                            <div className="gomo-wiz-field">
                              <label>Alt. taco</label>
                              <input
                                type="number"
                                min={1}
                                step={0.5}
                                value={mod.tacoHeightCm}
                                onChange={(e) =>
                                  setTaqSettings((p) => ({
                                    ...p,
                                    freeModules: p.freeModules.map((m) =>
                                      m.id === mod.id ? { ...m, tacoHeightCm: Number(e.target.value) || 5 } : m
                                    ),
                                  }))
                                }
                              />
                            </div>
                            <div className="gomo-wiz-field">
                              <label>Tacos</label>
                              <input
                                type="number"
                                min={1}
                                max={60}
                                value={mod.cols}
                                onChange={(e) =>
                                  setTaqSettings((p) => ({
                                    ...p,
                                    freeModules: p.freeModules.map((m) =>
                                      m.id === mod.id ? { ...m, cols: Math.max(1, Number(e.target.value) || 1) } : m
                                    ),
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        className="gomo-wiz-btn"
                        style={{ fontSize: '0.76rem', marginTop: 4 }}
                        onClick={() =>
                          setTaqSettings((p) => ({
                            ...p,
                            freeModules: [{ id: 'm1', heightCm: 50, tacoHeightCm: 5, cols: 2 }],
                          }))
                        }
                      >
                        Recomeçar pelo primeiro módulo
                      </button>
                    </div>
                  )}

                  {!iaCarlaActive && (
                    <div className="gomo-wiz-field">
                      <label>Área sem taqueamento no bico: {taqSettings.tipBlankCm} cm</label>
                      <input
                        type="range"
                        min={0}
                        max={Math.round(geom.lengthCm * 0.4)}
                        value={taqSettings.tipBlankCm}
                        onChange={(e) =>
                          setTaqSettings((p) => ({ ...p, tipBlankCm: Number(e.target.value) }))
                        }
                      />
                    </div>
                  )}

                  <div className="gomo-wiz-card">
                    <div className="gomo-wiz-metric">
                      <span>Boca / Batata / Bico</span>
                      <strong>
                        {taq.effectiveMouthCols} / {taq.effectiveBellyCols} / {taq.effectiveTipCols}
                      </strong>
                    </div>
                    <div className="gomo-wiz-metric">
                      <span>Fileiras</span>
                      <strong>{taq.rows.length}</strong>
                    </div>
                    <div className="gomo-wiz-metric">
                      <span>Tacos por gomo</span>
                      <strong>{taq.totalTacosPerGomo.toLocaleString('pt-BR')}</strong>
                    </div>
                    <div className="gomo-wiz-metric highlight">
                      <span>Total nos {geom.gomos} gomos</span>
                      <strong>{taq.totalTacosAllGomos.toLocaleString('pt-BR')}</strong>
                    </div>
                  </div>
                </>
              )}

              <button
                type="button"
                className="gomo-wiz-btn primary"
                onClick={() => setStep('cones')}
              >
                Continuar para cones →
              </button>
            </>
          )}

          {/* STEP 4 SIDEBAR: CONES */}
          {step === 'cones' && (
            <>
              {!printByModules && (
                <>
                  <div className="gomo-wiz-field">
                    <label>Quantidade de cones</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 4, marginBottom: 6 }}>
                      {[2, 3, 4, 5, 6].map((n) => {
                        const active = coneCount === n;
                        return (
                          <button
                            key={n}
                            type="button"
                            className={`gomo-wiz-method-btn ${active ? 'active' : ''}`}
                            style={{ padding: '6px 2px', fontSize: '0.75rem' }}
                            onClick={() => {
                              if (n === 5 && initialPiaoRecommendation.isPiao) {
                                const rec = detectRecommendedConeHeights(geom);
                                setConeCount(rec.heights.length);
                                setConeHeights(rec.heights);
                                setConeLocks(rec.heights.map(() => false));
                              } else {
                                handleConeCountChange(n);
                              }
                            }}
                          >
                            {n}
                          </button>
                        );
                      })}
                    </div>
                    <NumericInput
                      min={1}
                      max={20}
                      integer
                      value={coneCount}
                      onChange={handleConeCountChange}
                    />
                  </div>

                  {coneHeights.map((h, idx) => {
                    const locked = coneLocks[idx] ?? false;
                    const label =
                      idx === 0
                        ? 'Cone 1 · Boca'
                        : idx === coneHeights.length - 1
                          ? `Cone ${idx + 1} · Bico`
                          : `Cone ${idx + 1}`;
                    return (
                      <div key={idx} className="gomo-wiz-cone-item">
                        <div className="gomo-wiz-cone-top">
                          <span>{label}</span>
                          <NumericInput
                            min={10}
                            max={Math.round(geom.lengthCm)}
                            disabled={locked || coneHeights.length === 1}
                            value={Math.round(h)}
                            onChange={(n) =>
                              setConeHeights((prev) =>
                                balanceConeHeights(geom.lengthCm, prev, coneLocks, idx, n)
                              )
                            }
                          />
                          <button
                            type="button"
                            className={`gomo-wiz-lock-btn ${locked ? 'locked' : ''}`}
                            title={locked ? 'Desbloquear cone' : 'Bloquear cone'}
                            onClick={() =>
                              setConeLocks((prev) => prev.map((v, i) => (i === idx ? !v : v)))
                            }
                          >
                            {locked ? <Lock size={13} /> : <Unlock size={13} />}
                          </button>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={Math.round(geom.lengthCm)}
                          disabled={locked || coneHeights.length === 1}
                          value={Math.round(h)}
                          style={{ accentColor: '#2dd4bf' }}
                          onChange={(e) =>
                            setConeHeights((prev) =>
                              balanceConeHeights(
                                geom.lengthCm,
                                prev,
                                coneLocks,
                                idx,
                                Number(e.target.value)
                              )
                            )
                          }
                        />
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    className="gomo-wiz-btn"
                    onClick={() =>
                      setConeHeights((prev) => equalizeUnlockedCones(geom.lengthCm, prev, coneLocks))
                    }
                  >
                    Igualar cones livres
                  </button>

                  <div style={{ fontSize: '0.76rem', color: '#94a3b8', textAlign: 'center' }}>
                    Total: {fmt(geom.lengthCm, 0)} cm · {coneLocks.filter(Boolean).length} bloqueados
                  </div>
                </>
              )}

              <button
                type="button"
                className="gomo-wiz-btn primary"
                onClick={() => setStep(isLeque ? 'fan' : 'preview3d')}
              >
                {isLequeLiso
                  ? 'Continuar para Arte & Leque →'
                  : isLeque
                    ? 'Continuar para leque →'
                    : 'Continuar para 3D →'}
              </button>
            </>
          )}

          {/* STEP 4 LEQUE SIDEBAR: MONTAGEM DO LEQUE */}
          {step === 'fan' && isLeque && (
            <>
              <div className="gomo-wiz-card" style={{ gap: 4 }}>
                <span className="gomo-wiz-card-title" style={{ margin: 0 }}>Resumo do molde</span>
                <div className="gomo-wiz-metric">
                  <span>Modelo</span>
                  <strong>{projectName.trim() || initialConfig.mold.name}</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Tamanho real</span>
                  <strong>
                    {fmt(geom.lengthCm, 0)} cm ({fmt(geom.lengthCm / 100, 2)} m)
                  </strong>
                </div>
                <div className="gomo-wiz-metric highlight">
                  <span>Gomos do balão</span>
                  <strong>
                    {fanArtwork && (!fanArtwork.repeatAround || fanShowOnlyArtworkGores)
                      ? `${fanArtwork.goreSpan} exibidos / ${geom.gomos} total`
                      : `${geom.gomos} gomos`}
                  </strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Larg. máx. / Bainha</span>
                  <strong>
                    {fmt(geom.dimensions.larguraMaxGomoCm, 1)} cm · {fmt(geom.bainhaLateralCm, 1)} cm
                  </strong>
                </div>
              </div>

              <div className="gomo-wiz-card" style={{ gap: 8 }}>
                <span className="gomo-wiz-card-title" style={{ margin: 0 }}>
                  Tipo de leque, repetições e bainha
                </span>

                <div className="gomo-wiz-field" style={{ margin: 0 }}>
                  <label>Tipo de leque</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                    <button
                      type="button"
                      className={`gomo-wiz-method-btn ${fanType === 'reto' ? 'active' : ''}`}
                      onClick={() => setFanType('reto')}
                    >
                      Leque Reto
                    </button>
                    <button
                      type="button"
                      className={`gomo-wiz-method-btn ${fanType === 'real' ? 'active' : ''}`}
                      onClick={() => setFanType('real')}
                    >
                      Leque Real
                    </button>
                  </div>
                </div>

                {fanArtworkFitMode !== 'ready_fan_cones' && (
                  <>
                    <div className="gomo-wiz-field" style={{ margin: 0 }}>
                      <label>Como o leque se repete?</label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }}>
                        {(
                          [
                            ['mirror', 'Espelho'],
                            ['tile', 'Lado a lado'],
                            ['full', 'Corrido'],
                          ] as const
                        ).map(([patId, patLabel]) => (
                          <button
                            key={patId}
                            type="button"
                            className={`gomo-wiz-method-btn ${fanRepeatPattern === patId ? 'active' : ''}`}
                            style={{ padding: '6px 4px', fontSize: '0.73rem' }}
                            onClick={() => {
                              setFanRepeatPattern(patId);
                              if (patId === 'full') {
                                setFanArtworkGores(geom.gomos);
                                setFanArtworkRepeat(false);
                              } else {
                                setFanArtworkRepeat(true);
                                if (fanArtworkGores >= geom.gomos) {
                                  const defReps = balloonRepeatOptions[1] ?? balloonRepeatOptions[0] ?? 4;
                                  setFanArtworkGores(Math.max(1, Math.round(geom.gomos / defReps)));
                                }
                              }
                            }}
                          >
                            {patLabel}
                          </button>
                        ))}
                      </div>
                    </div>

                    {fanRepeatPattern !== 'full' && (
                      <div className="gomo-wiz-field" style={{ margin: 0 }}>
                        <label>Quantas repetições no balão?</label>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {balloonRepeatOptions.map((reps) => {
                            const spanForReps = Math.max(1, Math.round(geom.gomos / reps));
                            const active = fanArtworkRepeat && fanArtworkGores === spanForReps;
                            return (
                              <button
                                key={reps}
                                type="button"
                                className={`gomo-wiz-method-btn ${active ? 'active' : ''}`}
                                style={{ padding: '5px 9px', fontSize: '0.74rem', minWidth: 38 }}
                                onClick={() => {
                                  setFanArtworkRepeat(true);
                                  setFanArtworkGores(spanForReps);
                                }}
                              >
                                {reps}×
                              </button>
                            );
                          })}
                        </div>
                        <small style={{ color: '#94a3b8', fontSize: '0.71rem', marginTop: 2 }}>
                          {fanArtworkRepeat
                            ? `${Math.max(1, Math.round(geom.gomos / Math.max(1, fanArtworkGores)))} repetições · ${fanArtworkGores} gomos por bloco (${fanRepeatPattern === 'mirror' ? 'espelhado' : 'lado a lado'})`
                            : `Aplicado apenas nos ${fanArtworkGores} primeiros gomos`}
                        </small>
                      </div>
                    )}

                    <div className="gomo-wiz-field" style={{ margin: 0 }}>
                      <label>Quantidade de gomos do bloco (1 a {geom.gomos})</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 32px', gap: 6, alignItems: 'stretch' }}>
                        <NumericInput
                          min={1}
                          max={Math.max(1, geom.gomos)}
                          integer
                          value={fanArtworkGores}
                          onChange={(v) =>
                            setFanArtworkGores(Math.max(1, Math.min(geom.gomos, Math.round(v) || 1)))
                          }
                        />
                        <div style={{ display: 'grid', gridTemplateRows: '1fr 1fr', gap: 3 }}>
                          <button
                            type="button"
                            className="gomo-wiz-btn"
                            style={{ padding: 0, fontSize: '0.65rem', lineHeight: 1 }}
                            onClick={() => setFanArtworkGores((g) => Math.min(geom.gomos, g + 1))}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            className="gomo-wiz-btn"
                            style={{ padding: 0, fontSize: '0.65rem', lineHeight: 1 }}
                            onClick={() => setFanArtworkGores((g) => Math.max(1, g - 1))}
                          >
                            ▼
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="gomo-wiz-field" style={{ margin: 0 }}>
                      <label>Exibir na tela do leque</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                        <button
                          type="button"
                          className={`gomo-wiz-method-btn ${fanShowOnlyArtworkGores ? 'active' : ''}`}
                          style={{ padding: '6px 4px', fontSize: '0.73rem' }}
                          onClick={() => {
                            setFanShowOnlyArtworkGores(true);
                            setFanRealOnlyArtworkGores(true);
                          }}
                        >
                          Só os {fanArtworkGores} gomos
                        </button>
                        <button
                          type="button"
                          className={`gomo-wiz-method-btn ${!fanShowOnlyArtworkGores ? 'active' : ''}`}
                          style={{ padding: '6px 4px', fontSize: '0.73rem' }}
                          onClick={() => {
                            setFanShowOnlyArtworkGores(false);
                            setFanRealOnlyArtworkGores(false);
                          }}
                        >
                          Todos ({geom.gomos} gomos)
                        </button>
                      </div>
                      <small style={{ color: '#94a3b8', fontSize: '0.7rem', marginTop: 2 }}>
                        {fanShowOnlyArtworkGores
                          ? `Mostra apenas os ${fanArtworkGores} gomos do risco na tela. No Balão 3D continua repetindo nos ${geom.gomos} gomos.`
                          : `Mostra todos os ${geom.gomos} gomos do balão na tela do leque.`}
                      </small>
                    </div>
                  </>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div className="gomo-wiz-field" style={{ margin: 0 }}>
                    <label>Partes por cone</label>
                    <NumericInput
                      min={1}
                      max={Math.max(1, geom.gomos)}
                      integer
                      value={partsPerCone}
                      onChange={(v) => setPartsPerCone(Math.max(1, Math.min(geom.gomos, Math.round(v) || 1)))}
                    />
                  </div>
                  <div className="gomo-wiz-field" style={{ margin: 0 }}>
                    <label>Bainha (cm)</label>
                    <NumericInput
                      min={0}
                      max={10}
                      value={bainhaLateralCm}
                      onChange={(v) => setBainhaLateralCm(Math.max(0, Math.min(10, v)))}
                    />
                  </div>
                </div>
              </div>

              {/* Bainha entre gomos (uniões) + Bainha do Desenho (bilateral) + AutoCAD & Espelho */}
              <div
                className="gomo-wiz-card"
                style={{
                  gap: 10,
                  borderColor: 'rgba(56, 189, 248, 0.38)',
                  background: 'linear-gradient(180deg, rgba(14, 165, 233, 0.08), rgba(15, 23, 42, 0.94))',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Spline size={15} color="#38bdf8" />
                    <span className="gomo-wiz-card-title" style={{ margin: 0, color: '#7dd3fc' }}>
                      Bainhas, Espelho &amp; AutoCAD
                    </span>
                  </div>
                  {lequeCadConfig.curves.length > 0 && (
                    <span style={{ fontSize: '0.68rem', color: '#befa86', fontWeight: 700 }}>
                      {lequeCadConfig.curves.length} curva(s)
                    </span>
                  )}
                </div>

                {/* 1. Bainha lateral externa (fechamento PARA FORA) + Bainha de união entre cones (PARA FORA) */}
                <div
                  style={{
                    padding: '9px 10px',
                    borderRadius: 9,
                    background: 'rgba(15, 23, 42, 0.72)',
                    border: '1px solid rgba(148, 163, 184, 0.18)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, color: '#e2e8f0' }}>
                    <input
                      type="checkbox"
                      checked={lequeCadConfig.goreSeamEnabled}
                      onChange={(e) =>
                        setLequeCadConfig((p) => ({ ...p, goreSeamEnabled: e.target.checked }))
                      }
                    />
                    <span>Bainha lateral de fechamento (p/ fora)</span>
                  </label>
                  {lequeCadConfig.goreSeamEnabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <div className="gomo-wiz-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.7rem' }}>Largura (cm)</label>
                        <NumericInput
                          min={0.2}
                          max={5}
                          value={lequeCadConfig.goreSeamCm}
                          onChange={(v) =>
                            setLequeCadConfig((p) => ({ ...p, goreSeamCm: Math.max(0.2, Math.min(5, v || 1)) }))
                          }
                        />
                      </div>
                      <div className="gomo-wiz-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.7rem' }}>Lado (fora)</label>
                        <select
                          value={lequeCadConfig.goreSeamSide}
                          onChange={(e) =>
                            setLequeCadConfig((p) => ({ ...p, goreSeamSide: e.target.value as LequeSeamSide }))
                          }
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: 7,
                            background: '#0f172a',
                            color: '#f8fafc',
                            border: '1px solid #334155',
                            fontSize: '0.74rem',
                          }}
                        >
                          <option value="both">Ambos os lados</option>
                          <option value="left">Só ponta esquerda</option>
                          <option value="right">Só ponta direita</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, color: '#6ee7b7', marginTop: 2 }}>
                    <input
                      type="checkbox"
                      checked={lequeCadConfig.coneSeamEnabled}
                      onChange={(e) =>
                        setLequeCadConfig((p) => ({ ...p, coneSeamEnabled: e.target.checked }))
                      }
                    />
                    <span>Bainha de união entre cones (p/ fora)</span>
                  </label>
                  {lequeCadConfig.coneSeamEnabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <div className="gomo-wiz-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.7rem' }}>União (cm)</label>
                        <NumericInput
                          min={0.2}
                          max={5}
                          value={lequeCadConfig.coneSeamCm}
                          onChange={(v) =>
                            setLequeCadConfig((p) => ({ ...p, coneSeamCm: Math.max(0.2, Math.min(5, v || 1)) }))
                          }
                        />
                      </div>
                      <div className="gomo-wiz-field" style={{ margin: 0 }}>
                        <label style={{ fontSize: '0.7rem' }}>Onde colocar</label>
                        <select
                          value={lequeCadConfig.coneSeamSide}
                          onChange={(e) =>
                            setLequeCadConfig((p) => ({ ...p, coneSeamSide: e.target.value as LequeConeSeamSide }))
                          }
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: 7,
                            background: '#0f172a',
                            color: '#f8fafc',
                            border: '1px solid #334155',
                            fontSize: '0.74rem',
                          }}
                        >
                          <option value="both">Cima + Baixo</option>
                          <option value="bottom">Só embaixo</option>
                          <option value="top">Só em cima</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: '0.72rem', color: '#94a3b8' }}>
                    <input
                      type="checkbox"
                      checked={lequeCadConfig.innerGoreSeamEnabled}
                      onChange={(e) =>
                        setLequeCadConfig((p) => ({ ...p, innerGoreSeamEnabled: e.target.checked }))
                      }
                    />
                    <span>Mostrar guias internas nos gomos do meio</span>
                  </label>

                  <small style={{ color: '#94a3b8', fontSize: '0.69rem', lineHeight: 1.35 }}>
                    As abas de fechamento lateral (azul/laranja) e de união entre cones (verde) ficam <strong>para fora</strong> da linha do molde, prontas para colagem.
                  </small>
                </div>

                {/* 2. Bainha do Desenho (linha na divisa + bainha para os dois lados!) */}
                <div
                  style={{
                    padding: '9px 10px',
                    borderRadius: 9,
                    background: 'rgba(15, 23, 42, 0.72)',
                    border: '1px solid rgba(148, 163, 184, 0.18)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 7,
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.79rem', fontWeight: 700, color: '#e2e8f0' }}>
                    <input
                      type="checkbox"
                      checked={lequeCadConfig.artSeamEnabled}
                      onChange={(e) =>
                        setLequeCadConfig((p) => ({ ...p, artSeamEnabled: e.target.checked }))
                      }
                    />
                    <span>Bainha do desenho (linha central + lados)</span>
                  </label>
                  {lequeCadConfig.artSeamEnabled && (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <div className="gomo-wiz-field" style={{ margin: 0 }}>
                          <label style={{ fontSize: '0.7rem' }}>Bainha (cm)</label>
                          <NumericInput
                            min={0.1}
                            max={5}
                            value={lequeCadConfig.artSeamCm}
                            onChange={(v) =>
                              setLequeCadConfig((p) => ({ ...p, artSeamCm: Math.max(0.1, Math.min(5, v || 0.5)) }))
                            }
                          />
                        </div>
                        <div className="gomo-wiz-field" style={{ margin: 0 }}>
                          <label style={{ fontSize: '0.7rem' }}>Lados da bainha</label>
                          <select
                            value={lequeCadConfig.artSeamSide}
                            onChange={(e) =>
                              setLequeCadConfig((p) => ({ ...p, artSeamSide: e.target.value as LequeSeamSide }))
                            }
                            style={{
                              width: '100%',
                              padding: '6px 8px',
                              borderRadius: 7,
                              background: '#0f172a',
                              color: '#f8fafc',
                              border: '1px solid #334155',
                              fontSize: '0.74rem',
                            }}
                          >
                            <option value="both">Ambos (Lado A + Lado B)</option>
                            <option value="left">Só Lado A (azul)</option>
                            <option value="right">Só Lado B (laranja)</option>
                            <option value="none">Só linha da divisa</option>
                          </select>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: '0.68rem', color: '#cbd5e1' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <i style={{ width: 12, height: 2, background: '#ffffff', display: 'inline-block' }} /> Divisa
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#7dd3fc' }}>
                          <i style={{ width: 12, height: 0, borderTop: '2px dashed #38bdf8', display: 'inline-block' }} /> Lado A (+{fmt(lequeCadConfig.artSeamCm, 1)} cm)
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fdba74' }}>
                          <i style={{ width: 12, height: 0, borderTop: '2px dashed #fb923c', display: 'inline-block' }} /> Lado B (-{fmt(lequeCadConfig.artSeamCm, 1)} cm)
                        </span>
                      </div>

                      <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, color: '#befa86', marginTop: 2 }}>
                        <input
                          type="checkbox"
                          checked={lequeCadConfig.artSeamOnVectorPaths}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            lastAutoImportSigRef.current = '';
                            if (!checked) {
                              setLequeCadConfig((p) => ({
                                ...p,
                                artSeamOnVectorPaths: false,
                                curves: p.curves.filter((c) => !c.fromAuto),
                              }));
                            } else {
                              setLequeCadConfig((p) => ({ ...p, artSeamOnVectorPaths: true }));
                            }
                          }}
                        />
                        <span>Contornar desenho + bainhas automaticamente</span>
                      </label>

                      {fanArtworkSrc ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
                          {(() => {
                            const autoCurvesCount = lequeCadConfig.curves.filter((c) => c.fromAuto).length;
                            return (
                              <>
                                <small style={{ color: vectorizingArtwork ? '#fde047' : '#94a3b8', fontSize: '0.7rem', lineHeight: 1.35 }}>
                                  {vectorizingArtwork
                                    ? 'Detectando contornos editáveis e bainhas do desenho...'
                                    : autoCurvesCount > 0
                                      ? `✓ ${autoCurvesCount} contornos automáticos editáveis por cima do desenho — use "Editar Nós" para arrastar qualquer nó ou "Apagar" para remover.`
                                      : fanArtworkVectorPaths.length > 0
                                        ? `✓ ${fanArtworkVectorPaths.length} contornos detectados automaticamente com bainha por cima do desenho.`
                                        : 'Ative a opção acima para contornar a imagem automaticamente.'}
                                </small>
                                {fanArtwork && fanArtworkVectorPaths.length > 0 && (
                                  <button
                                    type="button"
                                    className="gomo-wiz-btn primary"
                                    style={{ width: '100%', fontSize: '0.74rem', padding: '7px 10px' }}
                                    onClick={() => {
                                      const imported = importVectorPathsAsCadCurves(
                                        lequeLayout,
                                        geom,
                                        fanArtwork,
                                        false,
                                        lequeCadConfig
                                      );
                                      if (imported.length > 0) {
                                        const manualOnly = lequeCadConfig.curves.filter((c) => !c.fromAuto);
                                        handleCadCurvesChange([...manualOnly, ...imported], true);
                                        setLequeCadConfig((p) => ({ ...p, artSeamOnVectorPaths: true }));
                                        setLequeCadTool('select');
                                      }
                                    }}
                                  >
                                    <Spline size={14} />
                                    {autoCurvesCount > 0 ? '↻ Regerar nós automáticos' : 'Gerar nós editáveis'}
                                  </button>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      ) : (
                        <small style={{ color: '#94a3b8', fontSize: '0.69rem', lineHeight: 1.35 }}>
                          Envie uma imagem abaixo em <strong>Imagem nos gomos</strong> — o sistema contorna o desenho e marca as bainhas automaticamente, ou risque direto com <strong>Curva (AutoCAD)</strong>.
                        </small>
                      )}
                    </>
                  )}
                </div>

                {/* 3. Espessura da linha + Cor dentro do contorno + Nome da cor */}
                <div
                  style={{
                    padding: '9px 10px',
                    borderRadius: 9,
                    background: 'rgba(15, 23, 42, 0.72)',
                    border: '1px solid rgba(148, 163, 184, 0.18)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem', fontWeight: 700, color: '#e2e8f0' }}>
                    <span>
                      Espessura da linha {selectedCadCurve ? '(curva selecionada)' : '(padrão)'}
                    </span>
                    <strong style={{ color: '#7dd3fc' }}>
                      {fmt(selectedCadCurve?.strokeWidth ?? lequeCadConfig.defaultStrokeWidth, 1)} px
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={5}
                    step={0.5}
                    value={selectedCadCurve?.strokeWidth ?? lequeCadConfig.defaultStrokeWidth}
                    onChange={(e) => {
                      const nextW = Number(e.target.value);
                      setLequeCadConfig((p) => ({ ...p, defaultStrokeWidth: nextW }));
                      if (selectedCadCurve) {
                        updateSelectedCadCurveWithMirror(
                          (c) => ({ ...c, fromAuto: false, strokeWidth: nextW }),
                          false
                        );
                      }
                    }}
                    style={{ width: '100%' }}
                  />

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', fontWeight: 700, color: '#e2e8f0' }}>
                    <span>Cor dentro do contorno</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLequeCadConfig((p) => ({ ...p, defaultFillColor: null, defaultColorName: '' }));
                        if (selectedCadCurve) {
                          updateSelectedCadCurveWithMirror(
                            (c) => ({ ...c, fromAuto: false, fillColor: null, colorName: '', showColorName: false }),
                            true
                          );
                        }
                      }}
                      style={{
                        padding: '2px 7px',
                        borderRadius: 6,
                        border: '1px solid rgba(148, 163, 184, 0.35)',
                        background: (selectedCadCurve ? selectedCadCurve.fillColor : lequeCadConfig.defaultFillColor) === null
                          ? 'rgba(124, 245, 26, 0.2)'
                          : 'transparent',
                        color: '#cbd5e1',
                        fontSize: '0.68rem',
                        cursor: 'pointer',
                      }}
                    >
                      Sem cor
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                    {CAD_COLOR_PRESETS.map((preset) => {
                      const currentHex = (selectedCadCurve ? selectedCadCurve.fillColor : lequeCadConfig.defaultFillColor) ?? '';
                      const active = currentHex.toLowerCase() === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          title={preset.name}
                          onClick={() => {
                            setLequeCadConfig((p) => ({
                              ...p,
                              defaultFillColor: preset.hex,
                              defaultColorName: preset.name,
                            }));
                            if (selectedCadCurve) {
                              updateSelectedCadCurveWithMirror(
                                (c) => ({ ...c, fromAuto: false, fillColor: preset.hex, colorName: preset.name, showColorName: true }),
                                true
                              );
                            }
                          }}
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 6,
                            background: preset.hex,
                            border: active ? '2.5px solid #7cf51a' : '1.5px solid rgba(148, 163, 184, 0.45)',
                            boxShadow: active ? '0 0 0 2px rgba(124, 245, 26, 0.35)' : 'none',
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        />
                      );
                    })}
                    <label
                      title="Escolher outra cor"
                      style={{
                        width: 24,
                        height: 22,
                        borderRadius: 6,
                        border: '1px dashed rgba(148, 163, 184, 0.6)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        overflow: 'hidden',
                        position: 'relative',
                        fontSize: '0.7rem',
                        color: '#cbd5e1',
                      }}
                    >
                      +
                      <input
                        type="color"
                        value={(selectedCadCurve ? selectedCadCurve.fillColor : lequeCadConfig.defaultFillColor) || '#2563eb'}
                        onChange={(e) => {
                          const hex = e.target.value;
                          const autoName = resolvePortugueseColorName(hex);
                          setLequeCadConfig((p) => ({
                            ...p,
                            defaultFillColor: hex,
                            defaultColorName: autoName,
                          }));
                          if (selectedCadCurve) {
                            updateSelectedCadCurveWithMirror(
                              (c) => ({ ...c, fromAuto: false, fillColor: hex, colorName: autoName, showColorName: true }),
                              true
                            );
                          }
                        }}
                        style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                      />
                    </label>
                  </div>

                  <div className="gomo-wiz-field" style={{ margin: 0 }}>
                    <label style={{ fontSize: '0.7rem' }}>Nome da cor dentro do contorno (automático ou edite)</label>
                    <input
                      type="text"
                      value={selectedCadCurve ? (selectedCadCurve.colorName ?? '') : lequeCadConfig.defaultColorName}
                      placeholder="Ex: Azul Royal, Preto, Branco..."
                      onChange={(e) => {
                        const val = e.target.value;
                        setLequeCadConfig((p) => ({ ...p, defaultColorName: val }));
                        if (selectedCadCurve) {
                          updateSelectedCadCurveWithMirror(
                            (c) => ({ ...c, fromAuto: false, colorName: val, showColorName: true }),
                            false
                          );
                        }
                      }}
                      style={{
                        width: '100%',
                        padding: '6px 9px',
                        borderRadius: 7,
                        background: '#0f172a',
                        color: '#f8fafc',
                        border: '1px solid #334155',
                        fontSize: '0.76rem',
                      }}
                    />
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: '0.75rem', color: '#e2e8f0' }}>
                    <input
                      type="checkbox"
                      checked={lequeCadConfig.showColorNames}
                      onChange={(e) => setLequeCadConfig((p) => ({ ...p, showColorNames: e.target.checked }))}
                    />
                    <span>Mostrar nome da cor dentro do contorno</span>
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: '0.73rem', color: '#94a3b8' }}>
                    <input
                      type="checkbox"
                      checked={lequeCadConfig.showCurveFills}
                      onChange={(e) => setLequeCadConfig((p) => ({ ...p, showCurveFills: e.target.checked }))}
                    />
                    <span>Preencher cor sólida (prévia colorida opcional)</span>
                  </label>

                  {lequeCadConfig.showCurveFills && (
                    <div className="gomo-wiz-field" style={{ margin: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: '#94a3b8' }}>
                        <span>Opacidade da cor no contorno</span>
                        <strong>{Math.round(lequeCadConfig.fillOpacity * 100)}%</strong>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={100}
                        step={5}
                        value={Math.round(lequeCadConfig.fillOpacity * 100)}
                        onChange={(e) =>
                          setLequeCadConfig((p) => ({ ...p, fillOpacity: Number(e.target.value) / 100 }))
                        }
                        style={{ width: '100%' }}
                      />
                    </div>
                  )}
                </div>

                {/* 4. Modo Espelho + Trazer contornos da arte p/ AutoCAD + Opacidade */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button
                    type="button"
                    className={`gomo-wiz-method-btn ${lequeCadConfig.mirrorEnabled ? 'active' : ''}`}
                    style={{ padding: '7px 6px', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                    onClick={() => setLequeCadConfig((p) => ({ ...p, mirrorEnabled: !p.mirrorEnabled }))}
                  >
                    <FlipHorizontal2 size={14} />
                    Espelho {lequeCadConfig.mirrorEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    className={`gomo-wiz-method-btn ${lequeCadConfig.snapEnabled ? 'active' : ''}`}
                    style={{ padding: '7px 6px', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                    onClick={() => setLequeCadConfig((p) => ({ ...p, snapEnabled: !p.snapEnabled }))}
                  >
                    <Magnet size={14} />
                    Imã {lequeCadConfig.snapEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <small style={{ color: '#94a3b8', fontSize: '0.7rem', lineHeight: 1.35 }}>
                  Com <strong>Espelho ON</strong>, tudo que você riscar no 1º gomo da ponta espelha automaticamente no último gomo da outra ponta!
                </small>

                {fanArtworkSrc && (
                  <div className="gomo-wiz-field" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', color: '#cbd5e1', gap: 6 }}>
                      <span>Imagem de fundo (desenho)</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong>{Math.round(lequeCadConfig.artworkOpacity * 100)}%</strong>
                        <button
                          type="button"
                          onClick={() =>
                            setLequeCadConfig((p) => ({
                              ...p,
                              artworkOpacity: p.artworkOpacity > 0.01 ? 0 : 1,
                            }))
                          }
                          style={{
                            padding: '2px 7px',
                            borderRadius: 6,
                            border: '1px solid rgba(148, 163, 184, 0.35)',
                            background: lequeCadConfig.artworkOpacity <= 0.01 ? 'rgba(56, 189, 248, 0.2)' : 'transparent',
                            color: lequeCadConfig.artworkOpacity <= 0.01 ? '#7dd3fc' : '#cbd5e1',
                            fontSize: '0.67rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {lequeCadConfig.artworkOpacity <= 0.01 ? 'Mostrar desenho' : 'Ocultar desenho'}
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(lequeCadConfig.artworkOpacity * 100)}
                      onChange={(e) =>
                        setLequeCadConfig((p) => ({ ...p, artworkOpacity: Number(e.target.value) / 100 }))
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                )}

                {lequeCadConfig.curves.length > 0 && (
                  <button
                    type="button"
                    className="gomo-wiz-btn"
                    style={{ width: '100%', fontSize: '0.74rem', borderColor: 'rgba(239, 68, 68, 0.4)', color: '#fca5a5' }}
                    onClick={() => {
                      lastAutoImportSigRef.current = '';
                      handleCadCurvesChange([], true);
                      setLequeCadConfig((p) => ({ ...p, artSeamOnVectorPaths: false }));
                      setSelectedCadCurveId(null);
                      setSelectedCadNodeIdx(null);
                    }}
                  >
                    <Trash2 size={13} />
                    Limpar todas as curvas CAD ({lequeCadConfig.curves.length})
                  </button>
                )}

                {lastAutoSavedTime && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingTop: 4, borderTop: '1px solid rgba(148, 163, 184, 0.14)' }}>
                    <span style={{ fontSize: '0.68rem', color: '#86efac' }}>
                      ✓ Salvo automaticamente ({lastAutoSavedTime})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        clearLequeDraft(draftStorageKey);
                        setLastAutoSavedTime(null);
                        setLequeCadConfig(createDefaultLequeCadConfig(bainhaLateralCm));
                        setFanArtworkSrc(null);
                        setFanReadyWarps({});
                        setFanConeArtworks({});
                        setFanArtworkScaleX(100);
                        setFanArtworkScaleY(100);
                        setFanArtworkOffsetX(0);
                        setFanArtworkOffsetY(0);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#94a3b8',
                        fontSize: '0.68rem',
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Limpar rascunho
                    </button>
                  </div>
                )}
              </div>

              {isLequeLiso && fanArtworkSrc && (
                <div
                  className="gomo-wiz-card"
                  style={{
                    gap: 8,
                    borderColor: 'rgba(245, 158, 11, 0.3)',
                    background: 'rgba(15, 23, 42, 0.92)',
                  }}
                >
                  {coneCount >= 2 && (
                    <button
                      type="button"
                      className="gomo-wiz-btn amber"
                      style={{ width: '100%', fontSize: '0.78rem' }}
                      onClick={() => setConferirConesOpen(true)}
                    >
                      Conferir divisões dos cones ({coneCount})
                    </button>
                  )}

                    <div className="gomo-wiz-field" style={{ margin: 0 }}>
                        <label>Limpeza de subtons</label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>
                          {(
                            [
                              ['original', 'Orig.'],
                              ['leve', 'Leve'],
                              ['medio', 'Médio'],
                              ['forte', 'Forte'],
                            ] as const
                          ).map(([lvl, lbl]) => (
                            <button
                              key={lvl}
                              type="button"
                              className={`gomo-wiz-method-btn ${fanSubtoneCleanup === lvl ? 'active' : ''}`}
                              style={{ padding: '5px 2px', fontSize: '0.71rem' }}
                              onClick={() => {
                                setFanArtworkVectorize(true);
                                setFanSubtoneCleanup(lvl);
                              }}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="gomo-wiz-field" style={{ margin: 0 }}>
                        <label>Visualização da arte</label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }}>
                          {(
                            [
                              ['color', 'Cores'],
                              ['outline', 'Contornos'],
                              ['both', 'Ambos'],
                            ] as const
                          ).map(([modeId, modeLbl]) => (
                            <button
                              key={modeId}
                              type="button"
                              className={`gomo-wiz-method-btn ${fanArtViewMode === modeId ? 'active' : ''}`}
                              style={{ padding: '5px 3px', fontSize: '0.71rem' }}
                              onClick={() => setFanArtViewMode(modeId)}
                            >
                              {modeLbl}
                            </button>
                          ))}
                        </div>
                      </div>
                </div>
              )}

              <div className="gomo-wiz-card" style={{ gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="gomo-wiz-card-title" style={{ margin: 0 }}>
                    Imagem nos gomos (arte no leque)
                  </span>
                  {fanArtworkChargesCredit ? (
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background:
                          fanArtworkFreeRemaining > 0
                            ? 'rgba(16, 185, 129, 0.16)'
                            : logoCredits > 0
                            ? 'rgba(56, 189, 248, 0.14)'
                            : 'rgba(245, 158, 11, 0.18)',
                        color:
                          fanArtworkFreeRemaining > 0
                            ? '#34d399'
                            : logoCredits > 0
                            ? '#38bdf8'
                            : '#fbbf24',
                      }}
                    >
                      {fanArtworkFreeRemaining > 0
                        ? '1 crédito grátis'
                        : logoCredits > 0
                        ? `1 crédito · Saldo: ${logoCredits}`
                        : 'Sem créditos'}
                    </span>
                  ) : null}
                </div>
                <small style={{ color: '#94a3b8', fontSize: '0.73rem', lineHeight: 1.35 }}>
                  {!fanArtworkChargesCredit
                    ? 'Suba um desenho e escolha em quantos gomos ele vai encaixar certinho (inclusive em Escala Real 1:1).'
                    : fanArtworkFreeRemaining > 0
                    ? 'Você tem 1 teste grátis para colocar uma imagem nos gomos. Depois disso, cada nova imagem consome 1 crédito.'
                    : 'Cada nova imagem colocada nos gomos consome 1 crédito do seu saldo.'}
                </small>

                <div className="gomo-wiz-field" style={{ marginTop: 2 }}>
                  <label>Tipo de imagem</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                    <button
                      type="button"
                      className={`gomo-wiz-method-btn ${fanArtworkFitMode === 'rect' ? 'active' : ''}`}
                      onClick={() => setFanArtworkFitMode('rect')}
                    >
                      Imagem normal
                    </button>
                    <button
                      type="button"
                      className={`gomo-wiz-method-btn ${fanArtworkFitMode !== 'rect' ? 'active' : ''}`}
                      onClick={() =>
                        setFanArtworkFitMode((m) => (m === 'rect' ? 'ready_fan' : m))
                      }
                    >
                      Leque pronto
                    </button>
                  </div>
                </div>

                {fanArtworkFitMode !== 'rect' && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'rgba(15, 23, 42, 0.72)',
                      border: '1px solid #263449',
                    }}
                  >
                    {/* Visual cone schematic of the current mold */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <svg viewBox="0 0 64 92" width="52" height="74" style={{ flexShrink: 0 }}>
                        {Array.from({ length: coneCount }, (_, cIdx) => {
                          const visualFromTop = coneCount - 1 - cIdx;
                          const segH = 76 / Math.max(1, coneCount);
                          const y0 = 6 + visualFromTop * segH;
                          const hasImg = Boolean(fanConeArtworks[cIdx]?.src);
                          const isSelected = fanArtworkFitMode === 'ready_fan_cones' && activeArtworkConeIdx === cIdx;
                          const topFrac = visualFromTop / Math.max(1, coneCount);
                          const botFrac = (visualFromTop + 1) / Math.max(1, coneCount);
                          const halfW = (f: number) => 4 + Math.sin(f * Math.PI) * 24;
                          const wTop = halfW(topFrac);
                          const wBot = halfW(botFrac);
                          return (
                            <polygon
                              key={cIdx}
                              points={`${32 - wTop},${y0} ${32 + wTop},${y0} ${32 + wBot},${y0 + segH - 2} ${32 - wBot},${y0 + segH - 2}`}
                              fill={
                                isSelected
                                  ? 'rgba(245, 158, 11, 0.35)'
                                  : hasImg
                                  ? 'rgba(16, 185, 129, 0.3)'
                                  : 'rgba(56, 189, 248, 0.14)'
                              }
                              stroke={isSelected ? '#fbbf24' : hasImg ? '#34d399' : '#38bdf8'}
                              strokeWidth={1.2}
                              style={{ cursor: 'pointer' }}
                              onClick={() => {
                                setFanArtworkFitMode('ready_fan_cones');
                                setActiveArtworkConeIdx(cIdx);
                              }}
                            />
                          );
                        })}
                      </svg>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <strong style={{ fontSize: '0.76rem', color: '#f8fafc' }}>
                          Molde com {coneCount} {coneCount === 1 ? 'cone' : 'cones'}
                        </strong>
                        <small style={{ fontSize: '0.7rem', color: '#94a3b8', lineHeight: 1.3 }}>
                          O desenho se encaixa no padrão exato do molde ({geom.gomos} gomos).
                        </small>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
                          <span style={{ fontSize: '0.71rem', color: '#cbd5e1' }}>Partes (cones):</span>
                          <button
                            type="button"
                            className="gomo-wiz-btn"
                            style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                            onClick={() => {
                              const next = Math.max(1, coneCount - 1);
                              setConeCount(next);
                              setConeHeights(createInitialConeHeights(geom.lengthCm, next));
                              setConeLocks(Array.from({ length: next }, () => false));
                              setActiveArtworkConeIdx((idx) => Math.min(next - 1, idx));
                            }}
                          >
                            −
                          </button>
                          <strong style={{ fontSize: '0.78rem', minWidth: 16, textAlign: 'center' }}>{coneCount}</strong>
                          <button
                            type="button"
                            className="gomo-wiz-btn"
                            style={{ padding: '2px 7px', fontSize: '0.72rem' }}
                            onClick={() => {
                              const next = Math.min(8, coneCount + 1);
                              setConeCount(next);
                              setConeHeights(createInitialConeHeights(geom.lengthCm, next));
                              setConeLocks(Array.from({ length: next }, () => false));
                            }}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="gomo-wiz-field" style={{ margin: 0 }}>
                      <label style={{ marginBottom: 4 }}>Como está seu leque pronto?</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                        <button
                          type="button"
                          className={`gomo-wiz-method-btn ${fanArtworkFitMode === 'ready_fan' ? 'active' : ''}`}
                          onClick={() => setFanArtworkFitMode('ready_fan')}
                        >
                          Tudo em 1 imagem
                        </button>
                        <button
                          type="button"
                          className={`gomo-wiz-method-btn ${fanArtworkFitMode === 'ready_fan_cones' ? 'active' : ''}`}
                          onClick={() => setFanArtworkFitMode('ready_fan_cones')}
                        >
                          Cones separados
                        </button>
                      </div>
                    </div>

                    {fanArtworkFitMode === 'ready_fan_cones' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {Array.from({ length: coneCount }, (_, cIdx) => {
                            const label =
                              cIdx === 0
                                ? 'Cone 1 (Boca)'
                                : cIdx === coneCount - 1
                                ? `Cone ${cIdx + 1} (Bico)`
                                : `Cone ${cIdx + 1}`;
                            const hasImg = Boolean(fanConeArtworks[cIdx]?.src);
                            return (
                              <button
                                key={cIdx}
                                type="button"
                                className={`gomo-wiz-method-btn ${activeArtworkConeIdx === cIdx ? 'active' : ''}`}
                                style={{
                                  flex: '1 1 46%',
                                  fontSize: '0.71rem',
                                  padding: '5px 6px',
                                  borderColor: hasImg ? 'rgba(52, 211, 153, 0.55)' : undefined,
                                }}
                                onClick={() => setActiveArtworkConeIdx(cIdx)}
                              >
                                {hasImg ? '✓ ' : ''}
                                {label}
                              </button>
                            );
                          })}
                        </div>

                        {fanArtworkChargesCredit && !artworkSessionAuthorized && fanArtworkFreeRemaining <= 0 && logoCredits <= 0 ? (
                          <button
                            type="button"
                            className="gomo-wiz-btn amber"
                            onClick={() => setLogoCreditsModalOpen(true)}
                          >
                            <CreditCard size={14} />
                            Comprar créditos para liberar
                          </button>
                        ) : (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <label
                              className="gomo-wiz-btn primary"
                              style={{ flex: 1, cursor: 'pointer', textAlign: 'center', margin: 0 }}
                            >
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                style={{ display: 'none' }}
                                disabled={consumingArtworkCredit}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  if (f) void handleSelectConeArtworkFile(activeArtworkConeIdx, f);
                                }}
                              />
                              <ImagePlus size={14} />
                              {activeConeSlice
                                ? `Trocar imagem · Cone ${activeArtworkConeIdx + 1}`
                                : `Subir imagem · Cone ${activeArtworkConeIdx + 1}`}
                            </label>
                            {activeConeSlice && (
                              <button
                                type="button"
                                title="Remover imagem deste cone"
                                className="gomo-wiz-btn"
                                style={{ color: '#f87171', padding: '7px 9px' }}
                                onClick={() =>
                                  setFanConeArtworks((prev) => {
                                    const next = { ...prev };
                                    delete next[activeArtworkConeIdx];
                                    return next;
                                  })
                                }
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        )}

                        {activeConeSlice && (
                          <>
                            <div className="gomo-wiz-field">
                              <label>Gomos neste cone (1 a {geom.gomos})</label>
                              <NumericInput
                                min={1}
                                max={Math.max(1, geom.gomos)}
                                integer
                                value={activeConeSlice.goreSpan}
                                onChange={(v) =>
                                  setFanConeArtworks((prev) => ({
                                    ...prev,
                                    [activeArtworkConeIdx]: {
                                      ...prev[activeArtworkConeIdx],
                                      goreSpan: Math.max(1, Math.min(geom.gomos, Math.round(v) || 1)),
                                    },
                                  }))
                                }
                              />
                            </div>
                            <label className="gomo-wiz-check" style={{ fontSize: '0.74rem' }}>
                              <input
                                type="checkbox"
                                checked={activeConeSlice.repeatAround}
                                onChange={(e) =>
                                  setFanConeArtworks((prev) => ({
                                    ...prev,
                                    [activeArtworkConeIdx]: {
                                      ...prev[activeArtworkConeIdx],
                                      repeatAround: e.target.checked,
                                    },
                                  }))
                                }
                              />
                              Repetir nos demais gomos (encaixe contínuo)
                            </label>
                            <div className="gomo-wiz-field">
                              <label>Largura: {activeConeSlice.scaleXPct}%</label>
                              <input
                                type="range"
                                min={20}
                                max={200}
                                value={activeConeSlice.scaleXPct}
                                onChange={(e) =>
                                  setFanConeArtworks((prev) => ({
                                    ...prev,
                                    [activeArtworkConeIdx]: {
                                      ...prev[activeArtworkConeIdx],
                                      scaleXPct: Number(e.target.value),
                                    },
                                  }))
                                }
                              />
                            </div>
                            <div className="gomo-wiz-field">
                              <label>Altura: {activeConeSlice.scaleYPct}%</label>
                              <input
                                type="range"
                                min={20}
                                max={200}
                                value={activeConeSlice.scaleYPct}
                                onChange={(e) =>
                                  setFanConeArtworks((prev) => ({
                                    ...prev,
                                    [activeArtworkConeIdx]: {
                                      ...prev[activeArtworkConeIdx],
                                      scaleYPct: Number(e.target.value),
                                    },
                                  }))
                                }
                              />
                            </div>
                            <div className="gomo-wiz-field">
                              <label>Posição H: {activeConeSlice.offsetXPct}%</label>
                              <input
                                type="range"
                                min={-50}
                                max={50}
                                value={activeConeSlice.offsetXPct}
                                onChange={(e) =>
                                  setFanConeArtworks((prev) => ({
                                    ...prev,
                                    [activeArtworkConeIdx]: {
                                      ...prev[activeArtworkConeIdx],
                                      offsetXPct: Number(e.target.value),
                                    },
                                  }))
                                }
                              />
                            </div>
                            <div className="gomo-wiz-field">
                              <label>Posição V: {activeConeSlice.offsetYPct}%</label>
                              <input
                                type="range"
                                min={-50}
                                max={50}
                                value={activeConeSlice.offsetYPct}
                                onChange={(e) =>
                                  setFanConeArtworks((prev) => ({
                                    ...prev,
                                    [activeArtworkConeIdx]: {
                                      ...prev[activeArtworkConeIdx],
                                      offsetYPct: Number(e.target.value),
                                    },
                                  }))
                                }
                              />
                            </div>
                            {activeArtworkConeIdx < coneCount - 1 && (
                              <button
                                type="button"
                                className="gomo-wiz-btn amber"
                                onClick={() => setActiveArtworkConeIdx((i) => Math.min(coneCount - 1, i + 1))}
                              >
                                Próximo cone (subir para Cone {activeArtworkConeIdx + 2}) →
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {fanArtworkFitMode !== 'ready_fan_cones' &&
                  (fanArtworkChargesCredit && !artworkSessionAuthorized && fanArtworkFreeRemaining <= 0 && logoCredits <= 0 ? (
                    <button
                      type="button"
                      className="gomo-wiz-btn amber"
                      onClick={() => setLogoCreditsModalOpen(true)}
                    >
                      <CreditCard size={14} />
                      Comprar créditos para liberar
                    </button>
                  ) : (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <label
                        className="gomo-wiz-btn"
                        style={{
                          flex: 1,
                          cursor: consumingArtworkCredit ? 'wait' : 'pointer',
                          textAlign: 'center',
                          margin: 0,
                          opacity: consumingArtworkCredit ? 0.7 : 1,
                        }}
                      >
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          style={{ display: 'none' }}
                          disabled={consumingArtworkCredit}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (!f) return;
                            void handleSelectFanArtworkFile(f);
                          }}
                        />
                        {consumingArtworkCredit ? <Loader2 size={14} className="spin" /> : <ImagePlus size={14} />}
                        {consumingArtworkCredit
                          ? 'Validando crédito...'
                          : fanArtworkSrc
                          ? 'Trocar imagem'
                          : 'Subir imagem'}
                      </label>
                      {fanArtworkSrc && (
                        <button
                          type="button"
                          title="Remover imagem"
                          className="gomo-wiz-btn"
                          style={{ color: '#f87171', padding: '7px 9px' }}
                          onClick={() => setFanArtworkSrc(null)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}

                {fanArtworkCreditError && (
                  <small style={{ color: '#fca5a5', fontSize: '0.73rem', lineHeight: 1.35 }}>
                    {fanArtworkCreditError}
                  </small>
                )}

                {fanArtworkSrc && fanArtworkFitMode !== 'ready_fan_cones' && (
                  <>
                    <div className="gomo-wiz-field">
                      <label>Gomos com a imagem (1 a {geom.gomos})</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 32px', gap: 6, alignItems: 'stretch' }}>
                        <NumericInput
                          min={1}
                          max={Math.max(1, geom.gomos)}
                          integer
                          value={fanArtworkGores}
                          onChange={(v) =>
                            setFanArtworkGores(Math.max(1, Math.min(geom.gomos, Math.round(v) || 1)))
                          }
                        />
                        <div style={{ display: 'grid', gridTemplateRows: '1fr 1fr', gap: 3 }}>
                          <button
                            type="button"
                            className="gomo-wiz-btn"
                            style={{ padding: 0, fontSize: '0.65rem', lineHeight: 1 }}
                            onClick={() => setFanArtworkGores((g) => Math.min(geom.gomos, g + 1))}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            className="gomo-wiz-btn"
                            style={{ padding: 0, fontSize: '0.65rem', lineHeight: 1 }}
                            onClick={() => setFanArtworkGores((g) => Math.max(1, g - 1))}
                          >
                            ▼
                          </button>
                        </div>
                      </div>
                    </div>

                    {fanArtworkFitMode === 'ready_fan' && (
                      <div
                        style={{
                          border: '1px solid #0e7490',
                          background: 'rgba(14,116,144,0.12)',
                          borderRadius: 8,
                          padding: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 7,
                        }}
                      >
                        <strong style={{ fontSize: '0.8rem', color: '#67e8f9' }}>
                          Grade livre (igual ao 3D)
                        </strong>
                        <small style={{ fontSize: '0.72rem', color: '#a5b4c3', lineHeight: 1.4 }}>
                          Abre a grade livre por cima da imagem para você puxar os cantos e os pontos das bordas de cada
                          cone (boca, bojo e bico) e encaixar certinho dentro dos gomos.
                        </small>
                        <button
                          type="button"
                          className="gomo-wiz-btn amber"
                          onClick={() => setReadyAlignOpen(true)}
                        >
                          {readyAlignActive ? 'Reabrir grade livre' : 'Abrir grade livre'}
                        </button>
                        {readyAlignActive && (
                          <button
                            type="button"
                            className="gomo-wiz-btn"
                            style={{ fontSize: '0.72rem' }}
                            onClick={() => setFanReadyWarps({})}
                          >
                            Desfazer grade (voltar ao automático)
                          </button>
                        )}
                      </div>
                    )}

                    {!readyAlignActive && (
                    <>
                    <div className="gomo-wiz-field">
                      <label>Largura do desenho: {fanArtworkScaleX}%</label>
                      <input
                        type="range"
                        min={20}
                        max={200}
                        value={fanArtworkScaleX}
                        onChange={(e) => setFanArtworkScaleX(Number(e.target.value))}
                      />
                    </div>

                    <div className="gomo-wiz-field">
                      <label>Altura / tamanho do desenho: {fanArtworkScaleY}%</label>
                      <input
                        type="range"
                        min={20}
                        max={200}
                        value={fanArtworkScaleY}
                        onChange={(e) => setFanArtworkScaleY(Number(e.target.value))}
                      />
                    </div>

                    <div className="gomo-wiz-field">
                      <label>Posição horizontal: {fanArtworkOffsetX > 0 ? `+${fanArtworkOffsetX}` : fanArtworkOffsetX}%</label>
                      <input
                        type="range"
                        min={-50}
                        max={50}
                        value={fanArtworkOffsetX}
                        onChange={(e) => setFanArtworkOffsetX(Number(e.target.value))}
                      />
                    </div>

                    <div className="gomo-wiz-field">
                      <label>Posição vertical: {fanArtworkOffsetY > 0 ? `+${fanArtworkOffsetY}` : fanArtworkOffsetY}%</label>
                      <input
                        type="range"
                        min={-50}
                        max={50}
                        value={fanArtworkOffsetY}
                        onChange={(e) => setFanArtworkOffsetY(Number(e.target.value))}
                      />
                    </div>
                    </>
                    )}

                    <label className="gomo-wiz-check" style={{ fontSize: '0.76rem' }}>
                      <input
                        type="checkbox"
                        checked={fanArtworkRepeat}
                        onChange={(e) => setFanArtworkRepeat(e.target.checked)}
                      />
                      Repetir a imagem nos demais gomos
                    </label>

                    <div
                      style={{
                        borderTop: '1px solid #222d3f',
                        paddingTop: 8,
                        marginTop: 2,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <label className="gomo-wiz-check" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={fanArtworkOutlineOnly}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setFanArtworkOutlineOnly(checked);
                            if (checked) setFanArtworkVectorize(true);
                          }}
                        />
                        Apenas traços (sem cor — risco p/ plotter)
                      </label>

                      {fanArtworkOutlineOnly && (
                        <div className="gomo-wiz-field">
                          <label>Espessura do traço: {fanArtworkOutlineWidth}</label>
                          <input
                            type="range"
                            min={1}
                            max={5}
                            step={1}
                            value={fanArtworkOutlineWidth}
                            onChange={(e) => setFanArtworkOutlineWidth(Number(e.target.value))}
                          />
                        </div>
                      )}

                      <label className="gomo-wiz-check" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={fanArtworkVectorize}
                          onChange={(e) => setFanArtworkVectorize(e.target.checked)}
                        />
                        Vetorizar imagem (cores chapadas)
                      </label>

                      {fanArtworkVectorize && (
                        <>
                          <div className="gomo-wiz-field">
                            <label style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>Quantidade de cores: {fanArtworkColorCount}</span>
                              {vectorizingArtwork && <Loader2 size={13} className="spin" />}
                            </label>
                            <input
                              type="range"
                              min={2}
                              max={16}
                              value={fanArtworkColorCount}
                              onChange={(e) => {
                                setFanArtworkColorCount(Number(e.target.value));
                                setFanArtworkColorOverrides({});
                              }}
                            />
                          </div>

                          <div className="gomo-wiz-field">
                            <label>Suavização do traço: {fanArtworkSmooth.toFixed(1)}</label>
                            <input
                              type="range"
                              min={0}
                              max={4}
                              step={0.5}
                              value={fanArtworkSmooth}
                              onChange={(e) => setFanArtworkSmooth(Number(e.target.value))}
                            />
                          </div>

                          <div className="gomo-wiz-field">
                            <label>Remover manchas / sombras (VTracer): {fanArtworkSpeckle} px</label>
                            <input
                              type="range"
                              min={4}
                              max={100}
                              step={4}
                              value={fanArtworkSpeckle}
                              onChange={(e) => setFanArtworkSpeckle(Number(e.target.value))}
                            />
                          </div>

                          <label className="gomo-wiz-check" style={{ fontSize: '0.76rem' }}>
                            <input
                              type="checkbox"
                              checked={fanArtworkContours}
                              onChange={(e) => setFanArtworkContours(e.target.checked)}
                            />
                            Mostrar linhas de contorno (preto)
                          </label>

                          {fanArtworkPalette.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  fontSize: '0.74rem',
                                  color: '#94a3b8',
                                }}
                              >
                                <span>Cores da arte (clique p/ trocar ou ocultar)</span>
                                {Object.keys(fanArtworkColorOverrides).length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setFanArtworkColorOverrides({})}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: '#38bdf8',
                                      fontSize: '0.72rem',
                                      cursor: 'pointer',
                                      padding: 0,
                                    }}
                                  >
                                    Restaurar
                                  </button>
                                )}
                              </div>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {fanArtworkPalette.map((hex, idx) => {
                                  const override = fanArtworkColorOverrides[idx];
                                  const isHidden = override === 'transparent';
                                  const activeHex = !isHidden && override ? override : hex;
                                  return (
                                    <div
                                      key={idx}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        padding: '3px 5px',
                                        borderRadius: 6,
                                        background: '#0b1220',
                                        border: '1px solid #243247',
                                      }}
                                    >
                                      <input
                                        type="color"
                                        title={`Trocar cor ${idx + 1}`}
                                        value={activeHex}
                                        disabled={isHidden}
                                        onChange={(e) =>
                                          setFanArtworkColorOverrides((prev) => ({
                                            ...prev,
                                            [idx]: e.target.value,
                                          }))
                                        }
                                        style={{
                                          width: 22,
                                          height: 22,
                                          padding: 0,
                                          border: 'none',
                                          background: 'transparent',
                                          cursor: isHidden ? 'not-allowed' : 'pointer',
                                          opacity: isHidden ? 0.3 : 1,
                                        }}
                                      />
                                      <button
                                        type="button"
                                        title={isHidden ? 'Mostrar esta cor' : 'Remover/ocultar esta cor (ex.: fundo)'}
                                        onClick={() =>
                                          setFanArtworkColorOverrides((prev) => {
                                            const next = { ...prev };
                                            if (next[idx] === 'transparent') {
                                              delete next[idx];
                                            } else {
                                              next[idx] = 'transparent';
                                            }
                                            return next;
                                          })
                                        }
                                        style={{
                                          background: 'transparent',
                                          border: 'none',
                                          color: isHidden ? '#f87171' : '#94a3b8',
                                          fontSize: '0.7rem',
                                          cursor: 'pointer',
                                          padding: '0 2px',
                                        }}
                                      >
                                        {isHidden ? 'Off' : '✕'}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="gomo-wiz-desc" style={{ marginTop: 4 }}>
                {lequeLayout.totalSectors} {lequeLayout.totalSectors === 1 ? 'setor' : 'setores'} ·{' '}
                {taqSettings.smooth
                  ? 'Leque riscado (sem tacos)'
                  : `${lequeLayout.totalTacos.toLocaleString('pt-BR')} tacos (identidades originais)`}
              </div>

              {isLequeLiso ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <button
                    type="button"
                    className="gomo-wiz-btn primary"
                    onClick={() => setStep('preview3d')}
                  >
                    <Box size={15} />
                    Visualizar no Balão 3D →
                  </button>
                  <button
                    type="button"
                    className="gomo-wiz-btn"
                    onClick={() => setStep('print')}
                  >
                    Continuar direto para impressão →
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="gomo-wiz-btn primary"
                  onClick={() => setStep('print')}
                >
                  Continuar para impressão
                </button>
              )}
            </>
          )}

          {/* STEP 5 SIDEBAR: CONFERÊNCIA 3D */}
          {step === 'preview3d' && (
            <>
              <div className="gomo-wiz-desc">
                Esquerdo: girar · Direito: mover · Roda: zoom.
                {isLeque && fanArtwork
                  ? ' Confira a arte do leque aplicada em toda a volta do balão 3D.'
                  : ' As linhas laranjas mostram os cortes dos cones.'}
              </div>

              <div className="gomo-wiz-field">
                <label>Projeção da câmera</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                  <button
                    type="button"
                    className={`gomo-wiz-method-btn ${camera3dMode === 'perspective' ? 'active' : ''}`}
                    onClick={() => setCamera3dMode('perspective')}
                  >
                    Cheio (Persp.)
                  </button>
                  <button
                    type="button"
                    className={`gomo-wiz-method-btn ${camera3dMode === 'orthographic' ? 'active' : ''}`}
                    onClick={() => setCamera3dMode('orthographic')}
                  >
                    Silhueta (Orto)
                  </button>
                </div>
              </div>

              {isLeque && fanArtwork ? (
                <div className="gomo-wiz-card" style={{ gap: 8 }}>
                  <span className="gomo-wiz-card-title" style={{ margin: 0 }}>
                    Camadas da arte no balão 3D
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {(
                      [
                        { id: 'color', label: 'Cores da arte', icon: Palette },
                        { id: 'outline', label: 'Contornos da arte', icon: PenTool },
                        { id: 'both', label: 'Cores + contornos', icon: Layers },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        className={`gomo-wiz-method-btn ${fanArtViewMode === id ? 'active' : ''}`}
                        style={{ display: 'flex', alignItems: 'center', gap: 7, justifyContent: 'flex-start', padding: '7px 10px' }}
                        onClick={() => setFanArtViewMode(id)}
                      >
                        <Icon size={14} />
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="gomo-wiz-field">
                  <label>Visualização</label>
                  <select value={style3dId} onChange={(e) => setStyle3dId(e.target.value)}>
                    {STYLES_3D.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.78rem', color: '#cbd5e1', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={show3dGores}
                    onChange={(e) => setShow3dGores(e.target.checked)}
                  />
                  Mostrar linhas dos gomos
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.78rem', color: '#cbd5e1', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={show3dCones}
                    onChange={(e) => setShow3dCones(e.target.checked)}
                  />
                  Mostrar linhas dos cones
                </label>
                {!taqSettings.smooth && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.78rem', color: '#cbd5e1', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={show3dTacoGrid}
                      onChange={(e) => setShow3dTacoGrid(e.target.checked)}
                    />
                    Mostrar grade dos tacos no 3D
                  </label>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.78rem', color: '#cbd5e1', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={spin3d}
                    onChange={(e) => setSpin3d(e.target.checked)}
                  />
                  Girar lentamente
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '42px 1fr 42px', gap: 6 }}>
                <button type="button" className="gomo-wiz-btn" onClick={() => adjust3dZoom(1.2)}>
                  <ZoomOut size={15} />
                </button>
                <button type="button" className="gomo-wiz-btn" onClick={reset3dView}>
                  Enquadrar · {zoom3dPct}%
                </button>
                <button type="button" className="gomo-wiz-btn" onClick={() => adjust3dZoom(0.82)}>
                  <ZoomIn size={15} />
                </button>
              </div>

              <div className="gomo-wiz-card" style={{ gap: 8 }}>
                <span className="gomo-wiz-card-title" style={{ margin: 0 }}>Logo na prévia 3D</span>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                  {(
                    [
                      ['right', 'Lado direito'],
                      ['left', 'Lado esquerdo'],
                      ['bottom', 'Parte de baixo'],
                      ['top', 'Parte de cima'],
                    ] as const
                  ).map(([posId, posLabel]) => (
                    <button
                      key={posId}
                      type="button"
                      className={`gomo-wiz-method-btn ${logo3dPos === posId ? 'active' : ''}`}
                      onClick={() => setLogo3dPos(posId)}
                    >
                      {posLabel}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className={`gomo-wiz-method-btn ${logo3dPos === 'none' ? 'active' : ''}`}
                  onClick={() => setLogo3dPos('none')}
                >
                  Sem logo na tela 3D
                </button>

                {logo3dPos !== 'none' && (
                  <>
                    <div className="gomo-wiz-field" style={{ marginTop: 2 }}>
                      <label>Tamanho da logo: {logo3dSize} px</label>
                      <input
                        type="range"
                        min={50}
                        max={220}
                        value={logo3dSize}
                        onChange={(e) => setLogo3dSize(Number(e.target.value))}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 5 }}>
                      <button
                        type="button"
                        className={`gomo-wiz-method-btn ${watermarkMode === 'system' ? 'active' : ''}`}
                        onClick={() => setWatermarkMode('system')}
                      >
                        Logo do sistema
                      </button>
                      <button
                        type="button"
                        className={`gomo-wiz-method-btn ${watermarkMode === 'none' ? 'active' : ''}`}
                        onClick={() => setWatermarkMode('none')}
                      >
                        Sem logo
                      </button>
                      <button
                        type="button"
                        className={`gomo-wiz-method-btn ${watermarkMode === 'custom' ? 'active' : ''}`}
                        onClick={() => setWatermarkMode('custom')}
                      >
                        Minha logo
                      </button>
                    </div>
                    {useCustomLogo && !customLogoData && (
                      <label
                        className="gomo-wiz-btn"
                        style={{ cursor: 'pointer', textAlign: 'center', margin: 0 }}
                      >
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          style={{ display: 'none' }}
                          disabled={uploadingLogo}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void handleUploadCustomLogo(f);
                          }}
                        />
                        {uploadingLogo ? <Loader2 size={14} className="spin" /> : <ImagePlus size={14} />}
                        Enviar minha logo
                      </label>
                    )}
                  </>
                )}
              </div>

              <button
                type="button"
                className="gomo-wiz-btn primary"
                onClick={() => setStep('print')}
              >
                Continuar para impressão →
              </button>
            </>
          )}

          {/* STEP 6 SIDEBAR: IMPRESSÃO (Leque Sheet OR Escala Real 1:1 Gomos Separados) */}
          {step === 'print' && isLeque && (
            <>
              <div className="gomo-wiz-field">
                <label>Modo de impressão</label>
                <select
                  value={fanPrintMode}
                  onChange={(e) => setFanPrintMode(e.target.value as FanPrintMode)}
                >
                  <option value="sheet">Encaixe na folha (A0–A4)</option>
                  <option value="real1to1">Escala Real 1:1 ({geom.gomos} gomos separados)</option>
                </select>
              </div>

              {fanPrintMode === 'sheet' ? (
                <>
                  <div className="gomo-wiz-field">
                    <label>Formato da folha</label>
                    <select value={fanPaper} onChange={(e) => setFanPaper(e.target.value as FanPaperPreset)}>
                      {(Object.keys(FAN_PAPER_SIZES) as Array<Exclude<FanPaperPreset, 'custom'>>).map((k) => (
                        <option key={k} value={k}>
                          {FAN_PAPER_SIZES[k].label}
                        </option>
                      ))}
                      <option value="custom">Personalizado</option>
                    </select>
                  </div>

                  {fanPaper === 'custom' && (
                    <div className="gomo-wiz-two">
                      <div className="gomo-wiz-field">
                        <label>Largura (cm)</label>
                        <NumericInput min={10} max={300} value={fanCustomW} onChange={setFanCustomW} />
                      </div>
                      <div className="gomo-wiz-field">
                        <label>Altura (cm)</label>
                        <NumericInput min={10} max={300} value={fanCustomH} onChange={setFanCustomH} />
                      </div>
                    </div>
                  )}

                  <div className="gomo-wiz-field">
                    <label style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Escala da impressão</span>
                      <strong style={{ color: '#ff9924' }}>{fanScalePct}%</strong>
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={1}
                      value={fanScalePct}
                      onChange={(e) => setFanScalePct(Number(e.target.value))}
                    />
                    <small style={{ color: '#94a3b8', fontSize: '0.72rem' }}>
                      100% = encaixe máximo na folha {fmt(fanPaperDims.w, 1)} × {fmt(fanPaperDims.h, 1)} cm.
                    </small>
                  </div>

                  <div className="gomo-wiz-field">
                    <label>Espaço entre setores (cm)</label>
                    <NumericInput min={0} max={10} value={fanGapCm} onChange={setFanGapCm} />
                  </div>

                  <div className="gomo-wiz-card">
                    <div className="gomo-wiz-metric">
                      <span>Tipo / Estilo</span>
                      <strong>
                        {fanType === 'real' ? 'Leque Real' : 'Leque Reto'} · {taqSettings.smooth ? 'Liso' : 'Taqueado'}
                      </strong>
                    </div>
                    <div className="gomo-wiz-metric">
                      <span>Folha</span>
                      <strong>
                        {fmt(fanPaperDims.w, 1)} × {fmt(fanPaperDims.h, 1)} cm
                      </strong>
                    </div>
                    <div className="gomo-wiz-metric highlight">
                      <span>Setores / Escala no papel</span>
                      <strong>
                        {lequeLayout.totalSectors} setores · {fmt(lequeSheetPlan.effectiveScale * 100, 1)}%
                      </strong>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="gomo-wiz-field">
                    <label>Largura da bobina (cm)</label>
                    <NumericInput
                      min={1}
                      max={300}
                      value={rollWidthCm}
                      onChange={(val) => {
                        if (val < minRollWidthCm) {
                          setRollWidthError(
                            `A bobina não pode ser menor que ${fmt(minRollWidthCm, 1)} cm (largura máx. do gomo: ${fmt(geom.dimensions.larguraMaxGomoCm, 2)} cm + margens).`
                          );
                          setRollWidthCm(minRollWidthCm);
                        } else {
                          setRollWidthError(null);
                          setRollWidthCm(val);
                        }
                      }}
                    />
                    {rollWidthError && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: '0.74rem',
                          color: '#fca5a5',
                          background: 'rgba(239, 68, 68, 0.14)',
                          border: '1px solid rgba(239, 68, 68, 0.45)',
                          borderRadius: 6,
                          padding: '6px 8px',
                        }}
                      >
                        {rollWidthError}
                      </div>
                    )}
                  </div>

                  <div className="gomo-wiz-field">
                    <label>Espaçamento entre gomos (cm)</label>
                    <NumericInput min={0.5} max={15} value={fanRealGapCm} onChange={setFanRealGapCm} />
                  </div>

                  {fanArtwork && (
                    <label className="gomo-wiz-check" style={{ fontSize: '0.78rem' }}>
                      <input
                        type="checkbox"
                        checked={fanRealOnlyArtworkGores}
                        onChange={(e) => setFanRealOnlyArtworkGores(e.target.checked)}
                      />
                      Imprimir apenas os {fanArtwork.goreSpan} gomos da imagem
                    </label>
                  )}

                  <div className="gomo-wiz-card">
                    <div className="gomo-wiz-metric">
                      <span>Gomos separados</span>
                      <strong>
                        {lequeReal1to1Plan.placements.length} gomos ({lequeReal1to1Plan.goresPerRow} por linha)
                      </strong>
                    </div>
                    <div className="gomo-wiz-metric">
                      <span>Bobina / Comprimento</span>
                      <strong>
                        {fmt(lequeReal1to1Plan.rollWidthCm, 1)} cm × {fmt(lequeReal1to1Plan.totalLengthCm / 100, 2)} m
                      </strong>
                    </div>
                    <div className="gomo-wiz-metric highlight">
                      <span>Escala</span>
                      <strong>1:1 (tamanho real)</strong>
                    </div>
                  </div>
                </>
              )}

              {(fanArtworkSrc || lequeCadConfig.curves.length > 0) && (
                <div className="gomo-wiz-card" style={{ gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="gomo-wiz-card-title" style={{ margin: 0 }}>
                      Estilo do desenho na impressão
                    </span>
                    {vectorizingArtwork && <Loader2 size={13} className="spin" />}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 5 }}>
                    <button
                      type="button"
                      className={`gomo-wiz-method-btn ${fanPrintArtStyle === 'color' ? 'active' : ''}`}
                      style={{ fontSize: '0.73rem', padding: '7px 4px' }}
                      onClick={() => {
                        setFanPrintArtStyle('color');
                        setFanArtworkOutlineOnly(false);
                      }}
                    >
                      Colorido
                    </button>
                    <button
                      type="button"
                      className={`gomo-wiz-method-btn ${fanPrintArtStyle === 'outline' ? 'active' : ''}`}
                      style={{ fontSize: '0.73rem', padding: '7px 4px' }}
                      onClick={() => {
                        setFanPrintArtStyle('outline');
                        setFanArtworkVectorize(true);
                      }}
                    >
                      Apenas traço
                    </button>
                    <button
                      type="button"
                      className={`gomo-wiz-method-btn ${fanPrintArtStyle === 'risk_seams' ? 'active' : ''}`}
                      style={{ fontSize: '0.73rem', padding: '7px 4px' }}
                      onClick={() => {
                        setFanPrintArtStyle('risk_seams');
                        lastAutoImportSigRef.current = '';
                        setLequeCadConfig((p) => ({
                          ...p,
                          artSeamEnabled: true,
                          artSeamOnVectorPaths: true,
                          artSeamSide: p.artSeamSide === 'none' ? 'both' : p.artSeamSide,
                        }));
                      }}
                    >
                      Apenas risco (bainhas)
                    </button>
                  </div>
                  {fanPrintArtStyle === 'color' && (
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        cursor: 'pointer',
                        fontSize: '0.74rem',
                        color: '#cbd5e1',
                        marginTop: 2,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={fanPrintIncludeDrawingSeams}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setFanPrintIncludeDrawingSeams(checked);
                          if (checked) {
                            lastAutoImportSigRef.current = '';
                            setLequeCadConfig((p) => ({
                              ...p,
                              artSeamEnabled: true,
                              artSeamOnVectorPaths: true,
                              artSeamSide: p.artSeamSide === 'none' ? 'both' : p.artSeamSide,
                            }));
                          }
                        }}
                      />
                      <span>Incluir contornos e bainhas do desenho por cima</span>
                    </label>
                  )}
                  {fanPrintArtStyle === 'outline' && (
                    <div className="gomo-wiz-field" style={{ marginTop: 2 }}>
                      <label>Espessura do traço: {fanArtworkOutlineWidth}</label>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        step={1}
                        value={fanArtworkOutlineWidth}
                        onChange={(e) => setFanArtworkOutlineWidth(Number(e.target.value))}
                      />
                    </div>
                  )}
                  <small style={{ color: '#94a3b8', fontSize: '0.72rem', lineHeight: 1.35 }}>
                    {fanPrintArtStyle === 'risk_seams'
                      ? 'Fundo branco limpo com somente os contornos automáticos/manuais, linhas da bainha (divisa + Lado A azul + Lado B laranja), nomes das cores e bainhas do molde.'
                      : fanPrintArtStyle === 'outline'
                        ? 'Imprime somente o traço simples em preto sobre fundo branco (sem preenchimento e sem bainhas duplas).'
                        : 'Imprime o desenho colorido preenchido (com ou sem as linhas da bainha por cima).'}
                  </small>
                </div>
              )}

              {renderWatermarkCard()}

              <button
                type="button"
                className="gomo-wiz-btn primary"
                disabled={exportingPdf}
                onClick={() => void handleDownloadLequePdf()}
              >
                {exportingPdf ? <Loader2 size={15} className="spin" /> : <Printer size={15} />}
                {exportingPdf ? 'Gerando PDF...' : 'Salvar em PDF para impressão'}
              </button>

              <button
                type="button"
                className="gomo-wiz-btn"
                onClick={() => {
                  setMailError(null);
                  setMailSuccess(null);
                  setMailMessage(
                    fanPrintMode === 'real1to1'
                      ? `Olá! Segue em anexo o molde com os ${geom.gomos} gomos separados em escala real 1:1 (${taqSettings.smooth ? 'Liso' : 'Taqueado'}).\n• Projeto: ${projectName}\n• Bobina: ${fmt(lequeReal1to1Plan.rollWidthCm, 1)} cm × ${fmt(lequeReal1to1Plan.totalLengthCm, 1)} cm\n• Imprimir em 100% (sem ajustar à página).\nEnviado por: ${user?.name || 'Alisson Projetos'}`
                      : `Olá! Segue em anexo o leque (${taqSettings.smooth ? 'Liso' : 'Taqueado'}) para impressão.\n• Projeto: ${projectName}\n• Folha: ${fmt(fanPaperDims.w, 1)} × ${fmt(fanPaperDims.h, 1)} cm · ${lequeLayout.totalSectors} setores\n• Imprimir em preto e branco, mantendo todas as linhas e margens.\nEnviado por: ${user?.name || 'Alisson Projetos'}`
                  );
                  setMailModalOpen(true);
                }}
              >
                <Mail size={15} />
                Enviar para gráfica ou cliente
              </button>

              <button
                type="button"
                className="gomo-wiz-btn"
                onClick={() => setProvidersModalOpen(true)}
              >
                <Printer size={15} />
                Quem imprime este molde ({printProviders.filter((p) => p.servicos.includes(isLeque ? 'impressao_molde_riscado' : 'impressao_molde_taqueado')).length})
              </button>

              <button
                type="button"
                className="gomo-wiz-btn"
                disabled={savingMold}
                onClick={() => void handleSaveMoldToGallery()}
              >
                {savingMold ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                Salvar na galeria de moldes
              </button>
            </>
          )}

          {step === 'print' && !isLeque && (
            <>
              <div className="gomo-wiz-field">
                <label>Largura da bobina (cm)</label>
                <NumericInput
                  min={1}
                  max={300}
                  value={rollWidthCm}
                  onChange={(val) => {
                    if (val < minRollWidthCm) {
                      setRollWidthError(
                        `A bobina não pode ser menor que ${fmt(minRollWidthCm, 1)} cm (largura máx. do gomo: ${fmt(geom.dimensions.larguraMaxGomoCm, 2)} cm + margens), senão corta o desenho do molde.`
                      );
                      setRollWidthCm(minRollWidthCm);
                    } else {
                      setRollWidthError(null);
                      setRollWidthCm(val);
                    }
                  }}
                />
                {rollWidthError && (
                  <div
                    style={{
                      marginTop: 6,
                      padding: '7px 9px',
                      borderRadius: 6,
                      background: 'rgba(239, 68, 68, 0.14)',
                      border: '1px solid rgba(239, 68, 68, 0.45)',
                      color: '#fca5a5',
                      fontSize: '0.74rem',
                      lineHeight: 1.35,
                    }}
                  >
                    {rollWidthError}
                  </div>
                )}
              </div>

              <div className="gomo-wiz-field">
                <label>Tipo de impressão</label>
                <select
                  value={effectivePrintMode}
                  onChange={(e) => {
                    const v = e.target.value as PlotPrintMode;
                    setPrintByModules(v === 'modules');
                    setPrintMode(v);
                  }}
                >
                  <option value="economy">Economizar Papel</option>
                  <option value="whole">Gomo inteiro (sem divisão)</option>
                </select>
              </div>

              {effectivePrintMode !== 'whole' && (
                <div className="gomo-wiz-field">
                  <label>Bainha de união das peças (cm)</label>
                  <NumericInput
                    min={0}
                    max={5}
                    value={joinAllowanceCm}
                    onChange={setJoinAllowanceCm}
                  />
                </div>
              )}

              <div className="gomo-wiz-card">
                <div className="gomo-wiz-metric">
                  <span>Largura disponível</span>
                  <strong>{fmt(plotLayout.usableWidthCm, 0)} cm</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Comprimento de papel</span>
                  <strong>
                    {fmt(plotLayout.totalLengthCm, 1)} cm ({fmt(plotLayout.totalLengthCm / 100, 2)} m)
                  </strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Escala</span>
                  <strong>1:1 (tamanho real)</strong>
                </div>
                <div className="gomo-wiz-metric">
                  <span>Bainha lateral / Tacos</span>
                  <strong>
                    {fmt(geom.bainhaLateralCm, 1)} cm / {fmt(taqSettings.bainhaTacoCm, 1)} cm
                  </strong>
                </div>
                <div className="gomo-wiz-metric highlight">
                  <span>Peças / Economia</span>
                  <strong>
                    {plotLayout.placed.length} peças
                    {plotLayout.savedMeters > 0.01 ? ` · -${fmt(plotLayout.savedMeters, 2)} m` : ''}
                  </strong>
                </div>
                <small style={{ color: '#94a3b8', fontSize: '0.71rem', marginTop: 4 }}>
                  Espaçamento: {fmt(plotLayout.gapCm, 1)} cm · Imprima em 100% (sem ajustar à página).
                </small>
              </div>

              {/* Marca d'água no molde: Logo do sistema (grátis) ou Logo do cliente (1 crédito/molde) */}
              {renderWatermarkCard()}

              <button
                type="button"
                className="gomo-wiz-btn primary"
                disabled={exportingPdf}
                onClick={() => void handleDownloadPlotterPdf()}
              >
                {exportingPdf ? <Loader2 size={15} className="spin" /> : <Printer size={15} />}
                {exportingPdf ? 'Gerando PDF...' : 'Salvar em PDF para impressão'}
              </button>

              <button
                type="button"
                className="gomo-wiz-btn"
                onClick={() => {
                  setMailError(null);
                  setMailSuccess(null);
                  setMailMessage(
                    `Olá! Segue em anexo o molde para impressão em plotter.\n• Projeto: ${projectName}\n• Escala real 1:1 (100% do tamanho do PDF)\n• Bobina: ${fmt(plotLayout.rollWidthCm, 1)} cm de largura · Comprimento: ${fmt(plotLayout.totalLengthCm, 1)} cm\n• Imprimir em preto e branco, mantendo todas as linhas e margens.\n• NÃO ajustar à página, reduzir, ampliar ou alterar proporções.\nEnviado por: ${user?.name || 'Alisson Projetos'}`
                  );
                  setMailModalOpen(true);
                }}
              >
                <Mail size={15} />
                Enviar para gráfica ou cliente
              </button>

              <button
                type="button"
                className="gomo-wiz-btn"
                onClick={() => setProvidersModalOpen(true)}
              >
                <Printer size={15} />
                Quem imprime este molde ({printProviders.filter((p) => p.servicos.includes(isLeque ? 'impressao_molde_riscado' : 'impressao_molde_taqueado')).length})
              </button>

              <button
                type="button"
                className="gomo-wiz-btn"
                disabled={savingMold}
                onClick={() => void handleSaveMoldToGallery()}
              >
                {savingMold ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                Salvar na galeria de moldes
              </button>
            </>
          )}
        </aside>

        {/* RIGHT CANVAS / VIEWPORT */}
        <section className="gomo-wiz-canvas-wrap">
          <div className="gomo-wiz-canvas-head">
            <span>
              {step === 'measures' && `Tabela do gomo (${geom.stations.length} pontos · ${fmt(geom.lengthCm, 0)} cm · ${geom.gomos} gomos)`}
              {step === 'conference' && 'Gomo e silhueta'}
              {step === 'tacos' && (taqSettings.smooth ? 'Gomo sem taqueamento' : 'Gomo taqueado')}
              {step === 'cones' && (printByModules ? 'Divisão dos módulos' : 'Divisão dos cones')}
              {step === 'fan' && (isLequeLiso ? 'Arte & Montagem do leque' : 'Montagem do leque')}
              {step === 'preview3d' && (isLeque && fanArtwork ? 'Balão 3D com a arte do leque' : 'Molde 3D')}
              {step === 'print' && (isLeque ? 'Prévia de impressão do leque' : 'Prévia de impressão (Escala 1:1)')}
            </span>

            {(step === 'conference' ||
              step === 'tacos' ||
              step === 'cones' ||
              step === 'fan' ||
              step === 'print') && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                  onClick={() =>
                    step === 'fan' || (step === 'print' && isLeque)
                      ? lequeCanvasRef.current?.zoomBy(1 / 1.35)
                      : step === 'tacos'
                        ? tacoCanvasRef.current?.zoomBy(1.28)
                        : panZoomRef.current?.zoomBy(1.28)
                  }
                  title="Afastar"
                >
                  <ZoomOut size={13} />
                </button>
                {(step === 'fan' || (step === 'print' && isLeque)) && (
                  <input
                    type="range"
                    min={50}
                    max={5000}
                    step={25}
                    value={Math.max(50, Math.min(5000, lequeZoomPct))}
                    onChange={(e) => lequeCanvasRef.current?.setZoomPct(Number(e.target.value))}
                    title={`Zoom do leque (${lequeZoomPct}%)`}
                    style={{ width: 98, accentColor: '#f59e0b' }}
                  />
                )}
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                  onClick={() =>
                    step === 'fan' || (step === 'print' && isLeque)
                      ? lequeCanvasRef.current?.fit()
                      : step === 'tacos'
                        ? tacoCanvasRef.current?.reset()
                        : panZoomRef.current?.reset()
                  }
                >
                  <Maximize2 size={13} />{' '}
                  {step === 'fan' || (step === 'print' && isLeque) ? `${lequeZoomPct}% · Enquadrar` : 'Enquadrar'}
                </button>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                  onClick={() =>
                    step === 'fan' || (step === 'print' && isLeque)
                      ? lequeCanvasRef.current?.zoomBy(1.35)
                      : step === 'tacos'
                        ? tacoCanvasRef.current?.zoomBy(0.78)
                        : panZoomRef.current?.zoomBy(0.78)
                  }
                  title="Aproximar"
                >
                  <ZoomIn size={13} />
                </button>
              </div>
            )}
          </div>

          {/* STEP 1 VIEWPORT: TABLE */}
          {step === 'measures' && (
            <div className="gomo-wiz-table-scroll">
              <table className="gomo-wiz-table">
                <thead>
                  <tr>
                    <th>Ponto</th>
                    <th>Altura incremental (cm)</th>
                    <th>Altura acumulada (cm)</th>
                    <th>Largura/2 com bainha (cm)</th>
                  </tr>
                </thead>
                <tbody>
                  {geom.stations.map((s) => (
                    <tr key={s.index}>
                      <td>{s.index}</td>
                      <td>{s.index === 1 ? '0,00' : fmt(s.dL)}</td>
                      <td>{fmt(s.y)}</td>
                      <td>{fmt(s.halfWithSeamCm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* STEP 2 VIEWPORT: GOMO + SILHOUETTE */}
          {step === 'conference' && (
            <div className="gomo-wiz-canvas-stage" style={{ padding: 0, overflow: 'hidden' }}>
              {(() => {
                const gW = geom.maxHalfWithSeamCm * 2;
                const sW = geom.dimensions.larguraCheioCm;
                const maxH = Math.max(geom.lengthCm, geom.dimensions.alturaCheioCm);
                const gap = Math.max(40, sW * 0.18);
                const silCenterX = gW / 2 + gap + sW / 2;
                const minX = -gW / 2 - 25;
                const totalW = gW + gap + sW + 50;
                return (
                  <PanZoomSvg ref={panZoomRef} baseBox={[minX, -maxH - 25, totalW, maxH + 50]}>
                    {/* Gomo real on the left */}
                    <path
                      d={gomoSvgPath}
                      fill="#1b2638"
                      stroke="#cbd5e1"
                      strokeWidth={1.6}
                      vectorEffect="non-scaling-stroke"
                    />
                    {geom.stations.map((s) => (
                      <line
                        key={`g-${s.index}`}
                        x1={-s.halfWithSeamCm}
                        y1={-s.y}
                        x2={s.halfWithSeamCm}
                        y2={-s.y}
                        stroke="#64748b"
                        strokeOpacity={0.38}
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}

                    {/* Silhouette on the right */}
                    <g transform={`translate(${silCenterX}, 0)`}>
                      <path
                        d={silhouetteSvgPath}
                        fill="#192334"
                        stroke="#e2e8f0"
                        strokeWidth={1.8}
                        vectorEffect="non-scaling-stroke"
                      />
                      {geom.stations.map((s) => (
                        <line
                          key={`s-${s.index}`}
                          x1={-s.radiusCm}
                          y1={-s.zCm}
                          x2={s.radiusCm}
                          y2={-s.zCm}
                          stroke="#64748b"
                          strokeOpacity={0.38}
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                        />
                      ))}

                      {showDiagWarnings &&
                        diagnostic.warnings.map((w, idx) => (
                          <circle
                            key={idx}
                            cx={geom.radiusAtY(w.y)}
                            cy={-w.z}
                            r={maxH * 0.012}
                            fill="#ef4444"
                          />
                        ))}
                    </g>
                  </PanZoomSvg>
                );
              })()}
            </div>
          )}

          {/* STEP 3 VIEWPORT: TAQUEAMENTO + INLINE MODULE EDITOR */}
          {step === 'tacos' && (
            <div className={`gomo-wiz-taco-stage ${editingModules && taq.modules.length > 0 ? 'with-modules' : ''}`}>
              {editingModules && taq.modules.length > 0 && (
                <div className="gomo-wiz-mod-rail">
                  <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginBottom: 4 }}>
                    Ajuste a quantidade de tacos na largura de cada módulo (do bico para a boca):
                  </div>
                  {taq.modules
                    .slice()
                    .reverse()
                    .map((mod) => (
                      <div key={mod.id} className="gomo-wiz-mod-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>Módulo {mod.id + 1} · {mod.cols} tacos</strong>
                          {taqSettings.moduleOverrides[mod.id] != null && (
                            <button
                              type="button"
                              title="Restaurar padrão"
                              style={{ background: 'transparent', border: 'none', color: '#f59e0b', cursor: 'pointer' }}
                              onClick={() =>
                                setTaqSettings((p) => {
                                  const next = { ...p.moduleOverrides };
                                  delete next[mod.id];
                                  return { ...p, moduleOverrides: next };
                                })
                              }
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={mod.maxCols}
                          value={mod.cols}
                          style={{ accentColor: '#2dd4bf' }}
                          onChange={(e) =>
                            setTaqSettings((p) => ({
                              ...p,
                              moduleOverrides: {
                                ...p.moduleOverrides,
                                [mod.id]: Number(e.target.value),
                              },
                            }))
                          }
                        />
                        <div style={{ color: '#38bdf8', fontSize: '0.72rem' }}>
                          {mod.rowCount} fileiras ({Math.round(mod.b - mod.a)} cm) · Taco ≈ {fmt(mod.sampleWidthCm, 2)} × {fmt(mod.sampleHeightCm, 2)} cm
                        </div>
                        {mod.id < taq.modules.length - 1 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4 }}>
                            <span style={{ fontSize: '0.7rem', color: '#86efac', flex: 1 }}>
                              Topo M{mod.id + 1} / M{mod.id + 2}:
                            </span>
                            <button
                              type="button"
                              title={`Diminuir Módulo ${mod.id + 1} (dar espaço ao Módulo ${mod.id + 2})`}
                              style={{
                                padding: '2px 7px',
                                fontSize: '0.72rem',
                                borderRadius: 5,
                                border: '1px solid #2e453b',
                                background: '#14241e',
                                color: '#e2e8f0',
                                cursor: 'pointer',
                              }}
                              onClick={() => {
                                const step = Math.max(1, (mod.b - mod.a) / Math.max(1, mod.rowCount));
                                setTaqSettings((p) => ({
                                  ...p,
                                  moduleCutsOverrides: {
                                    ...p.moduleCutsOverrides,
                                    [mod.id]: Number((mod.b - step).toFixed(1)),
                                  },
                                }));
                              }}
                            >
                              ▼
                            </button>
                            <button
                              type="button"
                              title={`Subir Módulo ${mod.id + 1} (pegar espaço do Módulo ${mod.id + 2})`}
                              style={{
                                padding: '2px 7px',
                                fontSize: '0.72rem',
                                borderRadius: 5,
                                border: '1px solid #2e453b',
                                background: '#14241e',
                                color: '#e2e8f0',
                                cursor: 'pointer',
                              }}
                              onClick={() => {
                                const step = Math.max(1, (mod.b - mod.a) / Math.max(1, mod.rowCount));
                                setTaqSettings((p) => ({
                                  ...p,
                                  moduleCutsOverrides: {
                                    ...p.moduleCutsOverrides,
                                    [mod.id]: Number((mod.b + step).toFixed(1)),
                                  },
                                }));
                              }}
                            >
                              ▲
                            </button>
                            {taqSettings.moduleCutsOverrides[mod.id] != null && (
                              <button
                                type="button"
                                title="Restaurar altura padrão"
                                style={{ background: 'transparent', border: 'none', color: '#f59e0b', cursor: 'pointer', padding: 0 }}
                                onClick={() =>
                                  setTaqSettings((p) => {
                                    const next = { ...p.moduleCutsOverrides };
                                    delete next[mod.id];
                                    return { ...p, moduleCutsOverrides: next };
                                  })
                                }
                              >
                                <RotateCcw size={12} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              )}

              <div className="gomo-wiz-canvas-stage" style={{ padding: 0, overflow: 'hidden' }}>
                <TacoCanvasViewport
                  ref={tacoCanvasRef}
                  geom={geom}
                  taq={taq}
                  bainhaTacoCm={taqSettings.bainhaTacoCm}
                  tipBlankCm={taqSettings.tipBlankCm}
                  smooth={taqSettings.smooth}
                  method={taqSettings.method}
                  freeModules={taqSettings.freeModules}
                  onFreeModuleChange={(id, patch) =>
                    setTaqSettings((p) => ({
                      ...p,
                      freeModules: p.freeModules.map((fm) => (fm.id === id ? { ...fm, ...patch } : fm)),
                    }))
                  }
                  onFreeModuleRemove={(id) =>
                    setTaqSettings((p) => ({
                      ...p,
                      freeModules: p.freeModules.length > 1 ? p.freeModules.filter((fm) => fm.id !== id) : p.freeModules,
                    }))
                  }
                  onFreeModuleAdd={() =>
                    setTaqSettings((p) => {
                      const last = p.freeModules[p.freeModules.length - 1];
                      return {
                        ...p,
                        freeModules: [
                          ...p.freeModules,
                          {
                            id: `fm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            heightCm: 50,
                            tacoHeightCm: last?.tacoHeightCm ?? 5,
                            cols: last?.cols ?? 2,
                          },
                        ],
                      };
                    })
                  }
                  editingModules={editingModules}
                  readOnly={iaCarlaActive}
                  moduleOverrides={taqSettings.moduleOverrides}
                  onModuleOverrideChange={(modId, cols) =>
                    setTaqSettings((p) => {
                      const next = { ...p.moduleOverrides };
                      if (cols == null) delete next[modId];
                      else next[modId] = cols;
                      return { ...p, moduleOverrides: next };
                    })
                  }
                  moduleCutsOverrides={taqSettings.moduleCutsOverrides}
                  onModuleBoundaryChange={(boundaryIdx, newY) =>
                    setTaqSettings((p) => {
                      const next = { ...p.moduleCutsOverrides };
                      if (newY == null) delete next[boundaryIdx];
                      else next[boundaryIdx] = newY;
                      return { ...p, moduleCutsOverrides: next };
                    })
                  }
                />
              </div>
            </div>
          )}

          {/* STEP 4 VIEWPORT: CONES DIAGRAM (Exploded silhouette with cone divisions) */}
          {step === 'cones' && (
            <div className="gomo-wiz-canvas-stage" style={{ padding: 0, overflow: 'hidden' }}>
              {(() => {
                const gW = geom.maxHalfWithSeamCm * 2;
                const sW = geom.dimensions.larguraCheioCm;
                const sH = Math.max(1, geom.dimensions.alturaCheioCm);
                const pieceGap = geom.lengthCm * 0.022;
                const totalExplodedH = geom.lengthCm + Math.max(0, conePieces.length - 1) * pieceGap;
                // Scale silhouette vertically to match exploded gomo height neatly (keeping aspect ratio!)
                const silScale = totalExplodedH / sH;
                const silScaledW = sW * silScale;
                const gap = Math.max(gW * 0.65, silScaledW * 0.14);
                const silCenterX = gW / 2 + gap + silScaledW / 2;
                const labelPadRight = Math.max(90, silScaledW * 0.42);
                const minX = -gW / 2 - gW * 0.25;
                const totalW = gW + gap + silScaledW + labelPadRight + gW * 0.4;
                const padY = totalExplodedH * 0.035;
                const bellyR = (geom.dimensions.larguraCheioCm / 2) * silScale;
                const xLeftAt = (y: number) =>
                  Math.min(geom.halfWidthAt(y), -geom.halfWidthAt(y) + geom.bainhaLateralCm);
                const xRightAt = (y: number) => geom.halfWidthAt(y);

                return (
                  <PanZoomSvg
                    ref={panZoomRef}
                    baseBox={[minX, -totalExplodedH - padY, totalW, totalExplodedH + padY * 2]}
                  >
                    {/* Left: separated cone pieces with full taco grid + green module dividers */}
                    {conePieces.map((piece, pIdx) => {
                      const yOffset = -pIdx * pieceGap;
                      const steps = 28;
                      const leftPts: string[] = [];
                      const rightPts: string[] = [];
                      const seamPts: string[] = [];
                      for (let s = 0; s <= steps; s++) {
                        const yy = piece.yStart + ((piece.yEnd - piece.yStart) * s) / steps;
                        const hw = geom.halfWidthAt(yy);
                        leftPts.push(`${(-hw).toFixed(2)},${(-yy).toFixed(2)}`);
                        rightPts.unshift(`${hw.toFixed(2)},${(-yy).toFixed(2)}`);
                        seamPts.push(`${xLeftAt(yy).toFixed(2)},${(-yy).toFixed(2)}`);
                      }
                      const piecePath = `M ${leftPts.join(' L ')} L ${rightPts.join(' L ')} Z`;
                      const seamPath = `M ${seamPts.join(' L ')}`;

                      const pieceRows = taqSettings.smooth
                        ? []
                        : taq.rows.filter(
                            (r) => r.b > piece.yStart + 1e-3 && r.a < piece.yEnd - 1e-3
                          );
                      const pieceModCuts = taqSettings.smooth
                        ? []
                        : taq.modules
                            .slice(0, -1)
                            .map((m) => m.b)
                            .filter((y) => y > piece.yStart + 0.5 && y < piece.yEnd - 0.5);

                      return (
                        <g key={piece.id} transform={`translate(0, ${yOffset})`}>
                          {/* Piece fill + purple outer contour */}
                          <path
                            d={piecePath}
                            fill="rgba(199, 125, 255, 0.05)"
                            stroke="#c77dff"
                            strokeWidth={1.4}
                            vectorEffect="non-scaling-stroke"
                          />
                          {/* Left lateral seam */}
                          {geom.bainhaLateralCm > 0 && (
                            <path
                              d={seamPath}
                              fill="none"
                              stroke="#c77dff"
                              strokeOpacity={0.75}
                              strokeWidth={1}
                              vectorEffect="non-scaling-stroke"
                            />
                          )}

                          {/* Taco grid inside this cone piece */}
                          {pieceRows.map((r, rIdx) => {
                            const ra = Math.max(piece.yStart, r.a);
                            const rb = Math.min(piece.yEnd, r.b);
                            const xLA = xLeftAt(ra);
                            const xRA = xRightAt(ra);
                            const xLB = xLeftAt(rb);
                            const xRB = xRightAt(rb);
                            const spanA = Math.max(0, xRA - xLA);
                            const spanB = Math.max(0, xRB - xLB);

                            return (
                              <g key={r.id}>
                                {r.a > piece.yStart + 0.2 && (
                                  <line
                                    x1={xLA}
                                    y1={-ra}
                                    x2={xRA}
                                    y2={-ra}
                                    stroke="#9d8ab8"
                                    strokeOpacity={0.72}
                                    strokeWidth={0.85}
                                    vectorEffect="non-scaling-stroke"
                                  />
                                )}
                                {Array.from({ length: Math.max(0, r.cols - 1) }, (_, cIdx) => {
                                  const frac = (cIdx + 1) / r.cols;
                                  return (
                                    <line
                                      key={cIdx}
                                      x1={xLA + frac * spanA}
                                      y1={-ra}
                                      x2={xLB + frac * spanB}
                                      y2={-rb}
                                      stroke="#aebfcf"
                                      strokeOpacity={0.72}
                                      strokeWidth={0.85}
                                      vectorEffect="non-scaling-stroke"
                                    />
                                  );
                                })}
                                {taq.triangular &&
                                  Array.from({ length: r.cols }, (_, c) => {
                                    const f0 = c / r.cols;
                                    const f1 = (c + 1) / r.cols;
                                    const bl: [number, number] = [xLA + f0 * spanA, -ra];
                                    const br: [number, number] = [xLA + f1 * spanA, -ra];
                                    const tr: [number, number] = [xLB + f1 * spanB, -rb];
                                    const tl: [number, number] = [xLB + f0 * spanB, -rb];
                                    return buildCellPatternSegments(
                                      taq.trianglePattern,
                                      bl,
                                      br,
                                      tr,
                                      tl,
                                      rIdx,
                                      c,
                                      taq.patternOptions
                                    ).map((seg, sIdx) => (
                                      <line
                                        key={`${c}-${sIdx}`}
                                        x1={seg.x0}
                                        y1={seg.y0}
                                        x2={seg.x1}
                                        y2={seg.y1}
                                        stroke={seg.tone === 'primary' ? '#a855f7' : '#38bdf8'}
                                        strokeOpacity={0.78}
                                        strokeWidth={0.8}
                                        vectorEffect="non-scaling-stroke"
                                      />
                                    ));
                                  })}
                              </g>
                            );
                          })}

                          {/* Green module dividers inside this cone piece */}
                          {pieceModCuts.map((my, mIdx) => (
                            <line
                              key={`m-${mIdx}`}
                              x1={xLeftAt(my)}
                              y1={-my}
                              x2={xRightAt(my)}
                              y2={-my}
                              stroke="#52d273"
                              strokeWidth={1.8}
                              vectorEffect="non-scaling-stroke"
                            />
                          ))}

                          {/* Orange cut caps at cone separation lines */}
                          {pIdx > 0 && (
                            <line
                              x1={-geom.halfWidthAt(piece.yStart)}
                              y1={-piece.yStart}
                              x2={geom.halfWidthAt(piece.yStart)}
                              y2={-piece.yStart}
                              stroke="#f59e0b"
                              strokeWidth={1.8}
                              vectorEffect="non-scaling-stroke"
                            />
                          )}
                          {pIdx < conePieces.length - 1 && (
                            <line
                              x1={-geom.halfWidthAt(piece.yEnd)}
                              y1={-piece.yEnd}
                              x2={geom.halfWidthAt(piece.yEnd)}
                              y2={-piece.yEnd}
                              stroke="#f59e0b"
                              strokeWidth={1.8}
                              vectorEffect="non-scaling-stroke"
                            />
                          )}
                        </g>
                      );
                    })}

                    {/* Right: silhouette scaled cleanly to match exploded gomo height */}
                    <g transform={`translate(${silCenterX}, 0)`}>
                      <g transform={`scale(${silScale})`}>
                        <path
                          d={silhouetteSvgPath}
                          fill="rgba(30, 41, 59, 0.22)"
                          stroke="#e2e8f0"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>

                      {/* Green max width line */}
                      <line
                        x1={-bellyR}
                        y1={-geom.dimensions.bellyZ * silScale}
                        x2={bellyR}
                        y2={-geom.dimensions.bellyZ * silScale}
                        stroke="#4ade80"
                        strokeOpacity={0.8}
                        strokeWidth={1.4}
                        vectorEffect="non-scaling-stroke"
                      />
                      <text
                        x={0}
                        y={-geom.dimensions.bellyZ * silScale - totalExplodedH * 0.012}
                        textAnchor="middle"
                        fill="#4ade80"
                        fontSize={totalExplodedH * 0.022}
                        fontWeight="600"
                      >
                        Largura máxima do molde
                      </text>

                      {/* Dashed orange cone cut lines */}
                      {activeCuts.slice(1, -1).map((cy, idx) => {
                        const r = geom.radiusAtY(cy) * silScale;
                        const z = geom.zAtY(cy) * silScale;
                        return (
                          <line
                            key={`sc-${idx}`}
                            x1={-r}
                            y1={-z}
                            x2={r}
                            y2={-z}
                            stroke="#f59e0b"
                            strokeDasharray="8 6"
                            strokeWidth={1.8}
                            vectorEffect="non-scaling-stroke"
                          />
                        );
                      })}

                      {/* Per-cone callouts */}
                      {conePieces.map((piece) => {
                        const midY = (piece.yStart + piece.yEnd) / 2;
                        const midZ = geom.zAtY(midY) * silScale;
                        const midR = geom.radiusAtY(midY) * silScale;
                        const lx = midR + silScaledW * 0.1;
                        return (
                          <g key={piece.id}>
                            <line
                              x1={midR + 3}
                              y1={-midZ}
                              x2={lx - 5}
                              y2={-midZ}
                              stroke="#f59e0b"
                              strokeWidth={1.2}
                              vectorEffect="non-scaling-stroke"
                            />
                            <text
                              x={lx}
                              y={-midZ - totalExplodedH * 0.004}
                              fill="#e2e8f0"
                              fontSize={totalExplodedH * 0.022}
                              fontWeight="600"
                            >
                              {printByModules ? `Módulo ${piece.id}` : `Cone ${piece.id}`}
                              {!taqSettings.smooth
                                ? ` - ${piece.rowCount} tacos altura`
                                : ` · ${fmt(piece.heightCm, 0)} cm`}
                            </text>
                            {!taqSettings.smooth && (
                              <text
                                x={lx}
                                y={-midZ + totalExplodedH * 0.024}
                                fill="#2dd4bf"
                                fontSize={totalExplodedH * 0.02}
                              >
                                {piece.totalTacos.toLocaleString('pt-BR')} tacos total
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </g>
                  </PanZoomSvg>
                );
              })()}
            </div>
          )}

          {/* STEP 4 LEQUE VIEWPORT: MONTAGEM DO LEQUE (60 FPS Canvas 2D + AutoCAD Curve Editor) */}
          {step === 'fan' && isLeque && (
            <div className="gomo-wiz-canvas-stage" style={{ padding: 0, overflow: 'hidden', position: 'relative', display: 'flex', flexDirection: 'column' }}>
              {/* Barra de Ferramentas AutoCAD sobre o Leque */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 5,
                  padding: '7px 10px',
                  background: 'rgba(11, 17, 30, 0.96)',
                  borderBottom: '1px solid rgba(56, 189, 248, 0.24)',
                  zIndex: 4,
                }}
              >
                {(
                  [
                    ['pan', 'Mover', Hand],
                    ['spline', 'Curva (AutoCAD)', Spline],
                    ['polyline', 'Linha Reta', PenTool],
                    ['select', 'Editar Nós', MousePointer2],
                    ['delete-node', 'Apagar Nó', Scissors],
                    ['erase', 'Apagar Linha', Eraser],
                  ] as const
                ).map(([toolId, toolLabel, IconComp]) => {
                  const active = lequeCadTool === toolId;
                  const isDanger = toolId === 'delete-node' || toolId === 'erase';
                  return (
                    <button
                      key={toolId}
                      type="button"
                      onClick={() => setLequeCadTool(toolId)}
                      title={
                        toolId === 'delete-node'
                          ? 'Clique em qualquer ponto (nó) da linha para apagar só aquele ponto e unir os vizinhos'
                          : toolId === 'erase'
                            ? 'Clique em uma linha inteira para excluí-la'
                            : undefined
                      }
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '5px 9px',
                        borderRadius: 7,
                        border: active
                          ? isDanger
                            ? '1px solid #f87171'
                            : '1px solid #7cf51a'
                          : '1px solid rgba(148, 163, 184, 0.25)',
                        background: active
                          ? isDanger
                            ? 'rgba(239, 68, 68, 0.24)'
                            : 'rgba(124, 245, 26, 0.18)'
                          : 'rgba(30, 41, 59, 0.65)',
                        color: active ? (isDanger ? '#fecaca' : '#d9f99d') : '#cbd5e1',
                        fontSize: '0.73rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <IconComp size={13} />
                      <span>{toolLabel}</span>
                    </button>
                  );
                })}

                <span style={{ width: 1, height: 18, background: 'rgba(148, 163, 184, 0.22)', margin: '0 2px' }} />

                <button
                  type="button"
                  onClick={() => setLequeCadConfig((p) => ({ ...p, mirrorEnabled: !p.mirrorEnabled }))}
                  title="Modo Espelho: o que desenhar no 1º gomo da ponta espelha no último gomo"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '5px 9px',
                    borderRadius: 7,
                    border: lequeCadConfig.mirrorEnabled
                      ? '1px solid #38bdf8'
                      : '1px solid rgba(148, 163, 184, 0.25)',
                    background: lequeCadConfig.mirrorEnabled
                      ? 'rgba(56, 189, 248, 0.2)'
                      : 'rgba(30, 41, 59, 0.65)',
                    color: lequeCadConfig.mirrorEnabled ? '#bae6fd' : '#94a3b8',
                    fontSize: '0.73rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <FlipHorizontal2 size={13} />
                  <span>Espelho</span>
                </button>

                <button
                  type="button"
                  disabled={cadUndoStack.length === 0}
                  onClick={handleCadUndo}
                  title="Desfazer (Ctrl+Z)"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '5px 7px',
                    borderRadius: 7,
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    background: 'rgba(30, 41, 59, 0.65)',
                    color: cadUndoStack.length === 0 ? '#475569' : '#e2e8f0',
                    cursor: cadUndoStack.length === 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  <Undo2 size={13} />
                </button>
                <button
                  type="button"
                  disabled={cadRedoStack.length === 0}
                  onClick={handleCadRedo}
                  title="Refazer (Ctrl+Y)"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '5px 7px',
                    borderRadius: 7,
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    background: 'rgba(30, 41, 59, 0.65)',
                    color: cadRedoStack.length === 0 ? '#475569' : '#e2e8f0',
                    cursor: cadRedoStack.length === 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  <Redo2 size={13} />
                </button>

                {cadDraftCount >= 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => lequeCanvasRef.current?.undoDraftPoint()}
                      title="Voltar 1 ponto (Backspace, Z ou Ctrl+Z — pode apertar várias vezes)"
                      style={{
                        padding: '5px 9px',
                        borderRadius: 7,
                        border: '1px solid #facc15',
                        background: 'rgba(250, 204, 21, 0.16)',
                        color: '#fef08a',
                        fontSize: '0.73rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      ↩ Voltar ponto ({cadDraftCount})
                    </button>

                    <button
                      type="button"
                      onClick={() => lequeCanvasRef.current?.startSharedBorderJump()}
                      title="Pular trecho sobre linha já existente sem duplicar linha nem bainha (tecla P)"
                      style={{
                        padding: '5px 10px',
                        borderRadius: 7,
                        border: cadPendingJump || cadDraftTouchedCurve
                          ? '1.5px solid #38bdf8'
                          : '1px solid rgba(56, 189, 248, 0.45)',
                        background: cadPendingJump
                          ? '#0284c7'
                          : cadDraftTouchedCurve
                            ? 'rgba(56, 189, 248, 0.32)'
                            : 'rgba(14, 165, 233, 0.14)',
                        color: cadPendingJump ? '#ffffff' : '#bae6fd',
                        fontSize: '0.73rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {cadPendingJump
                        ? '↪ Clique onde sair na borda...'
                        : cadDraftTouchedCurve
                          ? '↪ Encostou na linha! Sair em outro ponto (P)'
                          : '↪ Pular p/ outra borda (P)'}
                    </button>
                  </>
                )}

                {cadDraftCount >= 2 && (
                  <>
                    <button
                      type="button"
                      onClick={() => lequeCanvasRef.current?.finishDraft(false)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 7,
                        border: 'none',
                        background: '#22c55e',
                        color: '#052e16',
                        fontSize: '0.73rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      ✓ Finalizar curva (Enter)
                    </button>
                    {cadDraftCount >= 3 && (
                      <button
                        type="button"
                        onClick={() => lequeCanvasRef.current?.finishDraft(true)}
                        style={{
                          padding: '5px 9px',
                          borderRadius: 7,
                          border: '1px solid #38bdf8',
                          background: 'rgba(56, 189, 248, 0.2)',
                          color: '#bae6fd',
                          fontSize: '0.73rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Fechar contorno
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => lequeCanvasRef.current?.cancelDraft()}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        border: '1px solid rgba(239, 68, 68, 0.45)',
                        background: 'rgba(239, 68, 68, 0.14)',
                        color: '#fca5a5',
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                      }}
                    >
                      Cancelar
                    </button>
                  </>
                )}

                {selectedCadCurve && cadDraftCount === 0 && (
                  <>
                    <span style={{ width: 1, height: 18, background: 'rgba(148, 163, 184, 0.22)', margin: '0 2px' }} />
                    <button
                      type="button"
                      onClick={() =>
                        handleCadCurvesChange(
                          lequeCadConfig.curves.map((c) =>
                            c.id === selectedCadCurve.id
                              ? { ...c, kind: c.kind === 'polyline' ? 'bezier' : 'polyline' }
                              : c
                          ),
                          true
                        )
                      }
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        border: '1px solid rgba(148, 163, 184, 0.35)',
                        background: 'rgba(30, 41, 59, 0.8)',
                        color: '#e2e8f0',
                        fontSize: '0.71rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {selectedCadCurve.kind === 'polyline' ? 'Virar Curva' : 'Virar Reta'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedCadCurveWithMirror(
                          (c) => ({ ...c, fromAuto: false, closed: !c.closed }),
                          true
                        )
                      }
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        border: '1px solid rgba(148, 163, 184, 0.35)',
                        background: 'rgba(30, 41, 59, 0.8)',
                        color: '#e2e8f0',
                        fontSize: '0.71rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {selectedCadCurve.closed ? 'Abrir curva' : 'Fechar curva'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCadCurvesChange(
                          lequeCadConfig.curves.map((c) =>
                            c.id === selectedCadCurve.id ? { ...c, fromAuto: false, mirror: !c.mirror } : c
                          ),
                          true
                        )
                      }
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        border: selectedCadCurve.mirror ? '1px solid #38bdf8' : '1px solid rgba(148, 163, 184, 0.35)',
                        background: selectedCadCurve.mirror ? 'rgba(56, 189, 248, 0.2)' : 'rgba(30, 41, 59, 0.8)',
                        color: selectedCadCurve.mirror ? '#bae6fd' : '#cbd5e1',
                        fontSize: '0.71rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {selectedCadCurve.mirror ? 'Espelho: SIM' : 'Espelho: NÃO'}
                    </button>
                    {selectedCadNodeIdx !== null && selectedCadCurve.points.length > 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          const idxToRemove = selectedCadNodeIdx;
                          const sec = lequeLayout.sectors.find(
                            (s) => s.coneIndex === selectedCadCurve.coneIndex && s.partIndex === 0
                          );
                          const nextCurves = applyDeleteNodeWithMirror(
                            sec,
                            geom,
                            lequeCadConfig.curves,
                            selectedCadCurve.id,
                            idxToRemove,
                            lequeCadConfig.mirrorEnabled
                          );
                          handleCadCurvesChange(nextCurves, true);
                          if (!nextCurves.some((c) => c.id === selectedCadCurve.id)) {
                            setSelectedCadCurveId(null);
                          }
                          setSelectedCadNodeIdx(null);
                        }}
                        style={{
                          padding: '5px 8px',
                          borderRadius: 7,
                          border: '1px solid #f87171',
                          background: 'rgba(239, 68, 68, 0.24)',
                          color: '#fecaca',
                          fontSize: '0.71rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        ✂ Apagar este nó
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const sec = lequeLayout.sectors.find(
                          (s) => s.coneIndex === selectedCadCurve.coneIndex && s.partIndex === 0
                        );
                        const twin =
                          lequeCadConfig.mirrorEnabled && sec && !selectedCadCurve.mirror
                            ? findSymmetricMirrorCurve(sec, geom, lequeCadConfig.curves, selectedCadCurve.id)
                            : null;
                        handleCadCurvesChange(
                          lequeCadConfig.curves.filter(
                            (c) => c.id !== selectedCadCurve.id && c.id !== twin?.id
                          ),
                          true
                        );
                        setSelectedCadCurveId(null);
                        setSelectedCadNodeIdx(null);
                      }}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        border: '1px solid rgba(239, 68, 68, 0.45)',
                        background: 'rgba(239, 68, 68, 0.14)',
                        color: '#fca5a5',
                        fontSize: '0.71rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Excluir curva
                    </button>
                  </>
                )}

                <span style={{ marginLeft: 'auto', fontSize: '0.69rem', color: '#94a3b8' }}>
                  {lequeCadTool === 'spline'
                    ? 'Clique p/ marcar ponto · Clique e SEGURE arrastando p/ curvar entre os 2 pontos · Backspace / Z / Ctrl+Z volta ponto · Clique no ponto amarelo fecha a cor · Enter finaliza'
                    : lequeCadTool === 'polyline'
                      ? 'Clique p/ linha reta · Backspace / Z / Ctrl+Z volta ponto · Clique no ponto amarelo fecha · Enter finaliza'
                      : lequeCadTool === 'select'
                        ? 'Arraste os pontos verdes (nós) ou quadrados amarelos (curva) · Clique nos pontos azuis p/ adicionar nó · Botão direito ou "Apagar este nó" remove o ponto'
                        : lequeCadTool === 'delete-node'
                          ? 'Clique em qualquer ponto vermelho (nó) para apagar só aquele ponto e unir os vizinhos · Ctrl+Z desfaz'
                          : lequeCadTool === 'erase'
                            ? 'Clique em qualquer linha inteira para apagar'
                            : 'Arraste para mover · Rodinha para dar zoom'}
                </span>
              </div>

              <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
                <LequeCanvasViewport
                  ref={lequeCanvasRef}
                  variant="workspace"
                  projectName={projectName}
                  geom={geom}
                  taq={taq}
                  smooth={taqSettings.smooth}
                  layout={lequeLayout}
                  artwork={fanArtwork}
                  onZoomPctChange={setLequeZoomPct}
                  cadConfig={lequeCadConfig}
                  cadTool={lequeCadTool}
                  selectedCurveId={selectedCadCurveId}
                  selectedNodeIdx={selectedCadNodeIdx}
                  onCadCurvesChange={handleCadCurvesChange}
                  onSelectCurve={(cid, nIdx) => {
                    setSelectedCadCurveId(cid);
                    setSelectedCadNodeIdx(nIdx);
                  }}
                  onDraftCountChange={setCadDraftCount}
                  onDraftTouchCurve={setCadDraftTouchedCurve}
                  onPendingJumpChange={setCadPendingJump}
                />
              </div>
            </div>
          )}

          {/* STEP 5 VIEWPORT: 3D CONFERÊNCIA */}
          {step === 'preview3d' && (
            <div style={{ position: 'relative', width: '100%', height: '100%', flex: 1 }}>
              <div ref={host3dRef} className="gomo-wiz-3d-host" />
              {logo3dPos !== 'none' && activeWatermarkUrl && (
                <img
                  src={activeWatermarkUrl}
                  alt="Logo"
                  style={{
                    position: 'absolute',
                    pointerEvents: 'none',
                    width: logo3dSize,
                    height: logo3dSize,
                    objectFit: 'contain',
                    opacity: 0.85,
                    filter: 'drop-shadow(0 4px 14px rgba(0, 0, 0, 0.55))',
                    ...(logo3dPos === 'right'
                      ? { right: 24, top: '50%', transform: 'translateY(-50%)' }
                      : logo3dPos === 'left'
                      ? { left: 24, top: '50%', transform: 'translateY(-50%)' }
                      : logo3dPos === 'top'
                      ? { top: 18, left: '50%', transform: 'translateX(-50%)' }
                      : { bottom: 18, left: '50%', transform: 'translateX(-50%)' }),
                  }}
                />
              )}
            </div>
          )}

          {/* STEP 5 LEQUE VIEWPORT: IMPRESSÃO DO LEQUE (Folha A0..A4 OU Escala Real 1:1 Gomos Separados) */}
          {step === 'print' && isLeque && (
            <div className="gomo-wiz-canvas-stage" style={{ padding: 0, overflow: 'hidden' }}>
              <LequeCanvasViewport
                ref={lequeCanvasRef}
                variant={fanPrintMode === 'real1to1' ? 'real1to1' : 'print'}
                projectName={projectName}
                geom={geom}
                taq={taq}
                smooth={taqSettings.smooth}
                layout={lequeLayout}
                sheetPlan={lequeSheetPlan}
                real1to1Plan={lequeReal1to1Plan}
                watermarkUrl={activeWatermarkUrl}
                artwork={printFanArtwork}
                cadConfig={printCadConfig}
                onZoomPctChange={setLequeZoomPct}
              />
            </div>
          )}

          {/* STEP 6 VIEWPORT: PLOTTER 1:1 PRINT PREVIEW (with mouse-wheel zoom & pan, gomo upright!) */}
          {step === 'print' && !isLeque && (
            <div className="gomo-wiz-canvas-stage" style={{ padding: 0, overflow: 'hidden', position: 'relative' }}>
              <div
                className="gomo-wiz-plot-sticky"
                style={{
                  position: 'absolute',
                  top: 10,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 5,
                  pointerEvents: 'none',
                }}
              >
                Comprimento da impressão: {fmt(plotLayout.totalLengthCm, 2)} cm · Bobina: {fmt(plotLayout.rollWidthCm, 1)} cm · Escala 1:1
              </div>

              <PanZoomSvg
                ref={panZoomRef}
                baseBox={[
                  -Math.max(4, plotLayout.rollWidthCm * 0.08),
                  -Math.max(6, plotLayout.totalLengthCm * 0.05),
                  plotLayout.rollWidthCm + Math.max(8, plotLayout.rollWidthCm * 0.16),
                  plotLayout.totalLengthCm + Math.max(12, plotLayout.totalLengthCm * 0.1),
                ]}
              >
                {/* White plotter roll paper sheet */}
                <rect
                  x={0}
                  y={0}
                  width={plotLayout.rollWidthCm}
                  height={plotLayout.totalLengthCm}
                  fill="#ffffff"
                  stroke="#94a3b8"
                  strokeWidth={1.2}
                  vectorEffect="non-scaling-stroke"
                />

                  {/* Usable margin border (strictly surrounds the printable area below the header) */}
                  <rect
                    x={plotLayout.sideMarginCm}
                    y={plotLayout.endMarginCm}
                    width={plotLayout.usableWidthCm}
                    height={Math.max(1, plotLayout.totalLengthCm - plotLayout.endMarginCm - 1.5)}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth={0.9}
                    strokeDasharray="6 6"
                    vectorEffect="non-scaling-stroke"
                  />

                  {/* Scale 1:1 header cleanly ABOVE the dashed printable area + vertical total length marker */}
                  <text
                    x={plotLayout.sideMarginCm}
                    y={2.7}
                    fill="#334155"
                    fontSize={Math.min(1.45, Math.max(0.85, plotLayout.usableWidthCm / 48))}
                    fontWeight="700"
                  >
                    {projectName} · {geom.gomos} gomos · Bainha lat. {fmt(geom.bainhaLateralCm, 1)} cm · Tacos {fmt(taqSettings.bainhaTacoCm, 1)} cm · Escala 1:1
                  </text>
                  <text
                    x={plotLayout.rollWidthCm - plotLayout.sideMarginCm * 0.45}
                    y={plotLayout.totalLengthCm * 0.5}
                    fill="#0f172a"
                    fontSize={1.8}
                    fontWeight="700"
                    textAnchor="middle"
                    transform={`rotate(-90 ${plotLayout.rollWidthCm - plotLayout.sideMarginCm * 0.45} ${plotLayout.totalLengthCm * 0.5})`}
                  >
                    {fmt(plotLayout.totalLengthCm, 1)} cm
                  </text>

                  {plotLayout.placed.map((piece) => {
                    const samples = 48;
                    const extStart = Math.max(0, piece.yStart - piece.joinBottomCm);
                    const extEnd = Math.min(geom.lengthCm, piece.yEnd + piece.joinTopCm);
                    // Upright by default: bico (extEnd) at TOP, boca (extStart) at BOTTOM!
                    const mapY = (gy: number) =>
                      piece.yTopCm + (piece.flipped ? gy - extStart : extEnd - gy);
                    const xLeftPiece = (gy: number) =>
                      piece.xCenterCm + Math.min(geom.halfWidthAt(gy), -geom.halfWidthAt(gy) + geom.bainhaLateralCm);
                    const xRightPiece = (gy: number) => piece.xCenterCm + geom.halfWidthAt(gy);
                    const seamCm = Math.max(0, taqSettings.bainhaTacoCm);
                    const halfSeamCm = seamCm / 2;

                    const leftPts: string[] = [];
                    const rightPts: string[] = [];
                    const seamPts: string[] = [];
                    for (let s = 0; s <= samples; s++) {
                      const gy = extStart + ((extEnd - extStart) * s) / samples;
                      const hw = geom.halfWidthAt(gy);
                      const py = mapY(gy);
                      leftPts.push(`${(piece.xCenterCm - hw).toFixed(2)},${py.toFixed(2)}`);
                      rightPts.push(`${(piece.xCenterCm + hw).toFixed(2)},${py.toFixed(2)}`);
                      seamPts.push(`${xLeftPiece(gy).toFixed(2)},${py.toFixed(2)}`);
                    }
                    const polyPath = `M${leftPts.join(' L')} L${rightPts.reverse().join(' L')} Z`;
                    const latSeamPath = `M${seamPts.join(' L')}`;
                    const midYPiece = piece.yTopCm + piece.lengthCm / 2;
                    const midHalfW = geom.halfWidthAt((piece.yStart + piece.yEnd) / 2);
                    const wmSize = Math.min(midHalfW * 1.68, piece.lengthCm * 0.72);
                    const clipId = `plot-piece-clip-${piece.id}`;
                    const hwBot = geom.halfWidthAt(extStart);

                    return (
                      <g key={piece.id}>
                        <defs>
                          <clipPath id={clipId}>
                            <path d={polyPath} />
                          </clipPath>
                        </defs>

                        {/* Outer piece cut contour (crisp dark engineering line, includes join overlap tabs!) */}
                        <path
                          d={polyPath}
                          fill="#ffffff"
                          stroke="#000000"
                          strokeWidth={1.35}
                          vectorEffect="non-scaling-stroke"
                        />

                        {/* Join seam lines (bainha de união) at cut boundaries */}
                        {piece.joinBottomCm > 0.01 && (
                          <line
                            x1={piece.xCenterCm - geom.halfWidthAt(piece.yStart)}
                            y1={mapY(piece.yStart)}
                            x2={piece.xCenterCm + geom.halfWidthAt(piece.yStart)}
                            y2={mapY(piece.yStart)}
                            stroke="#111827"
                            strokeWidth={0.95}
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                        {piece.joinTopCm > 0.01 && (
                          <line
                            x1={piece.xCenterCm - geom.halfWidthAt(piece.yEnd)}
                            y1={mapY(piece.yEnd)}
                            x2={piece.xCenterCm + geom.halfWidthAt(piece.yEnd)}
                            y2={mapY(piece.yEnd)}
                            stroke="#111827"
                            strokeWidth={0.95}
                            vectorEffect="non-scaling-stroke"
                          />
                        )}

                        {/* Alisson Projetos official emblem watermark (subtle light background, never competes with dark lines) */}
                        {activeWatermarkUrl && wmSize >= 4 && midHalfW >= 2.5 && piece.lengthCm >= 10 && (
                          <g clipPath={`url(#${clipId})`} opacity={0.13} style={{ pointerEvents: 'none' }}>
                            <image
                              href={activeWatermarkUrl}
                              x={piece.xCenterCm - wmSize / 2}
                              y={midYPiece - wmSize / 2}
                              width={wmSize}
                              height={wmSize}
                              preserveAspectRatio="xMidYMid meet"
                              style={{ filter: 'grayscale(100%)' }}
                            />
                          </g>
                        )}

                        {/* Left lateral seam (bainha lateral) */}
                        {geom.bainhaLateralCm > 0 && (
                          <path
                            d={latSeamPath}
                            fill="none"
                            stroke="#111827"
                            strokeWidth={0.9}
                            vectorEffect="non-scaling-stroke"
                          />
                        )}

                        {/* Taco lines + exact 2-line bainha dos tacos + geometric patterns (crisp dark hairlines) */}
                        {!taqSettings.smooth &&
                          taq.rows.map((r, rIdx) => {
                            if (r.b <= piece.yStart + 1e-4 || r.a >= piece.yEnd - 1e-4) return null;
                            const ra = Math.max(piece.yStart, r.a);
                            const rb = Math.min(piece.yEnd, r.b);
                            const xLA = xLeftPiece(ra);
                            const xRA = xRightPiece(ra);
                            const xLB = xLeftPiece(rb);
                            const xRB = xRightPiece(rb);
                            const spanA = Math.max(0, xRA - xLA);
                            const spanB = Math.max(0, xRB - xLB);
                            const pyA = mapY(ra);
                            const pyB = mapY(rb);

                            const showHSeam =
                              rIdx > 0 && r.a > piece.yStart + 1e-3 && r.a < piece.yEnd - 1e-3;
                            const doubleH =
                              showHSeam && halfSeamCm > 0.02 && rb - ra > seamCm * 1.15;

                            const doubleV = seamCm > 0.04 && r.cols > 1;
                            const effSeamA = doubleV ? Math.min(seamCm, (spanA * 0.72) / (r.cols - 1)) : 0;
                            const effSeamB = doubleV ? Math.min(seamCm, (spanB * 0.72) / (r.cols - 1)) : 0;
                            const wTacoA = doubleV ? (spanA - (r.cols - 1) * effSeamA) / r.cols : spanA / Math.max(1, r.cols);
                            const wTacoB = doubleV ? (spanB - (r.cols - 1) * effSeamB) / r.cols : spanB / Math.max(1, r.cols);

                            return (
                              <g key={r.id}>
                                {/* Horizontal seam (2 parallel lines spaced by bainhaTacoCm) */}
                                {showHSeam &&
                                  (doubleH ? (
                                    <>
                                      <line
                                        x1={xLeftPiece(r.a - halfSeamCm)}
                                        y1={mapY(r.a - halfSeamCm)}
                                        x2={xRightPiece(r.a - halfSeamCm)}
                                        y2={mapY(r.a - halfSeamCm)}
                                        stroke="#111827"
                                        strokeWidth={0.9}
                                        vectorEffect="non-scaling-stroke"
                                      />
                                      <line
                                        x1={xLeftPiece(r.a + halfSeamCm)}
                                        y1={mapY(r.a + halfSeamCm)}
                                        x2={xRightPiece(r.a + halfSeamCm)}
                                        y2={mapY(r.a + halfSeamCm)}
                                        stroke="#111827"
                                        strokeWidth={0.9}
                                        vectorEffect="non-scaling-stroke"
                                      />
                                    </>
                                  ) : (
                                    <line
                                      x1={xLA}
                                      y1={pyA}
                                      x2={xRA}
                                      y2={pyA}
                                      stroke="#111827"
                                      strokeWidth={0.9}
                                      vectorEffect="non-scaling-stroke"
                                    />
                                  ))}

                                {/* Vertical seams (equal visible tacos, 2 parallel lines) */}
                                {r.cols > 1 &&
                                  Array.from({ length: r.cols - 1 }, (_, cIdx) => {
                                    const c = cIdx + 1;
                                    if (doubleV) {
                                      const xAL = xLA + c * wTacoA + (c - 1) * effSeamA;
                                      const xBL = xLB + c * wTacoB + (c - 1) * effSeamB;
                                      return (
                                        <g key={cIdx}>
                                          <line
                                            x1={xAL}
                                            y1={pyA}
                                            x2={xBL}
                                            y2={pyB}
                                            stroke="#111827"
                                            strokeWidth={0.9}
                                            vectorEffect="non-scaling-stroke"
                                          />
                                          <line
                                            x1={xAL + effSeamA}
                                            y1={pyA}
                                            x2={xBL + effSeamB}
                                            y2={pyB}
                                            stroke="#111827"
                                            strokeWidth={0.9}
                                            vectorEffect="non-scaling-stroke"
                                          />
                                        </g>
                                      );
                                    }
                                    const frac = c / r.cols;
                                    return (
                                      <line
                                        key={cIdx}
                                        x1={xLA + frac * spanA}
                                        y1={pyA}
                                        x2={xLB + frac * spanB}
                                        y2={pyB}
                                        stroke="#111827"
                                        strokeWidth={0.9}
                                        vectorEffect="non-scaling-stroke"
                                      />
                                    );
                                  })}

                                {/* Geometric pattern lines (with exact 2-line clipped seams) */}
                                {taq.triangular &&
                                  Array.from({ length: r.cols }, (_, c) => {
                                    const cLA = xLA + c * (wTacoA + effSeamA);
                                    const cRA = cLA + wTacoA;
                                    const cLB = xLB + c * (wTacoB + effSeamB);
                                    const cRB = cLB + wTacoB;
                                    const bl: [number, number] = [cLA, pyA];
                                    const br: [number, number] = [cRA, pyA];
                                    const tr: [number, number] = [cRB, pyB];
                                    const tl: [number, number] = [cLB, pyB];
                                    const quad: [[number, number], [number, number], [number, number], [number, number]] = [
                                      bl,
                                      br,
                                      tr,
                                      tl,
                                    ];
                                    return buildCellPatternSegments(
                                      taq.trianglePattern,
                                      bl,
                                      br,
                                      tr,
                                      tl,
                                      rIdx,
                                      c,
                                      taq.patternOptions
                                    ).map((seg, sIdx) => {
                                      const len = Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0);
                                      if (len < 1e-3) return null;
                                      if (halfSeamCm > 0.02 && len > 1e-3) {
                                        const nx = -(seg.y1 - seg.y0) / len;
                                        const ny = (seg.x1 - seg.x0) / len;
                                        const p1 = clipSegmentToConvexQuad(
                                          seg.x0 + nx * halfSeamCm,
                                          seg.y0 + ny * halfSeamCm,
                                          seg.x1 + nx * halfSeamCm,
                                          seg.y1 + ny * halfSeamCm,
                                          quad
                                        );
                                        const p2 = clipSegmentToConvexQuad(
                                          seg.x0 - nx * halfSeamCm,
                                          seg.y0 - ny * halfSeamCm,
                                          seg.x1 - nx * halfSeamCm,
                                          seg.y1 - ny * halfSeamCm,
                                          quad
                                        );
                                        return (
                                          <g key={`${c}-${sIdx}`}>
                                            {p1 && (
                                              <line
                                                x1={p1[0]}
                                                y1={p1[1]}
                                                x2={p1[2]}
                                                y2={p1[3]}
                                                stroke="#111827"
                                                strokeWidth={0.9}
                                                vectorEffect="non-scaling-stroke"
                                              />
                                            )}
                                            {p2 && (
                                              <line
                                                x1={p2[0]}
                                                y1={p2[1]}
                                                x2={p2[2]}
                                                y2={p2[3]}
                                                stroke="#111827"
                                                strokeWidth={0.9}
                                                vectorEffect="non-scaling-stroke"
                                              />
                                            )}
                                          </g>
                                        );
                                      }
                                      return (
                                        <line
                                          key={`${c}-${sIdx}`}
                                          x1={seg.x0}
                                          y1={seg.y0}
                                          x2={seg.x1}
                                          y2={seg.y1}
                                          stroke="#111827"
                                          strokeWidth={0.9}
                                          vectorEffect="non-scaling-stroke"
                                        />
                                      );
                                    });
                                  })}
                              </g>
                            );
                          })}

                        {/* Compact piece number in bottom-right corner (keeps center watermark clean) */}
                        <text
                          x={piece.xCenterCm + hwBot - 0.8}
                          y={mapY(extStart) - 0.6}
                          textAnchor="end"
                          fill="#1e293b"
                          fontSize={1.55}
                          fontWeight="700"
                        >
                          {piece.label}
                        </text>
                      </g>
                    );
                  })}
              </PanZoomSvg>
            </div>
          )}
        </section>
      </div>

      {/* Modal: Enviar para gráfica ou cliente */}
      {mailModalOpen && (
        <div className="gomo-wiz-modal-bg" onClick={() => !sendingMail && setMailModalOpen(false)}>
          <div className="gomo-wiz-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Enviar para gráfica ou cliente</h3>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ padding: '5px 8px' }}
                disabled={sendingMail}
                onClick={() => setMailModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="gomo-wiz-field">
              <label>E-mail da gráfica ou do cliente</label>
              <input
                type="email"
                placeholder="grafica@exemplo.com.br ou cliente@exemplo.com"
                value={mailGrafica}
                disabled={sendingMail}
                onChange={(e) => setMailGrafica(e.target.value)}
              />
            </div>

            <div className="gomo-wiz-field">
              <label>Nome do destinatário (opcional)</label>
              <input
                type="text"
                placeholder="Ex.: Gráfica Central ou nome do cliente"
                value={mailRecipientName}
                disabled={sendingMail}
                onChange={(e) => setMailRecipientName(e.target.value)}
              />
            </div>

            <div className="gomo-wiz-field">
              <label>Mensagem / instruções para impressão</label>
              <textarea
                rows={6}
                disabled={sendingMail}
                value={mailMessage}
                onChange={(e) => setMailMessage(e.target.value)}
              />
            </div>

            {mailError && (
              <div
                style={{
                  fontSize: '0.78rem',
                  color: '#fca5a5',
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  lineHeight: 1.4,
                }}
              >
                {mailError}
              </div>
            )}

            {mailSuccess && (
              <div
                style={{
                  fontSize: '0.78rem',
                  color: '#86efac',
                  background: 'rgba(34, 197, 94, 0.14)',
                  border: '1px solid rgba(34, 197, 94, 0.4)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  lineHeight: 1.4,
                }}
              >
                {mailSuccess}
              </div>
            )}

            <div className="gomo-wiz-two">
              <button
                type="button"
                className="gomo-wiz-btn"
                disabled={sendingMail}
                onClick={() => setMailModalOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="gomo-wiz-btn primary"
                disabled={sendingMail}
                onClick={async () => {
                  const targetEmail = mailGrafica.trim();
                  if (!targetEmail || !targetEmail.includes('@')) {
                    setMailError('Informe um e-mail válido da gráfica ou do cliente.');
                    return;
                  }
                  if (!token) {
                    setMailError('Sua sessão expirou. Faça login novamente para enviar o e-mail.');
                    return;
                  }
                  setSendingMail(true);
                  setMailError(null);
                  setMailSuccess(null);
                  try {
                    const allowed = await authorizeCustomLogoPrint();
                    if (!allowed) {
                      setSendingMail(false);
                      return;
                    }
                    const { blob, filename } = isLeque
                      ? fanPrintMode === 'real1to1'
                        ? await buildLequeReal1to1PdfBlob(projectName, geom, taq, taqSettings.smooth, lequeReal1to1Plan, activeWatermarkUrl, printFanArtwork, printCadConfig)
                        : await buildLequePdfBlob(projectName, geom, taq, taqSettings.smooth, lequeSheetPlan, activeWatermarkUrl, printFanArtwork, printCadConfig)
                      : await buildPlotterPdfBlob(
                          projectName,
                          geom,
                          taq,
                          plotLayout,
                          taqSettings.bainhaTacoCm,
                          activeWatermarkUrl
                        );
                    const formData = new FormData();
                    formData.append('recipient_email', targetEmail);
                    formData.append('recipient_name', mailRecipientName.trim());
                    formData.append('project_name', projectName);
                    formData.append(
                      'roll_width_cm',
                      isLeque
                        ? fanPrintMode === 'real1to1'
                          ? fmt(lequeReal1to1Plan.rollWidthCm, 1)
                          : fmt(fanPaperDims.w, 1)
                        : fmt(plotLayout.rollWidthCm, 1)
                    );
                    formData.append(
                      'total_length_cm',
                      isLeque
                        ? fanPrintMode === 'real1to1'
                          ? fmt(lequeReal1to1Plan.totalLengthCm, 1)
                          : fmt(fanPaperDims.h, 1)
                        : fmt(plotLayout.totalLengthCm, 1)
                    );
                    formData.append('gomos', String(geom.gomos));
                    formData.append('message', mailMessage.trim());
                    formData.append('module', isLeque ? 'leque' : 'molde');
                    formData.append('pdf', blob, filename);

                    await sendPlotterEmail(formData, token);
                    setMailSuccess(`E-mail enviado com sucesso para ${targetEmail} com o PDF em anexo!`);
                  } catch (err) {
                    setMailError(
                      err instanceof ApiError
                        ? err.message
                        : 'Não foi possível enviar o e-mail. Verifique as configurações de SMTP no .env.'
                    );
                  } finally {
                    setSendingMail(false);
                  }
                }}
              >
                {sendingMail ? <Loader2 size={14} className="spin" /> : <Mail size={14} />}
                {sendingMail ? 'Enviando e-mail...' : 'Enviar via e-mail'}
              </button>
            </div>
          </div>
        </div>
      )}

      {providersModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            background: 'rgba(2, 6, 23, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => setProvidersModalOpen(false)}
        >
          <div
            style={{
              width: 'min(760px, 100%)',
              maxHeight: '88vh',
              overflowY: 'auto',
              background: '#0f172a',
              border: '1px solid #243247',
              borderRadius: 14,
              padding: 18,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <strong style={{ color: '#f8fafc', fontSize: 16 }}>
                Prestadores de Impressão ({isLeque ? 'Molde Riscado / Leque' : 'Molde Taqueado'})
              </strong>
              <button type="button" onClick={() => setProvidersModalOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <ServiceProvidersList
              providers={printProviders}
              defaultFilter={isLeque ? 'impressao_molde_riscado' : 'impressao_molde_taqueado'}
              whatsappContextMessage={`Olá! Tenho o projeto "${projectName}" (${fmt(geom.lengthCm, 0)} cm, ${geom.gomos} gomos) pronto no Alisson Projetos e gostaria de orçar a impressão 1:1.`}
              onSelectProvider={(p) => {
                setProvidersModalOpen(false);
                setMailGrafica(p.email);
                setMailRecipientName(p.nome);
                setMailError(null);
                setMailSuccess(null);
                setMailModalOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {confirmMeasuresOpen && (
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
          onClick={() => setConfirmMeasuresOpen(false)}
        >
          <div
            style={{
              width: 'min(440px, 100%)',
              background: '#0f172a',
              border: '1px solid #243247',
              borderRadius: 14,
              padding: 20,
              color: '#e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#f8fafc' }}>
                  Confirmar dados do molde
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                  Confira antes de gerar o {isLeque ? 'leque' : 'gomo'}:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmMeasuresOpen(false)}
                style={{
                  background: '#1e293b',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  color: '#cbd5e1',
                  padding: 6,
                  cursor: 'pointer',
                }}
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                background: '#0b1220',
                border: '1px solid #1e293b',
                borderRadius: 10,
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
                fontSize: '0.88rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#94a3b8' }}>Modelo</span>
                <strong style={{ color: '#f8fafc', textAlign: 'right' }}>
                  {projectName.trim() || initialConfig.mold.name}
                  {initialConfig.mold.category ? ` (${initialConfig.mold.category})` : ''}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#94a3b8' }}>Tamanho</span>
                <strong style={{ color: '#38bdf8' }}>
                  {fmt(geom.lengthCm, 1)} cm ({fmt(geom.lengthCm / 100, 2)} m)
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#94a3b8' }}>Quantidade de gomos</span>
                <strong style={{ color: '#f8fafc' }}>{geom.gomos} gomos</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: '#94a3b8' }}>Bainha lateral</span>
                <strong style={{ color: '#c77dff' }}>{fmt(geom.bainhaLateralCm, 1)} cm</strong>
              </div>
              <div
                style={{
                  borderTop: '1px solid #1e293b',
                  paddingTop: 8,
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  fontSize: '0.8rem',
                }}
              >
                <span style={{ color: '#94a3b8' }}>Largura máx. do gomo</span>
                <strong style={{ color: '#cbd5e1' }}>{fmt(geom.dimensions.larguraMaxGomoCm, 2)} cm</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ flex: 1 }}
                onClick={() => setConfirmMeasuresOpen(false)}
              >
                Ajustar medidas
              </button>
              <button
                type="button"
                className="gomo-wiz-btn primary"
                style={{ flex: 1 }}
                onClick={() => {
                  setConfirmMeasuresOpen(false);
                  setStep(isLequeLiso ? 'cones' : isLeque ? 'tacos' : 'conference');
                }}
              >
                <CheckCircle2 size={15} />
                Aprovar e gerar
              </button>
            </div>
          </div>
        </div>
      )}

      <GeometricPatternEditor
        open={patternEditorOpen}
        geom={geom}
        taq={taq}
        bainhaTacoCm={taqSettings.bainhaTacoCm}
        currentPattern={taqSettings.trianglePattern}
        segments={taqSettings.customPatternSegments ?? []}
        rotation={taqSettings.patternRotation ?? 0}
        mirrorX={Boolean(taqSettings.patternMirrorX)}
        mirrorY={Boolean(taqSettings.patternMirrorY)}
        onChangeSegments={(next) =>
          setTaqSettings((p) => ({
            ...p,
            trianglePattern: 'custom',
            customPatternSegments: next,
          }))
        }
        onRotate={() =>
          setTaqSettings((p) => ({
            ...p,
            patternRotation: (((p.patternRotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
          }))
        }
        onToggleMirrorX={() =>
          setTaqSettings((p) => ({ ...p, patternMirrorX: !p.patternMirrorX }))
        }
        onToggleMirrorY={() =>
          setTaqSettings((p) => ({ ...p, patternMirrorY: !p.patternMirrorY }))
        }
        onClose={() => setPatternEditorOpen(false)}
      />

      {readyAlignOpen && fanArtworkSrc && geom && (
        <ReadyFanAlignEditor
          src={fanArtworkSrc}
          processedSrc={(fanArtworkVectorize || fanArtworkOutlineOnly) && fanArtworkProcessedSrc ? fanArtworkProcessedSrc : undefined}
          geom={geom}
          taq={taq}
          smooth={taqSettings.smooth}
          fanType={fanType}
          onFanTypeChange={setFanType}
          layout={readyAlignLayout}
          goreSpan={readyAlignSpan}
          repeatAround={fanArtworkRepeat}
          warps={fanReadyWarps}
          onChange={(nextWarps) => {
            setFanReadyWarps(nextWarps);
            const now = Date.now();
            const snap = buildCurrentDraftSnapshot(nextWarps, now);
            latestDraftSnapshotRef.current = snap;
            saveLequeDraftSync(draftStorageKey, snap);
            setLastAutoSavedTime(
              new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
            );
          }}
          onClose={() => {
            const now = Date.now();
            const snap = buildCurrentDraftSnapshot(undefined, now);
            latestDraftSnapshotRef.current = snap;
            saveLequeDraftSync(draftStorageKey, snap);
            setLastAutoSavedTime(
              new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
            );
            setReadyAlignOpen(false);
          }}
        />
      )}

      <LequeVectorStudioModal
        open={vectorStudioOpen}
        originalSrc={fanArtworkSrc}
        processedSrc={fanArtworkProcessedSrc}
        vectorizing={vectorizingArtwork}
        subtoneCleanup={fanSubtoneCleanup}
        viewMode={fanArtViewMode}
        colorCount={fanArtworkColorCount}
        smoothness={fanArtworkSmooth}
        outlineWidth={fanArtworkOutlineWidth}
        palette={fanArtworkPalette}
        colorOverrides={fanArtworkColorOverrides}
        vectorPathsCount={fanArtworkVectorPaths.length}
        consumingCredit={consumingArtworkCredit}
        creditError={fanArtworkCreditError}
        onUploadSingleFile={handleSelectFanArtworkFile}
        onApplyMergedDataUrl={handleApplyMergedFanDataUrl}
        onChangeSubtoneCleanup={(lvl) => {
          setFanArtworkVectorize(true);
          setFanSubtoneCleanup(lvl);
        }}
        onChangeViewMode={setFanArtViewMode}
        onChangeColorCount={setFanArtworkColorCount}
        onChangeSmoothness={setFanArtworkSmooth}
        onChangeOutlineWidth={setFanArtworkOutlineWidth}
        onChangeColorOverrides={setFanArtworkColorOverrides}
        onClose={() => setVectorStudioOpen(false)}
        onReviewCones={
          coneCount >= 2
            ? () => {
                setConferirConesOpen(true);
              }
            : undefined
        }
        onApplyToMold={() => {
          setFanArtworkVectorize(true);
          if (fanRepeatPattern !== 'full') setFanArtworkRepeat(true);
          setVectorStudioOpen(false);
        }}
      />

      <LequeConferirConesModal
        open={conferirConesOpen}
        imageSrc={fanArtworkSrc}
        geom={geom}
        coneHeights={coneHeights}
        partsPerCone={partsPerCone}
        onUploadImage={(f) => void handleSelectFanArtworkFile(f)}
        onConfirm={({ coneHeights: nextHeights, partsPerCone: nextParts, rotatedImageDataUrl }) => {
          setConeCount(nextHeights.length);
          setConeHeights(nextHeights);
          setConeLocks(nextHeights.map(() => false));
          setPartsPerCone(Math.max(1, Math.min(geom.gomos, nextParts)));
          if (rotatedImageDataUrl) {
            setFanArtworkSrc(rotatedImageDataUrl);
            setFanArtworkColorOverrides({});
          }
          setConferirConesOpen(false);
        }}
        onClose={() => setConferirConesOpen(false)}
      />

      <LogoCreditsModal
        open={logoCreditsModalOpen}
        token={token}
        packages={logoPackages}
        currentCredits={logoCredits}
        onClose={() => setLogoCreditsModalOpen(false)}
        onCredited={(newBalance) => {
          setLogoCredits(newBalance);
          window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: newBalance }));
        }}
      />
    </div>
  );
}
