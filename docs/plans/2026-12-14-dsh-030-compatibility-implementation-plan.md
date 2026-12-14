# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` or `superpowers:subagent-driven-development` to implement this plan task-by-task after approval. Each implementation step must be tracked in this document.

**Goal:** Adapt `dsh-shell-selector` from its current DSH 0.2.x compatibility surface to the publicly verifiable DSH `0.3.0-rc.1` contract, while preserving the plugin's shell-selection, permission, restart, and rollback invariants.

**Architecture:** Keep the existing two-plane design. The boot patch continues to select exactly one host executor; the host plugin continues to snapshot the composed shell; the Agent layer continues to mount official shell tools only inside an Agent scope. Replace only the old 0.2 tool-registry readers with the 0.3 `get`/`getAll`/`restrict` surface, make settings reads live across volatile-only updates, and change client code only when an actual 0.3 isolated-client smoke test proves the current implementation is incompatible.

**Tech Stack:** TypeScript, Node.js, pnpm, Cordis, Schemastery, DSH `0.3.0-rc.1` packages, Vitest, React/React DOM, DSH client slots and UI primitives, generated Cordis YAML and DSH Web module output.

## Global Constraints

- The only publicly verifiable target at planning time is DSH `0.3.0-rc.1`; do not claim stable `0.3.0` support until a stable runtime is available and tested.
- The first compatibility gate is app-boot metadata: all DSH peer ranges must be accepted by the target runtime, otherwise the plugin row and bundle patch may be disabled before plugin code runs.
- Do not patch DSH, modify any DSH installation directory, or read or write user DSH profile/session data during repository tests.
- Use a tarball/profile-bundle installation for host validation; do not use `link:` because it can resolve the plugin's old runtime tree instead of the host runtime.
- Preserve: “Preset determines WHETHER. Selector determines WHICH.”
- Do not grant shell capability to a no-shell Agent preset, do not inspect preset names, and do not modify `agent-presets.default`.
- Preserve ADD-before-REMOVE, transactional rollback, no-op on no-shell capability, and no-op on a configured/composed-shell mismatch.
- Preserve the restart-bound product contract; never hot-swap `ctx.shell` in the running process.
- Use the official DSH shell tool plugins; do not implement or spawn shell processes inside this plugin.
- Do not manually edit generated `lib/**`, `lib/client.js`, or `cordis.patch.yml`; regenerate them from source after source changes.
- Do not expand into a DSH or DS-Bot repository migration. DS-Bot changes are external integration verification only unless separately approved.
- Keep the existing resolver policy, detector algorithm, runtime snapshot model, client controller race guard, wire schema, and product invariants unless a target-runtime test proves a contract change is required.
- Every implementation step must add or update a focused test before relying on the full suite.

---

## 1. Goal

### In scope

1. Make the package manifest acceptable to DSH `0.3.0-rc.1` and align the development/CI dependency tree with the same runtime.
2. Migrate the Agent tool compatibility seam from the old `view()` / `definitions()` / `schemas()` assumptions to the DSH 0.3 scoped registry contract.
3. Keep the existing Agent transaction algorithm, but make its visibility, restriction, prompt-section order, and prompt assembly behavior correct for Native and PTC roots.
4. Make the settings state route read live volatile configuration after DSH 0.3 `_commitVolatile()` updates without changing the frozen boot snapshot.
5. Verify executor metadata, boot patch loading, official tool plugin resolution, Web routes, slots, client isolation, and React version resolution against a real 0.3 host/client.
6. Update focused tests, documentation, and committed generated artifacts after source changes.

### Out of scope

- Changing shell selection policy, fallback order, detector heuristics, or the restart product contract.
- Replacing DSH executors or official shell tools.
- Modifying DSH source, installed DSH packages, or user profile data.
- Refactoring unrelated architecture or introducing a new global settings RPC.
- Treating `0.3.0-rc.1` results as proof of stable `0.3.0` compatibility.
- Editing the external DS-Bot repository; only run the documented cross-repository smoke matrix after the plugin is compatible.

### Success criteria

- DSH app-boot accepts the package manifest and does not disable or deny the plugin entry for the tested 0.3 runtime.
- The profile patch loads, selects exactly one executor, and the host reports the composed shell through `ctx.shell`/executor metadata.
- Native-root Agent tests prove no-shell no-op, target mounting, opposite restriction, prompt shadowing, rollback, and no empty shell catalog.
- PTC-root tests prove the plugin does not fabricate or rewrite `assembly.tools`; provider-owned tool declarations remain authoritative.
- A volatile-only settings write is reflected by the next state GET while the active boot snapshot remains unchanged.
- Client slot, locale, style-scope, document-portal, Menu, and React resolution tests pass in the actual 0.3 client runtime, or the plan records that no client source change was needed.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, generated-artifact checks, and `npm pack --dry-run` pass.

## 2. Current Understanding

### Package and compatibility gate

