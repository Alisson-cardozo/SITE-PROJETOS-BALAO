import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Maximize2, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  buildCellPatternSegments,
  type CustomPatternSegment,
  type GomoGeometry,
  type TaqueamentoResult,
} from '../lib/gomoWizardEngine';

interface GeometricPatternPreviewPaneProps {
  geom: GomoGeometry;
  taq: TaqueamentoResult;
  segments: CustomPatternSegment[];
  rotation: 0 | 90 | 180 | 270;
  mirrorX: boolean;
  mirrorY: boolean;
}

/** Prévia ao vivo com zoom no scroll (Só o Gomo 2D) e visualização 3D do balão inteiro. */
export function GeometricPatternPreviewPane({
  geom,
  taq,
  segments,
  rotation,
  mirrorX,
  mirrorY,
}: GeometricPatternPreviewPaneProps) {
  const [previewMode, setPreviewMode] = useState<'gomo2d' | 'balloon3d'>('gomo2d');

  // Zoom & pan da previa 2D do gomo
  const box2dRef = useRef<HTMLDivElement | null>(null);
  const [zoom2d, setZoom2d] = useState<number>(1);
  const [pan2d, setPan2d] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Refs WebGL para previa 3D inteira
  const stage3dRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const bodyMeshRef = useRef<THREE.Mesh | null>(null);
  const gridLinesRef = useRef<THREE.LineSegments | null>(null);
  const priLinesRef = useRef<THREE.LineSegments | null>(null);
  const secLinesRef = useRef<THREE.LineSegments | null>(null);
  const [autoRotate3d, setAutoRotate3d] = useState<boolean>(true);
  const autoRotateRef = useRef<boolean>(true);

  useEffect(() => {
    autoRotateRef.current = autoRotate3d;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate3d;
    }
  }, [autoRotate3d]);

  // Listener nativo wheel com passive:false para dar zoom no gomo sem rolar o modal
  useEffect(() => {
    if (previewMode !== 'gomo2d') return;
    const el = box2dRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;

      setZoom2d((prev) => {
        const next = Math.max(1, Math.min(24, Number((prev * factor).toFixed(3))));
        if (next <= 1.01) {
          setPan2d({ x: 0, y: 0 });
          return 1;
        }
        const ratio = next / prev;
        setPan2d((p) => ({
          x: cx - (cx - p.x) * ratio,
          y: cy - (cy - p.y) * ratio,
        }));
        return next;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [previewMode]);

  // Dados vetoriais 2D do gomo inteiro
  const gomo2dData = useMemo(() => {
    if (geom.stations.length < 2) return null;
    const L = Math.max(10, geom.lengthCm);
    const maxHalf = Math.max(2, geom.maxHalfWithSeamCm);
    const padX = maxHalf * 0.14;
    const padY = L * 0.03;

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
  }, [geom, taq, segments, rotation, mirrorX, mirrorY]);

  // Inicializa cena Three.js quando previewMode === 'balloon3d'
  useEffect(() => {
    if (previewMode !== 'balloon3d') return;
    const container = stage3dRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    sceneRef.current = scene;

    const w = Math.max(container.clientWidth, 220);
    const h = Math.max(container.clientHeight, 300);
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 50);
    camera.position.set(1.15, 0.25, 1.35);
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
    controls.autoRotateSpeed = 1.6;
    controlsRef.current = controls;

    scene.add(new THREE.AmbientLight(0xffffff, 0.78));
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(2.5, 3, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.5);
    rim.position.set(-2.5, 1.5, -2.5);
    scene.add(rim);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#1b3648',
      roughness: 0.65,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const bodyMesh = new THREE.Mesh(new THREE.BufferGeometry(), bodyMat);
    scene.add(bodyMesh);
    bodyMeshRef.current = bodyMesh;

    const gridMat = new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.45 });
    const gridLines = new THREE.LineSegments(new THREE.BufferGeometry(), gridMat);
    scene.add(gridLines);
    gridLinesRef.current = gridLines;

    const priMat = new THREE.LineBasicMaterial({ color: 0xf59e0b });
    const priLines = new THREE.LineSegments(new THREE.BufferGeometry(), priMat);
    scene.add(priLines);
    priLinesRef.current = priLines;

    const secMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
    const secLines = new THREE.LineSegments(new THREE.BufferGeometry(), secMat);
    scene.add(secLines);
    secLinesRef.current = secLines;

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
      bodyMesh.geometry.dispose();
      bodyMat.dispose();
      gridLines.geometry.dispose();
      gridMat.dispose();
      priLines.geometry.dispose();
      priMat.dispose();
      secLines.geometry.dispose();
      secMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      bodyMeshRef.current = null;
      gridLinesRef.current = null;
      priLinesRef.current = null;
      secLinesRef.current = null;
    };
  }, [previewMode]);

  // Atualiza malha 3D + linhas dos gomos e desenho geometrico ao vivo
  useEffect(() => {
    if (previewMode !== 'balloon3d') return;
    const bodyMesh = bodyMeshRef.current;
    const gridLines = gridLinesRef.current;
    const priLines = priLinesRef.current;
    const secLines = secLinesRef.current;
    if (!bodyMesh || !gridLines || !priLines || !secLines || geom.stations.length < 2) return;

    const maxZ = Math.max(1, geom.dimensions.alturaCheioCm);
    const lathePts = geom.stations.map((s) => new THREE.Vector2(s.radiusCm / maxZ, s.zCm / maxZ - 0.5));
    if (lathePts.length > 1) lathePts[lathePts.length - 1].x = 0;

    const gomoCount = Math.max(4, Math.min(120, geom.gomos));
    const latheSegs = Math.max(48, gomoCount);
    const nextBodyGeo = new THREE.LatheGeometry(lathePts, latheSegs);
    const prevBodyGeo = bodyMesh.geometry;
    bodyMesh.geometry = nextBodyGeo;
    prevBodyGeo.dispose();

    const eps = 1.004;
    const gridPos: number[] = [];
    for (let g = 0; g < gomoCount; g++) {
      const th = (g / gomoCount) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      for (let i = 0; i < lathePts.length - 1; i++) {
        gridPos.push(
          lathePts[i].x * eps * c,
          lathePts[i].y,
          lathePts[i].x * eps * s,
          lathePts[i + 1].x * eps * c,
          lathePts[i + 1].y,
          lathePts[i + 1].x * eps * s
        );
      }
    }

    const rows = taq.rows;
    const ringSegs = Math.max(48, gomoCount);
    const estCostPerRow = Math.max(1, segments.length) * 4 * gomoCount;
    const rowStep = Math.max(1, Math.ceil(rows.length / Math.max(24, Math.floor(85_000 / Math.max(1, estCostPerRow)))));

    // Precalcula segmentos normalizados no espaco (f in 0..1 dentro de 1 gomo, yArc) para replicar nos gomos
    const cellTemplates: Array<{ u0: number; y0: number; u1: number; y1: number; tone: 'primary' | 'secondary' }> = [];

    for (let rIdx = 0; rIdx < rows.length; rIdx += rowStep) {
      const r = rows[rIdx];
      const nextR = rows[Math.min(rows.length - 1, rIdx + rowStep - 1)];
      const ra = r.a;
      const rb = nextR.b;

      const rNormB = (geom.radiusAtY(rb) / maxZ) * eps;
      const zNormB = geom.zAtY(rb) / maxZ - 0.5;
      for (let s = 0; s < ringSegs; s++) {
        const t0 = (s / ringSegs) * Math.PI * 2;
        const t1 = ((s + 1) / ringSegs) * Math.PI * 2;
        gridPos.push(
          rNormB * Math.cos(t0),
          zNormB,
          rNormB * Math.sin(t0),
          rNormB * Math.cos(t1),
          zNormB,
          rNormB * Math.sin(t1)
        );
      }

      if (segments.length > 0) {
        for (let c = 0; c < r.cols; c++) {
          const f0 = c / r.cols;
          const f1 = (c + 1) / r.cols;
          const cellSegs = buildCellPatternSegments(
            'custom',
            [f0, ra],
            [f1, ra],
            [f1, rb],
            [f0, rb],
            rIdx,
            c,
            { rotation, mirrorX, mirrorY, customSegments: segments }
          );
          for (const sg of cellSegs) {
            cellTemplates.push({
              u0: sg.x0,
              y0: sg.y0,
              u1: sg.x1,
              y1: sg.y1,
              tone: sg.tone,
            });
          }
        }
      }
    }

    const priPos: number[] = [];
    const secPos: number[] = [];
    for (const tmpl of cellTemplates) {
      const r0 = (geom.radiusAtY(tmpl.y0) / maxZ) * eps;
      const z0 = geom.zAtY(tmpl.y0) / maxZ - 0.5;
      const r1 = (geom.radiusAtY(tmpl.y1) / maxZ) * eps;
      const z1 = geom.zAtY(tmpl.y1) / maxZ - 0.5;
      const targetArr = tmpl.tone === 'secondary' ? secPos : priPos;

      for (let g = 0; g < gomoCount; g++) {
        const th0 = ((g + tmpl.u0) / gomoCount) * Math.PI * 2;
        const th1 = ((g + tmpl.u1) / gomoCount) * Math.PI * 2;
        targetArr.push(
          r0 * Math.cos(th0),
          z0,
          r0 * Math.sin(th0),
          r1 * Math.cos(th1),
          z1,
          r1 * Math.sin(th1)
        );
      }
    }

    const prevGrid = gridLines.geometry;
    const nextGrid = new THREE.BufferGeometry();
    nextGrid.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    gridLines.geometry = nextGrid;
    prevGrid.dispose();

    const prevPri = priLines.geometry;
    const nextPri = new THREE.BufferGeometry();
    nextPri.setAttribute('position', new THREE.Float32BufferAttribute(priPos, 3));
    priLines.geometry = nextPri;
    prevPri.dispose();

    const prevSec = secLines.geometry;
    const nextSec = new THREE.BufferGeometry();
    nextSec.setAttribute('position', new THREE.Float32BufferAttribute(secPos, 3));
    secLines.geometry = nextSec;
    prevSec.dispose();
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
                onClick={() => setZoom2d((z) => Math.min(24, Number((z * 1.35).toFixed(2))))}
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
                    const next = Math.max(1, Number((z / 1.35).toFixed(2)));
                    if (next <= 1.01) {
                      setPan2d({ x: 0, y: 0 });
                      return 1;
                    }
                    return next;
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
                  setPan2d({ x: 0, y: 0 });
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
                origX: pan2d.x,
                origY: pan2d.y,
              };
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              setPan2d({
                x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
                y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
              });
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
              height: 320,
              overflow: 'hidden',
              borderRadius: 8,
              background: '#080e1a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: zoom2d > 1 ? 'grab' : 'zoom-in',
              touchAction: 'none',
              userSelect: 'none',
            }}
          >
            <svg
              viewBox={gomo2dData.viewBox}
              preserveAspectRatio="xMidYMid meet"
              style={{
                width: '100%',
                height: '100%',
                transform: `translate(${pan2d.x}px, ${pan2d.y}px) scale(${zoom2d})`,
                transformOrigin: 'center center',
              }}
            >
              <path
                d={gomo2dData.outerPath}
                fill="#0f172a"
                stroke="#10b981"
                strokeWidth={0.9}
                strokeDasharray="3 2"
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
                  stroke="#334155"
                  strokeWidth={0.65}
                  opacity={0.7}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              {gomo2dData.priD ? (
                <path
                  d={gomo2dData.priD}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={1.35}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              {gomo2dData.secD ? (
                <path
                  d={gomo2dData.secD}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={1.35}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </svg>
          </div>
          <span style={{ fontSize: '0.7rem', color: '#94a3b8', textAlign: 'center' }}>
            Scroll do mouse: zoom · Clique e arraste: mover (Boca embaixo · Bico em cima)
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
              {geom.gomos} gomos · modelo inteiro ao vivo
            </span>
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
              height: 320,
              borderRadius: 8,
              overflow: 'hidden',
              background: '#080e1a',
            }}
          />
          <span style={{ fontSize: '0.7rem', color: '#94a3b8', textAlign: 'center' }}>
            Arraste para girar o balão · Scroll do mouse: zoom 3D
          </span>
        </div>
      ) : null}
    </div>
  );
}
