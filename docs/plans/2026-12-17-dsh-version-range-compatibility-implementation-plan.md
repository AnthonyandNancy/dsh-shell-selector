# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## 1. Goal

**本次修改目标**

- 将 `dsh-shell-selector` 的 DSH 兼容声明从逐版本枚举
  `0.3.0-rc.1 || 0.3.0-rc.2` 改为“最低版本 `>=0.2.0-rc.1`、不设上限”，
  使 DSH `0.3.0-rc.3` 及后续版本通过宿主的安装、更新、启动和组合预检。
- 发布一个可区分的新版本 `0.2.6`，同步 README 与 CHANGELOG，并通过
  `npm pack` 生成新的发布产物 `dsh-shell-selector-0.2.6.tgz`。

**不包含**

- 不修改 `src/**` 或运行时逻辑；不手工修改 `lib/**`、`cordis.patch.yml`，
  仅允许现有构建脚本再生，且必须保持零 diff。
- 不升级 `devDependencies`、Cordis/Schemastery/React 等非 DSH peers，也不修改
  `pnpm-lock.yaml` 和 `engines.node`。
- 不添加 `engines.dsh`，不修改 DSH 安装目录、用户 profile、`compatibility.json`
  或版本豁免。
- 不删除旧 tarball、不重构 0.1/0.2 历史兼容代码、不为未来 DSH API 变化提前抽象，
  不新增测试框架或依赖。

**成功标准**

- `package.json` 的版本为 `0.2.6`，全部 9 个 `@deepseek-ai/dsh-*` peer
  （含可选的 `@deepseek-ai/dsh-host-webserver`）均为 `>=0.2.0-rc.1`，无上限，
  其余字段保持不变。
- DSH `0.3.0-rc.3` 的真实 `evaluatePluginCompatibility` 对工作区清单和打包后清单
  均返回 `undefined`；`0.3.0-rc.1`、`0.3.0-rc.2` 继续兼容；`0.1.7-rc.1`
  被拒绝；`0.2.0-rc.1` 及之后的稳定版、预发布版和更高主版本通过清单门槛
  （运行时 smoke 以 rc.3 为准）。
- 隔离的 DSH `0.3.0-rc.3` profile 可以安装并启动 `0.2.6`，不出现
  `incompatible-version`、行禁用或 bundle 跳过，Web 状态报告
  `pluginVersion: "0.2.6"`，原有 Shell 选择行为不回退。
- README 中英文版与 CHANGELOG 和实际版本/范围一致。
- `pnpm install --frozen-lockfile`、`pnpm lint`、`pnpm typecheck`、
  `pnpm test`、`pnpm build`、`npm pack` 全部成功；构建后
  `lib/**` 与 `cordis.patch.yml` 无差异。

## 2. Current Understanding

### 当前实现方式

- DSH 的插件兼容性判定由宿主 `@deepseek-ai/dsh-app-boot` 的
  `evaluatePluginCompatibility()` / `unmetRequirements()` 实现，不在插件运行时中。
- 规则：清单存在 `engines.dsh` 时只检查该范围；否则遍历 `peerDependencies` 中
  每个名称为 `@deepseek-ai/dsh` 或 `@deepseek-ai/dsh-*` 的条目，使用
  `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`。
  `peerDependenciesMeta.optional` 不会使 DSH peer 免检。
- 本机桌面端 `D:\Program Files\DeepSeekHarness\resources\app.asar` 内的实际 DSH
  运行时版本为 `0.3.0-rc.3`；仓库 `devDependencies` 仍是 `0.3.0-rc.1`，仅用于
  本地类型检查与测试，不参与宿主门槛。
- 当前 `package.json`：
  - `version` 为 `0.2.5`；
  - 没有 `engines.dsh`；
  - 9 个 DSH peer 全部为 `0.3.0-rc.1 || 0.3.0-rc.2`。
- 因此 DSH `0.3.0-rc.3` 判定 9 项全部不满足，与已确认的用户报错完全一致。

### 涉及模块

