import * as THREE from 'three';
import type { GaiolaPratoProject, GaiolaPratoState } from '../types';
import { renderGaiolaPratoSurface } from './gaiolaPratoEngine';

function createCanvasTextureFromSurface(
  state: GaiolaPratoState,
  surface: 'prato' | 'gaiola_side' | 'gaiola_hat' | 'cesto_cup',
  sizePx = 512
): { texture: THREE.CanvasTexture; canvas: HTMLCanvasElement } {
  const canvas = document.createElement('canvas');
  renderGaiolaPratoSurface(canvas, surface, state, sizePx, { omitGridHelpers: surface === 'prato' });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return { texture, canvas };
}

/** Amostra as cores da borda externa do Prato para envolver a lateral do prato em 3D. */
function createPratoRimTexture(pratoCanvas: HTMLCanvasElement, sides: number): THREE.CanvasTexture {
  const w = 512;
  const h = 32;
  const rim = document.createElement('canvas');
  rim.width = w;
  rim.height = h;
  const rctx = rim.getContext('2d');
  const pctx = pratoCanvas.getContext('2d');
  if (rctx && pctx) {
    const pw = pratoCanvas.width;
    const ph = pratoCanvas.height;
    const imgData = pctx.getImageData(0, 0, pw, ph).data;
    const padRatio = 0.06;
    const half = pw * 0.5;
    const rScale = half * (1 - padRatio);
    const apothemFactor = sides >= 24 ? 0.92 : Math.cos(Math.PI / Math.max(3, sides)) * 0.9;

    for (let x = 0; x < w; x += 1) {
      // CylinderGeometry u=0..1 corresponde a theta = -pi..+pi em torno do eixo Y
      const theta = (x / w) * Math.PI * 2;
      const nx = Math.sin(theta) * apothemFactor;
      const ny = -Math.cos(theta) * apothemFactor;
      const px = Math.max(0, Math.min(pw - 1, Math.round(half + nx * rScale)));
      const py = Math.max(0, Math.min(ph - 1, Math.round(half + ny * rScale)));
      const off = (py * pw + px) * 4;
      rctx.fillStyle = `rgb(${imgData[off]}, ${imgData[off + 1]}, ${imgData[off + 2]})`;
      rctx.fillRect(x, 0, 1, h);
    }
    // Linha fina de acabamento superior/inferior para separar visualmente um prato do outro
    rctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    rctx.fillRect(0, 0, w, 3);
    rctx.fillRect(0, h - 4, w, 4);
  }
  const tex = new THREE.CanvasTexture(rim);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Mapeia os UVs das tampas (topo/base) de um prisma ou cone com geometria poligonal
 * para bater exatamente na area desenhada do canvas [-1..1] (padRatio = 0.06 -> raio util 0.47).
 */
function remapPolarCapUvs(geometry: THREE.BufferGeometry, radius: number, invertY = false) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  if (!pos || !uv) return;
  const rScale = 0.47;
  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    const u = 0.5 + (px / Math.max(0.0001, radius)) * rScale;
    const v = 0.5 + ((invertY ? pz : -pz) / Math.max(0.0001, radius)) * rScale;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

/**
 * Cria um Prato 3D fino e afunilado (formato real de prato, NAO uma caixa/gaiola)
 * com a tampa superior/inferior texturizada e a borda lateral estampada com as cores da beirada.
 */
export function buildPratoMesh3D(
  state: GaiolaPratoState,
  worldDiameter: number,
  worldHeight: number,
  textureCache?: { topTex: THREE.CanvasTexture; rimTex?: THREE.CanvasTexture }
): THREE.Group {
  const group = new THREE.Group();
  const radius = Math.max(0.05, worldDiameter * 0.5);
  const bottomRadius = radius * 0.88; // formato conico leve de prato real (borda maior que o fundo)
  const segs = state.sides >= 24 ? 32 : Math.max(3, Math.round(state.sides));
  const built = textureCache ?? (() => {
    const res = createCanvasTextureFromSurface(state, 'prato', 512);
    return { topTex: res.texture, rimTex: createPratoRimTexture(res.canvas, state.sides) };
  })();

  const sideMat = built.rimTex
    ? new THREE.MeshBasicMaterial({ map: built.rimTex })
    : new THREE.MeshPhongMaterial({ color: state.vectorOnly ? 0x1e293b : 0xd4af37, shininess: 40 });
  const capMat = new THREE.MeshBasicMaterial({ map: built.topTex });

  // Parede fina levemente afunilada de prato real
  const bodyGeo = new THREE.CylinderGeometry(radius, bottomRadius, worldHeight, segs, 1, true);
  const body = new THREE.Mesh(bodyGeo, sideMat);
  group.add(body);

  // Anel fino na borda superior para dar relevo nitido entre um prato e o proximo
  const lipEdges = new THREE.EdgesGeometry(new THREE.CylinderGeometry(radius, bottomRadius, worldHeight, segs, 1, false));
  const lipLine = new THREE.LineSegments(
    lipEdges,
    new THREE.LineBasicMaterial({ color: state.vectorOnly ? 0x0f172a : 0x334155, transparent: true, opacity: 0.55 })
  );
  group.add(lipLine);

  // Tampa superior (largura = radius)
  const topCapGeo = new THREE.CircleGeometry(radius, segs);
  topCapGeo.rotateX(-Math.PI / 2);
  topCapGeo.rotateY(-Math.PI / 2);
  remapPolarCapUvs(topCapGeo, radius, false);
  const topCap = new THREE.Mesh(topCapGeo, capMat);
  topCap.position.y = worldHeight * 0.5 + 0.0005;
  group.add(topCap);

  // Fundo inferior (largura = bottomRadius)
  const bottomCapGeo = new THREE.CircleGeometry(bottomRadius, segs);
  bottomCapGeo.rotateX(-Math.PI / 2);
  bottomCapGeo.rotateY(-Math.PI / 2);
  remapPolarCapUvs(bottomCapGeo, bottomRadius, false);
  const bottomCap = new THREE.Mesh(bottomCapGeo, capMat);
  bottomCap.rotation.x = Math.PI;
  bottomCap.position.y = -worldHeight * 0.5 - 0.0005;
  group.add(bottomCap);

  return group;
}

/**
 * Cria uma Gaiola 3D com `sides` faces planas (ex.: 6 na sextavada) texturizadas
 * pelo desenho do Lado da Gaiola e, quando `withHat = true` (sempre na 1a gaiola!),
 * acopla o Chapeuzinho piramidal/conico em cima mapeado pelo desenho do circulo do Chapeu.
 */
export function buildGaiolaMesh3D(
  state: GaiolaPratoState,
  worldDiameter: number,
  worldBodyHeight: number,
  withHat: boolean,
  textures?: { sideTex?: THREE.CanvasTexture; hatTex?: THREE.CanvasTexture },
  explicitHatHeight?: number
): { group: THREE.Group; topY: number; hatEaveY: number; bodyTopY: number; bottomY: number; hatRadius: number } {
  const group = new THREE.Group();
  const segs = state.sides >= 24 ? 8 : Math.max(3, Math.round(state.sides));
  const bodyRadius = Math.max(0.08, worldDiameter * 0.5);
  const sideTex = textures?.sideTex ?? createCanvasTextureFromSurface(state, 'gaiola_side', 512).texture;
  const sideMat = new THREE.MeshBasicMaterial({ map: sideTex, side: THREE.DoubleSide });

  // Constroi cada uma das N faces planas da gaiola fechando o poligono em volta
  const faceWidth = 2 * bodyRadius * Math.sin(Math.PI / segs);
  const apothem = bodyRadius * Math.cos(Math.PI / segs);
  const faceGeo = new THREE.PlaneGeometry(faceWidth, worldBodyHeight);

  for (let i = 0; i < segs; i += 1) {
    const theta = ((i + 0.5) / segs) * Math.PI * 2;
    const face = new THREE.Mesh(faceGeo, sideMat);
    face.position.set(Math.sin(theta) * apothem, 0, Math.cos(theta) * apothem);
    face.rotation.y = theta;
    group.add(face);
  }

  const rimMat = new THREE.MeshPhongMaterial({
    color: state.vectorOnly ? 0x334155 : new THREE.Color(state.strokeColor || '#1e293b').getHex(),
    shininess: 25,
  });
  const frameTop = new THREE.Mesh(new THREE.CylinderGeometry(bodyRadius * 1.01, bodyRadius * 1.01, worldBodyHeight * 0.04, segs, 1, true), rimMat);
  const bodyTopY = worldBodyHeight * 0.5;
  frameTop.position.y = bodyTopY;
  group.add(frameTop);

  let topY = bodyTopY;
  const hatScaleRatio =
    state.gaiolaLarguraCm > 0 ? Math.max(0.18, Math.min(1.4, state.chapeuAlturaCm / state.gaiolaLarguraCm)) : 0.44;
  const hatHeight = explicitHatHeight ?? worldDiameter * hatScaleRatio;
  const hatRadius = bodyRadius * 1.16;
  // Espaco bem visivel entre o topo da gaiola e a aba do chapeu (igual as fotos reais)
  const hatGap = worldBodyHeight * 0.28;
  const hatEaveY = bodyTopY + hatGap;

  if (withHat) {
    const hatTex = textures?.hatTex ?? createCanvasTextureFromSurface(state, 'gaiola_hat', 512).texture;
    const hatGeo = new THREE.ConeGeometry(hatRadius, hatHeight, segs, 1, false);
    remapPolarCapUvs(hatGeo, hatRadius, false);
    const hatMat = new THREE.MeshBasicMaterial({ map: hatTex, side: THREE.DoubleSide });
    const hatMesh = new THREE.Mesh(hatGeo, hatMat);
    hatMesh.position.y = hatEaveY + hatHeight * 0.5;
    group.add(hatMesh);
    topY = hatEaveY + hatHeight;
  }

  return { group, topY, hatEaveY, bodyTopY, bottomY: -worldBodyHeight * 0.5, hatRadius };
}

export function disposeThreeObjectTree(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const matList = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of matList) {
      materials.add(mat);
      const basic = mat as THREE.MeshBasicMaterial;
      if (basic.map) textures.add(basic.map);
    }
  });

  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
}

