# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or superpowers:subagent-driven-development) to implement this plan task-by-task after approval. Track every completed step in this document.

**Goal:** Make `dsh-shell-selector` 0.2.5 acceptable to DSH 0.3.0-rc.2's plugin compatibility gate while retaining support for DSH 0.3.0-rc.1, without changing runtime code.

**Architecture:** DSH owns the compatibility verdict in `@deepseek-ai/dsh-app-boot`; it reads the plugin's `package.json` (`engines.dsh` when present, otherwise every `@deepseek-ai/dsh-*` peer) and tests it against the running runtime version with `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`. The fix is a manifest range update plus release bookkeeping and verification of the packed artifact against the real rc.2 host.

**Tech Stack:** TypeScript, Node.js 24.22.3, pnpm 10.34.5, DSH 0.3.0-rc.2, Vitest, npm pack.

## Global Constraints

- Unless stated otherwise, all paths are relative to `dsh-shell-selector/`.
- Do not modify the DSH installation, user profiles, session data, or version exemptions.
- Do not change `src/**`, generated `lib/**`, `cordis.patch.yml`, `devDependencies`, or `pnpm-lock.yaml` for this fix.
- Do not add `engines.dsh` and do not rely on `dsh plugin allow-version` / `compatibility.json`.
- Update all nine `@deepseek-ai/dsh-*` peers together, including optional `@deepseek-ai/dsh-host-webserver`.
- Keep DSH `0.3.0-rc.1` accepted while adding `0.3.0-rc.2`; do not claim stable DSH 0.3 support.
- Use Node 24.22.3 and pnpm 10.34.5 for verification. Use an isolated temporary `DSH_HOME` for host smoke tests.

## 1. Goal

### In scope

1. Widen the nine `@deepseek-ai/dsh-*` peer ranges so DSH `0.3.0-rc.2` and `0.3.0-rc.1` both pass the host compatibility verdict.
2. Bump the plugin version from `0.2.4` to `0.2.5` so a distinct compatible release can be installed and identified.
3. Update the English/Chinese README install pointer and compatibility statement, and record the fix in `CHANGELOG.md`.
4. Build and verify the `0.2.5` tarball against the packed manifest and real DSH `0.3.0-rc.2` host.

### Out of scope

- Any runtime logic change in the boot patch, shell resolver, detector, executor probe, agent adaptation, settings, Web endpoint, or client UI.
- Any dependency-tree upgrade of `devDependencies` or `pnpm-lock.yaml`.
- Any change to DSH host code, user profile files, or version-exemption files.
- Claiming stable DSH 0.3 support before a stable runtime is tested.

### Success criteria

- The actual host evaluator returns compatible (`undefined`) for the `package.json` and packed tarball manifest when `runtimeVersion` is `0.3.0-rc.2`.
- The host evaluator still returns compatible for `0.3.0-rc.1`, while stable `0.3.0` remains outside the declared range.
- DSH `0.3.0-rc.2` installs `dsh-shell-selector-0.2.5.tgz` without `incompatible-version`, does not disable the plugin row or skip the bundle at boot preflight, and boots with the normal shell-selection behavior.
- Existing tests, typecheck, lint, build, frozen-lockfile install, generated-artifact checks, and `npm pack` pass.

## 2. Current Understanding

### Host compatibility gate

- The compatibility verdict lives in DSH, not in this plugin.
- `@deepseek-ai/dsh-app-boot/src/plugin-compatibility.ts` defines `unmetRequirements()` and `evaluatePluginCompatibility()`.
- The runtime version comes from `@deepseek-ai/dsh-app-boot/package.json` (`getDshRuntimeVersion()`); the installed DSH on this machine is `0.3.0-rc.2`.
- When `engines.dsh` exists, `unmetRequirements()` checks only that range and ignores `peerDependencies`. Otherwise it checks every peer named `@deepseek-ai/dsh` or `@deepseek-ai/dsh-*` with `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`. Optional peers are not exempted from the check.
- Two host flows consume the verdict:
  - DSH plugin manager installation/update/version discovery (`dsh-plugin-manager`), which rejects incompatible installs with `incompatible-version`.
  - Profile/preset composition preflight (`dsh-app-boot` `prepareProfileEntries` / `prepareProfilePatches`), which denies incompatible rows and skips incompatible bundle layers at startup or recomposition.

