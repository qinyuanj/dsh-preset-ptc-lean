# 发布

本项目是无构建步骤的 DSH 预设包，运行时通过公开 API 依赖 `dsh-ops ^0.5.5`。版本以 manifest 为准，使用公开 GitHub 仓库和 npm `latest` 渠道；仓库未配置自动发布。

## 发布前

1. 确认 Git 工作区只包含本次发布改动，更新版本和说明，检查仓库 URL 指向 `qinyuanj/dsh-preset-ptc-lean`。
2. 安装开发依赖并校验：

   ```sh
   npm install
   node check.mjs
   node check.mjs --ops /path/to/dsh-ops/presets/ops-ptc.patch.yml
   npm test
   npm pack --dry-run
   ```

   默认校验必须通过 OPS 0.5.5 fixture parity：六个顶层删除、一处 `persona` 配置覆盖、两个作用域插件追加，其他行逐项相等。`--ops` 是额外安装版对照，不使用旧官方 PTC `--ptc` 基线。核对 vendored 检测器、shell classifier、教学文案的来源和 SHA，以及 MIT 版权和许可；更换快照时同步更新来源、校验和、测试及版本说明。
3. 执行 `npm pack`，核对归档包含预设配置、两个运行时插件、vendored guidance 模块及其许可和来源说明、教学 Markdown、图标、两份 locale、README 和 manifest。不要打包 profile、凭据、日志、开发依赖或本机迁移辅助代码。
4. 用实际归档在独立目录执行 `npm install --ignore-scripts`，确认 peer dependency 和公开入口可解析。检查代码不引用 OPS 私有 `lib` 路径。模块导入不代替 DSH 会话验收。
5. 在对应 DSH 版本中启用 OPS，配置精确 `presets.ptc-lean` 映射后新建会话。验收教学成功入库一次、取消不消耗教学机会、三个类别的连续违规锁定与合规解锁、新轮次重置、根调用限定、append-only contexts，以及卸载/切换后的作用域清理。核对 OPS 总开关与 `dsh-win-pwsh7` 联动仍生效。
6. 核对 `gh api user`、Git remote 和 `npm whoami`，提交并推送已核验源码。

## 发布与核验

发布需要 npm 登录及账户要求的双因素认证。只发布核验过的归档，例如本次 1.2.0：

```sh
npm publish ./dsh-preset-ptc-lean-1.2.0.tgz --access public --registry=https://registry.npmjs.org/
npm view dsh-preset-ptc-lean@1.2.0 version dist.integrity dist.tarball --registry=https://registry.npmjs.org/
```

确认 registry 的版本、文件清单和归档完整性与本地一致后，在对应源码提交上创建并推送 `v<version>` tag。发布报错或超时时先查询 registry，不在状态不明时直接重试；npm 版本不可覆盖。

1.1.0 将基线从 1.0.0 的旧官方 PTC 改为 OPS 0.5.5，恢复 OPS compaction/delegation defaults，不再额外加入 Office，新增固定快照的教学和纠偏适配。预设 ID `ptc-lean`、显示名 `PTC 精简模式` 保持不变，排序为 7；说明中不能继续声称固定 `interrupt: false` 或保留 Office。

1.1.1 移除 `tool-web` 并同步说明与 locale。1.2.0 保留该变更，并将 `persona` 的 `prefix` 设为空，只移除首句 `You are a coding agent powered by the {{model}} model.`。

## OPS 与凭据

OPS 安装、启用和精确 ID 映射是使用此预设的必要步骤，配置示例见 [README](../README.md)。本包不自动改写 profile；OPS 工具继续由公共 integration 发布并服从 OPS 全局配置。文案及检测器固定在本包的 0.5.5 快照，不随 peer dependency 更新自动迁移。

不要将 `.npmrc`、token、profile 配置或本机迁移辅助代码提交到仓库。若以后采用 GitHub Actions OIDC，须在 npm 包已存在后，由维护者配置对应仓库、工作流和环境的 trusted publisher；当前仓库没有宣称已完成该配置。