- `package.json` is version `0.2.4`; `main` is `lib/index.js`; the package publishes committed `lib/`, `src/`, and `cordis.patch.yml`.
- DSH peers currently accept only `^0.1.7-rc.1 || ^0.2.0-rc.1`.
- Cordis `^4.0.4` and Schemastery `^3.18.4` semantically allow the 0.3 versions, but the lockfile and devDependencies are still on the old DSH tree.
- The package has React 18 peer/types/devDependencies, while 0.3 client packages use a React 19.3.1 development line. App-boot does not use React for its DSH compatibility verdict, but two React copies can break hooks or slot rendering.
- There is no `probe/` directory in the current checkout. Historical `dsh022-*` probe names must not be treated as existing files or as 0.3 evidence.

### Host boot and runtime data flow

```text
profile row / legacy settings.yaml
        ↓
src/boot/expressions.ts + cordis.patch.yml
        ↓
exactly one bash-sandbox or pwsh-sandbox row
        ↓
ctx.shell becomes observable
        ↓
src/index.ts captures/fixes bootFacts and runtime snapshot
        ↓
agent/install.ts attaches Agent-scoped adaptation
        ↓
system-prompt/assemble barrier verifies the adapted shell surface
```

- `src/boot/patch.yml.template` is rendered into `cordis.patch.yml` by `scripts/render-patch.mjs`.
- DSH 0.3-rc.1 Loader/app-boot still exposes `ctx.baseUrl` and supports `insert`, id-targeted config, and `!!js`; the patch syntax is not a confirmed break.
- `src/index.ts` deliberately freezes boot facts and does not replace `ctx.shell` after startup.

### Agent/tool data flow

- `src/compat/rc6-agent.ts` currently treats `tools.view(scope)` as the source of visible, known, and restrictable tools.
- `src/agent-shell.ts` reads capability, mounts the official target plugin on `agent.ctx`, verifies it, calls `restrict({ deny: [opposite] })`, shadows the opposite prompt section, and verifies the final state.
- DSH 0.3 `ToolsService` exposes `register`, `include`, `get`, `getAll`, and `restrict`; `view`, `definitions`, and `schemas` are not the contract to use.
- `restrict()` still applies to the calling Agent scope. `deny` accepts arbitrary names; `allow` validates inherited names.
- Native roots expose scoped tool registrations through `getAll(scope)`. PTC roots expose a program entry through `getAll()` and keep shell bindings/provider schema generation separate.
- DSH 0.3 `SystemPrompt` receives `{ sections, contexts, variables }` in the waterfall and attaches tools after the waterfall. The plugin must only reconcile prompt sections in that path.
- `agent.ctx` remains publicly available in the 0.3-rc.1 Agent runtime type; it is not currently a confirmed break.

### Settings/Web data flow

- `src/settings.ts` marks `mode` and `shell` volatile and reads volatile references through `Symbol.for('cosmokit.volatile.write')` and `get()`.
- `src/index.ts` currently copies `configFromEntry(rawConfig)` into a `configured` closure and exposes that value through the Web backend.
- DSH 0.3 Loader commits an all-volatile update in place through `_commitVolatile()` and does not rerun plugin `apply()`.
- Therefore a later GET can return stale configured settings even though the POST response uses the just-written normalized value.
- The boot snapshot must remain frozen; only the live configured-settings getter needs to change.

### Client data flow

- `src/client/index.tsx` injects `slots` and `locale`, registers `settings.section`, and manually appends a `<style>` element to `document.head`.
- `src/client/DshSelect.tsx` portals the Menu and uses global `document.querySelectorAll` to find marked menu rows.
- DSH 0.3 client modules support package `config` and `isolation` metadata, scoped styles, and renderer-provided `createDocumentPortal(doc)`.
- The existing `settings.section`/`settings.general.item` slot family remains available, but style scope, portal ownership, React 19 resolution, and update events must be tested before changing client code.

## 3. Implementation Steps

### Step 1: Establish the 0.3 target, dependency gate, and host validation harness

#### Target

- Files: `package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`.
- Verification boundary: the real DSH 0.3 app-boot/profile harness, installed from a tarball/profile bundle.

#### Current Behavior

- The manifest is rejected by DSH 0.3 app-boot because every DSH peer range stops below `0.3.0-rc.1`.
- DevDependencies and the lockfile resolve the old DSH 0.1.7 tree and `dsh-client-ui-primitives@0.1.0-rc.6`.
- CI tests Node 22 only.

#### Change

1. Update every DSH peer and devDependency required by the plugin to the exact tested 0.3 line (`0.3.0-rc.1` until stable 0.3 is available).
2. Decide the React policy from the actual 0.3 host: if the host supplies React 19, update `react`, `react-dom`, `@types/react`, and `@types/react-dom` together; do not leave a two-major development tree.
3. Decide and document the Node floor from the actual DSH 0.3 runtime metadata; do not claim that the current `>=24.0.0` range covers a host that requires `24.22.3`.
4. Regenerate `pnpm-lock.yaml` and ensure the official dynamic imports resolve to the host copy in the tarball/profile installation.
5. Add the 0.3 runtime to CI or the repository's documented host smoke job without removing the existing platform matrix until the compatibility policy is intentional.
6. Run the target host's exported compatibility evaluator against the built package manifest and record that the row is accepted rather than disabled/denied.