### Current plugin manifest

- `package.json` declares `"version": "0.2.4"`.
- It has no `engines.dsh`.
- Nine `@deepseek-ai/dsh-*` `peerDependencies` are declared at lines 64–72, all pinned to the exact string `"0.3.0-rc.1"`:
  - `@deepseek-ai/dsh-client-locale`
  - `@deepseek-ai/dsh-client-ui-primitives`
  - `@deepseek-ai/dsh-client-ui-settings`
  - `@deepseek-ai/dsh-home-paths`
  - `@deepseek-ai/dsh-host-webserver` (optional via `peerDependenciesMeta`)
  - `@deepseek-ai/dsh-pwsh-local`
  - `@deepseek-ai/dsh-settings`
  - `@deepseek-ai/dsh-tool-bash`
  - `@deepseek-ai/dsh-tool-pwsh`
- Running the host evaluator logic against this manifest with runtime `0.3.0-rc.2` returns exactly those nine unmet requirements, matching the reported error. Runtime `0.3.0-rc.1` returns compatible.

### Plugin data flow and call chain

```text
plugin package.json (peers)
        ↓
DSH compatibility verdict (install + boot preflight)
        ↓
Loader mounts shell-selector row + cordis.patch.yml
        ↓
boot expressions choose exactly one of bash-sandbox / pwsh-sandbox
        ↓
ctx.shell (SandboxBashExecutor / SandboxPwshExecutor)
        ↓
src/index.ts captures boot facts and observes composed shell
        ↓
Agent adaptation: tools.get/getAll/restrict + system-prompt/assemble
        ↓
Settings Web endpoint (/_dsh/shell-selector/...) + client Settings tab
```

- The plugin does not read the DSH runtime version anywhere in `src/**`.
- `src/index.ts` reads its own `package.json` version only in `readPluginVersion()` for the Web state `pluginVersion`.
- Changing `package.json` peers/version changes the host gate and reported plugin version without touching runtime code.

### Runtime compatibility assessment for rc.2

- Compared the rc.1 package tree in this repository with the installed DSH `0.3.0-rc.2` packages used by the plugin.
- The public surfaces consumed by the plugin are unchanged in rc.2:
  - `@deepseek-ai/dsh-tools`: `get()`, `getAll()`, `restrict({ deny })` behavior unchanged.
  - `@deepseek-ai/dsh-system-prompt`: `SECTION_ORDERS` (`TOOL_BASH: 1000`, `TOOL_PWSH: 1010`), `getSectionOrder()`, and assembly shape `{ sections, contexts, variables }` unchanged.
  - `@deepseek-ai/dsh-agent`: `agent.ctx`, `agent.id`, and awaited `agent/created` unchanged.
  - `@deepseek-ai/dsh-settings`: `describe()`, `replace()`, revision, and `writable` unchanged.
  - `@deepseek-ai/dsh-host-webserver`: exact route registration unchanged.
  - `@deepseek-ai/dsh-pwsh-local`: `candidatePwshPaths`, `pwshPath`, and `program` getter unchanged.
  - `@deepseek-ai/dsh-tool-bash` / `dsh-tool-pwsh`: plugin exports, tool names, guidance section names, and injection list unchanged.
  - `@deepseek-ai/dsh-bash-sandbox` / `dsh-pwsh-sandbox`: class names and inherited `program` metadata unchanged.
  - Client packages (`dsh-client-locale`, `dsh-client-ui-primitives`, `dsh-client-ui-settings`): public exports, slot contract, Button/Menu source, and `dsh.client` manifest fields unchanged; exports compiled differences are CSS module hashes only.
- Host Node/React/Cordis/Schemastery versions remain aligned: Node 24.22.3, React 19.3.1, Cordis 4.2.0, Schemastery 3.20.0.

### Confirmed impact scope

