import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

/**
 * Package imports stay on the DSH Web runtime's `require` in production. The
 * published `lib/client.js` is a module-loader bundle and cannot be imported by
 * Node directly, so tests execute the same 0.3 package's real client source.
 */
const uiPrimitivesClient = fileURLToPath(new URL('./tests/helpers/dsh-ui-primitives.ts', import.meta.url))
const clsxShim = fileURLToPath(new URL('./tests/helpers/clsx.ts', import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@deepseek-ai\/dsh-client-ui-primitives(?:\/client)?$/u, replacement: uiPrimitivesClient },
      { find: /^clsx$/u, replacement: clsxShim },
    ],
  },
  test: {
    css: true,
    environment: 'node',
    setupFiles: ['./tests/client/setup.ts'],
    server: {
      deps: {
        inline: ['@deepseek-ai/dsh-client-ui-primitives', 'katex'],
      },
    },
  },
})
