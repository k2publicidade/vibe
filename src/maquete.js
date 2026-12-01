/**
 * Salas em 3D, carregadas só quando o visitante pede. Dois modos sobre o mesmo
 * modelo, com a iluminação assada na textura (um quadro é barato):
 *   createModelViewer  maquete vista de fora, para girar e aproximar
 *   createWalker       visão de quem está dentro: olhar em volta e caminhar
 * Desenha apenas quando algo muda. Nada se move sozinho.
 */
import { Euler, MeshBasicMaterial, PerspectiveCamera, Plane, Raycaster, Scene, Spherical, Vector2, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function createStage({ className, onFail }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  const canvas = renderer.domElement;
  canvas.className = className;
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 4 / 3, 0.05, 200);
  const loader = new GLTFLoader();
  const cache = new Map();
  const listeners = new AbortController();
  const stage = { renderer, canvas, scene, camera, signal: listeners.signal, destroyed: false, frames: 0 };
  let frame = 0;
  let current = null;
  let wanted = '';

  stage.render = () => {
    frame = 0;
    if (stage.destroyed) return;
    renderer.render(scene, camera);
    canvas.dataset.frames = String((stage.frames += 1));
  };
  stage.request = () => { frame ||= requestAnimationFrame(stage.render); };

  stage.resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    stage.onResize?.();
    camera.updateProjectionMatrix();
    stage.request();
  };
  const observer = new ResizeObserver(stage.resize);
  observer.observe(canvas);

  function fetchRoom(url) {
    if (!cache.has(url)) {
      const promise = loader.loadAsync(url).then((gltf) => {
        const replaced = new Map();
        gltf.scene.traverse((node) => {
          if (!node.isMesh) return;
          const baked = node.material;
          if (!replaced.has(baked)) {
            if (baked.map) baked.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
            replaced.set(baked, new MeshBasicMaterial({ map: baked.map }));
            baked.dispose();
          }
          node.material = replaced.get(baked);
        });
        return gltf.scene;
      });
      promise.catch(() => cache.delete(url));
      cache.set(url, promise);
    }
    return cache.get(url);
  }

  /** Troca a sala em cena. Devolve null se outra foi pedida no meio do caminho. */
  stage.load = async (url) => {
    wanted = url;
    const room = await fetchRoom(url);
    if (stage.destroyed || wanted !== url) return null;
    if (current) scene.remove(current);
    current = room;
    scene.add(room);
    return room;
  };

  stage.destroy = () => {
    if (stage.destroyed) return;
    stage.destroyed = true;
    cancelAnimationFrame(frame);
    listeners.abort();
    observer.disconnect();
    for (const promise of cache.values()) {
      promise.then((room) => room.traverse((node) => {
        if (!node.isMesh) return;
        node.geometry.dispose();
        node.material.map?.dispose();
        node.material.dispose();
      })).catch(() => {});
    }
    cache.clear();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    onFail?.();
  }, { signal: listeners.signal });

  return stage;
}

/* ==========================================================================
   Maquete vista de fora
   ========================================================================== */
const TURN = 0.62; // quanto pode girar para cada lado (rad)
const STEP = 0.26;
const MOVE_MS = 220;

