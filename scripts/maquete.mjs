// Gera a maquete 3D (Blender, sem interface) e converte as imagens para WebP.
//   npm run maquete                      todos os ambientes
//   npm run maquete -- recepcao          só um ambiente
//   npm run maquete -- recepcao --previa imagem rápida, sem modelo
//   npm run maquete -- --so-imagens      só converte PNGs já gerados
// BLENDER_PATH escolhe o executável. Requer ffmpeg no PATH.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'media', 'maquete');
const args = process.argv.slice(2);

if (!args.includes('--so-imagens')) {
  const foundation = 'C:/Program Files/Blender Foundation';
  const installed = existsSync(foundation) ? readdirSync(foundation).sort().reverse().map((v) => join(foundation, v, 'blender.exe')) : [];
  const blender = [process.env.BLENDER_PATH, ...installed, '/Applications/Blender.app/Contents/MacOS/Blender', '/usr/bin/blender']
    .find((path) => path && existsSync(path));
  if (!blender) throw new Error('Blender não encontrado. Defina BLENDER_PATH.');
  const run = spawnSync(blender, ['--background', '--factory-startup', '--python-exit-code', '1', '--python',
    join(root, 'scripts', 'blender', 'maquete.py'), '--', ...args], { stdio: 'inherit' });
  if (run.status !== 0) process.exit(run.status ?? 1);
}

for (const file of readdirSync(out).filter((name) => name.endsWith('.png'))) {
  const png = join(out, file);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-c:v', 'libwebp', '-quality', '86', '-compression_level', '6', png.replace(/\.png$/, '.webp')]);
  rmSync(png);
}
for (const file of readdirSync(out)) console.log(`${file.padEnd(22)} ${(statSync(join(out, file)).size / 1024).toFixed(0)} kB`);