- 插件兼容声明：`package.json`。
- 发布说明与安装入口：`README.md`、`README.zh.md`、`CHANGELOG.md`。
- 发布产物：`dsh-shell-selector-0.2.6.tgz`（gitignored，由现有 `npm pack` 生成）。
- 宿主消费方（只读验证，不修改）：
  - `@deepseek-ai/dsh-plugin-manager`：安装、更新、版本列表预检；
  - `@deepseek-ai/dsh-app-boot`：启动及 profile 重组的组合预检。
- 插件侧受版本号影响的位置：`src/index.ts:87` 的 `readPluginVersion()` 读取自身
  `package.json` 版本，并在 Web 状态中暴露为 `pluginVersion`。

### 数据流 / 调用链

```text
插件 package.json（version + 9 个 DSH peers）
        +
DSH 运行时版本（app-boot package.json，本机为 0.3.0-rc.3）
        ↓
DSH evaluatePluginCompatibility(manifest, exemptions, runtimeVersion)
        ├─ 不兼容 → plugin-manager: incompatible-version
        │             app-boot: 禁用插件行 / 跳过 bundle
        └─ 兼容   → 加载 cordis.patch.yml 与插件模块
                        ↓
                 src/index.ts: readPluginVersion() → Web state.pluginVersion
                        ↓
                 Shell 解析器设置页 / Shell 工具适配
```

### 已确认影响范围与调查结论

- 直接修改仅为清单、发布文档和生成的 tarball；无需修改运行时代码。
- 已只读核对 DSH `0.3.0-rc.3` 中本插件使用的宿主接口，均仍存在且形状一致：
  - `@deepseek-ai/dsh-tools`：`get`、`getAll`、`restrict`；
  - `@deepseek-ai/dsh-system-prompt`：`getSectionOrder`、`SECTION_ORDERS`
    （`TOOL_BASH=1000`、`TOOL_PWSH=1010`）、`{ sections, contexts, variables }`
    的 waterfall assembly，`tools` 仍在 waterfall 之后附加；
  - `@deepseek-ai/dsh-settings`：`describe()`、`replace()`；
  - `@deepseek-ai/dsh-host-webserver`：`register()`；
  - `@deepseek-ai/dsh-pwsh-local`：`candidatePwshPaths`、`PwshLocalExecutor.program`；
  - `@deepseek-ai/dsh-bash-sandbox` / `dsh-pwsh-sandbox`：执行器类名与 `program`；
  - `@deepseek-ai/dsh-tool-bash` / `dsh-tool-pwsh`：`name`、`inject`、`apply`
    和 `tool:bash` / `tool:pwsh` section 名称；
  - 客户端 `@deepseek-ai/dsh-client-ui-primitives/client` 的 `Button`、`Menu`
    以及 `settings.section` 注册入口。
- DSH rc.3 提供 Cordis `4.2.1`、Schemastery `3.20.1`，分别满足当前 peers
  `~4.2.0`、`~3.20.0`；Node engine 同为 `^24.22.3 || >=26.13.1`。
- 已发现的不一致/约束：
  - 当前 README 声明“仅验证 rc.2、接受 rc.1、不宣称 stable 0.3”，与新需求
    “不限定死、0.2 以上可用”不一致，需要同步更新。
  - 需求表述为“大于 DSH 0.2”，代码历史最低 0.2 声明基线为 `0.2.0-rc.1`
    （0.2.2 版本曾专门修复对该版本的兼容）。本计划采用无上限的
    `>=0.2.0-rc.1`，保留该既有声明基线并覆盖所有后续版本；`0.1.7-rc.1` 按新要求
    不再准入，但其历史运行时分支保留不动。实际运行时 smoke 以 rc.3 为准，
    不声称已对 0.2.0-rc.1 或未来版本逐一完成运行时验证。
  - DSH rc.3 支持 `engines.dsh`，但一旦声明就会完全忽略 DSH peers。现有插件
    一直使用 peers 作为唯一兼容声明，因此本计划继续更新 9 个 peers，不增加
    `engines.dsh`，避免形成两个声明来源。

### 执行与验证入口（已核实）

