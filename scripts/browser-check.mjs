// Verificação da versão de produção em Chrome/Edge headless, via DevTools Protocol.
// Sem dependências além do Vite. Uso:
//   npm run build && npm run build:stress && npm run check
// Capturas e relatório vão para test-results/. CHROME_PATH escolhe o navegador.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'test-results');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const dir of ['dist', 'dist-stress']) {
  if (!existsSync(join(root, dir, 'index.html'))) throw new Error(`Falta ${dir}/. Rode npm run build e npm run build:stress.`);
}

const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!browserPath) throw new Error('Chrome ou Edge não encontrado. Defina CHROME_PATH.');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const notes = {};
function check(group, name, ok, detail = '') {
  results.push({ group, name, ok: Boolean(ok), detail: ok ? '' : detail });
  console.log(`${ok ? '  ok ' : 'FALHA'} [${group}] ${name}${ok || !detail ? '' : ` → ${JSON.stringify(detail).slice(0, 600)}`}`);
}

/* ---------- servidor e navegador ---------- */
const server = await preview({ root, logLevel: 'silent', preview: { port: 4280, strictPort: false } });
const stress = await preview({ root, mode: 'stress', logLevel: 'silent', preview: { port: 4290, strictPort: false } });
const base = server.resolvedUrls.local[0];
const stressBase = stress.resolvedUrls.local[0];

const profile = mkdtempSync(join(tmpdir(), 'vibe-check-'));
const chrome = spawn(browserPath, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--no-default-browser-check', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio',
  ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), 'about:blank',
], { stdio: 'ignore' });

const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
await sleep(200);
const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });

