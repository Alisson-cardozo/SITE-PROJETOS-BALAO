import { useMemo, useState } from 'react';
import {
  Circle,
  CircleDot,
  FlipHorizontal2,
  FlipVertical2,
  Heart,
  Minus,
  Moon,
  RotateCw,
  Spline,
  Trash2,
  Undo2,
  Waves,
  X,
} from 'lucide-react';
import {
  buildCellPatternSegments,
  buildCircleSegments,
  buildCrescentMoonSegments,
  buildHalfCircleSegments,
  buildHeartSegments,
  buildQuadraticArcSegments,
  buildWaveCurveSegments,
  getPresetNormalizedSegments,
  TACO_PATTERN_CATALOG,
  type CustomPatternSegment,
  type GomoGeometry,
  type TacoPatternId,
  type TaqueamentoResult,
} from '../lib/gomoWizardEngine';

interface GeometricPatternEditorProps {
  open: boolean;
  geom?: GomoGeometry;
  taq?: TaqueamentoResult;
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

type DrawTool = 'line' | 'curve' | 'circle' | 'half_circle' | 'dot';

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
  geom,
  taq,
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
  const [drawTool, setDrawTool] = useState<DrawTool>('curve');
  const [activeTone, setActiveTone] = useState<'primary' | 'secondary'>('primary');
  const [halfCircleFlip, setHalfCircleFlip] = useState<boolean>(false);
  const [dotRadius, setDotRadius] = useState<number>(0.14);
  const [combineStamp, setCombineStamp] = useState<boolean>(false);

  const [startPt, setStartPt] = useState<[number, number] | null>(null);
  const [endPt, setEndPt] = useState<[number, number] | null>(null);
  const [hoverPt, setHoverPt] = useState<[number, number] | null>(null);

  const [symH, setSymH] = useState<boolean>(false);
  const [symV, setSymV] = useState<boolean>(false);
  const [undoStack, setUndoStack] = useState<CustomPatternSegment[][]>([]);

