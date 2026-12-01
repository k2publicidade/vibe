// Monta o percurso pela sede a partir dos vídeos originais: sem áudio e sem metadados.
//   npm run tour                       (usa video/Vibe Estrutura_)
//   npm run tour -- "outra/pasta"
// Gera em public/media/estrutura/:
//   tour.mp4          montagem completa, para assistir com controles
//   tour-scrub.mp4    quadros-chave frequentes, para acompanhar a rolagem
//   <foto>-720.webp, <foto>-1080.webp e <foto>.jpg
// e em src/tour-data.json os segundos de cada ambiente na montagem.
// Os arquivos originais não são alterados.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = resolve(root, process.argv[2] ?? 'video/Vibe Estrutura_');
if (!existsSync(folder)) throw new Error(`Pasta de vídeos não encontrada: ${folder}`);
const out = join(root, 'public', 'media', 'estrutura');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** Trechos de cada ambiente na montagem: [arquivo, início, duração] em segundos. */
const rooms = {
  fachada: [['IMG_0028', 0.4, 5.6]],
  entrada: [['IMG_0043', 0.2, 8.6]],
  recepcao: [['IMG_0040', 0.0, 2.2], ['IMG_0040', 4.4, 7.8], ['IMG_0050', 5.4, 2.8]],
  reuniao: [['IMG_0038', 2.2, 5.4], ['IMG_0038', 12.2, 4.4]],
  equipe: [['IMG_0034', 4.2, 8.0]],
  convivencia: [['IMG_0048', 3.2, 10.2]],
  'estudio-b': [['IMG_0045', 3.8, 12.0]],
};

/** Fotos: [arquivo, instante]. */
const stills = {
  fachada: ['IMG_0028', 2.0],
  entrada: ['IMG_0043', 0.5],
  recepcao: ['IMG_0040', 9.3],
  'recepcao-atendimento': ['IMG_0050', 6.4],
  reuniao: ['IMG_0038', 4.3],
  'reuniao-trabalho': ['IMG_0038', 15.2],
  equipe: ['IMG_0034', 7.2],
  convivencia: ['IMG_0048', 8.6],
  'estudio-b': ['IMG_0045', 15.0],
  'estudio-b-artista': ['IMG_0045', 9.6],
};

const source = (name) => {
  const file = join(folder, `${name}.MOV`);
  if (!existsSync(file)) throw new Error(`Vídeo ausente: ${file}`);
  return file;
};
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
const portrait = (width) => `scale=${width}:-2:flags=lanczos,setsar=1`;
const h264 = ['-c:v', 'libx264', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', '-map_metadata', '-1'];

const work = mkdtempSync(join(tmpdir(), 'vibe-tour-'));
const list = [];
const timeline = {};
let clock = 0;
try {
  let index = 0;
  for (const [room, cuts] of Object.entries(rooms)) {
    const start = clock;
    for (const [name, at, duration] of cuts) {
      const piece = join(work, `${String(index++).padStart(2, '0')}.mp4`);
      ffmpeg('-ss', String(at), '-t', String(duration), '-i', source(name), '-vf', `${portrait(720)},fps=30`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-an', piece);
      const real = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', piece]));
      clock += real;
      list.push(`file '${piece.replace(/\\/g, '/')}'`);
    }
    timeline[room] = { inicio: Number((start + 0.05).toFixed(2)), fim: Number((clock - 0.1).toFixed(2)) };
    console.log(`${room.padEnd(12)} ${timeline[room].inicio}s – ${timeline[room].fim}s`);
  }
  const listFile = join(work, 'list.txt');
  writeFileSync(listFile, list.join('\n'));
  const joined = ['-f', 'concat', '-safe', '0', '-i', listFile];
  ffmpeg(...joined, ...h264, '-crf', '25', join(out, 'tour.mp4'));
  ffmpeg(...joined, '-vf', `fps=15,${portrait(540)}`, ...h264, '-crf', '28', '-g', '5', '-keyint_min', '5', '-sc_threshold', '0', join(out, 'tour-scrub.mp4'));

  for (const [name, [video, time]] of Object.entries(stills)) {
    const input = ['-ss', String(time), '-i', source(video), '-frames:v', '1', '-map_metadata', '-1'];
    for (const width of [720, 1080]) {
      ffmpeg(...input, '-vf', portrait(width), '-c:v', 'libwebp', '-quality', '82', join(out, `${name}-${width}.webp`));
    }
    ffmpeg(...input, '-vf', portrait(1440), '-q:v', '3', join(out, `${name}.jpg`));
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

writeFileSync(join(root, 'src', 'tour-data.json'), `${JSON.stringify(timeline, null, 2)}\n`);
const size = (file) => `${(statSync(join(out, file)).size / 1048576).toFixed(1)} MB`;
console.log(`tour.mp4 ${size('tour.mp4')} · tour-scrub.mp4 ${size('tour-scrub.mp4')} · ${Object.keys(stills).length} fotos · ${clock.toFixed(1)} s`);
