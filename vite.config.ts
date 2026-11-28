import { crx, type ManifestV3Export } from '@crxjs/vite-plugin'
import { defineConfig, type UserConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import manifest from './manifest.json' with { type: 'json' }
import { resolve } from 'node:path'
import { copyFile, mkdir } from 'node:fs/promises'

// CRXJS resolves manifest resources before Rollup writes dist.
const publicDir = resolve('node_modules/.cache/grill-extension-assets')
const resources = [
  { src: 'src/shared/fonts/LICENSE', dest: resolve(publicDir, 'licenses/inter') },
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
      rolldownOptions: {
        input: {
          popup: resolve('src/popup/index.html'),
          overlay: resolve('src/overlay/index.html'),
          workspace: resolve('src/workspace/index.html'),
        },
        onLog(level, log, defaultHandler) {
          // These extension pages are client-only; React Server Component boundaries do not apply.
          if (
            level === 'warn' &&
            log.code === 'MODULE_LEVEL_DIRECTIVE' &&
            log.message.includes('"use client"') &&
            /[/\\]node_modules[/\\]lucide-react[/\\]/.test(log.id ?? log.loc?.file ?? '')
          )
            return
          defaultHandler(level, log)
        },
      },
    },
    worker: { format: 'es' },
  }
})