/** Cria uma cena 3D de demonstracao rapida (usada na previa da aba Gaiolas e Pratos). */
export function buildPreviewShowcaseGroup(
  state: GaiolaPratoState,
  lineColor: number,
  pratoCount = 5
): THREE.Group {
  const root = new THREE.Group();
  const unitDiameter = 1.75;
  const segs = state.sides >= 24 ? 12 : Math.max(3, state.sides);

  if (state.tipo === 'prato') {
    const built = createCanvasTextureFromSurface(state, 'prato', 512);
    const rimTex = createPratoRimTexture(built.canvas, state.sides);
    const heightRatio =
      state.pratoDiametroCm > 0 ? Math.max(0.035, Math.min(0.14, state.pratoAlturaCm / state.pratoDiametroCm)) : 0.06;
    const plateH = unitDiameter * heightRatio;
    const count = Math.max(1, pratoCount);
    // Espacamento visivel entre cada prato (~22% do diametro) pra enxergar o desenho de cada prato
    const plateGap = count === 1 ? 0 : Math.max(plateH * 2.4, unitDiameter * 0.2);
    const totalStackH = count * plateH + (count - 1) * plateGap;
    const startY = totalStackH * 0.5 - plateH * 0.5;

    for (let i = 0; i < count; i += 1) {
      const plate = buildPratoMesh3D(state, unitDiameter, plateH, { topTex: built.texture, rimTex });
      plate.position.y = startY - i * (plateH + plateGap);
      root.add(plate);
    }

    if (count > 1) {
      const cordMat = new THREE.LineBasicMaterial({ color: lineColor });
      const topY = startY + plateH * 0.5 + 0.45;
      const bottomY = startY - (count - 1) * (plateH + plateGap) - plateH * 0.5;
      for (let k = 0; k < segs; k += 1) {
        const theta = (k / segs) * Math.PI * 2;
        const rx = Math.sin(theta) * (unitDiameter * 0.5);
        const rz = Math.cos(theta) * (unitDiameter * 0.5);
        root.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(rx, topY, rz),
              new THREE.Vector3(rx, bottomY, rz),
            ]),
            cordMat
          )
        );
      }
    }
    return root;
  }

  // Gaiola 3D com Chapeuzinho elevado acima e linhas retas verticais (sem bico em cima)
  const sideTex = createCanvasTextureFromSurface(state, 'gaiola_side', 512).texture;
  const hatTex = createCanvasTextureFromSurface(state, 'gaiola_hat', 512).texture;
  const bodyRatio =
    state.gaiolaLarguraCm > 0 ? Math.max(0.35, Math.min(1.6, state.gaiolaAlturaCm / state.gaiolaLarguraCm)) : 0.8;
  const bodyH = unitDiameter * 0.9 * bodyRatio;
  const built = buildGaiolaMesh3D(state, unitDiameter * 0.9, bodyH, true, { sideTex, hatTex });
  root.add(built.group);

  const cordMat = new THREE.LineBasicMaterial({ color: lineColor });
  const cordTopY = built.topY + 0.55;
  for (let k = 0; k < segs; k += 1) {
    const theta = (k / segs) * Math.PI * 2;
    const rx = Math.sin(theta) * (unitDiameter * 0.45);
    const rz = Math.cos(theta) * (unitDiameter * 0.45);
    const hx = Math.sin(theta) * built.hatRadius;
    const hz = Math.cos(theta) * built.hatRadius;
    root.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(hx, cordTopY, hz),
          new THREE.Vector3(hx, built.hatEaveY, hz),
          new THREE.Vector3(rx, built.bodyTopY, rz),
          new THREE.Vector3(rx, built.bottomY, rz),
        ]),
        cordMat
      )
    );
  }
  return root;
}

