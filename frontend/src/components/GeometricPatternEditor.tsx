import { useState } from 'react';
import { FlipHorizontal2, FlipVertical2, RotateCw, Trash2, Undo2, X } from 'lucide-react';
import {
  getPresetNormalizedSegments,
  TACO_PATTERN_CATALOG,
  type CustomPatternSegment,
  type TacoPatternId,
} from '../lib/gomoWizardEngine';

interface GeometricPatternEditorProps {
  open: boolean;
  currentPattern: TacoPatternId;
  segments: CustomPatternSegment[];
  rotation: 0 | 90 | 180 | 270;
  mirrorX: boolean;
  mirrorY: boolean;
  onChangeSegments: (next: CustomPatternSegment[]) => void;
  onRotate: () => void;
  onToggleMirrorX: () => void;
  onToggleMirrorY: () => void;
  onClose: () => void;
}

const GRID_STEPS = [0, 0.25, 0.5, 0.75, 1];

function sameSeg(a: CustomPatternSegment, b: CustomPatternSegment): boolean {
  const eps = 1e-4;
  const fwd =
    Math.abs(a.u0 - b.u0) < eps &&
    Math.abs(a.v0 - b.v0) < eps &&
    Math.abs(a.u1 - b.u1) < eps &&
    Math.abs(a.v1 - b.v1) < eps;
  const rev =
    Math.abs(a.u0 - b.u1) < eps &&
    Math.abs(a.v0 - b.v1) < eps &&
    Math.abs(a.u1 - b.u0) < eps &&
    Math.abs(a.v1 - b.v0) < eps;
  return fwd || rev;
}

function applyTransformPt(
  u: number,
  v: number,
  rotation: 0 | 90 | 180 | 270,
  mirrorX: boolean,
  mirrorY: boolean
): [number, number] {
  const nu = mirrorX ? 1 - u : u;
  const nv = mirrorY ? 1 - v : v;
  if (rotation === 90) return [nv, 1 - nu];
  if (rotation === 180) return [1 - nu, 1 - nv];
  if (rotation === 270) return [1 - nv, nu];
  return [nu, nv];
}