- 当前 shell 默认 `node` 为 `v24.19.0`，不满足 `engines.node`
  `^24.22.3 || >=26.13.1`。执行构建、测试和打包前，必须先把 DSH 自带 Node
  目录放到 `PATH` 首位：
  `D:\Program Files\DeepSeekHarness\resources\runtime\primary-runtime\dependencies\node\bin`。
  已核实该环境下 `node --version` 为 `v24.22.3`、`pnpm --version` 为
  `10.34.5`、`npm --version` 为 `11.17.0`。
- 普通 `node` 无法读取 `app.asar`。真实 DSH `0.3.0-rc.3` evaluator 必须通过
  桌面 Electron 的 Node 模式运行：可执行文件为
  `D:\Program Files\DeepSeekHarness\DeepSeek Harness.exe`，设置环境变量
  `ELECTRON_RUN_AS_NODE=1`，并传入 `--expose-internals`。本次自检已用该方式
  导入
  `D:/Program Files/DeepSeekHarness/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js`：
  `getDshRuntimeVersion()` 返回 `0.3.0-rc.3`；当前 `0.2.5` 清单返回 9 项未满足；
  在内存中把 9 个 DSH peer 改为 `>=0.2.0-rc.1` 后，
  `0.2.0-rc.1`、`0.2.0-rc.2`、`0.2.0`、`0.2.1`、`0.2.2-rc.1`、`0.2.2`、
  `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0`、`0.4.0-rc.1`、
  `0.4.0`、`1.0.0` 均返回 `undefined`，`0.1.7-rc.1` 仍返回 9 项未满足。
  注意：桌面 Electron 为 GUI 子系统程序，PowerShell 中应使用带
  `WaitForExit()` 的 `System.Diagnostics.ProcessStartInfo` 或等效等待方式，
  不能仅依赖 `&` 的同步返回。
- 真实 DSH rc.3 CLI 入口为
  `D:\Program Files\DeepSeekHarness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js`，
  同样以 Electron Node 模式加 `--expose-internals` 执行。已核实 `--version`
  输出 `0.3.0-rc.3`；CLI 帮助明确支持
  `dsh plugin --profile <name> add <package>` 与
  `dsh --profile <name> --dump-config`。所有主机验证必须把 `DSH_HOME` 指向
  临时隔离目录，不能指向 `C:\Users\guojl\.dsh`。

## 3. Implementation Steps

> 除特别说明外，路径均相对仓库根 `dsh-shell-selector/`。

### Step 1: 放宽 DSH peer 范围并升级插件版本

#### Target

- 文件：`package.json`
- 字段：
  - `version`（第 3 行）
  - `peerDependencies` 下的 9 个 `@deepseek-ai/dsh-*` 条目（第 64–72 行）

#### Current Behavior

- `version` 是 `"0.2.5"`。
- 9 个 DSH peer 都是 `"0.3.0-rc.1 || 0.3.0-rc.2"`，存在硬上限。
- 没有 `engines.dsh`，所以 DSH rc.3 逐项检查这 9 个 peers 并全部判定不满足。

#### Change

1. 将 `version` 改为 `"0.2.6"`。
2. 将全部 9 个 DSH peer 改为 `">=0.2.0-rc.1"`：

```json
"version": "0.2.6",
```

```json
  "peerDependencies": {
    "@deepseek-ai/cordis": "~4.2.0",
    "@deepseek-ai/dsh-client-locale": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-client-ui-primitives": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-client-ui-settings": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-home-paths": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-host-webserver": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-pwsh-local": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-settings": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-tool-bash": ">=0.2.0-rc.1",
    "@deepseek-ai/dsh-tool-pwsh": ">=0.2.0-rc.1",
    "@deepseek-ai/schemastery": "~3.20.0",
    "react": "^19.3.1"
  },
```

3. 保持其他字段完全不变，包括 `engines.node`、`dsh`、`peerDependenciesMeta`、
   非 DSH peers、`devDependencies` 和脚本。

#### Reason

- DSH 宿主只读取 `engines.dsh` 或 DSH peers，运行时代码无法改变拒绝结果。
- `>=0.2.0-rc.1` 无上限，清单门槛接受 DSH 0.2.0-rc.1、0.3.0-rc.1/rc.2/rc.3、
  稳定版和更高版本；在宿主固定的 `{ includePrerelease: true }` 语义下匹配。