export function buildSavedProjectTextures(
  pratoProj?: GaiolaPratoProject | null,
  gaiolaProj?: GaiolaPratoProject | null
): {
  pratoTex?: { topTex: THREE.CanvasTexture; rimTex: THREE.CanvasTexture };
  gaiolaSideTex?: THREE.CanvasTexture;
  gaiolaHatTex?: THREE.CanvasTexture;
} {
  let pratoTex: { topTex: THREE.CanvasTexture; rimTex: THREE.CanvasTexture } | undefined;
  if (pratoProj) {
    const built = createCanvasTextureFromSurface(pratoProj.state, 'prato', 512);
    pratoTex = {
      topTex: built.texture,
      rimTex: createPratoRimTexture(built.canvas, pratoProj.state.sides),
    };
  }
  return {
    pratoTex,
    gaiolaSideTex: gaiolaProj ? createCanvasTextureFromSurface(gaiolaProj.state, 'gaiola_side', 512).texture : undefined,
    gaiolaHatTex: gaiolaProj ? createCanvasTextureFromSurface(gaiolaProj.state, 'gaiola_hat', 512).texture : undefined,
  };
}

/**
 * Constroi o conjunto 3D completo de Biscoito de Golfier + Cesto de Golfier (formato de copo embaixo),
 * aplicando os desenhos e preenchimentos da faixa lateral do Biscoito e da parede do Cesto.
 */