- Directly modified: `package.json`, `README.md`, `README.zh.md`, `CHANGELOG.md`, plus generated tarball `dsh-shell-selector-0.2.5.tgz`.
- Not modified: `src/**`, `lib/**`, `cordis.patch.yml`, tests, `devDependencies`, `pnpm-lock.yaml`.
- Existing reusable checks:
  - `../probe/dsh022-compat-check.mjs` reproduces the host compatibility verdict for any supplied DSH runtime version.
  - `@deepseek-ai/dsh-app-boot`'s exported `evaluatePluginCompatibility()` is the real host evaluator.
  - `npm pack` / `prepack` already builds all committed artifacts.

## 3. Implementation Steps

### Step 1

#### Target

- File: `package.json`
- Fields:
  - `version` (line 3)
  - Nine `@deepseek-ai/dsh-*` entries under `peerDependencies` (lines 64–72)

#### Current Behavior

- `version` is `0.2.4`.
- All nine DSH peer requirements are exact `"0.3.0-rc.1"`.
- DSH `0.3.0-rc.2` rejects the manifest with nine unmet requirements.

#### Change

Update `version` to `0.2.5` and change all nine DSH peers to `"0.3.0-rc.1 || 0.3.0-rc.2"`:

```json
"version": "0.2.5",
```

```json
  "peerDependencies": {
    "@deepseek-ai/cordis": "~4.2.0",
    "@deepseek-ai/dsh-client-locale": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-client-ui-primitives": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-client-ui-settings": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-home-paths": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-host-webserver": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-pwsh-local": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-settings": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-tool-bash": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/dsh-tool-pwsh": "0.3.0-rc.1 || 0.3.0-rc.2",
    "@deepseek-ai/schemastery": "~3.20.0",
    "react": "^19.3.1"
  },
```

Leave every other field unchanged, including `devDependencies`, `peerDependenciesMeta`, `engines`, `dsh`, and all non-DSH peer ranges.

#### Reason

- The host compatibility verdict reads only `engines.dsh` or DSH peers; no runtime source change can affect the refusal.
- The range retains the verified `0.3.0-rc.1`, admits the currently installed `0.3.0-rc.2`, and avoids claiming stable DSH 0.3.
- All nine peers must move together because the host reports and blocks on every unmet DSH peer, including the optional Web server peer.

#### Risk

- Leaving one peer at exact `0.3.0-rc.1` keeps the plugin incompatible.
- Expanding to `^0.3.0-rc.1` would also admit stable `0.3.0` and future 0.3.x versions, contradicting the current “stable 0.3 not claimed” policy.
- Adding `engines.dsh` would override peer inspection and create a duplicate compatibility declaration; do not do it.

#### Verification

From `dsh-shell-selector/`:

```powershell
node ../probe/dsh022-compat-check.mjs 0.3.0-rc.1 0.3.0-rc.2
```

Expected: both lines report `compatible`, with `dsh-shell-selector@0.2.5`.

Run the real host evaluator logic from the dependency tree:

```powershell
node --input-type=module -e "import { readFileSync } from 'node:fs'; import { evaluatePluginCompatibility } from './node_modules/.pnpm/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js'; const m=JSON.parse(readFileSync('./package.json','utf8')); console.log(evaluatePluginCompatibility(m, {}, '0.3.0-rc.2'));"
```

Expected: `undefined` (compatible). Also run with `0.3.0-rc.1` and expect `undefined`; run with `0.3.0` and expect nine unmet requirements.

Inspect the diff:

```powershell
git diff -- package.json
```

Expected: only the `version` line and the nine DSH peer strings changed.

### Step 2

#### Target

- Files:
  - `README.md` (install row line 11; compatibility callout lines 14–16)
  - `README.zh.md` (install row line 11; compatibility callout lines 14–16)
  - `CHANGELOG.md` (top of file, above `## [0.2.4] — unreleased`)

#### Current Behavior

- Both READMEs point to `dsh-shell-selector-0.2.4.tgz` and state compatibility only with DSH `0.3.0-rc.1`.
- The changelog has no `0.2.5` entry.

#### Change

1. In `README.md`, change the install row tarball name to `dsh-shell-selector-0.2.5.tgz` and replace the compatibility callout with:

```markdown
> **Compatibility:** verified against **DSH 0.3.0-rc.2**, with
> **0.3.0-rc.1** still accepted, on Node.js `^24.22.3 || >=26.13.1`,
> Cordis 4.2, and the host's React 19.3 client line. Stable DSH 0.3 is not
> claimed until a stable runtime is tested.
```

2. In `README.zh.md`, change the install row tarball name to `dsh-shell-selector-0.2.5.tgz` and replace the compatibility callout with:

```markdown
> **兼容性：** 已验证 **DSH 0.3.0-rc.2**，同时继续接受 **0.3.0-rc.1**；
> 要求 Node.js `^24.22.3 || >=26.13.1`、Cordis 4.2，以及宿主提供的
> React 19.3 client 线。在稳定版 DSH 0.3 完成测试前，不宣称支持 stable 0.3。
```

3. At the top of `CHANGELOG.md`, add:

```markdown
## [0.2.5] — unreleased

### DSH 0.3.0-rc.2 compatibility

- **DSH 0.3.0-rc.2 accepts the bundle again.** The nine `@deepseek-ai/dsh-*`
  peers declared exact `0.3.0-rc.1`, so the host compatibility verdict
  (`semver.satisfies(runtimeVersion, range, { includePrerelease: true })`)
  rejected `0.3.0-rc.2` at plugin-manager install/update and app-boot
  composition preflight. Every DSH peer now declares
  `0.3.0-rc.1 || 0.3.0-rc.2`, retaining the verified rc.1 runtime and
  admitting the current rc.2 runtime; stable 0.3 remains unclaimed.
- No `src/`, `lib/`, or `cordis.patch.yml` change was needed: the 0.3 public
  contracts this plugin uses (scoped tool registry `get`/`getAll`/`restrict`,
  system-prompt section order and waterfall assembly, executor `program`
  metadata, settings, Web server, official shell tool plugins, and client
  primitives/slots) are unchanged in `0.3.0-rc.2`.
```

#### Reason

- The README install pointer must match the new tarball produced by Step 3.
- The user-facing compatibility statement must match the new peer range and keep the stable-0.3 caveat accurate.
- The changelog records the root cause and states that no runtime code changed.

#### Risk

- Leaving any `0.2.4` tarball reference makes the install instructions point at the incompatible version.
- Wording must not claim stable DSH 0.3 support.

#### Verification

From `dsh-shell-selector/`:

```powershell
rg -n "0\.2\.4|0\.2\.5|0\.3\.0-rc\.1|0\.3\.0-rc\.2|stable 0\.3|stable DSH 0\.3" README.md README.zh.md CHANGELOG.md
git diff --check
```

Expected: install rows reference `0.2.5`; both compatibility blocks mention rc.2 and rc.1 and retain the stable-0.3 caveat; `git diff --check` exits 0.

### Step 3

#### Target

- Generated release artifact: `dsh-shell-selector-0.2.5.tgz` (gitignored)
- Verified tracked build outputs: `lib/**`, `cordis.patch.yml`

#### Current Behavior

- Only tarballs through `dsh-shell-selector-0.2.4.tgz` exist.
- `package.json` has `prepack: "npm run build"`, so packing runs the full clean build.

#### Change

From `dsh-shell-selector/`, produce the release tarball:

```powershell
npm pack
```

This must produce `dsh-shell-selector-0.2.5.tgz` and run the existing clean build (`clean-build.mjs`, host `tsc`, client `tsc`, `render-patch.mjs`, `build-client.mjs`). Do not manually edit any generated file.

Inspect the packed manifest and required files:

```powershell
tar -tzf dsh-shell-selector-0.2.5.tgz | Select-String 'package/(package\.json|lib/index\.js|lib/client\.js|cordis\.patch\.yml)$'
tar -xOzf dsh-shell-selector-0.2.5.tgz package/package.json
```

Expected: all four files are listed; the packed manifest reports `"version": "0.2.5"` and all nine DSH peers are `"0.3.0-rc.1 || 0.3.0-rc.2"`.

Verify the packed manifest with the host evaluator:

