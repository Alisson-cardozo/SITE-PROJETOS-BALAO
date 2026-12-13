/**
 * Free "edge based" warp grid (same idea as the 3D Lek grid):
 * 4 shared corners + any number of points on each edge; interior filled by a Coons patch.
 * All coordinates are normalized (0..1) in the source image.
 */
export interface WarpPt {
  x: number;
  y: number;
}

export interface WarpGrid {
  corners: WarpPt[]; // [TL, TR, BR, BL]
  topInner: WarpPt[]; // between TL and TR (left -> right)
  bottomInner: WarpPt[]; // between BL and BR (left -> right)
  leftInner: WarpPt[]; // between TL and BL (top -> bottom)
  rightInner: WarpPt[]; // between TR and BR (top -> bottom)
}

export type WarpEdge = 'top' | 'bottom' | 'sides';
export type WarpHandle =
  | { kind: 'corner'; i: number }
  | { kind: 'top'; i: number }
  | { kind: 'bottom'; i: number }
  | { kind: 'left'; i: number }
  | { kind: 'right'; i: number };

export interface WarpEdges {
  top: WarpPt[];
  bottom: WarpPt[];
  left: WarpPt[];
  right: WarpPt[];
}

export const lerpPt = (a: WarpPt, b: WarpPt, t: number): WarpPt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function innerBetween(a: WarpPt, b: WarpPt, n: number): WarpPt[] {
  const out: WarpPt[] = [];
  for (let i = 1; i < n; i++) out.push(lerpPt(a, b, i / n));
  return out;
}

export function warpEdgesOf(g: WarpGrid): WarpEdges {
  return {
    top: [g.corners[0], ...g.topInner, g.corners[1]],
    bottom: [g.corners[3], ...g.bottomInner, g.corners[2]],
    left: [g.corners[0], ...g.leftInner, g.corners[3]],
    right: [g.corners[1], ...g.rightInner, g.corners[2]],
  };
}

export function warpHandlesOf(g: WarpGrid): Array<{ h: WarpHandle; p: WarpPt }> {
  const out: Array<{ h: WarpHandle; p: WarpPt }> = [];
  g.corners.forEach((p, i) => out.push({ h: { kind: 'corner', i }, p }));
  g.topInner.forEach((p, i) => out.push({ h: { kind: 'top', i }, p }));
  g.bottomInner.forEach((p, i) => out.push({ h: { kind: 'bottom', i }, p }));
  g.leftInner.forEach((p, i) => out.push({ h: { kind: 'left', i }, p }));
  g.rightInner.forEach((p, i) => out.push({ h: { kind: 'right', i }, p }));
  return out;
}

export function cloneWarpGrid(g: WarpGrid): WarpGrid {
  return {
    corners: g.corners.map((p) => ({ ...p })),
    topInner: g.topInner.map((p) => ({ ...p })),
    bottomInner: g.bottomInner.map((p) => ({ ...p })),
    leftInner: g.leftInner.map((p) => ({ ...p })),
    rightInner: g.rightInner.map((p) => ({ ...p })),
  };
}

export function moveWarpHandle(g: WarpGrid, h: WarpHandle, np: WarpPt): WarpGrid {
  const next = cloneWarpGrid(g);
  if (h.kind === 'corner') next.corners[h.i] = np;
  else if (h.kind === 'top') next.topInner[h.i] = np;
  else if (h.kind === 'bottom') next.bottomInner[h.i] = np;
  else if (h.kind === 'left') next.leftInner[h.i] = np;
  else next.rightInner[h.i] = np;
  return next;
}

export function mapWarpGrid(g: WarpGrid, fn: (p: WarpPt) => WarpPt): WarpGrid {
  return {
    corners: g.corners.map(fn),
    topInner: g.topInner.map(fn),
    bottomInner: g.bottomInner.map(fn),
    leftInner: g.leftInner.map(fn),
    rightInner: g.rightInner.map(fn),
  };
}

/** Change the number of segments of an edge, keeping its current curved shape. */
export function setWarpEdgeCount(g: WarpGrid, edge: WarpEdge, n: number): WarpGrid {
  const e = warpEdgesOf(g);
  const resample = (pts: WarpPt[]): WarpPt[] => {
    const out: WarpPt[] = [];
    for (let i = 1; i < n; i++) out.push(sampleWarpEdge(pts, i / n));
    return out;
  };
  const next = cloneWarpGrid(g);
  if (edge === 'top') next.topInner = resample(e.top);
  else if (edge === 'bottom') next.bottomInner = resample(e.bottom);
  else {
    next.leftInner = resample(e.left);
    next.rightInner = resample(e.right);
  }
  return next;
}

export function sampleWarpEdge(edge: WarpPt[], t: number): WarpPt {
  const K = edge.length - 1;
  if (K <= 0) return edge[0];
  const x = Math.max(0, Math.min(1, t)) * K;
  let i = Math.floor(x);
  if (i >= K) i = K - 1;
  return lerpPt(edge[i], edge[i + 1], x - i);
}

/** Coons patch point: u = 0..1 left->right, v = 0..1 top->bottom. */
export function coonsPoint(u: number, v: number, e: WarpEdges): WarpPt {
  const T = sampleWarpEdge(e.top, u);
  const B = sampleWarpEdge(e.bottom, u);
  const L = sampleWarpEdge(e.left, v);
  const R = sampleWarpEdge(e.right, v);
  const P00 = e.top[0];
  const P10 = e.top[e.top.length - 1];
  const P01 = e.bottom[0];
  const P11 = e.bottom[e.bottom.length - 1];
  const lc = { x: (1 - u) * L.x + u * R.x, y: (1 - u) * L.y + u * R.y };
  const ld = { x: (1 - v) * T.x + v * B.x, y: (1 - v) * T.y + v * B.y };
  const bl = {
    x: (1 - u) * (1 - v) * P00.x + u * (1 - v) * P10.x + (1 - u) * v * P01.x + u * v * P11.x,
    y: (1 - u) * (1 - v) * P00.y + u * (1 - v) * P10.y + (1 - u) * v * P01.y + u * v * P11.y,
  };
  return { x: lc.x + ld.x - bl.x, y: lc.y + ld.y - bl.y };
}

/** Closed perimeter polygon (TL → top → TR → right → BR → bottom (rev) → BL → left (rev)). */
export function warpPerimeter(g: WarpGrid): WarpPt[] {
  return [
    g.corners[0],
    ...g.topInner,
    g.corners[1],
    ...g.rightInner,
    g.corners[2],
    ...g.bottomInner.slice().reverse(),
    g.corners[3],
    ...g.leftInner.slice().reverse(),
  ];
}

export function pointInPolygon(p: WarpPt, poly: WarpPt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-12) + a.x) inside = !inside;
  }
  return inside;
}
