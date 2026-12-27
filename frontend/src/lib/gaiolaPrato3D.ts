import * as THREE from 'three';
import type { GaiolaPratoProject, GaiolaPratoState } from '../types';
import {
  getOrCreateTaqueadoGrid,
  isTaqueadoActiveForSurface,
  renderTaqueadoSurfaceToCanvas,
} from './biscoitoTaqueadoEngine';
import {
  getBiscoitoLateralBandBounds,
  getCestoCustomTopRatio,
  getCestoPointTipRatio,
  getCestoTrapezoidBottomInset,
  getEffectivePolarSides,
  getSquareSurfaceCanvasSize,
  isSquareSurface,
  renderGaiolaPratoSurface,
} from './gaiolaPratoEngine';

function createCanvasTextureFromSurface(
  state: GaiolaPratoState,
  surface: 'prato' | 'gaiola_side' | 'gaiola_hat' | 'cesto_cup',
  sizePx = 1024,
  transparentOutside = false,
  tileIndex?: number
): { texture: THREE.CanvasTexture; canvas: HTMLCanvasElement } {
  const isSq = isSquareSurface(surface);
  const targetWidth = isSq ? Math.max(sizePx, surface === 'gaiola_side' ? 1400 : 1024) : Math.max(sizePx, 1024);
  const { widthPx: sqW, heightPx: sqH } = isSq
    ? getSquareSurfaceCanvasSize(state, surface, targetWidth)
    : { widthPx: targetWidth, heightPx: targetWidth };

  const finalizeCrispTexture = (texCanvas: HTMLCanvasElement, useNearest = false) => {
    const texture = new THREE.CanvasTexture(texCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = useNearest ? THREE.NearestFilter : THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };

  if (isTaqueadoActiveForSurface(state, surface)) {
    const canvas = document.createElement('canvas');
    const grid = getOrCreateTaqueadoGrid(state, surface);
    const isPolar = surface === 'prato' || surface === 'gaiola_hat';
    const w = isPolar ? targetWidth : tileIndex !== undefined ? 768 : 1400;
    const h = isPolar ? targetWidth : 768;
    renderTaqueadoSurfaceToCanvas(canvas, surface, state, w, h, {
      omitGridHelpers: grid.showGrid === false,
      transparentOutside: transparentOutside || Boolean(grid.cutoutEmpty),
      tileIndex,
    });
    return { texture: finalizeCrispTexture(canvas, !isPolar), canvas };
  }

  if (isSq) {
    // Renderiza em alta resolucao proporcional e recorta exatamente a margem externa (3%)
    // para que os modulos casem perfeitamente sem costura/espessura e com nitidez maxima no 3D!
    const rawCanvas = document.createElement('canvas');
    renderGaiolaPratoSurface(rawCanvas, surface, state, sqW, {
      heightPx: sqH,
      omitGridHelpers: true,
      omitOuterTileBorder: true,
      transparentOutside,
    });
    const padX = Math.ceil(sqW * 0.03) + 1;
    const padY = Math.ceil(sqH * 0.03) + 1;
    const cropW = Math.max(8, sqW - padX * 2);
    const cropH = Math.max(8, sqH - padY * 2);

    const texCanvas = document.createElement('canvas');
    texCanvas.width = cropW;
    texCanvas.height = cropH;
    const tCtx = texCanvas.getContext('2d');
    if (tCtx) {
      tCtx.imageSmoothingEnabled = true;
      tCtx.imageSmoothingQuality = 'high';
      tCtx.drawImage(rawCanvas, padX, padY, cropW, cropH, 0, 0, cropW, cropH);
    }
    return { texture: finalizeCrispTexture(texCanvas), canvas: texCanvas };
  }

  const canvas = document.createElement('canvas');
  renderGaiolaPratoSurface(canvas, surface, state, targetWidth, {
    omitGridHelpers: surface === 'prato' || surface === 'cesto_cup',
    transparentOutside,
  });
  return { texture: finalizeCrispTexture(canvas), canvas };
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

  const pratoGrid = isTaqueadoActiveForSurface(state, 'prato') ? getOrCreateTaqueadoGrid(state, 'prato') : null;
  const pratoCutout = Boolean(pratoGrid?.cutoutEmpty);
  const sideMat = built.rimTex
    ? new THREE.MeshBasicMaterial({ map: built.rimTex, transparent: pratoCutout, alphaTest: pratoCutout ? 0.22 : 0 })
    : new THREE.MeshPhongMaterial({ color: state.vectorOnly ? 0x1e293b : 0xd4af37, shininess: 40 });
  const capMat = new THREE.MeshBasicMaterial({
    map: built.topTex,
    transparent: pratoCutout,
    alphaTest: pratoCutout ? 0.22 : 0,
    side: THREE.DoubleSide,
  });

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
  const isSideTaqueado = isTaqueadoActiveForSurface(state, 'gaiola_side');
  const sideGrid = isSideTaqueado ? getOrCreateTaqueadoGrid(state, 'gaiola_side') : null;
  const sideCutout = Boolean(isSideTaqueado && sideGrid?.cutoutEmpty);
  const faceWidth = 2 * bodyRadius * Math.sin(Math.PI / segs);
  const apothem = bodyRadius * Math.cos(Math.PI / segs);
  const faceGeo = new THREE.PlaneGeometry(faceWidth, worldBodyHeight);

  if (textures?.sideTex) {
    const sideMat = new THREE.MeshBasicMaterial({ map: textures.sideTex, side: THREE.DoubleSide });
    for (let i = 0; i < segs; i += 1) {
      const theta = ((i + 0.5) / segs) * Math.PI * 2;
      const face = new THREE.Mesh(faceGeo, sideMat);
      face.position.set(Math.sin(theta) * apothem, 0, Math.cos(theta) * apothem);
      face.rotation.y = theta;
      group.add(face);
    }
  } else if (isSideTaqueado && sideGrid) {
    const perFaceMats: THREE.MeshBasicMaterial[] = [];
    if (sideGrid.mirrorRepeats !== false) {
      const tex = createCanvasTextureFromSurface(state, 'gaiola_side', 512, sideCutout, 0).texture;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: sideCutout,
        alphaTest: sideCutout ? 0.22 : 0,
        side: THREE.DoubleSide,
      });
      for (let i = 0; i < segs; i += 1) perFaceMats.push(mat);
    } else {
      for (let i = 0; i < segs; i += 1) {
        const tex = createCanvasTextureFromSurface(state, 'gaiola_side', 512, sideCutout, i % sideGrid.repeats).texture;
        perFaceMats.push(
          new THREE.MeshBasicMaterial({
            map: tex,
            transparent: sideCutout,
            alphaTest: sideCutout ? 0.22 : 0,
            side: THREE.DoubleSide,
          })
        );
      }
    }
    for (let i = 0; i < segs; i += 1) {
      const theta = ((i + 0.5) / segs) * Math.PI * 2;
      const face = new THREE.Mesh(faceGeo, perFaceMats[i]);
      face.position.set(Math.sin(theta) * apothem, 0, Math.cos(theta) * apothem);
      face.rotation.y = theta;
      group.add(face);
    }
  } else {
    const sideTex = createCanvasTextureFromSurface(state, 'gaiola_side', 512).texture;
    const sideMat = new THREE.MeshBasicMaterial({ map: sideTex, side: THREE.DoubleSide });
    for (let i = 0; i < segs; i += 1) {
      const theta = ((i + 0.5) / segs) * Math.PI * 2;
      const face = new THREE.Mesh(faceGeo, sideMat);
      face.position.set(Math.sin(theta) * apothem, 0, Math.cos(theta) * apothem);
      face.rotation.y = theta;
      group.add(face);
    }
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
    const isHatTaq = isTaqueadoActiveForSurface(state, 'gaiola_hat');
    const hatGrid = isHatTaq ? getOrCreateTaqueadoGrid(state, 'gaiola_hat') : null;
    const hatCutout = Boolean(isHatTaq && hatGrid?.cutoutEmpty);
    const hatTex = textures?.hatTex ?? createCanvasTextureFromSurface(state, 'gaiola_hat', 512, hatCutout).texture;
    const hatGeo = new THREE.ConeGeometry(hatRadius, hatHeight, segs, 1, false);
    remapPolarCapUvs(hatGeo, hatRadius, false);
    const hatMat = new THREE.MeshBasicMaterial({
      map: hatTex,
      transparent: hatCutout,
      alphaTest: hatCutout ? 0.22 : 0,
      side: THREE.DoubleSide,
    });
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
  const sideTex = isTaqueadoActiveForSurface(state, 'gaiola_side')
    ? undefined
    : createCanvasTextureFromSurface(state, 'gaiola_side', 512).texture;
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
    gaiolaSideTex:
      gaiolaProj && !isTaqueadoActiveForSurface(gaiolaProj.state, 'gaiola_side')
        ? createCanvasTextureFromSurface(gaiolaProj.state, 'gaiola_side', 512).texture
        : undefined,
    gaiolaHatTex: gaiolaProj ? createCanvasTextureFromSurface(gaiolaProj.state, 'gaiola_hat', 512).texture : undefined,
  };
}