```powershell
$packed = Join-Path $env:TEMP 'dsh-shell-selector-0.2.5-package.json'
tar -xOzf dsh-shell-selector-0.2.5.tgz package/package.json | Set-Content -Encoding utf8 $packed
node --input-type=module -e "import { readFileSync } from 'node:fs'; import { evaluatePluginCompatibility } from './node_modules/.pnpm/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js'; const m=JSON.parse(readFileSync(process.argv[1],'utf8')); console.log(evaluatePluginCompatibility(m, {}, '0.3.0-rc.2'));" $packed
```

Expected: `undefined`.

#### Reason

- DSH installs from the packed tarball or Git checkout and reads the manifest inside the installed package.
- Building through `npm pack` verifies that committed `lib/**` and `cordis.patch.yml` still match what `src/` produces, even though no source changed.
- The packed artifact is the installable deliverable for DSH 0.3.0-rc.2.

#### Risk

- `prepack` runs a clean build; if it produces a tracked diff in `lib/**` or `cordis.patch.yml`, stop and investigate rather than committing generated drift.
- The tarball is gitignored, so it is a release artifact rather than a tracked source change.
- The temporary extracted manifest must be written outside the repository (`$env:TEMP`), not into the worktree.

#### Verification

```powershell
git diff --exit-code -- lib cordis.patch.yml
npm pack --dry-run
```

