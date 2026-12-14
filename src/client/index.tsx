/**
 * dsh-shell-selector — browser plugin entry.
 *
 * Registers the "Shell Interpreter" settings section — a first-level tab under
 * Settings, through the official `settings.section` slot (still rendered by
 * DSH 0.1.7-rc.1) — plus its locale and styles. All configuration traffic goes
 * through the plugin's own HTTP endpoint (`/_dsh/shell-selector/...`); the host
 * side writes the `shell-selector` profile row through the settings service.
 *
 * @module dsh-shell-selector/client
 */

import type { ShellSelectorClientContext } from './context.js'
import { ShellSelectorController } from './controller.js'
import { ShellSelectorPage } from './ShellSelectorPage.js'
import { en } from './locale/en-US.js'
import { zh } from './locale/zh-CN.js'

const NS = 'shell-selector'

/** Required client services. */
export const inject = ['slots', 'locale']

/** Register the settings section. */
export function apply(ctx: ShellSelectorClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-shell-selector: locale')
  const t = ctx.locale.bind(NS)
  const controller = new ShellSelectorController()
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'shell-selector',
        order: 20,
        label: () => t('nav'),
        inject: () => ({ controller, t }),
      },
      ShellSelectorPage,
    ),
  )
}