function pushSubdividedQuad(
  positions: number[],
  uvs: number[],
  b0: THREE.Vector3,
  b1: THREE.Vector3,
  t0: THREE.Vector3,
  t1: THREE.Vector3,
  u0: number,
  u1: number,
  vBot: number,
  vTop0: number,
  vTop1: number,
  colsSub: number,
  rowsSub: number,
  bottomInset = 0
) {
  const samplePos = (sx: number, ty: number) => {
    const bx = THREE.MathUtils.lerp(b0.x, b1.x, sx);
    const by = THREE.MathUtils.lerp(b0.y, b1.y, sx);
    const bz = THREE.MathUtils.lerp(b0.z, b1.z, sx);
    const tx = THREE.MathUtils.lerp(t0.x, t1.x, sx);
    const tyP = THREE.MathUtils.lerp(t0.y, t1.y, sx);
    const tz = THREE.MathUtils.lerp(t0.z, t1.z, sx);
    return [
      THREE.MathUtils.lerp(bx, tx, ty),
      THREE.MathUtils.lerp(by, tyP, ty),
      THREE.MathUtils.lerp(bz, tz, ty),
    ] as const;
  };
  const sampleUv = (sx: number, ty: number) => {
    const vTop = THREE.MathUtils.lerp(vTop0, vTop1, sx);
    const v = THREE.MathUtils.lerp(vBot, vTop, ty);
    const uLocal = THREE.MathUtils.lerp(u0, u1, sx);
    if (bottomInset > 0) {
      // Mapeia exatamente dentro do trapezio laranja [inset*(1-v) .. 1 - inset*(1-v)]
      // eliminando o triangulo vazio/aberto entre faces adjacentes no 3D!
      const uMin = THREE.MathUtils.lerp(bottomInset, 0, v);
      const uMax = 1 - uMin;
      return [THREE.MathUtils.lerp(uMin, uMax, uLocal), v] as const;
    }
    return [uLocal, v] as const;
  };

  for (let iy = 0; iy < rowsSub; iy += 1) {
    const ty0 = iy / rowsSub;
    const ty1 = (iy + 1) / rowsSub;
    for (let ix = 0; ix < colsSub; ix += 1) {
      const sx0 = ix / colsSub;
      const sx1 = (ix + 1) / colsSub;
      const p00 = samplePos(sx0, ty0);
      const p10 = samplePos(sx1, ty0);
      const p11 = samplePos(sx1, ty1);
      const p01 = samplePos(sx0, ty1);
      const uv00 = sampleUv(sx0, ty0);
      const uv10 = sampleUv(sx1, ty0);
      const uv11 = sampleUv(sx1, ty1);
      const uv01 = sampleUv(sx0, ty1);

      positions.push(p00[0], p00[1], p00[2], p10[0], p10[1], p10[2], p11[0], p11[1], p11[2]);
      uvs.push(uv00[0], uv00[1], uv10[0], uv10[1], uv11[0], uv11[1]);
      positions.push(p00[0], p00[1], p00[2], p11[0], p11[1], p11[2], p01[0], p01[1], p01[2]);
      uvs.push(uv00[0], uv00[1], uv11[0], uv11[1], uv01[0], uv01[1]);
    }
  }
}

