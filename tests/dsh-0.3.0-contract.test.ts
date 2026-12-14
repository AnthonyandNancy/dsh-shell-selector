/**
 * DSH 0.3.0-rc.1 tool registry contract tests.
 *
 * The 0.3 service no longer exposes the rc.6 `view()`/`definitions()`/`schemas()`
 * inspection surface. Shell Selector must use the public `get()`/`getAll()` /
 * `restrict()` methods and must not mistake a PTC `run_code` program entry for
 * a visible native shell tool.
 */

import { describe, expect, it } from 'vitest'
import {
  isToolRestrictable,
  isToolVisible,
  modelFacingTools,
  toolsOf,
  visibleToolNames,
  type Dsh030ToolsService,
} from '../src/compat/rc6-agent.js'
import { adaptAgentShell, reconcileAssembly, ShellSelectorAgentAdaptationError } from '../src/agent-shell.js'
import { installAgentShellAdaptation } from '../src/agent/install.js'
import { fakeAgentHost } from './helpers/fake-agent-host.js'

interface Dsh030Definition {
  name: string
  description: string
  parameters: unknown
}

type PromptAssembly = { sections: Array<{ name: string; text: string }> }

function definition(name: string): Dsh030Definition {
  return {
    name,
    description: `${name} description`,
    parameters: { type: 'object', properties: {} },
  }
}

function dsh030Service(root: 'native' | 'ptc'): Dsh030ToolsService {
  const nativeNames = new Set(['bash', 'pwsh'])
  const denied = new Set<string>()
  return {
    get(name: string): Dsh030Definition | undefined {
      if (root === 'ptc') return name === 'run_code' ? definition(name) : undefined
      return nativeNames.has(name) && !denied.has(name) ? definition(name) : undefined
    },
    getAll(): Dsh030Definition[] {
      if (root === 'ptc') return [definition('run_code')]
      return [...nativeNames].filter((name) => !denied.has(name)).map(definition)
    },
    restrict(filter: { deny?: string[] }): () => void {
      const names = filter.deny ?? []
      for (const name of names) denied.add(name)
      return () => {
        for (const name of names) denied.delete(name)
      }
    },
  }
}

function contextWithTools(tools: Dsh030ToolsService): { tools: Dsh030ToolsService } {
  return { tools }
}

describe('DSH 0.3.0-rc.1 tool registry contract', () => {
  it('accepts the public get/getAll/restrict service without the removed view API', () => {
    const tools = dsh030Service('native')
    const ctx = contextWithTools(tools)

    expect(toolsOf(ctx as never)).toBe(tools)
    expect(isToolVisible(tools, {}, 'bash')).toBe(true)
    expect(isToolRestrictable(tools, {}, 'pwsh')).toBe(true)
    expect(visibleToolNames(tools, {})).toEqual(new Set(['bash', 'pwsh']))
  })

  it('does not treat a PTC run_code program entry as a visible shell', () => {
    const tools = dsh030Service('ptc')
    const ctx = contextWithTools(tools)

    expect(toolsOf(ctx as never)).toBe(tools)
    expect(isToolVisible(tools, {}, 'bash')).toBe(false)
    expect(isToolVisible(tools, {}, 'pwsh')).toBe(false)
    expect(visibleToolNames(tools, {})).toEqual(new Set(['run_code']))
  })

  it('accepts an arbitrary deny name while preserving the target entry', () => {
    const tools = dsh030Service('native')
    const undo = tools.restrict({ deny: ['unknown-name'] })

    expect(tools.get('bash', {})).toBeDefined()
    expect(tools.get('pwsh', {})).toBeDefined()
    undo()
  })

  it('does not project provider-owned schemas from a 0.3 registry', () => {
    expect(modelFacingTools(dsh030Service('native'), {})).toBeUndefined()
  })

  it('propagates an unexpected registry error instead of misreporting no capability', () => {
    const tools = dsh030Service('native') as Dsh030ToolsService
    tools.get = () => { throw new Error('unexpected provider bug') }
    tools.getAll = () => { throw new Error('unexpected provider bug') }

    expect(() => isToolVisible(tools, {}, 'bash')).toThrow('unexpected provider bug')
    expect(() => visibleToolNames(tools, {})).toThrow('unexpected provider bug')
  })

  it('leaves provider-owned assembly tools untouched while shadowing the opposite section', () => {
    const tools = dsh030Service('ptc')
    const providerTools = [{ name: 'run_code', description: 'program', parameters: {} }]
    const assembly = {
      sections: [
        { name: 'tool:pwsh', text: 'PowerShell guidance' },
        { name: 'harness:identity', text: 'identity' },
      ],
      tools: providerTools,
    }

    const reconciled = reconcileAssembly(
      assembly,
      {
        kind: 'adapted',
        target: 'bash',
        opposite: 'pwsh',
        capability: { hadBash: false, hadPwsh: true, shellCapable: true },
        mountedTarget: true,
        restrictedOpposite: true,
      },
      tools,
      {},
    )

    expect(reconciled.sections.map((section) => section.name)).toEqual(['harness:identity'])
    expect(reconciled.tools).toBe(providerTools)
  })
})

