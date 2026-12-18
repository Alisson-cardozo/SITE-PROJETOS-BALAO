import { useEffect, useRef, useState } from 'react';
import { Moon, RotateCw, Sun } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { GaiolaPratoState } from '../types';
import { buildPreviewShowcaseGroup, disposeThreeObjectTree } from '../lib/gaiolaPrato3D';
import { subscribeSurfaceOverlayUpdates } from '../lib/surfaceUrlOverlay';

interface GaiolaPratoPreview3DProps {
  state: GaiolaPratoState;
  height?: number;
}

export function GaiolaPratoPreview3D({ state, height = 270 }: GaiolaPratoPreview3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const autoSpinRef = useRef(true);
  const [autoSpin, setAutoSpin] = useState(true);
  const [nightBg, setNightBg] = useState(true);
  const [pratoViewCount, setPratoViewCount] = useState<1 | 5>(1);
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

    const w = Math.max(220, el.clientWidth || 280);
    const h = height;
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    camera.position.set(1.25, 2.35, 1.85);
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
        groupRef.current.rotation.y += 0.009;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      if (groupRef.current) {
        scene.remove(groupRef.current);
        disposeThreeObjectTree(groupRef.current);
        groupRef.current = null;
      }
      renderer.dispose();
      sceneRef.current = null;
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
    if (groupRef.current) {
      scene.remove(groupRef.current);
      disposeThreeObjectTree(groupRef.current);
      groupRef.current = null;
    }
    const lineColor = nightBg ? 0xcbd5e1 : 0x334155;
    const nextGroup = buildPreviewShowcaseGroup(state, lineColor, pratoViewCount);
    scene.add(nextGroup);
    groupRef.current = nextGroup;
    if (cameraRef.current) {
      if (state.tipo === 'prato') {
        cameraRef.current.position.set(pratoViewCount === 1 ? 0.9 : 1.5, pratoViewCount === 1 ? 2.45 : 2.1, pratoViewCount === 1 ? 1.55 : 2.25);
      } else {
        cameraRef.current.position.set(2.25, 1.35, 2.85);
      }
      cameraRef.current.lookAt(0, 0, 0);
    }
  }, [state, nightBg, pratoViewCount, overlayTick]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#cbd5e1' }}>
          Prévia 3D {state.tipo === 'prato' ? (pratoViewCount === 1 ? '(1 Prato)' : '(5 Pratos espaçados)') : '(1ª Gaiola c/ Chapéu)'}
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          {state.tipo === 'prato' ? (
            <button
              type="button"
              className="gomo-wiz-btn"
              style={{ padding: '4px 8px', fontSize: '0.72rem' }}
              onClick={() => setPratoViewCount((c) => (c === 1 ? 5 : 1))}
            >
              {pratoViewCount === 1 ? 'Ver 5 empilhados' : 'Ver 1 prato'}
            </button>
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
        }}
      />
      <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
        {state.tipo === 'prato'
          ? `Escala real: Ø ${state.pratoDiametroCm} cm · Alt. ${state.pratoAlturaCm} cm · Arraste para girar.`
          : `Escala real: ${state.gaiolaLarguraCm} × ${state.gaiolaAlturaCm} cm · Chapéu ${state.chapeuAlturaCm} cm · Arraste para girar.`}
      </span>
    </div>
  );
}
