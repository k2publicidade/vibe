/**
 * Onda do logotipo em relevo: um único objeto 3D que acompanha a página inteira.
 * O objeto é rígido (escala igual nos três eixos, sem deformação) e é projetado
 * sempre de frente para a área onde aparece, sem distorção de perspectiva lateral.
 * Renderiza só enquanto há rolagem, ponteiro, entrada ou assentamento.
 */
import {
  CanvasTexture,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  Path,
  PerspectiveCamera,
  Scene,
  Shape,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
} from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { WAVE } from './wave-shape.js';

const UNIT = 100; // pixels do logotipo (e da tela, no plano z = 0) por unidade de cena
const DEPTH = 0.34;
const BEVEL = 0.045;
const FOV = 12; // lente longa: quase sem diferença de tamanho entre as pontas
const LIMIT = { x: 0.2, y: 0.42 }; // inclinação máxima, em radianos
const HOLD_MS = 180; // a cena aparece sobre o poster antes de se mover
const ENTER_MS = 760;
const MAX_DPR = 1.6;
const SLOW_FRAME_MS = 26;

const easeOut = (t) => 1 - (1 - t) ** 4;
const bound = (v, max) => Math.min(max, Math.max(-max, v));

function buildGeometry() {
  const [vx, vy, vw, vh] = WAVE.viewBox;
  const cx = vx + vw / 2;
  const cy = vy + vh / 2;
  const toPoints = (flat) => {
    const points = [];
    for (let i = 0; i < flat.length; i += 2) points.push(new Vector2((flat[i] - cx) / UNIT, (cy - flat[i + 1]) / UNIT));
    return points;
  };
  const shapes = WAVE.shapes.map(({ outer, holes }) => {
    const shape = new Shape(toPoints(outer));
    shape.holes = holes.map((hole) => new Path(toPoints(hole)));
    return shape;
  });

  const extruded = new ExtrudeGeometry(shapes, {
    depth: DEPTH,
    curveSegments: 1,
    bevelEnabled: true,
    bevelThickness: BEVEL * 1.8,
    bevelSize: BEVEL,
    bevelOffset: -BEVEL, // o contorno final coincide com o do logotipo
    bevelSegments: 3,
  });
  extruded.translate(0, 0, -DEPTH / 2);
  const geometry = toCreasedNormals(extruded, Math.PI / 4.5);
  if (geometry !== extruded) extruded.dispose();

  // a textura de gradiente acompanha a posição horizontal, como no logotipo
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  const { minX, maxX } = WAVE.bounds;
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = (position.getX(i) * UNIT + cx - minX) / (maxX - minX);
    uv[i * 2 + 1] = 0.5;
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return geometry;
}

