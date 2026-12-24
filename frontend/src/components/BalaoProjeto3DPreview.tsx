import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Grid3x3, LayoutGrid, Loader2, Maximize2, Minimize2, RotateCw, Ruler, X } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BalloonThumbSvg } from './BalloonThumbSvg';
import { MoldCatalogPickerModal } from './MoldCatalogPickerModal';
import {
  buildMoldCatalogIndex,
  computeMoldArcMetrics,
  loadMoldCatalogData,
  type MoldArcMetrics,
  type MoldDataEntry,
  type MoldOption,
} from '../lib/moldCatalog';

const SCALE_PRESETS_CM = [300, 400, 500, 600, 800, 1000];

export interface BalaoProjeto3DPreviewProps {
  colors: string[];
  gridWidth: number;
  gridHeight: number;
  gomos: number;
  tacosPorGomo: number;
  tacoSizeCm: number;
  tamanhoBalaoCm: number;
  backgroundColor?: string;
  mode: 'balao' | 'grade-livre';
  selectedMoldKey: string;
  onChangeMoldKey: (key: string) => void;
  expanded: boolean;
  onToggleExpand: () => void;
  onClose: () => void;
}

type FitMode3D = 'real' | 'esticar';
type AlignV3D = 'boca' | 'bojo' | 'bico';

interface ProfileSampler {
  sample: (arcFrac: number) => { r: number; y: number; nr: number; ny: number };
}

function createProfileSampler(entry: MoldDataEntry, metrics: MoldArcMetrics): ProfileSampler {
  const perimeter = entry.perimeter;
  const heightAcum = entry.heightAcum;
  const n = Math.min(perimeter.length, heightAcum.length);
  const { arcBase, totalArcBase, rawHeight, rawMaxPerimeter } = metrics;

  const rawMaxR = rawMaxPerimeter / (2 * Math.PI);
  const norm = 2.0 / Math.max(rawHeight, rawMaxR * 2, 0.001);
  const yOffset = (-rawHeight * norm) / 2;

  const radii = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    radii[i] = (Math.max(0, Number(perimeter[i]) || 0) / (2 * Math.PI)) * norm;
    ys[i] = (Number(heightAcum[i]) || 0) * norm + yOffset;
  }

  // Tangente/normal suave em cada estacao
  const nrs = new Float64Array(n);
  const nys = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(n - 1, i + 1);
    const dr = radii[i1] - radii[i0];
    const dy = ys[i1] - ys[i0];
    const len = Math.hypot(dr, dy) || 1;
    nrs[i] = dy / len;
    nys[i] = -dr / len;
  }

  return {
    sample: (arcFrac: number) => {
      const clamped = Math.max(0, Math.min(1, arcFrac));
      if (n < 2) {
        return { r: 0.4, y: clamped * 2 - 1, nr: 1, ny: 0 };
      }
      const targetS = clamped * totalArcBase;
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (arcBase[mid] <= targetS) lo = mid;
        else hi = mid;
      }
      const s0 = arcBase[lo];
      const s1 = arcBase[hi];
      const t = s1 > s0 ? Math.max(0, Math.min(1, (targetS - s0) / (s1 - s0))) : 0;

      const r = radii[lo] + (radii[hi] - radii[lo]) * t;
      const y = ys[lo] + (ys[hi] - ys[lo]) * t;
      let nr = nrs[lo] + (nrs[hi] - nrs[lo]) * t;
      let ny = nys[lo] + (nys[hi] - nys[lo]) * t;
      const nLen = Math.hypot(nr, ny) || 1;
      nr /= nLen;
      ny /= nLen;
      return { r, y, nr, ny };
    },
  };
}

function buildLinearRgbResolver(): (hex: string) => [number, number, number] {
  const cache = new Map<string, [number, number, number]>();
  const tmp = new THREE.Color();
  return (hex: string) => {
    const key = hex || '#ffffff';
    let rgb = cache.get(key);
    if (!rgb) {
      try {
        tmp.set(key);
      } catch {
        tmp.set('#ffffff');
      }
      rgb = [tmp.r, tmp.g, tmp.b];
      cache.set(key, rgb);
    }
    return rgb;
  };
}