#### Reason

Runtime code cannot execute until app-boot accepts the manifest. This is the first hard blocker and also prevents false conclusions caused by a mixed dependency tree.

#### Risk

- React 18/19 resolution may require coordinated peer and build changes.
- Raising the Node floor can affect existing consumers and CI.
- A stable 0.3 release may differ from the RC; if so, stop and revise this plan before changing ABI code.

#### Verification

- Target-host compatibility evaluator reports compatible for the tested runtime.
- `pnpm install --frozen-lockfile` succeeds in the target Node/pnpm environment.
- `pnpm why react react-dom` shows one intended React major in the client build.
- Official `@deepseek-ai/dsh-tool-bash` and `@deepseek-ai/dsh-tool-pwsh` imports resolve from the host runtime, not a plugin-local old tree.
- No DSH profile or user data is read or changed by the repository test setup.

### Step 2: Migrate the tool-registry compatibility adapter to DSH 0.3

#### Target

- Modify: `src/compat/rc6-agent.ts`.
- Test: `tests/dsh-0.2.2-contract.test.ts` and a new `tests/dsh-0.3.0-contract.test.ts`.
- Test helper: `tests/helpers/fake-agent-host.ts`.

#### Current Behavior

- `toolsOf()` rejects a 0.3 registry because it requires `view()` and `restrict()`.
- `isToolVisible`, `visibleToolNames`, and `modelFacingTools` read removed `view`, `definitions`, and `schemas` members.
- The fake host only models the old view map and old restrictable-name precheck.

#### Change

1. Define a narrow 0.3 structural service surface containing `get(name, scope?)`, `getAll(scope?)`, and `restrict(filter)`, while retaining a separate legacy fallback only where the existing 0.2 baseline requires it.
2. Make `toolsOf(ctx)` accept the 0.3 service when those public methods are present; do not require `view()`.
3. Implement named shell visibility with `get('bash', scope)` / `get('pwsh', scope)` where the selected root supports named entries. Catch the documented registry-unavailable/composition errors and fail closed.
4. Implement Native-root catalog reads with `getAll(scope)` and map only the fields needed for test diagnostics. Never treat a PTC `run_code` program entry as evidence that a shell tool is visible.
5. Remove the 0.3 dependency on `modelFacingTools`, `definitions`, and `schemas`. Tool schemas remain provider-owned; the selector must not fabricate an `assembly.tools` list.
6. Keep `restrict({ deny: [...] })` as the 0.3 hide operation. Retain the old `restrictableNames` precheck only behind the legacy adapter path.
7. Update the fake host to model both Native and PTC roots, `get`, `getAll`, arbitrary deny names, own/inherited registrations, include conflicts, asynchronous plugin activation, and disposal.

#### Reason

This is the confirmed runtime ABI break. The existing adapter currently becomes unavailable on 0.3 even though the official tools and restriction operation still exist.

#### Risk

- Native and PTC roots intentionally expose different catalogs.
- A mistaken `getAll()` interpretation could hide a working shell or accept only `run_code` as a shell.
- Removing the old branch too aggressively could regress the currently supported 0.2 baseline.

#### Verification

Add tests for:

- 0.3 Native `get()`/`getAll()` visibility.
- PTC `getAll()` returning only its program entry and no fabricated shell schema.
- `restrict({ deny: ['unknown-name'] })` being accepted by 0.3.
- Own registrations remaining visible while inherited tools are denied.
- Registry-unavailable and composition errors producing a safe failure.
- Existing 0.2.2 no-`tools` assembly tests remaining green.

### Step 3: Preserve the Agent transaction and update prompt reconciliation

#### Target

- Modify: `src/agent-shell.ts`, `src/agent/install.ts` only where the 0.3 contract tests require it.
- Tests: `tests/agent-shell.test.ts`, `tests/agent-install.test.ts`, `tests/agent-prompt.test.ts`, `tests/dsh-0.3.0-contract.test.ts`.

#### Current Behavior

- The transaction mounts the target, verifies it, restricts the opposite, shadows the opposite prompt, and verifies the final catalog.
- `hideOppositeShellTool()` requires the old `restrictableNames` view.
- `reconcileAssembly()` still has an old conditional branch that rewrites `assembly.tools` when that property happens to exist.
- Prompt order uses `getSectionOrder()` with fallback `105`.
- Agent lifecycle wiring starts adaptation from `agent/created` and awaits it at `system-prompt/assemble`.

#### Change