export function createModelViewer({ onFail } = {}) {
  const stage = createStage({ className: 'model__canvas', onFail });
  const { canvas, camera } = stage;
  canvas.setAttribute('role', 'img');
  const controls = new OrbitControls(camera, canvas);
  controls.enableZoom = false; // a roda do mouse rola a página
  controls.enablePan = false;
  canvas.style.touchAction = 'pan-y'; // arrastar na horizontal gira; na vertical, rola
  controls.addEventListener('change', stage.request);
  const home = new Spherical();
  let move = 0;

  function frameRoom({ position, target, fov }) {
    cancelAnimationFrame(move);
    controls.target.fromArray(target);
    camera.position.fromArray(position);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    home.setFromVector3(new Vector3().fromArray(position).sub(controls.target));
    controls.minAzimuthAngle = home.theta - TURN;
    controls.maxAzimuthAngle = home.theta + TURN;
    controls.minPolarAngle = Math.max(0.45, home.phi - 0.4);
    controls.maxPolarAngle = Math.min(1.4, home.phi + 0.22);
    controls.update();
  }

  /** Mostra uma sala dentro de `host`, no mesmo enquadramento da imagem estática. */
  async function show(host, { url, view, label }) {
    const room = await stage.load(url);
    if (!room) return false;
    const closing = room.getObjectByName('fechamento');
    if (closing) closing.visible = false;
    canvas.setAttribute('aria-label', label);
    host.append(canvas);
    frameRoom(view);
    stage.resize();
    stage.render();
    return true;
  }

  /** Gira, aproxima ou volta à vista inicial. Imediato quando pedido por teclado. */
  function nudge(action, { instant = false } = {}) {
    const from = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const to = from.clone();
    if (action === 'left') to.theta = clamp(from.theta - STEP, controls.minAzimuthAngle, controls.maxAzimuthAngle);
    if (action === 'right') to.theta = clamp(from.theta + STEP, controls.minAzimuthAngle, controls.maxAzimuthAngle);
    if (action === 'in') to.radius = Math.max(home.radius * 0.55, from.radius * 0.84);
    if (action === 'out') to.radius = Math.min(home.radius * 1.2, from.radius * 1.19);
    if (action === 'reset') to.copy(home);

    cancelAnimationFrame(move);
    const apply = (t) => {
      camera.position
        .setFromSpherical(new Spherical(
          from.radius + (to.radius - from.radius) * t,
          from.phi + (to.phi - from.phi) * t,
          from.theta + (to.theta - from.theta) * t,
        ))
        .add(controls.target);
      controls.update();
      stage.request();
    };
    if (instant) { apply(1); return; }
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / MOVE_MS);
      apply(easeOut(t));
      if (t < 1) move = requestAnimationFrame(tick);
    };
    move = requestAnimationFrame(tick);
  }

  return {
    show,
    nudge,
    destroy() {
      cancelAnimationFrame(move);
      controls.dispose();
      stage.destroy();
    },
  };
}

/* ==========================================================================
   Dentro da sala
   ========================================================================== */
const SPEED = 1.5; // m/s
const TURN_SPEED = 1.7; // rad/s
const BODY = 0.2; // raio do corpo contra os móveis (m)
const LOOK = 0.0046; // rad por pixel arrastado

const MOVES = {
  forward: { ahead: 1 }, back: { ahead: -1 }, strafeLeft: { side: -1 }, strafeRight: { side: 1 },
  turnLeft: { turn: 1 }, turnRight: { turn: -1 }, lookUp: { tilt: 1 }, lookDown: { tilt: -1 },
};
const KEYS = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'strafeLeft', KeyD: 'strafeRight',
  ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', KeyQ: 'turnLeft', KeyE: 'turnRight', PageUp: 'lookUp', PageDown: 'lookDown',
};

