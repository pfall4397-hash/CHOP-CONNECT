import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  let resolvedOutDir = path.resolve(ROOT_DIR, 'dist');
  const configuredBase = process.env.VITE_BASE_PATH?.trim();
  let base = './';
  if (configuredBase) {
    const basePath = configuredBase === '/' ? '/' : `/${configuredBase.replace(/^\/+|\/+$/g, '')}/`;
    base = basePath;
  }
  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into outDir and adds GitHub Pages static SPA files (.nojekyll + 404.html).
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        configResolved(config) {
          resolvedOutDir = path.resolve(ROOT_DIR, config.build.outDir);
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const outAssets = path.resolve(resolvedOutDir, 'src/assets');
          if (fs.existsSync(resolvedOutDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, outAssets, {recursive: true, force: true});
          }
          if (fs.existsSync(resolvedOutDir)) {
            fs.writeFileSync(path.resolve(resolvedOutDir, '.nojekyll'), '');
            const outIndex = path.resolve(resolvedOutDir, 'index.html');
            const out404 = path.resolve(resolvedOutDir, '404.html');
            if (fs.existsSync(outIndex)) {
              fs.copyFileSync(outIndex, out404);
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