function buildPointedCupGeometry(
  topR: number,
  bottomR: number,
  height: number,
  peaks: number,
  tipRatio: number,
  perPeakFullUv = false,
  bottomInset = 0
): { geo: THREE.BufferGeometry; rimPoints: THREE.Vector3[] } {
  const n = Math.max(4, Math.min(24, Math.round(peaks)));
  const segs = n * 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const rimPoints: THREE.Vector3[] = [];
  const yBot = -height * 0.5;
  const clampedTip = Math.max(0.06, Math.min(0.45, tipRatio));

  const ringPoint = (idx: number) => {
    const theta = (idx / segs) * Math.PI * 2;
    const isPeak = idx % 2 === 1;
    const vTop = isPeak ? 1 : 1 - clampedTip;
    const yTop = yBot + height * vTop;
    const rTop = THREE.MathUtils.lerp(bottomR, topR, vTop);
    return {
      u: idx / segs,
      vTop,
      b: new THREE.Vector3(Math.sin(theta) * bottomR, yBot, Math.cos(theta) * bottomR),
      t: new THREE.Vector3(Math.sin(theta) * rTop, yTop, Math.cos(theta) * rTop),
    };
  };

  for (let i = 0; i < segs; i += 1) {
    const p0 = ringPoint(i);
    const p1 = ringPoint(i + 1);
    rimPoints.push(p0.t.clone());
    const segU0 = perPeakFullUv ? (i % 2 === 0 ? 0 : 0.5) : p0.u;
    const segU1 = perPeakFullUv ? (i % 2 === 0 ? 0.5 : 1) : p1.u;
    pushSubdividedQuad(
      positions,
      uvs,
      p0.b,
      p1.b,
      p0.t,
      p1.t,
      segU0,
      segU1,
      0,
      p0.vTop,
      p1.vTop,
      4,
      20,
      perPeakFullUv ? bottomInset : 0
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return { geo, rimPoints };
}

function buildPolygonLoopPoints(radius: number, segs: number, y: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i += 1) {
    const theta = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.sin(theta) * radius, y, Math.cos(theta) * radius));
  }
  return pts;
}

