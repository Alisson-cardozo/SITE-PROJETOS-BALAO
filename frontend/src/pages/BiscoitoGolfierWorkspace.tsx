import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Box,
  Check,
  ChevronDown,
  CircleDot,
  Download,
  FileImage,
  FolderOpen,
  Grid3x3,
  Info,
  Layers,
  Paintbrush,
  Play,
  Plus,
  Printer,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BiscoitoCestoPreview3D, type BiscoitoPreviewMode } from '../components/BiscoitoCestoPreview3D';
import { SquareSurfaceDrawPanel, type SquareDrawSurface } from '../components/SquareSurfaceDrawPanel';
import { TaqueadoSurfacePanel } from '../components/TaqueadoSurfacePanel';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import {
  buildBiscoitoMoldeTaqueadoPdf,
  buildBiscoitoPdf,
  buildBiscoitoPlotterPdf,
  buildBiscoitoProjetoSheetPdf,
} from '../lib/biscoitoPdf';
import {
  getOrCreateTaqueadoGrid,
  isTaqueadoActiveForSurface,
} from '../lib/biscoitoTaqueadoEngine';
import {
  computeBiscoitoPerimeterCm,
  computeCestoGeometryCm,
  createDefaultBiscoitoConfig,
  createInitialGaiolaPratoState,
  getBiscoitoLateralBandBounds,
  getCestoPointTipRatio,
  polygonVerticesNormalized,
  remapBiscoitoBandStrokesAndFills,
} from '../lib/gaiolaPratoEngine';
import { downloadBlob, downloadCanvasAsPng, slugifyFilename } from '../lib/pdfExport';
import { numericFieldProps } from '../lib/numericInput';
import { preloadStateSurfaceOverlays, sanitizeSurfaceOverlaysForSave } from '../lib/surfaceUrlOverlay';
import {
  bindDraftFlushListeners,
  loadWorkspaceDraftIdb,
  loadWorkspaceDraftSync,
  saveWorkspaceDraft,
} from '../lib/workspaceDraftStore';
import type { BiscoitoCestoConfig, BiscoitoLateralModelType, GaiolaPratoProject, GaiolaPratoState } from '../types';
import './BiscoitoGolfierWorkspace.css';

/** Icone autentico de Biscoito de Golfier (aro cilindrico com furo central da boca). */
function BiscoitoGolfierIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <ellipse cx="14" cy="10" rx="11" ry="4.6" stroke="currentColor" strokeWidth="1.9" />
      <ellipse cx="14" cy="10" rx="4.5" ry="1.8" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3 10v8c0 2.55 4.92 4.6 11 4.6s11-2.05 11-4.6v-8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M7.5 14.2v4.3M14 14.9v4.6M20.5 14.2v4.3" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.6" strokeLinecap="round" />
    </svg>
  );
}

/** Icone autentico de Cesto de Golfier (cesto suspenso por cordinhas — sem copinho de refrigerante!). */
function CestoGolfierIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M8.5 3.5L5.5 11.5M14 3.5V11.5M19.5 3.5L22.5 11.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.85" />
      <path d="M5 11.5h18l-2.4 11.5a2 2 0 0 1-1.95 1.5H9.35a2 2 0 0 1-1.95-1.5L5 11.5Z" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M6.4 16.5h15.2M10.5 11.5l1.1 13M17.5 11.5l-1.1 13" stroke="currentColor" strokeWidth="1.35" strokeOpacity="0.65" />
    </svg>
  );
}

/** Icone combinado: Biscoito em cima + Cesto de Golfier pendurado embaixo. */
function BiscoitoECestoIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <ellipse cx="14" cy="6.2" rx="9.5" ry="3.2" stroke="currentColor" strokeWidth="1.7" />
      <ellipse cx="14" cy="6.2" rx="3.8" ry="1.3" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.5 6.2v4.3c0 1.8 4.25 3.2 9.5 3.2s9.5-1.4 9.5-3.2V6.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9 13.4l-1.2 4.2M14 13.7v3.9M19 13.4l1.2 4.2" stroke="currentColor" strokeWidth="1.35" strokeOpacity="0.8" strokeLinecap="round" />
      <path d="M7.5 17.6h13l-1.7 6.8a1.4 1.4 0 0 1-1.36 1.1h-6.88a1.4 1.4 0 0 1-1.36-1.1l-1.7-6.8Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

interface BiscoitoGolfierWorkspaceProps {
  onUseIn3D?: (project: GaiolaPratoProject) => void;
}

type BiscoitoStudioTab = 'new' | 'editor' | 'molds' | 'saved';
type EditorSideTab = 'config' | 'save';

const CESTO_SIDES_OPTIONS = [4, 5, 6, 8, 10, 12];
const BISCOITO_DRAFT_KEY = 'cardozo:draft:biscoito-golfier:v1';

interface BiscoitoWorkspaceDraft {
  savedAt: number;
  topTab: BiscoitoStudioTab;
  editorSideTab: EditorSideTab;
  previewMode: BiscoitoPreviewMode;
  drawSurface: SquareDrawSurface;
  nome: string;
  projectId: number | null;
  modoBoca: 'arco' | 'diametro';
  arcoBocaCm: number;
  diametroBocaDirectCm: number;
  diametroBiscoitoCm: number;
  alturaBiscoitoCm: number;
  tacoCm: number;
  bainhaCm: number;
  tacoSeamCm: number;
  sheetFormat: 'a4' | 'a3';
  designState: GaiolaPratoState;
}

function compactBiscoitoDraftForLocal(d: BiscoitoWorkspaceDraft): BiscoitoWorkspaceDraft {
  const ovs = d.designState.surfaceOverlays;
  if (!ovs) return d;
  const cleanOvs = { ...ovs };
  (Object.keys(cleanOvs) as Array<keyof typeof cleanOvs>).forEach((k) => {
    const entry = cleanOvs[k];
    if (entry?.sourceUrl?.startsWith('data:image/')) {
      cleanOvs[k] = { ...entry, sourceUrl: '' };
    }
  });
  return { ...d, designState: { ...d.designState, surfaceOverlays: cleanOvs } };
}

