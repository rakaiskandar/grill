import { crx, type ManifestV3Export } from '@crxjs/vite-plugin'
import { defineConfig, type UserConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import manifest from './manifest.json' with { type: 'json' }
import { resolve } from 'node:path'
import { copyFile, mkdir } from 'node:fs/promises'

// CRXJS resolves manifest resources before Rollup writes dist.
const publicDir = resolve('node_modules/.cache/grill-extension-assets')
const resources = [
  { src: 'node_modules/pdfjs-dist/build/pdf.worker.mjs', dest: resolve(publicDir, 'vendor') },
  { src: 'node_modules/sql.js/dist/sql-wasm.wasm', dest: publicDir },
]

export default defineConfig(async ({ command }): Promise<UserConfig> => {
  if (command === 'serve') {
    for (const { src, dest } of resources) {
      await mkdir(dest, { recursive: true })
      await copyFile(src, resolve(dest, src.split('/').pop()!))
    }
  }
  return {
    publicDir,
    plugins: [
      crx({ manifest: manifest as ManifestV3Export }),
      ...(command === 'build'
        ? viteStaticCopy({
            hook: 'buildStart',
            targets: resources.map(resource => ({ ...resource, rename: { stripBase: true } })),
          })
        : []),
    ],
    build: {
      rollupOptions: {
        input: {
          popup: resolve('src/popup/index.html'),
          overlay: resolve('src/overlay/index.html'),
          workspace: resolve('src/workspace/index.html'),
        },
      },
    },
    worker: { format: 'es' },
  }
})
