# 发布

本项目是无构建步骤的 DSH 预设包，底座为精简后的 DSH 官方 PTC / OPS PTC 共同插件片段。`dsh-ops ^0.5.11` 是可选 peer dependency，仅在已安装时通过公开入口 `dsh-ops/prompt-injection` 和 `dsh-ops/adapter/dsh` 启用教学和纠偏。版本以 manifest 为准，使用公开 GitHub 仓库和 npm `latest` 渠道；仓库未配置自动发布。

## 发布前

1. 确认 Git 工作区只包含本次发布改动，更新版本和说明，检查仓库 URL 指向 `qinyuanj/dsh-preset-ptc-lean`。
2. 安装开发依赖并校验：

   ```sh
   npm install
   node check.mjs
   node check.mjs --ops /path/to/dsh-ops/presets/ops-ptc.patch.yml
   node check.mjs --ptc /path/to/dsh-web-app/presets/ptc.patch.yml
   npm test
   npm pack --dry-run
   ```

   默认校验必须通过 OPS 0.5.11 fixture parity：六个顶层删除、三个作用域插件追加，其他行逐项相等。`--ops` 是额外安装版 OPS PTC 对照，`--ptc` 可额外与当前 DSH 官方 `ptc.patch.yml` 对照。核对 vendored 检测器、shell classifier、教学文案和 fixture 的来源与 SHA-256，以及 MIT 版权和许可。其中 `batching-guidance.js` 必须与 `vendor/dsh-ops/NOTICE.md` 记录一致，仅包含替换 `../policy.js` 单行 `import` 的差异，且上游与 vendored 哈希均匹配 NOTICE 记录。更换快照时同步更新来源、校验和、测试及版本说明。
3. 执行 `npm pack`，核对归档包含预设配置、三个运行时插件、vendored guidance 模块及其许可和来源说明、教学 Markdown、图标、两份 locale、README 和 manifest。不要打包 profile、凭据、日志、开发依赖或本机迁移辅助代码。
4. 用实际归档在独立目录执行 `npm install --ignore-scripts`（不装 `dsh-ops`），确认不会强制拉取 `dsh-ops`，且公开入口可解析、包内代码不引用 OPS 私有 `lib` 路径。
5. 在对应 DSH 版本中做三组会话验收：(a) 不安装 `dsh-ops` 时，`ptc-lean` 按官方 PTC 底座正常加载、无 OPS 报错，`run_code` 可用；(b) 安装 OPS 但未配置 `ptc-lean` 映射时，教学与纠偏保持停用；(c) 启用 OPS 并配置精确 `presets.ptc-lean` 映射后，自动启用首轮教学和纠偏，验收教学入库一次、取消不消耗教学机会、三个类别的连续违规锁定与合规解锁、新轮次重置、根调用限定、append-only contexts、卸载/切换后的作用域清理，以及 OPS 总开关与 `dsh-win-pwsh7` 联动。
6. 核对 `gh api user`、Git remote 和 `npm whoami`，提交并推送已核验源码。

## 发布与核验

发布需要 npm 登录及账户要求的双因素认证。只发布核验过的归档，例如本次 1.3.0：

```sh
npm publish ./dsh-preset-ptc-lean-1.3.0.tgz --access public --registry=https://registry.npmjs.org/
npm view dsh-preset-ptc-lean@1.3.0 version dist.integrity dist.tarball --registry=https://registry.npmjs.org/
```

确认 registry 的版本、文件清单和归档完整性与本地一致后，在对应源码提交上创建并推送 `v<version>` tag。发布报错或超时时先查询 registry，不在状态不明时直接重试；npm 版本不可覆盖。

1.1.0 将基线从 1.0.0 的旧官方 PTC 改为 OPS 0.5.5，恢复 OPS compaction/delegation defaults，不再额外加入 Office，新增固定快照的教学和纠偏适配。预设 ID `ptc-lean`、显示名 `PTC 精简模式` 保持不变，排序为 7。

1.1.1 移除 `tool-web` 并同步说明与 locale。1.2.0 保留该变更，并新增 `hide-harness-identity.js`，在预设作用域内遮蔽固定开场白 `You are an AI agent, powered by DeepSeek Harness.`。

1.3.0 将基线升级到 DSH 0.3 / OPS 0.5.11 的共同 PTC 片段，保留 `tool-registry-ptc`（替代 `tool-executor-ptc`）和 `tool-document`（Office 工具）等行，其中 `tool-subagent-control` 带 `interrupt: false`。`dsh-ops ^0.5.11` 声明为可选 peer dependency（`peerDependenciesMeta` 标记 `optional: true`），没有 `dsh-ops` 时按官方 PTC 底座运行，有 `dsh-ops` 且完成 `ptc-lean` 映射后按情况启用教学和纠偏。运行环境要求为 DSH `>=0.2.3-0 <0.3.0-0 || >=0.3.0-0 <0.3.1-0` 和 Node `^24.22.3 || >=26.13.1`。

## OPS 与凭据

OPS 是可选增强：不安装 `dsh-ops` 时本包独立以精简后的官方 PTC 运行。安装 OPS 后如需让 OPS 工具接管该预设，须在 `dsh-ops` 行配置精确 `presets.ptc-lean` 映射（示例见 [README](../README.md)）。本包不自动改写 profile，不内联 OPS integration；未映射时教学和纠偏自动保持停用。教学文案及检测器固定在本包的 0.5.11 快照，不随 `dsh-ops` 更新自动迁移。

不要将 `.npmrc`、token、profile 配置或本机迁移辅助代码提交到仓库。若以后采用 GitHub Actions OIDC，须在 npm 包已存在后，由维护者配置对应仓库、工作流和环境的 trusted publisher；当前仓库没有宣称已完成该配置。
