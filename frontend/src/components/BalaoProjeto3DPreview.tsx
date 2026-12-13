import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, ChevronLeft, LayoutGrid, Loader2, Maximize2, Minimize2, RotateCw, Search, X } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BalloonThumbSvg } from './BalloonThumbSvg';

interface MoldDataEntry {
  name?: string;
  perimeter: number[];
  heightAcum: number[];
}

interface MoldOption {
  key: string;
  name: string;
  category: string;
}

const CATEGORY_ORDER = [
  'Modelado',
  'Piao',
  'Bagda',
  'Truffy',
  'Careca',
  'Golfier',
  'Pigolbag',
  'Lapidado',
  'Hally',
  'Barrica',
  'Tangerina',
  'Magico',
  'Otros',
  'Corte Recto',
];

const CATEGORY_RULES: [string, RegExp][] = [
  ['Corte Recto', /corte.?ret[oa]/i],
  ['Tangerina', /tangerin/i],
  ['Barrica', /barrica/i],
  ['Hally', /hally/i],
  ['Lapidado', /lapidado/i],
  ['Pigolbag', /pi[gn]ol?bag|pigobald|piglbag/i],
  ['Golfier', /golfier/i],
  ['Careca', /careca/i],
  ['Bagda', /bagda/i],
  ['Truffy', /truff/i],
  ['Piao', /piao/i],
  ['Magico', /magico/i],
  ['Modelado', /modelado/i],
];

function categorizeMold(key: string): string {
  for (const [label, regex] of CATEGORY_RULES) {
    if (regex.test(key)) return label;
  }
  return 'Otros';
}

export interface BalaoProjeto3DPreviewProps {
  colors: string[];
  gridWidth: number;
  gridHeight: number;
  gomos: number;
  tacosPorGomo: number;
  mode: 'balao' | 'grade-livre';
  selectedMoldKey: string;
  onChangeMoldKey: (key: string) => void;
  expanded: boolean;
  onToggleExpand: () => void;
  onClose: () => void;
}