export function createWalker(host, { onFail } = {}) {
  const stage = createStage({ className: 'walk__canvas', onFail });
  const { canvas, camera, signal } = stage;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  host.append(canvas);

  const position = { x: 0, z: 0 };
  let yaw = 0;
  let pitch = 0;
  let walk = null;
  const held = new Set();
  let loop = 0;
  let last = 0;
  let path = null; // caminhada até um ponto tocado
  let drag = null;
  const rotation = new Euler(0, 0, 0, 'YXZ');

  // em telas em pé, abre o campo de visão para a sala não ficar estreita
  stage.onResize = () => { camera.fov = camera.aspect < 1 ? 86 : 68; };

  function apply() {
    camera.position.set(position.x, walk.eye, position.z);
    rotation.set(pitch, yaw, 0);
    camera.quaternion.setFromEuler(rotation);
    canvas.dataset.pose = [position.x, position.z, yaw, pitch].map((v) => v.toFixed(3)).join(' ');
    stage.request();
  }

  const blocked = (x, z) =>
    Math.abs(x) > walk.half[0] || Math.abs(z) > walk.half[1] ||
    walk.obstacles.some(([x0, z0, x1, z1]) => x > x0 - BODY && x < x1 + BODY && z > z0 - BODY && z < z1 + BODY);

  /** Anda deslizando: se um eixo esbarra, o outro segue. Quem está preso sempre consegue sair. */
  function step(dx, dz) {
    const stuck = blocked(position.x, position.z);
    let moved = false;
    if (dx && (stuck ? Math.abs(position.x + dx) <= walk.half[0] : !blocked(position.x + dx, position.z))) { position.x += dx; moved = true; }
    if (dz && (stuck ? Math.abs(position.z + dz) <= walk.half[1] : !blocked(position.x, position.z + dz))) { position.z += dz; moved = true; }
    return moved;
  }

  function advance(action, seconds) {
    const { ahead = 0, side = 0, turn = 0, tilt = 0 } = MOVES[action];
    yaw += turn * TURN_SPEED * seconds;
    pitch = clamp(pitch + tilt * TURN_SPEED * 0.6 * seconds, -0.9, 0.9);
    const distance = SPEED * seconds;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    // na cena, "para a frente" é -z antes do giro
    if (ahead || side) step((-sin * ahead + cos * side) * distance, (-cos * ahead - sin * side) * distance);
  }

  function tick(now) {
    loop = 0;
    if (stage.destroyed || !walk) return;
    const seconds = Math.min((now - last) / 1000, 0.05);
    last = now;
    held.forEach((action) => advance(action, seconds));
    if (path) {
      const t = Math.min(1, (now - path.start) / path.duration);
      const k = easeInOut(t);
      const x = path.from.x + (path.to.x - path.from.x) * k;
      const z = path.from.z + (path.to.z - path.from.z) * k;
      if (blocked(x, z) && !blocked(position.x, position.z)) path = null; // para diante do móvel
      else {
        position.x = x;
        position.z = z;
        if (t >= 1) path = null;
      }
    }
    apply();
    if (held.size || path) loop = requestAnimationFrame(tick);
  }

  function wake() {
    if (loop) return;
    last = performance.now();
    loop = requestAnimationFrame(tick);
  }

  /** Movimento contínuo enquanto a tecla ou o botão estiver pressionado. */
  function press(action, down) {
    if (!MOVES[action]) return;
    if (!down) { held.delete(action); return; }
    path = null;
    held.add(action);
    wake();
  }

  /** Um passo imediato, para quem aciona o botão pelo teclado. */
  function nudge(action) {
    if (!walk || !MOVES[action]) return;
    path = null;
    advance(action, 0.25);
    apply();
  }

  const raycaster = new Raycaster();
  const floor = new Plane(new Vector3(0, 1, 0), 0);

  function walkTo(clientX, clientY, instant) {
    const box = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, -((clientY - box.top) / box.height) * 2 + 1), camera);
    const hit = raycaster.ray.intersectPlane(floor, new Vector3());
    if (!hit) return; // toque acima do horizonte
    const to = { x: clamp(hit.x, -walk.half[0], walk.half[0]), z: clamp(hit.z, -walk.half[1], walk.half[1]) };
    // recua até o último ponto livre do trajeto
    let reach = 0;
    for (let k = 1; k <= 24; k++) {
      const x = position.x + ((to.x - position.x) * k) / 24;
      const z = position.z + ((to.z - position.z) * k) / 24;
      if (blocked(x, z) && !blocked(position.x, position.z)) break;
      reach = k / 24;
    }
    if (!reach) return;
    const end = { x: position.x + (to.x - position.x) * reach, z: position.z + (to.z - position.z) * reach };
    if (instant) {
      Object.assign(position, end);
      apply();
      return;
    }
    const length = Math.hypot(end.x - position.x, end.z - position.z);
    path = { from: { ...position }, to: end, start: performance.now(), duration: clamp((length / SPEED) * 1000, 250, 1600) };
    wake();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, travel: 0 };
    canvas.focus({ preventScroll: true });
  }, { signal });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id || !walk) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.travel += Math.abs(dx) + Math.abs(dy);
    // arrasta o ambiente, como em fotos 360°
    yaw += dx * LOOK;
    pitch = clamp(pitch + dy * LOOK, -0.9, 0.9);
    apply();
  }, { signal });
  const release = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const tapped = drag.travel < 8 && event.type === 'pointerup';
    drag = null;
    if (tapped && walk) walkTo(event.clientX, event.clientY, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };
  canvas.addEventListener('pointerup', release, { signal });
  canvas.addEventListener('pointercancel', release, { signal });
  window.addEventListener('keydown', (event) => {
    const action = KEYS[event.code];
    if (!action || !walk || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (!event.repeat) press(action, true);
  }, { signal });
  window.addEventListener('keyup', (event) => { const action = KEYS[event.code]; if (action) press(action, false); }, { signal });
  window.addEventListener('blur', () => held.clear(), { signal });

  /** Entra em uma sala, no ponto de entrada, olhando para dentro. */
  async function enter({ url, data, label }) {
    const room = await stage.load(url);
    if (!room) return false;
    const closing = room.getObjectByName('fechamento');
    if (closing) closing.visible = true;
    walk = data;
    held.clear();
    path = null;
    [position.x, position.z] = data.start;
    yaw = Math.atan2(-(data.look[0] - position.x), -(data.look[1] - position.z));
    pitch = -0.1;
    canvas.setAttribute('aria-label', `${label}. Arraste para olhar em volta; use as setas ou W, A, S e D para caminhar.`);
    stage.resize();
    apply();
    stage.render();
    return true;
  }

  return {
    enter,
    press,
    nudge,
    canvas,
    destroy() {
      cancelAnimationFrame(loop);
      stage.destroy();
    },
  };
}
