/**
 * Interações da apresentação. O conteúdo já está no HTML; aqui só há melhoria
 * progressiva: capítulos, foco, trilha do lançamento, ambientes, mídia,
 * movimento ligado à rolagem e a onda 3D.
 */
import { createChoreography } from './choreography.js';
import { createScrollMotion } from './scroll-motion.js';
import { createTour } from './tour.js';
import { setupModelSection } from './model-section.js';
import { setupBackgrounds } from './backgrounds.js';

const root = document.documentElement;
root.classList.add('js');

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const compactNav = window.matchMedia('(max-width: 1399.98px)');
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** Cliques gerados por teclado têm detail === 0: nesses casos nada anima. */
const fromKeyboard = (event) => event.detail === 0;
const decode = (hash) => {
  try { return decodeURIComponent(hash.slice(1)); } catch { return hash.slice(1); }
};

/* ==========================================================================
   Versão para apresentar (?modo=apresentacao): sem os blocos ainda em aberto
   ========================================================================== */
const presenting = new URLSearchParams(location.search).get('modo') === 'apresentacao';

function hideOpenFields() {
  // cada bloco vai do seu título até o próximo título; com campo em aberto, sai inteiro
  for (const title of document.querySelectorAll('main .block-title')) {
    const block = [title];
    for (let next = title.nextElementSibling; next && !next.matches('.block-title, .chapter__next'); next = next.nextElementSibling) block.push(next);
    if (block.some((el) => el.querySelector('.todo'))) block.forEach((el) => el.remove());
  }
  for (const stray of document.querySelectorAll('main .todo')) (stray.closest('li, article, tr, p') ?? stray).remove();
  // capítulo que ficou só com o título sai do menu e da página
  for (const chapter of document.querySelectorAll('main > section.chapter')) {
    if (chapter.querySelector(':scope > :not(.chapter__head, .chapter__next)')) continue;
    document.querySelector(`#lista-capitulos a[href="#${chapter.id}"]`)?.closest('li').remove();
    chapter.remove();
  }
  // numeração e passagem para o capítulo seguinte seguem a nova ordem
  const links = [...document.querySelectorAll('#lista-capitulos a')];
  const two = (n) => String(n).padStart(2, '0');
  links.forEach((link, index) => {
    const number = two(index + 1);
    link.querySelector('.chapters__num').textContent = number;
    const chapter = document.getElementById(link.hash.slice(1));
    const label = chapter?.querySelector('.chapter__index');
    if (label) { label.firstElementChild.textContent = number; label.lastElementChild.textContent = `/ ${links.length}`; }
    const onward = chapter?.querySelector('.chapter__next a');
    const following = links[index + 1];
    if (!onward || !following) return;
    if (!document.getElementById(onward.hash.slice(1))) {
      onward.href = following.hash;
      onward.querySelector('.chapter__next-title').textContent = following.lastChild.textContent.trim();
    }
    onward.querySelector('.chapter__next-num').textContent = `${two(index + 2)} / ${links.length}`;
  });
}
if (presenting && document.querySelector('main .todo')) hideOpenFields();

const modeLink = document.querySelector('[data-mode-link]');
if (modeLink && (presenting || document.querySelector('main .todo'))) {
  modeLink.textContent = presenting ? 'Ver a versão de revisão, com os campos em aberto' : 'Ver a versão para apresentar, sem os campos em aberto';
  modeLink.href = presenting ? location.pathname : '?modo=apresentacao';
  modeLink.closest('p').hidden = false;
}

/* ==========================================================================
   Modo de apresentação: com ou sem movimento
   ========================================================================== */
let sceneBlocked = !('WebGL2RenderingContext' in window); // falha ou contexto perdido
const wants3d = () => !reducedMotion.matches && !sceneBlocked;

function applyMode() {
  root.classList.toggle('has-motion', !reducedMotion.matches);
  root.classList.toggle('has-3d', wants3d());
}
applyMode(); // antes das âncoras: as alturas já ficam definitivas

/** Troca o layout sem tirar o leitor do lugar. */
function keepingPlace(change) {
  const line = (document.querySelector('[data-header]')?.offsetHeight ?? 0) + 8;
  const marker = [...document.querySelectorAll('main h1, main h2, main h3, main h4, main p, main dd')].find((el) => {
    const box = el.getBoundingClientRect();
    return box.top >= line && box.height > 0;
  });
  const before = marker?.getBoundingClientRect().top;
  change();
  if (marker && window.scrollY > 0) window.scrollBy({ top: marker.getBoundingClientRect().top - before, behavior: 'instant' });
}

