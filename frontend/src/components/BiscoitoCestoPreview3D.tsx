import { useEffect, useRef, useState } from 'react';
import { Moon, RotateCw, Sun } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { GaiolaPratoState } from '../types';
import { buildBiscoitoPreviewShowcaseGroup, disposeThreeObjectTree } from '../lib/gaiolaPrato3D';
import { subscribeSurfaceOverlayUpdates } from '../lib/surfaceUrlOverlay';

export type BiscoitoPreviewMode = 'full' | 'biscoito_only' | 'cesto_only';

interface BiscoitoCestoPreview3DProps {
  state: GaiolaPratoState;
  focusMode: BiscoitoPreviewMode;
  onFocusModeChange?: (mode: BiscoitoPreviewMode) => void;
  height?: number;
}

export function BiscoitoCestoPreview3D({
  state,
  focusMode,
  onFocusModeChange,
  height = 290,
}: BiscoitoCestoPreview3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const lastModeRef = useRef<BiscoitoPreviewMode | null>(null);
  const autoSpinRef = useRef(true);
  const [autoSpin, setAutoSpin] = useState(true);
  const [nightBg, setNightBg] = useState(true);
  const [overlayTick, setOverlayTick] = useState(0);

  useEffect(() => subscribeSurfaceOverlayUpdates(() => setOverlayTick((v) => v + 1)), []);

  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(nightBg ? 0x0b1220 : 0xe2e8f0);
    sceneRef.current = scene;

    const w = Math.max(220, el.clientWidth || 300);
    const h = height;
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    camera.position.set(1.9, 1.15, 2.55);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0, 0);
    controlsRef.current = controls;

    scene.add(new THREE.AmbientLight(0xffffff, 1.25));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.9);
    keyLight.position.set(4, 6, 4);
    scene.add(keyLight);

    const ro = new ResizeObserver(() => {
      const nw = el.clientWidth;
      if (nw > 40) {
        camera.aspect = nw / h;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, h);
      }
    });
    ro.observe(el);

    let rafId = 0;
    const tick = () => {
      rafId = window.requestAnimationFrame(tick);
      if (autoSpinRef.current && groupRef.current) {
        groupRef.current.rotation.y += 0.0085;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      controlsRef.current = null;
      if (groupRef.current) {
        scene.remove(groupRef.current);
        disposeThreeObjectTree(groupRef.current);
        groupRef.current = null;
      }
      renderer.dispose();
      sceneRef.current = null;
      cameraRef.current = null;
      lastModeRef.current = null;
    };
  }, [height]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.background = new THREE.Color(nightBg ? 0x0b1220 : 0xe2e8f0);
  }, [nightBg]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const prevRotY = groupRef.current ? groupRef.current.rotation.y : 0;
    if (groupRef.current) {
      scene.remove(groupRef.current);
      disposeThreeObjectTree(groupRef.current);
      groupRef.current = null;
    }

    const lineColor = nightBg ? 0xcbd5e1 : 0x334155;
    const nextGroup = buildBiscoitoPreviewShowcaseGroup(state, focusMode, lineColor);
    nextGroup.rotation.y = prevRotY;
    scene.add(nextGroup);
    groupRef.current = nextGroup;

    // Reenquadra a camera quando muda o foco (So Cesto / So Biscoito / Completo)
    if (cameraRef.current && lastModeRef.current !== focusMode) {
      lastModeRef.current = focusMode;
      const box = new THREE.Box3().setFromObject(nextGroup);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(0.8, size.x, size.y, size.z);
      const dist = maxDim * 1.48;
      if (focusMode === 'biscoito_only') {
        cameraRef.current.position.set(dist * 0.52, dist * 0.48, dist * 0.78);
      } else if (focusMode === 'cesto_only') {
        cameraRef.current.position.set(dist * 0.68, dist * 0.4, dist * 0.92);
      } else {
        cameraRef.current.position.set(dist * 0.7, dist * 0.34, dist * 0.9);
      }
      controlsRef.current?.target.set(0, 0, 0);
      controlsRef.current?.update();
    }
  }, [state, focusMode, nightBg, overlayTick]);

  const cestoShape = state.biscoitoConfig?.cestoShape ?? 'round';
  const cestoShapeLabel =
    cestoShape === 'custom'
      ? `Formato do Desenho (${state.biscoitoConfig?.cestoRepeats ?? 8} lados)`
      : cestoShape === 'pointed'
        ? `Pontas Agudas (${state.biscoitoConfig?.cestoSides ?? 8} pontas)`
        : cestoShape === 'polygon'
          ? `Poligonal (${state.biscoitoConfig?.cestoSides ?? 8} lados)`
          : 'Redondo';

  const modeBtnStyle = (active: boolean) => ({
    padding: '4px 8px',
    fontSize: '0.72rem',
    borderRadius: 6,
    border: active ? '1px solid #38bdf8' : '1px solid #334155',
    background: active ? '#0c4a6e' : '#0f172a',
    color: active ? '#e0f2fe' : '#cbd5e1',
    cursor: 'pointer',
    fontWeight: active ? 700 : 500,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#e2e8f0' }}>
          Prévia 3D ao vivo · {focusMode === 'cesto_only' ? 'Cesto' : focusMode === 'biscoito_only' ? 'Biscoito' : 'Conjunto'}
        </span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {onFocusModeChange ? (
            <>
              <button
                type="button"
                data-testid="biscoito-3d-mode-cesto"
                style={modeBtnStyle(focusMode === 'cesto_only')}
                onClick={() => onFocusModeChange('cesto_only')}
              >
                Só Cesto
              </button>
              <button
                type="button"
                data-testid="biscoito-3d-mode-biscoito"
                style={modeBtnStyle(focusMode === 'biscoito_only')}
                onClick={() => onFocusModeChange('biscoito_only')}
              >
                Só Biscoito
              </button>
              <button
                type="button"
                data-testid="biscoito-3d-mode-full"
                style={modeBtnStyle(focusMode === 'full')}
                onClick={() => onFocusModeChange('full')}
              >
                Completo
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="gomo-wiz-btn"
            style={{ padding: '4px 8px', fontSize: '0.72rem' }}
            onClick={() => setAutoSpin((v) => !v)}
            title="Alternar rotação automática"
          >
            <RotateCw size={12} /> {autoSpin ? 'Girando' : 'Parado'}
          </button>
          <button
            type="button"
            className="gomo-wiz-btn"
            style={{ padding: '4px 8px', fontSize: '0.72rem' }}
            onClick={() => setNightBg((v) => !v)}
            title="Alternar fundo claro/escuro"
          >
            {nightBg ? <Sun size={12} /> : <Moon size={12} />}
          </button>
        </div>
      </div>

      <div
        ref={mountRef}
        style={{
          width: '100%',
          height,
          borderRadius: 10,
          overflow: 'hidden',
          border: '1px solid #1e293b',
          background: nightBg ? '#0b1220' : '#e2e8f0',
          cursor: 'grab',
        }}
      />

      <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
        {focusMode === 'cesto_only'
          ? `Cesto: ${cestoShapeLabel} · Boca ${state.biscoitoConfig?.cestoTopDiametroCm ?? 42} cm · Alt. ${state.biscoitoConfig?.cestoAlturaCm ?? 38} cm · Arraste para girar`
          : `Biscoito Ø ${state.biscoitoConfig?.diametroBiscoitoCm ?? 60} cm · Cesto: ${cestoShapeLabel} · Arraste/Scroll`}
      </span>
    </div>
  );
}
