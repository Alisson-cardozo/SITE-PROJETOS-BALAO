import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Maximize2, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  buildCellPatternSegments,
  clipSegmentToConvexQuad,
  type CustomPatternSegment,
  type GomoGeometry,
  type TaqueamentoResult,
} from '../lib/gomoWizardEngine';

interface GeometricPatternPreviewPaneProps {
  geom: GomoGeometry;
  taq: TaqueamentoResult;
  bainhaTacoCm?: number;
  segments: CustomPatternSegment[];
  rotation: 0 | 90 | 180 | 270;
  mirrorX: boolean;
  mirrorY: boolean;
}

/**
 * Prévia ao vivo do desenho geométrico:
 * - Só o Gomo (2D): zoom real via viewBox (linhas finas 1px em qualquer zoom, sem engordar nem fugir do gomo)
 * - Balão 3D: textura nítida de 1 gomo repetida ao redor do modelo inteiro + atalhos de câmera (Inteiro / Bojo / Boca)
 */
export function GeometricPatternPreviewPane({
  geom,
  taq,
  bainhaTacoCm = 0.5,
  segments,
  rotation,
  mirrorX,
  mirrorY,
}: GeometricPatternPreviewPaneProps) {
  const [previewMode, setPreviewMode] = useState<'gomo2d' | 'balloon3d'>('gomo2d');

  // Estado de viewport 2D em coordenadas reais do gomo (zoom + centro)
  const box2dRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 280, h: 330 });
  const [zoom2d, setZoom2d] = useState<number>(1);
  const [center2d, setCenter2d] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origCx: number; origCy: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origCx: 0,
    origCy: 0,
  });

  // Refs WebGL 3D
  const stage3dRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  const [autoRotate3d, setAutoRotate3d] = useState<boolean>(true);
  const autoRotateRef = useRef<boolean>(true);

  useEffect(() => {
    autoRotateRef.current = autoRotate3d;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate3d;
    }
  }, [autoRotate3d]);

  // Mede o container 2D para calcular a proporcao exata do viewBox
  useEffect(() => {
    if (previewMode !== 'gomo2d') return;
    const el = box2dRef.current;
    if (!el) return;
    const update = () => {
      const cw = Math.max(120, el.clientWidth);
      const ch = Math.max(180, el.clientHeight);
      setBoxSize({ w: cw, h: ch });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [previewMode]);

  // Limites base do gomo em cm (y=0 eh topo/bico, y=L eh base/boca)
  const gomoBounds = useMemo(() => {
    const L = Math.max(10, geom.lengthCm);
    const maxHalf = Math.max(2, geom.maxHalfWithSeamCm);
    const fullW = maxHalf * 2.24;
    const fullH = L * 1.06;
    const aspect = boxSize.w / Math.max(1, boxSize.h);
    const baseH = Math.max(fullH, fullW / aspect);
    const baseW = baseH * aspect;
    return { L, maxHalf, baseW, baseH, defaultCy: L * 0.5 };
  }, [geom.lengthCm, geom.maxHalfWithSeamCm, boxSize]);

  // Limita o centro do viewBox para nunca deixar o gomo sair da tela ao dar zoom
  const clampCenter = (cx: number, cy: number, nextZoom: number): { x: number; y: number } => {
    const { L, maxHalf, baseW, baseH } = gomoBounds;
    const vbW = baseW / nextZoom;
    const vbH = baseH / nextZoom;

    // Enquanto o gomo cabe inteiro na largura, trava cx=0 (sempre centralizado!)
    const maxOffsetX = Math.max(0, maxHalf * 1.08 - vbW * 0.45);
    const clampedX = maxOffsetX <= 0 ? 0 : Math.max(-maxOffsetX, Math.min(maxOffsetX, cx));

    const minY = Math.max(-L * 0.03, Math.min(L * 0.5, vbH * 0.38 - L * 0.03));
    const maxY = Math.min(L * 1.03, Math.max(L * 0.5, L * 1.03 - vbH * 0.38));
    const clampedY = minY >= maxY ? L * 0.5 : Math.max(minY, Math.min(maxY, cy));
    return { x: clampedX, y: clampedY };
  };

  const activeCenter = useMemo(() => {
    if (!center2d || zoom2d <= 1.01) {
      return { x: 0, y: gomoBounds.defaultCy };
    }
    return clampCenter(center2d.x, center2d.y, zoom2d);
  }, [center2d, zoom2d, gomoBounds]);

  // Listener nativo wheel com passive:false — da zoom direto no viewBox sem engordar os tracos
  useEffect(() => {
    if (previewMode !== 'gomo2d') return;
    const el = box2dRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const fx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))) - 0.5;
      const fy = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))) - 0.5;
      const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;

      setZoom2d((prevZoom) => {
        const nextZoom = Math.max(1, Math.min(24, Number((prevZoom * factor).toFixed(3))));
        if (nextZoom <= 1.01) {
          setCenter2d(null);
          return 1;
        }
        const curW = gomoBounds.baseW / prevZoom;
        const curH = gomoBounds.baseH / prevZoom;
        const nxtW = gomoBounds.baseW / nextZoom;
        const nxtH = gomoBounds.baseH / nextZoom;

        setCenter2d((prevC) => {
          const baseC = prevC ?? { x: 0, y: gomoBounds.defaultCy };
          const worldX = baseC.x + fx * curW;
          const worldY = baseC.y + fy * curH;
          return clampCenter(worldX - fx * nxtW, worldY - fy * nxtH, nextZoom);
        });
        return nextZoom;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [previewMode, gomoBounds]);

  const activeViewBox = useMemo(() => {
    const vbW = gomoBounds.baseW / zoom2d;
    const vbH = gomoBounds.baseH / zoom2d;
    const minX = activeCenter.x - vbW / 2;
    const minY = activeCenter.y - vbH / 2;
    return `${minX.toFixed(2)} ${minY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`;
  }, [gomoBounds, zoom2d, activeCenter]);

  // Geometria vetorial 2D identica ao TacoCanvasViewport
  const gomo2dData = useMemo(() => {
    if (geom.stations.length < 2) return null;
    const L = Math.max(10, geom.lengthCm);

    const seamLeft = geom.stations.map((s) => `${(-s.halfWithSeamCm).toFixed(2)},${(L - s.y).toFixed(2)}`);
    const seamRight = [...geom.stations].reverse().map((s) => `${s.halfWithSeamCm.toFixed(2)},${(L - s.y).toFixed(2)}`);
    const outerPath = `M${seamLeft.join('L')}L${seamRight.join('L')}Z`;

    const netLeft = geom.stations.map((s) => `${(-s.halfNetCm).toFixed(2)},${(L - s.y).toFixed(2)}`);
    const netRight = [...geom.stations].reverse().map((s) => `${s.halfNetCm.toFixed(2)},${(L - s.y).toFixed(2)}`);
    const netPath = `M${netLeft.join('L')}L${netRight.join('L')}Z`;

    const gridParts: string[] = [];
    const modParts: string[] = [];
    const priParts: string[] = [];
    const secParts: string[] = [];

    const rows = taq.rows;
    const rowStep = rows.length > 260 ? Math.ceil(rows.length / 260) : 1;
    const seamCm = Math.max(0, Number(bainhaTacoCm) || 0);
    const halfSeam = seamCm / 2;

    for (let rIdx = 0; rIdx < rows.length; rIdx += rowStep) {
      const r = rows[rIdx];
      const nextR = rows[Math.min(rows.length - 1, rIdx + rowStep - 1)];
      const ra = r.a;
      const rb = nextR.b;
      const doubleH = halfSeam > 0.02 && rb - ra > seamCm * 1.15;
      const yA = doubleH ? ra + halfSeam : ra;
      const yB = doubleH ? rb - halfSeam : rb;

      const spanA = geom.netHalfWidthAt(yA) * 2;
      const spanB = geom.netHalfWidthAt(yB) * 2;
      const xLA = -spanA / 2;
      const xLB = -spanB / 2;
      const pyA = L - yA;
      const pyB = L - yB;

      // Linhas de corte da fileira (com ou sem bainha)
      if (doubleH && rIdx > 0) {
        const hwRow = geom.netHalfWidthAt(ra);
        const pyLo = L - (ra - halfSeam);
        const pyHi = L - (ra + halfSeam);
        gridParts.push(`M${(-hwRow).toFixed(2)} ${pyLo.toFixed(2)}L${hwRow.toFixed(2)} ${pyLo.toFixed(2)}`);
        gridParts.push(`M${(-hwRow).toFixed(2)} ${pyHi.toFixed(2)}L${hwRow.toFixed(2)} ${pyHi.toFixed(2)}`);
      } else {
        gridParts.push(`M${xLA.toFixed(2)} ${pyA.toFixed(2)}L${(xLA + spanA).toFixed(2)} ${pyA.toFixed(2)}`);
      }

      const minColW = Math.min(spanA, spanB) / Math.max(1, r.cols);
      const doubleV = halfSeam > 0.02 && r.cols > 1 && minColW > seamCm * 1.25;
      const totalSeamsW = doubleV ? (r.cols - 1) * seamCm : 0;
      const wA = doubleV ? (spanA - totalSeamsW) / r.cols : spanA / r.cols;
      const wB = doubleV ? (spanB - totalSeamsW) / r.cols : spanB / r.cols;
      const gapW = doubleV ? seamCm : 0;

      for (let c = 1; c < r.cols; c++) {
        if (doubleV) {
          const xL1 = xLA + c * wA + (c - 1) * seamCm;
          const xL2 = xL1 + seamCm;
          const xR1 = xLB + c * wB + (c - 1) * seamCm;
          const xR2 = xR1 + seamCm;
          gridParts.push(`M${xL1.toFixed(2)} ${pyA.toFixed(2)}L${xR1.toFixed(2)} ${pyB.toFixed(2)}`);
          gridParts.push(`M${xL2.toFixed(2)} ${pyA.toFixed(2)}L${xR2.toFixed(2)} ${pyB.toFixed(2)}`);
        } else {
          const f = c / r.cols;
          gridParts.push(`M${(xLA + f * spanA).toFixed(2)} ${pyA.toFixed(2)}L${(xLB + f * spanB).toFixed(2)} ${pyB.toFixed(2)}`);
        }
      }

      if (segments.length > 0) {
        for (let c = 0; c < r.cols; c++) {
          const cLA = xLA + c * (wA + gapW);
          const cRA = cLA + wA;
          const cLB = xLB + c * (wB + gapW);
          const cRB = cLB + wB;
          const bl: [number, number] = [cLA, pyA];
          const br: [number, number] = [cRA, pyA];
          const tr: [number, number] = [cRB, pyB];
          const tl: [number, number] = [cLB, pyB];
          const quad: [[number, number], [number, number], [number, number], [number, number]] = [bl, br, tr, tl];
          const segs = buildCellPatternSegments('custom', bl, br, tr, tl, rIdx, c, {
            rotation,
            mirrorX,
            mirrorY,
            customSegments: segments,
          });
          for (const sg of segs) {
            const len = Math.hypot(sg.x1 - sg.x0, sg.y1 - sg.y0);
            if (len < 1e-4) continue;
            const targetParts = sg.tone === 'secondary' ? secParts : priParts;
            if (halfSeam > 0.02) {
              const nx = -(sg.y1 - sg.y0) / len;
              const ny = (sg.x1 - sg.x0) / len;
              const p1 = clipSegmentToConvexQuad(
                sg.x0 + nx * halfSeam,
                sg.y0 + ny * halfSeam,
                sg.x1 + nx * halfSeam,
                sg.y1 + ny * halfSeam,
                quad
              );
              const p2 = clipSegmentToConvexQuad(
                sg.x0 - nx * halfSeam,
                sg.y0 - ny * halfSeam,
                sg.x1 - nx * halfSeam,
                sg.y1 - ny * halfSeam,
                quad
              );
              if (p1) targetParts.push(`M${p1[0].toFixed(2)} ${p1[1].toFixed(2)}L${p1[2].toFixed(2)} ${p1[3].toFixed(2)}`);
              if (p2) targetParts.push(`M${p2[0].toFixed(2)} ${p2[1].toFixed(2)}L${p2[2].toFixed(2)} ${p2[3].toFixed(2)}`);
            } else {
              targetParts.push(`M${sg.x0.toFixed(2)} ${sg.y0.toFixed(2)}L${sg.x1.toFixed(2)} ${sg.y1.toFixed(2)}`);
            }
          }
        }
      }
    }

    for (const m of taq.modules) {
      if (m.a > 0.5) {
        const hw = geom.halfWidthAt(m.a);
        const py = L - m.a;
        modParts.push(`M${(-hw).toFixed(2)} ${py.toFixed(2)}L${hw.toFixed(2)} ${py.toFixed(2)}`);
      }
    }

    return {
      outerPath,
      netPath,
      gridD: gridParts.join(''),
      modD: modParts.join(''),
      priD: priParts.join(''),
      secD: secParts.join(''),
    };
  }, [geom, taq, bainhaTacoCm, segments, rotation, mirrorX, mirrorY]);

  const setCameraView3d = (preset: 'full' | 'bojo' | 'boca') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const bellyZ = (geom.dimensions.bellyZ / Math.max(1, geom.dimensions.alturaCheioCm)) - 0.5;
    const bellyR = (geom.dimensions.larguraCheioCm / 2) / Math.max(1, geom.dimensions.alturaCheioCm);
    if (preset === 'bojo') {
      cam.position.set(0, bellyZ + 0.04, Math.max(0.55, bellyR + 0.55));
      ctrl.target.set(0, bellyZ, bellyR * 0.55);
    } else if (preset === 'boca') {
      cam.position.set(0, -0.34, Math.max(0.5, bellyR + 0.35));
      ctrl.target.set(0, -0.36, 0.05);
    } else {
      cam.position.set(0, 0.14, 2.05);
      ctrl.target.set(0, 0, 0);
    }
    ctrl.update();
  };

  // Inicializa cena Three.js com malha solida iluminada (sem wireframe embaralhado)
  useEffect(() => {
    if (previewMode !== 'balloon3d') return;
    const container = stage3dRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    sceneRef.current = scene;

    const w = Math.max(container.clientWidth, 220);
    const h = Math.max(container.clientHeight, 300);
    const camera = new THREE.PerspectiveCamera(38, w / h, 0.05, 50);
    camera.position.set(0, 0.14, 2.05);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 1.4;
    controlsRef.current = controls;

    scene.add(new THREE.AmbientLight(0xffffff, 1.35));
    const hemi = new THREE.HemisphereLight(0xffffff, 0x94a3b8, 0.85);
    const key = new THREE.DirectionalLight(0xffffff, 1.0);
    key.position.set(3, 5, 4);
    scene.add(hemi, key);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.48,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    scene.add(mesh);
    meshRef.current = mesh;

    const ro = new ResizeObserver(() => {
      if (!container || !rendererRef.current || !cameraRef.current) return;
      const cw = Math.max(container.clientWidth, 1);
      const ch = Math.max(container.clientHeight, 1);
      cameraRef.current.aspect = cw / ch;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(cw, ch);
    });
    ro.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      mesh.geometry.dispose();
      mat.dispose();
      textureRef.current?.dispose();
      textureRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      meshRef.current = null;
    };
  }, [previewMode]);

  // Geometria LatheGeometry + textura nitida de 1 gomo repetida ao redor do balao 3D
  useEffect(() => {
    if (previewMode !== 'balloon3d') return;
    const mesh = meshRef.current;
    if (!mesh || geom.stations.length < 2) return;

    const maxZ = Math.max(1, geom.dimensions.alturaCheioCm);
    const L = Math.max(10, geom.lengthCm);
    const lathePts = geom.stations.map((s) => new THREE.Vector2(s.radiusCm / maxZ, s.zCm / maxZ - 0.5));
    if (lathePts.length > 1) lathePts[lathePts.length - 1].x = 0;

    const gomoCount = Math.max(4, Math.min(120, geom.gomos));
    const latheSegs = Math.max(64, gomoCount * 2);
    const geo = new THREE.LatheGeometry(lathePts, latheSegs);

    // Mapeia UV vertical exatamente pela fracao real do arco (0 = boca -> 1 = bico)
    const uvAttr = geo.attributes.uv;
    const nPts = geom.stations.length;
    if (uvAttr && nPts >= 2) {
      for (let i = 0; i < uvAttr.count; i++) {
        const ptIdx = Math.max(0, Math.min(nPts - 1, Math.round(uvAttr.getY(i) * (nPts - 1))));
        uvAttr.setY(i, geom.stations[ptIdx].y / L);
      }
      uvAttr.needsUpdate = true;
    }

    const prevGeo = mesh.geometry;
    mesh.geometry = geo;
    prevGeo.dispose();

    // Desenha 1 gomo nitido no canvas (512 x 2048) e repete gomoCount vezes em volta
    const texW = 512;
    const texH = 2048;
    const texCanvas = document.createElement('canvas');
    texCanvas.width = texW;
    texCanvas.height = texH;
    const ctx = texCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, texW, texH);

    // Costura lateral discreta de cada gomo
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(2, texH);
    ctx.moveTo(texW - 2, 0);
    ctx.lineTo(texW - 2, texH);
    ctx.stroke();

    // Grade sutil dos tacos
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const r of taq.rows) {
      const py = (1 - r.a / L) * texH;
      ctx.moveTo(0, py);
      ctx.lineTo(texW, py);
      for (let c = 1; c < r.cols; c++) {
        const px = (c / r.cols) * texW;
        const pyB = (1 - r.b / L) * texH;
        ctx.moveTo(px, py);
        ctx.lineTo(px, pyB);
      }
    }
    ctx.stroke();

    // Linhas/curvas do desenho geometrico
    if (segments.length > 0) {
      ctx.lineCap = 'round';
      ctx.lineWidth = 6.5;

      const priPath = new Path2D();
      const secPath = new Path2D();

      for (let rIdx = 0; rIdx < taq.rows.length; rIdx++) {
        const r = taq.rows[rIdx];
        const pyA = (1 - r.a / L) * texH;
        const pyB = (1 - r.b / L) * texH;
        for (let c = 0; c < r.cols; c++) {
          const x0 = (c / r.cols) * texW;
          const x1 = ((c + 1) / r.cols) * texW;
          const cellSegs = buildCellPatternSegments(
            'custom',
            [x0, pyA],
            [x1, pyA],
            [x1, pyB],
            [x0, pyB],
            rIdx,
            c,
            { rotation, mirrorX, mirrorY, customSegments: segments }
          );
          for (const sg of cellSegs) {
            const p = sg.tone === 'secondary' ? secPath : priPath;
            p.moveTo(sg.x0, sg.y0);
            p.lineTo(sg.x1, sg.y1);
          }
        }
      }

      ctx.strokeStyle = '#f59e0b';
      ctx.stroke(priPath);
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke(secPath);
    }

    const texture = new THREE.CanvasTexture(texCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.repeat.set(gomoCount, 1);
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    if (rendererRef.current) {
      texture.anisotropy = rendererRef.current.capabilities.getMaxAnisotropy();
    }
    texture.needsUpdate = true;

    const mat = mesh.material as THREE.MeshStandardMaterial;
    const prevTex = textureRef.current;
    mat.map = texture;
    mat.needsUpdate = true;
    textureRef.current = texture;
    prevTex?.dispose();
  }, [previewMode, geom, taq, segments, rotation, mirrorX, mirrorY]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1' }}>Prévia ao vivo:</span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={`gomo-wiz-btn ${previewMode === 'gomo2d' ? 'primary' : ''}`}
            style={{ padding: '4px 9px', fontSize: '0.72rem' }}
            onClick={() => setPreviewMode('gomo2d')}
          >
            Só o Gomo
          </button>
          <button
            type="button"
            className={`gomo-wiz-btn ${previewMode === 'balloon3d' ? 'primary' : ''}`}
            style={{ padding: '4px 9px', fontSize: '0.72rem' }}
            onClick={() => setPreviewMode('balloon3d')}
          >
            <Box size={12} /> Balão 3D
          </button>
        </div>
      </div>

      {previewMode === 'gomo2d' && gomo2dData ? (
        <div
          style={{
            background: '#0b1220',
            border: '1px solid #263449',
            borderRadius: 10,
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                onClick={() =>
                  setZoom2d((z) => {
                    const nxt = Math.min(24, Number((z * 1.35).toFixed(2)));
                    setCenter2d((c) => clampCenter(c?.x ?? 0, c?.y ?? gomoBounds.defaultCy, nxt));
                    return nxt;
                  })
                }
                title="Aumentar zoom"
              >
                <ZoomIn size={13} />
              </button>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                onClick={() =>
                  setZoom2d((z) => {
                    const nxt = Math.max(1, Number((z / 1.35).toFixed(2)));
                    if (nxt <= 1.01) {
                      setCenter2d(null);
                      return 1;
                    }
                    setCenter2d((c) => clampCenter(c?.x ?? 0, c?.y ?? gomoBounds.defaultCy, nxt));
                    return nxt;
                  })
                }
                title="Diminuir zoom"
              >
                <ZoomOut size={13} />
              </button>
              <button
                type="button"
                className="gomo-wiz-btn"
                style={{ padding: '3px 8px', fontSize: '0.72rem' }}
                onClick={() => {
                  setZoom2d(1);
                  setCenter2d(null);
                }}
              >
                <Maximize2 size={12} /> Ajustar
              </button>
            </div>
            <span style={{ fontSize: '0.72rem', color: '#38bdf8', fontWeight: 700 }}>
              {Math.round(zoom2d * 100)}%
            </span>
          </div>

          <div
            ref={box2dRef}
            onPointerDown={(e) => {
              if (e.button !== 0 && e.button !== 2) return;
              dragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origCx: activeCenter.x,
                origCy: activeCenter.y,
              };
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              const vbW = gomoBounds.baseW / zoom2d;
              const vbH = gomoBounds.baseH / zoom2d;
              const dx = ((e.clientX - dragRef.current.startX) / Math.max(1, boxSize.w)) * vbW;
              const dy = ((e.clientY - dragRef.current.startY) / Math.max(1, boxSize.h)) * vbH;
              setCenter2d(clampCenter(dragRef.current.origCx - dx, dragRef.current.origCy - dy, zoom2d));
            }}
            onPointerUp={(e) => {
              if (dragRef.current.active) {
                dragRef.current.active = false;
                try {
                  (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }
            }}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              width: '100%',
              height: 330,
              overflow: 'hidden',
              borderRadius: 8,
              background: '#080e1a',
              cursor: zoom2d > 1 ? 'grab' : 'zoom-in',
              touchAction: 'none',
              userSelect: 'none',
            }}
          >
            <svg viewBox={activeViewBox} preserveAspectRatio="xMidYMid meet" style={{ width: '100%', height: '100%', display: 'block' }}>
              <path
                d={gomo2dData.outerPath}
                fill="#0f172a"
                stroke="#c084fc"
                strokeWidth={1.1}
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={gomo2dData.netPath}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={0.9}
                opacity={0.75}
                vectorEffect="non-scaling-stroke"
              />
              {gomo2dData.gridD ? (
                <path
                  d={gomo2dData.gridD}
                  fill="none"
                  stroke="#475569"
                  strokeWidth={0.7}
                  opacity={0.65}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              {gomo2dData.modD ? (
                <path
                  d={gomo2dData.modD}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={1.4}
                  opacity={0.85}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              {gomo2dData.priD ? (
                <path
                  d={gomo2dData.priD}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={1.25}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              {gomo2dData.secD ? (
                <path
                  d={gomo2dData.secD}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={1.25}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </svg>
          </div>
          <span style={{ fontSize: '0.7rem', color: '#94a3b8', textAlign: 'center' }}>
            Scroll do mouse: zoom nítido no gomo · Arraste para subir/descer
          </span>
        </div>
      ) : null}

      {previewMode === 'balloon3d' ? (
        <div
          style={{
            background: '#0b1220',
            border: '1px solid #263449',
            borderRadius: 10,
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <button type="button" className="gomo-wiz-btn" style={{ padding: '3px 7px', fontSize: '0.7rem' }} onClick={() => setCameraView3d('full')}>
                Inteiro
              </button>
              <button type="button" className="gomo-wiz-btn" style={{ padding: '3px 7px', fontSize: '0.7rem' }} onClick={() => setCameraView3d('bojo')}>
                Bojo
              </button>
              <button type="button" className="gomo-wiz-btn" style={{ padding: '3px 7px', fontSize: '0.7rem' }} onClick={() => setCameraView3d('boca')}>
                Boca
              </button>
            </div>
            <button
              type="button"
              className={`gomo-wiz-btn ${autoRotate3d ? 'primary' : ''}`}
              style={{ padding: '3px 8px', fontSize: '0.72rem' }}
              onClick={() => setAutoRotate3d((v) => !v)}
            >
              <RotateCw size={12} /> Girar
            </button>
          </div>
          <div
            ref={stage3dRef}
            style={{
              width: '100%',
              height: 330,
              borderRadius: 8,
              overflow: 'hidden',
              background: '#080e1a',
            }}
          />
          <span style={{ fontSize: '0.7rem', color: '#94a3b8', textAlign: 'center' }}>
            Arraste para girar · Scroll: zoom · Use Inteiro / Bojo / Boca para ver os detalhes
          </span>
        </div>
      ) : null}
    </div>
  );
}
