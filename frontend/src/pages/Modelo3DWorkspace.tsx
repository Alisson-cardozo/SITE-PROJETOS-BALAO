import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { AlertTriangle, Box, Building2, ChevronLeft, Cloud, Cookie, Download, Eye, EyeOff, Film, Flag, Hexagon, ImagePlus, Lightbulb, Loader2, Moon, PaintBucket, RotateCcw, Sparkles, Sun, Triangle, X } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BalloonThumbSvg } from '../components/BalloonThumbSvg';
import { LekWarpEditor, type WarpGrid } from '../components/LekWarpEditor';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hexToRgb } from '../lib/colorMath';
import type { GaiolaPratoProject, LanternaProject } from '../types';
import {
  buildBiscoitoAndCesto3DGroup,
  buildBojoToBiscoitoCordsGroup,
  buildGaiolaMesh3D,
  buildPratoMesh3D,
  buildSavedProjectTextures,
  disposeThreeObjectTree,
} from '../lib/gaiolaPrato3D';
import {
  preloadStateSurfaceOverlays,
  subscribeSurfaceOverlayUpdates,
} from '../lib/surfaceUrlOverlay';
import './Modelo3DWorkspace.css';

interface MoldData {
  name?: string;
  perimeter: number[];
  heightAcum: number[];
}

interface MoldModel {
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

function categorize(key: string): string {
  for (const [name, re] of CATEGORY_RULES) {
    if (re.test(key)) return name;
  }
  return 'Otros';
}

/** Quantas cordinhas desenhar no leque (converge na ponta do balao, abre na
 * borda de cima do banner) — mais que 2 fica com cara de "cordao de festa"
 * de verdade, igual a referencia. */
const BANNER_STRING_COUNT: number = 7;

/**
 * Banner retangular (bandeira/painel/letreiro) pendurado bem embaixo, no
 * meio, na ponta de baixo do balao — o cliente so importa uma imagem
 * qualquer do celular/PC (igual "Subir imagem" no balao), sem projeto salvo
 * nenhum envolvido. Sempre centralizado (nunca deslocado pro lado) pra bater
 * com a foto de referencia.
 */
function buildHangingBannerGroup(texture: THREE.Texture, tipWorldY: number, totalHeight: number, lineColor: number): THREE.Group {
  const image = texture.image as { width?: number; height?: number } | undefined;
  const aspect = image?.width && image.height ? image.width / image.height : 1;
  const width = totalHeight * 0.6;
  const height = width / Math.max(0.2, aspect);
  // corda mais comprida -> bandeira/painel/letreiro mais afastado do balao
  const stringLength = totalHeight * 0.9;
  const topY = -stringLength;

  const group = new THREE.Group();

  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide })
  );
  plane.position.y = topY - height / 2;
  group.add(plane);

  const tip = new THREE.Vector3(0, 0, 0);
  const lineMaterial = new THREE.LineBasicMaterial({ color: lineColor });
  for (let i = 0; i < BANNER_STRING_COUNT; i += 1) {
    const t = BANNER_STRING_COUNT === 1 ? 0.5 : i / (BANNER_STRING_COUNT - 1);
    const corner = new THREE.Vector3(-width / 2 + t * width, topY, 0);
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([tip, corner]), lineMaterial));
  }

  group.position.set(0, tipWorldY, 0);
  return group;
}

/** Cor da cordinha que sempre aparece, seja fundo claro ou escuro (a
 * referencia usa preto num fundo branco -- aqui o fundo e configuravel). */
function contrastingLineColor(bgHex: string): number {
  const { r, g, b } = hexToRgb(bgHex);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 140 ? 0x1a1a1a : 0xe5e5e5;
}

function disposeHangingBannerGroup(group: THREE.Group) {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (obj.material instanceof THREE.MeshBasicMaterial) {
        obj.material.map?.dispose();
      }
      if (obj.material instanceof THREE.Material) {
        obj.material.dispose();
      }
    } else if (obj instanceof THREE.Line) {
      obj.geometry.dispose();
      if (obj.material instanceof THREE.Material) {
        obj.material.dispose();
      }
    }
  });
}

export const FOGOS_MAX_GAIOLAS = 6;
export const FOGOS_MAX_PRATOS = 60;

// Todos os pratos na MESMA cor (dourado). Antes cada prato pegava uma cor
// diferente de uma paleta; agora é uma cor só.
const PRATO_COLOR = 0xd4af37;

/**
 * Monta a ordem da corrente: 1a gaiola sempre no topo (encaixe com as
 * cordinhas), as gaiolas restantes espalhadas em intervalos IGUAIS dentro da
 * fileira de pratos — igual a referencia real, onde a gaiola aparece como
 * uma juncao periodica ao longo da corrente, nao so uma vez no topo.
 */
function buildFogosSequence(gaiolaCount: number, pratoCount: number): Array<'gaiola' | 'prato'> {
  const sequence: Array<'gaiola' | 'prato'> = [];
  if (gaiolaCount <= 0) {
    for (let i = 0; i < pratoCount; i += 1) {
      sequence.push('prato');
    }
    return sequence;
  }

  sequence.push('gaiola');
  const extraGaiolas = gaiolaCount - 1;
  const groups = extraGaiolas + 1;
  const base = Math.floor(pratoCount / groups);
  const remainder = pratoCount % groups;

  for (let g = 0; g < groups; g += 1) {
    const countForGroup = base + (g < remainder ? 1 : 0);
    for (let k = 0; k < countForGroup; k += 1) {
      sequence.push('prato');
    }
    if (g < groups - 1) {
      sequence.push('gaiola');
    }
  }

  return sequence;
}

/** Segmentos radiais dos pratos/gaiolas — 6 = sextavado (hexagonal), igual
 * aos modelos reais de referencia (nao redondo). */
const FOGOS_PRISM_SEGMENTS = 6;

/**
 * Corrente de gaiolas + pratos pendurada no meio, embaixo do balao (igual a
 * foto de referencia) — gaiola = caixinha escura ESPAÇADA (fica "boiando" na
 * cordinha, com distancia visivel pros vizinhos), prato = disco sextavado
 * colorido ENCOSTADO no vizinho (forma um tubo continuo, sem gap) — a mesma
 * distincao das fotos reais. Devolve tambem a altura local (Y) onde a
 * corrente termina, pra plugar o efeito de fogos ali.
 */
function buildFogosChainGroup(
  gaiolas: number,
  pratos: number,
  tipWorldY: number,
  totalHeight: number,
  mouthRadius: number,
  balloonHeightM: number,
  pratoGapCm: number,
  lineColor: number,
  customModels?: {
    pratoProject?: GaiolaPratoProject | null;
    gaiolaProject?: GaiolaPratoProject | null;
  }
): { group: THREE.Group; bottomWorldY: number } {
  const group = new THREE.Group();
  const pratoProject = customModels?.pratoProject ?? null;
  const gaiolaProject = customModels?.gaiolaProject ?? null;

  // Escala real 1:1 proporcional a altura do balao em cm
  const balloonTotalCm = Math.max(100, balloonHeightM * 100);
  const cmToWorld = totalHeight / balloonTotalCm;

  const gaiolaDiamCm = gaiolaProject ? Math.max(10, gaiolaProject.largura_cm) : 50;
  const gaiolaHeightCm = gaiolaProject ? Math.max(10, gaiolaProject.altura_cm) : 40;
  const chapeuHeightCm = gaiolaProject ? Math.max(5, gaiolaProject.state.chapeuAlturaCm || 22) : 22;

  const pratoDiamCm = pratoProject ? Math.max(5, pratoProject.largura_cm) : 60;
  const pratoHeightCm = pratoProject ? Math.max(1, pratoProject.altura_cm) : 3.5;

  const gaiolaWorldDiam = gaiolaDiamCm * cmToWorld;
  const gaiolaBodyH = gaiolaHeightCm * cmToWorld;
  const hatWorldH = chapeuHeightCm * cmToWorld;

  const pratoWorldDiam = pratoDiamCm * cmToWorld;
  const pratoHeight = pratoHeightCm * cmToWorld;
  // Espacamento real entre os pratos (padrao 12 cm) para enxergar o desenho de cada prato na coluna
  const pratoGap = Math.max(pratoHeight * 1.4, Math.max(2, pratoGapCm) * cmToWorld);
  const gaiolaGap = 24 * cmToWorld;
  const stringLength = 85 * cmToWorld;
  const topY = -stringLength;
  let cursorY = topY;

  const gaiolaMaterial = new THREE.MeshPhongMaterial({ color: 0x262626, shininess: 15 });
  const gaiolaCount = Math.max(0, Math.min(FOGOS_MAX_GAIOLAS, Math.round(gaiolas)));
  const pratoCount = Math.max(0, Math.min(FOGOS_MAX_PRATOS, Math.round(pratos)));
  const textures = buildSavedProjectTextures(pratoProject, gaiolaProject);

  const gaiolaSegs = gaiolaProject
    ? (gaiolaProject.lados >= 24 ? 8 : Math.max(3, gaiolaProject.lados))
    : FOGOS_PRISM_SEGMENTS;
  const pratoSegs = pratoProject
    ? (pratoProject.lados >= 24 ? 12 : Math.max(3, pratoProject.lados))
    : FOGOS_PRISM_SEGMENTS;
  const cordSegs = gaiolaCount > 0 ? gaiolaSegs : pratoSegs;
  const gaiolaRadius = gaiolaWorldDiam * 0.5;
  const pratoRadius = pratoWorldDiam * 0.5;
  let topHatRadius = gaiolaRadius * 1.16;
  let firstHatEaveY = cursorY;
  let firstBodyTopY = cursorY;

  const sequence = buildFogosSequence(gaiolaCount, pratoCount);
  let gaiolaIndex = 0;
  sequence.forEach((unit, index) => {
    if (unit === 'gaiola') {
      const isFirstGaiola = gaiolaIndex === 0;
      gaiolaIndex += 1;

      if (gaiolaProject) {
        const built = buildGaiolaMesh3D(
          gaiolaProject.state,
          gaiolaWorldDiam,
          gaiolaBodyH,
          isFirstGaiola,
          { sideTex: textures.gaiolaSideTex, hatTex: textures.gaiolaHatTex },
          hatWorldH
        );
        const centerOffsetY = cursorY - gaiolaBodyH * 0.5;
        built.group.position.y = centerOffsetY;
        group.add(built.group);
        if (isFirstGaiola) {
          topHatRadius = built.hatRadius;
          firstHatEaveY = centerOffsetY + built.hatEaveY;
          firstBodyTopY = centerOffsetY + built.bodyTopY;
        }
        cursorY -= gaiolaBodyH;
      } else {
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(gaiolaRadius, gaiolaRadius, gaiolaBodyH, FOGOS_PRISM_SEGMENTS),
          gaiolaMaterial
        );
        body.position.y = cursorY - gaiolaBodyH * 0.5;
        group.add(body);
        if (isFirstGaiola) {
          const hatR = gaiolaRadius * 1.16;
          const hatGap = gaiolaBodyH * 0.28;
          const hatEaveY = cursorY + hatGap;
          const hat = new THREE.Mesh(
            new THREE.ConeGeometry(hatR, hatWorldH, FOGOS_PRISM_SEGMENTS, 1, false),
            new THREE.MeshPhongMaterial({ color: 0x3b82f6, shininess: 35 })
          );
          hat.position.y = hatEaveY + hatWorldH * 0.5;
          group.add(hat);
          topHatRadius = hatR;
          firstHatEaveY = hatEaveY;
          firstBodyTopY = cursorY;
        }
        cursorY -= gaiolaBodyH;
      }
    } else {
      if (pratoProject) {
        const disc = buildPratoMesh3D(pratoProject.state, pratoWorldDiam, pratoHeight, textures.pratoTex);
        disc.position.y = cursorY - pratoHeight / 2;
        group.add(disc);
      } else {
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(pratoRadius, pratoRadius * 0.88, pratoHeight, FOGOS_PRISM_SEGMENTS),
          new THREE.MeshPhongMaterial({ color: PRATO_COLOR, shininess: 60 })
        );
        disc.position.y = cursorY - pratoHeight / 2;
        group.add(disc);
      }
      cursorY -= pratoHeight;
    }

    const nextUnit = sequence[index + 1];
    if (nextUnit) {
      cursorY -= unit === 'gaiola' || nextUnit === 'gaiola' ? gaiolaGap : pratoGap;
    }
  });

  // Cordinhas saem da circunferencia real da boca do balao (conforme diametro da boca, nunca em bico no centro!)
  const lineMaterial = new THREE.LineBasicMaterial({ color: lineColor });
  const safeMouthR = Math.max(0.01, mouthRadius);
  const bottomChainR = pratoCount > 0 ? pratoRadius : gaiolaRadius;
  for (let k = 0; k < cordSegs; k += 1) {
    const theta = (k / cordSegs) * Math.PI * 2;
    const mx = safeMouthR * Math.sin(theta);
    const mz = safeMouthR * Math.cos(theta);
    const hx = topHatRadius * Math.sin(theta);
    const hz = topHatRadius * Math.cos(theta);
    const gx = gaiolaRadius * Math.sin(theta);
    const gz = gaiolaRadius * Math.cos(theta);
    const bx = bottomChainR * Math.sin(theta);
    const bz = bottomChainR * Math.cos(theta);
    const points =
      gaiolaCount > 0
        ? [
            new THREE.Vector3(mx, 0, mz),
            new THREE.Vector3(hx, firstHatEaveY, hz),
            new THREE.Vector3(gx, firstBodyTopY, gz),
            new THREE.Vector3(bx, cursorY, bz),
          ]
        : [
            new THREE.Vector3(mx, 0, mz),
            new THREE.Vector3(bx, topY, bz),
            new THREE.Vector3(bx, cursorY, bz),
          ];
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), lineMaterial));
  }

  group.position.set(0, tipWorldY, 0);
  return { group, bottomWorldY: tipWorldY + cursorY };
}

function disposeFogosChainGroup(group: THREE.Group) {
  disposeThreeObjectTree(group);
}



interface FireworkParticleSystem {
  points: THREE.Object3D;
  update: (delta: number) => void;
  dispose: () => void;
}

const FOGOS_ROCKET_COUNT = 8;
const FOGOS_PARTICLE_PER_ROCKET = 90;
const FOGOS_STREAK_PER_ROCKET = 36;

const FOGOS_BURST_PALETTES = [
  // Ciano / Azul Elétrico (como na imagem de referência 3)
  { main: new THREE.Color(0x00d5ff), core: new THREE.Color(0x99f0ff), trail: new THREE.Color(0x0088ff) },
  // Ouro / Amarelo (como na imagem de referência 4)
  { main: new THREE.Color(0xffcc00), core: new THREE.Color(0xffff88), trail: new THREE.Color(0xff8800) },
  // Rosa / Magenta
  { main: new THREE.Color(0xff00aa), core: new THREE.Color(0xffaaff), trail: new THREE.Color(0xff0066) },
  // Verde Elétrico
  { main: new THREE.Color(0x00ff55), core: new THREE.Color(0x99ffcc), trail: new THREE.Color(0x00cc44) },
  // Violeta
  { main: new THREE.Color(0xcc00ff), core: new THREE.Color(0xee99ff), trail: new THREE.Color(0x8800cc) },
];

const FOGOS_POINT_VERTEX_SHADER = `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (16.0 / max(0.001, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FOGOS_POINT_FRAGMENT_SHADER = `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float edge = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(vColor, vAlpha * edge);
  }
`;

const FOGOS_STREAK_VERTEX_SHADER = `
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FOGOS_STREAK_FRAGMENT_SHADER = `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, vAlpha);
  }
`;

interface FireworkParticleSystem {
  points: THREE.Object3D;
  update: (delta: number) => void;
  dispose: () => void;
}

