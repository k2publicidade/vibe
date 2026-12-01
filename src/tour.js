/**
 * Tour pela sede ligado à rolagem: o vídeo só avança quando o visitante rola.
 * Cada ambiente ocupa um trecho (data-start → data-end, em segundos).
 * Sem JavaScript ou com movimento reduzido, cada ambiente mostra a própria foto.
 */
const clamp = (v) => Math.min(1, Math.max(0, v));

export function createTour(box) {
  const screen = box?.querySelector('[data-tour-screen]');
  const video = screen?.querySelector('video');
  const rooms = box ? [...box.querySelectorAll('[data-tour-room]')] : [];
  const links = box ? [...box.querySelectorAll('[data-room-link]')] : [];
  if (!video || !rooms.length) return { setActive() {}, update() {} };

  const counter = screen.querySelector('[data-tour-name]');
  let active = false;
  let near = false;
  let failed = false;
  let wanted = 0;
  let current = -1;
  let frame = 0;

  function seek() {
    // um salto de cada vez: o próximo parte quando o anterior termina
    if (!video.duration || video.seeking) return;
    if (Math.abs(video.currentTime - wanted) > 0.034) video.currentTime = Math.min(wanted, video.duration - 0.05);
  }

  function load() {
    if (video.getAttribute('src') || failed) return;
    video.src = video.dataset.src;
    video.load();
  }

  function update() {
    frame = 0;
    const line = window.innerHeight * 0.72;
    let index = 0;
    rooms.forEach((room, i) => { if (room.getBoundingClientRect().top <= line) index = i; });
    const room = rooms[index];
    const rect = room.getBoundingClientRect();
    const progress = clamp((line - rect.top) / rect.height);

    if (index !== current) {
      current = index;
      links.forEach((link, i) => {
        if (i === index) link.setAttribute('aria-current', 'step');
        else link.removeAttribute('aria-current');
      });
      rooms.forEach((item, i) => item.toggleAttribute('data-current', i === index));
      if (counter) counter.textContent = room.dataset.name;
    }

    if (!active || !near) return;
    const start = Number(room.dataset.start);
    const end = Number(room.dataset.end);
    wanted = start + (end - start) * progress;
    seek();
  }

  const request = () => { frame ||= requestAnimationFrame(update); };

  video.addEventListener('seeked', seek);
  video.addEventListener('loadedmetadata', request);
  video.addEventListener('error', () => {
    failed = true;
    box.classList.add('tour--stills'); // sem vídeo, ficam as fotos
  });
  // o arquivo só é pedido quando o capítulo se aproxima
  new IntersectionObserver(([entry]) => {
    near = entry.isIntersecting;
    if (near && active) load();
    request();
  }, { rootMargin: '120% 0px' }).observe(box);
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request, { passive: true });
  // iOS só decodifica depois de um toque: prepara o quadro sem reproduzir
  window.addEventListener('touchstart', () => {
    if (!active || !video.getAttribute('src')) return;
    video.play().then(() => video.pause()).catch(() => {});
  }, { passive: true, once: true });

  return {
    setActive(value) {
      active = value;
      if (active && near) load();
      if (!active) video.pause();
      request();
    },
    update: request,
  };
}