export function GeometricPatternEditor({
  open,
  currentPattern,
  segments,
  rotation,
  mirrorX,
  mirrorY,
  onChangeSegments,
  onRotate,
  onToggleMirrorX,
  onToggleMirrorY,
  onClose,
}: GeometricPatternEditorProps) {
  const [startPt, setStartPt] = useState<[number, number] | null>(null);
  const [symH, setSymH] = useState<boolean>(false);
  const [symV, setSymV] = useState<boolean>(false);
  const [hoverPt, setHoverPt] = useState<[number, number] | null>(null);

  if (!open) return null;

  const pad = 26;
  const size = 220;
  const toSvgX = (u: number) => pad + u * size;
  const toSvgY = (v: number) => pad + (1 - v) * size;

  const addSegmentWithSymmetry = (u0: number, v0: number, u1: number, v1: number) => {
    if (Math.abs(u0 - u1) < 1e-4 && Math.abs(v0 - v1) < 1e-4) return;
    const candidates: CustomPatternSegment[] = [{ u0, v0, u1, v1, tone: 'primary' }];
    if (symH) {
      candidates.push({ u0: 1 - u0, v0, u1: 1 - u1, v1, tone: 'secondary' });
    }
    if (symV) {
      candidates.push({ u0, v0: 1 - v0, u1, v1: 1 - v1, tone: 'secondary' });
    }
    if (symH && symV) {
      candidates.push({ u0: 1 - u0, v0: 1 - v0, u1: 1 - u1, v1: 1 - v1, tone: 'primary' });
    }

    const next = [...segments];
    for (const cand of candidates) {
      if (!next.some((existing) => sameSeg(existing, cand))) {
        next.push(cand);
      }
    }
    onChangeSegments(next);
  };

  const handlePointClick = (u: number, v: number) => {
    if (!startPt) {
      setStartPt([u, v]);
      return;
    }
    if (Math.abs(startPt[0] - u) < 1e-4 && Math.abs(startPt[1] - v) < 1e-4) {
      setStartPt(null);
      return;
    }
    addSegmentWithSymmetry(startPt[0], startPt[1], u, v);
    setStartPt(null);
  };

  const handleRemoveSegment = (idx: number) => {
    onChangeSegments(segments.filter((_, i) => i !== idx));
  };

  const handleUndo = () => {
    if (segments.length === 0) return;
    onChangeSegments(segments.slice(0, -1));
  };

  const handleLoadPreset = (presetId: TacoPatternId) => {
    if (presetId === 'custom') return;
    onChangeSegments(getPresetNormalizedSegments(presetId, 0, 0));
    setStartPt(null);
  };

  // Check border alignment points so the user sees exact cone-to-cone matching
  const borderEdgePoints = new Set<string>();
  for (const seg of segments) {
    const pts: Array<[number, number]> = [
      [seg.u0, seg.v0],
      [seg.u1, seg.v1],
    ];
    for (const [u, v] of pts) {
      if (u === 0 || u === 1 || v === 0 || v === 1) {
        borderEdgePoints.add(`${u},${v}`);
      }
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 110,
        background: 'rgba(2, 6, 23, 0.84)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 14,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: 'min(760px, 100%)',
          maxHeight: '92vh',
          overflowY: 'auto',
          background: '#0f172a',
          border: '1px solid #334155',
          borderRadius: 14,
          padding: 18,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          color: '#e2e8f0',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#f8fafc' }}>
              Criar / Editar Desenho Geométrico no Cone
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
              Clique em 2 pontos da grade para traçar uma linha (ou clique numa linha para apagar). Os pontos da borda
              garantem encaixe perfeito entre os cones e gomos.
            </p>
          </div>
          <button type="button" className="gomo-wiz-btn" onClick={onClose} style={{ padding: '6px 10px' }}>
            <X size={16} /> Fechar
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 16,
            alignItems: 'start',
          }}
        >
          {/* Interactive 5x5 snap tile editor */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
            <svg
              viewBox={`0 0 ${size + pad * 2} ${size + pad * 2}`}
              style={{
                width: '100%',
                maxWidth: 280,
                background: '#0b1220',
                borderRadius: 10,
                border: '1px solid #263449',
                cursor: 'crosshair',
                userSelect: 'none',
              }}
            >
              {/* Outer alignment frame (cone/gomo join border) */}
              <rect
                x={pad}
                y={pad}
                width={size}
                height={size}
                fill="#0f172a"
                stroke="#38bdf8"
                strokeWidth={1.6}
                strokeDasharray="4 3"
              />

              {/* Subtle 5x5 snap alignment guide lines */}
              {GRID_STEPS.slice(1, -1).map((t) => (
                <g key={t}>
                  <line
                    x1={toSvgX(t)}
                    y1={pad}
                    x2={toSvgX(t)}
                    y2={pad + size}
                    stroke="#1e293b"
                    strokeWidth={1}
                  />
                  <line
                    x1={pad}
                    y1={toSvgY(t)}
                    x2={pad + size}
                    y2={toSvgY(t)}
                    stroke="#1e293b"
                    strokeWidth={1}
                  />
                </g>
              ))}

              {/* Drawn segments (click to delete) */}
              {segments.map((seg, idx) => (
                <g key={idx} style={{ cursor: 'pointer' }} onClick={() => handleRemoveSegment(idx)}>
                  <line
                    x1={toSvgX(seg.u0)}
                    y1={toSvgY(seg.v0)}
                    x2={toSvgX(seg.u1)}
                    y2={toSvgY(seg.v1)}
                    stroke="transparent"
                    strokeWidth={12}
                  />
                  <line
                    x1={toSvgX(seg.u0)}
                    y1={toSvgY(seg.v0)}
                    x2={toSvgX(seg.u1)}
                    y2={toSvgY(seg.v1)}
                    stroke={seg.tone === 'secondary' ? '#38bdf8' : '#f59e0b'}
                    strokeWidth={2.8}
                    strokeLinecap="round"
                  />
                </g>
              ))}

              {/* Live preview rubber-band line */}
              {startPt && hoverPt && (
                <line
                  x1={toSvgX(startPt[0])}
                  y1={toSvgY(startPt[1])}
                  x2={toSvgX(hoverPt[0])}
                  y2={toSvgY(hoverPt[1])}
                  stroke="#34d399"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  pointerEvents="none"
                />
              )}

              {/* 5x5 clickable snap points */}
              {GRID_STEPS.map((u) =>
                GRID_STEPS.map((v) => {
                  const isStart = startPt && startPt[0] === u && startPt[1] === v;
                  const isBorder = u === 0 || u === 1 || v === 0 || v === 1;
                  const isActiveBorder = borderEdgePoints.has(`${u},${v}`);
                  return (
                    <circle
                      key={`${u}-${v}`}
                      cx={toSvgX(u)}
                      cy={toSvgY(v)}
                      r={isStart ? 7 : isBorder ? 5.2 : 4.2}
                      fill={
                        isStart
                          ? '#34d399'
                          : isActiveBorder
                          ? '#fbbf24'
                          : isBorder
                          ? '#38bdf8'
                          : '#64748b'
                      }
                      stroke="#0b1220"
                      strokeWidth={1.5}
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHoverPt([u, v])}
                      onMouseLeave={() => setHoverPt(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePointClick(u, v);
                      }}
                    />
                  );
                })
              )}

              <text x={pad + size / 2} y={15} textAnchor="middle" fill="#38bdf8" fontSize="9.5" fontWeight="600">
                Encaixe superior (próximo cone)
              </text>
              <text
                x={pad + size / 2}
                y={pad + size + 17}
                textAnchor="middle"
                fill="#38bdf8"
                fontSize="9.5"
                fontWeight="600"
              >
                Encaixe inferior (cone anterior)
              </text>
            </svg>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" className="gomo-wiz-btn" onClick={onRotate} title="Girar desenho 90°">
                <RotateCw size={14} /> Girar 90° ({rotation}°)
              </button>
              <button
                type="button"
                className={`gomo-wiz-btn ${mirrorX ? 'amber' : ''}`}
                onClick={onToggleMirrorX}
                title="Espelhar na horizontal"
              >
                <FlipHorizontal2 size={14} /> Espelhar ↔
              </button>
              <button
                type="button"
                className={`gomo-wiz-btn ${mirrorY ? 'amber' : ''}`}
                onClick={onToggleMirrorY}
                title="Espelhar na vertical"
              >
                <FlipVertical2 size={14} /> Espelhar ↕
              </button>
            </div>
          </div>

          {/* Right column: seamless 3x3 preview + symmetry + base presets */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <span style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', marginBottom: 6 }}>
                Prévia de encaixe contínuo (3 × 3 tacos nos cones):
              </span>
              <svg
                viewBox="0 0 180 180"
                style={{
                  width: 170,
                  height: 170,
                  background: '#0b1220',
                  borderRadius: 8,
                  border: '1px solid #263449',
                  display: 'block',
                }}
              >
                {[0, 1, 2].map((r) =>
                  [0, 1, 2].map((c) => {
                    const cell = 60;
                    const ox = c * cell;
                    const oy = (2 - r) * cell;
                    return (
                      <g key={`${r}-${c}`}>
                        <rect x={ox} y={oy} width={cell} height={cell} fill="none" stroke="#1e293b" strokeWidth={0.8} />
                        {segments.map((seg, idx) => {
                          const [u0, v0] = applyTransformPt(seg.u0, seg.v0, rotation, mirrorX, mirrorY);
                          const [u1, v1] = applyTransformPt(seg.u1, seg.v1, rotation, mirrorX, mirrorY);
                          return (
                            <line
                              key={idx}
                              x1={ox + u0 * cell}
                              y1={oy + (1 - v0) * cell}
                              x2={ox + u1 * cell}
                              y2={oy + (1 - v1) * cell}
                              stroke={seg.tone === 'secondary' ? '#38bdf8' : '#f59e0b'}
                              strokeWidth={1.6}
                              strokeLinecap="round"
                            />
                          );
                        })}
                      </g>
                    );
                  })
                )}
              </svg>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1' }}>
                Simetria automática ao desenhar:
              </span>
              <label className="gomo-wiz-check" style={{ fontSize: '0.77rem' }}>
                <input type="checkbox" checked={symH} onChange={(e) => setSymH(e.target.checked)} />
                Espelhar traço na horizontal (esquerda ↔ direita)
              </label>
              <label className="gomo-wiz-check" style={{ fontSize: '0.77rem' }}>
                <input type="checkbox" checked={symV} onChange={(e) => setSymV(e.target.checked)} />
                Espelhar traço na vertical (cima ↕ baixo)
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1' }}>
                Carregar um modelo base para modificar:
              </span>
              <select
                value={currentPattern === 'custom' ? '' : currentPattern}
                onChange={(e) => {
                  if (e.target.value) handleLoadPreset(e.target.value as TacoPatternId);
                }}
                style={{
                  background: '#0b1220',
                  border: '1px solid #334155',
                  borderRadius: 6,
                  color: '#e2e8f0',
                  padding: '6px 8px',
                  fontSize: '0.78rem',
                }}
              >
                <option value="">Escolha um padrão para editar...</option>
                {TACO_PATTERN_CATALOG.filter((p) => p.id !== 'custom').map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.desc}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="gomo-wiz-btn"
                disabled={segments.length === 0}
                onClick={handleUndo}
              >
                <Undo2 size={14} /> Desfazer linha
              </button>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ color: '#fca5a5' }}
                disabled={segments.length === 0}
                onClick={() => {
                  onChangeSegments([]);
                  setStartPt(null);
                }}
              >
                <Trash2 size={14} /> Limpar tudo
              </button>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, borderTop: '1px solid #1e293b', paddingTop: 12 }}>
          <button type="button" className="gomo-wiz-btn primary" onClick={onClose}>
            Aplicar desenho no molde ({segments.length} {segments.length === 1 ? 'linha' : 'linhas'})
          </button>
        </div>
      </div>
    </div>
  );
}