/* ==========================================================================
   Menu de capítulos (telas compactas)
   ========================================================================== */
const menuToggle = document.querySelector('[data-menu-toggle]');
const menuList = document.getElementById('lista-capitulos');
const menuIsOpen = () => menuToggle?.getAttribute('aria-expanded') === 'true';

function setMenu(open, { instant = false, returnFocus = false } = {}) {
  if (!menuToggle || !menuList) return;
  menuList.toggleAttribute('data-instant', instant);
  menuList.classList.toggle('is-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
  if (!open && returnFocus) menuToggle.focus();
}

menuToggle?.addEventListener('click', (event) => setMenu(!menuIsOpen(), { instant: fromKeyboard(event) }));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && menuIsOpen()) setMenu(false, { returnFocus: true });
});
document.addEventListener('pointerdown', (event) => {
  if (menuIsOpen() && !event.target.closest('.chapters')) setMenu(false);
});
menuToggle?.closest('nav').addEventListener('focusout', (event) => {
  if (menuIsOpen() && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenu(false);
});
compactNav.addEventListener('change', () => setMenu(false));

/* ==========================================================================
   Capítulo e etapa ativos
   ========================================================================== */
const header = document.querySelector('[data-header]');
const chapterLinks = [...document.querySelectorAll('[data-chapter-link]')];
const stepLinks = [...document.querySelectorAll('[data-step-link]')];
const stepItems = stepLinks.map((link) => document.getElementById(link.hash.slice(1))).filter(Boolean);
const currentLabel = document.querySelector('[data-current-chapter]');
const sections = [...document.querySelectorAll('main > section[id]')];
let activeId = null;
let activeStep = null;

function setActive(id) {
  if (id === activeId) return;
  activeId = id;
  let label = '';
  for (const link of chapterLinks) {
    const match = link.hash === `#${id}`;
    if (match) {
      link.setAttribute('aria-current', 'location');
      if (link.closest('.chapters__list')) label = link.lastChild.textContent.trim();
    } else {
      link.removeAttribute('aria-current');
    }
  }
  if (currentLabel) currentLabel.textContent = label;
}

function setStep(id) {
  if (id === activeStep) return;
  activeStep = id;
  for (const link of stepLinks) {
    if (link.hash === `#${id}`) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
  for (const item of stepItems) item.toggleAttribute('data-current', item.id === id);
}

const lastAbove = (list, line) => list.reduce((found, el) => (el.getBoundingClientRect().top <= line ? el : found), list[0]);

function measureActive() {
  const top = header?.offsetHeight ?? 0;
  const atEnd = window.scrollY + window.innerHeight >= root.scrollHeight - 2;
  const section = atEnd ? sections[sections.length - 1] : lastAbove(sections, top + window.innerHeight * 0.3);
  if (section) setActive(section.id);
  if (stepItems.length) setStep(lastAbove(stepItems, window.innerHeight * 0.46).id);
}

/* ==========================================================================
   Movimento ligado à rolagem e onda 3D
   ========================================================================== */
const scrollMotion = createScrollMotion();
setupBackgrounds();
const choreography = createChoreography();
const tour = createTour(document.querySelector('[data-tour]'));
setupModelSection(document.querySelector('[data-model-box]'));
const layer = document.querySelector('[data-scene]');
let scene = null;
let sceneRequest = 0;

let measuring = 0;
const scheduleMeasure = () => {
  measuring ||= requestAnimationFrame(() => { measuring = 0; measureActive(); });
};

let laying = 0;
function relayout() {
  laying ||= requestAnimationFrame(() => {
    laying = 0;
    choreography.measure();
    measureActive();
    scrollMotion.request();
    scene?.request();
  });
}

window.addEventListener('scroll', () => { scheduleMeasure(); scrollMotion.request(); }, { passive: true });
window.addEventListener('resize', relayout, { passive: true });
new ResizeObserver(relayout).observe(document.querySelector('main')); // fontes, imagens, zoom

scrollMotion.setActive(!reducedMotion.matches);
tour.setActive(!reducedMotion.matches);

function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

function unmountScene() {
  sceneRequest += 1;
  scene?.destroy();
  scene = null;
}

/** Sem 3D: poster na abertura e no fechamento, sem áreas vazias. */
function blockScene() {
  sceneBlocked = true;
  unmountScene();
  keepingPlace(applyMode);
  relayout();
}

async function mountScene() {
  if (!layer || scene || !wants3d()) return;
  if (!hasWebGL2()) { blockScene(); return; }
  const request = ++sceneRequest;
  try {
    const { createHeroScene } = await import('./hero-scene.js');
    if (request !== sceneRequest || !wants3d()) return;
    choreography.measure();
    scene = createHeroScene(layer, { readFrame: choreography.read, onFail: blockScene });
  } catch (error) {
    console.warn('Cena 3D indisponível; a composição estática foi mantida.', error);
    blockScene();
  }
}

reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) unmountScene();
  keepingPlace(() => {
    applyMode();
    scrollMotion.setActive(!reducedMotion.matches);
    tour.setActive(!reducedMotion.matches);
  });
  relayout();
  mountScene();
});