function createFireworkParticleSystem(totalHeight: number): FireworkParticleSystem {
  const group = new THREE.Group();

  const numRockets = FOGOS_ROCKET_COUNT;
  const totalParticles = numRockets * FOGOS_PARTICLE_PER_ROCKET;
  const totalStreaks = numRockets * FOGOS_STREAK_PER_ROCKET;

  // Propriedades por foguete (Fase 1: Lançamento -> Fase 2: Explosão)
  const rocketState = new Array(numRockets);
  for (let r = 0; r < numRockets; r++) {
    rocketState[r] = {
      origin: new THREE.Vector3(),
      target: new THREE.Vector3(),
      clock: 0,
      launchDuration: 0.35 + Math.random() * 0.25,
      burstDuration: 0.9 + Math.random() * 0.6,
      paletteIdx: r % FOGOS_BURST_PALETTES.length,
      burstRadius: (0.4 + Math.random() * 0.4) * totalHeight,
    };
  }

  function launchRocket(rIdx: number) {
    const st = rocketState[rIdx];
    st.clock = 0;
    st.launchDuration = 0.3 + Math.random() * 0.25;
    st.burstDuration = 0.8 + Math.random() * 0.6;
    st.paletteIdx = Math.floor(Math.random() * FOGOS_BURST_PALETTES.length);
    st.burstRadius = (0.35 + Math.random() * 0.45) * totalHeight;

    // Origem ao longo da corrente de fogos
    const launchY = (-0.2 + Math.random() * 0.5) * totalHeight;
    st.origin.set(0, launchY, 0);

    // Alvo nos 4 LADOS ao redor da corrente (360 graus em 3D)
    const angle = Math.random() * Math.PI * 2; // Espalha em todos os 4 lados
    const dist = (0.5 + Math.random() * 0.75) * totalHeight;
    const heightSpread = launchY + (Math.random() - 0.2) * (totalHeight * 0.5);

    st.target.set(
      Math.cos(angle) * dist,
      heightSpread,
      Math.sin(angle) * dist
    );
  }

  for (let r = 0; r < numRockets; r++) {
    launchRocket(r);
    rocketState[r].clock = Math.random() * (rocketState[r].launchDuration + rocketState[r].burstDuration);
  }

  // 1. Linhas de Rastro de Lançamento (Estrelas Cadentes) + Raios de Explosão
  const streakPositions = new Float32Array((numRockets + totalStreaks) * 2 * 3);
  const streakColors = new Float32Array((numRockets + totalStreaks) * 2 * 3);
  const streakAlphas = new Float32Array((numRockets + totalStreaks) * 2);
  const streakDirs = new Float32Array(totalStreaks * 3);

  // Pré-gera direções radiais de explosão 360° para cada streak de bomba
  for (let i = 0; i < totalStreaks; i++) {
    let u = Math.random() * 2 - 1;
    let phi = Math.random() * Math.PI * 2;
    let rad = Math.sqrt(Math.max(0, 1 - u * u));
    streakDirs[i * 3] = rad * Math.cos(phi);
    streakDirs[i * 3 + 1] = u;
    streakDirs[i * 3 + 2] = rad * Math.sin(phi);
  }

  const streakGeometry = new THREE.BufferGeometry();
  streakGeometry.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
  streakGeometry.setAttribute('aColor', new THREE.BufferAttribute(streakColors, 3));
  streakGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(streakAlphas, 1));

  const streakMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: FOGOS_STREAK_VERTEX_SHADER,
    fragmentShader: FOGOS_STREAK_FRAGMENT_SHADER,
  });

  const streakLines = new THREE.LineSegments(streakGeometry, streakMaterial);
  group.add(streakLines);

  // 2. Pontos / Estrelas da Explosão
  const positions = new Float32Array(totalParticles * 3);
  const colors = new Float32Array(totalParticles * 3);
  const alphas = new Float32Array(totalParticles);
  const sizes = new Float32Array(totalParticles);
  const velocities = new Float32Array(totalParticles * 3);

  // Velocidades radiais da explosão
  for (let i = 0; i < totalParticles; i++) {
    let u = Math.random() * 2 - 1;
    let phi = Math.random() * Math.PI * 2;
    let rad = Math.sqrt(Math.max(0, 1 - u * u));
    let spd = 0.8 + Math.random() * 1.5;
    velocities[i * 3] = rad * Math.cos(phi) * spd;
    velocities[i * 3 + 1] = u * spd + 0.2;
    velocities[i * 3 + 2] = rad * Math.sin(phi) * spd;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: FOGOS_POINT_VERTEX_SHADER,
    fragmentShader: FOGOS_POINT_FRAGMENT_SHADER,
  });

  const points = new THREE.Points(geometry, material);
  group.add(points);

  const currRocketPos = new THREE.Vector3();

  function update(delta: number) {
    const sPosAttr = streakGeometry.getAttribute('position') as THREE.BufferAttribute;
    const sColorAttr = streakGeometry.getAttribute('aColor') as THREE.BufferAttribute;
    const sAlphaAttr = streakGeometry.getAttribute('aAlpha') as THREE.BufferAttribute;

    const pPosAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const pColorAttr = geometry.getAttribute('aColor') as THREE.BufferAttribute;
    const pAlphaAttr = geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const pSizeAttr = geometry.getAttribute('aSize') as THREE.BufferAttribute;

    for (let r = 0; r < numRockets; r++) {
      const st = rocketState[r];
      st.clock += delta;

      const totalTime = st.launchDuration + st.burstDuration;
      if (st.clock >= totalTime) {
        launchRocket(r);
      }

      const pal = FOGOS_BURST_PALETTES[st.paletteIdx];

      if (st.clock < st.launchDuration) {
        // FASE 1: Lançamento de Estrela Cadente (Rastro do tiro saindo das gaiolas pros 4 lados)
        const tL = st.clock / st.launchDuration;
        currRocketPos.lerpVectors(st.origin, st.target, tL);

        // Atualiza a linha da estrela cadente (frente brilhante, rastro atrás)
        const trailLen = 0.25;
        const trailT = Math.max(0, tL - trailLen);
        const trailPos = new THREE.Vector3().lerpVectors(st.origin, st.target, trailT);

        const sIdx = r;
        sPosAttr.setXYZ(sIdx * 2, trailPos.x, trailPos.y, trailPos.z);
        sPosAttr.setXYZ(sIdx * 2 + 1, currRocketPos.x, currRocketPos.y, currRocketPos.z);

        const colHead = pal.core;
        const colTail = pal.trail;

        sColorAttr.setXYZ(sIdx * 2, colTail.r * 0.2, colTail.g * 0.2, colTail.b * 0.2);
        sColorAttr.setXYZ(sIdx * 2 + 1, colHead.r, colHead.g, colHead.b);
        sAlphaAttr.setX(sIdx * 2, 0.4 * tL);
        sAlphaAttr.setX(sIdx * 2 + 1, 1.0);

        // Oculta partículas da explosão até o tiro chegar no alvo
        const pStart = r * FOGOS_PARTICLE_PER_ROCKET;
        for (let p = 0; p < FOGOS_PARTICLE_PER_ROCKET; p++) {
          pAlphaAttr.setX(pStart + p, 0);
        }

        const stStart = numRockets + r * FOGOS_STREAK_PER_ROCKET;
        for (let s = 0; s < FOGOS_STREAK_PER_ROCKET; s++) {
          sAlphaAttr.setX((stStart + s) * 2, 0);
          sAlphaAttr.setX((stStart + s) * 2 + 1, 0);
        }

      } else {
        // FASE 2: Explosão em Estrela / Esfera (O tiro chega no alvo e explode!)
        const tB = (st.clock - st.launchDuration) / st.burstDuration;
        const sIdx = r;
        sAlphaAttr.setX(sIdx * 2, 0);
        sAlphaAttr.setX(sIdx * 2 + 1, 0);

        // 2A. Raios da Explosão (LineSegments)
        const stStart = numRockets + r * FOGOS_STREAK_PER_ROCKET;
        const maxLen = st.burstRadius * 0.85;
        const growT = Math.min(1, tB / 0.25);
        const tipDist = maxLen * growT;
        const tailDist = Math.max(0, tipDist - maxLen * 0.55);
        const fadeStr = Math.max(0, 1 - tB);

        for (let s = 0; s < FOGOS_STREAK_PER_ROCKET; s++) {
          const globalS = stStart + s;
          const dx = streakDirs[globalS * 3];
          const dy = streakDirs[globalS * 3 + 1];
          const dz = streakDirs[globalS * 3 + 2];

          sPosAttr.setXYZ(
            globalS * 2,
            st.target.x + dx * tailDist,
            st.target.y + dy * tailDist,
            st.target.z + dz * tailDist
          );
          sPosAttr.setXYZ(
            globalS * 2 + 1,
            st.target.x + dx * tipDist,
            st.target.y + dy * tipDist,
            st.target.z + dz * tipDist
          );

          sColorAttr.setXYZ(globalS * 2, pal.core.r, pal.core.g, pal.core.b);
          sColorAttr.setXYZ(globalS * 2 + 1, pal.main.r, pal.main.g, pal.main.b);
          sAlphaAttr.setX(globalS * 2, fadeStr * 0.8);
          sAlphaAttr.setX(globalS * 2 + 1, fadeStr);
        }

        // 2B. Estrelas / Pontos da Explosão
        const pStart = r * FOGOS_PARTICLE_PER_ROCKET;
        const fadeP = Math.max(0, (1 - tB) * (1 - tB));

        for (let p = 0; p < FOGOS_PARTICLE_PER_ROCKET; p++) {
          const idx = pStart + p;

          const vx = velocities[idx * 3] * st.burstRadius * 1.2;
          const vy = (velocities[idx * 3 + 1] - tB * 0.6) * st.burstRadius * 1.2; // Gravidade caindo
          const vz = velocities[idx * 3 + 2] * st.burstRadius * 1.2;

          pPosAttr.setXYZ(
            idx,
            st.target.x + vx * tB,
            st.target.y + vy * tB,
            st.target.z + vz * tB
          );

          pColorAttr.setXYZ(idx, pal.main.r, pal.main.g, pal.main.b);
          pAlphaAttr.setX(idx, fadeP);
          const twinkle = 1.0 + Math.sin(tB * 20.0 + p) * 0.3;
          pSizeAttr.setX(idx, Math.max(1.0, (1 - tB * 0.4) * 11 * twinkle));
        }
      }
    }

    sPosAttr.needsUpdate = true;
    sColorAttr.needsUpdate = true;
    sAlphaAttr.needsUpdate = true;

    pPosAttr.needsUpdate = true;
    pColorAttr.needsUpdate = true;
    pAlphaAttr.needsUpdate = true;
    pSizeAttr.needsUpdate = true;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
    streakGeometry.dispose();
    streakMaterial.dispose();
  }

  return { points: group, update, dispose };
}

type TimeOfDay = 'dia' | 'tarde' | 'noite';
type EnvironmentType = 'cidade' | 'nuvens' | 'solido';

function createSkyTexture(timeOfDay: TimeOfDay, environmentType: EnvironmentType, bgColor: string): THREE.CanvasTexture | THREE.Color {
  if (environmentType === 'solido') {
    return new THREE.Color(bgColor);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.Color(0x091428);

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  if (timeOfDay === 'dia') {
    grad.addColorStop(0, '#0f4c81');
    grad.addColorStop(0.35, '#2b7fb8');
    grad.addColorStop(0.7, '#70b5e8');
    grad.addColorStop(1, '#bfe3f7');
  } else if (timeOfDay === 'tarde') {
    grad.addColorStop(0, '#1b0b2e');
    grad.addColorStop(0.3, '#4a154b');
    grad.addColorStop(0.6, '#aa2b57');
    grad.addColorStop(0.82, '#de6338');
    grad.addColorStop(1, '#f7b154');
  } else {
    grad.addColorStop(0, '#02040a');
    grad.addColorStop(0.35, '#060d1f');
    grad.addColorStop(0.75, '#0d1a33');
    grad.addColorStop(1, '#152542');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  return new THREE.CanvasTexture(canvas);
}

function buildCelestialBodyGroup(timeOfDay: TimeOfDay): THREE.Group {
  const group = new THREE.Group();
  if (timeOfDay === 'dia') {
    const sunGeom = new THREE.SphereGeometry(0.35, 24, 24);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfffae6 });
    const sunMesh = new THREE.Mesh(sunGeom, sunMat);
    sunMesh.position.set(3.2, 3.8, -5);
    group.add(sunMesh);

    const haloGeom = new THREE.PlaneGeometry(1.6, 1.6);
    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 128;
    haloCanvas.height = 128;
    const ctx = haloCanvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255, 252, 230, 0.9)');
      g.addColorStop(0.4, 'rgba(255, 220, 130, 0.4)');
      g.addColorStop(1, 'rgba(255, 200, 100, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    const haloMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(haloCanvas),
      transparent: true,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(haloGeom, haloMat);
    haloMesh.position.copy(sunMesh.position);
    haloMesh.position.z += 0.01;
    group.add(haloMesh);
  } else if (timeOfDay === 'tarde') {
    const sunGeom = new THREE.SphereGeometry(0.4, 24, 24);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xff8833 });
    const sunMesh = new THREE.Mesh(sunGeom, sunMat);
    sunMesh.position.set(3.5, 0.8, -5);
    group.add(sunMesh);

    const haloGeom = new THREE.PlaneGeometry(2.2, 2.2);
    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 128;
    haloCanvas.height = 128;
    const ctx = haloCanvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255, 140, 50, 0.95)');
      g.addColorStop(0.5, 'rgba(230, 80, 40, 0.35)');
      g.addColorStop(1, 'rgba(180, 40, 30, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    const haloMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(haloCanvas),
      transparent: true,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(haloGeom, haloMat);
    haloMesh.position.copy(sunMesh.position);
    haloMesh.position.z += 0.01;
    group.add(haloMesh);
  } else {
    const moonGeom = new THREE.SphereGeometry(0.38, 24, 24);
    const moonCanvas = document.createElement('canvas');
    moonCanvas.width = 256;
    moonCanvas.height = 256;
    const ctx = moonCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#e8ecf4';
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#b8c0d0';
      const craters: [number, number, number][] = [
        [80, 90, 22], [140, 150, 30], [180, 80, 18], [110, 190, 25], [50, 160, 15], [190, 180, 20]
      ];
      for (const [cx, cy, r] of craters) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const moonTex = new THREE.CanvasTexture(moonCanvas);
    const moonMat = new THREE.MeshBasicMaterial({ map: moonTex });
    const moonMesh = new THREE.Mesh(moonGeom, moonMat);
    moonMesh.position.set(-3.2, 4.0, -5);
    group.add(moonMesh);

    const haloGeom = new THREE.PlaneGeometry(1.8, 1.8);
    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 128;
    haloCanvas.height = 128;
    const hctx = haloCanvas.getContext('2d');
    if (hctx) {
      const g = hctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(210, 230, 255, 0.85)');
      g.addColorStop(0.4, 'rgba(120, 170, 255, 0.3)');
      g.addColorStop(1, 'rgba(60, 100, 200, 0)');
      hctx.fillStyle = g;
      hctx.fillRect(0, 0, 128, 128);
    }
    const haloMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(haloCanvas),
      transparent: true,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(haloGeom, haloMat);
    haloMesh.position.copy(moonMesh.position);
    haloMesh.position.z += 0.01;
    group.add(haloMesh);
  }
  return group;
}

function buildStarFieldGroup(): THREE.Points {
  const count = 500;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const radius = 12 + Math.random() * 15;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 0.8 + 0.1);

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = Math.abs(radius * Math.cos(phi));
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

    const brightness = 0.6 + Math.random() * 0.4;
    colors[i * 3] = brightness;
    colors[i * 3 + 1] = brightness * (0.9 + Math.random() * 0.1);
    colors[i * 3 + 2] = brightness * (0.8 + Math.random() * 0.2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 0.12,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
  });

  return new THREE.Points(geometry, material);
}

