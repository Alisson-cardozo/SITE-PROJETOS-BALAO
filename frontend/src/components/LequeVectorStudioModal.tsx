import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Combine,
  ImagePlus,
  Layers,
  Loader2,
  Maximize2,
  Palette,
  PenTool,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { mergeTwoFanImages, type SubtoneCleanupLevel } from '../lib/lequeEngine';

export type FanArtViewMode = 'color' | 'outline' | 'both';

export interface LequeVectorStudioModalProps {
  open: boolean;
  originalSrc: string | null;
  processedSrc: string | null;
  vectorizing: boolean;
  subtoneCleanup: SubtoneCleanupLevel;
  viewMode: FanArtViewMode;
  colorCount: number;
  smoothness: number;
  outlineWidth: number;
  palette: string[];
  colorOverrides: Record<number, string>;
  vectorPathsCount: number;
  consumingCredit: boolean;
  creditError: string | null;
  onUploadSingleFile: (file: File) => Promise<void>;
  onApplyMergedDataUrl: (dataUrl: string) => Promise<void>;
  onChangeSubtoneCleanup: (level: SubtoneCleanupLevel) => void;
  onChangeViewMode: (mode: FanArtViewMode) => void;
  onChangeColorCount: (n: number) => void;
  onChangeSmoothness: (n: number) => void;
  onChangeOutlineWidth: (n: number) => void;
  onChangeColorOverrides: (
    updater: Record<number, string> | ((prev: Record<number, string>) => Record<number, string>)
  ) => void;
  onClose: () => void;
  onApplyToMold: () => void;
  onReviewCones?: () => void;
}

const SUBTONE_OPTIONS: Array<{ id: SubtoneCleanupLevel; label: string; hint: string }> = [
  { id: 'original', label: 'Original', hint: 'Preserva mais variações e detalhes finos' },
  { id: 'leve', label: 'Leve', hint: 'Remove ruído leve mantendo quase todos os tons' },
  { id: 'medio', label: 'Médio', hint: 'Equilibrado — limpa sombras e agrupa tons parecidos' },
  { id: 'forte', label: 'Forte', hint: 'Cores bem chapadas para recorte limpo de seda' },
];

