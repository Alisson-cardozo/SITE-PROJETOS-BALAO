import { memo, useMemo } from 'react';

interface BalloonThumbSvgProps {
  id: string;
  perimeter: number[];
  heightAcum: number[];
}

/**
 * Lightweight 3D-shaded burgundy balloon thumbnail with meridian gomo ribs,
 * rendered as crisp vector SVG from the mold's `perimeter` and `heightAcum` arrays.
 */
export const BalloonThumbSvg = memo(function BalloonThumbSvg({
  id,
  perimeter,
  heightAcum,
}: BalloonThumbSvgProps) {
  const safeId = useMemo(() => id.replace(/[^a-zA-Z0-9_-]/g, '_'), [id]);

  const geometry = useMemo(() => {
    const n = Math.min(perimeter.length, heightAcum.length);
    if (n < 2) return null;

    // Downsample to at most 42 vertical points for super-fast SVG rendering
    const step = Math.max(1, Math.floor((n - 1) / 40));
    const sampled: Array<{ r: number; y: number }> = [];
    for (let i = 0; i < n; i += step) {
      sampled.push({
        r: Math.max(0, Number(perimeter[i]) || 0) / (2 * Math.PI),
        y: Number(heightAcum[i]) || 0,
      });
    }
    if ((n - 1) % step !== 0) {
      sampled.push({
        r: Math.max(0, Number(perimeter[n - 1]) || 0) / (2 * Math.PI),
        y: Number(heightAcum[n - 1]) || 0,
      });
    }

    const minY = sampled[0].y;
    const maxY = sampled[sampled.length - 1].y;
    const spanY = Math.max(1e-3, maxY - minY);
    const maxR = Math.max(1e-3, ...sampled.map((p) => p.r));

    const viewW = 140;
    const viewH = 160;
    const padX = 16;
    const padY = 12;
    const availW = viewW - padX * 2;
    const availH = viewH - padY * 2;
    const scale = Math.min(availW / (maxR * 2), availH / spanY);
    const cx = viewW / 2;
    const drawnH = spanY * scale;
    const bottomY = viewH / 2 + drawnH / 2;

    const pts = sampled.map((p) => ({
      rx: p.r * scale,
      py: bottomY - (p.y - minY) * scale,
    }));

    // Locate the widest point (belly) so the system logo sits centered cleanly on the balloon
    let maxRx = 0;
    let bellyPy = viewH / 2;
    for (const p of pts) {
      if (p.rx > maxRx) {
        maxRx = p.rx;
        bellyPy = p.py;
      }
    }
    const logoSize = Math.max(18, Math.min(34, maxRx * 0.95));

    // Closed outer silhouette path
    const leftSide = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${(cx - p.rx).toFixed(1)},${p.py.toFixed(1)}`).join(' ');
    const rightSide = pts
      .slice()
      .reverse()
      .map((p) => `L${(cx + p.rx).toFixed(1)},${p.py.toFixed(1)}`)
      .join(' ');
    const silhouettePath = `${leftSide} ${rightSide} Z`;

    // Front meridian gomo lines (projected onto 2D with cos(theta))
    const meridianCount = 13;
    const meridians: string[] = [];
    for (let m = 1; m < meridianCount; m++) {
      const theta = (m / meridianCount) * Math.PI - Math.PI / 2; // -pi/2 .. +pi/2
      const factor = Math.sin(theta);
      const d = pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${(cx + p.rx * factor).toFixed(1)},${p.py.toFixed(1)}`)
        .join(' ');
      meridians.push(d);
    }

    // Subtle specular highlight strip on the upper-left curve
    const sheenFactorL = -0.58;
    const sheenFactorR = -0.18;
    const sheenLeft = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${(cx + p.rx * sheenFactorL).toFixed(1)},${p.py.toFixed(1)}`)
      .join(' ');
    const sheenRight = pts
      .slice()
      .reverse()
      .map((p) => `L${(cx + p.rx * sheenFactorR).toFixed(1)},${p.py.toFixed(1)}`)
      .join(' ');
    const sheenPath = `${sheenLeft} ${sheenRight} Z`;

    return { silhouettePath, meridians, sheenPath, cx, bellyPy, logoSize };
  }, [perimeter, heightAcum]);

  if (!geometry) {
    return (
      <svg viewBox="0 0 140 160" className="mold-catalog-thumb-svg" aria-hidden="true">
        <circle cx="70" cy="80" r="36" fill="#4a1625" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 140 160" className="mold-catalog-thumb-svg" aria-hidden="true">
      <defs>
        <radialGradient id={`body-${safeId}`} cx="36%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#9c2c45" />
          <stop offset="48%" stopColor="#6c1a2e" />
          <stop offset="100%" stopColor="#350b16" />
        </radialGradient>
        <linearGradient id={`sheen-${safeId}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffccd7" stopOpacity="0.22" />
          <stop offset="65%" stopColor="#ff99b0" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`clip-${safeId}`}>
          <path d={geometry.silhouettePath} />
        </clipPath>
      </defs>

      {/* Main shaded 3D-like balloon body */}
      <path d={geometry.silhouettePath} fill={`url(#body-${safeId})`} />

      {/* Soft specular sheen */}
      <path d={geometry.sheenPath} fill={`url(#sheen-${safeId})`} />

      {/* Meridian gomo lines */}
      <g fill="none" stroke="#e49aae" strokeOpacity="0.32" strokeWidth="0.85">
        {geometry.meridians.map((d, idx) => (
          <path key={idx} d={d} />
        ))}
      </g>

      {/* Subtle Alisson Projetos logo centered on the balloon belly */}
      <g clipPath={`url(#clip-${safeId})`} opacity="0.45">
        <image
          href="/logo-watermark-v3.png"
          x={geometry.cx - geometry.logoSize / 2}
          y={geometry.bellyPy - geometry.logoSize / 2}
          width={geometry.logoSize}
          height={geometry.logoSize}
          preserveAspectRatio="xMidYMid meet"
        />
      </g>

      {/* Crisp outer silhouette rim */}
      <path
        d={geometry.silhouettePath}
        fill="none"
        stroke="#c96b82"
        strokeOpacity="0.55"
        strokeWidth="1"
      />
    </svg>
  );
});
