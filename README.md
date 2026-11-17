# dsh-preset-ptc-lean

为 DeepSeek Harness 添加 **PTC 精简模式**（`ptc-lean`）。按 `dsh-preset-lean` 的精简规则，以 DSH 0.2.2-rc.3 的官方 PTC 预设为基础移除：

- `/goal` 及 goal 工具；
- 计划模式与 `exit_plan_mode`；
- `ask_user_question`；
- 定时提醒工具。

保留 PTC 的 `run_code` 编程式工具调用、文件操作、Shell、技能、子代理、待办、Web、Office 和文件交付功能。沿用官方 PTC 设置：workflow、插件管理和插件市场工具默认停用，子代理控制的 interrupt 为 false。

Windows 使用 PowerShell，Linux / WSL 使用 Bash。包没有运行时依赖、原生模块或安装脚本；适用于 DSH 0.2.2-rc.3 及以上，已对照 0.2.2-rc.3 校验。

## 安装和使用

在 DSH 的 Plugins 页面安装本地目录或打包的 `.tgz`，然后新建会话，选择 **PTC 精简模式**。安装不会切换已有会话，也不覆盖官方 PTC 或现有 Lean。

npm 包名为 `dsh-preset-ptc-lean`，可在 Plugins 页面按包名安装。

## dsh-ops 接入

`dsh-ops` 按精确预设 ID 发布工具，不会自动接管新预设。使用 `dsh-ops@0.5.5` 或兼容版本时，在现有 `dsh-ops` 行的 `config.presets` 中合并以下配置：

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

保留该行其他配置及已有 `presets` 项。保存后新建会话，选择 **PTC 精简模式**。PTC 模式通过 `run_code` 调用工具，OPS 的渐进式 SDK 加载入口为 `ops_load_sdk`。

这些配置仍受 OPS 总开关、运行时就绪状态和宿主权限约束。安装并启用 `dsh-win-pwsh7` 联动时，OPS 会保留宿主 PowerShell。此预设包不自动安装 OPS，也不改写 profile；OPS 接入配置由使用者的 profile 保存。

## 宿主提问工具

预设内的 `hide-host-ask-tool.js` 使用当前 DSH 的 `tools.restrict` API，屏蔽预设激活时已由宿主注册的 `ask_user_question`。限制随预设作用域生效和清理，同时作用于工具目录、PTC 绑定和执行查找。没有宿主提问工具时直接跳过。它不使用旧版 `system-prompt/assemble` 过滤方式。

其他宿主插件仍可贡献工具；本包精简的是官方预设中的上述工具，不是对任意第三方工具的全局白名单。

## 校验

```sh
npm install
npm test
npm run check:ptc -- --ptc /path/to/ptc.patch.yml
npm pack
```

`check:ptc` 检查平台开关、PTC 执行器和精简项；传入官方配置后，逐项比较保留行的顺序、配置、禁用状态和隔离元数据，允许的差异仅为所列精简项和新增的作用域工具限制插件。
