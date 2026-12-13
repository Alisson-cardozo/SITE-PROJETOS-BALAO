/**
 * VTracer-inspired true vector color & outline tracer:
 * 1. Anti-alias fringe / shadow halo snapping (removes gray/dark transition pixels on sharp edges)
 * 2. Connected-component speckle filtering (`filterSpeckleLabels` — like VTracer's `filter_speckle`)
 * 3. Oriented closed-loop polygon extraction per color layer (with automatic holes via `evenodd`)
 * 4. Ramer-Douglas-Peucker simplification + corner-preserving quadratic Bézier spline rendering
 * 5. Single-stroke shared-edge vector path extraction for CAD/plotter `outlineOnly` mode
 */

export type NormalizedVectorPath = {
  points: Array<[number, number]>; // [u, v] in [0..1]
  closed: boolean;
};

/**
 * Removes 1-2px anti-aliasing transition halos along sharp color borders
 * (e.g. dark-green fringe between bright green and black, or gray fringe between white and black).
 */
export function removeAntiAliasHalos(
  labels: Int16Array,
  paletteRgb: Array<[number, number, number]>,
  w: number,
  h: number
): Int16Array {
  const out = new Int16Array(labels);

  const isBetweenColors = (
    c: [number, number, number],
    a: [number, number, number],
    b: [number, number, number]
  ): number => {
    // Check if `c` lies close to the RGB segment A--B (meaning `c` is an anti-alias blend of A & B)
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1800) return -1;
    const t = ((c[0] - a[0]) * abx + (c[1] - a[1]) * aby + (c[2] - a[2]) * abz) / lenSq;
    if (t <= 0.08 || t >= 0.92) return -1;
    const px = a[0] + t * abx;
    const py = a[1] + t * aby;
    const pz = a[2] + t * abz;
    const distSq = (c[0] - px) * (c[0] - px) + (c[1] - py) * (c[1] - py) + (c[2] - pz) * (c[2] - pz);
    if (distSq > 2600) return -1;
    return t < 0.5 ? 0 : 1;
  };

  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? labels : new Int16Array(out);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const cur = src[idx];
        if (cur < 0 || cur >= paletteRgb.length) continue;

        // Check horizontal (left/right) and vertical (top/bottom) pairs
        const pairs: Array<[number, number]> = [
          [src[idx - 1], src[idx + 1]],
          [src[idx - w], src[idx + w]],
        ];

        for (const [nA, nB] of pairs) {
          if (nA < 0 || nB < 0 || nA === cur || nB === cur || nA === nB) continue;
          if (nA >= paletteRgb.length || nB >= paletteRgb.length) continue;
          const pick = isBetweenColors(paletteRgb[cur], paletteRgb[nA], paletteRgb[nB]);
          if (pick === 0) {
            out[idx] = nA;
            break;
          } else if (pick === 1) {
            out[idx] = nB;
            break;
          }
        }
      }
    }
  }

  return out;
}

/**
 * Connected-component speckle filter (VTracer `filter_speckle`):
 * Absorbs every small island/speckle with area < `minAreaPx` into its most frequent
 * surrounding neighbor color. Eliminates noise dots, jagged fringes, and shadow artifacts!
 */
export function filterSpeckleLabels(
  labels: Int16Array,
  w: number,
  h: number,
  minAreaPx = 24
): Int16Array {
  const out = new Int16Array(labels);
  const total = w * h;
  if (minAreaPx <= 1 || total === 0) return out;

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const compPixels = new Int32Array(total);

  for (let start = 0; start < total; start++) {
    if (visited[start]) continue;
    const lbl = out[start];
    if (lbl < 0) {
      visited[start] = 1;
      continue;
    }

    let qHead = 0;
    let qTail = 0;
    let compLen = 0;
    visited[start] = 1;
    queue[qTail++] = start;

    const neighborCounts = new Map<number, number>();

    while (qHead < qTail) {
      const p = queue[qHead++];
      compPixels[compLen++] = p;
      const x = p % w;
      const y = (p - x) / w;

      const checkNeighbor = (np: number) => {
        const nl = out[np];
        if (nl === lbl) {
          if (!visited[np]) {
            visited[np] = 1;
            queue[qTail++] = np;
          }
        } else if (nl >= 0) {
          neighborCounts.set(nl, (neighborCounts.get(nl) || 0) + 1);
        }
      };

      if (x > 0) checkNeighbor(p - 1);
      if (x + 1 < w) checkNeighbor(p + 1);
      if (y > 0) checkNeighbor(p - w);
      if (y + 1 < h) checkNeighbor(p + w);
    }

    if (compLen < minAreaPx && neighborCounts.size > 0) {
      let bestLbl = lbl;
      let bestCnt = -1;
      for (const [nl, cnt] of neighborCounts.entries()) {
        if (cnt > bestCnt) {
          bestCnt = cnt;
          bestLbl = nl;
        }
      }
      if (bestLbl !== lbl) {
        for (let i = 0; i < compLen; i++) {
          out[compPixels[i]] = bestLbl;
        }
      }
    }
  }

  return out;
}

