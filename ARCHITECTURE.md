# Architecture

This document explains how `dsh-shell-selector` changes the shell
interpreter, why a restart is required, and how the pieces fit together.

## Product contract

- **Preset determines WHETHER. Selector determines WHICH.** An Agent Preset
  decides whether an agent has a Shell at all; Shell Selector decides which
  shell that is.
- **No hot switching.** Configuration changes are *persisted* and take effect
  on the *next process start*.
- **No runtime replacement** of `ctx.shell`, **no** hot-swapping of the host
  executor, **no** forced restart, **no** "apply now".
- **No preset coupling.** The plugin never sets `agent-presets.default`, never
  ships an agent preset of its own, and never inspects preset names.
- **No self-written shell tools.** Bash and PowerShell always come from the
  official `@deepseek-ai/dsh-tool-bash` / `@deepseek-ai/dsh-tool-pwsh` packages
  resolved from the host runtime; the plugin never spawns a process itself.
- The plugin must not modify the DSH main repository or `node_modules` of the
  app; it ships as a normal npm bundle installed with `dsh plugin add`.
- Supported on Windows, macOS and Linux, with a Web Settings page that looks
  native (official slot + primitives/tokens) and zh-CN + en-US locales.

## Two planes

```text
Host plane
  Shell Selector settings
  ↓
  boot resolver (cordis.patch.yml expressions)
  ↓
  bash-sandbox / pwsh-sandbox   (exactly one)
  ↓
  ctx.shell

Agent plane
  Preset composition
  ↓
  Does this agent have standard shell capability?
  ↓
  NO  → no shell (permission boundary; nothing is added)
  YES
  ↓
  Shell Selector active shell
  ↓
  ensure matching official shell tool   (ADD)
  ↓
  verify it is visible
  ↓
  hide opposite shell tool              (REMOVE, only after the add)
  ↓
  shadow opposite `tool:*` prompt section
  ↓
  verify final state
```

The two planes are deliberately separate. The bundle patch decides the *host*
executor; it must never be used to force `tool-bash`/`tool-pwsh` on globally,
because that would give a no-shell preset a shell.

## Why restart is required

The shell stack is a *boot-time composition decision*:

- The loader activates executor rows (`bash-sandbox` / `pwsh-sandbox`) **while
  the process starts**, before any session exists. Exactly one of them
  provides `ctx.shell`; DSH ships the platform rule by disabling one of them
  per platform.
- Each session's tool list is composed by the agent-preset service from the
  preset it mounts. Shell Selector aligns that agent's shell tool with the
  already-active executor.

Replacing that stack in a running process would mean disposing and re-activing
platform services (the sandbox executors keep per-process state such as
confinement runners and timeout machinery), and hot-swapping a session's tool
list while tools may be executing — both are explicitly out of scope. The
honest semantics are therefore:

> Save now, restart later. The current process keeps the shell it booted
> with; the saved configuration is what the next boot composes.

The Settings UI makes this visible: **Currently active** (immutable snapshot
of this process) and **After restart** (what the next boot will compose), plus
a fixed restart hint below the selector and a save confirmation that states
the restart requirement.

## Runtime snapshot

`createRuntimeSnapshot()` (host, `apply()` time) captures:

- `kind` — the shell this process actually runs commands with (resolved from
  the boot decision; `platform` resolves to Bash on POSIX / PowerShell on
  Windows).
- `mode` / `shell` — the configuration the process **booted with** (never
  `settings.shell` of the *current* value).
- `reason` — how the boot decision came to be (`platform-default`, `fallback`,
  `explicit`, `explicit-unavailable`).
- `executable` — the resolved executable path of the active executor, when
  known.

The snapshot is immutable with respect to the **configuration**, but its
`kind`/`executable` describe the shell the host actually composed. On a healthy
install this plugin's row is composed before the executor rows, so the first
`apply()` cannot see `ctx.shell`; the first later observation corrects those two
fields once. The state endpoint reads the snapshot through the corrected boot
facts, so a route registered during the first `apply()` reports the correction.

Availability is deliberately **not** part of the snapshot: whether the active
executable still exists is a live fact, checked on every state read
(`activeMissing`).

## Pending configuration