export function BalaoProjeto3DPreview({
  colors,
  gridWidth,
  gridHeight,
  gomos,
  tacoSizeCm,
  tamanhoBalaoCm,
  backgroundColor = '#ffffff',
  mode,
  selectedMoldKey,
  onChangeMoldKey,
  expanded,
  onToggleExpand,
  onClose,
}: BalaoProjeto3DPreviewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const orthoCameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const activeCameraRef = useRef<THREE.Camera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const seamsRef = useRef<THREE.LineSegments | null>(null);
  const tacoLinesRef = useRef<THREE.LineSegments | null>(null);
  const lastCameraMoldKeyRef = useRef<string>('');
  const autoRotateRef = useRef(true);

  const [modelsData, setModelsData] = useState<Record<string, MoldDataEntry> | null>(null);
  const [modelsList, setModelsList] = useState<MoldOption[]>([]);
  const [modelsByCategory, setModelsByCategory] = useState<Record<string, MoldOption[]>>({});
  const [loadingModels, setLoadingModels] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);

  const [autoRotate, setAutoRotate] = useState(true);
  const [cameraProjection, setCameraProjection] = useState<'perspective' | 'orthographic'>('perspective');
  const [showGomoSeams, setShowGomoSeams] = useState(false);
  const [showTacoGrid, setShowTacoGrid] = useState(false);
  const [repeatAround, setRepeatAround] = useState(1);
  const [bgMode, setBgMode] = useState<'escuro' | 'ceu' | 'claro'>('escuro');

  const projectHeightCm = Math.max(1, gridHeight * Math.max(0.5, tacoSizeCm));
  const projectWidthCm = Math.max(1, gridWidth * Math.max(0.5, tacoSizeCm));

  const [balloonScaleCm, setBalloonScaleCm] = useState<number>(() =>
    mode === 'balao' ? Math.max(50, tamanhoBalaoCm || 500) : 500
  );
  const [fitMode, setFitMode] = useState<FitMode3D>('real');
  const [alignV, setAlignV] = useState<AlignV3D>('bojo');

  useEffect(() => {
    if (mode === 'balao') {
      setBalloonScaleCm(Math.max(50, tamanhoBalaoCm || 500));
    } else {
      setBalloonScaleCm(500);
    }
  }, [mode, tamanhoBalaoCm]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    let cancelled = false;
    setLoadingModels(true);
    setLoadError(null);
    loadMoldCatalogData()
      .then((data) => {
        if (cancelled) return;
        setModelsData(data);
        const { list, byCategory } = buildMoldCatalogIndex(data);
        setModelsList(list);
        setModelsByCategory(byCategory);

        if (!selectedMoldKey || !data[selectedMoldKey]) {
          const fallback = data['Piao3'] ? 'Piao3' : (list[0]?.key ?? '');
          if (fallback) onChangeMoldKey(fallback);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Erro ao carregar modelos 3D');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingModels(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentModelInfo = useMemo(() => {
    const found = modelsList.find((m) => m.key === selectedMoldKey);
    const data = modelsData?.[selectedMoldKey];
    const metrics = data ? computeMoldArcMetrics(data) : null;
    const scaleFactor = metrics ? balloonScaleCm / metrics.totalArcBase : 1;
    const maxPerimCm = metrics ? metrics.rawMaxPerimeter * scaleFactor : balloonScaleCm * 1.8;
    const bellyHeightCm = metrics ? metrics.rawHeight * scaleFactor : balloonScaleCm * 0.85;
    return {
      name: found?.name || selectedMoldKey || 'Selecione um modelo',
      category: found?.category || '',
      data,
      metrics,
      maxPerimCm,
      bellyHeightCm,
    };
  }, [modelsList, modelsData, selectedMoldKey, balloonScaleCm]);

  // Inicializa cena Three.js
  useEffect(() => {
    const container = stageRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    sceneRef.current = scene;

    const w = Math.max(container.clientWidth, 240);
    const h = Math.max(container.clientHeight, 240);
    const aspect = w / h;
    const camera = new THREE.PerspectiveCamera(42, aspect, 0.01, 100);
    camera.position.set(0, 0.25, 3.0);
    cameraRef.current = camera;

    const initHalfH = 3.0 * Math.tan(THREE.MathUtils.degToRad(42 / 2));
    const orthoCamera = new THREE.OrthographicCamera(
      -initHalfH * aspect,
      initHalfH * aspect,
      initHalfH,
      -initHalfH,
      0.1,
      200
    );
    orthoCamera.position.set(0, 0.4, 5.0);
    orthoCamera.lookAt(0, 0, 0);
    orthoCameraRef.current = orthoCamera;
    activeCameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 1.6;
    controlsRef.current = controls;

    const ambient = new THREE.AmbientLight(0xffffff, 1.45);
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.85);
    const key = new THREE.DirectionalLight(0xfffbeb, 1.05);
    key.position.set(4, 6, 5);
    const fill = new THREE.DirectionalLight(0xe0f2fe, 0.6);
    fill.position.set(-4, -2, -4);
    scene.add(ambient, hemi, key, fill);

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.03,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    scene.add(mesh);
    meshRef.current = mesh;

    const seamsMat = new THREE.LineBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.42,
    });
    const seamsLines = new THREE.LineSegments(new THREE.BufferGeometry(), seamsMat);
    scene.add(seamsLines);
    seamsRef.current = seamsLines;

    const tacoLinesMat = new THREE.LineBasicMaterial({
      color: 0x334155,
      transparent: true,
      opacity: 0.28,
    });
    const tacoLines = new THREE.LineSegments(new THREE.BufferGeometry(), tacoLinesMat);
    scene.add(tacoLines);
    tacoLinesRef.current = tacoLines;

    const resizeObserver = new ResizeObserver(() => {
      if (!container || !rendererRef.current || !cameraRef.current) return;
      const cw = Math.max(container.clientWidth, 1);
      const ch = Math.max(container.clientHeight, 1);
      const nextAspect = cw / ch;
      cameraRef.current.aspect = nextAspect;
      cameraRef.current.updateProjectionMatrix();
      if (orthoCameraRef.current) {
        const halfH = Math.abs(orthoCameraRef.current.top - orthoCameraRef.current.bottom) / 2 || 1.4;
        orthoCameraRef.current.left = -halfH * nextAspect;
        orthoCameraRef.current.right = halfH * nextAspect;
        orthoCameraRef.current.top = halfH;
        orthoCameraRef.current.bottom = -halfH;
        orthoCameraRef.current.updateProjectionMatrix();
      }
      rendererRef.current.setSize(cw, ch);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, activeCameraRef.current || camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      mesh.geometry.dispose();
      material.dispose();
      seamsLines.geometry.dispose();
      seamsMat.dispose();
      tacoLines.geometry.dispose();
      tacoLinesMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      orthoCameraRef.current = null;
      activeCameraRef.current = null;
      controlsRef.current = null;
      meshRef.current = null;
      seamsRef.current = null;
      tacoLinesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (bgMode === 'claro') scene.background = new THREE.Color(0xf1f5f9);
    else if (bgMode === 'ceu') scene.background = new THREE.Color(0x0ea5e9);
    else scene.background = new THREE.Color(0x0b1220);
  }, [bgMode]);

  useEffect(() => {
    const persp = cameraRef.current;
    const ortho = orthoCameraRef.current;
    const controls = controlsRef.current;
    const container = stageRef.current;
    if (!persp || !ortho || !controls) return;

    const aspect =
      container && container.clientWidth > 0 && container.clientHeight > 0
        ? container.clientWidth / container.clientHeight
        : persp.aspect || 1;

    if (cameraProjection === 'orthographic') {
      if (activeCameraRef.current !== ortho) {
        const dist = Math.max(0.1, persp.position.distanceTo(controls.target));
        const halfH = dist * Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
        const halfW = halfH * aspect;
        const dir = persp.position.clone().sub(controls.target);
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
        else dir.normalize();
        const safeOrthoDist = Math.max(dist, 5.0);
        ortho.left = -halfW;
        ortho.right = halfW;
        ortho.top = halfH;
        ortho.bottom = -halfH;
        ortho.zoom = 1;
        ortho.near = 0.1;
        ortho.far = Math.max(200, safeOrthoDist + 100);
        ortho.position.copy(controls.target).addScaledVector(dir, safeOrthoDist);
        ortho.lookAt(controls.target);
        ortho.updateProjectionMatrix();
        activeCameraRef.current = ortho;
        controls.object = ortho;
        controls.update();
      }
    } else if (activeCameraRef.current !== persp) {
      const effectiveHalfH = Math.abs(ortho.top - ortho.bottom) / (2 * Math.max(0.05, ortho.zoom));
      const newDist = Math.max(0.25, effectiveHalfH / Math.tan(THREE.MathUtils.degToRad(persp.fov / 2)));
      const dir = ortho.position.clone().sub(controls.target);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      else dir.normalize();
      persp.position.copy(controls.target).addScaledVector(dir, newDist);
      persp.aspect = aspect;
      persp.near = Math.max(0.01, newDist - 12);
      persp.far = Math.max(100, newDist + 100);
      persp.updateProjectionMatrix();
      activeCameraRef.current = persp;
      controls.object = persp;
      controls.update();
    }
  }, [cameraProjection]);

  // Constroi geometria 3D nitida com cor exata por taco (zero mipmap/textura embacada!)
  useEffect(() => {
    const mesh = meshRef.current;
    const seamsLines = seamsRef.current;
    const tacoLines = tacoLinesRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (
      !mesh ||
      !seamsLines ||
      !tacoLines ||
      !camera ||
      !controls ||
      !modelsData ||
      !selectedMoldKey ||
      !colors ||
      gridWidth <= 0 ||
      gridHeight <= 0
    ) {
      return;
    }

    const entry = modelsData[selectedMoldKey];
    if (!entry || !Array.isArray(entry.perimeter) || !Array.isArray(entry.heightAcum) || entry.perimeter.length < 2) {
      return;
    }

    const metrics = computeMoldArcMetrics(entry);
    const sampler = createProfileSampler(entry, metrics);
    const resolveRgb = buildLinearRgbResolver();
    const bgRgb = resolveRgb(backgroundColor || '#ffffff');

    // Calcula faixa vertical [vBottom, vTop] em [0, 1] onde 0 = boca e 1 = bico
    let vBottom = 0;
    let vTop = 1;
    if (fitMode === 'real') {
      const safeScaleCm = Math.max(10, balloonScaleCm);
      const fracH = Math.min(1, projectHeightCm / safeScaleCm);
      if (fracH >= 0.999) {
        vBottom = 0;
        vTop = 1;
      } else if (alignV === 'boca') {
        vBottom = 0;
        vTop = fracH;
      } else if (alignV === 'bico') {
        vTop = 1;
        vBottom = 1 - fracH;
      } else {
        vBottom = Math.max(0, Math.min(1 - fracH, metrics.bellyArcFrac - fracH / 2));
        vTop = vBottom + fracH;
      }
    }

    // Faixas verticais ao longo do balao:
    // Cada faixa tem { v0, v1, gridRow: number | null } (null = fundo liso acima/abaixo do projeto)
    interface VBand {
      v0: number;
      v1: number;
      gridRow: number | null;
      isRowEdgeBottom: boolean;
    }
    const vBands: VBand[] = [];
    const pushSmoothBackgroundBands = (a: number, b: number) => {
      if (b - a <= 1e-5) return;
      const steps = Math.max(2, Math.ceil((b - a) * 48));
      const dv = (b - a) / steps;
      for (let i = 0; i < steps; i += 1) {
        vBands.push({
          v0: a + i * dv,
          v1: a + (i + 1) * dv,
          gridRow: null,
          isRowEdgeBottom: false,
        });
      }
    };

    if (vBottom > 0.001) {
      pushSmoothBackgroundBands(0, vBottom);
    }

    const activeVHeight = Math.max(1e-5, vTop - vBottom);
    const subPerRow = Math.max(1, Math.ceil(36 / Math.max(1, gridHeight)));
    for (let rFromBottom = 0; rFromBottom < gridHeight; rFromBottom += 1) {
      const gridRow = gridHeight - 1 - rFromBottom;
      const rowV0 = vBottom + (rFromBottom / gridHeight) * activeVHeight;
      const rowV1 = vBottom + ((rFromBottom + 1) / gridHeight) * activeVHeight;
      const dv = (rowV1 - rowV0) / subPerRow;
      for (let s = 0; s < subPerRow; s += 1) {
        vBands.push({
          v0: rowV0 + s * dv,
          v1: rowV0 + (s + 1) * dv,
          gridRow,
          isRowEdgeBottom: s === 0,
        });
      }
    }

    if (vTop < 0.999) {
      pushSmoothBackgroundBands(vTop, 1);
    }

    // Faixas horizontais ao redor (u em [0, 1] -> theta = u * 2 * PI)
    interface HSlice {
      u0: number;
      u1: number;
      gridCol: number | null;
      isColStart: boolean;
    }
    const hSlices: HSlice[] = [];
    const pushSmoothBgHSlices = (uStart: number, uEnd: number) => {
      if (uEnd - uStart <= 1e-5) return;
      const steps = Math.max(1, Math.ceil((uEnd - uStart) * 56));
      const du = (uEnd - uStart) / steps;
      for (let i = 0; i < steps; i += 1) {
        hSlices.push({
          u0: uStart + i * du,
          u1: uStart + (i + 1) * du,
          gridCol: null,
          isColStart: false,
        });
      }
    };

    const pushPaintedHSlices = (uStart: number, uSpan: number) => {
      const subPerCol = Math.max(1, Math.ceil(48 * uSpan / Math.max(1, gridWidth)));
      for (let c = 0; c < gridWidth; c += 1) {
        const colU0 = uStart + (c / gridWidth) * uSpan;
        const colU1 = uStart + ((c + 1) / gridWidth) * uSpan;
        const du = (colU1 - colU0) / subPerCol;
        for (let s = 0; s < subPerCol; s += 1) {
          hSlices.push({
            u0: colU0 + s * du,
            u1: colU0 + (s + 1) * du,
            gridCol: c,
            isColStart: s === 0,
          });
        }
      }
    };

    if (mode === 'balao') {
      pushPaintedHSlices(0, 1);
    } else if (fitMode === 'esticar') {
      const rep = Math.max(1, repeatAround);
      const slotW = 1 / rep;
      for (let r = 0; r < rep; r += 1) {
        pushPaintedHSlices(r * slotW, slotW);
      }
    } else {
      const perimCm = Math.max(10, currentModelInfo.maxPerimCm || 900);
      const panelFracW = Math.min(1, projectWidthCm / perimCm);
      const rep = Math.max(1, repeatAround);
      if (rep === 1) {
        const leftPad = Math.max(0, (1 - panelFracW) / 2);
        if (leftPad > 1e-4) pushSmoothBgHSlices(0, leftPad);
        pushPaintedHSlices(leftPad, panelFracW);
        if (leftPad > 1e-4) pushSmoothBgHSlices(leftPad + panelFracW, 1);
      } else {
        const slotW = 1 / rep;
        const drawW = Math.min(slotW, panelFracW);
        const pad = Math.max(0, (slotW - drawW) / 2);
        for (let r = 0; r < rep; r += 1) {
          const base = r * slotW;
          if (pad > 1e-4) pushSmoothBgHSlices(base, base + pad);
          pushPaintedHSlices(base + pad, drawW);
          if (pad > 1e-4) pushSmoothBgHSlices(base + pad + drawW, base + slotW);
        }
      }
    }

    // Pre-amostra todos os anéis verticais + trig horizontais
    const nV = vBands.length;
    const nH = hSlices.length;
    const ringBottom = vBands.map((vb) => sampler.sample(vb.v0));
    const ringTop = sampler.sample(vBands[nV - 1].v1);
    const cosArr = new Float64Array(nH + 1);
    const sinArr = new Float64Array(nH + 1);
    for (let j = 0; j < nH; j += 1) {
      const th = hSlices[j].u0 * Math.PI * 2;
      cosArr[j] = Math.cos(th);
      sinArr[j] = Math.sin(th);
    }
    const lastTh = hSlices[nH - 1].u1 * Math.PI * 2;
    cosArr[nH] = Math.cos(lastTh);
    sinArr[nH] = Math.sin(lastTh);

    const totalQuads = nV * nH;
    const positions = new Float32Array(totalQuads * 18);
    const normals = new Float32Array(totalQuads * 18);
    const vertColors = new Float32Array(totalQuads * 18);

    let pIdx = 0;
    for (let i = 0; i < nV; i += 1) {
      const vb = vBands[i];
      const p0 = ringBottom[i];
      const p1 = i + 1 < nV ? ringBottom[i + 1] : ringTop;

      for (let j = 0; j < nH; j += 1) {
        const hs = hSlices[j];
        const c0 = cosArr[j];
        const s0 = sinArr[j];
        const c1 = cosArr[j + 1];
        const s1 = sinArr[j + 1];

        const [cr, cg, cb] =
          vb.gridRow !== null && hs.gridCol !== null
            ? resolveRgb(colors[vb.gridRow * gridWidth + hs.gridCol])
            : bgRgb;

        const x00 = p0.r * c0;
        const z00 = p0.r * s0;
        const x10 = p0.r * c1;
        const z10 = p0.r * s1;
        const x01 = p1.r * c0;
        const z01 = p1.r * s0;
        const x11 = p1.r * c1;
        const z11 = p1.r * s1;

        const nx00 = p0.nr * c0;
        const nz00 = p0.nr * s0;
        const nx10 = p0.nr * c1;
        const nz10 = p0.nr * s1;
        const nx01 = p1.nr * c0;
        const nz01 = p1.nr * s0;
        const nx11 = p1.nr * c1;
        const nz11 = p1.nr * s1;

        // Triangulo 1: (00, 10, 11)
        positions[pIdx] = x00;
        positions[pIdx + 1] = p0.y;
        positions[pIdx + 2] = z00;
        positions[pIdx + 3] = x10;
        positions[pIdx + 4] = p0.y;
        positions[pIdx + 5] = z10;
        positions[pIdx + 6] = x11;
        positions[pIdx + 7] = p1.y;
        positions[pIdx + 8] = z11;

        // Triangulo 2: (00, 11, 01)
        positions[pIdx + 9] = x00;
        positions[pIdx + 10] = p0.y;
        positions[pIdx + 11] = z00;
        positions[pIdx + 12] = x11;
        positions[pIdx + 13] = p1.y;
        positions[pIdx + 14] = z11;
        positions[pIdx + 15] = x01;
        positions[pIdx + 16] = p1.y;
        positions[pIdx + 17] = z01;

        normals[pIdx] = nx00;
        normals[pIdx + 1] = p0.ny;
        normals[pIdx + 2] = nz00;
        normals[pIdx + 3] = nx10;
        normals[pIdx + 4] = p0.ny;
        normals[pIdx + 5] = nz10;
        normals[pIdx + 6] = nx11;
        normals[pIdx + 7] = p1.ny;
        normals[pIdx + 8] = nz11;

        normals[pIdx + 9] = nx00;
        normals[pIdx + 10] = p0.ny;
        normals[pIdx + 11] = nz00;
        normals[pIdx + 12] = nx11;
        normals[pIdx + 13] = p1.ny;
        normals[pIdx + 14] = nz11;
        normals[pIdx + 15] = nx01;
        normals[pIdx + 16] = p1.ny;
        normals[pIdx + 17] = nz01;

        for (let v = 0; v < 6; v += 1) {
          const base = pIdx + v * 3;
          vertColors[base] = cr;
          vertColors[base + 1] = cg;
          vertColors[base + 2] = cb;
        }
        pIdx += 18;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(vertColors, 3));
    geometry.computeBoundingSphere();

    const prevGeo = mesh.geometry;
    mesh.geometry = geometry;
    prevGeo.dispose();

    // Costura dos gomos (linhas meridianas)
    const seamPos: number[] = [];
    if (showGomoSeams && mode === 'balao' && gomos > 0) {
      const eps = 1.004;
      const seamSteps = 64;
      const seamPts = Array.from({ length: seamSteps + 1 }, (_, k) => sampler.sample(k / seamSteps));
      for (let g = 0; g < gomos; g += 1) {
        const th = (g / gomos) * Math.PI * 2;
        const c = Math.cos(th);
        const s = Math.sin(th);
        for (let k = 0; k < seamSteps; k += 1) {
          const a = seamPts[k];
          const b = seamPts[k + 1];
          seamPos.push(a.r * eps * c, a.y, a.r * eps * s, b.r * eps * c, b.y, b.r * eps * s);
        }
      }
    }
    const prevSeamsGeo = seamsLines.geometry;
    const nextSeamsGeo = new THREE.BufferGeometry();
    nextSeamsGeo.setAttribute('position', new THREE.Float32BufferAttribute(seamPos, 3));
    seamsLines.geometry = nextSeamsGeo;
    prevSeamsGeo.dispose();

    // Grade dos tacos sobre o projeto
    const tacoPos: number[] = [];
    if (showTacoGrid) {
      const eps = 1.003;
      const rowStep = Math.max(1, Math.ceil(gridHeight / 120));
      for (let rFromBottom = 0; rFromBottom <= gridHeight; rFromBottom += rowStep) {
        const vFrac = vBottom + (rFromBottom / gridHeight) * activeVHeight;
        const ringPt = sampler.sample(vFrac);
        for (let j = 0; j < nH; j += 1) {
          if (hSlices[j].gridCol === null) continue;
          tacoPos.push(
            ringPt.r * eps * cosArr[j],
            ringPt.y,
            ringPt.r * eps * sinArr[j],
            ringPt.r * eps * cosArr[j + 1],
            ringPt.y,
            ringPt.r * eps * sinArr[j + 1]
          );
        }
      }
      for (let j = 0; j < nH; j += 1) {
        if (!hSlices[j].isColStart) continue;
        const c = cosArr[j];
        const s = sinArr[j];
        for (let i = 0; i < nV; i += 1) {
          if (vBands[i].gridRow === null) continue;
          const a = ringBottom[i];
          const b = i + 1 < nV ? ringBottom[i + 1] : ringTop;
          tacoPos.push(a.r * eps * c, a.y, a.r * eps * s, b.r * eps * c, b.y, b.r * eps * s);
        }
      }
    }
    const prevTacoGeo = tacoLines.geometry;
    const nextTacoGeo = new THREE.BufferGeometry();
    nextTacoGeo.setAttribute('position', new THREE.Float32BufferAttribute(tacoPos, 3));
    tacoLines.geometry = nextTacoGeo;
    prevTacoGeo.dispose();

    // Enquadra camera ao abrir ou trocar de modelo
    if (lastCameraMoldKeyRef.current !== selectedMoldKey) {
      lastCameraMoldKeyRef.current = selectedMoldKey;
      const sphere = geometry.boundingSphere;
      if (sphere && sphere.radius > 0) {
        const fovRad = (camera.fov * Math.PI) / 180;
        const dist = (sphere.radius / Math.sin(fovRad / 2)) * 1.12;
        camera.position.set(0, sphere.radius * 0.1, dist);
        camera.near = Math.max(0.01, dist - sphere.radius * 3);
        camera.far = dist + sphere.radius * 3;
        camera.updateProjectionMatrix();

        const ortho = orthoCameraRef.current;
        if (ortho) {
          const aspect = camera.aspect || 1;
          const halfH = dist * Math.tan(fovRad / 2);
          const halfW = halfH * aspect;
          const safeOrthoDist = Math.max(dist, 5.0);
          ortho.left = -halfW;
          ortho.right = halfW;
          ortho.top = halfH;
          ortho.bottom = -halfH;
          ortho.zoom = 1;
          ortho.near = 0.1;
          ortho.far = Math.max(200, safeOrthoDist + 100);
          const dir = camera.position.clone().normalize();
          ortho.position.copy(dir.multiplyScalar(safeOrthoDist));
          ortho.lookAt(0, 0, 0);
          ortho.updateProjectionMatrix();
        }

        controls.target.set(0, 0, 0);
        controls.update();
      }
    }
  }, [
    modelsData,
    selectedMoldKey,
    colors,
    gridWidth,
    gridHeight,
    gomos,
    mode,
    showGomoSeams,
    showTacoGrid,
    repeatAround,
    balloonScaleCm,
    projectHeightCm,
    projectWidthCm,
    fitMode,
    alignV,
    backgroundColor,
    currentModelInfo.maxPerimCm,
  ]);

  const heightExceedsScale = fitMode === 'real' && projectHeightCm > balloonScaleCm + 0.5;
  const widthExceedsPerim =
    fitMode === 'real' && mode === 'grade-livre' && projectWidthCm > currentModelInfo.maxPerimCm + 1;
  const heightCoveragePct = Math.min(100, Math.round((projectHeightCm / Math.max(1, balloonScaleCm)) * 100));

  return (
    <div className={`bp-3d-dock ${expanded ? 'is-expanded' : ''}`}>
      <div className="bp-3d-header">
        <div className="bp-3d-title">
          <Box size={16} color="#38bdf8" />
          <strong>Prévia 3D em Escala Real</strong>
        </div>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          <button
            type="button"
            className={`bp-mini-toggle ${autoRotate ? 'active' : ''}`}
            onClick={() => setAutoRotate((v) => !v)}
            title="Girar balão automaticamente"
          >
            <RotateCw size={13} />
            Girar
          </button>
          <button
            type="button"
            className="bp-mini-toggle"
            onClick={onToggleExpand}
            title={expanded ? 'Reduzir janela 3D' : 'Expandir janela 3D'}
          >
            {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button type="button" className="bp-mini-toggle" onClick={onClose} title="Fechar prévia 3D">
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="bp-3d-controls">
        <button
          type="button"
          className="bp-3d-model-trigger"
          onClick={() => setPickerOpen(true)}
          disabled={loadingModels}
          title="Abrir catálogo visual de modelos de balão (com desenho e categorias)"
        >
          <div className="bp-3d-model-mini-thumb">
            {currentModelInfo.data ? (
              <BalloonThumbSvg
                id={`bp-3d-cur-${selectedMoldKey}`}
                perimeter={currentModelInfo.data.perimeter}
                heightAcum={currentModelInfo.data.heightAcum}
              />
            ) : (
              <Box size={20} color="#64748b" />
            )}
          </div>
          <div className="bp-3d-model-trigger-info">
            <span>Modelo 3D ativo</span>
            <strong>{loadingModels ? 'Carregando...' : currentModelInfo.name}</strong>
            {currentModelInfo.category ? <small>{currentModelInfo.category}</small> : null}
          </div>
          <span className="bp-3d-model-trigger-btn">
            <LayoutGrid size={14} />
            Trocar ({modelsList.length})
          </span>
        </button>

        {/* Barra de Escala Real */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '7px 9px',
            borderRadius: 9,
            background: 'rgba(15, 23, 42, 0.78)',
            border: '1px solid rgba(56, 189, 248, 0.25)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.73rem', fontWeight: 700, color: '#bae6fd' }}>
              <Ruler size={13} color="#38bdf8" />
              Balão {(balloonScaleCm / 100).toFixed(2).replace('.', ',')} m
            </span>
            <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
              Projeto {(projectWidthCm / 100).toFixed(2).replace('.', ',')}×{(projectHeightCm / 100).toFixed(2).replace('.', ',')} m ({heightCoveragePct}%)
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
            {SCALE_PRESETS_CM.map((cm) => (
              <button
                key={cm}
                type="button"
                className={`bp-chip-btn ${Math.round(balloonScaleCm) === cm ? 'active' : ''}`}
                onClick={() => setBalloonScaleCm(cm)}
                style={{ padding: '2px 7px', fontSize: '0.68rem' }}
              >
                {cm / 100}m
              </button>
            ))}
            <button
              type="button"
              className="bp-chip-btn"
              onClick={() => setBalloonScaleCm(Math.max(100, Math.ceil(projectHeightCm)))}
              title="Ajustar o balão 3D para a altura exata do projeto"
              style={{ padding: '2px 7px', fontSize: '0.68rem', borderColor: 'rgba(16, 185, 129, 0.45)', color: '#6ee7b7' }}
            >
              Exato ({(projectHeightCm / 100).toFixed(1).replace('.', ',')}m)
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
            <button
              type="button"
              className={`bp-chip-btn ${fitMode === 'real' ? 'active' : ''}`}
              onClick={() => setFitMode('real')}
              style={{ padding: '2px 7px', fontSize: '0.68rem' }}
            >
              Proporção Real
            </button>
            <button
              type="button"
              className={`bp-chip-btn ${fitMode === 'esticar' ? 'active' : ''}`}
              onClick={() => setFitMode('esticar')}
              style={{ padding: '2px 7px', fontSize: '0.68rem' }}
            >
              Balão Inteiro
            </button>
            {fitMode === 'real' && projectHeightCm < balloonScaleCm * 0.96 ? (
              <>
                {(['boca', 'bojo', 'bico'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    className={`bp-chip-btn ${alignV === pos ? 'active' : ''}`}
                    onClick={() => setAlignV(pos)}
                    style={{ padding: '2px 6px', fontSize: '0.67rem' }}
                  >
                    {pos === 'boca' ? 'Boca' : pos === 'bojo' ? 'Bojo' : 'Bico'}
                  </button>
                ))}
              </>
            ) : null}
          </div>

          {heightExceedsScale ? (
            <div style={{ fontSize: '0.69rem', color: '#fde68a', lineHeight: 1.3 }}>
              Projeto tem {(projectHeightCm / 100).toFixed(2).replace('.', ',')} m de altura e passa do balão de {(balloonScaleCm / 100).toFixed(2).replace('.', ',')} m. Clique em <strong>Exato</strong> para ajustar a escala.
            </div>
          ) : widthExceedsPerim ? (
            <div style={{ fontSize: '0.69rem', color: '#fde68a', lineHeight: 1.3 }}>
              Circunferência do bojo: {(currentModelInfo.maxPerimCm / 100).toFixed(2).replace('.', ',')} m (projeto tem {(projectWidthCm / 100).toFixed(2).replace('.', ',')} m).
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
          {(['escuro', 'ceu', 'claro'] as const).map((b) => (
            <button
              key={b}
              type="button"
              className={`bp-chip-btn ${bgMode === b ? 'active' : ''}`}
              onClick={() => setBgMode(b)}
            >
              {b === 'escuro' ? 'Noite' : b === 'ceu' ? 'Céu' : 'Claro'}
            </button>
          ))}
          {mode === 'balao' ? (
            <button
              type="button"
              className={`bp-chip-btn ${showGomoSeams ? 'active' : ''}`}
              onClick={() => setShowGomoSeams((v) => !v)}
            >
              Costura gomos
            </button>
          ) : null}
          <button
            type="button"
            className={`bp-chip-btn ${cameraProjection === 'orthographic' ? 'active' : ''}`}
            onClick={() => setCameraProjection((p) => (p === 'perspective' ? 'orthographic' : 'perspective'))}
            title="Alterna entre Perspectiva (mais cheio) e Ortográfica (silhueta real / mais fino)"
          >
            {cameraProjection === 'orthographic' ? 'Silhueta (Orto)' : 'Cheio (Persp.)'}
          </button>
          <button
            type="button"
            className={`bp-chip-btn ${showTacoGrid ? 'active' : ''}`}
            onClick={() => setShowTacoGrid((v) => !v)}
            title="Mostrar linhas dos tacos no balão 3D"
          >
            <Grid3x3 size={12} />
            Grade tacos
          </button>
          {mode === 'grade-livre' ? (
            <select
              value={repeatAround}
              onChange={(e) => setRepeatAround(Number(e.target.value) || 1)}
              className="bp-3d-select"
              style={{ width: 'auto', padding: '4px 8px' }}
              title="Quantas vezes repetir a grade ao redor do balão 3D"
            >
              <option value={1}>1× painel</option>
              <option value={4}>4× volta</option>
              <option value={8}>8× volta</option>
              <option value={12}>12× volta</option>
              <option value={16}>16× volta</option>
              <option value={24}>24× volta</option>
            </select>
          ) : null}
        </div>
      </div>

      {/* Viewport WebGL */}
      <div className="bp-3d-viewport-wrap">
        {loadingModels ? (
          <div className="bp-3d-overlay">
            <Loader2 size={18} className="mold-import-spinner" />
            Carregando modelos...
          </div>
        ) : loadError ? (
          <div className="bp-3d-overlay" style={{ color: '#fca5a5' }}>
            {loadError}
          </div>
        ) : null}
        <div ref={stageRef} className="bp-3d-viewport" />
        <span className="bp-3d-hint">Arraste para girar · Scroll para dar zoom</span>
      </div>

      <MoldCatalogPickerModal
        open={pickerOpen}
        title="Escolha o Modelo do Balão 3D"
        subtitle={`Todos os ${modelsList.length} modelos disponíveis organizados por categoria — clique para aplicar na prévia ao vivo.`}
        modelsData={modelsData}
        modelsList={modelsList}
        modelsByCategory={modelsByCategory}
        selectedMoldKey={selectedMoldKey}
        onSelect={onChangeMoldKey}
        onClose={() => setPickerOpen(false)}
      />
    </div>
  );
}