export function buildBiscoitoAndCesto3DGroup(params: {
  tipWorldY: number;
  mouthRadius: number;
  diameterCm: number;
  heightCm: number;
  cmToWorld?: number;
  designState?: GaiolaPratoState | null;
  lineColor?: number;
}): THREE.Group {
  const { tipWorldY, mouthRadius, diameterCm, heightCm, cmToWorld, designState, lineColor = 0xcbd5e1 } = params;
  const group = new THREE.Group();

  const biscoitoRadius = cmToWorld
    ? Math.max(mouthRadius * 1.15, (diameterCm / 2) * cmToWorld)
    : Math.max(mouthRadius * 1.4, (diameterCm / 2) * 0.05);
  const holeRadius = Math.min(biscoitoRadius * 0.92, Math.max(0.02, mouthRadius));
  const biscoitoHeight = cmToWorld ? Math.max(0.04, heightCm * cmToWorld) : Math.max(0.18, heightCm * 0.02);
  const scaleFactor = cmToWorld ?? biscoitoRadius / Math.max(1, diameterCm / 2);

  const hasCustomBiscoitoDraw = Boolean(
    designState &&
      (designState.sideStrokes.length > 0 ||
        designState.sideFills.length > 0 ||
        (designState.biscoitoConfig && designState.biscoitoConfig.biscoitoBaseColor !== '#1e293b'))
  );

  const hasCustomTopDraw = Boolean(
    designState &&
      (designState.pratoStrokes.length > 0 ||
        designState.pratoFills.length > 0 ||
        (designState.biscoitoConfig?.biscoitoTopBaseColor &&
          designState.biscoitoConfig.biscoitoTopBaseColor !== '#1e293b'))
  );

  const capColor = designState?.vectorOnly
    ? 0xf8fafc
    : new THREE.Color(
        designState?.biscoitoConfig?.biscoitoTopBaseColor ||
          designState?.biscoitoConfig?.biscoitoBaseColor ||
          '#1e3a8a'
      ).getHex();
  let capMat: THREE.Material;
  if (designState && hasCustomTopDraw) {
    const topTex = createCanvasTextureFromSurface(designState, 'prato', 512).texture;
    capMat = new THREE.MeshBasicMaterial({ map: topTex, side: THREE.DoubleSide });
  } else {
    capMat = new THREE.MeshStandardMaterial({
      color: capColor,
      roughness: 0.45,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
  }

  let sideMat: THREE.Material;
  if (designState && hasCustomBiscoitoDraw) {
    const tex = createCanvasTextureFromSurface(designState, 'gaiola_side', 512).texture;
    const repeats = Math.max(1, Math.min(24, designState.biscoitoConfig?.biscoitoRepeats ?? 8));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(repeats, 1);
    sideMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  } else {
    sideMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      roughness: 0.3,
      metalness: 0.2,
      side: THREE.DoubleSide,
    });
  }

  // 1. Fundo Inferior do Biscoito (Circulo macico)
  const fundoGeo = new THREE.CircleGeometry(biscoitoRadius, 64);
  fundoGeo.rotateX(-Math.PI / 2);
  fundoGeo.rotateY(-Math.PI / 2);
  remapPolarCapUvs(fundoGeo, biscoitoRadius, false);
  const fundoMesh = new THREE.Mesh(fundoGeo, capMat);
  fundoMesh.rotation.x = Math.PI;
  fundoMesh.position.y = -biscoitoHeight / 2;
  group.add(fundoMesh);

  // 2. Tampo Superior do Biscoito (Anel com furo da boca)
  const tampoGeo = new THREE.RingGeometry(holeRadius, biscoitoRadius, 64, 1);
  tampoGeo.rotateX(-Math.PI / 2);
  tampoGeo.rotateY(-Math.PI / 2);
  remapPolarCapUvs(tampoGeo, biscoitoRadius, false);
  const tampoMesh = new THREE.Mesh(tampoGeo, capMat);
  tampoMesh.position.y = biscoitoHeight / 2;
  group.add(tampoMesh);

  // 3. Faixa Lateral do Biscoito
  const paredeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(biscoitoRadius, biscoitoRadius, biscoitoHeight, 64, 1, true),
    sideMat
  );
  group.add(paredeMesh);

  // Borda destacada da boca
  const ringMesh = new THREE.Mesh(
    new THREE.TorusGeometry(holeRadius, Math.max(0.008, biscoitoHeight * 0.06), 14, 64),
    new THREE.MeshBasicMaterial({ color: 0xfacc15 })
  );
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.position.y = biscoitoHeight / 2 + 0.004;
  group.add(ringMesh);

  // 4. Cesto de Golfier (embaixo do biscoito, formato de copo afunilado!)
  const cestoCfg = designState?.biscoitoConfig;
  if (cestoCfg?.cestoEnabled) {
    const topR = Math.max(0.03, (Math.max(8, cestoCfg.cestoTopDiametroCm) / 2) * scaleFactor);
    const bottomR = Math.max(0.02, (Math.max(6, cestoCfg.cestoBottomDiametroCm) / 2) * scaleFactor);
    const cestoH = Math.max(0.06, Math.max(8, cestoCfg.cestoAlturaCm) * scaleFactor);
    const cestoGap = Math.max(0.04, Math.max(4, cestoCfg.cestoGapCm) * scaleFactor);
    const cestoCenterY = -biscoitoHeight / 2 - cestoGap - cestoH / 2;

    const cestoTex = createCanvasTextureFromSurface(designState!, 'cesto_cup', 512).texture;
    const cestoReps = Math.max(1, Math.min(24, cestoCfg.cestoRepeats ?? 8));
    cestoTex.wrapS = THREE.RepeatWrapping;
    cestoTex.wrapT = THREE.ClampToEdgeWrapping;
    cestoTex.repeat.set(cestoReps, 1);

    const cupMat = new THREE.MeshBasicMaterial({ map: cestoTex, side: THREE.DoubleSide });
    const cupMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(topR, bottomR, cestoH, 48, 1, true),
      cupMat
    );
    cupMesh.position.y = cestoCenterY;
    group.add(cupMesh);

    const cestoFloorMat = new THREE.MeshStandardMaterial({
      color: designState?.vectorOnly ? 0xf8fafc : new THREE.Color(cestoCfg.cestoBaseColor || '#0f172a').getHex(),
      roughness: 0.5,
      side: THREE.DoubleSide,
    });
    const floorDisk = new THREE.Mesh(new THREE.CircleGeometry(bottomR, 48), cestoFloorMat);
    floorDisk.rotation.x = Math.PI / 2;
    floorDisk.position.y = cestoCenterY - cestoH / 2;
    group.add(floorDisk);

    // Aro superior fino no copo e cordinhas ligando o Biscoito ao topo do Cesto
    const cupRim = new THREE.Mesh(
      new THREE.TorusGeometry(topR, Math.max(0.005, cestoH * 0.02), 10, 48),
      new THREE.MeshBasicMaterial({ color: designState?.vectorOnly ? 0x0f172a : 0xfacc15 })
    );
    cupRim.rotation.x = Math.PI / 2;
    cupRim.position.y = cestoCenterY + cestoH / 2;
    group.add(cupRim);

    const cordCount = 8;
    const cordMat = new THREE.LineBasicMaterial({ color: lineColor });
    for (let k = 0; k < cordCount; k += 1) {
      const theta = (k / cordCount) * Math.PI * 2;
      const tx = Math.sin(theta) * Math.min(biscoitoRadius * 0.92, topR);
      const tz = Math.cos(theta) * Math.min(biscoitoRadius * 0.92, topR);
      const cx = Math.sin(theta) * topR;
      const cz = Math.cos(theta) * topR;
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(tx, -biscoitoHeight / 2, tz),
            new THREE.Vector3(cx, cestoCenterY + cestoH / 2, cz),
          ]),
          cordMat
        )
      );
    }
  }

  group.position.set(0, tipWorldY - biscoitoHeight / 2, 0);
  return group;
}