requestAnimationFrame(() =>
  requestAnimationFrame(() => {
    if ('requestIdleCallback' in window) requestIdleCallback(mountScene, { timeout: 900 });
    else setTimeout(mountScene, 150);
  }),
);

/* ==========================================================================
   Âncoras, histórico e foco
   ========================================================================== */
function focusTarget(id) {
  const target = id && document.getElementById(id);
  if (!target) return;
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  scheduleMeasure();
}

/**
 * Vai a um capítulo. Por clique, a página troca num fundido curto (View
 * Transitions); por teclado ou com movimento reduzido, a troca é imediata.
 */
const mainEl = document.querySelector('main');
let passage = null;
function travel(id, { animate = false } = {}) {
  const target = document.getElementById(id);
  if (!target) return;
  // o salto é imediato (a página nunca fica sem responder); só a chegada é suavizada
  if (location.hash !== `#${id}`) history.pushState(null, '', `#${id}`);
  target.scrollIntoView({ block: 'start', behavior: 'instant' });
  setActive(id);
  focusTarget(id);
  passage?.cancel();
  passage = null;
  if (!animate || reducedMotion.matches || !mainEl?.animate) return;
  passage = mainEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: EASE_OUT });
  const current = passage;
  current.finished.catch(() => {}).finally(() => { if (passage === current) passage = null; });
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || link.target || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const id = decode(link.getAttribute('href'));
  const target = document.getElementById(id);
  if (!target) return;
  setMenu(false);
  if (sections.includes(target)) setActive(id); // muda de imediato
  if (link.matches('[data-step-link]')) setStep(id);
  if (sections.includes(target) && !fromKeyboard(event) && !reducedMotion.matches) {
    event.preventDefault();
    travel(id, { animate: true });
    return;
  }
  // a navegação nativa (rolagem e histórico) acontece depois deste manipulador
  setTimeout(() => focusTarget(id), 0);
});

/* ==========================================================================
   Trilho lateral e setas do teclado
   ========================================================================== */
const rail = document.createElement('nav');
rail.className = 'rail';
rail.setAttribute('aria-hidden', 'true'); // repete o menu de capítulos, só para o mouse
const railList = document.createElement('ol');
for (const link of [...chapterLinks]) {
  const item = document.createElement('li');
  const copy = document.createElement('a');
  copy.href = link.hash;
  copy.tabIndex = -1;
  copy.dataset.chapterLink = '';
  const [num, name] = [link.querySelector('.chapters__num')?.textContent ?? '', link.lastChild.textContent.trim()];
  copy.innerHTML = '<span class="rail__label"></span><span class="rail__num"></span><span class="rail__tick"></span>';
  copy.children[0].textContent = name;
  copy.children[1].textContent = num;
  item.append(copy);
  railList.append(item);
  chapterLinks.push(copy);
}
const railKeys = document.createElement('p');
railKeys.className = 'rail__keys';
railKeys.textContent = '← → mudam de capítulo';
rail.append(railList, railKeys);
document.querySelector('[data-header]')?.after(rail);
document.querySelector('[data-key-hint]')?.removeAttribute('hidden');
if (activeId) { const id = activeId; activeId = null; setActive(id); } // marca o capítulo atual também no trilho

document.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (menuIsOpen() || document.querySelector('dialog[open]')) return;
  // onde as setas já têm função (vídeo, campos, maquete, listas de seleção), elas ficam com o controle
  if (event.target instanceof Element && event.target.closest('input, textarea, select, video, audio, canvas, [contenteditable], [data-model-box], [data-tour]')) return;
  const index = sections.findIndex((section) => section.id === activeId);
  const next = sections[index + (event.key === 'ArrowRight' ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  travel(next.id);
});

