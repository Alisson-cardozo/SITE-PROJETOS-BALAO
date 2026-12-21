import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Cookie,
  CupSoda,
  Download,
  FileImage,
  FolderOpen,
  Grid3x3,
  Layers,
  Paintbrush,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Save,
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
  createDefaultBiscoitoConfig,
  createInitialGaiolaPratoState,
  getBiscoitoLateralBandBounds,
  getCestoPointTipRatio,
  remapBiscoitoBandStrokesAndFills,
} from '../lib/gaiolaPratoEngine';
import { downloadBlob, downloadCanvasAsPng, slugifyFilename } from '../lib/pdfExport';
import { numericFieldProps } from '../lib/numericInput';
import { preloadStateSurfaceOverlays, sanitizeSurfaceOverlaysForSave } from '../lib/surfaceUrlOverlay';
import type { BiscoitoCestoConfig, BiscoitoLateralModelType, GaiolaPratoProject, GaiolaPratoState } from '../types';

interface BiscoitoGolfierWorkspaceProps {
  onUseIn3D?: (project: GaiolaPratoProject) => void;
}

type BiscoitoStudioTab = 'new' | 'editor' | 'molds' | 'saved';
type EditorSideTab = 'config' | 'save';

const CESTO_SIDES_OPTIONS = [4, 5, 6, 8, 10, 12];