/** Constrói tronco N-lados subdividido em grade fina para zerar distorção trapezoidal de textura. */
function buildSubdividedFrustumGeometry(
  topR: number,
  bottomR: number,
  height: number,
  sides: number,
  perFaceFullUv: boolean,
  bottomInset = 0
): THREE.BufferGeometry {
  const n = Math.max(3, Math.min(24, Math.round(sides)));
  const positions: number[] = [];
  const uvs: number[] = [];
  const yBot = -height * 0.5;
  const yTop = height * 0.5;

  for (let i = 0; i < n; i += 1) {
    const theta0 = (i / n) * Math.PI * 2;
    const theta1 = ((i + 1) / n) * Math.PI * 2;
    const b0 = new THREE.Vector3(Math.sin(theta0) * bottomR, yBot, Math.cos(theta0) * bottomR);
    const b1 = new THREE.Vector3(Math.sin(theta1) * bottomR, yBot, Math.cos(theta1) * bottomR);
    const t0 = new THREE.Vector3(Math.sin(theta0) * topR, yTop, Math.cos(theta0) * topR);
    const t1 = new THREE.Vector3(Math.sin(theta1) * topR, yTop, Math.cos(theta1) * topR);

    // createCanvasTextureFromSurface ja recorta a margem externa (3%), entao a textura util ocupa [0..1]
    const u0 = perFaceFullUv ? 0 : i / n;
    const u1 = perFaceFullUv ? 1 : (i + 1) / n;
    const vBot = 0;
    const vTop = 1;
    pushSubdividedQuad(positions, uvs, b0, b1, t0, t1, u0, u1, vBot, vTop, vTop, 8, 22, perFaceFullUv ? bottomInset : 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Tronco redondo subdividido por repetição com UV trapezoidal (sem abertura/triângulo entre gomos). */
function buildTiledRoundFrustumGeometry(
  topR: number,
  bottomR: number,
  height: number,
  reps: number,
  bottomInset: number
): THREE.BufferGeometry {
  const tileCount = Math.max(1, Math.min(24, Math.round(reps)));
  const colsPerTile = Math.max(6, Math.ceil(48 / tileCount));
  const rowsSub = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const yBot = -height * 0.5;
  const yTop = height * 0.5;

  for (let k = 0; k < tileCount; k += 1) {
    const tStart = (k / tileCount) * Math.PI * 2;
    const tEnd = ((k + 1) / tileCount) * Math.PI * 2;
    for (let ix = 0; ix < colsPerTile; ix += 1) {
      const sx0 = ix / colsPerTile;
      const sx1 = (ix + 1) / colsPerTile;
      const a0 = THREE.MathUtils.lerp(tStart, tEnd, sx0);
      const a1 = THREE.MathUtils.lerp(tStart, tEnd, sx1);
      const b0 = new THREE.Vector3(Math.sin(a0) * bottomR, yBot, Math.cos(a0) * bottomR);
      const b1 = new THREE.Vector3(Math.sin(a1) * bottomR, yBot, Math.cos(a1) * bottomR);
      const t0 = new THREE.Vector3(Math.sin(a0) * topR, yTop, Math.cos(a0) * topR);
      const t1 = new THREE.Vector3(Math.sin(a1) * topR, yTop, Math.cos(a1) * topR);
      pushSubdividedQuad(positions, uvs, b0, b1, t0, t1, sx0, sx1, 0, 1, 1, 1, rowsSub, bottomInset);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Tronco poligonal N-lados com qualquer numero de repetições e UV trapezoidal exato (sem costura errada). */
function buildTiledPolygonFrustumGeometry(
  topR: number,
  bottomR: number,
  height: number,
  sides: number,
  reps: number,
  bottomInset: number
): THREE.BufferGeometry {
  const n = Math.max(3, Math.min(24, Math.round(sides)));
  const rCount = Math.max(1, Math.min(24, Math.round(reps)));
  if (rCount === n) {
    return buildSubdividedFrustumGeometry(topR, bottomR, height, n, true, bottomInset);
  }
  const polyPt = (t: number, rad: number, y: number) => {
    const pos = (((t % 1) + 1) % 1) * n;
    const idx = Math.floor(pos) % n;
    const frac = pos - Math.floor(pos);
    const a0 = (idx / n) * Math.PI * 2;
    const a1 = (((idx + 1) % n) / n) * Math.PI * 2;
    return new THREE.Vector3(
      THREE.MathUtils.lerp(Math.sin(a0) * rad, Math.sin(a1) * rad, frac),
      y,
      THREE.MathUtils.lerp(Math.cos(a0) * rad, Math.cos(a1) * rad, frac)
    );
  };
  const breakSet = new Set<number>([0, 1]);
  for (let i = 1; i < n; i += 1) breakSet.add(Number((i / n).toFixed(6)));
  for (let k = 1; k < rCount; k += 1) breakSet.add(Number((k / rCount).toFixed(6)));
  const breaks = Array.from(breakSet).sort((a, b) => a - b);

  const positions: number[] = [];
  const uvs: number[] = [];
  const yBot = -height * 0.5;
  const yTop = height * 0.5;
  for (let i = 0; i < breaks.length - 1; i += 1) {
    const t0 = breaks[i];
    const t1 = breaks[i + 1];
    if (t1 - t0 < 1e-5) continue;
    const tileIdx = Math.floor(((t0 + t1) * 0.5) * rCount);
    const u0 = Math.max(0, Math.min(1, t0 * rCount - tileIdx));
    const u1 = Math.max(0, Math.min(1, t1 * rCount - tileIdx));
    const b0 = polyPt(t0, bottomR, yBot);
    const b1 = polyPt(t1, bottomR, yBot);
    const top0 = polyPt(t0, topR, yTop);
    const top1 = polyPt(t1, topR, yTop);
    pushSubdividedQuad(positions, uvs, b0, b1, top0, top1, u0, u1, 0, 1, 1, 4, 20, bottomInset);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildAlignedPolygonDiskGeometry(radius: number, segs: number): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let i = 0; i < segs; i += 1) {
    const t0 = (i / segs) * Math.PI * 2;
    const t1 = ((i + 1) / segs) * Math.PI * 2;
    positions.push(
      0, 0, 0,
      Math.sin(t0) * radius, 0, Math.cos(t0) * radius,
      Math.sin(t1) * radius, 0, Math.cos(t1) * radius
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Constroi o conjunto 3D completo de Biscoito de Golfier + Cesto de Golfier (formato de copo embaixo),
 * aplicando os desenhos e preenchimentos da faixa lateral do Biscoito e da parede do Cesto.
 * Suporta modos 'full' | 'biscoito_only' | 'cesto_only', formatos redondos, poligonais e pontas agudas.
 */
export function buildBiscoitoAndCesto3DGroup(params: {
  tipWorldY: number;
  mouthRadius: number;
  diameterCm: number;
  heightCm: number;
  cmToWorld?: number;
  designState?: GaiolaPratoState | null;
  lineColor?: number;
  mode?: 'full' | 'biscoito_only' | 'cesto_only';
  attachToMouth?: boolean;
  defaultCestoConfig?: Partial<NonNullable<GaiolaPratoState['biscoitoConfig']>>;
}): THREE.Group {
  const {
    tipWorldY,
    mouthRadius,
    diameterCm,
    heightCm,
    cmToWorld,
    designState,
    lineColor = 0xcbd5e1,
    mode,
    attachToMouth = false,
    defaultCestoConfig,
  } = params;
  const group = new THREE.Group();
  const cestoCfg: NonNullable<GaiolaPratoState['biscoitoConfig']> = {
    diametroBocaCm: 25.5,
    diametroBiscoitoCm: 60,
    alturaBiscoitoCm: 15,
    biscoitoRepeats: 8,
    biscoitoBaseColor: '#1e293b',
    biscoitoTopBaseColor: '#1e293b',
    biscoitoVisible: true,
    biscoitoShape: 'round',
    biscoitoSides: 8,
    cestoEnabled: true,
    cestoShape: 'round',
    cestoSides: 8,
    cestoPontaCm: 8,
    cestoTopDiametroCm: 42,
    cestoBottomDiametroCm: 28,
    cestoAlturaCm: 38,
    cestoGapCm: 22,
    cestoRepeats: 8,
    cestoBaseColor: '#1e3a8a',
    cestoStrokes: [],
    cestoFills: [],
    ...(designState?.biscoitoConfig ?? {}),
    ...(defaultCestoConfig ?? {}),
  };

  const showBiscoito =
    mode === 'cesto_only' ? false : mode === 'biscoito_only' ? true : cestoCfg.biscoitoVisible !== false;
  const showCesto =
    mode === 'biscoito_only'
      ? false
      : mode === 'cesto_only'
        ? true
        : Boolean(cestoCfg.cestoEnabled);

  const biscoitoRadius = cmToWorld
    ? Math.max(mouthRadius * 1.15, (diameterCm / 2) * cmToWorld)
    : Math.max(mouthRadius * 1.4, (diameterCm / 2) * 0.05);
  const holeRadius = Math.min(biscoitoRadius * 0.92, Math.max(0.02, mouthRadius));
  const biscoitoHeight = cmToWorld ? Math.max(0.04, heightCm * cmToWorld) : Math.max(0.18, heightCm * 0.02);
  const scaleFactor = cmToWorld ?? biscoitoRadius / Math.max(1, diameterCm / 2);

  if (showBiscoito) {
    const biscoitoPolarSides = designState ? getEffectivePolarSides(designState, 'prato') : 64;
    const biscoitoSegs = biscoitoPolarSides >= 24 ? 64 : Math.max(4, Math.min(24, biscoitoPolarSides));

    const isSideTaqueado = Boolean(designState && isTaqueadoActiveForSurface(designState.biscoitoConfig, 'gaiola_side'));
    const isTopTaqueado = Boolean(designState && isTaqueadoActiveForSurface(designState.biscoitoConfig, 'prato'));
    const bandBounds = getBiscoitoLateralBandBounds(designState);

    const hasCustomBiscoitoDraw = Boolean(
      designState &&
        (isSideTaqueado ||
          bandBounds.is3DCutout ||
          Boolean(designState.surfaceOverlays?.gaiola_side?.sourceUrl?.trim()) ||
          designState.sideStrokes.length > 0 ||
          designState.sideFills.length > 0 ||
          (designState.biscoitoConfig && designState.biscoitoConfig.biscoitoBaseColor !== '#1e293b'))
    );

    const hasCustomTopDraw = Boolean(
      designState &&
        (isTopTaqueado ||
          Boolean(designState.surfaceOverlays?.prato?.sourceUrl?.trim()) ||
          designState.pratoStrokes.length > 0 ||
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
      const topCutout = Boolean(isTopTaqueado && designState.biscoitoConfig?.topTaqueado?.cutoutEmpty);
      const topTex = createCanvasTextureFromSurface(designState, 'prato', 512, topCutout).texture;
      capMat = new THREE.MeshBasicMaterial({
        map: topTex,
        transparent: topCutout,
        alphaTest: topCutout ? 0.25 : 0,
        side: THREE.DoubleSide,
      });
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
      const sideCutout = Boolean(
        bandBounds.is3DCutout || (isSideTaqueado && designState.biscoitoConfig?.sideTaqueado?.cutoutEmpty)
      );
      const texSize = bandBounds.is3DCutout ? 768 : 512;
      const tex = createCanvasTextureFromSurface(designState, 'gaiola_side', texSize, sideCutout).texture;
      const repeats = isSideTaqueado ? 1 : Math.max(1, Math.min(24, designState.biscoitoConfig?.biscoitoRepeats ?? 8));
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(repeats, 1);
      sideMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: sideCutout,
        alphaTest: sideCutout ? 0.18 : 0,
        side: THREE.DoubleSide,
      });
    } else {
      sideMat = new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        roughness: 0.3,
        metalness: 0.2,
        side: THREE.DoubleSide,
      });
    }

    // 1. Fundo Inferior do Biscoito (mantem vertices alinhados 1:1 com a parede poligonal, sem girar 180° em X)
    const fundoGeo = new THREE.CircleGeometry(biscoitoRadius, biscoitoSegs);
    fundoGeo.rotateX(-Math.PI / 2);
    fundoGeo.rotateY(-Math.PI / 2);
    remapPolarCapUvs(fundoGeo, biscoitoRadius, true);
    const fundoMesh = new THREE.Mesh(fundoGeo, capMat);
    fundoMesh.position.y = -biscoitoHeight / 2;
    group.add(fundoMesh);

    // 2. Tampo Superior do Biscoito (com furo da boca e UVs alinhados 1:1 com o editor polar 2D)
    const tampoGeo = new THREE.RingGeometry(holeRadius, biscoitoRadius, biscoitoSegs, 1);
    tampoGeo.rotateX(-Math.PI / 2);
    tampoGeo.rotateY(-Math.PI / 2);
    remapPolarCapUvs(tampoGeo, biscoitoRadius, true);
    const tampoMesh = new THREE.Mesh(tampoGeo, capMat);
    tampoMesh.position.y = biscoitoHeight / 2;
    group.add(tampoMesh);

    // 3. Faixa Lateral do Biscoito (com suporte a modelos 3D recortados e faces alinhadas no poligonal)
    const expandedHeight = biscoitoHeight * bandBounds.meshHeightMultiplier;
    const sideGeo =
      biscoitoSegs < 24
        ? buildSubdividedFrustumGeometry(biscoitoRadius, biscoitoRadius, expandedHeight, biscoitoSegs, false)
        : new THREE.CylinderGeometry(biscoitoRadius, biscoitoRadius, expandedHeight, Math.max(48, biscoitoSegs), 1, true);
    const paredeMesh = new THREE.Mesh(sideGeo, sideMat);
    paredeMesh.position.y = biscoitoHeight * bandBounds.meshCenterOffsetMult;
    group.add(paredeMesh);

    // Borda destacada da boca
    if (biscoitoSegs >= 24) {
      const ringMesh = new THREE.Mesh(
        new THREE.TorusGeometry(holeRadius, Math.max(0.008, biscoitoHeight * 0.06), 14, 64),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      ringMesh.rotation.x = Math.PI / 2;
      ringMesh.position.y = biscoitoHeight / 2 + 0.004;
      group.add(ringMesh);
    } else {
      group.add(
        new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(buildPolygonLoopPoints(holeRadius, biscoitoSegs, biscoitoHeight / 2 + 0.005)),
          new THREE.LineBasicMaterial({ color: 0xfacc15 })
        )
      );
      group.add(
        new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(buildPolygonLoopPoints(biscoitoRadius, biscoitoSegs, biscoitoHeight / 2 + 0.005)),
          new THREE.LineBasicMaterial({ color: lineColor })
        )
      );
    }
  }

  // 4. Cesto de Golfier (embaixo do biscoito ou pendurado direto na boca do balao, formato redondo, poligonal ou pontas agudas!)
  if (showCesto) {
    const topR = Math.max(0.03, (Math.max(8, cestoCfg.cestoTopDiametroCm) / 2) * scaleFactor);
    const bottomR = Math.max(0.02, (Math.max(6, cestoCfg.cestoBottomDiametroCm) / 2) * scaleFactor);
    const cestoH = Math.max(0.06, Math.max(8, cestoCfg.cestoAlturaCm) * scaleFactor);
    const cestoGap = showBiscoito || attachToMouth ? Math.max(0.04, Math.max(4, cestoCfg.cestoGapCm) * scaleFactor) : 0;
    const cestoCenterY = showBiscoito
      ? -biscoitoHeight / 2 - cestoGap - cestoH / 2
      : attachToMouth
        ? -cestoGap - cestoH / 2
        : 0;

    const cestoShape = cestoCfg.cestoShape ?? 'round';
    const isCestoTaqueado = Boolean(designState && isTaqueadoActiveForSurface(cestoCfg, 'cesto_cup'));
    const cestoTaqueadoGrid = designState && isCestoTaqueado ? getOrCreateTaqueadoGrid(designState, 'cesto_cup') : null;
    const cestoCutout = Boolean(
      cestoShape === 'custom' || (isCestoTaqueado && cestoTaqueadoGrid?.cutoutEmpty)
    );
    const cestoPolySegs = Math.max(
      3,
      Math.min(
        24,
        Math.round(
          isCestoTaqueado
            ? (cestoTaqueadoGrid?.repeats ?? cestoCfg.cestoRepeats ?? 8)
            : cestoShape === 'custom'
              ? (cestoCfg.cestoRepeats || cestoCfg.cestoSides || 8)
              : (cestoCfg.cestoSides ?? cestoCfg.cestoRepeats ?? 8)
        )
      )
    );
    const cestoSegs = cestoShape === 'round' ? (isCestoTaqueado ? Math.max(16, cestoPolySegs * 4) : 48) : cestoPolySegs;
    const hasCustomArt =
      isCestoTaqueado ||
      Boolean(designState?.surfaceOverlays?.cesto_cup?.sourceUrl?.trim()) ||
      (cestoCfg.cestoStrokes?.length ?? 0) > 0 ||
      (cestoCfg.cestoFills?.length ?? 0) > 0;

    let attachTopFrac = 1.0;
    // Recuo horizontal do trapezio na base (para alinhar 1:1 com as linhas laranjas do editor 2D e fechar faces sem triângulo aberto!)
    const cestoBottomInset = isCestoTaqueado ? 0 : getCestoTrapezoidBottomInset(cestoCfg);

    if (cestoShape === 'custom') {
      if (hasCustomArt && !isCestoTaqueado) {
        const cestoTex = createCanvasTextureFromSurface(designState!, 'cesto_cup', 512, true).texture;
        cestoTex.wrapS = THREE.ClampToEdgeWrapping;
        cestoTex.wrapT = THREE.ClampToEdgeWrapping;
        const cutoutMat = new THREE.MeshBasicMaterial({
          map: cestoTex,
          transparent: true,
          alphaTest: 0.22,
          side: THREE.DoubleSide,
        });
        const customMesh = new THREE.Mesh(
          buildSubdividedFrustumGeometry(topR, bottomR, cestoH, cestoPolySegs, true, cestoBottomInset),
          cutoutMat
        );
        customMesh.position.y = cestoCenterY;
        group.add(customMesh);
        attachTopFrac = getCestoCustomTopRatio(designState!);
      } else if (isCestoTaqueado) {
        const cestoTex = createCanvasTextureFromSurface(designState!, 'cesto_cup', 512, true).texture;
        cestoTex.wrapS = THREE.RepeatWrapping;
        cestoTex.wrapT = THREE.ClampToEdgeWrapping;
        cestoTex.repeat.set(1, 1);
        const cupMat = new THREE.MeshBasicMaterial({
          map: cestoTex,
          transparent: true,
          alphaTest: 0.22,
          side: THREE.DoubleSide,
        });
        const customMesh = new THREE.Mesh(
          buildSubdividedFrustumGeometry(topR, bottomR, cestoH, cestoPolySegs, false),
          cupMat
        );
        customMesh.position.y = cestoCenterY;
        group.add(customMesh);
      } else {
        // Enquanto nao houver desenho, exibe apenas a armacao guia N-lados
        const guideEdges = new THREE.EdgesGeometry(new THREE.CylinderGeometry(topR, bottomR, cestoH, cestoPolySegs, 1, false));
        const guideWire = new THREE.LineSegments(
          guideEdges,
          new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 })
        );
        guideWire.position.y = cestoCenterY;
        group.add(guideWire);
      }
    } else if (cestoShape === 'pointed' && designState) {
      const cestoTex = createCanvasTextureFromSurface(designState!, 'cesto_cup', 512, cestoCutout).texture;
      const usePerPeakTrapezoid = !isCestoTaqueado;
      cestoTex.wrapS = usePerPeakTrapezoid ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      cestoTex.wrapT = THREE.ClampToEdgeWrapping;
      cestoTex.repeat.set(1, 1);

      const cupMat = new THREE.MeshBasicMaterial({
        map: cestoTex,
        transparent: cestoCutout,
        alphaTest: cestoCutout ? 0.22 : 0,
        side: THREE.DoubleSide,
      });
      const tipRatio = getCestoPointTipRatio(cestoCfg);
      const { geo: cupGeo, rimPoints } = buildPointedCupGeometry(
        topR,
        bottomR,
        cestoH,
        cestoPolySegs,
        tipRatio,
        usePerPeakTrapezoid,
        cestoBottomInset
      );
      const cupMesh = new THREE.Mesh(cupGeo, cupMat);
      cupMesh.position.y = cestoCenterY;
      group.add(cupMesh);

      const rimLoop = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(rimPoints),
        new THREE.LineBasicMaterial({ color: designState?.vectorOnly ? 0x0f172a : 0xfacc15 })
      );
      rimLoop.position.y = cestoCenterY;
      group.add(rimLoop);
    } else {
      let cupMat: THREE.Material;
      const cestoReps = isCestoTaqueado ? 1 : Math.max(1, Math.min(24, cestoCfg.cestoRepeats ?? 8));
      const useTrapezoidTiles = Boolean(designState && !isCestoTaqueado);
      if (designState) {
        const cestoTex = createCanvasTextureFromSurface(designState, 'cesto_cup', 512, cestoCutout).texture;
        cestoTex.wrapS = useTrapezoidTiles ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
        cestoTex.wrapT = THREE.ClampToEdgeWrapping;
        cestoTex.repeat.set(useTrapezoidTiles ? 1 : cestoReps, 1);

        cupMat = new THREE.MeshBasicMaterial({
          map: cestoTex,
          transparent: cestoCutout,
          alphaTest: cestoCutout ? 0.22 : 0,
          side: THREE.DoubleSide,
        });
      } else {
        cupMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(cestoCfg.cestoBaseColor || '#1e3a8a').getHex(),
          roughness: 0.45,
          metalness: 0.15,
          side: THREE.DoubleSide,
        });
      }
      const cupGeo =
        cestoShape === 'polygon'
          ? useTrapezoidTiles
            ? buildTiledPolygonFrustumGeometry(topR, bottomR, cestoH, cestoSegs, cestoReps, cestoBottomInset)
            : buildSubdividedFrustumGeometry(topR, bottomR, cestoH, cestoSegs, false)
          : useTrapezoidTiles
            ? buildTiledRoundFrustumGeometry(topR, bottomR, cestoH, cestoReps, cestoBottomInset)
            : new THREE.CylinderGeometry(topR, bottomR, cestoH, Math.max(48, cestoSegs), 24, true);
      const cupMesh = new THREE.Mesh(cupGeo, cupMat);
      cupMesh.position.y = cestoCenterY;
      group.add(cupMesh);

      if (cestoShape === 'round' && !cestoCutout) {
        const cupRim = new THREE.Mesh(
          new THREE.TorusGeometry(topR, Math.max(0.005, cestoH * 0.02), 10, 48),
          new THREE.MeshBasicMaterial({ color: designState?.vectorOnly ? 0x0f172a : 0xfacc15 })
        );
        cupRim.rotation.x = Math.PI / 2;
        cupRim.position.y = cestoCenterY + cestoH / 2;
        group.add(cupRim);
      } else if (cestoShape === 'polygon' && !cestoCutout) {
        group.add(
          new THREE.LineLoop(
            new THREE.BufferGeometry().setFromPoints(buildPolygonLoopPoints(topR, cestoSegs, cestoCenterY + cestoH / 2)),
            new THREE.LineBasicMaterial({ color: designState?.vectorOnly ? 0x0f172a : 0xfacc15 })
          )
        );
      }
    }

    if (!cestoCutout) {
      const cestoFloorMat = new THREE.MeshStandardMaterial({
        color: designState?.vectorOnly ? 0xf8fafc : new THREE.Color(cestoCfg.cestoBaseColor || '#0f172a').getHex(),
        roughness: 0.5,
        side: THREE.DoubleSide,
      });
      const floorGeo =
        cestoShape === 'round'
          ? (() => {
              const g = new THREE.CircleGeometry(bottomR, cestoSegs);
              g.rotateX(Math.PI / 2);
              return g;
            })()
          : buildAlignedPolygonDiskGeometry(bottomR, cestoSegs);
      const floorDisk = new THREE.Mesh(floorGeo, cestoFloorMat);
      floorDisk.position.y = cestoCenterY - cestoH / 2;
      group.add(floorDisk);
    }

    const attachY = cestoCenterY - cestoH / 2 + attachTopFrac * cestoH;
    const attachR = THREE.MathUtils.lerp(bottomR, topR, attachTopFrac);

    if (showBiscoito) {
      const cordCount = cestoShape === 'round' ? 8 : Math.min(12, cestoPolySegs);
      const cordMat = new THREE.LineBasicMaterial({ color: lineColor });
      for (let k = 0; k < cordCount; k += 1) {
        const theta =
          cestoShape === 'pointed'
            ? ((k * 2 + 1) / (cordCount * 2)) * Math.PI * 2
            : cestoShape === 'custom'
              ? ((k + 0.5) / cordCount) * Math.PI * 2
              : (k / cordCount) * Math.PI * 2;
        const tx = Math.sin(theta) * Math.min(biscoitoRadius * 0.92, attachR);
        const tz = Math.cos(theta) * Math.min(biscoitoRadius * 0.92, attachR);
        const cx = Math.sin(theta) * attachR;
        const cz = Math.cos(theta) * attachR;
        group.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(tx, -biscoitoHeight / 2, tz),
              new THREE.Vector3(cx, attachY, cz),
            ]),
            cordMat
          )
        );
      }
    } else if (attachToMouth) {
      const suspCount = cestoShape === 'round' ? 8 : Math.min(12, cestoPolySegs);
      const cordMat = new THREE.LineBasicMaterial({ color: lineColor, transparent: true, opacity: 0.72 });
      for (let k = 0; k < suspCount; k += 1) {
        const theta =
          cestoShape === 'pointed'
            ? ((k * 2 + 1) / (suspCount * 2)) * Math.PI * 2
            : cestoShape === 'custom'
              ? ((k + 0.5) / suspCount) * Math.PI * 2
              : (k / suspCount) * Math.PI * 2;
        const cx = Math.sin(theta) * attachR;
        const cz = Math.cos(theta) * attachR;
        const mx = Math.sin(theta) * mouthRadius;
        const mz = Math.cos(theta) * mouthRadius;
        group.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(mx, 0, mz),
              new THREE.Vector3(cx, attachY, cz),
            ]),
            cordMat
          )
        );
      }
    } else {
      const suspCount = cestoShape === 'round' ? 6 : Math.min(12, cestoPolySegs);
      const cordMat = new THREE.LineBasicMaterial({ color: lineColor, transparent: true, opacity: 0.45 });
      const topHookY = cestoCenterY + cestoH * 0.92;
      for (let k = 0; k < suspCount; k += 1) {
        const theta =
          cestoShape === 'pointed'
            ? ((k * 2 + 1) / (suspCount * 2)) * Math.PI * 2
            : cestoShape === 'custom'
              ? ((k + 0.5) / suspCount) * Math.PI * 2
              : (k / suspCount) * Math.PI * 2;
        const cx = Math.sin(theta) * attachR;
        const cz = Math.cos(theta) * attachR;
        group.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(cx, attachY, cz),
              new THREE.Vector3(0, topHookY, 0),
            ]),
            cordMat
          )
        );
      }
    }
  }

  group.position.set(0, showBiscoito ? tipWorldY - biscoitoHeight / 2 : attachToMouth ? tipWorldY : 0, 0);
  return group;
}

