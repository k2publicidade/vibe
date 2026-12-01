// Vetoriza a onda do logotipo original (canal alfa) e gera:
//   src/wave-shape.js      → contornos usados pela cena Three.js
//   public/media/onda.svg  → composição estática (poster, sem JS, sem WebGL)
//   public/media/favicon.svg
//   public/media/vibe-distro-logo-{360,720,1440}.webp
// O arquivo original não é alterado. Requer ffmpeg no PATH.
//   npm run wave

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vectorize } from './lib/vectorize.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceName = readdirSync(root).find((name) =>
  /^log[oó]tipo vibe distro em onda sonora\.(png|webp)$/i.test(name.normalize('NFC')),
);
if (!sourceName) throw new Error('Logotipo original não encontrado na raiz do projeto.');
const source = join(root, sourceName);
const media = join(root, 'public', 'media');
mkdirSync(media, { recursive: true });

const [W, H] = execFileSync('ffprobe', [
  '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', source,
]).toString().trim().split('x').map(Number);

if (W !== 2172 || H !== 724) {
  throw new Error(`Os recortes deste script foram medidos em 2172x724; o logo tem ${W}x${H}. Revise as constantes.`);
}

const rgba = execFileSync('ffmpeg', ['-v', 'error', '-i', source, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {
  maxBuffer: W * H * 4 + 1024,
});

// Região da onda dentro do logotipo (exclui o nome "VIBE DISTRO" e o traço longo).
const inWave = (x, y) => x < 1390 && !(x > 1160 && y < 322) && !(x > 1184 && y > 388);
const alphaAt = (x, y) =>
  x < 0 || y < 0 || x >= W || y >= H || !inWave(x, y) ? 0 : rgba[(y * W + x) * 4 + 3];

const { shapes, bounds } = vectorize(rgba, W, H, inWave);

// logotipo inteiro (com o nome), usado pela maquete 3D no Blender
const full = vectorize(rgba, W, H);
writeFileSync(join(root, 'scripts', 'blender', 'logo-contours.json'), JSON.stringify(full));
/* ---------- gradiente amostrado do próprio logotipo ---------- */
const STOPS = 14;
const gradient = [];
for (let s = 0; s <= STOPS; s++) {
  const cx = Math.round(bounds.minX + ((bounds.maxX - bounds.minX) * s) / STOPS);
  let r = 0, g = 0, b = 0, n = 0;
  for (let radius = 18; n === 0 && radius <= 90; radius += 18) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      for (let y = 0; y < H; y++) {
        if (alphaAt(x, y) < 250) continue;
        const o = (y * W + x) * 4;
        r += rgba[o]; g += rgba[o + 1]; b += rgba[o + 2]; n++;
      }
    }
  }
  const hex = [r, g, b].map((v) => Math.round(v / Math.max(n, 1)).toString(16).padStart(2, '0')).join('');
  gradient.push([Math.round((s / STOPS) * 1000) / 1000, `#${hex}`]);
}

// folga lateral: com a perspectiva, a onda girada ainda cabe inteira no quadro
const PAD_X = 84;
const PAD_Y = 28;
const viewBox = [
  Math.floor(bounds.minX - PAD_X),
  Math.floor(bounds.minY - PAD_Y),
  Math.ceil(bounds.maxX - bounds.minX + PAD_X * 2),
  Math.ceil(bounds.maxY - bounds.minY + PAD_Y * 2),
];

writeFileSync(
  join(root, 'src', 'wave-shape.js'),
  `// Gerado por scripts/trace-wave.mjs a partir do logotipo original. Não editar à mão.\n` +
    `export const WAVE = ${JSON.stringify({ viewBox, bounds, gradient, shapes })};\n`,
);

const toPath = (flat) => {
  let d = '';
  for (let i = 0; i < flat.length; i += 2) d += `${i ? 'L' : 'M'}${flat[i]} ${flat[i + 1]}`;
  return `${d}Z`;
};
const d = shapes.map((s) => toPath(s.outer) + s.holes.map(toPath).join('')).join('');
const stops = gradient.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
const svg = (box, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${box[2]}" height="${box[3]}">${extra}` +
  `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${bounds.minX}" x2="${bounds.maxX}" y1="0" y2="0">${stops}</linearGradient></defs>` +
  `<path fill="url(#g)" fill-rule="evenodd" d="${d}"/></svg>\n`;

writeFileSync(join(media, 'onda.svg'), svg(viewBox));

// favicon: corpo central da onda sobre o preto quente
const icon = [430, 84, 560, 560];
writeFileSync(
  join(media, 'favicon.svg'),
  svg(icon, `<rect x="${icon[0]}" y="${icon[1]}" width="${icon[2]}" height="${icon[3]}" rx="112" fill="#0f0c0b"/>`),
);

// Cópias do logotipo com nome simples: só remove a margem transparente, sem redesenhar.
const crop = 'crop=2133:547:20:87';
for (const width of [360, 720, 1440]) {
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-i', source, '-vf', `${crop},scale=${width}:-2:flags=lanczos`,
    '-c:v', 'libwebp', '-quality', '90', '-compression_level', '6',
    join(media, `vibe-distro-logo-${width}.webp`),
  ]);
}

const vertices = shapes.reduce((n, s) => n + s.outer.length / 2 + s.holes.reduce((m, h) => m + h.length / 2, 0), 0);
console.log(`Origem: ${sourceName}`);
console.log(`Contornos: ${shapes.length} · vértices: ${vertices} · viewBox: ${viewBox.join(' ')}`);
if (!existsSync(join(media, 'onda.svg'))) process.exitCode = 1;