- 9 个 peers 必须一起修改；可选的 `@deepseek-ai/dsh-host-webserver` 仍会被
  宿主检查，遗漏任意一项都会继续被拒绝。
- `0.2.6` 是区别于已失败 `0.2.5` 的独立版本，避免安装缓存和精确版本身份混淆。

#### Risk

- 去掉上限后，未来发生 API 破坏的新 DSH 版本也会通过清单门槛；这是需求的
  明确取舍，运行时兼容仍需在未来 DSH 发布时实测。
- 若误加 `engines.dsh`，DSH 将忽略 9 个 peers；本步骤明确不添加。
- 若改动非 DSH peers 或 devDependencies，会无必要地改变依赖解析范围。

#### Verification

- [x] 断言 `package.json`：`version` 为 `0.2.6`；`peerDependencies` 中除
  `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` 外的字段未变；恰好 9 个 DSH peer
  且值全部为 `>=0.2.0-rc.1`；`engines` 中只有 `node` 没有 `dsh`；
  `rg -n '0\.3\.0-rc\.1 \|\| 0\.3\.0-rc\.2' package.json` 无输出。
- [x] `node ../probe/dsh022-compat-check.mjs 0.2.0-rc.1 0.2.0-rc.2 0.2.0 0.2.1 0.2.2-rc.1 0.2.2 0.3.0-rc.1 0.3.0-rc.2 0.3.0-rc.3 0.3.0 0.4.0-rc.1 0.4.0 1.0.0`
  退出码为 0，全部输出 `compatible`。
- [x] `node ../probe/dsh022-compat-check.mjs 0.1.7-rc.1`
  输出 `INCOMPATIBLE`（预期退出码 1）。
- [x] 按第 2 节“执行与验证入口”，通过桌面 Electron Node 模式调用 `app.asar`
  内 DSH `0.3.0-rc.3` 的真实
  `evaluatePluginCompatibility(manifest, {}, '0.3.0-rc.3')` 检查
  `package.json`，预期返回 `undefined`。

### Step 2: 同步中英文 README 的安装入口与兼容性说明

#### Target

- 文件：`README.md`、`README.zh.md`
- 位置：两文件顶部信息表的安装行，以及紧随其后的兼容性说明块

#### Current Behavior

- 英文安装行指向 `dsh-shell-selector-0.2.5.tgz`；兼容性块写“verified against
  DSH 0.3.0-rc.2, with 0.3.0-rc.1 still accepted … Stable DSH 0.3 is not
  claimed”。
- 中文安装行同样指向 `0.2.5`；兼容性块写“已验证 0.3.0-rc.2，同时继续接受
  0.3.0-rc.1……不宣称支持 stable 0.3”。

#### Change

1. 两个安装行中的 tarball 改为 `dsh-shell-selector-0.2.6.tgz`。
2. 英文兼容性块替换为：

```markdown
> **Compatibility:** DSH `>=0.2.0-rc.1` (no upper DSH limit), verified against
> **DSH 0.3.0-rc.3**, on Node.js `^24.22.3 || >=26.13.1`, Cordis 4.2, and the
> host's React 19.3 client line.
```

3. 中文兼容性块替换为：

```markdown
> **兼容性：** 要求 DSH `>=0.2.0-rc.1`（不设 DSH 上限），已在 **DSH 0.3.0-rc.3**
> 上验证；要求 Node.js `^24.22.3 || >=26.13.1`、Cordis 4.2，以及宿主提供的
> React 19.3 client 线。
```

4. 其余 README 内容不变。

#### Reason

- 安装行必须指向本次生成的 tarball，否则用户仍会安装被 rc.3 拒绝的 `0.2.5`。
- 旧兼容性说明与新范围直接矛盾，必须同步，且不夸大未来运行时已验证。

#### Risk

- 只改英文漏改中文，或残留 `0.2.5` 引用，会造成文档与实际产物不一致。
- 文案若继续写“stable 0.3 未声明”，会与无上限范围矛盾。

#### Verification

- [x] `rg -n '0\.2\.5|0\.2\.6|0\.3\.0-rc\.[123]|>=0\.2\.0-rc\.1' README.md README.zh.md`
  确认安装行仅指向 `0.2.6`，兼容性块引用 `>=0.2.0-rc.1` 与 rc.3，无过时的
  “rc.2 或 stable 0.3 未声明”表述。