`configured` (mode/shell) is the row the Loader last resolved for the running
fiber, read through `readField()` so volatile references become values; a save
re-enters `apply()`, so it changes as soon as the settings service has
reconciled the row. The state builder computes:

- `next = resolveEffective(configured, platform, availability)` — the
  decision the next boot will make, using the same resolution rules as the
  boot expressions.
- `restartRequired = !decisionsEqual(snapshotDecision, next, platform)` —
  **semantic comparison on the resolved shell**, never on raw strings:
  `default` on Windows and `explicit: pwsh` both compose the PowerShell
  executor, so switching between them requires **no** restart, while
  `explicit: bash` does.
- `configuredMissing` — the explicit choice is unavailable
  (`explicit-unavailable`); the UI shows「当前配置的 Shell 已无法检测到。」
- `fallback-none` — fallback mode with no shell available anywhere
  (`fallback-unavailable`).

The capability question belongs to the agent preset composition, not to Shell
Selector, so no state in this plugin describes it.

## The boot composition (how the swap actually happens)

The swap itself happens in the composition layer at process startup, through
generated artifacts — **the host plugin never replaces `ctx.shell`**:

### 1. Bundle patch — `cordis.patch.yml` (executor rows)

Two rows patch the executor entries by id (row patching only overwrites the
listed keys):

```yaml
- id: bash-sandbox
  disabled: !!js | (…expression…)
- id: pwsh-sandbox
  disabled: !!js | (…expression…)
  config: { pwshPath: !!js | (…expression…) }
```

The expressions are the single source of truth in
`src/boot/expressions.ts`, rendered by `scripts/render-patch.mjs`. Each is a
self-contained arrow IIFE evaluated by the loader's
`new Function("ctx","expr","with(ctx){return eval(expr)}")` at entry
activation — i.e. during boot. They:

- read the `shell-selector` configuration: first the profile patch row
  (`ctx.baseUrl` resolves the profile directory that holds `cordis.patch.yml`,
  the document DSH 0.3.0-rc.1 persists user settings in), then the retired
  `$DSH_HOME/settings.yaml` (JSON parse attempt, then a flat section parse) as
  a fallback,
- probe the machine for real Bash/PowerShell availability (including Git for
  Windows paths; WSL `System32\bash.exe` is excluded),
- decide `eff.kind ∈ {platform, bash, pwsh, powershell}` with the same rules
  as `resolveEffective()` in `src/resolver.ts`,
- return the row's `disabled` value — exactly one executor survives.

`pwshPath` pins the Windows PowerShell executable only when the decision is
`powershell`; otherwise `undefined` leaves the executor's own resolution chain
(`%ProgramFiles%\PowerShell\7\pwsh.exe` → PATH → Windows PowerShell) in
charge. The bash row's `config.timeoutMs` is left untouched (patch rows
replace only the keys they list).

### 2. Agent-scoped Shell Tool adaptation

Owned by `src/agent-shell.ts` (the algorithm) and `src/agent/install.ts` (the
lifecycle wiring). All DSH-internal structural knowledge is isolated in
`src/compat/rc6-agent.ts`; the current surface is verified against
0.3.0-rc.1 (`get`, `getAll`, `restrict`), with the pre-0.3 `view` adapter kept
only for the 0.2 regression baseline.

#### The algorithm

On `agent/created` the agent has already joined its preset's standing scope, so
the scoped `tools.get(name, agent)` reads reflect the preset's actual
composition — without inspecting any preset name. Then, in this exact order:

| Step | Action | Why the order matters |
|---|---|---|
| 1 | `inspectShellCapability()` | Read `bash`/`pwsh` visibility **before** mutating; this is the preset's grant. |
| 2 | `ensureTargetShellTool()` | Mount the official target plugin on `agent.ctx` if missing. **ADD** |
| 3 | verify target visible | Refuse to proceed on a tool that did not actually register. |
| 4 | `hideOppositeShellTool()` | `tools.restrict({ deny: [opposite] })`. **REMOVE, never before step 3** |
| 5 | `shadowOppositeShellPrompt()` | Register an empty same-named `tool:*` section. |
| 6 | `verifyAgentShell()` | Target visible, opposite hidden. |

