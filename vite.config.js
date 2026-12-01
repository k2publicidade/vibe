import { cpSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';

const root = import.meta.dirname;

/** Injeta o conteúdo editorial no index.html (build, preview e desenvolvimento). */
function editorialContent(mode) {
  const stress = mode === 'stress';
  const contentFile = resolve(root, stress ? 'tests/stress/content.js' : 'src/content.js');
  const renderFile = resolve(root, 'src/render.js');
  const fresh = (file) => import(`${pathToFileURL(file).href}?v=${statSync(file).mtimeMs}`);
  let outDir = 'dist';

  return {
    name: 'vibe-editorial-content',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html) {
        const [{ default: content }, { render, mediaPaths, validMetrics }] = await Promise.all([
          fresh(contentFile),
          fresh(renderFile),
        ]);
        if (!stress) {
          for (const path of mediaPaths(content)) {
            if (!existsSync(resolve(root, 'public', path))) console.warn(`[conteúdo] arquivo ausente: public/${path}`);
          }
          for (const metric of validMetrics([...(content.lancamento?.metricas ?? []), ...(content.negocio?.tracao ?? [])]).rejected) {
            console.warn(`[conteúdo] métrica sem unidade, período ou fonte ignorada: ${metric.indicador || '?'}`);
          }
        }
        return render(html, content);
      },
    },
    configureServer(server) {
      server.watcher.add([contentFile, renderFile]);
      server.watcher.on('change', (file) => {
        if ([contentFile, renderFile].includes(resolve(file))) server.ws.send({ type: 'full-reload' });
      });
    },
    closeBundle() {
      // mídias fictícias do teste de estresse nunca entram em dist/
      if (stress) cpSync(resolve(root, 'tests/stress/media'), resolve(outDir, 'media-teste'), { recursive: true });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [editorialContent(mode)],
  build: {
    outDir: mode === 'stress' ? 'dist-stress' : 'dist',
    // three.js fica em um chunk próprio, carregado só quando a cena é usada
    chunkSizeWarningLimit: 650,
  },
}));
