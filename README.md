# dsh-preset-ptc-lean

为 DeepSeek Harness 添加 **PTC 精简模式**（预设 ID `ptc-lean`，排序 7，位于官方 PTC 与 OPS PTC 之后）。当前 `dsh-ops@0.5.11` 的 `ops-ptc.patch.yml` 与 DSH 官方 PTC（`ptc.patch.yml`）的 `config.plugins` 完全一致，本预设以该共同 PTC 片段为基线精简，移除以下六个顶层插件行：

- `command-goal`：`/goal` 命令；
- `tool-goal`：goal 工具；
- `planning`：计划模式及 `exit_plan_mode`；
- `tool-ask-user`：`ask_user_question`；
- `tool-schedule`：定时提醒工具；
- `tool-web`：`web_search` 与 `web_fetch`。

保留行的顺序、配置、禁用状态及隔离元数据均与上述 PTC 基线一致，包括 compaction 和 delegation 默认设置。基线工具执行入口为 `tool-registry-ptc`，并按基线保留 `tool-document` 文档/Office 工具。保留 `run_code` 编程式工具调用、文件操作、Shell、技能、子代理、待办和文件交付功能。基线中 `skill-filesystem` 配置了内置技能目录 `customSkillDirs`，`tool-subagent-control` 带 `interrupt: false`，`tool-fs` 不固定 `applyPatch: false`。workflow 行与 `tool-plugin-market` 保持基线停用，`tool-plugin-manager` 按基线的 `profileContext` 条件决定启停。

另加三个仅作用于此预设的插件：宿主提问工具限制、首句系统提示词遮蔽，以及按需启用的首轮教学和程序纠偏。包无构建步骤或安装脚本。需要 DSH `>=0.4.0-rc1` 和 Node `^24.22.3 || >=26.13.1`。`dsh-ops ^0.5.11` 是可选 peer dependency，不安装也能运行。

## 安装和 OPS 接入

在 DSH 的 Plugins 页面按 npm 包名 `dsh-preset-ptc-lean` 安装，或安装本地目录、打包的 `.tgz`。安装后选择 **PTC 精简模式** 即可直接使用。

运行时按是否安装并接入 `dsh-ops` 自动判定：

- **未安装 `dsh-ops`**：直接以精简后的 DSH 官方 PTC 底座运行。本包不加载 OPS 模块，不挂载 OPS 教学或纠偏，也不输出 OPS 缺失警告。`run_code` 调用宿主在 PTC 作用域发布的文件和 Shell 工具。
- **已安装 `dsh-ops`，但未映射 `ptc-lean`**：OPS 不会自动接管第三方预设。`ops-batching` 组件检测到当前作用域没有 `ops_inspect_local_file` 后保持不启用，行为与未安装 OPS 时一致（不内联 OPS integration，也不绕过 OPS 总开关）。
- **已安装并启用 `dsh-ops`，且配置了精确 `ptc-lean` 映射**：自动启用本包 vendored 的首轮教学（OPS 0.5.11 revision `'13'`）和 `bypass` / `plan` / `shape` 程序纠偏。

要让 OPS 接管 `ptc-lean` 的工具面，请在现有 `dsh-ops` 行的 `config.presets` 中合并以下配置（保留该行其他配置和已有 `presets` 项）。本包不会自动改写 profile：

```yaml
presets:
  ptc-lean:
    enabled: true
    profile: ptc
    files: true
    residentTools: true
    shell: true
    hidePwsh: true
    discovery: true
    replaceOfficial: true
```

保存后新建会话，选择 **PTC 精简模式**。OPS 0.5.11 采用单 row 配置，自定义预设仍需上述 `config.presets` 精确映射，仅开启内置 `ops-ptc` 开关不会接管 `ptc-lean`。映射也可通过 `dsh-ops/integration` 在预设 composition 中显式完成，但同一作用域同一预设 ID 只能绑定一个 integration。安装不会切换已有会话，也不会覆盖 OPS PTC 或其他预设。

接入 OPS 后，工具仍服从 OPS 总开关、运行时就绪状态和宿主权限；安装并启用 `dsh-win-pwsh7` 联动时，OPS 会保留宿主 PowerShell。若 OPS 在挂载后因故未提供 `ops_inspect_local_file`，本包同样自动停用教学与纠偏。默认基线在 Windows 使用 PowerShell，Linux / WSL 使用 Bash。

## 首轮教学和程序纠偏

教学文案及检测器固定于 OPS 0.5.11 快照（`BATCHING_GUIDANCE_REVISION` 为 `'13'`），随本包发布，不读取 installed OPS 的私有 `lib`。投递使用 OPS 公开的 `prompt-injection` 和 `adapter/dsh` 入口；仅当 `import('dsh-ops/...')` 可解析时才挂载。vendored 的 `batching-guidance.js` 仅将上游指向私有 `policy.js` 的一行 `import` 替换为等价的本地 `ops_` 前缀常量，其余快照文件与上游逐字节一致。来源、SHA-256 和 MIT 许可见 [vendor/dsh-ops/NOTICE.md](vendor/dsh-ops/NOTICE.md) 和 [LICENSE](vendor/dsh-ops/LICENSE)。升级 OPS 本身不会自动替换本包的文案或检测规则。