export function LequeVectorStudioModal({
  open,
  originalSrc,
  processedSrc,
  vectorizing,
  subtoneCleanup,
  viewMode,
  colorCount,
  smoothness,
  outlineWidth,
  palette,
  colorOverrides,
  vectorPathsCount,
  consumingCredit,
  creditError,
  onUploadSingleFile,
  onApplyMergedDataUrl,
  onChangeSubtoneCleanup,
  onChangeViewMode,
  onChangeColorCount,
  onChangeSmoothness,
  onChangeOutlineWidth,
  onChangeColorOverrides,
  onClose,
  onApplyToMold,
  onReviewCones,
}: LequeVectorStudioModalProps) {
  const [zoomPct, setZoomPct] = useState(100);
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [pairMode, setPairMode] = useState(false);
  const [upperSrc, setUpperSrc] = useState<string | null>(null);
  const [lowerSrc, setLowerSrc] = useState<string | null>(null);
  const [rotUpper, setRotUpper] = useState(false);
  const [rotLower, setRotLower] = useState(false);
  const [mergingPair, setMergingPair] = useState(false);
  const [showFineTuning, setShowFineTuning] = useState(false);

  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef(false);

  useEffect(() => {
    if (!originalSrc) {
      setImgDims(null);
      return;
    }
    const img = new Image();
    img.onload = () => setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = originalSrc;
  }, [originalSrc]);

  if (!open) return null;

  const syncScroll = (source: 'left' | 'right') => {
    if (syncingScrollRef.current) return;
    const from = source === 'left' ? leftPaneRef.current : rightPaneRef.current;
    const to = source === 'left' ? rightPaneRef.current : leftPaneRef.current;
    if (!from || !to) return;
    syncingScrollRef.current = true;
    to.scrollLeft = from.scrollLeft;
    to.scrollTop = from.scrollTop;
    window.requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  };

  const readFileAsDataUrl = (file: File, cb: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') cb(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleMergePair = async () => {
    if (!upperSrc || !lowerSrc || mergingPair) return;
    setMergingPair(true);
    try {
      const merged = await mergeTwoFanImages(upperSrc, lowerSrc, {
        rotateUpper180: rotUpper,
        rotateLower180: rotLower,
      });
      if (merged) {
        await onApplyMergedDataUrl(merged);
        setPairMode(false);
      }
    } finally {
      setMergingPair(false);
    }
  };

  const activeSubtone = SUBTONE_OPTIONS.find((s) => s.id === subtoneCleanup) ?? SUBTONE_OPTIONS[2];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: '#070b14',
        display: 'flex',
        flexDirection: 'column',
        color: '#f1f5f9',
      }}
    >
      {/* Top Header */}
      <header
        style={{
          height: 54,
          flexShrink: 0,
          background: '#0f172a',
          borderBottom: '1px solid #1e293b',
          padding: '0 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            className="gomo-wiz-btn"
            style={{ padding: '6px 12px', fontSize: '0.82rem' }}
            onClick={onClose}
          >
            <ArrowLeft size={14} />
            Voltar
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} color="#f59e0b" />
            <strong style={{ fontSize: '0.96rem', color: '#f8fafc' }}>
              Estúdio de Vetorização do Leque
            </strong>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {originalSrc && (
            <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
              {vectorizing
                ? 'Vetorizando curvas...'
                : `${palette.length} cores · ${vectorPathsCount.toLocaleString('pt-BR')} traços`}
            </span>
          )}
          <button
            type="button"
            className="gomo-wiz-btn primary"
            disabled={!originalSrc || vectorizing}
            style={{ padding: '7px 16px', fontSize: '0.84rem' }}
            onClick={onApplyToMold}
          >
            Aplicar no molde
            <ArrowRight size={15} />
          </button>
        </div>
      </header>

      {/* Main Split */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: '300px minmax(0, 1fr)',
          overflow: 'hidden',
        }}
      >
        {/* Left Controls */}
        <aside
          style={{
            background: '#0d1424',
            borderRight: '1px solid #1e293b',
            padding: 14,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {/* Upload buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label
              className="gomo-wiz-btn primary"
              style={{
                cursor: consumingCredit ? 'wait' : 'pointer',
                justifyContent: 'center',
                padding: '10px 12px',
                fontSize: '0.84rem',
              }}
            >
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                disabled={consumingCredit}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void onUploadSingleFile(f);
                }}
              />
              {consumingCredit ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
              {originalSrc ? 'Trocar imagem única' : 'Enviar imagem única'}
            </label>

            <button
              type="button"
              className={`gomo-wiz-btn ${pairMode ? 'amber' : ''}`}
              style={{ justifyContent: 'center', padding: '9px 12px', fontSize: '0.82rem' }}
              onClick={() => setPairMode((p) => !p)}
            >
              <Combine size={15} />
              Enviar dois arquivos (Cima + Baixo)
            </button>

            {creditError && (
              <small style={{ color: '#fca5a5', fontSize: '0.74rem' }}>{creditError}</small>
            )}
          </div>

          {/* 2-file stitcher drawer */}
          {pairMode && (
            <div
              style={{
                background: '#09101d',
                border: '1px solid #263449',
                borderRadius: 10,
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ fontSize: '0.78rem', color: '#7dd3fc' }}>
                Unir 2 partes do leque
              </strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, alignItems: 'center' }}>
                <label className="gomo-wiz-btn" style={{ cursor: 'pointer', fontSize: '0.75rem', margin: 0 }}>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) readFileAsDataUrl(f, setUpperSrc);
                    }}
                  />
                  <ImagePlus size={13} />
                  {upperSrc ? 'Cima ✓ (trocar)' : '1. Leque de cima'}
                </label>
                <button
                  type="button"
                  className={`gomo-wiz-btn ${rotUpper ? 'amber' : ''}`}
                  title="Girar parte de cima 180°"
                  style={{ padding: '6px 8px', fontSize: '0.72rem' }}
                  onClick={() => setRotUpper((v) => !v)}
                >
                  <RotateCw size={12} />
                  180°
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, alignItems: 'center' }}>
                <label className="gomo-wiz-btn" style={{ cursor: 'pointer', fontSize: '0.75rem', margin: 0 }}>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) readFileAsDataUrl(f, setLowerSrc);
                    }}
                  />
                  <ImagePlus size={13} />
                  {lowerSrc ? 'Baixo ✓ (trocar)' : '2. Leque de baixo'}
                </label>
                <button
                  type="button"
                  className={`gomo-wiz-btn ${rotLower ? 'amber' : ''}`}
                  title="Girar parte de baixo 180°"
                  style={{ padding: '6px 8px', fontSize: '0.72rem' }}
                  onClick={() => setRotLower((v) => !v)}
                >
                  <RotateCw size={12} />
                  180°
                </button>
              </div>

              <button
                type="button"
                className="gomo-wiz-btn primary"
                disabled={!upperSrc || !lowerSrc || mergingPair}
                style={{ fontSize: '0.78rem', padding: '8px 10px' }}
                onClick={() => void handleMergePair()}
              >
                {mergingPair ? <Loader2 size={14} className="spin" /> : <Combine size={14} />}
                Juntar e vetorizar
              </button>
            </div>
          )}

          {/* Limpeza de subtons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: '0.76rem', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Limpeza de subtons
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>
              {SUBTONE_OPTIONS.map((opt) => {
                const active = subtoneCleanup === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeSubtoneCleanup(opt.id)}
                    style={{
                      padding: '7px 4px',
                      borderRadius: 7,
                      border: active ? '1px solid #f59e0b' : '1px solid #263449',
                      background: active ? 'rgba(245, 158, 11, 0.2)' : '#111a2e',
                      color: active ? '#fcd34d' : '#cbd5e1',
                      fontSize: '0.74rem',
                      fontWeight: active ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <small style={{ fontSize: '0.72rem', color: '#94a3b8', lineHeight: 1.35 }}>
              {activeSubtone.hint}
            </small>
          </div>

          {/* Visualização */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: '0.76rem', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Visualização
            </span>
            {(
              [
                { id: 'color', label: 'Cores da arte', icon: Palette },
                { id: 'outline', label: 'Contornos da arte (risco)', icon: PenTool },
                { id: 'both', label: 'Cores + contornos', icon: Layers },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeViewMode(id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '9px 11px',
                    borderRadius: 8,
                    border: active ? '1px solid #38bdf8' : '1px solid #1e293b',
                    background: active ? 'rgba(56, 189, 248, 0.14)' : '#111a2e',
                    color: active ? '#e0f2fe' : '#cbd5e1',
                    fontSize: '0.8rem',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Icon size={15} color={active ? '#38bdf8' : '#94a3b8'} />
                    {label}
                  </span>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: active ? '#38bdf8' : '#334155',
                    }}
                  />
                </button>
              );
            })}
          </div>

          {/* Detected silk colors (click to swap or hide background) */}
          {palette.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.74rem', color: '#94a3b8', fontWeight: 600 }}>
                  Cores detectadas ({palette.length})
                </span>
                {Object.keys(colorOverrides).length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeColorOverrides({})}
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
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {palette.map((hex, idx) => {
                  const override = colorOverrides[idx];
                  const isHidden = override === 'transparent';
                  const activeHex = !isHidden && override ? override : hex;
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 3,
                        padding: '2px 4px',
                        borderRadius: 6,
                        background: '#09101d',
                        border: '1px solid #243247',
                      }}
                    >
                      <input
                        type="color"
                        value={activeHex}
                        disabled={isHidden}
                        title={`Trocar cor ${idx + 1}`}
                        onChange={(e) =>
                          onChangeColorOverrides((prev) => ({
                            ...prev,
                            [idx]: e.target.value,
                          }))
                        }
                        style={{
                          width: 20,
                          height: 20,
                          border: 'none',
                          padding: 0,
                          background: 'transparent',
                          cursor: isHidden ? 'not-allowed' : 'pointer',
                          opacity: isHidden ? 0.3 : 1,
                        }}
                      />
                      <button
                        type="button"
                        title={isHidden ? 'Mostrar cor' : 'Ocultar cor (ex.: fundo branco)'}
                        onClick={() =>
                          onChangeColorOverrides((prev) => {
                            const next = { ...prev };
                            if (next[idx] === 'transparent') delete next[idx];
                            else next[idx] = 'transparent';
                            return next;
                          })
                        }
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: isHidden ? '#f87171' : '#94a3b8',
                          fontSize: '0.68rem',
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

          {/* Collapsible fine tuning */}
          <div style={{ borderTop: '1px solid #1e293b', paddingTop: 10 }}>
            <button
              type="button"
              onClick={() => setShowFineTuning((v) => !v)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'transparent',
                border: 'none',
                color: '#94a3b8',
                fontSize: '0.76rem',
                fontWeight: 600,
                cursor: 'pointer',
                padding: '2px 0',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <SlidersHorizontal size={13} />
                Ajuste fino (cores / traço)
              </span>
              <span>{showFineTuning ? '▲' : '▼'}</span>
            </button>

            {showFineTuning && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                <div className="gomo-wiz-field">
                  <label>Limite de cores: {colorCount}</label>
                  <input
                    type="range"
                    min={2}
                    max={20}
                    value={colorCount}
                    onChange={(e) => {
                      onChangeColorCount(Number(e.target.value));
                      onChangeColorOverrides({});
                    }}
                  />
                </div>
                <div className="gomo-wiz-field">
                  <label>Suavização do risco: {smoothness.toFixed(1)}</label>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.5}
                    value={smoothness}
                    onChange={(e) => onChangeSmoothness(Number(e.target.value))}
                  />
                </div>
                {(viewMode === 'outline' || viewMode === 'both') && (
                  <div className="gomo-wiz-field">
                    <label>Espessura do contorno: {outlineWidth} px</label>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={outlineWidth}
                      onChange={(e) => onChangeOutlineWidth(Number(e.target.value))}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ marginTop: 'auto', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 7 }}>
            {onReviewCones && originalSrc && (
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ width: '100%', padding: '9px 12px', fontSize: '0.82rem' }}
                onClick={onReviewCones}
              >
                <SlidersHorizontal size={14} />
                Revisar cones
              </button>
            )}
            <button
              type="button"
              className="gomo-wiz-btn primary"
              disabled={!originalSrc || vectorizing}
              style={{ width: '100%', padding: '11px 14px', fontSize: '0.88rem' }}
              onClick={onApplyToMold}
            >
              Aplicar no molde
              <ArrowRight size={15} />
            </button>
          </div>
        </aside>

        {/* Right Side-by-Side Comparison Workspace */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            minHeight: 0,
            background: '#080d17',
          }}
        >
          {/* Zoom toolbar */}
          <div
            style={{
              height: 44,
              flexShrink: 0,
              padding: '0 14px',
              background: '#0c1322',
              borderBottom: '1px solid #1e293b',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: '0.78rem', color: '#cbd5e1', fontWeight: 600 }}>
              Zoom <strong style={{ color: '#f59e0b' }}>{zoomPct}%</strong>
            </span>
            <input
              type="range"
              min={100}
              max={400}
              step={10}
              value={zoomPct}
              onChange={(e) => setZoomPct(Number(e.target.value))}
              style={{ width: 170, accentColor: '#f59e0b' }}
            />
            <button
              type="button"
              className="gomo-wiz-btn"
              style={{ padding: '4px 10px', fontSize: '0.74rem' }}
              onClick={() => setZoomPct(100)}
            >
              <Maximize2 size={12} />
              Enquadrar
            </button>
            <span style={{ fontSize: '0.73rem', color: '#64748b', marginLeft: 'auto' }}>
              {imgDims ? `Original: ${imgDims.w} × ${imgDims.h} px` : 'Envie uma imagem para começar'}
            </span>
          </div>

          {!originalSrc ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                padding: 24,
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 16,
                  background: 'rgba(56, 189, 248, 0.1)',
                  border: '1px solid rgba(56, 189, 248, 0.25)',
                  display: 'grid',
                  placeItems: 'center',
                  color: '#38bdf8',
                }}
              >
                <Upload size={28} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#f8fafc' }}>
                Envie a imagem do seu leque para vetorizar
              </h3>
              <p style={{ margin: 0, maxWidth: 420, fontSize: '0.84rem', color: '#94a3b8' }}>
                Você verá o <strong>Leque original</strong> à esquerda e o <strong>Leque vetorizado</strong> à direita lado a lado antes de aplicar no molde.
              </p>
            </div>
          ) : (
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
                padding: 10,
              }}
            >
              {/* Left pane: Original */}
              <section
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  minWidth: 0,
                  minHeight: 0,
                  background: '#0f172a',
                  border: '1px solid #1e293b',
                  borderRadius: 10,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '8px 12px',
                    borderBottom: '1px solid #1e293b',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: '#e2e8f0',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>Leque original</span>
                  {imgDims && (
                    <span style={{ color: '#64748b', fontWeight: 500 }}>
                      {imgDims.w} × {imgDims.h} px
                    </span>
                  )}
                </div>
                <div
                  ref={leftPaneRef}
                  onScroll={() => syncScroll('left')}
                  style={{
                    flex: 1,
                    overflow: 'auto',
                    padding: 14,
                    display: 'flex',
                    alignItems: zoomPct === 100 ? 'center' : 'flex-start',
                    justifyContent: zoomPct === 100 ? 'center' : 'flex-start',
                    background: '#0b1120',
                  }}
                >
                  <img
                    src={originalSrc}
                    alt="Leque original"
                    style={{
                      width: zoomPct === 100 ? 'auto' : `${zoomPct}%`,
                      maxWidth: zoomPct === 100 ? '100%' : 'none',
                      maxHeight: zoomPct === 100 ? '100%' : 'none',
                      objectFit: 'contain',
                      borderRadius: 6,
                      background: '#ffffff',
                    }}
                  />
                </div>
              </section>

              {/* Right pane: Vectorized */}
              <section
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  minWidth: 0,
                  minHeight: 0,
                  background: '#0f172a',
                  border: '1px solid #1e293b',
                  borderRadius: 10,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '8px 12px',
                    borderBottom: '1px solid #1e293b',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: '#e2e8f0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span>Leque vetorizado</span>
                  <span style={{ fontSize: '0.73rem', color: vectorizing ? '#f59e0b' : '#4ade80' }}>
                    {vectorizing ? 'Processando...' : `Subtons: ${activeSubtone.label}`}
                  </span>
                </div>
                <div
                  ref={rightPaneRef}
                  onScroll={() => syncScroll('right')}
                  style={{
                    flex: 1,
                    position: 'relative',
                    overflow: 'auto',
                    padding: 14,
                    display: 'flex',
                    alignItems: zoomPct === 100 ? 'center' : 'flex-start',
                    justifyContent: zoomPct === 100 ? 'center' : 'flex-start',
                    background: '#0b1120',
                  }}
                >
                  {vectorizing && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'rgba(8, 13, 23, 0.55)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        zIndex: 4,
                        fontSize: '0.86rem',
                        color: '#fcd34d',
                        fontWeight: 600,
                      }}
                    >
                      <Loader2 size={18} className="spin" />
                      Vetorizando curvas do leque...
                    </div>
                  )}
                  <img
                    src={processedSrc || originalSrc}
                    alt="Leque vetorizado"
                    style={{
                      width: zoomPct === 100 ? 'auto' : `${zoomPct}%`,
                      maxWidth: zoomPct === 100 ? '100%' : 'none',
                      maxHeight: zoomPct === 100 ? '100%' : 'none',
                      objectFit: 'contain',
                      borderRadius: 6,
                      background: '#ffffff',
                    }}
                  />
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