If step 1 finds no shell capability the adaptation returns
`NOOP_NO_CAPABILITY` and adds nothing — a no-shell preset stays a no-shell
preset. Any failure in steps 2-6 rolls back every effect registered in that
transaction and throws `ShellSelectorAgentAdaptationError`, so a half-adapted
agent scope cannot exist.

**Why ADD BEFORE REMOVE.** The original defect was the reverse order. On a
Windows preset exposing only `pwsh`, with Bash selected, the old code restricted
`pwsh` without ever registering `bash`, leaving the agent with an **empty** shell
catalog. A router preset that picks its platform shell from the catalog then
failed with `router-bootstrap: no platform shell in catalog` — a second-order
symptom of this plugin's bug, not a router bug.

#### Official tools only

The target is always the official DSH shell-tool plugin, imported by bare
specifier so it resolves from the **host** runtime:

- `@deepseek-ai/dsh-tool-bash`
- `@deepseek-ai/dsh-tool-pwsh`

Declared as `peerDependencies` (plus `devDependencies` for tests) so the plugin
never bundles a second DSH runtime copy. This is what preserves `ctx.shell`,
sandbox and `sandbox_permissions`, user approval, jobs and background execution,
timeouts, cancellation, `shellEnv`, result rendering and the terminal UI.

Windows PowerShell and PowerShell 7 share the single model-facing `pwsh` tool;
no second `powershell` tool is ever created. The difference is the executable
the host executor spawns.

#### Scoping

Everything is registered through `agent.ctx`, never the root context: the mount,
the restriction and the prompt shadow all live in the agent's own layer and are
disposed with the agent. Verified in 0.3: an agent-scope registration is
invisible to the global layer and to sibling agents, so two agents adapt
independently with no duplicate registration.

#### Prompt alignment

In DSH the tool schema and the system prompt are **two independent composition
inputs**. Hiding the `pwsh` tool does not remove `tool:pwsh` guidance. The
adaptation therefore shadows the opposite section by **identity** — an empty
same-named section on the agent scope, which DSH 0.3 drops when rendering. The
plugin never rewrites prompt prose with string or regex replacement.

#### The prompt-assembly barrier

Two host facts require an enforcement point beyond `agent/created`:

- DSH 0.3 dispatches `agent/created` through `ctx.serial(...)` and **awaits**
  every listener, so a throwing listener would fail agent creation; the
  listener therefore never throws (see below). Older fire-and-forget hosts keep
  the same non-throwing wrapper;
- mounting a tool plugin is asynchronous (`ctx.plugin()` activates one microtask
  later), so the adaptation cannot complete synchronously in that listener.

So the adaptation is *started* in `agent/created` and *enforced* in an
agent-scoped `system-prompt/assemble` listener — the one hook that is both
awaited and ahead of every model request, and that produces the tool schema and
the prompt together. The barrier:

- awaits the adaptation, and **throws** `ShellSelectorAgentAdaptationError` if it
  failed, so the session fails with the real cause before any LLM request;
- drops the opposite `tool:*` section by identity.

##### Who owns the tool schema

This is the provider-owned schema boundary that 0.2.2-rc.1 introduced and
0.3.0-rc.1 retains.

Up to 0.1.7-rc.1, `assemble()` built `{ sections, tools, variables }` and handed
that object to the waterfall, so a listener could rewrite the model-facing
schema and had to, because the snapshot it saw was taken *before* the
adaptation's mount settled. 0.2.2-rc.1 moved the schema to a registered tool
provider: `assemble()` builds `{ sections, contexts, variables }`, runs the
waterfall, and attaches `tools` only to what it returns —

```js
const assembly = { sections, contexts, variables }
const transformed = await this.ctx.waterfall(..., 'system-prompt/assemble', assembly, ...)
return { ...transformed, tools }        // ← added on the way OUT
```

A listener therefore receives an assembly with **no `tools` key**. The old
`assembly.tools.filter(...)` was
`TypeError: Cannot read properties of undefined (reading 'filter')`, thrown at
the barrier and so failing the model step of every agent whose preset granted a
shell.

The schema no longer needs rewriting at all: the 0.3 tool provider re-derives
the model-facing schemas from `getAll(scope)` on every assembly, so the
adaptation's `tools.restrict()` — applied before this listener runs — is what
removes the opposite tool from what the model is offered. `reconcileAssembly()`
consequently drops the guidance section and leaves `tools` **absent**, keeping
the host's own object authoritative. When a host *does* supply `tools` (0.1.7
and earlier) the previous correction still runs, so that line keeps working.