1. Keep the transaction order and rollback behavior unchanged at the business level.
2. Use the Step 2 named-tool adapter for pre-capability, target, opposite, and final checks.
3. Call `agent.ctx.tools.restrict({ deny: [opposite] })` directly through the 0.3 scoped context; do not reject an unknown deny name using the removed `restrictableNames` set.
4. Continue mounting official tool plugins on `agent.ctx`; verify the returned fiber is awaited and disposed on rollback.
5. Resolve section order through `getSectionOrder('TOOL_BASH')` or `getSectionOrder('TOOL_PWSH')`, retaining `105` only as a legacy fallback when the host does not expose the table.
6. Make the 0.3 `reconcileAssembly()` path section-only. It must return a new assembly with the opposite section removed and must not append, filter, or synthesize `tools` when the provider owns that field.
7. Keep the old `assembly.tools` branch only if the existing 0.2 baseline is intentionally retained and the branch is isolated behind explicit feature detection; it must never run for the 0.3 provider-owned path.
8. Verify that `agent/created` payload additions do not change the current `payload.agent` handling, and preserve the non-throwing listener plus awaited prompt barrier.

#### Reason

The product transaction is still correct in 0.3; only its registry readers and prompt-schema ownership assumptions need migration.

#### Risk

- A PTC root can make a raw catalog check misleading.
- Removing the legacy assembly branch may break an intentionally retained 0.1/0.2 compatibility range.
- An adaptation rejection must still surface before the model request without rejecting the lifecycle listener unexpectedly.

#### Verification

Run the full A-G Agent state matrix plus explicit 0.3 cases:

- no-shell preset remains unchanged;
- Bash-only, pwsh-only, and dual-tool presets select the active dialect;
- target is added before the opposite tool is denied;
- target registration failure rolls back all side effects;
- same-name own registration and inherited registration follow 0.3 registry semantics;
- prompt sections shadow by identity and use the host's `TOOL_BASH`/`TOOL_PWSH` order;
- 0.3 prompt assembly receives no plugin-fabricated `tools` field;
- create, resume, disposal, and prompt-barrier failure paths are deterministic.

### Step 4: Make executor probing metadata-first and verify boot composition

#### Target

- Modify: `src/compat/executor-probe.ts` if the 0.3 metadata is available without breaking old fallbacks.
- Tests: `tests/executor-probe.test.ts`, `tests/apply-actual-shell.test.ts`, `tests/expressions.test.ts`, `tests/router-bootstrap.test.ts`.
- Inspect only: `src/boot/expressions.ts`, `src/boot/patch.yml.template`.

#### Current Behavior

- The probe maps constructor names such as `SandboxBashExecutor`, `SandboxPwshExecutor`, `LocalBashExecutor`, and `PwshLocalExecutor`; it reads `pwshPath` to distinguish `pwsh` from Windows PowerShell.
- The patch expressions memoize one decision and select/disable executor rows.
- DSH 0.3-rc.1 still supports the existing Loader patch primitives, but no real profile smoke has been run.

#### Change

1. Prefer the 0.3 `ShellExecutor.program.dialect` and `program.executable` metadata when present.
2. Retain constructor-name and `pwshPath` recognition as defensive fallbacks for older hosts and test doubles.
3. Add fixtures for metadata-only providers, recognized legacy providers, throwing executable getters, and unknown providers.
4. Run an actual 0.3 profile smoke using a tarball/profile bundle to prove `ctx.baseUrl`, `!!js`, patch insertion, row order, and exactly-one-executor behavior.
5. Modify the patch template only if the actual 0.3 profile smoke shows a syntax, ordering, or configuration-key mismatch; otherwise leave the source patch unchanged and regenerate only as part of the final build.

#### Reason

Executor class names are a working RC contract but are less stable than the newly exposed program metadata. The patch syntax has positive source-level evidence and should not be changed speculatively.

#### Risk

- Metadata may be absent on an older executor or test double.
- A patch smoke failure could indicate profile-layer ordering rather than expression syntax.
- Changing generated patch output without changing its template would violate the repository's build contract.

#### Verification

- Unit fixtures cover metadata-first and fallback paths.
- Expressions remain resolver-equivalent across all modes/platforms.
- A real 0.3 profile starts with exactly one shell provider for Bash, PowerShell 7, and Windows PowerShell scenarios.
- `ctx.shell`, `program.dialect`, executable path, and runtime snapshot agree.
- `git diff --exit-code -- cordis.patch.yml` is clean after a reproducible build.

### Step 5: Fix live volatile settings state without changing boot facts

#### Target

- Modify: `src/index.ts`; adjust `src/settings.ts`, `src/compat/settings-surface.ts`, or `src/web.ts` only if the live-reference test proves their narrow surface is insufficient.
- Tests: `tests/web.test.ts`, `tests/settings.test.ts`, `tests/helpers/volatile-ref.ts`.

#### Current Behavior

- `apply()` stores `const configured = configFromEntry(rawConfig)` once.
- The backend state getter returns that copied object.
- DSH 0.3 all-volatile writes update live references and emit `loader/volatile-update`, but do not rerun `apply()`.
- The POST response uses the normalized write directly, while a later GET reads the stale closure.