export function BiscoitoGolfierWorkspace({ onUseIn3D }: BiscoitoGolfierWorkspaceProps) {
  const { token } = useAuth();

  const [topTab, setTopTab] = useState<BiscoitoStudioTab>('new');
  const [editorSideTab, setEditorSideTab] = useState<EditorSideTab>('config');
  const [previewMode, setPreviewMode] = useState<BiscoitoPreviewMode>('full');
  const [drawSurface, setDrawSurface] = useState<SquareDrawSurface>('gaiola_side');

  const [nome, setNome] = useState('Biscoito de Golfier');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [savedModels, setSavedModels] = useState<GaiolaPratoProject[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [modoBoca, setModoBoca] = useState<'arco' | 'diametro'>('arco');
  const [arcoBocaCm, setArcoBocaCm] = useState<number>(40);
  const [diametroBocaDirectCm, setDiametroBocaDirectCm] = useState<number>(25.5);

  const [diametroBiscoitoCm, setDiametroBiscoitoCm] = useState<number>(60);
  const [alturaBiscoitoCm, setAlturaBiscoitoCm] = useState<number>(15);

  const [tacoCm, setTacoCm] = useState<number>(5);
  const [bainhaCm, setBainhaCm] = useState<number>(1);
  const [tacoSeamCm, setTacoSeamCm] = useState<number>(0.5);
  const [sheetFormat, setSheetFormat] = useState<'a4' | 'a3'>('a4');

  const [designState, setDesignState] = useState<GaiolaPratoState>(() =>
    createInitialGaiolaPratoState('biscoito')
  );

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
  const perimetroBiscoito = Math.PI * diametroBiscoitoEffective;

  const bCfg = designState.biscoitoConfig ?? createDefaultBiscoitoConfig();
  const biscoitoVisible = bCfg.biscoitoVisible !== false;
  const biscoitoShape = bCfg.biscoitoShape ?? 'round';
  const biscoitoSides = Math.max(4, Math.min(24, bCfg.biscoitoSides ?? 8));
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
          cestoShape: 'custom',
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

    // 1. Parte 1: Tampo Superior
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.15)';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(c1x, c1y, rExt, 0, Math.PI * 2, false);
    ctx.arc(c1x, c1y, rInt, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.arc(c1x, c1y, rExt, 0, Math.PI * 2, false);
    ctx.arc(c1x, c1y, rInt, 0, Math.PI * 2, true);
    ctx.clip();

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
    ctx.arc(c2x, c2y, rExt, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.arc(c2x, c2y, rExt, 0, Math.PI * 2);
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

    // 4. Parte 4: Planificacao do Cesto (Trapezio liso ou Pontas Agudas)
    if (cestoEnabled) {
      const topPerim = Math.PI * cestoTopEffective;
      const botPerim = Math.PI * cestoBottomEffective;
      const cestoScale = Math.min(1.6, (width - 160) / Math.max(20, topPerim));
      const topW = Math.max(90, topPerim * cestoScale);
      const botW = Math.max(55, botPerim * cestoScale);
      const cestoH = Math.max(46, Math.min(76, cestoAlturaEffective * 1.4));
      const cestoY = rectY + rectH + 74;
      const cxMid = width / 2;
      const reps = Math.max(2, bCfg.cestoRepeats || 8);
      const tipRatio = getCestoPointTipRatio(bCfg);
      const tipPx = cestoShape === 'pointed' ? cestoH * tipRatio : 0;

      ctx.save();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      if (cestoShape === 'pointed') {
        ctx.moveTo(cxMid - topW / 2, cestoY + tipPx);
        for (let i = 0; i < reps; i += 1) {
          const peakX = cxMid - topW / 2 + ((i + 0.5) / reps) * topW;
          const endX = cxMid - topW / 2 + ((i + 1) / reps) * topW;
          ctx.lineTo(peakX, cestoY);
          ctx.lineTo(endX, cestoY + tipPx);
        }
      } else {
        ctx.moveTo(cxMid - topW / 2, cestoY);
        ctx.lineTo(cxMid + topW / 2, cestoY);
      }
      ctx.lineTo(cxMid + botW / 2, cestoY + cestoH);
      ctx.lineTo(cxMid - botW / 2, cestoY + cestoH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(251, 146, 60, 0.45)';
      ctx.lineWidth = 1;
      for (let i = 1; i < reps; i += 1) {
        const t = i / reps;
        const tx = cxMid - topW / 2 + topW * t;
        const bx = cxMid - botW / 2 + botW * t;
        ctx.beginPath();
        ctx.moveTo(tx, cestoY + tipPx);
        ctx.lineTo(bx, cestoY + cestoH);
        ctx.stroke();
      }

      ctx.fillStyle = '#fdba74';
      ctx.font = 'bold 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      // Fundo do Cesto ao lado da faixa (Quadrado/Poligonal ou Redondo conforme cestoShape)
      const cxStrip = width * 0.41;
      const fBotX = width * 0.85;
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

      const shapeTag =
        cestoShape === 'custom'
          ? `Formato do Desenho · ${reps} lados`
          : cestoShape === 'pointed'
            ? `Pontas Agudas · ${reps} gomos`
            : cestoShape === 'polygon'
              ? `Poligonal (${cestoSides} lados) · ${reps} gomos`
              : `Copo Cônico · ${reps} gomos`;
      ctx.fillText(`4. Cesto de Golfier (${shapeTag})`, cxStrip + 40, cestoY - 12);

      ctx.font = '12px Inter, sans-serif';
      ctx.fillText(
        `Boca Superior: Ø ${cestoTopEffective.toFixed(1)} cm (Perím. ${topPerim.toFixed(1)} cm) | Fundo: Ø ${cestoBottomEffective.toFixed(1)} cm | Alt: ${cestoAlturaEffective.toFixed(1)} cm`,
        cxMid,
        cestoY + cestoH + 18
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
      <div style={{ background: '#0f172a', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#7dd3fc' }}>
          1. Projeto p/ Folha Normal (Impressora Comum)
        </span>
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

      <div style={{ background: '#0f172a', border: '1px solid rgba(34, 197, 94, 0.3)', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#86efac' }}>
          2. Tamanho Real 1:1 &amp; Molde Taqueado Pronto
        </span>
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
          Baixar Molde Taqueado Pronto 1:1 c/ Bainha
        </button>
        <button
          type="button"
          data-testid="biscoito-download-real-pdf"
          className="mold-save-button"
          style={{ background: '#2563eb' }}
          onClick={() => void handlePlotarMolde()}
        >
          <Printer size={15} />
          Baixar Plotter Completo 1:1 c/ Bainha (PDF)
        </button>
      </div>

      <button type="button" className="mold-secondary-button" onClick={() => void handleDownloadPdf()}>
        <Download size={15} /> Baixar PDF com Relatório Técnico
      </button>
    </div>
  );

  const topTabBtnStyle = (active: boolean) => ({
    padding: '8px 14px',
    borderRadius: '8px',
    fontSize: '0.84rem',
    fontWeight: 700,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '7px',
    border: active ? '1px solid #38bdf8' : '1px solid #1e293b',
    background: active ? '#0284c7' : '#0f172a',
    color: active ? '#ffffff' : '#cbd5e1',
  });

  const renderCestoSettingsBlock = () => (
    <div style={{ background: '#0f172a', border: '1px solid rgba(251, 146, 60, 0.35)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fdba74', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <CupSoda size={14} /> Cesto de Golfier
        </span>
        <label style={{ fontSize: '0.75rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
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
          Incluir Cesto
        </label>
      </div>

      {cestoEnabled && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div>
            <span style={{ fontSize: '0.74rem', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>
              Formato do Cesto:
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '5px' }}>
              {(
                [
                  ['custom', 'Formato do Desenho'],
                  ['round', 'Redondo'],
                  ['polygon', 'Poligonal'],
                  ['pointed', 'Pontas Agudas'],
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
                    padding: '6px 4px',
                    borderRadius: '7px',
                    fontSize: '0.73rem',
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
            <div style={{ background: 'rgba(56, 189, 248, 0.08)', border: '1px solid rgba(56, 189, 248, 0.25)', borderRadius: '8px', padding: '8px', fontSize: '0.72rem', color: '#bae6fd', lineHeight: 1.4 }}>
              Desenhe o formato desejado (seta, escudo, estrela...) e pinte dentro: tudo fora do desenho é recortado no 3D e repetido no número de lados abaixo.
            </div>
          )}

          {cestoShape !== 'round' && (
            <div style={{ display: 'grid', gridTemplateColumns: cestoShape === 'pointed' ? '1fr 1fr' : '1fr', gap: '8px' }}>
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>
                  {cestoShape === 'custom'
                    ? 'Lados / Repetições do desenho'
                    : cestoShape === 'pointed'
                      ? 'Qtd. de Pontas Agudas'
                      : 'Lados do Cesto'}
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
                  <span>Altura da Ponta (cm)</span>
                  <input type="number" min={2} max={30} step={0.5} {...cfgNumField('cestoPontaCm', 2, 30)} />
                </label>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Ø Boca Sup. (cm)</span>
              <input type="number" min={8} step={0.5} {...cfgNumField('cestoTopDiametroCm', 8)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Ø Base Inf. (cm)</span>
              <input type="number" min={5} step={0.5} {...cfgNumField('cestoBottomDiametroCm', 5)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Altura Cesto (cm)</span>
              <input type="number" min={8} step={0.5} {...cfgNumField('cestoAlturaCm', 8)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Distância (cm)</span>
              <input type="number" min={4} step={0.5} {...cfgNumField('cestoGapCm', 4)} />
            </label>
            {cestoShape !== 'custom' && (
              <label className="auth-field" style={{ marginTop: 0, gridColumn: '1 / -1' }}>
                <span>Repetições da arte em volta ({bCfg.cestoRepeats}×)</span>
                <input type="number" min={2} max={24} step={1} {...cfgNumField('cestoRepeats', 2, 24, true)} />
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const renderBiscoitoSettingsBlock = () => (
    <div style={{ background: '#0f172a', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#93c5fd', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Cookie size={14} /> Biscoito de Golfier
        </span>
        <label style={{ fontSize: '0.75rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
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
          Incluir Biscoito
        </label>
      </div>

      {biscoitoVisible && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: biscoitoShape === 'polygon' ? '1fr 1fr' : '1fr', gap: '8px' }}>
            <div>
              <span style={{ fontSize: '0.74rem', color: '#94a3b8', display: 'block', marginBottom: '5px' }}>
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
                <span>Lados</span>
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

          <div className="bandeira-sidebar-tabs" style={{ background: '#020617', marginBottom: 0 }}>
            <button type="button" className={modoBoca === 'arco' ? 'active' : ''} onClick={() => setModoBoca('arco')}>
              Por Arco da Boca
            </button>
            <button type="button" className={modoBoca === 'diametro' ? 'active' : ''} onClick={() => setModoBoca('diametro')}>
              Por Diâmetro Direto
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
            {modoBoca === 'arco' ? (
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>Arco Boca (cm)</span>
                <input type="number" min={1} step={0.5} {...numericFieldProps(arcoBocaCm, setArcoBocaCm, 1)} />
              </label>
            ) : (
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>Ø Boca (cm)</span>
                <input type="number" min={1} step={0.5} {...numericFieldProps(diametroBocaDirectCm, setDiametroBocaDirectCm, 1)} />
              </label>
            )}
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Ø Biscoito (cm)</span>
              <input type="number" min={1} step={0.5} {...numericFieldProps(diametroBiscoitoCm, setDiametroBiscoitoCm, 1)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Altura Lateral (cm)</span>
              <input type="number" min={1} step={0.5} {...numericFieldProps(alturaBiscoitoCm, setAlturaBiscoitoCm, 1)} />
            </label>
            <label className="auth-field" style={{ marginTop: 0 }}>
              <span>Repetições arte</span>
              <input type="number" min={2} max={24} step={1} {...cfgNumField('biscoitoRepeats', 2, 24, true)} />
            </label>
          </div>

          <div style={{ background: '#020617', border: '1px solid rgba(56, 189, 248, 0.25)', borderRadius: '8px', padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#7dd3fc' }}>
              Modelo 3D da Lateral do Biscoito (Saindo da borda):
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px' }}>
              {(
                [
                  ['reto', 'Faixa Reta'],
                  ['faixa_arte_3d', 'Faixa + Arte Saindo 3D'],
                  ['estrela_3d', 'Estrela 3D'],
                  ['coroa_3d', 'Coroa / Pontas 3D'],
                  ['arcos_3d', 'Arcos 3D'],
                  ['medalhao_3d', 'Medalhão / Escudo'],
                  ['chamas_3d', 'Chamas 3D'],
                  ['livre_recorte', 'Só Recorte Livre'],
                ] as Array<[BiscoitoLateralModelType, string]>
              ).map(([mId, mLabel]) => {
                const active = (bCfg.biscoitoLateralModel ?? 'reto') === mId;
                return (
                  <button
                    key={mId}
                    type="button"
                    data-testid={`biscoito-lateral-model-${mId}`}
                    onClick={() => updateBiscoitoCfg({ biscoitoLateralModel: mId })}
                    style={{
                      padding: '5px 6px',
                      borderRadius: '6px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: active ? '1px solid #38bdf8' : '1px solid #334155',
                      background: active ? 'rgba(56, 189, 248, 0.22)' : '#0f172a',
                      color: active ? '#e0f2fe' : '#cbd5e1',
                    }}
                  >
                    {mLabel}
                  </button>
                );
              })}
            </div>
            {(bCfg.biscoitoLateralModel ?? 'reto') !== 'reto' ? (
              <label style={{ fontSize: '0.7rem', color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span>Salto acima da faixa ({Math.round((bCfg.biscoitoProtrudeRatio ?? 0.65) * 100)}%)</span>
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
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
      {/* Cabecalho + Abas Principais Organizadas */}
      <div
        style={{
          background: '#0f172a',
          border: '1px solid #1e293b',
          borderRadius: '14px',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Cookie size={20} style={{ color: '#eab308' }} />
            Estúdio Biscoito &amp; Cesto de Golfier — Desenho, 3D ao Vivo e Molde 1:1
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>
            Escolha criar um Cesto, um Biscoito ou o Conjunto completo com prévia 3D ao vivo enquanto desenha.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" data-testid="biscoito-tab-new" style={topTabBtnStyle(topTab === 'new')} onClick={() => setTopTab('new')}>
            <Plus size={15} /> Novo Modelo
          </button>
          <button type="button" data-testid="biscoito-tab-editor" style={topTabBtnStyle(topTab === 'editor')} onClick={() => setTopTab('editor')}>
            <Paintbrush size={15} /> Editor &amp; 3D
          </button>
          <button type="button" data-testid="biscoito-tab-molds" style={topTabBtnStyle(topTab === 'molds')} onClick={() => setTopTab('molds')}>
            <Layers size={15} /> Moldes 2D &amp; PDF
          </button>
          <button type="button" data-testid="biscoito-tab-saved" style={topTabBtnStyle(topTab === 'saved')} onClick={() => setTopTab('saved')}>
            <FolderOpen size={15} /> Modelos Salvos ({savedModels.length})
          </button>
        </div>
      </div>

      {/* ABA 1: TELA INICIAL (+ NOVO MODELO) */}
      {topTab === 'new' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '14px' }}>
            <button
              type="button"
              data-testid="biscoito-start-cesto"
              onClick={() => startPresetCreation('cesto')}
              style={{
                textAlign: 'left',
                padding: '20px',
                borderRadius: '14px',
                border: '1px solid rgba(251, 146, 60, 0.45)',
                background: 'linear-gradient(145deg, #17120c, #0f172a)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#fdba74', fontSize: '1.05rem', fontWeight: 800 }}>
                <CupSoda size={24} /> Criar Cesto de Golfier
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#cbd5e1', lineHeight: 1.45 }}>
                Projete o Cesto em modo Redondo, Poligonal ou com Pontas Agudas. Veja somente o Cesto em 3D ao vivo enquanto risca com linhas sólidas ou pontilhadas.
              </p>
              <span style={{ marginTop: 'auto', fontSize: '0.78rem', fontWeight: 700, color: '#fb923c' }}>
                Abrir Editor do Cesto →
              </span>
            </button>

            <button
              type="button"
              data-testid="biscoito-start-biscoito"
              onClick={() => startPresetCreation('biscoito')}
              style={{
                textAlign: 'left',
                padding: '20px',
                borderRadius: '14px',
                border: '1px solid rgba(56, 189, 248, 0.45)',
                background: 'linear-gradient(145deg, #0c1724, #0f172a)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#7dd3fc', fontSize: '1.05rem', fontWeight: 800 }}>
                <Cookie size={24} /> Criar Biscoito de Golfier
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#cbd5e1', lineHeight: 1.45 }}>
                Desenhe o Tampo/Disco e a Faixa Lateral do Biscoito (Redondo ou Poligonal), calcule a grade quadriculada de tacos e gere o PDF 1:1 com bainha.
              </p>
              <span style={{ marginTop: 'auto', fontSize: '0.78rem', fontWeight: 700, color: '#38bdf8' }}>
                Abrir Editor do Biscoito →
              </span>
            </button>

            <button
              type="button"
              data-testid="biscoito-start-full"
              onClick={() => startPresetCreation('full')}
              style={{
                textAlign: 'left',
                padding: '20px',
                borderRadius: '14px',
                border: '1px solid rgba(34, 197, 94, 0.45)',
                background: 'linear-gradient(145deg, #0b1c15, #0f172a)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#86efac', fontSize: '1.05rem', fontWeight: 800 }}>
                <Layers size={24} /> Biscoito + Cesto Completo
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#cbd5e1', lineHeight: 1.45 }}>
                Monte Biscoito e Cesto juntos com prévia 3D acoplada por tirantes, personalize todas as artes e salve para aplicar diretamente no Balão 3D.
              </p>
              <span style={{ marginTop: 'auto', fontSize: '0.78rem', fontWeight: 700, color: '#4ade80' }}>
                Abrir Estúdio Completo →
              </span>
            </button>
          </div>

          <div
            style={{
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: '12px',
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <span style={{ fontSize: '0.82rem', color: '#94a3b8' }}>
              Projeto em andamento: <strong style={{ color: '#e2e8f0' }}>{nome}</strong>
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '7px 12px' }} onClick={() => setTopTab('editor')}>
                Continuar Editando
              </button>
              {savedModels.length > 0 && (
                <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '7px 12px' }} onClick={() => setTopTab('saved')}>
                  Ver {savedModels.length} Modelos Salvos
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: EDITOR & PREVIA 3D AO VIVO */}
      {topTab === 'editor' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'start', width: '100%' }}>
          {/* Esquerda: Seletor das pecas + Painel de desenho geometrico */}
          <div style={{ flex: '1 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
                background: '#0f172a',
                padding: '8px 10px',
                borderRadius: '10px',
                border: '1px solid #1e293b',
              }}
            >
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  data-testid="biscoito-surface-prato"
                  className={drawSurface === 'prato' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => handleSelectDrawSurface('prato')}
                  style={{ fontSize: '0.8rem', padding: '7px 12px' }}
                >
                  1. Biscoito (Tampo / Disco)
                </button>
                <button
                  type="button"
                  data-testid="biscoito-surface-side"
                  className={drawSurface === 'gaiola_side' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => handleSelectDrawSurface('gaiola_side')}
                  style={{ fontSize: '0.8rem', padding: '7px 12px' }}
                >
                  2. Lateral do Biscoito ({bCfg.biscoitoRepeats}×)
                </button>
                <button
                  type="button"
                  data-testid="biscoito-surface-cesto"
                  className={drawSurface === 'cesto_cup' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => handleSelectDrawSurface('cesto_cup')}
                  style={{ fontSize: '0.8rem', padding: '7px 12px' }}
                >
                  3. Cesto de Golfier ({bCfg.cestoRepeats}×)
                </button>
              </div>

              {/* Seletor do tipo de criacao da peca: Geometrico vs Taqueado */}
              <div style={{ display: 'flex', gap: '4px', background: '#020617', padding: '4px', borderRadius: '8px', border: '1px solid #334155' }}>
                <button
                  type="button"
                  data-testid="biscoito-artmode-geometric"
                  onClick={() => setActiveSurfaceArtMode('geometric')}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    border: activeArtMode === 'geometric' ? '1px solid #38bdf8' : '1px solid transparent',
                    background: activeArtMode === 'geometric' ? '#0c4a6e' : 'transparent',
                    color: activeArtMode === 'geometric' ? '#e0f2fe' : '#94a3b8',
                  }}
                >
                  <Paintbrush size={13} /> Geométrico
                </button>
                <button
                  type="button"
                  data-testid="biscoito-artmode-taqueado"
                  onClick={() => setActiveSurfaceArtMode('taqueado')}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    border: activeArtMode === 'taqueado' ? '1px solid #fb923c' : '1px solid transparent',
                    background: activeArtMode === 'taqueado' ? 'rgba(249, 115, 22, 0.25)' : 'transparent',
                    color: activeArtMode === 'taqueado' ? '#fed7aa' : '#94a3b8',
                  }}
                >
                  <Grid3x3 size={13} /> Taqueado (Tacos)
                </button>
              </div>
            </div>

            {activeArtMode === 'geometric' && drawSurface === 'gaiola_side' ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  flexWrap: 'wrap',
                  background: '#0f172a',
                  padding: '7px 10px',
                  borderRadius: '10px',
                  border: '1px solid rgba(56, 189, 248, 0.28)',
                }}
              >
                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#7dd3fc' }}>
                  Recorte 3D da Borda:
                </span>
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                  {(
                    [
                      ['reto', 'Faixa Reta'],
                      ['faixa_arte_3d', 'Arte Saindo p/ Fora 3D'],
                      ['estrela_3d', 'Estrela 3D'],
                      ['coroa_3d', 'Coroa 3D'],
                      ['arcos_3d', 'Arcos 3D'],
                      ['medalhao_3d', 'Medalhão 3D'],
                      ['chamas_3d', 'Chamas 3D'],
                      ['livre_recorte', 'Só Recorte PNG'],
                    ] as Array<[BiscoitoLateralModelType, string]>
                  ).map(([mId, mLabel]) => {
                    const active = (bCfg.biscoitoLateralModel ?? 'reto') === mId;
                    return (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => updateBiscoitoCfg({ biscoitoLateralModel: mId })}
                        style={{
                          padding: '4px 8px',
                          borderRadius: '6px',
                          fontSize: '0.71rem',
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
              </div>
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
                    ? `Projeto Taqueado — Tampo do Biscoito (${biscoitoShape === 'polygon' ? `${biscoitoSides} lados` : 'Redondo'})`
                    : drawSurface === 'gaiola_side'
                      ? 'Projeto Taqueado — Lateral do Biscoito'
                      : 'Projeto Taqueado — Cesto de Golfier'
                }
                subtitle="Escolha a quantidade de repetições, tacos por repetição, tamanho do taco e bainha, pinte e baixe o molde taqueado 1:1 pronto."
              />
            ) : (
              <SquareSurfaceDrawPanel
                surface={drawSurface}
                state={syncedDesignState}
                onChangeState={setDesignState}
                repeats={drawSurface === 'gaiola_side' ? bCfg.biscoitoRepeats : bCfg.cestoRepeats}
                title={
                  drawSurface === 'prato'
                    ? `Biscoito (Tampo / Disco · ${biscoitoShape === 'polygon' ? `${biscoitoSides} lados` : 'Redondo'})`
                    : drawSurface === 'gaiola_side'
                      ? 'Lateral do Biscoito (Faixa)'
                      : `Cesto de Golfier — ${cestoShape === 'custom' ? `Formato do Desenho (${bCfg.cestoRepeats} lados)` : cestoShape === 'pointed' ? `Pontas Agudas (${cestoSides} pontas)` : cestoShape === 'polygon' ? `Poligonal (${cestoSides} lados)` : 'Copo Redondo'}`
                }
                subtitle={
                  drawSurface === 'prato'
                    ? `Tampo Ø ${diametroBiscoitoEffective.toFixed(1)} cm com furo Ø ${diametroBocaEffective.toFixed(1)} cm (atualiza o 3D ao vivo).`
                    : drawSurface === 'gaiola_side'
                      ? `Cada módulo se repete ${bCfg.biscoitoRepeats}× em volta da Lateral do Biscoito.`
                      : cestoShape === 'custom'
                        ? `Somente o formato que você desenhar/pintar aparece no 3D (o quadriculado externo é recortado), repetido ${bCfg.cestoRepeats}× como ${bCfg.cestoRepeats} lados.`
                        : cestoShape === 'pointed'
                          ? `A linha tracejada azul no topo indica o corte das ${cestoSides} pontas agudas (${cestoPontaCm} cm). Use Sólido ou Pontilhado e acompanhe no 3D ao lado.`
                          : `Cada módulo se repete ${bCfg.cestoRepeats}× em volta do Cesto (Ø ${cestoTopEffective} → ${cestoBottomEffective} cm × ${cestoAlturaEffective} cm).`
                }
              />
            )}
          </div>

          {/* Direita: Previa 3D ao vivo no topo + Medidas/Formato & Salvar */}
          <div
            style={{
              width: '345px',
              maxWidth: '100%',
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              background: '#020617',
              border: '1px solid #1e293b',
              borderRadius: '14px',
              padding: '12px',
            }}
          >
            <BiscoitoCestoPreview3D
              state={syncedDesignState}
              focusMode={previewMode}
              onFocusModeChange={setPreviewMode}
              height={285}
            />

            <div className="bandeira-sidebar-tabs" style={{ background: '#0f172a', marginBottom: 0 }}>
              <button
                type="button"
                className={editorSideTab === 'config' ? 'active' : ''}
                onClick={() => setEditorSideTab('config')}
              >
                <RefreshCw size={13} /> Medidas &amp; Formato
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
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '470px', overflowY: 'auto', paddingRight: '2px' }}>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Nome do Projeto</span>
                  <input type="text" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Cesto Pontas Agudas" />
                </label>

                {drawSurface === 'cesto_cup' ? (
                  <>
                    {renderCestoSettingsBlock()}
                    {renderBiscoitoSettingsBlock()}
                  </>
                ) : (
                  <>
                    {renderBiscoitoSettingsBlock()}
                    {renderCestoSettingsBlock()}
                  </>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="mold-save-button"
                    disabled={saving}
                    style={{ flex: 1, background: '#0284c7' }}
                    onClick={() => void saveBiscoitoModel(false)}
                  >
                    <Save size={15} />
                    {saving ? 'Salvando...' : projectId ? 'Atualizar Modelo' : 'Salvar Modelo'}
                  </button>
                  <button
                    type="button"
                    className="mold-secondary-button"
                    style={{ padding: '8px 12px' }}
                    onClick={() => setTopTab('new')}
                    title="Escolher novo tipo de projeto"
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
                    Salvar e Usar no Balão 3D
                  </button>
                )}

                <button type="button" className="mold-secondary-button" onClick={() => setTopTab('molds')}>
                  <Layers size={15} /> Abrir Planificação 2D &amp; Tacos
                </button>

                {renderExportActionsBlock()}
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
          </div>
        </div>
      )}

      {/* ABA 3: MOLDES 2D TECNICOS & PDF 1:1 */}
      {topTab === 'molds' && (
        <div className="bandeira-workspace" style={{ gap: '18px' }}>
          <div className="bandeira-main-panel">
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
                <Layers size={16} /> Plotagem &amp; Quadriculado (1:1)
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
                          ? `Formato do Desenho · ${bCfg.cestoRepeats} lados`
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

              <div style={{ marginTop: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {renderExportActionsBlock()}
                <button type="button" className="mold-secondary-button" onClick={handleDownloadPng}>
                  <FileImage size={16} /> Baixar Imagem (PNG)
                </button>
                <button type="button" className="mold-secondary-button" onClick={() => setTopTab('editor')}>
                  <Box size={16} /> Voltar ao Editor &amp; 3D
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
            <h3 style={{ margin: 0, fontSize: '1rem', color: '#f8fafc' }}>
              Modelos de Biscoito e Cesto Salvos ({savedModels.length})
            </h3>
            <button type="button" className="btn-primary" style={{ fontSize: '0.82rem', padding: '7px 14px' }} onClick={() => setTopTab('new')}>
              <Plus size={15} /> Criar Novo Modelo
            </button>
          </div>

          {savedModels.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: '#94a3b8', fontSize: '0.88rem' }}>
              Nenhum modelo de Biscoito ou Cesto salvo ainda. Crie um no estúdio e clique em Salvar.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
              {savedModels.map((proj) => {
                const pCfg = proj.state?.biscoitoConfig;
                const pShape = pCfg?.cestoShape ?? 'round';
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
                    <div>
                      <div style={{ fontSize: '0.94rem', fontWeight: 700, color: '#f8fafc' }}>{proj.nome}</div>
                      <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '4px' }}>
                        {pCfg?.biscoitoVisible !== false ? `Biscoito Ø ${proj.largura_cm} cm · ` : 'Somente Cesto · '}
                        {pCfg?.cestoEnabled
                          ? `Cesto ${pShape === 'pointed' ? 'Pontas Agudas' : pShape === 'polygon' ? 'Poligonal' : 'Redondo'} Ø ${pCfg.cestoTopDiametroCm} cm`
                          : 'Sem Cesto'}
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