DSH 0.3 exposes `get`/`getAll`/`restrict`; the old `view`, `definitions`,
`schemas`, and `modeFor` members are not required. Native roots list their
scoped entries, while a PTC root lists only the `run_code` program entry. The
selector must never treat that entry as a shell or fabricate `assembly.tools`.
##### What the plugin adapts to

`activeKind` is the shell the host **composed**, not the shell the configuration
**predicted**. They agree on a healthy install and diverge when this plugin's
bundle patch never loaded — a profile dependency absent from
`dsh.profile.bundles` leaves both executor rows on the shipped platform rule.
`src/compat/executor-probe.ts` reads `ctx.shell` (the service is single-provider).
It prefers 0.3 `ShellExecutor.program.dialect` / `.executable`, then falls back
to the legacy `SandboxBashExecutor` / `SandboxPwshExecutor` / `PwshLocalExecutor`
identity and `pwshPath`. `apply()` warns once when prediction and composition
disagree.

Because the executor rows activate after this plugin, `ctx.shell` is observed
through `ctx.inject(['shell'], …)`. The first observation upgrades the boot
facts once; the Settings endpoint resolves the snapshot lazily from those facts,
and each new agent resolves the active kind when it is created. A value captured
during the first `apply()` would otherwise keep the wrong prediction forever.

The adaptation then guards itself: when the target dialect contradicts the
composed executor it returns `noop-mismatch` and touches nothing. **An adapter
may improve a composition; it may never take a working capability away.** A
wrong target that mounts one dialect and restricts the other removes the only
tool that runs, which is how `tool-pwsh … waiting for shell` becomes
`agent-preset/invalid` and a session that cannot be created.

##### Why the executor rows are complementary

`ctx.shell` admits one implementation per context, so `bash-sandbox` and
`pwsh-sandbox` are mutually exclusive. Each `!!js` expression is evaluated
independently, so before 0.2.4 they were complementary only while two separate
`bash.exe` probes agreed. The decision is now memoized on
`globalThis[Symbol.for('dsh.shellSelector.decision')]`: the first evaluation
probes, every other row reuses. The complement is structural, not coincidental,
and a boot costs one probe instead of three.

Because a preset registers its own `system-prompt/assemble` hook on the standing
scope before any agent scope exists, this agent-scope barrier always runs nested
**inside** it. The corrected prompt is therefore what the preset's
`await next()` observes, which is what fixes the router at the source.

In PTC / Code Mode the public `getAll(scope)` surface carries only the
`run_code` program entry; shell/tool bindings are rendered privately by the PTC
executor and have no public query API. The selector therefore treats PTC shell
bindings as opaque, returns `noop-no-capability` (without mounting,
restricting, or shadowing), does not infer capability from `run_code`, and does
not mutate provider-owned schemas. Dialect enforcement is available only when a
Native root exposes named `bash` / `pwsh` entries.

### 3. Configuration row

DSH 0.3 does not let a plugin register a settings namespace; it
projects each plugin entry's Config into the settings surface instead. Shell
Selector therefore declares `Config` in `src/settings.ts`, and its
configuration lives on the `shell-selector` profile row — the same row the
boot expressions read. Both fields are marked `.volatile()`: that is what
puts the row on the Settings page, and the only path a write may address.

