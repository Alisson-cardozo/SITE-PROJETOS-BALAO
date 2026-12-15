import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Cookie, Download, FileImage, Layers, Paintbrush, Play, Plus, Printer, RefreshCw, Save, Trash2 } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SquareSurfaceDrawPanel, type SquareDrawSurface } from '../components/SquareSurfaceDrawPanel';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { buildBiscoitoPdf, buildBiscoitoPlotterPdf } from '../lib/biscoitoPdf';
import { buildBiscoitoAndCesto3DGroup, disposeThreeObjectTree } from '../lib/gaiolaPrato3D';
import { createDefaultBiscoitoConfig, createInitialGaiolaPratoState } from '../lib/gaiolaPratoEngine';
import { downloadBlob, downloadCanvasAsPng, slugifyFilename } from '../lib/pdfExport';
import { numericFieldProps } from '../lib/numericInput';
import type { BiscoitoCestoConfig, GaiolaPratoProject, GaiolaPratoState } from '../types';

interface BiscoitoGolfierWorkspaceProps {
  onUseIn3D?: (project: GaiolaPratoProject) => void;
}

export function BiscoitoGolfierWorkspace({ onUseIn3D }: BiscoitoGolfierWorkspaceProps) {
  const { token } = useAuth();
  // Entradas de medidas (em cm)
  const [nome, setNome] = useState('Biscoito de Golfier');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [savedModels, setSavedModels] = useState<GaiolaPratoProject[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  
  // Opcao de como informar a boca do balao: por Arco ou por Diametro
  const [modoBoca, setModoBoca] = useState<'arco' | 'diametro'>('arco');
  const [arcoBocaCm, setArcoBocaCm] = useState<number>(40);
  const [diametroBocaDirectCm, setDiametroBocaDirectCm] = useState<number>(25.5);
  
  // Diametro e Altura do Biscoito
  const [diametroBiscoitoCm, setDiametroBiscoitoCm] = useState<number>(60);
  const [alturaBiscoitoCm, setAlturaBiscoitoCm] = useState<number>(15);

  // Tamanho do Taco do Papel em cm (Ex: 5, 10, 15, 20 cm)
  const [tacoCm, setTacoCm] = useState<number>(5);
  const [bainhaCm, setBainhaCm] = useState<number>(1);

  // Aba de visualizacao: 2D (Moldes Plano), Desenho (Biscoito + Cesto) ou 3D (Modelo Tridimensional)
  const [viewMode, setViewMode] = useState<'2d' | 'draw' | '3d'>('2d');
  const [drawSurface, setDrawSurface] = useState<SquareDrawSurface>('gaiola_side');
  const [designState, setDesignState] = useState<GaiolaPratoState>(() => createInitialGaiolaPratoState('biscoito'));

  // Referencias para os canvas
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const mount3dRef = useRef<HTMLDivElement | null>(null);

  // Calculos matematicos do Biscoito
  // Se informado por Arco, Diametro da Boca = (2 * Arco) / Math.PI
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

  // Perimetro/Circunferencia da Faixa Lateral = Math.PI * DiametroBiscoito
  const perimetroBiscoito = Math.PI * diametroBiscoitoEffective;

  const bCfg = designState.biscoitoConfig ?? createDefaultBiscoitoConfig();
  const cestoEnabled = bCfg.cestoEnabled;
  const cestoTopEffective = Math.max(8, bCfg.cestoTopDiametroCm || 42);
  const cestoBottomEffective = Math.max(5, Math.min(cestoTopEffective, bCfg.cestoBottomDiametroCm || 28));
  const cestoAlturaEffective = Math.max(8, bCfg.cestoAlturaCm || 38);
  const cestoGapEffective = Math.max(4, bCfg.cestoGapCm || 22);

  const updateBiscoitoCfg = useCallback((patch: Partial<BiscoitoCestoConfig>) => {
    setDesignState((prev) => {
      const cur = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
      return { ...prev, biscoitoConfig: { ...cur, ...patch } };
    });
  }, []);

  const cfgNumField = (
    key: 'biscoitoRepeats' | 'cestoTopDiametroCm' | 'cestoBottomDiametroCm' | 'cestoAlturaCm' | 'cestoGapCm' | 'cestoRepeats',
    min: number,
    max = 999,
    integer = false
  ) =>
    numericFieldProps(
      bCfg[key],
      (action) => {
        setDesignState((prev) => {
          const cur = prev.biscoitoConfig ?? createDefaultBiscoitoConfig();
          const rawVal = typeof action === 'function' ? action(cur[key]) : action;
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

  async function saveBiscoitoModel(andUse3d = false) {
    if (!token) {
      setStatusMsg({ kind: 'err', text: 'Faça login para salvar seu modelo na nuvem.' });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const payload = {
        nome: nome.trim() || 'Biscoito de Golfier',
        tipo: 'biscoito' as const,
        lados: syncedDesignState.sides || 32,
        largura_cm: diametroBiscoitoEffective,
        altura_cm: alturaBiscoitoEffective,
        state: syncedDesignState,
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
    const loadedCfg = proj.state?.biscoitoConfig ?? createDefaultBiscoitoConfig();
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

  function handleNewModel() {
    setProjectId(null);
    setNome('Biscoito de Golfier');
    setDesignState(createInitialGaiolaPratoState('biscoito'));
    setStatusMsg(null);
  }

  // Calculo dos Tacos Quadriculados das 3 Partes
  const tacosTampo = Math.ceil(diametroBiscoitoEffective / tacoCmEffective) * Math.ceil(diametroBiscoitoEffective / tacoCmEffective);
  const tacosFundo = Math.ceil(diametroBiscoitoEffective / tacoCmEffective) * Math.ceil(diametroBiscoitoEffective / tacoCmEffective);
  const tacosLateral = Math.ceil(perimetroBiscoito / tacoCmEffective) * Math.ceil(alturaBiscoitoEffective / tacoCmEffective);
  const tacosTotal = tacosTampo + tacosFundo + tacosLateral;

  // Largura da coroa circular (borda do tampo superior)
  const larguraBorda = (diametroBiscoitoEffective - diametroBocaEffective) / 2;

  // Area total do material
  const areaTampo = Math.PI * Math.pow(diametroBiscoitoEffective / 2, 2) - Math.PI * Math.pow(diametroBocaEffective / 2, 2);
  const areaFundo = Math.PI * Math.pow(diametroBiscoitoEffective / 2, 2);
  const areaLateral = perimetroBiscoito * alturaBiscoitoEffective;
  const areaTotalCm2 = areaTampo + areaFundo + areaLateral;

  // Renderizacao do Canvas 2D dos Moldes
  useEffect(() => {
    if (viewMode !== '2d') return;
    const canvas = canvas2dRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    // Limpa fundo
    ctx.fillStyle = '#0f172a'; // slate-900
    ctx.fillRect(0, 0, width, height);

    // Grade sutil de fundo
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

    // Escala dinamica para couber com folga total no canvas
    const baseHeight = cestoEnabled ? 500 : height;
    const maxCircleRadius = Math.min(width * 0.17, baseHeight * 0.185);
    const scale = (maxCircleRadius * 2) / (diametroBiscoitoEffective || 1);

    // Centro das figuras no Canvas 2D
    const c1x = width * 0.26;
    const c2x = width * 0.74;
    const c1y = baseHeight * 0.28;
    const c2y = baseHeight * 0.28;

    const rExt = (diametroBiscoitoEffective / 2) * scale;
    const rInt = (diametroBocaEffective / 2) * scale;
    const larguraBordaCm = (diametroBiscoitoEffective - diametroBocaEffective) / 2;

    // ----------------------------------------------------
    // DESENHO QUADRICULADO EM TACOS (X e Y) COM BAINHAS
    // ----------------------------------------------------
    const tacoPxCircle = ((rExt * 2) / Math.max(1, diametroBiscoitoEffective)) * tacoCmEffective;
    const bainhaPx = Math.max(0.5, (bainhaCmEffective || 1) * scale * 0.4);

    // 1. Parte 1: Tampo Superior (Com Furo)
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.15)';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2.5;

    // Desenha anel (circulo externo menos circulo interno)
    ctx.beginPath();
    ctx.arc(c1x, c1y, rExt, 0, Math.PI * 2, false);
    ctx.arc(c1x, c1y, rInt, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.stroke();

    // DESENHO QUADRICULADO X e Y NO TAMPO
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
          const cellW = Math.min(tacoPxCircle, (c1x + rExt) - x);
          const cellH = Math.min(tacoPxCircle, (c1y + rExt) - y);

          ctx.fillStyle = ((Math.floor((x - startX1) / tacoPxCircle) + Math.floor((y - startY1) / tacoPxCircle)) % 2 === 0)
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

    // Linha de centro horizontal
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(c1x - rExt - 12, c1y);
    ctx.lineTo(c1x + rExt + 12, c1y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cota da BORDA em Amarelo (desenhada na vertical pra cima, no eixo Y)
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c1x, c1y - rInt);
    ctx.lineTo(c1x, c1y - rExt);
    ctx.stroke();

    // Ticks da cota da borda (traços horizontais)
    ctx.beginPath();
    ctx.moveTo(c1x - 5, c1y - rInt);
    ctx.lineTo(c1x + 5, c1y - rInt);
    ctx.moveTo(c1x - 5, c1y - rExt);
    ctx.lineTo(c1x + 5, c1y - rExt);
    ctx.stroke();

    // Texto da cota de Borda
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.textAlign = 'left';
    const midBordaY = c1y - (rInt + rExt) / 2;
    ctx.fillText(`Borda: ${larguraBordaCm.toFixed(1)} cm`, c1x + 8, midBordaY + 4);

    // Título Parte 1
    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`1. Tampo Superior (Quadriculado: Tacos de ${tacoCmEffective}cm)`, c1x, c1y - rExt - 16);

    // Texto do Furo da Boca (dentro do circulo interno)
    ctx.fillStyle = '#60a5fa';
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Ø Boca: ${diametroBocaEffective.toFixed(1)} cm`, c1x, c1y - 3);
    ctx.font = '10px Inter, sans-serif';
    ctx.fillStyle = '#93c5fd';
    ctx.fillText(`(Raio: ${(diametroBocaEffective / 2).toFixed(1)} cm)`, c1x, c1y + 10);

    // Texto do Diâmetro Total do Biscoito (abaixo do círculo)
    ctx.fillStyle = '#93c5fd';
    ctx.font = '12px Inter, sans-serif';
    ctx.fillText(`Ø Total Biscoito: ${diametroBiscoitoEffective.toFixed(1)} cm (Raio: ${(diametroBiscoitoEffective / 2).toFixed(1)} cm)`, c1x, c1y + rExt + 20);

    ctx.restore();

    // 2. Parte 2: Fundo Inferior (Circulo Macico sem Furo)
    ctx.save();
    ctx.fillStyle = 'rgba(34, 197, 94, 0.15)';
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2.5;

    ctx.beginPath();
    ctx.arc(c2x, c2y, rExt, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // DESENHO QUADRICULADO X e Y NO FUNDO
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
          const cellW = Math.min(tacoPxCircle, (c2x + rExt) - x);
          const cellH = Math.min(tacoPxCircle, (c2y + rExt) - y);

          ctx.fillStyle = ((Math.floor((x - startX2) / tacoPxCircle) + Math.floor((y - startY2) / tacoPxCircle)) % 2 === 0)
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

    // Textos Cotas Fundo
    ctx.fillStyle = '#86efac';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`2. Fundo Inferior (Quadriculado: Tacos de ${tacoCmEffective}cm)`, c2x, c2y - rExt - 16);

    ctx.fillStyle = '#86efac';
    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.fillText(`Círculo Fechado Maciço`, c2x, c2y + 4);

    ctx.fillStyle = '#86efac';
    ctx.font = '12px Inter, sans-serif';
    ctx.fillText(`Ø Biscoito: ${diametroBiscoitoEffective.toFixed(1)} cm (Raio: ${(diametroBiscoitoEffective / 2).toFixed(1)} cm)`, c2x, c2y + rExt + 20);

    ctx.restore();

    // 3. Parte 3: Faixa Lateral (Retangulo da Parede)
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

    // DESENHO QUADRICULADO X e Y NA FAIXA LATERAL (ESCALA EXATA DOS TACOS)
    const tacoStepXPx = (rectW / Math.max(1, perimetroBiscoito)) * tacoCmEffective;
    const tacoStepYPx = (rectH / Math.max(1, alturaBiscoitoEffective)) * tacoCmEffective;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rectX, rectY, rectW, rectH);
    ctx.clip();

    for (let x = rectX; x < rectX + rectW; x += tacoStepXPx) {
      for (let y = rectY; y < rectY + rectH; y += tacoStepYPx) {
        const cellW = Math.min(tacoStepXPx, (rectX + rectW) - x);
        const cellH = Math.min(tacoStepYPx, (rectY + rectH) - y);

        ctx.fillStyle = ((Math.floor((x - rectX) / tacoStepXPx) + Math.floor((y - rectY) / tacoStepYPx)) % 2 === 0)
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

    // Textos Cotas Faixa Lateral (TODOS POSICIONADOS FORA DO RETÂNGULO PARA NUNCA EMBOLAR!)
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`3. Faixa Lateral (Quadriculada em Tacos de ${tacoCmEffective}cm)`, width / 2, rectY - 14);

    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.fillText(`Comprimento Exato (Perímetro): ${perimetroBiscoito.toFixed(1)} cm (${Math.ceil(perimetroBiscoito / tacoCmEffective)} Tacos de ${tacoCmEffective}cm)`, width / 2, rectY + rectH + 18);

    ctx.font = '12px Inter, sans-serif';
    ctx.fillText(`Altura da Parede: ${alturaBiscoitoEffective.toFixed(1)} cm (${Math.ceil(alturaBiscoitoEffective / tacoCmEffective)} Tacos de ${tacoCmEffective}cm)`, width / 2, rectY + rectH + 34);

    // 4. Parte 4 (quando Cesto de Golfier Copo estiver ativo): Planificacao Trapezoidal do Cesto
    if (cestoEnabled) {
      const topPerim = Math.PI * cestoTopEffective;
      const botPerim = Math.PI * cestoBottomEffective;
      const cestoScale = Math.min(1.6, (width - 160) / Math.max(20, topPerim));
      const topW = Math.max(90, topPerim * cestoScale);
      const botW = Math.max(55, botPerim * cestoScale);
      const cestoH = Math.max(44, Math.min(72, cestoAlturaEffective * 1.4));
      const cestoY = rectY + rectH + 74;
      const cxMid = width / 2;

      ctx.save();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cxMid - topW / 2, cestoY);
      ctx.lineTo(cxMid + topW / 2, cestoY);
      ctx.lineTo(cxMid + botW / 2, cestoY + cestoH);
      ctx.lineTo(cxMid - botW / 2, cestoY + cestoH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Divisoes verticais das repeticoes do cesto
      const reps = Math.max(2, bCfg.cestoRepeats || 8);
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.45)';
      ctx.lineWidth = 1;
      for (let i = 1; i < reps; i += 1) {
        const t = i / reps;
        const tx = cxMid - topW / 2 + topW * t;
        const bx = cxMid - botW / 2 + botW * t;
        ctx.beginPath();
        ctx.moveTo(tx, cestoY);
        ctx.lineTo(bx, cestoY + cestoH);
        ctx.stroke();
      }

      ctx.fillStyle = '#fdba74';
      ctx.font = 'bold 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`4. Cesto de Golfier (Copo Cônico — ${reps} partes)`, cxMid, cestoY - 12);

      ctx.font = '12px Inter, sans-serif';
      ctx.fillText(
        `Boca Superior: Ø ${cestoTopEffective.toFixed(1)} cm (Perím. ${topPerim.toFixed(1)} cm) | Fundo: Ø ${cestoBottomEffective.toFixed(1)} cm (Perím. ${botPerim.toFixed(1)} cm) | Alt: ${cestoAlturaEffective.toFixed(1)} cm`,
        cxMid,
        cestoY + cestoH + 18
      );
      ctx.restore();
    }

  }, [viewMode, diametroBiscoitoEffective, diametroBocaEffective, alturaBiscoitoEffective, perimetroBiscoito, tacoCmEffective, bainhaCmEffective, tacosTampo, tacosFundo, tacosLateral, cestoEnabled, cestoTopEffective, cestoBottomEffective, cestoAlturaEffective, bCfg.cestoRepeats]);

  // Renderizacao da Visualizacao 3D do Biscoito + Cesto Montado em Three.js
  useEffect(() => {
    if (viewMode !== '3d') return;
    const container = mount3dRef.current;
    if (!container) return;

    container.innerHTML = '';

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b0f19');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
    dirLight.position.set(30, 50, 40);
    dirLight.castShadow = true;
    scene.add(dirLight);

    const backLight = new THREE.DirectionalLight(0x60a5fa, 0.45);
    backLight.position.set(-30, -20, -30);
    scene.add(backLight);

    const cmToWorld = 0.3;
    const biscoitoGroup = buildBiscoitoAndCesto3DGroup({
      tipWorldY: 0,
      mouthRadius: (diametroBocaEffective / 2) * cmToWorld,
      diameterCm: diametroBiscoitoEffective,
      heightCm: alturaBiscoitoEffective,
      cmToWorld,
      designState: syncedDesignState,
    });

    // Centraliza o conjunto Biscoito + Cesto no enquadramento 3D
    const box = new THREE.Box3().setFromObject(biscoitoGroup);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    biscoitoGroup.position.sub(center);

    const maxDim = Math.max(size.x, size.y, size.z, 15);
    camera.position.set(maxDim * 1.15, maxDim * 0.45, maxDim * 1.45);
    controls.target.set(0, 0, 0);
    controls.update();

    scene.add(biscoitoGroup);

    let animId: number;
    function animate() {
      animId = requestAnimationFrame(animate);
      biscoitoGroup.rotation.y += 0.005;
      controls.update();
      renderer.render(scene, camera);
    }
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 600;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      disposeThreeObjectTree(biscoitoGroup);
      renderer.dispose();
    };
  }, [viewMode, diametroBiscoitoEffective, diametroBocaEffective, alturaBiscoitoEffective, syncedDesignState]);

  // Plotar Molde em Tamanho Real 1:1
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
    downloadBlob(blob, `plotter-${slugifyFilename(nome || 'biscoito-golfier')}-escala-1-1.pdf`);
  }

  // Exportar PDF do Molde
  async function handleDownloadPdf() {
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
    downloadBlob(blob, `${slugifyFilename(nome || 'biscoito-golfier')}.pdf`);
  }

  // Exportar Imagem PNG
  function handleDownloadPng() {
    if (canvas2dRef.current) {
      downloadCanvasAsPng(canvas2dRef.current, `${slugifyFilename(nome || 'biscoito-golfier')}-molde`);
    }
  }

  return (
    <div className="bandeira-workspace" style={{ gap: '20px' }}>
      <div className="bandeira-main-panel">
        <div className="bandeira-panel-header">
          <h2>
            <Cookie size={22} style={{ color: '#eab308', verticalAlign: 'middle', marginRight: '8px' }} />
            Biscoito &amp; Cesto de Golfier — Molde, Desenho e 3D
          </h2>
          <p>Gere os moldes 2D, desenhe o padrão geométrico do Biscoito e do Cesto (Copo) e visualize tudo montado em 3D.</p>
        </div>

        {/* Alternador 2D / Desenho / 3D */}
        <div className="bandeira-sidebar-tabs" style={{ marginBottom: '16px', background: '#0f172a', padding: '6px', borderRadius: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={viewMode === '2d' ? 'active' : ''}
            onClick={() => setViewMode('2d')}
          >
            <Layers size={16} />
            Moldes 2D (Técnico)
          </button>
          <button
            type="button"
            className={viewMode === 'draw' ? 'active' : ''}
            onClick={() => setViewMode('draw')}
          >
            <Paintbrush size={16} />
            Desenhar Biscoito e Cesto
          </button>
          <button
            type="button"
            className={viewMode === '3d' ? 'active' : ''}
            onClick={() => setViewMode('3d')}
          >
            <Box size={16} />
            Visualização 3D (Montado)
          </button>
        </div>

        {viewMode === 'draw' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', background: '#0f172a', padding: '8px', borderRadius: '10px', border: '1px solid #1e293b' }}>
              <button
                type="button"
                className={drawSurface === 'prato' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setDrawSurface('prato')}
                style={{ fontSize: '0.84rem', padding: '8px 14px' }}
              >
                Biscoito (Tampo / Disco)
              </button>
              <button
                type="button"
                className={drawSurface === 'gaiola_side' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setDrawSurface('gaiola_side')}
                style={{ fontSize: '0.84rem', padding: '8px 14px' }}
              >
                Lateral do Biscoito ({bCfg.biscoitoRepeats}× em volta)
              </button>
              <button
                type="button"
                className={drawSurface === 'cesto_cup' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setDrawSurface('cesto_cup')}
                style={{ fontSize: '0.84rem', padding: '8px 14px' }}
              >
                Cesto de Golfier — Copo ({bCfg.cestoRepeats}× em volta) {!cestoEnabled ? '(Desativado)' : ''}
              </button>
            </div>

            {drawSurface === 'cesto_cup' && !cestoEnabled && (
              <div style={{ background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.45)', borderRadius: '8px', padding: '10px 12px', color: '#fde047', fontSize: '0.82rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <span>O Cesto de Golfier (Copo) está desativado no momento. Ative para exibi-lo abaixo do Biscoito no 3D.</span>
                <button type="button" className="btn-primary" style={{ padding: '6px 12px', fontSize: '0.78rem' }} onClick={() => updateBiscoitoCfg({ cestoEnabled: true })}>
                  Ativar Cesto
                </button>
              </div>
            )}

            <SquareSurfaceDrawPanel
              surface={drawSurface}
              state={syncedDesignState}
              onChangeState={setDesignState}
              repeats={drawSurface === 'gaiola_side' ? bCfg.biscoitoRepeats : bCfg.cestoRepeats}
              title={
                drawSurface === 'prato'
                  ? 'Desenho Geométrico — Biscoito (Tampo / Disco)'
                  : drawSurface === 'gaiola_side'
                    ? 'Desenho Geométrico — Lateral do Biscoito'
                    : 'Desenho Geométrico — Cesto de Golfier (Copo)'
              }
              subtitle={
                drawSurface === 'prato'
                  ? `Tampo Ø ${diametroBiscoitoEffective.toFixed(1)} cm com furo da boca Ø ${diametroBocaEffective.toFixed(1)} cm (desenhos aplicados também no 3D e PDF 1:1).`
                  : drawSurface === 'gaiola_side'
                    ? `Cada quadrado desenhado se repete ${bCfg.biscoitoRepeats}× em volta da Lateral do Biscoito (Ø ${diametroBiscoitoEffective.toFixed(1)} cm × ${alturaBiscoitoEffective.toFixed(1)} cm).`
                    : `Cada quadrado desenhado se repete ${bCfg.cestoRepeats}× em volta do Copo (Ø topo ${cestoTopEffective.toFixed(1)} cm → Ø fundo ${cestoBottomEffective.toFixed(1)} cm × ${cestoAlturaEffective.toFixed(1)} cm).`
              }
            />
          </div>
        ) : (
          <div
            className="bandeira-canvas-container"
            style={{
              position: 'relative',
              width: '100%',
              height: viewMode === '2d' && cestoEnabled ? '640px' : '520px',
              background: '#090d16',
              borderRadius: '12px',
              overflow: 'hidden',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {viewMode === '2d' ? (
              <canvas
                ref={canvas2dRef}
                width={850}
                height={cestoEnabled ? 640 : 520}
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            ) : (
              <div ref={mount3dRef} style={{ width: '100%', height: '100%' }} />
            )}
          </div>
        )}
      </div>

      {/* Painel Lateral de Entrada de Medidas e Opcoes */}
      <div className="bandeira-side-panel" style={{ width: '380px', flexShrink: 0 }}>
        <div className="bandeira-side-content">
          <h3>
            <RefreshCw size={16} /> Medidas do Biscoito
          </h3>

          <label className="auth-field">
            <span>Nome do Projeto</span>
            <input type="text" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Biscoito Balão 12m" />
          </label>

          {/* Seletor do Modo de Medida da Boca */}
          <div style={{ marginTop: '12px', marginBottom: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>Medida da Boca do Balão</span>
            <div className="bandeira-sidebar-tabs" style={{ marginTop: '6px', background: '#0f172a' }}>
              <button
                type="button"
                className={modoBoca === 'arco' ? 'active' : ''}
                onClick={() => setModoBoca('arco')}
              >
                Por Arco da Boca
              </button>
              <button
                type="button"
                className={modoBoca === 'diametro' ? 'active' : ''}
                onClick={() => setModoBoca('diametro')}
              >
                Por Diâmetro Directo
              </button>
            </div>
          </div>

          {modoBoca === 'arco' ? (
            <label className="auth-field">
              <span>Arco da Boca do Balão (cm)</span>
              <input
                type="number"
                min={1}
                step={0.5}
                {...numericFieldProps(arcoBocaCm, setArcoBocaCm, 1)}
                placeholder="Ex: 40 cm"
              />
            </label>
          ) : (
            <label className="auth-field">
              <span>Diâmetro do Furo da Boca (cm)</span>
              <input
                type="number"
                min={1}
                step={0.5}
                {...numericFieldProps(diametroBocaDirectCm, setDiametroBocaDirectCm, 1)}
                placeholder="Ex: 25.5 cm"
              />
            </label>
          )}

          <label className="auth-field">
            <span>Tamanho / Diâmetro do Biscoito (cm)</span>
            <input
              type="number"
              min={1}
              step={0.5}
              {...numericFieldProps(diametroBiscoitoCm, setDiametroBiscoitoCm, 1)}
              placeholder="Ex: 60 cm"
            />
          </label>

          <label className="auth-field">
            <span>Altura do Biscoito (cm)</span>
            <input
              type="number"
              min={1}
              step={0.5}
              {...numericFieldProps(alturaBiscoitoCm, setAlturaBiscoitoCm, 1)}
              placeholder="Ex: 15 cm"
            />
          </label>

          <label className="auth-field">
            <span>Repetições do desenho no Biscoito</span>
            <input
              type="number"
              min={2}
              max={24}
              step={1}
              {...cfgNumField('biscoitoRepeats', 2, 24, true)}
            />
          </label>

          {/* Configuracao do Cesto de Golfier (Copo embaixo do biscoito) */}
          <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.1)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700, color: '#fdba74' }}>Cesto de Golfier (Copo embaixo)</span>
              <label style={{ fontSize: '12px', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={cestoEnabled}
                  onChange={(e) => updateBiscoitoCfg({ cestoEnabled: e.target.checked })}
                />
                Ativar Cesto
              </label>
            </div>

            {cestoEnabled && (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px' }}>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Ø Boca Superior (cm)</span>
                  <input type="number" min={8} step={0.5} {...cfgNumField('cestoTopDiametroCm', 8)} />
                </label>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Ø Base Inferior (cm)</span>
                  <input type="number" min={5} step={0.5} {...cfgNumField('cestoBottomDiametroCm', 5)} />
                </label>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Altura do Cesto (cm)</span>
                  <input type="number" min={8} step={0.5} {...cfgNumField('cestoAlturaCm', 8)} />
                </label>
                <label className="auth-field" style={{ marginTop: 0 }}>
                  <span>Distância abaixo (cm)</span>
                  <input type="number" min={4} step={0.5} {...cfgNumField('cestoGapCm', 4)} />
                </label>
                <label className="auth-field" style={{ marginTop: 0, gridColumn: '1 / -1' }}>
                  <span>Repetições do desenho no Cesto</span>
                  <input type="number" min={2} max={24} step={1} {...cfgNumField('cestoRepeats', 2, 24, true)} />
                </label>
              </div>
            )}
          </div>

          {/* Salvar e Usar no 3D + Modelos Salvos */}
          <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.1)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#93c5fd' }}>Salvar Desenho &amp; Usar no Balão 3D</span>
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
                style={{ padding: '8px 10px' }}
                onClick={handleNewModel}
                title="Criar um modelo novo"
              >
                <Plus size={15} />
                Novo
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
                Salvar e Usar no 3D
              </button>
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

            {savedModels.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '150px', overflowY: 'auto', marginTop: '4px' }}>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>Modelos salvos ({savedModels.length})</span>
                {savedModels.map((proj) => (
                  <div
                    key={proj.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '6px',
                      background: projectId === proj.id ? 'rgba(56, 189, 248, 0.14)' : '#0f172a',
                      border: `1px solid ${projectId === proj.id ? '#38bdf8' : '#1e293b'}`,
                      borderRadius: '8px',
                      padding: '6px 8px',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadSavedProject(proj)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#e2e8f0',
                        fontSize: '12px',
                        fontWeight: 600,
                        textAlign: 'left',
                        cursor: 'pointer',
                        flex: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {proj.nome}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedProject(proj.id)}
                      title="Excluir modelo"
                      style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: '2px' }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid rgba(255, 255, 255, 0.1)' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>Configuração de Plotagem no Taco (Quadriculado)</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px', marginTop: '8px' }}>
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>Tamanho do Taco (cm)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  {...numericFieldProps(tacoCm, setTacoCm, 5)}
                  placeholder="Ex: 5 cm"
                />
              </label>
              <label className="auth-field" style={{ marginTop: 0 }}>
                <span>Bainha do Taco (cm)</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  {...numericFieldProps(bainhaCm, setBainhaCm, 1)}
                  placeholder="Ex: 1 cm"
                />
              </label>
            </div>
            <div style={{ background: 'rgba(59, 130, 246, 0.1)', border: '1px solid rgba(59, 130, 246, 0.3)', padding: '10px', borderRadius: '8px', marginTop: '10px' }}>
              <span style={{ color: '#93c5fd', fontSize: '11px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                Resumo da Malha Quadriculada (Taco {tacoCmEffective}cm | Bainha {bainhaCmEffective}cm)
              </span>
              <div style={{ color: '#ffffff', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <span>• Tampo Superior: <strong>{tacosTampo} tacos</strong></span>
                <span>• Fundo Inferior: <strong>{tacosFundo} tacos</strong></span>
                <span>• Faixa Lateral: <strong>{tacosLateral} tacos</strong></span>
                <span style={{ color: '#facc15', marginTop: '4px', fontWeight: 700, fontSize: '13px' }}>
                  Total a Plotar: {tacosTotal} Tacos
                </span>
              </div>
            </div>
          </div>



          <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button type="button" className="mold-save-button" style={{ background: '#2563eb' }} onClick={() => void handlePlotarMolde()}>
              <Printer size={16} />
              Baixar Projeto Completo 1:1 c/ Bainha (PDF)
            </button>

            <button type="button" className="mold-secondary-button" onClick={() => void handleDownloadPdf()}>
              <Download size={16} />
              Baixar PDF com Relatório
            </button>

            <button type="button" className="mold-secondary-button" onClick={handleDownloadPng}>
              <FileImage size={16} />
              Baixar Imagem (PNG)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
