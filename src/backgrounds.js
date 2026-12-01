/**
 * Fundos animados dos capítulos: brilhos em gradiente, fitas de onda sonora,
 * barras de equalizador, anéis de propagação e malha de pontos. São decoração
 * (ocultos de leitores de tela, sem eventos). Tudo roda só no capítulo visível
 * e fica parado com movimento reduzido.
 */

/** Quais camadas cada capítulo recebe, na ordem de pintura. */
const SCENES = {
  inicio: ['aurora', 'waves waves--low'],
  vibe: ['aurora aurora--soft', 'rings rings--right'],
  mercado: ['grid', 'aurora'],
  estrutura: ['aurora aurora--soft', 'waves waves--high'],
  artistas: ['aurora', 'eq'],
  lancamento: ['grid grid--faint', 'waves waves--low'],
  operacao: ['aurora aurora--soft', 'rings rings--left'],
  sistemas: ['grid', 'waves waves--high'],
  marcas: ['aurora', 'eq eq--low'],
  negocio: ['grid grid--faint', 'aurora aurora--soft'],
  rodada: ['aurora aurora--soft', 'waves waves--low'],
  catalogo: ['aurora', 'rings rings--right', 'waves waves--low'],
};

/** Barras com o desenho do logotipo: mais altas no centro. Valores fixos (sem sorteio). */
function equalizer(count) {
  return Array.from({ length: count }, (_, i) => {
    const centre = 1 - Math.abs(i / (count - 1) - 0.5) * 1.6;
    const jitter = ((i * 37) % 17) / 17;
    const height = Math.max(0.12, centre * (0.45 + jitter * 0.55));
    const duration = 1.5 + ((i * 23) % 13) / 8;
    return `<i style="--h:${height.toFixed(2)};--t:${duration.toFixed(2)}s;--d:-${((i * 29) % 31) / 10}s"></i>`;
  }).join('');
}

const build = {
  aurora: () => '<i></i><i></i><i></i>',
  waves: () => '<canvas></canvas>',
  eq: () => equalizer(window.innerWidth < 700 ? 28 : 56),
  rings: () => '<i></i><i></i><i></i><i></i><i></i>',
  grid: () => '<i></i>',
};

/* ==========================================================================
   Fita de onda: linhas paralelas que se abrem no centro, como no logotipo
   ========================================================================== */
const FRAME_MS = 1000 / 30; // movimento lento: 30 quadros bastam
const SPEED = 0.00042; // fase por milissegundo
const SCROLL = 0.0045; // fase por pixel rolado

function createRibbon(canvas, offset) {
  const context = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let paint = null;
  let frames = 0;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.25); // fundo suave: não precisa da densidade total da tela
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height || !context) return false;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    // o mesmo gradiente do logotipo: rosado, coral e vermelho, sumindo nas pontas
    paint = context.createLinearGradient(0, 0, width, 0);
    [[0, 'rgba(255,214,198,0)'], [0.16, 'rgba(255,176,148,0.85)'], [0.5, 'rgba(255,96,68,1)'],
      [0.82, 'rgba(255,38,34,0.9)'], [1, 'rgba(255,38,34,0)']].forEach(([stop, color]) => paint.addColorStop(stop, color));
    return true;
  }

  function line(v, phase, cycles, step) {
    context.beginPath();
    for (let x = 0; x <= width + step; x += step) {
      const u = Math.min(1, x / width);
      const envelope = Math.sin(Math.PI * u) ** 1.7;
      const a = u * Math.PI * 2 * cycles;
      const y =
        height / 2 +
        envelope *
          height *
          (0.2 * Math.sin(a + phase + v * 2.6) +
            0.07 * Math.sin(a * 2.2 - phase * 1.35 + v * 4.4) +
            v * 0.46 * Math.cos(a * 0.62 - phase * 0.55));
      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  }

  function draw(time) {
    if (!paint && !resize()) return;
    const phase = time * SPEED + window.scrollY * SCROLL + offset;
    const narrow = width < 700;
    const lines = narrow ? 17 : 29;
    const cycles = Math.max(1.15, width / 640);
    const step = narrow ? 6 : 9;
    context.clearRect(0, 0, width, height);
    context.globalCompositeOperation = 'lighter'; // onde as linhas se cruzam, a luz soma
    context.strokeStyle = paint;
    context.lineWidth = 1;
    for (let i = 0; i < lines; i++) {
      const v = i / (lines - 1) - 0.5;
      context.globalAlpha = 0.05 + 0.26 * (1 - Math.abs(v) * 2) ** 2;
      line(v, phase, cycles, step);
    }
    context.globalAlpha = 0.72;
    context.lineWidth = 1.6;
    line(0, phase, cycles, step); // a crista
    context.globalAlpha = 1;
    canvas.dataset.frames = String((frames += 1));
  }

  return { draw, resize: () => { paint = null; return resize(); } };
}

export function setupBackgrounds() {
  const layers = [];
  for (const [id, parts] of Object.entries(SCENES)) {
    const section = document.getElementById(id);
    if (!section) continue;
    const fx = document.createElement('div');
    fx.className = 'fx';
    fx.setAttribute('aria-hidden', 'true');
    // o quadro interno acompanha a tela enquanto o capítulo é lido
    fx.innerHTML = `<div class="fx__view">${parts
      .map((part) => {
        const [kind, ...variants] = part.split(' ');
        return `<div class="fx__${kind} ${variants.map((v) => `fx__${v}`).join(' ')}">${build[kind]()}</div>`;
      })
      .join('')}</div>`;
    section.prepend(fx);
    layers.push(fx);
  }
  const grain = document.createElement('div');
  grain.className = 'fx-grain';
  grain.setAttribute('aria-hidden', 'true');
  document.querySelector('[data-scene]')?.before(grain);

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ribbons = new Map(); // capítulo → fitas
  layers.forEach((fx, i) => {
    const list = [...fx.querySelectorAll('canvas')].map((canvas, j) => ({ canvas, ...createRibbon(canvas, i * 1.7 + j) }));
    if (list.length) ribbons.set(fx, list);
  });
  const visible = new Set();
  let loop = 0;
  let last = 0;

  const drawVisible = (time) => visible.forEach((fx) => ribbons.get(fx)?.forEach((ribbon) => ribbon.draw(time)));
  const animating = () => !reduced.matches && [...visible].some((fx) => ribbons.has(fx));

  function tick(time) {
    loop = 0;
    if (!animating()) return;
    if (time - last >= FRAME_MS - 1) {
      last = time;
      drawVisible(time);
    }
    loop = requestAnimationFrame(tick);
  }
  const wake = () => {
    if (!loop && animating()) loop = requestAnimationFrame(tick);
  };

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.classList.toggle('is-live', entry.isIntersecting);
      if (entry.isIntersecting) {
        visible.add(entry.target);
        ribbons.get(entry.target)?.forEach((ribbon) => ribbon.draw(performance.now()));
      } else {
        visible.delete(entry.target);
      }
    }
    wake();
  });
  layers.forEach((layer) => observer.observe(layer));

  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      for (const list of ribbons.values()) {
        const ribbon = list.find((r) => r.canvas === target);
        if (ribbon && ribbon.resize()) ribbon.draw(reduced.matches ? 0 : performance.now());
      }
    }
  });
  ribbons.forEach((list) => list.forEach((ribbon) => sizes.observe(ribbon.canvas)));
  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      cancelAnimationFrame(loop);
      loop = 0;
      drawVisible(0); // um quadro parado
    } else {
      wake();
    }
  });
}