function buildGradient() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 2;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, canvas.width, 0);
  for (const [offset, color] of WAVE.gradient) gradient.addColorStop(offset, color);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function createHeroScene(layer, { readFrame, onFail } = {}) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 600);
  const geometry = buildGeometry();
  const map = buildGradient();
  const spotlight = { uFocus: { value: 0.5 }, uSpot: { value: 0 } };
  const material = new MeshStandardMaterial({
    map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.2, roughness: 0.42, metalness: 0.08,
  });
  // só a luz: acende o trecho correspondente à etapa em leitura
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, spotlight);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFocus, uSpot;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float lit = 1.0 - smoothstep(0.07, 0.2, abs(vMapUv.x - uFocus));
        gl_FragColor.rgb *= mix(1.0, mix(0.45, 1.15, lit), uSpot);`);
  };

  const wave = new Mesh(geometry, material);
  scene.add(wave);
  scene.add(new HemisphereLight(0xfff1ea, 0x24100c, 1.35));
  const key = new DirectionalLight(0xffffff, 1.7);
  key.position.set(-4, 5, 8);
  const rim = new DirectionalLight(0xffe0d4, 3.2); // luz de recorte
  rim.position.set(7, 3, -3);
  scene.add(key, rim);

  const listeners = new AbortController();
  const { signal } = listeners;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const pointer = { x: 0, y: 0 };
  const pointerTarget = { x: 0, y: 0 };

  let frame = 0;
  let last = 0;
  // a entrada só acontece quando a visita começa no topo
  let elapsed = window.scrollY < 40 ? 0 : HOLD_MS + ENTER_MS;
  let destroyed = false;
  let frames = 0;
  let current = null;
  let sway = 0; // leve giro na direção da rolagem
  let lastScroll = window.scrollY;
  let cleared = false;
  let intervalTotal = 0;
  let intervalCount = 0;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  let width = 1;
  let height = 1;

  const canRender = () => !destroyed && !document.hidden;

  /** Desenha um quadro. Devolve true enquanto ainda houver algo a assentar. */
  function draw(delta) {
    const target = readFrame?.();
    if (!target) return false;
    const { state, rect } = target;

    const scroll = window.scrollY;
    sway = bound(sway * Math.exp(-delta / 220) + (scroll - lastScroll) / 3200, 0.14);
    lastScroll = scroll;

    const follow = current ? 1 - Math.exp(-delta / 85) : 1;
    current ??= { ...state };
    let unsettled = 0;
    for (const name in state) {
      current[name] += (state[name] - current[name]) * follow;
      unsettled = Math.max(unsettled, Math.abs(state[name] - current[name]));
    }
    const blend = 1 - Math.exp(-delta / 110);
    pointer.x += (pointerTarget.x - pointer.x) * blend;
    pointer.y += (pointerTarget.y - pointer.y) * blend;
    const pointing = Math.abs(pointerTarget.x - pointer.x) + Math.abs(pointerTarget.y - pointer.y) > 0.0008;

    const progress = easeOut(Math.min(1, Math.max(0, (elapsed - HOLD_MS) / ENTER_MS)));
    const entering = elapsed < HOLD_MS + ENTER_MS;
    const busy = entering || pointing || Math.abs(sway) > 0.002 || unsettled > 0.002;

    const onScreen = rect.y < height && rect.y + rect.height > 0 && state.opacity > 0.015;
    if (!onScreen) {
      if (!cleared) {
        renderer.clear();
        cleared = true;
      }
      sway = 0;
      return entering;
    }
    cleared = false;

    // mesmo enquadramento do SVG estático (object-fit: contain), escala igual nos três eixos
    wave.scale.setScalar((Math.min(rect.width / current.fw, rect.height / current.fh) * current.scale) / UNIT);
    wave.rotation.set(
      bound((current.rx + pointer.y) * progress, LIMIT.x),
      bound((current.ry + pointer.x + sway) * progress, LIMIT.y),
      0,
    );
    // o objeto fica no centro óptico; a janela de projeção é que vai até a área na página
    camera.setViewOffset(width, height, width / 2 - (rect.x + rect.width / 2), height / 2 - (rect.y + rect.height / 2), width, height);
    spotlight.uFocus.value = current.focus;
    spotlight.uSpot.value = current.spot;
    canvas.style.opacity = String(Math.round(current.opacity * 1000) / 1000);

    renderer.render(scene, camera);
    frames += 1;
    layer.sceneFrames = frames; // diagnóstico sem mexer no DOM a cada quadro
    return busy;
  }

  function tick(now) {
    frame = 0;
    if (!canRender()) return;
    const delta = last ? Math.min(now - last, 100) : 16; // termina mesmo em aparelhos lentos
    if (last && now - last < 200) {
      intervalTotal += now - last;
      intervalCount += 1;
    }
    last = now;
    elapsed += delta;
    if (draw(delta)) {
      frame = requestAnimationFrame(tick);
    } else {
      last = 0;
      tune();
    }
  }

  /** Reduz a resolução uma única vez se o ritmo não se sustentou. */
  function tune() {
    if (intervalCount < 20) return;
    const average = intervalTotal / intervalCount;
    layer.dataset.frameMs = average.toFixed(1);
    intervalCount = 0;
    intervalTotal = 0;
    if (average > SLOW_FRAME_MS && pixelRatio > 1) {
      pixelRatio = 1;
      resize();
    }
  }

  function request() {
    if (!frame && canRender()) frame = requestAnimationFrame(tick);
  }

  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  }

  function resize() {
    // mede o próprio canvas: o desenho nunca é esticado pelo CSS
    width = canvas.clientWidth || layer.clientWidth || window.innerWidth;
    height = canvas.clientHeight || layer.clientHeight || window.innerHeight;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = height / UNIT / (2 * Math.tan((FOV * Math.PI) / 360));
    camera.updateProjectionMatrix();
    layer.dataset.dpr = String(pixelRatio);
    cleared = false;
    if (canRender() && frames) draw(16);
  }

  window.addEventListener('scroll', request, { passive: true, signal });
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || !finePointer.matches) return;
    pointerTarget.x = (event.clientX / width - 0.5) * 0.14;
    pointerTarget.y = (event.clientY / height - 0.5) * 0.07;
    request();
  }, { passive: true, signal });
  document.documentElement.addEventListener('pointerleave', () => {
    pointerTarget.x = 0;
    pointerTarget.y = 0;
    request();
  }, { signal });
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : request()), { signal });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    onFail?.('contexto perdido');
  }, { signal });

  const resizeObserver = new ResizeObserver(() => {
    resize();
    request();
  });

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    pause();
    listeners.abort();
    resizeObserver.disconnect();
    geometry.dispose();
    material.dispose();
    map.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    document.documentElement.classList.remove('scene-live');
    for (const name of ['frameMs', 'dpr', 'triangles']) delete layer.dataset[name];
    delete layer.sceneFrames;
  }

  try {
    layer.append(canvas);
    resize();
    draw(16); // primeiro quadro igual ao poster
    if (renderer.getContext().isContextLost()) throw new Error('Contexto WebGL perdido na inicialização');
    layer.dataset.triangles = String(geometry.getAttribute('position').count / 3);
    document.documentElement.classList.add('scene-live');
    resizeObserver.observe(canvas);
    request();
  } catch (error) {
    destroy();
    throw error;
  }

  return { destroy, request };
}
