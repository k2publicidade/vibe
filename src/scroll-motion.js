/**
 * Movimento ligado à rolagem nativa (nada roda sozinho e nada sequestra a rolagem).
 *
 *   data-drift="px"    desliza na horizontal enquanto atravessa a tela
 *   data-hero          separa o título e recolhe o texto conforme a abertura avança
 *   data-words         palavras acendem na ordem de leitura
 *   data-draw          linha de continuidade que se desenha
 *   data-progress      barra de progresso da página
 *
 * Só transform e opacity. Lê todas as posições antes de escrever.
 */
const clamp = (v) => Math.min(1, Math.max(0, v));

export function createScrollMotion() {
  const drifting = [...document.querySelectorAll('[data-drift]')];
  const hero = document.querySelector('[data-hero]');
  const heroLines = hero ? [...hero.querySelectorAll('[data-hero-line]')] : [];
  const heroFade = hero ? [...hero.querySelectorAll('[data-hero-fade]')] : [];
  const phrases = [...document.querySelectorAll('[data-words]')].map((box) => ({ box, words: [...box.querySelectorAll('span')] }));
  const lines = [...document.querySelectorAll('[data-draw]')];
  const bar = document.querySelector('[data-progress]');
  let frame = 0;
  let active = false;

  function update() {
    frame = 0;
    if (!active) return;
    const viewport = window.innerHeight;
    const width = document.documentElement.clientWidth;
    const scroll = window.scrollY;
    const total = document.documentElement.scrollHeight - viewport;

    // leitura
    const through = (rect) => clamp((viewport - rect.top) / (viewport + rect.height));
    const drift = drifting.map((el) => through(el.parentElement.getBoundingClientRect()));
    const heroBox = hero?.getBoundingClientRect();
    const phrase = phrases.map(({ box }) => {
      const rect = box.getBoundingClientRect();
      return clamp((viewport * 0.92 - rect.top) / (viewport * 0.52));
    });
    const drawn = lines.map((el) => {
      const rect = el.parentElement.getBoundingClientRect();
      return clamp((viewport * 0.62 - rect.top) / rect.height);
    });

    // escrita
    drifting.forEach((el, i) => {
      const amount = Number(el.dataset.drift) * Math.min(1, width / 1200);
      el.style.transform = `translate3d(${((drift[i] - 0.5) * amount).toFixed(1)}px, 0, 0)`;
    });
    if (heroBox) {
      const run = heroBox.height - viewport;
      const p = run > 40 ? clamp(-heroBox.top / run) : 0;
      heroLines.forEach((line, i) => {
        line.style.transform = `translate3d(${((i % 2 ? 1 : -1) * p * width * 0.16).toFixed(1)}px, 0, 0)`;
      });
      const opacity = clamp(1 - (p - 0.22) / 0.42);
      // sem visibility:hidden: o botão continua focável e reaparece ao receber o foco
      heroFade.forEach((el) => {
        el.style.opacity = opacity.toFixed(3);
        el.style.pointerEvents = opacity < 0.2 ? 'none' : '';
      });
    }
    phrases.forEach(({ words }, i) => {
      const lit = phrase[i] * words.length;
      words.forEach((word, n) => { word.style.opacity = (0.22 + 0.78 * clamp(lit - n)).toFixed(3); });
    });
    lines.forEach((el, i) => { el.style.transform = `scaleY(${drawn[i].toFixed(4)})`; });
    if (bar) bar.style.transform = `scaleX(${total > 0 ? clamp(scroll / total).toFixed(4) : 0})`;
  }

  const request = () => {
    if (active) frame ||= requestAnimationFrame(update);
  };

  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const el of [...drifting, ...heroLines, ...lines]) el.style.transform = '';
    for (const el of heroFade) { el.style.opacity = ''; el.style.pointerEvents = ''; }
    for (const { words } of phrases) for (const word of words) word.style.opacity = '';
    if (bar) bar.style.transform = '';
  }

  return {
    request,
    setActive(value) {
      active = value;
      if (value) update();
      else reset();
    },
  };
}