#### Change

1. Keep a one-time `configuredAtBoot` value for `captureBootFacts()` and `snapshotDecision()`.
2. Replace the backend's fixed `configured` value with a `getConfigured()` function that calls `configFromEntry(rawConfig)` at read time, allowing the Loader-owned volatile references to provide their current values.
3. Keep `settings.describe()` as the revision/writable source unless a real 0.3 descriptor exposes a documented current value that is safer than the live references.
4. Do not rerun `apply()` or mutate the frozen boot snapshot on a volatile update.
5. Extend the test helper with a mutable volatile reference and simulate `_commitVolatile()` by changing the reference value without re-entering `apply()`.
6. Add a Web regression test: save `explicit/bash`, mutate the live reference to `fallback`, perform a fresh GET, and assert the configured state is `fallback` while the active snapshot remains the original boot state.
7. Only add a `loader/volatile-update` listener if the real 0.3 client smoke proves an external update cannot be observed through the next state GET; avoid adding an unneeded event bridge.

#### Reason

This is a confirmed 0.3 lifecycle change, not an optional cleanup. The plugin must separate live user configuration from immutable process boot facts.

#### Risk

- The Loader may replace the reference object rather than mutate it; the host smoke must confirm the captured raw config path.
- A live configured getter must not accidentally make `active` or `snapshotDecision` mutable.
- Existing 0.2 re-apply tests must continue to represent the older host behavior.

#### Verification

- A simulated volatile-only update changes the next GET without a second `apply()` call.
- POST and subsequent GET agree on configured mode/shell.
- Active shell, boot mode, and restart semantics remain frozen as designed.
- Revision CAS and HTTP 409 behavior remain unchanged.
- Existing volatile-reference and settings allowlist tests remain green.

### Step 6: Verify and, only if required, migrate the 0.3 client surface

#### Target

- Inspect and potentially modify: `src/client/index.tsx`, `src/client/DshSelect.tsx`, `src/client/context.ts`, `src/client/ShellSelectorPage.tsx`, `src/client/controller.ts`.
- Tests: `tests/client/DshSelect.test.tsx`, `tests/client/ShellSelectorPage.test.tsx`, plus a 0.3 isolated-client smoke fixture if the repository test environment can load the actual client packages.

#### Current Behavior

- The client registers `settings.section`, injects locale and slots, manually appends CSS to `document.head`, and uses a portal Menu.
- `DshSelect` locates its portalled rows with global `document.querySelectorAll` and a data marker.
- The package manifest has no explicit client isolation/config metadata.

#### Change

1. First run the actual 0.3 client module graph in non-isolated and style-isolated modes.
2. Verify that `settings.section`/`settings.general.item`, locale registration, `settings/document-updated`, and the existing manual HTTP controller continue to work.
3. Verify that the host resolves one React major and that Button/Menu props and JSX types match the 0.3 UI primitives.
4. If manual CSS bypasses the package stylesheet scope, move the stylesheet to the documented 0.3 client style-registration/descriptor path; do not invent a private global marker.
5. If global `document.querySelectorAll` crosses isolated documents or multiple selector instances, use the renderer-provided document/portal context or a component-local document query while preserving keyboard navigation.
6. If the smoke passes without source changes, record the result and leave the client files unchanged.

#### Reason

The 0.3 client APIs are compatible in broad shape but add isolation and React-version constraints. The plan must not expand into a speculative UI rewrite.

#### Risk

- A style or portal change can break the existing web and dark-mode behavior.
- React 18/19 duplication can create invalid-hook failures that typecheck alone will not detect.
- A client module manifest change may require a corresponding build-wrapper change.

#### Verification

- Settings slot renders once in a normal client and an isolated client.
- CSS stays within the plugin stylesheet scope.
- A Menu opened from two selector instances navigates only its own rows.
- Portal rendering works in the renderer-owned document.
- Locale and `settings/document-updated` refreshes work.
- Browser/client tests pass with the actual 0.3 UI primitive and React resolution.

### Step 7: Update contract tests and documentation without changing unrelated policy

#### Target

- Tests: `tests/dsh-0.2.2-contract.test.ts`, new `tests/dsh-0.3.0-contract.test.ts`, `tests/helpers/fake-agent-host.ts`, and affected Agent/settings/client tests.
- Documentation: `README.md`, `README.zh.md`, `ARCHITECTURE.md`, `CHANGELOG.md`.
- Build outputs: `lib/**`, `lib/client.js`, `cordis.patch.yml` only through the build command.

#### Current Behavior

- Contract comments and fake-host names still describe rc6/0.2.2 internals as the current source of truth.
- Architecture documentation says the only DSH internals live in `rc6-agent.ts` and `settings-surface.ts`, although executor probing and client loading also cross host ABI boundaries.
- Current docs advertise plugin `0.2.4` without a 0.3 support matrix.

#### Change