/**
 * Removes isolated 1-2px speckle noise & jagged spurs from a quantized label grid
 * before vector tracing so curves stay clean and organized.
 */
export function despeckleLabels(
  labels: Int16Array,
  w: number,
  h: number,
  passes = 2
): Int16Array {
  let src = new Int16Array(labels);
  let dst = new Int16Array(labels.length);

  for (let pass = 0; pass < passes; pass++) {
    dst.set(src);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const cur = src[idx];
        const neigh = [
          src[idx - w - 1],
          src[idx - w],
          src[idx - w + 1],
          src[idx - 1],
          src[idx + 1],
          src[idx + w - 1],
          src[idx + w],
          src[idx + w + 1],
        ];

        let same = 0;
        for (let k = 0; k < 8; k++) {
          if (neigh[k] === cur) same++;
        }
        if (same >= 3) continue;

        let bestLbl = cur;
        let bestCnt = 0;
        for (let k = 0; k < 8; k++) {
          const cand = neigh[k];
          let c = 0;
          for (let j = 0; j < 8; j++) {
            if (neigh[j] === cand) c++;
          }
          if (c > bestCnt) {
            bestCnt = c;
            bestLbl = cand;
          }
        }
        if (bestCnt >= 4) {
          dst[idx] = bestLbl;
        }
      }
    }
    const tmp = src;
    src = dst;
    dst = tmp;
  }

  return src;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

function rdpSimplify(pts: Array<[number, number]>, epsilon: number): Array<[number, number]> {
  if (pts.length <= 2) return pts;
  const epsSq = epsilon * epsilon;

  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDistSq = -1;
    let index = -1;
    const [ax, ay] = pts[start];
    const [bx, by] = pts[end];

    for (let i = start + 1; i < end; i++) {
      const dSq = pointToSegmentDistSq(pts[i][0], pts[i][1], ax, ay, bx, by);
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        index = i;
      }
    }

    if (maxDistSq > epsSq && index > start && index < end) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  const out: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function simplifyClosedLoop(pts: Array<[number, number]>, epsilon: number): Array<[number, number]> {
  const n = pts.length;
  if (n < 4) return pts;
  const mid = Math.floor(n / 2);
  const half1 = rdpSimplify(pts.slice(0, mid + 1), epsilon);
  const half2 = rdpSimplify([...pts.slice(mid), pts[0]], epsilon);
  return [...half1.slice(0, -1), ...half2.slice(0, -1)];
}

/**
 * Corner-preserving Chaikin smoothing: sharp corners (angle < ~65 deg) stay crisp like VTracer,
 * while curved segments become silky smooth splines.
 */
