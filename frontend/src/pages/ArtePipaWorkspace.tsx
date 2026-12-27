import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Download,
  Eraser,
  FlipHorizontal2,
  FolderOpen,
  Grid3x3,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Minus,
  Move,
  PaintBucket,
  Palette,
  Pencil,
  Printer,
  Ruler,
  Save,
  Spline,
  Square,
  Trash2,
  Undo2,
  Upload,
  Wind,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { readImageFileAsDataUrl } from '../lib/surfaceUrlOverlay';
import { BALAO_COLOR_PALETTES, bresenhamLine, rectangleCells } from '../lib/balaoProjetoPalettes';
import {
  buildColoredGeoPreset,
  buildPipaGeometricPresetStrokes,
  buildStarterTaqueadoPreset,
  computePipaGeometry,
  createInitialPipaConfig,
  createInitialPipaProjectState,
  ensurePipaOverlayImageLoaded,
  isPointInsidePipa,
  PIPA_COLORED_GEO_ITEMS,
  PIPA_GEOMETRIC_PRESET_ITEMS,
  PIPA_PRESETS,
  PIPA_TAQUEADO_PRESET_ITEMS,
  renderPipaToCanvas,
  samplePipaOverlayToTaqueado,
  summarizePipaColors,
} from '../lib/artePipaEngine';
import { vectorizeArtworkImage } from '../lib/lequeEngine';
import { buildPipaForma1to1Pdf, buildPipaMolde1to1Pdf, buildPipaProjetoSheetPdf } from '../lib/artePipaPdf';
import { downloadBlob, downloadCanvasAsPng, slugifyFilename } from '../lib/pdfExport';
import { COLOR_PALETTE_SWATCHES } from '../lib/gaiolaPratoEngine';
import {
  bindDraftFlushListeners,
  loadWorkspaceDraftIdb,
  loadWorkspaceDraftSync,
  saveWorkspaceDraft,
} from '../lib/workspaceDraftStore';
import type {
  GaiolaPratoFill,
  GaiolaPratoProject,
  GaiolaPratoStroke,
  GaiolaPratoTool,
  PipaArtworkOverlay,
  PipaConfig,
  PipaModelType,
  PipaRodSpec,
  VaretaMaterial,
} from '../types';

type PipaStep = 'armacao' | 'arte' | 'projeto' | 'salvos';

const THICKNESS_OPTIONS_MM = [1.2, 1.4, 1.6, 1.8, 2.0, 2.2, 2.5, 3.0, 3.2, 3.5, 4.0, 4.5];
const CANVAS_W = 540;
const CANVAS_H = 600;
const ARTE_PIPA_DRAFT_KEY = 'cardozo:draft:arte-pipa:v1';

interface ArtePipaWorkspaceDraft {
  savedAt: number;
  step: PipaStep;
  projectId: number | null;
  nome: string;
  cfg: PipaConfig;
  sheetFmt: 'a4' | 'a3';
  moldeMode: 'whole' | 'a4' | 'a3';
}

function compactPipaDraftForLocal(d: ArtePipaWorkspaceDraft): ArtePipaWorkspaceDraft {
  const ov = d.cfg.artworkOverlay;
  if (!ov) return d;
  const slimOv = { ...ov };
  if (slimOv.sourceUrl?.startsWith('data:image/')) slimOv.sourceUrl = '';
  if (slimOv.originalDataUrl?.startsWith('data:image/')) slimOv.originalDataUrl = '';
  if (slimOv.displayDataUrl?.startsWith('data:image/')) slimOv.displayDataUrl = '';
  return { ...d, cfg: { ...d.cfg, artworkOverlay: slimOv } };
}

