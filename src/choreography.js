/**
 * Roteiro da onda 3D. A peça é o desenho do logotipo e é rígida: as proporções
 * nunca mudam. Com a rolagem ela só se desloca entre as áreas da página, gira de
 * leve, muda de tamanho (por igual) e recebe luz em um trecho.
 *
 * No HTML:
 *   data-wave="nome"          quadro-chave (pose abaixo)
 *   data-wave-slot="id"       área fixa (sticky) onde a onda aparece
 *   data-wave-at="start|end"  ancora no início ou no fim da seção
 *   data-focus="0…1"          trecho iluminado da onda (trilha do lançamento)
 *   <span class="wave-area">  área própria em telas estreitas
 *
 * Quadros sem área visível são ignorados: cada largura tem o seu percurso.
 */
const base = {
  rx: 0, ry: 0, // inclinações pequenas, para o logotipo continuar legível
  fw: 15.26, fh: 5.9, // quadro de enquadramento (o mesmo viewBox do poster)
  scale: 1, focus: 0.5, spot: 0, opacity: 1,
};
const pose = (rx, ry, extra) => ({ ...base, rx, ry, ...extra });

export const POSES = {
  logo: pose(0.08, -0.28),
  abrir: pose(0.04, 0.3),
  vibe: pose(0.1, 0.26),
  alcance: pose(-0.07, -0.3),
  receber: pose(0.1, -0.32),
  criar: pose(-0.04, 0.04),
  produzir: pose(0.12, 0.34),
  artistas1: pose(0.08, 0.3),
  artistas2: pose(0, 0),
  artistas3: pose(-0.08, -0.3),
  sinal: pose(0, 0.12, { opacity: 0.22 }),
  trilha: pose(0.04, -0.16, { spot: 1 }),
  trilhaDeitada: pose(0.06, -0.2, { spot: 1, focus: 0.18 }),
  fluxo: pose(0.14, -0.22),
  sistemas: pose(0.04, 0.3),
  marcas: pose(-0.1, 0.32),
  catalogo: pose(0.08, -0.28),
};

const NUMERIC = Object.keys(base);
const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const visible = (node) => Boolean(node) && node.offsetWidth > 0 && node.offsetHeight > 0;

export function createChoreography() {
  let keys = [];

  function measure() {
    const viewport = window.innerHeight;
    const scroll = window.scrollY;
    const limit = Math.max(0, document.documentElement.scrollHeight - viewport);

    keys = [...document.querySelectorAll('[data-wave]')]
      .map((element) => {
        const area = element.querySelector(':scope > .wave-area');
        const named = element.dataset.waveSlot ? document.getElementById(element.dataset.waveSlot) : null;
        let slot = null;
        if (visible(area)) slot = area;
        else if (element.dataset.waveSlot) slot = visible(named) ? named : null;
        else if (visible(element)) slot = element;
        const target = POSES[element.dataset.wave];
        if (!slot || !target) return null;

        let at;
        if (element.dataset.waveAt === 'start') at = 0;
        else if (element.dataset.waveAt === 'end') at = element.closest('section').getBoundingClientRect().bottom + scroll - viewport;
        else {
          const box = (visible(area) ? area : element).getBoundingClientRect();
          // área própria: centrada na tela; item de texto: quando chega à altura de leitura
          at = box.top + scroll + Math.min(box.height, viewport) / 2 - viewport / 2;
        }
        const focus = element.dataset.focus === undefined ? target.focus : Number(element.dataset.focus);
        return { name: element.dataset.wave, slot, at: clamp(at, 0, limit), state: { ...target, focus } };
      })
      .filter(Boolean)
      .sort((a, b) => a.at - b.at);
  }

  /** Estado da onda para a posição atual: pose, retângulo na tela e opacidade. */
  function read() {
    if (!keys.length) return null;
    const scroll = window.scrollY;
    const viewport = window.innerHeight;
    let index = 0;
    while (index < keys.length - 1 && scroll >= keys[index + 1].at) index += 1;
    const from = keys[index];
    const to = keys[Math.min(index + 1, keys.length - 1)];

    // Em trechos longos de leitura a onda fica no quadro anterior e só parte perto do próximo.
    const gap = to.at - from.at;
    const span = Math.min(gap, viewport * 1.1);
    const raw = gap > 0 ? clamp((scroll - (to.at - span)) / span) : 0;
    const t = smooth(clamp((raw - 0.08) / 0.84));

    const state = {};
    for (const key of NUMERIC) state[key] = mix(from.state[key], to.state[key], t);

    const a = from.slot.getBoundingClientRect();
    const b = to.slot === from.slot ? a : to.slot.getBoundingClientRect();
    const rect = { x: mix(a.left, b.left, t), y: mix(a.top, b.top, t), width: mix(a.width, b.width, t), height: mix(a.height, b.height, t) };

    // durante a travessia a onda recua para não disputar com o texto
    const travel = to.slot === from.slot ? 0 : Math.sin(Math.PI * t);
    state.opacity *= 1 - 0.9 * travel ** 0.6;

    return { state, rect, name: t < 0.5 ? from.name : to.name };
  }

  return { measure, read, get size() { return keys.length; } };
}
