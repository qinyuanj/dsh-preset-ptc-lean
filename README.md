# dsh-preset-ptc-lean

为 DeepSeek Harness 添加 **PTC 精简模式**（预设 ID `ptc-lean`，排序 7，位于 OPS PTC 之后）。本预设以 `dsh-ops@0.5.5` 的 OPS PTC 预设固定快照为基线，移除以下六个顶层插件行，并新增作用域插件移除首句系统提示词：

- `command-goal`：`/goal` 命令；
- `tool-goal`：goal 工具；
- `planning`：计划模式及 `exit_plan_mode`；
- `tool-ask-user`：`ask_user_question`；
- `tool-schedule`：定时提醒工具；
- `tool-web`：`web_search` 与 `web_fetch`。

除新增作用域插件外，保留行的顺序、配置、禁用状态及隔离元数据均与 OPS PTC 基线一致，包括 compaction 和 delegation 默认设置。保留 `run_code` 编程式工具调用、文件操作、Shell、技能、子代理、待办和文件交付功能；workflow、插件管理和插件市场工具仍按基线默认停用。Office 不在此 OPS PTC 基线内，本包不额外添加。

另加三个仅作用于此预设的插件：宿主提问工具限制、首句系统提示词遮蔽，以及 OPS PTC 首轮教学和程序形状纠偏。包无构建步骤或安装脚本；需要 DSH `>=0.2.2-rc.3 <0.2.3-0`、Node `^22.19 || >=24`，以及已安装并启用的 `dsh-ops ^0.5.5`；运行环境范围与 OPS 0.5.5 对齐。

## 安装和 OPS 接入

在 DSH 的 Plugins 页面按 npm 包名 `dsh-preset-ptc-lean` 安装，或安装本地目录、打包的 `.tgz`。**安装并启用 OPS、配置精确预设 ID 映射仍是必要步骤**：peer dependency 声明不替代 DSH 插件启用和 OPS profile 配置。本包不会自动改写 profile。

`dsh-ops` 不会自动接管新预设。请在现有 `dsh-ops` 行的 `config.presets` 中合并以下配置，保留该行其他配置和已有 `presets` 项：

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

保存后新建会话，选择 **PTC 精简模式**。安装不会切换已有会话，也不会覆盖 OPS PTC 或其他预设。工具经 OPS 公共 integration 发布，仍服从 OPS 总开关、运行时就绪状态和宿主权限；安装并启用 `dsh-win-pwsh7` 联动时，OPS 会保留宿主 PowerShell。本包不内联另一份 OPS integration。

Windows 使用 PowerShell，Linux / WSL 使用 Bash。PTC 通过 `run_code` 调用工具，渐进式 SDK 加载入口为 `ops_load_sdk`；加载的新 API 在后续程序生效。

## 首轮教学和程序纠偏

教学文案及检测器固定于 OPS 0.5.5 快照，随本包发布，不读取 installed OPS 的私有 `lib`。投递使用 OPS 公开的 `prompt-injection` 和 `adapter/dsh` 入口。复制来源及 MIT 许可保留在 [vendor/dsh-ops/NOTICE.md](vendor/dsh-ops/NOTICE.md) 和 [LICENSE](vendor/dsh-ops/LICENSE) 中。升级 OPS 本身不会自动替换本包的文案或检测规则。

每次 live attachment 在首个被接受的非空用户消息批次附加完整教学；只有教学成功进入会话历史才算已教。取消或未入库的批次不会消耗教学机会。此状态不跨 attachment 或进程持久化，重新挂载可能再次教学。

纠偏仅观察当前作用域 agent 的根 `run_code` 程序，不观察嵌套工具调用。三个类别独立锁定，优先级为 `bypass`、`plan`、`shape`：连续同类违规不重复提醒；某类合规后重新解锁，同轮再违规仍可提醒；新轮次重置。每个程序最多附加一个提醒，因此不是严格的“每类每轮最多一次”。检测器按静态文本启发式判断，不是权限检查。

提醒只追加到已接受工具结果的 contexts，不拦截执行、不改写程序或工具结果。插件卸载、agent 结束或作用域退出会清理监听和状态；已经交给宿主接纳的消息快照及已入库历史不能通过卸载撤销。

## 宿主提问工具

[hide-host-ask-tool.js](hide-host-ask-tool.js) 使用 DSH 的 `tools.restrict` API，屏蔽预设激活时已由宿主注册的 `ask_user_question`。限制随预设作用域生效和清理，同时作用于工具目录、PTC 绑定和执行查找；没有宿主提问工具时跳过。

其他宿主插件仍可贡献工具；本包精简的是上述基线插件，不是任意第三方工具的全局白名单。

## 系统提示词

`dsh-system-prompt` 在 order `-1000` 注册固定开场白 `You are an AI agent, powered by DeepSeek Harness.`。[hide-harness-identity.js](hide-harness-identity.js) 在预设作用域内注册同名的空 section，遮蔽这一句。`persona` prefix、首方指导、运行时上下文、工具声明、AGENTS.md 与 CLAUDE.md 上下文、首轮教学和程序纠偏保持原样。

[check.mjs](check.mjs) 将三个作用域插件作为基线之外的新增项校验，OPS PTC 保留行逐项相等。

## 校验

```sh
npm install
node check.mjs
node check.mjs --ops /path/to/dsh-ops/presets/ops-ptc.patch.yml
npm test
npm pack --dry-run
```

[check.mjs](check.mjs) 默认以仓库中 OPS 0.5.5 fixture 逐项核对全部保留行，允许的插件差异仅为六个顶层删除和三个作用域插件追加，同时校验预设 ID、显示名和排序。`--ops` 可额外与安装版 OPS PTC 对照；不再使用旧官方 PTC 的 `--ptc` 基线。

## 1.0.0 → 1.1.0

1.1.0 将基线从旧官方 PTC 修正为 OPS 0.5.5 的 OPS PTC，恢复其 delegation 默认值，移除旧版额外加入的 Office 行；新增完整首轮教学及程序纠偏，声明 OPS peer dependency，并默认强制 fixture parity。预设 ID 和显示名保持不变，排序改为 7。升级不会替你修改现有 OPS profile 映射；已有映射继续通过公共 integration 工作。

## 1.1.1 → 1.2.0

1.1.1 移除了 `tool-web`，并同步更新说明与 locale。1.2.0 保留这个变更，并新增 [hide-harness-identity.js](hide-harness-identity.js)，在预设作用域内遮蔽固定开场白 `You are an AI agent, powered by DeepSeek Harness.`。预设 ID、显示名和排序不变。升级不会替你修改现有 OPS profile 映射。