export function ArtePipaWorkspace() {
  const { token } = useAuth();
  const initialDraft = useMemo(() => loadWorkspaceDraftSync<ArtePipaWorkspaceDraft>(ARTE_PIPA_DRAFT_KEY), []);
  const [step, setStep] = useState<PipaStep>(() => initialDraft?.step ?? 'armacao');
  const [projectId, setProjectId] = useState<number | null>(() => initialDraft?.projectId ?? null);
  const [nome, setNome] = useState<string>(() => initialDraft?.nome ?? 'Minha Pipa Murcha 55 cm');
  const [cfg, setCfg] = useState<PipaConfig>(() =>
    initialDraft?.cfg
      ? { ...createInitialPipaConfig(initialDraft.cfg.modelType || 'pipa'), ...initialDraft.cfg }
      : createInitialPipaConfig('pipa')
  );
  const [undoStack, setUndoStack] = useState<PipaConfig[]>([]);

  // Ferramentas no passo 2 (Geometrico ou Taqueado)
  const [geoTool, setGeoTool] = useState<GaiolaPratoTool>('line');
  const [taqTool, setTaqTool] = useState<'pincel' | 'linha' | 'retangulo' | 'balde' | 'borracha'>('pincel');
  const [paletteId, setPaletteId] = useState<string>(BALAO_COLOR_PALETTES[0].id);
  const [activeColor, setActiveColor] = useState<string>('#ef4444');
  const [pendingPts, setPendingPts] = useState<Array<[number, number]>>([]);
  const [hoverNorm, setHoverNorm] = useState<[number, number] | null>(null);
  const [freehandPts, setFreehandPts] = useState<Array<[number, number]>>([]);
  const [taqLineStart, setTaqLineStart] = useState<[number, number] | null>(null);
  const paintingRef = useRef(false);
  const lastCellRef = useRef<[number, number] | null>(null);
  const strokeSnapRef = useRef<PipaConfig | null>(null);

  // Imagem por URL + Vetorizacao (Colorida ou Linear) no modo Geometrico
  const [imgUrlInput, setImgUrlInput] = useState<string>('');
  const [imgLoading, setImgLoading] = useState<boolean>(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [imgRenderTick, setImgRenderTick] = useState<number>(0);
  const [geoMoveImage, setGeoMoveImage] = useState<boolean>(false);
  const dragImgStartRef = useRef<{ norm: [number, number]; offX: number; offY: number } | null>(null);

  // Opcoes de exportacao PDF
  const [sheetFmt, setSheetFmt] = useState<'a4' | 'a3'>(() => initialDraft?.sheetFmt ?? 'a4');
  const [moldeMode, setMoldeMode] = useState<'whole' | 'a4' | 'a3'>(() => initialDraft?.moldeMode ?? 'whole');
  const draftHydratedRef = useRef(false);
  const latestDraftRef = useRef<ArtePipaWorkspaceDraft | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadWorkspaceDraftIdb<ArtePipaWorkspaceDraft>(ARTE_PIPA_DRAFT_KEY)
      .then((idbDraft) => {
        if (cancelled) return;
        const localTs = initialDraft?.savedAt ?? 0;
        if (idbDraft && idbDraft.cfg && idbDraft.savedAt >= localTs) {
          setStep(idbDraft.step ?? 'armacao');
          setProjectId(idbDraft.projectId ?? null);
          setNome(idbDraft.nome ?? 'Minha Pipa Murcha 55 cm');
          setSheetFmt(idbDraft.sheetFmt ?? 'a4');
          setMoldeMode(idbDraft.moldeMode ?? 'whole');
          const restoredCfg: PipaConfig = {
            ...createInitialPipaConfig(idbDraft.cfg.modelType || 'pipa'),
            ...idbDraft.cfg,
          };
          setCfg(restoredCfg);
          const imgUrl = restoredCfg.artworkOverlay?.displayDataUrl || restoredCfg.artworkOverlay?.originalDataUrl;
          if (imgUrl) {
            void ensurePipaOverlayImageLoaded(imgUrl).then(() =>
              setImgRenderTick((v) => v + 1)
            );
          }
        } else {
          const imgUrl = initialDraft?.cfg?.artworkOverlay?.displayDataUrl || initialDraft?.cfg?.artworkOverlay?.originalDataUrl;
          if (imgUrl) {
            void ensurePipaOverlayImageLoaded(imgUrl).then(() =>
              setImgRenderTick((v) => v + 1)
            );
          }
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
    const snap: ArtePipaWorkspaceDraft = {
      savedAt: Date.now(),
      step,
      projectId,
      nome,
      cfg,
      sheetFmt,
      moldeMode,
    };
    latestDraftRef.current = snap;
    if (!draftHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      saveWorkspaceDraft(ARTE_PIPA_DRAFT_KEY, snap, compactPipaDraftForLocal);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [step, projectId, nome, cfg, sheetFmt, moldeMode]);

  useEffect(() => {
    return bindDraftFlushListeners(() => {
      if (draftHydratedRef.current && latestDraftRef.current) {
        saveWorkspaceDraft(
          ARTE_PIPA_DRAFT_KEY,
          { ...latestDraftRef.current, savedAt: Date.now() },
          compactPipaDraftForLocal
        );
      }
    });
  }, []);

  // Persistencia
  const [savedProjects, setSavedProjects] = useState<GaiolaPratoProject[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const armacaoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const finalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const editorMapRef = useRef<{ mapNorm: (p: [number, number]) => [number, number]; geomWidth: number; geomHeight: number }>({
    mapNorm: (p) => [p[0] * CANVAS_W, p[1] * CANVAS_H],
    geomWidth: 40,
    geomHeight: 55,
  });

  const fetchSavedPipas = useCallback(async () => {
    if (!token) return;
    setLoadingSaved(true);
    try {
      const res = await api.listGaiolaPratoProjects(token);
      setSavedProjects(res.data.filter((p) => p.tipo === 'pipa'));
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Nao foi possivel carregar pipas salvas.');
    } finally {
      setLoadingSaved(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchSavedPipas();
  }, [fetchSavedPipas]);

  const geom = useMemo(() => computePipaGeometry(cfg), [cfg]);
  const colorSummary = useMemo(() => summarizePipaColors(cfg), [cfg]);
  const currentPalette = BALAO_COLOR_PALETTES.find((p) => p.id === paletteId) ?? BALAO_COLOR_PALETTES[0];

  const commitCfg = useCallback((updater: (prev: PipaConfig) => PipaConfig, pushHistory = true) => {
    setCfg((prev) => {
      if (pushHistory) setUndoStack((h) => [...h.slice(-24), prev]);
      return updater(prev);
    });
  }, []);

  const handleUndo = () => {
    setUndoStack((h) => {
      if (h.length === 0) return h;
      const last = h[h.length - 1];
      setCfg(last);
      return h.slice(0, -1);
    });
    setPendingPts([]);
    setTaqLineStart(null);
  };

  const selectModelType = (nextType: PipaModelType) => {
    const preset = PIPA_PRESETS.find((p) => p.modelType === nextType) ?? PIPA_PRESETS[0];
    setProjectId(null);
    setNome(preset.label);
    setCfg(preset.apply());
    setUndoStack([]);
    setPendingPts([]);
    setFeedback(null);
  };

  const selectPreset = (presetId: string) => {
    const found = PIPA_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setNome(found.label);
    commitCfg(() => found.apply());
    setPendingPts([]);
    setFeedback(null);
  };

  const updateRod = (key: 'centralRod' | 'topRod' | 'bottomRod', patch: Partial<PipaRodSpec>) => {
    commitCfg((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }), false);
  };

  // Vetoriza (colorido ou linear) e aplica a imagem sobre a pipa com ajuste exato dentro do papel
  const applyVectorizeToOverlay = useCallback(
    async (baseOverlay: PipaArtworkOverlay) => {
      setImgLoading(true);
      setImgError(null);
      try {
        let nextDisplay = baseOverlay.originalDataUrl;
        let nextPalette = baseOverlay.palette || [];
        let nextPaths = baseOverlay.vectorPaths || [];

        if (baseOverlay.styleMode !== 'original') {
          const res = await vectorizeArtworkImage(
            baseOverlay.originalDataUrl,
            Math.max(2, Math.min(12, baseOverlay.colorCount || 6)),
            {
              outlineOnly: baseOverlay.styleMode === 'vector_linear',
              showContours: baseOverlay.showContours,
              outlineWidth: Math.max(1, Math.min(5, baseOverlay.outlineWidth || 2)),
              smoothness: 1.5,
              filterSpeckle: 28,
            }
          );
          if (!res) {
            setImgError('Não foi possível vetorizar esta imagem.');
            return;
          }
          nextDisplay = res.dataUrl;
          nextPalette = res.palette;
          nextPaths = res.vectorPaths;
        } else {
          nextPaths = [];
        }

        const loaded = await ensurePipaOverlayImageLoaded(nextDisplay);
        const aspect = loaded && loaded.naturalHeight > 0 ? loaded.naturalWidth / loaded.naturalHeight : baseOverlay.aspectRatio || 1;
        commitCfg((prev) => ({
          ...prev,
          artMode: 'geometric',
          artworkOverlay: {
            ...baseOverlay,
            displayDataUrl: nextDisplay,
            palette: nextPalette,
            aspectRatio: aspect,
            vectorPaths: nextPaths,
          },
        }));
      } catch (err) {
        setImgError(err instanceof Error ? err.message : 'Erro ao processar a imagem.');
      } finally {
        setImgLoading(false);
      }
    },
    [commitCfg]
  );

  const pipaImageFileInputRef = useRef<HTMLInputElement | null>(null);

  const applyOriginalDataUrlToPipa = async (sourceLabel: string, originalDataUrl: string) => {
    const loadedOrig = await ensurePipaOverlayImageLoaded(originalDataUrl);
    if (!loadedOrig) {
      throw new Error('Não foi possível abrir esta imagem.');
    }
    const aspectRatio = loadedOrig.naturalHeight > 0 ? loadedOrig.naturalWidth / loadedOrig.naturalHeight : 1;
    const prevStyle = cfg.artworkOverlay?.styleMode ?? 'vector_color';
    const initialOverlay: PipaArtworkOverlay = {
      sourceUrl: sourceLabel,
      originalDataUrl,
      displayDataUrl: originalDataUrl,
      styleMode: prevStyle,
      colorCount: cfg.artworkOverlay?.colorCount ?? 6,
      showContours: cfg.artworkOverlay?.showContours ?? true,
      outlineWidth: cfg.artworkOverlay?.outlineWidth ?? 2,
      scale: cfg.artworkOverlay?.scale ?? 1.0,
      offsetX: 0,
      offsetY: 0,
      rotationDeg: 0,
      opacity: 1,
      palette: [],
      aspectRatio,
      vectorPaths: [],
    };
    setGeoMoveImage(true);
    await applyVectorizeToOverlay(initialOverlay);
  };

  const handleLoadImageFromFile = async (file: File | null) => {
    if (!file) return;
    setImgLoading(true);
    setImgError(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      setImgUrlInput('');
      await applyOriginalDataUrlToPipa(`arquivo:${file.name}`, dataUrl);
    } catch (err) {
      setImgError(err instanceof Error ? err.message : 'Não foi possível ler a imagem do dispositivo.');
      setImgLoading(false);
    }
  };

  const handleLoadImageFromUrl = async () => {
    const cleanUrl = imgUrlInput.trim();
    if (!cleanUrl) {
      setImgError('Cole a URL de uma imagem (PNG, JPG ou WEBP) ou envie do dispositivo.');
      return;
    }
    setImgLoading(true);
    setImgError(null);
    try {
      let originalDataUrl = cleanUrl;
      if (!cleanUrl.startsWith('data:image/')) {
        if (cleanUrl.startsWith('/') && !cleanUrl.startsWith('//')) {
          const el = await ensurePipaOverlayImageLoaded(cleanUrl);
          if (!el) throw new Error('Imagem local não encontrada.');
          const tmp = document.createElement('canvas');
          tmp.width = el.naturalWidth;
          tmp.height = el.naturalHeight;
          tmp.getContext('2d')?.drawImage(el, 0, 0);
          originalDataUrl = tmp.toDataURL('image/png');
        } else if (token) {
          const res = await api.fetchImageUrl(cleanUrl, token);
          originalDataUrl = res.dataUrl;
        }
      }

      await applyOriginalDataUrlToPipa(cleanUrl, originalDataUrl);
    } catch (err) {
      setImgError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Falha ao carregar URL da imagem.');
    } finally {
      setImgLoading(false);
    }
  };

  // Render Canvas Passo 1 (Armacao e Cotas)
  useEffect(() => {
    if (step !== 'armacao' || !armacaoCanvasRef.current) return;
    renderPipaToCanvas(armacaoCanvasRef.current, cfg, 520, 560, {
      showRods: true,
      showBainha: true,
      showDimensions: true,
      showRabiola: cfg.showRabiolaPreview,
      omitGridHelpers: false,
      onImageReady: () => setImgRenderTick((t) => t + 1),
    });
  }, [step, cfg, imgRenderTick]);

  // Render Canvas Passo 2 (Editor Taqueado ou Geometrico)
  useEffect(() => {
    if (step !== 'arte' || !editorCanvasRef.current) return;
    const canvas = editorCanvasRef.current;
    const res = renderPipaToCanvas(canvas, cfg, CANVAS_W, CANVAS_H, {
      showRods: cfg.showRodsInPreview,
      showBainha: true,
      showDimensions: false,
      showRabiola: false,
      omitGridHelpers: false,
      onImageReady: () => setImgRenderTick((t) => t + 1),
    });
    editorMapRef.current = { mapNorm: res.mapNorm, geomWidth: res.geom.widthCm, geomHeight: res.geom.heightCm };

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (cfg.artMode === 'geometric' && pendingPts.length > 0 && hoverNorm) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      const p0 = res.mapNorm(pendingPts[0]);
      const ph = res.mapNorm(hoverNorm);
      if (geoTool === 'rect') {
        ctx.strokeRect(Math.min(p0[0], ph[0]), Math.min(p0[1], ph[1]), Math.abs(ph[0] - p0[0]), Math.abs(ph[1] - p0[1]));
      } else if (geoTool === 'circle') {
        ctx.beginPath();
        ctx.arc(p0[0], p0[1], Math.hypot(ph[0] - p0[0], ph[1] - p0[1]), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(ph[0], ph[1]);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (cfg.artMode === 'geometric' && freehandPts.length > 1) {
      ctx.save();
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = Math.max(2, cfg.strokeWidth);
      ctx.beginPath();
      freehandPts.forEach((pt, idx) => {
        const [x, y] = res.mapNorm(pt);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }
  }, [step, cfg, pendingPts, hoverNorm, freehandPts, geoTool, activeColor, imgRenderTick]);

  // Render Canvas Passo 3 (Projeto Final)
  useEffect(() => {
    if (step !== 'projeto' || !finalCanvasRef.current) return;
    renderPipaToCanvas(finalCanvasRef.current, cfg, 540, 620, {
      showRods: true,
      showBainha: true,
      showRabiola: cfg.showRabiolaPreview,
      showDimensions: true,
      showNumbers: cfg.artMode === 'taqueado',
      onImageReady: () => setImgRenderTick((t) => t + 1),
    });
  }, [step, cfg, imgRenderTick]);

  // Conversao de clique no canvas do Passo 2 -> coordenada normalizada [0..1] relativa ao bounding box da pipa
  const pointerToNorm = (clientX: number, clientY: number): [number, number] => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return [0.5, 0.5];
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * CANVAS_W;
    const py = ((clientY - rect.top) / rect.height) * CANVAS_H;
    const p0 = editorMapRef.current.mapNorm([0, 0]);
    const p1 = editorMapRef.current.mapNorm([1, 1]);
    const u = (px - p0[0]) / Math.max(1, p1[0] - p0[0]);
    const v = (py - p0[1]) / Math.max(1, p1[1] - p0[1]);
    return [Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v))];
  };

  const paintTaqueadoCells = (coords: Array<[number, number]>, color: string, pushHistory = false) => {
    commitCfg((prev) => {
      const { cols, rows, cells, mirrorSymmetry } = prev.taqueado;
      const next = [...cells];
      let changed = false;
      for (const [cx, cy] of coords) {
        if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) continue;
        const targets = mirrorSymmetry ? Array.from(new Set([cx, cols - 1 - cx])) : [cx];
        for (const tx of targets) {
          const idx = cy * cols + tx;
          if (next[idx] !== color) {
            next[idx] = color;
            changed = true;
          }
        }
      }
      if (!changed) return prev;
      return { ...prev, taqueado: { ...prev.taqueado, cells: next } };
    }, pushHistory);
  };

  const floodFillPipaTaqueado = (sx: number, sy: number, fillHex: string) => {
    const { cols, rows, cells, mirrorSymmetry } = cfg.taqueado;
    const target = cells[sy * cols + sx];
    if (target === fillHex) return;
    const visited = new Uint8Array(cols * rows);
    const stack: Array<[number, number]> = [[sx, sy]];
    const hit: Array<[number, number]> = [];
    while (stack.length > 0) {
      const [cx, cy] = stack.pop()!;
      const idx = cy * cols + cx;
      if (visited[idx] || cells[idx] !== target) continue;
      if (!isPointInsidePipa([(cx + 0.5) / cols, (cy + 0.5) / rows], geom)) continue;
      visited[idx] = 1;
      hit.push([cx, cy]);
      if (cx > 0) stack.push([cx - 1, cy]);
      if (cx < cols - 1) stack.push([cx + 1, cy]);
      if (cy > 0) stack.push([cx, cy - 1]);
      if (cy < rows - 1) stack.push([cx, cy + 1]);
    }
    if (hit.length > 0) {
      paintTaqueadoCells(
        mirrorSymmetry ? hit.flatMap(([hx, hy]) => [[hx, hy], [cols - 1 - hx, hy]]) : hit,
        fillHex,
        true
      );
    }
  };

  const resizeTaqueado = (nextCols: number, nextRows: number) => {
    const cols = Math.max(4, Math.min(32, Math.round(nextCols || 10)));
    const rows = Math.max(4, Math.min(40, Math.round(nextRows || 12)));
    commitCfg((prev) => {
      const old = prev.taqueado;
      const cells = Array<string>(cols * rows).fill(prev.baseColor || '#ffffff');
      for (let r = 0; r < rows; r += 1) {
        if (r >= old.rows) continue;
        for (let c = 0; c < cols; c += 1) {
          if (c < old.cols) cells[r * cols + c] = old.cells[r * old.cols + c] ?? '#ffffff';
        }
      }
      return { ...prev, taqueado: { ...old, cols, rows, cells } };
    });
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const norm = pointerToNorm(e.clientX, e.clientY);

    if (cfg.artMode === 'taqueado') {
      const { cols, rows, cells } = cfg.taqueado;
      const col = Math.min(cols - 1, Math.max(0, Math.floor(norm[0] * cols)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(norm[1] * rows)));
      if (!isPointInsidePipa([(col + 0.5) / cols, (row + 0.5) / rows], geom)) return;

      if (taqTool === 'balde') {
        floodFillPipaTaqueado(col, row, activeColor);
        return;
      }
      if (taqTool === 'linha' || taqTool === 'retangulo') {
        if (!taqLineStart) {
          setTaqLineStart([col, row]);
          return;
        }
        const pts =
          taqTool === 'linha'
            ? bresenhamLine(taqLineStart[0], taqLineStart[1], col, row)
            : rectangleCells(taqLineStart[0], taqLineStart[1], col, row, true);
        paintTaqueadoCells(pts, activeColor, true);
        setTaqLineStart(null);
        return;
      }
      strokeSnapRef.current = cfg;
      paintingRef.current = true;
      lastCellRef.current = [col, row];
      const paintHex = taqTool === 'borracha' ? cfg.baseColor || '#ffffff' : activeColor;
      if (cells[row * cols + col] !== paintHex) paintTaqueadoCells([[col, row]], paintHex, false);
      return;
    }

    // Modo Geometrico
    if (geoMoveImage && cfg.artworkOverlay) {
      paintingRef.current = true;
      dragImgStartRef.current = {
        norm,
        offX: cfg.artworkOverlay.offsetX || 0,
        offY: cfg.artworkOverlay.offsetY || 0,
      };
      return;
    }
    if (!isPointInsidePipa(norm, geom) && geoTool === 'bucket') return;

    if (geoTool === 'freehand') {
      paintingRef.current = true;
      setFreehandPts([norm]);
      return;
    }
    if (geoTool === 'erase') {
      commitCfg((prev) => {
        let bestId: string | null = null;
        let bestD = 0.08;
        for (const s of prev.strokes) {
          for (const p of s.points) {
            const d = Math.hypot(p[0] - norm[0], p[1] - norm[1]);
            if (d < bestD) {
              bestD = d;
              bestId = s.id;
            }
          }
        }
        if (!bestId) return prev;
        return { ...prev, strokes: prev.strokes.filter((x) => x.id !== bestId) };
      });
      return;
    }
    if (geoTool === 'bucket') {
      const nextFill: GaiolaPratoFill = {
        id: `pf_${Date.now()}`,
        point: norm,
        color: activeColor,
        mirrorH: cfg.mirrorSymmetry,
      };
      commitCfg((prev) => ({ ...prev, fills: [...prev.fills, nextFill] }));
      return;
    }
    if (geoTool === 'dot') {
      const st: GaiolaPratoStroke = {
        id: `pd_${Date.now()}`,
        tool: 'dot',
        points: [norm],
        color: activeColor,
        width: cfg.strokeWidth,
        mirrorH: cfg.mirrorSymmetry,
      };
      commitCfg((prev) => ({ ...prev, strokes: [...prev.strokes, st] }));
      return;
    }

    if (pendingPts.length === 0) {
      setPendingPts([norm]);
      return;
    }
    if (geoTool === 'curve' && pendingPts.length === 1) {
      setPendingPts([pendingPts[0], norm]);
      return;
    }
    const pts = geoTool === 'curve' ? [pendingPts[0], pendingPts[1], norm] : [pendingPts[0], norm];
    const st: GaiolaPratoStroke = {
      id: `ps_${Date.now()}`,
      tool: geoTool,
      points: pts,
      color: activeColor,
      width: cfg.strokeWidth,
      mirrorH: cfg.mirrorSymmetry,
    };
    commitCfg((prev) => ({ ...prev, strokes: [...prev.strokes, st] }));
    setPendingPts([]);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const norm = pointerToNorm(e.clientX, e.clientY);
    setHoverNorm(norm);
    if (!paintingRef.current) return;

    if (cfg.artMode === 'taqueado') {
      const { cols, rows } = cfg.taqueado;
      const col = Math.min(cols - 1, Math.max(0, Math.floor(norm[0] * cols)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(norm[1] * rows)));
      if (!isPointInsidePipa([(col + 0.5) / cols, (row + 0.5) / rows], geom)) return;
      const prev = lastCellRef.current ?? [col, row];
      const pts = bresenhamLine(prev[0], prev[1], col, row);
      lastCellRef.current = [col, row];
      paintTaqueadoCells(pts, taqTool === 'borracha' ? cfg.baseColor || '#ffffff' : activeColor, false);
    } else if (geoMoveImage && dragImgStartRef.current && cfg.artworkOverlay) {
      const st = dragImgStartRef.current;
      const dx = norm[0] - st.norm[0];
      const dy = norm[1] - st.norm[1];
      commitCfg(
        (prev) =>
          prev.artworkOverlay
            ? {
                ...prev,
                artworkOverlay: {
                  ...prev.artworkOverlay,
                  offsetX: Math.max(-0.7, Math.min(0.7, Number((st.offX + dx).toFixed(3)))),
                  offsetY: Math.max(-0.7, Math.min(0.7, Number((st.offY + dy).toFixed(3)))),
                },
              }
            : prev,
        false
      );
    } else if (geoTool === 'freehand') {
      setFreehandPts((prev) => {
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(norm[0] - last[0], norm[1] - last[1]) > 0.014) return [...prev, norm];
        return prev;
      });
    }
  };

  const finishPointer = () => {
    if (paintingRef.current) {
      if (cfg.artMode === 'taqueado' && strokeSnapRef.current && strokeSnapRef.current !== cfg) {
        setUndoStack((h) => [...h.slice(-24), strokeSnapRef.current!]);
      } else if (cfg.artMode === 'geometric' && geoTool === 'freehand' && freehandPts.length >= 2) {
        const st: GaiolaPratoStroke = {
          id: `pfree_${Date.now()}`,
          tool: 'freehand',
          points: freehandPts,
          color: activeColor,
          width: cfg.strokeWidth,
          mirrorH: cfg.mirrorSymmetry,
        };
        commitCfg((prev) => ({ ...prev, strokes: [...prev.strokes, st] }));
      }
    }
    paintingRef.current = false;
    lastCellRef.current = null;
    strokeSnapRef.current = null;
    dragImgStartRef.current = null;
    setFreehandPts([]);
  };

  const handleSave = async () => {
    if (!token) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const statePayload = {
        ...createInitialPipaProjectState(cfg.modelType),
        pipaConfig: cfg,
      };
      const payload = {
        nome: nome.trim() || 'Minha Pipa',
        tipo: 'pipa' as const,
        lados: cfg.modelType === 'pipa' ? 6 : 4,
        largura_cm: geom.widthCm,
        altura_cm: geom.heightCm,
        state: statePayload,
      };
      const res = projectId
        ? await api.updateGaiolaPratoProject(projectId, payload, token)
        : await api.createGaiolaPratoProject(payload, token);
      setProjectId(res.data.id);
      setFeedback('Projeto de Pipa salvo com sucesso em Modelos Salvos!');
      void fetchSavedPipas();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Nao foi possivel salvar.');
    } finally {
      setSaving(false);
    }
  };

  const openSavedPipa = (proj: GaiolaPratoProject) => {
    if (!proj.state?.pipaConfig) return;
    setProjectId(proj.id);
    setNome(proj.nome);
    setCfg(proj.state.pipaConfig);
    setUndoStack([]);
    setPendingPts([]);
    setStep('armacao');
    setFeedback(null);
  };

  const handleDeleteSaved = async (proj: GaiolaPratoProject) => {
    if (!token || !window.confirm(`Apagar "${proj.nome}"?`)) return;
    try {
      await api.deleteGaiolaPratoProject(proj.id, token);
      if (projectId === proj.id) setProjectId(null);
      void fetchSavedPipas();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Erro ao excluir.');
    }
  };

  const stepBtnStyle = (active: boolean) => ({
    padding: '8px 14px',
    borderRadius: 9,
    fontSize: '0.82rem',
    fontWeight: 700,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
    border: active ? '1px solid #38bdf8' : '1px solid #334155',
    background: active ? '#0284c7' : '#0f172a',
    color: active ? '#ffffff' : '#cbd5e1',
  });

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
          background: 'rgba(15, 23, 42, 0.86)',
          border: '1px solid #1e293b',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.24rem', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Wind size={20} color="#38bdf8" />
            Pipa e Art — Armação, Taqueado e Molde 1:1
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#94a3b8' }}>
            Escolha Pipa, Raia ou Peixinho, regule varetas de Bambu ou Fibra (mm), escolha dezenas de desenhos geométricos ou taqueados e baixe o projeto + molde 1:1 c/ bainha.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={stepBtnStyle(step === 'armacao')} onClick={() => setStep('armacao')}>
            <Ruler size={15} /> 1. Armação e Medidas
          </button>
          <button type="button" style={stepBtnStyle(step === 'arte')} onClick={() => setStep('arte')}>
            <Palette size={15} /> 2. Montagem &amp; Taqueado
          </button>
          <button type="button" style={stepBtnStyle(step === 'projeto')} onClick={() => setStep('projeto')}>
            <Printer size={15} /> 3. Projeto &amp; PDF 1:1
          </button>
          <button type="button" style={stepBtnStyle(step === 'salvos')} onClick={() => { void fetchSavedPipas(); setStep('salvos'); }}>
            <FolderOpen size={15} /> Salvos ({savedProjects.length})
          </button>
        </div>
      </div>

      {/* PASSO 1: ESCOLHA DO MODELO + ARMACAO + VARETAS */}
      {step === 'armacao' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Tipo de Pipa (Pipa / Raia / Peixinho) + Presets reais */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 14, alignItems: 'start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#f8fafc' }}>
                  1. Escolha o Tipo e Modelo Base
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                  {(
                    [
                      ['pipa', 'Pipa (3 Varetas)', 'Com caixa e rabeta'],
                      ['raia', 'Raia (2 Varetas)', 'Enverga em arco'],
                      ['peixinho', 'Peixinho / Chula', 'Diamante veloz'],
                    ] as Array<[PipaModelType, string, string]>
                  ).map(([id, title, sub]) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={`pipa-type-${id}`}
                      onClick={() => selectModelType(id)}
                      style={{
                        padding: '10px 8px',
                        borderRadius: 10,
                        textAlign: 'left',
                        cursor: 'pointer',
                        border: cfg.modelType === id ? '2px solid #38bdf8' : '1px solid #334155',
                        background: cfg.modelType === id ? 'rgba(2, 132, 199, 0.22)' : '#0b1220',
                        color: '#f8fafc',
                      }}
                    >
                      <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>{title}</div>
                      <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: 2 }}>{sub}</div>
                    </button>
                  ))}
                </div>

                <label className="auth-field" style={{ marginTop: 2 }}>
                  <span style={{ fontSize: '0.76rem' }}>Modelos Prontos com Medidas Reais:</span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                    {PIPA_PRESETS.filter((p) => p.modelType === cfg.modelType).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectPreset(p.id)}
                        className={`gomo-wiz-btn ${cfg.presetId === p.id ? 'primary' : ''}`}
                        style={{ padding: '5px 10px', fontSize: '0.74rem' }}
                        title={p.subtitle}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </label>

                <label className="auth-field" style={{ marginTop: 2 }}>
                  <span style={{ fontSize: '0.76rem' }}>Nome do seu projeto</span>
                  <input type="text" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Pipa Murcha Ouro 55cm" />
                </label>
              </div>

              {/* Regulagem completa das Varetas */}
              <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#f8fafc' }}>
                  2. Varetas, Materiais (Bambu / Fibra) e Distâncias
                </div>

                {/* Vareta Central */}
                <div style={{ padding: 10, borderRadius: 9, background: '#0b1220', border: '1px solid rgba(217, 119, 6, 0.35)' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#fbbf24', marginBottom: 6 }}>
                    Vareta Central (Eixo Vertical)
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Tamanho (cm)</span>
                      <input
                        type="number"
                        min={20}
                        max={200}
                        step={0.5}
                        value={cfg.centralRod.lengthCm}
                        onChange={(e) => updateRod('centralRod', { lengthCm: Math.max(20, Number(e.target.value) || 20) })}
                      />
                    </label>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Material</span>
                      <select
                        value={cfg.centralRod.material}
                        onChange={(e) => updateRod('centralRod', { material: e.target.value as VaretaMaterial })}
                      >
                        <option value="bambu">Bambu</option>
                        <option value="fibra">Fibra</option>
                      </select>
                    </label>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Espessura (mm)</span>
                      <select
                        value={cfg.centralRod.thicknessMm}
                        onChange={(e) => updateRod('centralRod', { thicknessMm: Number(e.target.value) })}
                      >
                        {THICKNESS_OPTIONS_MM.map((m) => (
                          <option key={m} value={m}>{m.toFixed(1)} mm</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* Vareta Superior (Enverga) */}
                <div style={{ padding: 10, borderRadius: 9, background: '#0b1220', border: '1px solid rgba(56, 189, 248, 0.35)' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#38bdf8', marginBottom: 6 }}>
                    {cfg.modelType === 'pipa' ? 'Vareta Superior (Enverga de Cima)' : 'Vareta Enverga (Arco Principal)'}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Vareta corte (cm)</span>
                      <input
                        type="number"
                        min={15}
                        max={200}
                        step={0.5}
                        value={cfg.topRod.lengthCm}
                        onChange={(e) => updateRod('topRod', { lengthCm: Math.max(15, Number(e.target.value) || 15) })}
                      />
                    </label>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Abertura (cm)</span>
                      <input
                        type="number"
                        min={12}
                        max={180}
                        step={0.5}
                        value={cfg.topSpanCm}
                        onChange={(e) => commitCfg((p) => ({ ...p, topSpanCm: Math.max(12, Number(e.target.value) || 12) }), false)}
                      />
                    </label>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Curvatura (cm)</span>
                      <input
                        type="number"
                        min={0}
                        max={25}
                        step={0.5}
                        value={cfg.topCurveCm}
                        onChange={(e) => commitCfg((p) => ({ ...p, topCurveCm: Math.max(0, Number(e.target.value) || 0) }), false)}
                      />
                    </label>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Dist. do Bico (cm)</span>
                      <input
                        type="number"
                        min={5}
                        max={100}
                        step={0.5}
                        value={cfg.bicoCm}
                        onChange={(e) => commitCfg((p) => ({ ...p, bicoCm: Math.max(4, Number(e.target.value) || 4) }), false)}
                      />
                    </label>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Material</span>
                      <select
                        value={cfg.topRod.material}
                        onChange={(e) => updateRod('topRod', { material: e.target.value as VaretaMaterial })}
                      >
                        <option value="fibra">Fibra</option>
                        <option value="bambu">Bambu</option>
                      </select>
                    </label>
                    <label className="auth-field" style={{ marginTop: 0 }}>
                      <span style={{ fontSize: '0.68rem' }}>Espessura (mm)</span>
                      <select
                        value={cfg.topRod.thicknessMm}
                        onChange={(e) => updateRod('topRod', { thicknessMm: Number(e.target.value) })}
                      >
                        {THICKNESS_OPTIONS_MM.map((m) => (
                          <option key={m} value={m}>{m.toFixed(1)} mm</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* Vareta Inferior (Pipa 3 Varetas) */}
                {cfg.modelType === 'pipa' ? (
                  <div style={{ padding: 10, borderRadius: 9, background: '#0b1220', border: '1px solid rgba(52, 211, 153, 0.35)' }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#34d399', marginBottom: 6 }}>
                      Vareta Inferior + Distância entre Horizontais (Caixa)
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                      <label className="auth-field" style={{ marginTop: 0 }}>
                        <span style={{ fontSize: '0.68rem' }}>Vareta corte (cm)</span>
                        <input
                          type="number"
                          min={15}
                          max={200}
                          step={0.5}
                          value={cfg.bottomRod.lengthCm}
                          onChange={(e) => updateRod('bottomRod', { lengthCm: Math.max(15, Number(e.target.value) || 15) })}
                        />
                      </label>
                      <label className="auth-field" style={{ marginTop: 0 }}>
                        <span style={{ fontSize: '0.68rem' }}>Abertura Inf. (cm)</span>
                        <input
                          type="number"
                          min={10}
                          max={180}
                          step={0.5}
                          value={cfg.bottomSpanCm}
                          onChange={(e) => commitCfg((p) => ({ ...p, bottomSpanCm: Math.max(10, Number(e.target.value) || 10) }), false)}
                        />
                      </label>
                      <label className="auth-field" style={{ marginTop: 0 }}>
                        <span style={{ fontSize: '0.68rem' }}>Curva Inf. (cm)</span>
                        <input
                          type="number"
                          min={0}
                          max={25}
                          step={0.5}
                          value={cfg.bottomCurveCm}
                          onChange={(e) => commitCfg((p) => ({ ...p, bottomCurveCm: Math.max(0, Number(e.target.value) || 0) }), false)}
                        />
                      </label>
                      <label className="auth-field" style={{ marginTop: 0 }}>
                        <span style={{ fontSize: '0.68rem' }}>Caixa / Distância (cm)</span>
                        <input
                          type="number"
                          min={5}
                          max={100}
                          step={0.5}
                          value={cfg.caixaCm}
                          onChange={(e) => commitCfg((p) => ({ ...p, caixaCm: Math.max(5, Number(e.target.value) || 5) }), false)}
                        />
                      </label>
                      <label className="auth-field" style={{ marginTop: 0 }}>
                        <span style={{ fontSize: '0.68rem' }}>Material</span>
                        <select
                          value={cfg.bottomRod.material}
                          onChange={(e) => updateRod('bottomRod', { material: e.target.value as VaretaMaterial })}
                        >
                          <option value="fibra">Fibra</option>
                          <option value="bambu">Bambu</option>
                        </select>
                      </label>
                      <label className="auth-field" style={{ marginTop: 0 }}>
                        <span style={{ fontSize: '0.68rem' }}>Espessura (mm)</span>
                        <select
                          value={cfg.bottomRod.thicknessMm}
                          onChange={(e) => updateRod('bottomRod', { thicknessMm: Number(e.target.value) })}
                        >
                          {THICKNESS_OPTIONS_MM.map((m) => (
                            <option key={m} value={m}>{m.toFixed(1)} mm</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                ) : null}

                <label style={{ fontSize: '0.76rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 7, marginTop: 2, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={cfg.paperOnlyBelowTopRod ?? cfg.modelType === 'pipa'}
                    onChange={(e) => commitCfg((p) => ({ ...p, paperOnlyBelowTopRod: e.target.checked }), false)}
                  />
                  <span>Papel e arte só da 1ª vareta horizontal p/ baixo (bico superior aberto só na linha)</span>
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label className="auth-field" style={{ marginTop: 0 }}>
                    <span style={{ fontSize: '0.72rem' }}>Bainha externa de virada (cm)</span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.1}
                      value={cfg.bainhaCm}
                      onChange={(e) => commitCfg((p) => ({ ...p, bainhaCm: Math.max(0, Number(e.target.value) || 0) }), false)}
                    />
                  </label>
                  <label className="auth-field" style={{ marginTop: 0 }}>
                    <span style={{ fontSize: '0.72rem' }}>Bainha entre tacos (cm · ex: 0.3 = 3mm)</span>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      step={0.1}
                      data-testid="pipa-taco-seam-input"
                      value={cfg.tacoSeamCm ?? 0.5}
                      onChange={(e) => commitCfg((p) => ({ ...p, tacoSeamCm: Math.max(0, Number(e.target.value) || 0) }), false)}
                    />
                  </label>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', fontSize: '0.7rem', color: '#94a3b8' }}>
                  <span>Rápido entre tacos:</span>
                  {[
                    { v: 0, label: '0' },
                    { v: 0.3, label: '3mm (0,3)' },
                    { v: 0.5, label: '5mm (0,5)' },
                    { v: 0.6, label: '6mm (0,6)' },
                    { v: 1, label: '1 cm' },
                    { v: 6, label: '6 cm' },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className={`gomo-wiz-btn ${(cfg.tacoSeamCm ?? 0.5) === opt.v ? 'primary' : ''}`}
                      style={{ padding: '2px 7px', fontSize: '0.7rem' }}
                      onClick={() => commitCfg((p) => ({ ...p, tacoSeamCm: opt.v }), false)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', fontSize: '0.75rem', color: '#94a3b8' }}>
                  <span>Parte de baixo (Rabeta): <strong style={{ color: '#f8fafc' }}>{geom.rabetaCm.toFixed(1)} cm</strong></span>
                  <span>Estirante sug.: <strong style={{ color: '#facc15' }}>~{geom.estiranteAlturaCm.toFixed(1)} cm</strong> · Rabiola: <strong style={{ color: '#38bdf8' }}>~{geom.rabiolaMetros} m</strong></span>
                </div>
              </div>
            </div>

            {/* Direita: Visualizacao da Armacao e Cotas */}
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ color: '#f8fafc', fontSize: '0.92rem' }}>Prévia da Armação em Escala Proporcional</strong>
                <span style={{ fontSize: '0.74rem', color: '#7dd3fc' }}>
                  Área papel: {Math.round(geom.areaCm2).toLocaleString('pt-BR')} cm²
                </span>
              </div>
              <canvas
                ref={armacaoCanvasRef}
                width={520}
                height={560}
                style={{ width: '100%', maxWidth: 460, aspectRatio: '520 / 560', borderRadius: 10, border: '1px solid #334155', background: '#0b1220' }}
              />
              <button
                type="button"
                data-testid="pipa-next-to-arte"
                className="mold-save-button"
                style={{ width: '100%', background: '#0284c7' }}
                onClick={() => setStep('arte')}
              >
                Avançar para Montagem Geométrica / Taqueada →
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* PASSO 2: MONTAGEM GEOMETRICA TAQUEADA (COM ESPELHO OU SEM ESPELHO) */}
      {step === 'arte' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 330px), 1fr))', gap: 14, alignItems: 'start' }}>
          {/* Canvas interativo */}
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'inline-flex', background: '#020617', padding: 3, borderRadius: 9, border: '1px solid #334155', gap: 4 }}>
                <button
                  type="button"
                  data-testid="pipa-art-taqueado"
                  onClick={() => commitCfg((p) => ({ ...p, artMode: 'taqueado' }))}
                  style={{
                    padding: '6px 11px',
                    borderRadius: 6,
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: 'none',
                    background: cfg.artMode === 'taqueado' ? '#ea580c' : 'transparent',
                    color: cfg.artMode === 'taqueado' ? '#ffffff' : '#94a3b8',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Grid3x3 size={14} /> Taqueado Montado
                </button>
                <button
                  type="button"
                  data-testid="pipa-art-geometric"
                  onClick={() => commitCfg((p) => ({ ...p, artMode: 'geometric' }))}
                  style={{
                    padding: '6px 11px',
                    borderRadius: 6,
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: 'none',
                    background: cfg.artMode === 'geometric' ? '#0284c7' : 'transparent',
                    color: cfg.artMode === 'geometric' ? '#ffffff' : '#94a3b8',
                  }}
                >
                  Cortes Geométricos
                </button>
              </div>

              <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#38bdf8', display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={cfg.artMode === 'taqueado' ? cfg.taqueado.mirrorSymmetry : cfg.mirrorSymmetry}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    commitCfg((p) =>
                      p.artMode === 'taqueado'
                        ? { ...p, taqueado: { ...p.taqueado, mirrorSymmetry: checked } }
                        : { ...p, mirrorSymmetry: checked },
                      false
                    );
                  }}
                />
                <FlipHorizontal2 size={15} />
                Espelho (Esq ↔ Dir)
              </label>
            </div>

            {/* Ferramentas */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {cfg.artMode === 'taqueado' ? (
                (
                  [
                    ['pincel', 'Pincel'],
                    ['linha', 'Linha'],
                    ['retangulo', 'Retângulo'],
                    ['balde', 'Balde'],
                    ['borracha', 'Borracha'],
                  ] as Array<[typeof taqTool, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => { setTaqTool(id); setTaqLineStart(null); }}
                    className={`gomo-wiz-btn ${taqTool === id ? 'primary' : ''}`}
                    style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                  >
                    {label}
                  </button>
                ))
              ) : (
                (
                  [
                    { id: 'line', label: 'Linha', icon: Minus },
                    { id: 'rect', label: 'Quadrado', icon: Square },
                    { id: 'curve', label: 'Curva', icon: Spline },
                    { id: 'circle', label: 'Círculo', icon: Circle },
                    { id: 'freehand', label: 'Livre', icon: Pencil },
                    { id: 'bucket', label: 'Balde', icon: PaintBucket },
                    { id: 'erase', label: 'Apagar', icon: Eraser },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => { setGeoTool(item.id); setGeoMoveImage(false); setPendingPts([]); }}
                      className={`gomo-wiz-btn ${!geoMoveImage && geoTool === item.id ? 'primary' : ''}`}
                      style={{ padding: '5px 9px', fontSize: '0.75rem' }}
                    >
                      <Icon size={13} /> {item.label}
                    </button>
                  );
                })
              )}
              {cfg.artMode === 'geometric' && cfg.artworkOverlay ? (
                <button
                  type="button"
                  data-testid="pipa-geo-move-image"
                  onClick={() => setGeoMoveImage((m) => !m)}
                  className={`gomo-wiz-btn ${geoMoveImage ? 'primary' : ''}`}
                  style={{ padding: '5px 9px', fontSize: '0.75rem' }}
                >
                  <Move size={13} /> {geoMoveImage ? 'Movendo Imagem' : 'Mover Imagem'}
                </button>
              ) : null}
              <button type="button" className="gomo-wiz-btn" style={{ padding: '5px 9px', fontSize: '0.75rem' }} disabled={undoStack.length === 0} onClick={handleUndo}>
                <Undo2 size={13} /> Desfazer
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <canvas
                ref={editorCanvasRef}
                width={CANVAS_W}
                height={CANVAS_H}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={finishPointer}
                onPointerLeave={() => { setHoverNorm(null); finishPointer(); }}
                style={{
                  width: '100%',
                  maxWidth: 480,
                  aspectRatio: `${CANVAS_W} / ${CANVAS_H}`,
                  borderRadius: 10,
                  border: '1px solid #334155',
                  background: '#0b1220',
                  cursor: cfg.artMode === 'geometric' && geoMoveImage && cfg.artworkOverlay ? 'grab' : 'crosshair',
                  touchAction: 'none',
                }}
              />
            </div>
          </div>

          {/* Controles da Montagem + Cores + Total + Estampas */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#f8fafc' }}>
                Paleta &amp; Cores do Papel de Seda
              </div>
              <select
                value={paletteId}
                onChange={(e) => setPaletteId(e.target.value)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 7, background: '#020617', color: '#f8fafc', border: '1px solid #334155', fontSize: '0.76rem' }}
              >
                {BALAO_COLOR_PALETTES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {Array.from(new Set([...currentPalette.colors, ...COLOR_PALETTE_SWATCHES])).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setActiveColor(hex)}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      background: hex,
                      border: activeColor.toLowerCase() === hex.toLowerCase() ? '2px solid #38bdf8' : '1px solid #475569',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.76rem', color: '#cbd5e1', flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  Cor ativa:
                  <input type="color" value={activeColor} onChange={(e) => setActiveColor(e.target.value)} />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  Fundo base:
                  <input type="color" value={cfg.baseColor} onChange={(e) => commitCfg((p) => ({ ...p, baseColor: e.target.value }), false)} />
                </label>
              </div>
            </div>

            {cfg.artMode === 'taqueado' ? (
              <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#fdba74' }}>
                  Grade Taqueada &amp; Modelos Prontos
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label className="auth-field" style={{ marginTop: 0 }}>
                    <span style={{ fontSize: '0.7rem' }}>Colunas na largura</span>
                    <input
                      type="number"
                      min={4}
                      max={32}
                      value={cfg.taqueado.cols}
                      onChange={(e) => resizeTaqueado(Number(e.target.value), cfg.taqueado.rows)}
                    />
                  </label>
                  <label className="auth-field" style={{ marginTop: 0 }}>
                    <span style={{ fontSize: '0.7rem' }}>Fileiras na altura</span>
                    <input
                      type="number"
                      min={4}
                      max={40}
                      value={cfg.taqueado.rows}
                      onChange={(e) => resizeTaqueado(cfg.taqueado.cols, Number(e.target.value))}
                    />
                  </label>
                </div>
                <label style={{ fontSize: '0.76rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={cfg.paperOnlyBelowTopRod ?? cfg.modelType === 'pipa'}
                    onChange={(e) => commitCfg((p) => ({ ...p, paperOnlyBelowTopRod: e.target.checked }), false)}
                  />
                  Papel/taqueado só abaixo da 1ª vareta (Bico aberto só na linha)
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, maxHeight: 190, overflowY: 'auto' }}>
                  {PIPA_TAQUEADO_PRESET_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="gomo-wiz-btn"
                      style={{ padding: '4px 8px', fontSize: '0.73rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      onClick={() =>
                        commitCfg((p) => ({
                          ...p,
                          taqueado: buildStarterTaqueadoPreset(item.id, p.taqueado.cols, p.taqueado.rows),
                        }))
                      }
                    >
                      <span style={{ display: 'inline-flex', gap: 2 }}>
                        {item.palette.map((c, i) => (
                          <span key={i} style={{ width: 8, height: 8, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.4)' }} />
                        ))}
                      </span>
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Imagem do Dispositivo ou URL + Vetorizacao (Colorido ou Linear / So Risco) */}
                <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.92)', border: '1px solid rgba(56, 189, 248, 0.4)', display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#7dd3fc', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <ImageIcon size={15} /> Importar Imagem (Dispositivo ou URL) &amp; Vetorização
                  </div>
                  <p style={{ margin: 0, fontSize: '0.73rem', color: '#94a3b8' }}>
                    Envie uma imagem do seu <strong>celular/computador</strong> ou cole uma <strong>URL</strong> para encaixar dentro da pipa (da 1ª vareta p/ baixo) em <strong>Colorido Vetorizado</strong>, <strong>Linear (Só Risco)</strong> ou <strong>Taqueado</strong>.
                  </p>

                  <input
                    ref={pipaImageFileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      void handleLoadImageFromFile(f);
                    }}
                  />
                  <button
                    type="button"
                    data-testid="pipa-upload-image-file"
                    disabled={imgLoading}
                    onClick={() => pipaImageFileInputRef.current?.click()}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(52, 211, 153, 0.55)',
                      background: 'rgba(16, 185, 129, 0.16)',
                      color: '#a7f3d0',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: imgLoading ? 'wait' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                    }}
                  >
                    {imgLoading ? <Loader2 size={14} className="mold-import-spinner" /> : <Upload size={14} />}
                    {cfg.artworkOverlay?.sourceUrl?.startsWith('arquivo:')
                      ? 'Trocar imagem do dispositivo / PC'
                      : 'Importar imagem do dispositivo / PC'}
                  </button>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <input
                      type="url"
                      data-testid="pipa-image-url-input"
                      placeholder="Ou cole o link: https://... (PNG/JPG)"
                      value={imgUrlInput}
                      onChange={(e) => setImgUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleLoadImageFromUrl();
                        }
                      }}
                      style={{ flex: '1 1 200px', minWidth: 0, padding: '7px 9px', borderRadius: 7, border: '1px solid #334155', background: '#020617', color: '#f8fafc', fontSize: '0.78rem' }}
                    />
                    <button
                      type="button"
                      data-testid="pipa-load-image-url"
                      className="gomo-wiz-btn primary"
                      disabled={imgLoading}
                      onClick={() => void handleLoadImageFromUrl()}
                      style={{ padding: '7px 11px', fontSize: '0.76rem' }}
                    >
                      {imgLoading ? <Loader2 size={13} className="mold-import-spinner" /> : <ImageIcon size={13} />}
                      {imgLoading ? 'Processando...' : 'Carregar URL'}
                    </button>
                  </div>
                  {imgError ? (
                    <div style={{ padding: '6px 9px', borderRadius: 7, background: 'rgba(239, 68, 68, 0.16)', color: '#fca5a5', fontSize: '0.74rem' }}>
                      {imgError}
                    </div>
                  ) : null}

                  {cfg.artworkOverlay ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4, borderTop: '1px solid #1e293b' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 5 }}>
                        {(
                          [
                            ['vector_color', 'Colorido Vetor', 'pipa-img-mode-color'],
                            ['vector_linear', 'Linear (Só Risco)', 'pipa-img-mode-linear'],
                            ['original', 'Original', 'pipa-img-mode-original'],
                          ] as const
                        ).map(([modeId, modeLabel, tid]) => (
                          <button
                            key={modeId}
                            type="button"
                            data-testid={tid}
                            disabled={imgLoading}
                            onClick={() => {
                              if (!cfg.artworkOverlay) return;
                              void applyVectorizeToOverlay({ ...cfg.artworkOverlay, styleMode: modeId });
                            }}
                            style={{
                              padding: '5px 6px',
                              borderRadius: 6,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: cfg.artworkOverlay?.styleMode === modeId ? '1px solid #38bdf8' : '1px solid #334155',
                              background: cfg.artworkOverlay?.styleMode === modeId ? '#0c4a6e' : '#020617',
                              color: cfg.artworkOverlay?.styleMode === modeId ? '#e0f2fe' : '#cbd5e1',
                            }}
                          >
                            {modeLabel}
                          </button>
                        ))}
                      </div>

                      {cfg.artworkOverlay.styleMode !== 'original' ? (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: '0.73rem', color: '#cbd5e1' }}>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <span>Qtd. Cores ({cfg.artworkOverlay.colorCount})</span>
                            <input
                              type="range"
                              min={2}
                              max={12}
                              step={1}
                              value={cfg.artworkOverlay.colorCount}
                              onChange={(e) => {
                                if (!cfg.artworkOverlay) return;
                                void applyVectorizeToOverlay({ ...cfg.artworkOverlay, colorCount: Number(e.target.value) });
                              }}
                            />
                          </label>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <span>Espessura Linha ({cfg.artworkOverlay.outlineWidth}px)</span>
                            <input
                              type="range"
                              min={1}
                              max={5}
                              step={1}
                              value={cfg.artworkOverlay.outlineWidth}
                              onChange={(e) => {
                                if (!cfg.artworkOverlay) return;
                                void applyVectorizeToOverlay({ ...cfg.artworkOverlay, outlineWidth: Number(e.target.value) });
                              }}
                            />
                          </label>
                          {cfg.artworkOverlay.styleMode === 'vector_color' ? (
                            <label style={{ gridColumn: '1 / -1', display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={cfg.artworkOverlay.showContours}
                                onChange={(e) => {
                                  if (!cfg.artworkOverlay) return;
                                  void applyVectorizeToOverlay({ ...cfg.artworkOverlay, showContours: e.target.checked });
                                }}
                              />
                              Traçar contorno preto nos blocos de cor
                            </label>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Posicionamento e Ajuste exato dentro da Pipa */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: '0.72rem', color: '#94a3b8' }}>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>Tamanho ({Math.round(cfg.artworkOverlay.scale * 100)}%)</span>
                          <input
                            type="range"
                            min={0.25}
                            max={2.5}
                            step={0.05}
                            value={cfg.artworkOverlay.scale}
                            onChange={(e) =>
                              commitCfg((p) =>
                                p.artworkOverlay ? { ...p, artworkOverlay: { ...p.artworkOverlay, scale: Number(e.target.value) } } : p,
                                false
                              )
                            }
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>Girar ({cfg.artworkOverlay.rotationDeg}°)</span>
                          <input
                            type="range"
                            min={-180}
                            max={180}
                            step={5}
                            value={cfg.artworkOverlay.rotationDeg}
                            onChange={(e) =>
                              commitCfg((p) =>
                                p.artworkOverlay ? { ...p, artworkOverlay: { ...p.artworkOverlay, rotationDeg: Number(e.target.value) } } : p,
                                false
                              )
                            }
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>Horizontal X ({Math.round(cfg.artworkOverlay.offsetX * 100)}%)</span>
                          <input
                            type="range"
                            min={-0.6}
                            max={0.6}
                            step={0.02}
                            value={cfg.artworkOverlay.offsetX}
                            onChange={(e) =>
                              commitCfg((p) =>
                                p.artworkOverlay ? { ...p, artworkOverlay: { ...p.artworkOverlay, offsetX: Number(e.target.value) } } : p,
                                false
                              )
                            }
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>Vertical Y ({Math.round(cfg.artworkOverlay.offsetY * 100)}%)</span>
                          <input
                            type="range"
                            min={-0.6}
                            max={0.6}
                            step={0.02}
                            value={cfg.artworkOverlay.offsetY}
                            onChange={(e) =>
                              commitCfg((p) =>
                                p.artworkOverlay ? { ...p, artworkOverlay: { ...p.artworkOverlay, offsetY: Number(e.target.value) } } : p,
                                false
                              )
                            }
                          />
                        </label>
                      </div>

                      {cfg.artworkOverlay.palette.length > 0 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                          <span style={{ fontSize: '0.68rem', color: '#94a3b8' }}>Cores vetorizadas:</span>
                          {cfg.artworkOverlay.palette.map((hex, i) => (
                            <span key={`${hex}_${i}`} title={hex} style={{ width: 14, height: 14, borderRadius: 3, background: hex, border: '1px solid #475569' }} />
                          ))}
                        </div>
                      ) : null}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        <button
                          type="button"
                          className="gomo-wiz-btn"
                          style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                          onClick={() =>
                            commitCfg((p) =>
                              p.artworkOverlay
                                ? { ...p, artworkOverlay: { ...p.artworkOverlay, scale: 1, offsetX: 0, offsetY: 0, rotationDeg: 0 } }
                                : p
                            )
                          }
                        >
                          Centralizar 100%
                        </button>
                        <button
                          type="button"
                          data-testid="pipa-img-to-taqueado"
                          className="gomo-wiz-btn"
                          style={{ padding: '4px 8px', fontSize: '0.72rem', color: '#fdba74' }}
                          onClick={async () => {
                            if (!cfg.artworkOverlay) return;
                            const taq = await samplePipaOverlayToTaqueado(cfg.artworkOverlay, cfg);
                            if (taq) {
                              setGeoMoveImage(false);
                              commitCfg((p) => ({ ...p, artMode: 'taqueado', taqueado: taq }));
                            }
                          }}
                        >
                          <Grid3x3 size={12} /> Converter p/ Taqueado
                        </button>
                        <button
                          type="button"
                          data-testid="pipa-remove-image-url"
                          className="gomo-wiz-btn"
                          style={{ padding: '4px 8px', fontSize: '0.72rem', color: '#fca5a5' }}
                          onClick={() => {
                            setGeoMoveImage(false);
                            commitCfg((p) => ({ ...p, artworkOverlay: null }));
                          }}
                        >
                          <Trash2 size={12} /> Remover Imagem
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#38bdf8' }}>
                    Desenhos Geométricos Coloridos Prontos (1 clique)
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, maxHeight: 150, overflowY: 'auto' }}>
                    {PIPA_COLORED_GEO_ITEMS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="gomo-wiz-btn"
                        style={{ padding: '4px 8px', fontSize: '0.73rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                        onClick={() => {
                          const built = buildColoredGeoPreset(item.id);
                          commitCfg((p) => ({
                            ...p,
                            baseColor: built.baseColor,
                            strokes: built.strokes,
                            fills: built.fills,
                          }));
                        }}
                      >
                        <span style={{ display: 'inline-flex', gap: 2 }}>
                          {item.palette.map((c, i) => (
                            <span key={i} style={{ width: 8, height: 8, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.4)' }} />
                          ))}
                        </span>
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#7dd3fc' }}>
                    Cortes Geométricos Só Risco (Adicionar Linhas)
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, maxHeight: 130, overflowY: 'auto' }}>
                    {PIPA_GEOMETRIC_PRESET_ITEMS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="gomo-wiz-btn"
                        style={{ padding: '4px 8px', fontSize: '0.73rem' }}
                        onClick={() =>
                          commitCfg((p) => ({
                            ...p,
                            strokes: [...p.strokes, ...buildPipaGeometricPresetStrokes(item.id, activeColor, p.strokeWidth)],
                          }))
                        }
                      >
                        {item.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="gomo-wiz-btn"
                      style={{ padding: '4px 9px', fontSize: '0.74rem', color: '#fca5a5' }}
                      onClick={() => commitCfg((p) => ({ ...p, strokes: [], fills: [] }))}
                    >
                      Limpar Cortes
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Resumo Total + Exibicao */}
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', fontWeight: 700, color: '#93c5fd' }}>
                <span>{cfg.artMode === 'taqueado' ? 'Contagem de Taquinhos' : 'Cores no Corte Geométrico'}</span>
                <span style={{ color: '#facc15' }}>
                  {cfg.artMode === 'taqueado' ? `Total: ${colorSummary.totalCount} tacos` : `Área: ${Math.round(geom.areaCm2)} cm²`}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {colorSummary.items.map((item) => (
                  <span key={item.color} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', background: '#020617', padding: '3px 7px', borderRadius: 6, border: '1px solid #334155', color: '#e2e8f0' }}>
                    <span style={{ width: 9, height: 9, borderRadius: 2, background: item.color }} />
                    {cfg.artMode === 'taqueado' ? `${item.count} (${item.pct}%)` : `${item.pct}%`}
                  </span>
                ))}
              </div>
              <label style={{ fontSize: '0.76rem', color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={cfg.showRodsInPreview}
                  onChange={(e) => commitCfg((p) => ({ ...p, showRodsInPreview: e.target.checked }), false)}
                />
                Mostrar varetas na prévia da montagem
              </label>

              <button
                type="button"
                data-testid="pipa-next-to-projeto"
                className="mold-save-button"
                style={{ width: '100%', background: '#16a34a', marginTop: 4 }}
                onClick={() => setStep('projeto')}
              >
                <CheckCircle2 size={16} /> Finalizar e Gerar Projeto &amp; Molde 1:1 →
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* PASSO 3: PROJETO COMPLETO, FICHA TECNICA & MOLDE ESCALA REAL 1:1 */}
      {step === 'projeto' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16, alignItems: 'start' }}>
          {/* Esquerda: Imagem final da Pipa */}
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ color: '#f8fafc', fontSize: '0.95rem' }}>Como a Pipa Vai Ficar — {nome}</strong>
              <label style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <input
                  type="checkbox"
                  checked={cfg.showRabiolaPreview}
                  onChange={(e) => commitCfg((p) => ({ ...p, showRabiolaPreview: e.target.checked }), false)}
                />
                Exibir rabiola
              </label>
            </div>
            <canvas
              ref={finalCanvasRef}
              width={540}
              height={620}
              style={{ width: '100%', maxWidth: 460, aspectRatio: '540 / 620', borderRadius: 10, border: '1px solid #334155', background: '#0b1220' }}
            />
          </div>

          {/* Direita: Ficha Tecnica Completa + PDFs + Salvar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ color: '#7dd3fc', fontSize: '0.94rem' }}>
                Todas as Informações da Pipa (Armação &amp; Corte)
              </strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8, fontSize: '0.78rem' }}>
                <div style={{ background: '#0b1220', padding: '7px 9px', borderRadius: 7 }}>
                  <div style={{ color: '#94a3b8', fontSize: '0.68rem' }}>CENTRAL</div>
                  <strong style={{ color: '#f8fafc' }}>{cfg.centralRod.lengthCm} cm ({cfg.centralRod.material.toUpperCase()} {cfg.centralRod.thicknessMm}mm)</strong>
                </div>
                <div style={{ background: '#0b1220', padding: '7px 9px', borderRadius: 7 }}>
                  <div style={{ color: '#94a3b8', fontSize: '0.68rem' }}>ENVERGA SUP.</div>
                  <strong style={{ color: '#f8fafc' }}>{cfg.topRod.lengthCm} cm · Aberta {cfg.topSpanCm} cm ({cfg.topRod.material.toUpperCase()} {cfg.topRod.thicknessMm}mm)</strong>
                </div>
                {cfg.modelType === 'pipa' && (
                  <div style={{ background: '#0b1220', padding: '7px 9px', borderRadius: 7 }}>
                    <div style={{ color: '#94a3b8', fontSize: '0.68rem' }}>ENVERGA INF.</div>
                    <strong style={{ color: '#f8fafc' }}>{cfg.bottomRod.lengthCm} cm · Aberta {cfg.bottomSpanCm} cm ({cfg.bottomRod.material.toUpperCase()} {cfg.bottomRod.thicknessMm}mm)</strong>
                  </div>
                )}
                <div style={{ background: '#0b1220', padding: '7px 9px', borderRadius: 7 }}>
                  <div style={{ color: '#94a3b8', fontSize: '0.68rem' }}>BICO / CAIXA / BAIXO</div>
                  <strong style={{ color: '#f8fafc' }}>
                    {geom.bicoCm.toFixed(1)} / {cfg.modelType === 'pipa' ? `${geom.caixaCm.toFixed(1)} / ` : ''}{geom.rabetaCm.toFixed(1)} cm
                  </strong>
                </div>
                <div style={{ background: '#0b1220', padding: '7px 9px', borderRadius: 7 }}>
                  <div style={{ color: '#94a3b8', fontSize: '0.68rem' }}>BAINHA &amp; ESTIRANTE</div>
                  <strong style={{ color: '#facc15' }}>Bainha {cfg.bainhaCm} cm · Cabresto ~{geom.estiranteAlturaCm} cm</strong>
                </div>
                <div style={{ background: '#0b1220', padding: '7px 9px', borderRadius: 7 }}>
                  <div style={{ color: '#94a3b8', fontSize: '0.68rem' }}>CONSUMO ESTIMADO</div>
                  <strong style={{ color: '#34d399' }}>
                    {cfg.artMode === 'taqueado' ? `${colorSummary.totalCount} taquinhos` : `${Math.round(geom.areaCm2)} cm²`} · {colorSummary.items.reduce((s, e) => s + e.sheets50x50, 0)} fl (50×50)
                  </strong>
                </div>
              </div>
            </div>

            {/* Baixar Projeto Completo */}
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(56, 189, 248, 0.35)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ color: '#7dd3fc', fontSize: '0.9rem' }}>
                1. Baixar Projeto Completo (Imagem da Pipa + Armação + Cores)
              </strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {(['a4', 'a3'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setSheetFmt(fmt)}
                    style={{
                      padding: 7,
                      borderRadius: 7,
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: sheetFmt === fmt ? '1px solid #38bdf8' : '1px solid #334155',
                      background: sheetFmt === fmt ? '#0c4a6e' : '#020617',
                      color: sheetFmt === fmt ? '#e0f2fe' : '#cbd5e1',
                    }}
                  >
                    Folha {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="pipa-download-projeto-pdf"
                className="mold-save-button"
                style={{ background: '#0284c7' }}
                onClick={async () => {
                  if (cfg.artworkOverlay) {
                    await ensurePipaOverlayImageLoaded(cfg.artworkOverlay.displayDataUrl || cfg.artworkOverlay.originalDataUrl);
                  }
                  const blob = buildPipaProjetoSheetPdf(cfg, nome, sheetFmt);
                  downloadBlob(blob, `projeto-pipa-${sheetFmt}-${slugifyFilename(nome)}.pdf`, 'pipa');
                }}
              >
                <Download size={15} /> Baixar Projeto da Pipa (PDF {sheetFmt.toUpperCase()})
              </button>
            </div>

            {/* Baixar Molde 1:1 c/ corte taqueado ou geometrico */}
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(34, 197, 94, 0.35)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ color: '#86efac', fontSize: '0.9rem' }}>
                2. Baixar Molde do Papel em Escala Real 1:1 c/ Bainha
              </strong>
              <p style={{ margin: 0, fontSize: '0.76rem', color: '#94a3b8' }}>
                Sai no formato exato do papel já com bainha externa ({cfg.bainhaCm} cm) e bainha de um taco para o outro ({(cfg.tacoSeamCm ?? 0.5) < 1 && (cfg.tacoSeamCm ?? 0.5) > 0 ? `${Math.round((cfg.tacoSeamCm ?? 0.5) * 10)} mm` : `${cfg.tacoSeamCm ?? 0.5} cm`}).
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.7rem' }}>Bainha externa (cm)</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step={0.1}
                    value={cfg.bainhaCm}
                    onChange={(e) => commitCfg((p) => ({ ...p, bainhaCm: Math.max(0, Number(e.target.value) || 0) }), false)}
                  />
                </label>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span style={{ fontSize: '0.7rem' }}>Bainha entre tacos (cm)</span>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    step={0.1}
                    value={cfg.tacoSeamCm ?? 0.5}
                    onChange={(e) => commitCfg((p) => ({ ...p, tacoSeamCm: Math.max(0, Number(e.target.value) || 0) }), false)}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', fontSize: '0.7rem', color: '#94a3b8' }}>
                <span>Taco p/ taco:</span>
                {[
                  { v: 0, label: '0' },
                  { v: 0.3, label: '3 mm' },
                  { v: 0.5, label: '5 mm' },
                  { v: 0.6, label: '6 mm' },
                  { v: 1, label: '1 cm' },
                  { v: 6, label: '6 cm' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`gomo-wiz-btn ${(cfg.tacoSeamCm ?? 0.5) === opt.v ? 'primary' : ''}`}
                    style={{ padding: '2px 7px', fontSize: '0.7rem' }}
                    onClick={() => commitCfg((p) => ({ ...p, tacoSeamCm: opt.v }), false)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                {(
                  [
                    ['whole', 'Inteiro 1:1 (Plotter)'],
                    ['a4', 'Fatiado em A4'],
                    ['a3', 'Fatiado em A3'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMoldeMode(m)}
                    style={{
                      padding: 6,
                      borderRadius: 7,
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: moldeMode === m ? '1px solid #22c55e' : '1px solid #334155',
                      background: moldeMode === m ? '#14532d' : '#020617',
                      color: moldeMode === m ? '#dcfce7' : '#cbd5e1',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="pipa-download-molde-1-1"
                className="mold-save-button"
                style={{ background: '#16a34a' }}
                onClick={async () => {
                  if (cfg.artworkOverlay) {
                    await ensurePipaOverlayImageLoaded(cfg.artworkOverlay.displayDataUrl || cfg.artworkOverlay.originalDataUrl);
                  }
                  const blob = buildPipaMolde1to1Pdf(cfg, nome, moldeMode);
                  downloadBlob(blob, `molde-pipa-1-1-${moldeMode}-${slugifyFilename(nome)}.pdf`, 'pipa');
                }}
              >
                <Printer size={15} /> Baixar Molde do Papel 1:1 (PDF)
              </button>
            </div>

            {/* Baixar Molde da Forma de Pipa 1:1 (Gabarito p/ Madeira/MDF) */}
            <div style={{ padding: 14, borderRadius: 12, background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(245, 158, 11, 0.4)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ color: '#fcd34d', fontSize: '0.9rem' }}>
                3. Baixar Molde da Forma de Pipa 1:1 (Gabarito p/ Madeira / MDF)
              </strong>
              <p style={{ margin: 0, fontSize: '0.76rem', color: '#cbd5e1' }}>
                Gabarito em tamanho real 1:1 com canaletas das varetas ({cfg.centralRod.thicknessMm} mm / {cfg.topRod.thicknessMm} mm{cfg.modelType === 'pipa' ? ` / ${cfg.bottomRod.thicknessMm} mm` : ''}), curva da enverga, pontos exatos de preguinhos/batentes (⊕) e espaçamento de Bico ({geom.bicoCm.toFixed(1)} cm){cfg.modelType === 'pipa' ? ` / Caixa (${geom.caixaCm.toFixed(1)} cm) / Baixo (${geom.rabetaCm.toFixed(1)} cm)` : ` / Inferior (${geom.rabetaCm.toFixed(1)} cm)`} no formato{' '}
                <strong>{moldeMode === 'whole' ? 'Inteiro 1:1' : moldeMode.toUpperCase()}</strong>.
              </p>
              <button
                type="button"
                data-testid="pipa-download-forma-1-1"
                className="mold-save-button"
                style={{ background: '#d97706', color: '#ffffff' }}
                onClick={() => {
                  const blob = buildPipaForma1to1Pdf(cfg, nome, moldeMode);
                  downloadBlob(blob, `forma-pipa-1-1-${moldeMode}-${slugifyFilename(nome)}.pdf`, 'pipa');
                }}
              >
                <Ruler size={15} /> Baixar Molde da Forma 1:1 ({moldeMode === 'whole' ? 'Plotter' : moldeMode.toUpperCase()})
              </button>
            </div>

            {/* Salvar + PNG */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="gomo-wiz-btn primary" disabled={saving} onClick={() => void handleSave()}>
                {saving ? <Loader2 size={15} className="mold-import-spinner" /> : <Save size={15} />}
                {projectId ? 'Atualizar Pipa Salva' : 'Salvar Pipa na Conta'}
              </button>
              <button
                type="button"
                className="gomo-wiz-btn"
                onClick={() => finalCanvasRef.current && downloadCanvasAsPng(finalCanvasRef.current, `${slugifyFilename(nome)}.png`, 'pipa')}
              >
                <Download size={14} /> Baixar Imagem PNG
              </button>
            </div>
            {feedback && (
              <div style={{ padding: '7px 10px', borderRadius: 8, background: 'rgba(16, 185, 129, 0.18)', color: '#6ee7b7', fontSize: '0.8rem' }}>
                {feedback}
              </div>
            )}
            {errorMsg && (
              <div style={{ padding: '7px 10px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.18)', color: '#fca5a5', fontSize: '0.8rem' }}>
                {errorMsg}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* MODELOS SALVOS DE PIPAS */}
      {step === 'salvos' ? (
        <div style={{ padding: 16, borderRadius: 12, background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong style={{ color: '#f8fafc', fontSize: '1rem' }}>Pipas, Raias e Peixinhos Salvos</strong>
            <button type="button" className="gomo-wiz-btn primary" onClick={() => setStep('armacao')}>
              + Nova Pipa / Raia
            </button>
          </div>
          {loadingSaved ? (
            <p style={{ color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={16} className="mold-import-spinner" /> Carregando...
            </p>
          ) : savedProjects.length === 0 ? (
            <p style={{ color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 6 }}>
              <HelpCircle size={15} /> Nenhuma pipa salva ainda. Monte sua armação, personalize e clique em <strong>Salvar Pipa na Conta</strong>.
            </p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
              {savedProjects.map((proj) => (
                <div key={proj.id} style={{ padding: 12, borderRadius: 10, background: '#0b1220', border: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ color: '#f8fafc', fontSize: '0.92rem' }}>{proj.nome}</strong>
                    <span style={{ fontSize: '0.7rem', padding: '2px 7px', borderRadius: 99, background: 'rgba(56, 189, 248, 0.16)', color: '#38bdf8', fontWeight: 700 }}>
                      {proj.state?.pipaConfig?.modelType?.toUpperCase() || 'PIPA'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                    {proj.altura_cm} × {proj.largura_cm} cm · {proj.state?.pipaConfig?.artMode === 'taqueado' ? 'Taqueado' : 'Geométrico'}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="gomo-wiz-btn primary" style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => openSavedPipa(proj)}>
                      Abrir
                    </button>
                    {proj.state?.pipaConfig && (
                      <button
                        type="button"
                        className="gomo-wiz-btn"
                        style={{ padding: '5px 10px', fontSize: '0.75rem' }}
                        onClick={() => downloadBlob(buildPipaMolde1to1Pdf(proj.state.pipaConfig!, proj.nome, 'whole'), `molde-${slugifyFilename(proj.nome)}.pdf`, 'pipa')}
                      >
                        <Download size={13} /> Molde 1:1
                      </button>
                    )}
                    <button type="button" className="gomo-wiz-btn" style={{ padding: '5px 8px', fontSize: '0.75rem', color: '#fca5a5' }} onClick={() => void handleDeleteSaved(proj)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