  const gomoPreviewData = useMemo(() => {
    if (!open || !geom || !taq || geom.stations.length < 2) return null;
    const L = Math.max(10, geom.lengthCm);
    const maxHalf = Math.max(2, geom.maxHalfWithSeamCm);
    const padX = maxHalf * 0.14;
    const padY = L * 0.03;

    // Silhueta externa (com bainha) e util (sem bainha) do gomo
    const seamLeft = geom.stations.map((s) => `${(-s.halfWithSeamCm).toFixed(1)},${(L - s.y).toFixed(1)}`);
    const seamRight = [...geom.stations].reverse().map((s) => `${s.halfWithSeamCm.toFixed(1)},${(L - s.y).toFixed(1)}`);
    const outerPath = `M${seamLeft.join('L')}L${seamRight.join('L')}Z`;

    const netLeft = geom.stations.map((s) => `${(-s.halfNetCm).toFixed(1)},${(L - s.y).toFixed(1)}`);
    const netRight = [...geom.stations].reverse().map((s) => `${s.halfNetCm.toFixed(1)},${(L - s.y).toFixed(1)}`);
    const netPath = `M${netLeft.join('L')}L${netRight.join('L')}Z`;

    const gridParts: string[] = [];
    const priParts: string[] = [];
    const secParts: string[] = [];

    const rows = taq.rows;
    const rowStep = rows.length > 220 ? Math.ceil(rows.length / 220) : 1;

    for (let rIdx = 0; rIdx < rows.length; rIdx += rowStep) {
      const r = rows[rIdx];
      const nextR = rows[Math.min(rows.length - 1, rIdx + rowStep - 1)];
      const ra = r.a;
      const rb = nextR.b;
      const spanA = geom.netHalfWidthAt(ra) * 2;
      const spanB = geom.netHalfWidthAt(rb) * 2;
      const xLA = -spanA / 2;
      const xLB = -spanB / 2;
      const pyA = L - ra;
      const pyB = L - rb;

      gridParts.push(`M${xLA.toFixed(1)} ${pyA.toFixed(1)}L${(xLA + spanA).toFixed(1)} ${pyA.toFixed(1)}`);
      for (let c = 1; c < r.cols; c++) {
        const f = c / r.cols;
        const gx0 = xLA + f * spanA;
        const gx1 = xLB + f * spanB;
        gridParts.push(`M${gx0.toFixed(1)} ${pyA.toFixed(1)}L${gx1.toFixed(1)} ${pyB.toFixed(1)}`);
      }

      if (segments.length > 0) {
        for (let c = 0; c < r.cols; c++) {
          const f0 = c / r.cols;
          const f1 = (c + 1) / r.cols;
          const bl: [number, number] = [xLA + f0 * spanA, pyA];
          const br: [number, number] = [xLA + f1 * spanA, pyA];
          const tr: [number, number] = [xLB + f1 * spanB, pyB];
          const tl: [number, number] = [xLB + f0 * spanB, pyB];
          const segs = buildCellPatternSegments('custom', bl, br, tr, tl, rIdx, c, {
            rotation,
            mirrorX,
            mirrorY,
            customSegments: segments,
          });
          for (const sg of segs) {
            const cmd = `M${sg.x0.toFixed(1)} ${sg.y0.toFixed(1)}L${sg.x1.toFixed(1)} ${sg.y1.toFixed(1)}`;
            if (sg.tone === 'secondary') secParts.push(cmd);
            else priParts.push(cmd);
          }
        }
      }
    }

    return {
      viewBox: `${(-maxHalf - padX).toFixed(1)} ${(-padY).toFixed(1)} ${((maxHalf + padX) * 2).toFixed(1)} ${(L + padY * 2).toFixed(1)}`,
      outerPath,
      netPath,
      gridD: gridParts.join(''),
      priD: priParts.join(''),
      secD: secParts.join(''),
    };
  }, [open, geom, taq, segments, rotation, mirrorX, mirrorY]);

  if (!open) return null;

  const pad = 26;
  const size = 220;
  const toSvgX = (u: number) => pad + u * size;
  const toSvgY = (v: number) => pad + (1 - v) * size;

  const commitNextSegments = (next: CustomPatternSegment[]) => {
    setUndoStack((prev) => [...prev.slice(-24), segments]);
    onChangeSegments(next);
  };

  const applySymmetryToBatch = (batch: CustomPatternSegment[]): CustomPatternSegment[] => {
    const out: CustomPatternSegment[] = [...segments];
    const flipTone = (t?: 'primary' | 'secondary'): 'primary' | 'secondary' =>
      t === 'secondary' ? 'primary' : 'secondary';

    const pushUnique = (cand: CustomPatternSegment) => {
      if (Math.abs(cand.u0 - cand.u1) < 1e-4 && Math.abs(cand.v0 - cand.v1) < 1e-4) return;
      if (!out.some((existing) => sameSeg(existing, cand))) {
        out.push(cand);
      }
    };

    for (const seg of batch) {
      pushUnique(seg);
      if (symH) {
        pushUnique({ u0: 1 - seg.u0, v0: seg.v0, u1: 1 - seg.u1, v1: seg.v1, tone: flipTone(seg.tone) });
      }
      if (symV) {
        pushUnique({ u0: seg.u0, v0: 1 - seg.v0, u1: seg.u1, v1: 1 - seg.v1, tone: flipTone(seg.tone) });
      }
      if (symH && symV) {
        pushUnique({ u0: 1 - seg.u0, v0: 1 - seg.v0, u1: 1 - seg.u1, v1: 1 - seg.v1, tone: seg.tone ?? 'primary' });
      }
    }
    return out;
  };

  const resetPendingPoints = (nextTool?: DrawTool) => {
    setStartPt(null);
    setEndPt(null);
    if (nextTool) setDrawTool(nextTool);
  };