1. Keep the 0.2.2 tests as a regression baseline, but add explicit 0.3 tests for registry, provider-owned prompt schema, volatile-only settings, executor metadata, and client isolation.
2. Update comments and architecture diagrams to identify `rc6-agent.ts`, `executor-probe.ts`, settings live-state handling, and client module isolation as compatibility seams.
3. Update README support/version wording only after the tested target is known; distinguish stable 0.3 from the currently verified RC.
4. Add a changelog entry describing metadata preflight, registry migration, live volatile state, and any client changes actually made.
5. Run the build to regenerate committed artifacts. Do not hand-edit generated files.
6. Do not create or repair historical `probe/dsh022-*` files because no `probe/` directory exists in this checkout; if a reusable host probe is needed, add it as a separate reviewed script rather than silently resurrecting stale evidence.

#### Reason

Documentation and test doubles currently encode old assumptions. Updating them prevents future compatibility work from treating 0.2.2 behavior as the 0.3 contract.

#### Risk

- Overstating stable 0.3 support before the stable runtime is tested.
- Updating historical docs or external DS-Bot material beyond this plugin's scope.
- Generated artifacts can become stale if build ordering is skipped.

#### Verification

- A repository-wide search finds no documentation claim that the plugin supports stable 0.3 without a corresponding runtime test.
- New tests name the actual 0.3 contract and old tests remain labeled as baseline.
- `pnpm build` regenerates `lib/**`, `lib/client.js`, and `cordis.patch.yml` deterministically.
- `npm pack --dry-run` includes `main`, `types`, client entry, source, and patch.

### Step 8: Run the complete validation matrix and review the final diff

#### Target

- Entire repository and the real DSH 0.3/profile/client harness.
- No new source scope is allowed in this step; this is verification and review only.

#### Current Behavior

- The repository baseline is green under the old dependency tree, but there is no real 0.3 host/client proof.
- DS-Bot harness references remain on DSH 0.2.2 and cannot serve as 0.3 evidence without a separately prepared environment.

#### Change

1. Run the unit and static checks in the target Node/pnpm environment.
2. Run a tarball/profile smoke for DSH 0.3 with Bash, PowerShell 7, and Windows PowerShell paths where available.
3. Run Agent matrices for no-shell, Native, PTC, own/inherited, duplicate-name, rollback, and lifecycle scenarios.
4. Run settings/Web state, CAS, volatile-only, and restart snapshot scenarios.
5. Run client slot, isolation, portal, locale, React, and Menu scenarios.
6. Run the DS-Bot 0.3 cross-repository smoke only if the external 0.3 harness has been prepared; do not modify DS-Bot files in this plan.
7. Review the diff against this plan and stop for plan adjustment if any extra file or behavior is required.

#### Reason

The migration crosses manifest, host, Agent, settings, and client boundaries; passing isolated unit tests is not sufficient proof.

#### Risk

- Stable 0.3 may not yet be available.
- Windows-only executor paths may be unavailable in the current runner.
- DS-Bot integration may remain unverified if its harness is still pinned to 0.2.2.

#### Verification

Run and record actual results for:

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm build
npm pack --dry-run
```

Also record:

- target app-boot compatibility verdict;
- target profile load and executor composition;
- Agent Native/PTC and lifecycle smoke results;
- volatile-only settings GET result;
- client isolation/React result;
- generated-artifact byte comparison;
- DS-Bot cross-repository result as PASS, FAIL, or NOT RUN with the reason.

## 4. Changed Files Tracking

This table records only files actually changed during execution.

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/plans/2026-12-14-dsh-030-compatibility-implementation-plan.md` | Add | Formal execution plan required before coding |
| `package.json` | Modify | DSH 0.3 peer/dev ranges, Node policy, and React 0.3 client alignment |
| `pnpm-lock.yaml` | Modify | Resolve the tested DSH 0.3 dependency tree |
| `.github/workflows/ci.yml` | Modify | Verify the target Node/pnpm/runtime matrix |
| `src/compat/rc6-agent.ts` | Modify | Replace old tool view/schema assumptions with 0.3 registry access and legacy fallback |
| `src/agent-shell.ts` | Modify | Use the 0.3 adapter and keep provider-owned prompt schemas untouched |
| `src/compat/executor-probe.ts` | Modify | Prefer 0.3 executor metadata with legacy fallback |
| `src/index.ts` | Modify | Read live volatile configuration without changing boot facts |
| `src/client/index.tsx` | Modify | Move CSS ownership to the 0.3 renderer metadata contract |
| `src/client/styles.css` | Add | Stylesheet text exposed through `meta().stylesheets` |
| `src/client/DshSelect.tsx` | Modify | React 19 types, 0.3 `/client` import, and Menu-owned keyboard navigation |
| `src/client/ShellSelectorPage.tsx` | Modify | React 19 types and 0.3 `/client` primitive import |
| `scripts/build-client.mjs` | Modify | Emit renderer-consumable stylesheet metadata |
| `tsconfig.client.json` | Modify | Resolve the 0.3 primitives `/client` export |
| `vitest.config.ts` | Modify | Run client tests against real 0.3 primitives source with bundled-dependency shims |
| `tests/helpers/fake-agent-host.ts` | Modify | Model 0.3 Native/PTC registry and scope behavior |
| `tests/helpers/dsh-ui-primitives.ts` | Add | Load only the real 0.3 Button/Menu components under Vitest |
| `tests/helpers/clsx.ts` | Add | Supply the build-time `clsx` dependency bundled inside 0.3 primitives |
| `tests/helpers/volatile-ref.ts` | Modify | Add mutable references for `_commitVolatile()` simulation |
| `tests/dsh-0.3.0-contract.test.ts` | Add | Pin 0.3 registry, PTC, transaction, prompt, and lifecycle contracts |
| `tests/executor-probe.test.ts` | Modify | Add metadata-first executor fixtures |
| `tests/web.test.ts` | Modify | Cover stale-closure regression, CAS, and next-GET state |
| `tests/client/DshSelect.test.tsx` | Modify | Match 0.3 CSS-anchor portal metadata while preserving keyboard scoping |
| `tests/client/client-bundle.test.ts` | Add | Verify emitted renderer-owned stylesheet metadata |
| `tests/client/setup.ts` | Add | Provide browser APIs used by real 0.3 primitives in jsdom |
| `README.md` | Modify | Document tested DSH version and compatibility limitations |
| `README.zh.md` | Modify | Keep Chinese support/version documentation aligned |
| `ARCHITECTURE.md` | Modify | Document the updated ABI seams and live settings model |
| `CHANGELOG.md` | Modify | Record the 0.3 migration and verified target |
| `lib/**` | Modify | Regenerated host artifacts after source changes |
| `lib/client.js` | Modify | Regenerated client bundle after source changes |