describe('DSH 0.3 scoped host contracts', () => {
  it('keeps PTC shell bindings opaque and performs no transaction', async () => {
    const host = fakeAgentHost({
      inherited: ['bash', 'pwsh'],
      registry: '0.3-ptc',
    })

    const outcome = await adaptAgentShell(host.agent, 'bash', { loadToolPlugin: host.loadToolPlugin })

    expect(outcome).toEqual({ kind: 'noop-no-capability' })
    expect(host.order).toEqual([])
    expect(host.restrictions).toEqual([])
    expect(host.shadowedSections).toEqual([])
    expect(host.loadToolPlugin).not.toHaveBeenCalled()
  })

  it('keeps ADD-before-REMOVE and uses the host TOOL_PWSH section order', async () => {
    const host = fakeAgentHost({ inherited: ['pwsh'], registry: '0.3-native' })

    const outcome = await adaptAgentShell(host.agent, 'bash', { loadToolPlugin: host.loadToolPlugin })

    expect(outcome.kind).toBe('adapted')
    expect(host.order).toEqual(['mount:bash', 'restrict:pwsh', 'shadow:tool:pwsh'])
    expect(host.shadowedSections).toEqual([{ name: 'tool:pwsh', order: 1010, text: '' }])
    expect(host.visible()).toEqual(new Set(['bash']))
  })

  it('rolls back a 0.3 transaction when the final restriction does not take effect', async () => {
    const host = fakeAgentHost({ inherited: ['pwsh'], registry: '0.3-native', breakRestrict: true })

    await expect(adaptAgentShell(host.agent, 'bash', { loadToolPlugin: host.loadToolPlugin })).rejects.toBeInstanceOf(
      ShellSelectorAgentAdaptationError,
    )
    expect(host.visible()).toEqual(new Set(['pwsh']))
    expect(host.liveRestrictions()).toEqual([])
    expect(host.liveShadows()).toEqual([])
  })

  it('reads Native entries for the viewing Agent, not the global scope', () => {
    const host = fakeAgentHost({ inherited: ['bash', 'read'], registry: '0.3-native' })
    const tools = toolsOf(host.agent.ctx) as Dsh030ToolsService

    expect(tools.get('bash', host.agent)?.name).toBe('bash')
    expect(tools.getAll(host.agent).map((entry) => entry.name)).toEqual(['bash', 'read'])
    expect(tools.getAll()).toEqual([])
  })

  it('keeps own registrations visible while denying inherited tools', () => {
    const host = fakeAgentHost({ inherited: ['bash', 'pwsh'], own: ['bash'], registry: '0.3-native' })
    const tools = toolsOf(host.agent.ctx) as Dsh030ToolsService
    const undo = tools.restrict({ deny: ['bash', 'pwsh', 'unknown-name'] })

    expect(visibleToolNames(tools, host.agent)).toEqual(new Set(['bash']))
    undo()
    expect(visibleToolNames(tools, host.agent)).toEqual(new Set(['bash', 'pwsh']))
  })

  it('offers only run_code from a PTC root even when shell bindings exist', () => {
    const host = fakeAgentHost({ inherited: ['pwsh'], registry: '0.3-ptc' })
    const tools = toolsOf(host.agent.ctx) as Dsh030ToolsService

    expect(visibleToolNames(tools, host.agent)).toEqual(new Set(['run_code']))
    expect(isToolVisible(tools, host.agent, 'pwsh')).toBe(false)
    expect(host.visible()).toEqual(new Set(['pwsh']))
  })

  it.each(['unavailable', 'composition'] as const)('fails closed for a documented %s registry error', (registryError) => {
    const host = fakeAgentHost({ inherited: ['bash'], registry: '0.3-native', registryError })
    const tools = toolsOf(host.agent.ctx) as Dsh030ToolsService

    expect(isToolVisible(tools, host.agent, 'bash')).toBe(false)
    expect(visibleToolNames(tools, host.agent)).toEqual(new Set())
    expect(host.order).toEqual([])
  })

  it('rejects same-scope include conflicts without altering the catalog', () => {
    const host = fakeAgentHost({ inherited: [], own: ['bash'], registry: '0.3-native' })
    const tools = toolsOf(host.agent.ctx) as Dsh030ToolsService & {
      include(registry: { get(name: string): Dsh030Definition | undefined; getAll(): Dsh030Definition[] }): () => void
    }
    const conflicting = definition('bash')

    expect(() => tools.include({ get: () => conflicting, getAll: () => [conflicting] })).toThrow(/several definitions/)
    expect(visibleToolNames(tools, host.agent)).toEqual(new Set(['bash']))
  })
})