  const handlePointClick = (u: number, v: number) => {
    if (drawTool === 'dot') {
      const circleBatch = buildCircleSegments(u, v, dotRadius, 20, activeTone);
      commitNextSegments(applySymmetryToBatch(circleBatch));
      return;
    }

    if (drawTool === 'line') {
      if (!startPt) {
        setStartPt([u, v]);
        return;
      }
      if (Math.abs(startPt[0] - u) < 1e-4 && Math.abs(startPt[1] - v) < 1e-4) {
        setStartPt(null);
        return;
      }
      commitNextSegments(applySymmetryToBatch([{ u0: startPt[0], v0: startPt[1], u1: u, v1: v, tone: activeTone }]));
      setStartPt(null);
      return;
    }

    if (drawTool === 'circle') {
      if (!startPt) {
        setStartPt([u, v]);
        return;
      }
      const radius = Math.hypot(u - startPt[0], v - startPt[1]);
      if (radius < 0.04) {
        setStartPt(null);
        return;
      }
      const batch = buildCircleSegments(startPt[0], startPt[1], radius, 24, activeTone);
      commitNextSegments(applySymmetryToBatch(batch));
      setStartPt(null);
      return;
    }

    if (drawTool === 'half_circle') {
      if (!startPt) {
        setStartPt([u, v]);
        return;
      }
      if (Math.hypot(u - startPt[0], v - startPt[1]) < 0.04) {
        setStartPt(null);
        return;
      }
      const batch = buildHalfCircleSegments(startPt[0], startPt[1], u, v, halfCircleFlip, false, 18, activeTone);
      commitNextSegments(applySymmetryToBatch(batch));
      setStartPt(null);
      return;
    }

    // Curva / Arco em 3 pontos: Inicio (A) -> Fim (B) -> Ponto da curva (C)
    if (!startPt) {
      setStartPt([u, v]);
      setEndPt(null);
      return;
    }
    if (!endPt) {
      if (Math.abs(startPt[0] - u) < 1e-4 && Math.abs(startPt[1] - v) < 1e-4) {
        setStartPt(null);
        return;
      }
      setEndPt([u, v]);
      return;
    }

    // Terceiro clique (C): aproxima controle quadratico para a curva passar exatamente perto de C
    const ctrlU = 2 * u - 0.5 * (startPt[0] + endPt[0]);
    const ctrlV = 2 * v - 0.5 * (startPt[1] + endPt[1]);
    const batch = buildQuadraticArcSegments(startPt[0], startPt[1], ctrlU, ctrlV, endPt[0], endPt[1], 16, activeTone);
    commitNextSegments(applySymmetryToBatch(batch));
    setStartPt(null);
    setEndPt(null);
  };

  const handleApplyStamp = (stampSegs: CustomPatternSegment[]) => {
    resetPendingPoints();
    if (combineStamp) {
      commitNextSegments(applySymmetryToBatch(stampSegs));
    } else {
      commitNextSegments(stampSegs);
    }
  };

  const handleRemoveSegment = (idx: number) => {
    commitNextSegments(segments.filter((_, i) => i !== idx));
  };

  const handleUndo = () => {
    if (undoStack.length > 0) {
      const prev = undoStack[undoStack.length - 1];
      setUndoStack((s) => s.slice(0, -1));
      onChangeSegments(prev);
      resetPendingPoints();
      return;
    }
    if (segments.length === 0) return;
    onChangeSegments(segments.slice(0, -1));
  };

  const handleLoadPreset = (presetId: TacoPatternId) => {
    if (presetId === 'custom') return;
    commitNextSegments(getPresetNormalizedSegments(presetId, 0, 0));
    resetPendingPoints();
  };