## 5. Verification Checklist

### Main flow

- [x] App-boot accepts the manifest for the tested DSH 0.3 runtime.
- [x] The `shell-selector` row and bundle patch activate.
- [x] Exactly one executor row provides `ctx.shell`.
- [x] The active shell snapshot describes the actually composed executor.
- [x] A shell-capable Agent receives only the selected official shell tool.
- [x] A no-shell Agent remains without shell capability.
- [x] Prompt guidance and tool registry/provider agree.
- [x] Saving settings reports the new configuration on the next GET without changing the active boot snapshot.

### Related flows

- [x] `default`, `fallback`, and `explicit` resolver paths remain unchanged.
- [x] Bash, PowerShell 7, and Windows PowerShell executor probing remains correct.
- [x] `ctx.inject(['shell'])` late correction reaches snapshot, Web state, and Agent adaptation.
- [x] Agent create, resume, prompt assembly, model-request barrier, and disposal all use the correct scope.
- [x] Settings revision/CAS and HTTP 409 behavior remain unchanged.
- [x] Settings slot and locale registration still work.
- [x] Client controller generation guard still prevents stale responses from winning.

### Boundary cases

- [x] Native root `getAll(scope)` contains the expected shell entries.
- [x] PTC root `getAll()` is not mistaken for a shell catalog.
- [x] `restrict({ deny: [...] })` accepts arbitrary deny names on 0.3.
- [x] Own registrations are not incorrectly hidden by an inherited restriction.
- [x] Duplicate-name/include conflicts fail safely and roll back.
- [x] Official tool plugin activation failure rolls back all mutations.
- [x] Unknown executor provider returns an unknown result rather than guessing.
- [x] Volatile reference replacement without `apply()` re-entry is reflected by state GET.
- [x] React 18/19 does not resolve to two incompatible runtime copies.
- [x] Isolated and non-isolated client modes keep styles and portals scoped.
- [x] Two open selectors do not navigate each other's Menu rows.

### Test, build, lint, and typecheck

- [x] `pnpm lint`
- [x] `pnpm typecheck`
- [x] `pnpm test` (18 files, 237 tests under Node 24.22.3)
- [x] `pnpm build`
- [x] `npm pack --dry-run`
- [x] Committed `lib/**` matches a clean rebuild.
- [x] Committed `cordis.patch.yml` matches `scripts/render-patch.mjs` output.
- [x] Package tarball contains `main`, `types`, client entry, source, and patch.
- [x] Target app-boot compatibility verdict is recorded.
- [x] Real 0.3 profile smoke is recorded.
- [x] DS-Bot cross-repository smoke: NOT RUN — no external DSH 0.3 DS-Bot harness was prepared; the repository-local real 0.3 profile smoke passed instead.

## 6. Execution Log

### Plan created

- Formal plan created at `docs/plans/2026-12-14-dsh-030-compatibility-implementation-plan.md`.
- No source, lockfile, generated artifact, or user DSH data has been modified.
- Coding is not started; execution is blocked pending user approval.

### Step 1 completed

- Updated all DSH peers/devDependencies to `0.3.0-rc.1`, Cordis to `~4.2.0`,
  Schemastery to `~3.20.0`, React/types to the 19.3 line, and Node to
  `^24.22.3 || >=26.13.1`; CI uses Node `24.22.3`.
