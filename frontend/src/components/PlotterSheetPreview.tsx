import { useRef } from 'react';
import { Maximize2 } from 'lucide-react';
import { PanZoomSvg, type PanZoomSvgHandle } from './PanZoomSvg';
import {
  buildCellPatternSegments,
  clipSegmentToConvexQuad,
  type GomoGeometry,
  type PlotterLayout,
  type TaqueamentoResult,
  type TaqueamentoSettings,
} from '../lib/gomoWizardEngine';

interface PlotterSheetPreviewProps {
  projectName: string;
  geom: GomoGeometry;
  taq: TaqueamentoResult;
  taqSettings: TaqueamentoSettings;
  plotLayout: PlotterLayout;
  watermarkUrl?: string;
}

const fmt = (n: number, d = 1) =>
  Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: d }) : '0';

/**
 * Interactive 1:1 plotter print-sheet viewer with mouse-wheel zoom & drag pan,
 * upright gomo pieces, crisp dark hairlines, exact 2-line taco seams, geometric
 * patterns, join seams, and the Alisson Projetos transparent emblem watermark.
 */
export function PlotterSheetPreview({
  projectName,
  geom,
  taq,
  taqSettings,
  plotLayout,
  watermarkUrl = '/logo-watermark-v3.png',
}: PlotterSheetPreviewProps) {
  const panZoomRef = useRef<PanZoomSvgHandle | null>(null);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', background: '#0b1120', overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          top: 10,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 5,
          pointerEvents: 'none',
          background: 'rgba(15, 23, 42, 0.9)',
          border: '1px solid rgba(148, 163, 184, 0.25)',
          borderRadius: 999,
          padding: '5px 14px',
          fontSize: '0.78rem',
          fontWeight: 600,
          color: '#e2e8f0',
          whiteSpace: 'nowrap',
        }}
      >
        Comprimento: {fmt(plotLayout.totalLengthCm, 2)} cm · Bobina: {fmt(plotLayout.rollWidthCm, 1)} cm · Escala 1:1 · Roda do mouse: zoom
      </div>

      <button
        type="button"
        onClick={() => panZoomRef.current?.reset()}
        title="Enquadrar folha inteira"
        style={{
          position: 'absolute',
          top: 10,
          right: 12,
          zIndex: 6,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 11px',
          borderRadius: 8,
          background: 'rgba(15, 23, 42, 0.92)',
          border: '1px solid rgba(148, 163, 184, 0.3)',
          color: '#e2e8f0',
          fontSize: '0.76rem',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <Maximize2 size={13} />
        Enquadrar
      </button>

      <PanZoomSvg
        ref={panZoomRef}
        baseBox={[
          -Math.max(4, plotLayout.rollWidthCm * 0.08),
          -Math.max(6, plotLayout.totalLengthCm * 0.05),
          plotLayout.rollWidthCm + Math.max(8, plotLayout.rollWidthCm * 0.16),
          plotLayout.totalLengthCm + Math.max(12, plotLayout.totalLengthCm * 0.1),
        ]}
      >
        {/* White plotter roll paper sheet */}
        <rect
          x={0}
          y={0}
          width={plotLayout.rollWidthCm}
          height={plotLayout.totalLengthCm}
          fill="#ffffff"
          stroke="#94a3b8"
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
        />

        {/* Usable margin border */}
        <rect
          x={plotLayout.sideMarginCm}
          y={plotLayout.endMarginCm}
          width={plotLayout.usableWidthCm}
          height={Math.max(1, plotLayout.totalLengthCm - plotLayout.endMarginCm - 1.5)}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth={0.9}
          strokeDasharray="6 6"
          vectorEffect="non-scaling-stroke"
        />

        {/* Header cleanly above printable box */}
        <text
          x={plotLayout.sideMarginCm}
          y={2.7}
          fill="#334155"
          fontSize={Math.min(1.45, Math.max(0.85, plotLayout.usableWidthCm / 48))}
          fontWeight="700"
        >
          {projectName} · {geom.gomos} gomos · Bainha lat. {fmt(geom.bainhaLateralCm, 1)} cm · Tacos{' '}
          {fmt(taqSettings.bainhaTacoCm, 1)} cm · Escala 1:1
        </text>
        <text
          x={plotLayout.rollWidthCm - plotLayout.sideMarginCm * 0.45}
          y={plotLayout.totalLengthCm * 0.5}
          fill="#0f172a"
          fontSize={1.8}
          fontWeight="700"
          textAnchor="middle"
          transform={`rotate(-90 ${plotLayout.rollWidthCm - plotLayout.sideMarginCm * 0.45} ${plotLayout.totalLengthCm * 0.5})`}
        >
          {fmt(plotLayout.totalLengthCm, 1)} cm
        </text>

        {plotLayout.placed.map((piece) => {
          const samples = 48;
          const extStart = Math.max(0, piece.yStart - piece.joinBottomCm);
          const extEnd = Math.min(geom.lengthCm, piece.yEnd + piece.joinTopCm);
          const mapY = (gy: number) =>
            piece.yTopCm + (piece.flipped ? gy - extStart : extEnd - gy);
          const xLeftPiece = (gy: number) =>
            piece.xCenterCm + Math.min(geom.halfWidthAt(gy), -geom.halfWidthAt(gy) + geom.bainhaLateralCm);
          const xRightPiece = (gy: number) => piece.xCenterCm + geom.halfWidthAt(gy);
          const seamCm = Math.max(0, taqSettings.bainhaTacoCm);
          const halfSeamCm = seamCm / 2;

          const leftPts: string[] = [];
          const rightPts: string[] = [];
          const seamPts: string[] = [];
          for (let s = 0; s <= samples; s++) {
            const gy = extStart + ((extEnd - extStart) * s) / samples;
            const hw = geom.halfWidthAt(gy);
            const py = mapY(gy);
            leftPts.push(`${(piece.xCenterCm - hw).toFixed(2)},${py.toFixed(2)}`);
            rightPts.push(`${(piece.xCenterCm + hw).toFixed(2)},${py.toFixed(2)}`);
            seamPts.push(`${xLeftPiece(gy).toFixed(2)},${py.toFixed(2)}`);
          }
          const polyPath = `M${leftPts.join(' L')} L${rightPts.reverse().join(' L')} Z`;
          const latSeamPath = `M${seamPts.join(' L')}`;
          const midYPiece = piece.yTopCm + piece.lengthCm / 2;
          const midHalfW = geom.halfWidthAt((piece.yStart + piece.yEnd) / 2);
          const wmSize = Math.min(midHalfW * 1.68, piece.lengthCm * 0.72);
          const clipId = `gallery-plot-clip-${piece.id}`;
          const hwBot = geom.halfWidthAt(extStart);

          return (
            <g key={piece.id}>
              <defs>
                <clipPath id={clipId}>
                  <path d={polyPath} />
                </clipPath>
              </defs>

              <path
                d={polyPath}
                fill="#ffffff"
                stroke="#000000"
                strokeWidth={1.35}
                vectorEffect="non-scaling-stroke"
              />

              {piece.joinBottomCm > 0.01 && (
                <line
                  x1={piece.xCenterCm - geom.halfWidthAt(piece.yStart)}
                  y1={mapY(piece.yStart)}
                  x2={piece.xCenterCm + geom.halfWidthAt(piece.yStart)}
                  y2={mapY(piece.yStart)}
                  stroke="#111827"
                  strokeWidth={0.95}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {piece.joinTopCm > 0.01 && (
                <line
                  x1={piece.xCenterCm - geom.halfWidthAt(piece.yEnd)}
                  y1={mapY(piece.yEnd)}
                  x2={piece.xCenterCm + geom.halfWidthAt(piece.yEnd)}
                  y2={mapY(piece.yEnd)}
                  stroke="#111827"
                  strokeWidth={0.95}
                  vectorEffect="non-scaling-stroke"
                />
              )}

              {wmSize >= 4 && midHalfW >= 2.5 && piece.lengthCm >= 10 && (
                <g clipPath={`url(#${clipId})`} opacity={0.11} style={{ pointerEvents: 'none' }}>
                  <image
                    href={watermarkUrl || '/logo-watermark-v3.png'}
                    x={piece.xCenterCm - wmSize / 2}
                    y={midYPiece - wmSize / 2}
                    width={wmSize}
                    height={wmSize}
                    preserveAspectRatio="xMidYMid meet"
                    style={{ filter: 'grayscale(100%)' }}
                  />
                </g>
              )}

              {geom.bainhaLateralCm > 0 && (
                <path
                  d={latSeamPath}
                  fill="none"
                  stroke="#111827"
                  strokeWidth={0.9}
                  vectorEffect="non-scaling-stroke"
                />
              )}

              {!taqSettings.smooth &&
                taq.rows.map((r, rIdx) => {
                  if (r.b <= piece.yStart + 1e-4 || r.a >= piece.yEnd - 1e-4) return null;
                  const ra = Math.max(piece.yStart, r.a);
                  const rb = Math.min(piece.yEnd, r.b);
                  const xLA = xLeftPiece(ra);
                  const xRA = xRightPiece(ra);
                  const xLB = xLeftPiece(rb);
                  const xRB = xRightPiece(rb);
                  const spanA = Math.max(0, xRA - xLA);
                  const spanB = Math.max(0, xRB - xLB);
                  const pyA = mapY(ra);
                  const pyB = mapY(rb);

                  const showHSeam = rIdx > 0 && r.a > piece.yStart + 1e-3 && r.a < piece.yEnd - 1e-3;
                  const doubleH = showHSeam && halfSeamCm > 0.02 && rb - ra > seamCm * 1.15;

                  const doubleV = seamCm > 0.04 && r.cols > 1;
                  const effSeamA = doubleV ? Math.min(seamCm, (spanA * 0.72) / (r.cols - 1)) : 0;
                  const effSeamB = doubleV ? Math.min(seamCm, (spanB * 0.72) / (r.cols - 1)) : 0;
                  const wTacoA = doubleV ? (spanA - (r.cols - 1) * effSeamA) / r.cols : spanA / Math.max(1, r.cols);
                  const wTacoB = doubleV ? (spanB - (r.cols - 1) * effSeamB) / r.cols : spanB / Math.max(1, r.cols);

                  return (
                    <g key={r.id}>
                      {showHSeam &&
                        (doubleH ? (
                          <>
                            <line
                              x1={xLeftPiece(r.a - halfSeamCm)}
                              y1={mapY(r.a - halfSeamCm)}
                              x2={xRightPiece(r.a - halfSeamCm)}
                              y2={mapY(r.a - halfSeamCm)}
                              stroke="#111827"
                              strokeWidth={0.9}
                              vectorEffect="non-scaling-stroke"
                            />
                            <line
                              x1={xLeftPiece(r.a + halfSeamCm)}
                              y1={mapY(r.a + halfSeamCm)}
                              x2={xRightPiece(r.a + halfSeamCm)}
                              y2={mapY(r.a + halfSeamCm)}
                              stroke="#111827"
                              strokeWidth={0.9}
                              vectorEffect="non-scaling-stroke"
                            />
                          </>
                        ) : (
                          <line
                            x1={xLA}
                            y1={pyA}
                            x2={xRA}
                            y2={pyA}
                            stroke="#111827"
                            strokeWidth={0.9}
                            vectorEffect="non-scaling-stroke"
                          />
                        ))}

                      {r.cols > 1 &&
                        Array.from({ length: r.cols - 1 }, (_, cIdx) => {
                          const c = cIdx + 1;
                          if (doubleV) {
                            const xAL = xLA + c * wTacoA + (c - 1) * effSeamA;
                            const xBL = xLB + c * wTacoB + (c - 1) * effSeamB;
                            return (
                              <g key={cIdx}>
                                <line
                                  x1={xAL}
                                  y1={pyA}
                                  x2={xBL}
                                  y2={pyB}
                                  stroke="#111827"
                                  strokeWidth={0.9}
                                  vectorEffect="non-scaling-stroke"
                                />
                                <line
                                  x1={xAL + effSeamA}
                                  y1={pyA}
                                  x2={xBL + effSeamB}
                                  y2={pyB}
                                  stroke="#111827"
                                  strokeWidth={0.9}
                                  vectorEffect="non-scaling-stroke"
                                />
                              </g>
                            );
                          }
                          const frac = c / r.cols;
                          return (
                            <line
                              key={cIdx}
                              x1={xLA + frac * spanA}
                              y1={pyA}
                              x2={xLB + frac * spanB}
                              y2={pyB}
                              stroke="#111827"
                              strokeWidth={0.9}
                              vectorEffect="non-scaling-stroke"
                            />
                          );
                        })}

                      {taq.triangular &&
                        Array.from({ length: r.cols }, (_, c) => {
                          const cLA = xLA + c * (wTacoA + effSeamA);
                          const cRA = cLA + wTacoA;
                          const cLB = xLB + c * (wTacoB + effSeamB);
                          const cRB = cLB + wTacoB;
                          const bl: [number, number] = [cLA, pyA];
                          const br: [number, number] = [cRA, pyA];
                          const tr: [number, number] = [cRB, pyB];
                          const tl: [number, number] = [cLB, pyB];
                          const quad: [[number, number], [number, number], [number, number], [number, number]] = [
                            bl,
                            br,
                            tr,
                            tl,
                          ];
                          return buildCellPatternSegments(
                            taq.trianglePattern,
                            bl,
                            br,
                            tr,
                            tl,
                            rIdx,
                            c,
                            taq.patternOptions
                          ).map((seg, sIdx) => {
                            const len = Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0);
                            if (len < 1e-3) return null;
                            if (halfSeamCm > 0.02 && len > seamCm * 2.1) {
                              const nx = -(seg.y1 - seg.y0) / len;
                              const ny = (seg.x1 - seg.x0) / len;
                              const p1 = clipSegmentToConvexQuad(
                                seg.x0 + nx * halfSeamCm,
                                seg.y0 + ny * halfSeamCm,
                                seg.x1 + nx * halfSeamCm,
                                seg.y1 + ny * halfSeamCm,
                                quad
                              );
                              const p2 = clipSegmentToConvexQuad(
                                seg.x0 - nx * halfSeamCm,
                                seg.y0 - ny * halfSeamCm,
                                seg.x1 - nx * halfSeamCm,
                                seg.y1 - ny * halfSeamCm,
                                quad
                              );
                              return (
                                <g key={`${c}-${sIdx}`}>
                                  {p1 && (
                                    <line
                                      x1={p1[0]}
                                      y1={p1[1]}
                                      x2={p1[2]}
                                      y2={p1[3]}
                                      stroke="#111827"
                                      strokeWidth={0.9}
                                      vectorEffect="non-scaling-stroke"
                                    />
                                  )}
                                  {p2 && (
                                    <line
                                      x1={p2[0]}
                                      y1={p2[1]}
                                      x2={p2[2]}
                                      y2={p2[3]}
                                      stroke="#111827"
                                      strokeWidth={0.9}
                                      vectorEffect="non-scaling-stroke"
                                    />
                                  )}
                                </g>
                              );
                            }
                            return (
                              <line
                                key={`${c}-${sIdx}`}
                                x1={seg.x0}
                                y1={seg.y0}
                                x2={seg.x1}
                                y2={seg.y1}
                                stroke="#111827"
                                strokeWidth={0.9}
                                vectorEffect="non-scaling-stroke"
                              />
                            );
                          });
                        })}
                    </g>
                  );
                })}

              <text
                x={piece.xCenterCm + hwBot - 0.8}
                y={mapY(extStart) - 0.6}
                textAnchor="end"
                fill="#1e293b"
                fontSize={1.55}
                fontWeight="700"
              >
                {piece.label}
              </text>
            </g>
          );
        })}
      </PanZoomSvg>
    </div>
  );
}
