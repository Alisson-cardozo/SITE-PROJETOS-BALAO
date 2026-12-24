import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  Minus,
  Plus,
  RotateCw,
  X,
} from 'lucide-react';
import type { GomoGeometry } from '../lib/gomoWizardEngine';

export interface LequeConferirConesModalProps {
  open: boolean;
  imageSrc: string | null;
  geom: GomoGeometry;
  coneHeights: number[];
  partsPerCone: number;
  onUploadImage?: (file: File) => void;
  onConfirm: (result: {
    coneHeights: number[];
    partsPerCone: number;
    rotatedImageDataUrl?: string | null;
  }) => void;
  onClose: () => void;
}

/**
 * Rotates an image DataURL by 90, 180, or 270 degrees clockwise into a clean PNG DataURL.
 */
async function rotateImageDataUrl(src: string, deg: 0 | 90 | 180 | 270): Promise<string | null> {
  if (deg === 0) return null;
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = src;
  });
  if (!img) return null;
  const w = Math.max(1, img.naturalWidth || img.width);
  const h = Math.max(1, img.naturalHeight || img.height);
  const swap = deg === 90 || deg === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return canvas.toDataURL('image/png');
}

export function LequeConferirConesModal({
  open,
  imageSrc,
  geom,
  coneHeights,
  partsPerCone,
  onUploadImage,
  onConfirm,
  onClose,
}: LequeConferirConesModalProps) {
  const coneCount = Math.max(2, coneHeights.length);
  const totalCm = Math.max(1, geom.lengthCm);

  // Cumulative normalized cuts from bottom (0 = Boca) to top (1 = Bico), length = coneCount - 1
  const [cuts, setCuts] = useState<number[]>([]);
  const [activeCutIdx, setActiveCutIdx] = useState(0);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [rotatedPreviewSrc, setRotatedPreviewSrc] = useState<string | null>(null);
  const [sideParts, setSideParts] = useState<number>(Math.max(1, partsPerCone));
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [applying, setApplying] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const draggingCutRef = useRef<number | null>(null);
  const panningRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Sync initial cuts whenever modal opens or cone count changes
  useEffect(() => {
    if (!open) return;
    const sum = coneHeights.reduce((s, v) => s + Math.max(1, v), 0) || totalCm;
    const nextCuts: number[] = [];
    let acc = 0;
    for (let i = 0; i < coneHeights.length - 1; i++) {
      acc += Math.max(1, coneHeights[i]);
      nextCuts.push(Math.max(0.03, Math.min(0.97, acc / sum)));
    }
    setCuts(nextCuts);
    setActiveCutIdx(0);
    setRotationDeg(0);
    setRotatedPreviewSrc(null);
    setSideParts(Math.max(1, partsPerCone));
    setZoomPct(100);
    setPan({ x: 0, y: 0 });
  }, [open, coneHeights.length]);

  // Update rotated preview smoothly when user clicks "Girar 90°"
  useEffect(() => {
    if (!open || !imageSrc || rotationDeg === 0) {
      setRotatedPreviewSrc(null);
      return;
    }
    let cancelled = false;
    void rotateImageDataUrl(imageSrc, rotationDeg).then((url) => {
      if (!cancelled) setRotatedPreviewSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [open, imageSrc, rotationDeg]);

  const silhouettePath = useMemo(() => {
    const pts = geom.stations;
    if (pts.length < 2) return '';
    const maxR = Math.max(1, geom.dimensions.larguraCheioCm / 2);
    const maxZ = Math.max(1, geom.dimensions.alturaCheioCm);
    const left = pts
      .map((p, i) => {
        const x = 100 - (p.radiusCm / maxR) * 78;
        const y = 192 - (p.zCm / maxZ) * 184;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const right = pts
      .slice()
      .reverse()
      .map((p) => {
        const x = 100 + (p.radiusCm / maxR) * 78;
        const y = 192 - (p.zCm / maxZ) * 184;
        return `L${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return `${left} ${right} Z`;
  }, [geom]);

  if (!open) return null;

  const minGap = 0.035;
  const safeCutIdx = Math.max(0, Math.min(Math.max(0, cuts.length - 1), activeCutIdx));
  const lowerLimit = safeCutIdx === 0 ? minGap : cuts[safeCutIdx - 1] + minGap;
  const upperLimit = safeCutIdx >= cuts.length - 1 ? 1 - minGap : cuts[safeCutIdx + 1] - minGap;

  const updateCutValue = (idx: number, rawFrac: number) => {
    setCuts((prev) => {
      if (idx < 0 || idx >= prev.length) return prev;
      const lo = idx === 0 ? minGap : prev[idx - 1] + minGap;
      const hi = idx === prev.length - 1 ? 1 - minGap : prev[idx + 1] - minGap;
      const clamped = Math.max(lo, Math.min(hi, rawFrac));
      const next = prev.slice();
      next[idx] = clamped;
      return next;
    });
  };

  // Convert cuts -> cm heights for live readout & confirmation
  const derivedHeightsCm = (() => {
    const edges = [0, ...cuts, 1];
    const heights: number[] = [];
    for (let i = 0; i < edges.length - 1; i++) {
      heights.push(Math.max(1, (edges[i + 1] - edges[i]) * totalCm));
    }
    return heights;
  })();

  const displayImgSrc = rotatedPreviewSrc || imageSrc;

  const handlePointerMoveStage = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingCutRef.current !== null && contentRef.current) {
      const rect = contentRef.current.getBoundingClientRect();
      if (rect.height > 10) {
        const relY = (e.clientY - rect.top) / rect.height; // 0 = top (Bico), 1 = bottom (Boca)
        const fracFromBottom = 1 - relY;
        updateCutValue(draggingCutRef.current, fracFromBottom);
      }
      return;
    }
    if (panningRef.current) {
      const dx = e.clientX - panningRef.current.startX;
      const dy = e.clientY - panningRef.current.startY;
      setPan({ x: panningRef.current.origX + dx, y: panningRef.current.origY + dy });
    }
  };

  const handlePointerUpStage = () => {
    draggingCutRef.current = null;
    panningRef.current = null;
  };

  const handleWheelStage = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 15 : -15;
    setZoomPct((z) => {
      const next = Math.max(100, Math.min(400, z + delta));
      if (next === 100) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleConfirmAll = async () => {
    if (applying) return;
    setApplying(true);
    try {
      let finalRotated: string | null = rotatedPreviewSrc;
      if (!finalRotated && imageSrc && rotationDeg !== 0) {
        finalRotated = await rotateImageDataUrl(imageSrc, rotationDeg);
      }
      onConfirm({
        coneHeights: derivedHeightsCm,
        partsPerCone: Math.max(1, Math.round(sideParts) || 1),
        rotatedImageDataUrl: finalRotated,
      });
    } finally {
      setApplying(false);
    }
  };

  const isLastCut = safeCutIdx >= cuts.length - 1;
  const activeCutVal = cuts[safeCutIdx] ?? 0.5;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10010,
        background: 'rgba(3, 7, 18, 0.78)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          width: 'min(760px, 96vw)',
          maxHeight: '94vh',
          background: '#0f172a',
          border: '1px solid #263449',
          borderRadius: 16,
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.6)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#f1f5f9',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '14px 18px 10px',
            borderBottom: '1px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 700, color: '#f8fafc' }}>
              Conferir cones
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
              Comece pela boca (1). Arraste a barra azul sobre a imagem ou use o controle abaixo perto da união.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            style={{
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 8,
              color: '#cbd5e1',
              padding: 6,
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Top controls bar */}
        <div
          style={{
            padding: '10px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            borderBottom: '1px solid #1e293b',
            background: '#0b1220',
          }}
        >
          {displayImgSrc && (
            <button
              type="button"
              className="gomo-wiz-btn"
              style={{ padding: '6px 11px', fontSize: '0.8rem' }}
              onClick={() => setRotationDeg((d) => (((d + 90) % 360) as 0 | 90 | 180 | 270))}
            >
              <RotateCw size={14} />
              Girar 90° {rotationDeg > 0 ? `(${rotationDeg}°)` : ''}
            </button>
          )}

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontSize: '0.8rem',
              color: '#cbd5e1',
              margin: 0,
            }}
          >
            <span>Partes lado a lado</span>
            <input
              type="number"
              min={1}
              max={12}
              value={sideParts}
              onChange={(e) => setSideParts(Math.max(1, Math.min(12, Math.round(Number(e.target.value) || 1))))}
              style={{
                width: 64,
                padding: '5px 8px',
                borderRadius: 7,
                background: '#151f32',
                border: '1px solid #334155',
                color: '#f8fafc',
                fontWeight: 700,
                textAlign: 'center',
              }}
            />
          </label>

          {onUploadImage && (
            <label
              className="gomo-wiz-btn"
              style={{
                cursor: 'pointer',
                margin: 0,
                marginLeft: 'auto',
                padding: '6px 11px',
                fontSize: '0.78rem',
              }}
            >
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) onUploadImage(f);
                }}
              />
              <ImagePlus size={14} />
              {displayImgSrc ? 'Trocar imagem' : 'Carregar imagem do leque'}
            </label>
          )}
        </div>

        {/* Interactive Image + Draggable Bars Stage */}
        <div
          ref={stageRef}
          onWheel={handleWheelStage}
          onPointerMove={handlePointerMoveStage}
          onPointerUp={handlePointerUpStage}
          onPointerLeave={handlePointerUpStage}
          style={{
            flex: 1,
            minHeight: 310,
            maxHeight: '54vh',
            position: 'relative',
            overflow: 'hidden',
            background: '#070b14',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 14,
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          <div
            ref={contentRef}
            onPointerDown={(e) => {
              if (draggingCutRef.current !== null) return;
              if (zoomPct > 100) {
                panningRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                };
              }
            }}
            style={{
              position: 'relative',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              maxHeight: '48vh',
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoomPct / 100})`,
              transformOrigin: 'center center',
              cursor: zoomPct > 100 ? 'grab' : 'default',
            }}
          >
            {displayImgSrc ? (
              <img
                src={displayImgSrc}
                alt="Imagem do leque para conferir cones"
                draggable={false}
                style={{
                  display: 'block',
                  maxHeight: '48vh',
                  maxWidth: '100%',
                  width: 'auto',
                  height: 'auto',
                  borderRadius: 4,
                  background: '#ffffff',
                  boxShadow: '0 8px 30px rgba(0, 0, 0, 0.5)',
                }}
              />
            ) : (
              <div
                style={{
                  width: 300,
                  height: 330,
                  background: '#0d1526',
                  border: '1px dashed #334155',
                  borderRadius: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                }}
              >
                <svg viewBox="0 0 200 200" width="240" height="290" aria-hidden="true">
                  <path
                    d={silhouettePath}
                    fill="rgba(56, 189, 248, 0.08)"
                    stroke="#94a3b8"
                    strokeWidth="2"
                  />
                </svg>
                <span
                  style={{
                    position: 'absolute',
                    bottom: 8,
                    fontSize: '0.7rem',
                    color: '#64748b',
                  }}
                >
                  Sem imagem — ajustando sobre a silhueta do molde
                </span>
              </div>
            )}

            {/* Vertical guides if Partes lado a lado > 1 */}
            {sideParts > 1 &&
              Array.from({ length: sideParts - 1 }, (_, i) => (
                <div
                  key={`v-${i}`}
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${((i + 1) / sideParts) * 100}%`,
                    width: 0,
                    borderLeft: '1.5px dashed rgba(56, 189, 248, 0.55)',
                    pointerEvents: 'none',
                  }}
                />
              ))}

            {/* Numbered Cone Badges 1 (Boca) .. N (Bico) */}
            {(() => {
              const edges = [0, ...cuts, 1];
              return Array.from({ length: coneCount }, (_, coneIdx) => {
                const midFromBottom = (edges[coneIdx] + edges[coneIdx + 1]) / 2;
                const topPct = (1 - midFromBottom) * 100;
                const isTouchingActive = coneIdx === safeCutIdx || coneIdx === safeCutIdx + 1;
                return (
                  <div
                    key={`badge-${coneIdx}`}
                    style={{
                      position: 'absolute',
                      left: 6,
                      top: `${topPct}%`,
                      transform: 'translateY(-50%)',
                      minWidth: 22,
                      height: 20,
                      padding: '0 6px',
                      borderRadius: 4,
                      background: isTouchingActive ? '#0f172a' : 'rgba(15, 23, 42, 0.85)',
                      border: isTouchingActive ? '1px solid #38bdf8' : '1px solid rgba(245, 158, 11, 0.65)',
                      color: '#f8fafc',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'none',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
                    }}
                  >
                    {coneIdx + 1}
                  </div>
                );
              });
            })()}

            {/* Draggable Horizontal Division Bars */}
            {cuts.map((frac, idx) => {
              const isActive = idx === safeCutIdx;
              const topPct = (1 - frac) * 100;
              return (
                <div
                  key={`cut-${idx}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setActiveCutIdx(idx);
                    draggingCutRef.current = idx;
                    (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
                  }}
                  title={`Arraste para ajustar a divisão entre Cone ${idx + 1} e Cone ${idx + 2}`}
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: `${topPct}%`,
                    height: 18,
                    transform: 'translateY(-50%)',
                    cursor: 'ns-resize',
                    display: 'flex',
                    alignItems: 'center',
                    zIndex: isActive ? 6 : 4,
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: isActive ? 2.5 : 1.5,
                      background: isActive ? '#38bdf8' : 'rgba(245, 158, 11, 0.85)',
                      boxShadow: isActive
                        ? '0 0 8px rgba(56, 189, 248, 0.85)'
                        : '0 0 4px rgba(0, 0, 0, 0.5)',
                    }}
                  />
                  {isActive && (
                    <span
                      style={{
                        position: 'absolute',
                        right: 6,
                        padding: '1px 7px',
                        borderRadius: 999,
                        background: '#0ea5e9',
                        color: '#082f49',
                        fontSize: '0.67rem',
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
                      }}
                    >
                      ↕ Divisão {idx + 1}/{idx + 2}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Zoom Toolbar */}
        <div
          style={{
            padding: '10px 18px 6px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
            borderTop: '1px solid #1e293b',
            background: '#0d1526',
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="gomo-wiz-btn"
              style={{ padding: '5px 10px' }}
              onClick={() =>
                setZoomPct((z) => {
                  const next = Math.max(100, z - 25);
                  if (next === 100) setPan({ x: 0, y: 0 });
                  return next;
                })
              }
              title="Diminuir zoom"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className="gomo-wiz-btn"
              style={{ padding: '5px 14px', fontSize: '0.8rem', minWidth: 118 }}
              onClick={() => {
                setZoomPct(100);
                setPan({ x: 0, y: 0 });
              }}
            >
              {zoomPct}% · Ajustar
            </button>
            <button
              type="button"
              className="gomo-wiz-btn"
              style={{ padding: '5px 10px' }}
              onClick={() => setZoomPct((z) => Math.min(400, z + 25))}
              title="Aumentar zoom"
            >
              <Plus size={14} />
            </button>
          </div>
          <span style={{ fontSize: '0.73rem', color: '#94a3b8', textAlign: 'center' }}>
            Use a roda do mouse para ampliar. Arraste a imagem para mover ou arraste a barra azul para ajustar a divisão.
          </span>
        </div>

        {/* Active Cone Slider + Footer Actions */}
        <div
          style={{
            padding: '10px 18px 16px',
            background: '#0f172a',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              fontSize: '0.82rem',
            }}
          >
            <strong style={{ color: '#f8fafc' }}>
              Cone {safeCutIdx + 1} de {coneCount} · aproxime a barra da união
            </strong>
            <span style={{ color: '#7dd3fc', fontVariantNumeric: 'tabular-nums', fontSize: '0.78rem' }}>
              Cone {safeCutIdx + 1}: {Math.round(derivedHeightsCm[safeCutIdx] ?? 0)} cm · Cone{' '}
              {safeCutIdx + 2}: {Math.round(derivedHeightsCm[safeCutIdx + 1] ?? 0)} cm
            </span>
          </div>

          <input
            type="range"
            min={Math.round(lowerLimit * 1000)}
            max={Math.round(upperLimit * 1000)}
            value={Math.round(activeCutVal * 1000)}
            onChange={(e) => updateCutValue(safeCutIdx, Number(e.target.value) / 1000)}
            style={{ width: '100%', accentColor: '#f59e0b' }}
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              paddingTop: 4,
            }}
          >
            <button
              type="button"
              className="gomo-wiz-btn"
              style={{ minWidth: 105 }}
              onClick={() => {
                if (safeCutIdx > 0) setActiveCutIdx(safeCutIdx - 1);
                else onClose();
              }}
            >
              <ArrowLeft size={14} />
              Voltar
            </button>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {cuts.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveCutIdx(idx)}
                  title={`Ir para divisão do Cone ${idx + 1}`}
                  style={{
                    width: idx === safeCutIdx ? 22 : 8,
                    height: 8,
                    borderRadius: 999,
                    border: 'none',
                    padding: 0,
                    background: idx === safeCutIdx ? '#f59e0b' : '#334155',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                />
              ))}
            </div>

            {!isLastCut ? (
              <button
                type="button"
                className="gomo-wiz-btn primary"
                style={{ minWidth: 145 }}
                onClick={() => setActiveCutIdx((i) => Math.min(cuts.length - 1, i + 1))}
              >
                Próximo cone
                <ArrowRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="gomo-wiz-btn primary"
                disabled={applying}
                style={{ minWidth: 165 }}
                onClick={() => void handleConfirmAll()}
              >
                <Check size={15} />
                {applying ? 'Aplicando...' : 'Aplicar cones'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
