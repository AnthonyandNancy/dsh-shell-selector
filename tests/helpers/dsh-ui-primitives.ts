/**
 * Minimal test entry for the real DSH 0.3 client primitives.
 *
 * The published package's `lib/client.js` is a browser module-loader bundle,
 * and its source barrel pulls in unrelated components with host-only imports.
 * Vitest only needs the two primitives this plugin actually uses.
 */

export { Button } from '@deepseek-ai/dsh-client-ui-primitives/src/client/Button.tsx'
export { Menu } from '@deepseek-ai/dsh-client-ui-primitives/src/client/Menu.tsx'
