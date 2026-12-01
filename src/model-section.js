/**
 * Seção das salas em 3D. Sem JavaScript, todas as imagens ficam visíveis.
 * Com JavaScript: escolher a sala, entrar nela (tela cheia, primeira pessoa)
 * ou girar a maquete por fora. O 3D só é baixado quando pedido.
 */
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function setupModelSection(box) {
  if (!box) return;
  const rooms = [...box.querySelectorAll('[data-model-room]')];
  const picker = box.querySelector('[data-model-picker]');
  const controls = box.querySelector('[data-model-controls]');
  if (!rooms.length || !picker || !controls) return;

  const open = box.querySelector('[data-model-open]');
  const enter = box.querySelector('[data-walk-open]');
  const status = box.querySelector('[data-model-status]');
  const tools = [...box.querySelectorAll('[data-model-action]')];
  const choices = [...picker.querySelectorAll('button')];
  const data = (room) => ({
    url: room.dataset.model,
    view: JSON.parse(room.dataset.view),
    name: room.dataset.name,
  });
  let selected = 0;
  let viewer = null;
  let request = 0;

  /* ---------- maquete por fora ---------- */
  const say = (text) => { status.textContent = text; };

  function close(message = '') {
    request += 1;
    viewer?.destroy();
    viewer = null;
    box.classList.remove('is-3d');
    tools.forEach((button) => { button.hidden = true; });
    open.hidden = false;
    open.removeAttribute('aria-disabled');
    say(message);
  }

  async function display() {
    const room = rooms[selected];
    const { url, view, name } = data(room);
    const ticket = ++request;
    say(`Carregando ${name} em 3D…`);
    try {
      const shown = await viewer.show(room.querySelector('[data-model-view]'), { url, view, label: `Maquete 3D ilustrativa: ${name}` });
      if (!shown || ticket !== request) return;
      box.classList.add('is-3d');
      open.hidden = true;
      tools.forEach((button) => { button.hidden = false; });
      say('Arraste para os lados ou use os botões para girar.');
    } catch (error) {
      console.warn('Maquete 3D indisponível.', error);
      close('Não foi possível abrir a maquete em 3D. A imagem continua disponível.');
    }
  }

  function select(index) {
    selected = index;
    rooms.forEach((room, i) => { room.hidden = i !== index; });
    choices.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    if (viewer) display();
  }

  open.addEventListener('click', async () => {
    if (open.getAttribute('aria-disabled') === 'true') return;
    open.setAttribute('aria-disabled', 'true');
    say('Preparando a maquete…');
    try {
      const { createModelViewer } = await import('./maquete.js');
      viewer = createModelViewer({ onFail: () => close('O 3D foi interrompido. A imagem continua disponível.') });
      await display();
      if (viewer) tools[0]?.focus({ preventScroll: true });
    } catch (error) {
      console.warn('Maquete 3D indisponível.', error);
      close('Este aparelho não abriu o 3D. A imagem continua disponível.');
    }
  });

  choices.forEach((button, index) => button.addEventListener('click', () => select(index)));
  tools.forEach((button) => button.addEventListener('click', (event) => {
    const action = button.dataset.modelAction;
    if (action === 'close') {
      close();
      open.focus({ preventScroll: true });
      return;
    }
    viewer?.nudge(action, { instant: reducedMotion() || event.detail === 0 });
  }));

  /* ---------- dentro da sala ---------- */
  const dialog = document.querySelector('[data-walk]');
  if (dialog?.showModal && enter) setupWalk(dialog);

  function setupWalk(walkDialog) {
    const stageBox = walkDialog.querySelector('[data-walk-stage]');
    const title = walkDialog.querySelector('[data-walk-title]');
    const note = walkDialog.querySelector('[data-walk-status]');
    const nav = walkDialog.querySelector('[data-walk-rooms]');
    const photo = walkDialog.querySelector('[data-walk-photo]');
    const pads = [...walkDialog.querySelectorAll('[data-walk-move]')];
    let walker = null;
    let ticket = 0;
    let opener = null;

    const roomButtons = rooms.map((room, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.textContent = room.dataset.name;
      button.addEventListener('click', () => go(index));
      nav.append(button);
      return button;
    });

    function fail() {
      note.textContent = 'Não foi possível abrir a sala em 3D neste aparelho. Feche para ver a imagem.';
      walkDialog.classList.add('is-failed');
      walker?.destroy();
      walker = null;
    }

    async function go(index) {
      select(index);
      const room = rooms[index];
      const { url, view, name } = data(room);
      const current = ++ticket;
      title.textContent = name;
      roomButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      const real = room.querySelector('a[data-media]');
      photo.hidden = !real;
      if (real) photo.href = real.href;
      note.textContent = `Entrando: ${name}…`;
      walkDialog.classList.remove('is-ready');
      if (!walker) return;
      try {
        const done = await walker.enter({ url, data: view.walk, label: `Você está em: ${name}` });
        if (!done || current !== ticket) return;
        walkDialog.classList.add('is-ready');
        note.textContent = 'Arraste para olhar. Toque no chão para ir até lá, ou use as setas.';
      } catch (error) {
        console.warn('Sala em 3D indisponível.', error);
        fail();
      }
    }

    enter.addEventListener('click', async () => {
      opener = enter;
      close(); // a maquete por fora libera o seu contexto 3D
      walkDialog.classList.remove('is-failed');
      walkDialog.showModal();
      go(selected);
      try {
        const { createWalker } = await import('./maquete.js');
        if (!walkDialog.open) return;
        walker ??= createWalker(stageBox, { onFail: fail });
        await go(selected);
        walker?.canvas.focus({ preventScroll: true });
      } catch (error) {
        console.warn('Sala em 3D indisponível.', error);
        fail();
      }
    });

    for (const pad of pads) {
      const action = pad.dataset.walkMove;
      // segurar anda; Enter ou Espaço dão um passo
      pad.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        pad.setPointerCapture(event.pointerId);
        walker?.press(action, true);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, () => walker?.press(action, false));
      pad.addEventListener('click', (event) => { if (event.detail === 0) walker?.nudge(action); });
      pad.addEventListener('contextmenu', (event) => event.preventDefault());
    }

    walkDialog.querySelector('[data-walk-close]').addEventListener('click', () => walkDialog.close());
    walkDialog.addEventListener('close', () => {
      ticket += 1;
      walker?.destroy();
      walker = null;
      walkDialog.classList.remove('is-ready', 'is-failed');
      opener?.focus({ preventScroll: true });
    });
  }

  box.classList.add('is-interactive');
  picker.hidden = false;
  controls.hidden = !('WebGL2RenderingContext' in window);
  select(0);
}
