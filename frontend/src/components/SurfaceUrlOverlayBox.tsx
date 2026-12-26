import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Crop,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Move,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  createDefaultSurfaceUrlOverlay,
  ensureSurfaceOverlayProcessed,
  getCachedSurfaceOverlayEntry,
  readImageFileAsDataUrl,
  type OverlaySurfaceKey,
} from '../lib/surfaceUrlOverlay';
import type { GaiolaPratoState, SurfaceUrlOverlayConfig } from '../types';

interface SurfaceUrlOverlayBoxProps {
  surface: OverlaySurfaceKey;
  state: GaiolaPratoState;
  onChangeOverlay: (
    nextOverlay: SurfaceUrlOverlayConfig | undefined,
    options?: { enableBiscoitoPopout?: boolean; disableBiscoitoPopout?: boolean }
  ) => void;
  title?: string;
  canvasEditMode?: 'transform' | 'crop';
  onChangeCanvasEditMode?: (mode: 'transform' | 'crop') => void;
  isMoveToolActive?: boolean;
  onActivateMoveTool?: () => void;
  biscoitoPopoutActive?: boolean;
  onToggleBiscoitoPopout?: () => void;
}

export function SurfaceUrlOverlayBox({
  surface,
  state,
  onChangeOverlay,
  title = 'Colocar Imagem Pronta (Arquivo ou Link)',
  canvasEditMode = 'transform',
  onChangeCanvasEditMode,
  isMoveToolActive = false,
  onActivateMoveTool,
  biscoitoPopoutActive = false,
  onToggleBiscoitoPopout,
}: SurfaceUrlOverlayBoxProps) {
  const { token } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentOv = state.surfaceOverlays?.[surface];
  const isLocalUpload = Boolean(currentOv?.sourceUrl?.startsWith('data:image/'));
  const [urlInput, setUrlInput] = useState(isLocalUpload ? '' : (currentOv?.sourceUrl ?? ''));
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const local = Boolean(currentOv?.sourceUrl?.startsWith('data:image/'));
    setUrlInput(local ? '' : (currentOv?.sourceUrl ?? ''));
    setErrorMsg(null);
  }, [surface, currentOv?.sourceUrl]);

  const activeCfg: SurfaceUrlOverlayConfig = currentOv ?? createDefaultSurfaceUrlOverlay('');
  const hasUrl = Boolean(currentOv?.sourceUrl?.trim());
  const layerOrder = activeCfg.layerOrder === 'back' ? 'back' : 'front';

  const handleUploadLocalFile = async (file: File | null) => {
    if (!file) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      await runLoadAndProcess({ ...activeCfg, sourceUrl: dataUrl }, true);
    } catch (err) {
      setLoading(false);
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível ler a imagem do dispositivo.');
    }
  };

  const runLoadAndProcess = async (cfgToRun: SurfaceUrlOverlayConfig, activateMove = false) => {
    const clean = cfgToRun.sourceUrl.trim();
    if (!clean) {
      setErrorMsg('Cole uma URL de imagem válida (ex: https://...png ou .jpg).');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    const res = await ensureSurfaceOverlayProcessed({ ...cfgToRun, sourceUrl: clean }, token);
    setLoading(false);
    if (res.status === 'error') {
      setErrorMsg(res.error || 'Não foi possível carregar ou vetorizar a URL.');
      return;
    }
    const shouldAutoPopout = false;
    onChangeOverlay(
      {
        ...cfgToRun,
        sourceUrl: clean,
        aspectRatio: res.aspectRatio,
        offsetY: cfgToRun.offsetY,
      },
      { enableBiscoitoPopout: shouldAutoPopout }
    );
    if (activateMove) {
      onChangeCanvasEditMode?.('transform');
      onActivateMoveTool?.();
    }
  };

  const updateAndRefresh = (patch: Partial<SurfaceUrlOverlayConfig>) => {
    const nextCfg: SurfaceUrlOverlayConfig = {
      ...activeCfg,
      ...patch,
    };
    onChangeOverlay(nextCfg);
    if (nextCfg.sourceUrl.trim()) {
      const entry = getCachedSurfaceOverlayEntry(nextCfg, false, token);
      if (!entry || entry.status !== 'ready') {
        void runLoadAndProcess(nextCfg, false);
      }
    }
  };

  return (
    <div
      style={{
        background: '#0f172a',
        border: '1px solid rgba(56, 189, 248, 0.35)',
        borderRadius: '12px',
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '9px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#e0f2fe', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <ImageIcon size={14} color="#38bdf8" />
          {title}
        </span>
        <span style={{ fontSize: '0.67rem', color: '#94a3b8' }}>
          Envie do celular/PC ou cole o link e ajuste no quadro
        </span>
      </div>

      {/* Enviar imagem do dispositivo / computador */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = '';
          void handleUploadLocalFile(f);
        }}
      />
      <button
        type="button"
        disabled={loading}
        data-testid={`url-overlay-upload-${surface}`}
        onClick={() => fileInputRef.current?.click()}
        style={{
          width: '100%',
          padding: '8px 11px',
          borderRadius: '8px',
          border: '1px solid rgba(52, 211, 153, 0.55)',
          background: 'rgba(16, 185, 129, 0.16)',
          color: '#a7f3d0',
          fontSize: '0.76rem',
          fontWeight: 700,
          cursor: loading ? 'wait' : 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '7px',
        }}
      >
        {loading ? <Loader2 size={14} className="mold-import-spinner" /> : <Upload size={14} />}
        {isLocalUpload ? 'Trocar imagem do dispositivo / PC' : 'Importar imagem do dispositivo / PC'}
      </button>

      {isLocalUpload ? (
        <div style={{ fontSize: '0.71rem', color: '#86efac', background: 'rgba(34, 197, 94, 0.12)', border: '1px solid rgba(34, 197, 94, 0.3)', padding: '5px 8px', borderRadius: '6px' }}>
          ✓ Imagem carregada do dispositivo — ou cole um link abaixo para substituir.
        </div>
      ) : null}

      {/* Campo URL + Carregar */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Ou cole o link: https://.../desenho.jpg"
          data-testid={`url-overlay-input-${surface}`}
          style={{
            flex: '1 1 160px',
            minWidth: 0,
            padding: '7px 9px',
            borderRadius: '7px',
            border: '1px solid #334155',
            background: '#020617',
            color: '#f8fafc',
            fontSize: '0.75rem',
          }}
        />
        <button
          type="button"
          className="btn-primary"
          disabled={loading}
          data-testid={`url-overlay-load-${surface}`}
          onClick={() => void runLoadAndProcess({ ...activeCfg, sourceUrl: urlInput }, true)}
          style={{ padding: '7px 11px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
        >
          {loading ? <Loader2 size={13} className="mold-import-spinner" /> : <Sparkles size={13} />}
          {loading ? 'Carregando...' : hasUrl && !isLocalUpload ? 'Atualizar URL' : 'Carregar URL'}
        </button>
      </div>

      {errorMsg ? (
        <div style={{ fontSize: '0.72rem', color: '#fca5a5', background: 'rgba(239, 68, 68, 0.16)', padding: '6px 8px', borderRadius: '6px' }}>
          {errorMsg}
        </div>
      ) : null}

      {hasUrl ? (
        <>
          {/* Barra Didatica 1: Edicao direta no Mouse (Mover/Aumentar vs Cortar) + Camada Frente/Fundo */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
            <button
              type="button"
              data-testid={`url-overlay-mouse-transform-${surface}`}
              onClick={() => {
                onChangeCanvasEditMode?.('transform');
                onActivateMoveTool?.();
              }}
              style={{
                padding: '6px 8px',
                borderRadius: '7px',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                border: isMoveToolActive && canvasEditMode === 'transform' ? '1px solid #38bdf8' : '1px solid #334155',
                background: isMoveToolActive && canvasEditMode === 'transform' ? '#0c4a6e' : '#020617',
                color: isMoveToolActive && canvasEditMode === 'transform' ? '#e0f2fe' : '#cbd5e1',
              }}
            >
              <Move size={13} /> Mover / Tamanho
            </button>
            <button
              type="button"
              data-testid={`url-overlay-mouse-crop-${surface}`}
              onClick={() => {
                onChangeCanvasEditMode?.('crop');
                onActivateMoveTool?.();
              }}
              style={{
                padding: '6px 8px',
                borderRadius: '7px',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                border: isMoveToolActive && canvasEditMode === 'crop' ? '1px solid #f59e0b' : '1px solid #334155',
                background: isMoveToolActive && canvasEditMode === 'crop' ? 'rgba(245, 158, 11, 0.24)' : '#020617',
                color: isMoveToolActive && canvasEditMode === 'crop' ? '#fde68a' : '#cbd5e1',
              }}
            >
              <Crop size={13} /> Cortar Bordas
            </button>
          </div>

          {/* Preencher 100% da Faixa/Superficie vs Proporcao Original */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
            <button
              type="button"
              data-testid={`url-overlay-fill-surface-${surface}`}
              onClick={() => {
                onChangeOverlay(
                  {
                    ...activeCfg,
                    fitMode: 'fill',
                    scale: 1,
                    scaleX: 1,
                    scaleY: 1,
                    offsetX: 0,
                    offsetY: 0,
                    rotationDeg: 0,
                    removeWhiteBg: surface === 'gaiola_side' || surface === 'cesto_cup' ? false : activeCfg.removeWhiteBg,
                  },
                  surface === 'gaiola_side' && state.tipo === 'biscoito'
                    ? { disableBiscoitoPopout: true }
                    : undefined
                );
                onChangeCanvasEditMode?.('transform');
                onActivateMoveTool?.();
              }}
              style={{
                padding: '7px 6px',
                borderRadius: '7px',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                border: activeCfg.fitMode === 'fill' ? '1px solid #10b981' : '1px solid rgba(16, 185, 129, 0.45)',
                background: activeCfg.fitMode === 'fill' ? 'rgba(16, 185, 129, 0.28)' : 'rgba(16, 185, 129, 0.1)',
                color: '#d1fae5',
              }}
              title="Estica e encaixa a imagem exatamente em 100% da largura e altura da peça, sem sobrar espaço e sem vazar fora"
            >
              <Maximize2 size={13} />
              {state.tipo === 'biscoito' && surface === 'gaiola_side'
                ? 'Preencher Biscoito Todo (100%)'
                : 'Preencher Área Toda (100%)'}
            </button>
            <button
              type="button"
              data-testid={`url-overlay-fit-free-${surface}`}
              onClick={() => {
                onChangeOverlay({
                  ...activeCfg,
                  fitMode: 'free',
                  scale: 1,
                  scaleX: 1,
                  scaleY: 1,
                  offsetX: 0,
                  offsetY: 0,
                  rotationDeg: 0,
                });
                onChangeCanvasEditMode?.('transform');
                onActivateMoveTool?.();
              }}
              style={{
                padding: '7px 6px',
                borderRadius: '7px',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                border: activeCfg.fitMode !== 'fill' ? '1px solid #38bdf8' : '1px solid #334155',
                background: activeCfg.fitMode !== 'fill' ? 'rgba(56, 189, 248, 0.16)' : '#020617',
                color: activeCfg.fitMode !== 'fill' ? '#e0f2fe' : '#94a3b8',
              }}
              title="Mantém a proporção original da imagem para ajustar livremente"
            >
              <Minimize2 size={13} /> Proporção Original
            </button>
          </div>

          {/* Frente vs Fundo */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
            <button
              type="button"
              data-testid={`url-overlay-layer-front-${surface}`}
              onClick={() => updateAndRefresh({ layerOrder: 'front' })}
              style={{
                padding: '6px 6px',
                borderRadius: '7px',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                border: layerOrder === 'front' ? '1px solid #22c55e' : '1px solid #334155',
                background: layerOrder === 'front' ? 'rgba(34, 197, 94, 0.22)' : '#020617',
                color: layerOrder === 'front' ? '#bbf7d0' : '#94a3b8',
              }}
            >
              <ArrowUpToLine size={13} /> Na Frente (Sobre tudo)
            </button>
            <button
              type="button"
              data-testid={`url-overlay-layer-back-${surface}`}
              onClick={() => updateAndRefresh({ layerOrder: 'back' })}
              style={{
                padding: '6px 6px',
                borderRadius: '7px',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                border: layerOrder === 'back' ? '1px solid #22c55e' : '1px solid #334155',
                background: layerOrder === 'back' ? 'rgba(34, 197, 94, 0.22)' : '#020617',
                color: layerOrder === 'back' ? '#bbf7d0' : '#94a3b8',
              }}
            >
              <ArrowDownToLine size={13} /> No Fundo (Atrás traços)
            </button>
          </div>

          {/* Efeitos Extras (Recorte, Contorno, Estilo) recolhiveis para manter a tela limpa */}
          <details style={{ background: '#020617', borderRadius: '8px', padding: '7px 9px', border: '1px solid #1e293b' }}>
            <summary style={{ fontSize: '0.73rem', fontWeight: 700, color: '#cbd5e1', cursor: 'pointer' }}>
              Estilo, Fundo Transparente e Contorno (Opcional)
            </summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
              {/* Estilo Vetor Color / Linear / Original */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '4px' }}>
                {(
                  [
                    ['original', 'Original'],
                    ['vector_color', 'Vetor Color'],
                    ['vector_linear', 'Só Risco'],
                  ] as const
                ).map(([mId, mLabel]) => (
                  <button
                    key={mId}
                    type="button"
                    onClick={() => updateAndRefresh({ styleMode: mId })}
                    style={{
                      padding: '5px 4px',
                      borderRadius: '6px',
                      fontSize: '0.7rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: activeCfg.styleMode === mId ? '1px solid #c084fc' : '1px solid #334155',
                      background: activeCfg.styleMode === mId ? 'rgba(168, 85, 247, 0.25)' : '#0f172a',
                      color: activeCfg.styleMode === mId ? '#f3e8ff' : '#94a3b8',
                    }}
                  >
                    {mLabel}
                  </button>
                ))}
              </div>

              <label style={{ fontSize: '0.73rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(activeCfg.removeWhiteBg)}
                  onChange={(e) => updateAndRefresh({ removeWhiteBg: e.target.checked })}
                />
                <span>Remover fundo branco (transparente)</span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <label style={{ fontSize: '0.73rem', color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    data-testid={`url-overlay-contour-toggle-${surface}`}
                    checked={Boolean(activeCfg.contourEnabled)}
                    onChange={(e) => updateAndRefresh({ contourEnabled: e.target.checked })}
                  />
                  <span>Contorno em volta da arte</span>
                </label>
                {activeCfg.contourEnabled ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="color"
                      value={activeCfg.contourColor || '#000000'}
                      onChange={(e) => updateAndRefresh({ contourColor: e.target.value })}
                      title="Cor do contorno"
                      style={{ width: '26px', height: '22px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                    />
                    <input
                      type="range"
                      min={1}
                      max={16}
                      step={1}
                      value={activeCfg.contourWidth ?? 5}
                      onChange={(e) => updateAndRefresh({ contourWidth: Number(e.target.value) })}
                      style={{ width: '78px' }}
                      title={`Espessura: ${activeCfg.contourWidth ?? 5}px`}
                    />
                  </div>
                ) : null}
              </div>

              {onToggleBiscoitoPopout ? (
                <button
                  type="button"
                  data-testid="url-overlay-biscoito-popout-3d"
                  onClick={onToggleBiscoitoPopout}
                  style={{
                    padding: '6px 9px',
                    borderRadius: '7px',
                    fontSize: '0.71rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    border: biscoitoPopoutActive ? '1px solid #f59e0b' : '1px solid #334155',
                    background: biscoitoPopoutActive ? 'rgba(245, 158, 11, 0.24)' : '#0f172a',
                    color: biscoitoPopoutActive ? '#fde68a' : '#cbd5e1',
                  }}
                >
                  <Sparkles size={13} />
                  {biscoitoPopoutActive
                    ? 'Voltar para Faixa Reta (dentro da borda)'
                    : 'Deixar Arte Sair para Fora da Borda (3D)'}
                </button>
              ) : null}
            </div>
          </details>

          {/* Dica rapida do mouse */}
          <div style={{ fontSize: '0.7rem', color: '#7dd3fc', background: 'rgba(14, 165, 233, 0.1)', padding: '6px 8px', borderRadius: '6px', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
            {canvasEditMode === 'crop'
              ? 'No desenho: arraste as alças laranjas nas 4 bordas da imagem para cortar o excesso.'
              : 'Dica: clique em "Preencher Biscoito Todo (100%)" para encaixar certinho na faixa toda, ou puxe as barras verdes nas 4 bordas para esticar só altura/largura, e os cantos azuis para aumentar proporcional.'}
          </div>

          {/* Ajuste Fino recolhivel para nao poluir a tela */}
          <details style={{ background: '#020617', borderRadius: '8px', padding: '6px 9px', border: '1px solid #1e293b' }}>
            <summary style={{ fontSize: '0.72rem', fontWeight: 600, color: '#94a3b8', cursor: 'pointer' }}>
              Ajuste Fino (Cores, Girar, Zoom &amp; Reset)
            </summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
              {activeCfg.styleMode === 'vector_color' ? (
                <label style={{ fontSize: '0.71rem', color: '#cbd5e1', display: 'flex', flexDirection: 'column' }}>
                  <span>Cores da Vetorização ({activeCfg.colorCount})</span>
                  <input
                    type="range"
                    min={2}
                    max={14}
                    step={1}
                    value={activeCfg.colorCount}
                    onChange={(e) => updateAndRefresh({ colorCount: Number(e.target.value) })}
                  />
                </label>
              ) : null}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                <label style={{ fontSize: '0.7rem', color: '#cbd5e1', display: 'flex', flexDirection: 'column' }}>
                  <span>Tamanho ({Math.round(activeCfg.scale * 100)}%)</span>
                  <input
                    type="range"
                    min={0.2}
                    max={5.0}
                    step={0.05}
                    value={activeCfg.scale}
                    onChange={(e) => onChangeOverlay({ ...activeCfg, scale: Number(e.target.value) })}
                  />
                </label>
                <label style={{ fontSize: '0.7rem', color: '#cbd5e1', display: 'flex', flexDirection: 'column' }}>
                  <span>Girar ({Math.round(activeCfg.rotationDeg)}°)</span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={activeCfg.rotationDeg}
                    onChange={(e) => onChangeOverlay({ ...activeCfg, rotationDeg: Number(e.target.value) })}
                  />
                </label>
                <label style={{ fontSize: '0.7rem', color: '#a7f3d0', display: 'flex', flexDirection: 'column' }}>
                  <span>Esticar Largura ({Math.round((activeCfg.scaleX ?? 1) * 100)}%)</span>
                  <input
                    type="range"
                    min={0.2}
                    max={5.0}
                    step={0.05}
                    value={activeCfg.scaleX ?? 1}
                    onChange={(e) => onChangeOverlay({ ...activeCfg, scaleX: Number(e.target.value) })}
                  />
                </label>
                <label style={{ fontSize: '0.7rem', color: '#a7f3d0', display: 'flex', flexDirection: 'column' }}>
                  <span>Esticar Altura ({Math.round((activeCfg.scaleY ?? 1) * 100)}%)</span>
                  <input
                    type="range"
                    min={0.2}
                    max={5.0}
                    step={0.05}
                    value={activeCfg.scaleY ?? 1}
                    onChange={(e) => onChangeOverlay({ ...activeCfg, scaleY: Number(e.target.value) })}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ flex: 1, fontSize: '0.71rem', padding: '5px 8px' }}
                  onClick={() =>
                    onChangeOverlay({
                      ...activeCfg,
                      fitMode: 'free',
                      scale: 1,
                      scaleX: 1,
                      scaleY: 1,
                      offsetX: 0,
                      offsetY: 0,
                      rotationDeg: 0,
                      crop: { top: 0, right: 0, bottom: 0, left: 0 },
                    })
                  }
                >
                  <RotateCcw size={12} /> Centralizar / Limpar Corte
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  data-testid={`url-overlay-remove-${surface}`}
                  style={{ flex: 1, fontSize: '0.71rem', padding: '5px 8px', color: '#fca5a5' }}
                  onClick={() => {
                    setUrlInput('');
                    setErrorMsg(null);
                    onChangeOverlay(undefined);
                  }}
                >
                  <Trash2 size={12} /> Remover URL
                </button>
              </div>
            </div>
          </details>
        </>
      ) : null}
    </div>
  );
}
