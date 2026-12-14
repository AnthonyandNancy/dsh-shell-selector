/**
 * DSH 0.3 loads client CSS through the module registration's `meta()` producer
 * so the renderer can scope it when style isolation is enabled.
 */

import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

interface StylesheetDescriptor {
  text(context: { asset(reference: string): string }): string
}

interface ClientRegistration {
  id: string
  meta?: () => { stylesheets?: Readonly<Record<string, StylesheetDescriptor>> }
}

describe('client module metadata', () => {
  it('registers the plugin stylesheet for renderer-owned isolation', () => {
    const source = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8')
    let registration: ClientRegistration | undefined
    runInNewContext(source, {
      window: {
        __ModuleLoader__: {
          load(value: ClientRegistration): void {
            registration = value
          },
        },
      },
    })

    expect(registration?.id).toBe('dsh-shell-selector')
    expect(registration?.meta).toBeTypeOf('function')
    const stylesheets = registration?.meta?.().stylesheets ?? {}
    const css = Object.values(stylesheets)
      .map((stylesheet) => stylesheet.text({ asset: (reference) => reference }))
      .join('\n')
    expect(css).toContain('.sss-section')
    expect(css).toContain('.sss-select-trigger')
    expect(css).not.toContain('\r')
  })
})