The schema accepts `mode` (`default|fallback|explicit`) and `shell`
(`bash|pwsh|powershell`), drops `undefined` values, and `normalizeConfig()`
strips `shell` unless mode is `explicit`. Writes go through the settings
service's CAS (`ctx.settings.replace('shell-selector', section,
expectedRevision)`), surfacing `SettingsConflictError` as HTTP 409 for the
Settings page. The service reconciles the row afterwards, which re-enters
`apply()`.

A volatile field resolves to a **reference**, never to its value: the Loader
hands `apply()` the cosmokit handle, `~standard.validate()` returns the same
handle, and the settings service unwraps it again when it projects the live
config into a form. Reading a handle as a value silently loses the
configuration (`mode` degrades to `default`, `shell` is dropped), and handing
one to a write is refused as `Config $.mode.get contains a function`. Both
readers in `src/settings.ts` therefore go through `readField()`, which returns
the field's value for a handle (recognized by cosmokit's global
`cosmokit.volatile.write` slot, so it survives the host/plugin module split) and
passes a plain value through unchanged.

`apply(ctx, config)` reads the Loader-resolved row through that projection, and
the boot facts it derives (decision, active shell, UI snapshot) are frozen on
the first apply of the process. DSH 0.3 volatile-only writes mutate the
Loader-owned references without re-entering `apply()`, so the Web getter reads
`configFromEntry(rawConfig)` on every request while `configuredAtBoot` remains
the immutable boot fact.

## Git Bash on Windows

The official Bash executor (`bash-sandbox`/`bash-local`) spawns `bash` and has
no configurable executable path. To truly use Git Bash when it is not on
`PATH`, the host plugin:

1. Detects Bash with `src/detector.ts`:
   - `bash.exe` on `PATH`;
   - Git Bash derived from `git.exe` on `PATH`;
   - `%ProgramFiles%\Git`, `%ProgramFiles(x86)%\Git`,
     `%LOCALAPPDATA%\Programs\Git`;
   - every candidate is validated with `bash --version` and
     `bash -c 'printf "$BASH_VERSION"'`; `System32\bash.exe` (WSL) is
     rejected.
2. When `platform === 'win32'` and the active shell is Bash, prepends the
   resolved Git Bash bin directory to the **process-local** `PATH` in `apply()`.
   This is the only supported way to make the official Bash executor reach a
   Git Bash installation that was never added to PATH. It never writes the
   registry or the user environment.

The boot expressions use the same candidate discovery/probe logic so the
composition and the host detector agree.

## The Web surface

The Settings page needs more than a form — the immutable boot snapshot, the
live detection sweep and the restart verdict — so the browser talks to two
same-origin exact routes
(`/_dsh/shell-selector/state`, `/_dsh/shell-selector/action`) registered with
`ctx.webServer.register({kind:'exact', …})` inside
`ctx.inject(['webServer'], …)` (the fiber and its effects live in the
plugin's dispose tree). GET/HEAD state + POST actions only; JSON responses
carry `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and a
restrictive CSP; request bodies are capped.

The client is a normal DSH Web plugin: `dsh.client.inject` lists the runtime
dependencies, and the bundle's `meta().stylesheets` exposes
`src/client/styles.css` to the renderer. With style isolation enabled the
renderer wraps that CSS in `@scope([data-plugin="dsh-shell-selector"])`; the
plugin no longer injects a global `<style>`. `apply(ctx)` registers the
`shell-selector` locale dictionary and the `settings.section` slot:

```ts
ctx.slots.inject('settings.section', () => ctx.slots.register({
  name: 'settings.section',
  id: 'shell-selector',
  order: 20,               // general 0 < models 10 < plugins 15
  label: () => t('nav'),
  inject: () => ({ controller, t }),
}, ShellSelectorPage))
```

The page uses `useSyncExternalStore` over a small controller (external store)
that fetches the state endpoint, pushes saves with `expectedRevision`, and
keeps the draft independent of the live snapshot. The select controls are a
thin wrapper (`DshSelect.tsx`) around the official `Menu`/`Button` primitives —
no native `<select>`/`<option>` is used. Sections: mode select (Windows:
default/fallback/explicit; POSIX: default/explicit-bash), shell select for
explicit mode, the fixed restart hint and capability hint under the selector,
the currently-active / after-restart status blocks, warnings, detected
interpreters, and Re-detect + Save actions. Client is bundled by
`scripts/build-client.mjs` into the `window.__ModuleLoader__.load({id,
factory(require), meta()})` format with a private module table; package imports
stay on the runtime `require`, and CSS is owned by the renderer.

Menu content is portalled directly to `document.body`, outside the plugin's
scoped subtree. Its plugin-owned row layout, typography, and truncation are
therefore inline styles on the rendered row; only trigger and settings-page
chrome depend on scoped CSS.

## Detection

`detector.ts` probes the same things the boot expressions do, parameterized
by platform and environment so tests can fabricate machines:

- Bash: `bash.exe` on PATH → Git Bash derived from `git.exe` on PATH →
  `%ProgramFiles%\Git` → `%ProgramFiles(x86)%\Git` →
  `%LOCALAPPDATA%\Programs\Git`; on POSIX `bash` in PATH plus
  `/bin /usr/bin /usr/local/bin`. The WSL launcher is rejected.
- Every Bash candidate is validated with real `spawnSync` probes
  (`--version` and `$BASH_VERSION`).
- PowerShell 7: DSH's own `candidatePwshPaths` (`%ProgramFiles%\PowerShell\7`
  → PATH) so the detector agrees with `resolvePwshPath`.
- Windows PowerShell: `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`.

The state endpoint serves a sync availability snapshot immediately, then
upgrades versions in the background (`DetectionCache.refresh`). **Re-detect
only re-scans — it never touches the runtime stack.**

## Testing

- `resolver.test.ts` / `fallback.test.ts` / `restart-required.test.ts` — the
  decision logic and the semantic restart computation.
- `agent-shell.test.ts` — the full preset × selector state table (cases A-G),
  ADD-BEFORE-REMOVE ordering, the never-empty-catalog invariant, transactional
  rollback, two-agent isolation, and no-preset-name coupling.
- `router-bootstrap.test.ts` — reproduces the Agent Router's platform-shell
  selection and pins that a shell-capable agent always keeps one, that a failed
  adaptation does not degrade into "no platform shell", and that a no-shell
  preset is not escalated to satisfy a router.
- `agent-prompt.test.ts` — tool/prompt alignment in both directions, shadowing
  by identity rather than prose rewriting, and the Code Mode wire surface.
- `agent-install.test.ts` — the lifecycle wiring: the barrier is registered on
  the agent scope, completes the adaptation before the assembly a request is
  built from, raises rather than swallows failures, and adapts once per agent.
- `detector.test.ts` — fabricated PATH/ProgramFiles/SystemRoot trees, Git Bash
  discovery, WSL rejection, probe failure, and de-duplication.
- `settings.test.ts` — schemastery v3 validation semantics.
- `expressions.test.ts` — evaluates the **exact** rendered expressions with
  the loader's `new Function` machinery against a fabricated `$DSH_HOME` and
  asserts byte-for-byte agreement with the resolver mirror across the full
  configuration × availability matrix.
- `client/DshSelect.test.tsx` / `client/ShellSelectorPage.test.tsx` — DSH
  native Select behavior and Settings page layout in jsdom against the real 0.3
  primitives source and React 19.
- `client/client-bundle.test.ts` — the emitted module registration exposes
  renderer-owned stylesheet metadata.
- `dsh-0.3.0-contract.test.ts` — scoped registry, PTC exclusion, transaction
  ordering/rollback, and provider-owned prompt assembly.
- `scripts/lint.mjs` — verifies the committed `cordis.patch.yml` equals a
  fresh render, and that the host code never evals/spawns user input or
  replaces `ctx.shell`.

## File map

```
src/index.ts            host apply(): config, boot facts, PATH prepend, agent adaptation, endpoint
src/settings.ts         Config schema, entry id, validation, normalization
src/resolver.ts         decision mirror (pure, platform-parameterized)
src/boot/expressions.ts single source of the boot expressions
src/boot/*.template     patch template (placeholders)
src/detector.ts         availability + version probing (Git Bash aware)
src/runtime-snapshot.ts immutable active-shell snapshot
src/agent-shell.ts      the adaptation algorithm (capability→ensure→verify→hide→shadow→verify)
src/agent/install.ts    lifecycle wiring + the prompt-assembly barrier
src/compat/rc6-agent.ts the seam that speaks to DSH tool/prompt/agent internals
src/compat/settings-surface.ts the ONLY module that speaks to the ctx.settings surface
src/compat/executor-probe.ts the seam that reads ShellExecutor metadata/fallback identity
src/web.ts              state/action endpoints, detection cache
src/types.ts            shared host types
src/client/*            Web plugin: locale, controller, DshSelect, page, entry
cordis.patch.yml        shipped bundle patch (rendered)
scripts/*               clean-build, renderer, client bundler + stylesheet metadata, lint
tests/*                 unit + boot-expression + agent + client contract suites
tests/helpers/*         the DSH-faithful fake agent host
```