describe('DSH 0.3 agent lifecycle barrier', () => {
  it('leaves a PTC provider assembly untouched when shell bindings are opaque', async () => {
    const host = fakeAgentHost({ inherited: ['pwsh'], registry: '0.3-ptc' })
    const created: Array<(payload: { agent: unknown }) => void> = []
    const barriers: Array<
      (assembly: PromptAssembly, context: unknown, next: () => Promise<PromptAssembly>) => Promise<PromptAssembly>
    > = []
    const pluginCtx = {
      on: (event: string, listener: (payload: { agent: unknown }) => void) => {
        if (event === 'agent/created') created.push(listener)
        return () => {}
      },
      logger: { debug: () => {} },
    }
    ;(host.agent.ctx as unknown as { on: typeof pluginCtx.on }).on = (event, listener) => {
      if (event === 'system-prompt/assemble') barriers.push(listener as never)
      return () => {}
    }

    installAgentShellAdaptation(pluginCtx as never, 'bash', { loadToolPlugin: host.loadToolPlugin })
    for (const listener of created) listener({ agent: host.agent })

    const providerTools = [{ name: 'run_code', description: 'program', parameters: {} }]
    const assembly: PromptAssembly & { tools: typeof providerTools } = {
      sections: [{ name: 'tool:pwsh', text: 'PowerShell guidance' }],
      tools: providerTools,
    }
    const result = await barriers[0]!(assembly, {}, async () => assembly)

    expect(result).toBe(assembly)
    expect(result.tools).toBe(providerTools)
    expect(host.order).toEqual([])
  })

  it('waits for adaptation before a provider-owned prompt assembly', async () => {
    const host = fakeAgentHost({ inherited: ['pwsh'], registry: '0.3-native' })
    const created: Array<(payload: { agent: unknown }) => void> = []
    const barriers: Array<
      (assembly: PromptAssembly, context: unknown, next: () => Promise<PromptAssembly>) => Promise<PromptAssembly>
    > = []
    const pluginCtx = {
      on: (event: string, listener: (payload: { agent: unknown }) => void) => {
        if (event === 'agent/created') created.push(listener)
        return () => {}
      },
      logger: { debug: () => {} },
    }
    ;(host.agent.ctx as unknown as { on: typeof pluginCtx.on }).on = (event, listener) => {
      if (event === 'system-prompt/assemble') barriers.push(listener as never)
      return () => {}
    }

    installAgentShellAdaptation(pluginCtx as never, 'bash', { loadToolPlugin: host.loadToolPlugin })
    for (const listener of created) listener({ agent: host.agent })

    const assembly: PromptAssembly = { sections: [{ name: 'tool:pwsh', text: 'PowerShell guidance' }] }
    const result = await barriers[0]!(assembly, {}, async () => assembly)

    expect(host.visible()).toEqual(new Set(['bash']))
    expect(result.sections).toEqual([])
    expect('tools' in result).toBe(false)
  })
})