在作用域检测到 `ops_inspect_local_file` 时，首轮教学文案经 `renderBatchingGuidance` 按当前工具面渲染。没有 `ops_load_sdk` 的作用域会自动替换加载教学，`ptcRuntime` 的 `executionInstructions` 决定示例输出写法（`outputMode`），宿主提供 `sandboxPolicy` 时按当前沙箱档位裁剪沙箱说明。每次 live attachment 通过 `registerStepTailProvider` 在首个被接受的非空用户消息批次提供教学，教学以来源 `dsh-ops:step-tail` 写入会话历史后才算已教。取消或未入库的批次不会消耗教学机会。此状态不跨 attachment 或进程持久化，重新挂载可能再次教学。

纠偏仅观察当前作用域 agent 的根 `run_code` 程序，不观察嵌套工具调用。三个类别独立锁定，优先级为 `bypass`、`plan`、`shape`。连续同类违规不重复提醒，某类合规后重新解锁且同轮再违规仍可提醒，新轮次重置各类锁定状态。每个程序最多附加一个提醒，因此不是严格的“每类每轮最多一次”。检测器按静态文本启发式判断，不是权限检查。

纠偏提醒以 `dsh-ops:batching-notice` 来源只追加到已接受工具结果的 contexts，bypass 提醒只点名当前作用域可达的文件 API。提醒不拦截执行，也不改写程序或工具结果。插件卸载、agent 结束或作用域退出会清理监听和状态；已经交给宿主接纳的消息快照及已入库历史不能通过卸载撤销。

## 宿主提问工具

[hide-host-ask-tool.js](hide-host-ask-tool.js) 使用 DSH 的 `tools.restrict` API，屏蔽预设激活时已由宿主注册的 `ask_user_question`。限制随预设作用域生效和清理，同时作用于工具目录、PTC 绑定和执行查找；没有宿主提问工具时跳过。

其他宿主插件仍可贡献工具；本包精简的是上述基线插件，不是任意第三方工具的全局白名单。

## 系统提示词

`dsh-system-prompt` 在 order `-1000` 注册固定开场白（`harness:identity`）。[hide-harness-identity.js](hide-harness-identity.js) 在预设作用域内注册同名的空 section，遮蔽这一句。`persona` prefix、首方指导、运行时上下文、工具声明、AGENTS.md 与 CLAUDE.md 上下文、首轮教学和程序纠偏保持原样。

[check.mjs](check.mjs) 将三个作用域插件作为基线之外的新增项校验，基线保留行逐项相等。

## 校验

```sh
npm install
node check.mjs
node check.mjs --ops /path/to/dsh-ops/presets/ops-ptc.patch.yml
node check.mjs --ptc /path/to/dsh-web-app/presets/ptc.patch.yml
npm test
npm pack --dry-run
```

[check.mjs](check.mjs) 默认以仓库中 `ops-ptc` 0.5.11 fixture 逐项核对全部保留行（该片段与 DSH 0.3.0-rc.5 官方 `ptc.patch.yml` 的 `plugins` 完全一致），允许的插件差异仅为六个顶层删除和三个作用域插件追加，同时校验预设 ID、显示名和排序。`--ops` 可额外与安装版 OPS PTC 对照，`--ptc` 可与 DSH 官方 `ptc.patch.yml` 对照。

## 1.0.0 → 1.1.0

1.1.0 将基线从旧官方 PTC 修正为 OPS 0.5.5 的 OPS PTC，恢复其 delegation 默认值，移除旧版额外加入的 Office 行；新增完整首轮教学及程序纠偏，声明 OPS peer dependency，并默认强制 fixture parity。预设 ID 和显示名保持不变，排序改为 7。升级不会替你修改现有 OPS profile 映射；已有映射继续通过公共 integration 工作。

## 1.1.1 → 1.2.0

1.1.1 移除了 `tool-web`，并同步更新说明与 locale。1.2.0 保留这个变更，并新增 [hide-harness-identity.js](hide-harness-identity.js)，在预设作用域内遮蔽固定开场白 `You are an AI agent, powered by DeepSeek Harness.`。预设 ID、显示名和排序不变。升级不会替你修改现有 OPS profile 映射。

## 1.2.0 → 1.3.0

1.3.0 将基线更新到 DSH 0.3 / dsh-ops@0.5.11 共同的 PTC 片段（两者 `plugins` 完全一致）。`tool-registry-ptc` 替代 `tool-executor-ptc`，基线保留 `tool-document`。`dsh-ops ^0.5.11` 改为可选 peer dependency：未安装或未映射 `ptc-lean` 时按精简后的官方 PTC 底座直接运行，安装并映射 OPS 后自动启用首轮教学与纠偏。运行环境要求更新为 DSH `>=0.2.3-0 <0.3.0-0 || >=0.3.0-0 <0.3.1-0` 和 Node `^24.22.3 || >=26.13.1`。教学与纠偏快照更新到 OPS 0.5.11（revision `'13'`），教学按作用域工具面渲染，纠偏消息来源改为 `dsh-ops:batching-notice`。预设 ID `ptc-lean`、显示名 `PTC 精简模式` 和排序 7 不变。

## 1.3.0 → 1.4.0

1.4.0 将运行环境要求改为 DSH `>=0.4.0-rc1`（不再接受旧范围 `>=0.2.3-0 <0.3.0-0 || >=0.3.0-0 <0.3.1-0`）；预设片段、三个作用域插件、可选 OPS 0.5.11 接入与行为、预设 ID `ptc-lean`、显示名 `PTC 精简模式` 和排序 7 均不变。