  // Prévia ao vivo antes de concluir a forma atual
  const previewBatch: CustomPatternSegment[] = (() => {
    if (!hoverPt) return [];
    if (drawTool === 'line' && startPt) {
      return [{ u0: startPt[0], v0: startPt[1], u1: hoverPt[0], v1: hoverPt[1], tone: activeTone }];
    }
    if (drawTool === 'circle' && startPt) {
      const r = Math.hypot(hoverPt[0] - startPt[0], hoverPt[1] - startPt[1]);
      return r >= 0.04 ? buildCircleSegments(startPt[0], startPt[1], r, 24, activeTone) : [];
    }
    if (drawTool === 'half_circle' && startPt) {
      const d = Math.hypot(hoverPt[0] - startPt[0], hoverPt[1] - startPt[1]);
      return d >= 0.04 ? buildHalfCircleSegments(startPt[0], startPt[1], hoverPt[0], hoverPt[1], halfCircleFlip, false, 18, activeTone) : [];
    }
    if (drawTool === 'curve' && startPt && !endPt) {
      return [{ u0: startPt[0], v0: startPt[1], u1: hoverPt[0], v1: hoverPt[1], tone: activeTone }];
    }
    if (drawTool === 'curve' && startPt && endPt) {
      const ctrlU = 2 * hoverPt[0] - 0.5 * (startPt[0] + endPt[0]);
      const ctrlV = 2 * hoverPt[1] - 0.5 * (startPt[1] + endPt[1]);
      return buildQuadraticArcSegments(startPt[0], startPt[1], ctrlU, ctrlV, endPt[0], endPt[1], 16, activeTone);
    }
    if (drawTool === 'dot') {
      return buildCircleSegments(hoverPt[0], hoverPt[1], dotRadius, 20, activeTone);
    }
    return [];
  })();

  const toolInstruction = (() => {
    if (drawTool === 'curve') {
      if (!startPt) return '1º clique: ponto inicial da curva.';
      if (!endPt) return '2º clique: ponto final da curva.';
      return '3º clique: puxe a curva para o formato desejado.';
    }
    if (drawTool === 'circle') {
      return !startPt ? '1º clique: centro do círculo.' : '2º clique: tamanho/raio do círculo.';
    }
    if (drawTool === 'half_circle') {
      return !startPt ? '1º clique: ponta inicial do meio círculo.' : '2º clique: outra ponta do meio círculo.';
    }
    if (drawTool === 'dot') {
      return 'Clique em qualquer ponto da grade para carimbar uma bolinha.';
    }
    return !startPt ? '1º clique: início da linha reta.' : '2º clique: fim da linha reta.';
  })();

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
          width: gomoPreviewData ? 'min(1020px, 100%)' : 'min(820px, 100%)',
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
              Desenhe linhas retas, curvas, círculos, meias-luas ou corações. Os pontos da borda garantem encaixe perfeito entre os cones e gomos.
            </p>
          </div>
          <button type="button" className="gomo-wiz-btn" onClick={onClose} style={{ padding: '6px 10px' }}>
            <X size={16} /> Fechar
          </button>
        </div>

