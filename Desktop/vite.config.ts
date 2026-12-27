import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const file = (name: string) => fileURLToPath(new URL(name, import.meta.url));
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {find: /^@poster\/design-schema\/presets$/, replacement:file('./schema/presets/catalog.ts')},
      {find: '@poster/design-schema', replacement:file('./schema')},
      {find: 'raw-dist', replacement:file('./node_modules/@wasmedia/wlibraw/dist')},
      {find: 'mp-dist', replacement:file('./node_modules/@mediapipe/tasks-vision/wasm')},
      {find: 'ort-dist', replacement:file('./node_modules/onnxruntime-web/dist')},
    ],
  },
  worker: { format: 'es', rollupOptions: {output:{inlineDynamicImports: true}} },
  build: { outDir: 'build/ui', target: 'es2022', chunkSizeWarningLimit: 2500, assetsInlineLimit: 0 }
});
