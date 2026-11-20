import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['tests/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/{extraction,ai,session,storage}/**/*.ts'],
      thresholds: { branches: 85 },
    },
  },
})