        {/* Barra de ferramentas de desenho (retas e curvas) */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
            padding: '10px 12px',
            background: '#0b1220',
            borderRadius: 10,
            border: '1px solid #1e293b',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(
              [
                { id: 'curve', label: 'Curva / Arco', icon: <Spline size={14} /> },
                { id: 'line', label: 'Linha Reta', icon: <Minus size={14} /> },
                { id: 'circle', label: 'Círculo', icon: <Circle size={14} /> },
                { id: 'half_circle', label: 'Meio Círculo', icon: <Moon size={14} /> },
                { id: 'dot', label: 'Bolinha', icon: <CircleDot size={14} /> },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`gomo-wiz-btn ${drawTool === t.id ? 'primary' : ''}`}
                style={{ padding: '6px 10px', fontSize: '0.77rem' }}
                onClick={() => resetPendingPoints(t.id)}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.73rem', color: '#94a3b8' }}>Cor:</span>
            <button
              type="button"
              className={`gomo-wiz-btn ${activeTone === 'primary' ? 'amber' : ''}`}
              style={{ padding: '4px 8px', fontSize: '0.73rem' }}
              onClick={() => setActiveTone('primary')}
            >
              ● Laranja
            </button>
            <button
              type="button"
              className={`gomo-wiz-btn ${activeTone === 'secondary' ? 'primary' : ''}`}
              style={{ padding: '4px 8px', fontSize: '0.73rem' }}
              onClick={() => setActiveTone('secondary')}
            >
              ● Azul
            </button>
          </div>
        </div>

        {drawTool === 'half_circle' || drawTool === 'dot' ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: '0.77rem', color: '#cbd5e1' }}>
            {drawTool === 'half_circle' ? (
              <label className="gomo-wiz-check" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  checked={halfCircleFlip}
                  onChange={(e) => setHalfCircleFlip(e.target.checked)}
                />
                Inverter lado da barriga da curva
              </label>
            ) : null}
            {drawTool === 'dot' ? (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span>Tamanho da bolinha:</span>
                {[
                  { label: 'Pequena', r: 0.1 },
                  { label: 'Média', r: 0.16 },
                  { label: 'Grande', r: 0.25 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`gomo-wiz-btn ${dotRadius === opt.r ? 'primary' : ''}`}
                    style={{ padding: '4px 8px', fontSize: '0.73rem' }}
                    onClick={() => setDotRadius(opt.r)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: gomoPreviewData
              ? 'repeat(auto-fit, minmax(240px, 1fr))'
              : 'repeat(auto-fit, minmax(270px, 1fr))',
            gap: 16,
            alignItems: 'start',
          }}
        >
          {/* Interactive 5x5 snap tile editor */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
            <div style={{ fontSize: '0.76rem', color: '#6ee7b7', fontWeight: 600, textAlign: 'center' }}>
              {toolInstruction}
            </div>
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

              {GRID_STEPS.slice(1, -1).map((t) => (
                <g key={t}>
                  <line x1={toSvgX(t)} y1={pad} x2={toSvgX(t)} y2={pad + size} stroke="#1e293b" strokeWidth={1} />
                  <line x1={pad} y1={toSvgY(t)} x2={pad + size} y2={toSvgY(t)} stroke="#1e293b" strokeWidth={1} />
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

              {/* Live preview batch (line / curve / circle / dot) */}
              {previewBatch.map((seg, idx) => (
                <line
                  key={`prev-${idx}`}
                  x1={toSvgX(seg.u0)}
                  y1={toSvgY(seg.v0)}
                  x2={toSvgX(seg.u1)}
                  y2={toSvgY(seg.v1)}
                  stroke="#34d399"
                  strokeWidth={2.2}
                  strokeDasharray="4 3"
                  pointerEvents="none"
                />
              ))}

              {/* 5x5 clickable snap points */}
              {GRID_STEPS.map((u) =>
                GRID_STEPS.map((v) => {
                  const isStart = startPt && startPt[0] === u && startPt[1] === v;
                  const isEnd = endPt && endPt[0] === u && endPt[1] === v;
                  const isBorder = u === 0 || u === 1 || v === 0 || v === 1;
                  const isActiveBorder = borderEdgePoints.has(`${u},${v}`);
                  return (
                    <circle
                      key={`${u}-${v}`}
                      cx={toSvgX(u)}
                      cy={toSvgY(v)}
                      r={isStart || isEnd ? 7 : isBorder ? 5.2 : 4.2}
                      fill={
                        isStart
                          ? '#34d399'
                          : isEnd
                          ? '#a78bfa'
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
              <text x={pad + size / 2} y={pad + size + 17} textAnchor="middle" fill="#38bdf8" fontSize="9.5" fontWeight="600">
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

          {/* Right column: seamless 3x3 preview + curved stamps + symmetry + base presets */}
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

            {/* Formas curvas prontas em 1 clique */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1' }}>
                  Formas curvas prontas (1 clique):
                </span>
                <label className="gomo-wiz-check" style={{ fontSize: '0.73rem', margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={combineStamp}
                    onChange={(e) => setCombineStamp(e.target.checked)}
                  />
                  Somar ao desenho atual
                </label>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '6px 8px', fontSize: '0.75rem' }}
                  onClick={() => handleApplyStamp(buildCircleSegments(0.5, 0.5, 0.43, 24, activeTone))}
                >
                  <Circle size={13} /> Círculo
                </button>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '6px 8px', fontSize: '0.75rem' }}
                  onClick={() =>
                    handleApplyStamp(buildHalfCircleSegments(0.08, 0.26, 0.92, 0.26, true, true, 18, activeTone))
                  }
                >
                  <Moon size={13} style={{ transform: 'rotate(90deg)' }} /> Meio Círculo
                </button>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '6px 8px', fontSize: '0.75rem' }}
                  onClick={() => handleApplyStamp(buildCrescentMoonSegments(activeTone, 'secondary'))}
                >
                  <Moon size={13} /> Lua
                </button>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '6px 8px', fontSize: '0.75rem' }}
                  onClick={() => handleApplyStamp(buildCircleSegments(0.5, 0.5, 0.22, 20, activeTone))}
                >
                  <CircleDot size={13} /> Bolinha
                </button>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '6px 8px', fontSize: '0.75rem' }}
                  onClick={() => handleApplyStamp(buildHeartSegments(activeTone))}
                >
                  <Heart size={13} /> Coração
                </button>
                <button
                  type="button"
                  className="gomo-wiz-btn"
                  style={{ padding: '6px 8px', fontSize: '0.75rem' }}
                  onClick={() => handleApplyStamp(buildWaveCurveSegments())}
                >
                  <Waves size={13} /> Onda
                </button>
              </div>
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
                disabled={undoStack.length === 0 && segments.length === 0}
                onClick={handleUndo}
              >
                <Undo2 size={14} /> Desfazer passo
              </button>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ color: '#fca5a5' }}
                disabled={segments.length === 0}
                onClick={() => {
                  commitNextSegments([]);
                  resetPendingPoints();
                }}
              >
                <Trash2 size={14} /> Limpar tudo
              </button>
            </div>
          </div>

          {gomoPreviewData ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', alignSelf: 'flex-start' }}>
                Prévia ao vivo no Gomo inteiro:
              </span>
              <div
                style={{
                  width: '100%',
                  background: '#0b1220',
                  border: '1px solid #263449',
                  borderRadius: 10,
                  padding: '10px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <svg
                  viewBox={gomoPreviewData.viewBox}
                  preserveAspectRatio="xMidYMid meet"
                  style={{ width: '100%', maxWidth: 230, height: 340, display: 'block' }}
                >
                  <path
                    d={gomoPreviewData.outerPath}
                    fill="#0f172a"
                    stroke="#10b981"
                    strokeWidth={0.9}
                    strokeDasharray="3 2"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d={gomoPreviewData.netPath}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={0.9}
                    opacity={0.75}
                    vectorEffect="non-scaling-stroke"
                  />
                  {gomoPreviewData.gridD ? (
                    <path
                      d={gomoPreviewData.gridD}
                      fill="none"
                      stroke="#334155"
                      strokeWidth={0.65}
                      opacity={0.7}
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                  {gomoPreviewData.priD ? (
                    <path
                      d={gomoPreviewData.priD}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={1.35}
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                  {gomoPreviewData.secD ? (
                    <path
                      d={gomoPreviewData.secD}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth={1.35}
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                </svg>
                <span style={{ fontSize: '0.7rem', color: '#94a3b8', textAlign: 'center' }}>
                  Base = Boca · Topo = Bico · Atualiza a cada traço desenhado
                </span>
              </div>
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, borderTop: '1px solid #1e293b', paddingTop: 12 }}>
          <button type="button" className="gomo-wiz-btn primary" onClick={onClose}>
            Aplicar desenho no molde ({segments.length} {segments.length === 1 ? 'traço' : 'traços'})
          </button>
        </div>
      </div>
    </div>
  );
}