export function BalaoProjeto3DPreview({
  colors,
  gridWidth,
  gridHeight,
  gomos,
  tacosPorGomo,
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
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const geometryRef = useRef<THREE.LatheGeometry | null>(null);
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  const autoRotateRef = useRef(true);

  const [modelsData, setModelsData] = useState<Record<string, MoldDataEntry> | null>(null);
  const [modelsList, setModelsList] = useState<MoldOption[]>([]);
  const [modelsByCategory, setModelsByCategory] = useState<Record<string, MoldOption[]>>({});
  const [loadingModels, setLoadingModels] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Galeria visual identica ao modulo 3D do sistema
  const [pickerOpen, setPickerOpen] = useState(false);
  const [currentCategory, setCurrentCategory] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [autoRotate, setAutoRotate] = useState(true);
  const [showGomoSeams, setShowGomoSeams] = useState(false);
  const [repeatAround, setRepeatAround] = useState(1);
  const [bgMode, setBgMode] = useState<'escuro' | 'ceu' | 'claro'>('escuro');

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  // Carrega o catalogo completo de modelos 3D (/data.json)
  useEffect(() => {
    let cancelled = false;
    setLoadingModels(true);
    setLoadError(null);
    fetch('/data.json')
      .then((res) => {
        if (!res.ok) throw new Error('Falha ao carregar catálogo 3D (/data.json)');
        return res.json();
      })
      .then((data: Record<string, MoldDataEntry>) => {
        if (cancelled) return;
        setModelsData(data);
        const list = Object.keys(data)
          .map((key) => ({
            key,
            name: data[key].name || key,
            category: categorizeMold(key),
          }))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
        setModelsList(list);

        const byCat: Record<string, MoldOption[]> = {};
        list.forEach((m) => {
          if (!byCat[m.category]) byCat[m.category] = [];
          byCat[m.category].push(m);
        });
        setModelsByCategory(byCat);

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

  const filteredModels = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q) {
      const pool = currentCategory ? (modelsByCategory[currentCategory] || []) : modelsList;
      return pool.filter((m) => m.name.toLowerCase().includes(q) || m.key.toLowerCase().includes(q));
    }
    if (!currentCategory) return [];
    return modelsByCategory[currentCategory] || [];
  }, [modelsList, modelsByCategory, currentCategory, searchTerm]);

  const currentModelInfo = useMemo(() => {
    const found = modelsList.find((m) => m.key === selectedMoldKey);
    const data = modelsData?.[selectedMoldKey];
    return {
      name: found?.name || selectedMoldKey || 'Selecione um modelo',
      category: found?.category || '',
      data,
    };
  }, [modelsList, modelsData, selectedMoldKey]);

  // Inicializa cena Three.js
  useEffect(() => {
    const container = stageRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    sceneRef.current = scene;

    const w = Math.max(container.clientWidth, 240);
    const h = Math.max(container.clientHeight, 240);
    const camera = new THREE.PerspectiveCamera(44, w / h, 0.01, 100);
    camera.position.set(0, 0.3, 3.3);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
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

    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.85);
    const key = new THREE.DirectionalLight(0xfffbeb, 1.15);
    key.position.set(4, 6, 5);
    const fill = new THREE.DirectionalLight(0xe0f2fe, 0.65);
    fill.position.set(-4, -2, -4);
    scene.add(ambient, hemi, key, fill);

    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const dummyGeo = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(dummyGeo, material);
    scene.add(mesh);
    meshRef.current = mesh;

    const resizeObserver = new ResizeObserver(() => {
      if (!container || !rendererRef.current || !cameraRef.current) return;
      const cw = Math.max(container.clientWidth, 1);
      const ch = Math.max(container.clientHeight, 1);
      cameraRef.current.aspect = cw / ch;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(cw, ch);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      mesh.geometry.dispose();
      dummyGeo.dispose();
      material.dispose();
      textureRef.current?.dispose();
      textureRef.current = null;
      geometryRef.current?.dispose();
      geometryRef.current = null;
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
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (bgMode === 'claro') scene.background = new THREE.Color(0xf1f5f9);
    else if (bgMode === 'ceu') scene.background = new THREE.Color(0x0ea5e9);
    else scene.background = new THREE.Color(0x0b1220);
  }, [bgMode]);

  useEffect(() => {
    const mesh = meshRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!mesh || !camera || !controls || !modelsData || !selectedMoldKey) return;

    const entry = modelsData[selectedMoldKey];
    if (!entry || !Array.isArray(entry.perimeter) || !Array.isArray(entry.heightAcum) || entry.perimeter.length < 2) {
      return;
    }

    let points: THREE.Vector2[] = [];
    for (let i = 0; i < entry.perimeter.length; i += 1) {
      points.push(new THREE.Vector2(entry.perimeter[i] / (2 * Math.PI), entry.heightAcum[i]));
    }
    const rawH = points[points.length - 1].y;
    const rawR = Math.max(...points.map((p) => p.x));
    const norm = 2.0 / Math.max(rawH, rawR * 2, 0.001);
    points = points.map((p) => new THREE.Vector2(p.x * norm, p.y * norm));
    const yOffset = (-rawH * norm) / 2;

    const segments = Math.max(48, mode === 'balao' ? gomos * 2 : 60);
    const geometry = new THREE.LatheGeometry(points, segments);
    geometry.computeBoundingSphere();

    if (geometryRef.current) {
      geometryRef.current.dispose();
    }
    geometryRef.current = geometry;
    mesh.geometry = geometry;
    mesh.position.y = yOffset;

    const sphere = geometry.boundingSphere;
    if (sphere && sphere.radius > 0) {
      const fovRad = (camera.fov * Math.PI) / 180;
      const dist = (sphere.radius / Math.sin(fovRad / 2)) * 1.28;
      camera.position.set(0, sphere.radius * 0.12, dist);
      camera.near = Math.max(0.01, dist - sphere.radius * 3);
      camera.far = dist + sphere.radius * 3;
      camera.updateProjectionMatrix();
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }, [modelsData, selectedMoldKey, gomos, mode]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || !colors || gridWidth <= 0 || gridHeight <= 0) return;

    const texCanvas = document.createElement('canvas');
    const scale = Math.max(1, Math.min(8, Math.floor(2048 / Math.max(gridWidth, gridHeight))));
    texCanvas.width = gridWidth * scale;
    texCanvas.height = gridHeight * scale;
    const ctx = texCanvas.getContext('2d');
    if (!ctx) return;

    for (let y = 0; y < gridHeight; y += 1) {
      let runStart = 0;
      let runColor = colors[y * gridWidth];
      for (let x = 1; x <= gridWidth; x += 1) {
        const curr = x < gridWidth ? colors[y * gridWidth + x] : null;
        if (curr !== runColor) {
          ctx.fillStyle = runColor;
          ctx.fillRect(runStart * scale, y * scale, (x - runStart) * scale, scale);
          runStart = x;
          runColor = curr as string;
        }
      }
    }

    if (showGomoSeams && mode === 'balao' && tacosPorGomo > 0 && scale >= 2) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = Math.max(1, Math.round(scale * 0.18));
      ctx.beginPath();
      for (let x = 0; x <= gridWidth; x += tacosPorGomo) {
        const px = x * scale;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, texCanvas.height);
      }
      ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(texCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.repeat.set(Math.max(1, repeatAround), 1);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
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
  }, [colors, gridWidth, gridHeight, showGomoSeams, mode, tacosPorGomo, repeatAround]);

  return (
    <div className={`bp-3d-dock ${expanded ? 'is-expanded' : ''}`}>
      <div className="bp-3d-header">
        <div className="bp-3d-title">
          <Box size={16} color="#38bdf8" />
          <strong>Prévia 3D em Tempo Real</strong>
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

      {/* Cartao do modelo selecionado + botao pra abrir galeria visual identica ao 3D do sistema */}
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
          {mode === 'grade-livre' ? (
            <select
              value={repeatAround}
              onChange={(e) => setRepeatAround(Number(e.target.value) || 1)}
              className="bp-3d-select"
              style={{ width: 'auto', padding: '4px 8px' }}
              title="Quantas vezes repetir a grade ao redor do balão 3D"
            >
              <option value={1}>1× volta</option>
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

      {/* Modal Visual de Modelos (mesmo padrao de categorias + silhuetas BalloonThumbSvg do 3D) */}
      {pickerOpen ? (
        <div className="bp-3d-picker-backdrop" onClick={() => setPickerOpen(false)}>
          <div className="bp-3d-picker-modal" onClick={(e) => e.stopPropagation()}>
            <div className="bp-3d-picker-header">
              <div>
                <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.05rem' }}>
                  Escolha o Modelo do Balão 3D
                </h3>
                <p style={{ margin: '3px 0 0', color: '#94a3b8', fontSize: '0.78rem' }}>
                  Todos os {modelsList.length} modelos disponíveis organizados por categoria — clique para aplicar na prévia ao vivo.
                </p>
              </div>
              <button type="button" className="mold-import-button" onClick={() => setPickerOpen(false)}>
                <X size={15} />
                Fechar
              </button>
            </div>

            <div className="bp-3d-picker-toolbar">
              {(currentCategory !== null || searchTerm.trim() !== '') ? (
                <button
                  type="button"
                  className="modelo3d-back-btn"
                  onClick={() => {
                    setCurrentCategory(null);
                    setSearchTerm('');
                  }}
                >
                  <ChevronLeft size={16} />
                  <span>Todas Categorias</span>
                </button>
              ) : null}
              {currentCategory && !searchTerm.trim() ? (
                <span className="modelo3d-category-title">{currentCategory}</span>
              ) : null}
              <div className="bp-3d-search-wrap" style={{ flex: 1, minWidth: 180 }}>
                <Search size={14} color="#64748b" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por nome do modelo (ex.: Piao, Bagda, Truffy...)"
                  className="bp-3d-search"
                  style={{ padding: '7px 0', fontSize: '0.82rem' }}
                />
                {searchTerm ? (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            </div>

            <div className="bp-3d-picker-body">
              {currentCategory !== null || searchTerm.trim() !== '' ? (
                <div className="modelo3d-mold-grid bp-3d-mold-grid">
                  {filteredModels.length === 0 ? (
                    <div className="modelo3d-empty-state">Nenhum modelo encontrado.</div>
                  ) : (
                    filteredModels.map((m) => {
                      const isSelected = m.key === selectedMoldKey;
                      const g = modelsData?.[m.key];
                      return (
                        <button
                          key={m.key}
                          type="button"
                          className={`modelo3d-mold-item-card${isSelected ? ' selected' : ''}`}
                          onClick={() => {
                            onChangeMoldKey(m.key);
                            setPickerOpen(false);
                          }}
                        >
                          <div
                            className="modelo3d-mold-preview-wrap"
                            style={{ width: '100%', height: 118, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            {g ? (
                              <BalloonThumbSvg
                                id={`bp-pick-${m.key}`}
                                perimeter={g.perimeter}
                                heightAcum={g.heightAcum}
                              />
                            ) : null}
                          </div>
                          <span className="modelo3d-mold-name" title={m.name} style={{ color: '#f59e0b', fontWeight: 700 }}>
                            {m.name}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="modelo3d-categories-grid">
                  {CATEGORY_ORDER.map((cat) => {
                    const items = modelsByCategory[cat];
                    if (!items || items.length === 0) return null;
                    return (
                      <button
                        key={cat}
                        type="button"
                        className="modelo3d-category-card"
                        onClick={() => setCurrentCategory(cat)}
                      >
                        <span className="modelo3d-category-name">{cat}</span>
                        <span className="modelo3d-category-badge">{items.length}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
