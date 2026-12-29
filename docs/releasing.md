# 发布

本项目是无构建步骤的 DSH 预设包，底座为精简后的 DSH 官方 PTC / OPS PTC 共同插件片段。`dsh-ops ^0.5.11` 是可选 peer dependency，仅在已安装时通过公开入口 `dsh-ops/prompt-injection` 和 `dsh-ops/adapter/dsh` 启用教学和纠偏。版本以 `package.json` 的 `version` 为准，使用公开 GitHub 仓库 `qinyuanj/dsh-preset-ptc-lean` 和 npm `latest` 渠道。

常规发布通过 GitHub Actions 的 OIDC Trusted Publishing 完成，不使用长期 npm token，也不需要本机 `npm login`。GitHub 侧的 `publish.yml` 和 `npm-production` 环境已配置；npm 侧的首次 Trusted Publisher 绑定由维护者在包设置页面完成（见下文）。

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
6. 核对 `gh api user` 和 Git remote，提交并推送已核验源码。使用本机手动发布时才需要核对 `npm whoami`。

也可以使用统一脚本执行测试、对照、打包和独立安装检查：

```sh
npm run release:verify -- /path/to/release-output
```

脚本要求 Git 工作区干净，核对归档文件清单、不含 `.npmrc` 或日志等文件、不包含 OPS 私有 `lib` 引用，并比对实际归档的 SHA-512 与 SHA-1。随后脚本会在临时目录安装归档（不安装 `dsh-ops`），确认 `dsh-ops` 未被拉入且公开入口可导入，最后写出 `release-artifact.json`。

## 常规发布：GitHub Actions OIDC

发布由维护者手动触发，合并到 `main` 不会自动发布。`ci.yml` 在每次 PR 和 `main` 推送时运行 Node `24.22.3` 与 `26`、Ubuntu 与 Windows 矩阵测试。

1. 确认 `package.json` 的 `version` 是待发布的新版本，且该版本尚未在 npm 发布。确认发布说明已更新并合入 `main`。
2. 在 GitHub Actions 页面选择 **Publish**，在 `main` 分支点击 **Run workflow**；或执行：

```sh
gh workflow run publish.yml --ref main
```

3. 工作流在 GitHub 托管的 `ubuntu-latest` 上运行，并进入 `npm-production` 环境（仅允许 `main` 分支部署）。工作流使用 `id-token: write` 获取 GitHub OIDC 凭据，运行 `npm run release:verify` 生成并核验归档，然后执行 `npm run release:publish` 发布同一个归档。
4. `scripts/release.mjs publish` 先查询 registry：目标版本不存在（E404）时执行 `npm publish`；若已存在且 `dist.integrity` 与本地归档一致则跳过；若已存在但完整性不一致则报错，绝不重试覆盖。发布命令报错或超时时，脚本会重新查询 registry 是否已写入相同完整性，再决定成功或失败。npm 通过 OIDC 可信发布自动附带 provenance 来源证明。
5. 发布和 registry 完整性核验通过后，`release` job 在该源码提交上创建并推送 `v<version>` tag（若同名 tag 已指向其他提交则报错），并用 `GITHUB_TOKEN` 创建对应的 GitHub Release。
6. 用以下命令核验 registry 结果和 tag 指向：

```sh
npm view dsh-preset-ptc-lean@<version> version dist.integrity dist.tarball dist.attestations --registry=https://registry.npmjs.org/
gh release view v<version>
git fetch --tags origin && git rev-list -n 1 v<version>
```

### 首次绑定 npm Trusted Publisher（只需一次）

在 <https://www.npmjs.com/package/dsh-preset-ptc-lean/access> 的 **Trusted Publisher** 区域选择 GitHub Actions，填写：

- Organization or user：`qinyuanj`
- Repository：`dsh-preset-ptc-lean`
- Workflow filename：`publish.yml`（只填文件名，必须和工作流文件名一致）
- Environment name：`npm-production`
- Allowed actions：勾选 `npm publish`

npm 保存时不校验配置，首次成功发布才会验证并绑定仓库的不可变身份。新建配置若 2 天内未完成首次成功发布，会过期失效，需要删除后重建。不要在同一包上重复绑定不同环境名或文件名。

首次 OIDC 发布验证成功后，如需阻止任何传统 token 发布（不影响 OIDC），可在包设置的 **Publishing access** 选择 **Require two-factor authentication and disallow tokens**。在此之前，本机 `npm login` 后手动 `npm publish <tgz>` 仍是可用的备用方式。

不要改动 `publish` job 的工作流文件名、所在环境或改为经 `workflow_call` 调用的其他工作流，除非同步修改 npm 侧绑定。npm 对这类触发方式校验的是调用方工作流文件名。

1.1.0 将基线从 1.0.0 的旧官方 PTC 改为 OPS 0.5.5，恢复 OPS compaction/delegation defaults，不再额外加入 Office，新增固定快照的教学和纠偏适配。预设 ID `ptc-lean`、显示名 `PTC 精简模式` 保持不变，排序为 7。

1.1.1 移除 `tool-web` 并同步说明与 locale。1.2.0 保留该变更，并新增 `hide-harness-identity.js`，在预设作用域内遮蔽固定开场白 `You are an AI agent, powered by DeepSeek Harness.`。

1.3.0 将基线升级到 DSH 0.3 / OPS 0.5.11 的共同 PTC 片段，保留 `tool-registry-ptc`（替代 `tool-executor-ptc`）和 `tool-document`（Office 工具）等行，其中 `tool-subagent-control` 带 `interrupt: false`。`dsh-ops ^0.5.11` 声明为可选 peer dependency（`peerDependenciesMeta` 标记 `optional: true`），没有 `dsh-ops` 时按官方 PTC 底座运行，有 `dsh-ops` 且完成 `ptc-lean` 映射后按情况启用教学和纠偏。运行环境要求为 DSH `>=0.2.3-0 <0.3.0-0 || >=0.3.0-0 <0.3.1-0` 和 Node `^24.22.3 || >=26.13.1`。

1.4.0 将运行环境要求改为 DSH `>=0.4.0-rc1`（不再接受旧范围），其余预设片段、三个作用域插件、可选 OPS 0.5.11 基线与行为不变。

## OPS 与凭据

OPS 是可选增强：不安装 `dsh-ops` 时本包独立以精简后的官方 PTC 运行。安装 OPS 后如需让 OPS 工具接管该预设，须在 `dsh-ops` 行配置精确 `presets.ptc-lean` 映射（示例见 [README](../README.md)）。本包不自动改写 profile，不内联 OPS integration；未映射时教学和纠偏自动保持停用。教学文案及检测器固定在本包的 0.5.11 快照，不随 `dsh-ops` 更新自动迁移。

不要将 `.npmrc`、token、profile 配置或本机迁移辅助代码提交到仓库。仓库的 OIDC 发布配置在 `.github/workflows/publish.yml`；首次绑定是否已在 npm 侧完成并通过验证，以 `npm-production` 环境的最近发布记录和 registry 的 provenance 证明为准。
