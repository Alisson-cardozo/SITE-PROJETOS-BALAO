import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Circle,
  CircleDot,
  Download,
  Eraser,
  FileCode2,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Grid3x3,
  HelpCircle,
  Hexagon,
  Loader2,
  Minus,
  Move,
  PaintBucket,
  Pencil,
  Plus,
  Printer,
  Save,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { SurfaceUrlOverlayBox } from '../components/SurfaceUrlOverlayBox';
import {
  drawOverlayTransformGizmo,
  getSurfaceOverlayDrawBox,
  hitTestOverlayHandle,
  preloadStateSurfaceOverlays,
  sanitizeSurfaceOverlaysForSave,
  subscribeSurfaceOverlayUpdates,
  type OverlayHandleHit,
} from '../lib/surfaceUrlOverlay';
import {
  getOrCreateTaqueadoGrid,
  isTaqueadoActiveForSurface,
  renderTaqueadoSurfaceToCanvas,
  summarizeTaqueadoColors,
} from '../lib/biscoitoTaqueadoEngine';
import {
  buildColoredPolarModel,
  buildColoredSquareModel,
  buildGaiolaPratoSvg,
  buildPolarSnapPoints,
  buildPratoPresetStrokes,
  buildSidePresetStrokes,
  buildSideSnapPoints,
  canvasPxToPolar,
  canvasPxToSquare,
  clampPointToSurface,
  COLOR_PALETTE_SWATCHES,
  COLORED_POLAR_MODELS,
  COLORED_SQUARE_MODELS,
  createInitialGaiolaPratoState,
  getSquareSurfaceCanvasSize,
  isPointInsideSurface,
  POLAR_PRESET_ITEMS,
  polarToCanvasPx,
  renderGaiolaPratoSurface,
  SHAPE_OPTIONS,
  SQUARE_PRESET_ITEMS,
  squareToCanvasPx,
  type ColoredPolarModelId,
  type ColoredSquareModelId,
  type PolarPresetId,
  type SquarePresetId,
} from '../lib/gaiolaPratoEngine';
import {
  buildGaiolaPratoMoldeTaqueadoPdf,
  buildGaiolaPratoPdf,
  buildGaiolaPratoProjetoSheetPdf,
} from '../lib/gaiolaPratoPdf';
import { downloadBlob, downloadCanvasAsPng, slugifyFilename } from '../lib/pdfExport';
import { numericFieldProps } from '../lib/numericInput';
import {
  bindDraftFlushListeners,
  loadWorkspaceDraftIdb,
  loadWorkspaceDraftSync,
  saveWorkspaceDraft,
} from '../lib/workspaceDraftStore';
import { GaiolaPratoPreview3D } from '../components/GaiolaPratoPreview3D';
import { TaqueadoSurfacePanel } from '../components/TaqueadoSurfacePanel';
import type {
  GaiolaPratoFill,
  GaiolaPratoProject,
  GaiolaPratoState,
  GaiolaPratoStroke,
  GaiolaPratoTaqueadoConfig,
  GaiolaPratoTipo,
  GaiolaPratoTool,
} from '../types';

interface GaiolasPratosWorkspaceProps {
  onUseIn3D?: (project: GaiolaPratoProject) => void;
}

const CANVAS_SIZE = 520;
const GAIOLA_PRATO_DRAFT_KEY = 'cardozo:draft:gaiolas-pratos:v1';

interface GaiolaPratoWorkspaceDraft {
  savedAt: number;
  viewMode: 'chooser' | 'editor' | 'export' | 'saved';
  projectId: number | null;
  nome: string;
  gaiolaTab: 'gaiola_side' | 'gaiola_hat';
  sheetFormat: 'a4' | 'a3';
  tacoCm: number;
  tacoSeamCm: number;
  state: GaiolaPratoState;
}

function compactGaiolaDraftForLocal(d: GaiolaPratoWorkspaceDraft): GaiolaPratoWorkspaceDraft {
  const ovs = d.state.surfaceOverlays;
  if (!ovs) return d;
  const cleanOvs = { ...ovs };
  (Object.keys(cleanOvs) as Array<keyof typeof cleanOvs>).forEach((k) => {
    const entry = cleanOvs[k];
    if (entry?.sourceUrl?.startsWith('data:image/')) {
      cleanOvs[k] = { ...entry, sourceUrl: '' };
    }
  });
  return { ...d, state: { ...d.state, surfaceOverlays: cleanOvs } };
}