function chaikinSmoothCornerPreserving(
  pts: Array<[number, number]>,
  closed: boolean,
  iterations: number
): Array<[number, number]> {
  let cur = pts;
  for (let iter = 0; iter < iterations; iter++) {
    const n = cur.length;
    if (n < 3) break;
    const isSharp = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) {
        isSharp[i] = 1;
        continue;
      }
      const prev = cur[(i - 1 + n) % n];
      const curr = cur[i];
      const next = cur[(i + 1) % n];
      const v1x = curr[0] - prev[0];
      const v1y = curr[1] - prev[1];
      const v2x = next[0] - curr[0];
      const v2y = next[1] - curr[1];
      const l1 = Math.hypot(v1x, v1y) || 1;
      const l2 = Math.hypot(v2x, v2y) || 1;
      const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
      // dot < 0.35 means a sharp bend (> ~70 degrees change of direction)
      if (dot < 0.32) {
        isSharp[i] = 1;
      }
    }

    const nextPts: Array<[number, number]> = [];
    if (closed) {
      for (let i = 0; i < n; i++) {
        const p0 = cur[i];
        const p1 = cur[(i + 1) % n];
        if (isSharp[i]) {
          nextPts.push(p0);
        } else {
          nextPts.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
        }
        if (!isSharp[(i + 1) % n]) {
          nextPts.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
        }
      }
    } else {
      nextPts.push(cur[0]);
      for (let i = 0; i < n - 1; i++) {
        const p0 = cur[i];
        const p1 = cur[i + 1];
        if (i > 0 && isSharp[i]) {
          nextPts.push(p0);
        } else {
          nextPts.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
        }
        if (i + 1 < n - 1 && !isSharp[i + 1]) {
          nextPts.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
        }
      }
      nextPts.push(cur[n - 1]);
    }
    cur = nextPts;
  }
  return cur;
}

/**
 * Traces all oriented closed polygon loops (outer boundaries + holes) for a single color class.
 * Used to fill razor-sharp vector color shapes with `ctx.fill('evenodd')` (VTracer style).
 */
export function traceColorLayerLoops(
  labels: Int16Array,
  targetClass: number,
  w: number,
  h: number,
  smoothness = 1.5
): Array<Array<[number, number]>> {
  const stride = w + 1;
  // Directed adjacency map: vertexKey -> list of outgoing next vertexKeys
  const outEdges = new Map<number, number[]>();
  const addDirEdge = (u: number, v: number) => {
    let arr = outEdges.get(u);
    if (!arr) {
      arr = [];
      outEdges.set(u, arr);
    }
    arr.push(v);
  };

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (labels[row + x] !== targetClass) continue;
      // Top edge (left -> right)
      if (y === 0 || labels[(y - 1) * w + x] !== targetClass) {
        addDirEdge(y * stride + x, y * stride + (x + 1));
      }
      // Right edge (top -> bottom)
      if (x + 1 === w || labels[row + x + 1] !== targetClass) {
        addDirEdge(y * stride + (x + 1), (y + 1) * stride + (x + 1));
      }
      // Bottom edge (right -> left)
      if (y + 1 === h || labels[(y + 1) * w + x] !== targetClass) {
        addDirEdge((y + 1) * stride + (x + 1), (y + 1) * stride + x);
      }
      // Left edge (bottom -> top)
      if (x === 0 || labels[row + x - 1] !== targetClass) {
        addDirEdge((y + 1) * stride + x, y * stride + x);
      }
    }
  }

  const loops: Array<Array<[number, number]>> = [];
  const toXY = (k: number): [number, number] => [k % stride, Math.floor(k / stride)];

  // Walk directed edges into closed loops (always turning right at saddle points)
  for (const [startV, nextList] of outEdges.entries()) {
    while (nextList.length > 0) {
      let cur = startV;
      let nxt = nextList.pop()!;
      const loop: Array<[number, number]> = [toXY(cur)];
      let prev = cur;
      cur = nxt;

      let guard = 0;
      const maxSteps = w * h * 4 + 16;
      while (cur !== startV && guard < maxSteps) {
        guard++;
        loop.push(toXY(cur));
        const outs = outEdges.get(cur);
        if (!outs || outs.length === 0) break;
        if (outs.length === 1) {
          nxt = outs.pop()!;
        } else {
          // Saddle point (2 outgoing): pick the sharpest right turn to keep loops non-crossing
          const [px, py] = toXY(prev);
          const [cx, cy] = toXY(cur);
          const dx = cx - px;
          const dy = cy - py;
          // Right-turn vector in screen coords (y-down) is (-dy, dx)
          const rtx = -dy;
          const rty = dx;
          let bestIdx = 0;
          let bestScore = -999;
          for (let i = 0; i < outs.length; i++) {
            const [ox, oy] = toXY(outs[i]);
            const score = (ox - cx) * rtx + (oy - cy) * rty;
            if (score > bestScore) {
              bestScore = score;
              bestIdx = i;
            }
          }
          nxt = outs.splice(bestIdx, 1)[0];
        }
        prev = cur;
        cur = nxt;
      }

      if (loop.length >= 4) {
        const epsilon = Math.max(0.75, 0.9 + smoothness * 0.42);
        const simplified = simplifyClosedLoop(loop, epsilon);
        if (simplified.length >= 3) {
          const passes = smoothness >= 0.5 ? 2 : 1;
          const smoothed = chaikinSmoothCornerPreserving(simplified, true, passes);
          loops.push(smoothed.map(([px, py]) => [px / w, py / h]));
        }
      }
    }
  }

  return loops;
}

