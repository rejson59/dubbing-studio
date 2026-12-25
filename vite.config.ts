import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { APP_RELEASE } from './src/lib/appRelease.ts';

const BUILD_ID = Date.now().toString(36);

/** Without a new cache name per build, the browser never notices a deploy. */
function stampBuildArtifacts(): Plugin {
  let outDir = 'dist';
  return {
    name: 'haraka-stamp-build-artifacts',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js');
      writeFileSync(file, readFileSync(file, 'utf8').replaceAll('__BUILD_ID__', BUILD_ID));
      writeFileSync(
        resolve(outDir, 'version.json'),
        `${JSON.stringify({ id: BUILD_ID, release: APP_RELEASE, builtAt: new Date().toISOString() })}\n`
      );
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __HARAKA_BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [react(), tailwindcss(), stampBuildArtifacts()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@supabase')) return 'vendor-supabase';
          if (id.includes('lucide-react')) return 'vendor-icons';
          // Needed only while a film is being saved, so it stays out of the first load.
          if (id.includes('mediabunny')) return undefined;
          if (id.includes('mp4-muxer')) return 'vendor-muxer';
          if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
            return 'vendor-react';
          }
          return 'vendor';
        },
      },
    },
  },
  worker: {
    format: 'es',
  },
});