export function GaiolasPratosWorkspace({ onUseIn3D }: GaiolasPratosWorkspaceProps) {
  const { token } = useAuth();
  const initialDraft = useMemo(() => loadWorkspaceDraftSync<GaiolaPratoWorkspaceDraft>(GAIOLA_PRATO_DRAFT_KEY), []);
  const [viewMode, setViewMode] = useState<'chooser' | 'editor' | 'export' | 'saved'>(() => initialDraft?.viewMode ?? 'chooser');
  const [projectId, setProjectId] = useState<number | null>(() => initialDraft?.projectId ?? null);
  const [nome, setNome] = useState(() => initialDraft?.nome ?? 'Meu Modelo');
  const [state, setState] = useState<GaiolaPratoState>(() =>
    initialDraft?.state
      ? { ...createInitialGaiolaPratoState(initialDraft.state.tipo || 'prato'), ...initialDraft.state }
      : createInitialGaiolaPratoState('prato')
  );
  const [undoStack, setUndoStack] = useState<GaiolaPratoState[]>([]);

  // Superficie ativa dentro do editor ('prato' | 'gaiola_side' | 'gaiola_hat')
  const [gaiolaTab, setGaiolaTab] = useState<'gaiola_side' | 'gaiola_hat'>(() => initialDraft?.gaiolaTab ?? 'gaiola_side');
  const activeSurface: 'prato' | 'gaiola_side' | 'gaiola_hat' = state.tipo === 'prato' ? 'prato' : gaiolaTab;

  // Parametros de exportacao de Projeto A4/A3 & Molde Taqueado 1:1
  const [sheetFormat, setSheetFormat] = useState<'a4' | 'a3'>(() => initialDraft?.sheetFormat ?? 'a4');
  const [tacoCm, setTacoCm] = useState<number>(() => initialDraft?.tacoCm ?? 5);
  const [tacoSeamCm, setTacoSeamCm] = useState<number>(() => initialDraft?.tacoSeamCm ?? 0.5);
  const draftHydratedRef = useRef(false);
  const latestDraftRef = useRef<GaiolaPratoWorkspaceDraft | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadWorkspaceDraftIdb<GaiolaPratoWorkspaceDraft>(GAIOLA_PRATO_DRAFT_KEY)
      .then((idbDraft) => {
        if (cancelled) return;
        const localTs = initialDraft?.savedAt ?? 0;
        if (idbDraft && idbDraft.state && idbDraft.savedAt >= localTs) {
          setViewMode(idbDraft.viewMode ?? 'chooser');
          setProjectId(idbDraft.projectId ?? null);
          setNome(idbDraft.nome ?? 'Meu Modelo');
          setGaiolaTab(idbDraft.gaiolaTab ?? 'gaiola_side');
          setSheetFormat(idbDraft.sheetFormat ?? 'a4');
          setTacoCm(idbDraft.tacoCm ?? 5);
          setTacoSeamCm(idbDraft.tacoSeamCm ?? 0.5);
          const restored: GaiolaPratoState = {
            ...createInitialGaiolaPratoState(idbDraft.state.tipo || 'prato'),
            ...idbDraft.state,
          };
          setState(restored);
          if (restored.surfaceOverlays) {
            void preloadStateSurfaceOverlays(restored, token);
          }
        } else if (initialDraft?.state?.surfaceOverlays) {
          void preloadStateSurfaceOverlays(initialDraft.state, token);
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

  useEffect(() => {
    const snap: GaiolaPratoWorkspaceDraft = {
      savedAt: Date.now(),
      viewMode,
      projectId,
      nome,
      gaiolaTab,
      sheetFormat,
      tacoCm,
      tacoSeamCm,
      state,
    };
    latestDraftRef.current = snap;
    if (!draftHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      saveWorkspaceDraft(GAIOLA_PRATO_DRAFT_KEY, snap, compactGaiolaDraftForLocal);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [viewMode, projectId, nome, gaiolaTab, sheetFormat, tacoCm, tacoSeamCm, state]);

  useEffect(() => {
    return bindDraftFlushListeners(() => {
      if (draftHydratedRef.current && latestDraftRef.current) {
        saveWorkspaceDraft(
          GAIOLA_PRATO_DRAFT_KEY,
          { ...latestDraftRef.current, savedAt: Date.now() },
          compactGaiolaDraftForLocal
        );
      }
    });
  }, []);

  // Ferramenta ativa e auxiliares de desenho
  const [tool, setTool] = useState<GaiolaPratoTool | 'move_image'>('line');
  const [canvasEditMode, setCanvasEditMode] = useState<'transform' | 'crop'>('transform');
  const [activeOverlayHandle, setActiveOverlayHandle] = useState<string | null>(null);
  const overlayDragRef = useRef<{
    hit: OverlayHandleHit;
    startPx: number;
    startPy: number;
    startScale: number;
    startScaleX: number;
    startScaleY: number;
    startOffsetX: number;
    startOffsetY: number;
    startRotDeg: number;
    rotRad: number;
    startCrop: { top: number; right: number; bottom: number; left: number };
    boxW: number;
    boxH: number;
    cx: number;
    cy: number;
    usableW: number;
    usableH: number;
  } | null>(null);
  const { widthPx: canvasW, heightPx: canvasH } = useMemo(
    () =>
      activeSurface === 'gaiola_side'
        ? getSquareSurfaceCanvasSize(state, 'gaiola_side', CANVAS_SIZE)
        : { widthPx: CANVAS_SIZE, heightPx: CANVAS_SIZE },
    [activeSurface, state]
  );
  const hasActiveUrlImage = Boolean(state.surfaceOverlays?.[activeSurface]?.sourceUrl?.trim());
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [radialSymmetry, setRadialSymmetry] = useState(true);
  const [bucketRepeatSymmetry, setBucketRepeatSymmetry] = useState(false);
  const [mirrorSector, setMirrorSector] = useState(false);
  const [mirrorH, setMirrorH] = useState(false);
  const [mirrorV, setMirrorV] = useState(false);
  const [halfCircleFlip, setHalfCircleFlip] = useState(false);

  // Pontos pendentes durante clique (linha / curva / circulo / meio-circulo) e mao livre
  const [pendingPts, setPendingPts] = useState<Array<[number, number]>>([]);
  const [hoverPt, setHoverPt] = useState<[number, number] | null>(null);
  const [freehandPts, setFreehandPts] = useState<Array<[number, number]>>([]);
  const drawingFreehandRef = useRef(false);

  // Lista de projetos salvos
  const [savedProjects, setSavedProjects] = useState<GaiolaPratoProject[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [overlayTick, setOverlayTick] = useState(0);

  useEffect(() => subscribeSurfaceOverlayUpdates(() => setOverlayTick((v) => v + 1)), []);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sideStripCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const fetchSavedProjects = useCallback(async () => {
    if (!token) return;
    setLoadingSaved(true);
    try {
      const res = await api.listGaiolaPratoProjects(token);
      setSavedProjects(res.data.filter((p) => p.tipo === 'prato' || p.tipo === 'gaiola'));
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Nao foi possivel carregar modelos salvos.');
    } finally {
      setLoadingSaved(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchSavedProjects();
  }, [fetchSavedProjects]);

  const commitState = useCallback((updater: (prev: GaiolaPratoState) => GaiolaPratoState) => {
    setState((prev) => {
      setUndoStack((hist) => [...hist.slice(-24), prev]);
      return updater(prev);
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((hist) => {
      if (hist.length === 0) return hist;
      const previous = hist[hist.length - 1];
      setState(previous);
      return hist.slice(0, -1);
    });
    setPendingPts([]);
  }, []);

  const startNewModel = (tipo: GaiolaPratoTipo) => {
    setProjectId(null);
    setNome(tipo === 'prato' ? 'Meu Prato Sextavado' : 'Minha Gaiola Sextavada');
    setState(createInitialGaiolaPratoState(tipo));
    setUndoStack([]);
    setPendingPts([]);
    setGaiolaTab('gaiola_side');
    setFeedback(null);
    setErrorMsg(null);
    setViewMode('editor');
  };

  const openSavedProject = (proj: GaiolaPratoProject) => {
    setProjectId(proj.id);
    setNome(proj.nome);
    const merged: GaiolaPratoState = {
      ...createInitialGaiolaPratoState(proj.tipo),
      ...proj.state,
      tipo: proj.tipo,
      sides: proj.lados || proj.state?.sides || 6,
    };
    setState(merged);
    void preloadStateSurfaceOverlays(merged, token);
    setUndoStack([]);
    setPendingPts([]);
    setGaiolaTab('gaiola_side');
    setFeedback(null);
    setErrorMsg(null);
    setViewMode('editor');
  };

  const snapPoints = useMemo(() => {
    if (activeSurface === 'gaiola_side') {
      return buildSideSnapPoints(state.gaiolaDivisoes);
    }
    const innerR = activeSurface === 'prato' ? 1 - state.pratoBordaRatio : 0.52;
    return buildPolarSnapPoints(state.sides, innerR);
  }, [activeSurface, state.gaiolaDivisoes, state.sides, state.pratoBordaRatio]);

  const getCanvasPixelPoint = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const canvas = canvasRef.current;
      if (!canvas) return [canvasW * 0.5, canvasH * 0.5];
      const rect = canvas.getBoundingClientRect();
      return [
        ((clientX - rect.left) / Math.max(1, rect.width)) * canvasW,
        ((clientY - rect.top) / Math.max(1, rect.height)) * canvasH,
      ];
    },
    [canvasW, canvasH]
  );

  const getRawNormalizedPoint = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const canvas = canvasRef.current;
      if (!canvas) return [0, 0];
      const [px, py] = getCanvasPixelPoint(clientX, clientY);
      return activeSurface === 'gaiola_side'
        ? canvasPxToSquare(px, py, canvasW, 0.03, canvasH)
        : canvasPxToPolar(px, py, canvasW);
    },
    [activeSurface, getCanvasPixelPoint, canvasW, canvasH]
  );

  const resolveNormalizedPoint = useCallback(
    (clientX: number, clientY: number, forceSnap?: boolean): [number, number] => {
      const raw = getRawNormalizedPoint(clientX, clientY);
      const clamped = clampPointToSurface(raw, activeSurface, state.sides);

      const useSnap = forceSnap ?? (snapEnabled && tool !== 'freehand' && tool !== 'bucket' && tool !== 'move_image');
      if (!useSnap) return clamped;

      let best: [number, number] | null = null;
      let bestDist = 0.085;
      for (const sp of snapPoints) {
        const d = Math.hypot(sp[0] - clamped[0], sp[1] - clamped[1]);
        if (d < bestDist) {
          bestDist = d;
          best = sp;
        }
      }
      return best ?? clamped;
    },
    [getRawNormalizedPoint, activeSurface, state.sides, snapEnabled, tool, snapPoints]
  );

  // Redesenha canvas principal + overlay de snap/preview e tira de faces da gaiola
  useEffect(() => {
    if (viewMode !== 'editor') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderGaiolaPratoSurface(canvas, activeSurface, state, canvasW, { heightPx: canvasH });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (tool === 'move_image' && hasActiveUrlImage) {
      const pad = activeSurface === 'gaiola_side' ? 0.03 : 0.06;
      const box = getSurfaceOverlayDrawBox(activeSurface, state, canvasW, canvasH, pad);
      if (box) {
        drawOverlayTransformGizmo(ctx, box, canvasEditMode, activeOverlayHandle);
      }
    }

    // Pontos guia de encaixe (snap)
    if (snapEnabled && tool !== 'bucket' && tool !== 'move_image') {
      ctx.save();
      for (const sp of snapPoints) {
        const [sx, sy] =
          activeSurface === 'gaiola_side'
            ? squareToCanvasPx(sp, canvasW, 0.03, canvasH)
            : polarToCanvasPx(sp, canvasW);
        const isHovered = hoverPt && Math.hypot(sp[0] - hoverPt[0], sp[1] - hoverPt[1]) < 0.025;
        ctx.beginPath();
        ctx.arc(sx, sy, isHovered ? 6 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = isHovered ? '#38bdf8' : 'rgba(56, 189, 248, 0.55)';
        ctx.fill();
      }
      ctx.restore();
    }

    // Indicador de pre-visualizacao da ferramenta em andamento
    if (pendingPts.length > 0 && hoverPt && tool !== 'move_image') {
      ctx.save();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      const toPx = (pt: [number, number]) =>
        activeSurface === 'gaiola_side'
          ? squareToCanvasPx(pt, canvasW, 0.03, canvasH)
          : polarToCanvasPx(pt, canvasW);
      const p0 = toPx(pendingPts[0]);
      const ph = toPx(hoverPt);
      if (tool === 'line' || tool === 'half_circle' || (tool === 'curve' && pendingPts.length === 1)) {
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(ph[0], ph[1]);
        ctx.stroke();
      } else if (tool === 'rect') {
        ctx.strokeRect(Math.min(p0[0], ph[0]), Math.min(p0[1], ph[1]), Math.abs(ph[0] - p0[0]), Math.abs(ph[1] - p0[1]));
      } else if (tool === 'circle') {
        const rad = Math.hypot(ph[0] - p0[0], ph[1] - p0[1]);
        ctx.beginPath();
        ctx.arc(p0[0], p0[1], rad, 0, Math.PI * 2);
        ctx.stroke();
      } else if (tool === 'curve' && pendingPts.length === 2) {
        const p1 = toPx(pendingPts[1]);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.quadraticCurveTo(2 * ph[0] - 0.5 * (p0[0] + p1[0]), 2 * ph[1] - 0.5 * (p0[1] + p1[1]), p1[0], p1[1]);
        ctx.stroke();
      }
      for (const pp of pendingPts) {
        const [x, y] = toPx(pp);
        ctx.beginPath();
        ctx.arc(x, y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
      }
      ctx.restore();
    }

    // Mão livre ao vivo
    if (freehandPts.length > 1) {
      ctx.save();
      ctx.strokeStyle = state.vectorOnly ? '#000000' : state.strokeColor;
      ctx.lineWidth = Math.max(2, state.strokeWidth * (Math.min(canvasW, canvasH) / 420));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const f0 =
        activeSurface === 'gaiola_side'
          ? squareToCanvasPx(freehandPts[0], canvasW, 0.03, canvasH)
          : polarToCanvasPx(freehandPts[0], canvasW);
      ctx.moveTo(f0[0], f0[1]);
      for (let i = 1; i < freehandPts.length; i += 1) {
        const fi =
          activeSurface === 'gaiola_side'
            ? squareToCanvasPx(freehandPts[i], canvasW, 0.03, canvasH)
            : polarToCanvasPx(freehandPts[i], canvasW);
        ctx.lineTo(fi[0], fi[1]);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Tira de N faces lado a lado (Gaiola) sem margem extra
    if (state.tipo === 'gaiola' && sideStripCanvasRef.current) {
      const n = state.sides >= 24 ? 8 : Math.max(3, state.sides);
      const { widthPx: rW, heightPx: rH } = getSquareSurfaceCanvasSize(state, 'gaiola_side', 150);
      const tileCanvas = document.createElement('canvas');
      renderGaiolaPratoSurface(tileCanvas, 'gaiola_side', state, rW, {
        heightPx: rH,
        omitGridHelpers: true,
        omitOuterTileBorder: true,
      });
      const padX = Math.round(rW * 0.03);
      const padY = Math.round(rH * 0.03);
      const cropW = Math.max(8, rW - padX * 2);
      const cropH = Math.max(8, rH - padY * 2);
      const strip = sideStripCanvasRef.current;
      const cellW = 84;
      const cellH = Math.max(52, Math.round((cellW * cropH) / cropW));
      strip.width = n * cellW;
      strip.height = cellH;
      const sctx = strip.getContext('2d');
      if (sctx) {
        sctx.clearRect(0, 0, strip.width, strip.height);
        for (let i = 0; i < n; i += 1) {
          sctx.drawImage(tileCanvas, padX, padY, cropW, cropH, i * cellW, 0, cellW, cellH);
          sctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
          sctx.lineWidth = 1;
          sctx.strokeRect(i * cellW + 0.5, 0.5, cellW - 1, cellH - 1);
        }
      }
    }
  }, [
    viewMode,
    state,
    activeSurface,
    snapEnabled,
    snapPoints,
    tool,
    hoverPt,
    pendingPts,
    freehandPts,
    overlayTick,
    canvasW,
    canvasH,
    hasActiveUrlImage,
    canvasEditMode,
    activeOverlayHandle,
  ]);

  const addStrokeToSurface = (stroke: GaiolaPratoStroke) => {
    commitState((prev) => {
      if (activeSurface === 'prato') {
        return { ...prev, pratoStrokes: [...prev.pratoStrokes, stroke] };
      }
      if (activeSurface === 'gaiola_side') {
        return { ...prev, sideStrokes: [...prev.sideStrokes, stroke] };
      }
      return { ...prev, hatStrokes: [...prev.hatStrokes, stroke] };
    });
  };

  const eraseNearestStroke = (pt: [number, number]) => {
    const pickList =
      activeSurface === 'prato'
        ? state.pratoStrokes
        : activeSurface === 'gaiola_side'
          ? state.sideStrokes
          : state.hatStrokes;
    let bestId: string | null = null;
    let bestDist = 0.12;
    for (const s of pickList) {
      for (const p of s.points) {
        const d = Math.hypot(p[0] - pt[0], p[1] - pt[1]);
        if (d < bestDist) {
          bestDist = d;
          bestId = s.id;
        }
      }
      if (s.points.length >= 2) {
        const mx = (s.points[0][0] + s.points[1][0]) * 0.5;
        const my = (s.points[0][1] + s.points[1][1]) * 0.5;
        const dm = Math.hypot(mx - pt[0], my - pt[1]);
        if (dm < bestDist) {
          bestDist = dm;
          bestId = s.id;
        }
      }
    }
    if (!bestId) return;
    commitState((prev) => {
      if (activeSurface === 'prato') {
        return { ...prev, pratoStrokes: prev.pratoStrokes.filter((x) => x.id !== bestId) };
      }
      if (activeSurface === 'gaiola_side') {
        return { ...prev, sideStrokes: prev.sideStrokes.filter((x) => x.id !== bestId) };
      }
      return { ...prev, hatStrokes: prev.hatStrokes.filter((x) => x.id !== bestId) };
    });
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;

    const currentOv = state.surfaceOverlays?.[activeSurface];
    if (tool === 'move_image' && currentOv?.sourceUrl?.trim()) {
      const [px, py] = getCanvasPixelPoint(e.clientX, e.clientY);
      const pad = activeSurface === 'gaiola_side' ? 0.03 : 0.06;
      const box = getSurfaceOverlayDrawBox(activeSurface, state, canvasW, canvasH, pad);
      if (box) {
        const hit = hitTestOverlayHandle(px, py, box, canvasEditMode) ?? 'move';
        setActiveOverlayHandle(hit);
        overlayDragRef.current = {
          hit,
          startPx: px,
          startPy: py,
          startScale: currentOv.scale || 1,
          startScaleX: currentOv.scaleX ?? 1,
          startScaleY: currentOv.scaleY ?? 1,
          startOffsetX: currentOv.offsetX || 0,
          startOffsetY: currentOv.offsetY || 0,
          startRotDeg: currentOv.rotationDeg || 0,
          rotRad: box.rotationRad,
          startCrop: {
            top: currentOv.crop?.top ?? 0,
            right: currentOv.crop?.right ?? 0,
            bottom: currentOv.crop?.bottom ?? 0,
            left: currentOv.crop?.left ?? 0,
          },
          boxW: box.drawW,
          boxH: box.drawH,
          cx: box.cx,
          cy: box.cy,
          usableW: box.usableW,
          usableH: box.usableH,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }
    }

    const rawUnclamped = getRawNormalizedPoint(e.clientX, e.clientY);
    // Bloqueia qualquer clique/pintura FORA do prato ou do chapeu
    if ((tool === 'bucket' || tool === 'freehand' || tool === 'dot') && !isPointInsideSurface(rawUnclamped, activeSurface, state.sides)) {
      return;
    }

    if (tool === 'freehand') {
      drawingFreehandRef.current = true;
      const pt = clampPointToSurface(rawUnclamped, activeSurface, state.sides);
      setFreehandPts([pt]);
      return;
    }

    const pt = resolveNormalizedPoint(e.clientX, e.clientY);

    if (tool === 'erase') {
      eraseNearestStroke(clampPointToSurface(rawUnclamped, activeSurface, state.sides));
      return;
    }

    if (tool === 'bucket') {
      const clickPt = clampPointToSurface(rawUnclamped, activeSurface, state.sides);
      commitState((prev) => {
        const nextFill: GaiolaPratoFill = {
          id: `fill_${Date.now()}`,
          point: clickPt,
          color: prev.strokeColor,
          radialSymmetry: activeSurface !== 'gaiola_side' ? bucketRepeatSymmetry : false,
          mirrorSector: activeSurface !== 'gaiola_side' && bucketRepeatSymmetry ? mirrorSector : false,
          mirrorH: activeSurface === 'gaiola_side' && bucketRepeatSymmetry ? mirrorH : false,
          mirrorV: activeSurface === 'gaiola_side' && bucketRepeatSymmetry ? mirrorV : false,
        };
        const base = prev.vectorOnly ? { ...prev, vectorOnly: false } : prev;
        if (activeSurface === 'prato') return { ...base, pratoFills: [...base.pratoFills, nextFill] };
        if (activeSurface === 'gaiola_side') return { ...base, sideFills: [...base.sideFills, nextFill] };
        return { ...base, hatFills: [...base.hatFills, nextFill] };
      });
      return;
    }

    if (tool === 'dot') {
      addStrokeToSurface({
        id: `dot_${Date.now()}`,
        tool: 'dot',
        points: [pt],
        radius: 0.085,
        color: state.strokeColor,
        width: state.strokeWidth,
        radialSymmetry: activeSurface !== 'gaiola_side' ? radialSymmetry : false,
        mirrorSector: activeSurface !== 'gaiola_side' ? mirrorSector : false,
        mirrorH: activeSurface === 'gaiola_side' ? mirrorH : false,
        mirrorV: activeSurface === 'gaiola_side' ? mirrorV : false,
      });
      return;
    }

    // Ferramentas multi-clique (line, rect, circle, half_circle, curve)
    if (pendingPts.length === 0) {
      setPendingPts([pt]);
      return;
    }

    if (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'half_circle') {
      const p0 = pendingPts[0];
      if (Math.hypot(pt[0] - p0[0], pt[1] - p0[1]) < 0.025) {
        setPendingPts([]);
        return;
      }
      addStrokeToSurface({
        id: `${tool}_${Date.now()}`,
        tool,
        points: [p0, pt],
        color: state.strokeColor,
        width: state.strokeWidth,
        flip: halfCircleFlip,
        radialSymmetry: activeSurface !== 'gaiola_side' ? radialSymmetry : false,
        mirrorSector: activeSurface !== 'gaiola_side' ? mirrorSector : false,
        mirrorH: activeSurface === 'gaiola_side' ? mirrorH : false,
        mirrorV: activeSurface === 'gaiola_side' ? mirrorV : false,
      });
      setPendingPts([]);
      return;
    }

    // Curva 3 pontos
    if (pendingPts.length === 1) {
      if (Math.hypot(pt[0] - pendingPts[0][0], pt[1] - pendingPts[0][1]) < 0.025) {
        setPendingPts([]);
        return;
      }
      setPendingPts([pendingPts[0], pt]);
      return;
    }

    addStrokeToSurface({
      id: `curve_${Date.now()}`,
      tool: 'curve',
      points: [pendingPts[0], pendingPts[1], pt],
      color: state.strokeColor,
      width: state.strokeWidth,
      radialSymmetry: activeSurface !== 'gaiola_side' ? radialSymmetry : false,
      mirrorSector: activeSurface !== 'gaiola_side' ? mirrorSector : false,
      mirrorH: activeSurface === 'gaiola_side' ? mirrorH : false,
      mirrorV: activeSurface === 'gaiola_side' ? mirrorV : false,
    });
    setPendingPts([]);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (overlayDragRef.current) {
      const drag = overlayDragRef.current;
      const currentOv = state.surfaceOverlays?.[activeSurface];
      if (!currentOv) return;
      const [px, py] = getCanvasPixelPoint(e.clientX, e.clientY);
      const dx = px - drag.startPx;
      const dy = py - drag.startPy;

      if (drag.hit === 'move') {
        const nextOffX = Math.max(-1.4, Math.min(1.4, drag.startOffsetX + dx / (drag.usableW * 0.5)));
        const nextOffY = Math.max(-1.4, Math.min(1.4, drag.startOffsetY - dy / (drag.usableH * 0.5)));
        setState((prev) => ({
          ...prev,
          surfaceOverlays: {
            ...(prev.surfaceOverlays ?? {}),
            [activeSurface]: { ...currentOv, offsetX: nextOffX, offsetY: nextOffY },
          },
        }));
      } else if (drag.hit === 'rotate') {
        const ang0 = Math.atan2(drag.startPy - drag.cy, drag.startPx - drag.cx);
        const ang1 = Math.atan2(py - drag.cy, px - drag.cx);
        const deg = Math.round(drag.startRotDeg + ((ang1 - ang0) * 180) / Math.PI);
        setState((prev) => ({
          ...prev,
          surfaceOverlays: {
            ...(prev.surfaceOverlays ?? {}),
            [activeSurface]: { ...currentOv, rotationDeg: ((deg + 540) % 360) - 180 },
          },
        }));
      } else if (drag.hit === 'scale_n' || drag.hit === 'scale_s') {
        const cos = Math.cos(-drag.rotRad);
        const sin = Math.sin(-drag.rotRad);
        const localY = Math.abs((px - drag.cx) * sin + (py - drag.cy) * cos);
        const baseHalfH = Math.max(10, drag.boxH / 2);
        const nextScaleY = Math.max(0.15, Math.min(6.0, Number((drag.startScaleY * (localY / baseHalfH)).toFixed(3))));
        setState((prev) => ({
          ...prev,
          surfaceOverlays: {
            ...(prev.surfaceOverlays ?? {}),
            [activeSurface]: { ...currentOv, scaleY: nextScaleY },
          },
        }));
      } else if (drag.hit === 'scale_e' || drag.hit === 'scale_w') {
        const cos = Math.cos(-drag.rotRad);
        const sin = Math.sin(-drag.rotRad);
        const localX = Math.abs((px - drag.cx) * cos - (py - drag.cy) * sin);
        const baseHalfW = Math.max(10, drag.boxW / 2);
        const nextScaleX = Math.max(0.15, Math.min(6.0, Number((drag.startScaleX * (localX / baseHalfW)).toFixed(3))));
        setState((prev) => ({
          ...prev,
          surfaceOverlays: {
            ...(prev.surfaceOverlays ?? {}),
            [activeSurface]: { ...currentOv, scaleX: nextScaleX },
          },
        }));
      } else if (drag.hit.startsWith('scale_')) {
        const d0 = Math.max(12, Math.hypot(drag.startPx - drag.cx, drag.startPy - drag.cy));
        const d1 = Math.max(12, Math.hypot(px - drag.cx, py - drag.cy));
        const nextScale = Math.max(0.15, Math.min(6.0, Number((drag.startScale * (d1 / d0)).toFixed(3))));
        setState((prev) => ({
          ...prev,
          surfaceOverlays: {
            ...(prev.surfaceOverlays ?? {}),
            [activeSurface]: { ...currentOv, scale: nextScale },
          },
        }));
      } else if (drag.hit.startsWith('crop_')) {
        const crop = { ...drag.startCrop };
        if (drag.hit === 'crop_top') crop.top = Math.max(0, Math.min(0.45 - crop.bottom, drag.startCrop.top + dy / Math.max(40, drag.boxH)));
        if (drag.hit === 'crop_bottom') crop.bottom = Math.max(0, Math.min(0.45 - crop.top, drag.startCrop.bottom - dy / Math.max(40, drag.boxH)));
        if (drag.hit === 'crop_left') crop.left = Math.max(0, Math.min(0.45 - crop.right, drag.startCrop.left + dx / Math.max(40, drag.boxW)));
        if (drag.hit === 'crop_right') crop.right = Math.max(0, Math.min(0.45 - crop.left, drag.startCrop.right - dx / Math.max(40, drag.boxW)));
        setState((prev) => ({
          ...prev,
          surfaceOverlays: {
            ...(prev.surfaceOverlays ?? {}),
            [activeSurface]: { ...currentOv, crop },
          },
        }));
      }
      return;
    }

    const pt = resolveNormalizedPoint(e.clientX, e.clientY);
    setHoverPt(pt);
    if (drawingFreehandRef.current && tool === 'freehand') {
      const rawPt = clampPointToSurface(getRawNormalizedPoint(e.clientX, e.clientY), activeSurface, state.sides);
      setFreehandPts((prev) => {
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(rawPt[0] - last[0], rawPt[1] - last[1]) > 0.015) {
          return [...prev, rawPt];
        }
        return prev;
      });
    }
  };

  const finishFreehand = () => {
    if (overlayDragRef.current) {
      overlayDragRef.current = null;
      setActiveOverlayHandle(null);
      return;
    }
    if (!drawingFreehandRef.current) return;
    drawingFreehandRef.current = false;
    if (freehandPts.length >= 2) {
      addStrokeToSurface({
        id: `free_${Date.now()}`,
        tool: 'freehand',
        points: freehandPts,
        color: state.strokeColor,
        width: state.strokeWidth,
        radialSymmetry: activeSurface !== 'gaiola_side' ? radialSymmetry : false,
        mirrorSector: activeSurface !== 'gaiola_side' ? mirrorSector : false,
        mirrorH: activeSurface === 'gaiola_side' ? mirrorH : false,
        mirrorV: activeSurface === 'gaiola_side' ? mirrorV : false,
      });
    }
    setFreehandPts([]);
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const currentOv = state.surfaceOverlays?.[activeSurface];
    if (tool !== 'move_image' || !currentOv?.sourceUrl?.trim()) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.07 : 0.93;
    const nextScale = Math.max(0.15, Math.min(6.0, Number(((currentOv.scale || 1) * factor).toFixed(3))));
    setState((prev) => ({
      ...prev,
      surfaceOverlays: {
        ...(prev.surfaceOverlays ?? {}),
        [activeSurface]: { ...currentOv, scale: nextScale },
      },
    }));
  };

  const handleApplyPreset = (preset: PolarPresetId | SquarePresetId) => {
    const batch =
      activeSurface === 'gaiola_side'
        ? buildSidePresetStrokes(preset as SquarePresetId, state.strokeColor, state.strokeWidth)
        : buildPratoPresetStrokes(
            preset as PolarPresetId,
            state.sides,
            activeSurface === 'prato' ? 1 - state.pratoBordaRatio : 0.52,
            state.strokeColor,
            state.strokeWidth
          );
    commitState((prev) => {
      if (activeSurface === 'prato') return { ...prev, pratoStrokes: [...prev.pratoStrokes, ...batch] };
      if (activeSurface === 'gaiola_side') return { ...prev, sideStrokes: [...prev.sideStrokes, ...batch] };
      return { ...prev, hatStrokes: [...prev.hatStrokes, ...batch] };
    });
  };

  const handleApplyColoredModel = (modelId: ColoredPolarModelId | ColoredSquareModelId) => {
    if (activeSurface === 'gaiola_side') {
      const built = buildColoredSquareModel(modelId as ColoredSquareModelId, state.strokeWidth);
      commitState((prev) => ({
        ...prev,
        vectorOnly: false,
        baseColor: built.baseColor,
        sideStrokes: built.strokes,
        sideFills: built.fills,
      }));
      return;
    }
    const innerR = activeSurface === 'prato' ? 1 - state.pratoBordaRatio : 0.52;
    const built = buildColoredPolarModel(modelId as ColoredPolarModelId, state.sides, innerR, state.strokeWidth);
    commitState((prev) => {
      if (activeSurface === 'prato') {
        return {
          ...prev,
          vectorOnly: false,
          baseColor: built.baseColor,
          pratoStrokes: built.strokes,
          pratoFills: built.fills,
        };
      }
      return {
        ...prev,
        vectorOnly: false,
        baseColor: built.baseColor,
        hatStrokes: built.strokes,
        hatFills: built.fills,
      };
    });
  };

  const handleClearSurface = () => {
    commitState((prev) => {
      if (activeSurface === 'prato') return { ...prev, pratoStrokes: [], pratoFills: [] };
      if (activeSurface === 'gaiola_side') return { ...prev, sideStrokes: [], sideFills: [] };
      return { ...prev, hatStrokes: [], hatFills: [] };
    });
    setPendingPts([]);
  };

  const handleSave = async (): Promise<GaiolaPratoProject | null> => {
    if (!token) return null;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const cleanState: GaiolaPratoState = {
        ...state,
        surfaceOverlays: sanitizeSurfaceOverlaysForSave(state.surfaceOverlays),
      };
      const payload = {
        nome: nome.trim() || (state.tipo === 'gaiola' ? 'Gaiola Personalizada' : 'Prato Personalizado'),
        tipo: state.tipo,
        lados: state.sides,
        largura_cm: state.tipo === 'prato' ? state.pratoDiametroCm : state.gaiolaLarguraCm,
        altura_cm: state.tipo === 'prato' ? state.pratoAlturaCm : state.gaiolaAlturaCm,
        state: cleanState,
      };
      const res = projectId
        ? await api.updateGaiolaPratoProject(projectId, payload, token)
        : await api.createGaiolaPratoProject(payload, token);
      setProjectId(res.data.id);
      setFeedback('Modelo salvo com sucesso! Já está disponível em Modelos Salvos e na aba 3D e Fotos.');
      void fetchSavedProjects();
      return res.data;
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Erro ao salvar modelo.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadSvg = () => {
    const svg = buildGaiolaPratoSvg(state, nome);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, `${slugifyFilename(nome || state.tipo)}-vetor.svg`, 'gaiola_prato');
  };

  const handleDownloadPdf = async (targetState = state, targetName = nome) => {
    await preloadStateSurfaceOverlays(targetState, token);
    const blob = buildGaiolaPratoPdf(targetState, targetName);
    downloadBlob(blob, `${slugifyFilename(targetName || targetState.tipo)}-escala-real.pdf`, 'gaiola_prato');
  };

  const handleDownloadProjetoSheet = async (fmt: 'a4' | 'a3') => {
    await preloadStateSurfaceOverlays(state, token);
    const blob = buildGaiolaPratoProjetoSheetPdf(state, nome, fmt);
    downloadBlob(blob, `projeto-${fmt}-${slugifyFilename(nome || state.tipo)}.pdf`, 'gaiola_prato');
  };

  const handleDownloadMoldeTaqueado = () => {
    const blob = buildGaiolaPratoMoldeTaqueadoPdf(state, nome, {
      tacoCm: Math.max(1, tacoCm || 5),
      bainhaCm: Math.max(0, state.bainhaCm ?? 1),
      tacoSeamCm: Math.max(0, tacoSeamCm || 0),
    });
    downloadBlob(blob, `molde-taqueado-1-1-${slugifyFilename(nome || state.tipo)}.pdf`, 'gaiola_prato');
  };

  const activeArtMode: 'geometric' | 'taqueado' = isTaqueadoActiveForSurface(state, activeSurface)
    ? 'taqueado'
    : 'geometric';

  const setActiveSurfaceArtMode = (nextMode: 'geometric' | 'taqueado') => {
    commitState((prev) => {
      const prevTaq = prev.taqueadoConfig ?? {};
      const patch: Partial<GaiolaPratoTaqueadoConfig> = {};
      if (activeSurface === 'prato') {
        patch.pratoArtMode = nextMode;
        if (nextMode === 'taqueado' && !prevTaq.pratoTaqueado) {
          patch.pratoTaqueado = getOrCreateTaqueadoGrid(prev, 'prato');
        }
      } else if (activeSurface === 'gaiola_side') {
        patch.sideArtMode = nextMode;
        if (nextMode === 'taqueado' && !prevTaq.sideTaqueado) {
          patch.sideTaqueado = getOrCreateTaqueadoGrid(prev, 'gaiola_side');
        }
      } else {
        patch.hatArtMode = nextMode;
        if (nextMode === 'taqueado' && !prevTaq.hatTaqueado) {
          patch.hatTaqueado = getOrCreateTaqueadoGrid(prev, 'gaiola_hat');
        }
      }
      return { ...prev, taqueadoConfig: { ...prevTaq, ...patch } };
    });
    setPendingPts([]);
  };

  const handleDownloadPng = () => {
    const exportCanvas = document.createElement('canvas');
    if (isTaqueadoActiveForSurface(state, activeSurface)) {
      const isPolar = activeSurface === 'prato' || activeSurface === 'gaiola_hat';
      renderTaqueadoSurfaceToCanvas(exportCanvas, activeSurface, state, 900, isPolar ? 900 : 520, {
        omitGridHelpers: activeSurface === 'prato',
      });
    } else {
      renderGaiolaPratoSurface(exportCanvas, activeSurface, state, 900, { omitGridHelpers: activeSurface === 'prato' });
    }
    downloadCanvasAsPng(exportCanvas, `${slugifyFilename(nome || activeSurface)}.png`, 'gaiola_prato');
  };

  const handleDeleteSaved = async (proj: GaiolaPratoProject) => {
    if (!token) return;
    if (!window.confirm(`Apagar o modelo "${proj.nome}"?`)) return;
    try {
      await api.deleteGaiolaPratoProject(proj.id, token);
      if (projectId === proj.id) setProjectId(null);
      void fetchSavedProjects();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Nao foi possivel apagar.');
    }
  };

  const effectiveSides = state.sides >= 24 ? 12 : Math.max(3, state.sides);
  const faceWidthCm =
    state.tipo === 'gaiola' ? state.gaiolaLarguraCm * Math.sin(Math.PI / effectiveSides) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, width: '100%' }}>
      {/* Cabecalho */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '14px 18px',
          borderRadius: 12,
          background: 'rgba(15, 23, 42, 0.78)',
          border: '1px solid #1e293b',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.22rem', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Hexagon size={20} color="#38bdf8" />
            Gaiolas e Pratos — Desenho Geométrico, Vetor e 3D
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#94a3b8' }}>
            Crie modelos de Prato (redondo, sextavado, etc.) ou Gaiola (lados + chapéu da 1ª gaiola), pinte, vetorize em só rabisco e use no 3D em escala real.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`gomo-wiz-btn ${viewMode === 'chooser' ? 'primary' : ''}`}
            onClick={() => setViewMode('chooser')}
          >
            <Plus size={15} /> Novo Modelo
          </button>
          <button
            type="button"
            className={`gomo-wiz-btn ${viewMode === 'editor' ? 'primary' : ''}`}
            onClick={() => setViewMode('editor')}
          >
            <Pencil size={15} /> Editor &amp; 3D
          </button>
          <button
            type="button"
            className={`gomo-wiz-btn ${viewMode === 'export' ? 'primary' : ''}`}
            onClick={() => setViewMode('export')}
          >
            <Printer size={15} /> Projeto &amp; PDFs
          </button>
          <button
            type="button"
            className={`gomo-wiz-btn ${viewMode === 'saved' ? 'primary' : ''}`}
            onClick={() => {
              void fetchSavedProjects();
              setViewMode('saved');
            }}
          >
            <FolderOpen size={15} /> Modelos Salvos ({savedProjects.length})
          </button>
        </div>
      </div>

      {/* Tela Inicial: Escolha Prato vs Gaiola */}
      {viewMode === 'chooser' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
          <button
            type="button"
            onClick={() => startNewModel('prato')}
            style={{
              textAlign: 'left',
              padding: 24,
              borderRadius: 14,
              border: '1px solid rgba(56, 189, 248, 0.35)',
              background: 'linear-gradient(155deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.85))',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              color: '#f8fafc',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(56, 189, 248, 0.18)', color: '#38bdf8' }}>
                <Hexagon size={26} />
              </div>
              <div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>Modelos de Prato</div>
                <div style={{ fontSize: '0.8rem', color: '#38bdf8' }}>Sextavado, Redondo, Quadrado, Octógono</div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: '0.86rem', color: '#cbd5e1', lineHeight: 1.5 }}>
              Desenhe padrões geométricos <strong>por dentro</strong> e <strong>por fora (em volta)</strong> do prato, pinte com balde de cores, ative o modo <strong>Vetorizar (Só o Rabisco do Leque)</strong> e empilhe os pratos juntinhos no 3D em escala real.
            </p>
            <span className="gomo-wiz-btn primary" style={{ alignSelf: 'flex-start' }}>
              Criar Modelo de Prato →
            </span>
          </button>

          <button
            type="button"
            onClick={() => startNewModel('gaiola')}
            style={{
              textAlign: 'left',
              padding: 24,
              borderRadius: 14,
              border: '1px solid rgba(250, 204, 21, 0.35)',
              background: 'linear-gradient(155deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.85))',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              color: '#f8fafc',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(250, 204, 21, 0.16)', color: '#facc15' }}>
                <Box size={26} />
              </div>
              <div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>Modelos de Gaiola</div>
                <div style={{ fontSize: '0.8rem', color: '#facc15' }}>Lados (N partes) + Chapéu da 1ª Gaiola</div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: '0.86rem', color: '#cbd5e1', lineHeight: 1.5 }}>
              Desenhe no quadrado geométrico o <strong>lado de cada gaiola</strong> (ex.: 6 partes na sextavada) e no círculo o <strong>chapéu triangular/cônico</strong> da 1ª gaiola que vai logo abaixo do balão no 3D.
            </p>
            <span className="gomo-wiz-btn primary" style={{ alignSelf: 'flex-start' }}>
              Criar Modelo de Gaiola →
            </span>
          </button>
        </div>
      ) : null}

      {/* Modelos Salvos */}
      {viewMode === 'saved' ? (
        <div
          style={{
            padding: 18,
            borderRadius: 12,
            background: 'rgba(15, 23, 42, 0.78)',
            border: '1px solid #1e293b',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: '1rem', color: '#f8fafc' }}>Modelos Salvos de Gaiolas e Pratos</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="gomo-wiz-btn primary" onClick={() => startNewModel('prato')}>
                + Novo Prato
              </button>
              <button type="button" className="gomo-wiz-btn primary" onClick={() => startNewModel('gaiola')}>
                + Nova Gaiola
              </button>
            </div>
          </div>

          {loadingSaved ? (
            <p style={{ color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Loader2 size={16} className="mold-import-spinner" /> Carregando modelos...
            </p>
          ) : savedProjects.length === 0 ? (
            <p style={{ color: '#94a3b8' }}>
              Nenhum modelo salvo ainda. Crie um Prato ou Gaiola e clique em <strong>Salvar Modelo</strong>.
            </p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
              {savedProjects.map((proj) => (
                <div
                  key={proj.id}
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: '#0b1220',
                    border: '1px solid #1e293b',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <strong style={{ color: '#f8fafc', fontSize: '0.95rem' }}>{proj.nome}</strong>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 99,
                        background: proj.tipo === 'gaiola' ? 'rgba(250, 204, 21, 0.16)' : 'rgba(56, 189, 248, 0.16)',
                        color: proj.tipo === 'gaiola' ? '#facc15' : '#38bdf8',
                      }}
                    >
                      {proj.tipo === 'gaiola' ? 'Gaiola' : 'Prato'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                    {proj.lados >= 24 ? 'Redondo' : `${proj.lados} lados`} · {proj.largura_cm} cm × {proj.altura_cm} cm
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                    <button type="button" className="gomo-wiz-btn primary" style={{ padding: '5px 10px', fontSize: '0.76rem' }} onClick={() => openSavedProject(proj)}>
                      Editar
                    </button>
                    <button type="button" className="gomo-wiz-btn" style={{ padding: '5px 10px', fontSize: '0.76rem' }} onClick={() => handleDownloadPdf(proj.state, proj.nome)}>
                      <Download size={13} /> PDF
                    </button>
                    {onUseIn3D ? (
                      <button type="button" className="gomo-wiz-btn" style={{ padding: '5px 10px', fontSize: '0.76rem' }} onClick={() => onUseIn3D(proj)}>
                        <Box size={13} /> Usar no 3D
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="gomo-wiz-btn"
                      style={{ padding: '5px 8px', fontSize: '0.76rem', color: '#fca5a5' }}
                      onClick={() => void handleDeleteSaved(proj)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Estúdio de Desenho Geométrico, Taqueado Montado, Vetor e 3D */}
      {viewMode === 'editor' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Guia didático rápido para celular e computador */}
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              background: 'rgba(14, 116, 144, 0.16)',
              border: '1px solid rgba(56, 189, 248, 0.28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', color: '#e0f2fe', lineHeight: 1.45 }}>
              <HelpCircle size={17} color="#38bdf8" style={{ flexShrink: 0 }} />
              <span>
                {state.tipo === 'prato'
                  ? 'Passo a passo (Prato): 1) Escolha Desenho Geométrico ou Taqueado (Tacos montados) · 2) Crie seu desenho ou pinte os tacos · 3) Acompanhe no 3D e baixe em Projeto & PDFs.'
                  : 'Passo a passo (Gaiola): 1) Monte a Lateral e o Chapéu da 1ª Gaiola em Geométrico ou Taqueado (Tacos) · 2) Confira o 3D · 3) Baixe o Projeto A4/A3 ou Molde 1:1.'}
              </span>
            </div>
            <button
              type="button"
              className="gomo-wiz-btn primary"
              style={{ padding: '6px 12px', fontSize: '0.78rem' }}
              onClick={() => setViewMode('export')}
            >
              <Printer size={14} /> Baixar Projeto / PDFs →
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
              gap: 16,
              alignItems: 'start',
            }}
          >
            {/* Coluna Esquerda: Canvas Interativo (Geométrico OU Taqueado Montado) */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid #1e293b',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                minWidth: 0,
              }}
            >
              {/* Cabeçalho da peça + Seletor de Modo (Geométrico vs Taqueado Montado) */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                {state.tipo === 'gaiola' ? (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`gomo-wiz-btn ${gaiolaTab === 'gaiola_side' ? 'primary' : ''}`}
                      onClick={() => {
                        setGaiolaTab('gaiola_side');
                        setPendingPts([]);
                      }}
                    >
                      1. Lado da Gaiola ({effectiveSides} partes)
                    </button>
                    <button
                      type="button"
                      className={`gomo-wiz-btn ${gaiolaTab === 'gaiola_hat' ? 'primary' : ''}`}
                      onClick={() => {
                        setGaiolaTab('gaiola_hat');
                        setPendingPts([]);
                      }}
                    >
                      2. Chapéu da 1ª Gaiola ({effectiveSides} gomos)
                    </button>
                  </div>
                ) : (
                  <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#38bdf8' }}>
                    Prato ({state.sides >= 24 ? 'Redondo' : `${state.sides} lados`} · Ø {state.pratoDiametroCm} cm)
                  </span>
                )}

                <div style={{ display: 'inline-flex', background: '#020617', padding: 3, borderRadius: 9, border: '1px solid #334155', gap: 4 }}>
                  <button
                    type="button"
                    data-testid="gp-mode-geometric"
                    onClick={() => setActiveSurfaceArtMode('geometric')}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: 'none',
                      background: activeArtMode === 'geometric' ? '#0284c7' : 'transparent',
                      color: activeArtMode === 'geometric' ? '#ffffff' : '#94a3b8',
                    }}
                  >
                    Desenho Geométrico
                  </button>
                  <button
                    type="button"
                    data-testid="gp-mode-taqueado"
                    onClick={() => setActiveSurfaceArtMode('taqueado')}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: 'none',
                      background: activeArtMode === 'taqueado' ? '#ea580c' : 'transparent',
                      color: activeArtMode === 'taqueado' ? '#ffffff' : '#94a3b8',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <Grid3x3 size={13} /> Taqueado (Tacos)
                  </button>
                </div>
              </div>

              {activeArtMode === 'taqueado' ? (
                <TaqueadoSurfacePanel
                  surface={activeSurface}
                  state={state}
                  onChangeState={setState}
                  title={
                    activeSurface === 'prato'
                      ? 'Projeto Taqueado — Prato'
                      : activeSurface === 'gaiola_side'
                        ? 'Projeto Taqueado — Lateral da Gaiola'
                        : 'Projeto Taqueado — Chapéu da 1ª Gaiola'
                  }
                  subtitle={
                    activeSurface === 'prato'
                      ? 'Escolha repetições e anéis de tacos, pinte o padrão montado e confira o total de tacos ao vivo.'
                      : activeSurface === 'gaiola_side'
                        ? 'Monte os taquinhos por face da gaiola e acompanhe a volta completa no 3D em tempo real.'
                        : 'Monte os taquinhos no chapéu cônico/piramidal da 1ª gaiola com contagem automática.'
                  }
                  tacoCm={tacoCm}
                  onChangeTacoCm={setTacoCm}
                  bainhaCm={state.bainhaCm ?? 1}
                  onChangeBainhaCm={(v) => setState((p) => ({ ...p, bainhaCm: v }))}
                  tacoSeamCm={tacoSeamCm}
                  onChangeTacoSeamCm={setTacoSeamCm}
                  onDownloadMoldeTaqueado={handleDownloadMoldeTaqueado}
                />
              ) : (
                <>

            {/* Barra de Ferramentas de Desenho */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {hasActiveUrlImage ? (
                <button
                  type="button"
                  data-testid={`tool-move-image-${activeSurface}`}
                  className={`gomo-wiz-btn ${tool === 'move_image' ? 'primary' : ''}`}
                  style={{ padding: '6px 10px', fontSize: '0.78rem', borderColor: tool === 'move_image' ? '#a855f7' : undefined }}
                  onClick={() => {
                    setTool('move_image');
                    setPendingPts([]);
                  }}
                >
                  <Move size={14} /> Mover / Editar Imagem
                </button>
              ) : null}
              {(
                [
                  { id: 'line', label: 'Linha Reta', icon: Minus },
                  { id: 'rect', label: 'Quadrado', icon: Square },
                  { id: 'curve', label: 'Curva / Arco', icon: Spline },
                  { id: 'circle', label: 'Círculo', icon: Circle },
                  { id: 'half_circle', label: 'Meio Círculo', icon: Circle },
                  { id: 'dot', label: 'Bolinha', icon: CircleDot },
                  { id: 'freehand', label: 'Rabisco Livre', icon: Pencil },
                  { id: 'bucket', label: 'Colorir (Balde)', icon: PaintBucket },
                  { id: 'erase', label: 'Apagar Traço', icon: Eraser },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`gomo-wiz-btn ${tool === item.id ? 'primary' : ''}`}
                    style={{ padding: '6px 10px', fontSize: '0.78rem' }}
                    onClick={() => {
                      setTool(item.id);
                      setPendingPts([]);
                    }}
                  >
                    <Icon size={14} /> {item.label}
                  </button>
                );
              })}

              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ padding: '6px 10px', fontSize: '0.78rem' }}
                disabled={undoStack.length === 0}
                onClick={handleUndo}
              >
                <Undo2 size={14} /> Desfazer
              </button>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ padding: '6px 10px', fontSize: '0.78rem', color: '#fca5a5' }}
                onClick={handleClearSurface}
              >
                <Trash2 size={14} /> Limpar
              </button>
            </div>

            {/* Canvas */}
            <div style={{ display: 'flex', justifyContent: 'center', position: 'relative' }}>
              <canvas
                ref={canvasRef}
                width={canvasW}
                height={canvasH}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={finishFreehand}
                onWheel={handleCanvasWheel}
                onPointerLeave={() => {
                  setHoverPt(null);
                  finishFreehand();
                }}
                style={{
                  width: '100%',
                  maxWidth: 520,
                  aspectRatio: `${canvasW} / ${canvasH}`,
                  borderRadius: 10,
                  border: '1px solid #334155',
                  cursor: tool === 'move_image' ? 'move' : tool === 'bucket' ? 'crosshair' : 'pointer',
                  touchAction: 'none',
                  background: '#0b1220',
                }}
              />
            </div>

            {/* Dica da ferramenta */}
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: '0.78rem', color: '#94a3b8' }}>
              <span>
                {tool === 'line' && 'Clique no ponto inicial e no ponto final (encaixe automático nos pontos azuis).'}
                {tool === 'rect' && (pendingPts.length === 0 ? '1º clique: canto inicial do quadrado/retângulo.' : '2º clique: canto oposto (depois use o Balde para colorir dentro dele!).')}
                {tool === 'curve' && `Curva em 3 cliques: ${pendingPts.length === 0 ? '1º início' : pendingPts.length === 1 ? '2º fim' : '3º curvatura'}.`}
                {tool === 'circle' && (pendingPts.length === 0 ? '1º clique: centro do círculo.' : '2º clique: defina o raio.')}
                {tool === 'half_circle' && 'Clique nas 2 pontas do meio-círculo.'}
                {tool === 'dot' && 'Clique em qualquer ponto para carimbar uma bolinha.'}
                {tool === 'freehand' && 'Segure e arraste para desenhar traço livre.'}
                {tool === 'bucket' && 'Clique dentro de qualquer quadrado, rabisco ou área fechada para preencher só aquele espaço com a cor ativa.'}
                {tool === 'erase' && 'Clique perto de qualquer traço para apagar o segmento inteiro.'}
              </span>
              {tool === 'bucket' ? (
                <label className="gomo-wiz-check" style={{ margin: 0, color: '#38bdf8' }}>
                  <input
                    type="checkbox"
                    checked={bucketRepeatSymmetry}
                    onChange={(e) => setBucketRepeatSymmetry(e.target.checked)}
                  />
                  Repetir tinta do balde em todos os lados
                </label>
              ) : null}
              {tool === 'half_circle' ? (
                <label className="gomo-wiz-check" style={{ margin: 0 }}>
                  <input type="checkbox" checked={halfCircleFlip} onChange={(e) => setHalfCircleFlip(e.target.checked)} />
                  Inverter lado do arco
                </label>
              ) : null}
            </div>

            {/* Tira com N partes da Gaiola fechada em volta */}
            {state.tipo === 'gaiola' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#cbd5e1' }}>
                  Prévia das {effectiveSides} partes lado a lado (volta completa da gaiola):
                </span>
                <canvas
                  ref={sideStripCanvasRef}
                  style={{
                    width: '100%',
                    height: 82,
                    objectFit: 'contain',
                    borderRadius: 8,
                    border: '1px solid #334155',
                    background: '#0b1220',
                  }}
                />
              </div>
            ) : null}
                </>
              )}
          </div>

          {/* Coluna Direita: Escala Real, Cores, Simetria, Vetorizacao, 3D e Exportacao */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Card 1: Nome, Formato e Escala Real */}
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid #1e293b',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', color: '#cbd5e1' }}>
                <span>Nome do modelo</span>
                <input
                  type="text"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Ex: Prato Sextavado Ouro"
                  style={{
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #334155',
                    background: '#0b1220',
                    color: '#f8fafc',
                  }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', color: '#cbd5e1' }}>
                <span>Formato ({state.tipo === 'prato' ? 'geometria do prato' : 'lados da gaiola'})</span>
                <select
                  value={state.sides}
                  onChange={(e) => {
                    const nextSides = Number(e.target.value);
                    commitState((prev) => ({ ...prev, sides: nextSides }));
                  }}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #334155',
                    background: '#0b1220',
                    color: '#f8fafc',
                  }}
                >
                  {SHAPE_OPTIONS.filter((opt) => state.tipo === 'prato' || opt.sides < 24).map((opt) => (
                    <option key={opt.sides} value={opt.sides}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {state.tipo === 'prato' ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Diâmetro real (cm)</span>
                    <input
                      {...numericFieldProps}
                      min={10}
                      max={500}
                      value={state.pratoDiametroCm || ''}
                      onChange={(e) =>
                        setState((p) => ({ ...p, pratoDiametroCm: Math.max(5, Number(e.target.value) || 5) }))
                      }
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Espessura / Alt. (cm)</span>
                    <input
                      {...numericFieldProps}
                      min={1}
                      max={100}
                      step={0.5}
                      value={state.pratoAlturaCm || ''}
                      onChange={(e) =>
                        setState((p) => ({ ...p, pratoAlturaCm: Math.max(0.5, Number(e.target.value) || 1) }))
                      }
                    />
                  </label>
                  <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Largura da borda externa ({Math.round(state.pratoBordaRatio * 100)}%)</span>
                    <input
                      type="range"
                      min={10}
                      max={45}
                      value={Math.round(state.pratoBordaRatio * 100)}
                      onChange={(e) => setState((p) => ({ ...p, pratoBordaRatio: Number(e.target.value) / 100 }))}
                    />
                  </label>
                  <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Bainha de corte / colagem (cm) — Molde 1:1</span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step={0.5}
                      value={state.bainhaCm ?? 1}
                      onChange={(e) => setState((p) => ({ ...p, bainhaCm: Math.max(0, Math.min(5, Number(e.target.value) || 0)) }))}
                    />
                  </label>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Largura total (cm)</span>
                    <input
                      {...numericFieldProps}
                      min={10}
                      max={500}
                      value={state.gaiolaLarguraCm || ''}
                      onChange={(e) =>
                        setState((p) => ({ ...p, gaiolaLarguraCm: Math.max(10, Number(e.target.value) || 10) }))
                      }
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Altura corpo (cm)</span>
                    <input
                      {...numericFieldProps}
                      min={10}
                      max={500}
                      value={state.gaiolaAlturaCm || ''}
                      onChange={(e) =>
                        setState((p) => ({ ...p, gaiolaAlturaCm: Math.max(10, Number(e.target.value) || 10) }))
                      }
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Altura chapéu (cm)</span>
                    <input
                      {...numericFieldProps}
                      min={5}
                      max={300}
                      value={state.chapeuAlturaCm || ''}
                      onChange={(e) =>
                        setState((p) => ({ ...p, chapeuAlturaCm: Math.max(5, Number(e.target.value) || 5) }))
                      }
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Divisões horizontais</span>
                    <input
                      {...numericFieldProps}
                      min={1}
                      max={12}
                      value={state.gaiolaDivisoes || ''}
                      onChange={(e) =>
                        setState((p) => ({
                          ...p,
                          gaiolaDivisoes: Math.max(1, Math.min(12, Number(e.target.value) || 1)),
                        }))
                      }
                    />
                  </label>
                  <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>Bainha de corte / colagem (cm) — Molde 1:1</span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step={0.5}
                      value={state.bainhaCm ?? 1}
                      onChange={(e) => setState((p) => ({ ...p, bainhaCm: Math.max(0, Math.min(5, Number(e.target.value) || 0)) }))}
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Card 2: Cores, Simetria, Formas Prontas e Vetorizacao (somente no modo Geométrico) */}
            {activeArtMode === 'geometric' ? (
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid #1e293b',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1' }}>Cor do traço / Balde:</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="color"
                    value={state.strokeColor}
                    onChange={(e) => setState((p) => ({ ...p, strokeColor: e.target.value }))}
                    style={{ width: 32, height: 26, border: 'none', background: 'none', cursor: 'pointer' }}
                  />
                  <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>Fundo:</span>
                  <input
                    type="color"
                    value={state.baseColor}
                    onChange={(e) => setState((p) => ({ ...p, baseColor: e.target.value }))}
                    style={{ width: 28, height: 24, border: 'none', background: 'none', cursor: 'pointer' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {COLOR_PALETTE_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Cor ${hex}`}
                    onClick={() => setState((p) => ({ ...p, strokeColor: hex }))}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 6,
                      background: hex,
                      border: state.strokeColor === hex ? '2px solid #38bdf8' : '1px solid #475569',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>

              {/* Imagem por URL + Vetorizacao (Leve) */}
              <SurfaceUrlOverlayBox
                surface={activeSurface}
                state={state}
                canvasEditMode={canvasEditMode}
                onChangeCanvasEditMode={setCanvasEditMode}
                isMoveToolActive={tool === 'move_image'}
                onActivateMoveTool={() => setTool('move_image')}
                onChangeOverlay={(nextOv) =>
                  commitState((prev) => {
                    const cur = { ...(prev.surfaceOverlays ?? {}) };
                    if (nextOv) cur[activeSurface] = nextOv;
                    else delete cur[activeSurface];
                    return { ...prev, surfaceOverlays: Object.keys(cur).length > 0 ? cur : undefined };
                  })
                }
              />

              {/* Modelos Coloridos Prontos (1 clique) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 10px', borderRadius: 10, background: 'rgba(30, 41, 59, 0.55)', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#38bdf8' }}>
                  Desenhos Coloridos e Geométricos Prontos (1 clique):
                </span>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {(activeSurface === 'gaiola_side' ? COLORED_SQUARE_MODELS : COLORED_POLAR_MODELS).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="gomo-wiz-btn"
                      style={{ padding: '4px 8px', fontSize: '0.72rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      onClick={() => handleApplyColoredModel(item.id)}
                    >
                      <span style={{ display: 'inline-flex', gap: 2 }}>
                        {item.palette.map((c, idx) => (
                          <span
                            key={idx}
                            style={{ width: 8, height: 8, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.4)' }}
                          />
                        ))}
                      </span>
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Presets geometricos (so linhas) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#cbd5e1' }}>Modelos geométricos prontos (Só risco / Estilo Balão):</span>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', maxHeight: 165, overflowY: 'auto' }}>
                  {activeSurface === 'gaiola_side'
                    ? SQUARE_PRESET_ITEMS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="gomo-wiz-btn"
                          style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                          onClick={() => handleApplyPreset(item.id)}
                        >
                          {item.label}
                        </button>
                      ))
                    : POLAR_PRESET_ITEMS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="gomo-wiz-btn"
                          style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                          onClick={() => handleApplyPreset(item.id)}
                        >
                          {item.label}
                        </button>
                      ))}
                </div>
              </div>

              {/* Simetria + Vetorizar */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.76rem', color: '#cbd5e1' }}>
                <label className="gomo-wiz-check" style={{ margin: 0 }}>
                  <input type="checkbox" checked={snapEnabled} onChange={(e) => setSnapEnabled(e.target.checked)} />
                  Encaixe magnético nos pontos da grade
                </label>
                {activeSurface === 'gaiola_side' ? (
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <label className="gomo-wiz-check" style={{ margin: 0 }}>
                      <input type="checkbox" checked={mirrorH} onChange={(e) => setMirrorH(e.target.checked)} />
                      <FlipHorizontal2 size={13} /> Espelhar H
                    </label>
                    <label className="gomo-wiz-check" style={{ margin: 0 }}>
                      <input type="checkbox" checked={mirrorV} onChange={(e) => setMirrorV(e.target.checked)} />
                      <FlipVertical2 size={13} /> Espelhar V
                    </label>
                  </div>
                ) : (
                  <>
                    <label className="gomo-wiz-check" style={{ margin: 0 }}>
                      <input type="checkbox" checked={radialSymmetry} onChange={(e) => setRadialSymmetry(e.target.checked)} />
                      Repetir em volta nos {state.sides >= 24 ? 12 : state.sides} lados
                    </label>
                    <label className="gomo-wiz-check" style={{ margin: 0 }}>
                      <input type="checkbox" checked={mirrorSector} onChange={(e) => setMirrorSector(e.target.checked)} />
                      Espelhar dentro do setor (efeito leque)
                    </label>
                  </>
                )}
                <label className="gomo-wiz-check" style={{ margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={state.showStructuralGrid}
                    onChange={(e) => setState((p) => ({ ...p, showStructuralGrid: e.target.checked }))}
                  />
                  Mostrar divisões estruturais no desenho
                </label>
                <label
                  className="gomo-wiz-check"
                  style={{
                    margin: '4px 0 0',
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: state.vectorOnly ? 'rgba(56, 189, 248, 0.18)' : 'rgba(30, 41, 59, 0.6)',
                    border: state.vectorOnly ? '1px solid #38bdf8' : '1px solid #334155',
                    color: '#f8fafc',
                    fontWeight: 700,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={state.vectorOnly}
                    onChange={(e) => setState((p) => ({ ...p, vectorOnly: e.target.checked }))}
                  />
                  <Sparkles size={14} color="#38bdf8" />
                  Vetorizar (Só o Rabisco do Leque / Molde)
                </label>
              </div>
            </div>
            ) : null}

            {/* Card 3: Previa 3D em Tempo Real */}
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid #1e293b',
              }}
            >
              <GaiolaPratoPreview3D state={state} height={240} />
            </div>

            {/* Card 4: Salvar, Usar no 3D e Exportar */}
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid #1e293b',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {feedback ? (
                <div style={{ padding: '7px 10px', borderRadius: 8, background: 'rgba(16, 185, 129, 0.18)', color: '#6ee7b7', fontSize: '0.8rem' }}>
                  {feedback}
                </div>
              ) : null}
              {errorMsg ? (
                <div style={{ padding: '7px 10px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.18)', color: '#fca5a5', fontSize: '0.8rem' }}>
                  {errorMsg}
                </div>
              ) : null}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="gomo-wiz-btn primary" disabled={saving} onClick={() => void handleSave()}>
                  {saving ? <Loader2 size={15} className="mold-import-spinner" /> : <Save size={15} />}
                  {projectId ? 'Atualizar Modelo' : 'Salvar Modelo'}
                </button>
                {onUseIn3D ? (
                  <button
                    type="button"
                    className="gomo-wiz-btn"
                    disabled={saving}
                    onClick={async () => {
                      const saved = await handleSave();
                      if (saved) onUseIn3D(saved);
                    }}
                  >
                    <Box size={15} /> Salvar e Usar no 3D
                  </button>
                ) : null}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="gomo-wiz-btn primary" style={{ background: '#0284c7' }} onClick={() => handleDownloadProjetoSheet(sheetFormat)}>
                  <Download size={14} /> Projeto A4/A3
                </button>
                <button type="button" className="gomo-wiz-btn primary" style={{ background: '#16a34a' }} onClick={handleDownloadMoldeTaqueado}>
                  <Grid3x3 size={14} /> Molde Taqueado 1:1
                </button>
                <button type="button" className="gomo-wiz-btn" onClick={() => handleDownloadPdf()}>
                  <Download size={14} /> PDF 1:1 c/ Bainha
                </button>
                <button type="button" className="gomo-wiz-btn" onClick={handleDownloadSvg}>
                  <FileCode2 size={14} /> SVG Vetor
                </button>
                <button type="button" className="gomo-wiz-btn" onClick={handleDownloadPng}>
                  <Download size={14} /> PNG
                </button>
              </div>
            </div>
          </div>
          </div>
        </div>
      ) : null}

      {/* Aba Projeto & PDFs (Folha A4/A3 p/ montar no molde + Molde Taqueado 1:1 + Total de Tacos) */}
      {viewMode === 'export' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
            gap: 16,
            alignItems: 'start',
          }}
        >
          <div style={{ padding: 16, borderRadius: 12, background: 'rgba(15, 23, 42, 0.85)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ color: '#f8fafc', fontSize: '1rem' }}>
                Resumo do Projeto — {nome}
              </strong>
              <span style={{ fontSize: '0.78rem', color: '#38bdf8', fontWeight: 700 }}>
                {state.tipo === 'prato'
                  ? `Prato · ${state.sides >= 24 ? 'Redondo' : `${state.sides} lados`} · Ø ${state.pratoDiametroCm} cm`
                  : `Gaiola · ${effectiveSides} lados · Face ${faceWidthCm.toFixed(1)} × ${state.gaiolaAlturaCm} cm · Chapéu ${state.chapeuAlturaCm} cm`}
              </span>
            </div>

            {state.tipo === 'prato' ? (
              (() => {
                const isTaq = isTaqueadoActiveForSurface(state, 'prato');
                const grid = getOrCreateTaqueadoGrid(state, 'prato');
                const summary = isTaq ? summarizeTaqueadoColors(grid) : [];
                const totalTacos = summary.reduce((s, item) => s + item.count, 0);
                return (
                  <div style={{ background: '#0b1220', padding: 12, borderRadius: 10, border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#cbd5e1', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <span>Prato ({isTaq ? 'Taqueado Montado' : 'Geométrico'})</span>
                      {isTaq && <span style={{ color: '#facc15' }}>Total: {totalTacos.toLocaleString('pt-BR')} tacos</span>}
                    </div>
                    {isTaq ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {summary.map((item) => (
                          <span key={item.color} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.74rem', background: '#020617', padding: '4px 8px', borderRadius: 6, border: '1px solid #334155', color: '#e2e8f0' }}>
                            <span style={{ width: 10, height: 10, borderRadius: 2, background: item.color }} />
                            {item.count.toLocaleString('pt-BR')} ({item.pct}%)
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8' }}>
                        Modo geométrico ativo. Ative <strong>Taqueado (Tacos)</strong> no Editor para contar tacos por cor.
                      </p>
                    )}
                  </div>
                );
              })()
            ) : (
              (() => {
                const sideTaq = isTaqueadoActiveForSurface(state, 'gaiola_side');
                const hatTaq = isTaqueadoActiveForSurface(state, 'gaiola_hat');
                const sideGrid = getOrCreateTaqueadoGrid(state, 'gaiola_side');
                const hatGrid = getOrCreateTaqueadoGrid(state, 'gaiola_hat');
                const sideSum = sideTaq ? summarizeTaqueadoColors(sideGrid) : [];
                const hatSum = hatTaq ? summarizeTaqueadoColors(hatGrid) : [];
                const sideTotal = sideSum.reduce((s, x) => s + x.count, 0);
                const hatTotal = hatSum.reduce((s, x) => s + x.count, 0);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ background: '#0b1220', padding: 12, borderRadius: 10, border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#cbd5e1', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                        <span>1. Lateral da Gaiola ({sideTaq ? 'Taqueado Montado' : 'Geométrico'})</span>
                        {sideTaq && (
                          <span style={{ color: '#facc15' }}>
                            {(sideGrid.tacosPorRep * sideGrid.tacosAltura).toLocaleString('pt-BR')}/face · {sideTotal.toLocaleString('pt-BR')} total
                          </span>
                        )}
                      </div>
                      {sideTaq && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {sideSum.map((item) => (
                            <span key={item.color} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', background: '#020617', padding: '3px 7px', borderRadius: 6, border: '1px solid #334155', color: '#e2e8f0' }}>
                              <span style={{ width: 9, height: 9, borderRadius: 2, background: item.color }} />
                              {item.count.toLocaleString('pt-BR')} ({item.pct}%)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div style={{ background: '#0b1220', padding: 12, borderRadius: 10, border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#cbd5e1', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                        <span>2. Chapéu da 1ª Gaiola ({hatTaq ? 'Taqueado Montado' : 'Geométrico'})</span>
                        {hatTaq && <span style={{ color: '#facc15' }}>{hatTotal.toLocaleString('pt-BR')} tacos</span>}
                      </div>
                      {hatTaq && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {hatSum.map((item) => (
                            <span key={item.color} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', background: '#020617', padding: '3px 7px', borderRadius: 6, border: '1px solid #334155', color: '#e2e8f0' }}>
                              <span style={{ width: 9, height: 9, borderRadius: 2, background: item.color }} />
                              {item.count.toLocaleString('pt-BR')} ({item.pct}%)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {(sideTaq || hatTaq) && (
                      <div style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(234, 179, 8, 0.14)', border: '1px solid rgba(250, 204, 21, 0.35)', color: '#fef08a', fontWeight: 700, display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                        <span>Soma Total da Gaiola (Lateral + Chapéu):</span>
                        <span>{(sideTotal + hatTotal).toLocaleString('pt-BR')} tacos</span>
                      </div>
                    )}
                  </div>
                );
              })()
            )}

            <GaiolaPratoPreview3D state={state} height={240} />
          </div>

          {/* Coluna Direita: Baixar Projetos & Moldes 1:1 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(56, 189, 248, 0.3)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ color: '#7dd3fc', fontSize: '0.92rem' }}>
                1. Projeto p/ Folha Normal (Impressora A4 ou A3)
              </strong>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8' }}>
                Gera um mapa colorido numerado (com zoom da repetição 1 e tabela total de tacos) para você acompanhar a montagem em cima do molde físico.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {(['a4', 'a3'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setSheetFormat(fmt)}
                    style={{
                      padding: '7px',
                      borderRadius: 7,
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: sheetFormat === fmt ? '1px solid #38bdf8' : '1px solid #334155',
                      background: sheetFormat === fmt ? '#0c4a6e' : '#020617',
                      color: sheetFormat === fmt ? '#e0f2fe' : '#cbd5e1',
                    }}
                  >
                    Folha {fmt.toUpperCase()} ({fmt === 'a4' ? '21×29,7 cm' : '29,7×42 cm'})
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="gp-download-projeto-sheet"
                className="mold-save-button"
                style={{ background: '#0284c7' }}
                onClick={() => handleDownloadProjetoSheet(sheetFormat)}
              >
                <Download size={15} /> Baixar Projeto (Folha {sheetFormat.toUpperCase()})
              </button>
            </div>

            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(34, 197, 94, 0.3)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ color: '#86efac', fontSize: '0.92rem' }}>
                2. Molde Taqueado Pronto 1:1 (c/ Bainha e Sobreposição)
              </strong>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8' }}>
                Baixe o arquivo em escala real (1:1) já dividido nos tacos e gomos, incluindo a bainha externa de colagem e chapéu da gaiola.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.7rem' }}>Taco (cm)</span>
                  <input type="number" min={1} max={30} step={0.5} {...numericFieldProps(tacoCm, setTacoCm, 1)} />
                </label>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.7rem' }}>Bainha (cm)</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.5}
                    value={state.bainhaCm ?? 1}
                    onChange={(e) => setState((p) => ({ ...p, bainhaCm: Math.max(0, Math.min(5, Number(e.target.value) || 0)) }))}
                  />
                </label>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.7rem' }}>Sobrep. Taco</span>
                  <input type="number" min={0} max={3} step={0.1} {...numericFieldProps(tacoSeamCm, setTacoSeamCm, 0)} />
                </label>
              </div>
              <button
                type="button"
                data-testid="gp-download-molde-taqueado"
                className="mold-save-button"
                style={{ background: '#16a34a' }}
                onClick={handleDownloadMoldeTaqueado}
              >
                <Grid3x3 size={15} /> Baixar Molde Taqueado Pronto 1:1 c/ Bainha
              </button>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="gomo-wiz-btn" onClick={() => handleDownloadPdf()}>
                  <Printer size={14} /> PDF 1:1 Clássico / Vetor
                </button>
                <button type="button" className="gomo-wiz-btn" onClick={handleDownloadSvg}>
                  <FileCode2 size={14} /> SVG
                </button>
                <button type="button" className="gomo-wiz-btn" onClick={handleDownloadPng}>
                  <Download size={14} /> PNG
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