- [x] `git diff -- README.md README.zh.md` 仅包含上述兼容性块与安装行改动。

### Step 3: 记录兼容策略变更

#### Target

- 文件：`CHANGELOG.md`
- 位置：文件顶部、现有 `## [0.2.5] — unreleased` 之前

#### Current Behavior

- 顶部只有 `0.2.5` 的 DSH `0.3.0-rc.2` 修复记录，没有 `0.2.6` 或“无上限”策略说明。

#### Change

在顶部新增：

```markdown
## [0.2.6] — unreleased

### DSH version compatibility range

- **DSH 0.3.0-rc.3 is accepted again, without an upper DSH cap.** The nine
  `@deepseek-ai/dsh-*` peers still listed `0.3.0-rc.1 || 0.3.0-rc.2`, so the
  host compatibility verdict rejected `0.3.0-rc.3` at plugin-manager
  install/update and app-boot composition preflight. Every DSH peer now
  declares `>=0.2.0-rc.1`, keeping DSH 0.2.0-rc.1 inside the declared range
  and admitting rc.3 and later versions.
- No `src/`, `lib/`, or `cordis.patch.yml` change was needed: the DSH
  0.3.0-rc.3 public contracts used by this plugin are unchanged.
- Future DSH releases now pass the manifest gate by design; runtime API
  compatibility must still be validated when a new DSH release is used.
```

保留 `0.2.5` 及更早记录不动。

#### Reason

- 需要记录兼容策略从“逐个 rc 枚举”演变为“最低版本 + 无上限”的原因和边界。
- `0.2.5` 已实际生成并被拒绝，不能重写为已兼容 rc.3。

#### Risk

- 误改历史条目会破坏发布记录；新条目必须放在最上方并保持现有格式。

#### Verification

- [x] `Get-Content CHANGELOG.md -TotalCount 30` 显示 `0.2.6` 位于 `0.2.5` 之前，
  内容包含 `>=0.2.0-rc.1`、rc.3 与“不改运行时代码”。
- [x] `git diff -- CHANGELOG.md` 仅新增 `0.2.6` 段落，不改旧段落。

### Step 4: 构建并生成 `0.2.6` 发布产物

#### Target

- 生成文件：`dsh-shell-selector-0.2.6.tgz`（gitignored）
- 复用入口：现有 `prepack` → `npm run build`（`clean-build`、宿主/客户端 `tsc`、
  `render-patch`、`build-client`）

#### Current Behavior

- 仓库中只有到 `dsh-shell-selector-0.2.5.tgz` 的本地发布产物。
- `package.json` 的 `prepack` 会在 `npm pack` 时执行完整干净构建。

#### Change

在仓库根将受支持 Node 放到 `PATH` 首位后执行：

```powershell
$nodeDir = 'D:\Program Files\DeepSeekHarness\resources\runtime\primary-runtime\dependencies\node\bin'
$env:PATH = "$nodeDir;$env:PATH"
node --version   # 预期 v24.22.3
npm pack
```

由现有构建链生成 `dsh-shell-selector-0.2.6.tgz`。不手工编辑 `lib/**` 或
`cordis.patch.yml`，不删除旧 tarball。

#### Reason

- DSH 安装读取打包后 `package/package.json`；README 安装入口也指向该产物。
- 需要通过打包流程证明提交的 `lib/**` 与 `src/**` 仍然一致。

#### Risk

- 若构建产生 `lib/**` 或 `cordis.patch.yml` 差异，说明已提交产物与源码不同步；
  必须停止并调查，不能把无关生成漂移混入本次改动。
- 新 tarball 被 gitignore，不会出现在普通 tracked diff 中，需要单独检查内容。

#### Verification

- [x] `npm pack` 退出码为 0，生成 `dsh-shell-selector-0.2.6.tgz`。
- [x] `tar -tzf dsh-shell-selector-0.2.6.tgz | Select-String 'package/(package\.json|lib/index\.js|lib/client\.js|cordis\.patch\.yml)$'`
  列出全部关键文件。