function createBuildingTexture(isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.fillStyle = isNight ? '#0b101d' : '#2c3545';
  ctx.fillRect(0, 0, 128, 256);

  const cols = 6;
  const rows = 18;
  const w = 10;
  const h = 8;
  const padX = 8;
  const padY = 5;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isNight) {
        const lit = Math.random() > 0.45;
        if (lit) {
          const randColor = Math.random();
          ctx.fillStyle = randColor > 0.3 ? '#ffcc44' : randColor > 0.15 ? '#ffaa22' : '#88e0ff';
        } else {
          ctx.fillStyle = '#141c2b';
        }
      } else {
        ctx.fillStyle = Math.random() > 0.3 ? '#5b7596' : '#3e526c';
      }
      ctx.fillRect(padX + c * (w + padX), padY + r * (h + padY), w, h);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function buildTerrainMesh(timeOfDay: TimeOfDay): THREE.Mesh {
  const isNight = timeOfDay === 'noite';
  const isSunset = timeOfDay === 'tarde';

  const geometry = new THREE.PlaneGeometry(70, 70, 64, 64);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    const distFromCenter = Math.sqrt(x * x + z * z);
    const hillFactor = Math.max(0, (distFromCenter - 8) / 22);

    const h1 = Math.sin(x * 0.18) * Math.cos(z * 0.18) * 3.2;
    const h2 = Math.sin(x * 0.35 + 1.2) * Math.sin(z * 0.3 + 0.8) * 1.8;
    const h3 = Math.cos(x * 0.08) * Math.sin(z * 0.08) * 4.0;

    const elevation = (h1 + h2 + h3) * hillFactor;
    pos.setY(i, elevation);
  }
  geometry.computeVertexNormals();

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isNight ? '#0b1612' : isSunset ? '#2c3322' : '#384d31';
    ctx.fillRect(0, 0, 512, 512);

    const roadColor = isNight ? '#151d2a' : '#4a505c';
    const lightColor = isNight ? '#ffbb44' : '#8899aa';

    ctx.lineWidth = 6;
    ctx.strokeStyle = roadColor;

    const gridSize = 48;
    for (let x = 24; x < 512; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 24; y < 512; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    if (isNight) {
      ctx.fillStyle = lightColor;
      for (let x = 24; x < 512; x += gridSize) {
        for (let y = 24; y < 512; y += 24) {
          ctx.beginPath();
          ctx.arc(x, y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      for (let y = 24; y < 512; y += gridSize) {
        for (let x = 24; x < 512; x += 24) {
          ctx.beginPath();
          ctx.arc(x, y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);

  const material = new THREE.MeshLambertMaterial({
    map: texture,
    color: isNight ? 0x666666 : 0xaaaaaa,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, -9.5, -8);
  return mesh;
}

function buildCityHousesAndBuildingsGroup(timeOfDay: TimeOfDay): THREE.Group {
  const group = new THREE.Group();
  const isNight = timeOfDay === 'noite';
  const buildingTex = createBuildingTexture(isNight);

  const buildingMat = new THREE.MeshPhongMaterial({
    map: buildingTex,
    color: isNight ? 0x999999 : 0xcccccc,
    shininess: 25,
  });

  const houseMat = new THREE.MeshPhongMaterial({
    color: isNight ? 0x1f2b3e : 0x7c8c9e,
    shininess: 10,
  });

  const baseY = -9.5;

  // 1. Prédios do centro urbano
  const buildingCount = 70;
  for (let i = 0; i < buildingCount; i++) {
    const width = 0.5 + Math.random() * 0.9;
    const height = 1.5 + Math.random() * 3.8;
    const depth = 0.5 + Math.random() * 0.9;

    const geom = new THREE.BoxGeometry(width, height, depth);
    const mesh = new THREE.Mesh(geom, buildingMat);

    const x = (Math.random() - 0.5) * 18;
    const z = -4 - Math.random() * 18;
    mesh.position.set(x, baseY + height / 2, z);
    group.add(mesh);
  }

  // 2. Casas nos morros e quarteirões ao redor
  const houseCount = 130;
  for (let i = 0; i < houseCount; i++) {
    const width = 0.35 + Math.random() * 0.25;
    const height = 0.25 + Math.random() * 0.3;
    const depth = 0.35 + Math.random() * 0.25;

    const geom = new THREE.BoxGeometry(width, height, depth);
    const mesh = new THREE.Mesh(geom, houseMat);

    const x = (Math.random() - 0.5) * 36;
    const z = -2 - Math.random() * 26;

    const distFromCenter = Math.sqrt(x * x + (z + 12) * (z + 12));
    const hillFactor = Math.max(0, (distFromCenter - 8) / 22);
    const hillElevation = (Math.sin(x * 0.18) * Math.cos(z * 0.18) * 3.2) * hillFactor;

    mesh.position.set(x, baseY + hillElevation + height / 2, z);
    group.add(mesh);
  }

  return group;
}

function buildCloudClusterGroup(timeOfDay: TimeOfDay): THREE.Group {
  const group = new THREE.Group();
  let cloudColor = 0xffffff;
  let opacity = 0.85;

  if (timeOfDay === 'tarde') {
    cloudColor = 0xffd1b3;
    opacity = 0.9;
  } else if (timeOfDay === 'noite') {
    cloudColor = 0x223045;
    opacity = 0.7;
  }

  const mat = new THREE.MeshStandardMaterial({
    color: cloudColor,
    roughness: 0.9,
    transparent: true,
    opacity,
    flatShading: true,
  });

  const cloudCount = 10;
  for (let i = 0; i < cloudCount; i++) {
    const cloud = new THREE.Group();
    const puffCount = 5 + Math.floor(Math.random() * 4);

    for (let p = 0; p < puffCount; p++) {
      const radius = 0.5 + Math.random() * 0.6;
      const geom = new THREE.DodecahedronGeometry(radius, 1);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 1.2);
      cloud.add(mesh);
    }

    const x = (Math.random() - 0.5) * 22;
    const y = -2.5 + Math.random() * 4.5;
    const z = -8.0 - Math.random() * 9;
    cloud.position.set(x, y, z);
    group.add(cloud);
  }

  return group;
}

function dataURLtoFile(dataurl: string, filename: string): File | null {
  try {
    const arr = dataurl.split(',');
    const mimeMatch = arr[0].match(/:(.*?);/);
    if (!mimeMatch) return null;
    const mime = mimeMatch[1];
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], filename, { type: mime });
  } catch {
    return null;
  }
}

/**
 * Recorta o LEK: recebe a imagem crua do gomo (desenho colorido sobre fundo
 * branco, tipo a foto de referencia) e devolve um PNG com o FUNDO BRANCO
 * REMOVIDO (transparente), pra so o desenho aparecer quando repetido no balao.
 *
 * Estrategia = "reconhecer o lek" automaticamente: flood-fill a partir das 4
 * bordas marcando todo pixel branco-ish que esta LIGADO na borda como
 * transparente. Isso apaga so o fundo em volta do desenho — os brancos DENTRO
 * do desenho (linhas/detalhes da arte) ficam intactos, porque nao encostam na
 * borda. `tolerancePct` (0-100) e o ajuste manual: quanto maior, mais tons
 * claros/acinzentados contam como fundo.
 */
function makeLekCutoutDataUrl(image: HTMLImageElement, tolerancePct: number): string | null {
  const maxDim = 2400;
  const scale = Math.min(1, maxDim / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
  const w = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
  const h = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, w, h);

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }
  const data = imgData.data;

  // 0 (pixel puro branco removido so no 100%) ate ~120 (remove cinza claro).
  const tol = Math.max(0, Math.min(100, tolerancePct)) / 100 * 120;
  const minChannel = 255 - tol;
  const isBackgroundish = (idx: number): boolean => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    // Perto do branco = todos os canais altos E baixa saturacao (nao apagar
    // cores claras vivas tipo amarelo/ciano da arte).
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return min >= minChannel && (max - min) <= 24 + tol * 0.4;
  };

  const total = w * h;
  const visited = new Uint8Array(total);
  const stack: number[] = [];

  const pushIfBg = (px: number) => {
    if (visited[px]) return;
    if (isBackgroundish(px * 4)) {
      visited[px] = 1;
      stack.push(px);
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfBg(x);
    pushIfBg((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    pushIfBg(y * w);
    pushIfBg(y * w + (w - 1));
  }

  while (stack.length > 0) {
    const px = stack.pop() as number;
    data[px * 4 + 3] = 0; // transparente

    const x = px % w;
    const y = (px - x) / w;
    if (x > 0) pushIfBg(px - 1);
    if (x < w - 1) pushIfBg(px + 1);
    if (y > 0) pushIfBg(px - w);
    if (y < h - 1) pushIfBg(px + w);
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/** Raio interpolado do perfil na altura y (perfil com y crescente). */
function radiusAtY(points: THREE.Vector2[], y: number): number {
  if (y <= points[0].y) return points[0].x;
  const last = points[points.length - 1];
  if (y >= last.y) return last.x;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a.y <= y && y <= b.y) {
      const t = b.y === a.y ? 0 : (y - a.y) / (b.y - a.y);
      return a.x + t * (b.x - a.x);
    }
  }
  return last.x;
}

/** Sub-perfil entre yA e yB (com pontos interpolados nas pontas). */
function subProfile(points: THREE.Vector2[], yA: number, yB: number): THREE.Vector2[] | null {
  const eps = 1e-6;
  const out: THREE.Vector2[] = [new THREE.Vector2(radiusAtY(points, yA), yA)];
  for (const p of points) {
    if (p.y > yA + eps && p.y < yB - eps) out.push(new THREE.Vector2(p.x, p.y));
  }
  out.push(new THREE.Vector2(radiusAtY(points, yB), yB));
  return out.length >= 2 ? out : null;
}

/** Subdivide o perfil mantendo exatamente as medidas de cada estação, sem distorção ou facetas poligonais. */
function smoothLatheProfile(points: THREE.Vector2[], targetSteps = 120): THREE.Vector2[] {
  if (points.length < 2) return points;
  const segs = points.length - 1;
  const stepsPerSeg = Math.max(2, Math.ceil(targetSteps / segs));
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      out.push(new THREE.Vector2(Math.max(0, a.x + (b.x - a.x) * t), a.y + (b.y - a.y) * t));
    }
  }
  const last = points[points.length - 1];
  out.push(new THREE.Vector2(Math.max(0, last.x), last.y));
  return out;
}

/** Fracao de altura (0..1) do ponto MAIS LARGO do perfil (equador do balao). */
function widestFraction(points: THREE.Vector2[]): number {
  if (points.length < 2) return 0.5;
  const yBottom = points[0].y;
  const yTop = points[points.length - 1].y;
  const span = yTop - yBottom;
  if (span <= 0) return 0.5;
  let maxR = -Infinity;
  let yAtMax = yBottom + span / 2;
  for (const p of points) {
    if (p.x > maxR) {
      maxR = p.x;
      yAtMax = p.y;
    }
  }
  return Math.max(0.15, Math.min(0.85, (yAtMax - yBottom) / span));
}

/** Fracoes das bordas das bandas (n-1 valores). 2 partes = equador; 3+ = iguais. */
function bandFractions(points: THREE.Vector2[], n: number): number[] {
  if (n <= 1) return [];
  if (n === 2) return [widestFraction(points)];
  const out: number[] = [];
  for (let i = 1; i < n; i++) out.push(i / n);
  return out;
}

/**
 * Divide o perfil em N bandas (de baixo pra cima). Retorna array de sub-perfis
 * (cada um vira uma LatheGeometry). bands[0] = mais de baixo, bands[n-1] = topo.
 */
function splitProfileIntoBands(points: THREE.Vector2[], n: number): (THREE.Vector2[] | null)[] {
  if (points.length < 2 || n < 1) return [];
  if (n === 1) return [points.map((p) => new THREE.Vector2(p.x, p.y))];
  const yBottom = points[0].y;
  const yTop = points[points.length - 1].y;
  const span = yTop - yBottom;
  const fracs = bandFractions(points, n).slice().sort((a, b) => a - b);
  const bounds = [yBottom, ...fracs.map((f) => yBottom + f * span), yTop];
  const bands: (THREE.Vector2[] | null)[] = [];
  for (let k = 0; k < n; k++) {
    bands.push(subProfile(points, bounds[k], bounds[k + 1]));
  }
  return bands;
}

/** WebCodecs disponivel? (grava MP4/H.264 de verdade, abre em qualquer aparelho). */
function hasWebCodecs(): boolean {
  const w = window as unknown as { VideoEncoder?: unknown; VideoFrame?: unknown };
  return typeof w.VideoEncoder === 'function' && typeof w.VideoFrame === 'function';
}

/**
 * Grava o canvas num MP4/H.264 com o "moov" no inicio (faststart) — esse e o
 * formato que abre em iPhone, Android, WhatsApp e Windows sem problema. Usa
 * WebCodecs (VideoEncoder) + mp4-muxer, ao inves do MediaRecorder (que muitas
 * vezes so grava WebM ou um MP4 fragmentado que trava no celular).
 */
async function recordCanvasToMp4(
  canvas: HTMLCanvasElement,
  durationSec: number,
  fps: number,
  onSecond: (secondsLeft: number) => void
): Promise<Blob> {
  // Mediabunny: gera um MP4/H.264 com "moov" no inicio (faststart) e timestamps
  // regulares baseados no numero do frame — abre em iPhone, Android, WhatsApp e
  // Windows sem "arquivo corrompido". Substitui o mp4-muxer (deprecado).
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource } = await import('mediabunny');

  // Limita a 1280px no lado maior (H.264 baseline = toca em QUALQUER aparelho,
  // inclusive iPhone velho e WhatsApp). Dimensoes sempre PARES.
  const srcW = canvas.width || 1;
  const srcH = canvas.height || 1;
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(2, Math.round((srcW * scale) / 2) * 2);
  const h = Math.max(2, Math.round((srcH * scale) / 2) * 2);

  // Canvas auxiliar: desenha o 3D reduzido antes de codificar (downscale).
  const scratch = document.createElement('canvas');
  scratch.width = w;
  scratch.height = h;
  const sctx = scratch.getContext('2d', { alpha: false });

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  const source = new CanvasSource(scratch, {
    codec: 'avc', // H.264 — o formato mais compativel que existe
    bitrate: 5_000_000,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(source);
  await output.start();

  // Codifica um numero fixo de frames com timestamps REGULARES (i/fps). Isso
  // garante um video valido mesmo que a renderizacao real oscile de FPS.
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const frameDur = 1 / fps;
  const startT = performance.now();
  let lastSecond = -1;

  for (let i = 0; i < totalFrames; i++) {
    // Ritmo em tempo real: espera ate o instante do frame antes de captura-lo,
    // pra animacao girar na velocidade certa (sem acelerar/travar).
    const targetMs = startT + i * frameDur * 1000;
    let waitMs = targetMs - performance.now();
    while (waitMs > 0) {
      await new Promise<void>((r) => setTimeout(r, Math.min(waitMs, 16)));
      waitMs = targetMs - performance.now();
    }

    const left = Math.max(0, Math.ceil(durationSec - i * frameDur));
    if (left !== lastSecond) {
      lastSecond = left;
      onSecond(left);
    }

    // desenha o 3D reduzido no canvas auxiliar e codifica esse frame
    sctx?.drawImage(canvas, 0, 0, w, h);
    await source.add(i * frameDur, frameDur);
  }

  await output.finalize();
  const buffer = target.buffer;
  if (!buffer) throw new Error('MP4 vazio');
  return new Blob([buffer], { type: 'video/mp4' });
}

export interface Modelo3DWorkspaceProps {
  initialMoldKey?: string | null;
  onInitialMoldKeyConsumed?: () => void;
  initialFogosSelection?: { id: number; tipo: 'prato' | 'gaiola' | 'biscoito' } | null;
  onInitialFogosSelectionConsumed?: () => void;
}

export function Modelo3DWorkspace({
  initialMoldKey = null,
  onInitialMoldKeyConsumed,
  initialFogosSelection = null,
  onInitialFogosSelectionConsumed,
}: Modelo3DWorkspaceProps = {}) {
  const { token } = useAuth();

  const draft3D = (() => {
    try {
      const saved = window.localStorage.getItem('sistema-novo:draft:3d');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  })();

  const [currentData, setCurrentData] = useState<Record<string, MoldData> | null>(null);
  const [allModels, setAllModels] = useState<MoldModel[]>([]);
  const [modelsByCategory, setModelsByCategory] = useState<Record<string, MoldModel[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMoldKey, setSelectedMoldKey] = useState<string>(() => initialMoldKey ?? draft3D?.selectedMoldKey ?? '');

  useEffect(() => {
    if (initialMoldKey && currentData && currentData[initialMoldKey]) {
      setSelectedMoldKey(initialMoldKey);
      onInitialMoldKeyConsumed?.();
    }
  }, [initialMoldKey, currentData, onInitialMoldKeyConsumed]);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [bgColor, setBgColor] = useState(() => draft3D?.bgColor ?? '#222222');

  // "Usar Lanternagem de Bojo" -- pega um projeto salvo (Meus Projetos >
  // Lanternagem de Bojo) e pendura a grade como uma FRANJA SEPARADA embaixo
  // do bojo (nunca no imageFile/texMesh do balao -- lanternagem e a imagem do
  // balao sao coisas independentes, cada uma pode estar ligada ou nao).
  const [showLanternaPicker, setShowLanternaPicker] = useState(false);
  const [lanternaProjects, setLanternaProjects] = useState<LanternaProject[]>([]);
  const [loadingLanternaProjects, setLoadingLanternaProjects] = useState(false);
  const [lanternaPickerError, setLanternaPickerError] = useState<string | null>(null);
  const [applyingLanternaId, setApplyingLanternaId] = useState<number | null>(() => draft3D?.applyingLanternaId ?? null);
  const [appliedLanternaLabel, setAppliedLanternaLabel] = useState<string | null>(() => draft3D?.appliedLanternaLabel ?? null);
  const [lanternaBalloonHeightM, setLanternaBalloonHeightM] = useState<number>(12);
  const [lanternaShowWireGrid, setLanternaShowWireGrid] = useState<boolean>(true);
  const [lanternaLit, setLanternaLit] = useState<boolean>(() => draft3D?.lanternaLit ?? true);
  const [lanternaShape, setLanternaShape] = useState<'lanterna' | 'led'>('lanterna');
  const [lanternaSpacingCmInfo, setLanternaSpacingCmInfo] = useState<number | null>(null);
  const [lanternaRowsInfo, setLanternaRowsInfo] = useState<number>(0);

  // Bandeira/Painel/Letreiro pendurados embaixo do balao -- so importa uma
  // imagem qualquer do celular/PC (igual "Subir imagem"), sem projeto salvo.
  // Os 3 sao o MESMO formato de imagem (banner retangular), entao usam um so
  // botao/slot -- nao faz sentido 1 upload separado pra cada rotulo.
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Fogos: corrente de gaiolas + pratos pendurada embaixo do balao, com
  // efeito continuo de faisca saindo do fundo -- gaiolas/pratos sao
  // independentes (o cliente escolhe cada quantidade a parte), sem imagem
  // nenhuma envolvida (so geometria + particulas).
  const [fogosActive, setFogosActive] = useState(() => draft3D?.fogosActive ?? false);
  const [fogosGaiolas, setFogosGaiolas] = useState(() => draft3D?.fogosGaiolas ?? 1);
  const [fogosPratos, setFogosPratos] = useState(() => draft3D?.fogosPratos ?? 10);
  const [fogosBalloonHeightM, setFogosBalloonHeightM] = useState<number>(() => draft3D?.fogosBalloonHeightM ?? 12);
  const [fogosPratoGapCm, setFogosPratoGapCm] = useState<number>(() => draft3D?.fogosPratoGapCm ?? 12);
  const [fogosParticlesEnabled, setFogosParticlesEnabled] = useState<boolean>(() => draft3D?.fogosParticlesEnabled ?? true);
  const [gaiolaPratoProjects, setGaiolaPratoProjects] = useState<GaiolaPratoProject[]>([]);
  const [loadingGaiolaPrato, setLoadingGaiolaPrato] = useState(false);
  const [selectedGaiolaProjectId, setSelectedGaiolaProjectId] = useState<number | null>(() => draft3D?.selectedGaiolaProjectId ?? null);
  const [selectedPratoProjectId, setSelectedPratoProjectId] = useState<number | null>(() => draft3D?.selectedPratoProjectId ?? null);

  // Biscoito e Cesto de Golfier 3D acoplados na boca do balao (Cesto funciona com ou sem Biscoito)
  const [biscoitoActive, setBiscoitoActive] = useState(() => draft3D?.biscoitoActive ?? false);
  const [biscoitoDiametroCm, setBiscoitoDiametroCm] = useState(() => draft3D?.biscoitoDiametroCm ?? 60);
  const [biscoitoAlturaCm, setBiscoitoAlturaCm] = useState(() => draft3D?.biscoitoAlturaCm ?? 15);
  const [biscoitoBalloonHeightM, setBiscoitoBalloonHeightM] = useState<number>(() => draft3D?.biscoitoBalloonHeightM ?? 12);
  const [cestoActive, setCestoActive] = useState<boolean>(() => draft3D?.cestoActive ?? false);
  const [cestoTopDiametroCm, setCestoTopDiametroCm] = useState<number>(() => draft3D?.cestoTopDiametroCm ?? 42);
  const [cestoBottomDiametroCm, setCestoBottomDiametroCm] = useState<number>(() => draft3D?.cestoBottomDiametroCm ?? 28);
  const [cestoAlturaCm, setCestoAlturaCm] = useState<number>(() => draft3D?.cestoAlturaCm ?? 38);
  const [cestoGapCm, setCestoGapCm] = useState<number>(() => draft3D?.cestoGapCm ?? 22);
  const [selectedBiscoitoProjectId, setSelectedBiscoitoProjectId] = useState<number | null>(() => draft3D?.selectedBiscoitoProjectId ?? null);
  const [biscoitoBojoCordsEnabled, setBiscoitoBojoCordsEnabled] = useState<boolean>(() => draft3D?.biscoitoBojoCordsEnabled ?? false);
  const [biscoitoBojoCordStyle, setBiscoitoBojoCordStyle] = useState<'attached' | 'loose'>(() =>
    draft3D?.biscoitoBojoCordStyle === 'loose' ? 'loose' : 'attached'
  );
  const [biscoitoBojoCordCount, setBiscoitoBojoCordCount] = useState<number>(() => draft3D?.biscoitoBojoCordCount ?? 16);
  const [biscoitoBojoDropCm, setBiscoitoBojoDropCm] = useState<number>(() => draft3D?.biscoitoBojoDropCm ?? 50);
  const [biscoitoBojoCordWidthCm, setBiscoitoBojoCordWidthCm] = useState<number>(() => draft3D?.biscoitoBojoCordWidthCm ?? 2);
  const [biscoitoBojoCordColor, setBiscoitoBojoCordColor] = useState<string>(() => draft3D?.biscoitoBojoCordColor ?? '#d97706');
  const [surfaceOverlayTick, setSurfaceOverlayTick] = useState(0);
  const biscoitoGroupRef = useRef<THREE.Group | null>(null);

  useEffect(() => subscribeSurfaceOverlayUpdates(() => setSurfaceOverlayTick((v) => v + 1)), []);

  const [imageDataUrl, setImageDataUrl] = useState<string | null>(() => draft3D?.imageDataUrl ?? null);
  const [bannerDataUrl, setBannerDataUrl] = useState<string | null>(() => draft3D?.bannerDataUrl ?? null);

  // LEK: o cliente sobe o desenho de UM gomo (triangulo de cima + de baixo,
  // sobre fundo branco). O sistema "reconhece" o lek removendo o fundo branco
  // (recorte automatico, ajustavel pelo slider de tolerancia) e repete o gomo
  // recortado N vezes em volta do balao. Independente do "Subir Imagem".
  const [lekFile, setLekFile] = useState<File | null>(null);
  const [lekDataUrl, setLekDataUrl] = useState<string | null>(() => draft3D?.lekDataUrl ?? null);
  const [lekCutoutUrl, setLekCutoutUrl] = useState<string | null>(null);
  // Tolerancia fixa da remocao automatica do fundo branco (sem slider).
  const lekTolerance = 12;
  const [lekProcessing, setLekProcessing] = useState(false);
  const [lekError, setLekError] = useState<string | null>(null);

  // Warp por PARTES: o cliente diz quantas partes o lek tem (ex: boca/bojo/bico),
  // molda a grade de cada uma e escolhe a repeticao de cada parte. lekParts =
  // grades; lekPartRepeats = quantas voltas cada parte da; lekPartUrls = as
  // texturas retificadas resultantes (uma por parte) usadas no 3D.
  const [lekParts, setLekParts] = useState<WarpGrid[] | null>(() => draft3D?.lekParts ?? null);
  const [lekPartRepeats, setLekPartRepeats] = useState<number[] | null>(() => draft3D?.lekPartRepeats ?? null);
  const [lekPartUrls, setLekPartUrls] = useState<(string | null)[]>([]);

  const [currentCategory, setCurrentCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  type ThreeDTab = 'imagem' | 'lek' | 'lanternagem' | 'bandeira' | 'biscoito' | 'cesto' | 'fogos' | 'exportar' | 'modelos';
  const [threeDTab, setThreeDTab] = useState<ThreeDTab>(() => draft3D?.threeDTab ?? 'imagem');
  const [showingTex, setShowingTex] = useState(false);

  // Cenário 3D e Horário do dia (Sol, Lua, Estrelas, Cidade, Nuvens)
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>(() => draft3D?.timeOfDay ?? 'noite');
  const [environmentType, setEnvironmentType] = useState<EnvironmentType>(() => draft3D?.environmentType ?? 'cidade');
  type CameraProjectionMode = 'perspective' | 'orthographic';
  const [cameraProjection, setCameraProjection] = useState<CameraProjectionMode>(() =>
    draft3D?.cameraProjection === 'orthographic' ? 'orthographic' : 'perspective'
  );
  const cameraProjectionRef = useRef<CameraProjectionMode>(cameraProjection);

  // Video recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSecondsLeft, setRecordingSecondsLeft] = useState(10);
  // Video gravado, guardado pra ser entregue por um TOQUE fresco do usuario
  // (necessario pro navigator.share funcionar no celular).
  const [recordedVideo, setRecordedVideo] = useState<{ blob: Blob; ext: string; name: string } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const orthoCameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const activeCameraRef = useRef<THREE.Camera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const ambientLightRef = useRef<THREE.AmbientLight | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const fillLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const environmentGroupRef = useRef<THREE.Group | null>(null);
  const fillMeshRef = useRef<THREE.Mesh | null>(null);
  const wireMeshRef = useRef<THREE.Mesh | null>(null);
  const texMeshRef = useRef<THREE.Mesh | null>(null);
  const geometryRef = useRef<THREE.LatheGeometry | null>(null);
  const yOffsetRef = useRef(0);
  const profilePointsRef = useRef<THREE.Vector2[]>([]);

  // Franja de lanternagem: mesh proprio, textura propria, independente do
  // texMesh (que so serve pra "Subir imagem"/foto do balao inteiro).
  const lanternaMeshRef = useRef<THREE.Mesh | null>(null);
  const lanternaTextureRef = useRef<THREE.Texture | null>(null);
  const lanternaGlowMeshRef = useRef<THREE.Mesh | null>(null);
  const lanternaGlowTextureRef = useRef<THREE.Texture | null>(null);
  const lanternaGridRef = useRef<{
    colors: string[];
    gridWidth: number;
    gridHeight: number;
    distanciaVerticalCm?: number;
  } | null>(null);

  const bannerGroupRef = useRef<THREE.Group | null>(null);

  // Lek: base clara opaca (corpo do balao "papel") + 1 banda por PARTE, cada
  // uma com a textura retificada da sua grade e sua propria repeticao.
  const lekBaseMeshRef = useRef<THREE.Mesh | null>(null);
  const lekPartMeshesRef = useRef<(THREE.Mesh | null)[]>([]);

  const fogosGroupRef = useRef<THREE.Group | null>(null);
  const fogosParticlesRef = useRef<FireworkParticleSystem | null>(null);
  const clockRef = useRef(new THREE.Clock());

  // Load static models data.json
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch('/data.json')
      .then((res) => {
        if (!res.ok) throw new Error('Não foi possível carregar o arquivo data.json');
        return res.json();
      })
      .then((data: Record<string, MoldData>) => {
        if (cancelled) return;
        setCurrentData(data);

        const modelsList = Object.keys(data)
          .map((key) => ({
            key,
            name: data[key].name || key,
            category: categorize(key),
          }))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt'));

        setAllModels(modelsList);

        const byCat: Record<string, MoldModel[]> = {};
        modelsList.forEach((m) => {
          if (!byCat[m.category]) byCat[m.category] = [];
          byCat[m.category].push(m);
        });
        setModelsByCategory(byCat);

        // Default to Piao3 or fallback to first key
        const defaultKey = data['Piao3'] ? 'Piao3' : (Object.keys(data)[0] || '');
        setSelectedMoldKey((prev) => prev || defaultKey);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Erro ao carregar dados do arquivo JSON.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Hook de Auto-salvamento dos estados do workspace 3D (persiste tudo ao dar F5)
  useEffect(() => {
    try {
      const draft = {
        selectedMoldKey,
        bgColor,
        applyingLanternaId,
        appliedLanternaLabel,
        lanternaLit,
        fogosActive,
        fogosGaiolas,
        fogosPratos,
        fogosBalloonHeightM,
        fogosPratoGapCm,
        fogosParticlesEnabled,
        selectedGaiolaProjectId,
        selectedPratoProjectId,
        biscoitoActive,
        biscoitoDiametroCm,
        biscoitoAlturaCm,
        biscoitoBalloonHeightM,
        cestoActive,
        cestoTopDiametroCm,
        cestoBottomDiametroCm,
        cestoAlturaCm,
        cestoGapCm,
        selectedBiscoitoProjectId,
        biscoitoBojoCordsEnabled,
        biscoitoBojoCordStyle,
        biscoitoBojoCordCount,
        biscoitoBojoDropCm,
        biscoitoBojoCordWidthCm,
        biscoitoBojoCordColor,
        timeOfDay,
        environmentType,
        cameraProjection,
        threeDTab,
        imageDataUrl,
        bannerDataUrl,
        lekDataUrl,
        lekParts,
        lekPartRepeats,
      };
      window.localStorage.setItem('sistema-novo:draft:3d', JSON.stringify(draft));
    } catch {}
  }, [
    selectedMoldKey,
    bgColor,
    applyingLanternaId,
    appliedLanternaLabel,
    lanternaLit,
    fogosActive,
    fogosGaiolas,
    fogosPratos,
    fogosBalloonHeightM,
    fogosPratoGapCm,
    fogosParticlesEnabled,
    selectedGaiolaProjectId,
    selectedPratoProjectId,
    biscoitoActive,
    biscoitoDiametroCm,
    biscoitoAlturaCm,
    biscoitoBalloonHeightM,
    cestoActive,
    cestoTopDiametroCm,
    cestoBottomDiametroCm,
    cestoAlturaCm,
    cestoGapCm,
    selectedBiscoitoProjectId,
    biscoitoBojoCordsEnabled,
    biscoitoBojoCordStyle,
    biscoitoBojoCordCount,
    biscoitoBojoDropCm,
    biscoitoBojoCordWidthCm,
    biscoitoBojoCordColor,
    timeOfDay,
    environmentType,
    cameraProjection,
    threeDTab,
    imageDataUrl,
    bannerDataUrl,
    lekDataUrl,
    lekParts,
    lekPartRepeats,
  ]);

  // Restaura imagens salvas no localStorage (DataURL -> File) ao carregar F5
  useEffect(() => {
    if (draft3D?.imageDataUrl && !imageFile) {
      const restored = dataURLtoFile(draft3D.imageDataUrl, 'balao-textura.png');
      if (restored) setImageFile(restored);
    }
    if (draft3D?.bannerDataUrl && !bannerFile) {
      const restored = dataURLtoFile(draft3D.bannerDataUrl, 'bandeira-textura.png');
      if (restored) setBannerFile(restored);
    }
    if (draft3D?.lekDataUrl && !lekFile) {
      const restored = dataURLtoFile(draft3D.lekDataUrl, 'lek-gomo.png');
      if (restored) setLekFile(restored);
    }
  }, []);

  // Effect A: Mount Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setWebglError(false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x222222);
    sceneRef.current = scene;

    const initialAspect = (container.clientWidth || 1) / (container.clientHeight || 1);
    const camera = new THREE.PerspectiveCamera(45, initialAspect, 0.01, 100);
    camera.position.z = 5;
    cameraRef.current = camera;

    const initialHalfH = 5 * Math.tan(THREE.MathUtils.degToRad(45 / 2));
    const initialHalfW = initialHalfH * initialAspect;
    const orthoCamera = new THREE.OrthographicCamera(
      -initialHalfW,
      initialHalfW,
      initialHalfH,
      -initialHalfH,
      0.1,
      200
    );
    orthoCamera.position.copy(camera.position);
    orthoCamera.lookAt(0, 0, 0);
    orthoCameraRef.current = orthoCamera;

    const initialActiveCamera: THREE.Camera =
      cameraProjectionRef.current === 'orthographic' ? orthoCamera : camera;
    activeCameraRef.current = initialActiveCamera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      setWebglError(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    renderer.setSize(container.clientWidth || 1, container.clientHeight || 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.35;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setWebglError(true);
    };
    const handleContextRestored = () => setWebglError(false);
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const controls = new OrbitControls(initialActiveCamera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.5;
    controlsRef.current = controls;

    const ambLight = new THREE.AmbientLight(0xffffff, 1.2);
    scene.add(ambLight);
    ambientLightRef.current = ambLight;

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
    keyLight.position.set(4, 7, 5);
    scene.add(keyLight);
    keyLightRef.current = keyLight;

    const fillLight = new THREE.DirectionalLight(0xfff8ee, 0.9);
    fillLight.position.set(-5, 4, -4);
    scene.add(fillLight);
    fillLightRef.current = fillLight;

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x556677, 1.0);
    scene.add(hemiLight);
    hemiLightRef.current = hemiLight;

    const dummyGeometry = new THREE.BufferGeometry();

    const fillMesh = new THREE.Mesh(
      dummyGeometry,
      new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.48,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
    );
    scene.add(fillMesh);
    fillMeshRef.current = fillMesh;

    const wireMesh = new THREE.Mesh(
      dummyGeometry,
      new THREE.MeshBasicMaterial({
        color: 0xedc240,
        wireframe: true,
        transparent: true,
        opacity: 0.95,
      })
    );
    wireMesh.visible = false;
    scene.add(wireMesh);
    wireMeshRef.current = wireMesh;

    let rafId = 0;
    clockRef.current.start();
    const animate = () => {
      controls.update();
      const delta = clockRef.current.getDelta();
      fogosParticlesRef.current?.update(delta);
      renderer.render(scene, activeCameraRef.current || camera);
      rafId = requestAnimationFrame(animate);
    };
    animate();

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width === 0 || height === 0) return;
      const nextAspect = width / height;
      renderer.setSize(width, height);
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      const orthoHalfH = Math.abs(orthoCamera.top - orthoCamera.bottom) / 2 || 2.1;
      orthoCamera.left = -orthoHalfH * nextAspect;
      orthoCamera.right = orthoHalfH * nextAspect;
      orthoCamera.top = orthoHalfH;
      orthoCamera.bottom = -orthoHalfH;
      orthoCamera.updateProjectionMatrix();
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();

      if (texMeshRef.current) {
        scene.remove(texMeshRef.current);
        if (texMeshRef.current.material instanceof THREE.Material) {
          texMeshRef.current.material.dispose();
        }
      }

      if (lanternaMeshRef.current) {
        scene.remove(lanternaMeshRef.current);
        lanternaMeshRef.current.geometry.dispose();
        if (lanternaMeshRef.current.material instanceof THREE.Material) {
          lanternaMeshRef.current.material.dispose();
        }
      }
      lanternaTextureRef.current?.dispose();
      if (lanternaGlowMeshRef.current) {
        scene.remove(lanternaGlowMeshRef.current);
        lanternaGlowMeshRef.current.geometry.dispose();
        if (lanternaGlowMeshRef.current.material instanceof THREE.Material) {
          lanternaGlowMeshRef.current.material.dispose();
        }
      }
      lanternaGlowTextureRef.current?.dispose();

      if (bannerGroupRef.current) {
        scene.remove(bannerGroupRef.current);
        disposeHangingBannerGroup(bannerGroupRef.current);
        bannerGroupRef.current = null;
      }

      if (fogosGroupRef.current) {
        scene.remove(fogosGroupRef.current);
        disposeFogosChainGroup(fogosGroupRef.current);
        fogosGroupRef.current = null;
      }
      if (fogosParticlesRef.current) {
        scene.remove(fogosParticlesRef.current.points);
        fogosParticlesRef.current.dispose();
        fogosParticlesRef.current = null;
      }

      fillMesh.material.dispose();
      wireMesh.material.dispose();
      dummyGeometry.dispose();

      if (geometryRef.current) {
        geometryRef.current.dispose();
      }

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      cameraRef.current = null;
      orthoCameraRef.current = null;
      activeCameraRef.current = null;
      controlsRef.current = null;
      fillMeshRef.current = null;
      wireMeshRef.current = null;
      texMeshRef.current = null;
      geometryRef.current = null;
      lanternaMeshRef.current = null;
      lanternaTextureRef.current = null;
    };
  }, []);

  // Alterna projecao da camera entre Perspectiva (mais cheio) e Ortografica (silhueta fiel / fininho, igual tecla 5 do Blender)
  useEffect(() => {
    cameraProjectionRef.current = cameraProjection;
    const persp = cameraRef.current;
    const ortho = orthoCameraRef.current;
    const controls = controlsRef.current;
    const container = containerRef.current;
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
        if (dir.lengthSq() < 1e-6) {
          dir.set(0, 0, 1);
        } else {
          dir.normalize();
        }
        const safeOrthoDist = Math.max(dist, 5.5);
        ortho.left = -halfW;
        ortho.right = halfW;
        ortho.top = halfH;
        ortho.bottom = -halfH;
        ortho.zoom = 1;
        ortho.near = 0.1;
        ortho.far = Math.max(200, safeOrthoDist + 120);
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
      if (dir.lengthSq() < 1e-6) {
        dir.set(0, 0, 1);
      } else {
        dir.normalize();
      }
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

  // Atalho de teclado "5" (teclado normal ou Numpad 5, igual Blender) para alternar Perspectiva <-> Ortografica
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '5' || e.code === 'Numpad5') {
        e.preventDefault();
        setCameraProjection((prev) => (prev === 'perspective' ? 'orthographic' : 'perspective'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Effect Environment: Atualiza o cenário 3D (Céu, Sol/Lua, Estrelas, Cidade, Nuvens)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // 1. Fundo do céu (textura de gradiente procedural ou cor sólida)
    const skyBackground = createSkyTexture(timeOfDay, environmentType, bgColor);
    scene.background = skyBackground;

    // 2. Iluminação dinâmica dependendo do horário do dia (vibrante e sem sombras escuras)
    if (ambientLightRef.current && keyLightRef.current && fillLightRef.current && hemiLightRef.current) {
      if (timeOfDay === 'dia') {
        ambientLightRef.current.color.setHex(0xffffff);
        ambientLightRef.current.intensity = 1.35;
        keyLightRef.current.color.setHex(0xfff8ee);
        keyLightRef.current.intensity = 1.5;
        keyLightRef.current.position.set(4, 7, 5);
        fillLightRef.current.intensity = 0.95;
        hemiLightRef.current.intensity = 1.0;
      } else if (timeOfDay === 'tarde') {
        ambientLightRef.current.color.setHex(0xffebdd);
        ambientLightRef.current.intensity = 1.15;
        keyLightRef.current.color.setHex(0xff9944);
        keyLightRef.current.intensity = 1.6;
        keyLightRef.current.position.set(5, 3, 4);
        fillLightRef.current.intensity = 0.85;
        hemiLightRef.current.intensity = 0.9;
      } else {
        // noite — iluminado e nítido, sem deixar o balão apagado!
        ambientLightRef.current.color.setHex(0xddeeff);
        ambientLightRef.current.intensity = 0.95;
        keyLightRef.current.color.setHex(0x99ccff);
        keyLightRef.current.intensity = 1.25;
        keyLightRef.current.position.set(-3, 6, 4);
        fillLightRef.current.intensity = 0.85;
        hemiLightRef.current.intensity = 0.8;
      }
    }

    // 3. Névoa atmosférica de altitude (FogExp2) que funde o horizonte com o céu
    let fogColor = 0x152542;
    if (timeOfDay === 'dia') fogColor = 0xbfe3f7;
    else if (timeOfDay === 'tarde') fogColor = 0xf7b154;

    if (environmentType !== 'solido') {
      scene.fog = new THREE.FogExp2(fogColor, 0.028);
    } else {
      scene.fog = null;
    }

    // 4. Limpa grupo de cenário anterior
    if (environmentGroupRef.current) {
      scene.remove(environmentGroupRef.current);
      environmentGroupRef.current = null;
    }

    const envGroup = new THREE.Group();

    if (environmentType !== 'solido') {
      // Sol ou Lua 3D
      envGroup.add(buildCelestialBodyGroup(timeOfDay));

      // Estrelas piscantes na noite
      if (timeOfDay === 'noite') {
        envGroup.add(buildStarFieldGroup());
      }

      // Cidade 3D com ruas, morros, casas e prédios
      if (environmentType === 'cidade') {
        envGroup.add(buildTerrainMesh(timeOfDay));
        envGroup.add(buildCityHousesAndBuildingsGroup(timeOfDay));
        envGroup.add(buildCloudClusterGroup(timeOfDay));
      } else if (environmentType === 'nuvens') {
        envGroup.add(buildCloudClusterGroup(timeOfDay));
      }
    }

    scene.add(envGroup);
    environmentGroupRef.current = envGroup;

    return () => {
      if (environmentGroupRef.current) {
        scene.remove(environmentGroupRef.current);
        environmentGroupRef.current = null;
      }
    };
  }, [timeOfDay, environmentType, bgColor]);

  // Cor de fundo do preview 3D (nao e a cor do balao, so o cenario atras dele
  // -- util pra simular fundo escuro/noite igual foto real de balao com luz).
  // Tambem reajusta a cor das cordinhas dos banners pendurados, pra sempre
  // aparecer visivel (preto some num fundo escuro, por exemplo).
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.background = new THREE.Color(bgColor);

    const lineColor = contrastingLineColor(bgColor);
    bannerGroupRef.current?.traverse((obj) => {
      if (obj instanceof THREE.Line && obj.material instanceof THREE.LineBasicMaterial) {
        obj.material.color.setHex(lineColor);
      }
    });
    fogosGroupRef.current?.traverse((obj) => {
      if (obj instanceof THREE.Line && obj.material instanceof THREE.LineBasicMaterial) {
        obj.material.color.setHex(lineColor);
      }
    });
  }, [bgColor]);

  /**
   * (Re)constroi a franja de lanternagem pendurada embaixo do bojo — anel de
   * encaixe no ponto mais LARGO do perfil (fim do bojo/inicio do rabo, igual
   * a foto real de balao com luzinhas penduradas), como um cone levemente
   * alargado (bell/lampshade) puxado pra fora do corpo do balao. Roda de novo
   * sempre que troca de molde (o anel muda de posicao/raio) ou troca/remove o
   * projeto de lanternagem aplicado — nunca mexe no texMesh/imageFile.
   */
  const rebuildLanternaSkirt = useCallback(() => {
    const scene = sceneRef.current;

    if (lanternaMeshRef.current) {
      scene?.remove(lanternaMeshRef.current);
      lanternaMeshRef.current.geometry.dispose();
      if (lanternaMeshRef.current.material instanceof THREE.Material) {
        lanternaMeshRef.current.material.dispose();
      }
      lanternaMeshRef.current = null;
    }
    if (lanternaGlowMeshRef.current) {
      scene?.remove(lanternaGlowMeshRef.current);
      lanternaGlowMeshRef.current.geometry.dispose();
      if (lanternaGlowMeshRef.current.material instanceof THREE.Material) {
        lanternaGlowMeshRef.current.material.dispose();
      }
      lanternaGlowMeshRef.current = null;
    }
    lanternaGlowTextureRef.current?.dispose();
    lanternaGlowTextureRef.current = null;

    const grid = lanternaGridRef.current;
    const points = profilePointsRef.current;
    if (!scene || !grid || points.length < 2) {
      return;
    }

    let maxRadius = 0;
    let ringLocalY = points[0].y;
    let profileArcLength = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x > maxRadius) {
        maxRadius = p.x;
        ringLocalY = p.y;
      }
      if (i > 0) {
        profileArcLength += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
      }
    }
    if (maxRadius <= 0 || profileArcLength <= 0) {
      return;
    }

    const ringWorldY = yOffsetRef.current + ringLocalY;

    // Cilindro reto vertical pendurado exatamente da reta do bojo (equador mais largo) para baixo
    const cylRadius = maxRadius * 1.015;
    const circumference = 2 * Math.PI * cylRadius;

    // Escala real baseada no tamanho do balao (comprimento de gomo em metros):
    // 1 cm real = profileArcLength / (tamanhoBalaoM * 100) em unidades 3D
    const balloonSizeCm = Math.max(100, (lanternaBalloonHeightM || 12) * 100);
    const worldPerCm = profileArcLength / balloonSizeCm;
    const spacingCm = Math.max(1, grid.distanciaVerticalCm || 30);
    const realSkirtHeightCm = Math.max(1, grid.gridHeight) * spacingCm;
    const skirtHeight = realSkirtHeightCm * worldPerCm;

    // Gera a textura da grade de lanternas na proporcao fisica EXATA do cilindro
    // para que nenhuma lanterna fique esticada nem distorcida!
    const cellWWorld = circumference / Math.max(1, grid.gridWidth);
    const cellHWorld = skirtHeight / Math.max(1, grid.gridHeight);
    const cellAspect = cellHWorld / Math.max(1e-5, cellWWorld);

    let pxW = Math.max(22, Math.min(56, Math.floor(4096 / Math.max(1, grid.gridWidth))));
    let pxH = Math.max(22, Math.round(pxW * cellAspect));
    if (pxH * grid.gridHeight > 4096) {
      const shrink = 4096 / (pxH * grid.gridHeight);
      pxH = Math.max(12, Math.floor(pxH * shrink));
      pxW = Math.max(12, Math.floor(pxW * shrink));
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, grid.gridWidth * pxW);
    canvas.height = Math.max(1, grid.gridHeight * pxH);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Malha bem fininha (estilo linha de barbante) para nao engrossar sobre as lanternas
    if (lanternaShowWireGrid) {
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.lineWidth = Math.max(0.8, Math.min(pxW, pxH) * 0.022);
      ctx.beginPath();
      for (let x = 0; x <= grid.gridWidth; x++) {
        const px = Math.min(canvas.width - 0.5, x * pxW + 0.5);
        ctx.moveTo(px, 0);
        ctx.lineTo(px, canvas.height);
      }
      for (let y = 0; y <= grid.gridHeight; y++) {
        const py = Math.min(canvas.height - 0.5, y * pxH + 0.5);
        ctx.moveTo(0, py);
        ctx.lineTo(canvas.width, py);
      }
      ctx.stroke();
    }

    let glowCanvas: HTMLCanvasElement | null = null;
    let glowCtx: CanvasRenderingContext2D | null = null;
    if (lanternaLit) {
      glowCanvas = document.createElement('canvas');
      glowCanvas.width = canvas.width;
      glowCanvas.height = canvas.height;
      glowCtx = glowCanvas.getContext('2d');
    }

    // Desenha cada lanterna sem distorcao (lanterninha em 3 degraus ou redondinha igual LED)
    const iconUnit = Math.min(pxW, pxH);
    const tierTopW = Math.max(9, Math.round(iconUnit * 0.78));
    const tierTotalH = Math.max(7, Math.round(iconUnit * 0.66));
    const tier1H = Math.max(2, Math.round(tierTotalH * 0.24));
    const tier2W = Math.max(5, Math.round(tierTopW * 0.66));
    const tier2H = Math.max(3, Math.round(tierTotalH * 0.50));
    const tier3W = Math.max(3, Math.round(tierTopW * 0.34));
    const tier3H = Math.max(2, tierTotalH - tier1H - tier2H);
    const ledRadius = Math.max(3.2, iconUnit * 0.34);
    const haloRadius = Math.max(10, iconUnit * 0.54);

    const paintHalo = (gx: number, gy: number, rgb: { r: number; g: number; b: number }) => {
      if (!glowCtx) return;
      const grad = glowCtx.createRadialGradient(gx, gy, 0.5, gx, gy, haloRadius);
      grad.addColorStop(0, 'rgba(255, 252, 230, 0.92)');
      grad.addColorStop(0.28, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.78)`);
      grad.addColorStop(0.65, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`);
      grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
      glowCtx.fillStyle = grad;
      glowCtx.beginPath();
      glowCtx.arc(gx, gy, haloRadius, 0, Math.PI * 2);
      glowCtx.fill();
    };

    for (let y = 0; y < grid.gridHeight; y++) {
      for (let x = 0; x < grid.gridWidth; x++) {
        const hex = grid.colors[y * grid.gridWidth + x];
        if (!hex || hex.toLowerCase() === '#000000') continue;
        const cx = x * pxW + pxW / 2;
        const cy = y * pxH + pxH / 2;
        const rgb = hexToRgb(hex);

        if (lanternaLit && glowCtx) {
          paintHalo(cx, cy, rgb);
          if (x === 0) paintHalo(cx + canvas.width, cy, rgb);
          if (x === grid.gridWidth - 1) paintHalo(cx - canvas.width, cy, rgb);
        }

        if (lanternaShape === 'led') {
          ctx.save();
          ctx.globalAlpha = lanternaLit ? 0.58 : 0.36;
          ctx.strokeStyle = lanternaLit ? '#fef9c3' : hex;
          ctx.lineWidth = Math.max(1.1, ledRadius * 0.24);
          ctx.beginPath();
          ctx.arc(cx, cy, ledRadius * 1.12, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = hex;
          ctx.beginPath();
          ctx.arc(cx, cy, ledRadius, 0, Math.PI * 2);
          ctx.fill();

          if (lanternaLit) {
            const innerGrad = ctx.createRadialGradient(cx, cy, 0.2, cx, cy, ledRadius * 0.92);
            innerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
            innerGrad.addColorStop(0.45, 'rgba(254, 240, 138, 0.72)');
            innerGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = innerGrad;
            ctx.beginPath();
            ctx.arc(cx, cy, ledRadius * 0.92, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
            ctx.beginPath();
            ctx.arc(cx - ledRadius * 0.14, cy - ledRadius * 0.14, ledRadius * 0.38, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Desenho classico em 3 degraus: aba larga no topo, corpo medio no meio e base fina embaixo
          ctx.fillStyle = hex;
          const y0 = Math.round(cy - tierTotalH / 2);
          ctx.fillRect(Math.round(cx - tierTopW / 2), y0, tierTopW, tier1H);
          ctx.fillRect(Math.round(cx - tier2W / 2), y0 + tier1H, tier2W, tier2H);
          ctx.fillRect(Math.round(cx - tier3W / 2), y0 + tier1H + tier2H, tier3W, tier3H);

          // Chama / brilho interno iluminando o centro da lanterninha acesa
          if (lanternaLit) {
            const flameY = y0 + tier1H + tier2H * 0.52;
            const flameGrad = ctx.createRadialGradient(cx, flameY, 0.2, cx, flameY, Math.max(3, tier2W * 0.62));
            flameGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
            flameGrad.addColorStop(0.48, 'rgba(254, 249, 195, 0.78)');
            flameGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = flameGrad;
            ctx.beginPath();
            ctx.arc(cx, flameY, Math.max(3, tier2W * 0.62), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    lanternaTextureRef.current?.dispose();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.anisotropy = rendererRef.current ? rendererRef.current.capabilities.getMaxAnisotropy() : 16;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    lanternaTextureRef.current = texture;

    const skirtGeometry = new THREE.CylinderGeometry(cylRadius, cylRadius, skirtHeight, 72, 1, true);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: THREE.DoubleSide,
      alphaTest: 0.08,
    });

    const mesh = new THREE.Mesh(skirtGeometry, material);
    mesh.position.y = ringWorldY - skirtHeight / 2;
    scene.add(mesh);
    lanternaMeshRef.current = mesh;

    if (lanternaLit && glowCanvas) {
      const glowTexture = new THREE.CanvasTexture(glowCanvas);
      glowTexture.colorSpace = THREE.SRGBColorSpace;
      glowTexture.wrapS = THREE.RepeatWrapping;
      glowTexture.wrapT = THREE.ClampToEdgeWrapping;
      glowTexture.minFilter = THREE.LinearFilter;
      glowTexture.magFilter = THREE.LinearFilter;
      glowTexture.needsUpdate = true;
      lanternaGlowTextureRef.current = glowTexture;

      const glowMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(cylRadius * 1.006, cylRadius * 1.006, skirtHeight, 72, 1, true),
        new THREE.MeshBasicMaterial({
          map: glowTexture,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      glowMesh.position.y = ringWorldY - skirtHeight / 2;
      scene.add(glowMesh);
      lanternaGlowMeshRef.current = glowMesh;
    }
  }, [lanternaBalloonHeightM, lanternaShowWireGrid, lanternaShape, lanternaLit]);

  // Effect B: Rebuild geometry when selectedMoldKey or data changes
  useEffect(() => {
    const fillMesh = fillMeshRef.current;
    const wireMesh = wireMeshRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const container = containerRef.current;
    if (!fillMesh || !wireMesh || !scene || !camera || !controls || !currentData || !selectedMoldKey) return;

    const g = currentData[selectedMoldKey];
    if (!g) return;

    if (container && container.clientWidth > 0 && container.clientHeight > 0) {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
    }

    const srcX = g.perimeter;
    const srcY = g.heightAcum;

    let points: THREE.Vector2[] = [];
    for (let i = 0; i < srcX.length; i++) {
      points.push(new THREE.Vector2(srcX[i] / (2 * Math.PI), srcY[i]));
    }

    const rawH = points[points.length - 1].y;
    const rawR = Math.max(...points.map((p) => p.x));
    const norm = 2.0 / Math.max(rawH, rawR * 2);
    points = points.map((p) => new THREE.Vector2(p.x * norm, p.y * norm));

    const yOffset = -rawH * norm / 2;
    yOffsetRef.current = yOffset;
    const smoothPoints = smoothLatheProfile(points, 120);
    profilePointsRef.current = smoothPoints;

    const geometry = new THREE.LatheGeometry(smoothPoints, 128);

    if (geometryRef.current) {
      geometryRef.current.dispose();
    }
    geometryRef.current = geometry;

    fillMesh.geometry = geometry;
    fillMesh.position.y = yOffset;

    wireMesh.geometry = geometry;
    wireMesh.position.y = yOffset;

    if (texMeshRef.current) {
      texMeshRef.current.geometry = geometry;
      texMeshRef.current.position.y = yOffset;
    }

    const sphere = geometry.boundingSphere;
    if (sphere && sphere.radius > 0) {
      const fovRad = (camera.fov * Math.PI) / 180;
      // Fogos atira faisca pro lado, bem pra fora do raio do balao -- com
      // fogos ligado, afasta mais a camera de partida pra caber o jato
      // inteiro no enquadramento padrao (o usuario ainda pode dar zoom).
      const margin = fogosActive ? 2.1 : 1.4;
      const distance = (sphere.radius / Math.sin(fovRad / 2)) * margin;
      camera.position.set(sphere.center.x, sphere.center.y + sphere.radius * 0.25, sphere.center.z + distance);
      camera.near = Math.max(0.01, distance - sphere.radius * 3);
      camera.far = distance + sphere.radius * 3;
      camera.updateProjectionMatrix();

      const ortho = orthoCameraRef.current;
      if (ortho) {
        const aspect =
          container && container.clientWidth > 0 && container.clientHeight > 0
            ? container.clientWidth / container.clientHeight
            : camera.aspect || 1;
        const halfH = distance * Math.tan(fovRad / 2);
        const halfW = halfH * aspect;
        const dir = camera.position.clone().sub(sphere.center);
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
        else dir.normalize();
        const safeOrthoDist = Math.max(distance, 5.5);
        ortho.left = -halfW;
        ortho.right = halfW;
        ortho.top = halfH;
        ortho.bottom = -halfH;
        ortho.zoom = 1;
        ortho.near = 0.1;
        ortho.far = Math.max(200, safeOrthoDist + 120);
        ortho.position.copy(sphere.center).addScaledVector(dir, safeOrthoDist);
        ortho.lookAt(sphere.center);
        ortho.updateProjectionMatrix();
      }

      controls.target.copy(sphere.center);
      controls.update();
    }

    // Molde trocado = anel de encaixe (ponto mais largo do perfil) mudou de
    // posicao/raio -- reconstroi a franja de lanternagem (se tiver alguma
    // aplicada) pro anel novo.
    rebuildLanternaSkirt();
  }, [selectedMoldKey, currentData, rebuildLanternaSkirt, fogosActive]);

  // Effect C: Reload texture when imageFile changes
  useEffect(() => {
    const scene = sceneRef.current;
    const fillMesh = fillMeshRef.current;
    const wireMesh = wireMeshRef.current;
    if (!scene || !fillMesh || !wireMesh) return;

    if (!imageFile) {
      if (texMeshRef.current) {
        scene.remove(texMeshRef.current);
        if (texMeshRef.current.material instanceof THREE.Material) {
          texMeshRef.current.material.dispose();
        }
        texMeshRef.current = null;
      }
      fillMesh.visible = !lekPartUrls.some((u) => !!u);
      wireMesh.visible = false;
      setShowingTex(false);
      return;
    }

    setImageError(null);
    const url = URL.createObjectURL(imageFile);
    const loader = new THREE.TextureLoader();
    let cancelled = false;

    loader.load(
      url,
      (texture) => {
        if (cancelled) {
          texture.dispose();
          URL.revokeObjectURL(url);
          return;
        }
        texture.wrapS = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        if (rendererRef.current) {
          texture.anisotropy = rendererRef.current.capabilities.getMaxAnisotropy();
        }

        const mat = new THREE.MeshStandardMaterial({
          map: texture,
          side: THREE.DoubleSide,
          roughness: 0.42,
          metalness: 0.02,
        });

        if (texMeshRef.current) {
          scene.remove(texMeshRef.current);
          if (texMeshRef.current.material instanceof THREE.Material) {
            texMeshRef.current.material.dispose();
          }
        }

        if (geometryRef.current) {
          const texMesh = new THREE.Mesh(geometryRef.current, mat);
          texMesh.position.y = fillMesh.position.y;
          scene.add(texMesh);
          texMeshRef.current = texMesh;

          fillMesh.visible = false;
          wireMesh.visible = false;
          setShowingTex(true);
        }

        URL.revokeObjectURL(url);
      },
      undefined,
      () => {
        if (cancelled) return;
        setImageError('Não foi possível carregar essa imagem.');
        URL.revokeObjectURL(url);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [imageFile, selectedMoldKey, currentData, lekPartUrls]);

  // Effect C2: processa o LEK cru -> PNG recortado (fundo branco removido).
  // Roda quando o arquivo do lek ou a tolerancia (ajuste manual) muda.
  useEffect(() => {
    if (!lekFile) {
      setLekCutoutUrl(null);
      setLekError(null);
      return;
    }
    let cancelled = false;
    setLekProcessing(true);
    setLekError(null);
    const url = URL.createObjectURL(lekFile);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (cancelled) return;
      const cut = makeLekCutoutDataUrl(img, lekTolerance);
      if (cancelled) return;
      if (cut) {
        setLekCutoutUrl(cut);
      } else {
        setLekError('Não foi possível recortar esse lek. Tente outra imagem.');
      }
      setLekProcessing(false);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      if (cancelled) return;
      setLekError('Não foi possível carregar essa imagem.');
      setLekProcessing(false);
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [lekFile, lekTolerance]);

  // Effect C3: aplica o lek no balao em N BANDAS (uma por parte) — base clara
  // opaca (corpo do balao) + cada parte na sua banda, com sua propria
  // repeticao. Parte 0 (boca) fica no topo, ultima (bico) embaixo. Reconstroi
  // quando as texturas/partes, as repeticoes ou o molde mudam.
  useEffect(() => {
    const scene = sceneRef.current;
    const fillMesh = fillMeshRef.current;
    const wireMesh = wireMeshRef.current;
    if (!scene || !fillMesh || !wireMesh) return;

    const cleanup = () => {
      lekPartMeshesRef.current.forEach((mesh) => {
        if (!mesh) return;
        scene.remove(mesh);
        mesh.geometry.dispose();
        const m = mesh.material;
        if (m instanceof THREE.MeshStandardMaterial) m.map?.dispose();
        if (m instanceof THREE.Material) m.dispose();
      });
      lekPartMeshesRef.current = [];
      if (lekBaseMeshRef.current) {
        scene.remove(lekBaseMeshRef.current);
        if (lekBaseMeshRef.current.material instanceof THREE.Material) {
          lekBaseMeshRef.current.material.dispose();
        }
        lekBaseMeshRef.current = null;
      }
    };

    cleanup();

    const points = profilePointsRef.current;
    const urls = lekPartUrls;
    const nParts = urls.length;
    const hasAny = urls.some((u) => !!u);
    if (!hasAny || !geometryRef.current || points.length < 2) {
      if (!imageFile) {
        fillMesh.visible = true;
      }
      wireMesh.visible = false;
      return;
    }

    const yOffset = yOffsetRef.current;
    const reps = lekPartRepeats ?? [];

    // Base opaca clara = "papel" do balao aparecendo onde o fundo foi recortado.
    const baseMesh = new THREE.Mesh(
      geometryRef.current,
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        side: THREE.DoubleSide,
        roughness: 0.55,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      })
    );
    baseMesh.position.y = yOffset;
    scene.add(baseMesh);
    lekBaseMeshRef.current = baseMesh;

    // Divide o perfil em N bandas (de baixo pra cima).
    const bands = splitProfileIntoBands(points, nParts);
    if (bands.length !== nParts) return;

    fillMesh.visible = false;
    wireMesh.visible = false;
    lekPartMeshesRef.current = new Array(nParts).fill(null);

    const loader = new THREE.TextureLoader();
    let cancelled = false;

    urls.forEach((url, partIndex) => {
      if (!url) return;
      // parte 0 (bico, ponta de cima) => banda mais de cima (bands[nParts-1-partIndex])
      const bandPoints = bands[nParts - 1 - partIndex];
      if (!bandPoints) return;
      const rep = Math.max(1, Math.min(60, Math.round(reps[partIndex] ?? 4)));
      loader.load(url, (texture) => {
        if (cancelled) {
          texture.dispose();
          return;
        }
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.repeat.set(rep, 1);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        if (rendererRef.current) {
          texture.anisotropy = rendererRef.current.capabilities.getMaxAnisotropy();
        }
        const geo = new THREE.LatheGeometry(bandPoints, 128);
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            map: texture,
            transparent: true,
            alphaTest: 0.5,
            side: THREE.DoubleSide,
            roughness: 0.42,
            metalness: 0.02,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          })
        );
        mesh.position.y = yOffset;
        scene.add(mesh);
        lekPartMeshesRef.current[partIndex] = mesh;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [lekPartUrls, lekPartRepeats, selectedMoldKey, currentData, imageFile]);

  /**
   * Effect D: Bandeira/Painel/Letreiro pendurado embaixo do balao — os 3 sao
   * o mesmo formato de imagem, entao usam 1 slot so. So importa uma imagem
   * qualquer (sem projeto salvo), reconstroi quando a imagem OU o molde muda
   * (a ponta de baixo do balao muda de posicao quando troca de molde). Roda
   * depois do Effect B (nessa ordem no arquivo), entao
   * profilePointsRef/yOffsetRef ja estao atualizados.
   */
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (bannerGroupRef.current) {
      scene.remove(bannerGroupRef.current);
      disposeHangingBannerGroup(bannerGroupRef.current);
      bannerGroupRef.current = null;
    }
    if (!bannerFile) return;

    setBannerError(null);
    let cancelled = false;
    const url = URL.createObjectURL(bannerFile);
    new THREE.TextureLoader().load(
      url,
      (texture) => {
        URL.revokeObjectURL(url);
        if (cancelled) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        const points = profilePointsRef.current;
        if (points.length === 0) {
          texture.dispose();
          return;
        }
        const totalHeight = Math.max(0.001, points[points.length - 1].y - points[0].y);
        const tipWorldY = yOffsetRef.current + points[0].y;
        const group = buildHangingBannerGroup(texture, tipWorldY, totalHeight, contrastingLineColor(bgColor));
        scene.add(group);
        bannerGroupRef.current = group;
      },
      undefined,
      () => {
        if (!cancelled) {
          setBannerError('Nao foi possivel carregar essa imagem.');
        }
        URL.revokeObjectURL(url);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [bannerFile, selectedMoldKey, currentData]);

  /**
   * Effect E: Fogos (corrente de gaiolas/pratos + faisca continua) pendurado
   * embaixo do balao — reconstroi quando ligado/desligado, quando muda a
   * quantidade de gaiolas/pratos, ou quando troca de molde (a ponta de baixo
   * muda de posicao). Sem imagem nenhuma envolvida, so geometria parametrica.
   */
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (fogosGroupRef.current) {
      scene.remove(fogosGroupRef.current);
      disposeFogosChainGroup(fogosGroupRef.current);
      fogosGroupRef.current = null;
    }
    if (fogosParticlesRef.current) {
      scene.remove(fogosParticlesRef.current.points);
      fogosParticlesRef.current.dispose();
      fogosParticlesRef.current = null;
    }
    if (!fogosActive) return;

    const points = profilePointsRef.current;
    if (points.length === 0) return;

    const totalHeight = Math.max(0.001, points[points.length - 1].y - points[0].y);
    const tipWorldY = yOffsetRef.current + points[0].y;
    const mouthRadius = points[0].x;
    const gaiolaProj =
      selectedGaiolaProjectId != null
        ? gaiolaPratoProjects.find((p) => p.id === selectedGaiolaProjectId && p.tipo === 'gaiola') ?? null
        : null;
    const pratoProj =
      selectedPratoProjectId != null
        ? gaiolaPratoProjects.find((p) => p.id === selectedPratoProjectId && p.tipo === 'prato') ?? null
        : null;
    const { group, bottomWorldY } = buildFogosChainGroup(
      fogosGaiolas,
      fogosPratos,
      tipWorldY,
      totalHeight,
      mouthRadius,
      fogosBalloonHeightM,
      fogosPratoGapCm,
      contrastingLineColor(bgColor),
      { gaiolaProject: gaiolaProj, pratoProject: pratoProj }
    );
    scene.add(group);
    fogosGroupRef.current = group;

    if (fogosParticlesEnabled) {
      const particles = createFireworkParticleSystem(totalHeight);
      particles.points.position.set(0, bottomWorldY, 0);
      scene.add(particles.points);
      fogosParticlesRef.current = particles;
    }
  }, [
    fogosActive,
    fogosGaiolas,
    fogosPratos,
    fogosBalloonHeightM,
    fogosPratoGapCm,
    fogosParticlesEnabled,
    selectedGaiolaProjectId,
    selectedPratoProjectId,
    gaiolaPratoProjects,
    selectedMoldKey,
    currentData,
    bgColor,
    surfaceOverlayTick,
  ]);

  /**
   * Effect F: Biscoito de Golfier (+ Cesto de Golfier Copo) acoplado na boca do balao 3D
   */
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (biscoitoGroupRef.current) {
      scene.remove(biscoitoGroupRef.current);
      disposeThreeObjectTree(biscoitoGroupRef.current);
      biscoitoGroupRef.current = null;
    }

    if (!biscoitoActive && !cestoActive && !biscoitoBojoCordsEnabled) return;

    const points = profilePointsRef.current;
    if (points.length === 0) return;

    const totalHeight = Math.max(0.001, points[points.length - 1].y - points[0].y);
    const balloonTotalCm = Math.max(100, biscoitoBalloonHeightM * 100);
    const cmToWorld = totalHeight / balloonTotalCm;
    const tipWorldY = yOffsetRef.current + points[0].y;
    const mouthRadius = points[0].x;
    const wrapperGroup = new THREE.Group();

    if (biscoitoActive || cestoActive) {
      const biscoitoProj =
        selectedBiscoitoProjectId != null
          ? gaiolaPratoProjects.find((p) => p.id === selectedBiscoitoProjectId && p.tipo === 'biscoito') ?? null
          : null;

      const effectiveMode: 'full' | 'biscoito_only' | 'cesto_only' =
        biscoitoActive && cestoActive ? 'full' : biscoitoActive ? 'biscoito_only' : 'cesto_only';

      const group = buildBiscoitoAndCesto3DGroup({
        tipWorldY,
        mouthRadius,
        diameterCm: biscoitoDiametroCm,
        heightCm: biscoitoAlturaCm,
        cmToWorld,
        designState: biscoitoProj?.state ?? null,
        lineColor: contrastingLineColor(bgColor),
        mode: effectiveMode,
        attachToMouth: true,
        defaultCestoConfig: {
          cestoTopDiametroCm: Math.max(8, cestoTopDiametroCm || 42),
          cestoBottomDiametroCm: Math.max(6, cestoBottomDiametroCm || 28),
          cestoAlturaCm: Math.max(8, cestoAlturaCm || 38),
          cestoGapCm: Math.max(4, cestoGapCm || 22),
        },
      });
      wrapperGroup.add(group);
    }

    if (biscoitoBojoCordsEnabled) {
      let bojoPt = points[0];
      for (const pt of points) {
        if (pt.x > bojoPt.x) bojoPt = pt;
      }
      const bojoWorldY = yOffsetRef.current + bojoPt.y;
      const bojoRadiusWorld = Math.max(mouthRadius * 1.1, bojoPt.x);
      const effBiscoitoR = biscoitoActive
        ? Math.max(mouthRadius * 1.15, (Math.max(10, biscoitoDiametroCm) / 2) * cmToWorld)
        : Math.max(0.02, mouthRadius);
      const effBiscoitoH = biscoitoActive ? Math.max(0.04, Math.max(2, biscoitoAlturaCm) * cmToWorld) : 0;
      const cordsGroup = buildBojoToBiscoitoCordsGroup({
        bojoY: bojoWorldY,
        bojoRadius: bojoRadiusWorld,
        biscoitoTopY: tipWorldY,
        biscoitoBottomY: tipWorldY - effBiscoitoH,
        biscoitoRadius: effBiscoitoR,
        dropBelowBiscoitoWorld: Math.max(0, biscoitoBojoDropCm || 0) * cmToWorld,
        cordCount: biscoitoBojoCordCount,
        cordColor: biscoitoBojoCordColor,
        cmToWorld,
        attachToMouthOnly: !biscoitoActive,
        cordStyle: biscoitoBojoCordStyle,
        cordWidthCm: biscoitoBojoCordWidthCm,
      });
      wrapperGroup.add(cordsGroup);
    }

    scene.add(wrapperGroup);
    biscoitoGroupRef.current = wrapperGroup;

    return () => {
      if (biscoitoGroupRef.current) {
        scene.remove(biscoitoGroupRef.current);
        disposeThreeObjectTree(biscoitoGroupRef.current);
        biscoitoGroupRef.current = null;
      }
    };
  }, [
    biscoitoActive,
    biscoitoDiametroCm,
    biscoitoAlturaCm,
    biscoitoBalloonHeightM,
    cestoActive,
    cestoTopDiametroCm,
    cestoBottomDiametroCm,
    cestoAlturaCm,
    cestoGapCm,
    selectedBiscoitoProjectId,
    biscoitoBojoCordsEnabled,
    biscoitoBojoCordStyle,
    biscoitoBojoCordCount,
    biscoitoBojoDropCm,
    biscoitoBojoCordWidthCm,
    biscoitoBojoCordColor,
    gaiolaPratoProjects,
    selectedMoldKey,
    currentData,
    bgColor,
    surfaceOverlayTick,
  ]);

  const handleImageChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setImageFile(file);
    event.target.value = '';

    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => setImageDataUrl(e.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setImageDataUrl(null);
    }
  }, []);

  const handleBannerFileChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setBannerFile(file);
    if (file) {
      setFogosActive(false);
      const reader = new FileReader();
      reader.onload = (e) => setBannerDataUrl(e.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setBannerDataUrl(null);
    }
    event.target.value = '';
  }, []);

  const handleLekChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setLekFile(file);
    // Lek novo = zera as grades/repeticoes/texturas anteriores.
    setLekParts(null);
    setLekPartRepeats(null);
    setLekPartUrls([]);
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => setLekDataUrl(e.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setLekDataUrl(null);
    }
    event.target.value = '';
  }, []);

  const handleRemoveLek = useCallback(() => {
    setLekFile(null);
    setLekDataUrl(null);
    setLekCutoutUrl(null);
    setLekError(null);
    setLekParts(null);
    setLekPartRepeats(null);
    setLekPartUrls([]);
  }, []);

  // Callbacks do editor de partes
  const handleLekConfigChange = useCallback((parts: WarpGrid[], repeats: number[]) => {
    setLekParts(parts);
    setLekPartRepeats(repeats);
    // Garante o array de urls do tamanho certo (preenchido pelo onWarpedChange).
    setLekPartUrls((prev) => {
      const next = parts.map((_, i) => prev[i] ?? null);
      return next;
    });
  }, []);

  const handleLekWarpedChange = useCallback((index: number, url: string | null) => {
    setLekPartUrls((prev) => {
      const next = prev.slice();
      while (next.length <= index) next.push(null);
      next[index] = url;
      return next;
    });
  }, []);

  const pendingBiscoitoSyncIdRef = useRef<number | null>(null);

  const applyBiscoitoProjectDims = useCallback((proj: GaiolaPratoProject | null | undefined) => {
    const cfg = proj?.state?.biscoitoConfig;
    if (!cfg) return;
    setBiscoitoDiametroCm(Math.round(cfg.diametroBiscoitoCm));
    setBiscoitoAlturaCm(Math.round(cfg.alturaBiscoitoCm));
    setCestoTopDiametroCm(Math.round(cfg.cestoTopDiametroCm || 42));
    setCestoBottomDiametroCm(Math.round(cfg.cestoBottomDiametroCm || 28));
    setCestoAlturaCm(Math.round(cfg.cestoAlturaCm || 38));
    setCestoGapCm(Math.round(cfg.cestoGapCm || 22));
    if (cfg.biscoitoVisible === false && cfg.cestoEnabled) {
      setThreeDTab('cesto');
      setCestoActive(true);
      setBiscoitoActive(false);
    } else {
      setThreeDTab('biscoito');
      setBiscoitoActive(true);
      setCestoActive(Boolean(cfg.cestoEnabled));
    }
  }, []);

  const handleRefreshGaiolaPrato = useCallback(() => {
    if (!token) return;
    setLoadingGaiolaPrato(true);
    api
      .listGaiolaPratoProjects(token)
      .then((res) => {
        setGaiolaPratoProjects(res.data);
        res.data.forEach((p) => {
          if (p.state?.surfaceOverlays) {
            void preloadStateSurfaceOverlays(p.state, token);
          }
        });
        if (pendingBiscoitoSyncIdRef.current != null) {
          const matched = res.data.find((p) => p.id === pendingBiscoitoSyncIdRef.current && p.tipo === 'biscoito');
          if (matched) {
            applyBiscoitoProjectDims(matched);
            pendingBiscoitoSyncIdRef.current = null;
          }
        }
      })
      .catch(() => {})
      .finally(() => setLoadingGaiolaPrato(false));
  }, [token, applyBiscoitoProjectDims]);

  useEffect(() => {
    handleRefreshGaiolaPrato();
  }, [handleRefreshGaiolaPrato]);

  useEffect(() => {
    if (!initialFogosSelection) return;
    if (initialFogosSelection.tipo === 'biscoito') {
      pendingBiscoitoSyncIdRef.current = initialFogosSelection.id;
      const matched = gaiolaPratoProjects.find((p) => p.id === initialFogosSelection.id && p.tipo === 'biscoito');
      if (matched) {
        applyBiscoitoProjectDims(matched);
      } else {
        setThreeDTab('biscoito');
        setBiscoitoActive(true);
      }
      setSelectedBiscoitoProjectId(initialFogosSelection.id);
    } else {
      setThreeDTab('fogos');
      setFogosActive(true);
      setBannerFile(null);
      if (initialFogosSelection.tipo === 'gaiola') {
        setSelectedGaiolaProjectId(initialFogosSelection.id);
        if (fogosGaiolas < 1) setFogosGaiolas(1);
      } else {
        setSelectedPratoProjectId(initialFogosSelection.id);
        if (fogosPratos < 5) setFogosPratos(10);
      }
    }
    handleRefreshGaiolaPrato();
    onInitialFogosSelectionConsumed?.();
  }, [initialFogosSelection, onInitialFogosSelectionConsumed, handleRefreshGaiolaPrato, applyBiscoitoProjectDims, fogosGaiolas, fogosPratos, gaiolaPratoProjects]);

  const handleOpenLanternaPicker = useCallback(() => {
    setShowLanternaPicker(true);
    if (!token) {
      return;
    }
    setLoadingLanternaProjects(true);
    setLanternaPickerError(null);
    api
      .listLanternaProjects(token)
      .then((res) => setLanternaProjects(res.data))
      .catch((err) => {
        setLanternaPickerError(err instanceof ApiError ? err.message : 'Nao foi possivel carregar os projetos.');
      })
      .finally(() => setLoadingLanternaProjects(false));
  }, [token]);

  const handleApplyLanternaProject = useCallback(
    async (project: LanternaProject) => {
      setApplyingLanternaId(project.id);
      setLanternaPickerError(null);
      try {
        const { colors, gridWidth, gridHeight } = project.state;
        lanternaGridRef.current = {
          colors,
          gridWidth,
          gridHeight,
          distanciaVerticalCm: project.state.distanciaVerticalCm ?? 30,
        };
        setLanternaSpacingCmInfo(project.state.distanciaVerticalCm ?? 30);
        setLanternaRowsInfo(gridHeight);
        rebuildLanternaSkirt();

        setAppliedLanternaLabel(project.nome);
        setShowLanternaPicker(false);
      } catch (err) {
        setLanternaPickerError(err instanceof Error ? err.message : 'Nao foi possivel aplicar esse projeto.');
      } finally {
        setApplyingLanternaId(null);
      }
    },
    [rebuildLanternaSkirt]
  );

  const handleRemoveLanterna = useCallback(() => {
    lanternaGridRef.current = null;
    lanternaTextureRef.current?.dispose();
    lanternaTextureRef.current = null;
    lanternaGlowTextureRef.current?.dispose();
    lanternaGlowTextureRef.current = null;
    rebuildLanternaSkirt();
    setAppliedLanternaLabel(null);
    setLanternaSpacingCmInfo(null);
    setLanternaRowsInfo(0);
  }, [rebuildLanternaSkirt]);

  const handleToggleWireframe = useCallback(() => {
    const nextShowing = !showingTex;
    setShowingTex(nextShowing);

    const fillMesh = fillMeshRef.current;
    const wireMesh = wireMeshRef.current;
    const texMesh = texMeshRef.current;

    if (fillMesh) {
      fillMesh.visible = !nextShowing && !lekPartUrls.some((u) => !!u);
    }
    if (wireMesh) {
      wireMesh.visible = false;
    }
    if (texMesh) {
      texMesh.visible = nextShowing;
    }
  }, [showingTex, lekPartUrls]);

  const handleDownloadImage = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const currentMold = allModels.find((m) => m.key === selectedMoldKey);
    const filename = currentMold ? currentMold.name.replace(/\s+/g, '-').toLowerCase() : 'modelo-3d';
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${filename}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, [allModels, selectedMoldKey]);

  const handleDownloadVideo = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer || isRecording) return;

    const canvas = renderer.domElement;

    const currentMold = allModels.find((m) => m.key === selectedMoldKey);
    const filename = currentMold ? currentMold.name.replace(/\s+/g, '-').toLowerCase() : 'modelo-3d';

    // Nao entrega o arquivo direto: guarda o video pronto e mostra o botao
    // "Salvar / Enviar video". No celular o salvamento SO funciona por um toque
    // fresco do usuario (Web Share), por isso a entrega vira uma segunda etapa.
    const stashVideo = (blob: Blob, ext: string) => {
      setRecordedVideo({ blob, ext, name: `video-${filename}.${ext}` });
    };

    // CAMINHO PRINCIPAL: MP4/H.264 de verdade (faststart) via WebCodecs — abre
    // em iPhone, Android, WhatsApp e Windows. So cai no MediaRecorder abaixo se
    // o navegador nao tiver WebCodecs.
    if (hasWebCodecs()) {
      setRecordedVideo(null);
      setIsRecording(true);
      setRecordingSecondsLeft(10);
      recordCanvasToMp4(canvas, 10, 30, (left) => setRecordingSecondsLeft(left))
        .then((blob) => {
          stashVideo(blob, 'mp4');
          setIsRecording(false);
        })
        .catch((err) => {
          console.error('Falha no MP4 (WebCodecs), tentando MediaRecorder:', err);
          setIsRecording(false);
          startMediaRecorder();
        });
      return;
    }

    setRecordedVideo(null);
    startMediaRecorder();

    function startMediaRecorder() {
    let stream: MediaStream;
    try {
      stream = (canvas as any).captureStream ? (canvas as any).captureStream(30) : (canvas as any).mozCaptureStream(30);
    } catch (e) {
      alert('Não foi possível capturar o vídeo do canvas neste navegador.');
      return;
    }

    // MP4/H.264 PRIMEIRO — é o que abre em qualquer lugar (iPhone, WhatsApp,
    // players do Windows). WebM só como último recurso, se o navegador não
    // suportar gravar em mp4 (Chrome/Edge atuais suportam).
    const types = [
      'video/mp4;codecs=avc1.42E01E', // H.264 baseline — máxima compatibilidade
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    let selectedType = '';
    for (const type of types) {
      if (MediaRecorder.isTypeSupported(type)) {
        selectedType = type;
        break;
      }
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, selectedType ? { mimeType: selectedType } : undefined);
    } catch (e) {
      alert('Não foi possível iniciar o gravador de vídeo neste dispositivo.');
      return;
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = () => {
      const extension = selectedType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: selectedType || 'video/webm' });
      stashVideo(blob, extension);
      setIsRecording(false);
    };

    setIsRecording(true);
    setRecordingSecondsLeft(10);
    recorder.start();

    const interval = setInterval(() => {
      setRecordingSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    }
  }, [allModels, selectedMoldKey, isRecording]);

  // Entrega o video gravado NO TOQUE do usuario: no celular abre a folha de
  // compartilhamento nativa (salvar na galeria/arquivos ou mandar no WhatsApp);
  // no PC (ou se o share nao existir) baixa o arquivo direto.
  const deliverRecordedVideo = useCallback(async () => {
    if (!recordedVideo) return;
    const { blob, name } = recordedVideo;

    const file = new File([blob], name, { type: blob.type || 'video/mp4' });
    const nav = navigator as Navigator & {
      canShare?: (data?: unknown) => boolean;
      share?: (data?: unknown) => Promise<void>;
    };

    // Celular: compartilhamento nativo (WhatsApp, salvar em Fotos/Arquivos).
    if (nav.share && nav.canShare && nav.canShare({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: name });
        return;
      } catch (err) {
        // Usuario cancelou o compartilhamento — nao faz nada.
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Qualquer outro erro: cai pro download tradicional abaixo.
      }
    }

    // PC (ou navegador sem Web Share): baixa o arquivo direto.
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [recordedVideo]);

  const handleSelectMold = useCallback((key: string) => {
    setSelectedMoldKey(key);
  }, []);

  const handleSelectCategory = useCallback((cat: string) => {
    setCurrentCategory(cat);
    setSearchQuery('');
  }, []);

  const handleBackToCategories = useCallback(() => {
    setCurrentCategory(null);
    setSearchQuery('');
  }, []);

  // Filter models based on search or category select
  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const pool = currentCategory ? (modelsByCategory[currentCategory] || []) : allModels;
      return pool.filter((m) => m.name.toLowerCase().includes(q));
    }
    if (currentCategory) {
      return modelsByCategory[currentCategory] || [];
    }
    return [];
  }, [allModels, modelsByCategory, currentCategory, searchQuery]);

  const activeModelName = useMemo(
    () => allModels.find((m) => m.key === selectedMoldKey)?.name ?? 'Carregando...',
    [allModels, selectedMoldKey]
  );

  const TAB_GUIDES: Record<ThreeDTab, { title: string; desc: string }> = {
    modelos: {
      title: '1. Escolha o Modelo 3D',
      desc: 'Navegue pelas categorias ou busque pelo nome do molde para trocar o formato do balão na hora.',
    },
    imagem: {
      title: '2. Subir Imagem / Arte no Balão',
      desc: 'Envie uma foto ou desenho pronto para envolver o balão inteiro em 3D. Você também pode alternar a malha.',
    },
    lek: {
      title: '3. Aplicar Lek (Desenho de Gomo)',
      desc: 'Suba o desenho de um gomo em fundo branco. O sistema recorta o fundo e repete em volta de todo o balão.',
    },
    lanternagem: {
      title: '4. Lanternagem de Bojo (Escala Real)',
      desc: 'Escolha um projeto salvo de lanternagem e informe o tamanho real do balão (m) para ver a proporção exata.',
    },
    bandeira: {
      title: '5. Bandeira, Painel ou Letreiro',
      desc: 'Pendure uma bandeira, painel ou letreiro logo abaixo da boca do balão para visualizar o conjunto completo.',
    },
    biscoito: {
      title: '6. Biscoito & Linhas do Bojo',
      desc: 'Coloque linhas caídas do bojo direto na boca do balão (sem precisar de biscoito) ou acople o Biscoito de Golfier opcional.',
    },
    cesto: {
      title: '7. Cesto de Golfier',
      desc: 'Use o cesto pendurado sozinho na boca do balão (sem biscoito) ou combinado abaixo do biscoito.',
    },
    fogos: {
      title: '8. Fogos / Gaiolas e Pratos',
      desc: 'Simule fogos pendurados abaixo do balão definindo a quantidade de gaiolas e pratos.',
    },
    exportar: {
      title: '9. Cenário, Foto e Vídeo 3D',
      desc: 'Escolha o fundo (Dia, Noite, Cidade ou Nuvens), baixe uma foto em alta qualidade ou grave um vídeo de 10s.',
    },
  };

  return (
    <div className="m3d-studio">
      <div className="m3d-stage-col">
        <div className="m3d-header">
          <div className="m3d-header-title">
            <h2>3D e Fotos — Estúdio do Balão</h2>
            <p>Monte o balão completo em 3D com imagem, lanternagem, bandeira, biscoito, cesto e fogos.</p>
          </div>
          <div className="m3d-active-badges">
            <span className="m3d-badge accent">
              <Box size={12} /> {activeModelName}
            </span>
            {imageFile && <span className="m3d-badge active">Imagem ativa</span>}
            {lekFile && <span className="m3d-badge active">Lek ativo</span>}
            {appliedLanternaLabel && <span className="m3d-badge active">Lanternagem: {appliedLanternaLabel}</span>}
            {bannerFile && <span className="m3d-badge active">Bandeira ativa</span>}
            {biscoitoActive && <span className="m3d-badge active">Biscoito ativo</span>}
            {biscoitoBojoCordsEnabled && (
              <span className="m3d-badge active">
                Fitas ({biscoitoBojoCordStyle === 'loose' ? 'Soltas' : biscoitoActive ? 'Biscoito' : 'Boca'})
              </span>
            )}
            {cestoActive && <span className="m3d-badge active">Cesto ativo</span>}
            {fogosActive && <span className="m3d-badge active">Fogos ativos</span>}
            {cameraProjection === 'orthographic' && <span className="m3d-badge accent">Ortográfica (Silhueta)</span>}
          </div>
        </div>

        <div className="m3d-viewport-wrap">
          {webglError && (
            <div className="modelo3d-canvas-fallback">
              <AlertTriangle size={28} />
              <p>Não foi possível abrir a prévia 3D nesse navegador ou aparelho.</p>
              <span>Você ainda pode escolher o modelo e enviar a foto — só a prévia em 3D que não aparece aqui.</span>
            </div>
          )}
          {isRecording && (
            <div className="modelo3d-recording-overlay">
              <div className="modelo3d-recording-badge">
                <span className="modelo3d-recording-dot"></span>
                Gravando Vídeo: {recordingSecondsLeft}s
              </div>
            </div>
          )}
          {!webglError && (
            <div
              className="m3d-projection-switch"
              role="group"
              aria-label="Modo da câmera 3D"
              title="Alterna entre Perspectiva (mais cheio) e Ortográfica (silhueta real / mais fino, igual tecla 5 do Blender)"
            >
              <button
                type="button"
                className={cameraProjection === 'perspective' ? 'active' : ''}
                onClick={() => setCameraProjection('perspective')}
              >
                Cheio (Persp.)
              </button>
              <button
                type="button"
                className={cameraProjection === 'orthographic' ? 'active' : ''}
                onClick={() => setCameraProjection('orthographic')}
              >
                Silhueta (Orto)
              </button>
              <span className="m3d-projection-kbd" title="Atalho no teclado: tecla 5">5</span>
            </div>
          )}
          <div
            ref={containerRef}
            className="modelo3d-canvas-container"
            style={webglError ? { display: 'none' } : undefined}
          />
          {!webglError && (
            <div className="m3d-viewport-hint">
              Arraste para girar 360° · Scroll / pinça para zoom · Tecla 5: Cheio / Silhueta
            </div>
          )}
        </div>
      </div>

      <aside className="m3d-panel-col">
        <div className="m3d-tool-grid" role="tablist" aria-label="Ferramentas do Estúdio 3D">
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'modelos' ? 'active' : ''}`}
            onClick={() => setThreeDTab('modelos')}
          >
            <Box size={16} />
            <span>Modelos</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'imagem' ? 'active' : ''}`}
            onClick={() => setThreeDTab('imagem')}
          >
            {imageFile && <span className="m3d-tool-dot" />}
            <ImagePlus size={16} />
            <span>Imagem</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'lek' ? 'active' : ''}`}
            onClick={() => setThreeDTab('lek')}
          >
            {lekFile && <span className="m3d-tool-dot" />}
            <Triangle size={16} />
            <span>Lek</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'lanternagem' ? 'active' : ''}`}
            onClick={() => setThreeDTab('lanternagem')}
          >
            {appliedLanternaLabel && <span className="m3d-tool-dot" />}
            <Lightbulb size={16} />
            <span>Lanternagem</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'bandeira' ? 'active' : ''}`}
            onClick={() => setThreeDTab('bandeira')}
          >
            {bannerFile && <span className="m3d-tool-dot" />}
            <Flag size={16} />
            <span>Bandeira</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'biscoito' ? 'active' : ''}`}
            onClick={() => setThreeDTab('biscoito')}
          >
            {(biscoitoActive || biscoitoBojoCordsEnabled) && <span className="m3d-tool-dot" />}
            <Cookie size={16} />
            <span>Biscoito / Linhas</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'cesto' ? 'active' : ''}`}
            onClick={() => setThreeDTab('cesto')}
          >
            {cestoActive && <span className="m3d-tool-dot" />}
            <Hexagon size={16} />
            <span>Cesto</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'fogos' ? 'active' : ''}`}
            onClick={() => setThreeDTab('fogos')}
          >
            {fogosActive && <span className="m3d-tool-dot" />}
            <Sparkles size={16} />
            <span>Fogos</span>
          </button>
          <button
            type="button"
            className={`m3d-tool-btn ${threeDTab === 'exportar' ? 'active' : ''}`}
            onClick={() => setThreeDTab('exportar')}
          >
            <Download size={16} />
            <span>Cenário / Salvar</span>
          </button>
        </div>

        <div className="m3d-tab-guide">
          <strong>{TAB_GUIDES[threeDTab].title}</strong>
          <span>{TAB_GUIDES[threeDTab].desc}</span>
        </div>

        <div className="m3d-tab-body">
          <div className="modelo3d-actions-row">
          {threeDTab === 'imagem' ? (
            <>
              <label className="mold-save-button modelo3d-upload-label">
                <ImagePlus size={16} />
                {imageFile ? 'Trocar imagem' : 'Subir imagem'}
                <input type="file" accept="image/*" onChange={handleImageChange} className="modelo3d-file-input" />
              </label>

              {imageFile && (
                <>
                  <button type="button" className="mold-secondary-button" onClick={() => setImageFile(null)}>
                    <RotateCcw size={16} />
                    Remover imagem
                  </button>

                  <button type="button" className="mold-secondary-button" onClick={handleToggleWireframe}>
                    {showingTex ? <EyeOff size={16} /> : <Eye size={16} />}
                    {showingTex ? 'Ocultar Imagem' : 'Mostrar Imagem'}
                  </button>
                </>
              )}
            </>
          ) : null}

          {threeDTab === 'lek' ? (
            <div className="modelo3d-fogos-controls" style={{ gap: '12px', width: '100%' }}>
              <label className="mold-save-button modelo3d-upload-label">
                <ImagePlus size={16} />
                {lekFile ? 'Trocar Lek' : 'Subir Lek (1 gomo)'}
                <input type="file" accept="image/*" onChange={handleLekChange} className="modelo3d-file-input" />
              </label>

              {lekFile && (
                <>
                  {lekCutoutUrl && (
                    <LekWarpEditor
                      sourceUrl={lekCutoutUrl}
                      parts={lekParts}
                      repeats={lekPartRepeats}
                      onConfigChange={handleLekConfigChange}
                      onWarpedChange={handleLekWarpedChange}
                    />
                  )}

                  {lekProcessing && (
                    <p className="bandeira-size-hint">
                      <Loader2 size={14} className="mold-import-spinner" /> Reconhecendo o lek...
                    </p>
                  )}

                  <button type="button" className="mold-secondary-button" onClick={handleRemoveLek}>
                    <RotateCcw size={16} />
                    Remover lek
                  </button>
                </>
              )}
            </div>
          ) : null}

          {threeDTab === 'lanternagem' ? (
            <>
              <div className="modelo3d-lanterna-picker-anchor">
                <button type="button" className="mold-secondary-button" onClick={handleOpenLanternaPicker}>
                  <Lightbulb size={16} />
                  Usar Lanternagem de Bojo
                </button>

                {showLanternaPicker && (
                  <div className="modelo3d-lanterna-picker">
                    <div className="modelo3d-lanterna-picker-header">
                      <span>Projetos de Lanternagem de Bojo</span>
                      <button type="button" onClick={() => setShowLanternaPicker(false)}>
                        <X size={14} />
                      </button>
                    </div>
                    {loadingLanternaProjects ? (
                      <p className="bandeira-size-hint">
                        <Loader2 size={14} className="mold-import-spinner" /> Carregando projetos...
                      </p>
                    ) : lanternaPickerError ? (
                      <p className="mold-import-error">{lanternaPickerError}</p>
                    ) : lanternaProjects.length === 0 ? (
                      <p className="bandeira-size-hint">
                        Nenhum projeto salvo ainda. Va em <strong>Lanternagem de Bojo</strong>, desenhe o padrao e clique
                        em <strong>Salvar projeto</strong>.
                      </p>
                    ) : (
                      <div className="modelo3d-lanterna-picker-list">
                        {lanternaProjects.map((project) => (
                          <button
                            type="button"
                            key={project.id}
                            className="modelo3d-lanterna-picker-item"
                            disabled={applyingLanternaId === project.id}
                            onClick={() => void handleApplyLanternaProject(project)}
                          >
                            <span className="modelo3d-lanterna-picker-item-name">{project.nome}</span>
                            <span className="modelo3d-lanterna-picker-item-meta">
                              {project.gomos} gomos · {project.lanternas_por_gomo}/gomo
                              {project.state?.distanciaVerticalCm ? ` · ${project.state.distanciaVerticalCm} cm` : ''}
                            </span>
                            {applyingLanternaId === project.id && <Loader2 size={14} className="mold-import-spinner" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {appliedLanternaLabel && (
                <>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: 'rgba(15, 23, 42, 0.78)',
                      border: '1px solid #334155',
                      fontSize: '0.79rem',
                      color: '#cbd5e1',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: 0 }}>
                      <span style={{ fontWeight: 600, color: '#f8fafc' }}>Tamanho do balão (m):</span>
                      <input
                        type="number"
                        min={1}
                        max={80}
                        step={0.5}
                        value={lanternaBalloonHeightM || ''}
                        onChange={(e) => setLanternaBalloonHeightM(e.target.value ? Number(e.target.value) : 1)}
                        style={{
                          width: 92,
                          padding: '5px 8px',
                          borderRadius: 6,
                          border: '1px solid #475569',
                          background: '#0f172a',
                          color: '#f8fafc',
                          fontWeight: 700,
                        }}
                      />
                    </label>
                    {lanternaSpacingCmInfo ? (
                      <div style={{ color: '#94a3b8', fontSize: '0.75rem' }}>
                        Escala real: <strong style={{ color: '#38bdf8' }}>{lanternaRowsInfo} fileiras × {lanternaSpacingCmInfo} cm</strong> ={' '}
                        <strong style={{ color: '#34d399' }}>
                          {((lanternaRowsInfo * lanternaSpacingCmInfo) / 100).toFixed(2).replace('.', ',')} m
                        </strong>{' '}
                        descendo do bojo
                      </div>
                    ) : null}
                    <label className="bandeira-toolbar-check" style={{ margin: 0, fontSize: '0.78rem' }}>
                      <input
                        type="checkbox"
                        checked={lanternaShowWireGrid}
                        onChange={(e) => setLanternaShowWireGrid(e.target.checked)}
                      />
                      Mostrar malha fina (fios da lanternagem)
                    </label>
                    <label className="bandeira-toolbar-check" style={{ margin: 0, fontSize: '0.78rem' }}>
                      <input
                        type="checkbox"
                        checked={lanternaLit}
                        onChange={(e) => setLanternaLit(e.target.checked)}
                      />
                      Lanternas acesas (brilho luminoso)
                    </label>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 2 }}>
                      <span style={{ fontSize: '0.74rem', color: '#cbd5e1', fontWeight: 600 }}>
                        Formato da lanterna:
                      </span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setLanternaShape('lanterna')}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 7,
                            border: lanternaShape === 'lanterna' ? '1px solid #38bdf8' : '1px solid #334155',
                            background: lanternaShape === 'lanterna' ? 'rgba(56, 189, 248, 0.2)' : '#0f172a',
                            color: lanternaShape === 'lanterna' ? '#bae6fd' : '#94a3b8',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Lanterninha (Tradicional)
                        </button>
                        <button
                          type="button"
                          onClick={() => setLanternaShape('led')}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 7,
                            border: lanternaShape === 'led' ? '1px solid #34d399' : '1px solid #334155',
                            background: lanternaShape === 'led' ? 'rgba(16, 185, 129, 0.22)' : '#0f172a',
                            color: lanternaShape === 'led' ? '#d1fae5' : '#94a3b8',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Redondinha (LED)
                        </button>
                      </div>
                    </div>
                  </div>
                  <button type="button" className="mold-secondary-button" onClick={handleRemoveLanterna}>
                    <RotateCcw size={16} />
                    Remover lanternagem
                  </button>
                </>
              )}
            </>
          ) : null}

          {threeDTab === 'bandeira' ? (
            <>
              <label className="mold-save-button modelo3d-upload-label">
                <ImagePlus size={16} />
                {bannerFile ? 'Trocar Bandeira/Painel/Letreiro' : 'Adicionar Bandeira/Painel/Letreiro'}
                <input type="file" accept="image/*" onChange={handleBannerFileChange} className="modelo3d-file-input" />
              </label>
              {bannerFile && (
                <button type="button" className="mold-secondary-button" onClick={() => setBannerFile(null)}>
                  <RotateCcw size={16} />
                  Remover Bandeira/Painel/Letreiro
                </button>
              )}
            </>
          ) : null}

          {threeDTab === 'biscoito' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%', minWidth: 0 }}>
              <label className="bandeira-toolbar-check" style={{ width: '100%', minWidth: 0 }}>
                <input
                  type="checkbox"
                  checked={biscoitoBojoCordsEnabled}
                  data-testid="m3d-bojo-cords-toggle"
                  onChange={(e) => setBiscoitoBojoCordsEnabled(e.target.checked)}
                />
                <span>Linhas / Fitas caídas do Bojo</span>
              </label>

              {biscoitoBojoCordsEnabled ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '9px',
                    padding: '10px',
                    borderRadius: '8px',
                    background: 'rgba(217, 119, 6, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                  }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setBiscoitoBojoCordStyle('attached')}
                      style={{
                        padding: '6px 8px',
                        borderRadius: '7px',
                        fontSize: '0.73rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: biscoitoBojoCordStyle === 'attached' ? '1px solid #f59e0b' : '1px solid #334155',
                        background: biscoitoBojoCordStyle === 'attached' ? 'rgba(245, 158, 11, 0.25)' : '#0f172a',
                        color: biscoitoBojoCordStyle === 'attached' ? '#fef3c7' : '#94a3b8',
                      }}
                    >
                      {biscoitoActive ? 'Presas no Biscoito (U)' : 'Presas na Boca (U)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBiscoitoBojoCordStyle('loose')}
                      style={{
                        padding: '6px 8px',
                        borderRadius: '7px',
                        fontSize: '0.73rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: biscoitoBojoCordStyle === 'loose' ? '1px solid #38bdf8' : '1px solid #334155',
                        background: biscoitoBojoCordStyle === 'loose' ? 'rgba(56, 189, 248, 0.22)' : '#0f172a',
                        color: biscoitoBojoCordStyle === 'loose' ? '#e0f2fe' : '#94a3b8',
                      }}
                    >
                      Soltas p/ Baixo
                    </button>
                  </div>

                  <div style={{ fontSize: '0.72rem', color: '#fde68a', lineHeight: 1.35 }}>
                    {biscoitoBojoCordStyle === 'loose'
                      ? 'Fitas soltas caindo livremente para baixo a partir do bojo.'
                      : biscoitoActive
                        ? 'Fitas em curva U saindo do bojo e prendendo na borda do Biscoito.'
                        : 'Sem biscoito — fitas em curva U saindo do bojo direto para a boca do balão.'}
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: '8px',
                    }}
                  >
                    <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <span style={{ fontSize: '0.72rem', color: '#fde68a' }}>Qtd. Fitas</span>
                      <input
                        type="number"
                        min={4}
                        max={60}
                        step={2}
                        value={biscoitoBojoCordCount}
                        onChange={(e) => setBiscoitoBojoCordCount(Math.max(4, Math.min(60, parseInt(e.target.value, 10) || 16)))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                      />
                    </label>
                    <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <span style={{ fontSize: '0.72rem', color: '#fde68a' }}>
                        {biscoitoBojoCordStyle === 'loose' ? 'Caída (cm)' : 'Queda (cm)'}
                      </span>
                      <input
                        type="number"
                        min={biscoitoBojoCordStyle === 'loose' ? 0 : 5}
                        max={1000}
                        step={10}
                        value={biscoitoBojoDropCm}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          if (Number.isNaN(parsed)) {
                            setBiscoitoBojoDropCm(0);
                          } else {
                            setBiscoitoBojoDropCm(Math.max(0, Math.min(1000, parsed)));
                          }
                        }}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                      />
                    </label>
                    <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <span style={{ fontSize: '0.72rem', color: '#fde68a' }}>Cor Fita</span>
                      <input
                        type="color"
                        value={biscoitoBojoCordColor}
                        onChange={(e) => setBiscoitoBojoCordColor(e.target.value)}
                        style={{ width: '100%', height: '30px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                      />
                    </label>
                  </div>

                  <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.73rem', color: '#fde68a' }}>
                      <span>Espessura / Largura da Fita</span>
                      <strong>{biscoitoBojoCordWidthCm.toFixed(1).replace('.', ',')} cm</strong>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={30}
                      step={0.5}
                      value={biscoitoBojoCordWidthCm}
                      onChange={(e) => setBiscoitoBojoCordWidthCm(Math.max(0.5, Math.min(30, Number(e.target.value) || 2)))}
                      style={{ width: '100%', cursor: 'pointer' }}
                    />
                  </label>

                  {!biscoitoActive ? (
                    <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span style={{ fontSize: '0.74rem', color: '#cbd5e1' }}>Balão (m) — Escala real das fitas</span>
                      <input
                        type="number"
                        min={1}
                        max={80}
                        step={0.5}
                        value={biscoitoBalloonHeightM || ''}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setBiscoitoBalloonHeightM(e.target.value ? Number(e.target.value) : 1)}
                        placeholder="12"
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}

              <label className="bandeira-toolbar-check" style={{ width: '100%', minWidth: 0 }}>
                <input
                  type="checkbox"
                  checked={biscoitoActive}
                  onChange={(e) => setBiscoitoActive(e.target.checked)}
                />
                <Cookie size={16} style={{ color: '#eab308', flexShrink: 0 }} />
                <span>Acoplar Biscoito de Golfier na Boca (opcional)</span>
              </label>

              {biscoitoActive ? (
                <div
                  className="modelo3d-biscoito-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: '10px',
                    width: '100%',
                    minWidth: 0,
                  }}
                >
                  <label className="bandeira-toolbar-check" style={{ gridColumn: '1 / -1', width: '100%', minWidth: 0 }}>
                    <input
                      type="checkbox"
                      checked={cestoActive}
                      onChange={(e) => setCestoActive(e.target.checked)}
                    />
                    <Hexagon size={15} style={{ color: '#38bdf8', flexShrink: 0 }} />
                    <span>Incluir Cesto de Golfier junto embaixo do Biscoito</span>
                  </label>
                  <label style={{ gridColumn: '1 / -1', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Balão (m) — Escala real</span>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      step={0.5}
                      value={biscoitoBalloonHeightM || ''}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setBiscoitoBalloonHeightM(e.target.value ? Number(e.target.value) : 1)}
                      placeholder="12"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Diâmetro Biscoito (cm)</span>
                    <input
                      type="number"
                      min={10}
                      value={biscoitoDiametroCm === 0 ? '' : biscoitoDiametroCm}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '') setBiscoitoDiametroCm(0);
                        else setBiscoitoDiametroCm(parseInt(v, 10) || 0);
                      }}
                      placeholder="60"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Altura Biscoito (cm)</span>
                    <input
                      type="number"
                      min={1}
                      value={biscoitoAlturaCm === 0 ? '' : biscoitoAlturaCm}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '') setBiscoitoAlturaCm(0);
                        else setBiscoitoAlturaCm(parseInt(v, 10) || 0);
                      }}
                      placeholder="15"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ gridColumn: '1 / -1', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Modelo desenhado (Biscoito + Cesto)</span>
                    <select
                      value={selectedBiscoitoProjectId ?? ''}
                      onChange={(e) => {
                        const nextId = e.target.value ? Number(e.target.value) : null;
                        setSelectedBiscoitoProjectId(nextId);
                        const proj = nextId != null ? gaiolaPratoProjects.find((p) => p.id === nextId && p.tipo === 'biscoito') : null;
                        if (proj?.state?.biscoitoConfig) {
                          setBiscoitoDiametroCm(Math.round(proj.state.biscoitoConfig.diametroBiscoitoCm));
                          setBiscoitoAlturaCm(Math.round(proj.state.biscoitoConfig.alturaBiscoitoCm));
                          setCestoTopDiametroCm(Math.round(proj.state.biscoitoConfig.cestoTopDiametroCm || 42));
                          setCestoBottomDiametroCm(Math.round(proj.state.biscoitoConfig.cestoBottomDiametroCm || 28));
                          setCestoAlturaCm(Math.round(proj.state.biscoitoConfig.cestoAlturaCm || 38));
                          setCestoGapCm(Math.round(proj.state.biscoitoConfig.cestoGapCm || 22));
                          if (proj.state.biscoitoConfig.cestoEnabled) setCestoActive(true);
                        }
                      }}
                      style={{ width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', textOverflow: 'ellipsis' }}
                    >
                      <option value="">Padrão (Sem desenho)</option>
                      {gaiolaPratoProjects
                        .filter((p) => p.tipo === 'biscoito')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nome} ({p.state?.biscoitoConfig?.cestoEnabled ? 'Biscoito + Cesto' : 'Só Biscoito'})
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="mold-secondary-button"
                    onClick={handleRefreshGaiolaPrato}
                    disabled={loadingGaiolaPrato}
                    title="Atualizar lista de modelos salvos em Biscoito de Golfier"
                    style={{ gridColumn: '1 / -1', width: '100%', justifyContent: 'center' }}
                  >
                    <RotateCcw size={14} />
                    {loadingGaiolaPrato ? 'Atualizando...' : 'Atualizar modelos salvos'}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {threeDTab === 'cesto' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%', minWidth: 0 }}>
              <label className="bandeira-toolbar-check" style={{ width: '100%', minWidth: 0 }}>
                <input
                  type="checkbox"
                  checked={cestoActive}
                  onChange={(e) => setCestoActive(e.target.checked)}
                />
                <Hexagon size={16} style={{ color: '#38bdf8', flexShrink: 0 }} />
                <span>Acoplar Cesto de Golfier na Boca do Balão 3D</span>
              </label>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    setCestoActive(true);
                    setBiscoitoActive(false);
                  }}
                  style={{
                    flex: '1 1 120px',
                    padding: '6px 10px',
                    borderRadius: 7,
                    border: cestoActive && !biscoitoActive ? '1px solid #38bdf8' : '1px solid #334155',
                    background: cestoActive && !biscoitoActive ? 'rgba(56, 189, 248, 0.22)' : '#0f172a',
                    color: cestoActive && !biscoitoActive ? '#bae6fd' : '#94a3b8',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Só Cesto (Sem Biscoito)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCestoActive(true);
                    setBiscoitoActive(true);
                  }}
                  style={{
                    flex: '1 1 120px',
                    padding: '6px 10px',
                    borderRadius: 7,
                    border: cestoActive && biscoitoActive ? '1px solid #eab308' : '1px solid #334155',
                    background: cestoActive && biscoitoActive ? 'rgba(234, 179, 8, 0.2)' : '#0f172a',
                    color: cestoActive && biscoitoActive ? '#fef08a' : '#94a3b8',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cesto + Biscoito
                </button>
              </div>

              {cestoActive ? (
                <div
                  className="modelo3d-biscoito-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: '10px',
                    width: '100%',
                    minWidth: 0,
                  }}
                >
                  <label style={{ gridColumn: '1 / -1', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Balão (m) — Escala real</span>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      step={0.5}
                      value={biscoitoBalloonHeightM || ''}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setBiscoitoBalloonHeightM(e.target.value ? Number(e.target.value) : 1)}
                      placeholder="12"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Ø Boca Sup. Cesto (cm)</span>
                    <input
                      type="number"
                      min={8}
                      value={cestoTopDiametroCm === 0 ? '' : cestoTopDiametroCm}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '') setCestoTopDiametroCm(0);
                        else setCestoTopDiametroCm(parseInt(v, 10) || 0);
                      }}
                      placeholder="42"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Ø Base Inf. Cesto (cm)</span>
                    <input
                      type="number"
                      min={6}
                      value={cestoBottomDiametroCm === 0 ? '' : cestoBottomDiametroCm}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '') setCestoBottomDiametroCm(0);
                        else setCestoBottomDiametroCm(parseInt(v, 10) || 0);
                      }}
                      placeholder="28"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Altura Cesto (cm)</span>
                    <input
                      type="number"
                      min={8}
                      value={cestoAlturaCm === 0 ? '' : cestoAlturaCm}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '') setCestoAlturaCm(0);
                        else setCestoAlturaCm(parseInt(v, 10) || 0);
                      }}
                      placeholder="38"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Distância abaixo (cm)</span>
                    <input
                      type="number"
                      min={4}
                      value={cestoGapCm === 0 ? '' : cestoGapCm}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '') setCestoGapCm(0);
                        else setCestoGapCm(parseInt(v, 10) || 0);
                      }}
                      placeholder="22"
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                    />
                  </label>
                  <label style={{ gridColumn: '1 / -1', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>Modelo desenhado (Cesto / Biscoito)</span>
                    <select
                      value={selectedBiscoitoProjectId ?? ''}
                      onChange={(e) => {
                        const nextId = e.target.value ? Number(e.target.value) : null;
                        setSelectedBiscoitoProjectId(nextId);
                        const proj = nextId != null ? gaiolaPratoProjects.find((p) => p.id === nextId && p.tipo === 'biscoito') : null;
                        if (proj?.state?.biscoitoConfig) {
                          setBiscoitoDiametroCm(Math.round(proj.state.biscoitoConfig.diametroBiscoitoCm));
                          setBiscoitoAlturaCm(Math.round(proj.state.biscoitoConfig.alturaBiscoitoCm));
                          setCestoTopDiametroCm(Math.round(proj.state.biscoitoConfig.cestoTopDiametroCm || 42));
                          setCestoBottomDiametroCm(Math.round(proj.state.biscoitoConfig.cestoBottomDiametroCm || 28));
                          setCestoAlturaCm(Math.round(proj.state.biscoitoConfig.cestoAlturaCm || 38));
                          setCestoGapCm(Math.round(proj.state.biscoitoConfig.cestoGapCm || 22));
                        }
                      }}
                      style={{ width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', textOverflow: 'ellipsis' }}
                    >
                      <option value="">Cesto Padrão (Sem desenho salvo)</option>
                      {gaiolaPratoProjects
                        .filter((p) => p.tipo === 'biscoito')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nome}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="mold-secondary-button"
                    onClick={handleRefreshGaiolaPrato}
                    disabled={loadingGaiolaPrato}
                    title="Atualizar lista de modelos salvos em Biscoito e Cesto de Golfier"
                    style={{ gridColumn: '1 / -1', width: '100%', justifyContent: 'center' }}
                  >
                    <RotateCcw size={14} />
                    {loadingGaiolaPrato ? 'Atualizando...' : 'Atualizar modelos salvos'}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {threeDTab === 'fogos' ? (
            <div className="modelo3d-fogos-controls">
              <label>
                <span>Balão (m) — Escala real</span>
                <input
                  type="number"
                  min={1}
                  max={80}
                  step={0.5}
                  value={fogosBalloonHeightM || ''}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setFogosBalloonHeightM(e.target.value ? Number(e.target.value) : 1)}
                  placeholder="12"
                />
              </label>
              <label>
                <span>Gaiolas</span>
                <input
                  type="number"
                  min={0}
                  max={FOGOS_MAX_GAIOLAS}
                  value={fogosGaiolas === 0 ? '' : fogosGaiolas}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') setFogosGaiolas(0);
                    else setFogosGaiolas(Math.max(0, Math.min(FOGOS_MAX_GAIOLAS, parseInt(v, 10) || 0)));
                  }}
                  placeholder="0"
                />
              </label>
              <label>
                <span>Pratos</span>
                <input
                  type="number"
                  min={0}
                  max={FOGOS_MAX_PRATOS}
                  value={fogosPratos === 0 ? '' : fogosPratos}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') setFogosPratos(0);
                    else setFogosPratos(Math.max(0, Math.min(FOGOS_MAX_PRATOS, parseInt(v, 10) || 0)));
                  }}
                  placeholder="0"
                />
              </label>
              <label>
                <span>Espaço entre pratos (cm)</span>
                <input
                  type="number"
                  min={2}
                  max={100}
                  step={1}
                  value={fogosPratoGapCm === 0 ? '' : fogosPratoGapCm}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') setFogosPratoGapCm(2);
                    else setFogosPratoGapCm(Math.max(2, Math.min(100, Number(v) || 12)));
                  }}
                  placeholder="12"
                />
              </label>

              <label style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                <span>Modelo de Gaiola (Gaiolas e Pratos)</span>
                <select
                  value={selectedGaiolaProjectId ?? ''}
                  onChange={(e) => setSelectedGaiolaProjectId(e.target.value ? Number(e.target.value) : null)}
                  style={{
                    width: '100%',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '1px solid #334155',
                    background: '#0f172a',
                    color: '#f8fafc',
                    fontSize: '0.82rem',
                  }}
                >
                  <option value="">Padrão do sistema (Sextavada escura c/ chapéu)</option>
                  {gaiolaPratoProjects
                    .filter((p) => p.tipo === 'gaiola')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome} ({p.lados} lados · {p.largura_cm}×{p.altura_cm} cm)
                      </option>
                    ))}
                </select>
              </label>

              <label style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                <span>Modelo de Prato (desenhado em Gaiolas e Pratos)</span>
                <select
                  value={selectedPratoProjectId ?? ''}
                  onChange={(e) => setSelectedPratoProjectId(e.target.value ? Number(e.target.value) : null)}
                  style={{
                    width: '100%',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '1px solid #334155',
                    background: '#0f172a',
                    color: '#f8fafc',
                    fontSize: '0.82rem',
                  }}
                >
                  <option value="">Padrão do sistema (Sextavado dourado)</option>
                  {gaiolaPratoProjects
                    .filter((p) => p.tipo === 'prato')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome} ({p.lados >= 24 ? 'Redondo' : `${p.lados} lados`} · Ø {p.largura_cm} cm)
                      </option>
                    ))}
                </select>
              </label>

              {(() => {
                const gSel = gaiolaPratoProjects.find((p) => p.id === selectedGaiolaProjectId && p.tipo === 'gaiola');
                const pSel = gaiolaPratoProjects.find((p) => p.id === selectedPratoProjectId && p.tipo === 'prato');
                const gW = gSel ? gSel.largura_cm : 50;
                const gH = gSel ? gSel.altura_cm : 40;
                const gHat = gSel ? (gSel.state.chapeuAlturaCm || 22) : 22;
                const pD = pSel ? pSel.largura_cm : 60;
                const pH = pSel ? pSel.altura_cm : 3.5;
                return (
                  <div style={{ width: '100%', padding: '7px 10px', borderRadius: 8, background: 'rgba(15, 23, 42, 0.78)', border: '1px solid #334155', fontSize: '0.75rem', color: '#94a3b8' }}>
                    Escala real (Balão <strong style={{ color: '#38bdf8' }}>{fogosBalloonHeightM || 12} m</strong>):{' '}
                    {fogosGaiolas > 0 ? (
                      <>Gaiola <strong style={{ color: '#facc15' }}>{gW}×{gH} cm</strong> (Chapéu {gHat} cm) · </>
                    ) : null}
                    Prato <strong style={{ color: '#34d399' }}>Ø {pD}×{pH} cm</strong>
                  </div>
                );
              })()}

              <label className="bandeira-toolbar-check" style={{ width: '100%', margin: '2px 0' }}>
                <input
                  type="checkbox"
                  checked={fogosParticlesEnabled}
                  onChange={(e) => setFogosParticlesEnabled(e.target.checked)}
                />
                Acender efeito de fogos (faíscas) abaixo dos pratos
              </label>

              <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="mold-secondary-button"
                  onClick={() => {
                    setFogosActive((prev: boolean) => {
                      const next = !prev;
                      if (next) {
                        setBannerFile(null);
                      }
                      return next;
                    });
                  }}
                  title="Corrente de gaiolas e pratos pendurada embaixo do balao"
                >
                  <Sparkles size={16} />
                  {fogosActive ? 'Remover Fogos' : 'Adicionar Fogos'}
                </button>
                <button
                  type="button"
                  className="mold-secondary-button"
                  disabled={loadingGaiolaPrato}
                  onClick={handleRefreshGaiolaPrato}
                  title="Recarregar modelos salvos em Gaiolas e Pratos"
                >
                  {loadingGaiolaPrato ? <Loader2 size={14} className="mold-import-spinner" /> : <RotateCcw size={14} />}
                  Atualizar modelos
                </button>
              </div>
            </div>
          ) : null}

          {threeDTab === 'exportar' ? (
            <div className="modelo3d-environment-controls">
              <div className="bandeira-env-section">
                <h3>Horário do Dia</h3>
                <div className="painel-malha-switch">
                  <button
                    type="button"
                    className={timeOfDay === 'dia' ? 'active' : ''}
                    onClick={() => setTimeOfDay('dia')}
                  >
                    <Sun size={15} />
                    Dia (Sol)
                  </button>
                  <button
                    type="button"
                    className={timeOfDay === 'tarde' ? 'active' : ''}
                    onClick={() => setTimeOfDay('tarde')}
                  >
                    <Sun size={15} />
                    Tarde (Pôr do Sol)
                  </button>
                  <button
                    type="button"
                    className={timeOfDay === 'noite' ? 'active' : ''}
                    onClick={() => setTimeOfDay('noite')}
                  >
                    <Moon size={15} />
                    Noite (Lua e Estrelas)
                  </button>
                </div>
              </div>

              <div className="bandeira-env-section">
                <h3>Cenário 3D ao Fundo</h3>
                <div className="painel-malha-switch">
                  <button
                    type="button"
                    className={environmentType === 'cidade' ? 'active' : ''}
                    onClick={() => setEnvironmentType('cidade')}
                  >
                    <Building2 size={15} />
                    Cidade + Céu
                  </button>
                  <button
                    type="button"
                    className={environmentType === 'nuvens' ? 'active' : ''}
                    onClick={() => setEnvironmentType('nuvens')}
                  >
                    <Cloud size={15} />
                    Apenas Nuvens
                  </button>
                  <button
                    type="button"
                    className={environmentType === 'solido' ? 'active' : ''}
                    onClick={() => setEnvironmentType('solido')}
                  >
                    <PaintBucket size={15} />
                    Cor Sólida
                  </button>
                </div>
              </div>

              {environmentType === 'solido' && (
                <label className="modelo3d-bg-color-field" title="Cor de fundo do preview">
                  <PaintBucket size={16} />
                  Cor de fundo
                  <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />
                </label>
              )}

              <div className="modelo3d-export-btns-row">
                <button
                  type="button"
                  className="mold-secondary-button"
                  onClick={handleDownloadImage}
                  disabled={!selectedMoldKey || webglError}
                >
                  <Download size={16} />
                  Baixar imagem
                </button>

                <button
                  type="button"
                  className="mold-secondary-button"
                  onClick={handleDownloadVideo}
                  disabled={!selectedMoldKey || webglError || isRecording}
                >
                  <Film size={16} />
                  {isRecording ? `Gravando (${recordingSecondsLeft}s)` : 'Gravar Vídeo (10s)'}
                </button>
              </div>

              {recordedVideo && !isRecording && (
                <div className="modelo3d-export-btns-row">
                  <button
                    type="button"
                    className="mold-primary-button"
                    onClick={deliverRecordedVideo}
                    style={{ width: '100%' }}
                  >
                    <Download size={16} />
                    Salvar / Enviar vídeo
                  </button>
                </div>
              )}
              {recordedVideo && !isRecording && (
                <p className="bandeira-size-hint">
                  Vídeo pronto! No celular, toque acima pra <strong>salvar na galeria</strong> ou
                  <strong> enviar direto no WhatsApp</strong>. No PC, o arquivo baixa na hora.
                </p>
              )}
            </div>
          ) : null}
        </div>

        {imageError && <p className="mold-import-error">{imageError}</p>}
        {bannerError && <p className="mold-import-error">{bannerError}</p>}
        {lekError && <p className="mold-import-error">{lekError}</p>}
        {threeDTab === 'imagem' && !imageFile && (
          <p className="bandeira-size-hint">
            Sem imagem, o balão aparece só com uma cor sólida — suba uma foto pra ela envolver o modelo 3D.
          </p>
        )}
        {threeDTab === 'lek' && !lekFile && (
          <p className="bandeira-size-hint">
            Suba o desenho do lek (sobre fundo branco). O sistema remove o fundo sozinho; depois escolha
            <strong> quantas partes</strong> o lek tem (ex: boca/bojo/bico) e a repetição de cada parte.
          </p>
        )}
        {threeDTab === 'lek' && lekCutoutUrl && (
          <p className="bandeira-size-hint">
            Cada <strong>parte</strong> tem sua grade e sua repetição — bojo com <strong>1</strong> = corrido; pontas com
            mais repetições viram os gomos em volta do balão.
          </p>
        )}
        {appliedLanternaLabel && (
          <p className="bandeira-size-hint">
            Lanternagem <strong>{appliedLanternaLabel}</strong> pendurada embaixo do bojo — independente da imagem do
            balão (as duas podem estar ligadas ao mesmo tempo).
          </p>
        )}

        {threeDTab === 'modelos' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {loading ? (
              <p className="bandeira-size-hint flex items-center justify-center p-4">
                <Loader2 size={14} className="animate-spin mr-2" /> Carregando modelos...
              </p>
            ) : error ? (
              <p className="mold-import-error">{error}</p>
            ) : (
              <div className="modelo3d-sidebar-content">
                <div className="modelo3d-search-box">
                  <input
                    type="text"
                    placeholder="Buscar molde..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="modelo3d-search-input-field"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="modelo3d-search-clear-btn"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {searchQuery || currentCategory ? (
                  <div className="modelo3d-list-wrapper">
                    <div className="modelo3d-list-header">
                      <button
                        type="button"
                        onClick={handleBackToCategories}
                        className="modelo3d-back-btn"
                      >
                        <ChevronLeft size={16} />
                        <span>Categorias</span>
                      </button>
                      {currentCategory && !searchQuery && (
                        <span className="modelo3d-category-title">{currentCategory}</span>
                      )}
                    </div>

                    <div className="modelo3d-mold-grid">
                      {filteredModels.length === 0 ? (
                        <div className="modelo3d-empty-state">Nenhum molde encontrado</div>
                      ) : (
                        filteredModels.map((m) => {
                          const isSelected = m.key === selectedMoldKey;
                          const g = currentData?.[m.key];

                          return (
                            <button
                              key={m.key}
                              type="button"
                              className={`modelo3d-mold-item-card${isSelected ? ' selected' : ''}`}
                              onClick={() => handleSelectMold(m.key)}
                            >
                              <div
                                className="modelo3d-mold-preview-wrap"
                                style={{ width: '100%', height: 118, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                {g ? (
                                  <BalloonThumbSvg
                                    id={`m3d-${m.key}`}
                                    perimeter={g.perimeter}
                                    heightAcum={g.heightAcum}
                                  />
                                ) : null}
                              </div>
                              <span
                                className="modelo3d-mold-name"
                                title={m.name}
                                style={{ color: '#f59e0b', fontWeight: 700 }}
                              >
                                {m.name}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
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
                          onClick={() => handleSelectCategory(cat)}
                        >
                          <span className="modelo3d-category-name">{cat}</span>
                          <span className="modelo3d-category-badge">{items.length}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
        </div>
      </aside>

      <nav className="bandeira-mobile-bottom-bar" aria-label="Navegação inferior móvel 3D">
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'imagem' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('imagem');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba de Imagem do Balão"
        >
          <ImagePlus size={17} />
          <span>Imagem</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'lek' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('lek');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Lek (Gomo)"
        >
          <Triangle size={17} />
          <span>Lek</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'lanternagem' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('lanternagem');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Lanternagem de Bojo"
        >
          <Lightbulb size={17} />
          <span>Lanternagem</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'bandeira' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('bandeira');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Bandeira/Painel/Letreiro"
        >
          <Flag size={17} />
          <span>Bandeira</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'biscoito' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('biscoito');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Biscoito de Golfier"
        >
          <Cookie size={17} />
          <span>Biscoito</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'cesto' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('cesto');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Cesto de Golfier"
        >
          <Hexagon size={17} />
          <span>Cesto</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'fogos' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('fogos');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Fogos"
        >
          <Sparkles size={17} />
          <span>Fogos</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'exportar' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('exportar');
            document.querySelector('.modelo3d-actions-row')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Exportar e Fundo"
        >
          <Download size={17} />
          <span>Exportar</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${threeDTab === 'modelos' ? 'active' : ''}`}
          onClick={() => {
            setThreeDTab('modelos');
            document.querySelector('.bandeira-side-panel')?.scrollIntoView({ behavior: 'smooth' });
          }}
          title="Aba Modelos 3D"
        >
          <Box size={17} />
          <span>Modelos</span>
        </button>
      </nav>
    </div>
  );
}
