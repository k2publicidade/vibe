/**
 * Transforma o conteúdo de src/content.js em HTML no momento do build.
 * Assim, mídias e dados do caso continuam disponíveis sem JavaScript.
 *
 * No index.html, cada bloco substituível é marcado assim:
 *   <!--slot:nome-->conteúdo padrão<!--/slot:nome-->
 * Quando não há dado, o conteúdo padrão permanece.
 */

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => escapes[c]);
const url = (path) => (/^(https?:|mailto:|tel:|data:|#)/.test(path) ? path : `./${path.replace(/^\.?\//, '')}`);

function img(image, { sizes = '100vw', className = '', eager = false } = {}) {
  if (!image?.src) return '';
  const srcset = image.srcset?.length
    ? ` srcset="${image.srcset.map(([path, w]) => `${esc(url(path))} ${w}w`).join(', ')}" sizes="${sizes}"`
    : '';
  return (
    `<img${className ? ` class="${className}"` : ''} src="${esc(url(image.src))}"${srcset}` +
    ` width="${Number(image.width) || 1600}" height="${Number(image.height) || 1067}"` +
    ` alt="${esc(image.alt)}" loading="${eager ? 'eager' : 'lazy'}" decoding="async">`
  );
}

const original = (image) => url(image.original || image.src);

function zoomLink(image, title, label = 'Abrir imagem original') {
  return `<a class="text-link" href="${esc(original(image))}" data-media="image" data-media-title="${esc(title)}" data-media-alt="${esc(image.alt)}">${label}</a>`;
}

/* ---------- Estrutura ---------- */
function gallery(estrutura) {
  const rooms = [
    estrutura.fachada ? { uso: 'Fachada', ...estrutura.fachada } : null,
    ...[...(estrutura.ambientes ?? [])].sort((a, b) => String(a.uso).localeCompare(String(b.uso), 'pt-BR')),
  ].filter((room) => room?.imagem?.src && room.nome);
  if (!rooms.length) return null;

  const selectable = rooms.length > 1;
  const figures = rooms
    .map(
      (room, i) => `
      <figure class="room" id="ambiente-${i + 1}" data-room-panel${i ? ' data-inactive' : ''}>
        <div class="room__media" data-media-frame>${img(room.imagem, { sizes: '(min-width: 900px) 92vw, 100vw' })}</div>
        <figcaption class="room__caption">
          <p class="room__use">${esc(room.uso)}</p>
          <h3 class="room__name">${esc(room.nome)}</h3>
          <p>${esc(room.frase)}</p>
          ${zoomLink(room.imagem, room.nome)}
        </figcaption>
      </figure>`,
    )
    .join('');

  const picker = selectable
    ? `<div class="room-picker" role="group" aria-label="Escolher ambiente" data-room-picker hidden>${rooms
        .map(
          (room, i) =>
            `<button type="button" class="chip" aria-pressed="${i === 0}" aria-controls="ambiente-${i + 1}"><span class="chip__use">${esc(room.uso)}</span><span>${esc(room.nome)}</span></button>`,
        )
        .join('')}</div>`
    : '';

  return `<div class="rooms" data-rooms>${picker}<div class="rooms__stage">${figures}</div></div>`;
}

/* ---------- Maquete 3D ---------- */
function model(rooms = []) {
  const list = rooms.filter((r) => r.id && r.vista && r.imagem?.src && r.modelo);
  if (!list.length) return null;
  const tool = (action, label) => `<button type="button" class="button button--quiet" data-model-action="${action}" hidden>${label}</button>`;
  return `
    <div class="model" data-model-box>
      <div class="model__head">
        <h3>A sede em 3D</h3>
        <p>Entre em cada sala e caminhe por ela, ou veja a maquete por fora. Modelagem ilustrativa a partir dos vídeos: medidas e posições são aproximadas.</p>
      </div>
      <div class="model__picker" role="group" aria-label="Escolher sala da maquete" data-model-picker hidden>${list
        .map((r, i) => `<button type="button" class="chip" aria-pressed="${i === 0}" aria-controls="maquete-${esc(r.id)}">${esc(r.nome)}</button>`)
        .join('')}</div>
      <ol class="model__rooms">${list
        .map(
          (r) => `
        <li class="model__room" id="maquete-${esc(r.id)}" data-model-room data-name="${esc(r.nome)}" data-model="${esc(url(r.modelo))}" data-view="${esc(JSON.stringify(r.vista))}">
          <div class="model__view" data-model-view data-media-frame>${img(r.imagem, { sizes: '(min-width: 900px) 70vw, 100vw' })}</div>
          <div class="model__caption">
            <h4>${esc(r.nome)}</h4>
            <p>${esc(r.frase)}</p>
            ${r.foto ? zoomLink(r.foto, `${r.nome}: foto real`, 'Comparar com a foto real') : ''}
          </div>
        </li>`,
        )
        .join('')}</ol>
      <div class="model__controls" data-model-controls hidden>
        <button type="button" class="button" data-walk-open>Entrar na sala</button>
        <button type="button" class="button button--quiet" data-model-open>Ver maquete em 3D</button>
        ${tool('left', 'Girar para a esquerda')}${tool('right', 'Girar para a direita')}${tool('in', 'Aproximar')}${tool('out', 'Afastar')}${tool('reset', 'Vista inicial')}${tool('close', 'Fechar 3D')}
        <p class="model__status" data-model-status role="status"></p>
      </div>
    </div>`;
}

/* ---------- Tour em vídeo ---------- */
function tour(data) {
  const rooms = (data?.ambientes ?? []).filter((r) => r.id && r.nome && r.imagem?.src && r.fim > r.inicio);
  if (!data?.video || !rooms.length) return null;
  const cover = url(data.capa || rooms[0].imagem.src);
  return `
    <div class="tour" data-tour>
      <div class="tour__head">
        <h3>Por dentro da Vibe</h3>
        <p>Um percurso gravado nos ambientes: role para caminhar por eles ou assista ao vídeo completo, sem áudio.</p>
        <a class="button button--quiet" href="${esc(url(data.video))}" data-media="video" data-media-title="Percurso completo pelos ambientes (sem áudio)" data-media-poster="${esc(cover)}">Assistir ao percurso completo</a>
      </div>
      <div class="tour__body">
        <nav class="tour__rail" aria-label="Ambientes">
          <ol>${rooms.map((r) => `<li><a href="#ambiente-${esc(r.id)}" data-room-link><span>${esc(r.uso)}</span>${esc(r.nome)}</a></li>`).join('')}</ol>
        </nav>
        <div class="tour__screen" data-tour-screen aria-hidden="true">
          <video muted playsinline preload="none" disablepictureinpicture tabindex="-1" width="540" height="960" poster="${esc(cover)}" data-src="${esc(url(data.rolagem || data.video))}"></video>
          <p class="tour__caption" data-tour-name>${esc(rooms[0].nome)}</p>
        </div>
        <ol class="tour__rooms">${rooms
          .map(
            (r) => `
          <li class="tour__room" id="ambiente-${esc(r.id)}" tabindex="-1" data-tour-room data-name="${esc(r.nome)}" data-start="${Number(r.inicio)}" data-end="${Number(r.fim)}">
            <figure class="tour__photo" data-media-frame>${img(r.imagem, { sizes: '(min-width: 900px) 20vw, 70vw' })}</figure>
            <p class="tour__use">${esc(r.uso)}</p>
            <h4>${esc(r.nome)}</h4>
            <p class="tour__text">${esc(r.frase)}</p>
            ${zoomLink(r.imagem, r.nome)}
          </li>`,
          )
          .join('')}</ol>
      </div>
    </div>`;
}

/* ---------- Cenas (artistas e caso) ---------- */
function scene(item) {
  if (item?.tipo === 'video') {
    if (!item.src || !item.poster?.src) return '';
    if (item.comFala && !item.legendas) return '';
    const title = item.titulo || item.aconteceu || 'Vídeo';
    return `
      <figure class="scene">
        <div class="scene__media" data-media-frame>${img(item.poster, { sizes: '(min-width: 900px) 58vw, 100vw' })}</div>
        <figcaption>
          ${item.quem ? `<p class="scene__who">${esc(item.quem)}</p>` : ''}
          <p>${esc(item.aconteceu)}</p>
          <a class="button button--quiet" href="${esc(url(item.src))}" data-media="video" data-media-title="${esc(title)}" data-media-poster="${esc(url(item.poster.src))}"${item.legendas ? ` data-media-captions="${esc(url(item.legendas))}"` : ''}>Assistir ao vídeo<span class="sr-only">: ${esc(title)}</span></a>
        </figcaption>
      </figure>`;
  }
  if (!item?.imagem?.src) return '';
  return `
    <figure class="scene${item.imagem.height > item.imagem.width ? ' scene--portrait' : ''}">
      <div class="scene__media" data-media-frame>${img(item.imagem, { sizes: '(min-width: 900px) 30vw, 90vw' })}</div>
      <figcaption>
        ${item.quem ? `<p class="scene__who">${esc(item.quem)}</p>` : ''}
        <p>${esc(item.aconteceu)}</p>
        ${zoomLink(item.imagem, item.aconteceu || 'Imagem', 'Ampliar imagem')}
      </figcaption>
    </figure>`;
}

const sceneGrid = (items) => {
  const html = (items ?? []).map(scene).filter(Boolean);
  return html.length ? `<div class="scene-grid">${html.join('')}</div>` : null;
};

/* ---------- Métricas ---------- */
export function validMetrics(list = []) {
  const complete = (m) => m.indicador && m.valor !== undefined && m.valor !== '' && m.unidade && m.periodo && m.fonte;
  return { ok: list.filter(complete), rejected: list.filter((m) => !complete(m)) };
}

function metricsTable(list) {
  const { ok } = validMetrics(list);
  if (!ok.length) return null;
  return `
    <div class="metrics" role="region" aria-label="Indicadores do lançamento" tabindex="0">
      <table>
        <caption>Indicadores do lançamento</caption>
        <thead><tr><th scope="col">Indicador</th><th scope="col">Valor</th><th scope="col">Período</th><th scope="col">Fonte</th></tr></thead>
        <tbody>${ok
          .map(
            (m) =>
              `<tr><th scope="row">${esc(m.indicador)}</th><td><strong>${esc(m.valor)}</strong> ${esc(m.unidade)}</td><td>${esc(m.periodo)}</td><td>${esc(m.fonte)}</td></tr>`,
          )
          .join('')}</tbody>
      </table>
    </div>`;
}

/* ---------- Caso real ---------- */
const fichaLabels = {
  artista: 'Artista',
  faixa: 'Faixa',
  formato: 'Formato',
  dataDeLancamento: 'Data de lançamento',
  isrc: 'ISRC',
  upc: 'UPC',
  plataformas: 'Plataformas',
};

function caseSlots(caso) {
  if (!caso?.publicado) return {};
  const rows = Object.entries(fichaLabels)
    .filter(([key]) => caso.ficha?.[key])
    .map(([key, label]) => `<div><dt>${label}</dt><dd>${esc(caso.ficha[key])}</dd></div>`)
    .join('');

  const slots = {
    'lancamento-titulo': 'Do encontro ao lançamento',
    'lancamento-intro': caso.resumo ? esc(caso.resumo) : null,
    'caso-ficha': rows ? `<dl class="ficha" aria-label="Ficha do lançamento">${rows}</dl>` : null,
  };

  for (const [id, step] of Object.entries(caso.etapas ?? {})) {
    if (!step?.texto) continue;
    const record = step.registro?.url
      ? `<p><a class="text-link" href="${esc(url(step.registro.url))}">${esc(step.registro.rotulo || 'Ver registro')}</a></p>`
      : '';
    slots[`etapa-${id}-caso`] =
      `<div class="step-case"><h4>Neste lançamento</h4><p>${esc(step.texto)}</p>` +
      `${step.papel ? `<p><strong>Papel da Vibe:</strong> ${esc(step.papel)}</p>` : ''}${record}</div>`;
    slots[`etapa-${id}-midia`] = sceneGrid(step.midia);
  }
  return slots;
}

/* ---------- Operação, sistemas, fechamento ---------- */
function operationPhotos(photos = []) {
  const items = photos.filter((p) => p?.imagem?.src && p.funcao);
  if (!items.length) return null;
  return `<div class="team">${items
    .map(
      (p) => `
      <figure class="team__item">
        <div class="team__media" data-media-frame>${img(p.imagem, { sizes: '(min-width: 900px) 33vw, 100vw' })}</div>
        <figcaption><strong>${esc(p.funcao)}</strong>${p.nome ? `<span>${esc(p.nome)}${p.cargo ? `, ${esc(p.cargo)}` : ''}</span>` : ''}</figcaption>
      </figure>`,
    )
    .join('')}</div>`;
}

function systemShot(shot) {
  if (!shot?.imagem?.src) return null;
  return `
    <figure class="shot">
      <div class="shot__media" data-media-frame>${img(shot.imagem, { sizes: '(min-width: 900px) 50vw, 100vw' })}</div>
      <figcaption>${esc(shot.legenda)} ${zoomLink(shot.imagem, shot.legenda || 'Captura do sistema', 'Ampliar captura')}</figcaption>
    </figure>`;
}

function closingActions(contact) {
  if (!contact?.aprovado || !contact.href) return null;
  return (
    `<a class="button" href="${esc(url(contact.href))}">${esc(contact.rotulo || 'Conversar com a Vibe')}</a>` +
    `<a class="text-link" href="#operacao">Rever a operação</a>`
  );
}

/* ---------- Casting, negócio e rodada ---------- */
const list = (cls, items, tag = 'ul') => (items.length ? `<${tag} class="${cls}">${items.join('')}</${tag}>` : null);
const pending = '<span class="todo">A preencher</span>';
const or = (value) => (value ? esc(value) : pending);

function casting(artists = []) {
  const complete = artists.filter((a) => a.nome && a.audiencia && a.metrica && a.data);
  return list('roster', complete.map((a) =>
    `<li><span class="roster__name">${esc(a.nome)}</span><span class="roster__reach">${esc(a.audiencia)}</span><span class="roster__note">${esc(a.metrica)}, ${esc(a.data)}${a.destaque ? `. ${esc(a.destaque)}` : ''}</span></li>`));
}

const revenue = (items = []) =>
  list('ledger', items.filter((i) => i.nome).map((i) => `<li><h4>${esc(i.nome)}</h4><p>${or(i.descricao)}</p></li>`));

function traction(metrics = []) {
  const { ok } = validMetrics(metrics);
  return list('blanks', ok.map((m) => `<li><h4>${esc(m.indicador)}</h4><p><strong>${esc(m.valor)}</strong> ${esc(m.unidade)}. ${esc(m.periodo)}. Fonte: ${esc(m.fonte)}</p></li>`));
}

function table(label, head, rows, cls = 'compare') {
  const cell = (c, i) => `<td role="cell" data-col="${esc(head[i + 1])}">${c}</td>`;
  return `<div class="table-scroll"><table class="${cls}" role="table"><caption class="sr-only">${label}</caption>` +
    `<thead role="rowgroup"><tr role="row">${head.map((h) => `<th scope="col" role="columnheader">${esc(h)}</th>`).join('')}</tr></thead>` +
    `<tbody role="rowgroup">${rows.map(([name, ...cells]) => `<tr role="row"><th scope="row" role="rowheader">${esc(name)}</th>${cells.map(cell).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function competition(data) {
  if (!data?.linhas?.length) return null;
  const rivals = data.concorrentes ?? ['ONErpm', 'DistroKid'];
  const sources = data.linhas.map((l) => l.fonte).filter(Boolean);
  return table('Comparação com concorrentes', ['Critério', 'Vibe Distro', ...rivals],
    data.linhas.map((l) => [l.criterio, or(l.vibe), ...rivals.map((_, i) => or(l.outros?.[i]))])) +
    (sources.length ? `<p class="note">Fontes: ${[...new Set(sources)].map(esc).join('; ')}.</p>` : '');
}

function projections(data) {
  if (!data?.linhas?.length || !data.anos?.length || !data.premissas) return null;
  return table('Projeções', ['Indicador', ...data.anos],
    data.linhas.map((l) => [l.unidade ? `${l.indicador} (${l.unidade})` : l.indicador, ...data.anos.map((_, i) => or(l.valores?.[i]))]), 'compare compare--years') +
    `<p class="note">Projeção, não é resultado. Premissas: ${esc(data.premissas)}</p>`;
}

const team = (people = []) =>
  list('blanks', people.filter((p) => p.nome && p.funcao).map((p) => `<li><h4>${esc(p.nome)}</h4><p>${esc(p.funcao)}${p.experiencia ? `. ${esc(p.experiencia)}` : ''}</p></li>`));

function raise(data) {
  if (!data || !(data.valor || data.uso || data.participacao)) return null;
  return `<dl class="raise"><div><dt>Valor da rodada</dt><dd>${or(data.valor)}</dd></div><div><dt>Uso dos recursos</dt><dd>${or(data.uso)}</dd></div><div><dt>Participação oferecida</dt><dd>${or(data.participacao)}</dd></div></dl>`;
}

const roadmap = (phases = []) =>
  list('roadmap', phases.filter((p) => p.fase).map((p) => `<li><h4>${esc(p.fase)}</h4><p>${or([p.periodo, p.entregas].filter(Boolean).join(': '))}</p></li>`), 'ol');

export function buildSlots(content) {
  const slots = {
    'estrutura-maquete': model(content.estrutura?.maquete),
    'estrutura-tour': tour(content.estrutura?.tour),
    'estrutura-galeria': gallery(content.estrutura ?? {}),
    'artistas-midia': sceneGrid(content.artistas?.cenas),
    metricas: content.lancamento?.publicado ? metricsTable(content.lancamento.metricas) : null,
    'operacao-fotos': operationPhotos(content.operacao?.fotos),
    'fechamento-acoes': closingActions(content.contato),
    casting: casting(content.casting),
    'modelo-receita': revenue(content.negocio?.modeloReceita),
    tracao: traction(content.negocio?.tracao),
    concorrencia: competition(content.negocio?.concorrencia),
    equipe: team(content.rodada?.equipe),
    projecoes: projections(content.rodada?.projecoes),
    captacao: raise(content.rodada?.captacao),
    roadmap: roadmap(content.rodada?.roadmap),
    ...caseSlots(content.lancamento),
  };
  for (const [id, shot] of Object.entries(content.sistemas?.capturas ?? {})) {
    slots[`sistema-${id}-captura`] = systemShot(shot);
  }
  return slots;
}

export function render(html, content) {
  const slots = buildSlots(content);
  return html.replace(/<!--slot:([\w-]+)-->([\s\S]*?)<!--\/slot:\1-->/g, (_, name, fallback) => slots[name] ?? fallback);
}

/** Lista todos os caminhos locais citados no conteúdo, para conferir se existem. */
export function mediaPaths(value, found = []) {
  if (typeof value === 'string') {
    if (/^\.?\/?(media|media-teste)\//.test(value)) found.push(value.replace(/^\.?\//, ''));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => mediaPaths(v, found));
  }
  return found;
}