- [x] `tar -xOzf dsh-shell-selector-0.2.6.tgz package/package.json` 显示
  `version` 为 `0.2.6`，9 个 DSH peer 均为 `>=0.2.0-rc.1`。
- [x] 解出的 tarball 清单交给真实 rc.3 evaluator 检查，预期返回 `undefined`。
- [x] `git diff --exit-code -- lib cordis.patch.yml` 退出码为 0。

## 4. Changed Files Tracking

以下为 Coding 与验证完成后登记的实际修改文件：

| File | Action | Change |
| ---- | ------ | ------ |
| `package.json` | Modify | Bumped `version` from `0.2.5` to `0.2.6`; widened all nine `@deepseek-ai/dsh-*` peer ranges from `0.3.0-rc.1 \|\| 0.3.0-rc.2` to `>=0.2.0-rc.1`; all other fields unchanged |
| `README.md` | Modify | Updated install tarball pointer to `0.2.6`; replaced the rc.1/rc.2 compatibility callout with DSH `>=0.2.0-rc.1` (no upper DSH limit), verified on `0.3.0-rc.3` |
| `README.zh.md` | Modify | Synchronized the Chinese install tarball pointer and compatibility callout with the English README |
| `CHANGELOG.md` | Modify | Added the `0.2.6` entry documenting the rc.3 rejection cause, unbounded DSH peer floor, unchanged runtime contracts, and future-version validation caveat |
| `docs/plans/2026-12-17-dsh-version-range-compatibility-implementation-plan.md` | Add | Created, self-reviewed, and finalized this implementation plan with actual changed files, verification results, and execution log |
| `dsh-shell-selector-0.2.6.tgz` | Add | Generated gitignored release tarball via `npm pack`; packed manifest and real DSH rc.3 evaluator verified (98 files, shasum `1025c26080ac1c22cd5cee590aaf3bd81d7bfc12`) |

## 5. Verification Checklist

> 执行完成后逐项勾选并记录实际结果。涉及 DSH 版本检查时，以宿主
> `evaluatePluginCompatibility` 的 `{ includePrerelease: true }` 语义为准。

### 主流程验证

- [x] 按第 2 节“执行与验证入口”，通过桌面 Electron Node 模式调用 `app.asar`
  内 DSH `0.3.0-rc.3` 的真实
  `evaluatePluginCompatibility` 检查工作区 `package.json`，
  `runtimeVersion = 0.3.0-rc.3`，返回 `undefined`。
  结果：`runtime=0.3.0-rc.3`，`rc3=compatible`。
- [x] 同一真实 evaluator 检查 tarball 中 `package/package.json`，返回 `undefined`。
  结果：`packed=dsh-shell-selector@0.2.6 runtime=0.3.0-rc.3 result=compatible`。
- [x] 在隔离的临时 `DSH_HOME` / profile 中使用 DSH `0.3.0-rc.3` 安装
  `dsh-shell-selector-0.2.6.tgz`：安装退出码为 0，无 `incompatible-version`，
  未写入 `compatibility.json` 豁免。CLI 必须通过 Electron Node 模式运行
  `app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js`，执行
  `plugin --profile smoke add <tarball>`，验证后删除临时目录。
  结果：安装 exit 0，安装版本 `0.2.6`，`compatibility.json` 不存在，临时目录已清理。
- [x] 隔离 profile 启动/组合检查不报告兼容性警告，`shell-selector` 行未被禁用，
  `dsh-shell-selector` bundle 未被跳过；`--dump-config` 可看到预期配置。
  结果：`--dump-config` exit 0、stderr 为空；存在
  `- id: shell-selector` / `name: dsh-shell-selector` 且无 `disabled: true`；
  无 `incompatible` / `skippedBundles` 文案。
- [x] 启动隔离 profile 后访问 `/_dsh/shell-selector/state`，HTTP 200 且
  `pluginVersion` 为 `"0.2.6"`。
  结果：token 交换 HTTP 200，state HTTP 200，
  `pluginVersion=0.2.6 activeKind=pwsh writable=True`。