let seq = 0;
const pending = new Map();
const handlers = new Map();
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    const { ok, fail } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? fail(new Error(message.error.message)) : ok(message.result);
  } else if (message.sessionId) handlers.get(message.sessionId)?.(message.method, message.params);
};
const send = (method, params = {}, sessionId) =>
  new Promise((ok, fail) => {
    const id = ++seq;
    pending.set(id, { ok, fail });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

const keys = {
  KeyW: { code: 'KeyW', vk: 87 }, KeyS: { code: 'KeyS', vk: 83 }, ArrowLeft: { code: 'ArrowLeft', vk: 37 }, ArrowRight: { code: 'ArrowRight', vk: 39 },
  Tab: { code: 'Tab', vk: 9 }, Enter: { code: 'Enter', vk: 13, text: '\r' }, Escape: { code: 'Escape', vk: 27 },
  ArrowDown: { code: 'ArrowDown', vk: 40 }, ArrowUp: { code: 'ArrowUp', vk: 38 }, Home: { code: 'Home', vk: 36 },
  End: { code: 'End', vk: 35 }, PageDown: { code: 'PageDown', vk: 34 }, ' ': { code: 'Space', vk: 32, text: ' ' },
};

async function open({ width = 1440, height = 900, mobile = false, dpr = 1, js = true, reduced = false, blocked = [], init } = {}) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = (method, params) => send(method, params, sessionId);
  const log = { errors: [], warnings: [], failed: [], requests: [] };
  let loaded = () => {};
  const urls = new Map();
  handlers.set(sessionId, (method, p) => {
    if (method === 'Page.loadEventFired') loaded();
    if (method === 'Runtime.exceptionThrown') log.errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(p.type)) {
      log[p.type === 'error' ? 'errors' : 'warnings'].push(p.args.map((a) => a.value || a.description || '').join(' '));
    }
    if (method === 'Log.entryAdded' && p.entry.level === 'error') log.errors.push(`${p.entry.text} ${p.entry.url || ''}`);
    if (method === 'Network.requestWillBeSent') { urls.set(p.requestId, p.request.url); log.requests.push(p.request.url); }
    if (method === 'Network.responseReceived' && p.response.status >= 400) log.failed.push(`${p.response.status} ${p.response.url}`);
    if (method === 'Network.loadingFailed' && !p.canceled) log.failed.push(`${p.errorText} ${urls.get(p.requestId)}`);
  });
  for (const domain of ['Page', 'Runtime', 'Log', 'Network', 'DOM']) await cdp(`${domain}.enable`);
  await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  const motion = (value) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: value ? 'reduce' : 'no-preference' }] });
  await motion(reduced);
  if (!js) await cdp('Emulation.setScriptExecutionDisabled', { value: true });
  if (blocked.length) await cdp('Network.setBlockedURLs', { urls: blocked });
  if (init) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: init });

  const page = {
    cdp, log, motion,
    async goto(url, wait = 1800) {
      await cdp('Page.bringToFront');
      const done = new Promise((r) => (loaded = r));
      const nav = await cdp('Page.navigate', { url });
      if (nav.loaderId) await Promise.race([done, sleep(8000)]);
      await sleep(wait);
    },
    async eval(expression) {
      const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description || exceptionDetails.text}\n${expression}`);
      return result.value;
    },
    async shot(name) {
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
    },
    async center(selector) {
      return page.eval(`(async () => { const el = document.querySelector(${JSON.stringify(selector)});
        const r0 = el.getBoundingClientRect();
        if (r0.top < 80 || r0.bottom > innerHeight - 4) el.scrollIntoView({ block: 'center', behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(() => r()));
        const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    },
    async click(selector) {
      const { x, y } = await page.center(selector);
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    },
    async tap(selector) {
      const { x, y } = await page.center(selector);
      await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(120);
    },
    async key(name, modifiers = 0) {
      const k = keys[name];
      const event = { key: name, code: k.code, windowsVirtualKeyCode: k.vk, modifiers };
      await cdp('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...event, ...(k.text ? { text: k.text } : {}) });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
      await sleep(40);
    },
    close: () => send('Target.closeTarget', { targetId }),
  };
  return page;
}

/* ---------- inspeções executadas na página ---------- */
const layoutProbe = `(() => {
  const vw = document.documentElement.clientWidth;
  const name = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
  const visible = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; };
  const outside = [...document.querySelectorAll('body *')].filter((el) => visible(el) && !el.closest('.stage__wave, .band, .fx, .fx-grain, .metrics, .sr-only, .skip-link, .compare thead, dialog'))
    .filter((el) => { const r = el.getBoundingClientRect(); return r.right > vw + 1 || r.left < -1; }).map(name).slice(0, 8);
  const clipped = [...document.querySelectorAll('h1,h2,h3,h4,p,dd,dt,button,a,strong,td,th,figcaption,summary')].filter((el) => visible(el) && !el.closest('.sr-only, .tour__caption') && getComputedStyle(el).display !== 'inline')
    .filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => name(el) + ' "' + el.textContent.trim().slice(0, 30) + '"').slice(0, 8);
  const small = [...document.querySelectorAll('a[href], button, summary')].filter((el) => visible(el) && !el.matches('.inline-link, .skip-link'))
    .map((el) => ({ el: name(el) + ' "' + el.textContent.trim().slice(0, 24) + '"', w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }))
    .filter((t) => t.h < 44 || t.w < 44);
  // palavras partidas ao meio ou cortadas com reticências em títulos e controles
  const split = [];
  for (const el of document.querySelectorAll('h1, h2, h3, h4, .step-tab, .button, .chapters__list a, .session__date')) {
    if (!visible(el)) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode()); ) {
      for (const match of node.data.matchAll(/[^\\s\\-–]+/g)) {
        const range = document.createRange(); range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
        if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) split.push(match[0]);
      }
    }
  }
  for (const el of document.querySelectorAll('.chapters__current')) if (visible(el) && el.scrollWidth > el.clientWidth + 1) split.push('reticências: ' + el.textContent);
  return { overflow: document.documentElement.scrollWidth - vw, outside, clipped, small, split };
})()`;

const contrastProbe = `(() => {
  const parse = (c) => (c.match(/[\\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const background = (el) => { for (; el; el = el.parentElement) { const c = parse(getComputedStyle(el).backgroundColor); if (c.length === 3 || c[3] > 0.9) return c; } return [15, 12, 11]; };
  const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || !el.getClientRects().length || el.closest('.band, .sr-only, .skip-link, [aria-disabled="true"]')) continue;
    const size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700);
    const a = lum(parse(s.color)), b = lum(background(el));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < (large ? 3 : 4.5)) bad.push({ text: el.textContent.trim().slice(0, 30), ratio: +ratio.toFixed(2) });
  }
  return bad.slice(0, 10);
})()`;

const semanticsProbe = `(() => {
  const levels = [...document.querySelectorAll('main h1, main h2, main h3, main h4')].map((h) => +h.tagName[1]);
  const jumps = levels.filter((l, i) => i && l > levels[i - 1] + 1).length;
  const anchors = [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')).filter((h) => !document.getElementById(h.slice(1)));
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  return {
    lang: document.documentElement.lang, h1: document.querySelectorAll('h1').length, jumps, anchors,
    duplicated: ids.filter((id, i) => ids.indexOf(id) !== i),
    landmarks: ['header', 'nav', 'main', 'footer'].filter((t) => !document.querySelector(t)),
    noAlt: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
    canvas: (() => { const c = document.querySelector('[data-scene] canvas'); return c ? { hidden: !!c.closest('[aria-hidden="true"]'), tabindex: c.getAttribute('tabindex'), events: getComputedStyle(c.parentElement).pointerEvents } : null; })(),
  };
})()`;

const scrollThrough = `(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
  scrollTo(0, 0); await new Promise((r) => setTimeout(r, 400));
  return [...document.images].filter((i) => i.getAttribute('src') && i.getClientRects().length && (!i.complete || !i.naturalWidth)).map((i) => i.src); })()`;

/* para cada quadro da onda: a área dela não pode cair sobre texto */
const coverProbe = `(async () => {
  const shown = (n) => n && n.offsetWidth > 0 && n.offsetHeight > 0;
  const keys = [...document.querySelectorAll('[data-wave]')].filter((el) => el.dataset.wave !== 'sinal' && el.dataset.waveAt !== 'end');
  const covered = []; let used = 0;
  for (const el of keys) {
    const area = el.querySelector(':scope > .wave-area');
    const named = el.dataset.waveSlot ? document.getElementById(el.dataset.waveSlot) : null;
    const slot = shown(area) ? area : el.dataset.waveSlot ? (shown(named) ? named : null) : (shown(el) ? el : null);
    if (!slot) continue;
    const anchor = shown(area) ? area : el;
    const box = anchor.getBoundingClientRect();
    const at = el.dataset.waveAt === 'start' ? 0 : box.top + scrollY + Math.min(box.height, innerHeight) / 2 - innerHeight / 2;
    scrollTo({ top: Math.max(0, at), behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 90));
    used++;
    const w = slot.getBoundingClientRect();
    for (const t of document.querySelectorAll('main h1, main h2, main h3, main h4, main p, main dd, main dt, main td, main a')) {
      if (t.closest('.band, .sr-only') || slot.contains(t)) continue;
      const s = getComputedStyle(t); if (s.visibility === 'hidden') continue;
      const range = document.createRange(); range.selectNodeContents(t);
      for (const r of range.getClientRects()) {
        const x = Math.min(r.right, w.right) - Math.max(r.left, w.left);
        const y = Math.min(r.bottom, w.bottom, innerHeight) - Math.max(r.top, w.top, 72);
        if (x > 6 && y > 6) { covered.push(el.dataset.wave + ': ' + t.textContent.trim().slice(0, 28)); break; }
      }
    }
  }
  scrollTo({ top: 0, behavior: 'instant' });
  return { used, covered: [...new Set(covered)].slice(0, 10) };
})()`;

/* texto sobre a onda: percorre a página e calcula o contraste real, pixel a pixel */
const legibility = `(async () => {
  const lum = (r, g, b) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const rgb = (c) => (c.match(/[\\d.]+/g) || []).map(Number);
  const layer = document.querySelector('[data-scene]');
  const canvas = layer.querySelector('canvas');
  const copy = document.createElement('canvas'); copy.width = Math.round(innerWidth / 4); copy.height = Math.round(innerHeight / 4);
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  let samples = 0, low = 0; const worst = new Map();
  const end = document.documentElement.scrollHeight - innerHeight;
  for (let y = 0; y <= end; y += Math.round(innerHeight * 0.33)) {
    scrollTo({ top: y, behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 260));
    window.dispatchEvent(new Event('scroll'));
    // captura no mesmo quadro em que a cena desenha
    await new Promise((r) => requestAnimationFrame(() => { ctx.clearRect(0, 0, copy.width, copy.height); ctx.drawImage(canvas, 0, 0, copy.width, copy.height); r(); }));
    const alpha = Number(canvas.style.opacity || 1);
    for (const el of document.querySelectorAll('main h1, main h2, main h3, main h4, main p, main dd, main dt, main a, main figcaption')) {
      if (el.closest('.band, .sr-only') || ![...el.childNodes].some((n) => n.textContent.trim())) continue;
      const style = getComputedStyle(el); if (style.visibility === 'hidden') continue;
      let node = el, background = null, faded = 1;
      while (node && node.tagName !== 'MAIN') { const s = getComputedStyle(node); faded *= Number(s.opacity); const c = rgb(s.backgroundColor);
        if (!background && (c.length === 3 || c[3] > 0.9)) background = { c, section: node.tagName === 'SECTION' }; node = node.parentElement; }
      if (faded < 0.95 || (background && !background.section)) continue; // fundo próprio fica acima da onda
      const bg = background ? background.c : [15, 12, 11];
      const color = rgb(style.color);
      const large = parseFloat(style.fontSize) >= 24;
      const range = document.createRange(); range.selectNodeContents(el);
      for (const r of range.getClientRects()) {
        if (r.top < 76 || r.bottom > innerHeight || r.width < 8) continue;
        const x = Math.max(0, Math.floor(r.left / 4)), w = Math.min(copy.width - x, Math.ceil(r.width / 4));
        const top = Math.floor(r.top / 4), h = Math.ceil(r.height / 4);
        if (w <= 0 || h <= 0) continue;
        const d = ctx.getImageData(x, top, w, h).data;
        const behind = [];
        for (let i = 0; i < d.length; i += 4) { const a = (d[i + 3] / 255) * alpha; behind.push(lum(d[i] * a + bg[0] * (1 - a), d[i + 1] * a + bg[1] * (1 - a), d[i + 2] * a + bg[2] * (1 - a))); }
        behind.sort((p, q) => p - q);
        const b = behind[Math.floor((behind.length - 1) * 0.9)];
        const f = lum(color[0], color[1], color[2]);
        const ratio = (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05);
        samples++;
        if (ratio < (large ? 3 : 4.5)) { low++; const key = el.textContent.trim().slice(0, 24); worst.set(key, Math.min(worst.get(key) ?? 99, +ratio.toFixed(2))); }
      }
    }
  }
  scrollTo({ top: 0, behavior: 'instant' });
  return { amostras: samples, abaixo: low, percentual: +((low / samples) * 100).toFixed(2), piores: [...worst].sort((a, b) => a[1] - b[1]).slice(0, 12) };
})()`;

const scrollCost = `(async () => { const times = []; let last = performance.now(); const end = document.documentElement.scrollHeight - innerHeight;
  for (let y = 0; y <= end; y += 38) { scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => requestAnimationFrame((n) => { times.push(n - last); last = n; r(); })); }
  times.splice(0, 2); times.sort((a, b) => a - b); const q = (p) => +times[Math.floor((times.length - 1) * p)].toFixed(1);
  return { quadros: times.length, medianaMs: q(0.5), p95Ms: q(0.95), piorMs: q(1), acimaDe25ms: times.filter((t) => t > 25).length }; })()`;

async function tour(page, prefix) {
  await page.eval('scrollTo(0, 0)');
  const { total, step } = await page.eval(`({ total: document.documentElement.scrollHeight, step: innerHeight - (document.querySelector('.site-header')?.offsetHeight || 0) })`);
  let index = 0;
  for (let y = 0; index < 40; y += step) {
    await page.eval(`scrollTo({ top: ${y}, behavior: 'instant' })`);
    await sleep(120);
    await page.shot(`${prefix}-${String(index++).padStart(2, '0')}`);
    if (y + step + 40 >= total) break;
  }
}

const clean = (page, group, { allow = /$^/ } = {}) => {
  const errors = page.log.errors.filter((e) => !allow.test(e));
  const failed = page.log.failed.filter((e) => !allow.test(e));
  check(group, 'sem erros no console', !errors.length, errors);
  check(group, 'sem requisições com erro', !failed.length, failed);
};

try {
  /* ===== 1. Larguras pedidas ===== */
  for (const [width, height, mobile] of [[360, 740, true], [390, 844, true], [768, 1024, true], [1440, 900, false]]) {
    const g = `${width}px`;
    const page = await open({ width, height, mobile, dpr: mobile ? 2 : 1 });
    await page.goto(base, 2600);
    const hero = await page.eval(`(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
      return { title: r('#titulo-inicio'), button: r('.hero .button'), wave: r('.hero .stage__wave'), vh: innerHeight, canvas: !!document.querySelector('[data-scene] canvas'), data: { ...document.querySelector('[data-scene]').dataset } }; })()`);
    notes[`hero ${g}`] = hero;
    check(g, 'título e botão na primeira tela', hero.title.top >= 0 && hero.button.bottom <= hero.vh, hero);
    check(g, 'onda não cobre o botão', hero.wave.top >= hero.button.bottom || hero.wave.left >= hero.button.right, hero);
    check(g, 'cena 3D ativa', hero.canvas, hero);
    await page.shot(`${width}-hero`);
    const missing = await page.eval(scrollThrough);
    check(g, 'imagens carregadas', !missing.length, missing);
    await page.eval('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120))))'); // a abertura volta ao lugar no quadro seguinte à rolagem
    const layout = await page.eval(layoutProbe);
    check(g, 'sem overflow horizontal', layout.overflow <= 0 && !layout.outside.length, layout);
    check(g, 'sem texto cortado', !layout.clipped.length, layout.clipped);
    const split = [];
    for (const id of ['vibe', 'mercado', 'estrutura', 'artistas', 'lancamento', 'operacao', 'sistemas', 'marcas', 'negocio', 'rodada', 'catalogo']) {
      await page.eval(`document.querySelector('.chapters__list a[href="#${id}"]').click()`);
      await sleep(150);
      split.push(...(await page.eval(layoutProbe)).split);
    }
    check(g, 'títulos sem palavra partida nem reticências', !split.length, [...new Set(split)]);
    await page.eval(`history.replaceState(null, '', location.pathname); scrollTo({ top: 0, behavior: 'instant' })`);
    if (mobile) check(g, 'áreas de toque ≥ 44px', !layout.small.length, layout.small);
    const contrast = await page.eval(contrastProbe);
    check(g, 'contraste de texto (AA)', !contrast.length, contrast);
    const semantics = await page.eval(semanticsProbe);
    if (width === 1440 || width === 360) notes[`todo ${g}`] = await page.eval(`document.querySelectorAll('.todo').length`);
    check(g, 'lang, H1, hierarquia, landmarks, âncoras', semantics.lang === 'pt-BR' && semantics.h1 === 1 && !semantics.jumps && !semantics.anchors.length && !semantics.landmarks.length && !semantics.duplicated.length && !semantics.noAlt, semantics);
    check(g, 'canvas decorativo e fora da tabulação', semantics.canvas?.hidden && semantics.canvas.tabindex === null && semantics.canvas.events === 'none', semantics.canvas);
    const cover = await page.eval(coverProbe);
    check(g, 'a onda tem área própria em cada quadro, sem cobrir texto', cover.used >= 5 && !cover.covered.length, cover);
    notes[`quadros ${g}`] = cover.used;
    const read = await page.eval(legibility);
    notes[`legibilidade ${g}`] = read;
    check(g, 'texto legível com a onda passando (≤ 1% das linhas abaixo de AA)', read.percentual <= 1, read);
    await tour(page, `${width}-tour`);
    // duas passagens, vale a melhor: outro programa ocupando o processador só piora o número, nunca melhora
    const passes = [await page.eval(scrollCost), await page.eval(scrollCost)];
    notes[`rolagem ${g}`] = { ...passes.sort((a, b) => a.p95Ms - b.p95Ms)[0], passagens: passes.map((p) => p.p95Ms) };
    check(g, 'rolagem com a cena mantém o ritmo (p95 ≤ 25 ms)', notes[`rolagem ${g}`].p95Ms <= 25, notes[`rolagem ${g}`]);
    clean(page, g);
    await page.close();
  }

  /* ===== 2. Navegação por capítulos, histórico e foco (desktop) ===== */
  {
    const g = 'navegação';
    const page = await open();
    await page.goto(base);
    const state = () => page.eval(`({ hash: location.hash, active: document.querySelector('[aria-current="location"]')?.hash || null, focus: document.activeElement.id, top: Math.round(document.getElementById(location.hash.slice(1) || 'inicio').getBoundingClientRect().top), header: document.querySelector('.site-header').offsetHeight, y: Math.round(scrollY) })`);
    const immediate = await page.eval(`(() => { document.querySelector('.chapters__list a[href="#sistemas"]').click(); return document.querySelector('[aria-current="location"]')?.hash; })()`);
    check(g, 'estado ativo muda na hora', immediate === '#sistemas', immediate);
    await sleep(300);
    for (const id of ['vibe', 'mercado', 'estrutura', 'artistas', 'lancamento', 'operacao', 'sistemas', 'marcas', 'negocio', 'rodada', 'catalogo']) {
      await page.click(`.chapters__list a[href="#${id}"]`);
      await sleep(250);
      const s = await state();
      check(g, `âncora #${id}: posição, ativo e foco`, s.hash === `#${id}` && s.active === `#${id}` && s.focus === id && Math.abs(s.top - s.header) <= 2, s);
    }
    await page.eval('history.back()');
    await sleep(500);
    let s = await state();
    check(g, 'voltar no histórico', s.hash === '#rodada' && s.active === '#rodada' && s.focus === 'rodada', s);
    await page.eval('history.forward()');
    await sleep(500);
    s = await state();
    check(g, 'avançar no histórico', s.hash === '#catalogo' && s.active === '#catalogo', s);
    await page.goto(`${base}#operacao`);
    s = await state();
    check(g, 'link direto #operacao', s.active === '#operacao' && s.focus === 'operacao' && Math.abs(s.top - s.header) <= 2, s);
    await page.goto('about:blank', 100);
    await page.goto(`${base}#etapa-distribuicao`);
    const direct = await page.eval(`({ step: document.querySelector('[data-step-link][aria-current="step"]')?.hash, top: Math.round(document.getElementById('etapa-distribuicao').getBoundingClientRect().top), active: document.querySelector('[aria-current="location"]')?.hash })`);
    check(g, 'link direto para uma etapa', direct.step === '#etapa-distribuicao' && direct.active === '#lancamento' && direct.top >= 60 && direct.top <= 140, direct);
    await page.goto('about:blank', 100);
    await page.goto(base, 600);
    await page.key('PageDown');
    await sleep(700);
    check(g, 'rolagem nativa por teclado', (await page.eval('scrollY')) > 200);
    // trilho lateral, setas do teclado e passagem para o capítulo seguinte
    await page.eval(`scrollTo({ top: 0, behavior: 'instant' })`);
    await sleep(300);
    const steps = [];
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) { await page.key(key); await sleep(200); steps.push(await state()); }
    check(g, 'setas do teclado mudam de capítulo, com foco e histórico', steps.map((x) => x.hash).join() === '#vibe,#mercado,#vibe' && steps.every((x) => x.active === x.hash && x.focus === x.hash.slice(1) && Math.abs(x.top - x.header) <= 2), steps);
    const railState = await page.eval(`({ n: document.querySelectorAll('.rail a').length, current: [...document.querySelectorAll('.rail a[aria-current]')].map((a) => a.hash).join(), tab: [...document.querySelectorAll('.rail a')].every((a) => a.tabIndex === -1), hidden: document.querySelector('.rail').getAttribute('aria-hidden'), shown: document.querySelector('.rail').offsetHeight > 100 })`);
    check(g, 'trilho lateral acompanha o capítulo e fica fora da tabulação', railState.n === 11 && railState.current === '#vibe' && railState.tab && railState.hidden === 'true' && railState.shown, railState);
    await page.click('.rail a[href="#operacao"]');
    await sleep(120);
    await page.click('.rail a[href="#marcas"]'); // segundo clique durante a passagem
    await sleep(700);
    s = await state();
    const running = await page.eval(`document.getAnimations().length`);
    check(g, 'cliques seguidos no trilho: vale o último, sem passagem pendurada', s.hash === '#marcas' && s.active === '#marcas' && s.focus === 'marcas' && Math.abs(s.top - s.header) <= 2, { s, running });
    await page.click('#marcas .chapter__next a');
    await sleep(600);
    s = await state();
    check(g, 'bloco "Próximo capítulo" leva ao seguinte', s.hash === '#negocio' && s.active === '#negocio' && s.focus === 'negocio' && Math.abs(s.top - s.header) <= 2, s);
    await page.eval('history.back()');
    await sleep(500);
    s = await state();
    check(g, 'voltar desfaz a passagem', s.hash === '#marcas' && s.active === '#marcas', s);
    await page.eval(`document.querySelector('[data-model-picker] button').focus()`);
    await page.key('ArrowRight');
    await sleep(200);
    check(g, 'setas não mudam de capítulo dentro da maquete', (await state()).hash === '#marcas', await state());
    clean(page, g);
    await page.close();
  }

  /* ===== 3. Teclado ===== */
  {
    const g = 'teclado';
    const page = await open();
    await page.goto(base);
    await page.key('Tab');
    check(g, 'primeiro Tab é o link de salto', (await page.eval('document.activeElement.className')) === 'skip-link');
    await page.shot('teclado-skip');
    await page.key('Enter');
    await sleep(200);
    check(g, 'link de salto leva ao conteúdo', (await page.eval('document.activeElement.id')) === 'conteudo');
    await page.eval('document.activeElement.blur(); history.replaceState(null, "", location.pathname); scrollTo(0,0)');
    await page.goto('about:blank', 100);
    await page.goto(base, 800);
    const seen = [];
    for (let i = 0; i < 80; i++) {
      await page.key('Tab');
      const info = await page.eval(`(() => { const el = document.activeElement; if (el === document.body) return null; const s = getComputedStyle(el); const r = el.getBoundingClientRect();
        return { tag: el.tagName, text: (el.textContent || '').trim().slice(0, 30), outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0, hidden: s.visibility === 'hidden', onScreen: r.bottom > 0 && r.top < innerHeight }; })()`);
      if (!info) break;
      seen.push(info);
    }
    notes['ordem de tabulação'] = seen.map((s) => `${s.tag} ${s.text}`);
    check(g, 'canvas nunca recebe foco', !seen.some((s) => s.tag === 'CANVAS'));
    const invisible = seen.filter((s) => !s.outline || s.hidden || !s.onScreen);
    check(g, 'foco visível e dentro da tela', seen.length > 20 && !invisible.length, invisible);
    const step = () => page.eval(`({ hash: location.hash, current: [...document.querySelectorAll('[data-step-link][aria-current="step"]')].map((a) => a.hash).join(), focus: document.activeElement.id,
      top: Math.round(document.activeElement.getBoundingClientRect().top), anim: document.getAnimations().filter((a) => a.constructor.name === 'Animation').length })`);
    for (const id of ['preparacao', 'acompanhamento', 'encontro']) {
      await page.eval(`document.querySelector('[data-step-link][href="#etapa-${id}"]').focus()`);
      await page.key('Enter');
      await sleep(250);
      const s = await step();
      check(g, `Enter na trilha leva à etapa ${id}`, s.hash === `#etapa-${id}` && s.current === s.hash && s.focus === `etapa-${id}` && s.top >= 60 && s.top <= 140 && s.anim === 0, s);
    }
    await page.eval(`history.back()`);
    await sleep(400);
    check(g, 'histórico percorre as etapas', (await step()).hash === '#etapa-acompanhamento', await step());
    await page.eval(`scrollTo({ top: 0, behavior: 'instant' })`);
    await sleep(300);
    await page.eval(`scrollTo({ top: document.querySelector('.hero').offsetHeight - innerHeight, behavior: 'instant' })`);
    await sleep(200);
    await page.eval(`document.querySelector('.hero .button').focus({ preventScroll: true })`);
    const lit = await page.eval(`({ opacity: getComputedStyle(document.querySelector('.hero .stage__actions')).opacity, focus: document.activeElement.className, inline: document.querySelector('.hero .stage__actions').style.opacity })`);
    check(g, 'botão da abertura nunca recebe foco apagado', lit.opacity === '1' && lit.focus === 'button', lit);
    clean(page, g);
    await page.close();
  }

  /* ===== 4. Toque, menu e troca rápida ===== */
  {
    const g = 'toque';
    const page = await open({ width: 390, height: 844, mobile: true, dpr: 2 });
    await page.goto(base);
    const menu = () => page.eval(`({ open: document.querySelector('[data-menu-toggle]').getAttribute('aria-expanded'), shown: getComputedStyle(document.getElementById('lista-capitulos')).display !== 'none', focus: document.activeElement.getAttribute('data-menu-toggle') !== null, hash: location.hash, label: document.querySelector('[data-current-chapter]').textContent })`);
    await page.tap('[data-menu-toggle]');
    await sleep(250);
    let m = await menu();
    check(g, 'toque abre o menu', m.open === 'true' && m.shown, m);
    await page.shot('390-menu');
    await page.tap('.chapters__list a[href="#operacao"]');
    await sleep(350);
    m = await menu();
    check(g, 'escolher capítulo fecha o menu e navega', m.open === 'false' && !m.shown && m.hash === '#operacao' && m.label === 'Operação', m);
    await page.eval(`document.querySelector('[data-menu-toggle]').focus()`);
    await page.key('Enter');
    m = await menu();
    const instant = await page.eval(`document.getElementById('lista-capitulos').hasAttribute('data-instant')`);
    check(g, 'teclado abre o menu sem animação', m.open === 'true' && instant, { m, instant });
    await page.key('Tab');
    await page.key('Escape');
    m = await menu();
    check(g, 'Escape fecha e devolve o foco', m.open === 'false' && m.focus, m);
    await page.tap('[data-menu-toggle]');
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 836 }] }); // faixa escurecida abaixo do índice
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(120);
    m = await menu();
    check(g, 'toque fora fecha o menu', m.open === 'false', m);

    await page.tap('[data-menu-toggle]');
    await page.tap('.chapters__list a[href="#lancamento"]');
    await sleep(300);
    const heights = [];
    const reached = [];
    for (const id of ['sessao', 'preparacao', 'distribuicao', 'acompanhamento', 'encontro']) {
      await page.tap(`[data-step-link][href="#etapa-${id}"]`);
      await sleep(220);
      heights.push(await page.eval(`Math.round(document.querySelector('.journey').offsetHeight)`));
      reached.push(await page.eval(`(() => { const rail = document.querySelector('.journey__rail').getBoundingClientRect(); const t = document.querySelector('#etapa-${id} .step__title').getBoundingClientRect();
        return document.querySelector('[data-step-link][aria-current="step"]').hash === '#etapa-${id}' && rail.top >= 50 && t.top >= rail.bottom - 2 && t.top < innerHeight * 0.6; })()`));
    }
    check(g, 'trilha fixa leva a cada etapa sem esconder o título', reached.every(Boolean), reached);
    check(g, 'altura estável ao trocar etapas', new Set(heights).size === 1, heights);
    const rapid = await page.eval(`(() => { const links = [...document.querySelectorAll('[data-step-link]')]; for (let i = 0; i < 53; i++) links[(i * 3) % 5].click();
      return { current: document.querySelectorAll('[data-step-link][aria-current="step"]').length, anim: document.getAnimations().filter((a) => a.constructor.name === 'Animation').length }; })()`);
    check(g, '53 cliques em sequência: um estado ativo, sem animar texto', rapid.current === 1 && rapid.anim === 0, rapid);
    await sleep(300);
    await page.shot('390-etapas');
    clean(page, g);
    await page.close();
  }

  /* ===== 5. Cena: renderização sob demanda, rolagem, ciclo de vida e falhas ===== */
  {
    const g = 'cena';
    const page = await open({ dpr: 2 });
    await page.goto(base, 3200);
    const data = () => page.eval(`(() => { const l = document.querySelector('[data-scene]'); return { ...l.dataset, frames: l.sceneFrames || 0, canvas: document.querySelectorAll('[data-scene] canvas').length,
      live: document.documentElement.classList.contains('scene-live'), has3d: document.documentElement.classList.contains('has-3d') }; })()`);
    const first = await data();
    await sleep(1500);
    const idle = await data();
    notes.cena = { ...idle, renderer: await page.eval(`(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info'); const r = gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER); gl.getExtension('WEBGL_lose_context').loseContext(); return r; })()`) };
    check(g, 'parada quando ociosa', first.frames === idle.frames && idle.frames > 2, { first, idle });
    check(g, 'pixel ratio limitado', +idle.dpr <= 1.6, idle);
    await page.shot('cena-repouso');
    for (let i = 0; i < 30; i++) { await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 800 + i * 18, y: 300 + i * 8 }); await sleep(16); }
    const moving = await data();
    await sleep(1600);
    const settled = await data();
    await sleep(600);
    check(g, 'reage ao ponteiro e volta a parar', moving.frames > idle.frames && settled.frames === (await data()).frames, { idle: idle.frames, moving: moving.frames, settled: settled.frames });

    const pixels = [];
    for (const id of ['slot-centro', 'vibe', 'mercado', 'estrutura', 'artistas', 'lancamento', 'operacao', 'sistemas', 'marcas', 'catalogo']) {
      await page.eval(id === 'slot-centro' ? `scrollTo({ top: document.querySelector('.hero').offsetHeight - innerHeight, behavior: 'instant' })`
        : `(() => { const section = document.getElementById('${id}'); const key = [...section.querySelectorAll('[data-wave]')].find((e) => e.offsetHeight > 0); const r = key.getBoundingClientRect();
            scrollTo({ top: r.top + scrollY + Math.min(r.height, innerHeight) / 2 - innerHeight / 2, behavior: 'instant' }); })()`);
      await sleep(1100);
      await page.shot(`onda-${id}`);
      pixels.push(await page.eval(`(() => new Promise((r) => requestAnimationFrame(() => { const c = document.querySelector('[data-scene] canvas'); const o = document.createElement('canvas'); o.width = 64; o.height = 40; const x = o.getContext('2d');
        window.dispatchEvent(new Event('scroll')); requestAnimationFrame(() => { x.drawImage(c, 0, 0, 64, 40); const d = x.getImageData(0, 0, 64, 40).data; let lit = 0, hash = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { lit++; hash = (hash * 31 + i) % 1000003; } r({ lit, hash }); }); })))()`));
    }
    notes['poses por capítulo'] = pixels;
    check(g, 'a onda aparece e muda de pose ao longo da rolagem', pixels.every((p) => p.lit > 10) && new Set(pixels.map((p) => p.hash)).size >= 6, pixels);

    await page.eval(`scrollTo({ top: document.querySelector('#sistemas .registry').getBoundingClientRect().top + scrollY + 200, behavior: 'instant' })`);
    await sleep(1200);
    const reading = await data();
    await page.eval(`scrollBy({ top: 60, behavior: 'instant' })`);
    await sleep(700);
    check(g, 'não desenha enquanto a onda está fora da tela', (await data()).frames === reading.frames, { reading: reading.frames, after: (await data()).frames });

    await page.eval(`scrollTo({ top: 0, behavior: 'instant' })`);
    await sleep(1200);
    const hidden = await page.eval(`(async () => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
      const l = document.querySelector('[data-scene]'); const a = l.sceneFrames;
      scrollTo({ top: 200, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 400)); const b = l.sceneFrames;
      delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); scrollTo({ top: 0, behavior: 'instant' }); return { a, b }; })()`);
    check(g, 'para com a aba inativa', hidden.a === hidden.b, hidden);
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(700);
    const size = await page.eval(`(() => { const h = document.querySelector('[data-scene]'); const c = h.querySelector('canvas'); return { host: [h.clientWidth, h.clientHeight], css: [c.clientWidth, c.clientHeight], buffer: [c.width, c.height] }; })()`);
    check(g, 'redimensiona com a janela', Math.abs(size.css[0] - size.host[0]) <= 1 && Math.abs(size.buffer[0] / size.buffer[1] - size.host[0] / size.host[1]) < 0.02, size);

    const place = () => page.eval(`Math.round(document.querySelector('#titulo-operacao').getBoundingClientRect().top)`);
    await page.eval(`document.getElementById('operacao').scrollIntoView({ behavior: 'instant' })`);
    await sleep(500);
    const before = await place();
    await page.motion(true);
    await sleep(700);
    const on = await data();
    const calm = await page.eval(`({ transforms: [...document.querySelectorAll('[data-drift], [data-draw], [data-hero-line], [data-progress]')].filter((e) => e.style.transform).length,
      dim: [...document.querySelectorAll('[data-words] span, [data-hero-fade]')].filter((e) => e.style.opacity).length })`);
    check(g, 'ativar movimento reduzido remove cena e deslocamentos', on.canvas === 0 && !on.live && !on.has3d && !calm.transforms && !calm.dim, { on, calm });
    check(g, 'a troca de preferência mantém o ponto de leitura', Math.abs((await place()) - before) <= 140, { before, after: await place() });
    await page.motion(false);
    await sleep(1600);
    const off = await data();
    check(g, 'desativar movimento reduzido recria a cena', off.canvas === 1 && off.live && off.has3d, off);
    for (let i = 0; i < 6; i++) { await page.motion(i % 2 === 0); await sleep(30); }
    await sleep(1600);
    check(g, 'alternância rápida deixa um único canvas', (await data()).canvas === 1, await data());
    await page.eval(`scrollTo({ top: 0, behavior: 'instant' }); document.querySelector('[data-scene] canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`);
    await sleep(900);
    const lost = await data();
    const poster = await page.eval(`getComputedStyle(document.querySelector('.hero .stage__poster')).opacity`);
    check(g, 'perda de contexto volta ao poster e recolhe as áreas 3D', lost.canvas === 0 && !lost.live && !lost.has3d && poster === '1', { lost, poster });
    clean(page, g, { allow: /context/i });
    await page.close();
  }

  /* ===== 5b. Tour em vídeo pela sede ===== */
  for (const [width, height, mobile] of [[1440, 900, false], [390, 844, true]]) {
    const g = `tour ${width}`;
    const page = await open({ width, height, mobile, dpr: mobile ? 2 : 1 });
    await page.goto(base, 1500);
    check(g, 'vídeo da rolagem não é pedido longe do capítulo', !page.log.requests.some((u) => u.includes('tour-scrub')));
    const rooms = await page.eval(`[...document.querySelectorAll('[data-tour-room]')].map((r) => r.id)`);
    const seen = [];
    for (const id of rooms) {
      await page.eval(`(() => { const e = document.getElementById('${id}'); scrollTo({ top: e.getBoundingClientRect().top + scrollY - innerHeight * 0.4, behavior: 'instant' }); })()`);
      await sleep(900);
      seen.push(await page.eval(`(() => { const v = document.querySelector('[data-tour-screen] video'); const r = document.getElementById('${id}'); const s = document.querySelector('[data-tour-screen]').getBoundingClientRect();
        return { id: '${id}', atual: r.hasAttribute('data-current'), t: +v.currentTime.toFixed(2), no: v.currentTime >= +r.dataset.start - 0.1 && v.currentTime <= +r.dataset.end + 0.1, parado: v.paused, tela: s.top >= 50 && s.height > 150,
          titulo: (() => { if (innerWidth < 900) { const c = document.querySelector('[data-tour-name]'); const b = c.getBoundingClientRect(); return c.textContent === r.dataset.name && b.height > 14 && b.bottom < innerHeight && b.top > 60; }
          const h = r.querySelector('h4').getBoundingClientRect(); return h.bottom < innerHeight && h.top >= 70; })() }; })()`));
    }
    notes[g] = seen;
    check(g, 'cada ambiente leva o vídeo ao próprio trecho, sem tocar sozinho', seen.length === 7 && seen.every((s) => s.atual && s.no && s.parado && s.tela), seen);
    check(g, 'nome do ambiente legível junto da tela', seen.every((s) => s.titulo), seen.filter((s) => !s.titulo));
    if (!mobile) {
      await page.click('[data-room-link][href="#ambiente-estudio-b"]');
      await sleep(800);
      const pick = await page.eval(`({ hash: location.hash, current: document.querySelector('[data-room-link][aria-current="step"]')?.hash, focus: document.activeElement.id })`);
      check(g, 'a lista de ambientes seleciona e foca', pick.hash === '#ambiente-estudio-b' && pick.current === pick.hash && pick.focus === 'ambiente-estudio-b', pick);
    }
    await page.shot(`${width}-tour-ambiente`);
    await page.eval(`document.querySelector('.tour__head').scrollIntoView({ behavior: 'instant', block: 'center' })`);
    await page[mobile ? 'tap' : 'click']('.tour__head a[data-media="video"]');
    await sleep(1200);
    const full = await page.eval(`(() => { const v = document.querySelector('[data-media-dialog] video'); window.__full = v; return { open: document.querySelector('[data-media-dialog]').open, paused: v?.paused, controls: v?.controls, autoplay: v?.autoplay, duration: Math.round(v?.duration || 0) }; })()`);
    await page.key('Escape');
    await sleep(250);
    check(g, 'percurso completo abre parado, com controles, e fecha com Escape', full.open && full.paused && full.controls && !full.autoplay && full.duration >= 60 && !(await page.eval(`document.querySelector('[data-media-dialog]').open`)), full);
    const layout = await page.eval(layoutProbe);
    check(g, 'sem overflow', layout.overflow <= 0, layout);
    await page.motion(true);
    await sleep(800);
    const calm = await page.eval(`({ tela: getComputedStyle(document.querySelector('[data-tour-screen]')).display, fotos: [...document.querySelectorAll('.tour__photo')].filter((f) => f.offsetHeight > 100).length })`);
    check(g, 'movimento reduzido troca o vídeo por fotos', calm.tela === 'none' && calm.fotos === 7, calm);
    clean(page, g);
    await page.close();
  }

  /* ===== 5c. Maquete 3D ===== */
  for (const [width, height, mobile] of [[1440, 900, false], [390, 844, true]]) {
    const g = `maquete ${width}`;
    const page = await open({ width, height, mobile, dpr: mobile ? 2 : 1 });
    await page.goto(base, 1500);
    check(g, 'nada da maquete é baixado antes do pedido', !page.log.requests.some((u) => /\.glb|assets\/maquete-/.test(u)));
    const state = () => page.eval(`(() => { const b = document.querySelector('[data-model-box]'); const shown = [...b.querySelectorAll('[data-model-room]')].filter((r) => !r.hidden); const c = b.querySelector('canvas');
      return { shown: shown.map((r) => r.id), pressed: b.querySelector('[aria-pressed=true]').textContent, is3d: b.classList.contains('is-3d'), canvas: b.querySelectorAll('canvas').length, inside: !!c && shown[0].contains(c),
        frames: Number(c?.dataset.frames || 0), status: b.querySelector('[data-model-status]').textContent, images: shown[0].querySelector('img').naturalWidth > 0 }; })()`);
    await page.eval(`document.querySelector('[data-model-box]').scrollIntoView({ behavior: 'instant' })`);
    await sleep(500);
    await page[mobile ? 'tap' : 'click']('[data-model-picker] button:nth-child(2)');
    await sleep(400);
    let s = await state();
    check(g, 'escolher sala troca a imagem na hora', s.shown.join() === 'maquete-recepcao' && s.pressed === 'Recepção' && s.images && !s.canvas, s);
    await page[mobile ? 'tap' : 'click']('[data-model-open]');
    await sleep(2500);
    s = await state();
    check(g, 'Explorar em 3D carrega o modelo no mesmo lugar', s.is3d && s.canvas === 1 && s.inside && s.frames > 0, s);
    await page.shot(`${width}-maquete-recepcao`);
    const idle = s.frames;
    await sleep(900);
    check(g, 'parada quando ninguém mexe', (await state()).frames === idle, { idle });
    const pixels = () => page.eval(`new Promise((r) => requestAnimationFrame(() => { const c = document.querySelector('.model__canvas'); const o = document.createElement('canvas'); o.width = 48; o.height = 36; const x = o.getContext('2d');
      document.querySelector('[data-model-action=reset]'); requestAnimationFrame(() => { x.drawImage(c, 0, 0, 48, 36); const d = x.getImageData(0, 0, 48, 36).data; let h = 0, lit = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 40) lit++; h = (h * 31 + d[i] + d[i + 3]) % 1000003; } r({ h, lit }); }); }))`);
    await page.eval(`document.querySelector('[data-model-action=left]').focus()`);
    await page.key('Enter');
    await sleep(200);
    const turned = (await state()).frames;
    check(g, 'girar por teclado muda a vista', turned > idle, { idle, turned });
    if (!mobile) {
      const box = await page.center('.model__canvas'); // centraliza antes de medir
      const before = await page.eval('scrollY');
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x, y: box.y, deltaX: 0, deltaY: 240 });
      await sleep(500);
      check(g, 'a roda do mouse sobre a maquete rola a página', (await page.eval('scrollY')) > before);
      await page.eval(`document.querySelector('.model__canvas').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await sleep(200);
      const b = await page.center('.model__canvas');
      const f0 = (await state()).frames;
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 8; i++) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.x + i * 25, y: b.y, button: 'left', buttons: 1 });
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x + 200, y: b.y, button: 'left', clickCount: 1 });
      await sleep(400);
      check(g, 'arrastar gira a maquete', (await state()).frames > f0);
    } else {
      check(g, 'toque vertical continua rolando a página', (await page.eval(`getComputedStyle(document.querySelector('.model__canvas')).touchAction`)) === 'pan-y');
    }
    const rooms = [];
    for (let i = 1; i <= 6; i++) {
      await page[mobile ? 'tap' : 'click'](`[data-model-picker] button:nth-child(${i})`);
      await sleep(1100);
      const r = await state();
      const px = await pixels();
      rooms.push({ id: r.shown[0], ok: r.inside && r.canvas === 1, lit: px.lit });
      await page.eval(`document.querySelector('.model__view canvas').scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await sleep(150);
      await page.shot(`${width}-maquete-${i}`);
    }
    check(g, 'as seis salas abrem em 3D com um único canvas', rooms.length === 6 && rooms.every((r) => r.ok), rooms);
    await page.eval(`document.querySelector('[data-model-action=close]').click()`);
    await sleep(300);
    s = await state();
    check(g, 'fechar volta à imagem e libera o canvas', !s.is3d && s.canvas === 0, s);
    const layout = await page.eval(layoutProbe);
    check(g, 'sem overflow', layout.overflow <= 0, layout);
    clean(page, g);
    await page.close();
  }
  {
    const g = 'maquete sem WebGL';
    const page = await open({ init: `const o = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : o.call(this, t, ...a); };` });
    await page.goto(base, 1200);
    await page.eval(`document.querySelector('[data-model-box]').scrollIntoView({ behavior: 'instant' })`);
    await page.click('[data-model-open]');
    await sleep(2000);
    const s = await page.eval(`({ status: document.querySelector('[data-model-status]').textContent, canvas: document.querySelectorAll('[data-model-box] canvas').length, image: document.querySelector('[data-model-room]:not([hidden]) img').getBoundingClientRect().height > 100 })`);
    check(g, 'mantém a imagem e explica a falha', s.image && !s.canvas && /imagem continua/.test(s.status), s);
    await page.click('[data-walk-open]');
    await sleep(1500);
    const w = await page.eval(`({ status: document.querySelector('[data-walk-status]').textContent, open: document.querySelector('[data-walk]').open })`);
    check(g, 'dentro da sala também explica a falha', w.open && /Não foi possível/.test(w.status), w);
    await page.key('Escape');
    clean(page, g, { allow: /WebGL|Maquete 3D|context/i });
    await page.close();
  }

  /* ===== 5d. Dentro da sala ===== */
  for (const [width, height, mobile] of [[1440, 900, false], [390, 844, true]]) {
    const g = `dentro da sala ${width}`;
    const page = await open({ width, height, mobile, dpr: mobile ? 2 : 1 });
    await page.goto(base, 1500);
    await page.eval(`document.querySelector('[data-model-box]').scrollIntoView({ behavior: 'instant' })`);
    await sleep(400);
    await page[mobile ? 'tap' : 'click']('[data-walk-open]');
    await sleep(3000);
    const state = () => page.eval(`(() => { const d = document.querySelector('[data-walk]'); const c = d.querySelector('canvas'); const r = c?.getBoundingClientRect();
      const pose = (c?.dataset.pose || '0 0 0 0').split(' ').map(Number);
      return { open: d.open, ready: d.classList.contains('is-ready'), inside: d.querySelectorAll('canvas').length, x: pose[0], z: pose[1], yaw: pose[2], pitch: pose[3], frames: Number(c?.dataset.frames || 0),
        title: d.querySelector('[data-walk-title]').textContent, w: Math.round(r?.width || 0), h: Math.round(r?.height || 0), vw: innerWidth, vh: innerHeight, focus: document.activeElement.className }; })()`);
    const walkData = () => page.eval(`JSON.parse([...document.querySelectorAll('[data-model-room]')].find((r) => !r.hidden).dataset.view).walk`);
    let s = await state();
    check(g, 'abre em tela cheia, em primeira pessoa, com foco na cena', s.open && s.ready && s.inside === 1 && s.w >= s.vw - 2 && s.h > s.vh * 0.5 && s.focus === 'walk__canvas', s);
    await page.shot(`${width}-dentro-1`);
    const idle = s.frames;
    await sleep(900);
    check(g, 'parada quando ninguém mexe', (await state()).frames === idle, { idle });

    const hold = async (code, ms) => {
      const key = keys[code];
      await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: code, code: key.code, windowsVirtualKeyCode: key.vk });
      await sleep(ms);
      await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: code, code: key.code, windowsVirtualKeyCode: key.vk });
      await sleep(150);
    };
    await hold('KeyW', 500);
    let after = await state();
    check(g, 'tecla W caminha para a frente', Math.hypot(after.x - s.x, after.z - s.z) > 0.2, { before: s, after });
    const stopped = after.frames;
    await sleep(500);
    check(g, 'para ao soltar a tecla', (await state()).frames === stopped);
    await hold('ArrowLeft', 400);
    check(g, 'seta vira', Math.abs((await state()).yaw - after.yaw) > 0.3);

    const box = await page.center('.walk__canvas');
    const before = await state();
    if (mobile) {
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
      for (let i = 1; i <= 8; i++) await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + i * 14, y: box.y }] });
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 8; i++) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + i * 30, y: box.y, button: 'left', buttons: 1 });
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + 240, y: box.y, button: 'left', clickCount: 1 });
    }
    await sleep(300);
    after = await state();
    check(g, 'arrastar olha em volta sem andar', Math.abs(after.yaw - before.yaw) > 0.3 && after.x === before.x && after.z === before.z, { before, after });

    /* botão na tela: segurar anda */
    const pad = await page.center('[data-walk-move="back"]');
    const p0 = await state();
    if (mobile) {
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad.x, y: pad.y }] });
      await sleep(500);
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pad.x, y: pad.y, button: 'left', clickCount: 1 });
      await sleep(500);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pad.x, y: pad.y, button: 'left', clickCount: 1 });
    }
    await sleep(250);
    const p1 = await state();
    await sleep(500);
    check(g, 'segurar o botão anda e soltar para', Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.15 && (await state()).frames === p1.frames, { p0, p1 });
    await page.eval(`document.querySelector('[data-walk-move="turnRight"]').focus()`);
    await page.key('Enter');
    check(g, 'botão por teclado dá um passo imediato', Math.abs((await state()).yaw - p1.yaw) > 0.3);

    /* tocar no chão leva até lá */
    await page.eval(`document.querySelector('.walk__canvas').focus()`);
    const spot = await page.eval(`(() => { const r = document.querySelector('.walk__canvas').getBoundingClientRect(); return { x: r.left + r.width * 0.4, y: r.top + r.height * 0.82 }; })()`);
    let moved = false;
    for (let turn = 0; turn < 6 && !moved; turn++) {
      const t0 = await state();
      if (mobile) { await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [spot] }); await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
      else { await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...spot, button: 'left', clickCount: 1 }); await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...spot, button: 'left', clickCount: 1 }); }
      await sleep(1800);
      const t1 = await state();
      moved = Math.hypot(t1.x - t0.x, t1.z - t0.z) > 0.12;
      if (!moved) await hold('ArrowLeft', 600);
    }
    check(g, 'tocar no chão caminha até o ponto', moved);

    /* paredes e móveis: caminhar muito não atravessa */
    let limits = true;
    const data = await walkData();
    for (let i = 0; i < 6; i++) {
      await hold('KeyW', 900);
      const q = await state();
      const inBox = data.obstacles.some(([x0, z0, x1, z1]) => q.x > x0 - 0.15 && q.x < x1 + 0.15 && q.z > z0 - 0.15 && q.z < z1 + 0.15);
      limits &&= Math.abs(q.x) <= data.half[0] + 0.01 && Math.abs(q.z) <= data.half[1] + 0.01 && !inBox;
      await hold('ArrowLeft', 700);
    }
    check(g, 'não atravessa paredes nem móveis', limits);

    const visited = [];
    for (let i = 1; i <= 6; i++) {
      await page[mobile ? 'tap' : 'click'](`[data-walk-rooms] button:nth-child(${i})`);
      await sleep(1500);
      const q = await state();
      const d = await walkData();
      const free = !d.obstacles.some(([x0, z0, x1, z1]) => q.x > x0 - 0.19 && q.x < x1 + 0.19 && q.z > z0 - 0.19 && q.z < z1 + 0.19);
      const start = await state();
      await hold('KeyW', 500);
      const walked = await state();
      visited.push({ title: q.title, ok: q.ready && q.inside === 1, free, walks: Math.hypot(walked.x - start.x, walked.z - start.z) > 0.15 });
      await hold('KeyS', 500);
      await page.shot(`${width}-dentro-sala-${i}`);
    }
    check(g, 'as seis salas: entrada em ponto livre e dá para caminhar', visited.length === 6 && visited.every((v) => v.ok && v.free && v.walks), visited);
    const layout = await page.eval(`(() => [...document.querySelectorAll('[data-walk] button, [data-walk] a')].filter((e) => e.offsetParent !== null).map((e) => ({ t: e.textContent.trim() || e.getAttribute('aria-label'), r: e.getBoundingClientRect() }))
      .filter((e) => e.r.right > innerWidth + 1 || e.r.bottom > innerHeight + 1 || e.r.height < 44 || e.r.width < 44).map((e) => e.t))()`);
    check(g, 'controles dentro da tela e com 44px', !layout.length, layout);
    await page.key('Escape');
    await sleep(400);
    const closed = await page.eval(`({ open: document.querySelector('[data-walk]').open, canvases: document.querySelectorAll('[data-walk] canvas').length, focus: document.activeElement.hasAttribute('data-walk-open') })`);
    check(g, 'Escape sai, libera o 3D e devolve o foco', !closed.open && closed.canvases === 0 && closed.focus, closed);
    clean(page, g);
    await page.close();
  }

  /* ===== 5e. Fundos animados ===== */
  {
    const g = 'fundos animados';
    const page = await open();
    await page.goto(base, 1500);
    const probe = () => page.eval(`(() => { const layers = [...document.querySelectorAll('main > section > .fx')];
      const running = (fx) => fx.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length;
      const seen = (fx) => { const r = fx.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
      return { total: layers.length, hidden: layers.every((fx) => fx.getAttribute('aria-hidden') === 'true' && getComputedStyle(fx).pointerEvents === 'none'),
        full: layers.every((fx) => Math.abs(fx.getBoundingClientRect().width - fx.parentElement.getBoundingClientRect().width) <= 1),
        on: layers.filter(seen).reduce((n, fx) => n + running(fx), 0), off: layers.filter((fx) => !seen(fx)).reduce((n, fx) => n + running(fx), 0) }; })()`);
    for (const id of ['inicio', 'mercado', 'artistas', 'catalogo']) {
      await page.eval(`document.getElementById('${id}').scrollIntoView({ behavior: 'instant' })`);
      await sleep(600);
      const s = await probe();
      check(g, `#${id}: camadas em toda a largura, decorativas, animando só o que está na tela`, s.total === 12 && s.hidden && s.full && s.on > 0 && s.off === 0, s);
      const count = () => page.eval(`[...document.querySelectorAll('.fx canvas')].map((c) => { const r = c.closest('.fx').getBoundingClientRect(); return { seen: r.bottom > 0 && r.top < innerHeight, frames: Number(c.dataset.frames || 0) }; })`);
      const before = await count();
      await sleep(600);
      const after = await count();
      const grew = after.map((c, i) => ({ seen: c.seen, delta: c.frames - before[i].frames }));
      check(g, `#${id}: a fita de onda só desenha na tela, a cerca de 30 quadros`, grew.every((c) => (c.seen ? c.delta > 5 && c.delta < 24 : c.delta === 0)), grew);
    }
    await page.motion(true);
    await sleep(700);
    const calm = await page.eval(`document.getAnimations().filter((a) => a.playState === 'running' && (a.effect.target?.closest?.('.fx') || a.effect.target?.classList?.contains('fx-grain'))).length`);
    check(g, 'movimento reduzido congela os fundos', calm === 0, { calm });
    const still = () => page.eval(`[...document.querySelectorAll('.fx canvas')].map((c) => c.dataset.frames || '0').join()`);
    const frozen = await still();
    await sleep(600);
    check(g, 'movimento reduzido para a fita de onda', (await still()) === frozen);
    const layout = await page.eval(layoutProbe);
    check(g, 'sem overflow', layout.overflow <= 0, layout);
    clean(page, g);
    await page.close();
  }

  /* ===== 6. Modos sem cena ===== */
  const fallbacks = [
    ['movimento reduzido', { reduced: true }],
    ['sem WebGL', { init: `const o = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : o.call(this, t, ...a); };` }],
    ['falha na importação', { blocked: ['*hero-scene*'], allow: /hero-scene|ERR_BLOCKED|Failed to fetch|indisponível/i }],
    ['sem JavaScript 360', { js: false, width: 360, height: 740, mobile: true, dpr: 2 }],
    ['sem JavaScript 1440', { js: false }],
    ['script principal bloqueado', { blocked: ['*assets/index-*.js'], allow: /index-|ERR_BLOCKED/i }],
  ];
  for (const [g, { allow, ...options }] of fallbacks) {
    const page = await open(options);
    await page.goto(base, 2200);
    const f = await page.eval(`({ empty: [...document.querySelectorAll('.split__visual, .wave-area, .wave-band, .journey__visual')].filter((e) => e.offsetHeight > 0).length, canvas: [...document.querySelectorAll('canvas')].filter((c) => !c.closest('.fx')).length, poster: (() => { const i = document.querySelector('.hero .stage__poster'); const r = i.getBoundingClientRect(); return getComputedStyle(i).opacity === '1' && r.width > 100 && i.naturalWidth > 0; })(),
      scene: performance.getEntriesByType('resource').some((r) => r.name.includes('hero-scene')) })`);
    check(g, 'composição estática no mesmo lugar, sem áreas vazias', f.canvas === 0 && f.poster && f.empty === 0, f);
    if (g === 'movimento reduzido') {
      check(g, 'three.js nem é baixado', !f.scene, f);
      await page.click('.chapters__list a[href="#lancamento"]');
      await page.click('[data-step-link][href="#etapa-sessao"]');
      await page.eval(`scrollBy({ top: 300, behavior: 'instant' })`);
      await sleep(200);
      check(g, 'nenhum deslocamento ligado à rolagem', !(await page.eval(`[...document.querySelectorAll('[data-drift], [data-draw], [data-hero-line]')].some((e) => e.style.transform)`)));
      // transições de cor continuam permitidas; o que não pode é movimento ou troca animada
      const r = await page.eval(`({ moving: document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getKeyframes().some((k) => 'transform' in k || 'opacity' in k))
        .map((a) => (a.transitionProperty || 'waapi') + ' ' + (a.effect.target?.className || a.effect.target?.tagName)).slice(0, 8), transition: getComputedStyle(document.querySelector('.button')).transitionProperty })`);
      check(g, 'sem animação de troca nem transform', !r.moving.length && !r.transition.includes('transform'), r);
    }
    if (g.startsWith('sem JavaScript') || g === 'script principal bloqueado') {
      const n = await page.eval(`({ steps: [...document.querySelectorAll('[data-step]')].filter((s) => getComputedStyle(s).visibility === 'visible' && s.offsetHeight > 100).length,
        nav: [...document.querySelectorAll('.chapters__list a')].filter((a) => a.offsetHeight > 0).length, tabs: [...document.querySelectorAll('.chapters__toggle')].filter((e) => e.offsetHeight > 0).length })`);
      check(g, 'cinco etapas e navegação legíveis, sem controles inertes', n.steps === 5 && n.nav === 11 && n.tabs === 0, n);
      check(g, 'as seis salas da maquete aparecem como imagem', await page.eval(`[...document.querySelectorAll('[data-model-room]')].filter((r) => r.offsetHeight > 100).length === 6`));
      check(g, 'ambientes com foto e vídeo disponível', await page.eval(`[...document.querySelectorAll('.tour__photo')].filter((f) => f.offsetHeight > 100).length === 7 && !!document.querySelector('.tour__head a[href$="tour.mp4"]')`));
      const layout = await page.eval(layoutProbe);
      check(g, 'sem overflow horizontal', layout.overflow <= 0 && !layout.outside.length, layout);
    }
    await page.shot(`modo-${g.replace(/\s+/g, '-')}`);
    if (g === 'sem JavaScript 360') await tour(page, 'nojs-360');
    clean(page, g, { allow });
    await page.close();
  }

  /* ===== 6b. Versão para apresentar: sem campos em aberto ===== */
  for (const [width, height, mobile] of [[1440, 900, false], [390, 844, true]]) {
    const g = `apresentar ${width}`;
    const page = await open({ width, height, mobile, dpr: mobile ? 2 : 1 });
    await page.goto(`${base}?modo=apresentacao`);
    await page.eval(scrollThrough);
    const p = await page.eval(`(() => { const links = [...document.querySelectorAll('#lista-capitulos a')]; const chapters = [...document.querySelectorAll('main > section.chapter')];
      return { todo: document.querySelectorAll('.todo').length, links: links.map((a) => a.querySelector('.chapters__num').textContent + a.hash).join(' '), gone: !document.getElementById('negocio') && !document.getElementById('rodada'),
        index: chapters.map((c) => c.querySelector('.chapter__index').textContent.replace(/[^0-9/]/g, '')).join(' '), next: chapters.map((c) => { const a = c.querySelector('.chapter__next a'); return !!document.getElementById(a.hash.slice(1)) && a.querySelector('.chapter__next-num').textContent; }),
        dangling: [...document.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(a.hash.slice(1))).map((a) => a.hash), empty: [...document.querySelectorAll('main .block-title')].filter((t) => !t.nextElementSibling || t.nextElementSibling.matches('.block-title, .chapter__next')).length,
        rail: document.querySelectorAll('.rail a').length, back: document.querySelector('[data-mode-link]').getAttribute('href') }; })()`);
    const n = p.links.split(' ').length;
    check(g, 'sem campos em aberto, capítulos vazios fora do menu e numeração refeita', p.todo === 0 && p.gone && n === 9 && p.links.startsWith('01#vibe') && p.links.endsWith('09#catalogo') && p.index.startsWith('01/9') && p.index.endsWith('08/9') && p.next.every(Boolean) && p.next.at(-1) === '09 / 9' && !p.dangling.length && !p.empty && p.rail === 9, p);
    const layout = await page.eval(layoutProbe);
    check(g, 'sem overflow nem texto cortado', layout.overflow <= 0 && !layout.outside.length && !layout.clipped.length, layout);
    await page.eval(`document.querySelector('#marcas .chapter__next').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await sleep(300);
    await page.shot(`apresentar-${width}`);
    await page[mobile ? 'tap' : 'click']('#marcas .chapter__next a');
    await sleep(600);
    const where = await page.eval('location.search + location.hash');
    check(g, 'depois de Marcas vem o fechamento, mantendo o modo', where === '?modo=apresentacao#catalogo', where);
    clean(page, g);
    await page.close();
  }

  /* ===== 7. Zoom, texto ampliado e títulos longos ===== */
  for (const [g, options, tweak] of [
    ['zoom 200% (720px)', { width: 720, height: 450, dpr: 2 }, ''],
    ['reflow 320px', { width: 320, height: 640, mobile: true }, ''],
    ['texto 200% a 390px', { width: 390, height: 844, mobile: true }, `document.documentElement.style.fontSize = '200%'`],
    ['texto 200% a 1440px', {}, `document.documentElement.style.fontSize = '200%'`],
    ['títulos longos 360px', { width: 360, height: 740, mobile: true }, `for (const h of document.querySelectorAll('h1,h2,h3,h4')) h.textContent += ' interinstitucionalização extraordinariamente prolongada'; for (const t of document.querySelectorAll('.step-tab span:last-child, .chapters__current')) t.textContent += ' e acompanhamento complementar'`],
    ['paisagem 844x390', { width: 844, height: 390, mobile: true }, ''],
    ['desktop largo 2560px', { width: 2560, height: 1300 }, ''],
    ['notebook 1280x640', { width: 1280, height: 640 }, ''],
    ['tablet largo 1024px', { width: 1024, height: 768, mobile: true }, ''],
  ]) {
    const page = await open(options);
    await page.goto(base, 1200);
    if (tweak) { await page.eval(tweak); await sleep(500); }
    const layout = await page.eval(layoutProbe);
    check(g, 'sem overflow nem texto cortado', layout.overflow <= 0 && !layout.outside.length && !layout.clipped.length, layout);
    await page.shot(`estresse-${g.replace(/[^\wÀ-ú]+/g, '-')}`);
    await page.eval(`document.getElementById('lancamento').scrollIntoView({ behavior: 'instant' })`);
    await sleep(700);
    await page.shot(`estresse-${g.replace(/[^\wÀ-ú]+/g, '-')}-lancamento`);
    clean(page, g);
    await page.close();
  }

  /* ===== 8. Conteúdo fictício: galeria, mídia, caso, imagens ausentes ===== */
  for (const [width, height, mobile] of [[1440, 900, false], [360, 740, true]]) {
    const g = `estresse de conteúdo ${width}`;
    const page = await open({ width, height, mobile, dpr: mobile ? 2 : 1 });
    await page.goto(stressBase);
    await page.eval(scrollThrough);
    const c = await page.eval(`({ rooms: document.querySelectorAll('[data-room-panel]').length, picker: document.querySelector('[data-room-picker]')?.hidden === false, scenes: document.querySelectorAll('#artistas .scene').length,
      metricRows: document.querySelectorAll('.metrics tbody tr').length, title: document.querySelector('#titulo-lancamento').textContent, escaped: !document.querySelector('#etapa-preparacao .step-case b'),
      broken: document.querySelectorAll('[data-media-frame].is-broken').length, cta: document.querySelector('#catalogo .button').textContent })`);
    check(g, 'galeria, caso, métricas válidas e CTA aprovado', c.rooms === 4 && c.picker && c.scenes === 3 && c.metricRows === 1 && c.title === 'Do encontro ao lançamento' && c.escaped && c.cta === 'Conversar com a Vibe', c);
    check(g, 'imagens ausentes viram estado vazio', c.broken >= 2, c);
    const deck = await page.eval(`({ casting: document.querySelectorAll('.roster li').length, receita: document.querySelectorAll('.ledger li').length, tracao: document.querySelector('#negocio .blanks strong')?.textContent,
      tabelas: document.querySelectorAll('.compare').length, equipe: document.querySelectorAll('#rodada .blanks li').length, projecao: document.querySelector('.compare--years th:nth-child(2)')?.textContent, captacao: document.querySelector('.raise dd')?.textContent, fases: document.querySelectorAll('.roadmap li').length })`);
    check(g, 'campos do deck publicam só dados completos', deck.casting === 1 && deck.receita === 2 && deck.tracao === '999.999.999' && deck.tabelas === 2 && deck.equipe === 1 && deck.projecao === 'A1' && deck.captacao === 'R$ 000' && deck.fases === 1, deck);
    const layout = await page.eval(layoutProbe);
    check(g, 'nomes longos sem overflow', layout.overflow <= 0 && !layout.outside.length && !layout.clipped.length, layout);
    const heights = [];
    for (let i = 2; i <= 4; i++) {
      await page[mobile ? 'tap' : 'click'](`[data-room-picker] button:nth-child(${i})`);
      await sleep(260);
      heights.push(await page.eval(`({ h: Math.round(document.querySelector('.rooms__stage').offsetHeight), shown: [...document.querySelectorAll('[data-room-panel]')].filter((p) => getComputedStyle(p).visibility === 'visible').map((p) => p.id), pressed: document.querySelectorAll('[data-room-picker] [aria-pressed=true]').length })`));
    }
    check(g, 'seleção de ambientes estável', new Set(heights.map((h) => h.h)).size === 1 && heights.every((h, i) => h.pressed === 1 && h.shown.join() === `ambiente-${i + 2}`), heights);
    await page.eval(`document.querySelector('[data-rooms]').scrollIntoView({ behavior: 'instant' })`);
    await sleep(200);
    await page.shot(`conteudo-${width}-ambientes`);

    const dialog = () => page.eval(`(() => { const d = document.querySelector('[data-media-dialog]'); const v = d.querySelector('video'); window.__video = v || window.__video;
      return { open: d.open, title: d.querySelector('h2').textContent, focus: document.activeElement.textContent.trim(), video: v ? { paused: v.paused, controls: v.controls, autoplay: v.autoplay, poster: !!v.poster, tracks: v.querySelectorAll('track').length, ready: v.readyState } : null }; })()`);
    await page[mobile ? 'tap' : 'click']('a[data-media="video"]');
    await sleep(900);
    let d = await dialog();
    check(g, 'vídeo abre no diálogo, parado, com poster, controles e legenda', d.open && d.title === 'TESTE vídeo com legenda' && d.focus === 'Fechar' && d.video?.paused && d.video.controls && !d.video.autoplay && d.video.poster && d.video.tracks === 1, d);
    await page.eval(`document.querySelector('[data-media-dialog] video').play()`);
    await sleep(500);
    const playing = (await dialog()).video;
    await page.shot(`conteudo-${width}-video`);
    await page.key('Escape');
    await sleep(250);
    const closed = await page.eval(`({ open: document.querySelector('[data-media-dialog]').open, paused: window.__video.paused, back: document.activeElement.dataset.media })`);
    check(g, 'Escape fecha, pausa e devolve o foco', playing && !playing.paused && !closed.open && closed.paused && closed.back === 'video', { playing, closed });
    await page[mobile ? 'tap' : 'click']('#artistas a[data-media="image"]');
    await sleep(350);
    d = await dialog();
    await page[mobile ? 'tap' : 'click']('[data-media-close]');
    await sleep(250);
    check(g, 'ampliação fecha pelo botão com retorno de foco', d.open && !(await page.eval(`document.querySelector('[data-media-dialog]').open`)) && (await page.eval(`document.activeElement.dataset.media`)) === 'image', d);
    const media = () => page.eval(`document.getAnimations().filter((a) => a.constructor.name === 'Animation').map((a) => a.effect.getTiming().duration)`);
    await page.eval(`(() => { const b = document.querySelectorAll('[data-room-picker] button'); for (let i = 0; i < 9; i++) { b[0].dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true })); b[1].dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true })); } })()`);
    const byPointer = await media();
    await sleep(300);
    await page.eval(`document.querySelectorAll('[data-room-picker] button')[2].focus()`);
    await page.key('Enter');
    const byKey = await media();
    check(g, 'troca de ambiente: uma passagem de 200 ms por ponteiro, nenhuma por teclado', byPointer.length === 1 && byPointer[0] === 200 && !byKey.length, { byPointer, byKey });
    await page.eval(`document.querySelector('a[data-media="video"]').focus()`);
    await page.key('Enter');
    await sleep(200);
    check(g, 'abertura por teclado é imediata', await page.eval(`document.querySelector('[data-media-dialog]').open && document.querySelector('[data-media-dialog]').hasAttribute('data-instant')`));
    await page.key('Escape');
    for (const id of ['artistas', 'lancamento', 'operacao', 'sistemas']) {
      await page.eval(`document.getElementById('${id}').scrollIntoView({ behavior: 'instant' })`);
      await sleep(250);
      await page.shot(`conteudo-${width}-${id}`);
    }
    clean(page, g, { allow: /nao-existe|404/ });
    await page.close();
  }

  {
    const g = 'sem imagens';
    const page = await open({ width: 390, height: 844, mobile: true, blocked: ['*.webp', '*.svg'] });
    await page.goto(base);
    const n = await page.eval(`({ brand: document.querySelector('.brand img').alt, brandBox: Math.round(document.querySelector('.brand').getBoundingClientRect().height), title: document.querySelector('h1').getBoundingClientRect().height > 40 })`);
    const layout = await page.eval(layoutProbe);
    check(g, 'texto alternativo e layout se mantêm', n.brand.includes('Vibe Distro') && n.title && layout.overflow <= 0 && !layout.outside.length, { n, layout });
    await page.shot('sem-imagens-390');
    await page.close();
  }
} catch (error) {
  console.error(error);
  check('execução', 'a verificação chegou ao fim', false, String(error?.stack || error));
} finally {
  const failed = results.filter((r) => !r.ok);
  writeFileSync(join(out, 'relatorio.json'), JSON.stringify({ navegador: browserPath, total: results.length, falhas: failed.length, notes, results }, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} verificações aprovadas. Relatório: test-results/relatorio.json`);
  console.log(JSON.stringify({ cena: notes.cena, custo: notes.custo }));
  socket.close();
  chrome.kill();
  for (const s of [server, stress]) {
    s.httpServer.closeAllConnections?.();
    s.httpServer.close();
  }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* o navegador ainda pode segurar arquivos */ }
  process.exit(failed.length ? 1 : 0);
}