/**
 * Extracts clean, single-stroke, smooth vector curves along all boundaries between
 * quantized color regions in `labels`.
 */
export function traceLabelBoundariesToVectorPaths(
  labels: Int16Array,
  visibleClass: boolean[],
  w: number,
  h: number,
  smoothness = 1.5
): NormalizedVectorPath[] {
  const stride = w + 1;

  const regionAt = (x: number, y: number): number => {
    const lbl = labels[y * w + x];
    if (lbl < 0 || !visibleClass[lbl]) return -1;
    return lbl;
  };

  const adj = new Map<number, number[]>();
  const addEdge = (u: number, v: number) => {
    let lu = adj.get(u);
    if (!lu) {
      lu = [];
      adj.set(u, lu);
    }
    lu.push(v);
    let lv = adj.get(v);
    if (!lv) {
      lv = [];
      adj.set(v, lv);
    }
    lv.push(u);
  };

  for (let y = 1; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = regionAt(x, y - 1);
      const b = regionAt(x, y);
      if (a !== b) {
        addEdge(y * stride + x, y * stride + (x + 1));
      }
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w; x++) {
      const a = regionAt(x - 1, y);
      const b = regionAt(x, y);
      if (a !== b) {
        addEdge(y * stride + x, (y + 1) * stride + x);
      }
    }
  }

  const visitedEdges = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const rawChains: Array<{ pts: Array<[number, number]>; closed: boolean }> = [];
  const toXY = (key: number): [number, number] => [key % stride, Math.floor(key / stride)];

  const walkChain = (start: number, firstNext: number): void => {
    const ek0 = edgeKey(start, firstNext);
    if (visitedEdges.has(ek0)) return;
    visitedEdges.add(ek0);

    const pts: Array<[number, number]> = [toXY(start), toXY(firstNext)];
    let prev = start;
    let cur = firstNext;

    while (true) {
      const neighbors = adj.get(cur);
      if (!neighbors || neighbors.length !== 2) break;
      const nxt = neighbors[0] === prev ? neighbors[1] : neighbors[0];
      const ek = edgeKey(cur, nxt);
      if (visitedEdges.has(ek)) break;
      visitedEdges.add(ek);
      if (nxt === start) {
        rawChains.push({ pts, closed: true });
        return;
      }
      pts.push(toXY(nxt));
      prev = cur;
      cur = nxt;
    }

    rawChains.push({ pts, closed: false });
  };

  for (const [v, neighbors] of adj.entries()) {
    if (neighbors.length === 2) continue;
    for (const nxt of neighbors) {
      walkChain(v, nxt);
    }
  }

  for (const [v, neighbors] of adj.entries()) {
    if (neighbors.length !== 2) continue;
    for (const nxt of neighbors) {
      if (!visitedEdges.has(edgeKey(v, nxt))) {
        walkChain(v, nxt);
      }
    }
  }

  const minSegs = Math.max(6, Math.round(7 + smoothness * 3));
  const epsilon = Math.max(0.85, 1.0 + smoothness * 0.5);
  const smoothPasses = smoothness >= 0.5 ? 2 : 1;

  const result: NormalizedVectorPath[] = [];
  for (const chain of rawChains) {
    if (chain.closed && chain.pts.length < minSegs) continue;
    if (!chain.closed && chain.pts.length < 3) continue;

    let simplified: Array<[number, number]>;
    if (chain.closed) {
      simplified = simplifyClosedLoop(chain.pts, epsilon);
      if (simplified.length < 3) continue;
    } else {
      simplified = rdpSimplify(chain.pts, epsilon);
      if (simplified.length < 2) continue;
    }

    const smoothed = chaikinSmoothCornerPreserving(simplified, chain.closed, smoothPasses);
    result.push({ points: smoothed.map(([px, py]) => [px / w, py / h]), closed: chain.closed });
  }

  return result;
}