- [x] 在隔离 profile 完成一次 Shell 选择保存与读取，`restartRequired` 语义和
  重启后的 active shell 与原有行为一致。
  结果：初始 `active=pwsh, configured=default, restartRequired=false`；POST 保存
  `explicit/bash` HTTP 200，返回 `restartRequired=true`，重读仍为 true；重启后
  `active=bash`（`C:\Program Files\Git\bin\bash.exe`）、
  `configured=explicit/bash`、`restartRequired=false`。

### 关联流程验证

- [x] DSH `0.3.0-rc.1` 与 `0.3.0-rc.2` 在新范围下仍判定兼容，未发生 rc 回退。
  结果：compat probe 与真实 rc.3 evaluator 均返回 compatible。
- [x] 现有运行时契约测试通过：`tests/dsh-0.2.2-contract.test.ts`、
  `tests/dsh-0.3.0-contract.test.ts`、`tests/agent-shell.test.ts`、
  `tests/apply-actual-shell.test.ts`、`tests/executor-probe.test.ts` 等。
  结果：18 个测试文件、237 个用例全部通过。
- [x] Agent shell 适配、prompt section 遮蔽、设置读写、Web 状态路由和客户端页在
  rc.3 下无回归。
  结果：契约/客户端测试通过；真实 rc.3 Web 首页 HTTP 200、HTML 包含
  `dsh-shell-selector` 客户端注册；设置保存、状态路由和重启行为均实测通过。
- [x] `src/index.ts` 无需改动，状态接口自动报告新版本 `0.2.6`。
  结果：`src/` 无 diff；真实 rc.3 状态接口返回 `pluginVersion=0.2.6`。
- [x] `lib/**` 与 `cordis.patch.yml` 仍与 `src/**` 一致，无构建漂移。
  结果：`git diff --exit-code -- lib cordis.patch.yml` 退出码 0。

### 边界情况验证

- [x] `0.1.7-rc.1` 被新下界拒绝（预期不兼容），确认旧的 0.1.7 声明已按需求移除。
  结果：probe 输出 `INCOMPATIBLE`（退出码 1）；真实 evaluator 返回 INCOMPATIBLE。
- [x] `0.2.0-rc.1`、`0.2.2-rc.1` 被接受，确认保留既有 DSH 0.2 基线。
  结果：probe 与真实 evaluator 均返回 compatible。
- [x] `0.3.0-rc.3`、`0.3.0`、`0.4.0-rc.1`、`0.4.0`、`1.0.0` 均通过清单门槛，
  确认没有隐式上限。
  结果：probe 覆盖全部版本且全部 compatible；真实 evaluator 对 rc.3、
  `0.4.0-rc.1`、`1.0.0` 返回 compatible。
- [x] 9 个 DSH peers（包括可选的 `@deepseek-ai/dsh-host-webserver`）全部更新，
   无旧字符串 `0.3.0-rc.1 || 0.3.0-rc.2` 残留。
  结果：清单断言 9 个 peer 均为 `>=0.2.0-rc.1`；旧范围搜索无输出。
- [x] 未添加 `engines.dsh`，未使用 profile 级版本豁免绕过检查。
  结果：`engines` 仅含 `node`；隔离 profile 无 `compatibility.json`。
- [x] 用户现有 DSH 安装、profile、会话数据未被修改；验证只使用临时隔离目录。
  结果：用户 desktop profile `package.json` 时间戳/哈希未变，仍引用 `0.2.5`；
  隔离目录已删除且无残留进程。

### Test

- [x] `pnpm test` 退出码为 0，全部现有测试通过（记录测试文件数与用例数）。
  结果：Vitest 4.1.11，18 个测试文件、237 个用例全部通过。

### Build

- [x] `pnpm build` 退出码为 0。
- [x] `git diff --exit-code -- lib cordis.patch.yml` 退出码为 0。
- [x] `npm pack --dry-run` 成功并包含预期文件。
  结果：exit 0，tarball 共 98 files，package size 126.5 kB。
- [x] `npm pack` 实际生成 `dsh-shell-selector-0.2.6.tgz`，且 packed manifest 与
  工作区一致。
  结果：最终在 DSH Node `v24.22.3` 下再次打包 exit 0；packed manifest 断言与真实
  rc.3 evaluator 通过；shasum `1025c26080ac1c22cd5cee590aaf3bd81d7bfc12`。