export function BiscoitoGolfierWorkspace({ onUseIn3D }: BiscoitoGolfierWorkspaceProps) {
  const { token } = useAuth();
  const initialDraft = useMemo(() => loadWorkspaceDraftSync<BiscoitoWorkspaceDraft>(BISCOITO_DRAFT_KEY), []);

  const [topTab, setTopTab] = useState<BiscoitoStudioTab>(() => initialDraft?.topTab ?? 'new');
  const [editorSideTab, setEditorSideTab] = useState<EditorSideTab>(() => initialDraft?.editorSideTab ?? 'config');
  const [previewMode, setPreviewMode] = useState<BiscoitoPreviewMode>(() => initialDraft?.previewMode ?? 'full');
  const [drawSurface, setDrawSurface] = useState<SquareDrawSurface>(() => initialDraft?.drawSurface ?? 'gaiola_side');

  const [nome, setNome] = useState(() => initialDraft?.nome ?? 'Biscoito de Golfier');
  const [projectId, setProjectId] = useState<number | null>(() => initialDraft?.projectId ?? null);
  const [savedModels, setSavedModels] = useState<GaiolaPratoProject[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [modoBoca, setModoBoca] = useState<'arco' | 'diametro'>(() => initialDraft?.modoBoca ?? 'arco');
  const [arcoBocaCm, setArcoBocaCm] = useState<number>(() => initialDraft?.arcoBocaCm ?? 40);
  const [diametroBocaDirectCm, setDiametroBocaDirectCm] = useState<number>(() => initialDraft?.diametroBocaDirectCm ?? 25.5);

  const [diametroBiscoitoCm, setDiametroBiscoitoCm] = useState<number>(() => initialDraft?.diametroBiscoitoCm ?? 60);
  const [alturaBiscoitoCm, setAlturaBiscoitoCm] = useState<number>(() => initialDraft?.alturaBiscoitoCm ?? 15);

  const [tacoCm, setTacoCm] = useState<number>(() => initialDraft?.tacoCm ?? 5);
  const [bainhaCm, setBainhaCm] = useState<number>(() => initialDraft?.bainhaCm ?? 1);
  const [tacoSeamCm, setTacoSeamCm] = useState<number>(() => initialDraft?.tacoSeamCm ?? 0.5);
  const [sheetFormat, setSheetFormat] = useState<'a4' | 'a3'>(() => initialDraft?.sheetFormat ?? 'a4');

  const [designState, setDesignState] = useState<GaiolaPratoState>(() =>
    initialDraft?.designState
      ? {
          ...createInitialGaiolaPratoState('biscoito'),
          ...initialDraft.designState,
          tipo: 'biscoito',
          biscoitoConfig: {
            ...createDefaultBiscoitoConfig(),
            ...(initialDraft.designState.biscoitoConfig ?? {}),
          },
        }
      : createInitialGaiolaPratoState('biscoito')
  );
  const draftHydratedRef = useRef(false);
  const latestDraftRef = useRef<BiscoitoWorkspaceDraft | null>(null);

  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);

  const diametroBocaCalculado =
    modoBoca === 'arco'
      ? arcoBocaCm > 0
        ? (2 * arcoBocaCm) / Math.PI
        : 0
      : diametroBocaDirectCm || 0;

  const diametroBiscoitoEffective = Math.max(1, diametroBiscoitoCm || 1);
  const diametroBocaEffective = Math.min(diametroBiscoitoEffective - 0.5, Math.max(0.5, diametroBocaCalculado));
  const alturaBiscoitoEffective = Math.max(1, alturaBiscoitoCm || 1);
  const tacoCmEffective = Math.max(1, tacoCm || 5);
  const bainhaCmEffective = Math.max(0, bainhaCm || 0);
  const bCfg = designState.biscoitoConfig ?? createDefaultBiscoitoConfig();
  const biscoitoVisible = bCfg.biscoitoVisible !== false;
  const biscoitoShape = bCfg.biscoitoShape ?? 'round';
  const biscoitoSides = Math.max(4, Math.min(24, bCfg.biscoitoSides ?? 8));
  const biscoitoGeom = computeBiscoitoPerimeterCm(diametroBiscoitoEffective, biscoitoShape, biscoitoSides);
  const perimetroBiscoito = biscoitoGeom.perimeterCm;
  const cestoEnabled = bCfg.cestoEnabled;
  const cestoShape = bCfg.cestoShape ?? 'round';
  const cestoSides = Math.max(4, Math.min(24, bCfg.cestoSides ?? 8));
  const cestoPontaCm = Math.max(2, bCfg.cestoPontaCm ?? 8);
  const cestoTopEffective = Math.max(8, bCfg.cestoTopDiametroCm || 42);
  const cestoBottomEffective = Math.max(5, Math.min(cestoTopEffective, bCfg.cestoBottomDiametroCm || 28));
  const cestoAlturaEffective = Math.max(8, bCfg.cestoAlturaCm || 38);
  const cestoGapEffective = Math.max(4, bCfg.cestoGapCm || 22);

  const updateBiscoitoCfg = useCallback((patch: Partial<BiscoitoCestoConfig>) => {
    setDesignState((prev) => {
      const cur = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
      const nextCfg = { ...cur, ...patch };
      const nextState: GaiolaPratoState = { ...prev, biscoitoConfig: nextCfg };
      if (patch.biscoitoLateralModel !== undefined || patch.biscoitoProtrudeRatio !== undefined) {
        const fromBounds = getBiscoitoLateralBandBounds(prev);
        const toBounds = getBiscoitoLateralBandBounds(nextState);
        const remapped = remapBiscoitoBandStrokesAndFills(prev.sideStrokes, prev.sideFills, fromBounds, toBounds);
        return { ...nextState, sideStrokes: remapped.strokes, sideFills: remapped.fills };
      }
      return nextState;
    });
  }, []);

  const cfgNumField = (
    key:
      | 'biscoitoRepeats'
      | 'biscoitoSides'
      | 'cestoSides'
      | 'cestoPontaCm'
      | 'cestoTopDiametroCm'
      | 'cestoBottomDiametroCm'
      | 'cestoAlturaCm'
      | 'cestoGapCm'
      | 'cestoRepeats',
    min: number,
    max = 999,
    integer = false
  ) =>
    numericFieldProps(
      Number(bCfg[key] ?? min),
      (action) => {
        setDesignState((prev) => {
          const cur = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
          const currentVal = Number(cur[key] ?? min);
          const rawVal = typeof action === 'function' ? action(currentVal) : action;
          const nextVal = rawVal === 0 ? 0 : Math.min(max, integer ? Math.round(rawVal) : rawVal);
          return { ...prev, biscoitoConfig: { ...cur, [key]: nextVal } };
        });
      },
      min
    );

  const syncedDesignState = useMemo<GaiolaPratoState>(() => {
    const cur = designState.biscoitoConfig ?? createDefaultBiscoitoConfig();
    return {
      ...designState,
      tipo: 'biscoito',
      biscoitoConfig: {
        ...cur,
        diametroBocaCm: diametroBocaEffective,
        diametroBiscoitoCm: diametroBiscoitoEffective,
        alturaBiscoitoCm: alturaBiscoitoEffective,
        cestoTopDiametroCm: cestoTopEffective,
        cestoBottomDiametroCm: cestoBottomEffective,
        cestoAlturaCm: cestoAlturaEffective,
        cestoGapCm: cestoGapEffective,
      },
    };
  }, [
    designState,
    diametroBocaEffective,
    diametroBiscoitoEffective,
    alturaBiscoitoEffective,
    cestoTopEffective,
    cestoBottomEffective,
    cestoAlturaEffective,
    cestoGapEffective,
  ]);

  const loadSavedModels = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.listGaiolaPratoProjects(token);
      setSavedModels(res.data.filter((p) => p.tipo === 'biscoito'));
    } catch {
      // ignora silenciosamente se offline
    }
  }, [token]);

  useEffect(() => {
    void loadSavedModels();
  }, [loadSavedModels]);

  // Hidrata rascunho completo do IndexedDB (inclusive imagens pesadas enviadas do dispositivo) ao abrir/F5
  useEffect(() => {
    let cancelled = false;
    void loadWorkspaceDraftIdb<BiscoitoWorkspaceDraft>(BISCOITO_DRAFT_KEY)
      .then((idbDraft) => {
        if (cancelled) return;
        const localTs = initialDraft?.savedAt ?? 0;
        if (idbDraft && idbDraft.designState && idbDraft.savedAt >= localTs) {
          setTopTab(idbDraft.topTab ?? 'new');
          setEditorSideTab(idbDraft.editorSideTab ?? 'config');
          setPreviewMode(idbDraft.previewMode ?? 'full');
          setDrawSurface(idbDraft.drawSurface ?? 'gaiola_side');
          setNome(idbDraft.nome ?? 'Biscoito de Golfier');
          setProjectId(idbDraft.projectId ?? null);
          setModoBoca(idbDraft.modoBoca ?? 'arco');
          setArcoBocaCm(idbDraft.arcoBocaCm ?? 40);
          setDiametroBocaDirectCm(idbDraft.diametroBocaDirectCm ?? 25.5);
          setDiametroBiscoitoCm(idbDraft.diametroBiscoitoCm ?? 60);
          setAlturaBiscoitoCm(idbDraft.alturaBiscoitoCm ?? 15);
          setTacoCm(idbDraft.tacoCm ?? 5);
          setBainhaCm(idbDraft.bainhaCm ?? 1);
          setTacoSeamCm(idbDraft.tacoSeamCm ?? 0.5);
          setSheetFormat(idbDraft.sheetFormat ?? 'a4');
          const restoredState: GaiolaPratoState = {
            ...createInitialGaiolaPratoState('biscoito'),
            ...idbDraft.designState,
            tipo: 'biscoito',
            biscoitoConfig: {
              ...createDefaultBiscoitoConfig(),
              ...(idbDraft.designState.biscoitoConfig ?? {}),
            },
          };
          setDesignState(restoredState);
          if (restoredState.surfaceOverlays) {
            void preloadStateSurfaceOverlays(restoredState, token);
          }
        } else if (initialDraft?.designState?.surfaceOverlays) {
          void preloadStateSurfaceOverlays(initialDraft.designState, token);
        }
      })
      .finally(() => {
        if (!cancelled) draftHydratedRef.current = true;
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save contínuo no navegador (localStorage + IndexedDB) + flush imediato no F5/saída
  useEffect(() => {
    const snap: BiscoitoWorkspaceDraft = {
      savedAt: Date.now(),
      topTab,
      editorSideTab,
      previewMode,
      drawSurface,
      nome,
      projectId,
      modoBoca,
      arcoBocaCm,
      diametroBocaDirectCm,
      diametroBiscoitoCm,
      alturaBiscoitoCm,
      tacoCm,
      bainhaCm,
      tacoSeamCm,
      sheetFormat,
      designState: syncedDesignState,
    };
    latestDraftRef.current = snap;
    if (!draftHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      saveWorkspaceDraft(BISCOITO_DRAFT_KEY, snap, compactBiscoitoDraftForLocal);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    topTab,
    editorSideTab,
    previewMode,
    drawSurface,
    nome,
    projectId,
    modoBoca,
    arcoBocaCm,
    diametroBocaDirectCm,
    diametroBiscoitoCm,
    alturaBiscoitoCm,
    tacoCm,
    bainhaCm,
    tacoSeamCm,
    sheetFormat,
    syncedDesignState,
  ]);

  useEffect(() => {
    return bindDraftFlushListeners(() => {
      if (draftHydratedRef.current && latestDraftRef.current) {
        saveWorkspaceDraft(
          BISCOITO_DRAFT_KEY,
          { ...latestDraftRef.current, savedAt: Date.now() },
          compactBiscoitoDraftForLocal
        );
      }
    });
  }, []);

  function startPresetCreation(mode: 'cesto' | 'biscoito' | 'full') {
    const fresh = createInitialGaiolaPratoState('biscoito');
    const baseCfg = fresh.biscoitoConfig ?? createDefaultBiscoitoConfig();
    setProjectId(null);
    setStatusMsg(null);
    setEditorSideTab('config');

    if (mode === 'cesto') {
      setNome('Cesto de Golfier');
      setDesignState({
        ...fresh,
        biscoitoConfig: {
          ...baseCfg,
          biscoitoVisible: false,
          cestoEnabled: true,
          cestoShape: 'round',
        },
      });
      setDrawSurface('cesto_cup');
      setPreviewMode('cesto_only');
    } else if (mode === 'biscoito') {
      setNome('Biscoito de Golfier');
      setDesignState({
        ...fresh,
        biscoitoConfig: {
          ...baseCfg,
          biscoitoVisible: true,
          cestoEnabled: false,
        },
      });
      setDrawSurface('gaiola_side');
      setPreviewMode('biscoito_only');
    } else {
      setNome('Biscoito + Cesto Completo');
      setDesignState({
        ...fresh,
        biscoitoConfig: {
          ...baseCfg,
          biscoitoVisible: true,
          cestoEnabled: true,
        },
      });
      setDrawSurface('gaiola_side');
      setPreviewMode('full');
    }
    setTopTab('editor');
  }

  function handleSelectDrawSurface(nextSurface: SquareDrawSurface) {
    setDrawSurface(nextSurface);
    if (nextSurface === 'cesto_cup') {
      if (!cestoEnabled) {
        updateBiscoitoCfg({ cestoEnabled: true });
      }
      setPreviewMode('cesto_only');
    } else {
      if (!biscoitoVisible) {
        updateBiscoitoCfg({ biscoitoVisible: true });
      }
      setPreviewMode(cestoEnabled ? 'full' : 'biscoito_only');
    }
  }

  async function saveBiscoitoModel(andUse3d = false) {
    if (!token) {
      setStatusMsg({ kind: 'err', text: 'Faça login para salvar seu modelo na nuvem.' });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const cleanState: GaiolaPratoState = {
        ...syncedDesignState,
        surfaceOverlays: sanitizeSurfaceOverlaysForSave(syncedDesignState.surfaceOverlays),
      };
      const payload = {
        nome: nome.trim() || 'Biscoito de Golfier',
        tipo: 'biscoito' as const,
        lados: syncedDesignState.sides || 32,
        largura_cm: diametroBiscoitoEffective,
        altura_cm: alturaBiscoitoEffective,
        state: cleanState,
      };
      const res = projectId
        ? await api.updateGaiolaPratoProject(projectId, payload, token)
        : await api.createGaiolaPratoProject(payload, token);
      const saved = res.data;
      setProjectId(saved.id);
      await loadSavedModels();
      setStatusMsg({ kind: 'ok', text: `Modelo "${saved.nome}" salvo com sucesso!` });
      if (andUse3d && onUseIn3D) {
        onUseIn3D(saved);
      }
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar modelo.',
      });
    } finally {
      setSaving(false);
    }
  }

  function handleLoadSavedProject(proj: GaiolaPratoProject) {
    setProjectId(proj.id);
    setNome(proj.nome);
    const loadedCfg = {
      ...createDefaultBiscoitoConfig(),
      ...(proj.state?.biscoitoConfig ?? {}),
    };
    setModoBoca('diametro');
    setDiametroBocaDirectCm(loadedCfg.diametroBocaCm);
    setDiametroBiscoitoCm(loadedCfg.diametroBiscoitoCm);
    setAlturaBiscoitoCm(loadedCfg.alturaBiscoitoCm);
    setDesignState({
      ...createInitialGaiolaPratoState('biscoito'),
      ...proj.state,
      tipo: 'biscoito',
      biscoitoConfig: loadedCfg,
    });
    const onlyCesto = loadedCfg.biscoitoVisible === false && loadedCfg.cestoEnabled;
    const onlyBiscoito = !loadedCfg.cestoEnabled;
    setDrawSurface(onlyCesto ? 'cesto_cup' : 'gaiola_side');
    setPreviewMode(onlyCesto ? 'cesto_only' : onlyBiscoito ? 'biscoito_only' : 'full');
    setTopTab('editor');
    void preloadStateSurfaceOverlays(proj.state, token);
    setStatusMsg({ kind: 'ok', text: `Modelo "${proj.nome}" carregado.` });
  }

  async function handleDeleteSavedProject(id: number) {
    if (!token) return;
    try {
      await api.deleteGaiolaPratoProject(id, token);
      if (projectId === id) setProjectId(null);
      await loadSavedModels();
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao excluir modelo.',
      });
    }
  }

  const tacosTampo =
    Math.ceil(diametroBiscoitoEffective / tacoCmEffective) *
    Math.ceil(diametroBiscoitoEffective / tacoCmEffective);
  const tacosFundo =
    Math.ceil(diametroBiscoitoEffective / tacoCmEffective) *
    Math.ceil(diametroBiscoitoEffective / tacoCmEffective);
  const tacosLateral =
    Math.ceil(perimetroBiscoito / tacoCmEffective) *
    Math.ceil(alturaBiscoitoEffective / tacoCmEffective);
  const tacosTotal = tacosTampo + tacosFundo + tacosLateral;

  const larguraBorda = (diametroBiscoitoEffective - diametroBocaEffective) / 2;
  const areaTampo =
    Math.PI * Math.pow(diametroBiscoitoEffective / 2, 2) -
    Math.PI * Math.pow(diametroBocaEffective / 2, 2);
  const areaFundo = Math.PI * Math.pow(diametroBiscoitoEffective / 2, 2);
  const areaLateral = perimetroBiscoito * alturaBiscoitoEffective;
  const areaTotalCm2 = areaTampo + areaFundo + areaLateral;

  // Renderizacao do Canvas 2D dos Moldes Tecnicos
  useEffect(() => {
    if (topTab !== 'molds') return;
    const canvas = canvas2dRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const baseHeight = cestoEnabled ? 500 : height;
    const maxCircleRadius = Math.min(width * 0.17, baseHeight * 0.185);
    const scale = (maxCircleRadius * 2) / (diametroBiscoitoEffective || 1);

    const c1x = width * 0.26;
    const c2x = width * 0.74;
    const c1y = baseHeight * 0.28;
    const c2y = baseHeight * 0.28;

    const rExt = (diametroBiscoitoEffective / 2) * scale;
    const rInt = (diametroBocaEffective / 2) * scale;
    const larguraBordaCm = (diametroBiscoitoEffective - diametroBocaEffective) / 2;

    const tacoPxCircle = ((rExt * 2) / Math.max(1, diametroBiscoitoEffective)) * tacoCmEffective;
    const bainhaPx = Math.max(0.5, (bainhaCmEffective || 1) * scale * 0.4);

    const traceCapPath = (cx: number, cy: number, radius: number, reverse = false) => {
      if (biscoitoShape !== 'polygon') {
        ctx.arc(cx, cy, radius, 0, Math.PI * 2, reverse);
        return;
      }
      const verts = polygonVerticesNormalized(biscoitoSides, radius);
      const list = reverse ? [...verts].reverse() : verts;
      ctx.moveTo(cx + list[0][0], cy + list[0][1]);
      for (let i = 1; i < list.length; i += 1) {
        ctx.lineTo(cx + list[i][0], cy + list[i][1]);
      }
      ctx.closePath();
    };

    // 1. Parte 1: Tampo Superior
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.15)';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    traceCapPath(c1x, c1y, rExt, false);
    traceCapPath(c1x, c1y, rInt, true);
    ctx.fill('evenodd');
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    traceCapPath(c1x, c1y, rExt, false);
    traceCapPath(c1x, c1y, rInt, true);
    ctx.clip('evenodd');

    const startX1 = c1x - rExt;
    const startY1 = c1y - rExt;

    for (let x = startX1; x < c1x + rExt; x += tacoPxCircle) {
      for (let y = startY1; y < c1y + rExt; y += tacoPxCircle) {
        const cx = x + tacoPxCircle / 2;
        const cy = y + tacoPxCircle / 2;
        const distCenter = Math.hypot(cx - c1x, cy - c1y);
        if (distCenter >= rInt - tacoPxCircle * 0.4 && distCenter <= rExt + tacoPxCircle * 0.4) {
          const cellW = Math.min(tacoPxCircle, c1x + rExt - x);
          const cellH = Math.min(tacoPxCircle, c1y + rExt - y);

          ctx.fillStyle =
            (Math.floor((x - startX1) / tacoPxCircle) + Math.floor((y - startY1) / tacoPxCircle)) % 2 === 0
              ? 'rgba(6, 182, 212, 0.32)'
              : 'rgba(56, 189, 248, 0.18)';
          ctx.fillRect(x, y, cellW, cellH);

          ctx.strokeStyle = 'rgba(6, 182, 212, 0.75)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x, y, cellW, cellH);

          if (bainhaPx > 0 && cellW > bainhaPx * 2 && cellH > bainhaPx * 2) {
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.5)';
            ctx.setLineDash([2, 2]);
            ctx.strokeRect(x + bainhaPx, y + bainhaPx, cellW - bainhaPx * 2, cellH - bainhaPx * 2);
            ctx.setLineDash([]);
          }
        }
      }
    }
    ctx.restore();

    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(c1x - rExt - 12, c1y);
    ctx.lineTo(c1x + rExt + 12, c1y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c1x, c1y - rInt);
    ctx.lineTo(c1x, c1y - rExt);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(c1x - 5, c1y - rInt);
    ctx.lineTo(c1x + 5, c1y - rInt);
    ctx.moveTo(c1x - 5, c1y - rExt);
    ctx.lineTo(c1x + 5, c1y - rExt);
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.textAlign = 'left';
    const midBordaY = c1y - (rInt + rExt) / 2;
    ctx.fillText(`Borda: ${larguraBordaCm.toFixed(1)} cm`, c1x + 8, midBordaY + 4);

    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`1. Tampo Superior (Quadriculado: Tacos de ${tacoCmEffective}cm)`, c1x, c1y - rExt - 16);

    ctx.fillStyle = '#60a5fa';
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.fillText(`Ø Boca: ${diametroBocaEffective.toFixed(1)} cm`, c1x, c1y - 3);
    ctx.font = '10px Inter, sans-serif';
    ctx.fillStyle = '#93c5fd';
    ctx.fillText(`(Raio: ${(diametroBocaEffective / 2).toFixed(1)} cm)`, c1x, c1y + 10);

    ctx.fillStyle = '#93c5fd';
    ctx.font = '12px Inter, sans-serif';
    ctx.fillText(
      `Ø Total Biscoito: ${diametroBiscoitoEffective.toFixed(1)} cm (Raio: ${(diametroBiscoitoEffective / 2).toFixed(1)} cm)`,
      c1x,
      c1y + rExt + 20
    );
    ctx.restore();

    // 2. Parte 2: Fundo Inferior
    ctx.save();
    ctx.fillStyle = 'rgba(34, 197, 94, 0.15)';
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    traceCapPath(c2x, c2y, rExt, false);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    traceCapPath(c2x, c2y, rExt, false);
    ctx.clip();

    const startX2 = c2x - rExt;
    const startY2 = c2y - rExt;

    for (let x = startX2; x < c2x + rExt; x += tacoPxCircle) {
      for (let y = startY2; y < c2y + rExt; y += tacoPxCircle) {
        const cx = x + tacoPxCircle / 2;
        const cy = y + tacoPxCircle / 2;
        const distCenter = Math.hypot(cx - c2x, cy - c2y);
        if (distCenter <= rExt + tacoPxCircle * 0.4) {
          const cellW = Math.min(tacoPxCircle, c2x + rExt - x);
          const cellH = Math.min(tacoPxCircle, c2y + rExt - y);

          ctx.fillStyle =
            (Math.floor((x - startX2) / tacoPxCircle) + Math.floor((y - startY2) / tacoPxCircle)) % 2 === 0
              ? 'rgba(34, 197, 94, 0.32)'
              : 'rgba(74, 222, 128, 0.18)';
          ctx.fillRect(x, y, cellW, cellH);

          ctx.strokeStyle = 'rgba(34, 197, 94, 0.75)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x, y, cellW, cellH);

          if (bainhaPx > 0 && cellW > bainhaPx * 2 && cellH > bainhaPx * 2) {
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.5)';
            ctx.setLineDash([2, 2]);
            ctx.strokeRect(x + bainhaPx, y + bainhaPx, cellW - bainhaPx * 2, cellH - bainhaPx * 2);
            ctx.setLineDash([]);
          }
        }
      }
    }
    ctx.restore();

    ctx.fillStyle = '#86efac';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`2. Fundo Inferior (Quadriculado: Tacos de ${tacoCmEffective}cm)`, c2x, c2y - rExt - 16);

    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.fillText(`Círculo Fechado Maciço`, c2x, c2y + 4);

    ctx.font = '12px Inter, sans-serif';
    ctx.fillText(
      `Ø Biscoito: ${diametroBiscoitoEffective.toFixed(1)} cm (Raio: ${(diametroBiscoitoEffective / 2).toFixed(1)} cm)`,
      c2x,
      c2y + rExt + 20
    );
    ctx.restore();

    // 3. Parte 3: Faixa Lateral
    const rectY = baseHeight * 0.69;
    const rectH = Math.max(36, Math.min(48, alturaBiscoitoEffective * (scale * 0.35)));
    const rectW = Math.min(width - 120, perimetroBiscoito * (scale * 0.35));
    const rectX = (width - rectW) / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(234, 179, 8, 0.15)';
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2.5;
    ctx.fillRect(rectX, rectY, rectW, rectH);
    ctx.strokeRect(rectX, rectY, rectW, rectH);

    const tacoStepXPx = (rectW / Math.max(1, perimetroBiscoito)) * tacoCmEffective;
    const tacoStepYPx = (rectH / Math.max(1, alturaBiscoitoEffective)) * tacoCmEffective;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rectX, rectY, rectW, rectH);
    ctx.clip();

    for (let x = rectX; x < rectX + rectW; x += tacoStepXPx) {
      for (let y = rectY; y < rectY + rectH; y += tacoStepYPx) {
        const cellW = Math.min(tacoStepXPx, rectX + rectW - x);
        const cellH = Math.min(tacoStepYPx, rectY + rectH - y);

        ctx.fillStyle =
          (Math.floor((x - rectX) / tacoStepXPx) + Math.floor((y - rectY) / tacoStepYPx)) % 2 === 0
            ? 'rgba(234, 179, 8, 0.32)'
            : 'rgba(253, 224, 71, 0.18)';
        ctx.fillRect(x, y, cellW, cellH);

        ctx.strokeStyle = 'rgba(234, 179, 8, 0.75)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cellW, cellH);

        if (bainhaPx > 0 && cellW > bainhaPx * 2 && cellH > bainhaPx * 2) {
          ctx.strokeStyle = 'rgba(59, 130, 246, 0.5)';
          ctx.setLineDash([2, 2]);
          ctx.strokeRect(x + bainhaPx, y + bainhaPx, cellW - bainhaPx * 2, cellH - bainhaPx * 2);
          ctx.setLineDash([]);
        }
      }
    }
    ctx.restore();

    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`3. Faixa Lateral (Quadriculada em Tacos de ${tacoCmEffective}cm)`, width / 2, rectY - 14);

    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.fillText(
      `Comprimento Exato (Perímetro): ${perimetroBiscoito.toFixed(1)} cm (${Math.ceil(perimetroBiscoito / tacoCmEffective)} Tacos de ${tacoCmEffective}cm)`,
      width / 2,
      rectY + rectH + 18
    );

    ctx.font = '12px Inter, sans-serif';
    ctx.fillText(
      `Altura da Parede: ${alturaBiscoitoEffective.toFixed(1)} cm (${Math.ceil(alturaBiscoitoEffective / tacoCmEffective)} Tacos de ${tacoCmEffective}cm)`,
      width / 2,
      rectY + rectH + 34
    );

    // 4. Parte 4: Planificacao do Cesto (Trapezio real c/ Geratriz + Fundo sem sobreposicao)
    if (cestoEnabled) {
      const cGeom = computeCestoGeometryCm({
        topDiamCm: cestoTopEffective,
        bottomDiamCm: cestoBottomEffective,
        alturaCm: cestoAlturaEffective,
        shape: cestoShape,
        sides: cestoSides,
        repeats: bCfg.cestoRepeats || 8,
      });
      const topPerim = cGeom.topPerimCm;
      const botPerim = cGeom.botPerimCm;
      const reps = cGeom.gomoCount;
      const maxStripW = width * 0.62;
      const cestoScale = Math.min(1.5, maxStripW / Math.max(20, topPerim));
      const topW = Math.max(90, Math.min(maxStripW, topPerim * cestoScale));
      const botW = Math.max(55, Math.min(topW, botPerim * cestoScale));
      const cestoH = Math.max(46, Math.min(76, cGeom.slantHeightCm * 1.4));
      const cestoY = rectY + rectH + 74;
      const cxStrip = width * 0.38;
      const tipRatio = getCestoPointTipRatio(bCfg);
      const tipPx = cestoShape === 'pointed' ? cestoH * tipRatio : 0;

      ctx.save();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      if (cestoShape === 'pointed') {
        ctx.moveTo(cxStrip - topW / 2, cestoY + tipPx);
        for (let i = 0; i < reps; i += 1) {
          const peakX = cxStrip - topW / 2 + ((i + 0.5) / reps) * topW;
          const endX = cxStrip - topW / 2 + ((i + 1) / reps) * topW;
          ctx.lineTo(peakX, cestoY);
          ctx.lineTo(endX, cestoY + tipPx);
        }
      } else {
        ctx.moveTo(cxStrip - topW / 2, cestoY);
        ctx.lineTo(cxStrip + topW / 2, cestoY);
      }
      ctx.lineTo(cxStrip + botW / 2, cestoY + cestoH);
      ctx.lineTo(cxStrip - botW / 2, cestoY + cestoH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(251, 146, 60, 0.45)';
      ctx.lineWidth = 1;
      for (let i = 1; i < reps; i += 1) {
        const t = i / reps;
        const tx = cxStrip - topW / 2 + topW * t;
        const bx = cxStrip - botW / 2 + botW * t;
        ctx.beginPath();
        ctx.moveTo(tx, cestoY + tipPx);
        ctx.lineTo(bx, cestoY + cestoH);
        ctx.stroke();
      }

      // Fundo do Cesto ao lado direito da faixa (sem sobrepor)
      const fBotX = width * 0.84;
      const fBotY = cestoY + cestoH * 0.5;
      const fR = Math.max(22, Math.min(36, (cestoBottomEffective / 2) * cestoScale * 0.95));

      ctx.save();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      if (cestoShape === 'round') {
        ctx.beginPath();
        ctx.arc(fBotX, fBotY, fR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        for (let i = 0; i < reps; i += 1) {
          const ang = ((i + 0.5) / reps) * Math.PI * 2 - Math.PI / 2;
          const px = fBotX + Math.cos(ang) * fR;
          const py = fBotY + Math.sin(ang) * fR;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#fdba74';
      ctx.font = 'bold 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        cestoShape === 'round' ? 'Fundo Redondo' : reps === 4 ? 'Fundo Quadrado' : `Fundo ${reps} Lados`,
        fBotX,
        fBotY + fR + 15
      );
      ctx.restore();

      ctx.fillStyle = '#fdba74';
      ctx.font = 'bold 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      const shapeTag =
        cestoShape === 'custom'
          ? `Formato do Desenho · ${reps} lados`
          : cestoShape === 'pointed'
            ? `Pontas Agudas · ${reps} gomos`
            : cestoShape === 'polygon'
              ? `Poligonal (${reps} lados)`
              : `Copo Cônico · ${reps} gomos`;
      ctx.fillText(`4. Cesto de Golfier (${shapeTag})`, cxStrip, cestoY - 12);

      ctx.font = '12px Inter, sans-serif';
      ctx.fillText(
        `Boca: Ø ${cestoTopEffective.toFixed(1)} cm (Perím. ${topPerim.toFixed(1)} cm) | Fundo: Ø ${cestoBottomEffective.toFixed(1)} cm | Geratriz: ${cGeom.slantHeightCm.toFixed(1)} cm`,
        width / 2,
        cestoY + cestoH + 22
      );
      ctx.restore();
    }
    ctx.restore();
  }, [
    topTab,
    diametroBiscoitoEffective,
    diametroBocaEffective,
    alturaBiscoitoEffective,
    perimetroBiscoito,
    biscoitoShape,
    biscoitoSides,
    tacoCmEffective,
    bainhaCmEffective,
    cestoEnabled,
    cestoTopEffective,
    cestoBottomEffective,
    cestoAlturaEffective,
    bCfg,
    cestoShape,
    cestoSides,
  ]);

  async function handlePlotarMolde() {
    await preloadStateSurfaceOverlays(syncedDesignState, token);
    const blob = buildBiscoitoPlotterPdf({
      nome: nome.trim() || 'Biscoito de Golfier',
      diametroBiscoitoCm: diametroBiscoitoEffective,
      diametroBocaCm: diametroBocaEffective,
      alturaBiscoitoCm: alturaBiscoitoEffective,
      perimetroBiscoitoCm: perimetroBiscoito,
      larguraBordaCm: larguraBorda,
      areaTotalCm2,
      tacoCm: tacoCmEffective,
      bainhaCm: bainhaCmEffective,
      designState: syncedDesignState,
      cestoEnabled,
      cestoTopDiametroCm: cestoTopEffective,
      cestoBottomDiametroCm: cestoBottomEffective,
      cestoAlturaCm: cestoAlturaEffective,
      cestoRepeats: bCfg.cestoRepeats,
    });
    downloadBlob(blob, `plotter-${slugifyFilename(nome || 'biscoito-golfier')}-escala-1-1.pdf`, 'biscoito');
  }

  async function handleDownloadPdf() {
    await preloadStateSurfaceOverlays(syncedDesignState, token);
    const blob = buildBiscoitoPdf({
      nome: nome.trim() || 'Biscoito de Golfier',
      diametroBiscoitoCm: diametroBiscoitoEffective,
      diametroBocaCm: diametroBocaEffective,
      alturaBiscoitoCm: alturaBiscoitoEffective,
      perimetroBiscoitoCm: perimetroBiscoito,
      larguraBordaCm: larguraBorda,
      areaTotalCm2,
      tacoCm: tacoCmEffective,
      bainhaCm: bainhaCmEffective,
      designState: syncedDesignState,
      cestoEnabled,
      cestoTopDiametroCm: cestoTopEffective,
      cestoBottomDiametroCm: cestoBottomEffective,
      cestoAlturaCm: cestoAlturaEffective,
      cestoRepeats: bCfg.cestoRepeats,
    });
    downloadBlob(blob, `${slugifyFilename(nome || 'biscoito-golfier')}.pdf`, 'biscoito');
  }

  function handleDownloadPng() {
    if (canvas2dRef.current) {
      downloadCanvasAsPng(canvas2dRef.current, `${slugifyFilename(nome || 'biscoito-golfier')}-molde`, 'biscoito');
    }
  }

  async function handleDownloadProjetoSheet(pageSize: 'a4' | 'a3') {
    await preloadStateSurfaceOverlays(syncedDesignState, token);
    const blob = buildBiscoitoProjetoSheetPdf({
      nome: nome.trim() || 'Biscoito de Golfier',
      diametroBiscoitoCm: diametroBiscoitoEffective,
      diametroBocaCm: diametroBocaEffective,
      alturaBiscoitoCm: alturaBiscoitoEffective,
      perimetroBiscoitoCm: perimetroBiscoito,
      larguraBordaCm: larguraBorda,
      areaTotalCm2,
      tacoCm: tacoCmEffective,
      bainhaCm: bainhaCmEffective,
      tacoSeamCm: Math.max(0, tacoSeamCm || 0),
      designState: syncedDesignState,
      cestoEnabled,
      cestoTopDiametroCm: cestoTopEffective,
      cestoBottomDiametroCm: cestoBottomEffective,
      cestoAlturaCm: cestoAlturaEffective,
      cestoRepeats: bCfg.cestoRepeats,
      pageSize,
    });
    downloadBlob(blob, `projeto-${pageSize}-${slugifyFilename(nome || 'biscoito-golfier')}.pdf`, 'biscoito');
  }

  async function handleDownloadMoldeTaqueado() {
    await preloadStateSurfaceOverlays(syncedDesignState, token);
    const blob = buildBiscoitoMoldeTaqueadoPdf({
      nome: nome.trim() || 'Biscoito de Golfier',
      diametroBiscoitoCm: diametroBiscoitoEffective,
      diametroBocaCm: diametroBocaEffective,
      alturaBiscoitoCm: alturaBiscoitoEffective,
      perimetroBiscoitoCm: perimetroBiscoito,
      larguraBordaCm: larguraBorda,
      areaTotalCm2,
      tacoCm: tacoCmEffective,
      bainhaCm: bainhaCmEffective,
      tacoSeamCm: Math.max(0, tacoSeamCm || 0),
      designState: syncedDesignState,
      cestoEnabled,
      cestoTopDiametroCm: cestoTopEffective,
      cestoBottomDiametroCm: cestoBottomEffective,
      cestoAlturaCm: cestoAlturaEffective,
      cestoRepeats: bCfg.cestoRepeats,
    });
    downloadBlob(blob, `molde-taqueado-1-1-${slugifyFilename(nome || 'biscoito-golfier')}.pdf`, 'biscoito');
  }

  const activeArtMode: 'geometric' | 'taqueado' = isTaqueadoActiveForSurface(bCfg, drawSurface)
    ? 'taqueado'
    : 'geometric';

  const setActiveSurfaceArtMode = (nextMode: 'geometric' | 'taqueado') => {
    setDesignState((prev) => {
      const curCfg = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
      const patch: Partial<BiscoitoCestoConfig> = {};
      if (drawSurface === 'prato') {
        patch.topArtMode = nextMode;
        if (nextMode === 'taqueado' && !curCfg.topTaqueado) {
          patch.topTaqueado = getOrCreateTaqueadoGrid(prev, 'prato');
        }
      } else if (drawSurface === 'gaiola_side') {
        patch.sideArtMode = nextMode;
        if (nextMode === 'taqueado' && !curCfg.sideTaqueado) {
          patch.sideTaqueado = getOrCreateTaqueadoGrid(prev, 'gaiola_side');
        }
      } else {
        patch.cestoArtMode = nextMode;
        if (nextMode === 'taqueado' && !curCfg.cestoTaqueado) {
          patch.cestoTaqueado = getOrCreateTaqueadoGrid(prev, 'cesto_cup');
        }
      }
      return { ...prev, biscoitoConfig: { ...curCfg, ...patch } };
    });
  };

  const renderExportActionsBlock = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div className="bgw-export-card" style={{ borderColor: 'rgba(56, 189, 248, 0.32)' }}>
        <h4 style={{ color: '#7dd3fc' }}>1. Folha Comum (A4 ou A3)</h4>
        <p>Ideal para visualizar o projeto pronto ou imprimir em impressora caseira.</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          {(['a4', 'a3'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              data-testid={`biscoito-sheet-${fmt}`}
              onClick={() => setSheetFormat(fmt)}
              style={{
                padding: '6px',
                borderRadius: '7px',
                fontSize: '0.74rem',
                fontWeight: 700,
                cursor: 'pointer',
                border: sheetFormat === fmt ? '1px solid #38bdf8' : '1px solid #334155',
                background: sheetFormat === fmt ? '#0c4a6e' : '#020617',
                color: sheetFormat === fmt ? '#e0f2fe' : '#cbd5e1',
              }}
            >
              Folha {fmt.toUpperCase()} ({fmt === 'a4' ? '21×29,7' : '29,7×42'})
            </button>
          ))}
        </div>
        <button
          type="button"
          data-testid="biscoito-download-projeto-pdf"
          className="mold-save-button"
          style={{ background: '#0284c7' }}
          onClick={() => void handleDownloadProjetoSheet(sheetFormat)}
        >
          <Download size={15} />
          Baixar Projeto (Folha {sheetFormat.toUpperCase()})
        </button>
      </div>

      <div className="bgw-export-card" style={{ borderColor: 'rgba(34, 197, 94, 0.32)' }}>
        <h4 style={{ color: '#86efac' }}>2. Molde em Tamanho Real 1:1 (c/ Bainha)</h4>
        <p>Pronto para cortar na medida exata em centímetros (plotter ou taqueado).</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
          <label className="auth-field" style={{ marginTop: 0 }}>
            <span style={{ fontSize: '0.68rem' }}>Taco (cm)</span>
            <input type="number" min={1} max={30} step={0.5} {...numericFieldProps(tacoCm, setTacoCm, 1)} />
          </label>
          <label className="auth-field" style={{ marginTop: 0 }}>
            <span style={{ fontSize: '0.68rem' }}>Bainha (cm)</span>
            <input type="number" min={0} max={5} step={0.2} {...numericFieldProps(bainhaCm, setBainhaCm, 0)} />
          </label>
          <label className="auth-field" style={{ marginTop: 0 }}>
            <span style={{ fontSize: '0.68rem' }}>Sobrep. Taco</span>
            <input type="number" min={0} max={3} step={0.1} {...numericFieldProps(tacoSeamCm, setTacoSeamCm, 0)} />
          </label>
        </div>
        <button
          type="button"
          data-testid="biscoito-download-molde-taqueado"
          className="mold-save-button"
          style={{ background: '#16a34a' }}
          onClick={() => void handleDownloadMoldeTaqueado()}
        >
          <Grid3x3 size={15} />
          Baixar Molde Taqueado 1:1
        </button>
        <button
          type="button"
          data-testid="biscoito-download-real-pdf"
          className="mold-save-button"
          style={{ background: '#2563eb' }}
          onClick={() => void handlePlotarMolde()}
        >
          <Printer size={15} />
          Baixar Plotter Completo 1:1 (PDF)
        </button>
      </div>

      <button type="button" className="mold-secondary-button" onClick={() => void handleDownloadPdf()}>
        <Download size={15} /> Baixar Relatório Técnico (PDF)
      </button>
    </div>
  );

  const lateralModelOptions: Array<[BiscoitoLateralModelType, string]> = [
    ['reto', 'Faixa Reta (Padrão)'],
    ['faixa_arte_3d', 'Arte Saindo p/ Fora 3D'],
    ['estrela_3d', 'Estrela 3D'],
    ['coroa_3d', 'Coroa / Pontas 3D'],
    ['arcos_3d', 'Arcos 3D'],
    ['medalhao_3d', 'Medalhão / Escudo'],
    ['chamas_3d', 'Chamas 3D'],
    ['livre_recorte', 'Só Recorte Livre'],
  ];
  const currentLateralModel = bCfg.biscoitoLateralModel ?? 'reto';
  const currentLateralModelLabel =
    lateralModelOptions.find(([id]) => id === currentLateralModel)?.[1] ?? 'Faixa Reta (Padrão)';

  const renderCestoSettingsBlock = () => (
    <div className="bgw-side-section cesto">
      <div className="bgw-side-section-head">
        <span className="bgw-side-section-title" style={{ color: '#fdba74' }}>
          <CestoGolfierIcon size={17} /> Medidas do Cesto
        </span>
        <label style={{ fontSize: '0.74rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={cestoEnabled}
            onChange={(e) => {
              const checked = e.target.checked;
              updateBiscoitoCfg({ cestoEnabled: checked });
              if (checked && !biscoitoVisible) setPreviewMode('cesto_only');
              else if (checked && drawSurface === 'cesto_cup') setPreviewMode('cesto_only');
              else if (!checked) setPreviewMode('biscoito_only');
            }}
          />
          Ativo
        </label>
      </div>

      {!cestoEnabled ? (
        <span className="bgw-field-hint">
          O Cesto está desligado neste projeto. Marque <strong>Ativo</strong> acima se quiser incluir um Cesto embaixo do Biscoito.
        </span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
          <div>
            <span style={{ fontSize: '0.73rem', color: '#cbd5e1', fontWeight: 600, display: 'block', marginBottom: '5px' }}>
              Formato do Cesto:
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '5px' }}>
              {(
                [
                  ['round', 'Redondo'],
                  ['polygon', 'Poligonal'],
                  ['pointed', 'Pontas Agudas'],
                  ['custom', 'Formato do Desenho'],
                ] as const
              ).map(([shId, shLabel]) => (
                <button
                  key={shId}
                  type="button"
                  data-testid={`cesto-shape-${shId}`}
                  onClick={() => {
                    updateBiscoitoCfg({
                      cestoShape: shId,
                      cestoRepeats: shId === 'round' ? bCfg.cestoRepeats : cestoSides,
                    });
                    setPreviewMode('cesto_only');
                  }}
                  style={{
                    padding: '6px 5px',
                    borderRadius: '7px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: cestoShape === shId ? '1px solid #fb923c' : '1px solid #334155',
                    background: cestoShape === shId ? 'rgba(249, 115, 22, 0.25)' : '#020617',
                    color: cestoShape === shId ? '#fed7aa' : '#cbd5e1',
                  }}
                >
                  {shLabel}
                </button>
              ))}
            </div>
          </div>

          {cestoShape === 'custom' && (
            <div style={{ background: 'rgba(56, 189, 248, 0.08)', border: '1px solid rgba(56, 189, 248, 0.25)', borderRadius: '8px', padding: '7px 9px', fontSize: '0.71rem', color: '#bae6fd', lineHeight: 1.4 }}>
              Tudo o que você desenhar e pintar no quadro vira um lado do cesto no 3D; a área de fora fica transparente.
            </div>
          )}

          {cestoShape !== 'round' && (
            <div style={{ display: 'grid', gridTemplateColumns: cestoShape === 'pointed' ? '1fr 1fr' : '1fr', gap: '8px' }}>
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>
                  {cestoShape === 'custom'
                    ? 'Qtd. de Lados'
                    : cestoShape === 'pointed'
                      ? 'Qtd. de Pontas'
                      : 'Qtd. de Lados'}
                </span>
                {cestoShape === 'custom' ? (
                  <input
                    type="number"
                    min={3}
                    max={24}
                    step={1}
                    data-testid="cesto-custom-repeats"
                    value={bCfg.cestoRepeats}
                    onChange={(e) => {
                      const n = Math.max(3, Math.min(24, Math.round(Number(e.target.value) || 3)));
                      updateBiscoitoCfg({ cestoSides: n, cestoRepeats: n });
                    }}
                  />
                ) : (
                  <select
                    value={cestoSides}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      updateBiscoitoCfg({ cestoSides: n, cestoRepeats: n });
                    }}
                    style={{ width: '100%', padding: '7px', borderRadius: '6px', background: '#020617', color: '#f8fafc', border: '1px solid #334155' }}
                  >
                    {CESTO_SIDES_OPTIONS.map((n) => (
                      <option key={n} value={n}>
                        {n} {cestoShape === 'pointed' ? 'pontas' : 'lados'}
                      </option>
                    ))}
                  </select>
                )}
              </label>

              {cestoShape === 'pointed' && (
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Altura Ponta (cm)</span>
                  <input type="number" min={2} max={30} step={0.5} {...cfgNumField('cestoPontaCm', 2, 30)} />
                </label>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Boca de cima (cm)</span>
              <input type="number" min={8} step={0.5} {...cfgNumField('cestoTopDiametroCm', 8)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Fundo do cesto (cm)</span>
              <input type="number" min={5} step={0.5} {...cfgNumField('cestoBottomDiametroCm', 5)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Altura do cesto (cm)</span>
              <input type="number" min={8} step={0.5} {...cfgNumField('cestoAlturaCm', 8)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Cordinhas (cm)</span>
              <input type="number" min={4} step={0.5} {...cfgNumField('cestoGapCm', 4)} />
            </label>
            {cestoShape !== 'custom' && (
              <label className="auth-field" style={{ marginTop: 0, gridColumn: '1 / -1' }}>
                <span>Quantas vezes a arte repete em volta ({bCfg.cestoRepeats}×)</span>
                <input type="number" min={1} max={24} step={1} {...cfgNumField('cestoRepeats', 1, 24, true)} />
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const renderBiscoitoSettingsBlock = () => (
    <div className="bgw-side-section biscoito">
      <div className="bgw-side-section-head">
        <span className="bgw-side-section-title" style={{ color: '#7dd3fc' }}>
          <BiscoitoGolfierIcon size={17} /> Medidas do Biscoito
        </span>
        <label style={{ fontSize: '0.74rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={biscoitoVisible}
            onChange={(e) => {
              const checked = e.target.checked;
              updateBiscoitoCfg({ biscoitoVisible: checked });
              if (!checked && cestoEnabled) {
                setPreviewMode('cesto_only');
                setDrawSurface('cesto_cup');
              } else if (checked) {
                setPreviewMode(cestoEnabled ? 'full' : 'biscoito_only');
              }
            }}
          />
          Ativo
        </label>
      </div>

      {!biscoitoVisible ? (
        <span className="bgw-field-hint">
          O Biscoito está desligado neste projeto. Marque <strong>Ativo</strong> acima se quiser montar Biscoito + Cesto juntos.
        </span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: biscoitoShape === 'polygon' ? '1fr 1fr' : '1fr', gap: '8px' }}>
            <div>
              <span style={{ fontSize: '0.73rem', color: '#cbd5e1', fontWeight: 600, display: 'block', marginBottom: '5px' }}>
                Formato do Biscoito:
              </span>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
                {(
                  [
                    ['round', 'Redondo'],
                    ['polygon', 'Poligonal'],
                  ] as const
                ).map(([shId, shLabel]) => (
                  <button
                    key={shId}
                    type="button"
                    onClick={() =>
                      updateBiscoitoCfg({
                        biscoitoShape: shId,
                        biscoitoRepeats: shId === 'polygon' ? biscoitoSides : bCfg.biscoitoRepeats,
                      })
                    }
                    style={{
                      padding: '6px 4px',
                      borderRadius: '7px',
                      fontSize: '0.73rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: biscoitoShape === shId ? '1px solid #38bdf8' : '1px solid #334155',
                      background: biscoitoShape === shId ? 'rgba(56, 189, 248, 0.22)' : '#020617',
                      color: biscoitoShape === shId ? '#e0f2fe' : '#cbd5e1',
                    }}
                  >
                    {shLabel}
                  </button>
                ))}
              </div>
            </div>

            {biscoitoShape === 'polygon' && (
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>Qtd. de Lados</span>
                <select
                  value={biscoitoSides}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    updateBiscoitoCfg({ biscoitoSides: n, biscoitoRepeats: n });
                  }}
                  style={{ width: '100%', padding: '7px', borderRadius: '6px', background: '#020617', color: '#f8fafc', border: '1px solid #334155' }}
                >
                  {CESTO_SIDES_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n} lados
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div>
            <span style={{ fontSize: '0.72rem', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>
              Como medir o furo da boca do balão:
            </span>
            <div className="bandeira-sidebar-tabs" style={{ background: '#020617', marginBottom: 0 }}>
              <button type="button" className={modoBoca === 'arco' ? 'active' : ''} onClick={() => setModoBoca('arco')}>
                Arco da Boca
              </button>
              <button type="button" className={modoBoca === 'diametro' ? 'active' : ''} onClick={() => setModoBoca('diametro')}>
                Diâmetro Direto
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
            {modoBoca === 'arco' ? (
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>Arco da Boca (cm)</span>
                <input type="number" min={1} step={0.5} {...numericFieldProps(arcoBocaCm, setArcoBocaCm, 1)} />
              </label>
            ) : (
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>Diâmetro Boca (cm)</span>
                <input type="number" min={1} step={0.5} {...numericFieldProps(diametroBocaDirectCm, setDiametroBocaDirectCm, 1)} />
              </label>
            )}
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Largura Total (cm)</span>
              <input type="number" min={1} step={0.5} {...numericFieldProps(diametroBiscoitoCm, setDiametroBiscoitoCm, 1)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Altura da Faixa (cm)</span>
              <input type="number" min={1} step={0.5} {...numericFieldProps(alturaBiscoitoCm, setAlturaBiscoitoCm, 1)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Repetições na volta</span>
              <input type="number" min={1} max={24} step={1} {...cfgNumField('biscoitoRepeats', 1, 24, true)} />
            </label>
          </div>
          <span className="bgw-field-hint">
            Dica: coloque <strong>1</strong> em &quot;Repetições na volta&quot; se quiser uma arte única dando a volta toda, ou <strong>2 a 8</strong> para repetir o desenho.
          </span>
        </div>
      )}
    </div>
  );

  const activeTipText =
    activeArtMode === 'taqueado'
      ? 'Modo Taqueado: escolha quantas repetições e tacos quer na grade abaixo, clique nos quadradinhos para pintar e depois baixe o molde taqueado 1:1 pronto.'
      : drawSurface === 'gaiola_side'
        ? 'Você está editando a Faixa Lateral do Biscoito. Para colocar uma imagem pronta, cole o link no quadro "Colocar Imagem" à direita e clique em "Preencher Biscoito Todo (100%)".'
        : drawSurface === 'prato'
          ? 'Você está editando o Tampo/Disco (parte de cima e de baixo do biscoito). O círculo no centro é o furo onde encaixa a boca do balão.'
          : 'Você está editando a parede do Cesto de Golfier. Escolha o formato do cesto (Redondo, Poligonal, Pontas ou Desenho Livre) no painel de Medidas à direita.';

  return (
    <div className="bgw-root">
      {/* Cabecalho Limpo + Navegacao em Passos */}
      <header className="bgw-topbar">
        <div className="bgw-brand">
          <div className="bgw-brand-icon">
            <BiscoitoECestoIcon size={24} />
          </div>
          <div>
            <h2>Biscoito &amp; Cesto de Golfier</h2>
            <p>Monte seu projeto em 3 passos simples: escolha a peça, faça a arte vendo o 3D e baixe o molde pronto.</p>
          </div>
        </div>

        <nav className="bgw-nav" aria-label="Etapas do Biscoito de Golfier">
          <button
            type="button"
            data-testid="biscoito-tab-new"
            className={`bgw-nav-btn ${topTab === 'new' ? 'active' : ''}`}
            onClick={() => setTopTab('new')}
          >
            <span className="bgw-step-num">1</span>
            <span>Início</span>
          </button>
          <button
            type="button"
            data-testid="biscoito-tab-editor"
            className={`bgw-nav-btn ${topTab === 'editor' ? 'active' : ''}`}
            onClick={() => setTopTab('editor')}
          >
            <span className="bgw-step-num">2</span>
            <span>Desenhar &amp; 3D</span>
          </button>
          <button
            type="button"
            data-testid="biscoito-tab-molds"
            className={`bgw-nav-btn ${topTab === 'molds' ? 'active' : ''}`}
            onClick={() => setTopTab('molds')}
          >
            <span className="bgw-step-num">3</span>
            <span>Moldes &amp; PDF</span>
          </button>
          <button
            type="button"
            data-testid="biscoito-tab-saved"
            className={`bgw-nav-btn ${topTab === 'saved' ? 'active' : ''}`}
            onClick={() => setTopTab('saved')}
          >
            <FolderOpen size={14} />
            <span>Salvos ({savedModels.length})</span>
          </button>
        </nav>
      </header>

      {/* ABA 1: INICIO — ESCOLHER O QUE CRIAR */}
      {topTab === 'new' && (
        <div className="bgw-start-hero">
          <div className="bgw-start-head">
            <div>
              <h3>O que você quer criar agora?</h3>
              <p>Clique em uma das 3 opções abaixo para abrir o editor já configurado para você.</p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '0.78rem', padding: '7px 12px' }}
                onClick={() => setTopTab('editor')}
              >
                Continuar: {nome}
              </button>
              {savedModels.length > 0 && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '0.78rem', padding: '7px 12px' }}
                  onClick={() => setTopTab('saved')}
                >
                  <FolderOpen size={14} /> Abrir Salvos ({savedModels.length})
                </button>
              )}
            </div>
          </div>

          <div className="bgw-start-grid">
            <button
              type="button"
              data-testid="biscoito-start-biscoito"
              className="bgw-start-card sky"
              onClick={() => startPresetCreation('biscoito')}
            >
              <div className="bgw-start-visual">
                <BiscoitoGolfierIcon size={32} />
              </div>
              <div className="bgw-start-title">Só Biscoito de Golfier</div>
              <p className="bgw-start-desc">
                Aro cilíndrico que encaixa na boca do balão, com tampo, fundo e faixa lateral personalizada.
              </p>
              <ul className="bgw-start-list">
                <li><Check size={13} color="#38bdf8" /> Coloque imagem pronta em 100% da faixa</li>
                <li><Check size={13} color="#38bdf8" /> Modo Desenho Livre ou Taqueado</li>
                <li><Check size={13} color="#38bdf8" /> Molde 1:1 com bainha pronto para imprimir</li>
              </ul>
              <span className="bgw-start-cta">
                Criar Biscoito <ArrowRight size={15} />
              </span>
            </button>

            <button
              type="button"
              data-testid="biscoito-start-cesto"
              className="bgw-start-card amber"
              onClick={() => startPresetCreation('cesto')}
            >
              <div className="bgw-start-visual">
                <CestoGolfierIcon size={32} />
              </div>
              <div className="bgw-start-title">Só Cesto de Golfier</div>
              <p className="bgw-start-desc">
                Cesto pendurado embaixo da boca do balão, no formato redondo, poligonal, pontas ou recorte livre.
              </p>
              <ul className="bgw-start-list">
                <li><Check size={13} color="#fb923c" /> 4 formatos (Redondo, Poligonal, Pontas, Livre)</li>
                <li><Check size={13} color="#fb923c" /> Prévia 3D girando ao vivo enquanto edita</li>
                <li><Check size={13} color="#fb923c" /> Molde 1:1 pronto para cortar e montar</li>
              </ul>
              <span className="bgw-start-cta">
                Criar Cesto <ArrowRight size={15} />
              </span>
            </button>

            <button
              type="button"
              data-testid="biscoito-start-full"
              className="bgw-start-card emerald"
              onClick={() => startPresetCreation('full')}
            >
              <span className="bgw-start-badge">Mais completo</span>
              <div className="bgw-start-visual">
                <BiscoitoECestoIcon size={32} />
              </div>
              <div className="bgw-start-title">Biscoito + Cesto Juntos</div>
              <p className="bgw-start-desc">
                Monte o conjunto completo acoplado com cordinhas, edite todas as partes e leve direto pro Balão 3D.
              </p>
              <ul className="bgw-start-list">
                <li><Check size={13} color="#4ade80" /> Tampo, Faixa Lateral e Cesto no mesmo projeto</li>
                <li><Check size={13} color="#4ade80" /> Veja o conjunto inteiro montado em 3D</li>
                <li><Check size={13} color="#4ade80" /> Salve e aplique direto na aba 3D e Fotos</li>
              </ul>
              <span className="bgw-start-cta">
                Criar Conjunto Completo <ArrowRight size={15} />
              </span>
            </button>
          </div>

          <div className="bgw-howto-strip">
            <div className="bgw-howto-step">
              <span className="bgw-howto-badge">1</span>
              <div>
                <strong>Escolha a peça acima</strong>
                <span>Só Biscoito, Só Cesto ou os dois juntos — você pode ligar/desligar depois.</span>
              </div>
            </div>
            <div className="bgw-howto-step">
              <span className="bgw-howto-badge">2</span>
              <div>
                <strong>Coloque sua arte ou desenhe</strong>
                <span>Use uma imagem por link (com preenchimento 100%), desenhe formas ou pinte no modo Taqueado.</span>
              </div>
            </div>
            <div className="bgw-howto-step">
              <span className="bgw-howto-badge">3</span>
              <div>
                <strong>Salve ou baixe o PDF</strong>
                <span>Acompanhe no 3D ao vivo, salve para usar no Balão 3D ou baixe o molde 1:1 pronto.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: DESENHAR & PREVIA 3D AO VIVO */}
      {topTab === 'editor' && (
        <div className="bgw-editor-layout">
          {/* Coluna Esquerda: Seletor Didatico das Pecas + Area de Desenho */}
          <div className="bgw-editor-main">
            <div className="bgw-selector-card">
              <div className="bgw-selector-row">
                <div className="bgw-selector-label">
                  <strong>1. Qual parte você quer editar?</strong>
                  <span>Clique na peça para abrir o quadro de desenho dela</span>
                </div>

                <div className="bgw-piece-grid">
                  <button
                    type="button"
                    data-testid="biscoito-surface-side"
                    className={`bgw-piece-btn ${drawSurface === 'gaiola_side' ? 'active' : ''} ${!biscoitoVisible ? 'is-off' : ''}`}
                    onClick={() => handleSelectDrawSurface('gaiola_side')}
                  >
                    <span className="bgw-piece-icon">
                      <BiscoitoGolfierIcon size={20} />
                    </span>
                    <span className="bgw-piece-text">
                      <strong>Faixa Lateral</strong>
                      <small>
                        {biscoitoVisible
                          ? `Volta externa (${bCfg.biscoitoRepeats}×)`
                          : 'Desligado — clique p/ ativar'}
                      </small>
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="biscoito-surface-prato"
                    className={`bgw-piece-btn ${drawSurface === 'prato' ? 'active' : ''} ${!biscoitoVisible ? 'is-off' : ''}`}
                    onClick={() => handleSelectDrawSurface('prato')}
                  >
                    <span className="bgw-piece-icon">
                      <CircleDot size={20} />
                    </span>
                    <span className="bgw-piece-text">
                      <strong>Tampo / Disco</strong>
                      <small>
                        {biscoitoVisible
                          ? `Parte superior (Ø ${diametroBiscoitoEffective} cm)`
                          : 'Desligado — clique p/ ativar'}
                      </small>
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="biscoito-surface-cesto"
                    className={`bgw-piece-btn cesto ${drawSurface === 'cesto_cup' ? 'active' : ''} ${!cestoEnabled ? 'is-off' : ''}`}
                    onClick={() => handleSelectDrawSurface('cesto_cup')}
                  >
                    <span className="bgw-piece-icon">
                      <CestoGolfierIcon size={20} />
                    </span>
                    <span className="bgw-piece-text">
                      <strong>Cesto de Golfier</strong>
                      <small>
                        {cestoEnabled
                          ? `Parede do cesto (${bCfg.cestoRepeats}×)`
                          : 'Desligado — clique p/ ativar'}
                      </small>
                    </span>
                  </button>
                </div>
              </div>

              <div className="bgw-mode-bar">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
                  <div className="bgw-selector-label">
                    <strong>2. Como você quer criar a arte desta parte?</strong>
                  </div>
                  <div className="bgw-artmode-group">
                    <button
                      type="button"
                      data-testid="biscoito-artmode-geometric"
                      className={`bgw-artmode-btn ${activeArtMode === 'geometric' ? 'active-geo' : ''}`}
                      onClick={() => setActiveSurfaceArtMode('geometric')}
                    >
                      <Paintbrush size={17} style={{ flexShrink: 0 }} />
                      <div>
                        <strong>Imagem / Desenho Livre</strong>
                        <small>Colar imagem pronta (URL), linhas, formas e cores</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      data-testid="biscoito-artmode-taqueado"
                      className={`bgw-artmode-btn ${activeArtMode === 'taqueado' ? 'active-taq' : ''}`}
                      onClick={() => setActiveSurfaceArtMode('taqueado')}
                    >
                      <Grid3x3 size={17} style={{ flexShrink: 0 }} />
                      <div>
                        <strong>Taqueado (Grade de Tacos)</strong>
                        <small>Pintar quadradinho por quadradinho com molde 1:1</small>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Dica contextual simples em 1 linha */}
            <div className="bgw-tip-banner">
              <Info size={16} />
              <span>{activeTipText}</span>
            </div>

            {/* Opcao avancada de Recorte 3D da Borda — recolhida quando Faixa Reta, zero duplicacao */}
            {activeArtMode === 'geometric' && drawSurface === 'gaiola_side' ? (
              <details className="bgw-cutout-box" open={currentLateralModel !== 'reto'}>
                <summary className="bgw-cutout-summary">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <Sparkles size={14} color="#f59e0b" />
                    Formato da borda lateral (Opcional — deixe em Faixa Reta para biscoito normal)
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span className={`bgw-cutout-pill ${currentLateralModel !== 'reto' ? 'is-3d' : ''}`}>
                      {currentLateralModelLabel}
                    </span>
                    <ChevronDown size={14} color="#94a3b8" />
                  </span>
                </summary>
                <div className="bgw-cutout-grid">
                  {lateralModelOptions.map(([mId, mLabel]) => {
                    const active = currentLateralModel === mId;
                    return (
                      <button
                        key={mId}
                        type="button"
                        data-testid={`biscoito-lateral-model-${mId}`}
                        onClick={() => updateBiscoitoCfg({ biscoitoLateralModel: mId })}
                        style={{
                          padding: '5px 9px',
                          borderRadius: '7px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: active ? '1px solid #f59e0b' : '1px solid #334155',
                          background: active ? 'rgba(245, 158, 11, 0.24)' : '#020617',
                          color: active ? '#fde68a' : '#cbd5e1',
                        }}
                      >
                        {mLabel}
                      </button>
                    );
                  })}
                </div>
                {currentLateralModel !== 'reto' ? (
                  <label style={{ fontSize: '0.72rem', color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '9px' }}>
                    <span>Altura da arte saindo para fora ({Math.round((bCfg.biscoitoProtrudeRatio ?? 0.65) * 100)}%)</span>
                    <input
                      type="range"
                      min={0.3}
                      max={1.25}
                      step={0.05}
                      value={bCfg.biscoitoProtrudeRatio ?? 0.65}
                      onChange={(e) => updateBiscoitoCfg({ biscoitoProtrudeRatio: Number(e.target.value) })}
                    />
                  </label>
                ) : null}
              </details>
            ) : null}

            {activeArtMode === 'taqueado' ? (
              <TaqueadoSurfacePanel
                surface={drawSurface}
                state={syncedDesignState}
                onChangeState={setDesignState}
                tacoCm={tacoCm}
                onChangeTacoCm={setTacoCm}
                bainhaCm={bainhaCm}
                onChangeBainhaCm={setBainhaCm}
                tacoSeamCm={tacoSeamCm}
                onChangeTacoSeamCm={setTacoSeamCm}
                onSyncDimensionsToTaco={(perimCm, hCm) => {
                  const nextDiam = Math.max(8, Math.round((perimCm / Math.PI) * 10) / 10);
                  if (drawSurface === 'gaiola_side') {
                    setDiametroBiscoitoCm(nextDiam);
                    setAlturaBiscoitoCm(Math.max(4, Math.round(hCm * 10) / 10));
                    setStatusMsg({ kind: 'ok', text: `Biscoito ajustado para ${nextDiam} cm (Ø) × ${hCm} cm (${perimCm} cm de perímetro exato).` });
                  } else if (drawSurface === 'cesto_cup') {
                    const ratio = cestoTopEffective > 0 ? cestoBottomEffective / cestoTopEffective : 0.67;
                    updateBiscoitoCfg({
                      cestoTopDiametroCm: nextDiam,
                      cestoBottomDiametroCm: Math.max(6, Math.round(nextDiam * ratio * 10) / 10),
                      cestoAlturaCm: Math.max(8, Math.round(hCm * 10) / 10),
                    });
                    setStatusMsg({ kind: 'ok', text: `Cesto ajustado para Ø boca ${nextDiam} cm × ${hCm} cm conforme tamanho exato do taco.` });
                  }
                }}
                onDownloadMoldeTaqueado={() => void handleDownloadMoldeTaqueado()}
                title={
                  drawSurface === 'prato'
                    ? `Taqueado — Tampo do Biscoito (${biscoitoShape === 'polygon' ? `${biscoitoSides} lados` : 'Redondo'})`
                    : drawSurface === 'gaiola_side'
                      ? 'Taqueado — Faixa Lateral do Biscoito'
                      : 'Taqueado — Cesto de Golfier'
                }
                subtitle="Defina a quantidade de tacos, pinte clicando na grade e baixe o molde 1:1 pronto."
              />
            ) : (
              <SquareSurfaceDrawPanel
                surface={drawSurface}
                state={syncedDesignState}
                onChangeState={setDesignState}
                repeats={drawSurface === 'gaiola_side' ? bCfg.biscoitoRepeats : bCfg.cestoRepeats}
                title={
                  drawSurface === 'prato'
                    ? `Tampo / Disco do Biscoito (${biscoitoShape === 'polygon' ? `${biscoitoSides} lados` : 'Redondo'})`
                    : drawSurface === 'gaiola_side'
                      ? 'Faixa Lateral do Biscoito'
                      : `Cesto de Golfier — ${cestoShape === 'custom' ? `Desenho Livre (${bCfg.cestoRepeats} lados)` : cestoShape === 'pointed' ? `Pontas Agudas (${cestoSides} pontas)` : cestoShape === 'polygon' ? `Poligonal (${cestoSides} lados)` : 'Redondo'}`
                }
                subtitle={
                  drawSurface === 'prato'
                    ? `Largura total ${diametroBiscoitoEffective.toFixed(1)} cm · Furo da boca ${diametroBocaEffective.toFixed(1)} cm.`
                    : drawSurface === 'gaiola_side'
                      ? bCfg.biscoitoRepeats === 1
                        ? 'Esta faixa dá 1 volta inteira única no Biscoito (sem repetir).'
                        : `Este desenho se repete ${bCfg.biscoitoRepeats}× em volta do Biscoito.`
                      : cestoShape === 'custom'
                        ? `Tudo que você desenhar e pintar aparece no 3D repetido ${bCfg.cestoRepeats}× em volta.`
                        : cestoShape === 'pointed'
                          ? `A linha tracejada azul no topo marca o corte das ${cestoSides} pontas (${cestoPontaCm} cm).`
                          : `Este desenho se repete ${bCfg.cestoRepeats}× em volta do Cesto (${cestoTopEffective} → ${cestoBottomEffective} cm × ${cestoAlturaEffective} cm).`
                }
              />
            )}
          </div>

          {/* Coluna Direita: Previa 3D ao vivo + Medidas da Peca Atual / Salvar & PDF */}
          <aside className="bgw-editor-side">
            <BiscoitoCestoPreview3D
              state={syncedDesignState}
              focusMode={previewMode}
              onFocusModeChange={setPreviewMode}
              height={280}
            />

            <div className="bandeira-sidebar-tabs" style={{ background: '#0f172a', marginBottom: 0 }}>
              <button
                type="button"
                className={editorSideTab === 'config' ? 'active' : ''}
                onClick={() => setEditorSideTab('config')}
              >
                <SlidersHorizontal size={13} /> Medidas
              </button>
              <button
                type="button"
                className={editorSideTab === 'save' ? 'active' : ''}
                onClick={() => setEditorSideTab('save')}
              >
                <Save size={13} /> Salvar &amp; PDF
              </button>
            </div>

            {editorSideTab === 'config' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Nome do Projeto</span>
                  <input type="text" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Biscoito Brasil 60cm" />
                </label>

                {drawSurface === 'cesto_cup' ? (
                  <>
                    {renderCestoSettingsBlock()}
                    <details className="bgw-cutout-box">
                      <summary className="bgw-cutout-summary">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#7dd3fc' }}>
                          <BiscoitoGolfierIcon size={15} />
                          {biscoitoVisible ? 'Medidas do Biscoito (ativo)' : '+ Adicionar Biscoito junto'}
                        </span>
                        <ChevronDown size={14} color="#94a3b8" />
                      </summary>
                      <div style={{ marginTop: '10px' }}>{renderBiscoitoSettingsBlock()}</div>
                    </details>
                  </>
                ) : (
                  <>
                    {renderBiscoitoSettingsBlock()}
                    <details className="bgw-cutout-box">
                      <summary className="bgw-cutout-summary">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#fdba74' }}>
                          <CestoGolfierIcon size={15} />
                          {cestoEnabled ? 'Medidas do Cesto (ativo)' : '+ Adicionar Cesto embaixo'}
                        </span>
                        <ChevronDown size={14} color="#94a3b8" />
                      </summary>
                      <div style={{ marginTop: '10px' }}>{renderCestoSettingsBlock()}</div>
                    </details>
                  </>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div className="bgw-export-card">
                  <h4>Salvar na sua conta</h4>
                  <p>Guarde o projeto para editar depois ou usar no seu Balão 3D.</p>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="mold-save-button"
                      disabled={saving}
                      style={{ flex: 1, background: '#0284c7' }}
                      onClick={() => void saveBiscoitoModel(false)}
                    >
                      <Save size={15} />
                      {saving ? 'Salvando...' : projectId ? 'Atualizar' : 'Salvar Modelo'}
                    </button>
                    <button
                      type="button"
                      className="mold-secondary-button"
                      style={{ padding: '8px 12px' }}
                      onClick={() => setTopTab('new')}
                      title="Começar um novo projeto"
                    >
                      <Plus size={15} /> Novo
                    </button>
                  </div>

                  {onUseIn3D && (
                    <button
                      type="button"
                      className="mold-save-button"
                      disabled={saving}
                      style={{ background: '#16a34a' }}
                      onClick={() => void saveBiscoitoModel(true)}
                    >
                      <Play size={15} />
                      Salvar e Aplicar no Balão 3D
                    </button>
                  )}
                </div>

                {renderExportActionsBlock()}

                <button type="button" className="mold-secondary-button" onClick={() => setTopTab('molds')}>
                  <Layers size={15} /> Ver Planificação 2D &amp; Contagem de Tacos
                </button>
              </div>
            )}

            {statusMsg && (
              <div
                style={{
                  fontSize: '12px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: statusMsg.kind === 'ok' ? 'rgba(22, 163, 74, 0.18)' : 'rgba(220, 38, 38, 0.18)',
                  color: statusMsg.kind === 'ok' ? '#86efac' : '#fca5a5',
                  border: `1px solid ${statusMsg.kind === 'ok' ? 'rgba(34, 197, 94, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                }}
              >
                {statusMsg.text}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* ABA 3: MOLDES 2D TECNICOS & PDF 1:1 */}
      {topTab === 'molds' && (
        <div className="bandeira-workspace" style={{ gap: '18px' }}>
          <div className="bandeira-main-panel">
            <div className="bgw-tip-banner" style={{ marginBottom: '10px' }}>
              <Info size={16} />
              <span>
                Aqui você vê o desenho técnico planificado com as medidas exatas em cm. Ajuste o <strong>Tamanho do Taco</strong> e a <strong>Bainha</strong> à direita e escolha qual PDF deseja baixar.
              </span>
            </div>
            <div
              className="bandeira-canvas-container"
              style={{
                position: 'relative',
                width: '100%',
                height: cestoEnabled ? '640px' : '520px',
                background: '#090d16',
                borderRadius: '12px',
                overflow: 'hidden',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <canvas
                ref={canvas2dRef}
                width={850}
                height={cestoEnabled ? 640 : 520}
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </div>
          </div>

          <div className="bandeira-side-panel" style={{ width: '360px', maxWidth: '100%', flexShrink: 0 }}>
            <div className="bandeira-side-content">
              <h3>
                <Layers size={16} /> Moldes 2D &amp; Impressão 1:1
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px', marginTop: '8px' }}>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Tamanho do Taco (cm)</span>
                  <input type="number" min={1} step={1} {...numericFieldProps(tacoCm, setTacoCm, 5)} />
                </label>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Bainha (cm)</span>
                  <input type="number" min={0} step={0.5} {...numericFieldProps(bainhaCm, setBainhaCm, 1)} />
                </label>
              </div>

              <div style={{ background: 'rgba(59, 130, 246, 0.1)', border: '1px solid rgba(59, 130, 246, 0.3)', padding: '10px', borderRadius: '8px', marginTop: '12px' }}>
                <span style={{ color: '#93c5fd', fontSize: '11px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                  Resumo da Malha (Taco {tacoCmEffective}cm | Bainha {bainhaCmEffective}cm)
                </span>
                <div style={{ color: '#ffffff', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span>• Tampo Superior: <strong>{tacosTampo} tacos</strong></span>
                  <span>• Fundo Inferior: <strong>{tacosFundo} tacos</strong></span>
                  <span>• Faixa Lateral: <strong>{tacosLateral} tacos</strong></span>
                  {cestoEnabled && (
                    <span style={{ color: '#fdba74' }}>
                      • Cesto:{' '}
                      <strong>
                        {cestoShape === 'custom'
                          ? `Desenho Livre · ${bCfg.cestoRepeats} lados`
                          : cestoShape === 'pointed'
                            ? `${cestoSides} pontas agudas`
                            : cestoShape === 'polygon'
                              ? `${cestoSides} lados`
                              : 'Redondo'}{' '}
                        ({bCfg.cestoRepeats} gomos)
                      </strong>
                    </span>
                  )}
                  <span style={{ color: '#facc15', marginTop: '4px', fontWeight: 700, fontSize: '13px' }}>
                    Total Biscoito: {tacosTotal} Tacos
                  </span>
                </div>
              </div>

              <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {renderExportActionsBlock()}
                <button type="button" className="mold-secondary-button" onClick={handleDownloadPng}>
                  <FileImage size={16} /> Baixar Imagem (PNG)
                </button>
                <button type="button" className="mold-secondary-button" onClick={() => setTopTab('editor')}>
                  <Box size={16} /> Voltar para Desenhar &amp; 3D
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: MODELOS SALVOS */}
      {topTab === 'saved' && (
        <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '14px', padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', color: '#f8fafc' }}>
                Seus Modelos Salvos ({savedModels.length})
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                Clique em &quot;Abrir no Editor&quot; para continuar editando ou em &quot;Usar no 3D&quot; para aplicar no balão.
              </p>
            </div>
            <button type="button" className="btn-primary" style={{ fontSize: '0.82rem', padding: '7px 14px' }} onClick={() => setTopTab('new')}>
              <Plus size={15} /> Criar Novo Modelo
            </button>
          </div>

          {savedModels.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: '#94a3b8', fontSize: '0.88rem' }}>
              Nenhum modelo de Biscoito ou Cesto salvo ainda. Crie um no estúdio e clique em <strong>Salvar Modelo</strong>.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
              {savedModels.map((proj) => {
                const pCfg = proj.state?.biscoitoConfig;
                const pShape = pCfg?.cestoShape ?? 'round';
                const hasBiscoito = pCfg?.biscoitoVisible !== false;
                const hasCesto = Boolean(pCfg?.cestoEnabled);
                return (
                  <div
                    key={proj.id}
                    style={{
                      background: '#020617',
                      border: projectId === proj.id ? '1px solid #38bdf8' : '1px solid #1e293b',
                      borderRadius: '12px',
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                      <div
                        style={{
                          width: '36px',
                          height: '36px',
                          borderRadius: '9px',
                          background: 'rgba(15, 23, 42, 0.9)',
                          border: '1px solid #1e293b',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: hasBiscoito && hasCesto ? '#4ade80' : hasCesto ? '#fb923c' : '#38bdf8',
                          flexShrink: 0,
                        }}
                      >
                        {hasBiscoito && hasCesto ? (
                          <BiscoitoECestoIcon size={20} />
                        ) : hasCesto ? (
                          <CestoGolfierIcon size={20} />
                        ) : (
                          <BiscoitoGolfierIcon size={20} />
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#f8fafc' }}>{proj.nome}</div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '3px' }}>
                          {hasBiscoito ? `Biscoito Ø ${proj.largura_cm} cm` : 'Somente Cesto'}
                          {hasBiscoito && hasCesto ? ' · ' : ''}
                          {hasCesto
                            ? `Cesto ${pShape === 'custom' ? 'Desenho Livre' : pShape === 'pointed' ? 'Pontas Agudas' : pShape === 'polygon' ? 'Poligonal' : 'Redondo'} Ø ${pCfg?.cestoTopDiametroCm ?? 42} cm`
                            : hasBiscoito
                              ? ' · Sem Cesto'
                              : ''}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: 'auto' }}>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ flex: 1, fontSize: '0.76rem', padding: '6px 10px' }}
                        onClick={() => handleLoadSavedProject(proj)}
                      >
                        Abrir no Editor
                      </button>
                      {onUseIn3D && (
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ fontSize: '0.76rem', padding: '6px 10px', borderColor: '#16a34a', color: '#86efac' }}
                          onClick={() => onUseIn3D(proj)}
                        >
                          Usar no 3D
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteSavedProject(proj.id)}
                        title="Excluir modelo"
                        style={{
                          padding: '6px 8px',
                          borderRadius: '7px',
                          border: '1px solid #7f1d1d',
                          background: '#450a0a',
                          color: '#fecaca',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