Expected: `git diff --exit-code` exits 0; `npm pack --dry-run` succeeds and lists `package.json`, `lib/index.js`, `lib/client.js`, `cordis.patch.yml`, README files, and source files. No files outside the Changed Files Tracking table are modified.

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/plans/2026-12-16-dsh-030-rc2-compatibility-implementation-plan.md` | Add | Created and finalized this execution plan with actual changed files and verification results |
| `package.json` | Modify | Bumped version `0.2.4` → `0.2.5`; widened all nine `@deepseek-ai/dsh-*` peer ranges from `0.3.0-rc.1` to `0.3.0-rc.1 \|\| 0.3.0-rc.2` |
| `README.md` | Modify | Updated install tarball to `0.2.5`; compatibility callout now records verified DSH `0.3.0-rc.2` and retained `0.3.0-rc.1` |
| `README.zh.md` | Modify | Updated Chinese install tarball and compatibility callout to match the new release |
| `CHANGELOG.md` | Modify | Added `0.2.5` entry documenting the DSH `0.3.0-rc.2` compatibility fix and the absence of runtime code changes |
| `dsh-shell-selector-0.2.5.tgz` | Add | Generated release artifact via `npm pack`; packed manifest verified compatible with DSH `0.3.0-rc.2` and `0.3.0-rc.1` (gitignored) |

## 5. Verification Checklist

### Main flow

- [x] `node ../probe/dsh022-compat-check.mjs 0.3.0-rc.1 0.3.0-rc.2` reports compatible for both runtime versions with plugin version `0.2.5` (passed).
- [x] The actual host evaluator returns `undefined` for `package.json` at runtime `0.3.0-rc.2` and still `undefined` at `0.3.0-rc.1` (verified).
- [x] The packed tarball manifest also returns `undefined` from the host evaluator at runtime `0.3.0-rc.2` (verified).
- [x] An isolated DSH `0.3.0-rc.2` profile installs `dsh-shell-selector-0.2.5.tgz` without `incompatible-version` and does not record a version exemption (verified; install exit 0, no `compatibility.json`).
- [x] DSH `0.3.0-rc.2` profile composition does not disable the `shell-selector` row or skip the bundle (verified via `--dump-config`; no compatibility warnings).
- [x] Booting the isolated rc.2 Web profile succeeds; `/_dsh/shell-selector/state` reports `pluginVersion: "0.2.5"` (verified HTTP 200).

### Related flows

- [x] Shell selection still composes exactly one executor (`bash-sandbox` or `pwsh-sandbox`) and `ctx.shell` matches the active snapshot (verified in isolated rc.2 profile: initial active `pwsh`; saving explicit `bash` produced `restartRequired: true`; after restart active was `bash` with Git Bash executable and `restartRequired: false`).
- [x] Agent adaptation regression tests pass under the unchanged 0.3 contract: no-shell preset receives no capability; shell-capable preset sees the target tool and hides the opposite tool and prompt section. No live model/agent session was started.
- [x] Settings save, restart-required calculation, and state GET behavior are intact (verified in isolated rc.2 profile; remaining settings paths covered by the test suite).
- [x] The rc.2 Web Settings tab renders with locale, Menu, portal, and layout behavior intact (verified via Playwright: `Shell 解析器` tab, Chinese locale, 3-item Menu portalled to `BODY`, inline `grid`/`296px` row styles, zero console errors; keyboard navigation covered by existing tests).
- [x] `0.3.0-rc.1` remains compatible under the new peer range (verified).

### Edge cases

- [x] All nine DSH peers are updated, including optional `@deepseek-ai/dsh-host-webserver`; no requirement is reported as unmet (verified).
- [x] Stable DSH `0.3.0` remains rejected by the chosen peer range (verified: 9 unmet requirements, not claimed as supported).
- [x] Packed manifest is verified, not only the working tree; Git installs the same committed `package.json`.
- [x] No `engines.dsh` field is added and no `compatibility.json` exemption is used (verified).
- [x] User DSH profile/session data and DSH installation files are untouched (isolated temporary `DSH_HOME` used and removed).

### Test

- [x] `pnpm test` under Node 24.22.3 and pnpm 10.34.5: 18 test files, 237 tests passed.

### Build

- [x] `pnpm build` exited 0.
- [x] `git diff --exit-code -- lib cordis.patch.yml` exited 0.
- [x] `npm pack --dry-run` exited 0 with expected package contents.
- [x] Generated `dsh-shell-selector-0.2.5.tgz` (126,510 bytes) and verified its packed manifest.

### Lint

- [x] `pnpm lint` exited 0.

### Typecheck

- [x] `pnpm typecheck` exited 0.

### Environment and repository checks

- [x] `pnpm install --frozen-lockfile` exited 0; `pnpm-lock.yaml` remains unchanged.
- [x] Verified Node `v24.22.3` and pnpm `10.34.5`.
- [x] `git status` contains only the planned tracked changes plus the new plan document; the release tarball is gitignored.

## Execution Log

### Step 1 Completed

Modified:

- `package.json`

Changes:

- Bumped version from `0.2.4` to `0.2.5`.
- Widened all nine `@deepseek-ai/dsh-*` peer ranges to `0.3.0-rc.1 || 0.3.0-rc.2`.

Reason:

- DSH `0.3.0-rc.2` rejected the exact `0.3.0-rc.1` peer requirement at install and boot preflight.

Verification:

- Compatibility probe reported compatible for both `0.3.0-rc.1` and `0.3.0-rc.2`.
- Host evaluator returned `undefined` for rc.1/rc.2 and nine unmet requirements for stable `0.3.0`.

### Step 2 Completed

Modified:

- `README.md`
- `README.zh.md`
- `CHANGELOG.md`

Changes:

- Pointed install instructions at `dsh-shell-selector-0.2.5.tgz`.
- Updated compatibility callouts to verified `0.3.0-rc.2` with `0.3.0-rc.1` retained.
- Added the `0.2.5` compatibility changelog entry.

Reason:

- Release documentation must match the new manifest and installable artifact.

Verification:

- Documentation searches confirmed the new version/range references.
- `git diff --check` exited 0.

### Step 3 Completed

Added:

- `dsh-shell-selector-0.2.5.tgz` (gitignored)

Changes:

- Ran `npm pack` under Node `v24.22.3`, which rebuilt through `prepack` and produced the release tarball.

Reason:

- DSH installs from the tarball/Git package manifest, so the packed artifact must contain the new requirements.

Verification:

- Confirmed tarball contains `package/package.json`, `lib/index.js`, `lib/client.js`, and `cordis.patch.yml`.
- Packed manifest reported `0.2.5` and all nine new peer ranges; host evaluator returned `undefined` for rc.2.
- `git diff --exit-code -- lib cordis.patch.yml` exited 0.