### Lint

- [x] `pnpm lint` 退出码为 0。
  结果：cordis.patch.yml 同步检查与两条安全检查均输出 `ok`。

### Typecheck

- [x] `pnpm typecheck` 退出码为 0。

### 环境与仓库检查

- [x] 将 DSH 自带 Node 目录放到 `PATH` 首位后执行构建与测试：
  `$env:PATH = 'D:\Program Files\DeepSeekHarness\resources\runtime\primary-runtime\dependencies\node\bin;' + $env:PATH`；
  确认 `node --version` 为 `v24.22.3`、`pnpm --version` 为 `10.34.5`、
  `npm --version` 为 `11.17.0` 并记录。
  结果：三项版本均符合。执行说明：Windows 的 `pnpm.ps1` / `npm.ps1` 会优先使用
  同目录自带 Node `24.19.0`，因此实际命令使用 DSH Node `node.exe` 显式执行全局
  `pnpm.cjs` / `npm-cli.js`，并让子进程 `PATH` 首位指向 DSH Node。
- [x] `pnpm install --frozen-lockfile` 退出码为 0，`pnpm-lock.yaml` 未被修改。
  结果：`Lockfile is up to date`、`Already up to date`，exit 0；
  `git diff --exit-code -- pnpm-lock.yaml` 退出码 0。
- [x] `git diff --check` 退出码为 0。
- [x] `git status` 仅包含计划内改动与新计划文档；生成 tarball 处于 gitignore。
  结果：tracked 变更为 `package.json`、`README.md`、`README.zh.md`、
  `CHANGELOG.md`；新增未跟踪计划文档；`dsh-shell-selector-0.2.6.tgz` 显示为 ignored。

## Execution Log

### Step 1 Completed

Modified:

- `package.json`

Changes:

- Bumped `version` from `0.2.5` to `0.2.6`.
- Changed all nine `@deepseek-ai/dsh-*` peers to `>=0.2.0-rc.1`; all other fields untouched.

Reason:

- The old capped rc.1/rc.2 range made DSH `0.3.0-rc.3` reject the plugin; a new
  version is required to distinguish the fixed release from rejected `0.2.5`.

Verification:

- Manifest assertions passed; old range absent.
- Compat probe: `0.2.0-rc.1` through `1.0.0` compatible; `0.1.7-rc.1` incompatible.
- Real DSH rc.3 evaluator returned compatible for rc.3, rc.1, rc.2, future versions.

### Step 2 Completed

Modified:

- `README.md`
- `README.zh.md`

Changes:

- Updated install tarball pointer to `dsh-shell-selector-0.2.6.tgz`.
- Replaced stale rc.1/rc.2 compatibility callout with DSH `>=0.2.0-rc.1` (no upper
  limit), verified on DSH `0.3.0-rc.3`.

Reason:

- User-facing install and compatibility docs must match the new manifest and artifact.

Verification:

- `rg` confirmed no `0.2.5`, rc.2-only or stable-0.3-unclaimed text remains in READMEs.
- `git diff -- README.md README.zh.md` contained only the intended lines.

### Step 3 Completed

Modified:

- `CHANGELOG.md`

Changes:

- Added the `0.2.6` section above `0.2.5` documenting the compatibility range change,
  unchanged runtime contracts, and future-version runtime validation caveat.

Reason:

- Records why the previous capped range was replaced and preserves release history.

Verification:

- `CHANGELOG.md` top shows `0.2.6` before `0.2.5`; diff adds only the new section.

### Step 4 Completed

Added:

- `dsh-shell-selector-0.2.6.tgz` (gitignored)

Changes:

- Ran `npm pack` via DSH Node `v24.22.3`; existing `prepack` clean-built and packed
  the package without manual edits to generated files.

Reason:

- DSH installs from the packed manifest and README points to this tarball.

Verification:

- Tarball contains `package/package.json`, `lib/index.js`, `lib/client.js`,
  `cordis.patch.yml`.
- Packed manifest is `0.2.6` with nine `>=0.2.0-rc.1` DSH peers; real rc.3 evaluator
  returned compatible.
- `git diff --exit-code -- lib cordis.patch.yml` exit 0.