window.addEventListener('popstate', () => {
  setMenu(false);
  if (location.hash) setTimeout(() => focusTarget(decode(location.hash)), 0);
  else scheduleMeasure();
});
window.addEventListener('hashchange', () => focusTarget(decode(location.hash)));

// Link direto: reposiciona depois que o layout assumiu a altura final.
if (location.hash) {
  const id = decode(location.hash);
  const isFirstVisit = performance.getEntriesByType('navigation')[0]?.type === 'navigate';
  const align = () => {
    const target = document.getElementById(id);
    if (!target) return;
    if (isFirstVisit) target.scrollIntoView({ block: 'start', behavior: 'instant' });
    focusTarget(id);
  };
  if (document.readyState === 'complete') align();
  else window.addEventListener('load', align, { once: true });
}
relayout();
measureActive();

/* ==========================================================================
   Ambientes
   ========================================================================== */
for (const rooms of document.querySelectorAll('[data-rooms]')) {
  const picker = rooms.querySelector('[data-room-picker]');
  if (!picker) continue;
  const buttons = [...picker.querySelectorAll('button')];
  const panels = [...rooms.querySelectorAll('[data-room-panel]')];
  let animations = [];
  picker.hidden = false;
  buttons.forEach((button, index) => {
    button.addEventListener('click', (event) => {
      const changed = button.getAttribute('aria-pressed') !== 'true';
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
      panels.forEach((panel, i) => panel.toggleAttribute('data-inactive', i !== index));
      // Só a imagem faz uma passagem breve; nome e frase trocam na hora.
      animations.forEach((animation) => animation.cancel());
      animations = [];
      if (changed && !fromKeyboard(event) && !reducedMotion.matches) {
        animations = [...panels[index].querySelectorAll('[data-media-frame]')].map((frame) =>
          frame.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 200, easing: EASE_OUT }),
        );
      }
    });
  });
}

/* ==========================================================================
   Imagens ausentes
   ========================================================================== */
const markBroken = (img) => img.closest('[data-media-frame]')?.classList.add('is-broken');
document.addEventListener('error', (event) => {
  if (event.target instanceof HTMLImageElement) markBroken(event.target);
}, true);
for (const img of document.querySelectorAll('[data-media-frame] img')) {
  if (img.complete && img.getAttribute('src') && img.naturalWidth === 0) markBroken(img);
}

/* ==========================================================================
   Ampliação de imagem e vídeo
   ========================================================================== */
const dialog = document.querySelector('[data-media-dialog]');
if (dialog?.showModal) {
  const title = dialog.querySelector('[data-media-dialog-title]');
  const body = dialog.querySelector('[data-media-dialog-body]');
  const closeButton = dialog.querySelector('[data-media-close]');
  let opener = null;

  const fail = (href) => {
    const message = document.createElement('p');
    message.className = 'dialog-error';
    message.textContent = 'Não foi possível carregar esta mídia. ';
    const link = document.createElement('a');
    link.className = 'inline-link';
    link.href = href;
    link.textContent = 'Abrir o arquivo';
    message.append(link);
    body.replaceChildren(message);
  };

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-media]');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    opener = link;
    title.textContent = link.dataset.mediaTitle || 'Mídia';
    const href = link.href;

    if (link.dataset.media === 'video') {
      const video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      if (link.dataset.mediaPoster) video.poster = link.dataset.mediaPoster;
      if (link.dataset.mediaCaptions) {
        const track = document.createElement('track');
        Object.assign(track, { kind: 'captions', srclang: 'pt-BR', label: 'Português', src: link.dataset.mediaCaptions, default: true });
        video.append(track);
      }
      video.addEventListener('error', () => { if (dialog.open) fail(href); });
      video.src = href;
      body.replaceChildren(video);
    } else {
      const img = new Image();
      img.alt = link.dataset.mediaAlt || '';
      img.addEventListener('error', () => fail(href));
      img.src = href;
      body.replaceChildren(img);
    }

    dialog.toggleAttribute('data-instant', fromKeyboard(event));
    dialog.showModal();
    closeButton.focus();
  });

  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    const video = body.querySelector('video');
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    body.replaceChildren();
    opener?.focus({ preventScroll: true });
    opener = null;
  });
}

if (import.meta.hot) import.meta.hot.dispose(unmountScene);