/** Cria a cena 3D autocontida e centralizada para a previa ao vivo na aba Biscoito de Golfier. */
export function buildBiscoitoPreviewShowcaseGroup(
  designState: GaiolaPratoState,
  mode: 'full' | 'biscoito_only' | 'cesto_only',
  lineColor: number
): THREE.Group {
  const cfg = designState.biscoitoConfig;
  const discCm = Math.max(20, cfg?.diametroBiscoitoCm ?? 60);
  const bocaCm = Math.max(5, Math.min(discCm * 0.85, cfg?.diametroBocaCm ?? 25.5));
  const altCm = Math.max(4, cfg?.alturaBiscoitoCm ?? 15);
  const maxDimCm = Math.max(discCm, cfg?.cestoTopDiametroCm ?? 42, cfg?.cestoAlturaCm ?? 38);
  const cmToWorld = 2.0 / Math.max(35, maxDimCm);

  const root = buildBiscoitoAndCesto3DGroup({
    tipWorldY: 0,
    mouthRadius: (bocaCm / 2) * cmToWorld,
    diameterCm: discCm,
    heightCm: altCm,
    cmToWorld,
    designState,
    lineColor,
    mode,
  });

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (!box.isEmpty()) {
    const center = box.getCenter(new THREE.Vector3());
    root.position.sub(center);
  }
  return root;
}

