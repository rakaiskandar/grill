import { crx, type ManifestV3Export } from '@crxjs/vite-plugin'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import manifest from './manifest.json'

export default defineConfig({
  plugins: [
    crx({ manifest: manifest as ManifestV3Export }),
    viteStaticCopy({
      targets: [
        { src: 'node_modules/pdfjs-dist/build/pdf.worker.mjs', dest: 'vendor' },
        { src: 'node_modules/sql.js/dist/sql-wasm.wasm', dest: '.' },
      ],
    }),
  ],
  worker: { format: 'es' },
})