- `pnpm install --frozen-lockfile` passed; `pnpm why react react-dom` resolved
  one React 19.3.1 tree.
- DSH app-boot `evaluatePluginCompatibility(manifest, {}, '0.3.0-rc.1')`
  returned compatible, and official shell-tool imports resolved from the 0.3
  host tree.

### Step 2 completed

- Added the DSH 0.3 `get`/`getAll`/`restrict` adapter with fail-closed documented
  registry errors, Native/PTC catalog handling, and legacy 0.2 fallback.
- Added 0.3 contract coverage for arbitrary deny names, own/inherited entries,
  PTC `run_code`, include conflicts, and provider-owned assembly tools.
- 72 related tests passed; server typecheck passed; independent review approved.

### Step 3 completed

- Preserved ADD-before-REMOVE, rollback, official tool mounts, host section
  order, and the non-throwing `agent/created` listener with an awaited prompt
  barrier.
- Added 0.3 transaction and barrier tests; 75 related tests and 68 focused tests
  under Node 24.22.3 passed; independent review approved.

### Step 4 completed

- `ShellExecutor.program.dialect` / `.executable` is now metadata-first, with
  class-name and `pwshPath` fallbacks and safe throwing-getter handling.
- 56 related tests passed under Node 24.22.3; generated patch diff was clean.
- A real isolated `dsh@0.3.0-rc.1` tarball profile selected exactly one executor
  for explicit Bash, PowerShell 7, and Windows PowerShell:
  `SandboxBashExecutor`/`bash`, `SandboxPwshExecutor`/`pwsh.exe`, and
  `SandboxPwshExecutor`/`powershell.exe` with matching `program`,
  `detectComposedShell()`, settings value, and clean exits.
- Independent review approved after the runtime smoke was supplied.

### Step 5 completed

- The Web backend now reads `configFromEntry(rawConfig)` on every request while
  `configuredAtBoot` remains the immutable boot fact.
- A mutable volatile-reference regression failed before the fix and passed
  after; 25 settings/Web tests and server typecheck passed; independent review
  approved.

### Step 6 completed

- React 19 JSX types and the official 0.3 primitives `/client` entry are used;
  Menu owns arrow/Home/End navigation so DshSelect does not double-step.
- CSS moved from a manual global `<style>` into `meta().stylesheets`; the real
  0.3 renderer installed one scoped `src/client/styles.css` with
  `@scope([data-plugin="dsh-shell-selector"])`, and `manualStyles=0`.
- 21 client tests passed under Node 24.22.3 against real 0.3 Button/Menu source.
  A real style-isolated Web profile rendered the Shell Interpreter slot and a
  BODY-portalled, end-aligned Menu with three items. Independent review
  approved.
- Final review found that plugin-owned portal row styles could escape the
  renderer's package `@scope`; those row layout/typography rules were moved to
  inline styles. A second real style-isolated Web run confirmed the BODY portal
  row computed `display:grid`, `max-width:296px`, and two-line truncation with
  `manualStyles=0`.

### Step 7 completed

- README, Chinese README, ARCHITECTURE, and CHANGELOG now distinguish the
  verified `0.3.0-rc.1` target from stable 0.3 and document the new registry,
  executor, volatile-settings, and client-isolation seams.
- Generated `lib/**` and `lib/client.js` were rebuilt from source; no manual
  generated-file edits were made.

### Step 8 verification completed

- Target environment: Node `v24.22.3`, pnpm `10.34.5`.
- `pnpm lint` passed.
- `pnpm typecheck` passed for host and client.
- `pnpm test` passed: 18 files, 237 tests.
- `pnpm build` passed; a second build after staging produced no
  `git diff --exit-code -- lib cordis.patch.yml` differences.
- `npm pack --dry-run` passed and included `main`, `types`, `lib/client.js`,
  source, stylesheet source, and `cordis.patch.yml`.
- Real isolated `dsh@0.3.0-rc.1` tarball profile smoke passed for explicit Bash,
  PowerShell 7, and Windows PowerShell. A real style-isolated Web profile passed
  slot, locale, scoped CSS, and BODY portal checks, including computed inline
  row styles outside the scoped subtree.
- Final review follow-up added transaction-level PTC tests: PTC shell bindings
  are explicitly opaque, `adaptAgentShell()` returns `noop-no-capability`, and
  provider-owned `assembly.tools` remains untouched. README/ARCHITECTURE now
  document this public-API boundary.
- CI now covers both Node versions admitted by the DSH 0.3 runtime metadata:
  `24.22.3` and `26.13.1`.
- Final code review returned Spec **PASS**, Quality **PASS**, no remaining
  Critical/Important findings, and **Ready to merge: yes** after the PTC and
  portal-isolation fixes above.
- DS-Bot cross-repository smoke: **NOT RUN** — no external DSH 0.3 DS-Bot
  harness was prepared; no DS-Bot files were modified.