/**
 * Constroi uma geometria de fita/cordao 3D ao longo de uma curva no plano radial (cos, 0, sin),
 * com largura tangencial (ribbon) e espessura radial suaves (vira cordao fino quando estreita e
 * fita larga realista quando a espessura aumenta).
 */
function buildRibbonAlongRadialCurve(
  curve: THREE.Curve<THREE.Vector3>,
  cos: number,
  sin: number,
  halfWidth: number,
  halfThickness: number,
  segments = 36
): THREE.BufferGeometry {
  const ringSides = 6;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  // Vetor tangencial horizontal (largura da fita) perpendicular ao plano radial da curva
  const binormal = new THREE.Vector3(-sin, 0, cos);
  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const vNorm = new THREE.Vector3();

  for (let s = 0; s <= segments; s += 1) {
    const t = s / segments;
    curve.getPoint(t, pt);
    curve.getTangent(t, tangent).normalize();
    normal.crossVectors(binormal, tangent);
    if (normal.lengthSq() < 1e-6) {
      normal.set(cos, 0, sin);
    } else {
      normal.normalize();
    }

    for (let k = 0; k < ringSides; k += 1) {
      const phi = (k / ringSides) * Math.PI * 2;
      const cPhi = Math.cos(phi);
      const sPhi = Math.sin(phi);
      const vx = pt.x + binormal.x * (cPhi * halfWidth) + normal.x * (sPhi * halfThickness);
      const vy = pt.y + binormal.y * (cPhi * halfWidth) + normal.y * (sPhi * halfThickness);
      const vz = pt.z + binormal.z * (cPhi * halfWidth) + normal.z * (sPhi * halfThickness);
      positions.push(vx, vy, vz);

      vNorm
        .set(
          binormal.x * (cPhi / Math.max(1e-5, halfWidth)) + normal.x * (sPhi / Math.max(1e-5, halfThickness)),
          binormal.y * (cPhi / Math.max(1e-5, halfWidth)) + normal.y * (sPhi / Math.max(1e-5, halfThickness)),
          binormal.z * (cPhi / Math.max(1e-5, halfWidth)) + normal.z * (sPhi / Math.max(1e-5, halfThickness))
        )
        .normalize();
      normals.push(vNorm.x, vNorm.y, vNorm.z);
    }
  }

  for (let s = 0; s < segments; s += 1) {
    const rowA = s * ringSides;
    const rowB = (s + 1) * ringSides;
    for (let k = 0; k < ringSides; k += 1) {
      const kNext = (k + 1) % ringSides;
      const a = rowA + k;
      const b = rowA + kNext;
      const c = rowB + kNext;
      const d = rowB + k;
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Constroi as linhas/fitas caidas do bojo do balao:
 * - mode === 'attached': descem do bojo, fazem curva em U e prendem na borda do biscoito ou direto na boca.
 * - mode === 'loose': caem soltas para baixo ao redor do bojo (fitas/rabiolas soltas).
 */
export function buildBojoToBiscoitoCordsGroup(params: {
  bojoY: number;
  bojoRadius: number;
  biscoitoTopY: number;
  biscoitoBottomY: number;
  biscoitoRadius: number;
  dropBelowBiscoitoWorld: number;
  cordCount: number;
  cordColor: string | number;
  cmToWorld: number;
  attachToMouthOnly?: boolean;
  cordStyle?: 'attached' | 'loose';
  cordWidthCm?: number;
}): THREE.Group {
  const {
    bojoY,
    bojoRadius,
    biscoitoTopY,
    biscoitoBottomY,
    biscoitoRadius,
    dropBelowBiscoitoWorld,
    cordCount,
    cordColor,
    cmToWorld,
    attachToMouthOnly = false,
    cordStyle = 'attached',
    cordWidthCm = 2,
  } = params;

  const group = new THREE.Group();
  const count = Math.max(4, Math.min(60, Math.round(cordCount || 16)));
  const drop = Math.max(0, dropBelowBiscoitoWorld);
  const targetRadius = Math.max(0.015, biscoitoRadius);
  const outerR = Math.max(bojoRadius, targetRadius * 1.15);
  const attachY = attachToMouthOnly
    ? biscoitoTopY
    : biscoitoBottomY + (biscoitoTopY - biscoitoBottomY) * 0.25;
  const nadirY = biscoitoBottomY - Math.max(cordStyle === 'loose' ? 0 : 0.05, drop);

  // Largura da fita em unidades 3D: fino vira cordao cilindrico; largo vira fita achatada realista
  const clampedWidthCm = Math.max(0.4, Math.min(40, Number(cordWidthCm) || 2));
  const halfWidth = Math.max(0.0035, Math.min(0.18, (clampedWidthCm * 0.5) * cmToWorld));
  const thinCap = Math.max(0.0035, cmToWorld * 0.75);
  const halfThickness =
    halfWidth <= thinCap
      ? halfWidth
      : Math.min(halfWidth, thinCap + (halfWidth - thinCap) * 0.16);

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(cordColor || '#d97706'),
    roughness: 0.42,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < count; i += 1) {
    const theta = (i / count) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    if (cordStyle === 'loose') {
      // Fitas soltas caindo verticalmente do bojo com leve caimento natural
      const bottomY = Math.min(bojoY - 0.08, nadirY);
      const span = bojoY - bottomY;
      const swayPhase = (i % 2 === 0 ? 1 : -1) * Math.min(0.025, span * 0.014);
      const p0 = new THREE.Vector3(cos * bojoRadius * 0.998, bojoY, sin * bojoRadius * 0.998);
      const p1 = new THREE.Vector3(cos * (outerR * 1.006), bojoY - span * 0.32, sin * (outerR * 1.006));
      const p2 = new THREE.Vector3(
        cos * (outerR * 1.012 + swayPhase * 0.5),
        bojoY - span * 0.68,
        sin * (outerR * 1.012 + swayPhase * 0.5)
      );
      const p3 = new THREE.Vector3(
        cos * (outerR * 1.018 - swayPhase),
        bottomY,
        sin * (outerR * 1.018 - swayPhase)
      );

      const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3], false, 'centripetal', 0.5);
      const geo = buildRibbonAlongRadialCurve(curve, cos, sin, halfWidth, halfThickness, 28);
      group.add(new THREE.Mesh(geo, mat));
      continue;
    }

    const effDrop = Math.max(0.05, drop);
    // 1. Saida exatamente na circunferencia maxima do bojo
    const p0 = new THREE.Vector3(cos * bojoRadius * 0.995, bojoY, sin * bojoRadius * 0.995);
    // 2. Queda quase vertical acompanhando o contorno externo do bojo
    const p1 = new THREE.Vector3(
      cos * outerR * 1.005,
      THREE.MathUtils.lerp(bojoY, biscoitoBottomY, 0.58),
      sin * outerR * 1.005
    );
    // 3. Aproximacao antes de fazer a curva inferior em U
    const shoulderR = THREE.MathUtils.lerp(targetRadius * 1.08, outerR, 0.72);
    const p2 = new THREE.Vector3(cos * shoulderR, biscoitoBottomY - effDrop * 0.42, sin * shoulderR);
    // 4. Fundo da barriga em U (abaixo da boca/biscoito)
    const uMidR = THREE.MathUtils.lerp(targetRadius, outerR, 0.42);
    const p3 = new THREE.Vector3(cos * uMidR, biscoitoBottomY - effDrop, sin * uMidR);
    // 5. Subida suave de volta para a boca do balao (ou borda do biscoito)
    const riseRadiusFactor = attachToMouthOnly ? 1.22 : 1.04;
    const p4 = new THREE.Vector3(
      cos * targetRadius * riseRadiusFactor,
      biscoitoBottomY - effDrop * (attachToMouthOnly ? 0.34 : 0.28),
      sin * targetRadius * riseRadiusFactor
    );
    const attachRadiusFactor = attachToMouthOnly ? 0.98 : 0.96;
    const p5 = new THREE.Vector3(cos * targetRadius * attachRadiusFactor, attachY, sin * targetRadius * attachRadiusFactor);

    const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3, p4, p5], false, 'centripetal', 0.45);
    const geo = buildRibbonAlongRadialCurve(curve, cos, sin, halfWidth, halfThickness, 36);
    group.add(new THREE.Mesh(geo, mat));
  }

  return group;
}
